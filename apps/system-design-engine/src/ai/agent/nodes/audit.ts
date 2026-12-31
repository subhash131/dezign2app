import {
  canUseHookInScope,
  flattenAllPipelineSteps,
  getActionStepTypeMismatches,
  getConfiguredAuthRedirectPages,
  getEnabledAuthEmailFeatures,
  getEndpointInHandle,
  getHookOutHandle,
  getMissingAuthRedirectRoutes,
  getSectionHookInHandle,
  getStepValidationIssues,
  getStudioTreeMismatches,
  getWebPageActionOutHandle,
  hasAuthEmailNodeConnection,
  isClientOnlyHook,
  WEBSOCKET_HANDLE_PREFIXES,
  type AuthNodeData,
  type BackendNode,
  type Endpoint,
  type HookItem,
  type PipelineStepDraft,
  type RedirectsConfig,
  type StudioFrameNode,
  type WebSocketEmitterItem,
  type WebSocketListenerItem,
} from "@workspace/canvas";
import {
  findMatchingServiceEndpointForApiCall,
  snapshotToCanvasRecords,
} from "../../tools";
import {
  isApiRoutePath,
  isBetterAuthBuiltinEndpointRoute,
} from "../../tools/routeNaming";
import { hydrateEntityDbOperationsForValidation } from "../../tools/dbOperationBindings";
import {
  isHookNodeAccessibleToPage,
  isTrivialStateWrapperHook,
  validateHookActionSteps,
} from "../../tools/hookHelpers";
import {
  auditAuthWebPageStructure,
  detectAuthPageDomainPollution,
  isAuthRoutePage,
  isPlaceholderApiCallRoute,
  readApiCallStepRoute,
} from "../../tools/gateway-and-auth/web-page/authPageGuard";
import { auditSectionActionTriggersAndNaming } from "../../tools/gateway-and-auth/web-page/webPageActionConvention";
import { findUnmappedDbOperationArgs } from "../../tools/dbOperationBindings";
import { detectWebAppServiceConfusion, fetchCanvasElements } from "../../utils";

