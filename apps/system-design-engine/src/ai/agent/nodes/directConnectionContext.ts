import {
  getStateStoreFieldInHandle,
  getStateStoreFieldOutHandle,
  getWebPageActionOutHandle,
  isValidConnection,
  LANGGRAPH_OUT_HANDLE,
  PAGE_REF_IN_HANDLE,
  PAGE_REF_OUT_HANDLE,
  TRANSFORMER_IN_HANDLE,
  TRANSFORMER_OUT_HANDLE,
  WEB_APP_AUTH_IN_HANDLE,
  WEB_PAGE_IN_HANDLE,
  WEBSOCKET_HANDLE_PREFIXES,
  WEBSOCKET_SECTION_METADATA,
  type BackendNodeType,
  type EndpointLikeRecord,
  type EventLikeRecord,
} from "@workspace/canvas";
import type { CanvasContextReference } from "@workspace/types";
import { snapshotToCanvasRecords, type CanvasNodeRecord } from "../../tools";
import type { FetchedCanvasElements } from "../../utils";

const CONNECT_VERB_RE = /\b(?:connect|wire|link|bind|attach|hook\s*up)\b/i;
const NON_PURE_CONNECT_RE =
  /\b(?:add|create|insert|make|spin\s*up|set\s*up|build|remove|delete|drop|rename|disconnect|unwire|fix\s+error)\b/i;

export interface HandleCandidate {
  nodeId: string;
  nodeType: BackendNodeType;
  nodeLabel: string;
  handleId: string;
  direction: "source" | "target";
  label: string;
  kindHint: string;
  matchScore: number;
  recommendedEdgeTool: string;
}

export interface ValidatedConnectionCandidate {
  source: HandleCandidate;
  target: HandleCandidate;
  edgeType: string;
  recommendedEdgeTool: string;
  alreadyExists: boolean;
}

export interface DirectConnectionResolution {
  isDirectConnection: boolean;
  resolvedAllEndpoints: boolean;
  matchedNodeIds: string[];
  validatedPairs: ValidatedConnectionCandidate[];
  directive?: string;
}

function normalizeTokenText(text: string): string {
  return text
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/[^a-z0-9/]+/g, " ")
    .trim();
}

function stripMentionsForVerbCheck(text: string): string {
  return text
    .replace(/@[^\s]+/g, " ")
    .replace(/"[^"]*"|'[^']*'|`[^`]*`/g, " ");
}

/**
 * Returns true when the user's message is an explicit direct connection/wiring
 * command between existing nodes or handles (rather than creating/deleting/renaming items).
 */
export function isDirectNodeConnectionRequest(userText: string): boolean {
  const trimmed = userText.trim();
  if (!trimmed) return false;
  const withoutMentions = stripMentionsForVerbCheck(trimmed);
  if (!CONNECT_VERB_RE.test(withoutMentions)) return false;
  if (NON_PURE_CONNECT_RE.test(withoutMentions)) return false;
  return true;
}

function scoreNameMatch(queryText: string, candidates: Array<string | undefined>): number {
  const normQuery = normalizeTokenText(queryText);
  if (!normQuery) return 0;
  let best = 0;
  for (const raw of candidates) {
    if (!raw) continue;
    const normCand = normalizeTokenText(raw);
    if (!normCand) continue;
    if (normQuery.includes(normCand)) {
      best = Math.max(best, 10 + normCand.split(" ").length * 2);
      continue;
    }
    const words = normCand.split(" ").filter((w) => w.length >= 2);
    if (words.length === 0) continue;
    const hits = words.filter((w) => normQuery.includes(w)).length;
    if (hits > 0) {
      best = Math.max(best, hits * 3 + (hits === words.length ? 4 : 0));
    }
  }
  return best;
}

function getNodeDisplayLabel(node: CanvasNodeRecord): string {
  const d = node.data as Record<string, unknown> | undefined;
  return (
    (typeof d?.label === "string" && d.label.trim()) ||
    (typeof d?.route === "string" && d.route.trim()) ||
    (typeof d?.tableName === "string" && d.tableName.trim()) ||
    (typeof d?.storeName === "string" && d.storeName.trim()) ||
    node.id
  );
}

