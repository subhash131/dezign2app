import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  buildAuthData,
  buildDatabaseData,
  buildEmailData,
  buildEntityData,
  buildPageRefData,
  buildPaymentsData,
  buildWebAppData,
  buildWebAppZones,
  buildWebPageData,
  conditionNodeSchema,
  planBetterAuthSchemaTables,
  planWebAppAndPagesBundle,
  createChatMessageCustomType,
  createNavItemCustomType,
  generateCanvasId,
  getEndpointInHandle,
  getSectionStateInHandle,
  getStateStoreFieldInHandle,
  getStateStoreFieldOutHandle,
  getWebAppZoneHandleId,
  getWebPageActionInHandle,
  getWebPageActionOutHandle,
  normalizePageRoute,
  toFolderName,
  WEB_PAGE_IN_HANDLE,
  type BuildWebAppZoneInput,
  type ConditionNode,
  type NodeLike,
} from "@workspace/canvas";
import { computeNextTierPosition } from "../layout/tierLayout";
import {
  convexPatchNodeData,
  convexRemoveEdge,
  convexUpsertEdge,
  convexUpsertNode,
  fetchCanvasElements,
} from "../utils";
import {
  applyConnectionWithEffects,
  ensureCustomTypesOnGlobalNode,
  findMatchingServiceEndpointForApiCall,
  resolveCustomTypeRef,
  resolveToolContext,
  snapshotToCanvasRecords,
} from "./shared";
import { enrichActionSteps } from "./frontendStepConfig";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readOptionalString(
  obj: Record<string, unknown> | undefined,
  key: string,
): string | undefined {
  const val = obj?.[key];
  return typeof val === "string" ? val : undefined;
}

function readOptionalPort(
  obj: Record<string, unknown> | undefined,
  key: string,
): number | string | undefined {
  const val = obj?.[key];
  return typeof val === "number" || typeof val === "string" ? val : undefined;
}

function readOptionalBoolean(
  obj: Record<string, unknown> | undefined,
  key: string,
): boolean | undefined {
  const val = obj?.[key];
  return typeof val === "boolean" ? val : undefined;
}

function readStringRecord(value: unknown): Record<string, string> {
  if (!isPlainObject(value)) return {};
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === "string") result[k] = v;
  }
  return result;
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function readPlainObjectArray(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return [];
  return value.filter(isPlainObject);
}

function readSectionSummaries(
  value: unknown,
): Array<{ id: string; name: string }> {
  const summaries: Array<{ id: string; name: string }> = [];
  for (const item of readPlainObjectArray(value)) {
    if (typeof item.id === "string" && typeof item.name === "string") {
      summaries.push({ id: item.id, name: item.name });
    }
  }
  return summaries;
}

// ─── 1. WebApp Tools ──────────────────────────────────────────────────────────

const webAppZoneInputSchema = z.object({
  id: z
    .string()
    .describe("Unique zone slug, e.g. 'public', 'private', 'roles', 'billing', 'auth-subscribed'"),
  name: z.string().describe("Zone display name"),
  parentId: z
    .string()
    .optional()
    .describe(
      "Optional parent protected zone ID for nested sub-sections (e.g. 'private' or 'auth'); child inherits parent auth/session checks",
    ),
  accessType: z.enum(["public", "protected"]).default("public"),
  protectionMode: z.enum(["middleware", "server-guard"]).optional(),
  allowedRoles: z
    .array(z.string())
    .optional()
    .describe("Optional global role gate (adds customClaim 'role' in [...])"),
  allowedOrgRoles: z
    .array(z.string())
    .optional()
    .describe("Optional org role gate (adds org required + orgRole in [...])"),
  requiredPlans: z
    .array(z.string())
    .optional()
    .describe("Optional paid plan gate (adds subscriptionStatus active/trialing + plan in [...])"),
  requirePaidAccess: z
    .boolean()
    .optional()
    .describe("If true, adds active/trialing subscriptionStatus condition"),
  conditions: conditionNodeSchema
    .optional()
    .describe("Optional full ConditionNode tree overriding default condition generation"),
  redirects: z
    .record(z.string(), z.string())
    .optional()
    .describe("e.g. { unauthenticated: '/login', forbidden: '/unauthorized' }"),
});

type WebAppZoneToolInput = z.infer<typeof webAppZoneInputSchema>;

function toBuildWebAppZoneInput(zInput: WebAppZoneToolInput): BuildWebAppZoneInput {
  return {
    id: zInput.id,
    name: zInput.name,
    parentId: zInput.parentId || undefined,
    accessType: zInput.accessType,
    protectionMode: zInput.protectionMode,
    allowedRoles: zInput.allowedRoles,
    allowedOrgRoles: zInput.allowedOrgRoles,
    requiredPlans: zInput.requiredPlans,
    requirePaidAccess: zInput.requirePaidAccess,
    ...(zInput.redirects || zInput.conditions
      ? {
          rule: {
            id: `rule-${zInput.id}`,
            scope: "zone" as const,
            ...(zInput.conditions ? { conditions: zInput.conditions as ConditionNode } : {}),
            ...(zInput.redirects ? { redirects: zInput.redirects } : {}),
          },
        }
      : {}),
  };
}

function validateZoneHierarchy(
  zones: Array<{ id: string; parentId?: string; accessType?: string }>,
): string | null {
  const byId = new Map(zones.map((z) => [z.id, z]));
  for (const z of zones) {
    if (!z.parentId) continue;
    if (z.accessType === "public") {
      return `Public zone "${z.id}" cannot have parentId "${z.parentId}".`;
    }
    if (z.parentId === z.id) {
      return `Zone "${z.id}" cannot set itself as parentId.`;
    }
    const parent = byId.get(z.parentId);
    if (!parent) {
      return `Zone "${z.id}" references missing parentId "${z.parentId}".`;
    }
    if (parent.accessType === "public") {
      return `Protected zone "${z.id}" cannot be nested under public zone "${z.parentId}".`;
    }
    const visited = new Set<string>([z.id]);
    let cursor: string | undefined = z.parentId;
    while (cursor) {
      if (visited.has(cursor)) {
        return `Circular parentId cycle detected involving zone "${cursor}".`;
      }
      visited.add(cursor);
      cursor = byId.get(cursor)?.parentId;
    }
  }
  return null;
}

export const upsertWebAppTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    if (input.nodeId) {
      const matchedNode = nodes.find((n) => n.id === input.nodeId);
      if (matchedNode && matchedNode.type !== "webApp") {
        return JSON.stringify({
          ok: false,
          error: "node_type_mismatch",
          message:
            matchedNode.type === "service"
              ? `Node "${input.nodeId}" is a backend ServiceNode (type: "service"), not a WebAppNode. Use \`upsert_service\` to update it, or omit \`nodeId\` to create a new \`webApp\`.`
              : `Node "${input.nodeId}" has type "${matchedNode.type}", not "webApp".`,
        });
      }
    }

    if (input.zones && input.zones.length > 0) {
      const hierarchyError = validateZoneHierarchy(input.zones);
      if (hierarchyError) {
        return JSON.stringify({
          ok: false,
          error: "invalid_zone_hierarchy",
          message: hierarchyError,
        });
      }
    }

    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId && n.type === "webApp")
      : undefined;

    const nodeId = existing?.id || generateCanvasId("webapp");
    const built = buildWebAppData({
      label: input.label,
      description: input.description,
      appSlug: input.appSlug,
      port: input.port ?? readOptionalPort(existing?.data, "port"),
      authNodeId: input.authNodeId ?? readOptionalString(existing?.data, "authNodeId"),
      defaultLoginRoute: input.defaultLoginRoute,
      skipDefaultPages: true,
      zones: input.zones?.map(toBuildWebAppZoneInput),
      existingNodes: nodes.filter((n) => n.id !== nodeId),
    });

    const mergedData = existing ? { ...existing.data, ...built } : built;
    const position =
      existing?.position || computeNextTierPosition(nodes, "webApp");

    await convexUpsertNode(convex, projectId, nodeId, "webApp", position, mergedData);

    const zoneSummary = (built.zones || [])
      .map(
        (z) =>
          `${z.id}(handle="${z.handleId}", access=${z.accessType}${z.parentId ? `, parentId="${z.parentId}"` : ""})`,
      )
      .join(", ");
    return JSON.stringify({
      ok: true,
      nodeId,
      type: "webApp",
      port: built.port,
      zones: built.zones,
      message: `${existing ? "Updated" : "Created"} WebApp "${built.label}" (id=${nodeId}, port=${built.port}) with zones: ${zoneSummary}`,
    });
  },
  {
    name: "upsert_web_app",
    description:
      "Create or update the Next.js v16 WebAppNode (`type: 'webApp'`, port 3000) with routing/security zones (public & protected/role/org/payment gated, including nested `parentId` sub-sections like `auth` -> `auth-subscribed` / `auth-admin`), appSlug, defaultLoginRoute, and envVars. Use this (or `design_web_app_and_pages`) for the Next.js web application — NEVER `upsert_service`. Always returns exact zone handleIds (`public-in`, `private-in`, `<zoneId>-in`) to wire WebPage nodes.",
    schema: z.object({
      nodeId: z.string().optional().describe("Existing webApp nodeId to update, or omit to create new"),
      label: z.string().describe("Display name of the Web App (e.g. 'Customer Portal')"),
      description: z.string().optional(),
      appSlug: z.string().optional(),
      port: z.number().optional().describe("Unique localhost port (auto-allocated from 3000 if omitted)"),
      authNodeId: z.string().optional().describe("Optional connected AuthNode ID"),
      defaultLoginRoute: z.string().optional().describe("Default login redirect path, e.g. '/login'"),
      zones: z
        .array(webAppZoneInputSchema)
        .optional()
        .describe("Routing/security zones (supports nested parentId sub-sections); defaults to 'public' + 'private'"),
    }),
  },
);

