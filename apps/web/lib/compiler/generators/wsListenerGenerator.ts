import { BackendEdge, BackendNode, CompiledFile, ServiceWebSocketListener } from "@workspace/canvas/types";
import type { WebSocketPackageMeta } from "../compileWebSocketNodes";

function toCamel(str: string): string {
  return str
    .replace(/[^a-zA-Z0-9]+(.)/g, (_, chr: string) => chr.toUpperCase())
    .replace(/^[^a-zA-Z_]+/, "")
    .replace(/^([A-Z])/, (m) => m.toLowerCase()) || "listener";
}

function sanitizeIdentifier(str: string, fallback = "wsSource"): string {
  const clean = str.replace(/[^a-zA-Z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
  return clean || fallback;
}

/**
 * Resolves the base WebSocket URL / env var expression and engine for an incoming ServiceWebSocketListener.
 */
function resolveListenerSourceInfo(
  listener: ServiceWebSocketListener,
  allNodes: BackendNode[],
): {
  groupKey: string;
  envVarName: string;
  defaultUrl: string;
  engine: "socket.io" | "ws";
  path: string;
  namespace: string;
} {
  const wsNode = listener.websocketNodeId
    ? allNodes.find((n) => n.id === listener.websocketNodeId && n.type === "websocket")
    : undefined;
  const hostServiceId =
    wsNode?.data?.attachMode !== "standalone"
      ? wsNode?.data?.hostServiceNodeId || listener.sourceServiceNodeId
      : listener.sourceServiceNodeId;
  const sourceService = hostServiceId
    ? allNodes.find((n) => n.id === hostServiceId && n.type === "service")
    : undefined;

  const engine: "socket.io" | "ws" =
    wsNode?.data?.engine === "socket.io" ? "socket.io" : "ws";
  const path =
    wsNode?.data?.serverConfig?.path ||
    (engine === "socket.io" ? "/socket.io" : "/ws");
  const namespace =
    listener.namespace?.trim() ||
    wsNode?.data?.serverConfig?.namespaces?.[0]?.trim() ||
    "/";

  const rawLabel =
    sourceService?.data?.label ||
    wsNode?.data?.label ||
    listener.sourceServiceLabel ||
    listener.sourceServiceNodeId ||
    listener.websocketNodeId ||
    "UPSTREAM_WS";
  const envPrefix = sanitizeIdentifier(rawLabel, "UPSTREAM_WS").toUpperCase();
  const envVarName = `${envPrefix}_WS_URL`;
  const rawHostPort = String(
    sourceService?.data?.port ??
      sourceService?.data?.server?.port ??
      sourceService?.data?.serverConfig?.port ??
      "",
  ).trim();
  const port = sourceService
    ? rawHostPort || "8080"
    : (wsNode?.data?.attachMode === "standalone"
        ? String(wsNode.data?.port ?? "").trim()
        : undefined) || "3001";
  const scheme = engine === "socket.io" ? "http" : "ws";
  const defaultUrl =
    listener.sourceUrl?.trim() ||
    `${scheme}://localhost:${port}${engine === "ws" ? path : ""}`;

  const groupKey = `${listener.websocketNodeId || listener.sourceServiceNodeId || defaultUrl}::${namespace}`;

  return {
    groupKey,
    envVarName,
    defaultUrl,
    engine,
    path,
    namespace,
  };
}

const MANAGER_BUILT_IN_EVENTS = new Set([
  "open",
  "error",
  "close",
  "ping",
  "packet",
  "reconnect",
  "reconnect_attempt",
  "reconnect_error",
  "reconnect_failed",
]);

const SOCKET_BUILT_IN_EVENTS = new Set([
  "connect",
  "disconnect",
  "connect_error",
]);

const WS_BUILT_IN_CLIENT_EVENTS = new Set([
  "open",
  "close",
  "error",
  "ping",
  "pong",
  "upgrade",
  "unexpected-response",
]);

const REMOVAL_ONLY_MODES = new Set([
  "off",
  "offAny",
  "removeAllListeners",
  "ioOff",
  "ioRemoveAllListeners",
]);

function renderSocketIoListenerRegistration(
  clientVar: string,
  item: ServiceWebSocketListener,
  handlerName: string,
): string {
  const mode = item.listenerMode || "on";
  const ev = (item.name || "").trim();

  if (mode === "ioOn" || mode === "ioOnce") {
    const ioMethod = mode === "ioOnce" ? "once" : "on";
    const targetEv = ev || "error";
    return `  ${clientVar}.io.${ioMethod}(${JSON.stringify(targetEv)}, (payload?: unknown) => {
    ${handlerName}(payload).catch((err) => logger.error(${JSON.stringify(`Error handling io "${targetEv}":`)}, err));
  });`;
  }
  if (mode === "ioOff") {
    return `  ${clientVar}.io.off(${JSON.stringify(ev || "error")});`;
  }
  if (mode === "ioRemoveAllListeners") {
    return ev
      ? `  ${clientVar}.io.removeAllListeners(${JSON.stringify(ev)});`
      : `  ${clientVar}.io.removeAllListeners();`;
  }
  if (MANAGER_BUILT_IN_EVENTS.has(mode)) {
    return `  ${clientVar}.io.on(${JSON.stringify(mode)}, (payload?: unknown) => {
    ${handlerName}(payload).catch((err) => logger.error(${JSON.stringify(`Error handling io "${mode}":`)}, err));
  });`;
  }
  if (mode === "onAny" || mode === "prependAny") {
    return `  ${clientVar}.${mode}((event: string, ...args: unknown[]) => {
    ${handlerName}({ event, args }).catch((err) => logger.error(${JSON.stringify(`Error handling "${mode}":`)}, err));
  });`;
  }
  if (mode === "offAny") {
    return `  ${clientVar}.offAny();`;
  }
  if (mode === "removeAllListeners") {
    return ev
      ? `  ${clientVar}.removeAllListeners(${JSON.stringify(ev)});`
      : `  ${clientVar}.removeAllListeners();`;
  }
  if (mode === "off") {
    return `  ${clientVar}.off(${JSON.stringify(ev || "message")});`;
  }
  if (SOCKET_BUILT_IN_EVENTS.has(mode)) {
    return `  ${clientVar}.on(${JSON.stringify(mode)}, (payload?: unknown) => {
    ${handlerName}(payload).catch((err) => logger.error(${JSON.stringify(`Error handling "${mode}":`)}, err));
  });`;
  }

  const socketMethod = mode === "once" ? "once" : "on";
  return `  ${clientVar}.${socketMethod}(${JSON.stringify(ev)}, (payload: unknown) => {
    ${handlerName}(payload).catch((err) => logger.error(${JSON.stringify(`Error handling "${ev}":`)}, err));
  });`;
}

/**
 * Returns true only when a ServiceWebSocketListener targets an external/different server
 * (an explicit `sourceUrl`, another `ServiceNode`, or a standalone/external `WebSocketNode`).
 * Listeners without an external target belong to this service's own WebSocket server.
 */
export function isOutboundWsListener(
  listener: ServiceWebSocketListener,
  hostServiceId: string | undefined,
  allNodes: BackendNode[] = [],
): boolean {
  if (listener.sourceUrl?.trim()) return true;
  if (listener.sourceServiceNodeId && listener.sourceServiceNodeId !== hostServiceId) {
    return true;
  }
  if (listener.websocketNodeId) {
    const wsNode = allNodes.find(
      (n) => n.id === listener.websocketNodeId && n.type === "websocket",
    );
    if (!wsNode) return true;
    if (wsNode.data?.attachMode === "standalone") return true;
    if (wsNode.data?.hostServiceNodeId && wsNode.data.hostServiceNodeId !== hostServiceId) {
      return true;
    }
    return false;
  }
  return false;
}

export function hasOutboundWsListeners(
  node: BackendNode | undefined,
  allNodes: BackendNode[] = [],
): boolean {
  const listeners: ServiceWebSocketListener[] = Array.isArray(node?.data?.webSocketListeners)
    ? node.data.webSocketListeners
    : [];
  return listeners.some((l) => isOutboundWsListener(l, node?.id, allNodes));
}

/**
 * Generates `src/lib/wsListeners.ts` when a ServiceNode declares outbound `webSocketListeners`
 * targeting an external WebSocket server.
 * Groups listeners per upstream server + namespace so only ONE outbound WebSocket / Socket.IO
 * client connection is opened per upstream WebSocket server.
 */
export function generateWsListenersFile(
  node: BackendNode | undefined,
  allNodes: BackendNode[] = [],
  _allEdges: BackendEdge[] = [],
  webSocketPackages: WebSocketPackageMeta[] = [],
): CompiledFile | null {
  const allListeners: ServiceWebSocketListener[] = Array.isArray(node?.data?.webSocketListeners)
    ? node.data.webSocketListeners
    : [];
  const listeners = allListeners.filter((l) => isOutboundWsListener(l, node?.id, allNodes));
  if (listeners.length === 0) return null;

  type Group = {
    meta: ReturnType<typeof resolveListenerSourceInfo>;
    items: ServiceWebSocketListener[];
  };
  const groups = new Map<string, Group>();
  for (const l of listeners) {
    const meta = resolveListenerSourceInfo(l, allNodes);
    const existing = groups.get(meta.groupKey);
    if (existing) {
      existing.items.push(l);
    } else {
      groups.set(meta.groupKey, { meta, items: [l] });
    }
  }

  const pkgByNodeId = new Map(webSocketPackages.map((p) => [p.nodeId, p]));
  const groupPkg = (g: Group) => {
    const wsId = g.items.find((i) => i.websocketNodeId)?.websocketNodeId;
    return wsId ? pkgByNodeId.get(wsId) : undefined;
  };

  const usesSocketIo = Array.from(groups.values()).some(
    (g) => !groupPkg(g) && g.meta.engine === "socket.io",
  );
  const usesRawWs = Array.from(groups.values()).some(
    (g) => !groupPkg(g) && g.meta.engine === "ws",
  );

  const imports: string[] = [`import { createLogger } from "@workspace/logger";`];
  if (usesSocketIo) {
    imports.push(`import { io as ioClient, Socket } from "socket.io-client";`);
  }
  if (usesRawWs) {
    imports.push(`import WebSocket from "ws";`);
  }
  const importedPkgs = new Set<string>();
  let pkgIdx = 0;
  const pkgImportAlias = new Map<string, string>();
  for (const g of groups.values()) {
    const pkg = groupPkg(g);
    if (pkg && !importedPkgs.has(pkg.clientPackageName)) {
      importedPkgs.add(pkg.clientPackageName);
      pkgIdx += 1;
      const alias = `PkgWs${pkgIdx}`;
      pkgImportAlias.set(pkg.clientPackageName, alias);
      imports.push(
        `import { getClient as get${alias}Client, disconnectAllClients as disconnect${alias}Clients } from ${JSON.stringify(pkg.clientPackageName)};`,
      );
    }
  }

  const handlerBlocks: string[] = [];
  const connectBlocks: string[] = [];
  const cleanupLines: string[] = [];

  let idx = 0;
  for (const [, group] of groups.entries()) {
    idx += 1;
    const { meta, items } = group;
    const pkg = groupPkg(group);
    const pkgAlias = pkg ? pkgImportAlias.get(pkg.clientPackageName) : undefined;
    const clientVar = `wsClient${idx}`;

    for (const item of items) {
      if (item.listenerMode && REMOVAL_ONLY_MODES.has(item.listenerMode)) {
        continue;
      }
      const handlerName = toCamel(`on_${item.name || item.listenerMode || "event"}_${item.id.slice(-4)}`);
      handlerBlocks.push(`async function ${handlerName}(payload: unknown): Promise<void> {
  logger.info(${JSON.stringify(`Received WebSocket event "${item.name || item.listenerMode || "event"}"`)}, payload);
  ${item.description ? `// ${item.description.replace(/\r?\n/g, " ")}` : "// Handle incoming event payload"}
}`);
    }

    if (meta.engine === "socket.io") {
      const nsSuffix = meta.namespace && meta.namespace !== "/" ? meta.namespace : "";
      const clientInitLine = pkgAlias
        ? `  const url${idx} = process.env.${meta.envVarName} || ${JSON.stringify(meta.defaultUrl)};
  const ${clientVar} = get${pkgAlias}Client(${JSON.stringify(meta.namespace || "/")}, url${idx});
  if (!${clientVar}.connected) ${clientVar}.connect();`
        : `  const url${idx} = (process.env.${meta.envVarName} || ${JSON.stringify(meta.defaultUrl)}) + ${JSON.stringify(nsSuffix)};
  const ${clientVar}: Socket = ioClient(url${idx}, {
    path: ${JSON.stringify(meta.path)},
    reconnection: true,
    transports: ["websocket", "polling"],
  });
  activeSocketIoClients.push(${clientVar});`;
      connectBlocks.push(`  // Upstream Socket.IO client (${meta.envVarName})
${clientInitLine}
  ${clientVar}.on("connect", () => {
    logger.info(\`Connected outbound Socket.IO listener to \${url${idx}}\`);
  });
${items
  .map((item) => {
    const handlerName = toCamel(`on_${item.name || item.listenerMode || "event"}_${item.id.slice(-4)}`);
    return renderSocketIoListenerRegistration(clientVar, item, handlerName);
  })
  .join("\n")}`);
    } else {
      const wsBuiltInListeners = items.filter(
        (item) => item.listenerMode && WS_BUILT_IN_CLIENT_EVENTS.has(item.listenerMode),
      );
      const wsRawMessageListeners = items.filter(
        (item) => item.listenerMode === "message",
      );
      const wsRemovalListeners = items.filter(
        (item) =>
          item.listenerMode === "off" ||
          item.listenerMode === "removeAllListeners",
      );
      const wsJsonEventListeners = items.filter(
        (item) =>
          !item.listenerMode ||
          (!WS_BUILT_IN_CLIENT_EVENTS.has(item.listenerMode) &&
            item.listenerMode !== "message" &&
            !REMOVAL_ONLY_MODES.has(item.listenerMode)),
      );

      const switchCases = wsJsonEventListeners
        .map((item) => {
          const ev = item.name;
          const handlerName = toCamel(`on_${ev || "event"}_${item.id.slice(-4)}`);
          return `        case ${JSON.stringify(ev)}:
          ${handlerName}(msg.data ?? msg).catch((err) => logger.error(${JSON.stringify(`Error handling "${ev}":`)}, err));
          break;`;
        })
        .join("\n");

      const rawMessageCalls = wsRawMessageListeners
        .map((item) => {
          const handlerName = toCamel(`on_${item.name || item.listenerMode || "message"}_${item.id.slice(-4)}`);
          return `    ${handlerName}(raw).catch((err) => logger.error('Error handling "message":', err));`;
        })
        .join("\n");

      const builtInRegistrations = wsBuiltInListeners
        .map((item) => {
          const mode = item.listenerMode!;
          const handlerName = toCamel(`on_${item.name || mode}_${item.id.slice(-4)}`);
          return `  ${clientVar}.on(${JSON.stringify(mode)}, (...args: unknown[]) => {
    ${handlerName}(args.length <= 1 ? args[0] : args).catch((err) => logger.error(${JSON.stringify(`Error handling "${mode}":`)}, err));
  });`;
        })
        .join("\n");

      const removalRegistrations = wsRemovalListeners
        .map((item) => {
          const ev = (item.name || "").trim();
          if (item.listenerMode === "off") {
            return `  ${clientVar}.off(${JSON.stringify(ev || "message")}, () => {});`;
          }
          return ev
            ? `  ${clientVar}.removeAllListeners(${JSON.stringify(ev)});`
            : `  ${clientVar}.removeAllListeners();`;
        })
        .join("\n");

      const clientInitLine = pkgAlias
        ? `  const url${idx} = process.env.${meta.envVarName} || ${JSON.stringify(meta.defaultUrl)};
  const ${clientVar} = get${pkgAlias}Client(url${idx});`
        : `  const url${idx} = process.env.${meta.envVarName} || ${JSON.stringify(meta.defaultUrl)};
  const ${clientVar} = new WebSocket(url${idx});
  activeRawWsClients.push(${clientVar});`;

      const jsonDispatchBlock =
        wsJsonEventListeners.length > 0 || wsRawMessageListeners.length === 0
          ? `    try {
      const msg = JSON.parse(raw.toString()) as { event?: string; type?: string; data?: unknown };
      const eventName = msg.event || msg.type;
      switch (eventName) {
${switchCases}
        default:
          break;
      }
    } catch (err) {
      logger.warn("Failed to parse inbound WebSocket message:", err);
    }`
          : "";

      connectBlocks.push(`  // Upstream WebSocket client (${meta.envVarName})
${clientInitLine}
  ${clientVar}.on("open", () => {
    logger.info(\`Connected outbound WebSocket listener to \${url${idx}}\`);
  });
  ${clientVar}.on("message", (${pkgAlias ? "raw" : "raw: WebSocket.RawData"}) => {
${rawMessageCalls ? `${rawMessageCalls}\n` : ""}${jsonDispatchBlock}
  });
  ${clientVar}.on("error", (err: Error) => {
    logger.error(\`Outbound WebSocket error (\${url${idx}}):\`, err);
  });${builtInRegistrations ? `\n${builtInRegistrations}` : ""}${removalRegistrations ? `\n${removalRegistrations}` : ""}`);
    }
  }

  if (usesSocketIo) {
    cleanupLines.push(`  for (const s of activeSocketIoClients) s.disconnect();
  activeSocketIoClients.length = 0;`);
  }
  if (usesRawWs) {
    cleanupLines.push(`  for (const w of activeRawWsClients) w.close();
  activeRawWsClients.length = 0;`);
  }
  for (const alias of pkgImportAlias.values()) {
    cleanupLines.push(`  disconnect${alias}Clients();`);
  }

  const content = `${imports.join("\n")}

const logger = createLogger("WebSocketListeners");
${usesSocketIo ? "const activeSocketIoClients: Socket[] = [];\n" : ""}${usesRawWs ? "const activeRawWsClients: WebSocket[] = [];\n" : ""}
${handlerBlocks.join("\n\n")}

/**
 * Initializes persistent outbound WebSocket listener connections for this service.
 */
export function initWebSocketListeners(): void {
${connectBlocks.join("\n\n")}
}

/**
 * Closes all active outbound WebSocket listener connections cleanly.
 */
export function closeWebSocketListeners(): void {
${cleanupLines.join("\n")}
}
`;

  return {
    filename: "src/lib/wsListeners.ts",
    language: "typescript",
    content,
  };
}

export function usesSocketIoClientForListeners(
  node: BackendNode | undefined,
  allNodes: BackendNode[] = [],
): boolean {
  const listeners: ServiceWebSocketListener[] = Array.isArray(node?.data?.webSocketListeners)
    ? node.data.webSocketListeners
    : [];
  return listeners
    .filter((l) => isOutboundWsListener(l, node?.id, allNodes))
    .some((l) => resolveListenerSourceInfo(l, allNodes).engine === "socket.io");
}

export function usesRawWsClientForListeners(
  node: BackendNode | undefined,
  allNodes: BackendNode[] = [],
): boolean {
  const listeners: ServiceWebSocketListener[] = Array.isArray(node?.data?.webSocketListeners)
    ? node.data.webSocketListeners
    : [];
  return listeners
    .filter((l) => isOutboundWsListener(l, node?.id, allNodes))
    .some((l) => resolveListenerSourceInfo(l, allNodes).engine === "ws");
}