interface ParsedZoneInfo {
  id: string;
  parentId?: string;
  handleId?: string;
  accessType: string;
  redirects?: Record<string, string>;
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readZonesFromData(raw: unknown): ParsedZoneInfo[] {
  if (!Array.isArray(raw)) return [];
  const zones: ParsedZoneInfo[] = [];
  for (const item of raw) {
    if (
      !isObjectRecord(item) ||
      typeof item.id !== "string" ||
      typeof item.accessType !== "string"
    ) {
      continue;
    }
    const redirects: Record<string, string> = {};
    if (isObjectRecord(item.rule) && isObjectRecord(item.rule.redirects)) {
      for (const [k, v] of Object.entries(item.rule.redirects)) {
        if (typeof v === "string") redirects[k] = v;
      }
    }
    zones.push({
      id: item.id,
      parentId: typeof item.parentId === "string" && item.parentId ? item.parentId : undefined,
      handleId: typeof item.handleId === "string" ? item.handleId : undefined,
      accessType: item.accessType,
      redirects: Object.keys(redirects).length > 0 ? redirects : undefined,
    });
  }
  return zones;
}

/**
 * Deterministically audits ArchitectureView & SchemaView canvas invariants (orphan global transformers,
 * missing Auth connections, dangling zone redirect routes, zone vs page access mismatches,
 * BetterAuth RBAC/Org/Schema mappings, and disconnected pages).
 */
export function auditCanvasInvariants(
  snapshot: Awaited<ReturnType<typeof fetchCanvasElements>>,
): string[] {
  const { nodes, edges, endpoints } = snapshotToCanvasRecords(snapshot);
  const warnings: string[] = [];

  // 1. Check orphaned global transformers connected directly without transformer_ref
  for (const e of edges) {
    const src = nodes.find((n) => n.id === e.source);
    const tgt = nodes.find((n) => n.id === e.target);
    if (
      src?.type === "transformer" &&
      src.data?.scope !== "local" &&
      (tgt?.type === "service" || tgt?.type === "webPage")
    ) {
      warnings.push(
        `Global transformer "${src.id}" is wired directly to "${tgt.id}" (${e.id}); must bridge via a \`transformer_ref\` node.`,
      );
    }
  }

  // 2. Check WebApp protected zones / authMode without AuthNode
  const authNodes = nodes.filter((n) => n.type === "auth");
  const authNodeIds = new Set(authNodes.map((n) => n.id));
  for (const app of nodes.filter((n) => n.type === "webApp")) {
    const zones = readZonesFromData(app.data?.zones);
    const hasProtectedZone = zones.some((z) => z.accessType === "protected");
    const appAuthMode = typeof app.data?.authMode === "string" ? app.data.authMode : "none";
    const requiresAuth =
      hasProtectedZone ||
      appAuthMode === "better_auth" ||
      appAuthMode === "connected_auth_node";
    const hasAuthEdge = edges.some(
      (e) =>
        (e.target === app.id && authNodeIds.has(e.source)) ||
        (e.source === app.id && authNodeIds.has(e.target)),
    );
    const hasValidAuthNodeId =
      typeof app.data?.authNodeId === "string" && authNodeIds.has(app.data.authNodeId);
    if (requiresAuth && !hasValidAuthNodeId && !hasAuthEdge) {
      warnings.push(
        `WebApp "${app.id}" requires authentication (protected zones / authMode="${appAuthMode}") but has no connected \`auth\` node (\`auth-out\` -> \`auth-in\`); call \`configure_auth\` or \`upsert_auth_node\`.`,
      );
    }

    // 2a. Validate nested zone parentId hierarchy (no dangling, public-parent, or circular parentId)
    const zoneById = new Map(zones.map((z) => [z.id, z]));
    for (const z of zones) {
      if (!z.parentId) continue;
      if (z.accessType === "public") {
        warnings.push(
          `WebApp "${app.id}" public zone "${z.id}" must not have \`parentId\` ("${z.parentId}").`,
        );
        continue;
      }
      if (z.parentId === z.id) {
        warnings.push(
          `WebApp "${app.id}" zone "${z.id}" cannot set itself as \`parentId\`.`,
        );
        continue;
      }
      const parentZone = zoneById.get(z.parentId);
      if (!parentZone) {
        warnings.push(
          `WebApp "${app.id}" zone "${z.id}" references missing \`parentId\` "${z.parentId}".`,
        );
        continue;
      }
      if (parentZone.accessType === "public") {
        warnings.push(
          `WebApp "${app.id}" protected zone "${z.id}" cannot be nested under public zone "${z.parentId}".`,
        );
        continue;
      }
      const seen = new Set<string>([z.id]);
      let cursor: string | undefined = z.parentId;
      while (cursor) {
        if (seen.has(cursor)) {
          warnings.push(
            `WebApp "${app.id}" has a circular \`parentId\` cycle involving zone "${cursor}".`,
          );
          break;
        }
        seen.add(cursor);
        cursor = zoneById.get(cursor)?.parentId;
      }
    }

    // 2b. Check dangling zone redirect routes (e.g. unauthenticated -> /login without a /login WebPage)
    const appPageIds = new Set(
      edges
        .filter((e) => e.source === app.id && nodes.find((n) => n.id === e.target)?.type === "webPage")
        .map((e) => e.target),
    );
    const appPages = nodes.filter((n) => n.type === "webPage" && appPageIds.has(n.id));
    const definedRoutes = new Set(
      appPages
        .filter((p) => !p.data?.isLayout)
        .map((p) => String(p.data?.route || p.data?.path || "").trim())
        .filter(Boolean),
    );

    for (const z of zones) {
      if (z.redirects) {
        for (const targetRoute of Object.values(z.redirects)) {
          if (targetRoute.startsWith("/")) {
            const exists =
              definedRoutes.has(targetRoute.trim()) ||
              Array.from(definedRoutes).some((def) => {
                if (def.includes("[") && def.includes("]")) {
                  return targetRoute.trim().startsWith(def.split("[")[0] || "");
                }
                return false;
              });
            if (!exists) {
              warnings.push(
                `WebApp "${app.id}" zone "${z.id}" redirects to "${targetRoute}", but no WebPage defines route "${targetRoute}".`,
              );
            }
          }
        }
      }
    }

    // 2c. Check zone accessType vs connected WebPage accessType consistency
    const zoneByHandle = new Map(
      zones.map((z) => [z.handleId || `${z.id}-in`, z]),
    );
    for (const edge of edges) {
      if (edge.source !== app.id) continue;
      const page = appPages.find((p) => p.id === edge.target);
      if (!page || page.data?.isLayout) continue;
      const zone = zoneByHandle.get(edge.sourceHandle || "");
      if (!zone) continue;
      const pageAccess = String(page.data?.accessType || "public");
      const pageProtected = Boolean(page.data?.requireAuth) || pageAccess !== "public";
      if (pageAccess === "public" && Boolean(page.data?.requireAuth)) {
        warnings.push(
          `WebPage "${page.id}" (${page.data?.route || page.data?.label}) has accessType "public" but requireAuth is true; set requireAuth to false.`,
        );
      }
      if (isAuthRoutePage(page) && (pageProtected || zone.accessType === "protected")) {
        warnings.push(
          `Authentication WebPage "${page.id}" (${page.data?.route || page.data?.label}) MUST be public (accessType: "public", requireAuth: false) and wired to public zone "public-in"; otherwise unauthenticated users cannot reach it.`,
        );
      } else if (pageProtected && zone.accessType === "public") {
        warnings.push(
          `Protected WebPage "${page.id}" (${page.data?.route || page.data?.label}) is wired to public zone "${zone.id}"; wire it to a protected zone handle instead.`,
        );
      } else if (!pageProtected && zone.accessType === "protected") {
        warnings.push(
          `Public WebPage "${page.id}" (${page.data?.route || page.data?.label}) is wired to protected zone "${zone.id}"; wire it to public zone "public-in" instead.`,
        );
      }
    }

    // 2d. Check BetterAuth RBAC / Organization / Schema table alignment
    const authEdge = edges.find(
      (e) =>
        (e.target === app.id && nodes.find((n) => n.id === e.source)?.type === "auth") ||
        (e.source === app.id && nodes.find((n) => n.id === e.target)?.type === "auth"),
    );
    const connectedAuth = authEdge
      ? nodes.find(
        (n) => n.id === (authEdge.source === app.id ? authEdge.target : authEdge.source),
      )
      : app.data?.authNodeId
        ? nodes.find((n) => n.id === app.data?.authNodeId && n.type === "auth")
        : undefined;

    if (connectedAuth) {
      const hasRoleGatedPage = appPages.some(
        (p) => String(p.data?.accessType || "") === "role-gated",
      );
      const hasOrgGatedPage = appPages.some(
        (p) => String(p.data?.accessType || "") === "org-gated",
      );
      const authRbac = isObjectRecord(connectedAuth.data?.rbac)
        ? connectedAuth.data.rbac
        : undefined;
      const authOrg = isObjectRecord(connectedAuth.data?.organization)
        ? connectedAuth.data.organization
        : undefined;
      const authTableMappings = isObjectRecord(connectedAuth.data?.tableMappings)
        ? connectedAuth.data.tableMappings
        : undefined;

      const rbacRoles = authRbac && Array.isArray(authRbac.roles) ? authRbac.roles : [];
      if (hasRoleGatedPage && rbacRoles.length === 0) {
        warnings.push(
          `WebApp "${app.id}" has role-gated pages, but AuthNode "${connectedAuth.id}" has no \`rbac.roles\` configured.`,
        );
      }
      if (hasOrgGatedPage && authOrg?.enabled !== true) {
        warnings.push(
          `WebApp "${app.id}" has org-gated pages, but AuthNode "${connectedAuth.id}" has \`organization.enabled\` disabled.`,
        );
      }
      if (typeof authTableMappings?.userEntityId !== "string" || !authTableMappings.userEntityId) {
        warnings.push(
          `AuthNode "${connectedAuth.id}" has no mapped \`user\` entity in SchemaView (\`tableMappings.userEntityId\`).`,
        );
      }
    }
  }

  // 3. Check disconnected WebPages (not connected to any WebApp)
  const webPages = nodes.filter((n) => n.type === "webPage");
  const webApps = nodes.filter((n) => n.type === "webApp");
  if (webPages.length > 0 && webApps.length === 0) {
    warnings.push(
      `Canvas has ${webPages.length} WebPage node(s) but no \`webApp\` node (WebAppNode); create one with \`design_web_app_and_pages\` or \`upsert_web_app\`.`,
    );
  }
  for (const page of webPages) {
    const pageRoute = String(page.data?.route || page.data?.label || "");
    if (!page.data?.isLayout && isApiRoutePath(pageRoute)) {
      warnings.push(
        `WebPage "${page.id}" (${pageRoute}) uses an \`/api/*\` path, which is an API route handler rather than a Next.js UI page; remove it with \`remove_graph_element\` (Better Auth automatically generates \`/api/auth/[...all]/route.ts\` when \`AuthNode\` connects to \`WebAppNode\`).`,
      );
    }
    const pageAccess = String(page.data?.accessType || "public");
    if (
      !page.data?.isLayout &&
      isAuthRoutePage(page) &&
      (Boolean(page.data?.requireAuth) || pageAccess !== "public")
    ) {
      warnings.push(
        `Authentication WebPage "${page.id}" (${pageRoute}) must be public (accessType: "public", requireAuth: false) and wired to "public-in"; otherwise unauthenticated users cannot sign in.`,
      );
    }
    if ((Boolean(page.data?.requireAuth) || pageAccess !== "public") && authNodes.length === 0) {
      warnings.push(
        `Protected WebPage "${page.id}" (${page.data?.route || page.data?.label || ""}) requires authentication (${pageAccess}), but no \`auth\` node (BetterAuth) exists on the canvas; call \`configure_auth\` or \`upsert_auth_node\`.`,
      );
    }
    const connected = edges.some(
      (e) =>
        (e.target === page.id && nodes.find((n) => n.id === e.source)?.type === "webApp") ||
        (e.source === page.id && nodes.find((n) => n.id === e.target)?.type === "webApp"),
    );
    if (!connected) {
      warnings.push(
        `WebPage "${page.id}" (${page.data?.label || page.data?.route || ""}) is not connected to any WebApp zone handle.`,
      );
    }

    // 3b. Check WebPage action `api_call` steps that target an existing Service endpoint without an edge
    const sections = Array.isArray(page.data?.sections) ? page.data.sections : [];
    for (const sec of sections) {
      if (!isObjectRecord(sec) || !Array.isArray(sec.actions)) continue;
      for (const act of sec.actions) {
        if (!isObjectRecord(act) || typeof act.id !== "string" || !Array.isArray(act.actionSteps)) {
          continue;
        }
        const actLabel = typeof act.name === "string" && act.name ? act.name : act.id;
        for (const step of act.actionSteps) {
          if (!isObjectRecord(step) || step.type !== "api_call") continue;
          const stepRoute = readApiCallStepRoute(step);
          if (isPlaceholderApiCallRoute(stepRoute)) {
            warnings.push(
              `WebPage "${page.id}" action "${actLabel}" (${act.id}) has a placeholder or built-in \`api_call\` route "${String(stepRoute)}"; remove the stray \`api_call\` (Better Auth \`type: "auth"\` steps handle \`/api/auth/*\` automatically) or target a real Service endpoint route.`,
            );
            continue;
          }
          const matchedEp = findMatchingServiceEndpointForApiCall(step, nodes, endpoints);
          if (!matchedEp) {
            if (!step.endpointId && !step.serviceNodeId && !stepRoute) {
              warnings.push(
                `WebPage "${page.id}" action "${actLabel}" (${act.id}) has an unconfigured \`api_call\` step with no target \`endpointId\`/\`serviceNodeId\` or route; bind a real Service endpoint or remove the stray \`api_call\`.`,
              );
            }
            continue;
          }
          const expectedSrcHandle = getWebPageActionOutHandle(act.id);
          const expectedTgtHandle = getEndpointInHandle(matchedEp.id);
          const hasEdge = edges.some(
            (e) =>
              e.source === page.id &&
              e.target === matchedEp.nodeId &&
              e.sourceHandle === expectedSrcHandle &&
              e.targetHandle === expectedTgtHandle,
          );
          if (!hasEdge) {
            warnings.push(
              `WebPage "${page.id}" action "${actLabel}" (${act.id}) invokes ${matchedEp.type} ${matchedEp.name} on Service "${matchedEp.nodeId}" (\`${matchedEp.id}\`), but is missing an edge from \`${expectedSrcHandle}\` to \`${expectedTgtHandle}\`; call \`connect_action_flow_edge\` (or \`connect_graph_nodes\`).`,
            );
          }
        }
      }
    }
  }

  // 4. Detect backend ServiceNodes mistakenly created as a Next.js WebApp
  for (const svc of nodes.filter((n) => n.type === "service")) {
    const confusion = detectWebAppServiceConfusion({
      label: typeof svc.data?.label === "string" ? svc.data.label : undefined,
      description:
        typeof svc.data?.description === "string" ? svc.data.description : undefined,
      techStack:
        typeof svc.data?.techStack === "string" ? svc.data.techStack : undefined,
      port:
        typeof svc.data?.port === "string" || typeof svc.data?.port === "number"
          ? svc.data.port
          : undefined,
    });
    if (confusion) {
      warnings.push(
        `Service node "${svc.id}" (${svc.data?.label || "Service"}) is a misconfigured WebApp: ${confusion} Remove it with \`remove_graph_element\` and use \`design_web_app_and_pages\` or \`upsert_web_app\`.`,
      );
    }

    // 5. Check endpoint pipeline steps for unmapped args, missing AuthNode/EmailNode, redundant Better Auth routes, and endpoint contract / LangGraph mismatches
    const hasBetterAuthNode = authNodes.some(
      (n) => typeof n.data?.framework !== "string" || n.data.framework === "better_auth",
    );
    const svcEndpoints = (snapshot.endpoints || []).filter((ep) => ep.nodeId === svc.id);
    for (const ep of svcEndpoints) {
      if (hasBetterAuthNode && isBetterAuthBuiltinEndpointRoute(ep.name)) {
        warnings.push(
          `Service "${svc.id}" endpoint ${ep.type} ${ep.name} (\`${ep.id}\`) duplicates Better Auth's built-in \`/api/auth/[...all]\` handler; remove it and use \`AuthNode\` + \`type: "auth"\` (\`authClient.*\`) WebPage steps instead.`,
        );
      }
      const steps = Array.isArray(ep.pipelineSteps)
        ? (ep.pipelineSteps as PipelineStepDraft[])
        : [];
      const enabledSteps = flattenAllPipelineSteps(steps).filter((s) => s.enabled !== false);
      const needsAuthNodeForEndpoint =
        Boolean(ep.requireAuth) || enabledSteps.some((s) => s.type === "auth_verify");
      if (needsAuthNodeForEndpoint && authNodes.length === 0) {
        warnings.push(
          `Service "${svc.id}" endpoint ${ep.type} ${ep.name} (\`${ep.id}\`) requires authentication (\`requireAuth\` / \`auth_verify\`), but no \`auth\` node (BetterAuth) exists on the canvas; call \`configure_auth\` or \`upsert_auth_node\`.`,
        );
      }
      for (const step of enabledSteps) {
        if (step.type === "email_send") {
          const hasEmailNode = nodes.some((n) => n.type === "email");
          if (!hasEmailNode) {
            warnings.push(
              `Service "${svc.id}" endpoint ${ep.type} ${ep.name} (\`${ep.id}\`) has an \`email_send\` pipeline step, but no Resend \`email\` node exists on the canvas; call \`upsert_email_node\`.`,
            );
            continue;
          }
        }
        if (step.type === "db_operation") {
          const missingArgs = findUnmappedDbOperationArgs(step, nodes);
          if (missingArgs.length > 0) {
            warnings.push(
              `Service "${svc.id}" endpoint ${ep.type} ${ep.name} (\`${ep.id}\`) step "${step.name}" has unmapped \`db_operation\` input variables (${missingArgs.join(", ")}); call \`upsert_service_endpoint\` with \`tableNodeId\`, \`operationId\`, and \`inputBindings[]\`.`,
            );
          }
        }
        const hydratedNodes = hydrateEntityDbOperationsForValidation(nodes);
        const stepIssues = getStepValidationIssues(step, hydratedNodes, ep);
        if (stepIssues.length > 0) {
          warnings.push(
            `Service "${svc.id}" endpoint ${ep.type} ${ep.name} (\`${ep.id}\`) step "${step.name || step.type}" has invalid/missing mapping(s): ${stepIssues.join("; ")}; fix the endpoint contract (\`requestBodyFields\` / \`pathParams\` / \`queryParams\` / \`headers\`) or step bindings via \`upsert_service_endpoint\` / \`upsert_endpoint_pipeline_steps\`.`,
          );
        }
      }
    }
  }

  // 6. Check AuthNode email-based auth (magicLink, emailOtp, email verification, org invitations)
  // and missing AuthNode redirect routes (matching AuthNode.tsx alerts).
  const emailNodes = nodes.filter((n) => n.type === "email");
  const configuredAuthPages = getConfiguredAuthRedirectPages(nodes);
  for (const authNode of nodes.filter((n) => n.type === "auth")) {
    const authData = (authNode.data ?? {}) as Partial<AuthNodeData>;
    const enabledEmailFeatures = getEnabledAuthEmailFeatures(authData);

    if (enabledEmailFeatures.length > 0) {
      const featureLabels = enabledEmailFeatures.map((f) => f.key);
      if (emailNodes.length === 0) {
        warnings.push(
          `AuthNode "${authNode.id}" enables email-based auth (${featureLabels.join(", ")}), but no Resend \`email\` node exists on the canvas; call \`upsert_email_node\` with \`authNodeId: "${authNode.id}"\`.`,
        );
      } else if (!hasAuthEmailNodeConnection(authNode.id, nodes, edges)) {
        warnings.push(
          `AuthNode "${authNode.id}" enables email-based auth (${featureLabels.join(", ")}), but \`email\` node "${emailNodes[0]?.id}" is not wired to it (\`injects-plugin-out\` -> \`email-plugin-in\`); call \`connect_identity_edge\` or \`connect_email_edge\`.`,
        );
      }
    }

    const missingRedirects = getMissingAuthRedirectRoutes(
      authData.redirects as RedirectsConfig | undefined,
      configuredAuthPages,
      { onlyConfigured: true },
    );
    if (missingRedirects.length > 0) {
      const details = missingRedirects
        .map((m) => `${m.label} (${m.route})`)
        .join(", ");
      warnings.push(
        `AuthNode "${authNode.id}" has ${missingRedirects.length} missing redirect route(s) not found on canvas: ${details}.`,
      );
    }
  }

  // 8. Check duplicate state_store names (`DUP STORE` in StateStoreNode)
  const storesByName = new Map<string, string[]>();
  for (const n of nodes) {
    if (n.type !== "state_store") continue;
    const rawName = String(n.data?.storeName || n.data?.label || "").trim();
    const key = rawName.toLowerCase();
    if (!key) continue;
    const ids = storesByName.get(key) ?? [];
    ids.push(n.id);
    storesByName.set(key, ids);
  }
  for (const [storeKey, ids] of storesByName) {
    if (ids.length > 1) {
      warnings.push(
        `Duplicate \`state_store\` name "${storeKey}" found across nodes (${ids.join(", ")}); reuse the existing store \`nodeId\` instead of creating duplicate stores.`,
      );
    }
  }

  // 9. Validate non-primitive StateStore / WebPage section state types against TypesNode & Entities,
  // and verify store-targeted `state_mutation` steps point to existing stores/fields.
  const PRIMITIVE_OR_BUILTIN_STATE_TYPES = new Set([
    "string",
    "number",
    "boolean",
    "void",
    "null",
    "undefined",
    "never",
    "date",
    "json",
    "navitem",
    "chatmessage",
  ]);
  const UNTYPED_GENERIC_STATE_TYPES = new Set([
    "any",
    "unknown",
    "object",
    "array",
  ]);
  const knownTypeNames = new Set<string>();
  const knownTypeIds = new Set<string>();
  for (const n of nodes) {
    if (n.type === "types" && Array.isArray(n.data?.types)) {
      for (const t of n.data.types) {
        if (typeof t.id === "string" && t.id) knownTypeIds.add(t.id);
        if (typeof t.name === "string" && t.name.trim()) {
          knownTypeNames.add(t.name.trim().toLowerCase());
        }
      }
    } else if (n.type === "entity" || n.type === "redis_schema" || n.type === "redis-cache") {
      knownTypeIds.add(`type-entity-${n.id}`);
      const lbl = String(n.data?.label || "").trim().toLowerCase();
      const tbl = String(n.data?.tableName || "").trim().toLowerCase();
      if (lbl) knownTypeNames.add(lbl);
      if (tbl) {
        knownTypeNames.add(tbl);
        if (tbl.endsWith("s") && tbl.length > 3) knownTypeNames.add(tbl.slice(0, -1));
      }
    }
  }
  const hasAnyTypedContractRegistry =
    knownTypeNames.size > 0 || knownTypeIds.size > 0;
  const isUntypedGeneric = (rawType: unknown): boolean => {
    if (typeof rawType !== "string") return false;
    const base = rawType.trim().replace(/\[\]$/, "").trim().toLowerCase();
    return UNTYPED_GENERIC_STATE_TYPES.has(base);
  };
  const isResolvableStateType = (rawType: unknown, customTypeId: unknown): boolean => {
    if (typeof customTypeId === "string" && knownTypeIds.has(customTypeId)) return true;
    if (typeof rawType !== "string" || !rawType.trim()) return true;
    const base = rawType.trim().replace(/\[\]$/, "").trim();
    const lower = base.toLowerCase();
    if (UNTYPED_GENERIC_STATE_TYPES.has(lower)) return false;
    if (
      PRIMITIVE_OR_BUILTIN_STATE_TYPES.has(lower) ||
      /^record<|[\s|&{}<>()=>]/.test(base)
    ) {
      return true;
    }
    return !hasAnyTypedContractRegistry || knownTypeNames.has(lower);
  };

  for (const n of nodes) {
    if (n.type === "state_store" && Array.isArray(n.data?.fields)) {
      for (const f of n.data.fields) {
        if (isUntypedGeneric(f.type)) {
          warnings.push(
            `StateStore "${n.id}" field "${f.name || "unnamed"}" uses untyped "${f.type}"; select an existing \`TypesNode\` / DB entity type (\`type-entity-<id>\`) or create one via \`upsert_types_node\`.`,
          );
        } else if (!isResolvableStateType(f.type, f.customTypeId)) {
          warnings.push(
            `StateStore "${n.id}" field "${f.name || "unnamed"}" uses non-primitive type "${f.type}" that is missing from \`TypesNode\` / SchemaView entities; define it via \`upsert_types_node\` or reference an existing entity type.`,
          );
        }
      }
    }
    if (n.type === "webPage" && Array.isArray(n.data?.sections)) {
      for (const sec of n.data.sections) {
        for (const st of sec.stateObjects || []) {
          if (isUntypedGeneric(st.type)) {
            warnings.push(
              `WebPage "${n.id}" section "${sec.name || sec.id}" state "${st.name || "unnamed"}" uses untyped "${st.type}"; select an existing \`TypesNode\` / DB entity type or create one via \`upsert_types_node\`.`,
            );
          } else if (!isResolvableStateType(st.type, st.customTypeId)) {
            warnings.push(
              `WebPage "${n.id}" section "${sec.name || sec.id}" state "${st.name || "unnamed"}" uses non-primitive type "${st.type}" not found in \`TypesNode\` or SchemaView entities; define it via \`upsert_types_node\`.`,
            );
          }
          const linkedStoreId =
            typeof st.storeId === "string" && st.storeId
              ? st.storeId
              : typeof st.storeNodeId === "string" && st.storeNodeId
                ? st.storeNodeId
                : undefined;
          const linkedStore = linkedStoreId
            ? nodes.find((sn) => sn.id === linkedStoreId && sn.type === "state_store")
            : undefined;
          if (!linkedStore) {
            warnings.push(
              `WebPage "${n.id}" section "${sec.name || sec.id}" state "${st.name || "unnamed"}" is missing a backing \`StateStoreNode\` (create/update a \`state_store\` via \`upsert_state_store\` or \`upsert_web_page_section\` and bind it).`,
            );
          } else if (st.id && sec.id) {
            const expectedTargetHandle = `section-state-in-${sec.id}-${st.id}`;
            const hasSubEdge = edges.some(
              (e) =>
                e.source === linkedStore.id &&
                e.target === n.id &&
                e.targetHandle === expectedTargetHandle,
            );
            if (!hasSubEdge) {
              warnings.push(
                `WebPage "${n.id}" section "${sec.name || sec.id}" state "${st.name || st.id}" is missing subscription edge from \`StateStoreNode\` "${linkedStore.id}" (\`store-field-out-...\` -> \`${expectedTargetHandle}\`).`,
              );
            }
            const storeFields = Array.isArray(linkedStore.data?.fields)
              ? linkedStore.data.fields
              : [];
            const targetFieldId = st.fieldId || st.storeFieldId;
            const matchedStoreField = targetFieldId
              ? storeFields.find((f) => f.id === targetFieldId)
              : storeFields.find(
                (f) =>
                  String(f.name || "").trim().toLowerCase() ===
                  String(st.name || "").trim().toLowerCase(),
              );
            if (matchedStoreField) {
              const stType = String(st.type || "").trim().toLowerCase();
              const sfType = String(matchedStoreField.type || "").trim().toLowerCase();
              if (stType && sfType && stType !== sfType) {
                warnings.push(
                  `WebPage "${n.id}" section "${sec.name || sec.id}" state "${st.name || st.id}" has type "${st.type}" which mismatches backing StateStore "${linkedStore.id}" field "${matchedStoreField.name}" ("${matchedStoreField.type}").`,
                );
              }
            }
          }
        }
        for (const comp of sec.componentBindings || []) {
          const pm = comp.propMappings as Record<string, unknown> | undefined;
          const expectedCustomType =
            comp.componentType === "chat"
              ? "ChatMessage"
              : comp.componentType === "sidebar" || comp.componentType === "topbar"
                ? "NavItem"
                : undefined;
          if (!expectedCustomType) continue;
          const boundStateName =
            comp.componentType === "chat"
              ? (typeof pm?.chatMessagesBinding === "string" && pm.chatMessagesBinding.trim()) ||
              comp.valueStateName
              : (typeof pm?.sidebarNavBinding === "string" && pm.sidebarNavBinding.trim()) ||
              comp.valueStateName;
          if (!boundStateName) continue;
          const boundState = (sec.stateObjects || []).find(
            (st) =>
              (comp.valueStateId && st.id === comp.valueStateId) ||
              String(st.name || "").trim().toLowerCase() === boundStateName.trim().toLowerCase(),
          );
          if (boundState) {
            const baseType = String(boundState.type || "").trim().replace(/\[\]$/, "").toLowerCase();
            if (baseType !== expectedCustomType.toLowerCase()) {
              warnings.push(
                `WebPage "${n.id}" section "${sec.name || sec.id}" component "${comp.name || comp.componentType}" binds "${boundStateName}" with type "${boundState.type || "unknown"}", expected "${expectedCustomType}[]".`,
              );
            }
          }
        }
        const pageLabel = String(n.data?.route || n.data?.label || n.id);
        warnings.push(
          ...auditSectionActionTriggersAndNaming({
            pageLabel,
            pageId: n.id,
            sectionName: String(sec.name || sec.id || "Main Content"),
            actions: sec.actions || [],
            componentBindings: sec.componentBindings || [],
            checkNamingConvention: false,
          }),
        );
        for (const act of sec.actions || []) {
          if (Array.isArray(act.actionSteps) && act.actionSteps.length > 0) {
            const stepMismatches = getActionStepTypeMismatches(
              act.actionSteps,
              nodes,
              {
                sectionId: sec.id,
                sectionName: sec.name,
                actionId: act.id,
                actionName: act.name,
                localHooks: sec.localHooks as HookItem[] | undefined,
                endpoints,
              },
            );
            for (const mismatch of stepMismatches) {
              warnings.push(`WebPage "${n.id}": ${mismatch.message}`);
            }
          }
          for (const step of act.actionSteps || []) {
            if (step.type === "define_hook") {
              warnings.push(
                `WebPage "${n.id}" action "${act.name || "action"}" uses \`define_hook\`, which is only valid inside a \`HookNode\` \`custom\` hook's \`actionSteps[]\`; use \`section.localHooks[]\` or \`page.localHooks[]\` instead.`,
              );
              continue;
            }
            if (step.type === "hook_call") {
              const hookNodeId = typeof step.hookNodeId === "string" ? step.hookNodeId : "";
              const hookId = typeof step.hookId === "string" ? step.hookId : "";
              if (hookNodeId.startsWith("local:section:")) {
                const targetSecId = hookNodeId.slice("local:section:".length);
                const targetSec = (n.data.sections || []).find((s) => s.id === targetSecId);
                const localHooks = Array.isArray(targetSec?.localHooks) ? targetSec.localHooks : [];
                if (!targetSec || (hookId && !localHooks.some((h) => h.id === hookId))) {
                  warnings.push(
                    `WebPage "${n.id}" action "${act.name || "action"}" \`hook_call\` references missing section local hook "${step.hookName || hookId || hookNodeId}".`,
                  );
                }
              } else if (hookNodeId.startsWith("local:page:")) {
                const targetPageId = hookNodeId.slice("local:page:".length);
                const targetPage = nodes.find((pn) => pn.id === targetPageId && pn.type === "webPage");
                const pageHooks = Array.isArray(targetPage?.data?.localHooks)
                  ? targetPage.data.localHooks
                  : [];
                if (!targetPage || (hookId && !pageHooks.some((h) => h.id === hookId))) {
                  warnings.push(
                    `WebPage "${n.id}" action "${act.name || "action"}" \`hook_call\` references missing page local hook "${step.hookName || hookId || hookNodeId}".`,
                  );
                }
              } else if (hookNodeId) {
                const hookNode = nodes.find((hn) => hn.id === hookNodeId && hn.type === "hook");
                const hooks = Array.isArray(hookNode?.data?.reactHooks) ? hookNode.data.reactHooks : [];
                if (!hookNode || (hookId && !hooks.some((h) => h.id === hookId))) {
                  warnings.push(
                    `WebPage "${n.id}" action "${act.name || "action"}" \`hook_call\` references missing HookNode "${hookNodeId}" / hook "${step.hookName || hookId}".`,
                  );
                }
              }
              if (step.hookCallMode === "setter" && !step.hookSetterName) {
                warnings.push(
                  `WebPage "${n.id}" action "${act.name || "action"}" \`hook_call\` (setter mode) is missing \`hookSetterName\`.`,
                );
              }
              if (step.hookCallMode === "dispatch" && !step.hookActionName) {
                warnings.push(
                  `WebPage "${n.id}" action "${act.name || "action"}" \`hook_call\` (dispatch mode) is missing \`hookActionName\`.`,
                );
              }
              if (
                step.hookValueSource &&
                typeof step.hookValueSource === "object" &&
                (step.hookValueSource as Record<string, unknown>).kind === "event_target" &&
                !String((step.hookValueSource as Record<string, unknown>).propPath || "").trim()
              ) {
                warnings.push(
                  `WebPage "${n.id}" action "${act.name || "action"}" \`hook_call\` has an \`event_target\` source missing \`propPath\`.`,
                );
              }
              continue;
            }
            if (step.type !== "state_mutation") continue;
            if (step.stateTargetKind === "store" || step.stateStoreNodeId) {
              const store = step.stateStoreNodeId
                ? nodes.find((sn) => sn.id === step.stateStoreNodeId && sn.type === "state_store")
                : undefined;
              if (!store) {
                warnings.push(
                  `WebPage "${n.id}" action "${act.name || "action"}" has a \`state_mutation\` referencing missing \`stateStoreNodeId\` "${step.stateStoreNodeId || ""}".`,
                );
              } else if (
                step.stateKey &&
                Array.isArray(store.data?.fields) &&
                !store.data.fields.some(
                  (f) => String(f.name || "").trim() === String(step.stateKey).trim(),
                )
              ) {
                warnings.push(
                  `WebPage "${n.id}" action "${act.name || "action"}" mutates missing key "${step.stateKey}" on \`state_store\` "${store.id}".`,
                );
              }
            }
          }
        }

        // Validate section hookRefs (shared App/Zone HookNodes) and section localHooks
        for (const ref of sec.hookRefs || []) {
          const hookNode = nodes.find((hn) => hn.id === ref.hookNodeId && hn.type === "hook");
          if (!hookNode) {
            warnings.push(
              `WebPage "${n.id}" section "${sec.name || sec.id}" \`hookRefs\` references missing HookNode "${ref.hookNodeId}".`,
            );
            continue;
          }
          const access = isHookNodeAccessibleToPage(hookNode, n, nodes, edges);
          if (!access.allowed) {
            warnings.push(
              `WebPage "${n.id}" section "${sec.name || sec.id}" \`hookRefs\` "${ref.hookName || ref.hookId}" violates scope: ${access.reason}`,
            );
            continue;
          }
          const reactHooks = Array.isArray(hookNode.data?.reactHooks)
            ? (hookNode.data.reactHooks as HookItem[])
            : [];
          const matchedHook = reactHooks.find((h) => h.id === ref.hookId);
          if (!matchedHook) {
            warnings.push(
              `WebPage "${n.id}" section "${sec.name || sec.id}" \`hookRefs\` references missing hook "${ref.hookName || ref.hookId}" on HookNode "${hookNode.id}".`,
            );
            continue;
          }
          if (sec.id) {
            const expectedSource = getHookOutHandle(matchedHook.id);
            const expectedTarget = getSectionHookInHandle(sec.id, matchedHook.id);
            const hasEdge = edges.some(
              (e) =>
                e.source === hookNode.id &&
                e.target === n.id &&
                e.sourceHandle === expectedSource &&
                (e.targetHandle === expectedTarget || e.targetHandle === "page-in"),
            );
            if (!hasEdge) {
              warnings.push(
                `WebPage "${n.id}" section "${sec.name || sec.id}" hookRef "${matchedHook.name}" is missing \`hook-reference\` edge from HookNode "${hookNode.id}" (\`${expectedSource}\` -> \`${expectedTarget}\`).`,
              );
            }
          }
        }

        const secLocalHooks = Array.isArray(sec.localHooks) ? sec.localHooks : [];
        for (const lh of secLocalHooks) {
          if (!canUseHookInScope(lh.hookType, "section")) {
            warnings.push(
              `WebPage "${n.id}" section "${sec.name || sec.id}" localHook "${lh.name}" (${lh.hookType}) is not allowed at section scope.`,
            );
          }
        }
        if (
          sec.renderMode === "server" &&
          secLocalHooks.some((lh) => isClientOnlyHook(lh.hookType))
        ) {
          warnings.push(
            `WebPage "${n.id}" section "${sec.name || sec.id}" uses client-only localHooks while \`renderMode\` is "server" (set \`renderMode: "client"\`).`,
          );
        }
      }

      for (const ph of Array.isArray(n.data?.localHooks) ? n.data.localHooks : []) {
        if (!canUseHookInScope(ph.hookType, "page")) {
          warnings.push(
            `WebPage "${n.id}" page-level localHook "${ph.name}" (${ph.hookType}) is not allowed at page scope.`,
          );
        }
      }

      if (n.data?.studioRoot) {
        for (const m of getStudioTreeMismatches(
          n.data.studioRoot as StudioFrameNode,
          n.data.sections ?? [],
          nodes,
          Array.isArray(n.data?.localHooks)
            ? (n.data.localHooks as HookItem[])
            : undefined,
        )) {
          warnings.push(`WebPage "${n.id}": ${m.message}`);
        }
      }

      const authPollution = detectAuthPageDomainPollution({
        page: n,
        stateNames: (n.data?.sections ?? []).flatMap((sec) =>
          (sec.stateObjects ?? []).map((st) => String(st.name || "")),
        ),
        hookNames: [
          ...(Array.isArray(n.data?.localHooks) ? n.data.localHooks.map((h) => String(h.name || "")) : []),
          ...(n.data?.sections ?? []).flatMap((sec) =>
            Array.isArray(sec.localHooks) ? sec.localHooks.map((h) => String(h.name || "")) : [],
          ),
        ],
        actionNames: (n.data?.sections ?? []).flatMap((sec) =>
          (sec.actions ?? []).map((act) => String(act.name || "")),
        ),
        componentTypes: (n.data?.sections ?? []).flatMap((sec) =>
          (sec.componentBindings ?? []).map((cb) => String(cb.componentType || "")),
        ),
        actionStepTypes: (n.data?.sections ?? []).flatMap((sec) =>
          (sec.actions ?? []).flatMap((act) =>
            (act.actionSteps ?? []).map((st) => String((st as { type?: unknown }).type || "")),
          ),
        ),
      });
      if (!authPollution.ok) {
        warnings.push(authPollution.message);
      }

      if (isAuthRoutePage(n)) {
        const authSections = n.data?.sections ?? [];
        const hasAuthAction = authSections.some((sec) =>
          (sec.actions ?? []).some((act) =>
            (act.actionSteps ?? []).some(
              (st) => (st as { type?: unknown }).type === "auth",
            ),
          ),
        );
        const hasCustomBindingsOrState = authSections.some(
          (sec) =>
            (sec.componentBindings?.length ?? 0) > 0 ||
            (sec.localHooks?.length ?? 0) > 0 ||
            (sec.stateObjects?.length ?? 0) > 0,
        );
        if (hasCustomBindingsOrState && !hasAuthAction) {
          const authPageLabel = String(n.data?.route || n.data?.label || n.id);
          warnings.push(
            `Auth WebPage "${authPageLabel}" (${n.id}) defines section UI/state/hooks without any \`type: "auth"\` action (\`signInWithEmail\`, \`signUpWithEmail\`, \`signInSocial\`). Configure a declarative \`type: "auth"\` submit action via \`upsert_web_page_section\` or \`add_web_page_action\` (and remove stray non-auth hooks) so login/signup actually submits to Better Auth.`,
          );
        }
        warnings.push(...auditAuthWebPageStructure(n));
      }
    }
    if (n.type === "hook") {
      const hookScope = n.data?.scope === "app" ? "app" : "zone";
      if (hookScope === "zone" && !n.data?.zoneId) {
        warnings.push(
          `HookNode "${n.id}" has \`scope: "zone"\` without a \`zoneId\`; set \`zoneId\` or switch to \`scope: "app"\`.`,
        );
      }
      const reactHooks = Array.isArray(n.data?.reactHooks)
        ? (n.data.reactHooks as HookItem[])
        : [];
      for (const h of reactHooks) {
        if (!canUseHookInScope(h.hookType, hookScope)) {
          warnings.push(
            `HookNode "${n.id}" (${hookScope} scope) contains component-local hook "${h.name}" (${h.hookType}) which is disallowed at ${hookScope} scope; move it to WebPage or PageSection \`localHooks\`.`,
          );
        } else if (isTrivialStateWrapperHook(h)) {
          warnings.push(
            `HookNode "${n.id}" (${hookScope} scope) contains unnecessary simple state wrapper "${h.name}" (no custom steps/code/prompt/actions); replace it with a built-in \`useState\` hook inside WebPage or PageSection \`localHooks\`.`,
          );
        }
        if (Array.isArray(h.actionSteps) && h.actionSteps.length > 0) {
          const stepRes = validateHookActionSteps(
            h.hookType,
            h.actionSteps as ReadonlyArray<Record<string, unknown>>,
          );
          if (!stepRes.ok) {
            warnings.push(`HookNode "${n.id}" hook "${h.name}": ${stepRes.error}`);
          }
        }
      }
    }
  }

  // 9. Enforce WebSocketNode connection-first, flow (client emit -> server listen -> server emit -> client listen), and room ID rules
  const wsNodes = nodes.filter((n) => n.type === "websocket");
  for (const ws of wsNodes) {
    const wsData = ws.data;
    const attachMode = wsData?.attachMode === "standalone" ? "standalone" : "attach";
    const hostServiceNodeId =
      typeof wsData?.hostServiceNodeId === "string" ? wsData.hostServiceNodeId : undefined;
    const serverConfig = wsData?.serverConfig;
    const clientConfig = wsData?.clientConfig;
    const emitters = Array.isArray(wsData?.emitters) ? wsData.emitters : [];
    const listeners = Array.isArray(wsData?.listeners) ? wsData.listeners : [];
    const clientEmitters = Array.isArray(wsData?.clientEmitters) ? wsData.clientEmitters : [];
    const clientListeners = Array.isArray(wsData?.clientListeners) ? wsData.clientListeners : [];

    // 9a. Connection must be established before emitting/listening
    if (attachMode === "attach") {
      const hostSvc = hostServiceNodeId
        ? nodes.find((n) => n.id === hostServiceNodeId && n.type === "service")
        : undefined;
      if (!hostSvc) {
        warnings.push(
          `WebSocketNode "${ws.id}" is in attach mode without a valid \`hostServiceNodeId\`; attach it to a ServiceNode before emitting or listening.`,
        );
      } else {
        for (const ls of listeners) {
          const lsId = String(ls.id || "");
          if (!lsId) continue;
          const hasHostListenerEdge = edges.some(
            (e) =>
              e.source === ws.id &&
              e.sourceHandle === `${WEBSOCKET_HANDLE_PREFIXES.LISTEN_OUT}${lsId}` &&
              e.target === hostSvc.id &&
              (e.targetHandle === `${WEBSOCKET_HANDLE_PREFIXES.SERVICE_WS_LISTENER_IN}${ws.id}-${lsId}` ||
                String(e.targetHandle || "").startsWith("endpoint-in-")),
          );
          if (!hasHostListenerEdge) {
            warnings.push(
              `WebSocketNode "${ws.id}" server listener "${String(ls.name || lsId)}" is missing edge \`${WEBSOCKET_HANDLE_PREFIXES.LISTEN_OUT}${lsId}\` -> ServiceNode "${hostSvc.id}" (\`${WEBSOCKET_HANDLE_PREFIXES.SERVICE_WS_LISTENER_IN}${ws.id}-${lsId}\`).`,
            );
          }
        }
      }
    } else if (!wsData?.port) {
      warnings.push(
        `WebSocketNode "${ws.id}" is in standalone mode without a \`port\` configured.`,
      );
    }

    if ((emitters.length > 0 || listeners.length > 0) && serverConfig?.enabled === false) {
      warnings.push(
        `WebSocketNode "${ws.id}" defines server emitters/listeners while \`serverConfig.enabled\` is false.`,
      );
    }
    if ((clientEmitters.length > 0 || clientListeners.length > 0) && clientConfig?.enabled === false) {
      warnings.push(
        `WebSocketNode "${ws.id}" defines client emitters/listeners while \`clientConfig.enabled\` is false.`,
      );
    }
    if ((clientEmitters.length > 0 || clientListeners.length > 0) && clientConfig?.enabled !== false) {
      const hasWebPageClientEdge = edges.some(
        (e) =>
          (e.target === ws.id &&
            String(e.targetHandle || "").startsWith(WEBSOCKET_HANDLE_PREFIXES.CLIENT_EMIT_IN)) ||
          (e.source === ws.id &&
            String(e.sourceHandle || "").startsWith(WEBSOCKET_HANDLE_PREFIXES.CLIENT_LISTEN_OUT)),
      );
      if (!hasWebPageClientEdge) {
        warnings.push(
          `WebSocketNode "${ws.id}" defines client emitters/listeners (\`clientEnabled: true\`) but has no edge connecting any WebPageNode (\`ws-client-emit-in-*\` / \`ws-client-listen-out-*\`).`,
        );
      }
    }

    // 9b. Flow enforcement: client emit -> server listen -> server emit -> client listen
    for (const ce of clientEmitters) {
      const ceId = String(ce.id || "");
      const ceName = String(ce.name || ("eventName" in ce ? ce.eventName : "") || "").trim();
      const hasMatchingServerListener =
        listeners.some(
          (ls) =>
            (ceId && ls.sourceEmitterId === ceId) ||
            (ceName &&
              String(ls.name || ls.eventName || "").trim().toLowerCase() ===
              ceName.toLowerCase()),
        ) ||
        edges.some(
          (e) =>
            e.source === ws.id &&
            e.sourceHandle === `ws-client-emit-out-${ceId}` &&
            e.target === ws.id &&
            String(e.targetHandle || "").startsWith("ws-listen-in-"),
        );
      if (ceName && !hasMatchingServerListener) {
        warnings.push(
          `WebSocketNode "${ws.id}" client emitter "${ceName}" has no matching server listener in \`listeners[]\` to handle it (required flow: client emit -> server listen -> server emit -> client listen).`,
        );
      }
    }

    for (const ls of listeners) {
      if (ls.sourceEmitterId) {
        const foundCe = clientEmitters.some((ce) => ce.id === ls.sourceEmitterId);
        if (!foundCe) {
          warnings.push(
            `WebSocketNode "${ws.id}" server listener "${String(ls.name || ls.id || "")}" references missing client emitter "${String(ls.sourceEmitterId)}".`,
          );
        }
      }
      if (Array.isArray(ls.pipelineSteps)) {
        for (const step of flattenAllPipelineSteps(ls.pipelineSteps)) {
          const hydratedNodes = hydrateEntityDbOperationsForValidation(nodes);
          const issues = getStepValidationIssues(step, hydratedNodes);
          if (issues.length > 0) {
            warnings.push(
              `WebSocketNode "${ws.id}" listener "${String(ls.name || ls.id || "")}" step "${step.name || step.type}" has invalid/missing mapping(s): ${issues.join("; ")}`,
            );
          }
        }
      }
    }

    for (const cl of clientListeners) {
      if (cl.sourceEmitterId) {
        const foundSrvEm = emitters.some((em) => em.id === cl.sourceEmitterId);
        if (!foundSrvEm) {
          warnings.push(
            `WebSocketNode "${ws.id}" client listener "${String(cl.name || cl.id || "")}" references missing server emitter "${String(cl.sourceEmitterId)}".`,
          );
        }
      }
      if (Array.isArray(cl.pipelineSteps)) {
        for (const step of flattenAllPipelineSteps(cl.pipelineSteps)) {
          const hydratedNodes = hydrateEntityDbOperationsForValidation(nodes);
          const issues = getStepValidationIssues(step, hydratedNodes);
          if (issues.length > 0) {
            warnings.push(
              `WebSocketNode "${ws.id}" client listener "${String(cl.name || cl.id || "")}" step "${step.name || step.type}" has invalid/missing mapping(s): ${issues.join("; ")}`,
            );
          }
        }
      }
    }

    // 9c. Room ID enforcement for room-scoped events & actions
    const checkRoomRequirement = (
      item: WebSocketEmitterItem,
      kind: "server emitter" | "client emitter",
    ) => {
      const sio = isObjectRecord(item.socketIo) ? item.socketIo : {};
      const delivery = isObjectRecord(item.deliveryOptions) ? item.deliveryOptions : {};
      const action = String(
        sio.action ||
        item.action ||
        "emit",
      );
      const isRoomAction =
        action === "join" ||
        action === "leave" ||
        action === "socketsJoin" ||
        action === "socketsLeave";
      const targetsRoom =
        ("broadcastTo" in sio && sio.broadcastTo === "room") ||
        ("target" in delivery && delivery.target === "room") ||
        Array.isArray(item.rooms) ||
        Array.isArray(item.exceptRooms);

      if (!isRoomAction && !targetsRoom) return;

      const itemRooms = Array.isArray(item.rooms)
        ? item.rooms.filter((r): r is string => typeof r === "string" && r.trim().length > 0)
        : [];
      const sioRooms = Array.isArray(sio.rooms)
        ? sio.rooms.filter((r): r is string => typeof r === "string" && r.trim().length > 0)
        : [];
      const hasRoomsSource =
        (typeof sio.roomsSource === "string" && sio.roomsSource.trim().length > 0) ||
        isObjectRecord(sio.roomsSource);
      const payloadFields = Array.isArray(item.payloadSchema?.fields)
        ? item.payloadSchema.fields
        : [];
      const hasRoomPayloadField = payloadFields.some((f) =>
        /^(?:room|roomid|room_id|channelid|channel_id)$/i.test(String(f.name || "").trim()),
      );

      if (
        itemRooms.length === 0 &&
        sioRooms.length === 0 &&
        !hasRoomsSource &&
        !hasRoomPayloadField
      ) {
        warnings.push(
          `WebSocketNode "${ws.id}" ${kind} "${String(item.name || item.id || action)}" uses room-scoped action "${action}" without maintaining a room ID (set \`rooms[]\`, \`socketIo.roomsSource\`, or a \`roomId\` payload field).`,
        );
      }
    };

    for (const em of emitters) checkRoomRequirement(em, "server emitter");
    for (const ce of clientEmitters) checkRoomRequirement(ce, "client emitter");
  }

  // 9d. WebPageNode WebSocket connection-first & edge wiring checks
  for (const page of nodes.filter((n) => n.type === "webPage")) {
    const pageData = page.data;
    const wsEnabled = pageData?.websocketEnabled === true;
    const wsListeners = Array.isArray(pageData?.websocketListeners)
      ? pageData.websocketListeners
      : [];
    const sectionsForWsCheck = Array.isArray(pageData?.sections) ? pageData.sections : [];
    const hasWsEmitStep = sectionsForWsCheck.some((sec) =>
      (sec.actions || []).some((act) =>
        (Array.isArray(act.actionSteps) ? act.actionSteps : []).some(
          (st) => st.type === "websocket_emit",
        ),
      ),
    );
    if (wsEnabled && wsListeners.length === 0 && !hasWsEmitStep) {
      warnings.push(
        `WebPage "${page.id}" has \`websocketEnabled: true\` but no \`websocketListeners[]\` or \`websocket_emit\` action steps wired to a WebSocketNode.`,
      );
    }

    for (const wl of wsListeners) {
      const wlId = String(wl.id || "");
      const wsId = typeof wl.websocketNodeId === "string" ? wl.websocketNodeId : "";
      const targetListenerId =
        typeof wl.websocketListenerId === "string" ? wl.websocketListenerId : "";
      if (!wsEnabled) {
        warnings.push(
          `WebPage "${page.id}" subscribes to WebSocket listener "${String(wl.eventName || wlId)}" but \`websocketEnabled\` is not true.`,
        );
      }
      const wsNode = wsId ? wsNodes.find((n) => n.id === wsId) : undefined;
      if (!wsNode) {
        warnings.push(
          `WebPage "${page.id}" WebSocket listener "${wlId}" references missing WebSocketNode "${wsId}".`,
        );
      } else {
        const clientListeners = Array.isArray(wsNode.data?.clientListeners)
          ? wsNode.data.clientListeners
          : [];
        if (targetListenerId && !clientListeners.some((c) => c.id === targetListenerId)) {
          warnings.push(
            `WebPage "${page.id}" WebSocket listener "${wlId}" references missing \`clientListeners[]\` item "${targetListenerId}" on WebSocketNode "${wsId}".`,
          );
        }
        if (wlId && targetListenerId) {
          const hasEdge = edges.some(
            (e) =>
              e.source === wsId &&
              e.sourceHandle === `${WEBSOCKET_HANDLE_PREFIXES.CLIENT_LISTEN_OUT}${targetListenerId}` &&
              e.target === page.id &&
              e.targetHandle === `${WEBSOCKET_HANDLE_PREFIXES.PAGE_WS_LISTENER_IN}${wlId}`,
          );
          if (!hasEdge) {
            warnings.push(
              `WebPage "${page.id}" is missing edge from WebSocketNode "${wsId}" (\`${WEBSOCKET_HANDLE_PREFIXES.CLIENT_LISTEN_OUT}${targetListenerId}\`) -> \`${WEBSOCKET_HANDLE_PREFIXES.PAGE_WS_LISTENER_IN}${wlId}\`.`,
            );
          }
        }
      }
    }

    const sections = Array.isArray(pageData?.sections) ? pageData.sections : [];
    for (const sec of sections) {
      const rtcNodes = nodes.filter((n) => n.type === "webrtc");
      const rtcEnabled = Boolean(pageData?.webrtcEnabled);
      for (const act of sec.actions || []) {
        const actId = String(act.id || "");
        const steps = Array.isArray(act.actionSteps) ? act.actionSteps : [];
        for (const st of steps) {
          if (st.type === "websocket_emit") {
            if (!wsEnabled) {
              warnings.push(
                `WebPage "${page.id}" action "${String(act.name || actId)}" emits over WebSocket without \`websocketEnabled: true\` (connection must be established first).`,
              );
            }
            const wsId = typeof st.websocketNodeId === "string" ? st.websocketNodeId : "";
            const emId = typeof st.websocketEmitterId === "string" ? st.websocketEmitterId : "";
            const wsNode = wsId ? wsNodes.find((n) => n.id === wsId) : undefined;
            if (!wsNode || !emId) {
              warnings.push(
                `WebPage "${page.id}" action "${String(act.name || actId)}" has \`websocket_emit\` missing a valid \`websocketNodeId\` or \`websocketEmitterId\`.`,
              );
            } else {
              const hasEdge = edges.some(
                (e) =>
                  e.source === page.id &&
                  e.sourceHandle === getWebPageActionOutHandle(actId) &&
                  e.target === wsId &&
                  e.targetHandle === `ws-client-emit-in-${emId}`,
              );
              if (!hasEdge) {
                warnings.push(
                  `WebPage "${page.id}" action "${String(act.name || actId)}" is missing edge \`events-${actId}\` -> WebSocketNode "${wsId}" (\`ws-client-emit-in-${emId}\`).`,
                );
              }
            }
          } else if (st.type === "webrtc_emit") {
            if (!rtcEnabled) {
              warnings.push(
                `WebPage "${page.id}" action "${String(act.name || actId)}" emits over WebRTC without \`webrtcEnabled: true\` (peer connection must be established first).`,
              );
            }
            const rtcId = typeof st.webrtcNodeId === "string" ? st.webrtcNodeId : "";
            const emId = typeof st.webrtcEmitterId === "string" ? st.webrtcEmitterId : "";
            const rtcNode = rtcId ? rtcNodes.find((n) => n.id === rtcId) : undefined;
            if (!rtcNode || !emId) {
              warnings.push(
                `WebPage "${page.id}" action "${String(act.name || actId)}" has \`webrtc_emit\` missing a valid \`webrtcNodeId\` or \`webrtcEmitterId\`.`,
              );
            } else {
              const hasEdge = edges.some(
                (e) =>
                  e.source === page.id &&
                  e.sourceHandle === getWebPageActionOutHandle(actId) &&
                  e.target === rtcId &&
                  e.targetHandle === `webrtc-client-emit-in-${emId}`,
              );
              if (!hasEdge) {
                warnings.push(
                  `WebPage "${page.id}" action "${String(act.name || actId)}" is missing edge \`events-${actId}\` -> WebRtcNode "${rtcId}" (\`webrtc-client-emit-in-${emId}\`).`,
                );
              }
            }
          }
        }
      }
    }
  }

  return warnings;
}

const WEBPAGE_OR_AUTH_TOOL_RE =
  /^(?:upsert_web_page|upsert_web_page_section|add_web_page_action|upsert_web_page_action|remove_web_page_action|rename_web_page_action|upsert_web_page_hook|remove_web_page_hook|upsert_web_page_component|remove_web_page_component|upsert_web_page_state|upsert_custom_hook|connect_hook_edge|design_web_app_and_pages|upsert_web_app|manage_web_app_zone|connect_web_page_to_zone|configure_auth|upsert_auth_node|upsert_payments_node|upsert_email_node)$/;

export function filterAuditWarningsForDirectEdit(
  warnings: string[],
  options: {
    isWebPageOrAuthEdit: boolean;
  },
): string[] {
  return warnings.filter((w) => {
    if (
      w.includes("Service node") ||
      w.includes("Global transformer") ||
      w.includes("unmapped `db_operation`") ||
      w.includes("has invalid/missing mapping(s):") ||
      w.includes("is missing an edge from") ||
      w.includes("`email_send` pipeline step") ||
      w.includes("WebSocketNode") ||
      w.includes("websocketEnabled") ||
      w.includes("websocket_emit") ||
      w.includes("WebSocket listener") ||
      w.includes("WebRtcNode") ||
      w.includes("webrtcEnabled") ||
      w.includes("webrtc_emit") ||
      w.includes("WebRTC listener") ||
      w.includes("requires authentication (`requireAuth` / `auth_verify`)") ||
      w.includes("no `auth` node (BetterAuth) exists") ||
      w.includes("uses an `/api/*` path") ||
      w.includes("duplicates Better Auth's built-in") ||
      w.includes("HookNode") ||
      w.includes("`hookRefs`") ||
      w.includes("`hook_call`") ||
      w.includes("localHooks") ||
      w.includes("placeholder or built-in `api_call` route") ||
      w.includes("unconfigured `api_call` step") ||
      w.includes("duplicate `") ||
      w.includes("no `input` component bindings") ||
      w.includes("updates a field/state value")
    ) {
      return true;
    }
    if (!options.isWebPageOrAuthEdit) return false;
    return (
      w.includes("has protected zones") ||
      w.includes("requires authentication (protected zones") ||
      w.includes("Protected WebPage") ||
      w.includes("Authentication WebPage") ||
      w.includes("role-gated pages") ||
      w.includes("org-gated pages") ||
      w.includes("not connected to any WebApp zone handle") ||
      w.includes("WebPage node(s) but no") ||
      w.includes("redirects to") ||
      w.includes("missing redirect route(s)") ||
      w.includes("enables email-based auth")
    );
  });
}

export function isWebPageOrAuthToolBatch(toolNames: string[]): boolean {
  return toolNames.some((name) => WEBPAGE_OR_AUTH_TOOL_RE.test(name));
}
