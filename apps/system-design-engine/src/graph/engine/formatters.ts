import type {
  BackendNodeData,
  CanvasElements,
  CanvasGraph,
  EngineGraphEdge,
  GraphNode,
} from "@workspace/canvas";

interface WebPageSectionLike {
  id: string;
  name?: string;
  stateObjects?: Array<{ id: string; name?: string; storeName?: string }>;
  actions?: Array<{ id: string; name?: string; event?: string }>;
}

interface RealtimeConnLike {
  id: string;
  protocol?: string;
  eventName?: string;
}

export function resolveHandleLabel(
  node: GraphNode | undefined,
  handleId: string | null | undefined,
  elements?: CanvasElements,
): string | null {
  if (!node || !handleId) return null;

  const data = node.data as (BackendNodeData & Record<string, unknown>) | undefined;

  // 0. Gateway / Auth / Cluster 1 handles
  if (handleId === "auth-out" || handleId === "auth-in") return handleId;
  if (handleId === "payments-plugin-in" || handleId === "injects-plugin-out") return handleId;
  if (handleId === "page-in" || handleId === "page-ref-in" || handleId === "ref-in" || handleId === "ref-out") {
    return handleId;
  }
  if (handleId === "hook-in" || handleId === "hook-out") {
    const hName = (data?.hookName as string | undefined) || node.label;
    return `hook: ${hName}`;
  }
  if (handleId === "types-in" || handleId === "types-out") return handleId;
  if (handleId.startsWith("type-in-") || handleId.startsWith("type-out-")) {
    const tId = handleId.replace(/^type-(in|out)-/, "");
    const tList = (data?.types as Array<{ id: string; name?: string }> | undefined) || [];
    const matched = tList.find((t) => t.id === tId || t.name === tId);
    return matched?.name ? `type: ${matched.name}` : handleId;
  }

  // WebApp zone handles
  if (node.type === "webApp") {
    const zones = (data?.zones as Array<{ id: string; name?: string; handleId?: string }> | undefined) || [];
    const zone = zones.find((z) => z.handleId === handleId || `${z.id}-in` === handleId);
    if (zone) return `zone: ${zone.name || zone.id}`;
  }

  // StateStore handles
  if (handleId.startsWith("store-field-out-") || handleId.startsWith("store-field-in-")) {
    const fId = handleId.replace(/^store-field-(out|in)-/, "");
    const fields = (data?.fields as Array<{ id: string; name?: string }> | undefined) || [];
    const field = fields.find((f) => f.id === fId);
    return field?.name ? `state: ${field.name}` : handleId;
  }
  if (handleId === "store-in" || handleId === "store-out") return handleId;

  // BrowserStorage handles
  if (handleId.startsWith("storage-key-out-") || handleId.startsWith("storage-key-in-")) {
    const kId = handleId.replace(/^storage-key-(out|in)-/, "");
    const keys = (data?.keys as Array<{ id: string; name?: string }> | undefined) || [];
    const key = keys.find((k) => k.id === kId);
    return key?.name ? `storageKey: ${key.name}` : handleId;
  }

  // WebPage section state handles
  if (handleId.startsWith("section-state-in-")) {
    const rest = handleId.replace("section-state-in-", "");
    const sections = (data?.sections as WebPageSectionLike[] | undefined) || [];
    for (const sec of sections) {
      for (const st of sec.stateObjects || []) {
        if (`${sec.id}-${st.id}` === rest) {
          return `section(${sec.name || sec.id}): ${st.name || st.id}`;
        }
      }
    }
    return handleId;
  }

  // WebPage realtime & WebSocket listener handles
  if (
    handleId.startsWith("rtc-in-") ||
    handleId.startsWith("rtc-right-in-") ||
    handleId.startsWith("rtc-out-")
  ) {
    const rtcId = handleId.replace(/^(rtc-right-in-|rtc-in-|rtc-out-)/, "");
    const rtcs = (data?.realtimeConnections as RealtimeConnLike[] | undefined) || [];
    const rtc = rtcs.find((r) => r.id === rtcId);
    if (rtc) {
      return `rtc(${rtc.protocol || "SSE"}): ${rtc.eventName || rtc.id}`;
    }
    const wsListeners =
      (data?.websocketListeners as Array<{ id: string; eventName?: string }> | undefined) || [];
    const wsl = wsListeners.find((w) => w.id === rtcId);
    return wsl ? `ws: ${wsl.eventName || wsl.id}` : handleId;
  }

  // WebSocketNode & ServiceNode WebSocket handles
  if (handleId === "ws-node-in" || handleId === "service-out") {
    return handleId;
  }
  const wsHandleMatch = handleId.match(
    /^(ws-emit|ws-listen|ws-client-emit|ws-client-listen)-(in|out)-(.+)$/,
  );
  if (wsHandleMatch) {
    const [, prefix, , itemId] = wsHandleMatch;
    if (prefix === "ws-emit") {
      const list = (data?.emitters as Array<{ id: string; name?: string; eventName?: string }> | undefined) || [];
      const item = list.find((i) => i.id === itemId);
      return `ws-emit: ${item?.name || item?.eventName || itemId}`;
    }
    if (prefix === "ws-listen") {
      const wsList = (data?.listeners as Array<{ id: string; name?: string; eventName?: string }> | undefined) || [];
      const svcList = (data?.webSocketListeners as Array<{ id: string; name?: string }> | undefined) || [];
      const item = wsList.find((i) => i.id === itemId) || svcList.find((i) => i.id === itemId);
      return `ws-listen: ${item?.name || (item as { eventName?: string } | undefined)?.eventName || itemId}`;
    }
    if (prefix === "ws-client-emit") {
      const list = (data?.clientEmitters as Array<{ id: string; name?: string; eventName?: string }> | undefined) || [];
      const item = list.find((i) => i.id === itemId);
      return `ws-client-emit: ${item?.name || item?.eventName || itemId}`;
    }
    if (prefix === "ws-client-listen") {
      const list = (data?.clientListeners as Array<{ id: string; name?: string; eventName?: string }> | undefined) || [];
      const item = list.find((i) => i.id === itemId);
      return `ws-client-listen: ${item?.name || item?.eventName || itemId}`;
    }
  }

  // WebPage section action inbound/outbound handles
  if (
    handleId.startsWith("events-") ||
    /^(event|pageload|mount|onmount|unmount|interval|effect|sse|websocket|webrtc)-in-/.test(
      handleId,
    )
  ) {
    const actId = handleId
      .replace(/^events-/, "")
      .replace(/^(?:event|pageload|mount|onmount|unmount|interval|effect|sse|websocket|webrtc)-in-/, "");
    const sections = (data?.sections as WebPageSectionLike[] | undefined) || [];
    for (const sec of sections) {
      const act = (sec.actions || []).find((a) => a.id === actId);
      if (act) return `action: ${act.name || act.event || act.id}`;
    }
    const legacyEv = (data?.events as Array<{ id?: string; name?: string }> | undefined)?.find(
      (e) => e.id === actId,
    );
    if (legacyEv?.name) return `event: ${legacyEv.name}`;
  }

  // 1. Endpoint handles
  if (/^(endpoint|endpoints|routeEndpoints)-(in|out)-/.test(handleId)) {
    const epId = handleId.replace(/^(endpoint|endpoints|routeEndpoints)-(in|out)-/, "");
    const nodeEps = data?.endpoints ?? [];
    let ep: { id?: string; type?: string; name?: string } | undefined = nodeEps.find(
      (e) => e.id === epId,
    );

    if (!ep && elements?.endpoints) {
      const rawEp = elements.endpoints.find(
        (e) => e.id === epId || (e.nodeId === node.nodeId && e.id === epId),
      );
      if (rawEp) ep = rawEp;
    }

    if (ep?.name) {
      return ep.type ? `${ep.type} ${ep.name}` : ep.name;
    }
  }

  // 2. Published Event handles
  if (
    handleId.startsWith("publishedEvents-out-") ||
    handleId.startsWith("publishedEvents-in-")
  ) {
    const evId = handleId.replace(/^publishedEvents-(out|in)-/, "");
    let evName: string | undefined;
    if (elements?.events) {
      evName = elements.events.find((e) => e.id === evId)?.name;
    }
    if (!evName && data?.publishedEvents) {
      evName = data.publishedEvents.find((e) => e.id === evId)?.name;
    }
    if (evName) return `pub: ${evName}`;
  }

  // 3. Consumed Event handles
  if (
    handleId.startsWith("consumedEvents-in-") ||
    handleId.startsWith("consumedEvents-out-")
  ) {
    const evId = handleId.replace(/^consumedEvents-(in|out)-/, "");
    let evName: string | undefined;
    if (elements?.events) {
      evName = elements.events.find((e) => e.id === evId)?.name;
    }
    if (!evName && data?.consumedEvents) {
      evName = data.consumedEvents.find((e) => e.id === evId)?.name;
    }
    if (evName) return `listener: ${evName}`;
  }

  // 4. Messaging & Storage Resource handles (topics:in:, buckets:out:, etc.)
  const resourceMatch = handleId.match(
    /^(topic|topics|stream|streams|queue|queues|channel|channels|cache|caches|bucket|buckets):(in|out):(.+)$/,
  );
  if (resourceMatch) {
    const [, resType, , resId] = resourceMatch;
    if (resType && resId && data) {
      if (resType.startsWith("topic")) {
        const topic = data.topics?.find((t) => t.id === resId);
        if (topic?.name) return `topic: ${topic.name}`;
      } else if (resType.startsWith("stream")) {
        const stream = data.streams?.find((s) => s.id === resId);
        if (stream?.name) return `stream: ${stream.name}`;
      } else if (resType.startsWith("queue")) {
        const queue = data.queues?.find((q) => q.id === resId);
        if (queue?.name) return `queue: ${queue.name}`;
      } else if (resType.startsWith("channel")) {
        const ch = data.channels?.find((c) => c.id === resId);
        if (ch?.name) return `channel: ${ch.name}`;
      } else if (resType.startsWith("cache")) {
        const cache = data.caches?.find((c) => c.id === resId);
        if (cache?.name) return `cache: ${cache.name}`;
      } else if (resType.startsWith("bucket")) {
        const bucket = data.buckets?.find((b) => b.id === resId);
        if (bucket?.name) return `bucket: ${bucket.name}`;
      }
    }
  }

  // 5. DB Ref & Storage Operation Ref handles
  if (handleId.startsWith("func-out-") || handleId.startsWith("func-")) {
    return `op: ${handleId.replace(/^(func-out-|func-)/, "")}`;
  }
  if (handleId === "storage-ref-header" || handleId === "database-target") return handleId;

  // 6. LangGraph handles
  if (handleId === "langgraph-out") return "langgraph-out";
  if (handleId.startsWith("channel-out-")) {
    const chId = handleId.replace("channel-out-", "");
    const outChs = (data?.outputChannels as Array<{ id: string; name?: string }> | undefined) || [];
    const matched = outChs.find((c) => c.id === chId);
    return matched?.name ? `channel: ${matched.name}` : handleId;
  }

  // 7. Transformer & External
  if (
    handleId === "transformer-in" ||
    handleId === "transformer-out" ||
    handleId === "input-vars-in" ||
    handleId === "external-in" ||
    handleId === "external-out"
  ) {
    return handleId;
  }

  // 8. Columns on entity node
  if (handleId.startsWith("source-") || handleId.startsWith("target-")) {
    const colName = handleId.replace(/^(source|target)-/, "");
    const col = data?.columns?.find((c) => c.name === colName);
    if (col) return `col: ${col.name}`;
  }

  return null;
}

