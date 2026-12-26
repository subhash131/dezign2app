import { type NodeLike } from "@workspace/canvas";
import type {
  EndpointDataForBinding,
  ParamFieldLike,
  PipelineStepLike,
  StepConfigurator,
} from "@workspace/types";
import { enrichEndpointDbOperationSteps } from "../dbOperationBindings";
import { assignStepIdentity } from "./identity";
import { ensureHeaderField, resolveBindingList, resolveStepInputBindings } from "./bindings";
import { configureAuthVerifyStep } from "./handlers/auth";
import {
  configureRedisStep,
  configureStorageStep,
  configureVariableStep,
} from "./handlers/data";
import {
  configureLangGraphStep,
  configureTransformStep,
} from "./handlers/compute";
import {
  configureEmailSendStep,
  configureExternalCallStep,
  configureKafkaPublishStep,
  configurePaymentsOperationStep,
  configureServiceCallStep,
} from "./handlers/integrations";
import {
  configureConditionStep,
  configureLoopStep,
  configureParallelStep,
  configureSwitchStep,
  configureTryCatchStep,
  normalizeConditionExpr,
} from "./handlers/controlFlow";
import {
  configureEarlyReturnStep,
  configureReturnResponseStep,
  configureSseStep,
  configureWebhookPushStep,
  configureWebRtcStep,
  configureWebSocketStep,
} from "./handlers/responses";

export { resolvePriorStepId } from "./bindings";

const STEP_CONFIGURATORS: Record<string, StepConfigurator> = {
  auth_verify: (step, ctx) =>
    configureAuthVerifyStep(step, ctx.nodes, ctx.headers),
  variable: (step, ctx) =>
    configureVariableStep(step, ctx.priorSteps, ctx.legacyIdMap, ctx.nodes),
  transform: (step, ctx) =>
    configureTransformStep(step, ctx.nodes, ctx.priorSteps, ctx.endpointData),
  redis_operation: (step, ctx) => configureRedisStep(step, ctx.nodes),
  storage_operation: (step, ctx) => configureStorageStep(step, ctx.nodes),
  kafka_publish: (step, ctx) =>
    configureKafkaPublishStep(step, ctx.nodes, ctx.priorSteps, ctx.endpointData),
  email_send: (step, ctx) =>
    configureEmailSendStep(step, ctx.nodes, ctx.priorSteps, ctx.endpointData),
  payments_operation: (step, ctx) =>
    configurePaymentsOperationStep(step, ctx.nodes, ctx.priorSteps, ctx.endpointData),
  service_call: (step, ctx) =>
    configureServiceCallStep(
      step,
      ctx.nodes,
      ctx.priorSteps,
      ctx.endpointData,
      ctx.serviceNode?.id,
    ),
  external_call: (step, ctx) =>
    configureExternalCallStep(step, ctx.nodes, ctx.priorSteps, ctx.endpointData),
  langgraph_invoke: (step, ctx) =>
    configureLangGraphStep(step, ctx.nodes, ctx.endpointData, ctx.serviceNode),
  condition: (step, ctx) =>
    configureConditionStep(step, ctx.priorSteps, ctx.legacyIdMap, ctx.nodes),
  switch: (step, ctx) =>
    configureSwitchStep(step, ctx.priorSteps, ctx.legacyIdMap, ctx.nodes),
  loop: (step, ctx) =>
    configureLoopStep(step, ctx.priorSteps, ctx.legacyIdMap, ctx.nodes),
  parallel: (step) => configureParallelStep(step),
  try_catch: (step) => configureTryCatchStep(step),
  sse: (step, ctx) =>
    configureSseStep(step, ctx.priorSteps),
  webhook_push: (step, ctx) =>
    configureWebhookPushStep(step, ctx.priorSteps),
  websocket: (step, ctx) =>
    configureWebSocketStep(step, ctx.priorSteps, ctx.nodes, ctx.serviceNode, ctx.endpointData),
  websocket_emit: (step, ctx) =>
    configureWebSocketStep(step, ctx.priorSteps, ctx.nodes, ctx.serviceNode, ctx.endpointData),
  webrtc: (step, ctx) =>
    configureWebRtcStep(step, ctx.priorSteps, ctx.nodes, ctx.serviceNode),
  webrtc_emit: (step, ctx) =>
    configureWebRtcStep(step, ctx.priorSteps, ctx.nodes, ctx.serviceNode),
  return_response: (step, ctx) =>
    configureReturnResponseStep(step, ctx.priorSteps, ctx.endpointData, ctx.nodes),
  early_return: (step, ctx) =>
    configureEarlyReturnStep(step, ctx.priorSteps, ctx.endpointData, ctx.nodes),
};

