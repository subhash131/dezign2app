import { getWebSocketEmitterFunctionName } from "@workspace/canvas";
import {
  BackendNode,
  CompiledFile,
  WebSocketEmitterItem,
  WebSocketListenerItem,
} from "@workspace/canvas/types";
import { generateLibFiles } from "./generators/configGenerator";
import { toFolderName } from "./utils";
import {
  resolveEmitterAction,
  resolveEmitterEventNames,
  resolveWebSocketEngine,
  WS_LIFECYCLE_ONLY_ACTIONS,
} from "./webSocketResolution";

export { resolveEmitterEventNames, resolveWebSocketEngine };

export interface WebSocketPackageMeta {
  nodeId: string;
  label: string;
  slug: string;
  serverPackageName: string;
  clientPackageName: string;
  serverFolder: string;
  clientFolder: string;
  hostServiceNodeId?: string;
  attachMode: "attach" | "standalone";
  engine: "socket.io" | "ws";
  mountPath: string;
  defaultUrl: string;
  envVarName: string;
  publicEnvVarName: string;
}

export interface CompiledWebSocketResult {
  files: CompiledFile[];
  packages: WebSocketPackageMeta[];
  packageFolders: string[];
}

function mapFieldTypeToTs(fieldType?: string): string {
  switch ((fieldType || "string").toLowerCase()) {
    case "number":
    case "int":
    case "float":
    case "integer":
      return "number";
    case "boolean":
    case "bool":
      return "boolean";
    case "object":
    case "json":
      return "Record<string, unknown>";
    case "array":
      return "unknown[]";
    default:
      return "string";
  }
}

function toPascal(str: string): string {
  const cleaned = str
    .replace(/[^a-zA-Z0-9]+(.)/g, (_, chr: string) => chr.toUpperCase())
    .replace(/[^a-zA-Z0-9]/g, "");
  return cleaned
    ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
    : "WsPayload";
}

function sanitizeEnvPrefix(raw: string, fallback = "WS_SERVER"): string {
  const clean = raw
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toUpperCase();
  return clean || fallback;
}

export type SocketIoManagerEvent =
  | "reconnect"
  | "reconnect_attempt"
  | "reconnect_error"
  | "reconnect_failed"
  | "ping"
  | "error"
  | "open"
  | "close"
  | "packet";

export interface ResolvedSocketIoClientInitConfig {
  urlOverride?: string;
  path: string;
  autoConnect: boolean;
  authBindings: Record<string, string>;
  queryBindings: Record<string, string>;
  events: Array<"connect" | "disconnect" | "connect_error">;
  managerEvents: SocketIoManagerEvent[];
  listeners: Array<{
    event: string;
    mode: "on" | "once" | "off" | "onAny" | "prependAny" | "offAny" | "removeAllListeners";
    handlerName?: string;
  }>;
  managerListeners: Array<{
    event: string;
    mode: "on" | "once" | "off" | "removeAllListeners";
    handlerName?: string;
  }>;
}

const SOCKET_BUILT_IN_CLIENT_EVENTS = new Set<
  "connect" | "disconnect" | "connect_error"
>(["connect", "disconnect", "connect_error"]);

const MANAGER_BUILT_IN_CLIENT_EVENTS = new Set<SocketIoManagerEvent>([
  "reconnect",
  "reconnect_attempt",
  "reconnect_error",
  "reconnect_failed",
  "ping",
  "error",
  "open",
  "close",
  "packet",
]);

/**
 * Merges node-level `clientConfig`, `io` / `manager` / `managerSocket`
 * emitter `socketIo.client` settings, and `clientListeners` for client Socket.IO initialization.
 */
