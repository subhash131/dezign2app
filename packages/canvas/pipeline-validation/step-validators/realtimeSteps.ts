import type {
  Parameter,
  PipelineStepDraft,
  StepBinding,
  WebSocketEmitterItem,
} from "../../types";
import type { WebRtcEmitterItem } from "../../schemas/nodes/webrtc";
import {
  collectDuplicateArgBindingIssues,
  hasConfiguredBinding,
  isBindingSourceConfigured,
} from "../bindingsAndTree";
import { getStepEndpointSourceIssues } from "../endpointContract";
import {
  normalizeContractType,
  resolveBindingSourceContract,
} from "../stepOutputContract";
import {
  readValidationNodeData,
  type ValidationEndpointLike,
  type ValidationNodeLike,
  type ValidationStepLike,
} from "../types";

interface EmitterSpec {
  id: string;
  payloadSchema?: { fields?: Parameter[] };
}

interface RealtimeEmitterValidationConfig {
  nodeType: "websocket" | "webrtc";
  nodeLabel: string;
  resourceLabel: string;
  missingNodeIdMsg: string;
  missingNodeMsg: string;
  missingResourceIdMsg: string;
  missingResourceMsg: string;
  requiredFieldLabel: string;
  getNodeId: (step: PipelineStepDraft) => string | undefined;
  getResourceId: (step: PipelineStepDraft) => string | undefined;
  readEmitters: (node: ValidationNodeLike) => EmitterSpec[];
}

function getRealtimeEmitterValidationIssues(
  step: ValidationStepLike,
  allNodes: ValidationNodeLike[],
  endpoint: ValidationEndpointLike | undefined,
  config: RealtimeEmitterValidationConfig,
): string[] {
  const s = step as PipelineStepDraft;
  if (s.enabled === false) return [];
  const issues: string[] = [];
  const bindings = s.inputBindings || [];

  const targetNodeId = config.getNodeId(s);
  if (!targetNodeId) {
    issues.push(config.missingNodeIdMsg);
    return [...issues, ...getStepEndpointSourceIssues(s, endpoint)];
  }

  const targetNode =
    allNodes.length > 0
      ? allNodes.find((n) => n.id === targetNodeId && n.type === config.nodeType)
      : undefined;

  if (allNodes.length > 0 && !targetNode) {
    issues.push(config.missingNodeMsg);
    return [...issues, ...getStepEndpointSourceIssues(s, endpoint)];
  }

  const resourceId = config.getResourceId(s);
  const emitters = targetNode ? config.readEmitters(targetNode) : [];
  const matchedEmitter = resourceId
    ? emitters.find((e) => e.id === resourceId)
    : undefined;

  if (!resourceId) {
    issues.push(config.missingResourceIdMsg);
  } else if (targetNode && !matchedEmitter) {
    issues.push(config.missingResourceMsg);
  }

  issues.push(...collectDuplicateArgBindingIssues(bindings, "payload field"));

  for (const b of bindings) {
    if (!b.argName?.trim()) continue;
    if (!isBindingSourceConfigured(b)) {
      issues.push(`Missing source mapping for "${b.argName}".`);
    }
  }

  if (matchedEmitter) {
    const emitterFields = (matchedEmitter.payloadSchema?.fields || []).filter(
      (f) => Boolean(f?.name?.trim()),
    );
    const requiredFields = emitterFields.filter((f) => f.required !== false);
    for (const field of requiredFields) {
      if (!hasConfiguredBinding(bindings, field.name)) {
        issues.push(
          `Required ${config.requiredFieldLabel} "${field.name.trim()}" is not configured.`,
        );
      }
    }

    // Type, array cardinality, and nullability compatibility checks
    for (const binding of bindings) {
      const argName = binding.argName?.trim();
      if (!argName || !binding.source) continue;
      const targetField = emitterFields.find(
        (f) => f.name.trim() === argName,
      );
      if (!targetField) continue;

      const sourceContract = resolveBindingSourceContract(
        binding.source,
        allNodes,
        endpoint,
      );
      if (!sourceContract) continue;

      const targetContract = normalizeContractType(targetField.type);
      const isTargetRequired = targetField.required !== false;

      if (isTargetRequired && sourceContract.isOptional) {
        issues.push(
          `${config.requiredFieldLabel} "${argName}" requires a non-optional ${targetContract.tsType || targetField.type || "value"}, but "${sourceContract.label}" may be undefined or null.`,
        );
      }
      if (
        sourceContract.isArray !== undefined &&
        sourceContract.isArray !== targetContract.isArray
      ) {
        issues.push(
          `${config.requiredFieldLabel} "${argName}" expects ${targetContract.isArray ? "an array" : "a single value"}, but "${sourceContract.label}" is ${sourceContract.isArray ? "an array" : "a single value"}.`,
        );
      } else if (
        sourceContract.tsType &&
        targetContract.tsType &&
        sourceContract.tsType !== "object" &&
        targetContract.tsType !== "object" &&
        sourceContract.tsType !== targetContract.tsType
      ) {
        issues.push(
          `${config.requiredFieldLabel} "${argName}" expects "${targetContract.tsType}", but "${sourceContract.label}" is "${sourceContract.tsType}".`,
        );
      }
    }
  }

  return [...issues, ...getStepEndpointSourceIssues(s, endpoint)];
}