function findMentionedNodes(
  nodes: readonly CanvasNodeRecord[],
  referencedEntities: readonly CanvasContextReference[],
  userText: string,
): CanvasNodeRecord[] {
  const matched = new Map<string, CanvasNodeRecord>();
  const addNode = (id: string | undefined) => {
    if (!id) return;
    const found = nodes.find((n) => n.id === id);
    if (found) matched.set(found.id, found);
  };

  for (const ref of referencedEntities) {
    if (ref.kind === "node") addNode(ref.id);
    else if ("parentNodeId" in ref) addNode(ref.parentNodeId);
    else if (ref.kind === "testCase") addNode(ref.targetNodeId);
  }

  if (matched.size < 2) {
    const scored = nodes
      .map((n) => ({
        node: n,
        score: scoreNameMatch(userText, [
          getNodeDisplayLabel(n),
          typeof (n.data as Record<string, unknown> | undefined)?.route === "string"
            ? ((n.data as Record<string, unknown>).route as string)
            : undefined,
        ]),
      }))
      .filter((entry) => entry.score >= 6)
      .sort((a, b) => b.score - a.score);
    for (const entry of scored) {
      if (!matched.has(entry.node.id)) {
        matched.set(entry.node.id, entry.node);
      }
      if (matched.size >= 4) break;
    }
  }

  return Array.from(matched.values());
}

