import { tool } from "@langchain/core/tools";
import type { CanvasContextReference } from "@workspace/types";
import { z } from "zod";
import {
  computeWebPageRenameEffects,
  flattenAllPipelineSteps,
  getWebAppZoneHandleId,
  isCanonicalBetterAuthEntityName,
  isCanonicalLangGraphEntityName,
  pageRouteToFolderPath,
  parseRouteWithQueryParams,
  validateUniqueTransformerName,
  WEB_PAGE_IN_HANDLE,
  type PipelineStepDraft,
} from "@workspace/canvas";
import { targetedCanvasElementsInputSchema } from "@workspace/canvas/schemas";
import {
  convexPatchNodeData,
  convexRemoveEdge,
  convexRemoveNode,
  fetchCanvasElements,
  fetchTargetedCanvasElements,
  formatCanvasState,
  formatToolErrorSummary,
} from "../utils";
import { hydrateTargetedWebPagesInSnapshot } from "./gateway-and-auth/web-page/webPageReadHelpers";
import { applyConnectionWithEffects, deepMergePlainObjects, resolveToolContext } from "./shared";
import {
  getAllowedNodePatchKeys,
  validateNodePatchAgainstSchema,
} from "./nodeSchemaContext";

export const inspectCanvasGraphInputSchema = targetedCanvasElementsInputSchema.extend({
  detail: z
    .enum(["topology", "compact", "full"])
    .optional()
    .describe(
      "Detail level: 'compact' (all domain fields, grouped 1-hop connections, no handle/coord/edge-UUID noise — default), 'topology' (minimal overview), or 'full' (raw handles, internal JSON, and coordinates).",
    ),
  edgeDirection: z
    .enum(["in", "out", "both"])
    .optional()
    .describe("Filter returned connections by direction relative to requested nodes (default 'both')."),
  includeEdgeIds: z
    .boolean()
    .optional()
    .describe("Include raw edge IDs (`{edge:...}`) on connection lines (default false)."),
  includeNeighborDetails: z
    .boolean()
    .optional()
    .describe("Expand 1-hop neighbor nodes into full node blocks instead of inline 1-hop references (default false)."),
});

function collectMissingValidationTargetNodeIds(
  snapshot: Awaited<ReturnType<typeof fetchCanvasElements>>,
): string[] {
  const knownIds = new Set(snapshot.rawNodes.map((n) => n.nodeId));
  const missing = new Set<string>();
  const addIfMissing = (candidate: unknown) => {
    if (typeof candidate !== "string") return;
    const trimmed = candidate.trim();
    if (trimmed && !knownIds.has(trimmed)) {
      missing.add(trimmed);
    }
  };

  for (const n of snapshot.rawNodes) {
    const data = n.data as Record<string, unknown> | undefined;
    if (!data) continue;
    if (n.type === "db_ref") {
      addIfMissing(data.tableRef);
    } else if (n.type === "redis-cache") {
      addIfMissing(data.schemaRef);
    } else if (n.type === "transformer_ref" && typeof data.transformerRef === "string") {
      const ref = data.transformerRef.trim();
      if (ref && !knownIds.has(ref)) {
        const matchedByName = snapshot.rawNodes.some(
          (other) =>
            other.type === "transformer" &&
            (other.data?.functionName === ref || other.data?.label === ref),
        );
        if (!matchedByName) missing.add(ref);
      }
    }
  }

  for (const item of [...snapshot.endpoints, ...snapshot.events]) {
    const rootSteps = Array.isArray(item.pipelineSteps)
      ? (item.pipelineSteps as PipelineStepDraft[])
      : [];
    for (const s of flattenAllPipelineSteps(rootSteps)) {
      if (s.enabled === false) continue;
      addIfMissing(s.tableNodeId);
      addIfMissing(s.databaseId);
      addIfMissing(s.dbRefNodeId);
      addIfMissing(s.transformerNodeId);
      addIfMissing(s.langGraphTargetNodeId);
      addIfMissing(s.websocketNodeId);
      addIfMissing(s.webrtcNodeId);
      addIfMissing(s.externalNodeId);
      addIfMissing(s.serviceId);
      addIfMissing(s.emailNodeId);
      addIfMissing(s.paymentsNodeId);
      addIfMissing(s.brokerNodeId);
      addIfMissing(s.storageNodeId);
    }
  }

  return Array.from(missing);
}

