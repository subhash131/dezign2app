import { getWebSocketEmitterFunctionName } from "@workspace/canvas";
import {
  BackendNode,
  CompiledFile,
  FrontendActionStepDraft,
  PageSection,
  RealtimeConnection,
  UIEventItem,
  WebSocketEmitterItem,
} from "@workspace/canvas/types";
import {
  renderSocketIoClientEventHandlers,
  resolveSocketIoClientInitConfig,
  type WebSocketPackageMeta,
} from "../../../compileWebSocketNodes";
import {
  resolveEmitterAction,
  resolveEmitterEventNames,
  resolveWebSocketEngine,
  WS_LIFECYCLE_ONLY_ACTIONS,
} from "../../../webSocketResolution";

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
    : "Emitter";
}

function sanitizeEnvPrefix(raw: string, fallback = "NEXT_PUBLIC_WS"): string {
  const clean = raw
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toUpperCase();
  return clean ? `NEXT_PUBLIC_${clean}` : fallback;
}

function collectWebPageWsEmitSteps(
  steps: FrontendActionStepDraft[] | undefined,
  acc: FrontendActionStepDraft[] = [],
): FrontendActionStepDraft[] {
  if (!steps || !Array.isArray(steps)) return acc;
  for (const s of steps) {
    if (!s) continue;
    if (s.type === "websocket_emit") {
      acc.push(s);
    }
    if (s.thenSteps) collectWebPageWsEmitSteps(s.thenSteps, acc);
    if (s.elseSteps) collectWebPageWsEmitSteps(s.elseSteps, acc);
    if (s.onSuccessSteps) collectWebPageWsEmitSteps(s.onSuccessSteps, acc);
    if (s.onErrorSteps) collectWebPageWsEmitSteps(s.onErrorSteps, acc);
  }
  return acc;
}

