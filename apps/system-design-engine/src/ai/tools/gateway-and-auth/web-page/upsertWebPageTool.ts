import { tool } from "@langchain/core/tools";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import {
  toConvexHookItem,
  toConvexPageSection,
  toConvexRealtimeConnection,
  toConvexWebPageAction,
} from "@workspace/backend/canvas/webPageSyncPayload";
import { z } from "zod";
import {
  buildWebAppData,
  buildWebPageData,
  computeWebPageRenameEffects,
  generateCanvasId,
  getWebAppZoneHandleId,
  hookItemSchema,
  hookReducerActionSchema,
  normalizePageRoute,
  reactHookTypeSchema,
  validateWebAppPageConnection,
  WEB_PAGE_IN_HANDLE,
  WEBSOCKET_HANDLE_PREFIXES,
  type EdgeLike,
  type HookItem,
  type NodeLike,
} from "@workspace/canvas";
import { buildNormalizedHookItem, type HookItemDraftInput } from "../../hookHelpers";
import { computeNextTierPosition } from "../../../layout/tierLayout";
import {
  convexPatchNodeData,
  convexRemoveEdge,
  convexUpsertNode,
  fetchCanvasElements,
} from "../../../utils";
import {
  applyConnectionWithEffects,
  resolveToolContext,
  snapshotToCanvasRecords,
  type CanvasNodeRecord,
} from "../../shared";
import type { CanvasNodeDataRecord } from "../../../utils";
import {
  extractHumanConversationText,
  isApiRoutePath,
  sanitizeWebPageLabelAndRoute,
} from "../../routeNaming";
import {
  isPlainObject,
  readOptionalString,
  readPlainObjectArray,
  readSectionSummaries,
  readStringArray,
} from "../helpers";
import {
  sanitizeWebPageActionForConvex,
  sanitizeWebPageHookForConvex,
  sanitizeWebPageSectionForConvex,
} from "./sectionInputNormalization";
import { isAuthRoutePage } from "./authPageGuard";
import { hydrateTargetWebPageNode } from "./sectionHelpers";
import { waitForInFlightAuth } from "../authAndPluginsTools";

function resolveAuthNodeForWebApp(
  targetWebApp: NodeLike | undefined,
  nodes: readonly NodeLike[],
  edges: readonly EdgeLike[],
): NodeLike | undefined {
  if (targetWebApp) {
    const authEdge = edges.find(
      (e) =>
        (e.target === targetWebApp.id && nodes.find((n) => n.id === e.source)?.type === "auth") ||
        (e.source === targetWebApp.id && nodes.find((n) => n.id === e.target)?.type === "auth"),
    );
    const linkedAuthId = authEdge
      ? authEdge.source === targetWebApp.id
        ? authEdge.target
        : authEdge.source
      : readOptionalString(targetWebApp.data, "authNodeId");
    if (linkedAuthId) {
      const found = nodes.find((n) => n.id === linkedAuthId && n.type === "auth");
      if (found) return found;
    }
  }
  return nodes.find((n) => n.type === "auth");
}