export const inspectCanvasGraphTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const hasFilters = Boolean(
      input.nodeIds?.length ||
        input.endpointRefs?.length ||
        input.eventRefs?.length ||
        input.testCaseIds?.length ||
        input.identityProviderRefs?.length,
    );
    const filterPayload = {
      ...(input.nodeIds ? { nodeIds: input.nodeIds } : {}),
      ...(input.endpointRefs ? { endpointRefs: input.endpointRefs } : {}),
      ...(input.eventRefs ? { eventRefs: input.eventRefs } : {}),
      ...(input.testCaseIds ? { testCaseIds: input.testCaseIds } : {}),
      ...(input.identityProviderRefs
        ? { identityProviderRefs: input.identityProviderRefs }
        : {}),
      ...(input.includeConnectedEdges !== undefined
        ? { includeConnectedEdges: input.includeConnectedEdges }
        : {}),
    };
    const snapshot = hasFilters
      ? await fetchTargetedCanvasElements(convex, projectId, filterPayload)
      : await fetchCanvasElements(convex, projectId);

    const requestedPrimaryIds = new Set<string>();
    for (const id of input.nodeIds ?? []) {
      if (id.trim()) requestedPrimaryIds.add(id.trim());
    }
    for (const ref of input.endpointRefs ?? []) {
      if (ref.nodeId.trim()) requestedPrimaryIds.add(ref.nodeId.trim());
    }
    for (const ref of input.eventRefs ?? []) {
      if (ref.nodeId.trim()) requestedPrimaryIds.add(ref.nodeId.trim());
    }
    for (const ref of input.identityProviderRefs ?? []) {
      if (ref.nodeId.trim()) requestedPrimaryIds.add(ref.nodeId.trim());
    }
    if (input.testCaseIds?.length) {
      const tcSet = new Set(input.testCaseIds.map((id) => id.trim()).filter(Boolean));
      for (const tc of snapshot.testCases) {
        if (tcSet.has(tc.id) && tc.targetNodeId) {
          requestedPrimaryIds.add(tc.targetNodeId);
        }
      }
    }

    const scopeToPrimaryOnly =
      hasFilters && requestedPrimaryIds.size > 0 && !input.includeNeighborDetails;
    const rawPrimaryNodes = scopeToPrimaryOnly
      ? snapshot.rawNodes.filter((n) => requestedPrimaryIds.has(n.nodeId))
      : snapshot.rawNodes;
    const hydrationTargets = scopeToPrimaryOnly
      ? requestedPrimaryIds
      : new Set(rawPrimaryNodes.map((n) => n.nodeId));
    const primaryNodes =
      hasFilters && rawPrimaryNodes.some((n) => n.type === "webPage")
        ? await hydrateTargetedWebPagesInSnapshot({
            convex,
            projectId,
            nodes: rawPrimaryNodes,
            targetNodeIds: hydrationTargets,
          })
        : rawPrimaryNodes;
    const neighborNodes = scopeToPrimaryOnly
      ? snapshot.rawNodes.filter((n) => !requestedPrimaryIds.has(n.nodeId))
      : [];
    const primaryEdges = scopeToPrimaryOnly
      ? snapshot.rawEdges.filter(
          (e) =>
            requestedPrimaryIds.has(e.source) || requestedPrimaryIds.has(e.target),
        )
      : snapshot.rawEdges;
    const extraConnectedEdges = scopeToPrimaryOnly
      ? snapshot.rawEdges.filter(
          (e) =>
            !requestedPrimaryIds.has(e.source) && !requestedPrimaryIds.has(e.target),
        )
      : [];

    let validationNodes = snapshot.rawNodes;
    if (hasFilters) {
      const missingTargetIds = collectMissingValidationTargetNodeIds(snapshot);
      if (missingTargetIds.length > 0) {
        try {
          const extraSnapshot = await fetchTargetedCanvasElements(convex, projectId, {
            nodeIds: missingTargetIds,
            includeConnectedEdges: false,
          });
          if (extraSnapshot.rawNodes.length > 0) {
            const merged = new Map(snapshot.rawNodes.map((n) => [n.nodeId, n]));
            for (const extraNode of extraSnapshot.rawNodes) {
              merged.set(extraNode.nodeId, extraNode);
            }
            validationNodes = Array.from(merged.values());
          }
        } catch {
          // Non-fatal: continue with existing snapshot nodes
        }
      }
    }

    const effectiveDetail = input.detail ?? "compact";
    const isTopology = effectiveDetail === "topology";
    const isFull = effectiveDetail === "full";
    const formatted = formatCanvasState(
      {
        nodes: primaryNodes.map((n) => ({
          id: n.nodeId,
          nodeId: n.nodeId,
          type: n.type,
          data: n.data,
          position: n.position,
        })),
        edges: primaryEdges.map((e) => ({
          id: e.edgeId,
          edgeId: e.edgeId,
          source: e.source,
          target: e.target,
          type: e.type,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
          label: (e.data?.label as string | undefined) || undefined,
        })),
        endpoints: scopeToPrimaryOnly
          ? snapshot.endpoints.filter((ep) => requestedPrimaryIds.has(ep.nodeId))
          : snapshot.endpoints,
        events: scopeToPrimaryOnly
          ? snapshot.events.filter((ev) => requestedPrimaryIds.has(ev.nodeId))
          : snapshot.events,
        identityProviders: scopeToPrimaryOnly
          ? snapshot.identityProviders.filter((p) =>
              requestedPrimaryIds.has(p.nodeId),
            )
          : snapshot.identityProviders,
        testCases: scopeToPrimaryOnly
          ? snapshot.testCases.filter(
              (tc) => !tc.targetNodeId || requestedPrimaryIds.has(tc.targetNodeId),
            )
          : snapshot.testCases,
      },
      {
        detail: isTopology ? "topology" : isFull ? "full" : undefined,
        includeToon: false,
        connectionFormat: "grouped",
        ...(scopeToPrimaryOnly ? { primaryNodeIds: requestedPrimaryIds } : {}),
        ...(input.edgeDirection ? { edgeDirection: input.edgeDirection } : {}),
        includeEdgeIds: Boolean(input.includeEdgeIds),
        includePositions: isFull,
        includeDeterministicHandles: isFull,
        includeInternalMappings: isFull,
        collapseCrudOps: isTopology,
        collapseBulkEdges: !isFull,
        ...(neighborNodes.length > 0
          ? {
              connectedNodes: neighborNodes.map((n) => ({
                id: n.nodeId,
                nodeId: n.nodeId,
                type: n.type,
                data: n.data,
              })),
            }
          : {}),
        ...(extraConnectedEdges.length > 0
          ? { connectedEdges: extraConnectedEdges }
          : {}),
        validationNodes: validationNodes.map((n) => ({
          id: n.nodeId,
          nodeId: n.nodeId,
          type: n.type,
          position: n.position,
          data: n.data,
        })),
        validationEdges: snapshot.rawEdges.map((e) => ({
          id: e.edgeId,
          edgeId: e.edgeId,
          source: e.source,
          target: e.target,
          type: e.type,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
        })),
        ...(hasFilters && input.includeConnectedEdges === false
          ? { omitDisconnectedDiagnostics: true }
          : {}),
      },
    );

    return formatted;
  },
  {
    name: "inspect_canvas_graph",
    description:
      "Fetch live canvas state with compact node-scoped incoming/outgoing connections. Pass nodeIds/endpointRefs/eventRefs/testCaseIds to inspect specific targets and their 1-hop neighbors, or omit filters for a compact full-canvas topology overview.",
    schema: inspectCanvasGraphInputSchema,
  },
);

