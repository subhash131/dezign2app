import {
  parseSectionHookInHandle,
  WEBSOCKET_HANDLE_PREFIXES,
  WEBSOCKET_SECTION_METADATA,
  type BackendNodeData,
  type CanvasElements,
  type CanvasGraph,
  type EngineGraphEdge,
  type GraphNode,
} from "@workspace/canvas";

export function resolveHandleLabel(
  node: GraphNode | undefined,
  handleId: string | null | undefined,
  elements?: CanvasElements,
): string | null {
  if (!node || !handleId) return null;

  const data = node.data;

  // 0. Gateway / Auth / Cluster 1 handles
  if (handleId === "auth-out" || handleId === "auth-in") return handleId;
  if (handleId === "payments-plugin-in" || handleId === "injects-plugin-out") return handleId;
  if (handleId === "page-in" || handleId === "page-ref-in" || handleId === "ref-in" || handleId === "ref-out") {
    return handleId;
  }
  if (handleId.startsWith("hook-in-") || handleId.startsWith("hook-out-")) {
    const hookId = handleId.replace(/^hook-(in|out)-/, "");
    const hooks = Array.isArray(data?.reactHooks) ? data.reactHooks : [];
    const matched = hooks.find((h) => h.id === hookId);
    return matched?.name ? `hook: ${matched.name}` : handleId;
  }
  if (handleId === "hook-in" || handleId === "hook-out") {
    return `hook: ${node.label}`;
  }
  if (handleId === "types-in" || handleId === "types-out") return handleId;
  if (handleId.startsWith("type-in-") || handleId.startsWith("type-out-")) {
    const tId = handleId.replace(/^type-(in|out)-/, "");
    const tList = data?.types || [];
    const matched = tList.find((t) => t.id === tId || t.name === tId);
    return matched?.name ? `type: ${matched.name}` : handleId;
  }

  // WebApp zone handles
  if (node.type === "webApp") {
    const zones = data?.zones || [];
    const zone = zones.find((z) => z.handleId === handleId || `${z.id}-in` === handleId);
    if (zone) return `zone: ${zone.name || zone.id}`;
  }

  // StateStore handles
  if (handleId.startsWith("store-field-out-") || handleId.startsWith("store-field-in-")) {
    const fId = handleId.replace(/^store-field-(out|in)-/, "");
    const fields = data?.fields || [];
    const field = fields.find((f) => f.id === fId);
    return field?.name ? `state: ${field.name}` : handleId;
  }
  if (handleId === "store-in" || handleId === "store-out") return handleId;

  // BrowserStorage handles
  if (handleId.startsWith("storage-key-out-") || handleId.startsWith("storage-key-in-")) {
    const kId = handleId.replace(/^storage-key-(out|in)-/, "");
    const keys = data?.keys || [];
    const key = keys.find((k) => k.id === kId);
    return key?.name ? `storageKey: ${key.name}` : handleId;
  }

  // WebPage section hook handles (section-hook-in:<sectionId>:<hookId>)
  const parsedSectionHook = parseSectionHookInHandle(handleId);
  if (parsedSectionHook) {
    const sections = data?.sections || [];
    const sec = sections.find((s) => s.id === parsedSectionHook.sectionId);
    const secLabel = sec?.name || parsedSectionHook.sectionId;
    const ref = sec?.hookRefs?.find((r) => r.hookId === parsedSectionHook.hookId);
    const hookLabel = ref?.hookName || parsedSectionHook.hookId;
    return `section(${secLabel}): hook ${hookLabel}`;
  }

  // WebPage section state handles
  if (handleId.startsWith("section-state-in-")) {
    const rest = handleId.replace("section-state-in-", "");
    const sections = data?.sections || [];
    for (const sec of sections) {
      for (const st of sec.stateObjects || []) {
        if (`${sec.id}-${st.id}` === rest) {
          return `section(${sec.name || sec.id}): ${st.name || st.id}`;
        }
      }
    }
    return handleId;
  }

  // WebPage realtime handles (strictly for realtimeConnections)
  if (
    handleId.startsWith("rtc-in-") ||
    handleId.startsWith("rtc-right-in-") ||
    handleId.startsWith("rtc-out-")
  ) {
    const rtcId = handleId.replace(/^(rtc-right-in-|rtc-in-|rtc-out-)/, "");
    const rtcs = data?.realtimeConnections || [];
    const rtc = rtcs.find((r) => r.id === rtcId);
    if (rtc) {
      return `rtc(${rtc.protocol || "SSE"}): ${rtc.eventName || rtc.id}`;
    }
    return handleId;
  }

  // WebSocketNode, ServiceNode & WebPageNode WebSocket handles
  if (handleId === WEBSOCKET_HANDLE_PREFIXES.NODE_IN) {
    return handleId;
  }
  const wsHandleMatch = handleId.match(
    /^(ws-emit|ws-listen|ws-client-emit|ws-client-listen)-(in|out)-(.+)$/,
  );
  if (wsHandleMatch) {
    const [, prefix, , itemId] = wsHandleMatch;
    const sectionMeta = Object.values(WEBSOCKET_SECTION_METADATA).find(
      (m) => m.inHandlePrefix.startsWith(`${prefix}-`),
    );
    if (sectionMeta && itemId) {
      const wsList = data?.[sectionMeta.dataKey] || [];
      const svcList =
        sectionMeta.sectionId === "listener" ? data?.webSocketListeners || [] : [];
      const pageList =
        sectionMeta.sectionId === "clientListener" ? data?.websocketListeners || [] : [];
      const item =
        wsList.find((i) => i.id === itemId) ||
        svcList.find((i) => i.id === itemId) ||
        pageList.find((i) => i.id === itemId);
      const eventName =
        item && "eventName" in item && typeof item.eventName === "string"
          ? item.eventName
          : undefined;
      const itemName = item && "name" in item && typeof item.name === "string" ? item.name : undefined;
      return `${prefix}: ${itemName || eventName || itemId}`;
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
    const sections = data?.sections || [];
    for (const sec of sections) {
      const act = (sec.actions || []).find((a) => a.id === actId);
      if (act) return `action: ${act.name || act.event || act.id}`;
    }
    const legacyEv = data?.events?.find((e) => e.id === actId);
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
    const outChs = data?.outputChannels || [];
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

function isRedundantGraphHandlePair(
  edgeType: string,
  srcHandle: string | null,
  tgtHandle: string | null,
): boolean {
  if (
    edgeType === "database-connection" &&
    (!srcHandle || srcHandle === "database-source") &&
    (!tgtHandle || tgtHandle === "database-entity-target")
  ) {
    return true;
  }
  if (edgeType === "type-reference" && !srcHandle && (!tgtHandle || tgtHandle === "types-in")) {
    return true;
  }
  return !srcHandle && !tgtHandle;
}

export function formatGroupedGraphConnections(params: {
  node: GraphNode;
  graph: CanvasGraph;
  displayedNodeIds: ReadonlySet<string>;
  elements?: CanvasElements;
  direction?: "in" | "out" | "both";
}): string[] {
  const {
    node,
    graph,
    displayedNodeIds,
    elements,
    direction = "both",
  } = params;
  const isTargeted = displayedNodeIds.size <= 2;

  const labelCounts = new Map<string, number>();
  for (const nid of displayedNodeIds) {
    const n = graph.nodes.get(nid);
    if (!n) continue;
    const k = `${n.type}||${n.label}`;
    labelCounts.set(k, (labelCounts.get(k) ?? 0) + 1);
  }

  const formatPeer = (peerId: string, omitTypeTag: boolean): string => {
    const peer = graph.nodes.get(peerId);
    const label = peer?.label ?? peerId;
    const type = peer?.type ?? "node";
    const inSet = displayedNodeIds.has(peerId);
    const isUnique = (labelCounts.get(`${type}||${label}`) ?? 0) === 1;
    const needsId = !inSet || isTargeted || !isUnique;
    const prefix = omitTypeTag ? "" : `[${type}] `;
    return `${prefix}"${label}"${needsId ? ` (\`${peerId}\`)` : ""}`;
  };

  const lines: string[] = [];
  const emitDir = (dirLabel: "in" | "out", edges: readonly EngineGraphEdge[]) => {
    if (edges.length === 0) return;
    const groups = new Map<
      string,
      {
        edgeType: string;
        handleSummary: string;
        peers: Array<{ peerId: string; peerType: string }>;
      }
    >();
    for (const edge of edges) {
      const peerId = dirLabel === "out" ? edge.target : edge.source;
      const peerType = graph.nodes.get(peerId)?.type ?? "node";
      const srcNode = graph.nodes.get(edge.source);
      const tgtNode = graph.nodes.get(edge.target);
      const srcH = resolveHandleLabel(srcNode, edge.sourceHandle, elements);
      const tgtH = resolveHandleLabel(tgtNode, edge.targetHandle, elements);
      const edgeType = edge.label ? `${edge.type} "${edge.label}"` : String(edge.type);
      const handleSummary = isRedundantGraphHandlePair(String(edge.type), srcH, tgtH)
        ? ""
        : `${srcH || "default"} -> ${tgtH || "default"}`;
      const key = `${edgeType}||${handleSummary}`;
      let g = groups.get(key);
      if (!g) {
        g = { edgeType, handleSummary, peers: [] };
        groups.set(key, g);
      }
      g.peers.push({ peerId, peerType });
    }
    for (const g of groups.values()) {
      const omitType =
        g.peers.length > 2 &&
        g.peers.every((p) => p.peerType === g.peers[0]!.peerType) &&
        (g.edgeType.startsWith("database-connection") ||
          g.edgeType.startsWith("type-reference"));
      const peerStr = g.peers.map((p) => formatPeer(p.peerId, omitType)).join(", ");
      const countTag = g.peers.length > 3 ? ` (${g.peers.length})` : "";
      const handleTag = g.handleSummary ? ` (${g.handleSummary})` : "";
      lines.push(`  ${dirLabel}[${g.edgeType}]${handleTag}${countTag}: ${peerStr}`);
    }
  };

  if (direction === "in" || direction === "both") {
    const incoming = (graph.incoming.get(node.nodeId) ?? []).filter(
      (e) => direction === "in" || isTargeted || !displayedNodeIds.has(e.source),
    );
    emitDir("in", incoming);
  }
  if (direction === "out" || direction === "both") {
    emitDir("out", graph.outgoing.get(node.nodeId) ?? []);
  }
  return lines;
}

const STRIPPED_KEYS = new Set<string>([
  "id",
  "position",
  "graphPosition",
  "fractionalIndex",
  "selected",
  "dragging",
  "measured",
]);

function formatCompactGraphValue(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => formatCompactGraphValue(v)).join(", ")}]`;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).filter(
      ([, v]) => v !== undefined && v !== null && !(Array.isArray(v) && v.length === 0),
    );
    return `{${entries.map(([k, v]) => `${k}:${formatCompactGraphValue(v)}`).join(", ")}}`;
  }
  return String(value);
}

const ARCH_SECTION_HANDLED_KEYS = new Set([
  "id",
  "name",
  "renderMode",
  "loadStrategy",
  "title",
  "description",
  "uiPrompt",
  "libraries",
  "separateUiAndCode",
  "stateObjects",
  "hookRefs",
  "localHooks",
  "actions",
  "componentBindings",
]);

function summarizeWebPageSectionsLines(sections: unknown[]): string[] {
  const out: string[] = [];
  for (const raw of sections) {
    if (!raw || typeof raw !== "object") continue;
    const sec = raw as Record<string, unknown>;
    const name = String(sec.name || sec.id || "Section");
    const id = String(sec.id || "");
    const render = String(sec.renderMode || "client");
    const secMeta = [
      `id=${id}`,
      `render=${render}`,
      sec.loadStrategy ? `load=${String(sec.loadStrategy)}` : "",
      sec.title && sec.title !== name ? `title=${JSON.stringify(sec.title)}` : "",
      sec.description ? `desc=${JSON.stringify(sec.description)}` : "",
      sec.uiPrompt ? `uiPrompt=${JSON.stringify(sec.uiPrompt)}` : "",
      Array.isArray(sec.libraries) && sec.libraries.length > 0
        ? `libraries=${formatCompactGraphValue(sec.libraries)}`
        : "",
      sec.separateUiAndCode !== undefined
        ? `separateUiAndCode=${Boolean(sec.separateUiAndCode)}`
        : "",
    ]
      .filter(Boolean)
      .join(", ");
    out.push(`  section "${name}" (${secMeta})`);

    if (Array.isArray(sec.stateObjects) && sec.stateObjects.length > 0) {
      out.push(`    stateObjects: ${formatCompactGraphValue(sec.stateObjects)}`);
    }
    if (Array.isArray(sec.hookRefs) && sec.hookRefs.length > 0) {
      out.push(`    hookRefs: ${formatCompactGraphValue(sec.hookRefs)}`);
    }
    if (Array.isArray(sec.localHooks) && sec.localHooks.length > 0) {
      out.push(`    localHooks: ${formatCompactGraphValue(sec.localHooks)}`);
    }
    if (Array.isArray(sec.actions) && sec.actions.length > 0) {
      out.push(`    actions: ${formatCompactGraphValue(sec.actions)}`);
    }
    if (Array.isArray(sec.componentBindings) && sec.componentBindings.length > 0) {
      out.push(`    componentBindings: ${formatCompactGraphValue(sec.componentBindings)}`);
    }
    const extraSecEntries = Object.entries(sec).filter(
      ([k, v]) =>
        !ARCH_SECTION_HANDLED_KEYS.has(k) &&
        v !== undefined &&
        v !== null &&
        !(Array.isArray(v) && v.length === 0) &&
        !(typeof v === "object" && !Array.isArray(v) && Object.keys(v as object).length === 0),
    );
    if (extraSecEntries.length > 0) {
      out.push(`    extras: ${formatCompactGraphValue(Object.fromEntries(extraSecEntries))}`);
    }
  }
  return out;
}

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
  const lines: string[] = [`## [${node.type}] ${node.label} [id: \`${node.nodeId}\`]`];
  if (node.description) lines.push(`  desc: ${node.description}`);

  const dataClean = cleanNodeData(node.data);
  if (dataClean) {
    for (const [key, value] of Object.entries(dataClean)) {
      if (key === "envVars" && Array.isArray(value)) {
        const items = value
          .map((ev) => {
            if (!ev || typeof ev !== "object") return String(ev);
            const rec = ev as Record<string, unknown>;
            const name = String(rec.name || rec.id || "");
            if (!name) return "";
            const extraMeta = Object.entries(rec)
              .filter(([k, v]) => k !== "id" && k !== "name" && k !== "description" && v !== undefined && v !== null)
              .map(([k, v]) => `${k}=${formatCompactGraphValue(v)}`);
            const meta = [
              rec.description ? String(rec.description) : "",
              rec.id ? `id=${String(rec.id)}` : "",
              ...extraMeta,
            ]
              .filter(Boolean)
              .join(", ");
            return meta ? `${name} (${meta})` : name;
          })
          .filter(Boolean);
        if (items.length > 0) lines.push(`  envVars: [${items.join("; ")}]`);
        continue;
      }
      if (key === "sections" && Array.isArray(value)) {
        lines.push(...summarizeWebPageSectionsLines(value));
        continue;
      }
      lines.push(`  ${key}: ${formatCompactGraphValue(value)}`);
    }
  }
  return lines;
}
