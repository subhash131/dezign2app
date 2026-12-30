import type {
  BackendNodeData,
  ConditionExpr,
  ConditionOperator,
  LangGraphAgentRecord,
  LangGraphBundleRecord,
  LangGraphEdgeRecord,
  LangGraphGraphRecord,
  LangGraphNodePipelineStep,
  LangGraphNodeStepType,
  LangGraphResourceRecord,
  LangGraphSlimSummary,
  LangGraphStepRecord,
  LangGraphToolRecord,
  PipelineStep,
  PipelineStepInputBinding,
  PipelineStepInputSource,
  PipelineStepType,
  SendConfig,
  StateUpdateMode,
  StoreOperation,
  ToolImplementationMode,
  ToolReturnType,
  ToolSource,
  ToolTestCase,
} from "@workspace/canvas";
import { splitLangGraphNodeData } from "@workspace/canvas";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

function normalizeToolSource(value: string): ToolSource {
  switch (value) {
    case "mcp_server":
      return "mcp_server";
    case "api_endpoint":
      return "api_endpoint";
    case "inline":
    default:
      return "inline";
  }
}

function normalizeToolReturnType(
  value: string | undefined,
): ToolReturnType | undefined {
  switch (value) {
    case "string":
    case "object":
    case "content_blocks":
    case "command":
      return value;
    default:
      return undefined;
  }
}

function normalizeToolImplementationMode(
  value: string | undefined,
): ToolImplementationMode | undefined {
  switch (value) {
    case "pipeline":
    case "natural_language":
    case "code":
      return value;
    default:
      return undefined;
  }
}

function normalizeToolExecutionMode(
  value: string | undefined,
): "sandboxed_vm" | "disabled" | undefined {
  switch (value) {
    case "sandboxed_vm":
    case "disabled":
      return value;
    default:
      return undefined;
  }
}

function normalizeStateUpdateMode(
  value: string | undefined,
): StateUpdateMode | undefined {
  switch (value) {
    case "set":
    case "append":
    case "expression":
      return value;
    default:
      return undefined;
  }
}

function normalizeStoreOperation(value: string): StoreOperation | undefined {
  switch (value) {
    case "get":
    case "put":
    case "delete":
    case "list":
      return value;
    default:
      return undefined;
  }
}

function normalizeTestCaseKind(
  value: string | undefined,
): ToolTestCase["kind"] {
  switch (value) {
    case "auto":
    case "manual":
      return value;
    default:
      return undefined;
  }
}

function normalizeTestCaseStatus(
  value: string | undefined,
): ToolTestCase["lastStatus"] {
  switch (value) {
    case "passed":
    case "failed":
      return value;
    default:
      return undefined;
  }
}

function normalizeStepSource(raw: {
  kind: string;
  field?: string;
  stepId?: string;
  value?: string | number | boolean | null;
}): PipelineStepInputSource {
  switch (raw.kind) {
    case "req_body":
      return { kind: "req_body", field: raw.field };
    case "req_params":
      return { kind: "req_params", field: raw.field };
    case "req_query":
      return { kind: "req_query", field: raw.field };
    case "req_headers":
      return { kind: "req_headers", field: raw.field };
    case "event_headers":
      return { kind: "event_headers", field: raw.field };
    case "ws_event_meta":
      return { kind: "ws_event_meta", field: raw.field };
    case "auth":
      return { kind: "auth", field: raw.field };
    case "env":
      return { kind: "env", field: raw.field };
    case "step_output":
      return { kind: "step_output", stepId: raw.stepId || "", field: raw.field };
    case "inline":
      return {
        kind: "inline",
        value:
          raw.value === null || raw.value === undefined ? "" : raw.value,
      };
    case "state":
    default:
      return { kind: "state", field: raw.field };
  }
}

function normalizeStepBinding(raw: {
  argName: string;
  source: {
    kind: string;
    field?: string;
    stepId?: string;
    value?: string | number | boolean | null;
  };
}): PipelineStepInputBinding {
  return {
    argName: raw.argName,
    source: normalizeStepSource(raw.source),
  };
}

function normalizePipelineStepType(value: string): PipelineStepType {
  switch (value) {
    case "variable":
    case "transform":
    case "db_operation":
    case "redis_operation":
    case "storage_operation":
    case "kafka_publish":
    case "service_call":
    case "external_call":
    case "email_send":
    case "payments_operation":
    case "custom_code":
    case "return_response":
    case "condition":
    case "try_catch":
    case "switch":
    case "parallel":
    case "loop":
    case "early_return":
    case "sse":
    case "websocket_emit":
    case "webrtc_emit":
    case "webhook_push":
    case "langgraph_invoke":
    case "auth_verify":
      return value;
    default:
      return "custom_code";
  }
}

function normalizeLangGraphNodeStepType(value: string): LangGraphNodeStepType {
  switch (value) {
    case "state_updates":
    case "llm_call":
    case "transformer":
    case "tools":
    case "structured_output":
    case "middleware":
    case "streaming":
      return value;
    default:
      return normalizePipelineStepType(value);
  }
}

function normalizeDeclarationKind(
  value: string | undefined,
): "const" | "let" | "reassign" | undefined {
  switch (value) {
    case "const":
    case "let":
    case "reassign":
      return value;
    default:
      return undefined;
  }
}

function normalizeVariableOperation(
  value: string | undefined,
): "declare" | "assign" | undefined {
  switch (value) {
    case "declare":
    case "assign":
      return value;
    default:
      return undefined;
  }
}

function normalizeVariableOperator(
  value: string | undefined,
): "=" | "+=" | "-=" | "push" | undefined {
  switch (value) {
    case "=":
    case "+=":
    case "-=":
    case "push":
      return value;
    default:
      return undefined;
  }
}

function normalizeVariableMutationKind(
  value: string | undefined,
): "variable" | "property" | "array_push" | undefined {
  switch (value) {
    case "variable":
    case "property":
    case "array_push":
      return value;
    default:
      return undefined;
  }
}

function normalizePushProtocol(
  value: string | undefined,
): "sse" | "websocket" | undefined {
  switch (value) {
    case "sse":
    case "websocket":
      return value;
    default:
      return undefined;
  }
}

function normalizeEmailMode(
  value: string | undefined,
): "send" | "batch" | "reply" | undefined {
  switch (value) {
    case "send":
    case "batch":
    case "reply":
      return value;
    default:
      return undefined;
  }
}

function normalizePaymentsAction(
  value: string | undefined,
): LangGraphNodePipelineStep["paymentsAction"] {
  switch (value) {
    case "create_checkout":
    case "get_checkout":
    case "list_products":
    case "create_portal":
    case "get_customer":
    case "create_customer":
    case "get_subscription":
    case "upgrade_subscription":
    case "update_subscription":
    case "cancel_subscription":
    case "pause_subscription":
    case "resume_subscription":
    case "get_discount":
    case "create_discount":
    case "delete_discount":
    case "list_transactions":
    case "activate_license":
    case "validate_license":
    case "deactivate_license":
    case "create_credit_account":
    case "get_credit_balance":
    case "credit_account":
    case "debit_account":
    case "create_meter":
    case "record_meter_event":
      return value;
    default:
      return undefined;
  }
}

function normalizeLoopKind(
  value: string | undefined,
): "for" | "for_each" | "while" | "do_while" | undefined {
  switch (value) {
    case "for":
    case "for_each":
    case "while":
    case "do_while":
      return value;
    default:
      return undefined;
  }
}

function normalizeFailureMode(
  value: string | undefined,
): "all" | "any" | undefined {
  switch (value) {
    case "all":
    case "any":
      return value;
    default:
      return undefined;
  }
}

function normalizeConditionOperator(
  value: string | undefined,
): ConditionOperator {
  switch (value) {
    case "eq":
    case "neq":
    case "gt":
    case "gte":
    case "lt":
    case "lte":
    case "truthy":
    case "falsy":
    case "exists":
    case "not_exists":
    case "contains":
    case "starts_with":
    case "ends_with":
      return value;
    default:
      return "eq";
  }
}

type ConvexNestedStep = NonNullable<
  NonNullable<Doc<"langgraph_tools">["pipelineSteps"]>[number]["thenSteps"]
>[number];

function convertNestedStep(raw: ConvexNestedStep): PipelineStep {
  return {
    id: raw.id,
    name: raw.name || raw.label || raw.type,
    ...(raw.description !== undefined ? { description: raw.description } : {}),
    type: normalizePipelineStepType(raw.type),
    ...(raw.enabled !== undefined ? { enabled: raw.enabled } : {}),
    ...(raw.statusCode !== undefined ? { statusCode: raw.statusCode } : {}),
    ...(raw.responseMode !== undefined ? { responseMode: raw.responseMode } : {}),
    ...(raw.databaseId !== undefined ? { databaseId: raw.databaseId } : {}),
    ...(raw.tableNodeId !== undefined ? { tableNodeId: raw.tableNodeId } : {}),
    ...(raw.dbRefNodeId !== undefined ? { dbRefNodeId: raw.dbRefNodeId } : {}),
    ...(raw.externalNodeId !== undefined
      ? { externalNodeId: raw.externalNodeId }
      : {}),
    ...(raw.externalEndpointId !== undefined
      ? { externalEndpointId: raw.externalEndpointId }
      : {}),
    ...(raw.serviceId !== undefined ? { serviceId: raw.serviceId } : {}),
    ...(raw.endpointId !== undefined ? { endpointId: raw.endpointId } : {}),
    ...(raw.operationId !== undefined ? { operationId: raw.operationId } : {}),
    ...(raw.storageNodeId !== undefined
      ? { storageNodeId: raw.storageNodeId }
      : {}),
    ...(raw.bucketId !== undefined ? { bucketId: raw.bucketId } : {}),
    ...(raw.brokerNodeId !== undefined
      ? { brokerNodeId: raw.brokerNodeId }
      : {}),
    ...(raw.messagingResourceId !== undefined
      ? { messagingResourceId: raw.messagingResourceId }
      : {}),
    ...(raw.transformerNodeId !== undefined
      ? { transformerNodeId: raw.transformerNodeId }
      : {}),
    ...(raw.transformerRefNodeId !== undefined
      ? { transformerRefNodeId: raw.transformerRefNodeId }
      : {}),
    ...(raw.transformerName !== undefined
      ? { transformerName: raw.transformerName }
      : {}),
    ...(raw.inputBindings !== undefined
      ? { inputBindings: raw.inputBindings.map(normalizeStepBinding) }
      : {}),
    ...(raw.outputVariable !== undefined
      ? { outputVariable: raw.outputVariable }
      : {}),
    ...(raw.declarationKind !== undefined
      ? { declarationKind: normalizeDeclarationKind(raw.declarationKind) }
      : {}),
    ...(raw.variableOperation !== undefined
      ? { variableOperation: normalizeVariableOperation(raw.variableOperation) }
      : {}),
    ...(raw.variableDataType !== undefined
      ? { variableDataType: raw.variableDataType }
      : {}),
    ...(raw.variableSource !== undefined
      ? { variableSource: normalizeStepSource(raw.variableSource) }
      : {}),
    ...(raw.customCode !== undefined ? { customCode: raw.customCode } : {}),
  };
}