const READONLY_ENTITY_PROTECTED_KEYS = new Set([
  "label",
  "tableName",
  "columns",
  "indexes",
  "readOnly",
  "isReadOnly",
  "systemBadge",
  "databaseId",
  "dbType",
]);

const VALID_WEB_PAGE_ACCESS_TYPES = new Set([
  "public",
  "private",
  "role-gated",
  "payment-gated",
  "org-gated",
]);

function normalizeWebPagePatch(
  existingData: Record<string, unknown>,
  rawPatch: Record<string, unknown>,
): { ok: true; patch: Record<string, unknown> } | { ok: false; error: string; message: string } {
  const patch: Record<string, unknown> = { ...rawPatch };

  if ("access" in patch) {
    if (patch.accessType === undefined && typeof patch.access === "string") {
      patch.accessType = patch.access;
    }
    delete patch.access;
  }
  if ("zone" in patch) {
    if (patch.zoneId === undefined && typeof patch.zone === "string") {
      patch.zoneId = patch.zone;
    }
    delete patch.zone;
  }
  if ("requiresAuth" in patch) {
    if (patch.requireAuth === undefined && typeof patch.requiresAuth === "boolean") {
      patch.requireAuth = patch.requiresAuth;
    }
    delete patch.requiresAuth;
  }

  if (typeof patch.accessType === "string") {
    if (!VALID_WEB_PAGE_ACCESS_TYPES.has(patch.accessType)) {
      return {
        ok: false,
        error: "invalid_access_type",
        message: `Invalid webPage accessType "${patch.accessType}". Expected one of: public, private, role-gated, payment-gated, org-gated.`,
      };
    }
    if (patch.requireAuth === undefined) {
      patch.requireAuth = patch.accessType !== "public";
    }
  }

  const isLayout =
    patch.isLayout === true ||
    (patch.isLayout !== false && existingData.isLayout === true);

  if (
    !isLayout &&
    (typeof patch.route === "string" ||
      typeof patch.path === "string" ||
      typeof patch.label === "string")
  ) {
    const rawRoute = String(patch.route ?? patch.path ?? patch.label ?? "").trim();
    if (rawRoute && rawRoute.toLowerCase() !== "layout") {
      const parsed = parseRouteWithQueryParams(
        rawRoute.startsWith("/") ? rawRoute : `/${rawRoute}`,
      );
      const canonicalRoute = parsed.route || "/";
      patch.label = canonicalRoute;
      patch.route = canonicalRoute;
      patch.path = canonicalRoute;
      patch.pageSlug = pageRouteToFolderPath(canonicalRoute);
      patch.isRoot = canonicalRoute === "/";
      if (parsed.extractedPathParams.length > 0 && patch.pathParams === undefined) {
        patch.pathParams = parsed.extractedPathParams;
      }
      if (parsed.extractedQueryParams.length > 0 && patch.queryParams === undefined) {
        patch.queryParams = parsed.extractedQueryParams;
      }
    }
  }

  const allowedKeys = getAllowedNodePatchKeys("webPage");
  const unknownKeys = Object.keys(patch).filter((k) => !allowedKeys.has(k));
  if (unknownKeys.length > 0) {
    return {
      ok: false,
      error: "invalid_patch_fields",
      message: `Invalid webPage patch field(s): [${unknownKeys.join(", ")}]. Use valid fields (e.g. accessType, zoneId, requireAuth, label, route, description, pathParams, queryParams) or call \`upsert_web_page\`.`,
    };
  }

  return { ok: true, patch };
}

