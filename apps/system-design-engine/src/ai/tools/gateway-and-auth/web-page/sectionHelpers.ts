import {
  getEndpointInHandle,
  getWebPageActionOutHandle,
  getWebRtcClientEmitInHandle,
  getWsClientEmitInHandle,
  type EdgeLike,
  type EndpointLikeRecord,
  type NodeLike,
} from "@workspace/canvas";
import type { FrontendActionStepLike } from "@workspace/types";
import type { ConvexHttpClient } from "convex/browser";
import {
  applyConnectionWithEffects,
  findMatchingServiceEndpointForApiCall,
} from "../../shared";

import { isPlainObject, readPlainObjectArray } from "../helpers";
import { loadHydratedWebPageData, type WebPageSliceKind } from "./webPageReadHelpers";

export interface WiredEndpointSummary {
  actionId: string;
  actionName: string;
  serviceNodeId: string;
  endpointId: string;
  method: string;
  route: string;
  edgeId?: string;
}

export interface UnmatchedApiCallSummary {
  actionId: string;
  actionName: string;
  method?: string;
  route?: string;
  serviceNodeId?: string;
  endpointId?: string;
}

export function normalizePageLookupKey(value: unknown): string {
  return typeof value === "string"
    ? value
        .trim()
        .toLowerCase()
        .replace(/^\/+/, "")
        .replace(/[^a-z0-9]/g, "")
    : "";
}

/**
 * Resolves a `WebPage` node by ID, exact label/route, or normalized slug (e.g. `demopage` -> `demo-page`).
 */
export function resolveTargetWebPage(
  webPages: readonly NodeLike[],
  rawRefInput: string,
): NodeLike | undefined {
  const rawPageRef = rawRefInput.trim();
  const exact = webPages.find((n) => n.id === rawPageRef);
  if (exact) return exact;

  const normalizedRef = rawPageRef.toLowerCase();
  const byLabelOrRoute = webPages.filter(
    (n) =>
      String(n.data?.label || "").trim().toLowerCase() === normalizedRef ||
      String(n.data?.route || "").trim().toLowerCase() === normalizedRef,
  );
  if (byLabelOrRoute.length === 1) return byLabelOrRoute[0];

  const lookupKey = normalizePageLookupKey(rawPageRef);
  if (!lookupKey) return undefined;
  const bySlug = webPages.filter(
    (n) =>
      normalizePageLookupKey(n.data?.label) === lookupKey ||
      normalizePageLookupKey(n.data?.route) === lookupKey,
  );
  if (bySlug.length === 1) return bySlug[0];

  if (lookupKey.endsWith("page") && lookupKey.length > 4) {
    const strippedKey = lookupKey.slice(0, -4);
    const byStrippedSlug = webPages.filter(
      (n) =>
        normalizePageLookupKey(n.data?.label) === strippedKey ||
        normalizePageLookupKey(n.data?.route) === strippedKey,
    );
    if (byStrippedSlug.length === 1) return byStrippedSlug[0];
  }
  return undefined;
}

/**
 * Hydrates a resolved `WebPage` node from normalized Convex slice tables
 * (`canvas_webpage_sections`, `actions`, `componentBindings`, `localHooks`, `realtimeConnections`)
 * so write tools never read unhydrated `page.data` and accidentally wipe existing items.
 */
export async function hydrateTargetWebPageNode(params: {
  convex: ConvexHttpClient | null;
  projectId?: string;
  nodes?: NodeLike[];
  page: NodeLike | undefined;
  include?: WebPageSliceKind[];
  sectionId?: string;
}): Promise<NodeLike | undefined> {
  const { convex, projectId, nodes, page, include, sectionId } = params;
  if (!page) return undefined;

  const existingData = isPlainObject(page.data) ? page.data : {};
  const hydratedData = await loadHydratedWebPageData({
    convex,
    projectId,
    node: {
      nodeId: page.id,
      type: page.type,
      data: existingData,
    },
    ...(include ? { include } : {}),
    ...(sectionId ? { sectionId } : {}),
  });

  page.data = hydratedData;
  if (nodes) {
    const idx = nodes.findIndex((n) => n.id === page.id);
    const existingNode = idx >= 0 ? nodes[idx] : undefined;
    if (existingNode && existingNode !== page) {
      nodes[idx] = { ...existingNode, data: hydratedData };
    }
  }
  return page;
}

/**
 * Auto-wires `api_call` actionSteps from `webPage` (`events-<actionId>`) to matching
 * `service` endpoints (`endpoint-in-<endpointId>`) and reports any unmatched calls.
 */