type ConvexPipelineStep = NonNullable<
  Doc<"langgraph_tools">["pipelineSteps"]
>[number];

function convertConditionExpr(
  raw: NonNullable<ConvexPipelineStep["conditionExpr"]>,
): NonNullable<LangGraphNodePipelineStep["conditionExpr"]> {
  if (raw.left) {
    return {
      left: normalizeStepSource(raw.left),
      operator: normalizeConditionOperator(raw.operator),
      ...(raw.right ? { right: normalizeStepSource(raw.right) } : {}),
    };
  }
  return {
    left: { kind: "inline", value: "" },
    operator: normalizeConditionOperator(raw.operator),
  };
}

export function convertStepPipelineStep(
  raw: ConvexPipelineStep,
): PipelineStep {
  const base = convertNestedStep(raw);
  return {
    ...base,
    ...(raw.emailNodeId !== undefined ? { emailNodeId: raw.emailNodeId } : {}),
    ...(raw.emailTemplateId !== undefined
      ? { emailTemplateId: raw.emailTemplateId }
      : {}),
    ...(raw.emailMode !== undefined
      ? { emailMode: normalizeEmailMode(raw.emailMode) }
      : {}),
    ...(raw.paymentsNodeId !== undefined
      ? { paymentsNodeId: raw.paymentsNodeId }
      : {}),
    ...(raw.paymentsAction !== undefined
      ? { paymentsAction: normalizePaymentsAction(raw.paymentsAction) }
      : {}),
    ...(raw.paymentsProductId !== undefined
      ? { paymentsProductId: raw.paymentsProductId }
      : {}),
    ...(raw.paymentsDiscountId !== undefined
      ? { paymentsDiscountId: raw.paymentsDiscountId }
      : {}),
    ...(raw.paymentsMeterId !== undefined
      ? { paymentsMeterId: raw.paymentsMeterId }
      : {}),
    ...(raw.websocketNodeId !== undefined
      ? { websocketNodeId: raw.websocketNodeId }
      : {}),
    ...(raw.websocketResourceId !== undefined
      ? { websocketResourceId: raw.websocketResourceId }
      : {}),
    ...(raw.webrtcNodeId !== undefined
      ? { webrtcNodeId: raw.webrtcNodeId }
      : {}),
    ...(raw.webrtcResourceId !== undefined
      ? { webrtcResourceId: raw.webrtcResourceId }
      : {}),
    ...(raw.runIf !== undefined ? { runIf: convertConditionExpr(raw.runIf) } : {}),
    ...(raw.functionRef !== undefined
      ? {
          functionRef: {
            name: raw.functionRef.name,
            importPath: raw.functionRef.importPath || "",
            ...(raw.functionRef.signature !== undefined
              ? { signature: raw.functionRef.signature }
              : {}),
            ...(raw.functionRef.isGlobal !== undefined
              ? { isGlobal: raw.functionRef.isGlobal }
              : {}),
          },
        }
      : {}),
    ...(raw.outputSchema !== undefined
      ? { outputSchema: raw.outputSchema }
      : {}),
    ...(raw.variableOperator !== undefined
      ? { variableOperator: normalizeVariableOperator(raw.variableOperator) }
      : {}),
    ...(raw.variablePropertyPath !== undefined
      ? { variablePropertyPath: raw.variablePropertyPath }
      : {}),
    ...(raw.variableMutationKind !== undefined
      ? {
          variableMutationKind: normalizeVariableMutationKind(
            raw.variableMutationKind,
          ),
        }
      : {}),
    ...(raw.conditionExpr !== undefined
      ? { conditionExpr: convertConditionExpr(raw.conditionExpr) }
      : {}),
    ...(raw.thenSteps !== undefined
      ? { thenSteps: raw.thenSteps.map(convertNestedStep) }
      : {}),
    ...(raw.elseSteps !== undefined
      ? { elseSteps: raw.elseSteps.map(convertNestedStep) }
      : {}),
    ...(raw.trySteps !== undefined
      ? { trySteps: raw.trySteps.map(convertNestedStep) }
      : {}),
    ...(raw.catchSteps !== undefined
      ? { catchSteps: raw.catchSteps.map(convertNestedStep) }
      : {}),
    ...(raw.switchSource !== undefined
      ? { switchSource: normalizeStepSource(raw.switchSource) }
      : {}),
    ...(raw.switchCases !== undefined
      ? {
          switchCases: raw.switchCases.map((sc) => ({
            ...(sc.id !== undefined ? { id: sc.id } : {}),
            value: sc.value,
            ...(sc.label !== undefined ? { label: sc.label } : {}),
            steps: sc.steps.map(convertNestedStep),
          })),
        }
      : {}),
    ...(raw.switchDefault !== undefined
      ? { switchDefault: raw.switchDefault.map(convertNestedStep) }
      : {}),
    ...(raw.parallelBranches !== undefined
      ? {
          parallelBranches: raw.parallelBranches.map((pb) => ({
            ...(pb.id !== undefined ? { id: pb.id } : {}),
            ...(pb.label !== undefined ? { label: pb.label } : {}),
            steps: pb.steps.map(convertNestedStep),
          })),
        }
      : {}),
    ...(raw.failureMode !== undefined
      ? { failureMode: normalizeFailureMode(raw.failureMode) }
      : {}),
    ...(raw.loopKind !== undefined
      ? { loopKind: normalizeLoopKind(raw.loopKind) }
      : {}),
    ...(raw.loopSource !== undefined
      ? { loopSource: normalizeStepSource(raw.loopSource) }
      : {}),
    ...(raw.iteratorVariable !== undefined
      ? { iteratorVariable: raw.iteratorVariable }
      : {}),
    ...(raw.loopForStart !== undefined
      ? { loopForStart: raw.loopForStart }
      : {}),
    ...(raw.loopForEnd !== undefined ? { loopForEnd: raw.loopForEnd } : {}),
    ...(raw.loopForStep !== undefined ? { loopForStep: raw.loopForStep } : {}),
    ...(raw.loopConditionExpr !== undefined
      ? { loopConditionExpr: convertConditionExpr(raw.loopConditionExpr) }
      : {}),
    ...(raw.loopMaxIterations !== undefined
      ? { loopMaxIterations: raw.loopMaxIterations }
      : {}),
    ...(raw.loopBody !== undefined
      ? { loopBody: raw.loopBody.map(convertNestedStep) }
      : {}),
  };
}

export function convertConvexPipelineStep(
  raw: ConvexPipelineStep,
): LangGraphNodePipelineStep {
  const base = convertNestedStep(raw);
  return {
    ...base,
    ...(raw.label !== undefined ? { label: raw.label } : {}),
    type: normalizeLangGraphNodeStepType(raw.type),
    ...(raw.emailNodeId !== undefined ? { emailNodeId: raw.emailNodeId } : {}),
    ...(raw.emailTemplateId !== undefined
      ? { emailTemplateId: raw.emailTemplateId }
      : {}),
    ...(raw.emailMode !== undefined
      ? { emailMode: normalizeEmailMode(raw.emailMode) }
      : {}),
    ...(raw.paymentsNodeId !== undefined
      ? { paymentsNodeId: raw.paymentsNodeId }
      : {}),
    ...(raw.paymentsAction !== undefined
      ? { paymentsAction: normalizePaymentsAction(raw.paymentsAction) }
      : {}),
    ...(raw.paymentsProductId !== undefined
      ? { paymentsProductId: raw.paymentsProductId }
      : {}),
    ...(raw.paymentsDiscountId !== undefined
      ? { paymentsDiscountId: raw.paymentsDiscountId }
      : {}),
    ...(raw.paymentsMeterId !== undefined
      ? { paymentsMeterId: raw.paymentsMeterId }
      : {}),
    ...(raw.websocketNodeId !== undefined
      ? { websocketNodeId: raw.websocketNodeId }
      : {}),
    ...(raw.websocketResourceId !== undefined
      ? { websocketResourceId: raw.websocketResourceId }
      : {}),
    ...(raw.webrtcNodeId !== undefined
      ? { webrtcNodeId: raw.webrtcNodeId }
      : {}),
    ...(raw.webrtcResourceId !== undefined
      ? { webrtcResourceId: raw.webrtcResourceId }
      : {}),
    ...(raw.runIf !== undefined ? { runIf: convertConditionExpr(raw.runIf) } : {}),
    ...(raw.functionRef !== undefined
      ? {
          functionRef: {
            name: raw.functionRef.name,
            importPath: raw.functionRef.importPath || "",
            ...(raw.functionRef.signature !== undefined
              ? { signature: raw.functionRef.signature }
              : {}),
            ...(raw.functionRef.isGlobal !== undefined
              ? { isGlobal: raw.functionRef.isGlobal }
              : {}),
          },
        }
      : {}),
    ...(raw.outputSchema !== undefined
      ? { outputSchema: raw.outputSchema }
      : {}),
    ...(raw.transformerRef !== undefined
      ? { transformerRef: raw.transformerRef }
      : {}),
    ...(raw.systemPrompt !== undefined
      ? { systemPrompt: raw.systemPrompt }
      : {}),
    ...(raw.pushProtocol !== undefined
      ? { pushProtocol: normalizePushProtocol(raw.pushProtocol) }
      : {}),
    ...(raw.llmConfig !== undefined ? { llmConfig: raw.llmConfig } : {}),
    ...(raw.variableOperator !== undefined
      ? { variableOperator: normalizeVariableOperator(raw.variableOperator) }
      : {}),
    ...(raw.variablePropertyPath !== undefined
      ? { variablePropertyPath: raw.variablePropertyPath }
      : {}),
    ...(raw.variableMutationKind !== undefined
      ? {
          variableMutationKind: normalizeVariableMutationKind(
            raw.variableMutationKind,
          ),
        }
      : {}),
    ...(raw.conditionExpr !== undefined
      ? { conditionExpr: convertConditionExpr(raw.conditionExpr) }
      : {}),
    ...(raw.thenSteps !== undefined
      ? { thenSteps: raw.thenSteps.map(convertNestedStep) }
      : {}),
    ...(raw.elseSteps !== undefined
      ? { elseSteps: raw.elseSteps.map(convertNestedStep) }
      : {}),
    ...(raw.trySteps !== undefined
      ? { trySteps: raw.trySteps.map(convertNestedStep) }
      : {}),
    ...(raw.catchSteps !== undefined
      ? { catchSteps: raw.catchSteps.map(convertNestedStep) }
      : {}),
    ...(raw.switchSource !== undefined
      ? { switchSource: normalizeStepSource(raw.switchSource) }
      : {}),
    ...(raw.switchCases !== undefined
      ? {
          switchCases: raw.switchCases.map((sc) => ({
            ...(sc.id !== undefined ? { id: sc.id } : {}),
            value: sc.value,
            ...(sc.label !== undefined ? { label: sc.label } : {}),
            steps: sc.steps.map(convertNestedStep),
          })),
        }
      : {}),
    ...(raw.switchDefault !== undefined
      ? { switchDefault: raw.switchDefault.map(convertNestedStep) }
      : {}),
    ...(raw.parallelBranches !== undefined
      ? {
          parallelBranches: raw.parallelBranches.map((pb) => ({
            ...(pb.id !== undefined ? { id: pb.id } : {}),
            ...(pb.label !== undefined ? { label: pb.label } : {}),
            steps: pb.steps.map(convertNestedStep),
          })),
        }
      : {}),
    ...(raw.failureMode !== undefined
      ? { failureMode: normalizeFailureMode(raw.failureMode) }
      : {}),
    ...(raw.loopKind !== undefined
      ? { loopKind: normalizeLoopKind(raw.loopKind) }
      : {}),
    ...(raw.loopSource !== undefined
      ? { loopSource: normalizeStepSource(raw.loopSource) }
      : {}),
    ...(raw.iteratorVariable !== undefined
      ? { iteratorVariable: raw.iteratorVariable }
      : {}),
    ...(raw.loopForStart !== undefined
      ? { loopForStart: raw.loopForStart }
      : {}),
    ...(raw.loopForEnd !== undefined ? { loopForEnd: raw.loopForEnd } : {}),
    ...(raw.loopForStep !== undefined ? { loopForStep: raw.loopForStep } : {}),
    ...(raw.loopConditionExpr !== undefined
      ? { loopConditionExpr: convertConditionExpr(raw.loopConditionExpr) }
      : {}),
    ...(raw.loopMaxIterations !== undefined
      ? { loopMaxIterations: raw.loopMaxIterations }
      : {}),
    ...(raw.loopBody !== undefined
      ? { loopBody: raw.loopBody.map(convertNestedStep) }
      : {}),
  };
}