export const patchNodeDataTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const targetNode = snapshot.rawNodes.find((n) => n.nodeId === input.nodeId);
    if (!targetNode) {
      const owningSectionPage = input.nodeId
        ? snapshot.rawNodes.find(
            (n) =>
              n.type === "webPage" &&
              Array.isArray(n.data?.sections) &&
              n.data.sections.some(
                (sec: unknown) =>
                  sec &&
                  typeof sec === "object" &&
                  (sec as { id?: unknown }).id === input.nodeId,
              ),
          )
        : undefined;
      if (owningSectionPage) {
        return JSON.stringify({
          ok: false,
          error: "section_id_not_node_id",
          message: `"${input.nodeId}" is a WebPage section ID inside WebPage "${owningSectionPage.nodeId}" (${String(owningSectionPage.data?.route || owningSectionPage.data?.label || owningSectionPage.nodeId)}), NOT a canvas node ID. Do NOT call \`patch_node_data\` with a section ID — call \`upsert_web_page_action\`, \`add_web_page_action\`, \`upsert_web_page_state\`, \`upsert_web_page_component\`, or \`upsert_web_page_section\` with \`webPageNodeId: "${owningSectionPage.nodeId}"\` and \`sectionId: "${input.nodeId}"\`.`,
        });
      }
      if (input.nodeId) {
        for (const pageNode of snapshot.rawNodes) {
          if (pageNode.type !== "webPage" || !Array.isArray(pageNode.data?.sections)) continue;
          for (const sec of pageNode.data.sections) {
            if (!sec || typeof sec !== "object") continue;
            const secRec = sec as { id?: unknown; actions?: unknown };
            if (!Array.isArray(secRec.actions)) continue;
            const matchedAction = secRec.actions.find(
              (a: unknown) =>
                a && typeof a === "object" && (a as { id?: unknown }).id === input.nodeId,
            ) as { id?: string; name?: string } | undefined;
            if (matchedAction) {
              return JSON.stringify({
                ok: false,
                error: "action_id_not_node_id",
                message: `"${input.nodeId}" is a WebPage action ID ("${matchedAction.name || input.nodeId}") inside section "${String(secRec.id || "")}" of WebPage "${pageNode.nodeId}" (${String(pageNode.data?.route || pageNode.data?.label || pageNode.nodeId)}), NOT a canvas node ID. Do NOT call \`patch_node_data\` with an action ID — call \`upsert_web_page_action\` with \`webPageNodeId: "${pageNode.nodeId}"\`, \`sectionId: "${String(secRec.id || "")}"\`, and \`id: "${input.nodeId}"\`.`,
              });
            }
          }
        }
      }
      return JSON.stringify({
        ok: false,
        error: "node_not_found",
        message: `Node "${input.nodeId || "(empty)"}" not found on canvas. \`patch_node_data\` can only update existing nodes — to create a new node, call the dedicated creation tool instead (e.g. \`upsert_web_app\`, \`upsert_web_page\`, \`upsert_service\`, \`upsert_database_and_entity\`).`,
      });
    }

    if (targetNode.type === "entity") {
      const data = (targetNode.data || {}) as Record<string, unknown>;
      const isProtectedEntity =
        data.readOnly === true ||
        data.systemBadge === "auth" ||
        data.systemBadge === "langgraph" ||
        isCanonicalBetterAuthEntityName(
          String(data.tableName || data.label || ""),
        ) ||
        isCanonicalLangGraphEntityName(
          String(data.tableName || data.label || ""),
        );
      if (isProtectedEntity) {
        const blockedKeys = Object.keys(input.dataPatch || {}).filter((k) =>
          READONLY_ENTITY_PROTECTED_KEYS.has(k),
        );
        if (blockedKeys.length > 0) {
          return JSON.stringify({
            ok: false,
            error: "readonly_system_entity",
            message: `Entity "${String(data.tableName || data.label || input.nodeId)}" has a fixed system schema and cannot modify [${blockedKeys.join(", ")}].`,
          });
        }
      }
    }

    let effectivePatch: Record<string, unknown> = { ...(input.dataPatch || {}) };
    if (targetNode.type === "transformer") {
      const patchKeys = Object.keys(effectivePatch);
      if (patchKeys.includes("packageImports") || patchKeys.includes("customDependencies")) {
        return JSON.stringify({
          ok: false,
          error: "use_configure_transformer_packages",
          message:
            'Do NOT use `patch_node_data` to modify `packageImports` or `customDependencies` on a `transformer` node. Call `configure_transformer_packages` with `packages: [{ packageName: "...", namedImports: ["..."] }]` (never pass plain strings like `["v4"]` in `packageImports`).',
        });
      }
      if (patchKeys.includes("code") || patchKeys.includes("functionBody")) {
        return JSON.stringify({
          ok: false,
          error: "use_update_transformer_function",
          message:
            "Do NOT use `patch_node_data` to modify `code` on a `transformer` node. Call `update_transformer_function` with `functionBody` instead.",
        });
      }
      const rawName = effectivePatch.functionName ?? effectivePatch.label;
      if (typeof rawName === "string" && rawName.trim()) {
        const snapshotNodes = snapshot.rawNodes.map((n) => ({
          id: n.nodeId,
          type: n.type,
          data: n.data,
        }));
        const nameCheck = validateUniqueTransformerName({
          nodes: snapshotNodes,
          rawName,
          excludeNodeId: input.nodeId,
        });
        if (!nameCheck.valid) {
          return JSON.stringify({
            ok: false,
            error: "duplicate_transformer_name",
            conflictingNodeId: nameCheck.conflictingNodeId,
            message: nameCheck.message,
          });
        }
        effectivePatch.label = nameCheck.formattedName;
        effectivePatch.functionName = nameCheck.formattedName;
      }
    }

    if (targetNode.type === "websocket") {
      const structuralWsKeys = new Set([
        "emitters",
        "listeners",
        "clientEmitters",
        "clientListeners",
        "serverConfig",
        "clientConfig",
        "engine",
        "attachMode",
        "hostServiceNodeId",
      ]);
      if (Object.keys(effectivePatch).some((k) => structuralWsKeys.has(k))) {
        return JSON.stringify({
          ok: false,
          error: "use_upsert_websocket",
          message:
            "Do NOT use `patch_node_data` to modify `emitters`, `listeners`, `clientEmitters`, `clientListeners`, `serverConfig`, `clientConfig`, `engine`, or `attachMode` on a `websocket` node. Call `upsert_websocket` instead so IDs, `pipelineSteps[]`, `socketIo.scope`, `listenerMode`, and graph edges are properly normalized and wired.",
        });
      }
    }

    if (targetNode.type === "webrtc") {
      const structuralRtcKeys = new Set([
        "rtcEmitters",
        "rtcListeners",
        "rtcClientEmitters",
        "rtcClientListeners",
        "rtcServerConfig",
        "rtcClientConfig",
        "topology",
        "signalingTransport",
        "attachMode",
        "hostServiceNodeId",
      ]);
      if (Object.keys(effectivePatch).some((k) => structuralRtcKeys.has(k))) {
        return JSON.stringify({
          ok: false,
          error: "use_upsert_webrtc",
          message:
            "Do NOT use `patch_node_data` to modify `rtcEmitters`, `rtcListeners`, `rtcClientEmitters`, `rtcClientListeners`, `rtcServerConfig`, `rtcClientConfig`, `topology`, `signalingTransport`, or `attachMode` on a `webrtc` node. Call `upsert_webrtc` instead so IDs, `pipelineSteps[]`, and graph edges are properly normalized and wired.",
        });
      }
    }

    if (targetNode.type === "webPage") {
      if ("sections" in effectivePatch) {
        return JSON.stringify({
          ok: false,
          error: "use_upsert_web_page_section",
          message:
            "Do NOT use `patch_node_data` to modify `sections` on a `webPage` node (raw partial/summarized sections fail Convex schema validation). Use `upsert_web_page_section`, `upsert_web_page_action`, `add_web_page_action`, `upsert_web_page_component`, or `upsert_web_page_state` instead.",
        });
      }
      const normalized = normalizeWebPagePatch(
        (targetNode.data || {}) as Record<string, unknown>,
        effectivePatch,
      );
      if (!normalized.ok) {
        return JSON.stringify({
          ok: false,
          error: normalized.error,
          message: normalized.message,
        });
      }
      effectivePatch = normalized.patch;
    } else {
      const mergedPreview = deepMergePlainObjects(
        (targetNode.data || {}) as Record<string, unknown>,
        effectivePatch,
      );
      const patchCheck = validateNodePatchAgainstSchema(
        targetNode.type,
        mergedPreview,
        Object.keys(effectivePatch),
      );
      if (!patchCheck.ok) {
        return JSON.stringify({
          ok: false,
          error: "invalid_node_patch_schema",
          message: patchCheck.message,
        });
      }
    }

    const previousNodeData = { ...((targetNode.data || {}) as Record<string, unknown>) };

    try {
      await convexPatchNodeData(convex, projectId, input.nodeId, effectivePatch);
    } catch (err) {
      const rawErr = err instanceof Error ? err.message : String(err);
      return JSON.stringify({
        ok: false,
        error: "patch_failed",
        message: `Failed to patch node "${input.nodeId}" (${targetNode.type}): ${formatToolErrorSummary(rawErr)}`,
      });
    }

    let wiringNote = "";
    if (
      targetNode.type === "webPage" &&
      (typeof effectivePatch.route === "string" || typeof effectivePatch.label === "string")
    ) {
      const renameEffects = computeWebPageRenameEffects({
        pageNodeId: input.nodeId,
        existingPageData: previousNodeData,
        newLabel:
          typeof effectivePatch.label === "string" ? effectivePatch.label : undefined,
        newRouteInput:
          typeof effectivePatch.route === "string" ? effectivePatch.route : undefined,
        nodes: snapshot.rawNodes.map((n) => ({
          id: n.nodeId,
          type: n.type,
          data: n.data as Record<string, unknown> | undefined,
        })),
      });
      for (const authPatch of renameEffects.authNodePatches) {
        await convexPatchNodeData(convex, projectId, authPatch.nodeId, {
          redirects: authPatch.redirects,
        });
      }
      if (renameEffects.authNodePatches.length > 0) {
        wiringNote += ` Cascaded route update to ${renameEffects.authNodePatches.length} Auth node(s).`;
      }
    }
    if (
      targetNode.type === "webPage" &&
      typeof effectivePatch.zoneId === "string" &&
      effectivePatch.zoneId.trim()
    ) {
      const nextZoneId = effectivePatch.zoneId.trim();
      const webAppEdges = snapshot.rawEdges.filter(
        (e) =>
          e.target === input.nodeId &&
          e.targetHandle === WEB_PAGE_IN_HANDLE &&
          snapshot.rawNodes.some((n) => n.nodeId === e.source && n.type === "webApp"),
      );
      for (const edge of webAppEdges) {
        const parentWebApp = snapshot.rawNodes.find((n) => n.nodeId === edge.source);
        const webAppZones = Array.isArray(parentWebApp?.data?.zones)
          ? parentWebApp!.data!.zones
          : [];
        const matchedZone = webAppZones.find((z) => z.id === nextZoneId);
        const nextHandle =
          typeof matchedZone?.handleId === "string" && matchedZone.handleId
            ? matchedZone.handleId
            : getWebAppZoneHandleId(nextZoneId);
        if (edge.sourceHandle !== nextHandle && (matchedZone || webAppZones.length === 0)) {
          await convexRemoveEdge(convex, projectId, edge.edgeId);
          const rewired = await applyConnectionWithEffects({
            convex,
            projectId,
            sourceNodeId: edge.source,
            targetNodeId: input.nodeId,
            sourceHandle: nextHandle,
            targetHandle: WEB_PAGE_IN_HANDLE,
          });
          if (rewired.ok) {
            wiringNote = ` Re-wired WebApp ${edge.source} (${nextHandle} -> page-in).`;
          }
        }
      }
    }

    return JSON.stringify({
      ok: true,
      nodeId: input.nodeId,
      nodeType: targetNode.type,
      message: `Patched node ${input.nodeId}.${wiringNote}`,
    });
  },
  {
    name: "patch_node_data",
    description:
      "Granularly merge partial updates into an existing node's `data` object without removing unrelated fields. NEVER use for `websocket` emitters/listeners/configs (use `upsert_websocket`), `webrtc` channels/listeners/configs (use `upsert_webrtc`), `transformer` code/packages (use `update_transformer_function` / `configure_transformer_packages`), or adding/renaming/removing `webPage` actions (use `add_web_page_action` / `rename_web_page_action` / `remove_web_page_action`). For `webPage` scalar fields, prefer `upsert_web_page` or valid schema fields (`accessType`, `zoneId`, `requireAuth`, `label`, `route`, `pathParams`, `queryParams`).",
    schema: z.object({
      nodeId: z.string(),
      dataPatch: z.record(z.any()),
    }),
  },
);