export const manageWebAppZoneTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);
    const webApp = nodes.find((n) => n.id === input.webAppNodeId && n.type === "webApp");
    if (!webApp) {
      return `Error: webApp "${input.webAppNodeId}" not found.`;
    }

    const currentZones = readPlainObjectArray(webApp.data?.zones);
    const existsIdx = currentZones.findIndex((z) => z.id === input.zoneId);
    const existingZone = existsIdx >= 0 ? currentZones[existsIdx] : undefined;
    const existingParentId = readOptionalString(existingZone, "parentId");
    const effectiveParentId =
      input.parentId === ""
        ? undefined
        : (input.parentId ?? existingParentId);

    const candidateZones = [
      ...currentZones
        .filter((z) => z.id !== input.zoneId)
        .map((z) => ({
          id: readOptionalString(z, "id") || "",
          parentId: readOptionalString(z, "parentId"),
          accessType: readOptionalString(z, "accessType") || "protected",
        })),
      {
        id: input.zoneId,
        parentId: effectiveParentId,
        accessType: input.accessType,
      },
    ];
    const hierarchyError = validateZoneHierarchy(candidateZones);
    if (hierarchyError) {
      return JSON.stringify({
        ok: false,
        error: "invalid_zone_hierarchy",
        message: hierarchyError,
      });
    }

    const zoneHandleId = getWebAppZoneHandleId(input.zoneId);
    const builtZone = buildWebAppZones([
      {
        id: input.zoneId,
        name: input.name,
        parentId: effectiveParentId,
        handleId: zoneHandleId,
        accessType: input.accessType,
        protectionMode: input.protectionMode,
        allowedRoles: input.allowedRoles,
        allowedOrgRoles: input.allowedOrgRoles,
        requiredPlans: input.requiredPlans,
        requirePaidAccess: input.requirePaidAccess,
        rule:
          input.redirects || input.conditions || input.accessType === "protected"
            ? {
                id: `rule-${input.zoneId}`,
                scope: "zone",
                ...(input.conditions ? { conditions: input.conditions as ConditionNode } : {}),
                redirects: input.redirects || { unauthenticated: "/login" },
              }
            : undefined,
      },
    ])[0]!;

    const nextZones =
      existsIdx >= 0
        ? currentZones.map((z, idx) => {
            if (idx !== existsIdx) return z;
            const merged: Record<string, unknown> = { ...z, ...builtZone };
            if (!effectiveParentId) {
              delete merged.parentId;
            }
            return merged;
          })
        : [...currentZones, builtZone];

    const expanded = Array.from(
      new Set([...readStringArray(webApp.data?.expandedZones), input.zoneId]),
    );

    await convexPatchNodeData(convex, projectId, webApp.id, {
      zones: nextZones,
      expandedZones: expanded,
    });

    return JSON.stringify({
      ok: true,
      webAppNodeId: webApp.id,
      zoneId: input.zoneId,
      ...(effectiveParentId ? { parentId: effectiveParentId } : {}),
      handleId: zoneHandleId,
      rule: builtZone.rule,
    });
  },
  {
    name: "manage_web_app_zone",
    description:
      "Add or update a routing/security zone on an existing WebApp node (supports nested `parentId` sub-sections like `auth` -> `auth-subscribed` / `auth-admin`, additive conditions via `allowedRoles`/`allowedOrgRoles`/`requiredPlans`/`conditions`, `protectionMode` middleware/server-guard, and `redirects`). Pass `parentId: \"\"` to detach a nested zone back to root.",
    schema: z.object({
      webAppNodeId: z.string(),
      zoneId: z.string().describe("Zone ID, e.g. 'admin', 'billing', 'auth-subscribed', 'public', 'private'"),
      name: z.string(),
      parentId: z
        .string()
        .optional()
        .describe("Parent protected zone ID for nesting (e.g. 'private'), or '' to clear"),
      accessType: z.enum(["public", "protected"]).default("protected"),
      protectionMode: z.enum(["middleware", "server-guard"]).optional(),
      allowedRoles: z.array(z.string()).optional(),
      allowedOrgRoles: z.array(z.string()).optional(),
      requiredPlans: z.array(z.string()).optional(),
      requirePaidAccess: z.boolean().optional(),
      conditions: conditionNodeSchema.optional(),
      redirects: z.record(z.string(), z.string()).optional(),
    }),
  },
);

// ─── 2. WebPage & Section Tools ───────────────────────────────────────────────

