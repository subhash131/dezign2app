import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  buildWebAppData,
  buildWebAppZones,
  conditionNodeSchema,
  generateCanvasId,
  getWebAppZoneHandleId,
  normalizePageRoute,
  planWebAppAndPagesBundle,
  WEB_PAGE_IN_HANDLE,
  type ConditionNode,
  type NodeLike,
} from "@workspace/canvas";
import { computeNextTierPosition } from "../../layout/tierLayout";
import {
  convexPatchNodeData,
  convexUpsertNode,
  fetchCanvasElements,
  type CanvasNodeDataRecord,
} from "../../utils";
import {
  applyConnectionWithEffects,
  resolveToolContext,
  snapshotToCanvasRecords,
  type CanvasNodeRecord,
} from "../shared";
import {
  extractHumanConversationText,
  isApiRoutePath,
  sanitizeWebPageLabelAndRoute,
} from "../routeNaming";
import { runUpsertAuth, waitForInFlightAuth } from "./authAndPluginsTools";
import {
  authRedirectsSchema,
  readOptionalPort,
  readOptionalString,
  readPlainObjectArray,
  readStringArray,
  readStringRecord,
  resolveAuthRedirectLinks,
  toBuildWebAppZoneInput,
  validateZoneHierarchy,
  webAppZoneInputSchema,
} from "./helpers";

export const upsertWebAppTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);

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

    const explicitAuthId =
      input.authNodeId ?? readOptionalString(existing?.data, "authNodeId");
    const mappedZones = input.zones?.map(toBuildWebAppZoneInput);
    const hasProtectedZone =
      !mappedZones ||
      mappedZones.length === 0 ||
      mappedZones.some((z) => (z.accessType ?? (z.id === "public" || z.id === "zone-public" ? "public" : "protected")) === "protected");
    const targetAuth = explicitAuthId
      ? nodes.find((n) => n.id === explicitAuthId && n.type === "auth")
      : hasProtectedZone
        ? nodes.find((n) => n.type === "auth")
        : undefined;
    const resolvedAuthNodeId = explicitAuthId ?? targetAuth?.id;

    const nodeId = existing?.id || generateCanvasId("webapp");
    const built = buildWebAppData({
      label: input.label,
      description: input.description,
      appSlug: input.appSlug,
      port: input.port ?? readOptionalPort(existing?.data, "port"),
      authNodeId: resolvedAuthNodeId,
      defaultLoginRoute: input.defaultLoginRoute,
      skipDefaultPages: true,
      zones: mappedZones,
      existingNodes: nodes.filter((n) => n.id !== nodeId),
    });

    const mergedData = existing ? { ...existing.data, ...built } : built;
    const position =
      existing?.position || computeNextTierPosition(nodes, "webApp");

    await convexUpsertNode(convex, projectId, nodeId, "webApp", position, mergedData);

    let authWireNote = "";
    if (targetAuth) {
      const alreadyAuthWired = edges.some(
        (e) =>
          (e.source === targetAuth.id && e.target === nodeId) ||
          (e.target === targetAuth.id && e.source === nodeId),
      );
      if (!alreadyAuthWired) {
        const res = await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: targetAuth.id,
          targetNodeId: nodeId,
          sourceHandle: "auth-out",
          targetHandle: "auth-in",
        });
        authWireNote = res.message;
      }
    }

    const zoneSummary = (built.zones || [])
      .map(
        (z) =>
          `${z.id}(handle="${z.handleId}", access=${z.accessType}${z.parentId ? `, parentId="${z.parentId}"` : ""})`,
      )
      .join(", ");
    return JSON.stringify({
      ok: true,
      nodeId,
      ...(resolvedAuthNodeId ? { authNodeId: resolvedAuthNodeId } : {}),
      type: "webApp",
      port: built.port,
      zones: built.zones,
      ...(authWireNote ? { authWireNote } : {}),
      message: `${existing ? "Updated" : "Created"} WebApp "${built.label}" (id=${nodeId}, port=${built.port}) with zones: ${zoneSummary}`,
    });
  },
  {
    name: "upsert_web_app",
    description:
      "Create or update the Next.js v16 WebAppNode (`type: 'webApp'`, port 3000) with routing/security zones (public & protected/role/org/payment gated, including nested `parentId` sub-sections like `private` -> `roles` / `billing` / `auth-subscribed` / `auth-admin`), appSlug, defaultLoginRoute, envVars, and auto-wired `auth-out` -> `auth-in` edge when an AuthNode applies. Use this (or `design_web_app_and_pages`) for the Next.js web application — NEVER `upsert_service`. Always returns exact zone handleIds (`public-in`, `private-in`, `<zoneId>-in`) to wire WebPage nodes.",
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
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);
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
      "Add or update a routing/security zone on an existing WebApp node (supports nested `parentId` sub-sections like `private` -> `roles` / `billing` / `auth-subscribed` / `auth-admin`, additive conditions via `allowedRoles`/`allowedOrgRoles`/`requiredPlans`/`conditions`, `protectionMode` middleware/server-guard, and `redirects`). Pass `parentId: \"\"` to detach a nested zone back to root.",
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

