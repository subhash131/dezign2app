import {
  getWebSocketEmitterFunctionName,
} from "@workspace/canvas";
import type {
  EndpointDataForBinding,
  NodeLike,
  ParamFieldLike,
  PipelineStepLike,
  StepInputBindingLike,
} from "@workspace/types";
import {
  isBindingConfigured,
  normalizeIdentifier,
} from "../../dbOperationBindings";
import {
  autoMapArgsForStep,
  findLastDataStep,
  getPriorStepOutputFields,
  isWholeObjectArgName,
} from "../bindings";

type EmitterRecord = Record<string, unknown>;

function matchEmitterByRef(
  emitters: readonly EmitterRecord[],
  ref: string,
): EmitterRecord | undefined {
  const trimmed = ref.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  return (
    emitters.find((em) => em.id === trimmed) ||
    emitters.find((em) => em.eventName === trimmed || em.name === trimmed) ||
    emitters.find(
      (em) =>
        (typeof em.eventName === "string" && em.eventName.trim().toLowerCase() === lower) ||
        (typeof em.name === "string" && em.name.trim().toLowerCase() === lower),
    )
  );
}

function resolveRealtimeNodeAndEmitter(params: {
  targetNodes: readonly NodeLike[];
  explicitNodeId?: string;
  explicitResourceId?: string;
  requestedEvent?: string;
  serviceNode?: NodeLike;
  readEmitters: (node: NodeLike) => EmitterRecord[];
}): { node?: NodeLike; emitter?: EmitterRecord } {
  const {
    targetNodes,
    explicitNodeId,
    explicitResourceId,
    requestedEvent,
    serviceNode,
    readEmitters,
  } = params;

  let node = explicitNodeId
    ? targetNodes.find((n) => n.id === explicitNodeId)
    : undefined;

  if (!node && (explicitResourceId || requestedEvent)) {
    node = targetNodes.find((candidate) => {
      const emitters = readEmitters(candidate);
      return Boolean(
        (explicitResourceId && matchEmitterByRef(emitters, explicitResourceId)) ||
          (requestedEvent && matchEmitterByRef(emitters, requestedEvent)),
      );
    });
  }

  if (!node && serviceNode) {
    node = targetNodes.find((n) => n.data?.hostServiceNodeId === serviceNode.id);
  }
  if (!node) {
    node = targetNodes[0];
  }

  if (!node) return {};
  const emitters = readEmitters(node);
  const emitter =
    (explicitResourceId ? matchEmitterByRef(emitters, explicitResourceId) : undefined) ||
    (requestedEvent ? matchEmitterByRef(emitters, requestedEvent) : undefined) ||
    emitters[0];

  return { node, emitter };
}

function extractEmitterSchemaFields(
  schemaObj: unknown,
): Array<{ name: string; type?: string; required?: boolean }> {
  if (!schemaObj || typeof schemaObj !== "object") return [];
  const fields = (schemaObj as { fields?: unknown }).fields;
  if (!Array.isArray(fields)) return [];
  return fields
    .filter(
      (f): f is { name: string; type?: string; required?: boolean } =>
        Boolean(f && typeof f === "object" && typeof (f as { name?: unknown }).name === "string" && (f as { name: string }).name.trim()),
    )
    .map((f) => ({
      name: f.name.trim(),
      ...(typeof f.type === "string" ? { type: f.type } : {}),
      ...(typeof f.required === "boolean" ? { required: f.required } : {}),
    }));
}