export const upsertWebPageTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);

    if (input.webAppNodeId) {
      const matchedWebApp = nodes.find((n) => n.id === input.webAppNodeId);
      if (!matchedWebApp) {
        return JSON.stringify({
          ok: false,
          error: "webapp_not_found",
          message: `WebApp "${input.webAppNodeId}" not found.`,
        });
      }
      if (matchedWebApp.type !== "webApp") {
        return JSON.stringify({
          ok: false,
          error: "node_type_mismatch",
          message: `Node "${input.webAppNodeId}" has type "${matchedWebApp.type}", not "webApp".`,
        });
      }
    }

    let targetWebApp = input.webAppNodeId
      ? nodes.find((n) => n.id === input.webAppNodeId && n.type === "webApp")
      : nodes.find((n) => n.type === "webApp");

    const normalizedInputLabel = input.label.trim().toLowerCase();
    const normalizedInputRoute = !input.isLayout && input.route
      ? normalizePageRoute(input.route)
      : undefined;
    const existing =
      (input.nodeId
        ? nodes.find((n) => n.id === input.nodeId && n.type === "webPage")
        : undefined) ??
      (!input.isLayout
        ? nodes.find((n) => {
            if (n.type !== "webPage" || n.data?.isLayout) return false;
            const nLabel = (readOptionalString(n.data, "label") || "").trim().toLowerCase();
            if (nLabel !== normalizedInputLabel) return false;
            if (!normalizedInputRoute) return true;
            return normalizePageRoute(readOptionalString(n.data, "route") || "/") === normalizedInputRoute;
          })
        : undefined);
    const nodeId = existing?.id || generateCanvasId("page");

    const webAppZones = readPlainObjectArray(targetWebApp?.data?.zones).map((z) => ({
      id: readOptionalString(z, "id") || "",
      handleId: readOptionalString(z, "handleId") || "",
      accessType: readOptionalString(z, "accessType") || "public",
    }));
    const requestedZone = input.zoneId
      ? webAppZones.find((z) => z.id === input.zoneId)
      : undefined;

    const existingAccessType = readOptionalString(existing?.data, "accessType") as
      | "public"
      | "private"
      | "role-gated"
      | "payment-gated"
      | "org-gated"
      | undefined;
    const inferredFromZone =
      requestedZone?.accessType === "protected" ||
      (input.zoneId !== undefined && input.zoneId !== "public" && input.zoneId !== "zone-public")
        ? "private"
        : undefined;
    const effectiveAccessType =
      input.accessType ??
      (input.requireAuth === true ? "private" : undefined) ??
      (inferredFromZone && existingAccessType && existingAccessType !== "public"
        ? existingAccessType
        : inferredFromZone) ??
      (input.requireAuth === false ? "public" : existingAccessType) ??
      "public";
    const effectiveRequireAuth =
      input.requireAuth ?? effectiveAccessType !== "public";
    const isProtectedPage =
      effectiveAccessType !== "public" ||
      effectiveRequireAuth ||
      requestedZone?.accessType === "protected";

    if (
      requestedZone?.accessType === "public" &&
      (effectiveAccessType !== "public" || input.requireAuth === true)
    ) {
      return JSON.stringify({
        ok: false,
        error: "zone_access_mismatch",
        message: `Cannot assign protected WebPage (${effectiveAccessType}) to public zone "${requestedZone.id}". Wire it to a protected zone instead.`,
      });
    }
    if (requestedZone?.accessType === "protected" && input.accessType === "public") {
      return JSON.stringify({
        ok: false,
        error: "zone_access_mismatch",
        message: `Cannot assign public WebPage to protected zone "${requestedZone.id}". Use zoneId="public" instead.`,
      });
    }

    let resolvedAuthNode: NodeLike | undefined;
    if (isProtectedPage) {
      resolvedAuthNode = (() => {
        if (targetWebApp) {
          const webApp = targetWebApp;
          const authEdge = edges.find(
            (e) =>
              (e.target === webApp.id && nodes.find((n) => n.id === e.source)?.type === "auth") ||
              (e.source === webApp.id && nodes.find((n) => n.id === e.target)?.type === "auth"),
          );
          const linkedAuthId = authEdge
            ? authEdge.source === webApp.id
              ? authEdge.target
              : authEdge.source
            : readOptionalString(webApp.data, "authNodeId");
          if (linkedAuthId) {
            const found = nodes.find((n) => n.id === linkedAuthId && n.type === "auth");
            if (found) return found;
          }
        }
        return nodes.find((n) => n.type === "auth");
      })();

      if (!resolvedAuthNode) {
        return JSON.stringify({
          ok: false,
          error: "auth_protection_missing",
          message: `Cannot create protected WebPage (${effectiveAccessType}) because no AuthNode is configured on the canvas. Configure auth protection via \`configure_auth\` or \`upsert_auth_node\` first (or create a public page with accessType="public").`,
        });
      }

      if (effectiveAccessType === "role-gated") {
        const authRbac = isPlainObject(resolvedAuthNode.data?.rbac)
          ? resolvedAuthNode.data.rbac
          : undefined;
        const rbacRoles = readStringArray(authRbac?.roles);
        if (rbacRoles.length === 0) {
          return JSON.stringify({
            ok: false,
            error: "rbac_not_configured",
            message: `Cannot create role-gated WebPage because AuthNode "${resolvedAuthNode.id}" has no \`rbac.roles\` configured. Update AuthNode via \`configure_auth\` or \`upsert_auth_node\` first.`,
          });
        }
        const effectiveAllowedRoles =
          input.allowedRoles ?? readStringArray(existing?.data?.allowedRoles);
        if (effectiveAllowedRoles.length === 0) {
          return JSON.stringify({
            ok: false,
            error: "allowed_roles_missing",
            message: `Role-gated WebPage requires non-empty \`allowedRoles\` (e.g. ["admin"]).`,
          });
        }
      }

      if (effectiveAccessType === "org-gated") {
        const authOrg = isPlainObject(resolvedAuthNode.data?.organization)
          ? resolvedAuthNode.data.organization
          : undefined;
        if (authOrg?.enabled !== true) {
          return JSON.stringify({
            ok: false,
            error: "org_not_configured",
            message: `Cannot create org-gated WebPage because AuthNode "${resolvedAuthNode.id}" does not have \`organization.enabled: true\`. Update AuthNode via \`configure_auth\` or \`upsert_auth_node\` first.`,
          });
        }
      }

      if (effectiveAccessType === "payment-gated") {
        const hasPayments =
          nodes.some((n) => n.type === "payments") ||
          isPlainObject(resolvedAuthNode.data?.paymentsPlugin);
        if (!hasPayments) {
          return JSON.stringify({
            ok: false,
            error: "payments_not_configured",
            message: `Cannot create payment-gated WebPage because no PaymentsNode is configured on the canvas. Call \`upsert_payments_node\` first.`,
          });
        }
      }
    }

    const preferredProtectedZoneId =
      effectiveAccessType === "role-gated"
        ? "roles"
        : effectiveAccessType === "org-gated"
          ? "org"
          : effectiveAccessType === "payment-gated"
            ? "billing"
            : "private";
    const resolvedProtectedZone =
      (input.zoneId && requestedZone?.accessType === "protected" ? requestedZone : undefined) ??
      webAppZones.find((z) => z.id === preferredProtectedZoneId && z.accessType === "protected") ??
      webAppZones.find((z) => z.accessType === "protected");

    if (isProtectedPage && targetWebApp && webAppZones.length > 0 && !resolvedProtectedZone) {
      return JSON.stringify({
        ok: false,
        error: "protected_zone_missing",
        message: `WebApp "${targetWebApp.id}" has no protected zone. Create a protected zone via \`manage_web_app_zone\` (with accessType="protected") before adding a ${effectiveAccessType} WebPage.`,
      });
    }

    const effectiveZoneId = isProtectedPage
      ? resolvedProtectedZone?.id || input.zoneId || "private"
      : requestedZone?.id ||
        input.zoneId ||
        webAppZones.find((z) => z.accessType === "public")?.id ||
        "public";

    const existingSections = readPlainObjectArray(existing?.data?.sections);
    const derivedLayoutNavItems =
      input.isLayout && targetWebApp
        ? nodes
            .filter((n) => {
              if (n.type !== "webPage" || n.data?.isLayout) return false;
              const pageZone = readOptionalString(n.data, "zoneId") || "public";
              if (pageZone !== effectiveZoneId) return false;
              const r = readOptionalString(n.data, "route") || "/";
              return !r.includes("[") && r !== "/not-found";
            })
            .map((n, idx) => ({
              id: `nav-${idx + 1}`,
              name: readOptionalString(n.data, "label") || readOptionalString(n.data, "route") || `Page ${idx + 1}`,
              link: readOptionalString(n.data, "route") || "/",
            }))
        : undefined;
    let autoCreatedWebAppNote = "";
    if (!targetWebApp && !input.webAppNodeId) {
      const autoAppId = generateCanvasId("webapp");
      const autoAppData = buildWebAppData({
        label: "Web App",
        skipDefaultPages: true,
        authNodeId: isProtectedPage ? resolvedAuthNode?.id : undefined,
        existingNodes: nodes,
      });
      const autoAppPos = computeNextTierPosition(nodes, "webApp");
      await convexUpsertNode(
        convex,
        projectId,
        autoAppId,
        "webApp",
        autoAppPos,
        autoAppData,
      );
      targetWebApp = {
        id: autoAppId,
        type: "webApp",
        position: autoAppPos,
        data: autoAppData,
      };
      nodes.push(targetWebApp);
      webAppZones.push(
        ...readPlainObjectArray(autoAppData.zones).map((z) => ({
          id: readOptionalString(z, "id") || "",
          handleId: readOptionalString(z, "handleId") || "",
          accessType: readOptionalString(z, "accessType") || "public",
        })),
      );
      autoCreatedWebAppNote = ` Auto-created WebApp "Web App" (${autoAppId}).`;
    }

    const built = buildWebPageData({
      label: input.isLayout ? "layout" : input.label,
      route: input.route,
      description: input.description,
      zoneId: effectiveZoneId,
      accessType: effectiveAccessType,
      requireAuth: effectiveRequireAuth,
      allowedRoles: input.allowedRoles,
      requiredPlans: input.requiredPlans,
      allowedOrgRoles: input.allowedOrgRoles,
      redirectTo: input.redirectTo,
      authNodeId: isProtectedPage ? resolvedAuthNode?.id : undefined,
      appSlug: readOptionalString(targetWebApp?.data, "appSlug"),
      isLayout: input.isLayout,
      layoutSidebarInitialized:
        input.layoutSidebarInitialized ??
        (input.isLayout ? isProtectedPage : undefined),
      layoutTopbarInitialized:
        input.layoutTopbarInitialized ??
        (input.isLayout ? !isProtectedPage : undefined),
      layoutNavVariant: input.layoutNavVariant,
      layoutTitle:
        readOptionalString(
          readPlainObjectArray(targetWebApp?.data?.zones).find((z) => z.id === effectiveZoneId),
          "name",
        ) || (isProtectedPage ? "App Navigation" : "Dezign App"),
      layoutNavItems: derivedLayoutNavItems,
      renderMode: input.renderMode,
      uiPrompt: input.uiPrompt,
      sections: existingSections.length > 0 ? existingSections : undefined,
    });

    const mergedData = existing ? { ...existing.data, ...built } : built;
    const effectiveWebAppId = input.webAppNodeId || targetWebApp?.id;

    if (effectiveWebAppId) {
      const siblingPageIds = new Set(
        edges
          .filter((e) => e.source === effectiveWebAppId && e.target !== nodeId)
          .map((e) => e.target),
      );
      const siblingPages = nodes.filter(
        (n) => n.type === "webPage" && siblingPageIds.has(n.id),
      );
      if (built.isLayout) {
        const conflictLayout = siblingPages.find(
          (p) =>
            Boolean(p.data?.isLayout) &&
            (readOptionalString(p.data, "zoneId") || "public") === effectiveZoneId,
        );
        if (conflictLayout) {
          return JSON.stringify({
            ok: false,
            message: `Zone "${effectiveZoneId}" on WebApp "${effectiveWebAppId}" already has layout "${conflictLayout.id}". Update that nodeId instead.`,
          });
        }
      } else {
        const nextRoute = normalizePageRoute(built.route || "/");
        const conflictRoute = siblingPages.find(
          (p) =>
            !p.data?.isLayout &&
            normalizePageRoute(readOptionalString(p.data, "route") || "/") === nextRoute,
        );
        if (conflictRoute) {
          return JSON.stringify({
            ok: false,
            message: `Route "${nextRoute}" already exists on WebApp "${effectiveWebAppId}" (page "${conflictRoute.id}"). Choose a distinct route or pass nodeId to update.`,
          });
        }
      }
    }

    // Position inside zone stack if webAppNodeId given
    const zonePagesCount = effectiveWebAppId
      ? edges.filter(
          (e) =>
            e.source === effectiveWebAppId &&
            e.sourceHandle === getWebAppZoneHandleId(effectiveZoneId),
        ).length
      : 0;

    const position =
      existing?.position ||
      computeNextTierPosition(nodes, "webPage", {
        anchorNodeId: effectiveWebAppId,
        offsetX: 430,
        offsetY: 0,
        stackOrder: built.isLayout ? 0 : Math.max(1, zonePagesCount),
      });

    await convexUpsertNode(convex, projectId, nodeId, "webPage", position, mergedData);

    // Ensure auth -> webApp is wired when adding a protected page and AuthNode exists
    let wiringMessage = autoCreatedWebAppNote;
    if (isProtectedPage && effectiveWebAppId && resolvedAuthNode) {
      const authAlreadyWired = edges.some(
        (e) =>
          (e.source === resolvedAuthNode.id && e.target === effectiveWebAppId) ||
          (e.target === resolvedAuthNode.id && e.source === effectiveWebAppId),
      );
      if (!authAlreadyWired) {
        const authWireRes = await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: resolvedAuthNode.id,
          targetNodeId: effectiveWebAppId,
          sourceHandle: "auth-out",
          targetHandle: "auth-in",
        });
        if (authWireRes.ok) {
          wiringMessage += ` Wired Auth ${resolvedAuthNode.id} -> WebApp ${effectiveWebAppId}.`;
        }
      }
    }

    // Connect automatically to WebApp zone if available
    if (effectiveWebAppId) {
      const matchedTargetZone = webAppZones.find((z) => z.id === effectiveZoneId);
      const zoneHandle =
        matchedTargetZone?.handleId || getWebAppZoneHandleId(effectiveZoneId);
      const existingWebAppEdges = edges.filter(
        (e) =>
          e.source === effectiveWebAppId &&
          e.target === nodeId &&
          e.targetHandle === WEB_PAGE_IN_HANDLE,
      );
      const alreadyWired = existingWebAppEdges.some(
        (e) => e.sourceHandle === zoneHandle,
      );
      for (const staleEdge of existingWebAppEdges) {
        if (staleEdge.sourceHandle !== zoneHandle) {
          await convexRemoveEdge(convex, projectId, staleEdge.id);
        }
      }
      if (!alreadyWired) {
        const wireRes = await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: effectiveWebAppId,
          targetNodeId: nodeId,
          sourceHandle: zoneHandle,
          targetHandle: WEB_PAGE_IN_HANDLE,
        });
        if (!wireRes.ok) {
          return JSON.stringify({
            ok: false,
            nodeId,
            message: `Page created/updated (${nodeId}) but failed to wire to WebApp zone "${zoneHandle}": ${wireRes.message}`,
          });
        }
        wiringMessage += ` Wired to WebApp ${effectiveWebAppId} (${zoneHandle} -> page-in).`;
      }
    }

    const sections = readSectionSummaries(mergedData.sections);
    return JSON.stringify({
      ok: true,
      nodeId,
      route: built.route,
      accessType: built.accessType,
      zoneId: effectiveZoneId,
      isLayout: built.isLayout,
      defaultSectionId: sections[0]?.id,
      message: `${existing ? "Updated" : "Created"} WebPage "${built.label}" (${built.isLayout ? "Zone Layout" : built.route}, access=${built.accessType}) [id=${nodeId}, sectionId=${sections[0]?.id}].${wiringMessage}`,
    });
  },
  {
    name: "upsert_web_page",
    description:
      "Create or update a WebPage node (standard Next.js page route OR zone layout wrapper when isLayout=true). Can automatically wire the page to its parent WebApp zone handle (`public-in`, `private-in`, `<zoneId>-in`) while enforcing unique routes and max 1 layout per zone.",
    schema: z.object({
      nodeId: z.string().optional(),
      webAppNodeId: z.string().optional().describe("Parent WebApp node ID to auto-connect into the specified zone"),
      zoneId: z.string().optional().describe("Target zone ID on WebApp, e.g. 'public', 'private'"),
      label: z.string().describe("Page name or 'layout' when isLayout=true"),
      route: z.string().optional().describe("URL path e.g. '/', '/login', '/dashboard', '/orders/[id]'"),
      description: z.string().optional(),
      isLayout: z.boolean().optional().describe("True to act as the Next.js layout.tsx wrapper for its zone (max 1 per zone)"),
      layoutSidebarInitialized: z.boolean().optional(),
      layoutTopbarInitialized: z.boolean().optional(),
      layoutNavVariant: z.enum(["topbar", "sidebar", "both"]).optional().describe("Navigation shell for layout nodes: 'topbar' (public default), 'sidebar' (protected default), or 'both'"),
      accessType: z.enum(["public", "private", "role-gated", "payment-gated", "org-gated"]).optional(),
      requireAuth: z.boolean().optional(),
      allowedRoles: z.array(z.string()).optional(),
      requiredPlans: z.array(z.string()).optional(),
      allowedOrgRoles: z.array(z.string()).optional(),
      redirectTo: z.string().optional(),
      renderMode: z.enum(["server", "client"]).optional(),
      uiPrompt: z.string().optional(),
    }),
  },
);