export async function wireActionApiCallEndpoints(params: {
  convex: Parameters<typeof applyConnectionWithEffects>[0]["convex"];
  projectId: string;
  pageId: string;
  nodes: readonly NodeLike[];
  endpoints: readonly EndpointLikeRecord[];
  wiredKeys: Set<string>;
  actions: ReadonlyArray<{
    id: string;
    name: string;
    actionSteps: readonly FrontendActionStepLike[];
  }>;
}): Promise<{
  wiredEndpoints: WiredEndpointSummary[];
  unmatchedApiCalls: UnmatchedApiCallSummary[];
}> {
  const { convex, projectId, pageId, nodes, endpoints, wiredKeys, actions } = params;
  const wiredEndpoints: WiredEndpointSummary[] = [];
  const unmatchedApiCalls: UnmatchedApiCallSummary[] = [];

  for (const act of actions) {
    for (const st of act.actionSteps) {
      if (st.type !== "api_call") continue;
      const matchedEp = findMatchingServiceEndpointForApiCall(st, nodes, endpoints);
      if (!matchedEp) {
        unmatchedApiCalls.push({
          actionId: act.id,
          actionName: act.name,
          ...(typeof st.method === "string" ? { method: st.method } : {}),
          ...(typeof st.route === "string" ? { route: st.route } : {}),
          ...(typeof st.serviceNodeId === "string"
            ? { serviceNodeId: st.serviceNodeId }
            : {}),
          ...(typeof st.endpointId === "string" ? { endpointId: st.endpointId } : {}),
        });
        continue;
      }
      const sourceHandle = getWebPageActionOutHandle(act.id);
      const targetHandle = getEndpointInHandle(matchedEp.id);
      const key = `${pageId}::${sourceHandle}->${matchedEp.nodeId}::${targetHandle}`;
      if (wiredKeys.has(key)) continue;
      const wireRes = await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: pageId,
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

  return { wiredEndpoints, unmatchedApiCalls };
}

/**
 * Auto-wires `websocket_emit` actionSteps from `webPage` (`events-<actionId>`)
 * to `WebSocketNode` client emitters (`ws-client-emit-in-<emitterId>`).
 */
export async function wireActionWebSocketEmits(params: {
  convex: Parameters<typeof applyConnectionWithEffects>[0]["convex"];
  projectId: string;
  pageId: string;
  nodes: readonly NodeLike[];
  wiredKeys: Set<string>;
  actions: ReadonlyArray<{
    id: string;
    name: string;
    actionSteps: readonly FrontendActionStepLike[];
  }>;
}): Promise<{
  wiredWebSocketEmits: Array<{
    actionId: string;
    actionName: string;
    websocketNodeId: string;
    websocketEmitterId: string;
    edgeId?: string;
  }>;
}> {
  const { convex, projectId, pageId, nodes, wiredKeys, actions } = params;
  const wiredWebSocketEmits: Array<{
    actionId: string;
    actionName: string;
    websocketNodeId: string;
    websocketEmitterId: string;
    edgeId?: string;
  }> = [];

  for (const act of actions) {
    for (const st of act.actionSteps) {
      if (st.type !== "websocket_emit") continue;
      const wsNodeId = typeof st.websocketNodeId === "string" ? st.websocketNodeId : undefined;
      const emitterId =
        typeof st.websocketEmitterId === "string" ? st.websocketEmitterId : undefined;
      if (!wsNodeId || !emitterId) continue;
      const wsNode = nodes.find((n) => n.id === wsNodeId && n.type === "websocket");
      if (!wsNode) continue;

      const sourceHandle = getWebPageActionOutHandle(act.id);
      const targetHandle = getWsClientEmitInHandle(emitterId);
      const key = `${pageId}::${sourceHandle}->${wsNodeId}::${targetHandle}`;
      if (wiredKeys.has(key)) continue;

      const wireRes = await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: pageId,
        targetNodeId: wsNodeId,
        sourceHandle,
        targetHandle,
        extraEdgeData:
          typeof st.order === "number"
            ? { sequenceOrder: st.order, label: String(st.order) }
            : undefined,
      });
      if (wireRes.ok) {
        wiredKeys.add(key);
        wiredWebSocketEmits.push({
          actionId: act.id,
          actionName: act.name,
          websocketNodeId: wsNodeId,
          websocketEmitterId: emitterId,
          edgeId: wireRes.edgeId,
        });
      }
    }
  }

  return { wiredWebSocketEmits };
}

/**
 * Auto-wires `webrtc_emit` actionSteps from `webPage` (`events-<actionId>`)
 * to `WebRtcNode` client emitters (`webrtc-client-emit-in-<emitterId>`).
 */