export function convexGraphDocToRecord(
  doc: Doc<"langgraph_graphs">,
): LangGraphGraphRecord {
  const { _id, _creationTime, projectId: _pid, ...rest } = doc;
  void _id;
  void _creationTime;
  void _pid;
  return rest;
}

export function convexToolDocToRecord(
  doc: Doc<"langgraph_tools">,
): LangGraphToolRecord {
  return {
    nodeId: doc.nodeId,
    id: doc.toolId,
    toolId: doc.toolId,
    ...(doc.label !== undefined ? { label: doc.label } : {}),
    name: doc.name,
    description: doc.description,
    source: normalizeToolSource(doc.source),
    ...(doc.inputSchema !== undefined ? { inputSchema: doc.inputSchema } : {}),
    ...(doc.inputFields !== undefined ? { inputFields: doc.inputFields } : {}),
    ...(doc.endpointUrl !== undefined ? { endpointUrl: doc.endpointUrl } : {}),
    ...(doc.mcpConnectionId !== undefined
      ? { mcpConnectionId: doc.mcpConnectionId }
      : {}),
    ...(doc.remoteToolName !== undefined
      ? { remoteToolName: doc.remoteToolName }
      : {}),
    ...(doc.returnDirect !== undefined
      ? { returnDirect: doc.returnDirect }
      : {}),
    ...(doc.returnType !== undefined
      ? { returnType: normalizeToolReturnType(doc.returnType) }
      : {}),
    ...(doc.outputSchema !== undefined
      ? { outputSchema: doc.outputSchema }
      : {}),
    ...(doc.outputFields !== undefined
      ? { outputFields: doc.outputFields }
      : {}),
    ...(doc.returnBinding !== undefined
      ? { returnBinding: normalizeStepBinding(doc.returnBinding) }
      : {}),
    ...(doc.commandConfig !== undefined
      ? {
          commandConfig: {
            stateUpdates: doc.commandConfig.stateUpdates.map((u) => ({
              channelKey: u.channelKey,
              ...(u.mode !== undefined
                ? { mode: normalizeStateUpdateMode(u.mode) }
                : {}),
              ...(u.value !== undefined ? { value: u.value } : {}),
            })),
          },
        }
      : {}),
    ...(doc.functionBody !== undefined
      ? { functionBody: doc.functionBody }
      : {}),
    ...(doc.implementationMode !== undefined
      ? {
          implementationMode: normalizeToolImplementationMode(
            doc.implementationMode,
          ),
        }
      : {}),
    ...(doc.prompt !== undefined ? { prompt: doc.prompt } : {}),
    ...(doc.pipelineSteps !== undefined
      ? { pipelineSteps: doc.pipelineSteps.map(convertConvexPipelineStep) }
      : {}),
    ...(doc.executionMode !== undefined
      ? { executionMode: normalizeToolExecutionMode(doc.executionMode) }
      : {}),
    ...(doc.headless !== undefined ? { headless: doc.headless } : {}),
    ...(doc.contextAccess !== undefined
      ? { contextAccess: doc.contextAccess }
      : {}),
    ...(doc.storeAccess !== undefined
      ? {
          storeAccess: {
            ...(doc.storeAccess.enabled !== undefined
              ? { enabled: doc.storeAccess.enabled }
              : {}),
            ...(doc.storeAccess.namespace !== undefined
              ? { namespace: doc.storeAccess.namespace }
              : {}),
            ...(doc.storeAccess.operations !== undefined
              ? {
                  operations: doc.storeAccess.operations
                    .map(normalizeStoreOperation)
                    .filter((op): op is StoreOperation => op !== undefined),
                }
              : {}),
          },
        }
      : {}),
    ...(doc.streamWriter !== undefined
      ? { streamWriter: doc.streamWriter }
      : {}),
    ...(doc.errorHandling !== undefined
      ? { errorHandling: doc.errorHandling }
      : {}),
    ...(doc.testCases !== undefined
      ? {
          testCases: doc.testCases.map((tc) => ({
            id: tc.id,
            name: tc.name,
            ...(tc.kind !== undefined
              ? { kind: normalizeTestCaseKind(tc.kind) }
              : {}),
            ...(tc.description !== undefined
              ? { description: tc.description }
              : {}),
            ...(tc.rawInputJson !== undefined
              ? { rawInputJson: tc.rawInputJson }
              : {}),
            ...(tc.expectedOutput !== undefined
              ? { expectedOutput: tc.expectedOutput }
              : {}),
            ...(tc.expectError !== undefined
              ? { expectError: tc.expectError }
              : {}),
            ...(tc.lastStatus !== undefined
              ? { lastStatus: normalizeTestCaseStatus(tc.lastStatus) }
              : {}),
            ...(tc.lastOutput !== undefined
              ? { lastOutput: tc.lastOutput }
              : {}),
            ...(tc.lastError !== undefined ? { lastError: tc.lastError } : {}),
            ...(tc.lastRunAt !== undefined ? { lastRunAt: tc.lastRunAt } : {}),
          })),
        }
      : {}),
    ...(doc.position !== undefined ? { position: doc.position } : {}),
    updatedAt: doc.updatedAt,
  };
}

export function convexAgentDocToRecord(
  doc: Doc<"langgraph_agents">,
): LangGraphAgentRecord {
  return {
    nodeId: doc.nodeId,
    id: doc.agentId,
    agentId: doc.agentId,
    name: doc.name,
    ...(doc.systemPrompt !== undefined
      ? { systemPrompt: doc.systemPrompt }
      : {}),
    ...(doc.llmNodeId !== undefined ? { llmNodeId: doc.llmNodeId } : {}),
    ...(doc.modelConfig !== undefined ? { modelConfig: doc.modelConfig } : {}),
    ...(doc.llmConfig !== undefined ? { llmConfig: doc.llmConfig } : {}),
    ...(doc.stateUpdatesConfig !== undefined
      ? { stateUpdatesConfig: doc.stateUpdatesConfig }
      : {}),
    ...(doc.middlewareConfig !== undefined
      ? { middlewareConfig: doc.middlewareConfig }
      : {}),
    ...(doc.streamConfig !== undefined
      ? { streamConfig: doc.streamConfig }
      : {}),
    ...(doc.trackTokenUsage !== undefined
      ? { trackTokenUsage: doc.trackTokenUsage }
      : {}),
    ...(doc.langGraphTrackTokenUsage !== undefined
      ? { langGraphTrackTokenUsage: doc.langGraphTrackTokenUsage }
      : {}),
    ...(doc.responseFormat !== undefined
      ? { responseFormat: doc.responseFormat }
      : {}),
    ...(doc.memoryConfig !== undefined
      ? { memoryConfig: doc.memoryConfig }
      : {}),
    ...(doc.stateUpdates !== undefined
      ? { stateUpdates: doc.stateUpdates }
      : {}),
    ...(doc.customCode !== undefined
      ? { customCode: { body: doc.customCode.body ?? "" } }
      : {}),
    ...(doc.nodeSteps !== undefined
      ? { nodeSteps: doc.nodeSteps.map(normalizeLangGraphNodeStepType) }
      : {}),
    ...(doc.pipelineSteps !== undefined
      ? { pipelineSteps: doc.pipelineSteps.map(convertConvexPipelineStep) }
      : {}),
    ...(doc.tools !== undefined ? { tools: doc.tools } : {}),
    ...(doc.middleware !== undefined ? { middleware: doc.middleware } : {}),
    ...(doc.transformers !== undefined
      ? { transformers: doc.transformers }
      : {}),
    ...(doc.memory !== undefined ? { memory: doc.memory } : {}),
    ...(doc.position !== undefined ? { position: doc.position } : {}),
    updatedAt: doc.updatedAt,
  };
}

export function convexResourceDocToRecord(
  doc: Doc<"langgraph_resources">,
): LangGraphResourceRecord {
  return {
    nodeId: doc.nodeId,
    resourceId: doc.resourceId,
    kind: doc.kind,
    ...(doc.label !== undefined ? { label: doc.label } : {}),
    ...(doc.position !== undefined ? { position: doc.position } : {}),
    payload: doc.payload,
    updatedAt: doc.updatedAt,
  };
}

