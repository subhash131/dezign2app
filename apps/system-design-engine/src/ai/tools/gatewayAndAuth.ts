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
  planWebAppAndPagesBundle,
  createChatMessageCustomType,
  createNavItemCustomType,
  generateCanvasId,
  getSectionStateInHandle,
  getWebAppZoneHandleId,
  getWebPageActionInHandle,
  getWebPageActionOutHandle,
  normalizePageRoute,
  toFolderName,
  WEB_PAGE_IN_HANDLE,
} from "@workspace/canvas";
import { computeNextTierPosition } from "../layout/tierLayout";
import {
  convexPatchNodeData,
  convexUpsertNode,
  fetchCanvasElements,
} from "../utils";
import {
  applyConnectionWithEffects,
  ensureCustomTypesOnGlobalNode,
  resolveToolContext,
  snapshotToCanvasRecords,
} from "./shared";

// ─── 1. WebApp Tools ──────────────────────────────────────────────────────────

export const upsertWebAppTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId && n.type === "webApp")
      : undefined;

    const nodeId = existing?.id || generateCanvasId("webapp");
    const built = buildWebAppData({
      label: input.label,
      description: input.description,
      appSlug: input.appSlug,
      port: input.port ?? (existing?.data?.port as string | undefined),
      authNodeId: input.authNodeId ?? (existing?.data?.authNodeId as string | undefined),
      defaultLoginRoute: input.defaultLoginRoute,
      skipDefaultPages: true,
      zones: input.zones,
      existingNodes: nodes.filter((n) => n.id !== nodeId),
    });

    const mergedData = existing ? { ...existing.data, ...built } : built;
    const position =
      existing?.position || computeNextTierPosition(nodes, "webApp");

    await convexUpsertNode(convex, projectId, nodeId, "webApp", position, mergedData);

    const zoneSummary = (built.zones || [])
      .map((z) => `${z.id}(handle="${z.handleId}", access=${z.accessType})`)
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
      "Create or update a Next.js v16 WebApp node with routing/security zones (public & protected/role/org/payment gated), port, appSlug, defaultLoginRoute, and envVars. Always returns exact zone handleIds (`public-in`, `private-in`, `<zoneId>-in`) to wire WebPage nodes.",
    schema: z.object({
      nodeId: z.string().optional().describe("Existing webApp nodeId to update, or omit to create new"),
      label: z.string().describe("Display name of the Web App (e.g. 'Customer Portal')"),
      description: z.string().optional(),
      appSlug: z.string().optional(),
      port: z.number().optional().describe("Unique localhost port (auto-allocated from 3000 if omitted)"),
      authNodeId: z.string().optional().describe("Optional connected AuthNode ID"),
      defaultLoginRoute: z.string().optional().describe("Default login redirect path, e.g. '/login'"),
      zones: z
        .array(
          z.object({
            id: z.string().describe("Unique zone slug, e.g. 'public', 'private', 'admin'"),
            name: z.string().describe("Zone display name"),
            parentId: z.string().optional().describe("Optional parent zone ID for nested route groups"),
            accessType: z.enum(["public", "protected"]).default("public"),
            protectionMode: z.enum(["middleware", "server-guard"]).optional(),
            redirects: z.record(z.string(), z.string()).optional().describe("e.g. { unauthenticated: '/login', forbidden: '/403' }"),
          }),
        )
        .optional()
        .describe("Routing/security zones; defaults to 'public' + 'private'"),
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

    const currentZones = (webApp.data?.zones as Array<Record<string, unknown>> | undefined) || [];
    const zoneHandleId = getWebAppZoneHandleId(input.zoneId);
    const builtZone = buildWebAppZones([
      {
        id: input.zoneId,
        name: input.name,
        parentId: input.parentId,
        handleId: zoneHandleId,
        accessType: input.accessType,
        protectionMode: input.protectionMode,
        rule:
          input.redirects || input.accessType === "protected"
            ? {
                id: `rule-${input.zoneId}`,
                scope: "zone",
                redirects: input.redirects || { unauthenticated: "/login" },
              }
            : undefined,
      },
    ])[0]!;

    const existsIdx = currentZones.findIndex((z) => z.id === input.zoneId);
    const nextZones =
      existsIdx >= 0
        ? currentZones.map((z, idx) => (idx === existsIdx ? { ...z, ...builtZone } : z))
        : [...currentZones, builtZone];

    const expanded = Array.from(
      new Set([...((webApp.data?.expandedZones as string[] | undefined) || []), input.zoneId]),
    );

    await convexPatchNodeData(convex, projectId, webApp.id, {
      zones: nextZones,
      expandedZones: expanded,
    });

    return JSON.stringify({
      ok: true,
      webAppNodeId: webApp.id,
      zoneId: input.zoneId,
      handleId: zoneHandleId,
    });
  },
  {
    name: "manage_web_app_zone",
    description:
      "Add or update a routing/security zone on an existing WebApp node (supports nested parentId zones, protectionMode middleware/server-guard, and redirects).",
    schema: z.object({
      webAppNodeId: z.string(),
      zoneId: z.string().describe("Zone ID, e.g. 'admin', 'billing', 'public', 'private'"),
      name: z.string(),
      parentId: z.string().optional(),
      accessType: z.enum(["public", "protected"]).default("protected"),
      protectionMode: z.enum(["middleware", "server-guard"]).optional(),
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

    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId && n.type === "webPage")
      : undefined;
    const nodeId = existing?.id || generateCanvasId("page");

    const built = buildWebPageData({
      label: input.isLayout ? "layout" : input.label,
      route: input.route,
      description: input.description,
      zoneId: input.zoneId,
      accessType: input.accessType,
      requireAuth: input.requireAuth,
      allowedRoles: input.allowedRoles,
      requiredPlans: input.requiredPlans,
      allowedOrgRoles: input.allowedOrgRoles,
      redirectTo: input.redirectTo,
      isLayout: input.isLayout,
      layoutSidebarInitialized: input.layoutSidebarInitialized,
      layoutTopbarInitialized: input.layoutTopbarInitialized,
      renderMode: input.renderMode,
      uiPrompt: input.uiPrompt,
      sections: existing?.data?.sections as Array<Record<string, unknown>> | undefined,
    });

    const mergedData = existing ? { ...existing.data, ...built } : built;

    if (input.webAppNodeId) {
      const siblingPageIds = new Set(
        edges
          .filter((e) => e.source === input.webAppNodeId && e.target !== nodeId)
          .map((e) => e.target),
      );
      const siblingPages = nodes.filter(
        (n) => n.type === "webPage" && siblingPageIds.has(n.id),
      );
      const targetZone = input.zoneId || "public";
      if (built.isLayout) {
        const conflictLayout = siblingPages.find(
          (p) => Boolean(p.data?.isLayout) && ((p.data?.zoneId as string | undefined) || "public") === targetZone,
        );
        if (conflictLayout) {
          return JSON.stringify({
            ok: false,
            message: `Zone "${targetZone}" on WebApp "${input.webAppNodeId}" already has layout "${conflictLayout.id}". Update that nodeId instead.`,
          });
        }
      } else {
        const nextRoute = normalizePageRoute(built.route || "/");
        const conflictRoute = siblingPages.find(
          (p) => !p.data?.isLayout && normalizePageRoute((p.data?.route as string | undefined) || "/") === nextRoute,
        );
        if (conflictRoute) {
          return JSON.stringify({
            ok: false,
            message: `Route "${nextRoute}" already exists on WebApp "${input.webAppNodeId}" (page "${conflictRoute.id}"). Choose a distinct route or pass nodeId to update.`,
          });
        }
      }
    }

    // Position inside zone stack if webAppNodeId given
    const zonePagesCount = input.webAppNodeId
      ? edges.filter(
          (e) =>
            e.source === input.webAppNodeId &&
            (!input.zoneId || e.sourceHandle === getWebAppZoneHandleId(input.zoneId)),
        ).length
      : 0;

    const position =
      existing?.position ||
      computeNextTierPosition(nodes, "webPage", {
        anchorNodeId: input.webAppNodeId,
        offsetX: 430,
        offsetY: 0,
        stackOrder: built.isLayout ? 0 : Math.max(1, zonePagesCount),
      });

    await convexUpsertNode(convex, projectId, nodeId, "webPage", position, mergedData);

    // Connect automatically to WebApp zone if specified
    let wiringMessage = "";
    if (input.webAppNodeId) {
      const zoneHandle = getWebAppZoneHandleId(input.zoneId || "public");
      const alreadyWired = edges.some(
        (e) =>
          e.source === input.webAppNodeId &&
          e.target === nodeId &&
          e.targetHandle === WEB_PAGE_IN_HANDLE,
      );
      if (!alreadyWired) {
        const wireRes = await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: input.webAppNodeId,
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
        wiringMessage = ` Wired to WebApp ${input.webAppNodeId} (${zoneHandle} -> page-in).`;
      }
    }

    const sections = (mergedData.sections as Array<{ id: string; name: string }> | undefined) || [];
    return JSON.stringify({
      ok: true,
      nodeId,
      route: built.route,
      isLayout: built.isLayout,
      defaultSectionId: sections[0]?.id,
      message: `${existing ? "Updated" : "Created"} WebPage "${built.label}" (${built.isLayout ? "Zone Layout" : built.route}) [id=${nodeId}, sectionId=${sections[0]?.id}].${wiringMessage}`,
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
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const page = nodes.find((n) => n.id === input.webPageNodeId && n.type === "webPage");
    if (!page) {
      return `Error: webPage "${input.webPageNodeId}" not found.`;
    }

    const sectionId = input.sectionId || generateCanvasId("sec");

    const builtActions = (input.actions || []).map((act) => {
      const id = act.id || generateCanvasId("act");
      const builtSteps = (act.actionSteps || []).map((st) => ({
        id: generateCanvasId("astep"),
        ...st,
      }));
      return {
        id,
        name: act.name,
        event: act.event || "click",
        scope: act.scope || ("section" as const),
        ...(act.description ? { description: act.description } : {}),
        ...(act.navigationType ? { navigationType: act.navigationType } : {}),
        ...(act.targetRoute ? { targetRoute: act.targetRoute } : {}),
        ...(act.targetPageId ? { targetPageId: act.targetPageId } : {}),
        actionSteps: builtSteps,
      };
    });

    const builtStates = (input.stateObjects || []).map((st) => ({
      id: st.id || generateCanvasId("st"),
      name: st.name,
      type: st.type || "string",
      isArray: st.isArray ?? st.type.endsWith("[]"),
      ...(st.defaultValue !== undefined ? { defaultValue: st.defaultValue } : {}),
      ...(st.description ? { description: st.description } : {}),
      ...(st.storeNodeId ? { storeNodeId: st.storeNodeId } : {}),
      ...(st.storeName ? { storeName: st.storeName } : {}),
      ...(st.storeFieldId ? { storeFieldId: st.storeFieldId } : {}),
    }));

    const builtComponents = (input.componentBindings || []).map((comp) => {
      const matchedState = comp.stateName
        ? builtStates.find((s) => s.name === comp.stateName)
        : undefined;
      const matchedAction = comp.actionName
        ? builtActions.find((a) => a.name === comp.actionName)
        : undefined;
      return {
        id: comp.id || generateCanvasId("comp"),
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

    const prevSections =
      (page.data?.sections as Array<Record<string, unknown>> | undefined) || [];
    const newSection = {
      id: sectionId,
      name: input.name,
      renderMode: input.renderMode || "client",
      loadStrategy: input.loadStrategy || "eager",
      ...(input.description ? { description: input.description } : {}),
      ...(input.uiPrompt ? { uiPrompt: input.uiPrompt } : {}),
      actions: builtActions,
      stateObjects: builtStates,
      componentBindings: builtComponents,
    };

    const existingIdx = prevSections.findIndex((s) => s.id === sectionId);
    const nextSections =
      existingIdx >= 0
        ? prevSections.map((s, idx) => (idx === existingIdx ? { ...s, ...newSection } : s))
        : [...prevSections, newSection];

    await convexPatchNodeData(convex, projectId, page.id, { sections: nextSections });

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
        inHandle: getSectionStateInHandle(sectionId, st.id),
      })),
    });
  },
  {
    name: "upsert_web_page_section",
    description:
      "Add or update a PageSection inside a WebPage node with modern UI actions (`click`, `submit`, `onMount`, `interval`, `sse`, `websocket`), `actionSteps`, `stateObjects`, and Shadcn `componentBindings` (`sidebar`, `topbar`, `chat`, `table`, `card`, `input`, `button`, etc.). Returns exact action & state handle IDs for wiring.",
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
            defaultValue: z.any().optional(),
            description: z.string().optional(),
            storeNodeId: z.string().optional(),
            storeName: z.string().optional(),
            storeFieldId: z.string().optional(),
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
                    type: z.string().describe("'api_call' | 'auth' | 'transform' | 'navigation' | 'state_mutation' | 'browser_storage' | 'storage_put'"),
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
            propMappings: z.record(z.any()).optional(),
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

    const label = input.label || (targetPage?.data?.label as string | undefined) || "Page Ref";
    const built = buildPageRefData({
      label,
      targetPageId: input.targetPageId,
      targetPageLabel: (targetPage?.data?.label as string | undefined) || label,
      targetPageSlug: targetPage?.data?.route as string | undefined,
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

export const upsertAuthNodeTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);

    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId && n.type === "auth")
      : nodes.find((n) => n.type === "auth");
    const nodeId = existing?.id || generateCanvasId("auth");

    // Optionally ensure BetterAuth SchemaView DB + core tables exist
    let databaseId = input.databaseId || (existing?.data?.databaseId as string | undefined);
    const tableMappings: Record<string, string> = {
      ...((existing?.data?.tableMappings as Record<string, string> | undefined) || {}),
      ...(input.tableMappings || {}),
    };

    if (input.autoProvisionAuthTables !== false && input.framework !== "custom") {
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

      const requiredTables: Array<{
        mappingKey: string;
        tableName: string;
        cols: Array<{ name: string; type: string; isPrimaryKey?: boolean; isUnique?: boolean; isNotNull?: boolean }>;
      }> = [
        {
          mappingKey: "userEntityId",
          tableName: "user",
          cols: [
            { name: "id", type: "string", isPrimaryKey: true, isNotNull: true },
            { name: "name", type: "string", isNotNull: true },
            { name: "email", type: "string", isUnique: true, isNotNull: true },
            { name: "emailVerified", type: "boolean", isNotNull: true },
            { name: "image", type: "string" },
            { name: "role", type: "string" },
          ],
        },
        {
          mappingKey: "sessionEntityId",
          tableName: "session",
          cols: [
            { name: "id", type: "string", isPrimaryKey: true, isNotNull: true },
            { name: "token", type: "string", isUnique: true, isNotNull: true },
            { name: "expiresAt", type: "timestamp", isNotNull: true },
            { name: "userId", type: "string", isNotNull: true },
          ],
        },
        {
          mappingKey: "accountEntityId",
          tableName: "account",
          cols: [
            { name: "id", type: "string", isPrimaryKey: true, isNotNull: true },
            { name: "accountId", type: "string", isNotNull: true },
            { name: "providerId", type: "string", isNotNull: true },
            { name: "userId", type: "string", isNotNull: true },
          ],
        },
        {
          mappingKey: "verificationEntityId",
          tableName: "verification",
          cols: [
            { name: "id", type: "string", isPrimaryKey: true, isNotNull: true },
            { name: "identifier", type: "string", isNotNull: true },
            { name: "value", type: "string", isNotNull: true },
            { name: "expiresAt", type: "timestamp", isNotNull: true },
          ],
        },
      ];

      if (input.organization?.enabled) {
        requiredTables.push(
          {
            mappingKey: "orgEntityId",
            tableName: "organization",
            cols: [
              { name: "id", type: "string", isPrimaryKey: true, isNotNull: true },
              { name: "name", type: "string", isNotNull: true },
              { name: "slug", type: "string", isUnique: true },
            ],
          },
          {
            mappingKey: "memberEntityId",
            tableName: "member",
            cols: [
              { name: "id", type: "string", isPrimaryKey: true, isNotNull: true },
              { name: "organizationId", type: "string", isNotNull: true },
              { name: "userId", type: "string", isNotNull: true },
              { name: "role", type: "string", isNotNull: true },
            ],
          },
          {
            mappingKey: "invitationEntityId",
            tableName: "invitation",
            cols: [
              { name: "id", type: "string", isPrimaryKey: true, isNotNull: true },
              { name: "organizationId", type: "string", isNotNull: true },
              { name: "email", type: "string", isNotNull: true },
              { name: "status", type: "string", isNotNull: true },
            ],
          },
        );
      }

      for (const tbl of requiredTables) {
        if (tableMappings[tbl.mappingKey]) continue;
        const foundEntity = nodes.find(
          (n) =>
            n.type === "entity" &&
            (n.data?.tableName === tbl.tableName ||
              toFolderName((n.data?.label as string | undefined) || "") === tbl.tableName),
        );
        if (foundEntity) {
          tableMappings[tbl.mappingKey] = foundEntity.id;
        } else {
          const entId = generateCanvasId("entity");
          const entPos = computeNextTierPosition(nodes, "entity", { isSchemaView: true });
          const entData = buildEntityData({
            label: tbl.tableName,
            tableName: tbl.tableName,
            databaseId: dbNode.id,
            dbType: "relational",
            columns: tbl.cols,
          });
          await convexUpsertNode(convex, projectId, entId, "entity", entPos, entData);
          nodes.push({ id: entId, type: "entity", position: entPos, data: entData });
          tableMappings[tbl.mappingKey] = entId;
        }
      }
    }

    const plugins = new Set(input.plugins || ["bearer", "jwt"]);
    if (input.organization?.enabled) plugins.add("organization");
    if (input.rbac?.roles?.length) plugins.add("admin");

    const built = buildAuthData({
      label: input.label,
      description: input.description,
      framework: input.framework || "better_auth",
      version: input.version || "v1.6",
      plugins: Array.from(plugins),
      databaseId,
      dbAdapter: input.dbAdapter || "drizzle",
      tableMappings,
      providers: input.oauthProviders
        ? {
            emailPassword: {
              enabled: input.emailPasswordEnabled ?? true,
              requireVerification: false,
              minLength: 8,
            },
            socialEnabled: input.oauthProviders.length > 0,
            oauthEnabled: input.oauthProviders.length > 0,
            oauth: input.oauthProviders.map((p) => ({
              id: generateCanvasId("oauth"),
              provider: p,
              clientIdEnv: `${p.toUpperCase()}_CLIENT_ID`,
              clientSecretEnv: `${p.toUpperCase()}_CLIENT_SECRET`,
            })),
            magicLink: input.magicLink ?? false,
            passkey: input.passkey ?? false,
            accountLinking: { enabled: true, policy: "merge" },
          }
        : undefined,
      organization: input.organization,
      rbac: input.rbac,
      redirects: input.redirects,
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

    let wireNote = "";
    if (input.webAppNodeId) {
      const alreadyWired = edges.some(
        (e) =>
          (e.source === nodeId && e.target === input.webAppNodeId) ||
          (e.target === nodeId && e.source === input.webAppNodeId),
      );
      if (!alreadyWired) {
        const res = await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: nodeId,
          targetNodeId: input.webAppNodeId,
          sourceHandle: "auth-out",
          targetHandle: "auth-in",
        });
        wireNote = ` ${res.message}`;
      }
    }

    return JSON.stringify({
      ok: true,
      nodeId,
      databaseId,
      tableMappings,
      outHandle: "auth-out",
      message: `${existing ? "Updated" : "Created"} AuthNode "${built.label}" (id=${nodeId}, framework=${built.framework}).${wireNote}`,
    });
  },
  {
    name: "upsert_auth_node",
    description:
      "Create or update a BetterAuth AuthNode (email/password, OAuth providers, magicLink, passkey, RBAC, organizations, JWT/bearer, redirects). Automatically provisions or maps BetterAuth SchemaView database/entities (`user`, `session`, `account`, `verification`) and optionally wires `auth-out` -> `auth-in` on a WebApp node.",
    schema: z.object({
      nodeId: z.string().optional(),
      label: z.string().optional(),
      description: z.string().optional(),
      webAppNodeId: z.string().optional().describe("Optional WebApp nodeId to auto-connect `auth-out` -> `auth-in`"),
      framework: z.string().optional(),
      version: z.string().optional(),
      plugins: z.array(z.string()).optional(),
      databaseId: z.string().optional(),
      dbAdapter: z.string().optional(),
      tableMappings: z.record(z.string(), z.string()).optional(),
      emailPasswordEnabled: z.boolean().optional(),
      oauthProviders: z.array(z.string()).optional().describe("e.g. ['google', 'github']"),
      magicLink: z.boolean().optional(),
      passkey: z.boolean().optional(),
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
      redirects: z
        .object({
          signInPageUrl: z.string().optional(),
          signInPageNodeId: z.string().optional(),
          signUpPageUrl: z.string().optional(),
          signUpPageNodeId: z.string().optional(),
          signInRedirectUrl: z.string().optional(),
          signOutRedirectUrl: z.string().optional(),
        })
        .optional(),
      serviceAuthStrategy: z.enum(["auto", "jwks", "db", "http"]).optional(),
      trustedOrigins: z.array(z.string()).optional(),
      autoProvisionAuthTables: z.boolean().optional(),
    }),
  },
);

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

    const existingWebApp = input.webAppNodeId
      ? nodes.find((n) => n.id === input.webAppNodeId && n.type === "webApp")
      : nodes.find((n) => n.type === "webApp");
    const webAppId = existingWebApp?.id || generateCanvasId("webapp");

    const existingAuth = input.authNodeId
      ? nodes.find((n) => n.id === input.authNodeId && n.type === "auth")
      : nodes.find((n) => n.type === "auth");

    const bundle = planWebAppAndPagesBundle({
      appName: input.appName,
      description: input.description,
      appSlug: input.appSlug,
      port: input.port ?? (existingWebApp?.data?.port as string | undefined),
      securityPosture: input.securityPosture,
      protectionMode: input.protectionMode,
      defaultLoginRoute: input.defaultLoginRoute,
      authNodeId:
        input.securityPosture === "public"
          ? undefined
          : (existingAuth?.id ?? (existingWebApp?.data?.authNodeId as string | undefined)),
      includeZoneLayouts: input.includeZoneLayouts,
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
              ((p.data?.zoneId as string | undefined) || "public") === planned.zoneId,
          )
        : existingPages.find(
            (p) =>
              !p.data?.isLayout &&
              normalizePageRoute((p.data?.route as string | undefined) || "/") ===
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

    return JSON.stringify({
      ok: true,
      webAppNodeId: webAppId,
      securityPosture: bundle.securityPosture,
      port: bundle.webAppData.port,
      zones: bundle.webAppData.zones.map((z) => ({
        id: z.id,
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
      "High-level coordinator that creates/updates a Next.js v16 WebApp node, synthesizes public/protected security zones (`middleware` or `server-guard`), adds zone layouts and deduplicated WebPage nodes, prevents dangling `/login` redirects, and wires every page to its zone handle (plus `auth -> webApp` if an AuthNode exists).",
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
      authNodeId: z.string().optional(),
      includeZoneLayouts: z.boolean().optional(),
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
