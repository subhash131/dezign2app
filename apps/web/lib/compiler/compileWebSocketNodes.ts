import { getWebSocketEmitterFunctionName, toPascalCase } from "@workspace/canvas";
import {
  BackendNode,
  CompiledFile,
  WebSocketEmitterItem,
  WebSocketListenerItem,
} from "@workspace/canvas/types";
import {
  generateLibFiles,
  REALTIME_TYPES_CODE,
  buildRealtimeTypesImport,
} from "./generators/configGenerator";
import { toFolderName } from "./utils";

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
    case "double":
      return "number";
    case "boolean":
    case "bool":
      return "boolean";
    case "object":
    case "json":
    case "jsonb":
      return "JsonObject";
    case "array":
      return "JsonArray";
    default:
      return "string";
  }
}

function formatTsPropKey(name: string): string {
  return /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(name) ? name : JSON.stringify(name);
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
      `${indent}${socketVar}.on("connect", () => {\n${indent}  console.log("[Socket.IO] Connected:", ${socketVar}.id);\n${indent}  dispatchWsDebugLog({ eventName: "connect", eventType: "Socket.IO", data: { connected: true, id: ${socketVar}.id } });\n${indent}});`,
    );
  }
  if (initConfig.events.includes("connect_error")) {
    blocks.push(
      `${indent}${socketVar}.on("connect_error", (error) => {\n${indent}  console.error("[Socket.IO] Connection failed:", error.message);\n${indent}  dispatchWsDebugLog({ eventName: "connect_error", eventType: "Socket.IO", data: null, error: error.message });\n${indent}});`,
    );
  }
  if (initConfig.events.includes("disconnect")) {
    blocks.push(
      `${indent}${socketVar}.on("disconnect", (reason) => {\n${indent}  console.warn("[Socket.IO] Disconnected:", reason);\n${indent}  dispatchWsDebugLog({ eventName: "disconnect", eventType: "Socket.IO", data: { reason } });\n${indent}});`,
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
        `${indent}${socketVar}.${l.mode}((event: string, ...args: unknown[]) => {\n${indent}  console.debug(\`[Socket.IO] \${event}\`, ...args);\n${indent}  dispatchWsDebugLog({ eventName: event, eventType: "Socket.IO", data: args.length <= 1 ? args[0] : args });\n${indent}});`,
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
        `${indent}${socketVar}.${l.mode}("connect_error", (error) => {\n${indent}  console.error("[Socket.IO] Connection failed:", error.message);\n${indent}  dispatchWsDebugLog({ eventName: "connect_error", eventType: "Socket.IO", data: null, error: error.message });\n${indent}});`,
      );
    } else if (l.event === "connect") {
      blocks.push(
        `${indent}${socketVar}.${l.mode}("connect", () => {\n${indent}  console.log("[Socket.IO] Connected:", ${socketVar}.id);\n${indent}  dispatchWsDebugLog({ eventName: "connect", eventType: "Socket.IO", data: { connected: true, id: ${socketVar}.id } });\n${indent}});`,
      );
    } else {
      blocks.push(
        `${indent}${socketVar}.${l.mode}(${JSON.stringify(l.event)}, (payload: unknown) => {\n${indent}  ${l.handlerName ? `// Handler: ${l.handlerName}\n${indent}  ` : ""}console.debug(${JSON.stringify(`[Socket.IO] Event "${l.event}":`)}, payload);\n${indent}  dispatchWsDebugLog({ eventName: ${JSON.stringify(l.event)}, eventType: "Socket.IO", data: payload });\n${indent}});`,
      );
    }
  }

  for (const mev of initConfig.managerEvents) {
    if (mev === "error" || mev === "reconnect_error") {
      blocks.push(
        `${indent}${socketVar}.io.on(${JSON.stringify(mev)}, (error) => {\n${indent}  console.error(${JSON.stringify(`[Socket.IO Manager] ${mev}:`)}, error.message);\n${indent}  dispatchWsDebugLog({ eventName: ${JSON.stringify(mev)}, eventType: "Socket.IO", data: null, error: error.message });\n${indent}});`,
      );
    } else if (mev === "reconnect" || mev === "reconnect_attempt") {
      blocks.push(
        `${indent}${socketVar}.io.on(${JSON.stringify(mev)}, (attempt) => {\n${indent}  console.info(${JSON.stringify(`[Socket.IO Manager] ${mev}:`)}, attempt);\n${indent}  dispatchWsDebugLog({ eventName: ${JSON.stringify(mev)}, eventType: "Socket.IO", data: { attempt } });\n${indent}});`,
      );
    } else if (mev === "close") {
      blocks.push(
        `${indent}${socketVar}.io.on("close", (reason) => {\n${indent}  console.info("[Socket.IO Manager] close:", reason);\n${indent}  dispatchWsDebugLog({ eventName: "close", eventType: "Socket.IO", data: { reason } });\n${indent}});`,
      );
    } else if (mev === "packet") {
      blocks.push(
        `${indent}${socketVar}.io.on("packet", (packet) => {\n${indent}  console.debug("[Socket.IO Manager] packet:", packet);\n${indent}  dispatchWsDebugLog({ eventName: "packet", eventType: "Socket.IO", data: packet });\n${indent}});`,
      );
    } else {
      blocks.push(
        `${indent}${socketVar}.io.on(${JSON.stringify(mev)}, () => {\n${indent}  console.info(${JSON.stringify(`[Socket.IO Manager] ${mev}`)});\n${indent}  dispatchWsDebugLog({ eventName: ${JSON.stringify(mev)}, eventType: "Socket.IO", data: { event: ${JSON.stringify(mev)} } });\n${indent}});`,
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
        `${indent}${socketVar}.io.${ml.mode}(${JSON.stringify(ml.event)}, (...args: unknown[]) => {\n${indent}  ${ml.handlerName ? `// Handler: ${ml.handlerName}\n${indent}  ` : ""}console.debug(${JSON.stringify(`[Socket.IO Manager] Event "${ml.event}":`)}, ...args);\n${indent}  dispatchWsDebugLog({ eventName: ${JSON.stringify(ml.event)}, eventType: "Socket.IO", data: args.length <= 1 ? args[0] : args });\n${indent}});`,
      );
    }
  }

  return blocks.join("\n");
}