export function convexStepDocToRecord(
  doc: Doc<"canvas_backend_langgraph_steps">,
): LangGraphStepRecord {
  return {
    nodeId: doc.nodeId,
    id: doc.stepId,
    stepId: doc.stepId,
    name: doc.name,
    type: doc.type,
    ...(doc.modelConfig !== undefined ? { modelConfig: doc.modelConfig } : {}),
    ...(doc.humanGateConfig !== undefined
      ? { humanGateConfig: doc.humanGateConfig }
      : {}),
    ...(doc.interruptConfig !== undefined
      ? { interruptConfig: doc.interruptConfig }
      : {}),
    ...(doc.customCode !== undefined
      ? {
          customCode: {
            body: doc.customCode.body,
            timeoutMs: doc.customCode.timeoutMs ?? 1000,
            memoryLimitMb: doc.customCode.memoryLimitMb ?? 128,
          },
        }
      : {}),
    ...(doc.routerConfig !== undefined
      ? { routerConfig: doc.routerConfig }
      : {}),
    ...(doc.tools !== undefined ? { tools: doc.tools } : {}),
    ...(doc.transformers !== undefined
      ? { transformers: doc.transformers }
      : {}),
    ...(doc.retryPolicy !== undefined ? { retryPolicy: doc.retryPolicy } : {}),
    ...(doc.transformerNodeId !== undefined
      ? { transformerNodeId: doc.transformerNodeId }
      : {}),
    ...(doc.transformerRef !== undefined
      ? { transformerRef: doc.transformerRef }
      : {}),
    ...(doc.functionRef !== undefined
      ? {
          functionRef: {
            name: doc.functionRef.name,
            ...(doc.functionRef.importPath !== undefined
              ? { importPath: doc.functionRef.importPath }
              : {}),
          },
        }
      : {}),
    ...(doc.inputBindings !== undefined
      ? { inputBindings: doc.inputBindings.map(normalizeStepBinding) }
      : {}),
    ...(doc.outputVariable !== undefined
      ? { outputVariable: doc.outputVariable }
      : {}),
    ...(doc.outputSchema !== undefined
      ? { outputSchema: doc.outputSchema }
      : {}),
    ...(doc.pipelineSteps !== undefined
      ? { pipelineSteps: doc.pipelineSteps.map(convertStepPipelineStep) }
      : {}),
    ...(doc.stateUpdates !== undefined
      ? { stateUpdates: doc.stateUpdates }
      : {}),
    ...(doc.position !== undefined ? { position: doc.position } : {}),
    ...(doc.updatedAt !== undefined ? { updatedAt: doc.updatedAt } : {}),
  };
}

function normalizeBatchErrorPolicy(
  value: string | undefined,
): SendConfig["batchErrorPolicy"] {
  switch (value) {
    case "ignore_failures":
    case "collect_errors":
    case "fail_fast":
    default:
      return "fail_fast";
  }
}

export function convexEdgeDocToRecord(
  doc: Doc<"canvas_backend_langgraph_edges">,
): LangGraphEdgeRecord {
  return {
    nodeId: doc.nodeId,
    id: doc.edgeId,
    edgeId: doc.edgeId,
    source: doc.source,
    ...(doc.sourceHandle !== undefined
      ? { sourceHandle: doc.sourceHandle }
      : {}),
    ...(doc.targetHandle !== undefined
      ? { targetHandle: doc.targetHandle }
      : {}),
    targets: doc.targets,
    ...(doc.condition !== undefined ? { condition: doc.condition } : {}),
    ...(doc.isDefault !== undefined ? { isDefault: doc.isDefault } : {}),
    ...(doc.sendConfig !== undefined
      ? {
          sendConfig: {
            enabled: doc.sendConfig.enabled ?? false,
            itemsField: doc.sendConfig.itemsField ?? "",
            itemTarget: doc.sendConfig.itemTarget ?? {
              id: "",
              kind: "step",
            },
            joinStepId: doc.sendConfig.joinStepId ?? "",
            batchErrorPolicy: normalizeBatchErrorPolicy(
              doc.sendConfig.batchErrorPolicy,
            ),
          },
        }
      : {}),
    ...(doc.updatedAt !== undefined ? { updatedAt: doc.updatedAt } : {}),
  };
}

export function buildLangGraphBundlesByNodeId(params: {
  graphs: Doc<"langgraph_graphs">[];
  tools: Doc<"langgraph_tools">[];
  agents: Doc<"langgraph_agents">[];
  resources: Doc<"langgraph_resources">[];
  steps: Doc<"canvas_backend_langgraph_steps">[];
  edges: Doc<"canvas_backend_langgraph_edges">[];
}): Record<string, LangGraphBundleRecord> {
  const map: Record<string, LangGraphBundleRecord> = {};
  const ensure = (nodeId: string): LangGraphBundleRecord => {
    const existing = map[nodeId];
    if (existing) return existing;
    const created: LangGraphBundleRecord = {
      nodeId,
      tools: [],
      agents: [],
      resources: [],
      steps: [],
      edges: [],
    };
    map[nodeId] = created;
    return created;
  };

  for (const g of params.graphs) {
    ensure(g.nodeId).graph = convexGraphDocToRecord(g);
  }
  for (const t of params.tools) {
    ensure(t.nodeId).tools.push(convexToolDocToRecord(t));
  }
  for (const a of params.agents) {
    ensure(a.nodeId).agents.push(convexAgentDocToRecord(a));
  }
  for (const r of params.resources) {
    ensure(r.nodeId).resources.push(convexResourceDocToRecord(r));
  }
  for (const s of params.steps) {
    ensure(s.nodeId).steps.push(convexStepDocToRecord(s));
  }
  for (const e of params.edges) {
    ensure(e.nodeId).edges.push(convexEdgeDocToRecord(e));
  }

  return map;
}

export function buildLangGraphSlimSummariesByNodeId(params: {
  graphs: Doc<"langgraph_graphs">[];
  steps: Doc<"canvas_backend_langgraph_steps">[];
  agents: Doc<"langgraph_agents">[];
}): Record<string, LangGraphSlimSummary> {
  const map: Record<string, LangGraphSlimSummary> = {};
  const ensure = (nodeId: string): LangGraphSlimSummary => {
    const existing = map[nodeId];
    if (existing) return existing;
    const created: LangGraphSlimSummary = {
      nodeId,
      summarySteps: [],
      summaryAgents: [],
    };
    map[nodeId] = created;
    return created;
  };

  for (const g of params.graphs) {
    const target = ensure(g.nodeId);
    target.inputChannels = g.inputChannels;
    target.stateChannels = g.stateChannels;
    target.outputChannels = g.outputChannels;
    target.memoryConfig = g.memoryConfig;
  }

  for (const s of params.steps) {
    ensure(s.nodeId).summarySteps.push({
      id: s.stepId,
      name: s.name,
      type: s.type,
      hasUpdates: Boolean(s.stateUpdates && s.stateUpdates.length > 0),
    });
  }

  for (const a of params.agents) {
    ensure(a.nodeId).summaryAgents.push({
      id: a.agentId,
      name: a.name,
      hasUpdates: Boolean(a.stateUpdates && a.stateUpdates.length > 0),
      ...(a.responseFormat ? { responseFormat: a.responseFormat } : {}),
    });
  }

  return map;
}

type ConvexInputChannel = Doc<"langgraph_graphs">["inputChannels"][number];
type ConvexStateChannel = Doc<"langgraph_graphs">["stateChannels"][number];
type ConvexDefaultValue = ConvexInputChannel["defaultValue"];

function toConvexDefaultValue(
  value:
    | string
    | number
    | boolean
    | null
    | string[]
    | Record<string, string | number | boolean>
    | undefined,
): ConvexDefaultValue {
  if (value === undefined || value === null) return undefined;
  return value;
}

function toConvexInputSource(source: PipelineStepInputSource): {
  kind: string;
  field?: string;
  stepId?: string;
  value?: string | number | boolean | null;
} {
  switch (source.kind) {
    case "step_output":
      return {
        kind: source.kind,
        stepId: source.stepId,
        ...(source.field !== undefined ? { field: source.field } : {}),
      };
    case "inline":
      return { kind: source.kind, value: source.value };
    default:
      return {
        kind: source.kind,
        ...(source.field !== undefined ? { field: source.field } : {}),
      };
  }
}

function toConvexConditionExpr(
  expr: ConditionExpr | undefined,
): ConvexPipelineStep["conditionExpr"] {
  if (!expr) return undefined;
  if ("left" in expr) {
    return {
      left: toConvexInputSource(expr.left),
      operator: expr.operator,
      ...(expr.right !== undefined
        ? { right: toConvexInputSource(expr.right) }
        : {}),
    };
  }
  if ("and" in expr) {
    return {
      and: expr.and.map((sub) => ({
        operator: "operator" in sub ? sub.operator : undefined,
      })),
    };
  }
  if ("or" in expr) {
    return {
      or: expr.or.map((sub) => ({
        operator: "operator" in sub ? sub.operator : undefined,
      })),
    };
  }
  return undefined;
}

function toConvexNestedStep(
  step: LangGraphNodePipelineStep | PipelineStep,
): ConvexNestedStep {
  return {
    id: step.id,
    ...(step.name !== undefined ? { name: step.name } : {}),
    ...("label" in step && typeof step.label === "string"
      ? { label: step.label }
      : {}),
    ...(step.description !== undefined
      ? { description: step.description }
      : {}),
    type: step.type,
    ...(step.enabled !== undefined ? { enabled: step.enabled } : {}),
    ...(step.statusCode !== undefined ? { statusCode: step.statusCode } : {}),
    ...(step.responseMode !== undefined
      ? { responseMode: step.responseMode }
      : {}),
    ...(step.databaseId !== undefined ? { databaseId: step.databaseId } : {}),
    ...(step.tableNodeId !== undefined
      ? { tableNodeId: step.tableNodeId }
      : {}),
    ...(step.dbRefNodeId !== undefined
      ? { dbRefNodeId: step.dbRefNodeId }
      : {}),
    ...(step.externalNodeId !== undefined
      ? { externalNodeId: step.externalNodeId }
      : {}),
    ...(step.externalEndpointId !== undefined
      ? { externalEndpointId: step.externalEndpointId }
      : {}),
    ...(step.serviceId !== undefined ? { serviceId: step.serviceId } : {}),
    ...(step.endpointId !== undefined ? { endpointId: step.endpointId } : {}),
    ...(step.operationId !== undefined
      ? { operationId: step.operationId }
      : {}),
    ...(step.storageNodeId !== undefined
      ? { storageNodeId: step.storageNodeId }
      : {}),
    ...(step.bucketId !== undefined ? { bucketId: step.bucketId } : {}),
    ...(step.brokerNodeId !== undefined
      ? { brokerNodeId: step.brokerNodeId }
      : {}),
    ...(step.messagingResourceId !== undefined
      ? { messagingResourceId: step.messagingResourceId }
      : {}),
    ...(step.transformerNodeId !== undefined
      ? { transformerNodeId: step.transformerNodeId }
      : {}),
    ...(step.transformerRefNodeId !== undefined
      ? { transformerRefNodeId: step.transformerRefNodeId }
      : {}),
    ...(step.transformerName !== undefined
      ? { transformerName: step.transformerName }
      : {}),
    ...(step.inputBindings !== undefined
      ? {
          inputBindings: step.inputBindings.map((b) => ({
            argName: b.argName,
            source: toConvexInputSource(b.source),
          })),
        }
      : {}),
    ...(step.outputVariable !== undefined
      ? { outputVariable: step.outputVariable }
      : {}),
    ...(step.declarationKind !== undefined
      ? { declarationKind: step.declarationKind }
      : {}),
    ...(step.variableOperation !== undefined
      ? { variableOperation: step.variableOperation }
      : {}),
    ...(step.variableDataType !== undefined
      ? { variableDataType: step.variableDataType }
      : {}),
    ...(step.variableSource !== undefined
      ? { variableSource: toConvexInputSource(step.variableSource) }
      : {}),
    ...(step.customCode !== undefined ? { customCode: step.customCode } : {}),
  };
}

