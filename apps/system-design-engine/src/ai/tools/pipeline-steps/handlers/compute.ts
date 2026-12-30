import { resolveTransformerImportPath, toVarName } from "@workspace/canvas";
import type {
  EndpointDataForBinding,
  NodeLike,
  ParamFieldLike,
  PipelineStepLike,
} from "@workspace/types";
import { normalizeIdentifier } from "../../dbOperationBindings";
import { autoMapArgsForStep, findMatchingEndpointSource } from "../bindings";

export function configureTransformStep(
  step: PipelineStepLike,
  nodes: readonly NodeLike[],
  priorSteps: readonly PipelineStepLike[],
  endpointData: EndpointDataForBinding,
): PipelineStepLike {
  const candidates = nodes.filter(
    (n) => n.type === "transformer" || n.type === "transformer_ref",
  );
  const fnName =
    step.functionRef?.name ||
    (step as { transformerName?: string }).transformerName ||
    step.operationId ||
    step.name ||
    (step as { label?: string }).label;
  const fnNorm = normalizeIdentifier(fnName);

  const matchedNode = candidates.find(
    (n) =>
      (step.transformerNodeId && n.id === step.transformerNodeId) ||
      (fnNorm &&
        (normalizeIdentifier(String(n.data?.functionName || "")) === fnNorm ||
          normalizeIdentifier(String(n.data?.label || "")) === fnNorm)),
  );

  let masterNode = matchedNode;
  if (matchedNode?.type === "transformer_ref" && matchedNode.data?.transformerRef) {
    const master = nodes.find(
      (m) =>
        m.type === "transformer" && m.id === String(matchedNode.data?.transformerRef),
    );
    if (master) masterNode = master;
  }

  const inputSchema =
    (masterNode?.data?.inputSchema as
      | Array<{ name: string; type?: string; required?: boolean }>
      | undefined) ||
    (step.functionRef as { inputSchema?: Array<{ name: string; type?: string; required?: boolean }> } | undefined)
      ?.inputSchema ||
    [];

  const resolvedFnName =
    step.functionRef?.name ||
    (masterNode?.data?.functionName ? String(masterNode.data.functionName) : undefined) ||
    toVarName(step.name || "transform");

  const isGlobal =
    masterNode?.data?.scope === "global" ||
    matchedNode?.type === "transformer_ref" ||
    Boolean((step.functionRef as { isGlobal?: boolean } | undefined)?.isGlobal);

  const importPath = resolveTransformerImportPath({
    functionName: resolvedFnName,
    isGlobal,
    existingImportPath: step.functionRef?.importPath,
  });

  const mappedBindings =
    inputSchema.length > 0
      ? autoMapArgsForStep(
          inputSchema,
          step.inputBindings || [],
          priorSteps,
          endpointData,
          nodes,
        )
      : step.inputBindings || [];

  const nodeInputSchema = Array.isArray(masterNode?.data?.inputSchema)
    ? (masterNode.data.inputSchema as ParamFieldLike[])
    : undefined;
  const nodeReturnSchema = Array.isArray(masterNode?.data?.returnSchema)
    ? (masterNode.data.returnSchema as ParamFieldLike[])
    : undefined;

  return {
    ...step,
    ...(matchedNode ? { transformerNodeId: matchedNode.id } : {}),
    outputVariable:
      step.outputVariable?.trim() || toVarName(`${resolvedFnName}Result`) || "transformResult",
    functionRef: {
      ...(step.functionRef || {}),
      name: resolvedFnName,
      importPath,
      ...(isGlobal ? { isGlobal: true } : {}),
      ...(nodeInputSchema ? { inputSchema: nodeInputSchema } : {}),
      ...(nodeReturnSchema ? { returnSchema: nodeReturnSchema } : {}),
    },
    inputBindings: mappedBindings,
  };
}

