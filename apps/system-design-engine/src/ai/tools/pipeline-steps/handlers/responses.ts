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

export function configurePushToClientStep(
  step: PipelineStepLike,
  priorSteps: readonly PipelineStepLike[],
  serviceNode?: NodeLike,
): PipelineStepLike {
  const defaultProtocol = serviceNode?.data?.enableWebSocket
    ? "WEBSOCKET"
    : serviceNode?.data?.enableSse
      ? "SSE"
      : "WEBSOCKET";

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
    clientDeliveryProtocol:
      (step.clientDeliveryProtocol as string | undefined) || defaultProtocol,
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