function toConvexPipelineStep(
  step: LangGraphNodePipelineStep | PipelineStep,
): ConvexPipelineStep {
  const base = toConvexNestedStep(step);
  return {
    ...base,
    ...(step.emailNodeId !== undefined
      ? { emailNodeId: step.emailNodeId }
      : {}),
    ...(step.emailTemplateId !== undefined
      ? { emailTemplateId: step.emailTemplateId }
      : {}),
    ...(step.emailMode !== undefined ? { emailMode: step.emailMode } : {}),
    ...(step.paymentsNodeId !== undefined
      ? { paymentsNodeId: step.paymentsNodeId }
      : {}),
    ...(step.paymentsAction !== undefined
      ? { paymentsAction: step.paymentsAction }
      : {}),
    ...(step.paymentsProductId !== undefined
      ? { paymentsProductId: step.paymentsProductId }
      : {}),
    ...(step.paymentsDiscountId !== undefined
      ? { paymentsDiscountId: step.paymentsDiscountId }
      : {}),
    ...(step.paymentsMeterId !== undefined
      ? { paymentsMeterId: step.paymentsMeterId }
      : {}),
    ...(step.websocketNodeId !== undefined
      ? { websocketNodeId: step.websocketNodeId }
      : {}),
    ...(step.websocketResourceId !== undefined
      ? { websocketResourceId: step.websocketResourceId }
      : {}),
    ...(step.webrtcNodeId !== undefined
      ? { webrtcNodeId: step.webrtcNodeId }
      : {}),
    ...(step.webrtcResourceId !== undefined
      ? { webrtcResourceId: step.webrtcResourceId }
      : {}),
    ...(step.runIf !== undefined
      ? { runIf: toConvexConditionExpr(step.runIf) }
      : {}),
    ...(step.functionRef !== undefined
      ? {
          functionRef: {
            name: step.functionRef.name,
            ...(step.functionRef.importPath !== undefined
              ? { importPath: step.functionRef.importPath }
              : {}),
            ...(step.functionRef.signature !== undefined
              ? { signature: step.functionRef.signature }
              : {}),
            ...(step.functionRef.isGlobal !== undefined
              ? { isGlobal: step.functionRef.isGlobal }
              : {}),
          },
        }
      : {}),
    ...(step.outputSchema !== undefined
      ? { outputSchema: step.outputSchema }
      : {}),
    ...("transformerRef" in step && typeof step.transformerRef === "string"
      ? { transformerRef: step.transformerRef }
      : {}),
    ...("systemPrompt" in step && typeof step.systemPrompt === "string"
      ? { systemPrompt: step.systemPrompt }
      : {}),
    ...("pushProtocol" in step && typeof step.pushProtocol === "string"
      ? { pushProtocol: step.pushProtocol }
      : {}),
    ...("llmConfig" in step && step.llmConfig !== undefined
      ? { llmConfig: step.llmConfig }
      : {}),
    ...(step.variableOperator !== undefined
      ? { variableOperator: step.variableOperator }
      : {}),
    ...(step.variablePropertyPath !== undefined
      ? { variablePropertyPath: step.variablePropertyPath }
      : {}),
    ...(step.variableMutationKind !== undefined
      ? { variableMutationKind: step.variableMutationKind }
      : {}),
    ...(step.conditionExpr !== undefined
      ? { conditionExpr: toConvexConditionExpr(step.conditionExpr) }
      : {}),
    ...(step.thenSteps !== undefined
      ? { thenSteps: step.thenSteps.map(toConvexNestedStep) }
      : {}),
    ...(step.elseSteps !== undefined
      ? { elseSteps: step.elseSteps.map(toConvexNestedStep) }
      : {}),
    ...(step.trySteps !== undefined
      ? { trySteps: step.trySteps.map(toConvexNestedStep) }
      : {}),
    ...(step.catchSteps !== undefined
      ? { catchSteps: step.catchSteps.map(toConvexNestedStep) }
      : {}),
    ...(step.switchSource !== undefined
      ? { switchSource: toConvexInputSource(step.switchSource) }
      : {}),
    ...(step.switchCases !== undefined
      ? {
          switchCases: step.switchCases.map((sc) => ({
            ...(sc.id !== undefined ? { id: sc.id } : {}),
            value: sc.value,
            ...(sc.label !== undefined ? { label: sc.label } : {}),
            steps: sc.steps.map(toConvexNestedStep),
          })),
        }
      : {}),
    ...(step.switchDefault !== undefined
      ? { switchDefault: step.switchDefault.map(toConvexNestedStep) }
      : {}),
    ...(step.parallelBranches !== undefined
      ? {
          parallelBranches: step.parallelBranches.map((pb) => ({
            ...(pb.id !== undefined ? { id: pb.id } : {}),
            ...(pb.label !== undefined ? { label: pb.label } : {}),
            steps: pb.steps.map(toConvexNestedStep),
          })),
        }
      : {}),
    ...(step.failureMode !== undefined
      ? { failureMode: step.failureMode }
      : {}),
    ...(step.loopKind !== undefined ? { loopKind: step.loopKind } : {}),
    ...(step.loopSource !== undefined
      ? { loopSource: toConvexInputSource(step.loopSource) }
      : {}),
    ...(step.iteratorVariable !== undefined
      ? { iteratorVariable: step.iteratorVariable }
      : {}),
    ...(step.loopForStart !== undefined
      ? { loopForStart: step.loopForStart }
      : {}),
    ...(step.loopForEnd !== undefined ? { loopForEnd: step.loopForEnd } : {}),
    ...(step.loopForStep !== undefined
      ? { loopForStep: step.loopForStep }
      : {}),
    ...(step.loopConditionExpr !== undefined
      ? { loopConditionExpr: toConvexConditionExpr(step.loopConditionExpr) }
      : {}),
    ...(step.loopMaxIterations !== undefined
      ? { loopMaxIterations: step.loopMaxIterations }
      : {}),
    ...(step.loopBody !== undefined
      ? { loopBody: step.loopBody.map(toConvexNestedStep) }
      : {}),
  };
}

function toConvexInputChannel(
  ch: LangGraphGraphRecord["inputChannels"][number],
): ConvexInputChannel {
  return {
    ...(ch.id !== undefined ? { id: ch.id } : {}),
    key: ch.key,
    type: ch.type,
    ...(ch.required !== undefined ? { required: ch.required } : {}),
    ...(ch.description !== undefined ? { description: ch.description } : {}),
    ...(ch.defaultValue !== undefined
      ? { defaultValue: toConvexDefaultValue(ch.defaultValue) }
      : {}),
    ...(ch.source !== undefined ? { source: ch.source } : {}),
    ...(ch.stateChannelKey !== undefined
      ? { stateChannelKey: ch.stateChannelKey }
      : {}),
    ...(ch.transition !== undefined ? { transition: ch.transition } : {}),
    ...(ch.reducerAction !== undefined
      ? { reducerAction: ch.reducerAction }
      : {}),
    ...(ch.transformerRef !== undefined
      ? { transformerRef: ch.transformerRef }
      : {}),
  };
}

function toConvexStateChannel(
  ch: LangGraphGraphRecord["stateChannels"][number],
): ConvexStateChannel {
  return {
    key: ch.key,
    type: ch.type,
    reducer: ch.reducer,
    ...(ch.description !== undefined ? { description: ch.description } : {}),
    ...(ch.defaultValue !== undefined
      ? { defaultValue: toConvexDefaultValue(ch.defaultValue) }
      : {}),
    ...(ch.customReducerCode !== undefined
      ? { customReducerCode: ch.customReducerCode }
      : {}),
    ...(ch.packageImports !== undefined
      ? { packageImports: ch.packageImports }
      : {}),
    ...(ch.customTypeId !== undefined
      ? { customTypeId: ch.customTypeId }
      : {}),
    ...(ch.customTypeName !== undefined
      ? { customTypeName: ch.customTypeName }
      : {}),
    ...(ch.customTypeSchema !== undefined
      ? { customTypeSchema: ch.customTypeSchema }
      : {}),
  };
}

function toConvexEdgeCondition(
  cond: LangGraphEdgeRecord["condition"],
): Doc<"canvas_backend_langgraph_edges">["condition"] {
  if (!cond) return undefined;
  const rawVal = cond.value;
  const scalarVal =
    typeof rawVal === "string" ||
    typeof rawVal === "number" ||
    typeof rawVal === "boolean" ||
    rawVal === null
      ? rawVal
      : undefined;
  return {
    ...(cond.field !== undefined ? { field: cond.field } : {}),
    ...(cond.operator !== undefined ? { operator: cond.operator } : {}),
    ...(scalarVal !== undefined ? { value: scalarVal } : {}),
  };
}

function toConvexResponseFormat(
  rf: LangGraphAgentRecord["responseFormat"],
): Doc<"langgraph_agents">["responseFormat"] {
  if (!rf) return undefined;
  const schemaType =
    rf.schemaType === "json_schema" ||
    rf.schemaType === "zod" ||
    rf.schemaType === "standard_schema"
      ? rf.schemaType
      : undefined;
  return {
    ...(rf.enabled !== undefined ? { enabled: rf.enabled } : {}),
    ...(rf.strategy !== undefined ? { strategy: rf.strategy } : {}),
    ...(schemaType !== undefined ? { schemaType } : {}),
    ...(rf.schemaName !== undefined ? { schemaName: rf.schemaName } : {}),
    ...(rf.schemaJson !== undefined ? { schemaJson: rf.schemaJson } : {}),
    ...(rf.toolMessageContent !== undefined
      ? { toolMessageContent: rf.toolMessageContent }
      : {}),
    ...(rf.handleErrorMode !== undefined
      ? { handleErrorMode: rf.handleErrorMode }
      : {}),
    ...(rf.customErrorMessage !== undefined
      ? { customErrorMessage: rf.customErrorMessage }
      : {}),
  };
}

