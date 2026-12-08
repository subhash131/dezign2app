import {
  getEndpointInHandle,
  getWebPageActionOutHandle,
  type EdgeLike,
  type EndpointLikeRecord,
  type NodeLike,
} from "@workspace/canvas";
import type { FrontendActionStepLike } from "@workspace/types";
import {
  applyConnectionWithEffects,
  findMatchingServiceEndpointForApiCall,
} from "../../shared";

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
  return bySlug.length === 1 ? bySlug[0] : undefined;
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

export function buildWiredEdgeKeySet(edges: readonly EdgeLike[]): Set<string> {
  return new Set(
    edges.map(
      (e) => `${e.source}::${e.sourceHandle || ""}->${e.target}::${e.targetHandle || ""}`,
    ),
  );
}