const SUBITEM_DELETE_PHRASE_RE =
  /\b(?:delete|remove|drop)\s+(?:the\s+|this\s+|that\s+)?(?:ui\s+)?(?:action|button|component|section|state(?:\s+object|\s+variable)?|endpoint|route|pipeline\s+step|action\s+step|step|column|field|index|topic|bucket|plan|template|handler)\b/i;

const PARENT_NODE_DELETE_PHRASE_RE =
  /\b(?:delete|remove|drop)\s+(?:the\s+|this\s+|that\s+)?(?:web\s*page|webpage|page|layout|service|server|api|table|entity|database|db|store|state\s*store|broker|kafka|storage|auth|payments|email|langgraph|agent|node|element)\b/i;

const CONTAINER_NODE_TYPES = new Set([
  "webPage",
  "service",
  "entity",
  "webApp",
  "state_store",
  "kafka",
  "storage",
  "auth",
  "payments",
  "email",
  "langgraph",
  "types",
  "database",
  "redis_schema",
  "redis_instance",
]);

function readLatestHumanMessageText(messages: unknown): string {
  if (!Array.isArray(messages)) return "";
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i] as { type?: string; role?: string; content?: unknown } | undefined;
    if (!msg) continue;
    if (msg.type === "human" || msg.role === "user") {
      return typeof msg.content === "string"
        ? msg.content
        : JSON.stringify(msg.content ?? "");
    }
  }
  return "";
}