export function configureWebSocketStep(
  step: PipelineStepLike,
  priorSteps: readonly PipelineStepLike[],
  nodes: readonly NodeLike[],
  serviceNode?: NodeLike,
  endpointData?: EndpointDataForBinding,
): PipelineStepLike {
  const wsNodes = nodes.filter((n) => n.type === "websocket");
  const isClientScope =
    (step.clientDeliverySocketIo as Record<string, unknown> | undefined)?.scope === "client";
  const readWsEmitters = (node: NodeLike): EmitterRecord[] => {
    const serverEmitters = (node.data?.emitters as EmitterRecord[] | undefined) || [];
    const clientEmitters = (node.data?.clientEmitters as EmitterRecord[] | undefined) || [];
    return isClientScope
      ? [...clientEmitters, ...serverEmitters]
      : [...serverEmitters, ...clientEmitters];
  };

  const requestedEvent =
    (step.clientDeliveryEventName as string | undefined) ||
    ((step.clientDeliverySocketIo as Record<string, unknown> | undefined)?.eventName as string | undefined);

  const { node: wsNode, emitter } = resolveRealtimeNodeAndEmitter({
    targetNodes: wsNodes,
    explicitNodeId: step.websocketNodeId as string | undefined,
    explicitResourceId: step.websocketResourceId as string | undefined,
    requestedEvent,
    serviceNode,
    readEmitters: readWsEmitters,
  });

  const payloadFields = extractEmitterSchemaFields(emitter?.payloadSchema);
  const ackFields = extractEmitterSchemaFields(emitter?.ackSchema);

  let bindings = [...(step.inputBindings || [])];
  if (payloadFields.length > 0 && endpointData) {
    bindings = autoMapArgsForStep(
      payloadFields,
      bindings,
      priorSteps,
      endpointData,
      nodes,
    );
  }
  if (!bindings.some((b) => isBindingConfigured(b))) {
    const lastData = findLastDataStep(priorSteps);
    if (lastData?.id) {
      bindings.push({
        argName: "payload",
        source: { kind: "step_output", stepId: lastData.id },
      });
    }
  }

  const emitterEventName =
    (emitter?.name as string | undefined) ||
    (emitter?.eventName as string | undefined);
  const functionRef =
    step.functionRef ||
    (emitter && emitterEventName
      ? {
          name: getWebSocketEmitterFunctionName(
            emitterEventName,
            isClientScope ? "client" : "server",
          ),
          importPath: "../lib/wsEmitters",
          ...(payloadFields.length > 0
            ? {
                inputSchema: payloadFields.map((f) => ({
                  name: f.name,
                  type: f.type || "string",
                  required: f.required !== false,
                })),
              }
            : {}),
          ...(ackFields.length > 0
            ? {
                returnSchema: ackFields.map((f) => ({
                  name: f.name,
                  type: f.type || "string",
                  required: f.required !== false,
                })),
              }
            : {}),
        }
      : undefined);

  return {
    ...step,
    websocketNodeId: wsNode?.id || (step.websocketNodeId as string | undefined),
    websocketResourceId:
      (emitter?.id as string | undefined) ||
      (step.websocketResourceId as string | undefined),
    clientDeliveryProtocol: "WEBSOCKET",
    clientDeliveryEventName:
      requestedEvent ||
      emitterEventName ||
      "message",
    ...(functionRef ? { functionRef } : {}),
    inputBindings: bindings,
  };
}

export function configureWebRtcStep(
  step: PipelineStepLike,
  priorSteps: readonly PipelineStepLike[],
  nodes: readonly NodeLike[],
  serviceNode?: NodeLike,
): PipelineStepLike {
  const rtcNodes = nodes.filter((n) => n.type === "webrtc");
  const readRtcEmitters = (node: NodeLike): EmitterRecord[] => {
    const serverEmitters = (node.data?.rtcEmitters as EmitterRecord[] | undefined) || [];
    const clientEmitters = (node.data?.rtcClientEmitters as EmitterRecord[] | undefined) || [];
    return [...serverEmitters, ...clientEmitters];
  };

  const requestedEvent =
    (step.clientDeliveryEventName as string | undefined) || step.name;
  const { node: rtcNode, emitter } = resolveRealtimeNodeAndEmitter({
    targetNodes: rtcNodes,
    explicitNodeId: step.webrtcNodeId as string | undefined,
    explicitResourceId: step.webrtcResourceId as string | undefined,
    requestedEvent,
    serviceNode,
    readEmitters: readRtcEmitters,
  });

  const bindings = [...(step.inputBindings || [])];
  if (!bindings.some((b) => isBindingConfigured(b))) {
    const lastData = findLastDataStep(priorSteps);
    if (lastData?.id) {
      bindings.push({
        argName: "payload",
        source: { kind: "step_output", stepId: lastData.id },
      });
    }
  }

  return {
    ...step,
    webrtcNodeId: rtcNode?.id || (step.webrtcNodeId as string | undefined),
    webrtcResourceId:
      (emitter?.id as string | undefined) ||
      (step.webrtcResourceId as string | undefined),
    clientDeliveryProtocol: "WEBRTC",
    clientDeliveryEventName:
      requestedEvent ||
      (emitter?.name as string | undefined) ||
      "signal",
    inputBindings: bindings,
  };
}