export function resolveSocketIoClientInitConfig(
  wsNode: BackendNode,
): ResolvedSocketIoClientInitConfig {
  const clientConfig = wsNode.data?.clientConfig;
  const allEmitters: WebSocketEmitterItem[] = [
    ...(wsNode.data?.clientEmitters || []),
    ...(wsNode.data?.emitters || []),
  ];
  const initEmitters = allEmitters.filter((em) => {
    const action = em.action || em.socketIo?.action;
    return action === "io" || action === "manager" || action === "managerSocket";
  });
  const primaryInitClient = initEmitters.find((em) => em.socketIo?.client)?.socketIo?.client;

  const authBindings: Record<string, string> = {};
  const queryBindings: Record<string, string> = {};
  const eventsSet = new Set<"connect" | "disconnect" | "connect_error">();
  const managerEventsSet = new Set<SocketIoManagerEvent>();
  const listeners: ResolvedSocketIoClientInitConfig["listeners"] = [];
  const listenerKeys = new Set<string>();
  const managerListeners: ResolvedSocketIoClientInitConfig["managerListeners"] = [];
  const managerListenerKeys = new Set<string>();

  const collectClient = (
    c?: {
      authBindings?: Record<string, string>;
      queryBindings?: Record<string, string>;
      events?: Array<"connect" | "disconnect" | "connect_error">;
      managerEvents?: Array<SocketIoManagerEvent>;
      listeners?: Array<{
        event: string;
        mode: "on" | "once" | "off" | "onAny" | "prependAny" | "offAny" | "removeAllListeners";
        handlerName?: string;
      }>;
    },
  ) => {
    if (!c) return;
    Object.assign(authBindings, c.authBindings || {});
    Object.assign(queryBindings, c.queryBindings || {});
    for (const ev of c.events || []) eventsSet.add(ev);
    for (const mev of c.managerEvents || []) managerEventsSet.add(mev);
    for (const l of c.listeners || []) {
      const key = `${l.mode}:${l.event}:${l.handlerName || ""}`;
      if (!listenerKeys.has(key)) {
        listenerKeys.add(key);
        listeners.push(l);
      }
    }
  };

  for (const em of allEmitters) {
    collectClient(em.socketIo?.client);
  }
  collectClient(clientConfig);

  for (const cl of wsNode.data?.clientListeners || []) {
    const mode = cl.listenerMode || "on";
    const ev = (cl.eventName || cl.name || "").trim();
    if (SOCKET_BUILT_IN_CLIENT_EVENTS.has(mode as "connect" | "disconnect" | "connect_error")) {
      eventsSet.add(mode as "connect" | "disconnect" | "connect_error");
      continue;
    }
    if (MANAGER_BUILT_IN_CLIENT_EVENTS.has(mode as SocketIoManagerEvent)) {
      managerEventsSet.add(mode as SocketIoManagerEvent);
      continue;
    }
    if (
      mode === "ioOn" ||
      mode === "ioOnce" ||
      mode === "ioOff" ||
      mode === "ioRemoveAllListeners"
    ) {
      const ioMode: "on" | "once" | "off" | "removeAllListeners" =
        mode === "ioOnce"
          ? "once"
          : mode === "ioOff"
            ? "off"
            : mode === "ioRemoveAllListeners"
              ? "removeAllListeners"
              : "on";
      const key = `io:${ioMode}:${ev}`;
      if (!managerListenerKeys.has(key) && (ev || ioMode === "removeAllListeners")) {
        managerListenerKeys.add(key);
        managerListeners.push({ event: ev, mode: ioMode });
      }
      continue;
    }
    if (
      mode === "onAny" ||
      mode === "prependAny" ||
      mode === "offAny" ||
      mode === "removeAllListeners" ||
      ev
    ) {
      const key = `${mode}:${ev}:`;
      if (!listenerKeys.has(key)) {
        listenerKeys.add(key);
        listeners.push({
          event: ev || "*",
          mode: mode as ResolvedSocketIoClientInitConfig["listeners"][number]["mode"],
        });
      }
    }
  }

  const autoConnect =
    clientConfig?.autoConnect === false || primaryInitClient?.autoConnect === false
      ? false
      : true;

  return {
    urlOverride: clientConfig?.urlOverride?.trim() || primaryInitClient?.urlOverride?.trim() || undefined,
    path: primaryInitClient?.path?.trim() || wsNode.data?.serverConfig?.path || "/socket.io",
    autoConnect,
    authBindings,
    queryBindings,
    events: Array.from(eventsSet),
    managerEvents: Array.from(managerEventsSet),
    listeners,
    managerListeners,
  };
}

/**
 * Emits `socket.on(...)` lifecycle, error handling, custom listener, and
 * `socket.io.on(...)` Manager event statements for a Socket.IO client instance.
 */
export function renderSocketIoClientEventHandlers(
  socketVar: string,
  initConfig: ResolvedSocketIoClientInitConfig,
  indent = "  ",
): string {
  const blocks: string[] = [];

  if (initConfig.events.includes("connect")) {
    blocks.push(
      `${indent}${socketVar}.on("connect", () => {\n${indent}  console.log("[Socket.IO] Connected:", ${socketVar}.id);\n${indent}});`,
    );
  }
  if (initConfig.events.includes("connect_error")) {
    blocks.push(
      `${indent}${socketVar}.on("connect_error", (error) => {\n${indent}  console.error("[Socket.IO] Connection failed:", error.message);\n${indent}});`,
    );
  }
  if (initConfig.events.includes("disconnect")) {
    blocks.push(
      `${indent}${socketVar}.on("disconnect", (reason) => {\n${indent}  console.warn("[Socket.IO] Disconnected:", reason);\n${indent}});`,
    );
  }

  for (const l of initConfig.listeners) {
    const isBuiltInCovered =
      l.mode === "on" &&
      !l.handlerName &&
      (l.event === "connect" || l.event === "connect_error" || l.event === "disconnect") &&
      initConfig.events.includes(l.event);
    if (isBuiltInCovered) continue;

    if (l.mode === "onAny" || l.mode === "prependAny") {
      blocks.push(
        `${indent}${socketVar}.${l.mode}((event: string, ...args: unknown[]) => {\n${indent}  console.debug(\`[Socket.IO] \${event}\`, ...args);\n${indent}});`,
      );
    } else if (l.mode === "offAny") {
      blocks.push(`${indent}${socketVar}.offAny();`);
    } else if (l.mode === "removeAllListeners") {
      blocks.push(
        l.event && l.event !== "*"
          ? `${indent}${socketVar}.removeAllListeners(${JSON.stringify(l.event)});`
          : `${indent}${socketVar}.removeAllListeners();`,
      );
    } else if (l.mode === "off") {
      blocks.push(`${indent}${socketVar}.off(${JSON.stringify(l.event)});`);
    } else if (l.event === "connect_error") {
      blocks.push(
        `${indent}${socketVar}.${l.mode}("connect_error", (error) => {\n${indent}  console.error("[Socket.IO] Connection failed:", error.message);\n${indent}});`,
      );
    } else if (l.event === "connect") {
      blocks.push(
        `${indent}${socketVar}.${l.mode}("connect", () => {\n${indent}  console.log("[Socket.IO] Connected:", ${socketVar}.id);\n${indent}});`,
      );
    } else {
      blocks.push(
        `${indent}${socketVar}.${l.mode}(${JSON.stringify(l.event)}, (payload: unknown) => {\n${indent}  ${l.handlerName ? `// Handler: ${l.handlerName}\n${indent}  ` : ""}console.debug(${JSON.stringify(`[Socket.IO] Event "${l.event}":`)}, payload);\n${indent}});`,
      );
    }
  }

  for (const mev of initConfig.managerEvents) {
    if (mev === "error" || mev === "reconnect_error") {
      blocks.push(
        `${indent}${socketVar}.io.on(${JSON.stringify(mev)}, (error) => {\n${indent}  console.error(${JSON.stringify(`[Socket.IO Manager] ${mev}:`)}, error.message);\n${indent}});`,
      );
    } else if (mev === "reconnect" || mev === "reconnect_attempt") {
      blocks.push(
        `${indent}${socketVar}.io.on(${JSON.stringify(mev)}, (attempt) => {\n${indent}  console.info(${JSON.stringify(`[Socket.IO Manager] ${mev}:`)}, attempt);\n${indent}});`,
      );
    } else if (mev === "close") {
      blocks.push(
        `${indent}${socketVar}.io.on("close", (reason) => {\n${indent}  console.info("[Socket.IO Manager] close:", reason);\n${indent}});`,
      );
    } else if (mev === "packet") {
      blocks.push(
        `${indent}${socketVar}.io.on("packet", (packet) => {\n${indent}  console.debug("[Socket.IO Manager] packet:", packet);\n${indent}});`,
      );
    } else {
      blocks.push(
        `${indent}${socketVar}.io.on(${JSON.stringify(mev)}, () => {\n${indent}  console.info(${JSON.stringify(`[Socket.IO Manager] ${mev}`)});\n${indent}});`,
      );
    }
  }

  for (const ml of initConfig.managerListeners) {
    const isBuiltInCovered =
      ml.mode === "on" &&
      !ml.handlerName &&
      MANAGER_BUILT_IN_CLIENT_EVENTS.has(ml.event as SocketIoManagerEvent) &&
      initConfig.managerEvents.includes(ml.event as SocketIoManagerEvent);
    if (isBuiltInCovered) continue;

    if (ml.mode === "removeAllListeners") {
      blocks.push(
        ml.event
          ? `${indent}${socketVar}.io.removeAllListeners(${JSON.stringify(ml.event)});`
          : `${indent}${socketVar}.io.removeAllListeners();`,
      );
    } else if (ml.mode === "off") {
      blocks.push(`${indent}${socketVar}.io.off(${JSON.stringify(ml.event)});`);
    } else {
      blocks.push(
        `${indent}${socketVar}.io.${ml.mode}(${JSON.stringify(ml.event)}, (...args: unknown[]) => {\n${indent}  ${ml.handlerName ? `// Handler: ${ml.handlerName}\n${indent}  ` : ""}console.debug(${JSON.stringify(`[Socket.IO Manager] Event "${ml.event}":`)}, ...args);\n${indent}});`,
      );
    }
  }

  return blocks.join("\n");
}