export function getReferenceParentNodeId(ref: CanvasContextReference): string | undefined {
  switch (ref.kind) {
    case "subItem":
    case "endpoint":
    case "event":
    case "identityProvider":
      return ref.parentNodeId;
    case "testCase":
      return ref.targetNodeId;
    default:
      return undefined;
  }
}

export function checkParentNodeDeletionGuard(
  nodeId: string,
  state:
    | {
        referencedEntities?: readonly CanvasContextReference[];
        messages?: unknown;
      }
    | undefined,
  targetNodeType?: string,
): string | null {
  const refs = state?.referencedEntities ?? [];
  if (refs.some((r) => r.kind === "node" && r.id === nodeId)) {
    return null;
  }

  const childRef = refs.find((r) => getReferenceParentNodeId(r) === nodeId);
  if (childRef) {
    const childKind = childRef.kind === "subItem" ? childRef.subKind : childRef.kind;
    if (childRef.kind === "subItem" && childRef.subKind === "sectionAction") {
      return `Blocked: cannot delete parent node "${nodeId}" because the user targeted section action "${childRef.name}" (id="${childRef.id}") inside it. Call \`remove_web_page_action\` with webPageNodeId="${nodeId}", actionId="${childRef.id}", actionName="${childRef.name}" instead.`;
    }
    if (childRef.kind === "subItem" && childRef.subKind === "sectionComponent") {
      return `Blocked: cannot delete parent node "${nodeId}" because the user targeted UI component "${childRef.name}" (id="${childRef.id}") inside it. Call \`remove_web_page_component\` with webPageNodeId="${nodeId}", componentId="${childRef.id}", componentName="${childRef.name}" instead.`;
    }
    return `Blocked: cannot delete parent node "${nodeId}" because the user targeted ${childKind} "${childRef.name}" (id="${childRef.id}") inside it rather than the parent node itself. Use the specific sub-item edit/removal tool instead.`;
  }

  const humanText = readLatestHumanMessageText(state?.messages);
  if (
    humanText &&
    SUBITEM_DELETE_PHRASE_RE.test(humanText) &&
    !PARENT_NODE_DELETE_PHRASE_RE.test(humanText) &&
    (!targetNodeType || CONTAINER_NODE_TYPES.has(targetNodeType))
  ) {
    if (targetNodeType === "webPage") {
      return `Blocked: cannot delete WebPage node "${nodeId}" when the user asked to delete an action, button, component, or section inside it. Call \`remove_web_page_action\` to remove a WebPage action or \`remove_web_page_component\` to remove a UI component (or update the section instead).`;
    }
    return `Blocked: cannot delete container node "${nodeId}" (${targetNodeType || "node"}) when the user asked to delete a sub-item inside it. Use the specific sub-item removal or update tool instead.`;
  }

  return null;
}

