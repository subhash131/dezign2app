import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  buildPageRefData,
  buildWebAppData,
  buildWebPageData,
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
  WEB_PAGE_IN_HANDLE,
  type NodeLike,
} from "@workspace/canvas";
import { computeNextTierPosition } from "../../layout/tierLayout";
import {
  convexPatchNodeData,
  convexRemoveEdge,
  convexUpsertNode,
  fetchCanvasElements,
} from "../../utils";
import {
  applyConnectionWithEffects,
  ensureCustomTypesOnGlobalNode,
  findMatchingServiceEndpointForApiCall,
  resolveCustomTypeRef,
  resolveToolContext,
  snapshotToCanvasRecords,
} from "../shared";
import { enrichActionSteps } from "../frontendStepConfig";
import {
  isPlainObject,
  readOptionalString,
  readPlainObjectArray,
  readSectionSummaries,
  readStringArray,
} from "./helpers";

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

function normalizeActionStepType(rawStep: Record<string, unknown>): string | undefined {
  const rawType =
    (typeof rawStep.type === "string" ? rawStep.type : undefined) ??
    (typeof rawStep.stepType === "string" ? rawStep.stepType : undefined) ??
    (typeof rawStep.actionType === "string" ? rawStep.actionType : undefined) ??
    (typeof rawStep.kind === "string" ? rawStep.kind : undefined) ??
    (typeof rawStep.step_type === "string" ? rawStep.step_type : undefined);

  if (rawType && rawType.trim()) {
    const normalized = rawType.trim().toLowerCase().replace(/[\s-]+/g, "_");
    const aliasMap: Record<string, string> = {
      service_call: "api_call",
      http_call: "api_call",
      http_request: "api_call",
      http: "api_call",
      fetch: "api_call",
      api: "api_call",
      call_api: "api_call",
      endpoint_call: "api_call",
      rest_call: "api_call",
      api_request: "api_call",
      toast: "notification",
      alert: "notification",
      notify: "notification",
      show_notification: "notification",
      navigate: "navigation",
      redirect: "navigation",
      route: "navigation",
      go_to: "navigation",
      set_state: "state_mutation",
      update_state: "state_mutation",
      mutate_state: "state_mutation",
      state_update: "state_mutation",
      local_storage: "browser_storage",
      session_storage: "browser_storage",
      localstorage: "browser_storage",
      sessionstorage: "browser_storage",
      upload: "storage_put",
      file_upload: "storage_put",
      s3_upload: "storage_put",
    };
    return aliasMap[normalized] ?? normalized;
  }

  if (
    rawStep.method !== undefined ||
    rawStep.route !== undefined ||
    rawStep.url !== undefined ||
    rawStep.endpointId !== undefined ||
    rawStep.serviceNodeId !== undefined
  ) {
    return "api_call";
  }
  if (rawStep.authOperation !== undefined) return "auth";
  if (
    rawStep.notifyMessage !== undefined ||
    rawStep.notifyType !== undefined ||
    rawStep.notifyLevel !== undefined
  ) {
    return "notification";
  }
  if (
    rawStep.targetRoute !== undefined ||
    rawStep.targetPageId !== undefined ||
    rawStep.navType !== undefined
  ) {
    return "navigation";
  }
  if (
    rawStep.stateKey !== undefined ||
    rawStep.stateStoreNodeId !== undefined ||
    rawStep.stateTargetKind !== undefined
  ) {
    return "state_mutation";
  }
  if (
    rawStep.storageKey !== undefined ||
    rawStep.storageEngine !== undefined ||
    rawStep.storageOperation !== undefined
  ) {
    return "browser_storage";
  }
  if (rawStep.storageNodeId !== undefined || rawStep.bucketId !== undefined) {
    return "storage_put";
  }
  if (rawStep.conditionExpr !== undefined) return "condition";
  return undefined;
}