export const upsertWebPageSectionTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges, endpoints } = snapshotToCanvasRecords(snapshot);

    const page = nodes.find((n) => n.id === input.webPageNodeId && n.type === "webPage");
    if (!page) {
      return `Error: webPage "${input.webPageNodeId}" not found.`;
    }

    const prevSections = readPlainObjectArray(page.data?.sections);
    const normalizedSecName = input.name.trim().toLowerCase();
    const matchedSection =
      (input.sectionId
        ? prevSections.find((s) => s.id === input.sectionId)
        : undefined) ??
      prevSections.find(
        (s) =>
          typeof s.name === "string" &&
          s.name.trim().toLowerCase() === normalizedSecName,
      ) ??
      (prevSections.length === 1 &&
      readPlainObjectArray(prevSections[0]?.actions).length === 0 &&
      readPlainObjectArray(prevSections[0]?.stateObjects).length === 0 &&
      readPlainObjectArray(prevSections[0]?.componentBindings).length === 0
        ? prevSections[0]
        : undefined);
    const sectionId =
      input.sectionId ||
      (typeof matchedSection?.id === "string" ? matchedSection.id : undefined) ||
      generateCanvasId("sec");
    const existingIdx = prevSections.findIndex((s) => s.id === sectionId);
    const prevActions =
      existingIdx >= 0
        ? readPlainObjectArray(prevSections[existingIdx]?.actions)
        : [];
    const prevStates =
      existingIdx >= 0
        ? readPlainObjectArray(prevSections[existingIdx]?.stateObjects)
        : [];
    const prevComponents =
      existingIdx >= 0
        ? readPlainObjectArray(prevSections[existingIdx]?.componentBindings)
        : [];

    const stateStores = nodes.filter((n) => n.type === "state_store");
    const builtStates = (input.stateObjects || []).map((st) => {
      const requestedStoreId = st.storeId || st.storeNodeId;
      const requestedStoreNameKey = st.storeName?.trim().toLowerCase();
      const matchedStore = requestedStoreId
        ? stateStores.find((s) => s.id === requestedStoreId)
        : requestedStoreNameKey
          ? stateStores.find(
              (s) =>
                String(s.data?.storeName || s.data?.label || "")
                  .trim()
                  .toLowerCase() === requestedStoreNameKey,
            )
          : undefined;
      const storeFields = Array.isArray(matchedStore?.data?.fields)
        ? (matchedStore.data.fields as Array<{
            id?: string;
            name?: string;
            type?: string;
            isArray?: boolean;
            customTypeId?: string;
            customTypeGroupId?: string;
          }>)
        : [];
      const requestedFieldId = st.fieldId || st.storeFieldId;
      const stateNameKey = st.name.trim().toLowerCase();
      const matchedStoreField = requestedFieldId
        ? storeFields.find((f) => f.id === requestedFieldId)
        : matchedStore
          ? storeFields.find(
              (f) => String(f.name || "").trim().toLowerCase() === stateNameKey,
            )
          : undefined;

      const resolvedStoreId = matchedStore?.id || requestedStoreId;
      const resolvedStoreName =
        (typeof matchedStore?.data?.storeName === "string"
          ? matchedStore.data.storeName
          : typeof matchedStore?.data?.label === "string"
            ? matchedStore.data.label
            : undefined) || st.storeName;
      const resolvedFieldId = matchedStoreField?.id || requestedFieldId;
      const resolvedType = st.type || matchedStoreField?.type || "string";
      const customType = resolveCustomTypeRef(
        resolvedType,
        nodes,
        st.customTypeId || matchedStoreField?.customTypeId,
        st.customTypeGroupId || matchedStoreField?.customTypeGroupId,
      );

      return {
        id: st.id || generateCanvasId("st"),
        name: st.name,
        type: resolvedType,
        isArray: st.isArray ?? matchedStoreField?.isArray ?? resolvedType.endsWith("[]"),
        ...(st.defaultValue !== undefined ? { defaultValue: st.defaultValue } : {}),
        ...(st.description ? { description: st.description } : {}),
        ...(st.renderConfig ? { renderConfig: st.renderConfig } : {}),
        ...(resolvedStoreId
          ? { storeId: resolvedStoreId, storeNodeId: resolvedStoreId }
          : {}),
        ...(resolvedStoreName ? { storeName: resolvedStoreName } : {}),
        ...(resolvedFieldId
          ? { fieldId: resolvedFieldId, storeFieldId: resolvedFieldId }
          : {}),
        ...(customType.customTypeId ? { customTypeId: customType.customTypeId } : {}),
        ...(customType.customTypeGroupId
          ? { customTypeGroupId: customType.customTypeGroupId }
          : {}),
      };
    });

    const builtActions = (input.actions || []).map((act) => {
      const matchedPrevAction =
        !act.id && act.name
          ? prevActions.find(
              (pa) =>
                typeof pa.name === "string" &&
                pa.name.trim().toLowerCase() === act.name.trim().toLowerCase() &&
                typeof pa.id === "string",
            )
          : undefined;
      const id =
        act.id ||
        (typeof matchedPrevAction?.id === "string" ? matchedPrevAction.id : undefined) ||
        generateCanvasId("act");
      const builtSteps = enrichActionSteps(act.actionSteps || [], {
        nodes,
        endpoints,
        sectionStates: builtStates,
      });

      const derivedStoreBindings: Array<{
        id: string;
        storeNodeId: string;
        storeName?: string;
        targetFieldId?: string;
        targetFieldName?: string;
        actionType: string;
        updateSource: string;
      }> = [];
      for (const step of builtSteps) {
        const stepRec = step as Record<string, unknown>;
        if (stepRec.type !== "state_mutation") continue;
        const isStoreTarget =
          stepRec.stateTargetKind === "store" ||
          typeof stepRec.stateStoreNodeId === "string";
        if (!isStoreTarget) continue;
        const targetStore =
          (typeof stepRec.stateStoreNodeId === "string"
            ? stateStores.find((s) => s.id === stepRec.stateStoreNodeId)
            : undefined) ||
          (typeof stepRec.stateKey === "string"
            ? stateStores.find((s) =>
                Array.isArray(s.data?.fields) &&
                (s.data.fields as Array<{ name?: string }>).some(
                  (f) =>
                    String(f.name || "").trim().toLowerCase() ===
                    String(stepRec.stateKey).trim().toLowerCase(),
                ),
              )
            : undefined);
        if (!targetStore) continue;
        const targetField = Array.isArray(targetStore.data?.fields)
          ? (targetStore.data.fields as Array<{ id?: string; name?: string }>).find(
              (f) =>
                String(f.name || "").trim().toLowerCase() ===
                String(stepRec.stateKey || "").trim().toLowerCase(),
            )
          : undefined;
        derivedStoreBindings.push({
          id: generateCanvasId("sab"),
          storeNodeId: targetStore.id,
          storeName:
            (typeof targetStore.data?.storeName === "string"
              ? targetStore.data.storeName
              : typeof targetStore.data?.label === "string"
                ? targetStore.data.label
                : undefined),
          ...(targetField?.id ? { targetFieldId: targetField.id } : {}),
          ...(targetField?.name || typeof stepRec.stateKey === "string"
            ? { targetFieldName: targetField?.name || String(stepRec.stateKey) }
            : {}),
          actionType:
            typeof stepRec.stateUpdateType === "string" ? stepRec.stateUpdateType : "set",
          updateSource: "response",
        });
      }

      return {
        id,
        name: act.name,
        event: act.event || "click",
        scope: act.scope || ("section" as const),
        ...(act.description ? { description: act.description } : {}),
        ...(act.navigationType ? { navigationType: act.navigationType } : {}),
        ...(act.targetRoute ? { targetRoute: act.targetRoute } : {}),
        ...(act.targetPageId ? { targetPageId: act.targetPageId } : {}),
        ...(derivedStoreBindings.length > 0
          ? {
              storeActionBinding: derivedStoreBindings[0],
              storeActionBindings: derivedStoreBindings,
            }
          : {}),
        actionSteps: builtSteps,
      };
    });

    const builtComponents = (input.componentBindings || []).map((comp) => {
      const matchedState = comp.stateName
        ? builtStates.find((s) => s.name === comp.stateName)
        : undefined;
      const matchedAction = comp.actionName
        ? builtActions.find((a) => a.name === comp.actionName)
        : undefined;
      return {
        id: comp.id || generateCanvasId("comp"),
        name: comp.name || comp.component,
        label: comp.label || comp.name || comp.component,
        componentType: comp.component,
        component: comp.component,
        ...(comp.variant ? { variant: comp.variant } : {}),
        ...(matchedState ? { valueStateId: matchedState.id, valueStateName: matchedState.name } : {}),
        ...(matchedAction ? { actionId: matchedAction.id, actionName: matchedAction.name, triggerEvent: matchedAction.event } : {}),
        ...(comp.description ? { description: comp.description } : {}),
        ...(comp.propMappings ? { propMappings: comp.propMappings } : {}),
      };
    });

    // Ensure NavItem / ChatMessage custom types on canvas if sidebar/topbar/chat bindings exist
    const typesNeeded = [];
    if (builtComponents.some((c) => c.component === "sidebar" || c.component === "topbar")) {
      typesNeeded.push(createNavItemCustomType());
    }
    if (builtComponents.some((c) => c.component === "chat")) {
      typesNeeded.push(createChatMessageCustomType());
    }
    if (typesNeeded.length > 0) {
      await ensureCustomTypesOnGlobalNode({ convex, projectId, items: typesNeeded });
    }

    const replacedActionIds = new Set(builtActions.map((a) => a.id));
    const mergedActions = [
      ...prevActions.filter(
        (pa) => typeof pa.id !== "string" || !replacedActionIds.has(pa.id),
      ),
      ...builtActions,
    ];
    const replacedStateNames = new Set(
      builtStates.map((st) => st.name.trim().toLowerCase()),
    );
    const mergedStates = [
      ...prevStates.filter(
        (ps) =>
          typeof ps.name !== "string" ||
          !replacedStateNames.has(ps.name.trim().toLowerCase()),
      ),
      ...builtStates,
    ];
    const replacedCompIds = new Set(builtComponents.map((c) => c.id));
    const mergedComponents = [
      ...prevComponents.filter(
        (pc) => typeof pc.id !== "string" || !replacedCompIds.has(pc.id),
      ),
      ...builtComponents,
    ];

    const newSection = {
      id: sectionId,
      name: input.name,
      renderMode: input.renderMode || "client",
      loadStrategy: input.loadStrategy || "eager",
      ...(input.description ? { description: input.description } : {}),
      ...(input.uiPrompt ? { uiPrompt: input.uiPrompt } : {}),
      actions: existingIdx >= 0 ? mergedActions : builtActions,
      stateObjects: existingIdx >= 0 ? mergedStates : builtStates,
      componentBindings: existingIdx >= 0 ? mergedComponents : builtComponents,
    };

    const nextSections =
      existingIdx >= 0
        ? prevSections.map((s, idx) => (idx === existingIdx ? { ...s, ...newSection } : s))
        : [...prevSections, newSection];

    await convexPatchNodeData(convex, projectId, page.id, { sections: nextSections });

    // Auto-wire any `api_call` actionSteps that match an existing Service endpoint on the canvas
    const wiredEndpoints: Array<{
      actionId: string;
      actionName: string;
      serviceNodeId: string;
      endpointId: string;
      method: string;
      route: string;
      edgeId?: string;
    }> = [];
    const wiredKeys = new Set(
      edges.map(
        (e) =>
          `${e.source}::${e.sourceHandle || ""}->${e.target}::${e.targetHandle || ""}`,
      ),
    );
    for (const act of builtActions) {
      for (const st of act.actionSteps) {
        if ((st as Record<string, unknown>).type !== "api_call") continue;
        const matchedEp = findMatchingServiceEndpointForApiCall(
          st as Record<string, unknown>,
          nodes,
          endpoints,
        );
        if (!matchedEp) continue;
        const sourceHandle = getWebPageActionOutHandle(act.id);
        const targetHandle = getEndpointInHandle(matchedEp.id);
        const key = `${page.id}::${sourceHandle}->${matchedEp.nodeId}::${targetHandle}`;
        if (wiredKeys.has(key)) continue;
        const wireRes = await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: page.id,
          targetNodeId: matchedEp.nodeId,
          sourceHandle,
          targetHandle,
        });
        if (wireRes.ok) {
          wiredKeys.add(key);
          wiredEndpoints.push({
            actionId: act.id,
            actionName: act.name,
            serviceNodeId: matchedEp.nodeId,
            endpointId: matchedEp.id,
            method: matchedEp.type,
            route: matchedEp.name,
            edgeId: wireRes.edgeId,
          });
        }
      }
    }

    // Auto-wire store subscription edges (`store-field-out-*` -> `section-state-in-*`)
    const wiredStoreBindings: Array<{
      storeNodeId: string;
      fieldId: string;
      stateId?: string;
      actionId?: string;
      edgeId?: string;
    }> = [];
    for (const st of builtStates) {
      if (!st.storeId || !st.fieldId) continue;
      const sourceHandle = getStateStoreFieldOutHandle(st.fieldId);
      const targetHandle = getSectionStateInHandle(sectionId, st.id);
      const key = `${st.storeId}::${sourceHandle}->${page.id}::${targetHandle}`;
      if (wiredKeys.has(key)) continue;
      const wireRes = await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: st.storeId,
        targetNodeId: page.id,
        sourceHandle,
        targetHandle,
      });
      if (wireRes.ok) {
        wiredKeys.add(key);
        wiredStoreBindings.push({
          storeNodeId: st.storeId,
          fieldId: st.fieldId,
          stateId: st.id,
          edgeId: wireRes.edgeId,
        });
      }
    }

    // Auto-wire action store mutation edges (`events-<actId>` -> `store-field-in-*`)
    for (const act of builtActions) {
      const bindings =
        (act as { storeActionBindings?: Array<{ storeNodeId: string; targetFieldId?: string }> })
          .storeActionBindings || [];
      for (const b of bindings) {
        if (!b.storeNodeId || !b.targetFieldId) continue;
        const sourceHandle = getWebPageActionOutHandle(act.id);
        const targetHandle = getStateStoreFieldInHandle(b.targetFieldId);
        const key = `${page.id}::${sourceHandle}->${b.storeNodeId}::${targetHandle}`;
        if (wiredKeys.has(key)) continue;
        const wireRes = await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: page.id,
          targetNodeId: b.storeNodeId,
          sourceHandle,
          targetHandle,
        });
        if (wireRes.ok) {
          wiredKeys.add(key);
          wiredStoreBindings.push({
            storeNodeId: b.storeNodeId,
            fieldId: b.targetFieldId,
            actionId: act.id,
            edgeId: wireRes.edgeId,
          });
        }
      }
    }

    return JSON.stringify({
      ok: true,
      webPageNodeId: page.id,
      sectionId,
      actions: builtActions.map((a) => ({
        id: a.id,
        name: a.name,
        event: a.event,
        outHandle: getWebPageActionOutHandle(a.id),
        inHandle: getWebPageActionInHandle(a.id, a.event),
      })),
      stateObjects: builtStates.map((st) => ({
        id: st.id,
        name: st.name,
        type: st.type,
        ...(st.customTypeId ? { customTypeId: st.customTypeId } : {}),
        ...(st.storeId ? { storeId: st.storeId, fieldId: st.fieldId } : {}),
        inHandle: getSectionStateInHandle(sectionId, st.id),
      })),
      ...(wiredEndpoints.length > 0 ? { wiredEndpoints } : {}),
      ...(wiredStoreBindings.length > 0 ? { wiredStoreBindings } : {}),
    });
  },
  {
    name: "upsert_web_page_section",
    description:
      "Add or update a PageSection inside a WebPage node OR zone layout node (`isLayout: true`) with modern UI actions (`click`, `submit`, `onMount`, `interval`, `sse`, `websocket`), `actionSteps`, `stateObjects`, and Shadcn `componentBindings` (`sidebar`, `topbar`, `chat`, `table`, `card`, `input`, `button`, etc.). On layout nodes, you can attach `onMount` lifecycle actions (e.g. fetch profile/workspace), `click` actions (e.g. signOut, quick-create), and `SidebarActionButton` items in `sidebar` `propMappings.sidebarStaticItems` / `sidebarGroups`. Automatically wires matching `api_call` steps (`events-<actionId>` -> `endpoint-in-<endpointId>`).",
    schema: z.object({
      webPageNodeId: z.string(),
      sectionId: z.string().optional().describe("Existing sectionId to update, or omit to add section"),
      name: z.string().describe("Section title, e.g. 'Hero', 'Login Form', 'Orders Table', 'App Sidebar'"),
      description: z.string().optional(),
      uiPrompt: z.string().optional(),
      renderMode: z.enum(["server", "client"]).optional(),
      loadStrategy: z.enum(["eager", "dynamic", "dynamic-no-ssr"]).optional(),
      stateObjects: z
        .array(
          z.object({
            id: z.string().optional(),
            name: z.string(),
            type: z.string().default("string"),
            isArray: z.boolean().optional(),
            defaultValue: z
              .union([
                z.string(),
                z.number(),
                z.boolean(),
                z.null(),
                z.array(z.string()),
                z.record(z.string(), z.string()),
              ])
              .optional(),
            description: z.string().optional(),
            storeId: z.string().optional().describe("Existing Zustand StateStoreNode ID"),
            storeNodeId: z.string().optional(),
            storeName: z.string().optional(),
            fieldId: z.string().optional().describe("Existing field ID inside the StateStoreNode"),
            storeFieldId: z.string().optional(),
            customTypeId: z.string().optional().describe("TypesNode item ID or type-entity-<entityId>"),
            customTypeGroupId: z.string().optional(),
            renderConfig: z.record(z.string(), z.any()).optional(),
          }),
        )
        .optional(),
      actions: z
        .array(
          z.object({
            id: z.string().optional(),
            name: z.string().describe("Action name, e.g. 'handleLogin', 'loadOrders', 'sendChatMessage'"),
            event: z
              .string()
              .default("click")
              .describe("Trigger: 'click', 'submit', 'change', 'onMount', 'unmount', 'interval', 'effect', 'sse', 'websocket', 'webrtc'"),
            scope: z.enum(["section", "item"]).optional(),
            description: z.string().optional(),
            navigationType: z.enum(["link", "router"]).optional(),
            targetRoute: z.string().optional(),
            targetPageId: z.string().optional(),
            actionSteps: z
              .array(
                z
                  .object({
                    id: z.string().optional(),
                    order: z.number().optional(),
                    type: z
                      .enum([
                        "api_call",
                        "auth",
                        "state_mutation",
                        "navigation",
                        "notification",
                        "reset_form",
                        "update_query_params",
                        "transform",
                        "browser_storage",
                        "storage_put",
                        "condition",
                      ])
                      .describe("Declarative WebPageNode action step type (no custom_code)"),
                    name: z.string().optional(),
                    description: z.string().optional(),
                    serviceNodeId: z.string().optional(),
                    endpointId: z.string().optional(),
                    method: z.string().optional(),
                    route: z.string().optional(),
                    requestBindings: z
                      .array(
                        z.object({
                          id: z.string().optional(),
                          slot: z.enum(["header", "path_param", "query_param", "body"]),
                          targetField: z.string(),
                          source: z.object({ kind: z.string() }).passthrough(),
                        }),
                      )
                      .optional(),
                    stateTargetKind: z.enum(["local", "store"]).optional(),
                    stateStoreNodeId: z.string().optional(),
                    stateKey: z.string().optional(),
                    stateUpdateType: z.string().optional(),
                    stateValueSource: z.object({ kind: z.string() }).passthrough().optional(),
                    navType: z.enum(["route", "page"]).optional(),
                    targetRoute: z.string().optional(),
                    targetPageId: z.string().optional(),
                    navCondition: z.enum(["direct", "on_success", "on_error"]).optional(),
                    notifyType: z.enum(["toast", "alert"]).optional(),
                    notifyMessage: z.string().optional(),
                    notifyLevel: z.enum(["success", "error", "info", "warning"]).optional(),
                    authOperation: z
                      .enum([
                        "signOut",
                        "signInEmail",
                        "signUpEmail",
                        "signInSocial",
                        "setActiveOrg",
                        "leaveOrg",
                        "getSession",
                      ])
                      .optional(),
                    authProvider: z.string().optional(),
                    storageEngine: z.enum(["localStorage", "sessionStorage"]).optional(),
                    storageOperation: z.enum(["set", "remove", "clear", "toggle", "append"]).optional(),
                    storageKey: z.string().optional(),
                    conditionExpr: z.string().optional(),
                  })
                  .passthrough(),
              )
              .optional(),
          }),
        )
        .optional(),
      componentBindings: z
        .array(
          z.object({
            id: z.string().optional(),
            name: z.string().optional(),
            label: z.string().optional(),
            component: z.enum([
              "badge",
              "card",
              "button",
              "switch",
              "checkbox",
              "progress",
              "input",
              "alert",
              "avatar",
              "skeleton",
              "table",
              "code",
              "text",
              "sidebar",
              "topbar",
              "chat",
            ]),
            variant: z.string().optional(),
            stateName: z.string().optional().describe("Matches stateObjects[].name in this section"),
            actionName: z.string().optional().describe("Matches actions[].name in this section"),
            description: z.string().optional(),
            propMappings: z
              .record(z.string(), z.unknown())
              .optional()
              .describe("Component props (e.g. sidebarTitle, sidebarStaticItems/sidebarGroups with itemType:'action' + actionName + actionId, topbarTitle, topbarStaticItems, showAuthButtons)"),
          }),
        )
        .optional(),
    }),
  },
);