export function configureSseStep(
  step: PipelineStepLike,
  priorSteps: readonly PipelineStepLike[],
): PipelineStepLike {
  const bindings = [...(step.inputBindings || [])];
  if (!bindings.some((b) => isBindingConfigured(b))) {
    const lastData = findLastDataStep(priorSteps);
    if (lastData?.id) {
      bindings.push({
        argName: "payload",
        source: { kind: "step_output", stepId: lastData.id },
      });
    }
  }
  return {
    ...step,
    clientDeliveryProtocol: "SSE",
    inputBindings: bindings,
  };
}

export function configureWebhookPushStep(
  step: PipelineStepLike,
  priorSteps: readonly PipelineStepLike[],
): PipelineStepLike {
  const bindings = [...(step.inputBindings || [])];
  if (!bindings.some((b) => isBindingConfigured(b))) {
    const lastData = findLastDataStep(priorSteps);
    if (lastData?.id) {
      bindings.push({
        argName: "payload",
        source: { kind: "step_output", stepId: lastData.id },
      });
    }
  }
  return {
    ...step,
    clientDeliveryProtocol: "API_PUSH",
    inputBindings: bindings,
  };
}

export function configureReturnResponseStep(
  step: PipelineStepLike,
  priorSteps: readonly PipelineStepLike[],
  endpointData: EndpointDataForBinding,
  nodes: readonly NodeLike[],
  defaultStatusCode?: number,
): PipelineStepLike {
  const method = String(endpointData.type || "GET").toUpperCase();
  const statusCode =
    typeof step.statusCode === "number"
      ? step.statusCode
      : defaultStatusCode ?? (method === "POST" ? 201 : 200);

  let bindings = [...(step.inputBindings || [])];
  const hasConfiguredBinding = bindings.some((b) => isBindingConfigured(b));

  if (!hasConfiguredBinding) {
    const lastData = findLastDataStep(priorSteps);
    if (lastData?.id) {
      const responseFields = (
        endpointData as { responseBody?: { fields?: ParamFieldLike[] } }
      ).responseBody?.fields;
      const outputFields = getPriorStepOutputFields(lastData, nodes);
      if (
        Array.isArray(responseFields) &&
        responseFields.length > 0 &&
        outputFields.length > 0
      ) {
        const fieldBindings: StepInputBindingLike[] = [];
        for (const rf of responseFields) {
          if (!rf?.name?.trim() || isWholeObjectArgName(rf.name)) continue;
          const rfNorm = normalizeIdentifier(rf.name);
          const matchedOut = outputFields.find(
            (of) => normalizeIdentifier(of) === rfNorm,
          );
          if (matchedOut) {
            fieldBindings.push({
              argName: rf.name.trim(),
              source: {
                kind: "step_output",
                stepId: lastData.id,
                field: matchedOut,
              },
            });
          }
        }
        if (fieldBindings.length > 0) {
          bindings = fieldBindings;
        }
      }

      if (bindings.length === 0) {
        bindings = [
          {
            argName: "body",
            source: { kind: "step_output", stepId: lastData.id, field: "" },
          },
        ];
      }
    }
  }

  return {
    ...step,
    statusCode,
    responseMode: (step.responseMode as string | undefined) || "json",
    inputBindings: bindings,
  };
}

export function configureEarlyReturnStep(
  step: PipelineStepLike,
  priorSteps: readonly PipelineStepLike[],
  endpointData: EndpointDataForBinding,
  nodes: readonly NodeLike[],
): PipelineStepLike {
  return configureReturnResponseStep(
    step,
    priorSteps,
    endpointData,
    nodes,
    typeof step.statusCode === "number" ? step.statusCode : 400,
  );
}