function resolveDefaultWsUrl(wsNode: BackendNode, allNodes: BackendNode[]): string {
  const initCfg = resolveSocketIoClientInitConfig(wsNode);
  if (initCfg.urlOverride) return initCfg.urlOverride;
  const hostService = wsNode.data?.hostServiceNodeId
    ? allNodes.find(
        (n) => n.id === wsNode.data?.hostServiceNodeId && n.type === "service",
      )
    : undefined;
  const port =
    hostService?.data?.port ||
    (wsNode.data?.attachMode === "standalone" ? wsNode.data?.port : undefined) ||
    "3001";
  const engine = resolveWebSocketEngine(wsNode);
  const wsPath =
    wsNode.data?.serverConfig?.path ||
    (engine === "socket.io" ? "/socket.io" : "/ws");
  return engine === "socket.io"
    ? `http://localhost:${port}`
    : `ws://localhost:${port}${wsPath}`;
}

function generatePayloadInterface(
  name: string,
  fields: Array<{ name: string; type?: string; required?: boolean }> = [],
): string {
  if (fields.length === 0) {
    return `export type ${name} = Record<string, unknown>;`;
  }
  const lines = fields.map((f) => {
    const opt = f.required === false ? "?" : "";
    return `  ${f.name}${opt}: ${mapFieldTypeToTs(f.type)};`;
  });
  return `export interface ${name} {\n${lines.join("\n")}\n}`;
}