export const designWebAppAndPagesTool = tool(
  async (input, config) => {
    const { state, projectId, convex } = resolveToolContext(config);
    await waitForInFlightAuth(projectId);
    let snapshot = await fetchCanvasElements(convex, projectId);
    if (await waitForInFlightAuth(projectId)) {
      snapshot = await fetchCanvasElements(convex, projectId);
    }
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);
    const userText = extractHumanConversationText(state);

    const apiPageRoutes = input.pages
      .map((p) => (p.route || "").trim())
      .filter((r) => isApiRoutePath(r));
    if (apiPageRoutes.length > 0) {
      return JSON.stringify({
        ok: false,
        error: "invalid_page_route_api",
        message: `Cannot create WebPage(s) for API path(s): ${apiPageRoutes.join(", ")}. \`/api/*\` routes are Next.js API route handlers, NOT UI \`WebPage\` nodes. Connecting \`AuthNode\` -> \`WebAppNode\` automatically generates \`/api/auth/[...all]/route.ts\`, \`lib/auth.ts\`, \`lib/auth-client.ts\`, and server session guards; use \`type: "auth"\` action steps on UI pages (e.g. \`/login\`, \`/register\`) and \`ServiceNode\` for domain APIs.`,
      });
    }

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

    let existingAuth = input.authNodeId
      ? nodes.find((n) => n.id === input.authNodeId && n.type === "auth")
      : nodes.find((n) => n.type === "auth");

    const hasProtectedPage = input.pages.some(
      (p) => p.accessType !== undefined && p.accessType !== "public",
    );
    const hasProtectedZone = Boolean(
      input.zones?.some((z) => z.accessType === "protected"),
    );
    const existingWebAppAuthMode = readOptionalString(existingWebApp?.data, "authMode");
    const needsBetterAuthNode =
      input.securityPosture !== "public" &&
      (input.securityPosture === "protected" ||
        input.securityPosture === "hybrid" ||
        hasProtectedPage ||
        hasProtectedZone ||
        Boolean(input.authNodeId) ||
        existingWebAppAuthMode === "better_auth" ||
        existingWebAppAuthMode === "connected_auth_node");

    if (needsBetterAuthNode && !existingAuth) {
      const collectedRoles = Array.from(
        new Set([
          ...input.pages.flatMap((p) => p.allowedRoles ?? []),
          ...(input.zones?.flatMap((z) => z.allowedRoles ?? []) ?? []),
        ]),
      );
      const hasRoleGated =
        input.pages.some((p) => p.accessType === "role-gated") ||
        Boolean(input.zones?.some((z) => (z.allowedRoles?.length ?? 0) > 0)) ||
        collectedRoles.length > 0;

      const collectedOrgRoles = Array.from(
        new Set([
          ...input.pages.flatMap((p) => p.allowedOrgRoles ?? []),
          ...(input.zones?.flatMap((z) => z.allowedOrgRoles ?? []) ?? []),
        ]),
      );
      const hasOrgGated =
        input.pages.some((p) => p.accessType === "org-gated") ||
        Boolean(input.zones?.some((z) => (z.allowedOrgRoles?.length ?? 0) > 0)) ||
        collectedOrgRoles.length > 0;

      const authResRaw = await runUpsertAuth(
        {
          label: "BetterAuth",
          ...(hasRoleGated
            ? {
                rbac: {
                  roles: Array.from(new Set(["user", "admin", ...collectedRoles])),
                  defaultRole: "user",
                  adminRoles: ["admin"],
                },
              }
            : {}),
          ...(hasOrgGated
            ? {
                organization: {
                  enabled: true,
                  roles: Array.from(new Set(["owner", "admin", "member", ...collectedOrgRoles])),
                },
              }
            : {}),
          redirects: {
            ...(input.redirects || {}),
            ...(input.defaultLoginRoute ? { signInPageUrl: input.defaultLoginRoute } : {}),
            ...(input.defaultRegisterRoute ? { signUpPageUrl: input.defaultRegisterRoute } : {}),
          },
        },
        config,
      );
      try {
        const parsedAuthRes = JSON.parse(authResRaw) as { ok?: boolean; nodeId?: string };
        if (parsedAuthRes.ok && parsedAuthRes.nodeId) {
          const refreshed = await fetchCanvasElements(convex, projectId);
          const refreshedRecords = snapshotToCanvasRecords(refreshed);
          nodes.length = 0;
          nodes.push(...refreshedRecords.nodes);
          edges.length = 0;
          edges.push(...refreshedRecords.edges);
          existingAuth = nodes.find((n) => n.id === parsedAuthRes.nodeId && n.type === "auth");
        }
      } catch {
        // Ignore parse error; fallback check below handles existingAuth lookup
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
      pages: input.pages.map((p) => {
        const sanitized = sanitizeWebPageLabelAndRoute({
          label: p.label ?? "",
          route: p.route,
          userText,
        });
        return {
          ...p,
          label: sanitized.label,
          route: sanitized.route || p.route,
        };
      }),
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
      label?: string;
      route?: string;
      pathParams?: (typeof bundle.pages)[number]["data"]["pathParams"];
      queryParams?: (typeof bundle.pages)[number]["data"]["queryParams"];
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

      const pageNodeRecord: CanvasNodeRecord = {
        id: pageId,
        type: "webPage",
        position: pagePos,
        data: mergedPageData as CanvasNodeDataRecord,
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
        label: planned.data.label,
        route: planned.data.route,
        ...(planned.data.pathParams ? { pathParams: planned.data.pathParams } : {}),
        ...(planned.data.queryParams ? { queryParams: planned.data.queryParams } : {}),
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
      ...(existingAuth ? { authNodeId: existingAuth.id } : {}),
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
            route: z
              .string()
              .describe(
                "Navigation route path e.g. '/', '/chat', '/c/[id]', '/login', '/dashboard', '/admin'. Unified with WebPage `label`. Dynamic segments like '/c/[id]' and query strings like '?tab=overview' auto-configure pathParams and queryParams. Never append '-page' unless the user explicitly requested it (e.g. 'chat-page').",
              ),
            label: z
              .string()
              .optional()
              .describe(
                "Optional display title for layout nav items; on the WebPage node itself `label` is set to the route (e.g. '/chat', '/c/[id]').",
              ),
            pathParams: z
              .array(
                z.object({
                  id: z.string().optional(),
                  name: z.string(),
                  type: z.string().optional().default("string"),
                  required: z.boolean().optional().default(true),
                  description: z.string().optional(),
                  defaultValue: z.string().optional(),
                }),
              )
              .optional()
              .describe("Optional dynamic path parameters for this page route"),
            queryParams: z
              .array(
                z.object({
                  id: z.string().optional(),
                  name: z.string(),
                  type: z.string().optional().default("string"),
                  required: z.boolean().optional().default(false),
                  description: z.string().optional(),
                  defaultValue: z.string().optional(),
                }),
              )
              .optional()
              .describe("Optional URL query parameters for this page route"),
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