function resolveDefaultWsUrl(
  wsNode: BackendNode,
  allNodes: BackendNode[],
): string {
  const clientInit = resolveSocketIoClientInitConfig(wsNode);
  if (clientInit.urlOverride) return clientInit.urlOverride;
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

export function hasWebPageWsEmitterUsage(allNodes: BackendNode[]): boolean {
  const hasWsClientEmitters = allNodes.some(
    (n) =>
      n.type === "websocket" &&
      Array.isArray(n.data?.clientEmitters) &&
      n.data.clientEmitters.length > 0,
  );
  if (hasWsClientEmitters) return true;

  for (const n of allNodes) {
    if (n.type !== "webPage") continue;
    const sections: PageSection[] = n.data?.sections || [];
    const events: UIEventItem[] = n.data?.events || [];
    const realtime: RealtimeConnection[] = n.data?.realtimeConnections || [];
    const unmountCleanupSteps: FrontendActionStepDraft[] =
      n.data?.unmountCleanup?.actionSteps || [];

    const allSteps: FrontendActionStepDraft[] = [
      ...collectWebPageWsEmitSteps(unmountCleanupSteps),
    ];
    sections.forEach((sec) =>
      (sec.actions || []).forEach((a) =>
        collectWebPageWsEmitSteps(a.actionSteps, allSteps),
      ),
    );
    events.forEach((ev) => collectWebPageWsEmitSteps(ev.actionSteps, allSteps));
    realtime.forEach((c) => collectWebPageWsEmitSteps(c.actionSteps, allSteps));

    if (allSteps.length > 0) return true;
  }
  return false;
}

/**
 * Generates `lib/ws-emitters.ts` for Next.js WebClients, exposing typed async
 * client emitter helpers backed by singleton `socket.io-client` or browser `WebSocket` connections.
 */
export function generateWebAppWsEmittersFile(
  allNodes: BackendNode[],
  webSocketPackages: WebSocketPackageMeta[] = [],
): CompiledFile | null {
  if (!hasWebPageWsEmitterUsage(allNodes)) return null;

  const wsNodes = allNodes.filter((n) => n.type === "websocket");
  if (wsNodes.length === 0) return null;

  const collectedSteps: FrontendActionStepDraft[] = [];
  for (const n of allNodes) {
    if (n.type !== "webPage") continue;
    collectWebPageWsEmitSteps(n.data?.unmountCleanup?.actionSteps, collectedSteps);
    (n.data?.sections || []).forEach((sec) =>
      (sec.actions || []).forEach((a) =>
        collectWebPageWsEmitSteps(a.actionSteps, collectedSteps),
      ),
    );
    (n.data?.events || []).forEach((ev) =>
      collectWebPageWsEmitSteps(ev.actionSteps, collectedSteps),
    );
    (n.data?.realtimeConnections || []).forEach((c) =>
      collectWebPageWsEmitSteps(c.actionSteps, collectedSteps),
    );
  }

  if (webSocketPackages.length > 0) {
    const pkgByNodeId = new Map(webSocketPackages.map((p) => [p.nodeId, p]));
    const reExportsByPkg = new Map<string, Set<string>>();
    let allMapped = true;

    for (const wsNode of wsNodes) {
      const pkg = pkgByNodeId.get(wsNode.id);
      if (!pkg) {
        allMapped = false;
        break;
      }
      const emitters = wsNode.data?.clientEmitters || [];
      if (emitters.length > 0) {
        if (!reExportsByPkg.has(pkg.clientPackageName)) {
          reExportsByPkg.set(pkg.clientPackageName, new Set());
        }
        const fnSet = reExportsByPkg.get(pkg.clientPackageName)!;
        for (const em of emitters) {
          const fallbackEvent = resolveEmitterEventNames(em)[0];
          const action = resolveEmitterAction(em);
          const fnTitle =
            (em.name || "").trim() ||
            (WS_LIFECYCLE_ONLY_ACTIONS.has(action) ? action : fallbackEvent) ||
            "message";
          fnSet.add(getWebSocketEmitterFunctionName(fnTitle, "client"));
        }
      }
    }

    if (allMapped) {
      for (const step of collectedSteps) {
        const wsNode = step.websocketNodeId
          ? wsNodes.find((n) => n.id === step.websocketNodeId)
          : wsNodes[0];
        const pkg = wsNode ? pkgByNodeId.get(wsNode.id) : undefined;
        const fnName =
          step.functionRef?.name ||
          getWebSocketEmitterFunctionName(
            step.websocketEmitterName || step.name || "message",
            "client",
          );
        const fnSet = pkg ? reExportsByPkg.get(pkg.clientPackageName) : undefined;
        if (!fnSet || !fnSet.has(fnName)) {
          allMapped = false;
          break;
        }
      }
    }

    if (allMapped && reExportsByPkg.size > 0) {
      const lines = Array.from(reExportsByPkg.entries()).map(
        ([pkgName, fns]) =>
          `export { ${Array.from(fns).join(", ")} } from ${JSON.stringify(pkgName)};`,
      );
      return {
        filename: "lib/ws-emitters.ts",
        language: "typescript",
        content: `// Re-exported from workspace WebSocket client packages\n${lines.join("\n")}\n`,
      };
    }
  }

  interface CollectedClientEmitter {
    key: string;
    fnName: string;
    eventNames: string[];
    eventName: string;
    label: string;
    mode: string;
    namespace?: string;
    defaultRoom?: string;
    volatile?: boolean;
    timeoutMs?: number;
    compress?: boolean;
    wsNode: BackendNode;
    fields: Array<{ name: string; type: string; required: boolean }>;
    ackFields: Array<{ name: string; type: string; required: boolean }>;
  }

  const collected = new Map<string, CollectedClientEmitter>();
  const usedFnNames = new Set<string>();

  const registerEmitter = (
    wsNode: BackendNode,
    emitter: Partial<WebSocketEmitterItem> | undefined,
    stepOverride?: FrontendActionStepDraft,
  ) => {
    const resolvedEvents = emitter ? resolveEmitterEventNames(emitter) : [];
    const mode = emitter ? resolveEmitterAction(emitter) : "emit";
    const rawName =
      (emitter?.name || "").trim() ||
      (WS_LIFECYCLE_ONLY_ACTIONS.has(mode) ? mode : resolvedEvents[0]) ||
      stepOverride?.websocketEmitterName ||
      stepOverride?.name ||
      "message";
    const fnBase =
      stepOverride?.functionRef?.name ||
      getWebSocketEmitterFunctionName(rawName, "client");
    const emitterId = emitter?.id || stepOverride?.websocketEmitterId || fnBase;
    const key = `${wsNode.id}:${emitterId}`;
    if (collected.has(key)) return;

    let fnName = fnBase;
    let suffix = 2;
    while (usedFnNames.has(fnName)) {
      fnName = `${fnBase}${suffix++}`;
    }
    usedFnNames.add(fnName);

    const fields = (
      emitter?.payloadSchema?.fields ||
      stepOverride?.functionRef?.inputSchema ||
      []
    )
      .filter((f) => Boolean(f?.name?.trim()))
      .map((f) => ({
        name: f.name.trim(),
        type: f.type || "string",
        required: f.required !== false,
      }));

    const ackFields = (
      emitter?.ackSchema?.fields ||
      stepOverride?.functionRef?.returnSchema ||
      []
    )
      .filter((f) => Boolean(f?.name?.trim()))
      .map((f) => ({
        name: f.name.trim(),
        type: f.type || "string",
        required: f.required !== false,
      }));

    const rawTimeout = emitter?.deliveryOptions?.timeoutMs;
    const timeoutMs =
      typeof rawTimeout === "number"
        ? rawTimeout
        : typeof rawTimeout === "string" && Number.isFinite(Number(rawTimeout))
          ? Number(rawTimeout)
          : undefined;

    collected.set(key, {
      key,
      fnName,
      eventNames: resolvedEvents.length > 0 ? resolvedEvents : [rawName],
      eventName: resolvedEvents[0] || rawName,
      label: rawName,
      mode,
      namespace: emitter?.namespace || emitter?.socketIo?.namespace,
      defaultRoom: emitter?.rooms?.[0] || emitter?.socketIo?.rooms?.[0],
      volatile: emitter?.deliveryOptions?.volatile,
      timeoutMs,
      compress: emitter?.deliveryOptions?.compress,
      wsNode,
      fields,
      ackFields,
    });
  };

  for (const step of collectedSteps) {
    const wsNode = step.websocketNodeId
      ? wsNodes.find((n) => n.id === step.websocketNodeId)
      : wsNodes[0];
    if (!wsNode) continue;
    const clientEmitters = wsNode.data?.clientEmitters || [];
    const serverEmitters = wsNode.data?.emitters || [];
    const matched = step.websocketEmitterId
      ? clientEmitters.find((em) => em.id === step.websocketEmitterId) ||
        serverEmitters.find((em) => em.id === step.websocketEmitterId)
      : clientEmitters[0];
    registerEmitter(wsNode, matched, step);
  }

  for (const wsNode of wsNodes) {
    for (const em of wsNode.data?.clientEmitters || []) {
      registerEmitter(wsNode, em);
    }
  }

  if (collected.size === 0) return null;

  const entries = Array.from(collected.values());
  const usedWsNodes = new Map<string, BackendNode>();
  entries.forEach((e) => usedWsNodes.set(e.wsNode.id, e.wsNode));

  const usesSocketIo = Array.from(usedWsNodes.values()).some(
    (n) => resolveWebSocketEngine(n) === "socket.io",
  );

  const clientHelpers: string[] = [];
  const getterMap = new Map<string, string>();

  usedWsNodes.forEach((wsNode, nodeId) => {
    const varSuffix = toPascal(wsNode.data?.label || nodeId.slice(-4));
    const defaultUrl = resolveDefaultWsUrl(wsNode, allNodes);
    const envVar = `${sanitizeEnvPrefix(wsNode.data?.label || "WS_SERVER")}_URL`;
    const isSocketIo = resolveWebSocketEngine(wsNode) === "socket.io";

    if (isSocketIo) {
      const cacheName = `socketIoClients_${varSuffix}`;
      const getterName = `getSocketIoClient_${varSuffix}`;
      getterMap.set(nodeId, getterName);
      const clientInit = resolveSocketIoClientInitConfig(wsNode);
      const wsPath = clientInit.path;
      const autoConnect = clientInit.autoConnect;

      const authPairs = Object.entries(clientInit.authBindings)
        .filter(([k]) => Boolean(k.trim()))
        .map(([k, v]) => `    ${JSON.stringify(k.trim())}: ${JSON.stringify(v || "")},`);
      const queryPairs = Object.entries(clientInit.queryBindings)
        .filter(([k]) => Boolean(k.trim()))
        .map(([k, v]) => `    ${JSON.stringify(k.trim())}: ${JSON.stringify(v || "")},`);
      const clientLifecycleHandlers = renderSocketIoClientEventHandlers(
        "socket",
        clientInit,
        "  ",
      );

      clientHelpers.push(`const ${cacheName} = new Map<string, Socket>();
function ${getterName}(namespace = "/"): Socket {
  const normalizedNs = namespace && namespace !== "/" ? (namespace.startsWith("/") ? namespace : \`/\${namespace}\`) : "";
  const existing = ${cacheName}.get(normalizedNs);
  if (existing) return existing;
  const baseUrl = (process.env.${envVar} || ${JSON.stringify(defaultUrl)}).replace(/\\/$/, "");
  const socket = io(\`\${baseUrl}\${normalizedNs}\`, {
    path: ${JSON.stringify(wsPath)},
    autoConnect: ${autoConnect},
    reconnection: true,${
        authPairs.length > 0
          ? `\n    auth: {\n${authPairs.join("\n")}\n    },`
          : ""
      }${
        queryPairs.length > 0
          ? `\n    query: {\n${queryPairs.join("\n")}\n    },`
          : ""
      }
  });${clientLifecycleHandlers ? `\n${clientLifecycleHandlers}` : ""}
  ${cacheName}.set(normalizedNs, socket);
  return socket;
}`);
    } else {
      const cacheName = `rawWsClient_${varSuffix}`;
      const getterName = `getRawWsClient_${varSuffix}`;
      getterMap.set(nodeId, getterName);
      clientHelpers.push(`let ${cacheName}: WebSocket | null = null;
async function ${getterName}(): Promise<WebSocket> {
  if (${cacheName} && ${cacheName}.readyState === WebSocket.OPEN) {
    return ${cacheName};
  }
  const url = process.env.${envVar} || ${JSON.stringify(defaultUrl)};
  const ws = new WebSocket(url);
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener("open", () => resolve(), { once: true });
    ws.addEventListener("error", (err) => reject(err), { once: true });
  });
  ${cacheName} = ws;
  return ws;
}`);
    }
  });

  const emitterFns = entries.map((entry) => {
    const inputTypeName = `${toPascal(entry.fnName)}Input`;
    const returnTypeName =
      entry.ackFields.length > 0
        ? `{ emitted: boolean; event: string; ${entry.ackFields
            .map(
              (f) =>
                `${f.name}${f.required ? "" : "?"}: ${mapFieldTypeToTs(f.type)}`,
            )
            .join("; ")} }`
        : entry.mode === "emitWithAck"
          ? "unknown"
          : "{ emitted: boolean; event: string }";

    const fieldLines = entry.fields.map(
      (f) =>
        `  ${f.name}${f.required ? "" : "?"}: ${mapFieldTypeToTs(f.type)};`,
    );
    const hasRequired = entry.fields.some((f) => f.required);
    const typeDecl =
      fieldLines.length > 0
        ? `export interface ${inputTypeName} {\n${fieldLines.join("\n")}\n}\n\n`
        : `export type ${inputTypeName} = Record<string, unknown>;\n\n`;

    const paramSig =
      fieldLines.length > 0 && hasRequired
        ? `input: ${inputTypeName}`
        : `input: ${inputTypeName} = {}`;

    const getterName = getterMap.get(entry.wsNode.id) || "getClient";
    const isSocketIo = resolveWebSocketEngine(entry.wsNode) === "socket.io";

    let bodyLines: string[];
    if (isSocketIo) {
      const nsArg = entry.namespace ? JSON.stringify(entry.namespace) : "";
      const chainPrefix = entry.volatile
        ? "socket.volatile"
        : typeof entry.timeoutMs === "number" && entry.timeoutMs > 0
          ? `socket.timeout(${entry.timeoutMs})`
          : entry.compress === false
            ? "socket.compress(false)"
            : "socket";

      const clientInit = resolveSocketIoClientInitConfig(entry.wsNode);
      if (
        entry.mode === "io" ||
        entry.mode === "manager" ||
        entry.mode === "managerSocket"
      ) {
        bodyLines = [
          `  const socket = ${getterName}(${nsArg});`,
          ...(clientInit.autoConnect ? [`  if (!socket.connected) socket.connect();`] : []),
          `  return { emitted: true, event: ${JSON.stringify(entry.mode)} };`,
        ];
      } else if (
        entry.mode === "managerOpen" ||
        entry.mode === "open" ||
        entry.mode === "connect"
      ) {
        bodyLines = [
          `  const socket = ${getterName}(${nsArg});`,
          `  if (!socket.connected) socket.connect();`,
          `  return { emitted: true, event: ${JSON.stringify(entry.mode)} };`,
        ];
      } else if (entry.mode === "emitWithAck") {
        bodyLines = [
          `  const socket = ${getterName}(${nsArg});`,
          `  return await ${chainPrefix}.emitWithAck(${JSON.stringify(entry.eventName)}, input);`,
        ];
      } else {
        bodyLines = [
          `  const socket = ${getterName}(${nsArg});`,
          `  ${chainPrefix}.emit(${JSON.stringify(entry.eventName)}, input);`,
          `  return { emitted: true, event: ${JSON.stringify(entry.eventName)} };`,
        ];
      }
    } else {
      if (WS_LIFECYCLE_ONLY_ACTIONS.has(entry.mode)) {
        bodyLines = [
          `  await ${getterName}();`,
          `  return { emitted: true, event: ${JSON.stringify(entry.mode)} };`,
        ];
      } else {
        bodyLines = [
          `  const ws = await ${getterName}();`,
          ...entry.eventNames.map(
            (ev) =>
              `  ws.send(JSON.stringify({ event: ${JSON.stringify(ev)}, data: input }));`,
          ),
          `  return { emitted: true, event: ${JSON.stringify(entry.eventName)} };`,
        ];
      }
    }

    return `${typeDecl}/**
 * Client WebSocket emitter "${entry.label}" (${entry.eventName}).
 */
export async function ${entry.fnName}(${paramSig}): Promise<${returnTypeName}> {
${bodyLines.join("\n")}
}`;
  });

  const sections = [
    ...(usesSocketIo ? [`import { io, Socket } from "socket.io-client";`] : []),
    ...clientHelpers,
    ...emitterFns,
  ];

  return {
    filename: "lib/ws-emitters.ts",
    language: "typescript",
    content: sections.join("\n\n") + "\n",
  };
}
