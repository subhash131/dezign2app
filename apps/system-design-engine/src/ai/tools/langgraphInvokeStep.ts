import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  buildPageRefData,
  generateCanvasId,
  getEndpointInHandle,
  getEndpointOutHandle,
  getWebPageRtcRightInHandle,
  LANGGRAPH_OUT_HANDLE,
  PAGE_REF_IN_HANDLE,
  PAGE_REF_OUT_HANDLE,
  type EdgeLike,
  type NodeLike,
  type RealtimeConnection,
} from "@workspace/canvas";
import type {
  EndpointDataForBinding,
  ParamFieldLike,
  PipelineStepLike,
} from "@workspace/types";
import { computeNextTierPosition } from "../layout/tierLayout";
import {
  convexPatchNodeData,
  convexUpsertEndpoint,
  convexUpsertNode,
  fetchCanvasElements,
} from "../utils";
import {
  applyConnectionWithEffects,
  resolveToolContext,
  snapshotToCanvasRecords,
} from "./shared";
import {
  extractExistingBody,
  extractExistingParams,
  extractExistingPipelineSteps,
  resolveServiceNodeAndEndpoint,
} from "./services";
import { enrichEndpointPipelineSteps } from "./pipelineStepConfig";
import {
  isPlainObject,
  pickNonEmptyString,
  stripNullishFields,
} from "./gateway-and-auth/helpers";
import { resolveTargetWebPage } from "./gateway-and-auth/web-page/sectionHelpers";

function sanitizeStreamEventName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, ".")
    .replace(/[^a-z0-9.-]/g, "")
    .replace(/\.+/g, ".")
    .replace(/^\.|\.$/g, "");
}

function normalizeIdentifierKey(v: unknown): string {
  return typeof v === "string"
    ? v
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "")
    : "";
}

function normalizeLangGraphInvokeStepInput(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const next = stripNullishFields(raw);

  const serviceNodeId = pickNonEmptyString(
    next.serviceNodeId,
    next.serviceId,
    next.nodeId,
    next.parentServiceId,
  );
  if (serviceNodeId) next.serviceNodeId = serviceNodeId;

  const endpointId = pickNonEmptyString(next.endpointId, next.endpoint_id, next.epId);
  if (endpointId) next.endpointId = endpointId;

  const route = pickNonEmptyString(next.route, next.path, next.url);
  if (route) next.route = route;

  if (typeof next.method === "string") {
    next.method = next.method.trim().toUpperCase();
  }

  const targetAgent = pickNonEmptyString(
    next.langGraphTargetNodeId,
    next.langgraphTargetNodeId,
    next.agentNodeId,
    next.targetAgentId,
    next.agentId,
  );
  if (targetAgent) next.langGraphTargetNodeId = targetAgent;

  const action = pickNonEmptyString(
    next.action,
    next.langGraphAction,
    next.langgraphAction,
  );
  if (action) next.action = action.toLowerCase();

  const threadIdSource = pickNonEmptyString(
    next.threadIdSource,
    next.langGraphThreadIdSource,
    next.langgraphThreadIdSource,
  );
  if (threadIdSource) next.threadIdSource = threadIdSource;

  if (next.messagesConfig === undefined && next.langGraphMessagesConfig !== undefined) {
    next.messagesConfig = next.langGraphMessagesConfig;
  }
  if (next.stateMapping === undefined && next.langGraphStateMapping !== undefined) {
    next.stateMapping = next.langGraphStateMapping;
  }
  if (next.streamingEnabled === undefined && next.langGraphStreamingEnabled !== undefined) {
    next.streamingEnabled = next.langGraphStreamingEnabled;
  }
  if (next.streamingProtocol === undefined && next.langGraphStreamingProtocol !== undefined) {
    next.streamingProtocol = next.langGraphStreamingProtocol;
  }
  if (next.streamModes === undefined && next.langGraphStreamModes !== undefined) {
    next.streamModes = next.langGraphStreamModes;
  }
  if (
    next.includeReasoning === undefined &&
    next.langGraphStreamIncludeReasoning !== undefined
  ) {
    next.includeReasoning = next.langGraphStreamIncludeReasoning;
  }
  if (next.includeSubgraphs === undefined && next.langGraphStreamSubgraphs !== undefined) {
    next.includeSubgraphs = next.langGraphStreamSubgraphs;
  }
  if (next.streamingFields === undefined && next.langGraphStreamingFields !== undefined) {
    next.streamingFields = next.langGraphStreamingFields;
  }
  if (next.outputMode === undefined && next.langGraphOutputMode !== undefined) {
    next.outputMode = next.langGraphOutputMode;
  }
  if (next.outputFields === undefined && next.langGraphOutputFields !== undefined) {
    next.outputFields = next.langGraphOutputFields;
  }
  if (next.trackTokenUsage === undefined && next.langGraphTrackTokenUsage !== undefined) {
    next.trackTokenUsage = next.langGraphTrackTokenUsage;
  }
  if (next.targetPageId === undefined && next.clientDeliveryTargetPageId !== undefined) {
    next.targetPageId = next.clientDeliveryTargetPageId;
  }
  if (next.eventName === undefined && next.clientDeliveryEventName !== undefined) {
    next.eventName = next.clientDeliveryEventName;
  }
  if (
    next.room === undefined &&
    (next.langGraphStreamingRoom !== undefined || next.clientDeliveryRoom !== undefined)
  ) {
    next.room = next.langGraphStreamingRoom ?? next.clientDeliveryRoom;
  }
  if (next.kafkaNodeId === undefined && next.langGraphStreamingKafkaNodeId !== undefined) {
    next.kafkaNodeId = next.langGraphStreamingKafkaNodeId;
  }
  if (next.kafkaTopic === undefined && next.langGraphStreamingKafkaTopic !== undefined) {
    next.kafkaTopic = next.langGraphStreamingKafkaTopic;
  }
  if (next.kafkaKey === undefined && next.langGraphStreamingKafkaKey !== undefined) {
    next.kafkaKey = next.langGraphStreamingKafkaKey;
  }
  if (next.redisNodeId === undefined && next.langGraphStreamingRedisNodeId !== undefined) {
    next.redisNodeId = next.langGraphStreamingRedisNodeId;
  }
  if (next.redisKey === undefined && next.langGraphStreamingRedisKey !== undefined) {
    next.redisKey = next.langGraphStreamingRedisKey;
  }
  if (
    next.pathParamBindings === undefined &&
    next.clientDeliveryPathParamBindings !== undefined
  ) {
    next.pathParamBindings = next.clientDeliveryPathParamBindings;
  }
  if (
    next.queryParamBindings === undefined &&
    next.clientDeliveryQueryParamBindings !== undefined
  ) {
    next.queryParamBindings = next.clientDeliveryQueryParamBindings;
  }
  if (next.historyFormat === undefined && next.langGraphHistoryFormat !== undefined) {
    next.historyFormat = next.langGraphHistoryFormat;
  }
  if (
    next.excludeToolMessages === undefined &&
    next.langGraphHistoryExcludeToolMessages !== undefined
  ) {
    next.excludeToolMessages = next.langGraphHistoryExcludeToolMessages;
  }
  if (
    next.paginationEnabled === undefined &&
    next.langGraphHistoryPaginationEnabled !== undefined
  ) {
    next.paginationEnabled = next.langGraphHistoryPaginationEnabled;
  }
  if (next.limitSource === undefined && next.langGraphHistoryLimitSource !== undefined) {
    next.limitSource = next.langGraphHistoryLimitSource;
  }
  if (next.limitDefault === undefined && next.langGraphHistoryLimitDefault !== undefined) {
    next.limitDefault = next.langGraphHistoryLimitDefault;
  }
  if (next.beforeSource === undefined && next.langGraphHistoryBeforeSource !== undefined) {
    next.beforeSource = next.langGraphHistoryBeforeSource;
  }
  if (next.historySelect === undefined && next.langGraphHistorySelect !== undefined) {
    next.historySelect = next.langGraphHistorySelect;
  }

  return next;
}

