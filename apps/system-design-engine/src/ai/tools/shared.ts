import type { ConvexHttpClient } from "convex/browser";
import {
  buildTypesNodeData,
  generateCanvasId,
  getConsumedEventInHandle,
  getConsumedEventOutHandle,
  getEndpointInHandle,
  getEndpointOutHandle,
  getHookInHandle,
  getHookOutHandle,
  getPublishedEventOutHandle,
  getStateStoreFieldInHandle,
  getStateStoreFieldOutHandle,
  getTypeItemInHandle,
  getTypeItemOutHandle,
  getWebAppZoneHandleId,
  getWebPageActionInHandle,
  getWebPageActionOutHandle,
  parseHookHandleId,
  parseSectionHookInHandle,
  resolveConnectionSideEffects,
  type BackendEdgeType,
  type BackendNodeType,
  type CustomTypeItem,
  type EdgeData,
  type EdgeLike,
  type EndpointLikeRecord,
  type EventLikeRecord,
  type NodeLike,
  type RawEndpointRecord,
  type RawEventRecord,
} from "@workspace/canvas";
import { computeNextTierPosition } from "../layout/tierLayout";
import { GraphAnnotation } from "../state";
import {
  convexPatchNodeData,
  convexUpsertEdge,
  convexUpsertEndpoint,
  convexUpsertEvent,
  convexUpsertNode,
  fetchCanvasElements,
  getConvexClient,
  type CanvasNodeDataRecord,
  type FetchedCanvasElements,
} from "../utils";
import type { EndpointDataForBinding } from "@workspace/types";
import { enrichEndpointDbOperationSteps } from "./dbOperationBindings";

export interface CanvasNodeRecord extends NodeLike {
  type?: BackendNodeType | (string & {});
  data?: CanvasNodeDataRecord;
}

export interface CanvasEdgeRecord extends EdgeLike {
  type?: BackendEdgeType | (string & {});
  data?: EdgeData & Record<string, unknown>;
}

export function findMatchingServiceEndpointForApiCall(
  step: Record<string, unknown>,
  nodes: readonly NodeLike[],
  endpoints: readonly EndpointLikeRecord[],
): EndpointLikeRecord | undefined {
  const serviceIds = new Set(
    nodes.filter((n) => n.type === "service").map((n) => n.id),
  );
  const rawSvcId =
    typeof step.serviceNodeId === "string" && step.serviceNodeId.trim()
      ? step.serviceNodeId.trim()
      : typeof step.targetNodeId === "string" && step.targetNodeId.trim()
        ? step.targetNodeId.trim()
        : undefined;
  const rawEpId =
    typeof step.endpointId === "string" && step.endpointId.trim()
      ? step.endpointId.trim()
      : typeof step.targetEndpointId === "string" && step.targetEndpointId.trim()
        ? step.targetEndpointId.trim()
        : undefined;
  const method =
    typeof step.method === "string" && step.method.trim()
      ? step.method.trim().toUpperCase()
      : undefined;
  const rawRoute =
    typeof step.route === "string" && step.route.trim()
      ? step.route.trim()
      : typeof step.url === "string" && step.url.trim()
        ? step.url.trim()
        : undefined;

  const candidates = endpoints.filter(
    (ep) => serviceIds.has(ep.nodeId) && (!rawSvcId || ep.nodeId === rawSvcId),
  );

  if (rawEpId) {
    const byId = candidates.find((ep) => ep.id === rawEpId);
    if (byId) return byId;
  }

  const pickBestMatch = (matches: readonly EndpointLikeRecord[]) => {
    const withDb = matches.find(
      (ep) =>
        Array.isArray(ep.pipelineSteps) &&
        ep.pipelineSteps.some(
          (s) => (s as Record<string, unknown>).type === "db_operation",
        ),
    );
    if (withDb) return withDb;
    const withSteps = matches.find(
      (ep) => Array.isArray(ep.pipelineSteps) && ep.pipelineSteps.length > 0,
    );
    return withSteps ?? matches[0];
  };

  if (rawRoute) {
    const normRoute = (r: string) =>
      `/${(r.trim().split("?")[0] || "").replace(/^\/+|\/+$/g, "")}`;
    const targetRoute = normRoute(rawRoute);
    const exactMatches = candidates.filter(
      (ep) =>
        normRoute(ep.name) === targetRoute &&
        (!method || String(ep.type || "").toUpperCase() === method),
    );
    const sameServiceExact =
      exactMatches.length > 0 &&
      (Boolean(rawSvcId) || new Set(exactMatches.map((e) => e.nodeId)).size === 1);
    if (exactMatches.length === 1 || sameServiceExact) {
      return pickBestMatch(exactMatches);
    }

    const stripApi = (r: string) => r.replace(/^\/api(?=\/|$)/, "") || "/";
    const prefixMatches = candidates.filter(
      (ep) =>
        stripApi(normRoute(ep.name)) === stripApi(targetRoute) &&
        (!method || String(ep.type || "").toUpperCase() === method),
    );
    const sameServicePrefix =
      prefixMatches.length > 0 &&
      (Boolean(rawSvcId) || new Set(prefixMatches.map((e) => e.nodeId)).size === 1);
    if (prefixMatches.length === 1 || sameServicePrefix) {
      return pickBestMatch(prefixMatches);
    }
  }

  return undefined;
}

export function resolveToolContext(config: { configurable?: Record<string, unknown> }) {
  const state = config.configurable?.state as typeof GraphAnnotation.State | undefined;
  if (!state?.projectId) {
    throw new Error("projectId missing from configurable state");
  }
  const convex = getConvexClient(state);
  return { state, projectId: state.projectId, convex };
}