export async function wireActionWebRtcEmits(params: {
  convex: Parameters<typeof applyConnectionWithEffects>[0]["convex"];
  projectId: string;
  pageId: string;
  nodes: readonly NodeLike[];
  wiredKeys: Set<string>;
  actions: ReadonlyArray<{
    id: string;
    name: string;
    actionSteps: readonly FrontendActionStepLike[];
  }>;
}): Promise<{
  wiredWebRtcEmits: Array<{
    actionId: string;
    actionName: string;
    webrtcNodeId: string;
    webrtcEmitterId: string;
    edgeId?: string;
  }>;
}> {
  const { convex, projectId, pageId, nodes, wiredKeys, actions } = params;
  const wiredWebRtcEmits: Array<{
    actionId: string;
    actionName: string;
    webrtcNodeId: string;
    webrtcEmitterId: string;
    edgeId?: string;
  }> = [];

  for (const act of actions) {
    for (const st of act.actionSteps) {
      if (st.type !== "webrtc_emit") continue;
      const rtcNodeId = typeof st.webrtcNodeId === "string" ? st.webrtcNodeId : undefined;
      const emitterId =
        typeof st.webrtcEmitterId === "string" ? st.webrtcEmitterId : undefined;
      if (!rtcNodeId || !emitterId) continue;
      const rtcNode = nodes.find((n) => n.id === rtcNodeId && n.type === "webrtc");
      if (!rtcNode) continue;

      const sourceHandle = getWebPageActionOutHandle(act.id);
      const targetHandle = getWebRtcClientEmitInHandle(emitterId);
      const key = `${pageId}::${sourceHandle}->${rtcNodeId}::${targetHandle}`;
      if (wiredKeys.has(key)) continue;

      const wireRes = await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: pageId,
        targetNodeId: rtcNodeId,
        sourceHandle,
        targetHandle,
        extraEdgeData:
          typeof st.order === "number"
            ? { sequenceOrder: st.order, label: String(st.order) }
            : undefined,
      });
      if (wireRes.ok) {
        wiredKeys.add(key);
        wiredWebRtcEmits.push({
          actionId: act.id,
          actionName: act.name,
          webrtcNodeId: rtcNodeId,
          webrtcEmitterId: emitterId,
          edgeId: wireRes.edgeId,
        });
      }
    }
  }

  return { wiredWebRtcEmits };
}

export function buildWiredEdgeKeySet(edges: readonly EdgeLike[]): Set<string> {
  return new Set(
    edges.map(
      (e) => `${e.source}::${e.sourceHandle || ""}->${e.target}::${e.targetHandle || ""}`,
    ),
  );
}

/**
 * Finds an action inside a single WebPage section by exact `actionId`, exact
 * case-insensitive `actionName`, or normalized slug match.
 */
export function findMatchingActionInSection(
  actions: readonly Record<string, unknown>[],
  actionId?: string,
  actionName?: string,
): Record<string, unknown> | undefined {
  if (actionId) {
    const byId = actions.find(
      (a) => typeof a.id === "string" && a.id.trim() === actionId.trim(),
    );
    if (byId) return byId;
  }
  if (actionName) {
    const lower = actionName.trim().toLowerCase();
    const byExactName = actions.find(
      (a) => typeof a.name === "string" && a.name.trim().toLowerCase() === lower,
    );
    if (byExactName) return byExactName;

    const slug = normalizePageLookupKey(actionName);
    if (slug) {
      const bySlug = actions.find(
        (a) => typeof a.name === "string" && normalizePageLookupKey(a.name) === slug,
      );
      if (bySlug) return bySlug;
    }
  }
  return undefined;
}

/**
 * Searches WebPage `sections[]` (prioritizing optional `sectionId`/`sectionName`)
 * for a matching action by `actionId` or `actionName`.
 */
export function findSectionAndActionInPage(params: {
  sections: readonly Record<string, unknown>[];
  sectionId?: string;
  sectionName?: string;
  actionId?: string;
  actionName?: string;
}): {
  sectionIndex: number;
  action: Record<string, unknown>;
} | null {
  const { sections, sectionId, sectionName, actionId, actionName } = params;
  const preferredSections = sections.filter((s) => {
    if (sectionId && typeof s.id === "string" && s.id === sectionId) {
      return true;
    }
    if (
      sectionName &&
      typeof s.name === "string" &&
      s.name.trim().toLowerCase() === sectionName.trim().toLowerCase()
    ) {
      return true;
    }
    return false;
  });
  const searchOrder =
    preferredSections.length > 0
      ? [
          ...preferredSections,
          ...sections.filter((s) => !preferredSections.includes(s)),
        ]
      : sections;

  for (const sec of searchOrder) {
    const secActions = readPlainObjectArray(sec.actions);
    const matched = findMatchingActionInSection(secActions, actionId, actionName);
    if (matched) {
      return {
        sectionIndex: sections.indexOf(sec),
        action: matched,
      };
    }
  }
  return null;
}

/**
 * Reads the latest human message text from LangGraph agent state (if present).
 */
export function readLatestHumanTextFromState(state: unknown): string {
  if (!isPlainObject(state) || !Array.isArray(state.messages)) return "";
  for (let i = state.messages.length - 1; i >= 0; i--) {
    const msg = state.messages[i];
    if (!isPlainObject(msg)) continue;
    const msgType = typeof msg.type === "string" ? msg.type : "";
    const role = typeof msg.role === "string" ? msg.role : "";
    const isHuman =
      msgType === "human" ||
      role === "user" ||
      (typeof msg._getType === "function" &&
        (msg._getType as () => unknown)() === "human");
    if (!isHuman) continue;
    if (typeof msg.content === "string") return msg.content.trim();
    if (msg.content !== undefined) return JSON.stringify(msg.content);
  }
  return "";
}