export const removeGraphElementTool = tool(
  async (input, config) => {
    const { state, projectId, convex } = resolveToolContext(config);
    if (input.nodeId) {
      const snapshot = await fetchCanvasElements(convex, projectId);
      const targetNode = snapshot.rawNodes.find((n) => n.nodeId === input.nodeId);
      const guardError = checkParentNodeDeletionGuard(
        input.nodeId,
        state,
        targetNode?.type,
      );
      if (guardError) {
        return JSON.stringify({
          ok: false,
          error: "cannot_delete_parent_node_for_subitem",
          nodeId: input.nodeId,
          message: guardError,
        });
      }
      const attachedEdges = snapshot.rawEdges.filter(
        (e) => e.source === input.nodeId || e.target === input.nodeId,
      );
      for (const e of attachedEdges) {
        await convexRemoveEdge(convex, projectId, e.edgeId);
      }
      await convexRemoveNode(convex, projectId, input.nodeId);
      return JSON.stringify({
        ok: true,
        removedNodeId: input.nodeId,
        removedEdgeCount: attachedEdges.length,
      });
    }
    if (input.edgeId) {
      await convexRemoveEdge(convex, projectId, input.edgeId);
      return JSON.stringify({ ok: true, removedEdgeId: input.edgeId });
    }
    return JSON.stringify({ ok: false, message: "Provide either nodeId or edgeId." });
  },
  {
    name: "remove_graph_element",
    description:
      "Remove an ENTIRE node (plus all incident edges) OR remove a single edge by ID. NEVER use this on a WebPage or other parent node when removing a sub-item such as a WebPage action (use `remove_web_page_action` instead).",
    schema: z.object({
      nodeId: z.string().optional(),
      edgeId: z.string().optional(),
    }),
  },
);