export function snapshotToCanvasRecords(
  snapshot: FetchedCanvasElements,
): {
  nodes: CanvasNodeRecord[];
  edges: CanvasEdgeRecord[];
  endpoints: FetchedCanvasElements["endpoints"];
  events: Array<RawEventRecord & Record<string, unknown>>;
} {
  return {
    nodes: snapshot.rawNodes.map((n) => ({
      id: n.nodeId,
      type: n.type,
      position: n.position,
      data: n.data,
    })),
    edges: snapshot.rawEdges.map((e) => ({
      id: e.edgeId,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? null,
      targetHandle: e.targetHandle ?? null,
      type: e.type,
      data: e.data,
    })),
    endpoints: snapshot.endpoints,
    events: snapshot.events,
  };
}

function resolveEndpointOwnerNode(
  candidateId: string,
  endpoints: readonly EndpointLikeRecord[],
  direction: "source" | "target" = "target",
): { nodeId: string; handleId: string } | undefined {
  const isHandle = /^(?:endpoint-in-|endpoint-out-|endpoint-left-out-|endpoints-in-|endpoints-out-)/.test(
    candidateId,
  );
  const epId = candidateId.replace(
    /^(?:endpoint-in-|endpoint-out-|endpoint-left-out-|endpoints-in-|endpoints-out-)/,
    "",
  );
  const ep = endpoints.find((e) => e.id === epId);
  if (!ep) return undefined;
  return {
    nodeId: ep.nodeId,
    handleId: isHandle
      ? candidateId
      : direction === "source"
        ? getEndpointOutHandle(ep.id)
        : getEndpointInHandle(ep.id),
  };
}

const SERVICE_LIKE_NODE_TYPES = new Set([
  "service",
  "serverless",
  "api_gateway",
  "webhook",
]);

/**
 * Normalizes bare sub-item IDs (such as `ep-...` on a service node or `act-...`
 * on a webPage node) passed as `sourceHandle` / `targetHandle` into canonical
 * ReactFlow handle IDs (`endpoint-in-<epId>`, `endpoint-out-<epId>`, `events-<actId>`, etc.).
 */
export function normalizeNodeHandleId({
  node,
  handleId,
  direction,
  endpoints,
  events,
}: {
  node: CanvasNodeRecord;
  handleId?: string;
  direction: "source" | "target";
  endpoints: readonly EndpointLikeRecord[];
  events: readonly EventLikeRecord[];
}): string | undefined {
  if (!handleId) return handleId;
  const trimmed = handleId.trim();
  if (!trimmed) return handleId;
  const nodeType = node.type || "";

  if (SERVICE_LIKE_NODE_TYPES.has(nodeType)) {
    const candidateEpId =
      trimmed.startsWith("endpoint-") &&
      !trimmed.startsWith("endpoint-in-") &&
      !trimmed.startsWith("endpoint-out-") &&
      !trimmed.startsWith("endpoint-left-out-")
        ? trimmed.slice("endpoint-".length)
        : trimmed;
    const matchedEp =
      endpoints.find((ep) => ep.nodeId === node.id && ep.id === trimmed) ||
      (candidateEpId !== trimmed
        ? endpoints.find((ep) => ep.nodeId === node.id && ep.id === candidateEpId)
        : undefined);
    if (matchedEp) {
      return direction === "target"
        ? getEndpointInHandle(matchedEp.id)
        : getEndpointOutHandle(matchedEp.id);
    }

    const matchedEv = events.find(
      (ev) => ev.nodeId === node.id && ev.id === trimmed,
    );
    if (matchedEv) {
      if (matchedEv.variant === "publish" && direction === "source") {
        return getPublishedEventOutHandle(matchedEv.id);
      }
      if (matchedEv.variant === "consume") {
        return direction === "target"
          ? getConsumedEventInHandle(matchedEv.id)
          : getConsumedEventOutHandle(matchedEv.id);
      }
    }
  }

  if (nodeType === "webPage" && Array.isArray(node.data?.sections)) {
    for (const sec of node.data.sections) {
      const matchedAct = Array.isArray(sec?.actions)
        ? sec.actions.find((a) => a?.id === trimmed)
        : undefined;
      if (matchedAct?.id) {
        return direction === "source"
          ? getWebPageActionOutHandle(matchedAct.id)
          : getWebPageActionInHandle(matchedAct.id, matchedAct.event);
      }
    }
  }

  if (nodeType === "state_store" && Array.isArray(node.data?.fields)) {
    const matchedField = node.data.fields.find((f) => f?.id === trimmed);
    if (matchedField?.id) {
      return direction === "source"
        ? getStateStoreFieldOutHandle(matchedField.id)
        : getStateStoreFieldInHandle(matchedField.id);
    }
  }

  if (nodeType === "types" && Array.isArray(node.data?.types)) {
    const matchedType = node.data.types.find((t) => t?.id === trimmed);
    if (matchedType?.id) {
      return direction === "source"
        ? getTypeItemOutHandle(matchedType.id)
        : getTypeItemInHandle(matchedType.id);
    }
  }

  if (nodeType === "hook" && Array.isArray(node.data?.reactHooks)) {
    const matchedHook = node.data.reactHooks.find((h) => h?.id === trimmed);
    if (matchedHook?.id) {
      return direction === "source"
        ? getHookOutHandle(matchedHook.id)
        : getHookInHandle(matchedHook.id);
    }
  }

  return trimmed;
}

function resolveHookItemOwnerNode(
  candidateId: string,
  nodes: readonly CanvasNodeRecord[],
): { nodeId: string; handleId: string } | undefined {
  const parsed = parseHookHandleId(candidateId);
  if (!parsed) return undefined;
  for (const node of nodes) {
    if (node.type !== "hook" || !Array.isArray(node.data?.reactHooks)) continue;
    if (node.data.reactHooks.some((h) => h?.id === parsed.hookId)) {
      return { nodeId: node.id, handleId: candidateId };
    }
  }
  return undefined;
}