export function configureLangGraphStep(
  step: PipelineStepLike,
  nodes: readonly NodeLike[],
  endpointData?: EndpointDataForBinding,
  serviceNode?: NodeLike,
): PipelineStepLike {
  const lgNodes = nodes.filter((n) => n.type === "langgraph");
  const nameNorm = normalizeIdentifier(step.name);
  const matched =
    (step.langGraphTargetNodeId
      ? lgNodes.find((n) => n.id === step.langGraphTargetNodeId)
      : undefined) ||
    lgNodes.find(
      (n) => nameNorm && normalizeIdentifier(String(n.data?.label || "")) === nameNorm,
    ) ||
    (lgNodes.length === 1 ? lgNodes[0] : undefined);

  const action = step.langGraphAction === "history" ? "history" : "invoke";
  const memoryCfg = matched?.data?.memoryConfig as
    | { enabled?: boolean; checkpointer?: string }
    | undefined;
  const hasMemory =
    memoryCfg?.enabled !== false && memoryCfg?.checkpointer !== "none";

  const inferredThreadIdSource =
    (typeof step.langGraphThreadIdSource === "string" &&
      step.langGraphThreadIdSource.trim()) ||
    findMatchingEndpointSource(
      ["threadId", "thread_id", "sessionId", "session_id", "conversationId", "conversation_id"],
      endpointData,
    ) ||
    (action === "history" ? "params.threadId" : undefined);

  if (action === "history") {
    const paginationEnabled = Boolean(step.langGraphHistoryPaginationEnabled);
    return {
      ...step,
      ...(matched ? { langGraphTargetNodeId: matched.id } : {}),
      langGraphAction: "history",
      ...(inferredThreadIdSource
        ? { langGraphThreadIdSource: inferredThreadIdSource }
        : {}),
      langGraphHistoryFormat:
        step.langGraphHistoryFormat === "full_state"
          ? "full_state"
          : "chat_messages",
      ...(paginationEnabled
        ? {
            langGraphHistoryPaginationEnabled: true,
            langGraphHistoryLimitSource:
              (typeof step.langGraphHistoryLimitSource === "string" &&
                step.langGraphHistoryLimitSource.trim()) ||
              "query.limit",
            langGraphHistoryLimitDefault:
              typeof step.langGraphHistoryLimitDefault === "number"
                ? step.langGraphHistoryLimitDefault
                : 20,
            langGraphHistoryBeforeSource:
              (typeof step.langGraphHistoryBeforeSource === "string" &&
                step.langGraphHistoryBeforeSource.trim()) ||
              "query.before",
          }
        : {}),
      outputVariable:
        step.outputVariable?.trim() ||
        toVarName(step.name || "chatHistory"),
    };
  }

  const existingMapping =
    step.langGraphStateMapping &&
    typeof step.langGraphStateMapping === "object" &&
    !Array.isArray(step.langGraphStateMapping)
      ? { ...(step.langGraphStateMapping as Record<string, string>) }
      : {};

  const inputChannels =
    (matched?.data?.inputChannels as Array<{
      key?: string;
      type?: string;
      stateChannelKey?: string;
    }> | undefined) || [];

  for (const ch of inputChannels) {
    const channelKey = (ch.stateChannelKey || ch.key || "").trim();
    if (!channelKey || channelKey === "messages" || existingMapping[channelKey]) {
      continue;
    }
    const source = findMatchingEndpointSource(
      [ch.key || "", channelKey],
      endpointData,
    );
    if (source) {
      existingMapping[channelKey] = source;
    }
  }

  const existingMessagesCfg =
    step.langGraphMessagesConfig &&
    typeof step.langGraphMessagesConfig === "object"
      ? { ...(step.langGraphMessagesConfig as Record<string, unknown>) }
      : undefined;

  let resolvedMessagesConfig = existingMessagesCfg;
  if (!resolvedMessagesConfig) {
    const bulkSrc = findMatchingEndpointSource(["messages", "chatMessages"], endpointData);
    const userMsgSrc =
      findMatchingEndpointSource(
        ["message", "prompt", "query", "input", "content", "text", "userMessage"],
        endpointData,
      ) || existingMapping.message;
    const sysMsgSrc = findMatchingEndpointSource(
      ["systemPrompt", "systemMessage", "system_prompt"],
      endpointData,
    );
    if (bulkSrc) {
      resolvedMessagesConfig = {
        mode: "bulk",
        bulkMessagesSource: bulkSrc,
        operation: "append",
      };
    } else if (userMsgSrc) {
      resolvedMessagesConfig = {
        mode: "single",
        userMessageSource: userMsgSrc,
        ...(sysMsgSrc ? { systemMessageSource: sysMsgSrc } : {}),
        operation: "append",
      };
    }
  }

  const streamingEnabled = Boolean(step.langGraphStreamingEnabled);
  const defaultStreamProtocol = serviceNode?.data?.enableSse
    ? "sse"
    : serviceNode?.data?.enableWebSocket
      ? "websocket"
      : "sse";
  const resolvedProtocol = step.langGraphStreamingProtocol || defaultStreamProtocol;

  let resolvedKafkaNodeId =
    typeof step.langGraphStreamingKafkaNodeId === "string"
      ? step.langGraphStreamingKafkaNodeId
      : undefined;
  let resolvedKafkaTopic =
    typeof step.langGraphStreamingKafkaTopic === "string"
      ? step.langGraphStreamingKafkaTopic
      : undefined;
  if (streamingEnabled && resolvedProtocol === "kafka") {
    const kafkaNodes = nodes.filter(
      (n) => n.type === "kafka" || n.type === "eventstream",
    );
    const kafkaNode =
      (resolvedKafkaNodeId
        ? kafkaNodes.find((n) => n.id === resolvedKafkaNodeId)
        : undefined) || kafkaNodes[0];
    if (kafkaNode) {
      resolvedKafkaNodeId = kafkaNode.id;
      if (!resolvedKafkaTopic) {
        const topics =
          (kafkaNode.data?.topics as Array<{ name?: string; id?: string }> | undefined) ||
          [];
        const firstTopic = topics[0]?.name || topics[0]?.id;
        if (firstTopic) resolvedKafkaTopic = firstTopic;
      }
    }
  }

  let resolvedRedisNodeId =
    typeof step.langGraphStreamingRedisNodeId === "string"
      ? step.langGraphStreamingRedisNodeId
      : undefined;
  let resolvedRedisKey =
    typeof step.langGraphStreamingRedisKey === "string"
      ? step.langGraphStreamingRedisKey
      : undefined;
  if (streamingEnabled && resolvedProtocol === "redis_stream") {
    const redisNodes = nodes.filter(
      (n) =>
        n.type === "redis-streams" ||
        n.type === "redis-pubsub" ||
        n.type === "redis-cache",
    );
    const redisNode =
      (resolvedRedisNodeId
        ? redisNodes.find((n) => n.id === resolvedRedisNodeId)
        : undefined) || redisNodes[0];
    if (redisNode) {
      resolvedRedisNodeId = redisNode.id;
      if (!resolvedRedisKey) {
        const streams =
          (redisNode.data?.streams as Array<{ name?: string; id?: string }> | undefined) ||
          [];
        const firstStream = streams[0]?.name || streams[0]?.id;
        if (firstStream) resolvedRedisKey = firstStream;
      }
    }
  }

  return {
    ...step,
    ...(matched ? { langGraphTargetNodeId: matched.id } : {}),
    langGraphAction: "invoke",
    ...(hasMemory && inferredThreadIdSource
      ? { langGraphThreadIdSource: inferredThreadIdSource }
      : typeof step.langGraphThreadIdSource === "string" && step.langGraphThreadIdSource.trim()
        ? { langGraphThreadIdSource: step.langGraphThreadIdSource.trim() }
        : {}),
    ...(Object.keys(existingMapping).length > 0
      ? { langGraphStateMapping: existingMapping }
      : {}),
    ...(resolvedMessagesConfig
      ? { langGraphMessagesConfig: resolvedMessagesConfig }
      : {}),
    ...(streamingEnabled
      ? {
          langGraphStreamingEnabled: true,
          langGraphStreamingProtocol: resolvedProtocol,
          langGraphStreamModes:
            Array.isArray(step.langGraphStreamModes) &&
            step.langGraphStreamModes.length > 0
              ? step.langGraphStreamModes
              : ["messages"],
          ...(resolvedKafkaNodeId
            ? { langGraphStreamingKafkaNodeId: resolvedKafkaNodeId }
            : {}),
          ...(resolvedKafkaTopic
            ? { langGraphStreamingKafkaTopic: resolvedKafkaTopic }
            : {}),
          ...(resolvedRedisNodeId
            ? { langGraphStreamingRedisNodeId: resolvedRedisNodeId }
            : {}),
          ...(resolvedRedisKey
            ? { langGraphStreamingRedisKey: resolvedRedisKey }
            : {}),
        }
      : {}),
    outputVariable:
      step.outputVariable?.trim() ||
      toVarName(
        (matched?.data?.label ? `${String(matched.data.label)}Result` : "") ||
          step.name ||
          "agentResult",
      ),
  };
}