export const upsertLangGraphInvokeStepSchema = z.object({
  serviceNodeId: z
    .string()
    .optional()
    .describe("Existing `service` node ID (optional if `endpointId` is provided)"),
  endpointId: z
    .string()
    .optional()
    .describe("Existing Service endpoint ID (or identify via `method` + `route`)"),
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).optional(),
  route: z.string().optional().describe("Endpoint route e.g. '/api/chat'"),
  stepId: z.string().optional().describe("Existing `langgraph_invoke` step ID to update"),
  stepName: z.string().optional().describe("Display name for the pipeline step"),
  outputVariable: z.string().optional().describe("Step output variable name (e.g. 'agentResult' or 'chatHistory')"),

  // 1. Target Agent & Action
  langGraphTargetNodeId: z
    .string()
    .optional()
    .describe("Target `langgraph` node ID or label (auto-resolved if 1 agent exists)"),
  action: z
    .enum(["invoke", "history"])
    .default("invoke")
    .describe("'invoke' runs/streams the agent; 'history' fetches persisted checkpoint state/messages"),

  // 2. Session Thread ID (Checkpointer Memory)
  threadIdSource: z
    .string()
    .optional()
    .describe("Source expression for `configurable.thread_id`, e.g. 'body.threadId', 'params.threadId', 'headers.x-thread-id', or 'auth.userId'"),

  // 3. Conversation Messages & State Channel Payload
  messagesConfig: z
    .object({
      mode: z.enum(["single", "bulk"]).optional(),
      userMessageSource: z.string().optional().describe("e.g. 'body.message'"),
      systemMessageSource: z.string().optional().describe("Optional dynamic system prompt e.g. 'body.systemPrompt'"),
      aiMessageSource: z.string().optional(),
      bulkMessagesSource: z.string().optional().describe("e.g. 'body.messages' when mode='bulk'"),
      operation: z.enum(["append", "overwrite"]).optional(),
    })
    .optional()
    .describe("Messages channel mapping (Single Turn or Bulk History Array)"),
  stateMapping: z
    .record(z.string())
    .optional()
    .describe("Maps LangGraph state/input channel keys to sources, e.g. { ticketId: 'body.ticketId' }"),

  // 4. Realtime Streaming & Output Delivery
  streamingEnabled: z.boolean().optional().describe("Enable real-time token/state streaming"),
  streamingProtocol: z
    .enum(["sse", "raw", "websocket", "kafka", "redis_stream"])
    .optional()
    .describe("Streaming transport: 'sse' (default), 'raw', 'websocket', 'kafka', or 'redis_stream'"),
  streamModes: z
    .array(z.enum(["messages", "updates", "values", "custom"]))
    .optional()
    .describe("LangGraph streamMode(s): 'messages', 'updates', 'values', 'custom'"),
  includeReasoning: z.boolean().optional().describe("Stream extended thinking / reasoning tokens"),
  includeSubgraphs: z.boolean().optional().describe("Include subgraph namespace outputs (subgraphs: true)"),
  streamingFields: z
    .array(z.string())
    .optional()
    .describe("Filter streamed state channel keys (empty = all tokens)"),
  targetPageId: z
    .string()
    .optional()
    .describe("Target WebPage or Layout ID/label/route for SSE/WebSocket streaming (auto-creates/wires PageRef)"),
  eventName: z
    .string()
    .optional()
    .describe("Custom SSE event name or WebSocket event/channel (defaults to 'message' or 'agent_stream')"),
  room: z
    .string()
    .optional()
    .describe("WebSocket room source expression (defaults to threadIdSource)"),
  pathParamBindings: z
    .record(z.string())
    .optional()
    .describe("Dynamic route param mappings for target page (e.g. { id: 'params.id' })"),
  queryParamBindings: z
    .record(z.string())
    .optional()
    .describe("Query param mappings for target page"),
  kafkaNodeId: z.string().optional().describe("Kafka broker node ID when streamingProtocol='kafka'"),
  kafkaTopic: z.string().optional().describe("Kafka topic when streamingProtocol='kafka'"),
  kafkaKey: z.string().optional().describe("Kafka partition key source expression"),
  redisNodeId: z.string().optional().describe("Redis node ID when streamingProtocol='redis_stream'"),
  redisKey: z.string().optional().describe("Redis stream key or source expression"),
  outputMode: z
    .enum(["full_state", "specific_fields", "last_message"])
    .optional()
    .describe("Non-streaming step output shape"),
  outputFields: z
    .array(z.string())
    .optional()
    .describe("Selected state channels when outputMode='specific_fields'"),
  trackTokenUsage: z.boolean().optional().describe("Extract input/output/total/reasoning token usage"),
  wirePageRef: z
    .boolean()
    .default(true)
    .describe("Auto-create/connect PageRef node and WebPage realtimeConnections for SSE/WebSocket streaming"),

  // 5. History Config (when action='history')
  historyFormat: z
    .enum(["chat_messages", "full_state"])
    .optional()
    .describe("History format: 'chat_messages' or 'full_state'"),
  excludeToolMessages: z.boolean().optional(),
  paginationEnabled: z
    .boolean()
    .optional()
    .describe("Enable cursor pagination (getStateHistory limit & before)"),
  limitSource: z.string().optional().describe("e.g. 'query.limit'"),
  limitDefault: z.number().optional().describe("Fallback limit (default 20)"),
  beforeSource: z.string().optional().describe("e.g. 'query.before'"),
  historySelect: z.array(z.string()).optional(),

  autoSyncEndpointFields: z
    .boolean()
    .default(true)
    .describe("Automatically add missing body/query/header/param fields referenced by threadId, messages, stateMapping, or pagination to the endpoint contract"),
});