function resolveSectionHookOwnerNode(
  candidateId: string,
  nodes: readonly CanvasNodeRecord[],
): { nodeId: string; handleId: string } | undefined {
  const parsed = parseSectionHookInHandle(candidateId);
  if (!parsed) return undefined;
  for (const node of nodes) {
    if (node.type !== "webPage" || !Array.isArray(node.data?.sections)) continue;
    if (node.data.sections.some((s) => s?.id === parsed.sectionId)) {
      return { nodeId: node.id, handleId: candidateId };
    }
  }
  return undefined;
}

function resolveWebPageActionOwnerNode(
  candidateId: string,
  nodes: readonly CanvasNodeRecord[],
): { nodeId: string; handleId: string } | undefined {
  const isHandle = /^(?:events-|event-in-|pageload-in-)/.test(candidateId);
  const actId = candidateId.replace(/^(?:events-|event-in-|pageload-in-)/, "");
  for (const node of nodes) {
    if (node.type !== "webPage" || !Array.isArray(node.data?.sections)) continue;
    for (const sec of node.data.sections) {
      if (Array.isArray(sec?.actions) && sec.actions.some((a) => a?.id === actId)) {
        return {
          nodeId: node.id,
          handleId: isHandle ? candidateId : `events-${actId}`,
        };
      }
    }
  }
  return undefined;
}

function resolveStateStoreFieldOwnerNode(
  candidateId: string,
  nodes: readonly CanvasNodeRecord[],
): { nodeId: string; handleId: string } | undefined {
  const isOut = candidateId.startsWith("store-field-out-");
  const isIn = candidateId.startsWith("store-field-in-");
  if (!isOut && !isIn) return undefined;
  const fieldId = candidateId.replace(/^store-field-(?:in|out)-/, "");
  for (const node of nodes) {
    if (node.type !== "state_store" || !Array.isArray(node.data?.fields)) continue;
    if (node.data.fields.some((f) => f?.id === fieldId)) {
      return { nodeId: node.id, handleId: candidateId };
    }
  }
  return undefined;
}

function resolveWebAppZoneOwnerNode(
  candidateId: string,
  nodes: readonly CanvasNodeRecord[],
): { nodeId: string; handleId: string } | undefined {
  for (const node of nodes) {
    if (node.type !== "webApp" || !Array.isArray(node.data?.zones)) continue;
    const zones = node.data.zones;
    const matched = zones.find(
      (z) => z?.handleId === candidateId || z?.id === candidateId,
    );
    if (matched) {
      return {
        nodeId: node.id,
        handleId: matched.handleId || getWebAppZoneHandleId(matched.id || candidateId),
      };
    }
  }
  return undefined;
}

function resolveWebSocketItemOwnerNode(
  candidateId: string,
  nodes: readonly CanvasNodeRecord[],
): { nodeId: string; handleId: string } | undefined {
  const m = candidateId.match(
    /^(ws-client-emit|ws-client-listen|ws-emit|ws-listen)-(in|out)-(.+)$/,
  );
  if (!m) return undefined;
  const [, prefix, , itemId] = m;
  const dataKey =
    prefix === "ws-client-emit"
      ? "clientEmitters"
      : prefix === "ws-client-listen"
        ? "clientListeners"
        : prefix === "ws-emit"
          ? "emitters"
          : "listeners";
  for (const node of nodes) {
    if (node.type !== "websocket") continue;
    const list = node.data?.[dataKey];
    if (Array.isArray(list) && list.some((item) => item?.id === itemId)) {
      return { nodeId: node.id, handleId: candidateId };
    }
  }
  return undefined;
}

/**
 * Validates and persists a connection edge along with ALL declarative
 * `@workspace/canvas` side-effects (created bridge nodes, node data patches,
 * normalized endpoint/event patches, orphan-safe state objects, and envVars).
 */