export const upsertPageRefTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const targetPage = nodes.find((n) => n.id === input.targetPageId && n.type === "webPage");
    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId && n.type === "page_ref")
      : undefined;
    const nodeId = existing?.id || generateCanvasId("pageref");

    const label =
      input.label || readOptionalString(targetPage?.data, "label") || "Page Ref";
    const built = buildPageRefData({
      label,
      targetPageId: input.targetPageId,
      targetPageLabel: readOptionalString(targetPage?.data, "label") || label,
      targetPageSlug: readOptionalString(targetPage?.data, "route"),
      targetPageType: targetPage?.data?.isLayout ? "layout" : "page",
      description: input.description,
    });

    const position =
      existing?.position ||
      computeNextTierPosition(nodes, "page_ref", {
        anchorNodeId: targetPage?.id,
        offsetX: 340,
      });

    await convexUpsertNode(convex, projectId, nodeId, "page_ref", position, built);

    return JSON.stringify({
      ok: true,
      nodeId,
      targetPageId: input.targetPageId,
      inHandle: "page-ref-in",
      outHandle: "ref-out",
    });
  },
  {
    name: "upsert_page_ref",
    description:
      "Create or update a PageRef proxy node pointing to an existing WebPage (used as a clean navigation target or server `push_to_client` / realtime stream receiver via `ref-out` -> `rtc-right-in-<rtcId>`).",
    schema: z.object({
      nodeId: z.string().optional(),
      targetPageId: z.string(),
      label: z.string().optional(),
      description: z.string().optional(),
    }),
  },
);

// ─── 3. Auth & Payments Tools ─────────────────────────────────────────────────

interface OAuthProviderEntry {
  id: string;
  provider: string;
  clientIdEnv: string;
  clientSecretEnv: string;
}

function readOAuthEntries(value: unknown): OAuthProviderEntry[] {
  if (!Array.isArray(value)) return [];
  const entries: OAuthProviderEntry[] = [];
  for (const item of value) {
    if (!isPlainObject(item) || typeof item.provider !== "string") continue;
    entries.push({
      id: typeof item.id === "string" ? item.id : generateCanvasId("oauth"),
      provider: item.provider,
      clientIdEnv:
        typeof item.clientIdEnv === "string"
          ? item.clientIdEnv
          : `${item.provider.toUpperCase()}_CLIENT_ID`,
      clientSecretEnv:
        typeof item.clientSecretEnv === "string"
          ? item.clientSecretEnv
          : `${item.provider.toUpperCase()}_CLIENT_SECRET`,
    });
  }
  return entries;
}