function resolveTargetLangGraphNode(
  nodes: readonly NodeLike[],
  requestedIdOrLabel?: string,
): NodeLike | undefined {
  const lgNodes = nodes.filter((n) => n.type === "langgraph");
  if (lgNodes.length === 0) return undefined;
  const raw = requestedIdOrLabel?.trim();
  if (!raw) {
    return lgNodes[0];
  }
  const byId = lgNodes.find((n) => n.id === raw);
  if (byId) return byId;
  const norm = normalizeIdentifierKey(raw);
  const byLabel = lgNodes.find(
    (n) => normalizeIdentifierKey(n.data?.label) === norm,
  );
  if (byLabel) return byLabel;
  return lgNodes.length === 1 ? lgNodes[0] : undefined;
}

function ensureEndpointFieldForAccessor(
  accessor: string | undefined,
  contracts: {
    headers: ParamFieldLike[];
    pathParams: ParamFieldLike[];
    queryParams: ParamFieldLike[];
    requestBodyFields: ParamFieldLike[];
  },
  defaultType = "string",
  required = false,
): boolean {
  if (!accessor || typeof accessor !== "string") return false;
  const trimmed = accessor.trim();
  if (!trimmed) return false;

  const dotIdx = trimmed.indexOf(".");
  if (dotIdx <= 0) return false;
  const prefix = trimmed.slice(0, dotIdx).toLowerCase();
  const fieldName = trimmed.slice(dotIdx + 1).split(".")[0]?.trim();
  if (!fieldName) return false;

  const existsIn = (list: ParamFieldLike[]) =>
    list.some(
      (f) =>
        normalizeIdentifierKey(f.name) === normalizeIdentifierKey(fieldName),
    );

  if (prefix === "body" && !existsIn(contracts.requestBodyFields)) {
    contracts.requestBodyFields.push({
      id: generateCanvasId("param"),
      name: fieldName,
      type: defaultType,
      required,
    });
    return true;
  }
  if (prefix === "query" && !existsIn(contracts.queryParams)) {
    contracts.queryParams.push({
      id: generateCanvasId("param"),
      name: fieldName,
      type: defaultType,
      required,
    });
    return true;
  }
  if (prefix === "headers" && !existsIn(contracts.headers)) {
    contracts.headers.push({
      id: generateCanvasId("param"),
      name: fieldName,
      type: defaultType,
      required,
    });
    return true;
  }
  if (prefix === "params" && !existsIn(contracts.pathParams)) {
    contracts.pathParams.push({
      id: generateCanvasId("param"),
      name: fieldName,
      type: defaultType,
      required: true,
    });
    return true;
  }
  return false;
}