function collectNodeHandleCandidates(params: {
  node: CanvasNodeRecord;
  endpoints: readonly EndpointLikeRecord[];
  events: readonly EventLikeRecord[];
  referencedEntities: readonly CanvasContextReference[];
  userText: string;
}): HandleCandidate[] {
  const { node, endpoints, events, referencedEntities, userText } = params;
  const nodeType = (node.type || "service") as BackendNodeType;
  const nodeLabel = getNodeDisplayLabel(node);
  const data = (node.data || {}) as Record<string, unknown>;
  const out: HandleCandidate[] = [];

  const refSubIds = new Set(
    referencedEntities
      .filter(
        (r) =>
          (r.kind === "subItem" ||
            r.kind === "endpoint" ||
            r.kind === "event") &&
          r.parentNodeId === node.id,
      )
      .map((r) => r.id),
  );
  const refSubNames = new Set(
    referencedEntities
      .filter(
        (r) =>
          (r.kind === "subItem" ||
            r.kind === "endpoint" ||
            r.kind === "event") &&
          r.parentNodeId === node.id,
      )
      .map((r) => normalizeTokenText(r.name)),
  );

  const subBoost = (id: string, name: string | undefined): number => {
    let boost = 0;
    if (refSubIds.has(id)) boost += 100;
    if (name && refSubNames.has(normalizeTokenText(name))) boost += 50;
    boost += scoreNameMatch(userText, [name, id]);
    return boost;
  };

  if (nodeType === "webPage") {
    out.push({
      nodeId: node.id,
      nodeType,
      nodeLabel,
      handleId: WEB_PAGE_IN_HANDLE,
      direction: "target",
      label: `${nodeLabel} page-in`,
      kindHint: "webPage target",
      matchScore: scoreNameMatch(userText, [nodeLabel, "page-in"]),
      recommendedEdgeTool: "connect_web_page_to_zone",
    });
    const sections = Array.isArray(data.sections)
      ? (data.sections as Array<{
          id?: string;
          name?: string;
          actions?: Array<{ id?: string; name?: string; event?: string }>;
        }>)
      : [];
    for (const sec of sections) {
      for (const act of sec.actions || []) {
        if (!act?.id) continue;
        const actName = act.name || act.id;
        out.push({
          nodeId: node.id,
          nodeType,
          nodeLabel,
          handleId: getWebPageActionOutHandle(act.id),
          direction: "source",
          label: `${nodeLabel} action "${actName}"`,
          kindHint: "webPage action",
          matchScore: subBoost(act.id, actName) + (/\baction\b/i.test(userText) ? 2 : 0),
          recommendedEdgeTool: "connect_action_flow_edge",
        });
      }
    }
    const wsListeners = Array.isArray(data.websocketListeners)
      ? (data.websocketListeners as Array<{ id?: string; eventName?: string }>)
      : [];
    for (const wl of wsListeners) {
      if (!wl?.id) continue;
      const wlName = wl.eventName || wl.id;
      out.push({
        nodeId: node.id,
        nodeType,
        nodeLabel,
        handleId: `${WEBSOCKET_HANDLE_PREFIXES.PAGE_WS_LISTENER_OUT}${wl.id}`,
        direction: "source",
        label: `${nodeLabel} wsListener "${wlName}"`,
        kindHint: "webPage websocket listener",
        matchScore: subBoost(wl.id, wlName),
        recommendedEdgeTool: "connect_websocket_edge",
      });
    }
  } else if (nodeType === "websocket") {
    const wantsClientEmit = /\bclient[\s-]+emit(?:ter)?s?\b/i.test(userText);
    const wantsClientListen = /\bclient[\s-]+(?:listen(?:er)?|consumer)s?\b/i.test(userText);
    const wantsServerEmit = /\bserver[\s-]+emit(?:ter)?s?\b/i.test(userText);
    const wantsServerListen = /\bserver[\s-]+(?:listen(?:er)?|consumer)s?\b/i.test(userText);

    const addWsItems = (
      key: keyof typeof WEBSOCKET_SECTION_METADATA,
      roleBoost: number,
    ) => {
      const meta = WEBSOCKET_SECTION_METADATA[key];
      const items = Array.isArray(data[meta.dataKey])
        ? (data[meta.dataKey] as Array<{ id?: string; name?: string; eventName?: string }>)
        : [];
      for (const item of items) {
        if (!item?.id) continue;
        const itemName = item.name || item.eventName || item.id;
        const baseScore = subBoost(item.id, itemName) + roleBoost;
        out.push({
          nodeId: node.id,
          nodeType,
          nodeLabel,
          handleId: `${meta.inHandlePrefix}${item.id}`,
          direction: "target",
          label: `${nodeLabel} ${key} "${itemName}" (in)`,
          kindHint: `websocket ${key}`,
          matchScore: baseScore,
          recommendedEdgeTool: "connect_websocket_edge",
        });
        out.push({
          nodeId: node.id,
          nodeType,
          nodeLabel,
          handleId: `${meta.outHandlePrefix}${item.id}`,
          direction: "source",
          label: `${nodeLabel} ${key} "${itemName}" (out)`,
          kindHint: `websocket ${key}`,
          matchScore: baseScore,
          recommendedEdgeTool: "connect_websocket_edge",
        });
      }
    };

    addWsItems("clientEmitter", wantsClientEmit ? 12 : 0);
    addWsItems("clientListener", wantsClientListen ? 12 : 0);
    addWsItems("emitter", wantsServerEmit ? 12 : 0);
    addWsItems("listener", wantsServerListen ? 12 : 0);

    out.push({
      nodeId: node.id,
      nodeType,
      nodeLabel,
      handleId: WEBSOCKET_HANDLE_PREFIXES.NODE_IN,
      direction: "target",
      label: `${nodeLabel} ws-node-in`,
      kindHint: "websocket node",
      matchScore: 1,
      recommendedEdgeTool: "connect_websocket_edge",
    });
  } else if (nodeType === "service") {
    for (const ep of endpoints.filter((e) => e.nodeId === node.id)) {
      const epLabel = `${ep.type} ${ep.name}`;
      const score = subBoost(ep.id, epLabel);
      out.push({
        nodeId: node.id,
        nodeType,
        nodeLabel,
        handleId: `endpoint-in-${ep.id}`,
        direction: "target",
        label: `${nodeLabel} ${epLabel} (in)`,
        kindHint: "service endpoint",
        matchScore: score,
        recommendedEdgeTool: "connect_action_flow_edge",
      });
      out.push({
        nodeId: node.id,
        nodeType,
        nodeLabel,
        handleId: `endpoint-out-${ep.id}`,
        direction: "source",
        label: `${nodeLabel} ${epLabel} (out)`,
        kindHint: "service endpoint",
        matchScore: score,
        recommendedEdgeTool: "connect_service_call_edge",
      });
    }
    for (const ev of events.filter((e) => e.nodeId === node.id)) {
      const isConsume = ev.variant === "consume";
      out.push({
        nodeId: node.id,
        nodeType,
        nodeLabel,
        handleId: isConsume ? `consumedEvents-in-${ev.id}` : `publishedEvents-out-${ev.id}`,
        direction: isConsume ? "target" : "source",
        label: `${nodeLabel} event "${ev.name}"`,
        kindHint: "service event",
        matchScore: subBoost(ev.id, ev.name),
        recommendedEdgeTool: "connect_messaging_edge",
      });
    }
  } else if (nodeType === "state_store") {
    const fields = Array.isArray(data.fields)
      ? (data.fields as Array<{ id?: string; name?: string }>)
      : [];
    for (const f of fields) {
      if (!f?.id) continue;
      out.push({
        nodeId: node.id,
        nodeType,
        nodeLabel,
        handleId: getStateStoreFieldInHandle(f.id),
        direction: "target",
        label: `${nodeLabel}.${f.name || f.id} (in)`,
        kindHint: "state_store field",
        matchScore: subBoost(f.id, f.name),
        recommendedEdgeTool: "connect_state_store_edge",
      });
      out.push({
        nodeId: node.id,
        nodeType,
        nodeLabel,
        handleId: getStateStoreFieldOutHandle(f.id),
        direction: "source",
        label: `${nodeLabel}.${f.name || f.id} (out)`,
        kindHint: "state_store field",
        matchScore: subBoost(f.id, f.name),
        recommendedEdgeTool: "connect_state_store_edge",
      });
    }
  } else if (nodeType === "kafka") {
    const topics = Array.isArray(data.topics)
      ? (data.topics as Array<{ id?: string; name?: string }>)
      : [];
    for (const t of topics) {
      if (!t?.id) continue;
      out.push({
        nodeId: node.id,
        nodeType,
        nodeLabel,
        handleId: `topics:in:${t.id}`,
        direction: "target",
        label: `${nodeLabel} topic "${t.name || t.id}" (in)`,
        kindHint: "kafka topic",
        matchScore: subBoost(t.id, t.name),
        recommendedEdgeTool: "connect_messaging_edge",
      });
      out.push({
        nodeId: node.id,
        nodeType,
        nodeLabel,
        handleId: `topics:out:${t.id}`,
        direction: "source",
        label: `${nodeLabel} topic "${t.name || t.id}" (out)`,
        kindHint: "kafka topic",
        matchScore: subBoost(t.id, t.name),
        recommendedEdgeTool: "connect_messaging_edge",
      });
    }
  } else if (nodeType === "webApp") {
    const zones = Array.isArray(data.zones)
      ? (data.zones as Array<{ id?: string; name?: string; handleId?: string }>)
      : [];
    for (const z of zones) {
      if (!z?.handleId) continue;
      out.push({
        nodeId: node.id,
        nodeType,
        nodeLabel,
        handleId: z.handleId,
        direction: "source",
        label: `${nodeLabel} zone "${z.name || z.id}"`,
        kindHint: "webApp zone",
        matchScore: subBoost(z.id || z.handleId, z.name || z.id),
        recommendedEdgeTool: "connect_web_page_to_zone",
      });
    }
    out.push({
      nodeId: node.id,
      nodeType,
      nodeLabel,
      handleId: WEB_APP_AUTH_IN_HANDLE,
      direction: "target",
      label: `${nodeLabel} auth-in`,
      kindHint: "webApp auth",
      matchScore: scoreNameMatch(userText, ["auth"]),
      recommendedEdgeTool: "connect_identity_edge",
    });
  } else if (nodeType === "auth") {
    out.push({
      nodeId: node.id,
      nodeType,
      nodeLabel,
      handleId: "auth-out",
      direction: "source",
      label: `${nodeLabel} auth-out`,
      kindHint: "auth",
      matchScore: 2,
      recommendedEdgeTool: "connect_identity_edge",
    });
  } else if (nodeType === "langgraph") {
    out.push({
      nodeId: node.id,
      nodeType,
      nodeLabel,
      handleId: LANGGRAPH_OUT_HANDLE,
      direction: "source",
      label: `${nodeLabel} langgraph-out`,
      kindHint: "langgraph",
      matchScore: 2,
      recommendedEdgeTool: "connect_langgraph_edge",
    });
    out.push({
      nodeId: node.id,
      nodeType,
      nodeLabel,
      handleId: "langgraph-in",
      direction: "target",
      label: `${nodeLabel} langgraph-in`,
      kindHint: "langgraph",
      matchScore: 2,
      recommendedEdgeTool: "connect_langgraph_edge",
    });
  } else if (nodeType === "transformer") {
    out.push({
      nodeId: node.id,
      nodeType,
      nodeLabel,
      handleId: TRANSFORMER_OUT_HANDLE,
      direction: "source",
      label: `${nodeLabel} transformer-out`,
      kindHint: "transformer",
      matchScore: 2,
      recommendedEdgeTool: "connect_service_call_edge",
    });
    out.push({
      nodeId: node.id,
      nodeType,
      nodeLabel,
      handleId: TRANSFORMER_IN_HANDLE,
      direction: "target",
      label: `${nodeLabel} transformer-in`,
      kindHint: "transformer",
      matchScore: 2,
      recommendedEdgeTool: "connect_service_call_edge",
    });
  } else if (nodeType === "page_ref") {
    out.push({
      nodeId: node.id,
      nodeType,
      nodeLabel,
      handleId: PAGE_REF_OUT_HANDLE,
      direction: "source",
      label: `${nodeLabel} ref-out`,
      kindHint: "page_ref",
      matchScore: 2,
      recommendedEdgeTool: "connect_action_flow_edge",
    });
    out.push({
      nodeId: node.id,
      nodeType,
      nodeLabel,
      handleId: PAGE_REF_IN_HANDLE,
      direction: "target",
      label: `${nodeLabel} page-ref-in`,
      kindHint: "page_ref",
      matchScore: 2,
      recommendedEdgeTool: "connect_action_flow_edge",
    });
  }

  return out;
}