const authRedirectsSchema = z
  .object({
    signInPageUrl: z.string().optional(),
    signInPageNodeId: z.string().optional(),
    signUpPageUrl: z.string().optional(),
    signUpPageNodeId: z.string().optional(),
    signInRedirectUrl: z.string().optional(),
    signInRedirectNodeId: z.string().optional(),
    signUpRedirectUrl: z.string().optional(),
    signUpRedirectNodeId: z.string().optional(),
    signOutRedirectUrl: z.string().optional(),
    signOutRedirectNodeId: z.string().optional(),
    unauthorizedUrl: z.string().optional(),
    unauthorizedNodeId: z.string().optional(),
    pricingUrl: z.string().optional(),
    pricingNodeId: z.string().optional(),
    callbackUrl: z.string().optional(),
  })
  .optional();

function resolveAuthRedirectLinks(
  redirects: Record<string, string | undefined>,
  nodes: readonly NodeLike[],
): Record<string, string | undefined> {
  const resolved: Record<string, string | undefined> = { ...redirects };
  const webPages = nodes.filter((n) => n.type === "webPage" && !n.data?.isLayout);

  const linkPair = (urlKey: string, nodeIdKey: string) => {
    const rawUrl = resolved[urlKey];
    if (!rawUrl || resolved[nodeIdKey]) return;
    const normTarget = normalizePageRoute(rawUrl);
    const match = webPages.find((p) => {
      const pRoute = normalizePageRoute(
        String(p.data?.route || p.data?.path || p.data?.label || ""),
      );
      return pRoute === normTarget;
    });
    if (match) {
      resolved[nodeIdKey] = match.id;
    }
  };

  linkPair("signInPageUrl", "signInPageNodeId");
  linkPair("signUpPageUrl", "signUpPageNodeId");
  linkPair("signInRedirectUrl", "signInRedirectNodeId");
  linkPair("signUpRedirectUrl", "signUpRedirectNodeId");
  linkPair("signOutRedirectUrl", "signOutRedirectNodeId");
  linkPair("unauthorizedUrl", "unauthorizedNodeId");
  linkPair("pricingUrl", "pricingNodeId");

  return resolved;
}

const authInputSchema = z.object({
  nodeId: z.string().optional(),
  label: z.string().optional(),
  description: z.string().optional(),
  webAppNodeId: z
    .string()
    .optional()
    .describe("Optional WebApp nodeId to auto-connect `auth-out` -> `auth-in`"),
  framework: z.string().optional(),
  version: z.string().optional(),
  plugins: z.array(z.string()).optional(),
  databaseId: z.string().optional(),
  dbAdapter: z.string().optional(),
  tableMappings: z.record(z.string(), z.string()).optional(),
  emailPasswordEnabled: z.boolean().optional(),
  emailPasswordRequireVerification: z.boolean().optional(),
  oauthProviders: z.array(z.string()).optional().describe("e.g. ['google', 'github']"),
  magicLink: z.boolean().optional(),
  passkey: z.boolean().optional(),
  twoFactor: z.boolean().optional(),
  organization: z
    .object({
      enabled: z.boolean().optional(),
      roles: z.array(z.string()).optional(),
      teams: z.boolean().optional(),
      multiOrg: z.boolean().optional(),
      invitations: z.boolean().optional(),
    })
    .optional(),
  rbac: z
    .object({
      roles: z.array(z.string()).optional(),
      defaultRole: z.string().optional(),
      adminRoles: z.array(z.string()).optional(),
    })
    .optional(),
  redirects: authRedirectsSchema,
  serviceAuthStrategy: z.enum(["auto", "jwks", "db", "http"]).optional(),
  trustedOrigins: z.array(z.string()).optional(),
  autoProvisionAuthTables: z.boolean().optional(),
});

export interface EnsureBetterAuthSchemaParams {
  convex: Parameters<typeof convexUpsertNode>[0];
  projectId: string;
  nodes: NodeLike[];
  edges: Array<{
    id: string;
    source: string;
    target: string;
    type?: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
  }>;
  databaseId?: string;
  tableMappings?: Record<string, string>;
  isOrgEnabled?: boolean;
  teamsEnabled?: boolean;
  enabledPlugins?: string[];
  providers?: Parameters<typeof planBetterAuthSchemaTables>[0]["providers"];
}

/**
 * Deterministically ensures the primary SQL database and canonical BetterAuth v1.6
 * SchemaView entities, database-connection edges, and foreign-key edges exist.
 */
export async function ensureBetterAuthSchemaTablesOnCanvas(
  params: EnsureBetterAuthSchemaParams,
): Promise<{
  databaseId: string;
  tableMappings: Record<string, string>;
  entityCount: number;
}> {
  const { convex, projectId, nodes, edges } = params;
  let databaseId = params.databaseId;
  let dbNode = databaseId
    ? nodes.find((n) => n.id === databaseId && n.type === "database")
    : nodes.find(
        (n) =>
          n.type === "database" &&
          n.data?.dbEngine !== "redis" &&
          n.data?.dbType !== "vector",
      );

  if (!dbNode) {
    const dbId = generateCanvasId("db");
    const dbPos = computeNextTierPosition(nodes, "database", { isSchemaView: true });
    const dbData = buildDatabaseData({ label: "Primary PostgreSQL DB", dbEngine: "postgres" });
    await convexUpsertNode(convex, projectId, dbId, "database", dbPos, dbData);
    dbNode = { id: dbId, type: "database", position: dbPos, data: dbData };
    nodes.push(dbNode);
  }
  databaseId = dbNode.id;

  const plannedSchema = planBetterAuthSchemaTables({
    databaseId,
    dbEngine: String(dbNode.data?.dbEngine || "postgres"),
    existingEntities: nodes,
    existingTableMappings: params.tableMappings || {},
    isOrgEnabled: Boolean(params.isOrgEnabled),
    teamsEnabled: Boolean(params.teamsEnabled),
    enabledPlugins: params.enabledPlugins || ["bearer", "jwt"],
    providers: params.providers,
  });

  for (const ent of plannedSchema.entities) {
    const existingNode = nodes.find((n) => n.id === ent.entityId);
    const entPos =
      existingNode?.position ||
      computeNextTierPosition(nodes, "entity", { isSchemaView: true });
    const entData = buildEntityData({
      label: ent.tableName,
      tableName: ent.tableName,
      description: ent.description,
      databaseId,
      dbType: "relational",
      columns: ent.columns,
      indexes: ent.indexes,
      systemBadge: "auth",
      readOnly: true,
    });
    await convexUpsertNode(convex, projectId, ent.entityId, "entity", entPos, entData);
    if (!existingNode) {
      nodes.push({ id: ent.entityId, type: "entity", position: entPos, data: entData });
    } else {
      existingNode.data = entData;
    }

    const hasDbConn = edges.some(
      (e) =>
        e.type === "database-connection" &&
        e.source === databaseId &&
        e.target === ent.entityId,
    );
    if (!hasDbConn) {
      const edgeId = generateCanvasId("edge");
      await convexUpsertEdge(convex, projectId, {
        edgeId,
        source: databaseId,
        target: ent.entityId,
        type: "database-connection",
        sourceHandle: "database-source",
        targetHandle: "database-entity-target",
      });
      edges.push({
        id: edgeId,
        source: databaseId,
        target: ent.entityId,
        type: "database-connection",
        sourceHandle: "database-source",
        targetHandle: "database-entity-target",
      });
    }
  }

  for (const fk of plannedSchema.foreignKeys) {
    const fkExists = edges.some(
      (e) =>
        e.type === "foreign-key" &&
        e.source === fk.sourceEntityId &&
        e.target === fk.targetEntityId &&
        e.targetHandle === `target-${fk.targetColIdx}`,
    );
    if (!fkExists) {
      const edgeId = generateCanvasId("fk");
      await convexUpsertEdge(convex, projectId, {
        edgeId,
        source: fk.sourceEntityId,
        target: fk.targetEntityId,
        type: "foreign-key",
        sourceHandle: `source-${fk.sourceColIdx}`,
        targetHandle: `target-${fk.targetColIdx}`,
      });
      edges.push({
        id: edgeId,
        source: fk.sourceEntityId,
        target: fk.targetEntityId,
        type: "foreign-key",
        sourceHandle: `source-${fk.sourceColIdx}`,
        targetHandle: `target-${fk.targetColIdx}`,
      });
    }
  }

  return {
    databaseId,
    tableMappings: plannedSchema.tableMappings,
    entityCount: plannedSchema.entities.length,
  };
}

function detectEmailAuthRequirements(
  authData: Record<string, unknown> | undefined,
): {
  needsEmailNode: boolean;
  hasMagicLink: boolean;
  hasEmailOtp: boolean;
  hasEmailVerification: boolean;
  hasOrgInvitations: boolean;
} {
  if (!authData) {
    return {
      needsEmailNode: false,
      hasMagicLink: false,
      hasEmailOtp: false,
      hasEmailVerification: false,
      hasOrgInvitations: false,
    };
  }
  const providers = isPlainObject(authData.providers) ? authData.providers : undefined;
  const emailPassword = isPlainObject(providers?.emailPassword)
    ? providers.emailPassword
    : undefined;
  const org = isPlainObject(authData.organization) ? authData.organization : undefined;
  const plugins = Array.isArray(authData.plugins)
    ? authData.plugins.filter((p): p is string => typeof p === "string")
    : [];

  const hasMagicLink = Boolean(providers?.magicLink) || plugins.includes("magicLink");
  const hasEmailOtp = plugins.includes("emailOtp");
  const hasEmailVerification = Boolean(emailPassword?.requireVerification);
  const hasOrgInvitations = Boolean(org?.enabled) && Boolean(org?.invitations);

  return {
    needsEmailNode:
      hasMagicLink || hasEmailOtp || hasEmailVerification || hasOrgInvitations,
    hasMagicLink,
    hasEmailOtp,
    hasEmailVerification,
    hasOrgInvitations,
  };
}