function normalizeActionStepItem(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const next: Record<string, unknown> = { ...raw };
  const resolvedType = normalizeActionStepType(next);
  if (resolvedType) {
    next.type = resolvedType;
  }
  if (typeof next.stateValueSource === "string") {
    next.stateValueSource = { kind: "inline", value: next.stateValueSource };
  }
  if (Array.isArray(next.requestBindings)) {
    next.requestBindings = next.requestBindings.map((b) => {
      if (!isPlainObject(b)) return b;
      const nb: Record<string, unknown> = { ...b };
      if (typeof nb.slot === "string") {
        const s = nb.slot.trim().toLowerCase();
        if (s === "query") nb.slot = "query_param";
        else if (s === "path" || s === "params" || s === "param") nb.slot = "path_param";
        else if (s === "headers") nb.slot = "header";
      }
      if (typeof nb.source === "string") {
        nb.source = { kind: "inline", value: nb.source };
      } else if (isPlainObject(nb.source) && typeof nb.source.kind !== "string") {
        nb.source = { kind: "inline", ...nb.source };
      }
      return nb;
    });
  }
  return next;
}

function normalizeUpsertWebPageSectionInput(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const next: Record<string, unknown> = { ...raw };
  if (typeof next.webPageNodeId !== "string" || !next.webPageNodeId.trim()) {
    const alias =
      (typeof next.pageId === "string" && next.pageId.trim() ? next.pageId : undefined) ??
      (typeof next.nodeId === "string" && next.nodeId.trim() ? next.nodeId : undefined);
    if (alias) next.webPageNodeId = alias;
  }

  if (Array.isArray(next.actions)) {
    next.actions = next.actions.map((act) => {
      if (!isPlainObject(act)) return act;
      const na: Record<string, unknown> = { ...act };
      if (typeof na.event !== "string" && typeof na.trigger === "string") {
        na.event = na.trigger;
      }
      if (!Array.isArray(na.actionSteps) && Array.isArray(na.steps)) {
        na.actionSteps = na.steps;
      }
      if (Array.isArray(na.actionSteps)) {
        na.actionSteps = na.actionSteps.map(normalizeActionStepItem);
      }
      return na;
    });
  }

  if (Array.isArray(next.componentBindings)) {
    next.componentBindings = next.componentBindings.map((comp) => {
      if (!isPlainObject(comp)) return comp;
      const nc: Record<string, unknown> = { ...comp };
      if (typeof nc.component !== "string") {
        const alias =
          (typeof nc.componentType === "string" ? nc.componentType : undefined) ??
          (typeof nc.type === "string" ? nc.type : undefined);
        if (alias) nc.component = alias.trim().toLowerCase();
      }
      if (nc.propMappings === undefined && isPlainObject(nc.props)) {
        nc.propMappings = nc.props;
      }
      return nc;
    });
  }

  return next;
}

const upsertWebPageSectionBaseSchema = z.object({
  webPageNodeId: z
    .string()
    .describe("Existing WebPage node ID (e.g. 'page-...'), not a handle ID"),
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
});

export const upsertWebPageSectionTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges, endpoints } = snapshotToCanvasRecords(snapshot);

    const webPages = nodes.filter((n) => n.type === "webPage");
    const rawPageRef = input.webPageNodeId.trim();
    let page = webPages.find((n) => n.id === rawPageRef);
    if (!page) {
      const normalizedRef = rawPageRef.toLowerCase();
      const byLabelOrRoute = webPages.filter(
        (n) =>
          String(n.data?.label || "").trim().toLowerCase() === normalizedRef ||
          String(n.data?.route || "").trim().toLowerCase() === normalizedRef,
      );
      if (byLabelOrRoute.length === 1) {
        page = byLabelOrRoute[0];
      }
    }
    if (!page) {
      const available = webPages
        .slice(0, 12)
        .map((n) => `${n.id} (${String(n.data?.label || n.data?.route || "Page")})`)
        .join(", ");
      return `Error: webPage "${input.webPageNodeId}" not found.${available ? ` Available webPage nodeIds: ${available}` : ""}`;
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
    schema: z.preprocess(
      normalizeUpsertWebPageSectionInput,
      upsertWebPageSectionBaseSchema,
    ),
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
