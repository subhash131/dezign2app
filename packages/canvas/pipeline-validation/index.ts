import type { PipelineStepDraft } from "../types";
import { collectNestedSteps } from "./bindingsAndTree";
import { getStepEndpointSourceIssues } from "./endpointContract";
import {
  isAuthVerifyStepUnconfigured,
  isDbOperationStepUnconfigured,
  isExternalCallStepUnconfigured,
  isKafkaPublishStepUnconfigured,
  isRedisOperationStepUnconfigured,
  isServiceCallStepUnconfigured,
  isStorageOperationStepUnconfigured,
  isTransformerStepUnconfigured,
} from "./step-validators/dataAndInfraSteps";
import {
  getEmailSendStepValidationIssues,
  getPaymentsOperationStepValidationIssues,
  isEmailSendStepUnconfigured,
  isPaymentsOperationStepUnconfigured,
} from "./step-validators/emailAndPaymentsSteps";
import {
  getLangGraphStepValidationIssues,
  isLangGraphStepUnconfigured,
} from "./step-validators/langGraphSteps";
import {
  getWebRtcEmitStepValidationIssues,
  getWebSocketEmitStepValidationIssues,
  isSseStepUnconfigured,
  isWebRtcEmitStepUnconfigured,
  isWebSocketEmitStepUnconfigured,
  isWebhookPushStepUnconfigured,
} from "./step-validators/realtimeSteps";
import type {
  ValidationEndpointLike,
  ValidationNodeLike,
  ValidationStepLike,
} from "./types";

export type {
  ValidationEndpointLike,
  ValidationNodeLike,
  ValidationStepLike,
} from "./types";

export {
  collectNestedSteps,
  flattenAllPipelineSteps,
  isBindingSourceConfigured,
} from "./bindingsAndTree";

export {
  endpointReferencesHeader,
  getEndpointSourceFieldError,
  getMissingEndpointHeaderFields,
  getStepEndpointSourceIssues,
  hasDeclaredEndpointHeader,
  hasEnabledAuthVerifyStep,
  hasHttpEndpointContract,
  parseStepAccessorToSource,
} from "./endpointContract";

export {
  getEmailSendStepValidationIssues,
  getPaymentsOperationStepValidationIssues,
} from "./step-validators/emailAndPaymentsSteps";

export { getLangGraphStepValidationIssues } from "./step-validators/langGraphSteps";

export {
  getWebRtcEmitStepValidationIssues,
  getWebSocketEmitStepValidationIssues,
} from "./step-validators/realtimeSteps";

/**
 * Validates if an individual pipeline step has missing / unconfigured input bindings
 * or invalid endpoint contract mappings.
 */
export function isStepInputUnconfigured(
  step: ValidationStepLike,
  allNodes: ValidationNodeLike[] = [],
  endpoint?: ValidationEndpointLike,
): boolean {
  const s = step as PipelineStepDraft;
  if (s.enabled === false) return false;
  if (s.type === "return_response") {
    return getStepEndpointSourceIssues(s, endpoint).length > 0;
  }

  // Recursively check nested steps in control flow branches
  const nested = collectNestedSteps(s);
  if (
    nested.some((child) => isStepInputUnconfigured(child, allNodes, endpoint))
  ) {
    return true;
  }

  if (s.type === "langgraph_invoke") {
    return isLangGraphStepUnconfigured(s, allNodes, endpoint);
  }
  if (s.type === "email_send") {
    return isEmailSendStepUnconfigured(s, allNodes, endpoint);
  }

  if (getStepEndpointSourceIssues(s, endpoint).length > 0) {
    return true;
  }

  const bindings = s.inputBindings || [];
  switch (s.type) {
    case "auth_verify":
      return isAuthVerifyStepUnconfigured(s);
    case "transform":
      return isTransformerStepUnconfigured(s, allNodes, bindings);
    case "db_operation":
      return isDbOperationStepUnconfigured(s, allNodes, bindings);
    case "redis_operation":
      return isRedisOperationStepUnconfigured(s, bindings);
    case "storage_operation":
      return isStorageOperationStepUnconfigured(s, bindings);
    case "kafka_publish":
      return isKafkaPublishStepUnconfigured(s, allNodes, bindings);
    case "service_call":
      return isServiceCallStepUnconfigured(s, allNodes, bindings);
    case "external_call":
      return isExternalCallStepUnconfigured(s, allNodes, bindings);
    case "sse":
      return isSseStepUnconfigured(s, bindings);
    case "webhook_push":
      return isWebhookPushStepUnconfigured(s, bindings);
    case "webrtc_emit":
      return isWebRtcEmitStepUnconfigured(s, allNodes, endpoint);
    case "websocket_emit":
      return isWebSocketEmitStepUnconfigured(s, allNodes, endpoint);
    case "payments_operation":
      return isPaymentsOperationStepUnconfigured(s, allNodes);
    default:
      return false;
  }
}

/**
 * Returns all human-readable validation issues for a pipeline step (both
 * step-specific errors and invalid/missing endpoint contract references).
 */
export function getStepValidationIssues(
  step: ValidationStepLike,
  allNodes: ValidationNodeLike[] = [],
  endpoint?: ValidationEndpointLike,
): string[] {
  const s = step as PipelineStepDraft;
  if (s.enabled === false) return [];

  switch (s.type) {
    case "email_send":
      return getEmailSendStepValidationIssues(s, allNodes, endpoint);
    case "payments_operation":
      return [
        ...getPaymentsOperationStepValidationIssues(s, allNodes),
        ...getStepEndpointSourceIssues(s, endpoint),
      ];
    case "langgraph_invoke":
      return getLangGraphStepValidationIssues(s, allNodes, endpoint);
    case "websocket_emit":
      return getWebSocketEmitStepValidationIssues(s, allNodes, endpoint);
    case "webrtc_emit":
      return getWebRtcEmitStepValidationIssues(s, allNodes, endpoint);
    default:
      return getStepEndpointSourceIssues(s, endpoint);
  }
}