export async function applyConnectionWithEffects({
  convex,
  projectId,
  sourceNodeId,
  targetNodeId,
  sourceHandle,
  targetHandle,
  edgeId,
  extraEdgeData,
  extraLabel,
  extraNodePatches,
  allowedEdgeTypes,
  upsertExisting,
  preloadedSnapshot,
}: {
  convex: ConvexHttpClient;
  projectId: string;
  sourceNodeId: string;
  targetNodeId: string;
  sourceHandle?: string;
  targetHandle?: string;
  edgeId?: string;
  extraEdgeData?: Record<string, unknown>;
  extraLabel?: string;
  extraNodePatches?: Array<{ nodeId: string; dataPatch: Record<string, unknown> }>;
  allowedEdgeTypes?: readonly string[];
  upsertExisting?: boolean;
  preloadedSnapshot?: FetchedCanvasElements;
}): Promise<{
  ok: boolean;
  updated?: boolean;
  message: string;
  edgeId?: string;
  edgeType?: string;
  sourceHandle?: string;
  targetHandle?: string;
  edgeData?: Record<string, unknown>;
  createdNodeIds: string[];
}> {
  const snapshot = preloadedSnapshot ?? (await fetchCanvasElements(convex, projectId));
  const { nodes, edges, endpoints, events } = snapshotToCanvasRecords(snapshot);

  let sourceNode = nodes.find((n) => n.id === sourceNodeId);
  if (!sourceNode) {
    const resolved =
      resolveWebPageActionOwnerNode(sourceNodeId, nodes) ??
      resolveEndpointOwnerNode(sourceNodeId, endpoints, "source") ??
      resolveStateStoreFieldOwnerNode(sourceNodeId, nodes) ??
      resolveHookItemOwnerNode(sourceNodeId, nodes) ??
      resolveWebAppZoneOwnerNode(sourceNodeId, nodes) ??
      resolveWebSocketItemOwnerNode(sourceNodeId, nodes);
    if (resolved) {
      sourceNode = nodes.find((n) => n.id === resolved.nodeId);
      if (sourceNode) {
        sourceNodeId = resolved.nodeId;
        if (!sourceHandle) sourceHandle = resolved.handleId;
      }
    }
  }

  let targetNode = nodes.find((n) => n.id === targetNodeId);
  if (!targetNode) {
    const resolved =
      resolveEndpointOwnerNode(targetNodeId, endpoints, "target") ??
      resolveWebPageActionOwnerNode(targetNodeId, nodes) ??
      resolveSectionHookOwnerNode(targetNodeId, nodes) ??
      resolveStateStoreFieldOwnerNode(targetNodeId, nodes) ??
      resolveHookItemOwnerNode(targetNodeId, nodes) ??
      resolveWebAppZoneOwnerNode(targetNodeId, nodes) ??
      resolveWebSocketItemOwnerNode(targetNodeId, nodes);
    if (resolved) {
      targetNode = nodes.find((n) => n.id === resolved.nodeId);
      if (targetNode) {
        targetNodeId = resolved.nodeId;
        if (!targetHandle) targetHandle = resolved.handleId;
      }
    }
  }

  if (!sourceNode || !targetNode) {
    const missingId = !sourceNode ? sourceNodeId : targetNodeId;
    const isSectionId = missingId.startsWith("sec-");
    return {
      ok: false,
      message: isSectionId
        ? `Cannot connect: '${missingId}' is a WebPage section ID, not a node ID. To connect a WebPage to a WebApp zone/section (e.g. private, protected, or public), call \`connect_web_page_to_zone(webPageNodeId, zone)\` instead.`
        : `Cannot connect: missing node (${missingId}). Note: sourceNodeId/targetNodeId must be node IDs (e.g. 'page-...' or 'service-...'), not handle IDs like 'endpoint-in-...'.`,
      createdNodeIds: [],
    };
  }

  // Normalize reversed WebPage -> WebApp calls to canonical WebApp zone -> WebPage
  if (sourceNode.type === "webPage" && targetNode.type === "webApp") {
    [sourceNode, targetNode] = [targetNode, sourceNode];
    [sourceNodeId, targetNodeId] = [targetNodeId, sourceNodeId];
    [sourceHandle, targetHandle] = [targetHandle, sourceHandle];
  }

  sourceHandle = normalizeNodeHandleId({
    node: sourceNode,
    handleId: sourceHandle,
    direction: "source",
    endpoints,
    events,
  });
  targetHandle = normalizeNodeHandleId({
    node: targetNode,
    handleId: targetHandle,
    direction: "target",
    endpoints,
    events,
  });

  const effects = resolveConnectionSideEffects({
    nodes,
    edges,
    endpoints,
    events,
    sourceNode,
    targetNode,
    sourceHandle,
    targetHandle,
  });

  if (!effects.valid) {
    const existingEdge = edges.find(
      (e) =>
        (e.source === sourceNodeId &&
          e.target === targetNodeId &&
          (e.sourceHandle || null) === (effects.sourceHandle || null) &&
          (e.targetHandle || null) === (effects.targetHandle || null)) ||
        (e.source === targetNodeId &&
          e.target === sourceNodeId &&
          (e.sourceHandle || null) === (effects.targetHandle || null) &&
          (e.targetHandle || null) === (effects.sourceHandle || null)),
    );
    if (existingEdge) {
      if (
        allowedEdgeTypes &&
        allowedEdgeTypes.length > 0 &&
        existingEdge.type &&
        !allowedEdgeTypes.includes(existingEdge.type)
      ) {
        return {
          ok: false,
          message: `Existing edge ${existingEdge.id} has edgeType "${existingEdge.type}", which is not allowed for this tool (expected: ${allowedEdgeTypes.join(", ")}).`,
          createdNodeIds: [],
        };
      }
      const hasUpsertData =
        Boolean(upsertExisting) &&
        Boolean(
          (extraEdgeData && Object.keys(extraEdgeData).length > 0) ||
          extraLabel ||
          (extraNodePatches && extraNodePatches.length > 0),
        );
      if (hasUpsertData) {
        const mergedExistingPatches = new Map<string, Record<string, unknown>>();
        for (const np of extraNodePatches || []) {
          const prev = mergedExistingPatches.get(np.nodeId) || {};
          mergedExistingPatches.set(np.nodeId, { ...prev, ...np.dataPatch });
        }
        for (const [nodeId, dataPatch] of mergedExistingPatches.entries()) {
          await convexPatchNodeData(convex, projectId, nodeId, dataPatch);
        }
        const mergedData =
          existingEdge.data || extraEdgeData || extraLabel
            ? {
              ...(existingEdge.data || {}),
              ...(extraEdgeData || {}),
              ...(extraLabel ? { label: extraLabel } : {}),
            }
            : undefined;
        await convexUpsertEdge(convex, projectId, {
          edgeId: existingEdge.id,
          source: existingEdge.source,
          target: existingEdge.target,
          type: existingEdge.type || "connection",
          sourceHandle: existingEdge.sourceHandle ?? undefined,
          targetHandle: existingEdge.targetHandle ?? undefined,
          data: mergedData,
          label: extraLabel ?? existingEdge.data?.label,
        });
        return {
          ok: true,
          updated: true,
          message: `Updated edge ${existingEdge.id} (${existingEdge.source} (${existingEdge.sourceHandle ?? "default"}) -> ${existingEdge.target} (${existingEdge.targetHandle ?? "default"})) [${existingEdge.type || "connection"}].`,
          edgeId: existingEdge.id,
          edgeType: existingEdge.type,
          sourceHandle: existingEdge.sourceHandle ?? effects.sourceHandle,
          targetHandle: existingEdge.targetHandle ?? effects.targetHandle,
          edgeData: mergedData,
          createdNodeIds: [],
        };
      }
      return {
        ok: true,
        updated: false,
        message: `Already connected ${sourceNodeId} (${effects.sourceHandle ?? "default"}) -> ${targetNodeId} (${effects.targetHandle ?? "default"}).`,
        edgeId: existingEdge.id,
        edgeType: existingEdge.type,
        sourceHandle: effects.sourceHandle,
        targetHandle: effects.targetHandle,
        edgeData: existingEdge.data,
        createdNodeIds: [],
      };
    }
    const isAuthToPageAttempt =
      (sourceNode.type === "auth" && targetNode.type === "webPage") ||
      (sourceNode.type === "webPage" && targetNode.type === "auth");
    const isWebPageSelfLoop =
      sourceNodeId === targetNodeId && sourceNode.type === "webPage";
    const mismatchedTargetEp =
      targetHandle && SERVICE_LIKE_NODE_TYPES.has(targetNode.type || "")
        ? endpoints.find((ep) => ep.id === targetHandle && ep.nodeId !== targetNodeId)
        : undefined;
    const mismatchedSourceEp =
      sourceHandle && SERVICE_LIKE_NODE_TYPES.has(sourceNode.type || "")
        ? endpoints.find((ep) => ep.id === sourceHandle && ep.nodeId !== sourceNodeId)
        : undefined;
    const missingServiceEndpointHint =
      !mismatchedTargetEp &&
      targetHandle?.startsWith("ep-") &&
      SERVICE_LIKE_NODE_TYPES.has(targetNode.type || "")
        ? `Endpoint "${targetHandle}" was not found on "${targetNodeId}". Pass a valid \`endpoint-in-<epId>\` handle for an endpoint on this service (or create the endpoint first via \`upsert_service_endpoint\`).`
        : !mismatchedSourceEp &&
            sourceHandle?.startsWith("ep-") &&
            SERVICE_LIKE_NODE_TYPES.has(sourceNode.type || "")
          ? `Endpoint "${sourceHandle}" was not found on "${sourceNodeId}". Pass a valid \`endpoint-out-<epId>\` handle for an endpoint on this service.`
          : undefined;
    return {
      ok: false,
      message: isAuthToPageAttempt
        ? `Invalid connection (${sourceNodeId} -> ${targetNodeId}): AuthNode connects ONLY to WebAppNode (\`auth-out\` -> \`auth-in\`), NEVER directly to a WebPage node. Better Auth client actions (\`signInWithEmail\`, \`signUpWithEmail\`, \`signOut\`) use declarative \`type: "auth"\` steps inside \`sections[].actions[]\` with NO graph edge to AuthNode.`
        : isWebPageSelfLoop
          ? `Invalid connection (${sourceNodeId} -> ${targetNodeId}): A WebPage action (\`events-<actId>\`) CANNOT connect to its own \`page-in\` handle (\`page-in\` is ONLY for \`webApp\` zone -> \`webPage\` via \`connect_web_page_to_zone\`). Configure the action's behavior declaratively inside \`upsert_web_page_action\` (\`actionSteps[]\` with \`type: "auth"\` for Better Auth, \`type: "navigation"\` for routing, \`type: "hook_call"\` / \`"state_mutation"\` for state updates) with NO self-edge.`
          : mismatchedTargetEp
            ? `Invalid connection (${sourceNodeId} -> ${targetNodeId}): Endpoint "${targetHandle}" belongs to node "${mismatchedTargetEp.nodeId}", not "${targetNodeId}".`
            : mismatchedSourceEp
              ? `Invalid connection (${sourceNodeId} -> ${targetNodeId}): Endpoint "${sourceHandle}" belongs to node "${mismatchedSourceEp.nodeId}", not "${sourceNodeId}".`
              : missingServiceEndpointHint
                ? `Invalid connection (${sourceNodeId} -> ${targetNodeId}): ${missingServiceEndpointHint}`
                : `Invalid connection (${sourceNodeId} -> ${targetNodeId}): ${effects.reason || "Rule rejected"}`,
      createdNodeIds: [],
    };
  }

  if (
    allowedEdgeTypes &&
    allowedEdgeTypes.length > 0 &&
    !allowedEdgeTypes.includes(effects.edgeType)
  ) {
    return {
      ok: false,
      message: `Connection (${sourceNodeId} -> ${targetNodeId}) resolved to edgeType "${effects.edgeType}", which is not permitted for this edge tool (expected: ${allowedEdgeTypes.join(", ")}).`,
      createdNodeIds: [],
    };
  }

  // 1. Create any automatically synthesized nodes (e.g. transformer_ref)
  const createdNodeIds: string[] = [];
  for (const cn of effects.createdNodes) {
    await convexUpsertNode(convex, projectId, cn.id, cn.type, cn.position, cn.data);
    createdNodeIds.push(cn.id);
  }

  // 2. Patch node data on affected nodes (coalesced per nodeId)
  const mergedNodePatches = new Map<string, Record<string, unknown>>();
  for (const np of effects.nodePatches) {
    const prev = mergedNodePatches.get(np.nodeId) || {};
    mergedNodePatches.set(np.nodeId, { ...prev, ...np.dataPatch });
  }
  for (const np of extraNodePatches || []) {
    const prev = mergedNodePatches.get(np.nodeId) || {};
    mergedNodePatches.set(np.nodeId, { ...prev, ...np.dataPatch });
  }
  for (const [nodeId, dataPatch] of mergedNodePatches.entries()) {
    await convexPatchNodeData(convex, projectId, nodeId, dataPatch);
  }

  // 3. Patch normalized endpoints (strip runtime nodeId field before upsert)
  for (const epPatch of effects.endpointPatches) {
    const existingEp = snapshot.endpoints.find(
      (e) => e.id === epPatch.endpointId && e.nodeId === epPatch.nodeId,
    );
    if (existingEp) {
      const { nodeId: _drop, ...cleanBase } = existingEp;
      const mergedEndpoint = {
        ...cleanBase,
        ...epPatch.patch,
      };
      const enrichedEndpoint = Array.isArray(mergedEndpoint.pipelineSteps)
        ? enrichEndpointDbOperationSteps(
          mergedEndpoint as EndpointDataForBinding,
          nodes,
        )
        : mergedEndpoint;
      await convexUpsertEndpoint(
        convex,
        projectId,
        epPatch.nodeId,
        epPatch.endpointId,
        enrichedEndpoint,
      );
    }
  }

  // 4. Patch normalized events (strip runtime nodeId & variant before upsert)
  for (const evPatch of effects.eventPatches) {
    const existingEv = snapshot.events.find(
      (e) => e.id === evPatch.eventId && e.nodeId === evPatch.nodeId,
    );
    if (existingEv) {
      const { nodeId: _n, variant: _v, ...cleanBase } = existingEv;
      await convexUpsertEvent(
        convex,
        projectId,
        evPatch.nodeId,
        evPatch.eventId,
        evPatch.variant,
        { ...cleanBase, ...evPatch.patch },
      );
    }
  }

  // 5. Persist created edges (e.g. reference + connection around transformer_ref)
  for (const ce of effects.createdEdges) {
    await convexUpsertEdge(convex, projectId, {
      edgeId: ce.id,
      source: ce.source,
      target: ce.target,
      type: ce.type,
      sourceHandle: ce.sourceHandle,
      targetHandle: ce.targetHandle,
      data: ce.data,
      label: ce.label,
    });
  }

  // 6. Persist original edge unless replaced by bridge
  const finalEdgeId = edgeId || generateCanvasId("edge");
  let persistedEdgeData: Record<string, unknown> | undefined;
  if (!effects.skipOriginalEdge) {
    const mergedData =
      effects.edgeData || extraEdgeData || extraLabel
        ? {
          ...(effects.edgeData || {}),
          ...(extraEdgeData || {}),
          ...(extraLabel ? { label: extraLabel } : {}),
        }
        : undefined;
    persistedEdgeData = mergedData;
    await convexUpsertEdge(convex, projectId, {
      edgeId: finalEdgeId,
      source: sourceNodeId,
      target: targetNodeId,
      type: effects.edgeType,
      sourceHandle: effects.sourceHandle,
      targetHandle: effects.targetHandle,
      data: mergedData,
      label: extraLabel ?? effects.edgeLabel,
    });
  }

  return {
    ok: true,
    updated: false,
    message: effects.skipOriginalEdge
      ? `Bridged ${sourceNodeId} -> ${targetNodeId} via created ref node(s) [${createdNodeIds.join(", ")}].`
      : `Connected ${sourceNodeId} (${effects.sourceHandle ?? "default"}) -> ${targetNodeId} (${effects.targetHandle ?? "default"}) [${effects.edgeType}].`,
    edgeId: effects.skipOriginalEdge ? effects.createdEdges[0]?.id : finalEdgeId,
    edgeType: effects.edgeType,
    sourceHandle: effects.sourceHandle,
    targetHandle: effects.targetHandle,
    ...(persistedEdgeData ? { edgeData: persistedEdgeData } : {}),
    createdNodeIds,
  };
}