export type RawWsBuiltInEvent =
  | "open"
  | "message"
  | "close"
  | "error"
  | "ping"
  | "pong"
  | "upgrade"
  | "unexpected-response";

export interface ResolvedRawWsClientInitConfig {
  builtInEvents: RawWsBuiltInEvent[];
  jsonListeners: Array<{
    event: string;
    mode: "on" | "once";
  }>;
  removals: Array<{
    event?: string;
    mode: "off" | "removeAllListeners";
  }>;
}

const RAW_WS_BUILT_IN_CLIENT_EVENTS = new Set<RawWsBuiltInEvent>([
  "open",
  "message",
  "close",
  "error",
  "ping",
  "pong",
  "upgrade",
  "unexpected-response",
]);

const RAW_WS_BROWSER_EVENTS = new Set<RawWsBuiltInEvent>([
  "open",
  "message",
  "close",
  "error",
]);

/**
 * Collects `clientListeners` on a raw `ws` WebSocket node into built-in transport events,
 * JSON message event listeners (`ws.on(event)` / `ws.once(event)`), and listener removals.
 */
export function resolveRawWsClientInitConfig(
  wsNode: BackendNode,
): ResolvedRawWsClientInitConfig {
  const builtInSet = new Set<RawWsBuiltInEvent>();
  const jsonListeners: ResolvedRawWsClientInitConfig["jsonListeners"] = [];
  const jsonKeys = new Set<string>();
  const removals: ResolvedRawWsClientInitConfig["removals"] = [];
  const removalKeys = new Set<string>();

  for (const cl of wsNode.data?.clientListeners || []) {
    const mode = cl.listenerMode || "on";
    const ev = (cl.eventName || cl.name || "").trim();

    if (RAW_WS_BUILT_IN_CLIENT_EVENTS.has(mode as RawWsBuiltInEvent)) {
      builtInSet.add(mode as RawWsBuiltInEvent);
      continue;
    }

    if (mode === "off" || mode === "removeAllListeners") {
      const key = `${mode}:${ev}`;
      if (!removalKeys.has(key) && (ev || mode === "removeAllListeners")) {
        removalKeys.add(key);
        removals.push({ event: ev || undefined, mode });
      }
      continue;
    }

    if (mode === "on" || mode === "once") {
      if (!ev) continue;
      const key = `${mode}:${ev}`;
      if (!jsonKeys.has(key)) {
        jsonKeys.add(key);
        jsonListeners.push({ event: ev, mode });
      }
    }
  }

  return {
    builtInEvents: Array.from(builtInSet),
    jsonListeners,
    removals,
  };
}