function generateServerPackageFiles(
  wsNode: BackendNode,
  meta: WebSocketPackageMeta,
): CompiledFile[] {
  const files: CompiledFile[] = [];
  const label = meta.label;
  const isSocketIo = meta.engine === "socket.io";
  const useRedisAdapter =
    isSocketIo && wsNode.data?.serverConfig?.adapter === "redis";

  const deps: Record<string, string> = {
    "@workspace/logger": "workspace:*",
  };
  if (isSocketIo) {
    deps["socket.io"] = "^4.8.1";
    if (useRedisAdapter) {
      deps["@socket.io/redis-adapter"] = "^8.3.0";
    }
  } else {
    deps["ws"] = "^8.18.0";
  }

  const devDeps: Record<string, string> = {
    "@workspace/typescript-config": "workspace:*",
    "@types/node": "^20.11.0",
    typescript: "^5.3.3",
  };
  if (!isSocketIo) {
    devDeps["@types/ws"] = "^8.5.14";
  }

  files.push({
    filename: `${meta.serverFolder}/package.json`,
    language: "json",
    content: JSON.stringify(
      {
        name: meta.serverPackageName,
        version: "0.0.0",
        private: true,
        description: `WebSocket server for ${label} (${meta.engine})`,
        main: "src/index.ts",
        types: "src/index.ts",
        exports: {
          ".": "./src/index.ts",
        },
        scripts: {
          build: "tsc",
          "check-types": "tsc --noEmit",
        },
        dependencies: deps,
        devDependencies: devDeps,
      },
      null,
      2,
    ),
  });

  files.push({
    filename: `${meta.serverFolder}/tsconfig.json`,
    language: "json",
    content: JSON.stringify(
      {
        extends: "@workspace/typescript-config/base.json",
        compilerOptions: {
          outDir: "./dist",
          rootDir: "./src",
          types: ["node"],
        },
        include: ["src/**/*"],
      },
      null,
      2,
    ),
  });

  const libFiles = generateLibFiles(
    false,
    { sse: false, ws: true },
    { wsNode },
  );
  const realtimeTypesFile = libFiles.find(
    (f) => f.filename === "src/lib/realtimeTypes.ts",
  );
  const websocketFile = libFiles.find(
    (f) => f.filename === "src/lib/websocket.ts",
  );

  files.push({
    filename: `${meta.serverFolder}/src/realtimeTypes.ts`,
    language: "typescript",
    content:
      realtimeTypesFile?.content ||
      `export type JsonPrimitive = string | number | boolean | null;\nexport type JsonObject = { [key: string]: JsonValue };\nexport type JsonArray = JsonValue[];\nexport type JsonValue = JsonPrimitive | JsonObject | JsonArray;\n`,
  });

  files.push({
    filename: `${meta.serverFolder}/src/websocket.ts`,
    language: "typescript",
    content: websocketFile?.content || "",
  });

  // Typed server emitters for wsNode.data.emitters
  const serverEmitters: WebSocketEmitterItem[] = wsNode.data?.emitters || [];
  const emitterBlocks: string[] = [];
  const usedFnNames = new Set<string>();
  let needsWsEmitWithAck = false;

  for (const em of serverEmitters) {
    const action = resolveEmitterAction(em);
    const eventNames = resolveEmitterEventNames(em);
    const primaryEventName = eventNames[0] || "message";
    const emitterTitle = (em.name || "").trim();
    const baseFn = getWebSocketEmitterFunctionName(
      emitterTitle || primaryEventName,
      "server",
    );
    let fnName = baseFn;
    let idx = 2;
    while (usedFnNames.has(fnName)) {
      fnName = `${baseFn}${idx++}`;
    }
    usedFnNames.add(fnName);

    const payloadTypeName = `${toPascal(fnName)}Payload`;
    const fields = em.payloadSchema?.fields || [];
    const iface = generatePayloadInterface(payloadTypeName, fields);
    const configuredRoomsRaw = (
      em.rooms && em.rooms.length > 0 ? em.rooms : em.socketIo?.rooms || []
    )
      .map((r) => r.trim())
      .filter((r) => r.length > 0);
    const ns =
      em.namespace ||
      em.socketIo?.namespace ||
      wsNode.data?.serverConfig?.namespaces?.[0] ||
      "/";

    const roomItemExprs = configuredRoomsRaw.map((r) => {
      if (r === "input") {
        return `...(Array.isArray(payload) ? payload.map(String) : payload != null ? [String(payload)] : [])`;
      }
      const inputMatch = /^input\.([a-zA-Z_$][a-zA-Z0-9_$]*)$/.exec(r);
      if (inputMatch?.[1]) {
        const key = JSON.stringify(inputMatch[1]);
        return `...((v => Array.isArray(v) ? v.map(String) : v != null && String(v) !== "" ? [String(v)] : [])((payload as Record<string, unknown>)[${key}]))`;
      }
      if (/\$\{input\.([a-zA-Z_$][a-zA-Z0-9_$]*)\}/.test(r)) {
        const tpl = r
          .replace(/\\/g, "\\\\")
          .replace(/`/g, "\\`")
          .replace(/\$\{input\.([a-zA-Z_$][a-zA-Z0-9_$]*)\}/g, (_m, f) => `\${(payload as Record<string, unknown>)[${JSON.stringify(f)}] ?? ""}`);
        return `\`${tpl}\``;
      }
      return JSON.stringify(r);
    });

    const configuredRoomsLine =
      roomItemExprs.length > 0
        ? `  const configuredRooms: string[] = [${roomItemExprs.join(", ")}].filter((r) => r.length > 0);`
        : `  const configuredRooms: string[] = [];`;
    const optionRoomsLine = `  const optionRooms: string[] = Array.isArray(options?.room) ? options.room.map(String).filter((r) => r.length > 0) : options?.room ? [String(options.room)] : [];`;
    const targetRoomsLine = `  const targetRooms = optionRooms.length > 0 ? optionRooms : configuredRooms;`;

    const exceptRooms = (
      em.exceptRooms && em.exceptRooms.length > 0
        ? em.exceptRooms
        : em.deliveryOptions?.exceptRooms || em.socketIo?.exceptRooms || []
    )
      .map((r) => r.trim())
      .filter((r) => r.length > 0);
    const localOnly = em.deliveryOptions?.localOnly ?? em.socketIo?.localOnly;
    const volatile = em.deliveryOptions?.volatile ?? em.socketIo?.volatile;
    const compress = em.deliveryOptions?.compress ?? em.socketIo?.compress;
    const timeoutMs = em.deliveryOptions?.timeoutMs ?? em.socketIo?.timeoutMs;

    const extraOptsParts: string[] = [
      `namespace: options?.namespace ?? ${JSON.stringify(ns)}`,
      `...(targetRooms.length > 0 ? { rooms: targetRooms } : {})`,
    ];
    if (action === "send" || action === "socketsJoin" || action === "socketsLeave" || action === "disconnectSockets") {
      extraOptsParts.push(`action: ${JSON.stringify(action)}`);
    }
    if (exceptRooms.length > 0) {
      extraOptsParts.push(`exceptRooms: ${JSON.stringify(exceptRooms)}`);
    }
    if (localOnly) extraOptsParts.push(`localOnly: true`);
    if (volatile) extraOptsParts.push(`volatile: true`);
    if (compress === false) extraOptsParts.push(`compress: false`);
    if (timeoutMs !== undefined && timeoutMs !== "") {
      extraOptsParts.push(`timeoutMs: ${JSON.stringify(timeoutMs)}`);
    }
    const sioOptsExpr = `{ ${extraOptsParts.join(", ")} }`;

    if (isSocketIo && action === "disconnectSockets") {
      emitterBlocks.push(`${iface}

export async function ${fnName}(
  _payload: ${payloadTypeName} = {} as ${payloadTypeName},
  options?: { room?: string | string[]; namespace?: string },
): Promise<{ disconnected: true }> {
${configuredRoomsLine}
${optionRoomsLine}
${targetRoomsLine}
  wsBroadcast("disconnectSockets", {}, targetRooms[0], ${sioOptsExpr});
  return { disconnected: true };
}`);
      continue;
    }

    if (isSocketIo && action === "emitWithAck") {
      needsWsEmitWithAck = true;
      const ackCalls = eventNames
        .map(
          (ev) =>
            `  await wsEmitWithAck(${JSON.stringify(ev)}, payload as Record<string, JsonValue | undefined>, targetRooms[0], ${sioOptsExpr})`,
        );
      const returnAckExpr =
        eventNames.length === 1
          ? `  return await wsEmitWithAck(${JSON.stringify(primaryEventName)}, payload as Record<string, JsonValue | undefined>, targetRooms[0], ${sioOptsExpr});`
          : `${ackCalls.slice(0, -1).map((c) => `${c};`).join("\n")}\n  return ${ackCalls[ackCalls.length - 1]!.trim()};`;

      emitterBlocks.push(`${iface}

export async function ${fnName}(
  payload: ${payloadTypeName} = {} as ${payloadTypeName},
  options?: { room?: string | string[]; namespace?: string },
): Promise<unknown> {
${configuredRoomsLine}
${optionRoomsLine}
${targetRoomsLine}
${returnAckExpr}
}`);
      continue;
    }

    const eventsToEmit = eventNames.length > 0 ? eventNames : [primaryEventName];
    const broadcastCalls = eventsToEmit
      .map((ev) =>
        isSocketIo
          ? `  wsBroadcast(${JSON.stringify(ev)}, payload as Record<string, JsonValue | undefined>, targetRooms[0], ${sioOptsExpr});`
          : `  wsBroadcast(${JSON.stringify(ev)}, payload as Record<string, JsonValue | undefined>, targetRooms[0]);`,
      )
      .join("\n");

    emitterBlocks.push(`${iface}

export async function ${fnName}(
  payload: ${payloadTypeName} = {} as ${payloadTypeName},
  options?: { room?: string | string[]; namespace?: string },
): Promise<{ emitted: true; event: string }> {
${configuredRoomsLine}
${optionRoomsLine}
${targetRoomsLine}
${broadcastCalls}
  return { emitted: true, event: ${JSON.stringify(primaryEventName)} };
}`);
  }

  const serverWebsocketImports = needsWsEmitWithAck
    ? "wsBroadcast, wsEmitWithAck"
    : "wsBroadcast";

  files.push({
    filename: `${meta.serverFolder}/src/emitters.ts`,
    language: "typescript",
    content: `import { ${serverWebsocketImports} } from "./websocket";
import type { JsonValue } from "./realtimeTypes";

${emitterBlocks.join("\n\n")}
`,
  });

  files.push({
    filename: `${meta.serverFolder}/src/index.ts`,
    language: "typescript",
    content: `export * from "./realtimeTypes";
export * from "./websocket";
${serverEmitters.length > 0 ? 'export * from "./emitters";\n' : ""}`,
  });

  return files;
}

function generateClientPackageFiles(
  wsNode: BackendNode,
  meta: WebSocketPackageMeta,
): CompiledFile[] {
  const files: CompiledFile[] = [];
  const label = meta.label;
  const isSocketIo = meta.engine === "socket.io";
  const clientInitCfg = resolveSocketIoClientInitConfig(wsNode);
  const autoConnect = clientInitCfg.autoConnect;
  const authPairs = Object.entries(clientInitCfg.authBindings).map(
    ([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`,
  );
  const queryPairs = Object.entries(clientInitCfg.queryBindings).map(
    ([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`,
  );
  const clientLifecycleHandlers = renderSocketIoClientEventHandlers(
    "socket",
    clientInitCfg,
    "  ",
  );

  const pkgJson: Record<string, unknown> = {
    name: meta.clientPackageName,
    version: "0.0.0",
    private: true,
    description: `WebSocket client for ${label} (${meta.engine})`,
    main: isSocketIo ? "src/index.ts" : "src/node.ts",
    types: "src/index.ts",
    exports: isSocketIo
      ? { ".": "./src/index.ts" }
      : {
          ".": {
            browser: "./src/browser.ts",
            default: "./src/node.ts",
          },
        },
    scripts: {
      build: "tsc",
      "check-types": "tsc --noEmit",
    },
    dependencies: isSocketIo
      ? { "socket.io-client": "^4.8.1" }
      : { ws: "^8.18.0" },
    devDependencies: {
      "@workspace/typescript-config": "workspace:*",
      "@types/node": "^20.11.0",
      ...(isSocketIo ? {} : { "@types/ws": "^8.5.14" }),
      typescript: "^5.3.3",
    },
  };

  files.push({
    filename: `${meta.clientFolder}/package.json`,
    language: "json",
    content: JSON.stringify(pkgJson, null, 2),
  });

  files.push({
    filename: `${meta.clientFolder}/tsconfig.json`,
    language: "json",
    content: JSON.stringify(
      {
        extends: "@workspace/typescript-config/base.json",
        compilerOptions: {
          outDir: "./dist",
          rootDir: "./src",
          lib: ["ES2022", "DOM"],
        },
        include: ["src/**/*"],
      },
      null,
      2,
    ),
  });

  // Collect all clientEmitters (for frontend/client) and emitters (for remote services)
  const clientEmitters: WebSocketEmitterItem[] =
    wsNode.data?.clientEmitters || [];
  const serverEmitters: WebSocketEmitterItem[] = wsNode.data?.emitters || [];
  const clientListeners: WebSocketListenerItem[] =
    wsNode.data?.clientListeners || [];
  const serverListeners: WebSocketListenerItem[] =
    wsNode.data?.listeners || [];

  const typeDecls: string[] = [
    `export type JsonPrimitive = string | number | boolean | null;
export type JsonObject = { [key: string]: JsonValue };
export type JsonArray = JsonValue[];
export type JsonValue = JsonPrimitive | JsonObject | JsonArray;`,
  ];

  const seenTypeNames = new Set<string>();
  const registerType = (name: string, fields?: Array<{ name: string; type?: string; required?: boolean }>) => {
    if (seenTypeNames.has(name)) return;
    seenTypeNames.add(name);
    typeDecls.push(generatePayloadInterface(name, fields));
  };

  const emitterFns: Array<{
    fnName: string;
    eventNames: string[];
    primaryEventName: string;
    payloadType: string;
    usesPayload: boolean;
    action: string;
    clientUrlOverride?: string;
    namespace?: string;
    defaultRoom?: string;
    volatile?: boolean;
    compress?: boolean;
    timeoutMs?: number;
  }> = [];
  const seenFnNames = new Set<string>();

  const registerEmitterFn = (
    em: WebSocketEmitterItem,
    kind: "client" | "server",
  ) => {
    const action = resolveEmitterAction(em);
    const eventNames = resolveEmitterEventNames(em);
    const primaryEventName = eventNames[0] || "message";
    const title = (em.name || "").trim();
    let fnName = getWebSocketEmitterFunctionName(
      title || (WS_LIFECYCLE_ONLY_ACTIONS.has(action) ? action : primaryEventName),
      kind,
    );
    let idx = 2;
    while (seenFnNames.has(fnName)) fnName = `${fnName}${idx++}`;
    seenFnNames.add(fnName);

    const payloadType = `${toPascal(fnName)}Payload`;
    registerType(payloadType, em.payloadSchema?.fields);

    const rawTimeout = em.deliveryOptions?.timeoutMs ?? em.socketIo?.timeoutMs;
    const timeoutMs =
      typeof rawTimeout === "number"
        ? rawTimeout
        : typeof rawTimeout === "string" && Number.isFinite(Number(rawTimeout))
          ? Number(rawTimeout)
          : undefined;

    emitterFns.push({
      fnName,
      eventNames,
      primaryEventName,
      payloadType,
      usesPayload: !WS_LIFECYCLE_ONLY_ACTIONS.has(action),
      action,
      clientUrlOverride: em.socketIo?.client?.urlOverride?.trim() || undefined,
      namespace: em.namespace || em.socketIo?.namespace,
      defaultRoom: em.rooms?.[0] || em.socketIo?.rooms?.[0],
      volatile: em.deliveryOptions?.volatile ?? em.socketIo?.volatile,
      compress: em.deliveryOptions?.compress ?? em.socketIo?.compress,
      timeoutMs,
    });
  };

  for (const em of clientEmitters) {
    registerEmitterFn(em, "client");
  }

  for (const em of serverEmitters) {
    registerEmitterFn(em, "server");
  }

  for (const ls of [...clientListeners, ...serverListeners]) {
    const eventName = (ls.eventName || ls.name || "message").trim();
    const payloadType = `${toPascal(eventName)}EventPayload`;
    registerType(payloadType, ls.payloadSchema?.fields);
  }

  files.push({
    filename: `${meta.clientFolder}/src/types.ts`,
    language: "typescript",
    content: typeDecls.join("\n\n") + "\n",
  });

  const urlResolverExpr = `process.env.${meta.publicEnvVarName} || process.env.${meta.envVarName} || ${JSON.stringify(meta.defaultUrl)}`;
  const importedPayloadTypes = emitterFns
    .filter((e) => e.usesPayload)
    .map((e) => e.payloadType);

  if (isSocketIo) {
    const emitterBlocks = emitterFns
      .map((ef) => {
        if (ef.action === "io" || ef.action === "manager" || ef.action === "managerSocket") {
          return `export async function ${ef.fnName}(
  options?: {
    namespace?: string;
    url?: string;
    onConnect?: (socket: Socket) => void;
    onError?: (error: Error) => void;
  },
): Promise<Socket> {
  const client = getClient(
    options?.namespace ?? ${ef.namespace ? JSON.stringify(ef.namespace) : "undefined"},
    options?.url ?? ${ef.clientUrlOverride ? JSON.stringify(ef.clientUrlOverride) : "undefined"},
  );
  if (options?.onConnect) {
    if (client.connected) options.onConnect(client);
    else client.once("connect", () => options.onConnect!(client));
  }
  if (options?.onError) {
    client.on("connect_error", options.onError);
  }
  return client;
}`;
        }
        if (ef.action === "connect" || ef.action === "open" || ef.action === "managerOpen") {
          return `export async function ${ef.fnName}(
  options?: { namespace?: string; url?: string },
): Promise<Socket> {
  const client = getClient(
    options?.namespace ?? ${ef.namespace ? JSON.stringify(ef.namespace) : "undefined"},
    options?.url ?? ${ef.clientUrlOverride ? JSON.stringify(ef.clientUrlOverride) : "undefined"},
  );
  if (!client.connected) client.connect();
  return client;
}`;
        }
        if (ef.action === "disconnect" || ef.action === "close" || ef.action === "disconnectSockets") {
          return `export async function ${ef.fnName}(
  options?: { namespace?: string; url?: string },
): Promise<{ disconnected: true }> {
  const client = getClient(
    options?.namespace ?? ${ef.namespace ? JSON.stringify(ef.namespace) : "undefined"},
    options?.url ?? ${ef.clientUrlOverride ? JSON.stringify(ef.clientUrlOverride) : "undefined"},
  );
  client.disconnect();
  return { disconnected: true };
}`;
        }

        const chainPrefix = ef.volatile
          ? "client.volatile"
          : typeof ef.timeoutMs === "number" && ef.timeoutMs > 0
            ? `client.timeout(${ef.timeoutMs})`
            : ef.compress === false
              ? "client.compress(false)"
              : "client";
        const eventsToEmit = ef.eventNames.length > 0 ? ef.eventNames : [ef.primaryEventName];

        if (ef.action === "emitWithAck") {
          const ackCalls = eventsToEmit.map(
            (ev) => `  await ${chainPrefix}.emitWithAck(${JSON.stringify(ev)}, payload)`,
          );
          const ackReturn =
            ackCalls.length === 1
              ? `  return ${ackCalls[0]!.trim()};`
              : `${ackCalls.slice(0, -1).map((c) => `${c};`).join("\n")}\n  return ${ackCalls[ackCalls.length - 1]!.trim()};`;
          return `export async function ${ef.fnName}(
  payload: ${ef.payloadType} = {} as ${ef.payloadType},
  options?: { room?: string; namespace?: string; url?: string },
): Promise<unknown> {
  const client = getClient(options?.namespace ?? ${ef.namespace ? JSON.stringify(ef.namespace) : "undefined"}, options?.url);
  if (!client.connected) client.connect();
  const room = options?.room ?? ${ef.defaultRoom ? JSON.stringify(ef.defaultRoom) : "undefined"};
  if (room) client.emit("join", room);
${ackReturn}
}`;
        }

        const emitLines = eventsToEmit
          .map((ev) => `  ${chainPrefix}.emit(${JSON.stringify(ev)}, payload);`)
          .join("\n");

        return `export async function ${ef.fnName}(
  payload: ${ef.payloadType} = {} as ${ef.payloadType},
  options?: { room?: string; namespace?: string; url?: string },
): Promise<{ emitted: true; event: string }> {
  const client = getClient(options?.namespace ?? ${ef.namespace ? JSON.stringify(ef.namespace) : "undefined"}, options?.url);
  if (!client.connected) client.connect();
  const room = options?.room ?? ${ef.defaultRoom ? JSON.stringify(ef.defaultRoom) : "undefined"};
  if (room) client.emit("join", room);
${emitLines}
  return { emitted: true, event: ${JSON.stringify(ef.primaryEventName)} };
}`;
      })
      .join("\n\n");

    files.push({
      filename: `${meta.clientFolder}/src/index.ts`,
      language: "typescript",
      content: `import { io, Socket } from "socket.io-client";
export * from "./types";
import type { ${importedPayloadTypes.join(", ") || "JsonValue"} } from "./types";

const DEFAULT_URL = ${urlResolverExpr};
const clients = new Map<string, Socket>();

export function getClient(namespace = "/", urlOverride?: string): Socket {
  const baseUrl = (urlOverride || DEFAULT_URL).replace(/\\/+$/, "");
  const ns = namespace && namespace !== "/" ? (namespace.startsWith("/") ? namespace : \`/\${namespace}\`) : "";
  const fullUrl = \`\${baseUrl}\${ns}\`;
  const existing = clients.get(fullUrl);
  if (existing) return existing;

  const socket = io(fullUrl, {
    path: ${JSON.stringify(clientInitCfg.path || meta.mountPath)},
    autoConnect: ${autoConnect},
    transports: ["websocket", "polling"],${authPairs.length > 0 ? `\n    auth: { ${authPairs.join(", ")} },` : ""}${queryPairs.length > 0 ? `\n    query: { ${queryPairs.join(", ")} },` : ""}
  });${clientLifecycleHandlers ? `\n${clientLifecycleHandlers}` : ""}
  clients.set(fullUrl, socket);
  return socket;
}

export function disconnectAllClients(): void {
  for (const socket of clients.values()) {
    socket.disconnect();
  }
  clients.clear();
}

export function subscribeEvent<T = unknown>(
  eventName: string,
  handler: (payload: T) => void,
  options?: { namespace?: string; room?: string; url?: string },
): () => void {
  const socket = getClient(options?.namespace, options?.url);
  if (!socket.connected) socket.connect();
  if (options?.room) socket.emit("join", options.room);
  socket.on(eventName, handler);
  return () => {
    socket.off(eventName, handler);
  };
}

export function subscribeManagerEvent(
  eventName: string,
  handler: (...args: unknown[]) => void,
  options?: { namespace?: string; url?: string },
): () => void {
  const socket = getClient(options?.namespace, options?.url);
  const manager = socket.io as unknown as {
    on: (ev: string, cb: (...args: unknown[]) => void) => void;
    off: (ev: string, cb: (...args: unknown[]) => void) => void;
  };
  manager.on(eventName, handler);
  return () => {
    manager.off(eventName, handler);
  };
}

${emitterBlocks}
`,
    });
  } else {
    const buildRawWsClient = (isNode: boolean) => {
      const importLine = isNode
        ? `import WebSocket from "ws";`
        : ``;
      const emitterBlocks = emitterFns
        .map((ef) => {
          if (
            ef.action === "io" ||
            ef.action === "manager" ||
            ef.action === "managerSocket" ||
            ef.action === "connect" ||
            ef.action === "open" ||
            ef.action === "managerOpen"
          ) {
            return `export async function ${ef.fnName}(
  options?: { url?: string },
): Promise<WebSocket> {
  return await ensureConnected(options?.url ?? ${ef.clientUrlOverride ? JSON.stringify(ef.clientUrlOverride) : "undefined"});
}`;
          }
          if (
            ef.action === "disconnect" ||
            ef.action === "close" ||
            ef.action === "disconnectSockets"
          ) {
            return `export async function ${ef.fnName}(): Promise<{ disconnected: true }> {
  disconnectAllClients();
  return { disconnected: true };
}`;
          }
          const eventsToEmit = ef.eventNames.length > 0 ? ef.eventNames : [ef.primaryEventName];
          const sendLines = eventsToEmit
            .map(
              (ev) =>
                `  ws.send(JSON.stringify({ event: ${JSON.stringify(ev)}, room, data: payload }));`,
            )
            .join("\n");
          return `export async function ${ef.fnName}(
  payload: ${ef.payloadType} = {} as ${ef.payloadType},
  options?: { room?: string; url?: string },
): Promise<{ emitted: true; event: string }> {
  const ws = await ensureConnected(options?.url);
  const room = options?.room ?? ${ef.defaultRoom ? JSON.stringify(ef.defaultRoom) : "undefined"};
${sendLines}
  return { emitted: true, event: ${JSON.stringify(ef.primaryEventName)} };
}`;
        })
        .join("\n\n");

      const ensureConnectedListenerBody = isNode
        ? `    const onOpen = () => {
      ws.off("error", onErr);
      resolve(ws);
    };
    const onErr = (err: unknown) => {
      ws.off("open", onOpen);
      reject(err);
    };
    ws.once("open", onOpen);
    ws.once("error", onErr);`
        : `    const onOpen = () => {
      ws.removeEventListener("error", onErr);
      resolve(ws);
    };
    const onErr = (err: Event) => {
      ws.removeEventListener("open", onOpen);
      reject(err);
    };
    ws.addEventListener("open", onOpen, { once: true });
    ws.addEventListener("error", onErr, { once: true });`;

      return `${importLine ? importLine + "\n" : ""}export * from "./types";
import type { ${importedPayloadTypes.join(", ") || "JsonValue"} } from "./types";

const DEFAULT_URL = ${urlResolverExpr};
let socketInstance: WebSocket | null = null;

export function getClient(urlOverride?: string): WebSocket {
  if (socketInstance && socketInstance.readyState !== WebSocket.CLOSED) {
    return socketInstance;
  }
  socketInstance = new WebSocket(urlOverride || DEFAULT_URL);
  return socketInstance;
}

function ensureConnected(urlOverride?: string): Promise<WebSocket> {
  const ws = getClient(urlOverride);
  if (ws.readyState === WebSocket.OPEN) return Promise.resolve(ws);
  return new Promise((resolve, reject) => {
${ensureConnectedListenerBody}
  });
}

export function disconnectAllClients(): void {
  if (socketInstance) {
    socketInstance.close();
    socketInstance = null;
  }
}

${emitterBlocks}
`;
    };

    files.push({
      filename: `${meta.clientFolder}/src/browser.ts`,
      language: "typescript",
      content: buildRawWsClient(false),
    });
    files.push({
      filename: `${meta.clientFolder}/src/node.ts`,
      language: "typescript",
      content: buildRawWsClient(true),
    });
    files.push({
      filename: `${meta.clientFolder}/src/index.ts`,
      language: "typescript",
      content: `export * from "./browser";\n`,
    });
  }

  return files;
}

/**
 * Compiles all `websocket` canvas nodes into separate workspace packages:
 * - `packages/<ws-slug>-server` (`@workspace/<ws-slug>-server`)
 * - `packages/<ws-slug>-client` (`@workspace/<ws-slug>-client`)
 */
export function compileWebSocketNodes(
  allNodes: BackendNode[],
): CompiledWebSocketResult {
  const wsNodes = allNodes.filter((n) => n.type === "websocket");
  if (wsNodes.length === 0) {
    return { files: [], packages: [], packageFolders: [] };
  }

  const usedSlugs = new Set<string>();
  const files: CompiledFile[] = [];
  const packages: WebSocketPackageMeta[] = [];
  const packageFolders: string[] = [];

  for (const wsNode of wsNodes) {
    const label = wsNode.data?.label || wsNode.id || "WebSocket";
    const baseSlug = toFolderName(label) || "websocket";
    let slug = baseSlug;
    let counter = 2;
    while (usedSlugs.has(slug)) {
      slug = `${baseSlug}-${counter++}`;
    }
    usedSlugs.add(slug);

    const engine = resolveWebSocketEngine(wsNode);
    const attachMode: "attach" | "standalone" =
      wsNode.data?.attachMode === "standalone" ? "standalone" : "attach";
    const mountPath =
      wsNode.data?.serverConfig?.path ||
      (engine === "socket.io" ? "/socket.io" : "/ws");
    const envPrefix = sanitizeEnvPrefix(label, "WS_SERVER");

    const meta: WebSocketPackageMeta = {
      nodeId: wsNode.id,
      label,
      slug,
      serverPackageName: `@workspace/${slug}-server`,
      clientPackageName: `@workspace/${slug}-client`,
      serverFolder: `packages/${slug}-server`,
      clientFolder: `packages/${slug}-client`,
      hostServiceNodeId: wsNode.data?.hostServiceNodeId,
      attachMode,
      engine,
      mountPath,
      defaultUrl: resolveDefaultWsUrl(wsNode, allNodes),
      envVarName: `${envPrefix}_URL`,
      publicEnvVarName: `NEXT_PUBLIC_${envPrefix}_URL`,
    };

    packages.push(meta);
    packageFolders.push(meta.serverFolder, meta.clientFolder);
    files.push(...generateServerPackageFiles(wsNode, meta));
    files.push(...generateClientPackageFiles(wsNode, meta));
  }

  return { files, packages, packageFolders };
}
