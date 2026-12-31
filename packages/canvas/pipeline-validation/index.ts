import type { PipelineStepDraft } from "../types";
import { collectNestedSteps } from "./bindingsAndTree";
import { getStepEndpointSourceIssues } from "./endpointContract";
import { getStepOutputSourceIssues } from "./stepOutputContract";
import {
  getDbOperationStepValidationIssues,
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
import {
  collectEndpointPipelineValidationIssues,
  collectNodePipelineValidationIssues,
  getReturnResponseMismatchIssue,
  isEndpointOutputSchemaMissing,
} from "./endpointAndNodeValidation";
import type {
  ValidationEdgeLike,
  ValidationEndpointLike,
  ValidationNodeLike,
  ValidationStepLike,
} from "./types";

export type {
  DeclaredSchemaPath,
  ValidationEdgeLike,
  ValidationEndpointLike,
  ValidationNodeLike,
  ValidationStepLike,
} from "./types";

export {
  getReturnResponseMismatchIssue,
  isEndpointOutputSchemaMissing,
} from "./endpointAndNodeValidation";

export {
  collectNestedSteps,
  flattenAllPipelineSteps,
  isBindingSourceConfigured,
} from "./bindingsAndTree";

export {
  AUTH_USER_FIELD_CONTRACTS,
  endpointReferencesHeader,
  getEndpointSourceFieldError,
  getMissingEndpointHeaderFields,
  getStepEndpointSourceIssues,
  hasDeclaredEndpointHeader,
  hasEnabledAuthVerifyStep,
  hasHttpEndpointContract,
  parseStepAccessorToSource,
} from "./endpointContract";

export { getDbOperationStepValidationIssues } from "./step-validators/dataAndInfraSteps";

export {
  getEmailSendStepValidationIssues,
  getPaymentsOperationStepValidationIssues,
} from "./step-validators/emailAndPaymentsSteps";

export {
  AUTH_VERIFY_OUTPUT_FIELDS,
  findPriorStepsInTree,
  getPriorStepDeclaredOutputPaths,
  getStepOutputSourceIssues,
  type DeclaredPriorStepOutputResult,
} from "./stepOutputContract";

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
  allNodes: readonly ValidationNodeLike[] = [],
  endpoint?: ValidationEndpointLike,
): boolean {
  const s = step as PipelineStepDraft;
  if (s.enabled === false) return false;
  if (s.type === "return_response") {
    return (
      getStepEndpointSourceIssues(s, endpoint).length > 0 ||
      Boolean(getReturnResponseMismatchIssue(s, endpoint))
    );
  }

  // Recursively check nested steps in control flow branches
  const nested = collectNestedSteps(s);
  if (
    nested.some((child) => isStepInputUnconfigured(child, allNodes, endpoint))
  ) {
    return true;
  }

  if (s.type === "langgraph_invoke") {
    return isLangGraphStepUnconfigured(s, allNodes as ValidationNodeLike[], endpoint);
  }
  if (s.type === "email_send") {
    return isEmailSendStepUnconfigured(s, allNodes as ValidationNodeLike[], endpoint);
  }

  if (getStepEndpointSourceIssues(s, endpoint).length > 0) {
    return true;
  }

  const bindings = s.inputBindings || [];
  const mutableNodes = allNodes as ValidationNodeLike[];
  switch (s.type) {
    case "auth_verify":
      return isAuthVerifyStepUnconfigured(s);
    case "transform":
      return isTransformerStepUnconfigured(s, mutableNodes, bindings);
    case "db_operation":
      return isDbOperationStepUnconfigured(s, mutableNodes, bindings);
    case "redis_operation":
      return isRedisOperationStepUnconfigured(s, bindings);
    case "storage_operation":
      return isStorageOperationStepUnconfigured(s, bindings);
    case "kafka_publish":
      return isKafkaPublishStepUnconfigured(s, mutableNodes, bindings);
    case "service_call":
      return isServiceCallStepUnconfigured(s, mutableNodes, bindings);
    case "external_call":
      return isExternalCallStepUnconfigured(s, mutableNodes, bindings);
    case "sse":
      return isSseStepUnconfigured(s, bindings);
    case "webhook_push":
      return isWebhookPushStepUnconfigured(s, bindings);
    case "webrtc_emit":
      return isWebRtcEmitStepUnconfigured(s, mutableNodes, endpoint);
    case "websocket_emit":
      return isWebSocketEmitStepUnconfigured(s, mutableNodes, endpoint);
    case "payments_operation":
      return isPaymentsOperationStepUnconfigured(s, mutableNodes);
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
  allNodes: readonly ValidationNodeLike[] = [],
  endpoint?: ValidationEndpointLike,
): string[] {
  const s = step as PipelineStepDraft;
  if (s.enabled === false) return [];

  const outputIssues = getStepOutputSourceIssues(s, allNodes, endpoint);
  const mutableNodes = allNodes as ValidationNodeLike[];
  let baseIssues: string[];
  switch (s.type) {
    case "email_send":
      baseIssues = getEmailSendStepValidationIssues(s, mutableNodes, endpoint);
      break;
    case "payments_operation":
      baseIssues = [
        ...getPaymentsOperationStepValidationIssues(s, mutableNodes),
        ...getStepEndpointSourceIssues(s, endpoint),
      ];
      break;
    case "langgraph_invoke":
      baseIssues = getLangGraphStepValidationIssues(s, mutableNodes, endpoint);
      break;
    case "db_operation":
      baseIssues = [
        ...getDbOperationStepValidationIssues(s, mutableNodes),
        ...getStepEndpointSourceIssues(s, endpoint),
      ];
      break;
    case "websocket_emit":
      baseIssues = getWebSocketEmitStepValidationIssues(s, mutableNodes, endpoint);
      break;
    case "webrtc_emit":
      baseIssues = getWebRtcEmitStepValidationIssues(s, mutableNodes, endpoint);
      break;
    case "return_response": {
      const responseMismatch = getReturnResponseMismatchIssue(s, endpoint);
      baseIssues = [
        ...getStepEndpointSourceIssues(s, endpoint),
        ...(responseMismatch ? [responseMismatch] : []),
      ];
      break;
    }
    default:
      baseIssues = getStepEndpointSourceIssues(s, endpoint);
      break;
  }

  return Array.from(new Set([...baseIssues, ...outputIssues]));
}

export function getEndpointPipelineValidationIssues(
  endpointOrConsumer: ValidationEndpointLike,
  serviceNodeId: string,
  allNodes: readonly ValidationNodeLike[] = [],
  allEdges: readonly ValidationEdgeLike[] = [],
): string[] {
  return collectEndpointPipelineValidationIssues(
    endpointOrConsumer,
    serviceNodeId,
    allNodes,
    allEdges,
    {
      isStepInputUnconfigured,
      getStepValidationIssues,
    },
  );
}

export function isEndpointPipelineUnconfigured(
  endpointOrConsumer: ValidationEndpointLike,
  serviceNodeId: string,
  allNodes: readonly ValidationNodeLike[] = [],
  allEdges: readonly ValidationEdgeLike[] = [],
): boolean {
  return (
    getEndpointPipelineValidationIssues(
      endpointOrConsumer,
      serviceNodeId,
      allNodes,
      allEdges,
    ).length > 0
  );
}

export function getNodePipelineValidationIssues(
  nodeId: string,
  allNodes: readonly ValidationNodeLike[] = [],
  allEdges: readonly ValidationEdgeLike[] = [],
  allEndpoints: readonly ValidationEndpointLike[] = [],
  allEvents: readonly ValidationEndpointLike[] = [],
): string[] {
  return collectNodePipelineValidationIssues(
    nodeId,
    allNodes,
    allEdges,
    allEndpoints,
    allEvents,
    {
      isStepInputUnconfigured,
      getStepValidationIssues,
    },
  );
}

export function isNodePipelineUnconfigured(
  nodeId: string,
  allNodes: readonly ValidationNodeLike[] = [],
  allEdges: readonly ValidationEdgeLike[] = [],
  allEndpoints: readonly ValidationEndpointLike[] = [],
  allEvents: readonly ValidationEndpointLike[] = [],
): boolean {
  return (
    getNodePipelineValidationIssues(
      nodeId,
      allNodes,
      allEdges,
      allEndpoints,
      allEvents,
    ).length > 0
  );
}