function chooseRecommendedEdgeTool(source: HandleCandidate, target: HandleCandidate): string {
  if (source.nodeType === "websocket" || target.nodeType === "websocket") {
    return "connect_websocket_edge";
  }
  if (source.nodeType === "webApp" && target.nodeType === "webPage") {
    return "connect_web_page_to_zone";
  }
  return target.recommendedEdgeTool || source.recommendedEdgeTool || "connect_graph_nodes";
}

function getSideEffectNote(source: HandleCandidate, target: HandleCandidate): string {
  if (
    source.nodeType === "webPage" &&
    source.handleId.startsWith("events-") &&
    target.nodeType === "websocket" &&
    target.handleId.startsWith(WEBSOCKET_HANDLE_PREFIXES.CLIENT_EMIT_IN)
  ) {
    return "The edge tool automatically validates the handles, creates the edge, adds the `websocket_emit` action step to the WebPage action, and sets `websocketEnabled: true` on the WebPage. Do NOT call `patch_node_data` or `inspect_canvas_graph`.";
  }
  if (
    source.nodeType === "webPage" &&
    source.handleId.startsWith(WEBSOCKET_HANDLE_PREFIXES.PAGE_WS_LISTENER_OUT) &&
    target.nodeType === "websocket"
  ) {
    return "The edge tool automatically validates the handles and enables `websocketEnabled: true` on the WebPage. Do NOT call `patch_node_data` or `inspect_canvas_graph`.";
  }
  return "Call the edge tool directly once with these exact IDs and handles. Do NOT call `patch_node_data` or `inspect_canvas_graph`.";
}