function findInvokingWebPage(
  nodes: readonly NodeLike[],
  edges: readonly EdgeLike[],
  serviceNodeId: string,
  endpointId: string,
): NodeLike | undefined {
  const targetHandle = getEndpointInHandle(endpointId);
  const edge = edges.find(
    (e) =>
      e.target === serviceNodeId &&
      e.targetHandle === targetHandle &&
      nodes.some((n) => n.id === e.source && n.type === "webPage"),
  );
  if (edge) {
    return nodes.find((n) => n.id === edge.source && n.type === "webPage");
  }
  return undefined;
}

function resolveStreamTargetPage(
  nodes: readonly NodeLike[],
  edges: readonly EdgeLike[],
  serviceNodeId: string,
  endpointId: string,
  requestedTargetPageId?: string,
): NodeLike | undefined {
  const webPages = nodes.filter((n) => n.type === "webPage");
  if (webPages.length === 0) return undefined;
  if (requestedTargetPageId) {
    const matched = resolveTargetWebPage(webPages, requestedTargetPageId);
    if (matched) return matched;
  }
  return (
    findInvokingWebPage(nodes, edges, serviceNodeId, endpointId) ||
    webPages.find((p) => p.data?.isRoot === true || p.data?.label === "/") ||
    webPages[0]
  );
}

/**
 * Removes a derived RealtimeConnection matching `stepId` from a WebPage node.
 */
async function removeDerivedRealtimeConnectionFromPage(
  convex: Parameters<typeof fetchCanvasElements>[0],
  projectId: string,
  pageNode: NodeLike,
  stepId: string,
): Promise<void> {
  const existing =
    (pageNode.data?.realtimeConnections as RealtimeConnection[] | undefined) ||
    [];
  const filtered = existing.filter((c) => c.id !== stepId);
  if (filtered.length === existing.length) return;
  await convexPatchNodeData(convex, projectId, pageNode.id, {
    realtimeConnections: filtered,
  });
}

/**
 * Dedicated tool mirroring `LangGraphInvokeStepSection.tsx` in the UI:
 * configures a `langgraph_invoke` step on an existing Service endpoint
 * (invoke or history, thread ID, messages, state channels, streaming protocols,
 * PageRef + WebPage realtimeConnections wiring, token tracking, and history pagination).
 */
export const upsertLangGraphInvokeStepTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);

    const resolved = resolveServiceNodeAndEndpoint(
      nodes,
      snapshot.endpoints,
      input,
    );
    if (resolved.error || !resolved.serviceNode) {
      return (
        resolved.error ||
        `Error: service node "${input.serviceNodeId || ""}" not found.`
      );
    }
    const { serviceNode, existingEp } = resolved;

    if (!existingEp) {
      const targetLabel =
        input.endpointId ||
        `${input.method?.toUpperCase() || ""} ${input.route || ""}`.trim();
      return `Error: endpoint "${targetLabel}" not found on service "${serviceNode.id}". Create it first with \`upsert_service_endpoint\`.`;
    }

    const lgNode = resolveTargetLangGraphNode(nodes, input.langGraphTargetNodeId);
    if (!lgNode) {
      return `Error: no \`langgraph\` agent node found on canvas. Create one first with \`upsert_langgraph_agent\`.`;
    }

    const existingSteps = extractExistingPipelineSteps(existingEp);
    const existingStepIndex = existingSteps.findIndex((s) => {
      if (s.type !== "langgraph_invoke") return false;
      if (input.stepId && s.id === input.stepId) return true;
      if (
        input.langGraphTargetNodeId &&
        s.langGraphTargetNodeId === lgNode.id &&
        (s.langGraphAction || "invoke") === input.action
      ) {
        return true;
      }
      return (
        !input.stepId &&
        existingSteps.filter((st) => st.type === "langgraph_invoke").length === 1 &&
        (s.langGraphAction || "invoke") === input.action
      );
    });
    const prevStep =
      existingStepIndex >= 0 ? existingSteps[existingStepIndex] : undefined;
    const stepId =
      prevStep?.id || input.stepId || generateCanvasId("step-lg");

    const streamingEnabled =
      input.action === "invoke"
        ? (input.streamingEnabled ?? Boolean(prevStep?.langGraphStreamingEnabled))
        : false;
    const streamingProtocol = streamingEnabled
      ? input.streamingProtocol ??
        (prevStep?.langGraphStreamingProtocol as
          | "sse"
          | "raw"
          | "websocket"
          | "kafka"
          | "redis_stream"
          | undefined) ??
        (serviceNode.data?.enableSse
          ? "sse"
          : serviceNode.data?.enableWebSocket
            ? "websocket"
            : "sse")
      : undefined;

    // Resolve PageRef + target WebPage if SSE/WebSocket streaming is active
    let targetPage: NodeLike | undefined;
    let pageRefNodeId = prevStep?.clientDeliveryPageRefNodeId as
      | string
      | undefined;
    let targetPageId = prevStep?.clientDeliveryTargetPageId as
      | string
      | undefined;

    if (
      streamingEnabled &&
      input.wirePageRef !== false &&
      (streamingProtocol === "sse" || streamingProtocol === "websocket")
    ) {
      targetPage = resolveStreamTargetPage(
        nodes,
        edges,
        serviceNode.id,
        existingEp.id,
        input.targetPageId ?? targetPageId,
      );
      if (targetPage) {
        targetPageId = targetPage.id;
        const existingRef =
          (pageRefNodeId
            ? nodes.find((n) => n.id === pageRefNodeId && n.type === "page_ref")
            : undefined) ??
          nodes.find(
            (n) =>
              n.type === "page_ref" &&
              (n.data?.targetPageId === targetPage!.id ||
                n.data?.pageRefId === targetPage!.id),
          );

        if (existingRef) {
          pageRefNodeId = existingRef.id;
        } else {
          const newRefId = generateCanvasId("pageref");
          const pageLabel = String(targetPage.data?.label || "Page");
          const isLayout = Boolean(targetPage.data?.isLayout);
          const refData = buildPageRefData({
            label: `Ref: ${pageLabel}`,
            targetPageId: targetPage.id,
            targetPageLabel: pageLabel,
            targetPageSlug:
              typeof targetPage.data?.route === "string"
                ? targetPage.data.route
                : undefined,
            targetPageType: isLayout ? "layout" : "page",
            description: isLayout
              ? "Target layout reference for persistent real-time streaming"
              : "Target page reference for real-time delivery",
          });
          const position = computeNextTierPosition(nodes, "page_ref", {
            anchorNodeId: serviceNode.id,
            offsetX: 380,
          });
          await convexUpsertNode(
            convex,
            projectId,
            newRefId,
            "page_ref",
            position,
            refData,
          );
          pageRefNodeId = newRefId;
          nodes.push({
            id: newRefId,
            type: "page_ref",
            position,
            data: refData,
          });
        }
      }
    }

    const sanitizedEventName = input.eventName
      ? sanitizeStreamEventName(input.eventName)
      : undefined;
    const prevEventName =
      typeof prevStep?.clientDeliveryEventName === "string"
        ? prevStep.clientDeliveryEventName
        : undefined;
    const resolvedEventName = streamingEnabled
      ? sanitizedEventName ||
        prevEventName ||
        (streamingProtocol === "websocket" ? "agent_stream" : "message")
      : prevEventName;

    const nextStepDraft: PipelineStepLike = {
      ...(prevStep || {}),
      id: stepId,
      name:
        input.stepName?.trim() ||
        prevStep?.name ||
        (input.action === "history"
          ? "Fetch Chat History"
          : String(lgNode.data?.label || "Invoke AI Agent")),
      type: "langgraph_invoke",
      enabled: prevStep?.enabled ?? true,
      inputBindings: prevStep?.inputBindings || [],
      langGraphTargetNodeId: lgNode.id,
      langGraphAction: input.action,
      ...(input.outputVariable
        ? { outputVariable: input.outputVariable }
        : prevStep?.outputVariable
          ? { outputVariable: prevStep.outputVariable }
          : {}),
      ...(input.threadIdSource
        ? { langGraphThreadIdSource: input.threadIdSource }
        : prevStep?.langGraphThreadIdSource
          ? { langGraphThreadIdSource: prevStep.langGraphThreadIdSource }
          : {}),
      ...(input.messagesConfig
        ? {
            langGraphMessagesConfig: {
              ...(isPlainObject(prevStep?.langGraphMessagesConfig)
                ? prevStep.langGraphMessagesConfig
                : {}),
              ...input.messagesConfig,
            },
          }
        : {}),
      ...(input.stateMapping
        ? {
            langGraphStateMapping: {
              ...(isPlainObject(prevStep?.langGraphStateMapping)
                ? (prevStep.langGraphStateMapping as Record<string, string>)
                : {}),
              ...input.stateMapping,
            },
          }
        : {}),
      ...(input.outputMode ? { langGraphOutputMode: input.outputMode } : {}),
      ...(input.outputFields ? { langGraphOutputFields: input.outputFields } : {}),
      ...(input.trackTokenUsage !== undefined
        ? { langGraphTrackTokenUsage: input.trackTokenUsage }
        : {}),
    };

    if (input.action === "invoke") {
      nextStepDraft.langGraphStreamingEnabled = streamingEnabled;
      if (streamingEnabled && streamingProtocol) {
        nextStepDraft.langGraphStreamingProtocol = streamingProtocol;
        nextStepDraft.langGraphStreamModes =
          input.streamModes && input.streamModes.length > 0
            ? input.streamModes
            : (prevStep?.langGraphStreamModes as string[] | undefined) || [
                "messages",
              ];
        if (input.includeReasoning !== undefined) {
          nextStepDraft.langGraphStreamIncludeReasoning = input.includeReasoning;
        }
        if (input.includeSubgraphs !== undefined) {
          nextStepDraft.langGraphStreamSubgraphs = input.includeSubgraphs;
        }
        if (input.streamingFields) {
          nextStepDraft.langGraphStreamingFields = input.streamingFields;
        }
        if (streamingProtocol === "websocket" || streamingProtocol === "sse") {
          nextStepDraft.clientDeliveryProtocol =
            streamingProtocol === "websocket" ? "WEBSOCKET" : "SSE";
          if (targetPageId) nextStepDraft.clientDeliveryTargetPageId = targetPageId;
          if (pageRefNodeId) nextStepDraft.clientDeliveryPageRefNodeId = pageRefNodeId;
          if (resolvedEventName) {
            nextStepDraft.clientDeliveryEventName = resolvedEventName;
          }
          if (input.room) {
            nextStepDraft.langGraphStreamingRoom = input.room;
            nextStepDraft.clientDeliveryRoom = input.room;
          }
          if (input.pathParamBindings) {
            nextStepDraft.clientDeliveryPathParamBindings =
              input.pathParamBindings;
          }
          if (input.queryParamBindings) {
            nextStepDraft.clientDeliveryQueryParamBindings =
              input.queryParamBindings;
          }
        } else if (streamingProtocol === "kafka") {
          if (input.kafkaNodeId) {
            nextStepDraft.langGraphStreamingKafkaNodeId = input.kafkaNodeId;
          }
          if (input.kafkaTopic) {
            nextStepDraft.langGraphStreamingKafkaTopic = input.kafkaTopic;
          }
          if (input.kafkaKey) {
            nextStepDraft.langGraphStreamingKafkaKey = input.kafkaKey;
          }
        } else if (streamingProtocol === "redis_stream") {
          if (input.redisNodeId) {
            nextStepDraft.langGraphStreamingRedisNodeId = input.redisNodeId;
          }
          if (input.redisKey) {
            nextStepDraft.langGraphStreamingRedisKey = input.redisKey;
          }
        }
      } else {
        delete nextStepDraft.langGraphStreamingProtocol;
      }
    } else {
      nextStepDraft.langGraphStreamingEnabled = false;
      if (input.historyFormat) {
        nextStepDraft.langGraphHistoryFormat = input.historyFormat;
      }
      if (input.excludeToolMessages !== undefined) {
        nextStepDraft.langGraphHistoryExcludeToolMessages =
          input.excludeToolMessages;
      }
      if (input.paginationEnabled !== undefined) {
        nextStepDraft.langGraphHistoryPaginationEnabled =
          input.paginationEnabled;
      }
      if (input.limitSource) {
        nextStepDraft.langGraphHistoryLimitSource = input.limitSource;
      }
      if (input.limitDefault !== undefined) {
        nextStepDraft.langGraphHistoryLimitDefault = input.limitDefault;
      }
      if (input.beforeSource) {
        nextStepDraft.langGraphHistoryBeforeSource = input.beforeSource;
      }
      if (input.historySelect) {
        nextStepDraft.langGraphHistorySelect = input.historySelect;
      }
    }

    // Build updated pipelineSteps preserving order
    let nextSteps: PipelineStepLike[];
    if (existingStepIndex >= 0) {
      nextSteps = existingSteps.map((s, idx) =>
        idx === existingStepIndex ? nextStepDraft : s,
      );
    } else {
      const returnIdx = existingSteps.findIndex(
        (s) => s.type === "return_response",
      );
      if (returnIdx >= 0) {
        nextSteps = [
          ...existingSteps.slice(0, returnIdx),
          nextStepDraft,
          ...existingSteps.slice(returnIdx),
        ];
      } else {
        nextSteps = [...existingSteps, nextStepDraft];
      }
    }

    // Auto-sync missing endpoint contract fields referenced by this step
    const headers = extractExistingParams(existingEp.headers);
    const pathParams = extractExistingParams(existingEp.pathParams);
    const queryParams = extractExistingParams(existingEp.queryParams);
    const existingReqBody = extractExistingBody(existingEp.requestBody);
    const requestBodyFields = [...(existingReqBody?.fields || [])];

    if (input.autoSyncEndpointFields !== false) {
      const contractBag = {
        headers,
        pathParams,
        queryParams,
        requestBodyFields,
      };
      ensureEndpointFieldForAccessor(
        nextStepDraft.langGraphThreadIdSource as string | undefined,
        contractBag,
        "string",
        true,
      );
      const msgCfg = nextStepDraft.langGraphMessagesConfig as
        | {
            mode?: string;
            userMessageSource?: string;
            systemMessageSource?: string;
            aiMessageSource?: string;
            bulkMessagesSource?: string;
          }
        | undefined;
      if (msgCfg) {
        ensureEndpointFieldForAccessor(
          msgCfg.userMessageSource,
          contractBag,
          "string",
          true,
        );
        ensureEndpointFieldForAccessor(
          msgCfg.systemMessageSource,
          contractBag,
          "string",
          false,
        );
        ensureEndpointFieldForAccessor(
          msgCfg.aiMessageSource,
          contractBag,
          "string",
          false,
        );
        ensureEndpointFieldForAccessor(
          msgCfg.bulkMessagesSource,
          contractBag,
          "object[]",
          true,
        );
      }
      if (isPlainObject(nextStepDraft.langGraphStateMapping)) {
        for (const src of Object.values(nextStepDraft.langGraphStateMapping)) {
          if (typeof src === "string") {
            ensureEndpointFieldForAccessor(src, contractBag, "string", false);
          }
        }
      }
      if (
        input.action === "history" &&
        nextStepDraft.langGraphHistoryPaginationEnabled
      ) {
        ensureEndpointFieldForAccessor(
          (nextStepDraft.langGraphHistoryLimitSource as string | undefined) ||
            "query.limit",
          contractBag,
          "number",
          false,
        );
        ensureEndpointFieldForAccessor(
          (nextStepDraft.langGraphHistoryBeforeSource as string | undefined) ||
            "query.before",
          contractBag,
          "string",
          false,
        );
      }
    }

    const { nodeId: _drop, ...existingRest } = existingEp;
    const rawEndpointData: EndpointDataForBinding = {
      ...existingRest,
      requireAuth:
        typeof existingEp.requireAuth === "boolean"
          ? existingEp.requireAuth
          : undefined,
      headers,
      pathParams,
      queryParams,
      requestBody: {
        id: existingReqBody?.id || generateCanvasId("req"),
        fields: requestBodyFields,
      },
      pipelineSteps: nextSteps,
    };

    const endpointData = enrichEndpointPipelineSteps(rawEndpointData, nodes, {
      existingSteps,
      serviceNode,
    });

    await convexUpsertEndpoint(
      convex,
      projectId,
      serviceNode.id,
      existingEp.id,
      endpointData,
    );

    const configuredStep = (
      (endpointData.pipelineSteps as PipelineStepLike[] | undefined) || []
    ).find((s) => s.id === stepId) ?? nextStepDraft;

    // Wire LangGraph -> Service endpoint if not already wired
    const wireNotes: string[] = [];
    const lgEdgeExists = edges.some(
      (e) =>
        (e.source === lgNode.id &&
          e.target === serviceNode.id &&
          e.targetHandle === getEndpointInHandle(existingEp.id)) ||
        (e.source === serviceNode.id &&
          e.target === lgNode.id &&
          e.sourceHandle === getEndpointInHandle(existingEp.id)),
    );
    if (!lgEdgeExists) {
      const lgWire = await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: lgNode.id,
        targetNodeId: serviceNode.id,
        sourceHandle: LANGGRAPH_OUT_HANDLE,
        targetHandle: getEndpointInHandle(existingEp.id),
      });
      if (lgWire.ok) wireNotes.push(lgWire.message);
    }

    // Wire Service -> PageRef -> WebPage & sync WebPage.realtimeConnections for SSE/WS
    if (
      streamingEnabled &&
      input.wirePageRef !== false &&
      targetPage &&
      pageRefNodeId &&
      (streamingProtocol === "sse" || streamingProtocol === "websocket")
    ) {
      // If target page changed from a previous page, remove stale derived connection
      const prevPageId = prevStep?.clientDeliveryTargetPageId as
        | string
        | undefined;
      if (prevPageId && prevPageId !== targetPage.id) {
        const prevPageNode = nodes.find(
          (n) => n.id === prevPageId && n.type === "webPage",
        );
        if (prevPageNode) {
          await removeDerivedRealtimeConnectionFromPage(
            convex,
            projectId,
            prevPageNode,
            stepId,
          );
        }
      }

      const svcToRefWire = await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: serviceNode.id,
        targetNodeId: pageRefNodeId,
        sourceHandle: getEndpointOutHandle(existingEp.id),
        targetHandle: PAGE_REF_IN_HANDLE,
      });
      if (svcToRefWire.ok) wireNotes.push(svcToRefWire.message);

      const protocolUpper =
        streamingProtocol === "websocket" ? "WEBSOCKET" : "SSE";
      const derivedConnection: RealtimeConnection = {
        id: stepId,
        protocol: protocolUpper,
        eventName:
          (configuredStep.clientDeliveryEventName as string | undefined) ||
          (protocolUpper === "WEBSOCKET" ? "agent_stream" : "message"),
        ...(configuredStep.clientDeliveryRoom ||
        configuredStep.langGraphStreamingRoom
          ? {
              room: String(
                configuredStep.clientDeliveryRoom ||
                  configuredStep.langGraphStreamingRoom,
              ),
            }
          : {}),
        description: existingEp.name || configuredStep.name || undefined,
        sourceStepName: configuredStep.name || "LangGraph Agent",
        sourceStepType: "langgraph_invoke",
        sourceServiceNodeId: serviceNode.id,
        sourceServiceLabel:
          typeof serviceNode.data?.label === "string"
            ? serviceNode.data.label
            : undefined,
        sourceEventId: existingEp.id,
        sourceItemName: existingEp.name || "Endpoint",
        sourceItemType: "endpoint",
        isLangGraph: true,
        langGraphTargetNodeId: lgNode.id,
        ...(Array.isArray(configuredStep.langGraphStreamModes)
          ? {
              langGraphStreamModes:
                configuredStep.langGraphStreamModes as string[],
            }
          : {}),
        ...(Array.isArray(configuredStep.langGraphStreamingFields)
          ? {
              langGraphStreamingFields:
                configuredStep.langGraphStreamingFields as string[],
            }
          : {}),
        ...(configuredStep.langGraphStreamIncludeReasoning !== undefined
          ? {
              langGraphStreamIncludeReasoning: Boolean(
                configuredStep.langGraphStreamIncludeReasoning,
              ),
            }
          : {}),
        ...(isPlainObject(configuredStep.clientDeliveryPathParamBindings)
          ? {
              pathParamBindings:
                configuredStep.clientDeliveryPathParamBindings as Record<
                  string,
                  string
                >,
            }
          : {}),
        ...(isPlainObject(configuredStep.clientDeliveryQueryParamBindings)
          ? {
              queryParamBindings:
                configuredStep.clientDeliveryQueryParamBindings as Record<
                  string,
                  string
                >,
            }
          : {}),
      };

      const existingRtcs =
        (targetPage.data?.realtimeConnections as
          | RealtimeConnection[]
          | undefined) || [];
      await convexPatchNodeData(convex, projectId, targetPage.id, {
        realtimeConnections: [
          ...existingRtcs.filter((c) => c.id !== stepId),
          derivedConnection,
        ],
      });

      const refToPageWire = await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: pageRefNodeId,
        targetNodeId: targetPage.id,
        sourceHandle: PAGE_REF_OUT_HANDLE,
        targetHandle: getWebPageRtcRightInHandle(stepId),
      });
      if (refToPageWire.ok) wireNotes.push(refToPageWire.message);

      // Ensure service node protocol capability flag is enabled
      if (streamingProtocol === "sse" && !serviceNode.data?.enableSse) {
        await convexPatchNodeData(convex, projectId, serviceNode.id, {
          enableSse: true,
        });
      } else if (
        streamingProtocol === "websocket" &&
        !serviceNode.data?.enableWebSocket
      ) {
        await convexPatchNodeData(convex, projectId, serviceNode.id, {
          enableWebSocket: true,
        });
      }
    } else if (
      (!streamingEnabled ||
        (streamingProtocol !== "sse" && streamingProtocol !== "websocket")) &&
      prevStep?.clientDeliveryTargetPageId
    ) {
      const prevPageNode = nodes.find(
        (n) =>
          n.id === prevStep.clientDeliveryTargetPageId && n.type === "webPage",
      );
      if (prevPageNode) {
        await removeDerivedRealtimeConnectionFromPage(
          convex,
          projectId,
          prevPageNode,
          stepId,
        );
      }
    }

    return JSON.stringify({
      ok: true,
      serviceNodeId: serviceNode.id,
      endpointId: existingEp.id,
      method: existingEp.type,
      route: existingEp.name,
      stepId,
      action: configuredStep.langGraphAction,
      langGraphTargetNodeId: lgNode.id,
      streamingEnabled: Boolean(configuredStep.langGraphStreamingEnabled),
      streamingProtocol: configuredStep.langGraphStreamingProtocol ?? null,
      streamModes: configuredStep.langGraphStreamModes ?? null,
      targetPageId: targetPage?.id ?? null,
      pageRefNodeId: pageRefNodeId ?? null,
      eventName: configuredStep.clientDeliveryEventName ?? null,
      wireNotes,
    });
  },
  {
    name: "upsert_langgraph_invoke_step",
    description:
      "Create or update a `langgraph_invoke` pipeline step on an existing Service endpoint with full parity for `LangGraphInvokeStepSection.tsx`: agent targeting, invoke vs history action, thread ID & contract field auto-sync, single/bulk messagesConfig, stateMapping, SSE/raw/WebSocket/Kafka/Redis streaming, streamModes, reasoning/subgraph flags, token tracking, PageRef + WebPage `realtimeConnections` auto-wiring, and history cursor pagination.",
    verboseParsingErrors: true,
    schema: z.preprocess(
      normalizeLangGraphInvokeStepInput,
      upsertLangGraphInvokeStepSchema,
    ),
  },
);