/**
 * Ensures built-in or custom types exist on a global `types` node so WebPages,
 * StateStores, or Services can reference them cleanly without duplicate nodes.
 */
export async function ensureCustomTypesOnGlobalNode({
  convex,
  projectId,
  items,
}: {
  convex: ConvexHttpClient;
  projectId: string;
  items: CustomTypeItem[];
}): Promise<string> {
  if (items.length === 0) return "";
  const snapshot = await fetchCanvasElements(convex, projectId);
  const nodes = snapshotToCanvasRecords(snapshot).nodes;

  const targetNode =
    nodes.find(
      (n) =>
        n.type === "types" &&
        !n.data?.isPackageNode &&
        !n.data?.isServiceEndpointSchemas &&
        !n.data?.isLangGraphPackage &&
        n.id !== "types-entity-schemas",
    ) || nodes.find((n) => n.type === "types");

  if (targetNode) {
    const existingTypes = targetNode.data?.types || [];
    const nextTypes = [...existingTypes];
    let changed = false;
    for (const item of items) {
      if (!nextTypes.some((t) => t.name === item.name || t.id === item.id)) {
        nextTypes.push(item);
        changed = true;
      }
    }
    if (changed) {
      await convexPatchNodeData(convex, projectId, targetNode.id, { types: nextTypes });
    }
    return targetNode.id;
  }

  const typesId = generateCanvasId("types");
  const pos = computeNextTierPosition(nodes, "types");
  const data = buildTypesNodeData({
    label: "Shared Types",
    scope: "global",
    types: items,
  });
  await convexUpsertNode(convex, projectId, typesId, "types", pos, data);
  return typesId;
}