/**
 * Emits raw `ws` lifecycle and JSON message event listener statements for a WebSocket instance.
 * Uses Node EventEmitter `.on()` when `isNode` is true, and DOM `addEventListener()` when false.
 */
export function renderRawWsClientEventHandlers(
  wsVar: string,
  initConfig: ResolvedRawWsClientInitConfig,
  options: {
    isNode: boolean;
    includeDebugLog: boolean;
    indent?: string;
  },
): string {
  const { isNode, includeDebugLog, indent = "  " } = options;
  const blocks: string[] = [];

  const debugLogLine = (eventNameExpr: string, dataExpr: string, errorExpr?: string) =>
    includeDebugLog
      ? `\n${indent}  dispatchWsDebugLog({ eventName: ${eventNameExpr}, eventType: "WebSocket", data: ${dataExpr}${errorExpr ? `, error: ${errorExpr}` : ""} });`
      : "";

  for (const ev of initConfig.builtInEvents) {
    if (!isNode && !RAW_WS_BROWSER_EVENTS.has(ev)) continue;

    if (isNode) {
      if (ev === "error") {
        blocks.push(
          `${indent}${wsVar}.on("error", (error: Error) => {\n${indent}  console.error("[WebSocket] Error:", error.message);${debugLogLine('"error"', "null", "error.message")}\n${indent}});`,
        );
      } else if (ev === "close") {
        blocks.push(
          `${indent}${wsVar}.on("close", (code: number, reason: Buffer) => {\n${indent}  console.warn("[WebSocket] Closed:", code, reason.toString());${debugLogLine('"close"', "{ code, reason: reason.toString() }")}\n${indent}});`,
        );
      } else if (ev === "message") {
        blocks.push(
          `${indent}${wsVar}.on("message", (data: WebSocket.RawData) => {\n${indent}  const raw = data.toString();\n${indent}  console.debug("[WebSocket] Message:", raw);${debugLogLine('"message"', "raw")}\n${indent}});`,
        );
      } else {
        blocks.push(
          `${indent}${wsVar}.on(${JSON.stringify(ev)}, () => {\n${indent}  console.log(${JSON.stringify(`[WebSocket] ${ev}`)});${debugLogLine(JSON.stringify(ev), `{ event: ${JSON.stringify(ev)} }`)}\n${indent}});`,
        );
      }
    } else {
      if (ev === "error") {
        blocks.push(
          `${indent}${wsVar}.addEventListener("error", (event: Event) => {\n${indent}  console.error("[WebSocket] Error:", event);${debugLogLine('"error"', "null", '"WebSocket error"')}\n${indent}});`,
        );
      } else if (ev === "close") {
        blocks.push(
          `${indent}${wsVar}.addEventListener("close", (event: CloseEvent) => {\n${indent}  console.warn("[WebSocket] Closed:", event.code, event.reason);${debugLogLine('"close"', "{ code: event.code, reason: event.reason }")}\n${indent}});`,
        );
      } else if (ev === "message") {
        blocks.push(
          `${indent}${wsVar}.addEventListener("message", (event: MessageEvent) => {\n${indent}  console.debug("[WebSocket] Message:", event.data);${debugLogLine('"message"', "event.data")}\n${indent}});`,
        );
      } else {
        blocks.push(
          `${indent}${wsVar}.addEventListener("open", () => {\n${indent}  console.log("[WebSocket] Connected");${debugLogLine('"open"', "{ connected: true }")}\n${indent}});`,
        );
      }
    }
  }

  if (initConfig.jsonListeners.length > 0) {
    const hasOnce = initConfig.jsonListeners.some((l) => l.mode === "once");
    const firedSetVar = `${wsVar}OnceFired`;
    if (hasOnce) {
      blocks.push(`${indent}const ${firedSetVar} = new Set<string>();`);
    }

    const cases = initConfig.jsonListeners
      .map((l) => {
        const onceGuard =
          l.mode === "once"
            ? `\n${indent}        if (${firedSetVar}.has(${JSON.stringify(l.event)})) break;\n${indent}        ${firedSetVar}.add(${JSON.stringify(l.event)});`
            : "";
        const debugLine = includeDebugLog
          ? `\n${indent}        dispatchWsDebugLog({ eventName: ${JSON.stringify(l.event)}, eventType: "WebSocket", data: payload });`
          : "";
        return `${indent}      case ${JSON.stringify(l.event)}: {${onceGuard}\n${indent}        const payload = msg.data !== undefined ? msg.data : msg;\n${indent}        console.debug(${JSON.stringify(`[WebSocket] Event "${l.event}":`)}, payload);${debugLine}\n${indent}        break;\n${indent}      }`;
      })
      .join("\n");

    const messageArg = isNode ? "(rawData: WebSocket.RawData)" : "(event: MessageEvent)";
    const rawStrExpr = isNode ? "rawData.toString()" : "String(event.data)";
    const body = `${indent}  try {\n${indent}    const msg = JSON.parse(${rawStrExpr}) as { event?: string; type?: string; data?: unknown };\n${indent}    const eventName = msg.event || msg.type;\n${indent}    switch (eventName) {\n${cases}\n${indent}      default:\n${indent}        break;\n${indent}    }\n${indent}  } catch {\n${indent}    // Ignore non-JSON frames\n${indent}  }`;

    if (isNode) {
      blocks.push(`${indent}${wsVar}.on("message", ${messageArg} => {\n${body}\n${indent}});`);
    } else {
      blocks.push(`${indent}${wsVar}.addEventListener("message", ${messageArg} => {\n${body}\n${indent}});`);
    }
  }

  if (isNode) {
    for (const r of initConfig.removals) {
      if (r.mode === "removeAllListeners") {
        blocks.push(
          r.event
            ? `${indent}${wsVar}.removeAllListeners(${JSON.stringify(r.event)});`
            : `${indent}${wsVar}.removeAllListeners();`,
        );
      } else if (r.event && RAW_WS_BUILT_IN_CLIENT_EVENTS.has(r.event as RawWsBuiltInEvent)) {
        blocks.push(`${indent}${wsVar}.removeAllListeners(${JSON.stringify(r.event)});`);
      }
    }
  }

  return blocks.join("\n");
}