async function runUpsertAuth(
  input: z.infer<typeof authInputSchema>,
  config: Parameters<typeof resolveToolContext>[0],
): Promise<string> {
  const { projectId, convex } = resolveToolContext(config);
  const snapshot = await fetchCanvasElements(convex, projectId);
  const { nodes, edges } = snapshotToCanvasRecords(snapshot);

  const existing = input.nodeId
    ? nodes.find((n) => n.id === input.nodeId && n.type === "auth")
    : nodes.find((n) => n.type === "auth");
  const nodeId = existing?.id || generateCanvasId("auth");

  const plugins = new Set(input.plugins || ["bearer", "jwt"]);
  if (input.organization?.enabled) plugins.add("organization");
  if (input.rbac?.roles?.length) plugins.add("admin");
  if (input.passkey) plugins.add("passkey");
  if (input.magicLink) plugins.add("magicLink");
  if (input.twoFactor) plugins.add("twoFactor");
  const pluginList = Array.from(plugins);

  const hasProviderOverrides =
    input.oauthProviders !== undefined ||
    input.emailPasswordEnabled !== undefined ||
    input.emailPasswordRequireVerification !== undefined ||
    input.magicLink !== undefined ||
    input.passkey !== undefined;

  const existingProviders = isPlainObject(existing?.data?.providers)
    ? existing.data.providers
    : undefined;
  const oauthList: OAuthProviderEntry[] = input.oauthProviders
    ? input.oauthProviders.map((p) => ({
        id: generateCanvasId("oauth"),
        provider: p,
        clientIdEnv: `${p.toUpperCase()}_CLIENT_ID`,
        clientSecretEnv: `${p.toUpperCase()}_CLIENT_SECRET`,
      }))
    : readOAuthEntries(existingProviders?.oauth);

  const providersObj = hasProviderOverrides
    ? {
        emailPassword: {
          enabled: input.emailPasswordEnabled ?? true,
          requireVerification: input.emailPasswordRequireVerification ?? false,
          minLength: 8,
        },
        socialEnabled: oauthList.length > 0,
        oauthEnabled: oauthList.length > 0,
        oauth: oauthList,
        magicLink: input.magicLink ?? Boolean(existingProviders?.magicLink),
        passkey: input.passkey ?? Boolean(existingProviders?.passkey),
        accountLinking: { enabled: true, policy: "merge" as const },
      }
    : undefined;

  // Optionally ensure BetterAuth SchemaView DB + canonical BetterAuth tables/FKs/indexes exist
  let databaseId = input.databaseId || readOptionalString(existing?.data, "databaseId");
  let tableMappings: Record<string, string> = {
    ...readStringRecord(existing?.data?.tableMappings),
    ...(input.tableMappings || {}),
  };

  if (input.autoProvisionAuthTables !== false && input.framework !== "custom") {
    const existingOrg = isPlainObject(existing?.data?.organization)
      ? existing.data.organization
      : undefined;
    const provisioned = await ensureBetterAuthSchemaTablesOnCanvas({
      convex,
      projectId,
      nodes,
      edges,
      databaseId,
      tableMappings,
      isOrgEnabled: Boolean(
        input.organization?.enabled ?? readOptionalBoolean(existingOrg, "enabled"),
      ),
      teamsEnabled: Boolean(
        input.organization?.teams ?? readOptionalBoolean(existingOrg, "teams"),
      ),
      enabledPlugins: pluginList,
      providers: providersObj,
    });
    databaseId = provisioned.databaseId;
    tableMappings = provisioned.tableMappings;
  }

  const baseRedirects = {
    signInPageUrl: "/login",
    signUpPageUrl: "/register",
    signInRedirectUrl: "/dashboard",
    signOutRedirectUrl: "/",
    unauthorizedUrl: "/unauthorized",
    callbackUrl: "/api/auth/callback",
    ...readStringRecord(existing?.data?.redirects),
    ...(input.redirects || {}),
  };
  const resolvedRedirects = resolveAuthRedirectLinks(baseRedirects, nodes);

  const built = buildAuthData({
    label: input.label,
    description: input.description,
    framework: input.framework || "better_auth",
    version: input.version || "v1.6",
    plugins: pluginList,
    databaseId,
    dbAdapter: input.dbAdapter || "drizzle",
    tableMappings,
    providers: providersObj,
    organization: input.organization,
    rbac: input.rbac,
    redirects: resolvedRedirects,
    serviceAuthStrategy: input.serviceAuthStrategy || "auto",
    trustedOrigins: input.trustedOrigins,
  });

  const mergedData = existing ? { ...existing.data, ...built } : built;
  const position =
    existing?.position ||
    computeNextTierPosition(nodes, "auth", {
      anchorNodeId: input.webAppNodeId,
      offsetX: -380,
    });

  await convexUpsertNode(convex, projectId, nodeId, "auth", position, mergedData);

  const targetWebAppId =
    input.webAppNodeId || nodes.find((n) => n.type === "webApp")?.id;
  let wireNote = "";
  if (targetWebAppId) {
    const alreadyWired = edges.some(
      (e) =>
        (e.source === nodeId && e.target === targetWebAppId) ||
        (e.target === nodeId && e.source === targetWebAppId),
    );
    if (!alreadyWired) {
      const res = await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: nodeId,
        targetNodeId: targetWebAppId,
        sourceHandle: "auth-out",
        targetHandle: "auth-in",
      });
      wireNote = ` ${res.message}`;
    }
  }

  const emailAuthReqs = detectEmailAuthRequirements(mergedData);
  let emailNodeId: string | undefined;
  if (emailAuthReqs.needsEmailNode) {
    const existingEmail = nodes.find((n) => n.type === "email");
    emailNodeId = existingEmail?.id || generateCanvasId("email");
    if (!existingEmail) {
      const emailData = buildEmailData({
        authFlows: {
          magicLink: emailAuthReqs.hasMagicLink,
          verification: emailAuthReqs.hasEmailVerification,
          orgInvitation: emailAuthReqs.hasOrgInvitations,
          passwordReset: true,
        },
      });
      const emailPos = computeNextTierPosition(nodes, "email", {
        anchorNodeId: nodeId,
        offsetX: -320,
      });
      await convexUpsertNode(convex, projectId, emailNodeId, "email", emailPos, emailData);
      wireNote += ` Provisioned Resend Email node "${emailData.label}" (id=${emailNodeId}).`;
    }

    const alreadyWiredEmail = edges.some(
      (e) =>
        (e.source === emailNodeId && e.target === nodeId) ||
        (e.target === emailNodeId && e.source === nodeId),
    );
    if (!alreadyWiredEmail) {
      const emailWireRes = await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: emailNodeId,
        targetNodeId: nodeId,
        sourceHandle: "injects-plugin-out",
        targetHandle: "email-plugin-in",
      });
      wireNote += ` ${emailWireRes.message}`;
    }
  }

  return JSON.stringify({
    ok: true,
    nodeId,
    ...(emailNodeId ? { emailNodeId } : {}),
    databaseId,
    tableMappings,
    redirects: resolvedRedirects,
    outHandle: "auth-out",
    message: `${existing ? "Updated" : "Created"} AuthNode "${built.label}" (id=${nodeId}, framework=${built.framework}).${wireNote}`,
  });
}

export const upsertAuthNodeTool = tool(runUpsertAuth, {
  name: "upsert_auth_node",
  description:
    "Create or update a BetterAuth v1.6 AuthNode (email/password, OAuth providers, magicLink, passkey, twoFactor, RBAC, organizations, JWT/bearer, and all 8 redirect routes). Automatically provisions canonical SchemaView BetterAuth tables/FKs/indexes and wires `auth-out` -> `auth-in` on WebApp.",
  schema: authInputSchema,
});

export const configureAuthTool = tool(runUpsertAuth, {
  name: "configure_auth",
  description:
    "High-level coordinator to configure BetterAuth v1.6 authentication, global RBAC, organizations/org-roles, all auth/post-login/post-signup/sign-out/403/pricing redirects (with auto-linked WebPage IDs), and canonical SchemaView tables + FKs.",
  schema: authInputSchema,
});

export const upsertPaymentsNodeTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);

    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId && n.type === "payments")
      : undefined;
    const nodeId = existing?.id || generateCanvasId("payments");

    const built = buildPaymentsData({
      label: input.label,
      description: input.description,
      integrationMode: input.integrationMode,
      successUrl: input.successUrl,
      gracePeriodDays: input.gracePeriodDays,
      capabilities: input.capabilities,
      creditsConfig: input.creditsConfig,
      meters: input.meters,
      plans: input.plans,
    });
    const position =
      existing?.position ||
      computeNextTierPosition(nodes, "payments", {
        anchorNodeId: input.authNodeId,
        offsetX: -320,
      });

    await convexUpsertNode(convex, projectId, nodeId, "payments", position, {
      ...(existing?.data || {}),
      ...built,
    });

    let wireNote = "";
    if (input.authNodeId) {
      const existsEdge = edges.some(
        (e) => e.source === nodeId && e.target === input.authNodeId,
      );
      if (!existsEdge) {
        const res = await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: nodeId,
          targetNodeId: input.authNodeId,
          sourceHandle: "injects-plugin-out",
          targetHandle: "payments-plugin-in",
        });
        wireNote = ` ${res.message}`;
      }
    }

    return JSON.stringify({
      ok: true,
      nodeId,
      outHandle: "injects-plugin-out",
      message: `${existing ? "Updated" : "Created"} Creem Payments node "${built.label}" (id=${nodeId}).${wireNote}`,
    });
  },
  {
    name: "upsert_payments_node",
    description:
      "Create or update a Creem.io Payments node with subscription plans and optionally wire `injects-plugin-out` -> `payments-plugin-in` onto an AuthNode.",
    schema: z.object({
      nodeId: z.string().optional(),
      label: z.string().optional(),
      description: z.string().optional(),
      authNodeId: z.string().optional(),
      integrationMode: z.enum(["better_auth_plugin", "standalone_sdk"]).optional(),
      successUrl: z.string().optional(),
      gracePeriodDays: z.number().optional(),
      capabilities: z
        .object({
          portal: z.boolean().optional(),
          subscriptionManagement: z.boolean().optional(),
          discounts: z.boolean().optional(),
          transactions: z.boolean().optional(),
          licenses: z.boolean().optional(),
          credits: z.boolean().optional(),
          meters: z.boolean().optional(),
        })
        .optional(),
      creditsConfig: z
        .object({
          unitLabel: z.string().optional(),
          autoGrantOnRenewal: z.boolean().optional(),
        })
        .optional(),
      meters: z
        .array(
          z.object({
            id: z.string().optional(),
            name: z.string(),
            eventName: z.string(),
            aggregation: z.enum(["count", "sum", "max"]).default("count"),
            unitLabel: z.string().optional(),
          }),
        )
        .optional(),
      plans: z
        .array(
          z.object({
            id: z.string().optional(),
            name: z.string(),
            price: z.string(),
            billingType: z.enum(["recurring", "onetime"]).optional(),
            interval: z.enum(["monthly", "quarterly", "semiannual", "yearly", "once"]).default("monthly"),
            creemProductId: z.string().optional(),
            trialDays: z.number().optional(),
            creditsGranted: z.number().optional(),
            seatBased: z.boolean().optional(),
            features: z.array(z.string()).optional(),
          }),
        )
        .optional(),
    }),
  },
);