function validateProtectedPageRequirements(params: {
  effectiveAccessType: "public" | "private" | "role-gated" | "payment-gated" | "org-gated";
  resolvedAuthNode: NodeLike | undefined;
  nodes: readonly NodeLike[];
  inputAllowedRoles?: string[];
  existingData?: Record<string, unknown>;
}): { ok: true } | { ok: false; error: string; message: string } {
  const { effectiveAccessType, resolvedAuthNode, nodes, inputAllowedRoles, existingData } = params;
  if (!resolvedAuthNode) {
    return {
      ok: false,
      error: "auth_protection_missing",
      message: `Cannot create protected WebPage (${effectiveAccessType}) because no AuthNode is configured on the canvas. Configure auth protection via \`configure_auth\` or \`upsert_auth_node\` first (or create a public page with accessType="public").`,
    };
  }

  if (effectiveAccessType === "role-gated") {
    const authRbac = isPlainObject(resolvedAuthNode.data?.rbac)
      ? resolvedAuthNode.data.rbac
      : undefined;
    if (readStringArray(authRbac?.roles).length === 0) {
      return {
        ok: false,
        error: "rbac_not_configured",
        message: `Cannot create role-gated WebPage because AuthNode "${resolvedAuthNode.id}" has no \`rbac.roles\` configured. Update AuthNode via \`configure_auth\` or \`upsert_auth_node\` first.`,
      };
    }
    const effectiveAllowedRoles = inputAllowedRoles ?? readStringArray(existingData?.allowedRoles);
    if (effectiveAllowedRoles.length === 0) {
      return {
        ok: false,
        error: "allowed_roles_missing",
        message: `Role-gated WebPage requires non-empty \`allowedRoles\` (e.g. ["admin"]).`,
      };
    }
  }

  if (effectiveAccessType === "org-gated") {
    const authOrg = isPlainObject(resolvedAuthNode.data?.organization)
      ? resolvedAuthNode.data.organization
      : undefined;
    if (authOrg?.enabled !== true) {
      return {
        ok: false,
        error: "org_not_configured",
        message: `Cannot create org-gated WebPage because AuthNode "${resolvedAuthNode.id}" does not have \`organization.enabled: true\`. Update AuthNode via \`configure_auth\` or \`upsert_auth_node\` first.`,
      };
    }
  }

  if (effectiveAccessType === "payment-gated") {
    const hasPayments =
      nodes.some((n) => n.type === "payments") ||
      isPlainObject(resolvedAuthNode.data?.paymentsPlugin);
    if (!hasPayments) {
      return {
        ok: false,
        error: "payments_not_configured",
        message: `Cannot create payment-gated WebPage because no PaymentsNode is configured on the canvas. Call \`upsert_payments_node\` first.`,
      };
    }
  }

  return { ok: true };
}

/**
 * Create or update a `WebPage` node (standard Next.js page route or zone layout wrapper)
 * and wire it into its parent `WebApp` zone handle.
 */