export async function insertLangGraphBundleIntoDb(
  ctx: MutationCtx,
  projectId: Id<"projects">,
  bundle: LangGraphBundleRecord,
  now = Date.now(),
): Promise<void> {
  if (bundle.graph) {
    const g = bundle.graph;
    await ctx.db.insert("langgraph_graphs", {
      projectId,
      nodeId: bundle.nodeId,
      ...(g.version !== undefined ? { version: g.version } : {}),
      ...(g.recursionLimit !== undefined
        ? { recursionLimit: g.recursionLimit }
        : {}),
      ...(g.stepTimeoutMs !== undefined
        ? { stepTimeoutMs: g.stepTimeoutMs }
        : {}),
      ...(g.trackTokenUsage !== undefined
        ? { trackTokenUsage: g.trackTokenUsage }
        : {}),
      ...(g.langGraphTrackTokenUsage !== undefined
        ? { langGraphTrackTokenUsage: g.langGraphTrackTokenUsage }
        : {}),
      inputChannels: g.inputChannels.map(toConvexInputChannel),
      stateChannels: g.stateChannels.map(toConvexStateChannel),
      ...(g.customReducers !== undefined
        ? { customReducers: g.customReducers }
        : {}),
      ...(g.outputChannels !== undefined
        ? { outputChannels: g.outputChannels }
        : {}),
      ...(g.outputPorts !== undefined ? { outputPorts: g.outputPorts } : {}),
      ...(g.memoryConfig !== undefined ? { memoryConfig: g.memoryConfig } : {}),
      ...(g.mcpServerConnections !== undefined
        ? { mcpServerConnections: g.mcpServerConnections }
        : {}),
      ...(g.startNodePosition !== undefined
        ? { startNodePosition: g.startNodePosition }
        : {}),
      ...(g.stateNodePosition !== undefined
        ? { stateNodePosition: g.stateNodePosition }
        : {}),
      ...(g.checkpointerNodePosition !== undefined
        ? { checkpointerNodePosition: g.checkpointerNodePosition }
        : {}),
      ...(g.endNodePosition !== undefined
        ? { endNodePosition: g.endNodePosition }
        : {}),
      ...(g.agentNodePosition !== undefined
        ? { agentNodePosition: g.agentNodePosition }
        : {}),
      ...(g.endNodes !== undefined ? { endNodes: g.endNodes } : {}),
      updatedAt: now,
    });
  }

  for (const t of bundle.tools) {
    await ctx.db.insert("langgraph_tools", {
      projectId,
      nodeId: bundle.nodeId,
      toolId: t.toolId,
      ...(t.label !== undefined ? { label: t.label } : {}),
      name: t.name,
      description: t.description,
      source: t.source,
      ...(t.inputSchema !== undefined ? { inputSchema: t.inputSchema } : {}),
      ...(t.inputFields !== undefined ? { inputFields: t.inputFields } : {}),
      ...(t.endpointUrl !== undefined ? { endpointUrl: t.endpointUrl } : {}),
      ...(t.mcpConnectionId !== undefined
        ? { mcpConnectionId: t.mcpConnectionId }
        : {}),
      ...(t.remoteToolName !== undefined
        ? { remoteToolName: t.remoteToolName }
        : {}),
      ...(t.returnDirect !== undefined ? { returnDirect: t.returnDirect } : {}),
      ...(t.returnType !== undefined ? { returnType: t.returnType } : {}),
      ...(t.outputSchema !== undefined ? { outputSchema: t.outputSchema } : {}),
      ...(t.outputFields !== undefined ? { outputFields: t.outputFields } : {}),
      ...(t.returnBinding !== undefined
        ? {
            returnBinding: {
              argName: t.returnBinding.argName,
              source: toConvexInputSource(t.returnBinding.source),
            },
          }
        : {}),
      ...(t.commandConfig !== undefined
        ? { commandConfig: t.commandConfig }
        : {}),
      ...(t.functionBody !== undefined ? { functionBody: t.functionBody } : {}),
      ...(t.implementationMode !== undefined
        ? { implementationMode: t.implementationMode }
        : {}),
      ...(t.prompt !== undefined ? { prompt: t.prompt } : {}),
      ...(t.pipelineSteps !== undefined
        ? { pipelineSteps: t.pipelineSteps.map(toConvexPipelineStep) }
        : {}),
      ...(t.executionMode !== undefined
        ? { executionMode: t.executionMode }
        : {}),
      ...(t.headless !== undefined ? { headless: t.headless } : {}),
      ...(t.contextAccess !== undefined
        ? { contextAccess: t.contextAccess }
        : {}),
      ...(t.storeAccess !== undefined ? { storeAccess: t.storeAccess } : {}),
      ...(t.streamWriter !== undefined ? { streamWriter: t.streamWriter } : {}),
      ...(t.errorHandling !== undefined
        ? { errorHandling: t.errorHandling }
        : {}),
      ...(t.testCases !== undefined ? { testCases: t.testCases } : {}),
      ...(t.position !== undefined ? { position: t.position } : {}),
      updatedAt: now,
    });
  }

  for (const a of bundle.agents) {
    await ctx.db.insert("langgraph_agents", {
      projectId,
      nodeId: bundle.nodeId,
      agentId: a.agentId,
      name: a.name,
      ...(a.systemPrompt !== undefined ? { systemPrompt: a.systemPrompt } : {}),
      ...(a.llmNodeId !== undefined ? { llmNodeId: a.llmNodeId } : {}),
      ...(a.modelConfig !== undefined ? { modelConfig: a.modelConfig } : {}),
      ...(a.llmConfig !== undefined ? { llmConfig: a.llmConfig } : {}),
      ...(a.stateUpdatesConfig !== undefined
        ? { stateUpdatesConfig: a.stateUpdatesConfig }
        : {}),
      ...(a.middlewareConfig !== undefined
        ? { middlewareConfig: a.middlewareConfig }
        : {}),
      ...(a.streamConfig !== undefined ? { streamConfig: a.streamConfig } : {}),
      ...(a.trackTokenUsage !== undefined
        ? { trackTokenUsage: a.trackTokenUsage }
        : {}),
      ...(a.langGraphTrackTokenUsage !== undefined
        ? { langGraphTrackTokenUsage: a.langGraphTrackTokenUsage }
        : {}),
      ...(a.responseFormat !== undefined
        ? { responseFormat: toConvexResponseFormat(a.responseFormat) }
        : {}),
      ...(a.memoryConfig !== undefined ? { memoryConfig: a.memoryConfig } : {}),
      ...(a.stateUpdates !== undefined ? { stateUpdates: a.stateUpdates } : {}),
      ...(a.customCode !== undefined ? { customCode: a.customCode } : {}),
      ...(a.nodeSteps !== undefined ? { nodeSteps: a.nodeSteps } : {}),
      ...(a.pipelineSteps !== undefined
        ? { pipelineSteps: a.pipelineSteps.map(toConvexPipelineStep) }
        : {}),
      ...(a.tools !== undefined ? { tools: a.tools } : {}),
      ...(a.middleware !== undefined ? { middleware: a.middleware } : {}),
      ...(a.transformers !== undefined ? { transformers: a.transformers } : {}),
      ...(a.memory !== undefined ? { memory: a.memory } : {}),
      ...(a.position !== undefined ? { position: a.position } : {}),
      updatedAt: now,
    });
  }

  for (const res of bundle.resources) {
    await ctx.db.insert("langgraph_resources", {
      projectId,
      nodeId: bundle.nodeId,
      resourceId: res.resourceId,
      kind: res.kind,
      ...(res.label !== undefined ? { label: res.label } : {}),
      ...(res.position !== undefined ? { position: res.position } : {}),
      payload: res.payload,
      updatedAt: now,
    });
  }

  for (const s of bundle.steps) {
    await ctx.db.insert("canvas_backend_langgraph_steps", {
      projectId,
      nodeId: bundle.nodeId,
      stepId: s.stepId,
      name: s.name,
      type: s.type,
      ...(s.modelConfig !== undefined ? { modelConfig: s.modelConfig } : {}),
      ...(s.humanGateConfig !== undefined
        ? { humanGateConfig: s.humanGateConfig }
        : {}),
      ...(s.interruptConfig !== undefined
        ? { interruptConfig: s.interruptConfig }
        : {}),
      ...(s.customCode !== undefined ? { customCode: s.customCode } : {}),
      ...(s.routerConfig !== undefined ? { routerConfig: s.routerConfig } : {}),
      ...(s.tools !== undefined ? { tools: s.tools } : {}),
      ...(s.transformers !== undefined ? { transformers: s.transformers } : {}),
      ...(s.retryPolicy !== undefined ? { retryPolicy: s.retryPolicy } : {}),
      ...(s.transformerNodeId !== undefined
        ? { transformerNodeId: s.transformerNodeId }
        : {}),
      ...(s.transformerRef !== undefined
        ? { transformerRef: s.transformerRef }
        : {}),
      ...(s.functionRef !== undefined ? { functionRef: s.functionRef } : {}),
      ...(s.inputBindings !== undefined
        ? {
            inputBindings: s.inputBindings.map((b) => ({
              argName: b.argName,
              source: toConvexInputSource(b.source),
            })),
          }
        : {}),
      ...(s.outputVariable !== undefined
        ? { outputVariable: s.outputVariable }
        : {}),
      ...(s.outputSchema !== undefined ? { outputSchema: s.outputSchema } : {}),
      ...(s.pipelineSteps !== undefined
        ? { pipelineSteps: s.pipelineSteps.map(toConvexPipelineStep) }
        : {}),
      ...(s.stateUpdates !== undefined ? { stateUpdates: s.stateUpdates } : {}),
      ...(s.position !== undefined ? { position: s.position } : {}),
      updatedAt: now,
    });
  }

  for (const e of bundle.edges) {
    await ctx.db.insert("canvas_backend_langgraph_edges", {
      projectId,
      nodeId: bundle.nodeId,
      edgeId: e.edgeId,
      source: e.source,
      ...(e.sourceHandle !== undefined ? { sourceHandle: e.sourceHandle } : {}),
      ...(e.targetHandle !== undefined ? { targetHandle: e.targetHandle } : {}),
      targets: e.targets,
      ...(e.condition !== undefined
        ? { condition: toConvexEdgeCondition(e.condition) }
        : {}),
      ...(e.isDefault !== undefined ? { isDefault: e.isDefault } : {}),
      ...(e.sendConfig !== undefined ? { sendConfig: e.sendConfig } : {}),
      updatedAt: now,
    });
  }
}

function isPlainLangGraphData(
  rawData: Doc<"canvas_architecture_nodes">["data"] | undefined,
): rawData is Extract<
  NonNullable<Doc<"canvas_architecture_nodes">["data"]>,
  {
    toolDefinitions?: unknown;
    graphSteps?: unknown;
    inputChannels?: unknown;
  }
> {
  return Boolean(
    rawData &&
      typeof rawData === "object" &&
      ("graphSteps" in rawData ||
        "toolDefinitions" in rawData ||
        "agentDefinitions" in rawData ||
        "inputChannels" in rawData ||
        "stateChannels" in rawData ||
        "outputChannels" in rawData ||
        "memoryConfig" in rawData ||
        "customLlmNodes" in rawData),
  );
}