export const upsertEmailNodeTool = tool(
  async (input, config) => {
    const { convex, projectId } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);
    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId)
      : nodes.find((n) => n.type === "email");
    const nodeId = existing?.id || generateCanvasId("email");

    const built = buildEmailData({
      label: input.label,
      description: input.description,
      defaultFromEmail: input.defaultFromEmail,
      replyTo: input.replyTo,
      receivingDomain: input.receivingDomain,
      addresses: input.addresses,
      capabilities: input.capabilities,
      templates: input.templates,
    });
    const position =
      existing?.position ||
      computeNextTierPosition(nodes, "email", {
        anchorNodeId: input.authNodeId,
        offsetX: -320,
      });

    await convexUpsertNode(convex, projectId, nodeId, "email", position, {
      ...(existing?.data || {}),
      ...built,
    });

    let wireNote = "";
    const targetAuthNode = input.authNodeId
      ? nodes.find((n) => n.id === input.authNodeId && n.type === "auth")
      : nodes.find(
          (n) =>
            n.type === "auth" &&
            detectEmailAuthRequirements(n.data as Record<string, unknown> | undefined)
              .needsEmailNode,
        );
    const targetAuthId = input.authNodeId || targetAuthNode?.id;
    if (targetAuthId) {
      const existsEdge = edges.some(
        (e) =>
          (e.source === nodeId && e.target === targetAuthId) ||
          (e.target === nodeId && e.source === targetAuthId),
      );
      if (!existsEdge) {
        const res = await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: nodeId,
          targetNodeId: targetAuthId,
          sourceHandle: "injects-plugin-out",
          targetHandle: "email-plugin-in",
        });
        wireNote = ` ${res.message}`;
      }
    }

    return JSON.stringify({
      ok: true,
      nodeId,
      handles: ["email-in", "injects-plugin-out", "email-received-out"],
      message: `${existing ? "Updated" : "Created"} Resend Email & Mailbox node "${built.label}" (id=${nodeId}).${wireNote}`,
    });
  },
  {
    name: "upsert_email_node",
    description:
      "Create or update a Resend Email & Mailbox node (outbound transactional/batch, inbound email.received webhooks, and mailbox DB/APIs) and optionally wire `injects-plugin-out` -> `email-plugin-in` onto an AuthNode.",
    schema: z.object({
      nodeId: z.string().optional(),
      label: z.string().optional(),
      description: z.string().optional(),
      authNodeId: z.string().optional(),
      defaultFromEmail: z.string().optional(),
      replyTo: z.string().optional(),
      receivingDomain: z.string().optional(),
      addresses: z.array(z.string()).optional(),
      capabilities: z
        .object({
          transactional: z.boolean().optional(),
          batch: z.boolean().optional(),
          reactEmail: z.boolean().optional(),
          webhooks: z.boolean().optional(),
          receiving: z.boolean().optional(),
          mailbox: z.boolean().optional(),
          attachments: z.boolean().optional(),
          domains: z.boolean().optional(),
        })
        .optional(),
      templates: z
        .array(
          z.object({
            id: z.string().optional(),
            name: z.string(),
            subject: z.string(),
            mode: z.enum(["html", "react"]).optional(),
            html: z.string().optional(),
            text: z.string().optional(),
          }),
        )
        .optional(),
    }),
  },
);

// ─── 4. High-Level Deterministic WebApp + WebPages Bundle Tool ───────────────

export const designWebAppAndPagesTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);

    if (input.webAppNodeId) {
      const matchedNode = nodes.find((n) => n.id === input.webAppNodeId);
      if (matchedNode && matchedNode.type !== "webApp") {
        return JSON.stringify({
          ok: false,
          error: "node_type_mismatch",
          message: `Node "${input.webAppNodeId}" has type "${matchedNode.type}", not "webApp". Omit \`webAppNodeId\` to create or reuse the real \`webApp\` node.`,
        });
      }
    }

    const existingWebApp = input.webAppNodeId
      ? nodes.find((n) => n.id === input.webAppNodeId && n.type === "webApp")
      : nodes.find((n) => n.type === "webApp");
    const webAppId = existingWebApp?.id || generateCanvasId("webapp");

    const existingAuth = input.authNodeId
      ? nodes.find((n) => n.id === input.authNodeId && n.type === "auth")
      : nodes.find((n) => n.type === "auth");

    if (input.zones && input.zones.length > 0) {
      const hierarchyError = validateZoneHierarchy(input.zones);
      if (hierarchyError) {
        return JSON.stringify({
          ok: false,
          error: "invalid_zone_hierarchy",
          message: hierarchyError,
        });
      }
    }

    const bundle = planWebAppAndPagesBundle({
      appName: input.appName,
      description: input.description,
      appSlug: input.appSlug,
      port: input.port ?? readOptionalString(existingWebApp?.data, "port"),
      securityPosture: input.securityPosture,
      protectionMode: input.protectionMode,
      defaultLoginRoute: input.defaultLoginRoute,
      defaultRegisterRoute: input.defaultRegisterRoute,
      redirects: input.redirects,
      authNodeId:
        input.securityPosture === "public"
          ? undefined
          : (existingAuth?.id ?? readOptionalString(existingWebApp?.data, "authNodeId")),
      includeZoneLayouts: input.includeZoneLayouts,
      zones: input.zones?.map(toBuildWebAppZoneInput),
      pages: input.pages,
      existingNodes: nodes.filter((n) => n.id !== webAppId),
    });

    const mergedWebAppData = existingWebApp
      ? { ...existingWebApp.data, ...bundle.webAppData }
      : bundle.webAppData;
    const webAppPos =
      existingWebApp?.position || computeNextTierPosition(nodes, "webApp");
    await convexUpsertNode(convex, projectId, webAppId, "webApp", webAppPos, mergedWebAppData);

    // Wire auth -> webApp if protected/hybrid and AuthNode already exists
    let authWireNote = "";
    if (bundle.securityPosture !== "public" && existingAuth) {
      const alreadyAuthWired = edges.some(
        (e) =>
          (e.source === existingAuth.id && e.target === webAppId) ||
          (e.target === existingAuth.id && e.source === webAppId),
      );
      if (!alreadyAuthWired) {
        const res = await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: existingAuth.id,
          targetNodeId: webAppId,
          sourceHandle: "auth-out",
          targetHandle: "auth-in",
        });
        authWireNote = res.message;
      }
    }

    // Upsert & wire each WebPage (reusing matching route or zone layout if updating)
    const connectedPageIds = new Set(
      edges.filter((e) => e.source === webAppId).map((e) => e.target),
    );
    const existingPages = nodes.filter(
      (n) => n.type === "webPage" && connectedPageIds.has(n.id),
    );

    const createdPages: Array<{
      nodeId: string;
      route?: string;
      isLayout: boolean;
      zoneId: string;
      accessType: string;
    }> = [];

    for (const planned of bundle.pages) {
      const match = planned.data.isLayout
        ? existingPages.find(
            (p) =>
              Boolean(p.data?.isLayout) &&
              (readOptionalString(p.data, "zoneId") || "public") === planned.zoneId,
          )
        : existingPages.find(
            (p) =>
              !p.data?.isLayout &&
              normalizePageRoute(readOptionalString(p.data, "route") || "/") ===
                normalizePageRoute(planned.data.route || "/"),
          );

      const pageId = match?.id || generateCanvasId("page");
      const mergedPageData = match
        ? {
            ...match.data,
            ...planned.data,
            sections:
              Array.isArray(match.data?.sections) && match.data.sections.length > 0
                ? match.data.sections
                : planned.data.sections,
          }
        : planned.data;

      const pagePos =
        match?.position ||
        computeNextTierPosition(nodes, "webPage", {
          anchorNodeId: webAppId,
          offsetX: 430,
          offsetY: 0,
          stackOrder: planned.data.stackOrder ?? 0,
        });

      await convexUpsertNode(convex, projectId, pageId, "webPage", pagePos, mergedPageData);

      const pageNodeRecord: NodeLike = {
        id: pageId,
        type: "webPage",
        position: pagePos,
        data: mergedPageData,
      };
      const existingNodeIdx = nodes.findIndex((n) => n.id === pageId);
      if (existingNodeIdx >= 0) {
        nodes[existingNodeIdx] = pageNodeRecord;
      } else {
        nodes.push(pageNodeRecord);
      }

      const alreadyWired = edges.some(
        (e) =>
          e.source === webAppId &&
          e.target === pageId &&
          e.sourceHandle === planned.zoneHandleId &&
          e.targetHandle === WEB_PAGE_IN_HANDLE,
      );
      if (!alreadyWired) {
        await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: webAppId,
          targetNodeId: pageId,
          sourceHandle: planned.zoneHandleId,
          targetHandle: WEB_PAGE_IN_HANDLE,
        });
      }

      createdPages.push({
        nodeId: pageId,
        route: planned.data.route,
        isLayout: Boolean(planned.data.isLayout),
        zoneId: planned.zoneId,
        accessType: String(planned.data.accessType || "public"),
      });
    }

    // Auto-sync AuthNode redirect URLs & *NodeId links to the WebPages on canvas
    if (bundle.securityPosture !== "public" && existingAuth) {
      const mergedAuthRedirects = resolveAuthRedirectLinks(
        {
          ...readStringRecord(existingAuth.data?.redirects),
          ...(input.redirects || {}),
          ...(input.defaultLoginRoute ? { signInPageUrl: input.defaultLoginRoute } : {}),
          ...(input.defaultRegisterRoute ? { signUpPageUrl: input.defaultRegisterRoute } : {}),
        },
        nodes,
      );
      await convexPatchNodeData(convex, projectId, existingAuth.id, {
        redirects: mergedAuthRedirects,
      });
    }

    return JSON.stringify({
      ok: true,
      webAppNodeId: webAppId,
      securityPosture: bundle.securityPosture,
      port: bundle.webAppData.port,
      zones: bundle.webAppData.zones.map((z) => ({
        id: z.id,
        name: z.name,
        ...(z.parentId ? { parentId: z.parentId } : {}),
        handleId: z.handleId,
        accessType: z.accessType,
        protectionMode: z.protectionMode,
      })),
      pages: createdPages,
      ...(authWireNote ? { authWireNote } : {}),
    });
  },
  {
    name: "design_web_app_and_pages",
    description:
      "High-level coordinator that creates/updates the Next.js v16 WebAppNode (`type: 'webApp'`, port 3000 — distinct from backend ServiceNodes), synthesizes public/protected security zones (auto-nesting `roles`/`org`/`billing` under `private`, or accepting custom `zones[]` with `parentId`), adds zone layouts and deduplicated WebPage nodes, prevents dangling `/login` redirects, and wires every page to its zone handle (plus `auth -> webApp` if an AuthNode exists).",
    schema: z.object({
      webAppNodeId: z.string().optional().describe("Existing WebApp nodeId to update"),
      appName: z.string().describe("Display name of the Web App"),
      description: z.string().optional(),
      appSlug: z.string().optional(),
      port: z.number().optional(),
      securityPosture: z
        .enum(["public", "protected", "hybrid"])
        .optional()
        .describe("'public' for unsecured apps, 'protected' or 'hybrid' when login/gating applies"),
      protectionMode: z.enum(["middleware", "server-guard"]).optional(),
      defaultLoginRoute: z.string().optional().describe("Defaults to '/login' when protected/hybrid"),
      defaultRegisterRoute: z.string().optional().describe("Defaults to '/register' when protected/hybrid"),
      redirects: authRedirectsSchema,
      authNodeId: z.string().optional(),
      includeZoneLayouts: z.boolean().optional(),
      zones: z
        .array(webAppZoneInputSchema)
        .optional()
        .describe(
          "Optional explicit zone hierarchy (supports nested `parentId` sub-sections such as `private` -> `auth-subscribed`, `auth-admin`); if omitted, auto-synthesizes `public`, `private`, and nested `roles`/`org`/`billing` sub-zones.",
        ),
      pages: z
        .array(
          z.object({
            route: z.string().describe("Route path e.g. '/', '/login', '/dashboard', '/admin'"),
            label: z.string().describe("Human-readable page title"),
            description: z.string().optional(),
            zoneId: z.string().optional(),
            accessType: z
              .enum(["public", "private", "role-gated", "payment-gated", "org-gated"])
              .optional(),
            allowedRoles: z.array(z.string()).optional(),
            allowedOrgRoles: z.array(z.string()).optional(),
            requiredPlans: z.array(z.string()).optional(),
            renderMode: z.enum(["server", "client"]).optional(),
            uiPrompt: z.string().optional(),
          }),
        )
        .min(1),
    }),
  },
);
