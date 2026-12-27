import { getWebSocketEmitterFunctionName } from "@workspace/canvas";
import type {
  PipelineStep,
  WebSocketEmitterItem,
} from "@workspace/canvas/types";
import type { ConnectedWebSocketTarget } from "./connectedResources";

export function nextUniqueOutputVariable(
  baseName: string,
  existingSteps: readonly PipelineStep[],
): string {
  const used = new Set(
    existingSteps
      .map((s) => s.outputVariable)
      .filter((v): v is string => Boolean(v)),
  );
  let idx = 1;
  while (used.has(`${baseName}${idx}`)) {
    idx += 1;
  }
  return `${baseName}${idx}`;
}

export function buildStepFromWebSocketEmitter(params: {
  wsNodeId: string;
  wsNodeLabel: string;
  emitter?: WebSocketEmitterItem;
  existingSteps: readonly PipelineStep[];
}): PipelineStep {
  const { wsNodeId, wsNodeLabel, emitter, existingSteps } = params;
  const stepId = `step-ws-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const outputVariable = nextUniqueOutputVariable("wsEmitResult", existingSteps);
  const emitterEvents =
    emitter?.eventNames && emitter.eventNames.length > 0
      ? emitter.eventNames
      : emitter?.name?.trim()
        ? [emitter.name.trim()]
        : [];
  const eventName =
    emitterEvents.find((e) => e.trim().length > 0)?.trim() || undefined;
  const fnName = emitter
    ? getWebSocketEmitterFunctionName(emitter.name, "server")
    : undefined;
  const fields = emitter?.payloadSchema?.fields || [];

  return {
    id: stepId,
    name: eventName ? `Emit ${eventName}` : `WebSocket Emit (${wsNodeLabel})`,
    type: "websocket_emit",
    enabled: true,
    outputVariable,
    websocketNodeId: wsNodeId,
    websocketResourceId: emitter?.id,
    functionRef: fnName
      ? {
          name: fnName,
          importPath: "../lib/wsEmitters",
          inputSchema: fields
            .filter((f) => Boolean(f.name?.trim()))
            .map((f) => ({
              name: f.name.trim(),
              type: f.type || "string",
              required: f.required !== false,
            })),
          returnSchema: emitter?.ackSchema?.fields?.map((f) => ({
            name: f.name,
            type: f.type || "string",
            required: f.required !== false,
          })),
        }
      : undefined,
    inputBindings: fields
      .filter((f) => Boolean(f.name?.trim()))
      .map((f) => ({
        argName: f.name.trim(),
        source: { kind: "req_body" as const, field: f.name.trim() },
      })),
  };
}

export function buildMissingWebSocketEmitSteps(
  connectedWebSockets: readonly ConnectedWebSocketTarget[],
  existingSteps: readonly PipelineStep[],
): PipelineStep[] {
  const missingWs = connectedWebSockets.filter(
    (cws) =>
      !existingSteps.some(
        (s) =>
          s.type === "websocket_emit" &&
          s.websocketNodeId === cws.wsNodeId &&
          (!cws.emitterId || s.websocketResourceId === cws.emitterId),
      ),
  );
  if (missingWs.length === 0) return [];

  const accumulatedSteps: PipelineStep[] = [...existingSteps];
  const newSteps: PipelineStep[] = [];
  for (const cws of missingWs) {
    const built = buildStepFromWebSocketEmitter({
      wsNodeId: cws.wsNodeId,
      wsNodeLabel: cws.wsNode.data?.label || "WebSocket",
      emitter: cws.emitter,
      existingSteps: accumulatedSteps,
    });
    accumulatedSteps.push(built);
    newSteps.push(built);
  }
  return newSteps;
}