export function extractBundleFromLegacyLangGraphDoc(
  nodeId: string,
  rawData: Doc<"canvas_architecture_nodes">["data"] | undefined,
  now = Date.now(),
): {
  slimData: Doc<"canvas_architecture_nodes">["data"];
  bundle: LangGraphBundleRecord;
} | null {
  if (!isPlainLangGraphData(rawData)) return null;

  const label =
    "label" in rawData && typeof rawData.label === "string"
      ? rawData.label
      : "AI Agent";
  const description =
    "description" in rawData && typeof rawData.description === "string"
      ? rawData.description
      : undefined;
  const parentId =
    "parentId" in rawData && typeof rawData.parentId === "string"
      ? rawData.parentId
      : undefined;
  const position =
    "position" in rawData &&
    rawData.position &&
    typeof rawData.position === "object" &&
    "x" in rawData.position &&
    "y" in rawData.position &&
    typeof rawData.position.x === "number" &&
    typeof rawData.position.y === "number"
      ? { x: rawData.position.x, y: rawData.position.y }
      : undefined;
  const recursionLimit =
    "recursionLimit" in rawData && typeof rawData.recursionLimit === "number"
      ? rawData.recursionLimit
      : undefined;
  const stepTimeoutMs =
    "stepTimeoutMs" in rawData && typeof rawData.stepTimeoutMs === "number"
      ? rawData.stepTimeoutMs
      : undefined;
  const trackTokenUsage =
    "trackTokenUsage" in rawData && typeof rawData.trackTokenUsage === "boolean"
      ? rawData.trackTokenUsage
      : undefined;
  const langGraphTrackTokenUsage =
    "langGraphTrackTokenUsage" in rawData &&
    typeof rawData.langGraphTrackTokenUsage === "boolean"
      ? rawData.langGraphTrackTokenUsage
      : undefined;

  const parsedInputChannels: LangGraphGraphRecord["inputChannels"] =
    "inputChannels" in rawData && Array.isArray(rawData.inputChannels)
      ? rawData.inputChannels.map((ch) => ({
          ...(ch.id !== undefined ? { id: ch.id } : {}),
          key: ch.key,
          type: ch.type,
          ...(ch.required !== undefined ? { required: ch.required } : {}),
          ...(ch.description !== undefined
            ? { description: ch.description }
            : {}),
          ...(ch.defaultValue !== undefined
            ? { defaultValue: ch.defaultValue }
            : {}),
          ...(ch.source !== undefined ? { source: ch.source } : {}),
          ...(ch.stateChannelKey !== undefined
            ? { stateChannelKey: ch.stateChannelKey }
            : {}),
          ...(ch.transition !== undefined ? { transition: ch.transition } : {}),
          ...(ch.reducerAction !== undefined
            ? { reducerAction: ch.reducerAction }
            : {}),
          ...(ch.transformerRef !== undefined
            ? { transformerRef: ch.transformerRef }
            : {}),
        }))
      : [];

  const parsedStateChannels: LangGraphGraphRecord["stateChannels"] =
    "stateChannels" in rawData && Array.isArray(rawData.stateChannels)
      ? rawData.stateChannels.map((ch) => ({
          key: ch.key,
          type: ch.type,
          reducer: ch.reducer,
          ...(ch.description !== undefined
            ? { description: ch.description }
            : {}),
          ...(ch.defaultValue !== undefined
            ? { defaultValue: ch.defaultValue }
            : {}),
          ...(ch.customReducerCode !== undefined
            ? { customReducerCode: ch.customReducerCode }
            : {}),
          ...(ch.packageImports !== undefined
            ? { packageImports: ch.packageImports }
            : {}),
          ...(ch.customTypeId !== undefined
            ? { customTypeId: ch.customTypeId }
            : {}),
          ...(ch.customTypeName !== undefined
            ? { customTypeName: ch.customTypeName }
            : {}),
          ...(ch.customTypeSchema !== undefined
            ? { customTypeSchema: ch.customTypeSchema }
            : {}),
        }))
      : [];

  const parsedTools: LangGraphToolRecord[] =
    "toolDefinitions" in rawData && Array.isArray(rawData.toolDefinitions)
      ? rawData.toolDefinitions.map((t, idx) => {
          const toolId = t.toolId || t.id || `tool_${idx}`;
          return {
            nodeId,
            id: t.id || toolId,
            toolId,
            ...(t.label !== undefined ? { label: t.label } : {}),
            name: t.name,
            description: t.description,
            source: normalizeToolSource(t.source),
            ...(t.inputSchema !== undefined ? { inputSchema: t.inputSchema } : {}),
            ...(t.inputFields !== undefined ? { inputFields: t.inputFields } : {}),
            ...(t.endpointUrl !== undefined ? { endpointUrl: t.endpointUrl } : {}),
            ...(t.mcpConnectionId !== undefined
              ? { mcpConnectionId: t.mcpConnectionId }
              : {}),
            ...(t.remoteToolName !== undefined
              ? { remoteToolName: t.remoteToolName }
              : {}),
            ...(t.returnDirect !== undefined
              ? { returnDirect: t.returnDirect }
              : {}),
            ...(t.returnType !== undefined
              ? { returnType: normalizeToolReturnType(t.returnType) }
              : {}),
            ...(t.outputSchema !== undefined
              ? { outputSchema: t.outputSchema }
              : {}),
            ...(t.outputFields !== undefined
              ? { outputFields: t.outputFields }
              : {}),
            ...(t.returnBinding !== undefined
              ? { returnBinding: normalizeStepBinding(t.returnBinding) }
              : {}),
            ...(t.commandConfig !== undefined
              ? {
                  commandConfig: {
                    stateUpdates: t.commandConfig.stateUpdates.map((u) => ({
                      channelKey: u.channelKey,
                      ...(u.mode !== undefined
                        ? { mode: normalizeStateUpdateMode(u.mode) }
                        : {}),
                      ...(u.value !== undefined ? { value: u.value } : {}),
                    })),
                  },
                }
              : {}),
            ...(t.functionBody !== undefined
              ? { functionBody: t.functionBody }
              : {}),
            ...(t.implementationMode !== undefined
              ? {
                  implementationMode: normalizeToolImplementationMode(
                    t.implementationMode,
                  ),
                }
              : {}),
            ...(t.prompt !== undefined ? { prompt: t.prompt } : {}),
            ...(t.pipelineSteps !== undefined
              ? {
                  pipelineSteps: t.pipelineSteps.map(convertConvexPipelineStep),
                }
              : {}),
            ...(t.executionMode !== undefined
              ? { executionMode: normalizeToolExecutionMode(t.executionMode) }
              : {}),
            ...(t.headless !== undefined ? { headless: t.headless } : {}),
            ...(t.contextAccess !== undefined
              ? { contextAccess: t.contextAccess }
              : {}),
            ...(t.storeAccess !== undefined
              ? {
                  storeAccess: {
                    ...(t.storeAccess.enabled !== undefined
                      ? { enabled: t.storeAccess.enabled }
                      : {}),
                    ...(t.storeAccess.namespace !== undefined
                      ? { namespace: t.storeAccess.namespace }
                      : {}),
                    ...(t.storeAccess.operations !== undefined
                      ? {
                          operations: t.storeAccess.operations
                            .map(normalizeStoreOperation)
                            .filter(
                              (op): op is StoreOperation => op !== undefined,
                            ),
                        }
                      : {}),
                  },
                }
              : {}),
            ...(t.streamWriter !== undefined
              ? { streamWriter: t.streamWriter }
              : {}),
            ...(t.errorHandling !== undefined
              ? { errorHandling: t.errorHandling }
              : {}),
            ...(t.testCases !== undefined
              ? {
                  testCases: t.testCases.map((tc) => ({
                    id: tc.id,
                    name: tc.name,
                    ...(tc.kind !== undefined
                      ? { kind: normalizeTestCaseKind(tc.kind) }
                      : {}),
                    ...(tc.description !== undefined
                      ? { description: tc.description }
                      : {}),
                    ...(tc.rawInputJson !== undefined
                      ? { rawInputJson: tc.rawInputJson }
                      : {}),
                    ...(tc.expectedOutput !== undefined
                      ? { expectedOutput: tc.expectedOutput }
                      : {}),
                    ...(tc.expectError !== undefined
                      ? { expectError: tc.expectError }
                      : {}),
                    ...(tc.lastStatus !== undefined
                      ? { lastStatus: normalizeTestCaseStatus(tc.lastStatus) }
                      : {}),
                    ...(tc.lastOutput !== undefined
                      ? { lastOutput: tc.lastOutput }
                      : {}),
                    ...(tc.lastError !== undefined
                      ? { lastError: tc.lastError }
                      : {}),
                    ...(tc.lastRunAt !== undefined
                      ? { lastRunAt: tc.lastRunAt }
                      : {}),
                  })),
                }
              : {}),
            ...(t.position !== undefined ? { position: t.position } : {}),
            updatedAt: now,
          };
        })
      : [];

  const parsedAgents: LangGraphAgentRecord[] =
    "agentDefinitions" in rawData && Array.isArray(rawData.agentDefinitions)
      ? rawData.agentDefinitions.map((a) => ({
          nodeId,
          id: a.agentId,
          agentId: a.agentId,
          name: a.name,
          ...(a.systemPrompt !== undefined
            ? { systemPrompt: a.systemPrompt }
            : {}),
          ...(a.llmNodeId !== undefined ? { llmNodeId: a.llmNodeId } : {}),
          ...(a.modelConfig !== undefined
            ? { modelConfig: a.modelConfig }
            : {}),
          ...(a.llmConfig !== undefined ? { llmConfig: a.llmConfig } : {}),
          ...(a.stateUpdatesConfig !== undefined
            ? { stateUpdatesConfig: a.stateUpdatesConfig }
            : {}),
          ...(a.middlewareConfig !== undefined
            ? { middlewareConfig: a.middlewareConfig }
            : {}),
          ...(a.streamConfig !== undefined
            ? { streamConfig: a.streamConfig }
            : {}),
          ...(a.trackTokenUsage !== undefined
            ? { trackTokenUsage: a.trackTokenUsage }
            : {}),
          ...(a.langGraphTrackTokenUsage !== undefined
            ? { langGraphTrackTokenUsage: a.langGraphTrackTokenUsage }
            : {}),
          ...(a.responseFormat !== undefined
            ? { responseFormat: a.responseFormat }
            : {}),
          ...(a.memoryConfig !== undefined
            ? { memoryConfig: a.memoryConfig }
            : {}),
          ...(a.stateUpdates !== undefined
            ? { stateUpdates: a.stateUpdates }
            : {}),
          ...(a.customCode !== undefined
            ? { customCode: { body: a.customCode.body ?? "" } }
            : {}),
          ...(a.nodeSteps !== undefined
            ? { nodeSteps: a.nodeSteps.map(normalizeLangGraphNodeStepType) }
            : {}),
          ...(a.pipelineSteps !== undefined
            ? {
                pipelineSteps: a.pipelineSteps.map(convertConvexPipelineStep),
              }
            : {}),
          ...(a.tools !== undefined ? { tools: a.tools } : {}),
          ...(a.middleware !== undefined ? { middleware: a.middleware } : {}),
          ...(a.transformers !== undefined
            ? { transformers: a.transformers }
            : {}),
          ...(a.memory !== undefined ? { memory: a.memory } : {}),
          ...(a.position !== undefined ? { position: a.position } : {}),
          updatedAt: now,
        }))
      : [];

  const parsedSteps: LangGraphStepRecord[] =
    "graphSteps" in rawData && Array.isArray(rawData.graphSteps)
      ? rawData.graphSteps.map((s) => ({
          nodeId,
          id: s.id,
          stepId: s.id,
          name: s.name,
          type: s.type,
          ...(s.modelConfig !== undefined
            ? { modelConfig: s.modelConfig }
            : {}),
          ...(s.humanGateConfig !== undefined
            ? { humanGateConfig: s.humanGateConfig }
            : {}),
          ...(s.interruptConfig !== undefined
            ? { interruptConfig: s.interruptConfig }
            : {}),
          ...(s.customCode !== undefined
            ? {
                customCode: {
                  body: s.customCode.body,
                  timeoutMs: s.customCode.timeoutMs ?? 1000,
                  memoryLimitMb: s.customCode.memoryLimitMb ?? 128,
                },
              }
            : {}),
          ...(s.routerConfig !== undefined
            ? { routerConfig: s.routerConfig }
            : {}),
          ...(s.tools !== undefined ? { tools: s.tools } : {}),
          ...(s.transformers !== undefined
            ? { transformers: s.transformers }
            : {}),
          ...(s.retryPolicy !== undefined
            ? { retryPolicy: s.retryPolicy }
            : {}),
          ...(s.transformerNodeId !== undefined
            ? { transformerNodeId: s.transformerNodeId }
            : {}),
          ...(s.transformerRef !== undefined
            ? { transformerRef: s.transformerRef }
            : {}),
          ...(s.functionRef !== undefined
            ? { functionRef: s.functionRef }
            : {}),
          ...(s.inputBindings !== undefined
            ? { inputBindings: s.inputBindings.map(normalizeStepBinding) }
            : {}),
          ...(s.outputVariable !== undefined
            ? { outputVariable: s.outputVariable }
            : {}),
          ...(s.outputSchema !== undefined
            ? { outputSchema: s.outputSchema }
            : {}),
          ...(s.pipelineSteps !== undefined
            ? {
                pipelineSteps: s.pipelineSteps.map(convertStepPipelineStep),
              }
            : {}),
          ...(s.stateUpdates !== undefined
            ? { stateUpdates: s.stateUpdates }
            : {}),
          ...(s.position !== undefined ? { position: s.position } : {}),
          updatedAt: now,
        }))
      : [];

  const parsedEdges: LangGraphEdgeRecord[] =
    "graphEdges" in rawData && Array.isArray(rawData.graphEdges)
      ? rawData.graphEdges.map((e) => ({
          nodeId,
          id: e.id,
          edgeId: e.id,
          source: e.source,
          ...(e.sourceHandle !== undefined
            ? { sourceHandle: e.sourceHandle }
            : {}),
          ...(e.targetHandle !== undefined
            ? { targetHandle: e.targetHandle }
            : {}),
          targets: e.targets,
          ...(e.condition !== undefined ? { condition: e.condition } : {}),
          ...(e.isDefault !== undefined ? { isDefault: e.isDefault } : {}),
          ...(e.sendConfig !== undefined
            ? {
                sendConfig: {
                  enabled: e.sendConfig.enabled ?? false,
                  itemsField: e.sendConfig.itemsField ?? "",
                  itemTarget: e.sendConfig.itemTarget ?? {
                    id: "",
                    kind: "step",
                  },
                  joinStepId: e.sendConfig.joinStepId ?? "",
                  batchErrorPolicy: normalizeBatchErrorPolicy(
                    e.sendConfig.batchErrorPolicy,
                  ),
                },
              }
            : {}),
          updatedAt: now,
        }))
      : [];

  const asBackendData: BackendNodeData = {
    label,
    ...(description !== undefined ? { description } : {}),
    ...(parentId !== undefined ? { parentId } : {}),
    ...(position !== undefined ? { position } : {}),
    ...(recursionLimit !== undefined ? { recursionLimit } : {}),
    ...(stepTimeoutMs !== undefined ? { stepTimeoutMs } : {}),
    ...(trackTokenUsage !== undefined ? { trackTokenUsage } : {}),
    ...(langGraphTrackTokenUsage !== undefined
      ? { langGraphTrackTokenUsage }
      : {}),
    inputChannels: parsedInputChannels,
    stateChannels: parsedStateChannels,
    ...( "customReducers" in rawData && Array.isArray(rawData.customReducers)
      ? { customReducers: rawData.customReducers }
      : {}),
    ...( "outputChannels" in rawData && Array.isArray(rawData.outputChannels)
      ? { outputChannels: rawData.outputChannels }
      : {}),
    ...( "outputPorts" in rawData && Array.isArray(rawData.outputPorts)
      ? { outputPorts: rawData.outputPorts }
      : {}),
    ...( "memoryConfig" in rawData && rawData.memoryConfig !== undefined
      ? { memoryConfig: rawData.memoryConfig }
      : {}),
    ...( "mcpServerConnections" in rawData &&
    Array.isArray(rawData.mcpServerConnections)
      ? { mcpServerConnections: rawData.mcpServerConnections }
      : {}),
    ...( "startNodePosition" in rawData &&
    rawData.startNodePosition !== undefined
      ? { startNodePosition: rawData.startNodePosition }
      : {}),
    ...( "stateNodePosition" in rawData &&
    rawData.stateNodePosition !== undefined
      ? { stateNodePosition: rawData.stateNodePosition }
      : {}),
    ...( "checkpointerNodePosition" in rawData &&
    rawData.checkpointerNodePosition !== undefined
      ? { checkpointerNodePosition: rawData.checkpointerNodePosition }
      : {}),
    ...( "endNodePosition" in rawData && rawData.endNodePosition !== undefined
      ? { endNodePosition: rawData.endNodePosition }
      : {}),
    ...( "agentNodePosition" in rawData &&
    rawData.agentNodePosition !== undefined
      ? { agentNodePosition: rawData.agentNodePosition }
      : {}),
    ...( "endNodes" in rawData && Array.isArray(rawData.endNodes)
      ? { endNodes: rawData.endNodes }
      : {}),
    ...( "customLlmNodes" in rawData && Array.isArray(rawData.customLlmNodes)
      ? { customLlmNodes: rawData.customLlmNodes }
      : {}),
    ...( "customLlmRefNodes" in rawData &&
    Array.isArray(rawData.customLlmRefNodes)
      ? { customLlmRefNodes: rawData.customLlmRefNodes }
      : {}),
    ...( "customToolRefNodes" in rawData &&
    Array.isArray(rawData.customToolRefNodes)
      ? { customToolRefNodes: rawData.customToolRefNodes }
      : {}),
    ...( "middlewareDefinitions" in rawData &&
    Array.isArray(rawData.middlewareDefinitions)
      ? { middlewareDefinitions: rawData.middlewareDefinitions }
      : {}),
    ...( "customMiddlewareRefNodes" in rawData &&
    Array.isArray(rawData.customMiddlewareRefNodes)
      ? { customMiddlewareRefNodes: rawData.customMiddlewareRefNodes }
      : {}),
    ...( "memoryDefinitions" in rawData &&
    Array.isArray(rawData.memoryDefinitions)
      ? { memoryDefinitions: rawData.memoryDefinitions }
      : {}),
    ...( "customMemoryRefNodes" in rawData &&
    Array.isArray(rawData.customMemoryRefNodes)
      ? { customMemoryRefNodes: rawData.customMemoryRefNodes }
      : {}),
    ...( "customAgentRefNodes" in rawData &&
    Array.isArray(rawData.customAgentRefNodes)
      ? { customAgentRefNodes: rawData.customAgentRefNodes }
      : {}),
    ...( "customNodeRefNodes" in rawData &&
    Array.isArray(rawData.customNodeRefNodes)
      ? { customNodeRefNodes: rawData.customNodeRefNodes }
      : {}),
    ...( "customStateReducerRefNodes" in rawData &&
    Array.isArray(rawData.customStateReducerRefNodes)
      ? { customStateReducerRefNodes: rawData.customStateReducerRefNodes }
      : {}),
    ...( "customTransformerNodes" in rawData &&
    Array.isArray(rawData.customTransformerNodes)
      ? { customTransformerNodes: rawData.customTransformerNodes }
      : {}),
    ...( "customTransformerRefNodes" in rawData &&
    Array.isArray(rawData.customTransformerRefNodes)
      ? { customTransformerRefNodes: rawData.customTransformerRefNodes }
      : {}),
    ...( "transformerDefinitions" in rawData &&
    Array.isArray(rawData.transformerDefinitions)
      ? { transformerDefinitions: rawData.transformerDefinitions }
      : {}),
    ...( "customTypesNodes" in rawData &&
    Array.isArray(rawData.customTypesNodes)
      ? { customTypesNodes: rawData.customTypesNodes }
      : {}),
    ...( "customTypesRefNodes" in rawData &&
    Array.isArray(rawData.customTypesRefNodes)
      ? { customTypesRefNodes: rawData.customTypesRefNodes }
      : {}),
    ...( "typesDefinitions" in rawData &&
    Array.isArray(rawData.typesDefinitions)
      ? { typesDefinitions: rawData.typesDefinitions }
      : {}),
  };

  const split = splitLangGraphNodeData(nodeId, asBackendData, now);
  split.bundle.tools = parsedTools;
  split.bundle.agents = parsedAgents;
  split.bundle.steps = parsedSteps;
  split.bundle.edges = parsedEdges;

  const slimData: Doc<"canvas_architecture_nodes">["data"] = {
    label: split.slimData.label || "AI Agent",
    ...(description !== undefined ? { description } : {}),
    ...(parentId !== undefined ? { parentId } : {}),
    ...(position !== undefined ? { position } : {}),
    ...(recursionLimit !== undefined ? { recursionLimit } : {}),
    ...(stepTimeoutMs !== undefined ? { stepTimeoutMs } : {}),
    ...(trackTokenUsage !== undefined ? { trackTokenUsage } : {}),
    ...(langGraphTrackTokenUsage !== undefined
      ? { langGraphTrackTokenUsage }
      : {}),
    studioNormalized: true,
  };

  return { slimData, bundle: split.bundle };
}