const PRIMITIVE_TYPE_NAMES = new Set([
  "string",
  "number",
  "boolean",
  "unknown",
  "any",
  "void",
  "null",
  "undefined",
  "never",
  "date",
  "object",
  "array",
  "json",
]);

function normalizeTypeLookupKey(value: unknown): string {
  return typeof value === "string"
    ? value.trim().toLowerCase().replace(/\[\]$/, "").replace(/[^a-z0-9]/g, "")
    : "";
}

/**
 * Resolves a non-primitive type string (e.g. `Conversation`, `Order[]`, `ChatMessage`)
 * to an existing `TypesNode` item (`customTypeId`) or SchemaView entity (`type-entity-<id>`).
 */
export function resolveCustomTypeRef(
  rawType: string | undefined,
  nodes: readonly NodeLike[],
  explicitCustomTypeId?: string,
  explicitCustomTypeGroupId?: string,
): { customTypeId?: string; customTypeGroupId?: string } {
  const baseKey = normalizeTypeLookupKey(rawType);
  if (!explicitCustomTypeId && (!baseKey || PRIMITIVE_TYPE_NAMES.has(baseKey))) {
    return {};
  }
  if (
    !explicitCustomTypeId &&
    typeof rawType === "string" &&
    /^record<|^[a-z].*\|/i.test(rawType.trim())
  ) {
    return {};
  }

  for (const node of nodes) {
    if (node.type !== "types") continue;
    const types = Array.isArray(node.data?.types)
      ? (node.data.types as Array<{ id?: string; name?: string }>)
      : [];
    const matched = explicitCustomTypeId
      ? types.find((t) => t.id === explicitCustomTypeId)
      : types.find((t) => normalizeTypeLookupKey(t.name) === baseKey);
    if (matched?.id) {
      return {
        customTypeId: matched.id,
        customTypeGroupId: explicitCustomTypeGroupId || node.id,
      };
    }
  }

  if (explicitCustomTypeId) {
    return {
      customTypeId: explicitCustomTypeId,
      ...(explicitCustomTypeGroupId ? { customTypeGroupId: explicitCustomTypeGroupId } : {}),
    };
  }

  // Fallback to SchemaView entity (`type-entity-<entityId>`) matching resolveStoreTypeRefs.ts
  for (const node of nodes) {
    if (node.type !== "entity" && node.type !== "redis_schema" && node.type !== "redis-cache") {
      continue;
    }
    const labelKey = normalizeTypeLookupKey(node.data?.label);
    const tableKey = normalizeTypeLookupKey(node.data?.tableName);
    const singularTable = tableKey.endsWith("s") && tableKey.length > 3 ? tableKey.slice(0, -1) : tableKey;
    if (baseKey === labelKey || baseKey === tableKey || baseKey === singularTable) {
      return { customTypeId: `type-entity-${node.id}` };
    }
  }

  return {};
}