function extractEnvVarNameFromOverride(raw?: string): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  const procMatch = trimmed.match(/^process\.env\.([A-Z][A-Z0-9_]*)$/);
  if (procMatch?.[1]) return procMatch[1];
  const tmplMatch = trimmed.match(/^\$\{([A-Z][A-Z0-9_]*)\}$/);
  if (tmplMatch?.[1]) return tmplMatch[1];
  const bareMatch = trimmed.match(/^([A-Z][A-Z0-9_]+)$/);
  if (bareMatch?.[1]) return bareMatch[1];
  return null;
}

function resolveDefaultWsUrl(wsNode: BackendNode, allNodes: BackendNode[]): string {
  const initCfg = resolveSocketIoClientInitConfig(wsNode);
  if (initCfg.urlOverride && !extractEnvVarNameFromOverride(initCfg.urlOverride)) {
    return initCfg.urlOverride;
  }
  const isStandalone = wsNode.data?.attachMode === "standalone";
  let hostService: BackendNode | undefined;
  if (!isStandalone) {
    if (wsNode.data?.hostServiceNodeId) {
      hostService = allNodes.find(
        (n) => n.id === wsNode.data?.hostServiceNodeId && n.type === "service",
      );
    } else {
      const services = allNodes.filter((n) => n.type === "service");
      if (services.length === 1) hostService = services[0];
    }
  }
  const hostPort = String(
    hostService?.data?.port ??
      hostService?.data?.server?.port ??
      hostService?.data?.serverConfig?.port ??
      "",
  ).trim();
  const port = isStandalone
    ? String(wsNode.data?.port ?? "").trim() || "3001"
    : hostPort || "8080";
  const engine = wsNode.data?.engine === "socket.io" ? "socket.io" : "ws";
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
    return `export type ${name} = JsonObject;`;
  }
  const lines = fields.map((f) => {
    const opt = f.required === false ? "?" : "";
    return `  ${formatTsPropKey(f.name)}${opt}: ${mapFieldTypeToTs(f.type)};`;
  });
  return `export type ${name} = {\n${lines.join("\n")}\n};`;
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
    content: realtimeTypesFile?.content || REALTIME_TYPES_CODE,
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

  for (const em of serverEmitters) {
    const eventName = (em.name || "message").trim();
    const baseFn = getWebSocketEmitterFunctionName(eventName, "server");
    let fnName = baseFn;
    let idx = 2;
    while (usedFnNames.has(fnName)) {
      fnName = `${baseFn}${idx++}`;
    }
    usedFnNames.add(fnName);

    const payloadTypeName = `${toPascalCase(fnName)}Payload`;
    const fields = em.payloadSchema?.fields || [];
    const iface = generatePayloadInterface(payloadTypeName, fields);
    const configuredRoomsRaw = (
      em.rooms && em.rooms.length > 0 ? em.rooms : em.socketIo?.rooms || []
    )
      .map((r) => r.trim())
      .filter((r) => r.length > 0);
    const ns =
      em.namespace || wsNode.data?.serverConfig?.namespaces?.[0] || "/";

    let usesPayloadRecord = false;
    const roomItemExprs = configuredRoomsRaw.map((r) => {
      if (r === "input") {
        return `...(Array.isArray(payload) ? payload.map(String) : payload != null ? [String(payload)] : [])`;
      }
      const inputMatch = /^input\.([a-zA-Z_$][a-zA-Z0-9_$]*)$/.exec(r);
      if (inputMatch?.[1]) {
        usesPayloadRecord = true;
        const key = JSON.stringify(inputMatch[1]);
        return `...((v => Array.isArray(v) ? v.map(String) : v != null && String(v) !== "" ? [String(v)] : [])(payloadRecord[${key}]))`;
      }
      if (/\$\{input\.([a-zA-Z_$][a-zA-Z0-9_$]*)\}/.test(r)) {
        usesPayloadRecord = true;
        const tpl = r
          .replace(/\\/g, "\\\\")
          .replace(/`/g, "\\`")
          .replace(/\$\{input\.([a-zA-Z_$][a-zA-Z0-9_$]*)\}/g, (_m, f) => `\${payloadRecord[${JSON.stringify(f)}] ?? ""}`);
        return `\`${tpl}\``;
      }
      return JSON.stringify(r);
    });

    const payloadRecordLine = usesPayloadRecord
      ? `  const payloadRecord: Record<string, JsonValue | undefined> = payload;\n`
      : "";
    const configuredRoomsLine =
      roomItemExprs.length > 0
        ? `  const configuredRooms: string[] = [${roomItemExprs.join(", ")}].filter((r) => r.length > 0);`
        : `  const configuredRooms: string[] = [];`;
    const optionRoomsLine = `  const optionRooms: string[] = Array.isArray(options?.room) ? options.room.map(String).filter((r) => r.length > 0) : options?.room ? [String(options.room)] : [];`;
    const targetRoomsLine = `  const targetRooms = optionRooms.length > 0 ? optionRooms : configuredRooms;`;

    const broadcastCall = isSocketIo
      ? `${payloadRecordLine}${configuredRoomsLine}\n${optionRoomsLine}\n${targetRoomsLine}\n  wsBroadcast(${JSON.stringify(eventName)}, payload, targetRooms[0], { namespace: options?.namespace ?? ${JSON.stringify(ns)}, ...(targetRooms.length > 0 ? { rooms: targetRooms } : {}) });`
      : `${payloadRecordLine}${configuredRoomsLine}\n${optionRoomsLine}\n${targetRoomsLine}\n  wsBroadcast(${JSON.stringify(eventName)}, payload, targetRooms[0]);`;

    const allOptional =
      fields.length === 0 || fields.every((f) => f.required === false);
    const payloadParam = allOptional
      ? `payload: ${payloadTypeName} = {}`
      : `payload: ${payloadTypeName}`;

    emitterBlocks.push(`${iface}

export async function ${fnName}(
  ${payloadParam},
  options?: { room?: string | string[]; namespace?: string },
): Promise<{ emitted: true; event: string }> {
${broadcastCall}
  return { emitted: true, event: ${JSON.stringify(eventName)} };
}`);
  }

  const emittersBody = emitterBlocks.join("\n\n");
  const realtimeTypesImport = buildRealtimeTypesImport(emittersBody);
  const realtimeTypesImportLine = realtimeTypesImport
    ? `${realtimeTypesImport}\n`
    : "";

  files.push({
    filename: `${meta.serverFolder}/src/emitters.ts`,
    language: "typescript",
    content: `import { wsBroadcast } from "./websocket";
${realtimeTypesImportLine}
${emittersBody}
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

  const typeDecls: string[] = [REALTIME_TYPES_CODE.trim()];

  const seenTypeNames = new Set<string>();
  const registerType = (name: string, fields?: Array<{ name: string; type?: string; required?: boolean }>) => {
    if (seenTypeNames.has(name)) return;
    seenTypeNames.add(name);
    typeDecls.push(generatePayloadInterface(name, fields));
  };

  const emitterFns: Array<{
    fnName: string;
    eventName: string;
    payloadType: string;
    allOptional: boolean;
    action?: string;
    clientUrlOverride?: string;
    namespace?: string;
    defaultRoom?: string;
  }> = [];
  const seenFnNames = new Set<string>();

  for (const em of clientEmitters) {
    const eventName = (em.name || "message").trim();
    let fnName = getWebSocketEmitterFunctionName(eventName, "client");
    let idx = 2;
    while (seenFnNames.has(fnName)) fnName = `${fnName}${idx++}`;
    seenFnNames.add(fnName);
    const payloadType = `${toPascalCase(fnName)}Payload`;
    const emFields = em.payloadSchema?.fields || [];
    registerType(payloadType, emFields);
    emitterFns.push({
      fnName,
      eventName,
      payloadType,
      allOptional: emFields.length === 0 || emFields.every((f) => f.required === false),
      action: em.action || em.socketIo?.action,
      clientUrlOverride: em.socketIo?.client?.urlOverride?.trim() || undefined,
      namespace: em.namespace,
      defaultRoom: em.rooms?.[0],
    });
  }

  for (const em of serverEmitters) {
    const eventName = (em.name || "message").trim();
    let fnName = getWebSocketEmitterFunctionName(eventName, "server");
    let idx = 2;
    while (seenFnNames.has(fnName)) fnName = `${fnName}${idx++}`;
    seenFnNames.add(fnName);
    const payloadType = `${toPascalCase(fnName)}Payload`;
    const emFields = em.payloadSchema?.fields || [];
    registerType(payloadType, emFields);
    emitterFns.push({
      fnName,
      eventName,
      payloadType,
      allOptional: emFields.length === 0 || emFields.every((f) => f.required === false),
      action: em.action || em.socketIo?.action,
      clientUrlOverride: em.socketIo?.client?.urlOverride?.trim() || undefined,
      namespace: em.namespace,
      defaultRoom: em.rooms?.[0],
    });
  }

  for (const ls of [...clientListeners, ...serverListeners]) {
    const eventName = (ls.eventName || ls.name || "message").trim();
    const payloadType = `${toPascalCase(eventName)}EventPayload`;
    registerType(payloadType, ls.payloadSchema?.fields);
  }

  files.push({
    filename: `${meta.clientFolder}/src/types.ts`,
    language: "typescript",
    content: typeDecls.join("\n\n") + "\n",
  });

  const overrideEnvVar = extractEnvVarNameFromOverride(clientInitCfg.urlOverride);
  const urlResolverExpr = overrideEnvVar && overrideEnvVar !== meta.publicEnvVarName && overrideEnvVar !== meta.envVarName
    ? `process.env.${overrideEnvVar} || process.env.${meta.publicEnvVarName} || process.env.${meta.envVarName} || ${JSON.stringify(meta.defaultUrl)}`
    : `process.env.${meta.publicEnvVarName} || process.env.${meta.envVarName} || ${JSON.stringify(meta.defaultUrl)}`;

  if (isSocketIo) {
    const emitterBlocks = emitterFns
      .map((ef) =>
        ef.action === "io" || ef.action === "manager" || ef.action === "managerSocket"
          ? `export async function ${ef.fnName}(
  options?: {
    namespace?: string;
    url?: string;
    onConnect?: (socket: Socket) => void;
    onError?: (error: Error) => void;
  },
): Promise<Socket> {
  const client = getClient(
    options?.namespace ?? ${ef.namespace ? JSON.stringify(ef.namespace) : "undefined"},
    options?.url ?? ${(() => {
      const envName = extractEnvVarNameFromOverride(ef.clientUrlOverride);
      if (envName) return `process.env.${envName}`;
      return ef.clientUrlOverride ? JSON.stringify(ef.clientUrlOverride) : "undefined";
    })()},
  );
  if (options?.onConnect) {
    if (client.connected) options.onConnect(client);
    else client.once("connect", () => options.onConnect!(client));
  }
  if (options?.onError) {
    client.on("connect_error", options.onError);
  }
  dispatchWsDebugLog({ eventName: ${JSON.stringify(ef.action)}, eventType: "Socket.IO", url: options?.url || DEFAULT_URL, data: { connected: client.connected } });
  return client;
}`
          : ef.action === "connect" || ef.action === "open" || ef.action === "managerOpen"
            ? `export async function ${ef.fnName}(
  options?: { namespace?: string; url?: string },
): Promise<Socket> {
  const client = getClient(
    options?.namespace ?? ${ef.namespace ? JSON.stringify(ef.namespace) : "undefined"},
    options?.url ?? ${(() => {
      const envName = extractEnvVarNameFromOverride(ef.clientUrlOverride);
      if (envName) return `process.env.${envName}`;
      return ef.clientUrlOverride ? JSON.stringify(ef.clientUrlOverride) : "undefined";
    })()},
  );
  if (!client.connected) client.connect();
  dispatchWsDebugLog({ eventName: ${JSON.stringify(ef.action)}, eventType: "Socket.IO", url: options?.url || DEFAULT_URL, data: { connected: client.connected } });
  return client;
}`
          : `export async function ${ef.fnName}(
  payload: ${ef.payloadType}${ef.allOptional ? " = {}" : ""},
  options?: { room?: string; namespace?: string; url?: string },
): Promise<{ emitted: true; event: string }> {
  const client = getClient(options?.namespace ?? ${ef.namespace ? JSON.stringify(ef.namespace) : "undefined"}, options?.url);
  if (!client.connected) client.connect();
  const room = options?.room ?? ${ef.defaultRoom ? JSON.stringify(ef.defaultRoom) : "undefined"};
  if (room) client.emit("join", room);
  client.emit(${JSON.stringify(ef.eventName)}, payload);
  dispatchWsDebugLog({ eventName: ${JSON.stringify(ef.eventName)}, eventType: "Socket.IO", url: options?.url || DEFAULT_URL, payload, data: payload });
  return { emitted: true, event: ${JSON.stringify(ef.eventName)} };
}`,
      )
      .join("\n\n");

    files.push({
      filename: `${meta.clientFolder}/src/index.ts`,
      language: "typescript",
      content: `import { io, Socket } from "socket.io-client";
export * from "./types";
import type { ${emitterFns.map((e) => e.payloadType).join(", ") || "JsonValue"} } from "./types";

const DEFAULT_URL = ${urlResolverExpr};
const clients = new Map<string, Socket>();

function dispatchWsDebugLog(entry: {
  eventName: string;
  eventType: string;
  url?: string;
  payload?: unknown;
  data: unknown;
  error?: string;
}): void {
  if (typeof window === "undefined") return;
  const enabled =
    process.env.NEXT_PUBLIC_ENABLE_DEBUG_LOGS?.trim().toLowerCase() === "true" ||
    process.env.NEXT_PUBLIC_ENABLE_DEBUG_UI?.trim().toLowerCase() === "true";
  if (!enabled) return;
  window.dispatchEvent(
    new CustomEvent("dezign:layout-log", {
      detail: {
        id: Math.random().toString(36).substring(2, 9),
        timestamp: new Date().toLocaleTimeString(),
        method: "WS",
        ...entry,
      },
    }),
  );
}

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
  const wrappedHandler = (payload: T) => {
    dispatchWsDebugLog({ eventName, eventType: "Socket.IO", url: options?.url || DEFAULT_URL, data: payload });
    handler(payload);
  };
  socket.on(eventName, wrappedHandler);
  return () => {
    socket.off(eventName, wrappedHandler);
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
  const wrappedHandler = (...args: unknown[]) => {
    dispatchWsDebugLog({ eventName, eventType: "Socket.IO", url: options?.url || DEFAULT_URL, data: args.length <= 1 ? args[0] : args });
    handler(...args);
  };
  manager.on(eventName, wrappedHandler);
  return () => {
    manager.off(eventName, wrappedHandler);
  };
}

${emitterBlocks}
`,
    });
  } else {
    const rawWsInitCfg = resolveRawWsClientInitConfig(wsNode);
    const buildRawWsClient = (isNode: boolean) => {
      const importLine = isNode
        ? `import WebSocket from "ws";`
        : ``;
      const rawWsHandlers = renderRawWsClientEventHandlers("ws", rawWsInitCfg, {
        isNode,
        includeDebugLog: !isNode,
        indent: "  ",
      });
      const subscribeEventBlock = isNode
        ? `export function subscribeEvent<T = unknown>(
  eventName: string,
  handler: (payload: T) => void,
  options?: { url?: string },
): () => void {
  const ws = getClient(options?.url);
  const onMessage = (rawData: WebSocket.RawData) => {
    try {
      const msg = JSON.parse(rawData.toString()) as { event?: string; type?: string; data?: unknown };
      if ((msg.event || msg.type) === eventName) {
        handler((msg.data !== undefined ? msg.data : msg) as T);
      }
    } catch {
      // Ignore non-JSON frames
    }
  };
  ws.on("message", onMessage);
  return () => {
    ws.off("message", onMessage);
  };
}`
        : `export function subscribeEvent<T = unknown>(
  eventName: string,
  handler: (payload: T) => void,
  options?: { url?: string },
): () => void {
  const ws = getClient(options?.url);
  const onMessage = (event: MessageEvent) => {
    try {
      const msg = JSON.parse(String(event.data)) as { event?: string; type?: string; data?: unknown };
      if ((msg.event || msg.type) === eventName) {
        const payload = (msg.data !== undefined ? msg.data : msg) as T;
        dispatchWsDebugLog({ eventName, eventType: "WebSocket", url: options?.url || DEFAULT_URL, data: payload });
        handler(payload);
      }
    } catch {
      // Ignore non-JSON frames
    }
  };
  ws.addEventListener("message", onMessage);
  return () => {
    ws.removeEventListener("message", onMessage);
  };
}`;
      const emitterBlocks = emitterFns
        .map(
          (ef) => `export async function ${ef.fnName}(
  payload: ${ef.payloadType}${ef.allOptional ? " = {}" : ""},
  options?: { room?: string; url?: string },
): Promise<{ emitted: true; event: string }> {
  const ws = await ensureConnected(options?.url);
  const room = options?.room ?? ${ef.defaultRoom ? JSON.stringify(ef.defaultRoom) : "undefined"};
  ws.send(JSON.stringify({ event: ${JSON.stringify(ef.eventName)}, room, data: payload }));${!isNode ? `\n  dispatchWsDebugLog({ eventName: ${JSON.stringify(ef.eventName)}, eventType: "WebSocket", url: options?.url || DEFAULT_URL, payload, data: payload });` : ""}
  return { emitted: true, event: ${JSON.stringify(ef.eventName)} };
}`,
        )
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
import type { ${emitterFns.map((e) => e.payloadType).join(", ") || "JsonValue"} } from "./types";

const DEFAULT_URL = ${urlResolverExpr};
let socketInstance: WebSocket | null = null;${!isNode ? `

function dispatchWsDebugLog(entry: {
  eventName: string;
  eventType: string;
  url?: string;
  payload?: unknown;
  data: unknown;
  error?: string;
}): void {
  if (typeof window === "undefined") return;
  const enabled =
    process.env.NEXT_PUBLIC_ENABLE_DEBUG_LOGS?.trim().toLowerCase() === "true" ||
    process.env.NEXT_PUBLIC_ENABLE_DEBUG_UI?.trim().toLowerCase() === "true";
  if (!enabled) return;
  window.dispatchEvent(
    new CustomEvent("dezign:layout-log", {
      detail: {
        id: Math.random().toString(36).substring(2, 9),
        timestamp: new Date().toLocaleTimeString(),
        method: "WS",
        ...entry,
      },
    }),
  );
}` : ""}

export function getClient(urlOverride?: string): WebSocket {
  if (socketInstance && socketInstance.readyState !== WebSocket.CLOSED) {
    return socketInstance;
  }
  const ws = new WebSocket(urlOverride || DEFAULT_URL);${rawWsHandlers ? `\n${rawWsHandlers}` : ""}
  socketInstance = ws;
  return ws;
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

${subscribeEventBlock}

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

    const engine: "socket.io" | "ws" =
      wsNode.data?.engine === "socket.io" ? "socket.io" : "ws";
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