export const upsertWebPageTool = tool(
  async (input, config) => {
    const { state, projectId, convex } = resolveToolContext(config);
    await waitForInFlightAuth(projectId);
    let snapshot = await fetchCanvasElements(convex, projectId);
    if (await waitForInFlightAuth(projectId)) {
      snapshot = await fetchCanvasElements(convex, projectId);
    }
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);
    const userText = extractHumanConversationText(state);
    const rawRouteInput = !input.isLayout
      ? input.route?.trim() ||
      (input.label.trim().toLowerCase() !== "layout" ? input.label.trim() : undefined)
      : undefined;
    const sanitizedPageIdentity = sanitizeWebPageLabelAndRoute({
      label: input.label,
      route: rawRouteInput,
      isLayout: input.isLayout,
      userText,
    });
    const effectiveInputRoute = input.isLayout
      ? undefined
      : sanitizedPageIdentity.route ||
      (sanitizedPageIdentity.label.startsWith("/")
        ? sanitizedPageIdentity.label
        : `/${sanitizedPageIdentity.label}`);
    // On WebPageNode & WebPageConfig, label and route are unified as the route (or "layout").
    const effectiveInputLabel = input.isLayout ? "layout" : effectiveInputRoute || "/";

    if (!input.isLayout && isApiRoutePath(effectiveInputRoute)) {
      return JSON.stringify({
        ok: false,
        error: "invalid_page_route_api",
        message: `Cannot create WebPage for API path "${effectiveInputRoute}". \`/api/*\` routes are Next.js API route handlers, NOT UI \`WebPage\` nodes. Connecting \`AuthNode\` -> \`WebAppNode\` automatically generates \`/api/auth/[...all]/route.ts\` (\`toNextJsHandler(auth)\`), \`lib/auth.ts\`, \`lib/auth-client.ts\`, and server session guards; auth UI actions use \`type: "auth"\` steps (\`authOperation\`: \`signInWithEmail\` | \`signUpWithEmail\` | \`signOut\` | \`signInSocial\`). Domain APIs belong on \`ServiceNode\` endpoints.`,
      });
    }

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

    const normalizedInputRoute =
      !input.isLayout && effectiveInputRoute
        ? normalizePageRoute(effectiveInputRoute)
        : undefined;
    const existing = await hydrateTargetWebPageNode({
      convex,
      projectId,
      nodes,
      page:
        (input.nodeId
          ? nodes.find((n) => n.id === input.nodeId && n.type === "webPage")
          : undefined) ??
        (!input.isLayout && normalizedInputRoute
          ? nodes.find((n) => {
            if (n.type !== "webPage" || n.data?.isLayout) return false;
            const nRoute = normalizePageRoute(
              readOptionalString(n.data, "route") || readOptionalString(n.data, "label") || "/",
            );
            return nRoute === normalizedInputRoute;
          })
          : undefined),
    });
    const nodeId = existing?.id || generateCanvasId("page");

    const webAppZones = readPlainObjectArray(targetWebApp?.data?.zones).map((z) => ({
      id: readOptionalString(z, "id") || "",
      handleId: readOptionalString(z, "handleId") || "",
      accessType: readOptionalString(z, "accessType") || "public",
    }));
    const requestedZone = input.zoneId
      ? webAppZones.find(
        (z) => z.id === input.zoneId || z.handleId === input.zoneId,
      )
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
        (input.zoneId !== undefined &&
          input.zoneId !== "public" &&
          input.zoneId !== "public-in" &&
          input.zoneId !== "zone-public")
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
    const effectiveRequireAuth = input.requireAuth ?? effectiveAccessType !== "public";
    const isProtectedPage =
      effectiveAccessType !== "public" ||
      effectiveRequireAuth ||
      requestedZone?.accessType === "protected";

    if (
      !input.isLayout &&
      isProtectedPage &&
      isAuthRoutePage({
        id: nodeId,
        type: "webPage",
        data: { route: effectiveInputRoute, label: effectiveInputLabel },
      })
    ) {
      return JSON.stringify({
        ok: false,
        error: "auth_page_must_be_public",
        message: `Authentication WebPage "${effectiveInputRoute || effectiveInputLabel}" MUST remain public (accessType="public", requireAuth=false, zoneId="public") so unauthenticated users can sign in or register.`,
      });
    }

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
      resolvedAuthNode = resolveAuthNodeForWebApp(targetWebApp, nodes, edges);
      if (!resolvedAuthNode) {
        // Allow any sibling auth tool call in the same parallel Promise.all batch to settle.
        await new Promise((resolve) => setTimeout(resolve, 0));
        await waitForInFlightAuth(projectId);
        const refreshed = snapshotToCanvasRecords(
          await fetchCanvasElements(convex, projectId),
        );
        nodes.length = 0;
        nodes.push(...refreshed.nodes);
        edges.length = 0;
        edges.push(...refreshed.edges);
        targetWebApp = input.webAppNodeId
          ? nodes.find((n) => n.id === input.webAppNodeId && n.type === "webApp")
          : nodes.find((n) => n.type === "webApp");
        resolvedAuthNode = resolveAuthNodeForWebApp(targetWebApp, nodes, edges);
      }
      const authCheck = validateProtectedPageRequirements({
        effectiveAccessType,
        resolvedAuthNode,
        nodes,
        inputAllowedRoles: input.allowedRoles,
        existingData: existing?.data,
      });
      if (!authCheck.ok) {
        return JSON.stringify({ ok: false, error: authCheck.error, message: authCheck.message });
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
            name:
              readOptionalString(n.data, "label") ||
              readOptionalString(n.data, "route") ||
              `Page ${idx + 1}`,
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
      await convexUpsertNode(convex, projectId, autoAppId, "webApp", autoAppPos, autoAppData);
      const createdApp: CanvasNodeRecord = {
        id: autoAppId,
        type: "webApp",
        position: autoAppPos,
        data: autoAppData as CanvasNodeDataRecord,
      };
      targetWebApp = createdApp;
      nodes.push(createdApp);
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
      label: input.isLayout ? "layout" : effectiveInputLabel,
      route: effectiveInputRoute,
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
        input.layoutSidebarInitialized ?? (input.isLayout ? isProtectedPage : undefined),
      layoutTopbarInitialized:
        input.layoutTopbarInitialized ?? (input.isLayout ? !isProtectedPage : undefined),
      layoutNavVariant: input.layoutNavVariant,
      layoutTitle:
        readOptionalString(
          readPlainObjectArray(targetWebApp?.data?.zones).find((z) => z.id === effectiveZoneId),
          "name",
        ) || (isProtectedPage ? "App Navigation" : "Dezign App"),
      layoutNavItems: derivedLayoutNavItems,
      renderMode: input.renderMode,
      uiPrompt: input.uiPrompt,
      pathParams: input.pathParams,
      queryParams: input.queryParams,
      sections: existingSections.length > 0 ? existingSections : undefined,
    });

    const existingWsListeners = readPlainObjectArray(existing?.data?.websocketListeners);
    const resolvedWsListeners =
      input.websocketListeners !== undefined
        ? input.websocketListeners.map((wl) => {
          const wsNode = wl.websocketNodeId
            ? nodes.find((n) => n.id === wl.websocketNodeId && n.type === "websocket")
            : nodes.find((n) => n.type === "websocket");
          const clientListeners = readPlainObjectArray(wsNode?.data?.clientListeners);
          const matchedCl =
            (wl.websocketListenerId
              ? clientListeners.find((c) => readOptionalString(c, "id") === wl.websocketListenerId)
              : undefined) ||
            (wl.eventName
              ? clientListeners.find(
                (c) =>
                  String(readOptionalString(c, "name") || "").toLowerCase() ===
                  wl.eventName!.trim().toLowerCase(),
              )
              : undefined);
          return {
            id: wl.id || generateCanvasId("wscl"),
            websocketNodeId: wsNode?.id || wl.websocketNodeId,
            websocketListenerId:
              readOptionalString(matchedCl, "id") || wl.websocketListenerId,
            eventName:
              wl.eventName || readOptionalString(matchedCl, "name") || undefined,
            ...(wl.description ? { description: wl.description } : {}),
          };
        })
        : existingWsListeners;

    const websocketEnabled =
      input.websocketEnabled ??
      (resolvedWsListeners.length > 0
        ? true
        : typeof existing?.data?.websocketEnabled === "boolean"
          ? existing.data.websocketEnabled
          : undefined);

    const parsedPrevLocalHooks = z.array(hookItemSchema).safeParse(existing?.data?.localHooks);
    const prevPageLocalHooks: HookItem[] = parsedPrevLocalHooks.success
      ? parsedPrevLocalHooks.data
      : [];
    const removePageHookNames = new Set(
      (input.removeLocalHookNames ?? []).map((n) => n.trim().toLowerCase()).filter(Boolean),
    );
    let workingPageLocalHooks: HookItem[] = input.clearLocalHooks
      ? []
      : prevPageLocalHooks.filter(
        (h) => !removePageHookNames.has(h.name.trim().toLowerCase()),
      );
    for (const draft of input.localHooks ?? []) {
      const existingLocal = workingPageLocalHooks.find(
        (h) =>
          (draft.id && h.id === draft.id) ||
          h.name.trim().toLowerCase() === draft.name.trim().toLowerCase(),
      );
      const builtLocal = buildNormalizedHookItem(
        draft as HookItemDraftInput,
        "page",
        existingLocal,
      );
      if (!builtLocal.ok) {
        return JSON.stringify({
          ok: false,
          error: "invalid_page_hook_scope",
          message: builtLocal.error,
        });
      }
      workingPageLocalHooks = existingLocal
        ? workingPageLocalHooks.map((h) =>
          h.id === existingLocal.id ? builtLocal.hook : h,
        )
        : [...workingPageLocalHooks, builtLocal.hook];
    }
    const hasPageLocalHooksField =
      workingPageLocalHooks.length > 0 ||
      input.localHooks !== undefined ||
      input.clearLocalHooks === true ||
      (input.removeLocalHookNames?.length ?? 0) > 0 ||
      prevPageLocalHooks.length > 0;

    const mergedData = {
      ...(existing ? { ...existing.data, ...built } : built),
      ...(websocketEnabled !== undefined ? { websocketEnabled } : {}),
      ...(resolvedWsListeners.length > 0 || input.websocketListeners !== undefined
        ? { websocketListeners: resolvedWsListeners }
        : {}),
      ...(hasPageLocalHooksField ? { localHooks: workingPageLocalHooks } : {}),
    };
    const effectiveWebAppId = input.webAppNodeId || targetWebApp?.id;

    if (effectiveWebAppId) {
      const effectiveZoneHandle = getWebAppZoneHandleId(effectiveZoneId);
      const webAppNodeForCheck: NodeLike =
        targetWebApp ?? { id: effectiveWebAppId, type: "webApp", data: {} };
      const pageValidation = validateWebAppPageConnection({
        webAppNode: webAppNodeForCheck,
        pageNode: {
          id: nodeId,
          type: "webPage",
          data: mergedData,
        },
        zoneHandle: effectiveZoneHandle,
        nodes,
        edges,
      });
      if (!pageValidation.valid) {
        return JSON.stringify({
          ok: false,
          error:
            pageValidation.code === "DUPLICATE_LAYOUT"
              ? "duplicate_layout"
              : "duplicate_page_route",
          message: pageValidation.message,
        });
      }
    }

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

    const wpSections = Array.isArray((mergedData as Record<string, unknown>).sections)
      ? ((mergedData as Record<string, unknown>).sections as unknown[]).map((sec) =>
          isPlainObject(sec) ? sanitizeWebPageSectionForConvex(sec) : sec,
        )
      : undefined;
    const wpEvents = Array.isArray((mergedData as Record<string, unknown>).events)
      ? ((mergedData as Record<string, unknown>).events as unknown[]).map((evt) =>
          isPlainObject(evt) ? sanitizeWebPageActionForConvex(evt) : evt,
        )
      : undefined;
    const wpLocalHooks = Array.isArray((mergedData as Record<string, unknown>).localHooks)
      ? ((mergedData as Record<string, unknown>).localHooks as unknown[]).map((hk) =>
          isPlainObject(hk) ? sanitizeWebPageHookForConvex(hk) : hk,
        )
      : undefined;
    const wpRealtime = (mergedData as Record<string, unknown>).realtimeConnections;
    if (
      wpSections !== undefined ||
      wpEvents !== undefined ||
      wpLocalHooks !== undefined ||
      wpRealtime !== undefined
    ) {
      await convex.mutation(api.canvas.syncWebPageSubResources, {
        projectId: projectId as Id<"projects">,
        nodeId,
        ...(wpSections !== undefined
          ? { sections: wpSections.map(toConvexPageSection) }
          : {}),
        ...(wpEvents !== undefined
          ? { events: wpEvents.map(toConvexWebPageAction) }
          : {}),
        ...(wpLocalHooks !== undefined
          ? { localHooks: wpLocalHooks.map(toConvexHookItem) }
          : {}),
        ...(Array.isArray(wpRealtime)
          ? { realtimeConnections: wpRealtime.map(toConvexRealtimeConnection) }
          : {}),
      });
    }

    let wiringMessage = autoCreatedWebAppNote;
    if (existing && !built.isLayout) {
      const renameEffects = computeWebPageRenameEffects({
        pageNodeId: nodeId,
        existingPageData: existing.data as Record<string, unknown> | undefined,
        newLabel: built.label,
        newRouteInput: built.route,
        nodes,
      });
      for (const authPatch of renameEffects.authNodePatches) {
        await convexPatchNodeData(convex, projectId, authPatch.nodeId, {
          redirects: authPatch.redirects,
        });
      }
      if (renameEffects.authNodePatches.length > 0) {
        wiringMessage += ` Cascaded route update to ${renameEffects.authNodePatches.length} Auth node(s).`;
      }
    }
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

    if (effectiveWebAppId) {
      const matchedTargetZone = webAppZones.find((z) => z.id === effectiveZoneId);
      const zoneHandle = matchedTargetZone?.handleId || getWebAppZoneHandleId(effectiveZoneId);
      const existingWebAppEdges = edges.filter(
        (e) =>
          e.source === effectiveWebAppId &&
          e.target === nodeId &&
          e.targetHandle === WEB_PAGE_IN_HANDLE,
      );
      const alreadyWired = existingWebAppEdges.some((e) => e.sourceHandle === zoneHandle);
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

    if (websocketEnabled && resolvedWsListeners.length > 0) {
      for (const wl of resolvedWsListeners) {
        const wlId = readOptionalString(wl, "id");
        const wsNodeId = readOptionalString(wl, "websocketNodeId");
        const wsListenerId = readOptionalString(wl, "websocketListenerId");
        const evName = readOptionalString(wl, "eventName");
        if (wlId && wsNodeId && wsListenerId) {
          const wsWireRes = await applyConnectionWithEffects({
            convex,
            projectId,
            sourceNodeId: wsNodeId,
            targetNodeId: nodeId,
            sourceHandle: `${WEBSOCKET_HANDLE_PREFIXES.CLIENT_LISTEN_OUT}${wsListenerId}`,
            targetHandle: `${WEBSOCKET_HANDLE_PREFIXES.PAGE_WS_LISTENER_IN}${wlId}`,
            extraEdgeData: evName ? { label: evName } : undefined,
          });
          if (wsWireRes.ok) {
            wiringMessage += ` Wired WebSocket listener "${evName || wsListenerId}" (${wsNodeId}) -> ${nodeId}.`;
          }
        }
      }
    }

    const sections = readSectionSummaries(mergedData.sections);
    const localHooksSummary = Array.isArray(wpLocalHooks)
      ? wpLocalHooks.map((h) => ({
        id: (h as { id?: string }).id,
        name: (h as { name?: string }).name,
        hookType: (h as { hookType?: string }).hookType,
      }))
      : [];
    return JSON.stringify({
      ok: true,
      nodeId,
      label: built.label,
      route: built.route,
      ...(built.pathParams ? { pathParams: built.pathParams } : {}),
      ...(built.queryParams ? { queryParams: built.queryParams } : {}),
      accessType: built.accessType,
      zoneId: effectiveZoneId,
      isLayout: built.isLayout,
      defaultSectionId: sections[0]?.id,
      ...(localHooksSummary.length > 0 ? { localHooks: localHooksSummary } : {}),
      message: `${existing ? "Updated" : "Created"} WebPage "${built.label}" (${built.isLayout ? "Zone Layout" : built.route}, access=${built.accessType}) [id=${nodeId}, sectionId=${sections[0]?.id}].${wiringMessage}`,
    });
  },
  {
    name: "upsert_web_page",
    description:
      "Create or update a WebPage node (standard Next.js page route OR zone layout wrapper when isLayout=true). Can automatically wire the page to its parent WebApp zone handle (`public-in`, `private-in`, `<zoneId>-in`) while enforcing unique routes and max 1 layout per zone.",
    schema: z.object({
      nodeId: z.string().optional(),
      webAppNodeId: z
        .string()
        .optional()
        .describe("Parent WebApp node ID to auto-connect into the specified zone"),
      zoneId: z.string().optional().describe("Target zone ID on WebApp, e.g. 'public', 'private'"),
      label: z
        .string()
        .describe(
          "WebPage route (e.g. '/', '/chat', '/c/[id]', '/login', or 'layout' when isLayout=true). On WebPage nodes, label and route are unified as the route itself. Never append 'Page' or '-page' unless the user explicitly requested it (e.g. 'chat-page').",
        ),
      route: z
        .string()
        .optional()
        .describe(
          "Navigation URL path e.g. '/', '/chat', '/c/[id]', '/c/[id]?tab=overview'. Unified with `label`. Dynamic segments like '/c/[id]' and query strings like '?tab=overview' automatically configure pathParams and queryParams.",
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
        .describe(
          "Dynamic route path parameters (e.g. [{ name: 'id', type: 'string', required: true }] for '/c/[id]'). Automatically extracted from '[param]' segments in route/label, or synced into the route if omitted.",
        ),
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
        .describe(
          "URL query parameters (e.g. [{ name: 'tab', type: 'string', defaultValue: 'overview', required: false }]). Also automatically extracted from '?key=value' in route/label.",
        ),
      description: z.string().optional(),
      isLayout: z
        .boolean()
        .optional()
        .describe("True to act as the Next.js layout.tsx wrapper for its zone (max 1 per zone)"),
      layoutSidebarInitialized: z.boolean().optional(),
      layoutTopbarInitialized: z.boolean().optional(),
      layoutNavVariant: z
        .enum(["topbar", "sidebar", "both"])
        .optional()
        .describe("Navigation shell for layout nodes: 'topbar' (public default), 'sidebar' (protected default), or 'both'"),
      accessType: z
        .enum(["public", "private", "role-gated", "payment-gated", "org-gated"])
        .optional(),
      requireAuth: z.boolean().optional(),
      allowedRoles: z.array(z.string()).optional(),
      requiredPlans: z.array(z.string()).optional(),
      allowedOrgRoles: z.array(z.string()).optional(),
      redirectTo: z.string().optional(),
      renderMode: z.enum(["server", "client"]).optional(),
      uiPrompt: z.string().optional(),
      websocketEnabled: z
        .boolean()
        .optional()
        .describe("Enable WebSocketNode client listeners on this WebPage"),
      websocketListeners: z
        .array(
          z.object({
            id: z.string().optional(),
            websocketNodeId: z.string().optional(),
            websocketListenerId: z
              .string()
              .optional()
              .describe("Client listener ID from WebSocketNode.data.clientListeners[]"),
            eventName: z.string().optional(),
            description: z.string().optional(),
          }),
        )
        .optional()
        .describe(
          "WebSocketNode client listeners subscribed by this WebPage (auto-wires ws-client-listen-out-<websocketListenerId> -> ws-client-listen-in-<id>)",
        ),
      localHooks: z
        .array(
          z.object({
            id: z.string().optional(),
            name: z.string(),
            hookType: reactHookTypeSchema.default("useState"),
            description: z.string().optional(),
            valueType: z.string().optional(),
            setterName: z.string().optional(),
            initialValue: z.string().optional(),
            deps: z.array(z.string()).optional(),
            effectTrigger: z.enum(["mount", "deps", "render"]).optional(),
            providerName: z.string().optional(),
            actions: z
              .array(hookReducerActionSchema.extend({ id: z.string().optional() }))
              .optional(),
            logicMode: z.enum(["natural_language", "code", "steps"]).optional(),
            prompt: z.string().optional(),
            code: z.string().optional(),
            actionSteps: z.array(z.any()).optional(),
          }),
        )
        .optional()
        .describe("Page-scoped React hooks (useState, useMemo, useEffect, useCallback, useContext, etc.)"),
      removeLocalHookNames: z.array(z.string()).optional(),
      clearLocalHooks: z.boolean().optional(),
    }),
  },
);
