import { getWebSocketEmitterFunctionName, toPascalCase } from "@workspace/canvas";
import {
  AnyMessagingResource,
  BackendNode,
  CompiledFile,
  Endpoint,
  PipelineStep,
  WebSocketEmitterItem,
} from "@workspace/canvas/types";
import type { WebSocketPackageMeta } from "../compileWebSocketNodes";
import {
  REALTIME_TYPES_CODE,
  buildRealtimeTypesImport,
} from "./configGenerator";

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

function collectWebSocketEmitSteps(
  steps: PipelineStep[] | undefined,
  acc: PipelineStep[] = [],
): PipelineStep[] {
  if (!steps || !Array.isArray(steps)) return acc;
  for (const step of steps) {
    if (!step || step.enabled === false) continue;
    if (step.type === "websocket_emit") {
      acc.push(step);
    }
    if (step.thenSteps) collectWebSocketEmitSteps(step.thenSteps, acc);
    if (step.elseSteps) collectWebSocketEmitSteps(step.elseSteps, acc);
    if (step.trySteps) collectWebSocketEmitSteps(step.trySteps, acc);
    if (step.catchSteps) collectWebSocketEmitSteps(step.catchSteps, acc);
    if (step.loopBody) collectWebSocketEmitSteps(step.loopBody, acc);
    if (step.cacheMissSteps) collectWebSocketEmitSteps(step.cacheMissSteps, acc);
    if (step.switchCases) {
      step.switchCases.forEach((c) => collectWebSocketEmitSteps(c.steps, acc));
    }
    if (step.switchDefault) collectWebSocketEmitSteps(step.switchDefault, acc);
    if (step.parallelBranches) {
      step.parallelBranches.forEach((b) => collectWebSocketEmitSteps(b.steps, acc));
    }
  }
  return acc;
}

function getServiceWsEmitSteps(
  serviceNode: BackendNode | undefined,
  endpoints: (Endpoint & { nodeId?: string })[] = [],
  events: (AnyMessagingResource & { nodeId?: string })[] = [],
): PipelineStep[] {
  if (!serviceNode) return [];
  const label = serviceNode.data?.label?.toLowerCase();
  const matchesService = (nodeId?: string) =>
    Boolean(
      nodeId &&
        (nodeId === serviceNode.id ||
          (label && nodeId.toLowerCase() === label)),
    );

  const steps: PipelineStep[] = [];
  for (const ep of endpoints) {
    if (ep.nodeId && !matchesService(ep.nodeId)) continue;
    collectWebSocketEmitSteps(ep.pipelineSteps, steps);
  }
  for (const ep of serviceNode.data?.endpoints || []) {
    collectWebSocketEmitSteps(ep.pipelineSteps, steps);
  }
  for (const ev of events) {
    if (ev.nodeId && !matchesService(ev.nodeId)) continue;
    collectWebSocketEmitSteps(ev.pipelineSteps, steps);
  }
  for (const ev of serviceNode.data?.consumedEvents || []) {
    collectWebSocketEmitSteps(ev.pipelineSteps, steps);
  }
  return steps;
}

function resolveEmitterTarget(
  step: PipelineStep,
  wsNodes: BackendNode[],
): { wsNode?: BackendNode; emitter?: WebSocketEmitterItem } {
  const wsNode = step.websocketNodeId
    ? wsNodes.find((n) => n.id === step.websocketNodeId)
    : wsNodes[0];
  if (!wsNode) return {};
  const allEmitters = [
    ...(wsNode.data?.emitters || []),
    ...(wsNode.data?.clientEmitters || []),
  ];
  const emitter = step.websocketResourceId
    ? allEmitters.find((em) => em.id === step.websocketResourceId)
    : allEmitters[0];
  return { wsNode, emitter };
}

function resolveHostedWsNodeId(
  serviceNode: BackendNode | undefined,
  allNodes: BackendNode[],
): string | undefined {
  if (!serviceNode) return undefined;
  const attached = allNodes.filter(
    (n) =>
      n.type === "websocket" &&
      n.data?.attachMode !== "standalone" &&
      n.data?.hostServiceNodeId === serviceNode.id,
  );
  if (attached.length === 1) return attached[0]?.id;
  if (attached.length > 1) return attached[0]?.id;
  const unhosted = allNodes.filter(
    (n) =>
      n.type === "websocket" &&
      n.data?.attachMode !== "standalone" &&
      !n.data?.hostServiceNodeId,
  );
  if (unhosted.length === 1) return unhosted[0]?.id;
  return undefined;
}