export const UNTYPED_GENERIC_STATE_TYPES = new Set([
  "",
  "any",
  "any[]",
  "unknown",
  "unknown[]",
  "object",
  "object[]",
  "array",
]);

function toPascalTypeName(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_]+/g, " ");
  return cleaned
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join("");
}

/**
 * Resolves a state variable's TypeScript type and `customTypeId`.
 * When the caller supplies an untyped generic (`any`, `any[]`, `unknown[]`, `object`, `array`),
 * infers a concrete type from matching `TypesNode` items or auto-generated DB `entity` schemas,
 * and flags `isUntyped: true` if no concrete type could be resolved.
 */
export function resolveStateVariableTypeAndRef(params: {
  name: string;
  rawType: string | undefined;
  isArray?: boolean;
  nodes: readonly NodeLike[];
  explicitCustomTypeId?: string;
  explicitCustomTypeGroupId?: string;
}): {
  type: string;
  isArray: boolean;
  customTypeId?: string;
  customTypeGroupId?: string;
  isUntyped: boolean;
} {
  const rawTrimmed = (params.rawType || "").trim();
  const rawLower = rawTrimmed.toLowerCase();
  const wantsArray = Boolean(
    params.isArray || rawTrimmed.endsWith("[]") || rawLower === "array",
  );

  if (!UNTYPED_GENERIC_STATE_TYPES.has(rawLower)) {
    const resolved = resolveCustomTypeRef(
      rawTrimmed,
      params.nodes,
      params.explicitCustomTypeId,
      params.explicitCustomTypeGroupId,
    );
    return {
      type: rawTrimmed,
      isArray: wantsArray,
      ...(resolved.customTypeId ? { customTypeId: resolved.customTypeId } : {}),
      ...(resolved.customTypeGroupId
        ? { customTypeGroupId: resolved.customTypeGroupId }
        : {}),
      isUntyped: false,
    };
  }

  // 1. If explicitCustomTypeId was provided alongside an untyped string, resolve its name
  if (params.explicitCustomTypeId) {
    for (const node of params.nodes) {
      if (node.type !== "types") continue;
      const types = Array.isArray(node.data?.types)
        ? (node.data.types as Array<{ id?: string; name?: string }>)
        : [];
      const hit = types.find((t) => t.id === params.explicitCustomTypeId);
      if (hit?.name) {
        const typeStr = wantsArray && !hit.name.endsWith("[]") ? `${hit.name}[]` : hit.name;
        return {
          type: typeStr,
          isArray: wantsArray,
          customTypeId: hit.id,
          customTypeGroupId: params.explicitCustomTypeGroupId || node.id,
          isUntyped: false,
        };
      }
    }
    if (params.explicitCustomTypeId.startsWith("type-entity-")) {
      const entityId = params.explicitCustomTypeId.slice("type-entity-".length);
      const ent = params.nodes.find((n) => n.id === entityId);
      const rawName = String(ent?.data?.label || ent?.data?.tableName || "").trim();
      if (rawName) {
        const pascal = toPascalTypeName(rawName) || rawName;
        return {
          type: wantsArray ? `${pascal}[]` : pascal,
          isArray: wantsArray,
          customTypeId: params.explicitCustomTypeId,
          isUntyped: false,
        };
      }
    }
  }

  // 2. Infer from variable name against TypesNode items and DB entity nodes
  const nameTrimmed = params.name.trim();
  const normName = normalizeTypeLookupKey(nameTrimmed);
  // Do not turn scalar ID / boolean flag names into entity object types
  const isLikelyIdOrBool =
    /(?:Id|Ids|Flag|Enabled|Disabled|Open|Visible|Loading|Pending|Error|Count|Index|Total)$/i.test(
      nameTrimmed,
    ) || /^(?:is|has|can|should|show)[A-Z]/.test(nameTrimmed);

  if (normName && !isLikelyIdOrBool) {
    const candidateKeys = new Set<string>([normName]);
    if (normName.endsWith("ies") && normName.length > 4) {
      candidateKeys.add(`${normName.slice(0, -3)}y`);
    } else if (normName.endsWith("s") && normName.length > 3) {
      candidateKeys.add(normName.slice(0, -1));
    }
    for (const suffix of ["list", "items", "data", "records", "rows", "state"]) {
      if (normName.endsWith(suffix) && normName.length > suffix.length + 2) {
        const stem = normName.slice(0, -suffix.length);
        candidateKeys.add(stem);
        if (stem.endsWith("s") && stem.length > 3) candidateKeys.add(stem.slice(0, -1));
      }
    }
    for (const prefix of ["selected", "active", "current", "editing", "edited", "draft", "new"]) {
      if (normName.startsWith(prefix) && normName.length > prefix.length + 2) {
        const stem = normName.slice(prefix.length);
        candidateKeys.add(stem);
        if (stem.endsWith("s") && stem.length > 3) candidateKeys.add(stem.slice(0, -1));
      }
    }

    for (const node of params.nodes) {
      if (node.type !== "types") continue;
      const types = Array.isArray(node.data?.types)
        ? (node.data.types as Array<{ id?: string; name?: string }>)
        : [];
      const matched = types.find((t) => candidateKeys.has(normalizeTypeLookupKey(t.name)));
      if (matched?.id && matched.name) {
        const typeStr =
          wantsArray && !matched.name.endsWith("[]") ? `${matched.name}[]` : matched.name;
        return {
          type: typeStr,
          isArray: wantsArray,
          customTypeId: matched.id,
          customTypeGroupId: node.id,
          isUntyped: false,
        };
      }
    }

    for (const node of params.nodes) {
      if (node.type !== "entity" && node.type !== "redis_schema" && node.type !== "redis-cache") {
        continue;
      }
      const labelKey = normalizeTypeLookupKey(node.data?.label);
      const tableKey = normalizeTypeLookupKey(node.data?.tableName);
      const singularTable =
        tableKey.endsWith("s") && tableKey.length > 3 ? tableKey.slice(0, -1) : tableKey;
      if (
        candidateKeys.has(labelKey) ||
        candidateKeys.has(tableKey) ||
        candidateKeys.has(singularTable)
      ) {
        const rawLabel = String(node.data?.label || node.data?.tableName || "").trim();
        const singularRaw =
          rawLabel.endsWith("s") && rawLabel.length > 3 && !rawLabel.endsWith("ss")
            ? rawLabel.slice(0, -1)
            : rawLabel;
        const pascal = toPascalTypeName(singularRaw) || "Record<string, unknown>";
        return {
          type: wantsArray ? `${pascal}[]` : pascal,
          isArray: wantsArray,
          customTypeId: `type-entity-${node.id}`,
          isUntyped: false,
        };
      }
    }
  }

  return {
    type: rawTrimmed || (wantsArray ? "any[]" : "string"),
    isArray: wantsArray,
    isUntyped: UNTYPED_GENERIC_STATE_TYPES.has(
      (rawTrimmed || (wantsArray ? "any[]" : "string")).toLowerCase(),
    ),
  };
}

