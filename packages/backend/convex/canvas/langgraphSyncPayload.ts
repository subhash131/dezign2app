import type {
  ConditionExpr,
  LangGraphAgentRecord,
  LangGraphBundleRecord,
  LangGraphEdgeRecord,
  LangGraphGraphRecord,
  LangGraphNodePipelineStep,
  LangGraphResourceRecord,
  LangGraphStepRecord,
  LangGraphToolRecord,
  PipelineStep,
  PipelineStepInputBinding,
  PipelineStepInputSource,
} from "@workspace/canvas";
import type { FunctionArgs } from "convex/server";
import type { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

type SyncStudioArgs = FunctionArgs<typeof api.langgraph.syncLangGraphStudioState>;
type GraphMutationArgs = FunctionArgs<typeof api.langgraph.upsertLangGraphGraph>;
type ToolMutationArgs = FunctionArgs<typeof api.langgraph.upsertLangGraphTool>;
type AgentMutationArgs = FunctionArgs<typeof api.langgraph.upsertLangGraphAgent>;
type ResourceMutationArgs = FunctionArgs<
  typeof api.langgraph.upsertLangGraphResource
>;
type StepMutationArgs = FunctionArgs<typeof api.langgraph.upsertLangGraphStep>;
type EdgeMutationArgs = FunctionArgs<typeof api.langgraph.upsertLangGraphEdge>;

type SyncGraphPayload = NonNullable<SyncStudioArgs["graph"]>;
type SyncToolPayload = SyncStudioArgs["tools"][number];
type SyncAgentPayload = SyncStudioArgs["agents"][number];
type SyncResourcePayload = SyncStudioArgs["resources"][number];
type SyncStepPayload = SyncStudioArgs["steps"][number];
type SyncEdgePayload = SyncStudioArgs["edges"][number];
type ConvexPipelineStep = NonNullable<SyncToolPayload["pipelineSteps"]>[number];
type ConvexNestedStep = NonNullable<ConvexPipelineStep["thenSteps"]>[number];

function toSource(source: PipelineStepInputSource): {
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

function toBinding(binding: PipelineStepInputBinding) {
  return {
    argName: binding.argName,
    source: toSource(binding.source),
  };
}

function toConditionExpr(
  expr: ConditionExpr | undefined,
): ConvexPipelineStep["conditionExpr"] {
  if (!expr) return undefined;
  if ("left" in expr) {
    return {
      left: toSource(expr.left),
      operator: expr.operator,
      ...(expr.right !== undefined ? { right: toSource(expr.right) } : {}),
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

function toNestedStep(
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
      ? { inputBindings: step.inputBindings.map(toBinding) }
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
      ? { variableSource: toSource(step.variableSource) }
      : {}),
    ...(step.customCode !== undefined ? { customCode: step.customCode } : {}),
  };
}

function toPipelineStep(
  step: LangGraphNodePipelineStep | PipelineStep,
): ConvexPipelineStep {
  return {
    ...toNestedStep(step),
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
    ...(step.runIf !== undefined ? { runIf: toConditionExpr(step.runIf) } : {}),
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
      ? {
          outputSchema: step.outputSchema.map((f) => ({
            name: f.name,
            type: f.type,
            ...(f.required !== undefined ? { required: f.required } : {}),
            ...(f.description !== undefined
              ? { description: f.description }
              : {}),
          })),
        }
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
      ? { conditionExpr: toConditionExpr(step.conditionExpr) }
      : {}),
    ...(step.thenSteps !== undefined
      ? { thenSteps: step.thenSteps.map(toNestedStep) }
      : {}),
    ...(step.elseSteps !== undefined
      ? { elseSteps: step.elseSteps.map(toNestedStep) }
      : {}),
    ...(step.trySteps !== undefined
      ? { trySteps: step.trySteps.map(toNestedStep) }
      : {}),
    ...(step.catchSteps !== undefined
      ? { catchSteps: step.catchSteps.map(toNestedStep) }
      : {}),
    ...(step.switchSource !== undefined
      ? { switchSource: toSource(step.switchSource) }
      : {}),
    ...(step.switchCases !== undefined
      ? {
          switchCases: step.switchCases.map((sc) => ({
            ...(sc.id !== undefined ? { id: sc.id } : {}),
            value: sc.value,
            ...(sc.label !== undefined ? { label: sc.label } : {}),
            steps: sc.steps.map(toNestedStep),
          })),
        }
      : {}),
    ...(step.switchDefault !== undefined
      ? { switchDefault: step.switchDefault.map(toNestedStep) }
      : {}),
    ...(step.parallelBranches !== undefined
      ? {
          parallelBranches: step.parallelBranches.map((pb) => ({
            ...(pb.id !== undefined ? { id: pb.id } : {}),
            ...(pb.label !== undefined ? { label: pb.label } : {}),
            steps: pb.steps.map(toNestedStep),
          })),
        }
      : {}),
    ...(step.failureMode !== undefined
      ? { failureMode: step.failureMode }
      : {}),
    ...(step.loopKind !== undefined ? { loopKind: step.loopKind } : {}),
    ...(step.loopSource !== undefined
      ? { loopSource: toSource(step.loopSource) }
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
      ? { loopConditionExpr: toConditionExpr(step.loopConditionExpr) }
      : {}),
    ...(step.loopMaxIterations !== undefined
      ? { loopMaxIterations: step.loopMaxIterations }
      : {}),
    ...(step.loopBody !== undefined
      ? { loopBody: step.loopBody.map(toNestedStep) }
      : {}),
  };
}

function normalizeInputChannelType(
  value: LangGraphGraphRecord["inputChannels"][number]["type"],
): SyncGraphPayload["inputChannels"][number]["type"] {
  switch (value) {
    case "string":
    case "messages":
    case "number":
    case "boolean":
    case "object":
    case "array":
      return value;
    default:
      return "object";
  }
}

function normalizeResponseFormatPayload(
  rf: LangGraphAgentRecord["responseFormat"],
): SyncAgentPayload["responseFormat"] {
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

function normalizeStateUpdateModeForSync(
  mode: string | undefined,
): "set" | "append" | "expression" | undefined {
  switch (mode) {
    case "set":
    case "append":
    case "expression":
      return mode;
    case "replace":
    case "merge":
      return "set";
    case "custom":
      return "expression";
    default:
      return undefined;
  }
}

function normalizeResourcePayloadForSync(
  payload: LangGraphResourceRecord["payload"],
): SyncResourcePayload["payload"] {
  if (payload.kind !== "transformer") {
    return payload;
  }
  const t = payload.transformer;
  return {
    kind: "transformer",
    transformer: {
      id: t.id,
      ...(t.label !== undefined ? { label: t.label } : {}),
      ...(t.functionName !== undefined
        ? { functionName: t.functionName }
        : {}),
      ...(t.scope !== undefined ? { scope: t.scope } : {}),
      ...(t.isGlobal !== undefined ? { isGlobal: t.isGlobal } : {}),
      ...(t.code !== undefined ? { code: t.code } : {}),
      ...(t.inputSchema !== undefined
        ? {
            inputSchema: t.inputSchema.map((p) => ({
              ...("id" in p && typeof p.id === "string" ? { id: p.id } : {}),
              name: p.name,
              type: p.type,
              ...(p.required !== undefined ? { required: p.required } : {}),
              ...(p.description !== undefined
                ? { description: p.description }
                : {}),
            })),
          }
        : {}),
      ...(t.returnSchema !== undefined
        ? {
            returnSchema: t.returnSchema.map((p, idx) => ({
              id: p.id || `ret_${idx}`,
              name: p.name,
              type: p.type,
              required: Boolean(p.required),
              ...(p.description !== undefined
                ? { description: p.description }
                : {}),
            })),
          }
        : {}),
      ...(t.position !== undefined ? { position: t.position } : {}),
    },
  };
}

export function toSyncGraphPayload(
  g: LangGraphGraphRecord,
): SyncGraphPayload {
  return {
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
    inputChannels: g.inputChannels.map((ch) => ({
      ...(ch.id !== undefined ? { id: ch.id } : {}),
      key: ch.key,
      type: normalizeInputChannelType(ch.type),
      ...(ch.required !== undefined ? { required: ch.required } : {}),
      ...(ch.description !== undefined ? { description: ch.description } : {}),
      ...(ch.defaultValue !== undefined && ch.defaultValue !== null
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
    })),
    stateChannels: g.stateChannels.map((ch) => ({
      key: ch.key,
      type: ch.type,
      reducer: ch.reducer,
      ...(ch.description !== undefined ? { description: ch.description } : {}),
      ...(ch.defaultValue !== undefined && ch.defaultValue !== null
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
    })),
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
  };
}

export function toSyncToolPayload(t: LangGraphToolRecord): SyncToolPayload {
  return {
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
      ? { returnBinding: toBinding(t.returnBinding) }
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
      ? { pipelineSteps: t.pipelineSteps.map(toPipelineStep) }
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
  };
}

export function toSyncAgentPayload(a: LangGraphAgentRecord): SyncAgentPayload {
  return {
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
      ? { responseFormat: normalizeResponseFormatPayload(a.responseFormat) }
      : {}),
    ...(a.memoryConfig !== undefined ? { memoryConfig: a.memoryConfig } : {}),
    ...(a.stateUpdates !== undefined
      ? {
          stateUpdates: a.stateUpdates.map((su) => {
            const normalizedMode = normalizeStateUpdateModeForSync(su.mode);
            return {
              ...su,
              ...(normalizedMode !== undefined
                ? { mode: normalizedMode }
                : {}),
            };
          }),
        }
      : {}),
    ...(a.customCode !== undefined ? { customCode: a.customCode } : {}),
    ...(a.nodeSteps !== undefined ? { nodeSteps: a.nodeSteps } : {}),
    ...(a.pipelineSteps !== undefined
      ? { pipelineSteps: a.pipelineSteps.map(toPipelineStep) }
      : {}),
    ...(a.tools !== undefined ? { tools: a.tools } : {}),
    ...(a.middleware !== undefined ? { middleware: a.middleware } : {}),
    ...(a.transformers !== undefined ? { transformers: a.transformers } : {}),
    ...(a.memory !== undefined ? { memory: a.memory } : {}),
    ...(a.position !== undefined ? { position: a.position } : {}),
  };
}

export function toSyncResourcePayload(
  r: LangGraphResourceRecord,
): SyncResourcePayload {
  return {
    resourceId: r.resourceId,
    kind: r.kind,
    ...(r.label !== undefined ? { label: r.label } : {}),
    ...(r.position !== undefined ? { position: r.position } : {}),
    payload: normalizeResourcePayloadForSync(r.payload),
  };
}

export function toSyncStepPayload(s: LangGraphStepRecord): SyncStepPayload {
  return {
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
    ...(s.functionRef !== undefined
      ? {
          functionRef: {
            name: s.functionRef.name,
            ...(s.functionRef.importPath !== undefined
              ? { importPath: s.functionRef.importPath }
              : {}),
          },
        }
      : {}),
    ...(s.inputBindings !== undefined
      ? { inputBindings: s.inputBindings.map(toBinding) }
      : {}),
    ...(s.outputVariable !== undefined
      ? { outputVariable: s.outputVariable }
      : {}),
    ...(s.outputSchema !== undefined
      ? {
          outputSchema: s.outputSchema.map((f) => ({
            name: f.name,
            type: f.type,
            ...(f.required !== undefined ? { required: f.required } : {}),
          })),
        }
      : {}),
    ...(s.pipelineSteps !== undefined
      ? { pipelineSteps: s.pipelineSteps.map(toPipelineStep) }
      : {}),
    ...(s.stateUpdates !== undefined
      ? {
          stateUpdates: s.stateUpdates.map((su) => {
            const normalizedMode = normalizeStateUpdateModeForSync(su.mode);
            return {
              channelKey: su.channelKey,
              ...(su.value !== undefined ? { value: su.value } : {}),
              ...(normalizedMode !== undefined
                ? { mode: normalizedMode }
                : {}),
            };
          }),
        }
      : {}),
    ...(s.position !== undefined ? { position: s.position } : {}),
  };
}

export function toSyncEdgePayload(e: LangGraphEdgeRecord): SyncEdgePayload {
  return {
    edgeId: e.edgeId,
    source: e.source,
    ...(e.sourceHandle !== undefined ? { sourceHandle: e.sourceHandle } : {}),
    ...(e.targetHandle !== undefined ? { targetHandle: e.targetHandle } : {}),
    targets: e.targets,
    ...(e.condition !== undefined
      ? {
          condition: {
            ...("field" in e.condition && e.condition.field !== undefined
              ? { field: e.condition.field }
              : {}),
            ...("operator" in e.condition && e.condition.operator !== undefined
              ? { operator: e.condition.operator }
              : {}),
            ...("value" in e.condition &&
            (typeof e.condition.value === "string" ||
              typeof e.condition.value === "number" ||
              typeof e.condition.value === "boolean" ||
              e.condition.value === null)
              ? { value: e.condition.value }
              : {}),
          },
        }
      : {}),
    ...(e.isDefault !== undefined ? { isDefault: e.isDefault } : {}),
    ...(e.sendConfig !== undefined ? { sendConfig: e.sendConfig } : {}),
  };
}

export function toGraphMutationArgs(
  projectId: Id<"projects">,
  nodeId: string,
  graph: LangGraphGraphRecord,
): GraphMutationArgs {
  return { projectId, nodeId, ...toSyncGraphPayload(graph) };
}

export function toToolMutationArgs(
  projectId: Id<"projects">,
  nodeId: string,
  tool: LangGraphToolRecord,
): ToolMutationArgs {
  return { projectId, nodeId, ...toSyncToolPayload(tool) };
}

export function toAgentMutationArgs(
  projectId: Id<"projects">,
  nodeId: string,
  agent: LangGraphAgentRecord,
): AgentMutationArgs {
  return { projectId, nodeId, ...toSyncAgentPayload(agent) };
}

export function toResourceMutationArgs(
  projectId: Id<"projects">,
  nodeId: string,
  resource: LangGraphResourceRecord,
): ResourceMutationArgs {
  return { projectId, nodeId, ...toSyncResourcePayload(resource) };
}

export function toStepMutationArgs(
  projectId: Id<"projects">,
  nodeId: string,
  step: LangGraphStepRecord,
): StepMutationArgs {
  return { projectId, nodeId, ...toSyncStepPayload(step) };
}

export function toEdgeMutationArgs(
  projectId: Id<"projects">,
  nodeId: string,
  edge: LangGraphEdgeRecord,
): EdgeMutationArgs {
  return { projectId, nodeId, ...toSyncEdgePayload(edge) };
}

export function toSyncLangGraphStudioArgs(
  projectId: Id<"projects">,
  bundle: LangGraphBundleRecord,
): SyncStudioArgs {
  return {
    projectId,
    nodeId: bundle.nodeId,
    ...(bundle.graph ? { graph: toSyncGraphPayload(bundle.graph) } : {}),
    tools: bundle.tools.map(toSyncToolPayload),
    agents: bundle.agents.map(toSyncAgentPayload),
    resources: bundle.resources.map(toSyncResourcePayload),
    steps: bundle.steps.map(toSyncStepPayload),
    edges: bundle.edges.map(toSyncEdgePayload),
  };
}