const WEBSOCKET_EMITTER_VALIDATION_CONFIG: RealtimeEmitterValidationConfig = {
  nodeType: "websocket",
  nodeLabel: "WebSocket",
  resourceLabel: "WebSocket emitter",
  missingNodeIdMsg: "Target WebSocket node is required.",
  missingNodeMsg: "Referenced WebSocket node no longer exists on canvas.",
  missingResourceIdMsg: "Target WebSocket emitter is required.",
  missingResourceMsg:
    "Selected WebSocket emitter no longer exists on the WebSocket node.",
  requiredFieldLabel: "emitter field",
  getNodeId: (s) => s.websocketNodeId || s.databaseId,
  getResourceId: (s) => s.websocketResourceId,
  readEmitters: (node): WebSocketEmitterItem[] => {
    const data = readValidationNodeData(node);
    return [
      ...(data?.emitters || []),
      ...(data?.clientEmitters || []),
    ];
  },
};

const WEBRTC_EMITTER_VALIDATION_CONFIG: RealtimeEmitterValidationConfig = {
  nodeType: "webrtc",
  nodeLabel: "WebRTC",
  resourceLabel: "WebRTC channel/emitter",
  missingNodeIdMsg: "Target WebRTC node is required.",
  missingNodeMsg: "Referenced WebRTC node no longer exists on canvas.",
  missingResourceIdMsg: "Target WebRTC channel/emitter is required.",
  missingResourceMsg:
    "Selected WebRTC channel/emitter no longer exists on the WebRTC node.",
  requiredFieldLabel: "WebRTC channel field",
  getNodeId: (s) => s.webrtcNodeId || s.databaseId,
  getResourceId: (s) => s.webrtcResourceId,
  readEmitters: (node): WebRtcEmitterItem[] => {
    const data = readValidationNodeData(node);
    const rtcEmitters: WebRtcEmitterItem[] = Array.isArray(data?.rtcEmitters)
      ? data.rtcEmitters
      : [];
    const rtcClientEmitters: WebRtcEmitterItem[] = Array.isArray(
      data?.rtcClientEmitters,
    )
      ? data.rtcClientEmitters
      : [];
    return [...rtcEmitters, ...rtcClientEmitters];
  },
};

/**
 * Returns human-readable validation errors for a `websocket_emit` pipeline step
 * (missing WebSocket node/emitter, missing required payload fields, empty/duplicate
 * bindings, or references to undeclared endpoint fields).
 */
export function getWebSocketEmitStepValidationIssues(
  step: ValidationStepLike,
  allNodes: ValidationNodeLike[] = [],
  endpoint?: ValidationEndpointLike,
): string[] {
  return getRealtimeEmitterValidationIssues(
    step,
    allNodes,
    endpoint,
    WEBSOCKET_EMITTER_VALIDATION_CONFIG,
  );
}

export function isWebSocketEmitStepUnconfigured(
  step: PipelineStepDraft,
  allNodes: ValidationNodeLike[],
  endpoint?: ValidationEndpointLike,
): boolean {
  return getWebSocketEmitStepValidationIssues(step, allNodes, endpoint).length > 0;
}

/**
 * Returns human-readable validation errors for a `webrtc_emit` pipeline step
 * (missing WebRTC node/channel, missing required payload fields, empty/duplicate
 * bindings, or references to undeclared endpoint fields).
 */
export function getWebRtcEmitStepValidationIssues(
  step: ValidationStepLike,
  allNodes: ValidationNodeLike[] = [],
  endpoint?: ValidationEndpointLike,
): string[] {
  return getRealtimeEmitterValidationIssues(
    step,
    allNodes,
    endpoint,
    WEBRTC_EMITTER_VALIDATION_CONFIG,
  );
}

export function isWebRtcEmitStepUnconfigured(
  step: PipelineStepDraft,
  allNodes: ValidationNodeLike[],
  endpoint?: ValidationEndpointLike,
): boolean {
  return getWebRtcEmitStepValidationIssues(step, allNodes, endpoint).length > 0;
}

function hasUnconfiguredDeliveryPayload(
  step: PipelineStepDraft,
  bindings: StepBinding[],
): boolean {
  if (!step.clientDeliveryPayloadMapping?.trim()) {
    const payloadBinding = bindings.find((b) => {
      const arg = (b.argName || "").trim().toLowerCase();
      return arg === "payload" || arg === "message" || arg === "data";
    });
    if (payloadBinding) {
      if (!isBindingSourceConfigured(payloadBinding)) {
        return true;
      }
    } else if (bindings.length === 0) {
      return true;
    }
  }
  return bindings.some((b) => !isBindingSourceConfigured(b));
}

export function isSseStepUnconfigured(
  step: PipelineStepDraft,
  bindings: StepBinding[],
): boolean {
  const hasMappingTarget = (step.clientDeliveryTargetMappings || []).some((m) =>
    Boolean(m.targetPageId || m.pageRefNodeId || m.targetServerId),
  );
  if (
    !step.clientDeliveryTargetPageId &&
    !step.clientDeliveryPageRefNodeId &&
    !step.clientDeliveryTargetServerId &&
    !hasMappingTarget
  ) {
    return true;
  }
  return hasUnconfiguredDeliveryPayload(step, bindings);
}

export function isWebhookPushStepUnconfigured(
  step: PipelineStepDraft,
  bindings: StepBinding[],
): boolean {
  if (!step.clientDeliveryWebhookUrl?.trim() && !step.clientDeliveryTargetServerId) {
    return true;
  }
  return hasUnconfiguredDeliveryPayload(step, bindings);
}