function processStepList(
  steps: PipelineStepLike[],
  outerScopeSteps: readonly PipelineStepLike[],
  nodes: readonly NodeLike[],
  endpointData: EndpointDataForBinding,
  headers: ParamFieldLike[],
  legacyIdMap: ReadonlyMap<string, string>,
  serviceNode?: NodeLike,
): PipelineStepLike[] {
  const result: PipelineStepLike[] = [];

  for (const raw of steps) {
    const priorSteps = [...outerScopeSteps, ...result];
    let step: PipelineStepLike = {
      ...raw,
      inputBindings: resolveStepInputBindings(raw, priorSteps, legacyIdMap, nodes),
      ...(raw.runIf
        ? {
            runIf: normalizeConditionExpr(
              raw.runIf,
              priorSteps,
              legacyIdMap,
              nodes,
            ),
          }
        : {}),
      ...(raw.cacheMiss && typeof raw.cacheMiss === "object"
        ? {
            cacheMiss: {
              ...(raw.cacheMiss as Record<string, unknown>),
              ...(Array.isArray((raw.cacheMiss as Record<string, unknown>).inputBindings)
                ? {
                    inputBindings: resolveBindingList(
                      (raw.cacheMiss as Record<string, unknown>).inputBindings,
                      raw.type,
                      priorSteps,
                      legacyIdMap,
                      nodes,
                    ),
                  }
                : {}),
              ...(Array.isArray((raw.cacheMiss as Record<string, unknown>).writeBackInputBindings)
                ? {
                    writeBackInputBindings: resolveBindingList(
                      (raw.cacheMiss as Record<string, unknown>).writeBackInputBindings,
                      raw.type,
                      priorSteps,
                      legacyIdMap,
                      nodes,
                    ),
                  }
                : {}),
            },
          }
        : {}),
    };

    const childOuter = [...priorSteps, step];
    const recurse = (branch: PipelineStepLike[]) =>
      processStepList(
        branch,
        childOuter,
        nodes,
        endpointData,
        headers,
        legacyIdMap,
        serviceNode,
      );

    if (Array.isArray(step.thenSteps)) {
      step.thenSteps = recurse(step.thenSteps as PipelineStepLike[]);
    }
    if (Array.isArray(step.elseSteps)) {
      step.elseSteps = recurse(step.elseSteps as PipelineStepLike[]);
    }
    if (Array.isArray(step.trySteps)) {
      step.trySteps = recurse(step.trySteps as PipelineStepLike[]);
    }
    if (Array.isArray(step.catchSteps)) {
      step.catchSteps = recurse(step.catchSteps as PipelineStepLike[]);
    }
    if (Array.isArray(step.loopBody)) {
      step.loopBody = recurse(step.loopBody as PipelineStepLike[]);
    }
    if (Array.isArray(step.cacheMissSteps)) {
      step.cacheMissSteps = recurse(step.cacheMissSteps as PipelineStepLike[]);
    }
    if (Array.isArray(step.switchDefault)) {
      step.switchDefault = recurse(step.switchDefault as PipelineStepLike[]);
    }
    if (Array.isArray(step.switchCases)) {
      step.switchCases = (
        step.switchCases as Array<{ steps?: PipelineStepLike[]; [k: string]: unknown }>
      ).map((c) => ({
        ...c,
        steps: Array.isArray(c.steps) ? recurse(c.steps) : c.steps,
      }));
    }
    if (Array.isArray(step.parallelBranches)) {
      step.parallelBranches = (
        step.parallelBranches as Array<{ steps?: PipelineStepLike[]; [k: string]: unknown }>
      ).map((b) => ({
        ...b,
        steps: Array.isArray(b.steps) ? recurse(b.steps) : b.steps,
      }));
    }

    const configurator = STEP_CONFIGURATORS[step.type];
    if (configurator) {
      step = configurator(step, {
        nodes,
        priorSteps,
        endpointData,
        headers,
        legacyIdMap,
        serviceNode,
      });
    }

    for (const b of step.inputBindings || []) {
      if (b.source?.kind === "req_headers" && b.source.field?.trim()) {
        ensureHeaderField(headers, b.source.field.trim(), true);
      }
    }

    result.push(step);
  }

  return result;
}

/**
 * Normalizes, resolves, and enriches all `pipelineSteps` for an endpoint:
 * 1. Assigns stable step IDs (preserving existing step IDs on updates).
 * 2. Resolves `step_output.stepId` references against actual prior steps.
 * 3. Configures step-type-specific fields, bindings, and required headers.
 */
export function enrichEndpointPipelineSteps<T extends EndpointDataForBinding>(
  endpointData: T,
  nodes: readonly NodeLike[],
  options?: {
    existingSteps?: readonly PipelineStepLike[];
    serviceNode?: NodeLike;
  },
): T {
  const rawSteps = Array.isArray(endpointData.pipelineSteps)
    ? endpointData.pipelineSteps
    : [];
  if (rawSteps.length === 0) return endpointData;

  const usedIds = new Set<string>();
  const legacyIdMap = new Map<string, string>();
  const existingSteps = options?.existingSteps || [];

  const withIds = rawSteps.map((s) =>
    assignStepIdentity(s, existingSteps, usedIds, legacyIdMap),
  );

  const headers: ParamFieldLike[] = [...(endpointData.headers || [])];
  const configuredSteps = processStepList(
    withIds,
    [],
    nodes,
    endpointData,
    headers,
    legacyIdMap,
    options?.serviceNode,
  );

  return enrichEndpointDbOperationSteps(
    {
      ...endpointData,
      headers,
      pipelineSteps: configuredSteps,
    },
    nodes,
  );
}

/**
 * Normalizes, resolves, and enriches `pipelineSteps` for a WebSocket event handler
 * (`WebSocketNode.listeners[]`, `WebSocketNode.clientListeners[]`, or
 * `ServiceNode.webSocketListeners[]`) with full PipelineStepEditor parity.
 */
export function enrichWebSocketListenerPipelineSteps(
  steps: readonly PipelineStepLike[],
  nodes: readonly NodeLike[],
  options?: {
    payloadFields?: readonly ParamFieldLike[];
    existingSteps?: readonly PipelineStepLike[];
    serviceNode?: NodeLike;
  },
): PipelineStepLike[] {
  if (!steps || steps.length === 0) return [];
  const syntheticEndpoint: EndpointDataForBinding = {
    type: "POST",
    name: "ws-event",
    requestBody: {
      fields: [...(options?.payloadFields || [])],
    },
    pipelineSteps: [...steps],
  };
  const enriched = enrichEndpointPipelineSteps(syntheticEndpoint, nodes, {
    existingSteps: options?.existingSteps,
    serviceNode: options?.serviceNode,
  });
  return enriched.pipelineSteps || [];
}