/**
 * Resolves mentioned nodes, handles, and `@workspace/canvas` connection rules
 * for explicit connection commands so the agent wires them in a single step
 * without looping through `inspect_canvas_graph` or `patch_node_data`.
 */
export function buildDirectConnectionResolution(params: {
  userText: string;
  referencedEntities?: readonly CanvasContextReference[];
  snapshot: FetchedCanvasElements;
}): DirectConnectionResolution {
  const { userText, referencedEntities = [], snapshot } = params;
  if (!isDirectNodeConnectionRequest(userText)) {
    return {
      isDirectConnection: false,
      resolvedAllEndpoints: false,
      matchedNodeIds: [],
      validatedPairs: [],
    };
  }

  const { nodes, edges, endpoints, events } = snapshotToCanvasRecords(snapshot);
  const matchedNodes = findMentionedNodes(nodes, referencedEntities, userText);
  if (matchedNodes.length < 2) {
    return {
      isDirectConnection: true,
      resolvedAllEndpoints: false,
      matchedNodeIds: matchedNodes.map((n) => n.id),
      validatedPairs: [],
    };
  }

  const allHandles = matchedNodes.flatMap((node) =>
    collectNodeHandleCandidates({
      node,
      endpoints,
      events,
      referencedEntities,
      userText,
    }),
  );
  const sources = allHandles.filter((h) => h.direction === "source");
  const targets = allHandles.filter((h) => h.direction === "target");

  const validPairs: Array<{ pair: ValidatedConnectionCandidate; score: number }> = [];
  for (const src of sources) {
    for (const tgt of targets) {
      if (src.nodeId === tgt.nodeId) continue;
      const validation = isValidConnection(
        src.nodeType,
        src.handleId,
        tgt.nodeType,
        tgt.handleId,
        {
          sourceNodeId: src.nodeId,
          targetNodeId: tgt.nodeId,
          existingEdges: edges,
        },
      );
      const alreadyExists = !validation.valid && validation.code === "DUPLICATE_EDGE";
      if (!validation.valid && !alreadyExists) continue;
      const pairScore = src.matchScore + tgt.matchScore + (alreadyExists ? -5 : 5);
      validPairs.push({
        pair: {
          source: src,
          target: tgt,
          edgeType: validation.valid ? validation.edgeType : "connection",
          recommendedEdgeTool: chooseRecommendedEdgeTool(src, tgt),
          alreadyExists,
        },
        score: pairScore,
      });
    }
  }

  validPairs.sort((a, b) => b.score - a.score);
  const topPairs = validPairs.slice(0, 4).map((entry) => entry.pair);
  if (topPairs.length === 0) {
    return {
      isDirectConnection: true,
      resolvedAllEndpoints: false,
      matchedNodeIds: matchedNodes.map((n) => n.id),
      validatedPairs: [],
    };
  }

  const primary = topPairs[0]!;
  const candidateLines = topPairs.map((p, idx) => {
    const statusNote = p.alreadyExists ? " [ALREADY CONNECTED]" : " [VALID]";
    return `${idx + 1}.${statusNote} Tool \`${p.recommendedEdgeTool}\` (edgeType="${p.edgeType}"):
   - source: ${p.source.label} -> \`sourceNodeId: "${p.source.nodeId}"\`, \`sourceHandle: "${p.source.handleId}"\`
   - target: ${p.target.label} -> \`targetNodeId: "${p.target.nodeId}"\`, \`targetHandle: "${p.target.handleId}"\``;
  });

  const directive = `DIRECT CONNECTION RESOLUTION (nodes & handles already fetched and validated against \`@workspace/canvas\` connection rules):
- Matched Nodes: ${matchedNodes.map((n) => `"${getNodeDisplayLabel(n)}" (id="${n.id}", type="${n.type}")`).join("; ")}
- Validated Handle Pair(s) (ranked best-match first):
${candidateLines.join("\n")}
- Rule: ${getSideEffectNote(primary.source, primary.target)}`;

  return {
    isDirectConnection: true,
    resolvedAllEndpoints: true,
    matchedNodeIds: matchedNodes.map((n) => n.id),
    validatedPairs: topPairs,
    directive,
  };
}