export function usesSocketIoClientForWsEmitters(
  serviceNode: BackendNode | undefined,
  endpoints: (Endpoint & { nodeId?: string })[] = [],
  events: (AnyMessagingResource & { nodeId?: string })[] = [],
  allNodes: BackendNode[] = [],
): boolean {
  const wsNodes = allNodes.filter((n) => n.type === "websocket");
  const hostedId = resolveHostedWsNodeId(serviceNode, allNodes);
  return getServiceWsEmitSteps(serviceNode, endpoints, events).some((step) => {
    const { wsNode } = resolveEmitterTarget(step, wsNodes);
    return Boolean(wsNode && wsNode.id !== hostedId && wsNode.data?.engine === "socket.io");
  });
}

export function usesRawWsClientForWsEmitters(
  serviceNode: BackendNode | undefined,
  endpoints: (Endpoint & { nodeId?: string })[] = [],
  events: (AnyMessagingResource & { nodeId?: string })[] = [],
  allNodes: BackendNode[] = [],
): boolean {
  const wsNodes = allNodes.filter((n) => n.type === "websocket");
  const hostedId = resolveHostedWebSocketFallbackId(serviceNode, wsNodes, endpoints, events);
  return getServiceWsEmitSteps(serviceNode, endpoints, events).some((step) => {
    const { wsNode } = resolveEmitterTarget(step, wsNodes);
    return Boolean(wsNode && wsNode.id !== hostedId && wsNode.data?.engine !== "socket.io");
  });
}

function resolveHostedWebSocketFallbackId(
  serviceNode: BackendNode | undefined,
  wsNodes: BackendNode[],
  endpoints: (Endpoint & { nodeId?: string })[],
  events: (AnyMessagingResource & { nodeId?: string })[],
): string | undefined {
  const explicitId = resolveHostedWsNodeId(serviceNode, wsNodes);
  if (explicitId) return explicitId;
  const steps = getServiceWsEmitSteps(serviceNode, endpoints, events);
  for (const s of steps) {
    if (!s.websocketNodeId) continue;
    const n = wsNodes.find((w) => w.id === s.websocketNodeId);
    if (n && n.data?.attachMode !== "standalone") return n.id;
  }
  return undefined;
}

/**
 * Generates `src/lib/wsEmitters.ts` exporting typed async functions for each
 * WebSocket emitter invoked by `websocket_emit` pipeline steps in a service.
 */
