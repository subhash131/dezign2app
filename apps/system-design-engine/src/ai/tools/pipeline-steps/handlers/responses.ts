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
  findLastDataStep,
  getPriorStepOutputFields,
  isWholeObjectArgName,
} from "../bindings";

export function configureWebSocketStep(
  step: PipelineStepLike,
  priorSteps: readonly PipelineStepLike[],
  nodes: readonly NodeLike[],
  serviceNode?: NodeLike,
): PipelineStepLike {
  const wsNodes = nodes.filter((n) => n.type === "websocket");
  const wsNode =
    (step.websocketNodeId
      ? wsNodes.find((n) => n.id === step.websocketNodeId)
      : undefined) ||
    (serviceNode
      ? wsNodes.find((n) => n.data?.hostServiceNodeId === serviceNode.id)
      : undefined) ||
    wsNodes[0];

  const serverEmitters = (wsNode?.data?.emitters as Array<Record<string, unknown>> | undefined) || [];
  const clientEmitters = (wsNode?.data?.clientEmitters as Array<Record<string, unknown>> | undefined) || [];
  const isClientScope =
    (step.clientDeliverySocketIo as Record<string, unknown> | undefined)?.scope === "client";
  const allEmitters = isClientScope
    ? [...clientEmitters, ...serverEmitters]
    : [...serverEmitters, ...clientEmitters];

  const requestedEvent =
    (step.clientDeliveryEventName as string | undefined) ||
    ((step.clientDeliverySocketIo as Record<string, unknown> | undefined)?.eventName as string | undefined);
  const emitter =
    (step.websocketResourceId
      ? allEmitters.find((em) => em.id === step.websocketResourceId)
      : undefined) ||
    (requestedEvent
      ? allEmitters.find((em) => em.eventName === requestedEvent || em.name === requestedEvent)
      : undefined) ||
    allEmitters[0];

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
    websocketNodeId: (step.websocketNodeId as string | undefined) || wsNode?.id,
    websocketResourceId:
      (step.websocketResourceId as string | undefined) ||
      (emitter?.id as string | undefined),
    clientDeliveryProtocol: "WEBSOCKET",
    clientDeliveryEventName:
      requestedEvent ||
      (emitter?.name as string | undefined) ||
      (emitter?.eventName as string | undefined) ||
      "message",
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
  const rtcNode =
    (step.webrtcNodeId
      ? rtcNodes.find((n) => n.id === step.webrtcNodeId)
      : undefined) ||
    (serviceNode
      ? rtcNodes.find((n) => n.data?.hostServiceNodeId === serviceNode.id)
      : undefined) ||
    rtcNodes[0];

  const serverEmitters =
    (rtcNode?.data?.rtcEmitters as Array<Record<string, unknown>> | undefined) || [];
  const clientEmitters =
    (rtcNode?.data?.rtcClientEmitters as Array<Record<string, unknown>> | undefined) || [];
  const allEmitters = [...serverEmitters, ...clientEmitters];

  const requestedEvent =
    (step.clientDeliveryEventName as string | undefined) || step.name;
  const emitter =
    (step.webrtcResourceId
      ? allEmitters.find((em) => em.id === step.webrtcResourceId)
      : undefined) ||
    (requestedEvent
      ? allEmitters.find((em) => em.name === requestedEvent)
      : undefined) ||
    allEmitters[0];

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
    webrtcNodeId: (step.webrtcNodeId as string | undefined) || rtcNode?.id,
    webrtcResourceId:
      (step.webrtcResourceId as string | undefined) ||
      (emitter?.id as string | undefined),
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