export function isPlainObjectRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Recursively merges `patch` into `base` for plain objects, preserving
 * unmentioned keys at every nesting level. Arrays and primitives in `patch`
 * replace `base`; `undefined` values in `patch` are ignored.
 */
export function deepMergePlainObjects<
  TBase extends object,
  TPatch extends object = object,
>(
  base: TBase | undefined,
  patch: TPatch | undefined,
): TPatch & TBase {
  const result: Record<string, unknown> = base ? { ...base } : {};
  if (!patch) return result as TPatch & TBase;
  for (const [key, patchVal] of Object.entries(patch)) {
    if (patchVal === undefined) continue;
    const baseVal = result[key];
    if (isPlainObjectRecord(baseVal) && isPlainObjectRecord(patchVal)) {
      result[key] = deepMergePlainObjects(baseVal, patchVal);
    } else {
      result[key] = patchVal;
    }
  }
  return result as TPatch & TBase;
}

/**
 * Merges incoming named items into existing ones by `id` or normalized `name`,
 * preserving existing IDs (so canvas edges stay wired) and keeping unmentioned items intact.
 */
export function mergeNamedItemsByIdOrName<T extends { id?: string; name: string }>(
  existingItems: readonly T[],
  incomingItems: readonly T[],
): T[] {
  const normName = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  const merged: T[] = [];
  const usedExistingIndices = new Set<number>();
  const seenNames = new Set<string>();

  for (const item of incomingItems) {
    const nameKey = normName(item.name);
    if (nameKey && seenNames.has(nameKey)) continue;
    const matchIdx = existingItems.findIndex((ex, idx) => {
      if (usedExistingIndices.has(idx)) return false;
      if (item.id && ex.id === item.id) return true;
      return Boolean(nameKey && normName(ex.name) === nameKey);
    });
    if (matchIdx >= 0) {
      usedExistingIndices.add(matchIdx);
      const prev = existingItems[matchIdx]!;
      merged.push({
        ...deepMergePlainObjects(prev, item),
        id: item.id || prev.id,
      });
    } else {
      merged.push(item);
    }
    if (nameKey) seenNames.add(nameKey);
  }

  for (let i = 0; i < existingItems.length; i++) {
    if (usedExistingIndices.has(i)) continue;
    const prev = existingItems[i]!;
    const nameKey = normName(prev.name);
    if (nameKey && seenNames.has(nameKey)) continue;
    merged.push(prev);
    if (nameKey) seenNames.add(nameKey);
  }

  return merged;
}