export function generateWsEmittersFile(
  serviceNode: BackendNode | undefined,
  endpoints: (Endpoint & { nodeId?: string })[] = [],
  events: (AnyMessagingResource & { nodeId?: string })[] = [],
  allNodes: BackendNode[] = [],
  webSocketPackages: WebSocketPackageMeta[] = [],
): CompiledFile | null {
  const emitSteps = getServiceWsEmitSteps(serviceNode, endpoints, events);
  if (emitSteps.length === 0) return null;

  const wsNodes = allNodes.filter((n) => n.type === "websocket");
  const hostedWsId = resolveHostedWebSocketFallbackId(
    serviceNode,
    wsNodes,
    endpoints,
    events,
  );

  if (webSocketPackages.length > 0) {
    const pkgByNodeId = new Map(webSocketPackages.map((p) => [p.nodeId, p]));
    const reExportsByPkg = new Map<string, Set<string>>();
    let allMapped = true;
    for (const step of emitSteps) {
      const { wsNode, emitter } = resolveEmitterTarget(step, wsNodes);
      const pkg = wsNode ? pkgByNodeId.get(wsNode.id) : webSocketPackages[0];
      if (!pkg) {
        allMapped = false;
        break;
      }
      const isHosted = wsNode?.id === hostedWsId;
      const pkgName = isHosted ? pkg.serverPackageName : pkg.clientPackageName;
      const rawName = emitter?.name || step.name || "message";
      const fnName =
        step.functionRef?.name ||
        getWebSocketEmitterFunctionName(rawName, "server");
      if (!reExportsByPkg.has(pkgName)) reExportsByPkg.set(pkgName, new Set());
      reExportsByPkg.get(pkgName)!.add(fnName);
    }
    if (allMapped && reExportsByPkg.size > 0) {
      const lines = Array.from(reExportsByPkg.entries()).map(
        ([pkgName, fns]) =>
          `export { ${Array.from(fns).join(", ")} } from ${JSON.stringify(pkgName)};`,
      );
      return {
        filename: "src/lib/wsEmitters.ts",
        language: "typescript",
        content: `// Re-exported from workspace WebSocket packages\n${lines.join("\n")}\n`,
      };
    }
  }

  interface CollectedEmitter {
    fnName: string;
    eventName: string;
    label: string;
    mode: string;
    namespace?: string;
    defaultRoom?: string;
    targetType?: string;
    roomField?: string;
    wsNode?: BackendNode;
    isHosted: boolean;
    fields: Array<{ name: string; type: string; required: boolean }>;
    ackFields: Array<{ name: string; type: string; required: boolean }>;
  }

  const collected = new Map<string, CollectedEmitter>();
  const usedFnNames = new Set<string>();

  for (const step of emitSteps) {
    const { wsNode, emitter } = resolveEmitterTarget(step, wsNodes);
    const rawName =
      emitter?.name || step.name || "message";
    const baseFnName =
      step.functionRef?.name ||
      getWebSocketEmitterFunctionName(rawName, "server");

    const key = `${wsNode?.id || "default"}:${emitter?.id || baseFnName}`;
    if (collected.has(key)) continue;

    let fnName = baseFnName;
    let suffix = 2;
    while (usedFnNames.has(fnName)) {
      fnName = `${baseFnName}${suffix++}`;
    }
    usedFnNames.add(fnName);

    const schemaFields = (
      emitter?.payloadSchema?.fields ||
      step.functionRef?.inputSchema ||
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
      step.functionRef?.returnSchema ||
      []
    )
      .filter((f) => Boolean(f?.name?.trim()))
      .map((f) => ({
        name: f.name.trim(),
        type: f.type || "string",
        required: f.required !== false,
      }));

    collected.set(key, {
      fnName,
      eventName: emitter?.eventNames?.[0] || rawName,
      label: rawName,
      mode: emitter?.action || emitter?.socketIo?.action || "emit",
      namespace: emitter?.namespace || emitter?.socketIo?.namespace,
      defaultRoom: emitter?.rooms?.[0] || emitter?.socketIo?.rooms?.[0],
      targetType:
        (emitter?.rooms && emitter.rooms.length > 0) ||
        (emitter?.socketIo?.rooms && emitter.socketIo.rooms.length > 0)
          ? "room"
          : undefined,
      roomField: undefined,
      wsNode,
      isHosted: Boolean(!wsNode || wsNode.id === hostedWsId),
      fields: schemaFields,
      ackFields,
    });
  }

  if (collected.size === 0) return null;

  const entries = Array.from(collected.values());
  const hasHostedSocketIo = entries.some(
    (e) => e.isHosted && (!e.wsNode || e.wsNode.data?.engine === "socket.io"),
  );
  const hasHostedRawWs = entries.some(
    (e) => e.isHosted && e.wsNode && e.wsNode.data?.engine !== "socket.io",
  );
  const remoteSocketIoNodes = new Map<string, BackendNode>();
  const remoteRawWsNodes = new Map<string, BackendNode>();

  for (const e of entries) {
    if (!e.isHosted && e.wsNode) {
      if (e.wsNode.data?.engine === "socket.io") {
        remoteSocketIoNodes.set(e.wsNode.id, e.wsNode);
      } else {
        remoteRawWsNodes.set(e.wsNode.id, e.wsNode);
      }
    }
  }

  const imports: string[] = [];
  if (hasHostedSocketIo || hasHostedRawWs) {
    const hostedHelpers = ["wsBroadcast"];
    if (
      hasHostedSocketIo &&
      entries.some((e) => e.isHosted && e.mode === "emitWithAck")
    ) {
      hostedHelpers.push("wsEmitWithAck");
    }
    if (
      hasHostedSocketIo &&
      entries.some((e) => e.isHosted && e.mode === "fetchSockets")
    ) {
      hostedHelpers.push("wsFetchSockets");
    }
    imports.push(
      `import { ${hostedHelpers.join(", ")} } from "./websocket";`,
    );
  } else if (entries.length > 0) {
    imports.push(REALTIME_TYPES_CODE.trim());
  }
  if (remoteSocketIoNodes.size > 0) {
    imports.push(`import { io, Socket } from "socket.io-client";`);
  }
  if (remoteRawWsNodes.size > 0) {
    imports.push(`import WebSocket from "ws";`);
  }

  const remoteClientHelpers: string[] = [];
  const remoteClientGetter = new Map<string, string>();

  remoteSocketIoNodes.forEach((wsNode, id) => {
    const varSuffix = toPascalCase(wsNode.data?.label || id.slice(-4));
    const getterName = `getRemoteSocketIoClient${varSuffix}`;
    const cacheName = `remoteSocketIoClient${varSuffix}`;
    const envName = `${sanitizeEnvPrefix(wsNode.data?.label || "REMOTE_WS")}_WS_URL`;
    const port = wsNode.data?.port || "3001";
    const wsPath = wsNode.data?.serverConfig?.path || "/socket.io";
    const defaultUrl = `http://localhost:${port}`;
    remoteClientGetter.set(id, getterName);
    remoteClientHelpers.push(`let ${cacheName}: Socket | null = null;
function ${getterName}(): Socket {
  if (${cacheName} && ${cacheName}.connected) return ${cacheName};
  const url = process.env.${envName} || ${JSON.stringify(defaultUrl)};
  ${cacheName} = io(url, { path: ${JSON.stringify(wsPath)}, reconnection: true });
  return ${cacheName};
}`);
  });

  remoteRawWsNodes.forEach((wsNode, id) => {
    const varSuffix = toPascalCase(wsNode.data?.label || id.slice(-4));
    const getterName = `getRemoteRawWsClient${varSuffix}`;
    const cacheName = `remoteRawWsClient${varSuffix}`;
    const envName = `${sanitizeEnvPrefix(wsNode.data?.label || "REMOTE_WS")}_WS_URL`;
    const port = wsNode.data?.port || "3001";
    const wsPath = wsNode.data?.serverConfig?.path || "/ws";
    const defaultUrl = `ws://localhost:${port}${wsPath}`;
    remoteClientGetter.set(id, getterName);
    remoteClientHelpers.push(`let ${cacheName}: WebSocket | null = null;
async function ${getterName}(): Promise<WebSocket> {
  if (${cacheName} && ${cacheName}.readyState === WebSocket.OPEN) return ${cacheName};
  const url = process.env.${envName} || ${JSON.stringify(defaultUrl)};
  const client = new WebSocket(url);
  await new Promise<void>((resolve, reject) => {
    client.once("open", () => resolve());
    client.once("error", (err) => reject(err));
  });
  ${cacheName} = client;
  return client;
}`);
  });

  const functionBlocks = entries.map((entry) => {
    const inputTypeName = `${toPascalCase(entry.fnName)}Input`;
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
          : entry.mode === "fetchSockets"
            ? "unknown[]"
            : "{ emitted: boolean; event: string }";

    const fieldLines = entry.fields.map(
      (f) =>
        `  ${formatTsPropKey(f.name)}${f.required ? "" : "?"}: ${mapFieldTypeToTs(f.type)};`,
    );
    const hasRequired = entry.fields.some((f) => f.required);
    const typeDecl =
      fieldLines.length > 0
        ? `export type ${inputTypeName} = {\n${fieldLines.join("\n")}\n};\n\n`
        : `export type ${inputTypeName} = JsonObject;\n\n`;

    const paramSig =
      fieldLines.length > 0 && hasRequired
        ? `input: ${inputTypeName}`
        : `input: ${inputTypeName} = {}`;

    let bodyLines: string[];
    const roomKey = entry.roomField?.trim() || "room";
    const roomKeyLiteral = JSON.stringify(roomKey);
    const roomLookup = entry.defaultRoom
      ? `typeof inputRecord[${roomKeyLiteral}] === "string" ? String(inputRecord[${roomKeyLiteral}]) : ${JSON.stringify(entry.defaultRoom)}`
      : `typeof inputRecord[${roomKeyLiteral}] === "string" ? String(inputRecord[${roomKeyLiteral}]) : undefined`;

    if (entry.isHosted) {
      const isSocketIo =
        !entry.wsNode || entry.wsNode.data?.engine === "socket.io";
      if (isSocketIo && entry.mode === "emitWithAck") {
        bodyLines = [
          `  const inputRecord: Record<string, JsonValue | undefined> = input;`,
          `  const targetRoom = ${roomLookup};`,
          `  return await wsEmitWithAck(${JSON.stringify(entry.eventName)}, input, targetRoom, {`,
          ...(entry.namespace ? [`    namespace: ${JSON.stringify(entry.namespace)},`] : []),
          `  });`,
        ];
      } else if (isSocketIo && entry.mode === "fetchSockets") {
        bodyLines = [
          `  const inputRecord: Record<string, JsonValue | undefined> = input;`,
          `  const targetRoom = ${roomLookup};`,
          `  return await wsFetchSockets(targetRoom);`,
        ];
      } else if (isSocketIo) {
        const useRoomArg =
          entry.targetType === "room" ||
          entry.mode === "broadcastToRoom" ||
          Boolean(entry.defaultRoom) ||
          Boolean(entry.roomField);
        bodyLines = [
          `  const inputRecord: Record<string, JsonValue | undefined> = input;`,
          `  const targetRoom = ${roomLookup};`,
          ...(useRoomArg
            ? [
                `  wsBroadcast(${JSON.stringify(entry.eventName)}, input, targetRoom, {`,
                `    ...(targetRoom ? { rooms: [targetRoom] } : {}),`,
                ...(entry.namespace ? [`    namespace: ${JSON.stringify(entry.namespace)},`] : []),
                `  });`,
              ]
            : [
                `  wsBroadcast(${JSON.stringify(entry.eventName)}, input, undefined, {`,
                ...(entry.namespace ? [`    namespace: ${JSON.stringify(entry.namespace)},`] : []),
                `  });`,
              ]),
          `  return { emitted: true, event: ${JSON.stringify(entry.eventName)} };`,
        ];
        if (!useRoomArg) {
          bodyLines.splice(0, 2);
        }
      } else {
        bodyLines = [
          `  const inputRecord: Record<string, JsonValue | undefined> = input;`,
          `  const targetRoom = ${roomLookup};`,
          `  wsBroadcast(${JSON.stringify(entry.eventName)}, input, targetRoom);`,
          `  return { emitted: true, event: ${JSON.stringify(entry.eventName)} };`,
        ];
      }
    } else if (entry.wsNode?.data?.engine === "socket.io") {
      const getter = remoteClientGetter.get(entry.wsNode.id) || "getClient";
      if (entry.mode === "emitWithAck") {
        bodyLines = [
          `  const client = ${getter}();`,
          `  return await client.emitWithAck(${JSON.stringify(entry.eventName)}, input);`,
        ];
      } else {
        bodyLines = [
          `  const client = ${getter}();`,
          `  client.emit(${JSON.stringify(entry.eventName)}, input);`,
          `  return { emitted: true, event: ${JSON.stringify(entry.eventName)} };`,
        ];
      }
    } else {
      const getter =
        (entry.wsNode && remoteClientGetter.get(entry.wsNode.id)) ||
        "getRawClient";
      bodyLines = [
        `  const client = await ${getter}();`,
        `  client.send(JSON.stringify({ event: ${JSON.stringify(entry.eventName)}, data: input }));`,
        `  return { emitted: true, event: ${JSON.stringify(entry.eventName)} };`,
      ];
    }

    return `${typeDecl}/**
 * Invokes WebSocket emitter "${entry.label}" (${entry.eventName}).
 */
export async function ${entry.fnName}(${paramSig}): Promise<${returnTypeName}> {
${bodyLines.join("\n")}
}`;
  });

  if (hasHostedSocketIo || hasHostedRawWs) {
    const realtimeTypesImport = buildRealtimeTypesImport(
      [...remoteClientHelpers, ...functionBlocks].join("\n\n"),
    );
    if (realtimeTypesImport) {
      imports.push(realtimeTypesImport);
    }
  }

  const sections = [
    imports.join("\n"),
    ...remoteClientHelpers,
    ...functionBlocks,
  ].filter(Boolean);

  return {
    filename: "src/lib/wsEmitters.ts",
    language: "typescript",
    content: sections.join("\n\n") + "\n",
  };
}
