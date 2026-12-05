import { getEndpointInHandle, getWebPageActionOutHandle } from "@workspace/canvas";
import {
  findMatchingServiceEndpointForApiCall,
  snapshotToCanvasRecords,
} from "../../tools";
import {
  findUnmappedDbOperationArgs,
  type PipelineStepLike,
} from "../../tools/dbOperationBindings";
import { detectWebAppServiceConfusion, fetchCanvasElements } from "../../utils";

interface ParsedZoneInfo {
  id: string;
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
      handleId: typeof item.handleId === "string" ? item.handleId : undefined,
      accessType: item.accessType,
      redirects: Object.keys(redirects).length > 0 ? redirects : undefined,
    });
  }
  return zones;
}

/**
 * Deterministically audits GraphView & SchemaView canvas invariants (orphan global transformers,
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

  // 2. Check WebApp protected zones without AuthNode
  for (const app of nodes.filter((n) => n.type === "webApp")) {
    const zones = readZonesFromData(app.data?.zones);
    const hasProtectedZone = zones.some((z) => z.accessType === "protected");
    const hasAuthEdge = edges.some(
      (e) =>
        (e.target === app.id && nodes.find((n) => n.id === e.source)?.type === "auth") ||
        (e.source === app.id && nodes.find((n) => n.id === e.target)?.type === "auth"),
    );
    if (hasProtectedZone && !app.data?.authNodeId && !hasAuthEdge) {
      warnings.push(
        `WebApp "${app.id}" has protected zones but no connected \`auth\` node (\`auth-out\` -> \`auth-in\`).`,
      );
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
      if (pageProtected && zone.accessType === "public") {
        warnings.push(
          `Protected WebPage "${page.id}" (${page.data?.route || page.data?.label}) is wired to public zone "${zone.id}"; wire it to a protected zone handle instead.`,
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
          const matchedEp = findMatchingServiceEndpointForApiCall(step, nodes, endpoints);
          if (!matchedEp) continue;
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
              `WebPage "${page.id}" action "${actLabel}" (${act.id}) invokes ${matchedEp.type} ${matchedEp.name} on Service "${matchedEp.nodeId}" (\`${matchedEp.id}\`), but is missing an edge from \`${expectedSrcHandle}\` to \`${expectedTgtHandle}\`; call \`connect_graph_nodes\`.`,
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

    // 5. Check db_operation steps with missing or unconfigured inputBindings
    const svcEndpoints = (snapshot.endpoints || []).filter((ep) => ep.nodeId === svc.id);
    for (const ep of svcEndpoints) {
      const steps =
        (ep.pipelineSteps as PipelineStepLike[] | undefined) || [];
      for (const step of steps) {
        if (step.enabled === false || step.type !== "db_operation") continue;
        const missingArgs = findUnmappedDbOperationArgs(step, nodes);
        if (missingArgs.length > 0) {
          warnings.push(
            `Service "${svc.id}" endpoint ${ep.type} ${ep.name} (\`${ep.id}\`) step "${step.name}" has unmapped \`db_operation\` input variables (${missingArgs.join(", ")}); call \`upsert_service_endpoint\` with \`tableNodeId\`, \`operationId\`, and \`inputBindings[]\`.`,
          );
        }
      }
    }
  }

  return warnings;
}

const WEBPAGE_OR_AUTH_TOOL_RE =
  /^(?:upsert_web_page|design_web_app_and_pages|upsert_web_app|manage_web_app_zone|configure_auth|upsert_auth_node|upsert_payments_node)$/;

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
      w.includes("is missing an edge from")
    ) {
      return true;
    }
    if (!options.isWebPageOrAuthEdit) return false;
    return (
      w.includes("has protected zones") ||
      w.includes("Protected WebPage") ||
      w.includes("role-gated pages") ||
      w.includes("org-gated pages") ||
      w.includes("not connected to any WebApp zone handle") ||
      w.includes("WebPage node(s) but no") ||
      w.includes("redirects to")
    );
  });
}

export function isWebPageOrAuthToolBatch(toolNames: string[]): boolean {
  return toolNames.some((name) => WEBPAGE_OR_AUTH_TOOL_RE.test(name));
}