export function formatEdgeLine(
  edge: EngineGraphEdge,
  graph: CanvasGraph,
  elements?: CanvasElements,
): string {
  const srcNode = graph.nodes.get(edge.source);
  const tgtNode = graph.nodes.get(edge.target);

  const srcLabel = srcNode?.label ?? edge.source;
  const tgtLabel = tgtNode?.label ?? edge.target;

  const srcHandle = resolveHandleLabel(srcNode, edge.sourceHandle, elements);
  const tgtHandle = resolveHandleLabel(tgtNode, edge.targetHandle, elements);

  const srcDetail = srcHandle ? ` (${srcHandle})` : "";
  const tgtDetail = tgtHandle ? ` (${tgtHandle})` : "";
  const edgeLabel = edge.label ? ` "${edge.label}"` : "";

  return `  ${srcLabel}${srcDetail} --[${edge.type}${edgeLabel}]--> ${tgtLabel}${tgtDetail}`;
}

const STRIPPED_KEYS = new Set<string>([
  "id",
  "nodeId",
  "targetNodeId",
  "brokerNodeId",
  "messagingResourceId",
  "sourceResourceId",
  "targetResourceId",
  "parentId",
  "tableRef",
  "position",
  "graphPosition",
  "fractionalIndex",
]);

export function cleanNodeData(
  data: BackendNodeData | Record<string, unknown> | undefined,
): Record<string, unknown> | null {
  if (!data) return null;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (key === "label" || key === "description" || STRIPPED_KEYS.has(key)) {
      continue;
    }
    if (value !== undefined && value !== null) {
      if (Array.isArray(value) && value.length === 0) continue;
      clean[key] = value;
    }
  }
  return Object.keys(clean).length > 0 ? clean : null;
}

export function formatNodeDataLines(node: GraphNode): string[] {
  const lines: string[] = [`## [${node.type}] ${node.label}`];
  if (node.description) lines.push(`Description: ${node.description}`);

  const dataClean = cleanNodeData(node.data);
  if (dataClean) {
    lines.push("Data:");
    lines.push("```json");
    lines.push(JSON.stringify(dataClean, null, 2));
    lines.push("```");
  }
  return lines;
}
