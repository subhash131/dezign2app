import type { RunnableConfig } from "@langchain/core/runnables";
import { AIMessage, ToolMessage } from "@langchain/core/messages";
import { ToolNode } from "@langchain/langgraph/prebuilt";
import { logger } from "@workspace/logger";
import type { SupportedChatModel } from "../../llmFactory";
import { type CachedWebPageSlices, GraphAnnotation } from "../../state";
import { allTools, expandToolCallsWithActionGenerators } from "../../tools";
import { auditCanvasDomainTool } from "./chat";
import { ensureFreshCanvasSnapshot } from "../../canvasFreshness";
import { formatSnapshotCanvasState } from "../../utils";
import { getMessageToolCalls } from "../utils";

const READ_ONLY_CANVAS_TOOLS = new Set([
  "inspect_canvas_graph",
  "query_canvas_nodes",
  "get_node_details",
  "traverse_canvas_graph",
  "get_webpage_sections",
  "get_webpage_hooks",
  "get_webpage_actions",
  "get_webpage_components",
  "get_webpage_realtime",
  "search_npm_packages",
  "inspect_studio_components",
  "inspect_studio_tree",
]);

const SCHEMA_HINTS_BY_TOOL: Record<string, string> = {
  upsert_web_page_section:
    '\nFix the exact validation issue(s) listed above (✖ ... → at <field>). Example valid payload: { "webPageNodeId": "<pageId>", "name": "Check Health", "actions": [{ "name": "checkHealth", "event": "click", "actionSteps": [{ "type": "api_call", "method": "GET", "route": "/health", "serviceNodeId": "<serviceId>", "endpointId": "<endpointId>" }] }], "componentBindings": [{ "component": "button", "label": "Check Health", "actionName": "checkHealth" }] }.',
  upsert_service_endpoint:
    '\nFix the exact validation issue(s) listed above (✖ ... → at <field>). Every item in `pipelineSteps[]` MUST include `type` (one of: "auth_verify", "variable", "condition", "try_catch", "switch", "parallel", "loop", "early_return", "db_operation", "redis_operation", "storage_operation", "transform", "payments_operation", "email_send", "kafka_publish", "service_call", "external_call", "langgraph_invoke", "sse", "websocket_emit", "webrtc_emit", "webhook_push", "return_response"). Example: { "serviceNodeId": "<serviceId>", "method": "POST", "route": "/conversations/ai", "pipelineSteps": [{ "name": "Invoke Agent", "type": "langgraph_invoke", "langGraphTargetNodeId": "<lgId>", "langGraphAction": "invoke", "outputVariable": "agentResult" }, { "name": "Return 200", "type": "return_response", "statusCode": 200, "inputBindings": [{ "argName": "body", "source": { "kind": "step_output", "stepId": "agentResult" } }] }] }.',
  upsert_endpoint_pipeline_steps:
    '\nFix the exact validation issue(s) listed above (✖ ... → at <field>). Provide `serviceNodeId`, `endpointId` (or `method` + `route`), and `pipelineSteps[]` where every step has `type` and `name`.',
  upsert_langgraph_agent:
    '\nFix the exact validation issue(s) listed above (✖ ... → at <field>). Include `label` (string, e.g. "AI Consultant Agent") and optional `provider`, `model`, `checkpointer`, `stateChannels`, `graphSteps`, `graphEdges`.',
  upsert_langgraph_tool_pipeline_steps:
    '\nFix the exact validation issue(s) listed above (✖ ... → at <field>). Provide `nodeId` (or omit if single LangGraph node), `toolId` or `toolName`, and `pipelineSteps[]` where every step has `type` and `name`.',
};

export function createToolExecutorNode(generatorLlm?: SupportedChatModel) {
  const toolNode = new ToolNode([...allTools, auditCanvasDomainTool]);

  const customToolNode = async (
    state: typeof GraphAnnotation.State,
    config?: RunnableConfig,
  ) => {
    const lastMessage = state.messages[state.messages.length - 1];
    const toolCalls = getMessageToolCalls(lastMessage);
    if (!lastMessage || toolCalls.length === 0) {
      return { messages: [] };
    }

    const expandedToolCalls = await expandToolCallsWithActionGenerators({
      toolCalls,
      state,
      generatorLlm,
      config,
    });
    const executionMessage = new AIMessage({
      content: typeof lastMessage.content === "string" ? lastMessage.content : "",
      tool_calls: expandedToolCalls,
    });

    const numCalls = expandedToolCalls.length;
    const toolCallById = new Map(
      expandedToolCalls
        .filter((c): c is typeof c & { id: string } => typeof c.id === "string" && c.id.length > 0)
        .map((c) => [c.id, c]),
    );
    logger.info(
      `[customToolNode] Executing ${numCalls} tool call(s): ${expandedToolCalls.map((c) => `${c.name}(keys=[${Object.keys(c.args || {}).join(",")}])`).join("; ")}`,
    );
    const hydratedSliceUpdates: Record<string, CachedWebPageSlices> = {};
    const result = (await toolNode.invoke(
      { messages: [executionMessage] },
      {
        ...config,
        configurable: {
          ...(config?.configurable || {}),
          state,
          onWebPageSliceHydrated: (nodeId: string, entry: CachedWebPageSlices) => {
            hydratedSliceUpdates[nodeId] = entry;
          },
        },
      },
    )) as { messages?: unknown[] };

    const messages = Array.isArray(result?.messages)
      ? result.messages.map((msg) => {
          if (msg instanceof ToolMessage) {
            const rawContent =
              typeof msg.content === "string"
                ? msg.content
                : JSON.stringify(msg.content ?? "");
            const isErrorResult =
              msg.status === "error" ||
              rawContent.startsWith("Error:") ||
              rawContent.startsWith("Failed") ||
              rawContent.includes("Received tool input did not match expected schema") ||
              /"ok"\s*:\s*false/.test(rawContent);
            if (isErrorResult) {
              const failedCall = msg.tool_call_id
                ? toolCallById.get(msg.tool_call_id)
                : undefined;
              let serializedArgs = "";
              if (failedCall?.args !== undefined) {
                try {
                  serializedArgs = JSON.stringify(failedCall.args).slice(0, 2000);
                } catch {
                  serializedArgs = "<unserializable>";
                }
              }
              logger.error(
                `[customToolNode] Error name=${msg.name} status=${msg.status ?? "error"} detail=${JSON.stringify(rawContent.slice(0, 2000))}${serializedArgs ? ` args=${serializedArgs}` : ""}`,
              );
            } else {
              const contentPreview = rawContent.replace(/\s+/g, " ").slice(0, 240);
              logger.info(
                `[customToolNode] Result name=${msg.name} status=${msg.status ?? "success"} preview="${contentPreview}"`,
              );
            }
          }
          const schemaHint = msg instanceof ToolMessage && msg.name ? SCHEMA_HINTS_BY_TOOL[msg.name] : undefined;
          if (
            msg instanceof ToolMessage &&
            schemaHint &&
            typeof msg.content === "string" &&
            msg.content.includes("Received tool input did not match expected schema")
          ) {
            return new ToolMessage({
              content: `${msg.content}${schemaHint}`,
              tool_call_id: msg.tool_call_id,
              name: msg.name,
              status: msg.status,
            });
          }
          return msg;
        })
      : [];

    const hasMutatingSuccess = messages.some((msg) => {
      if (!(msg instanceof ToolMessage)) return false;
      const toolName = typeof msg.name === "string" ? msg.name : "";
      if (!toolName || READ_ONLY_CANVAS_TOOLS.has(toolName)) return false;
      const raw =
        typeof msg.content === "string"
          ? msg.content
          : JSON.stringify(msg.content ?? "");
      return !(
        msg.status === "error" ||
        raw.startsWith("Error:") ||
        raw.startsWith("Failed") ||
        /"ok"\s*:\s*false/.test(raw)
      );
    });

    let snapshotUpdate: Partial<typeof GraphAnnotation.State> = {};
    if (hasMutatingSuccess && state.projectId && state.convexUrl) {
      try {
        const fresh = await ensureFreshCanvasSnapshot(state, {
          force: true,
          ignoreTargetedRefs: true,
        });
        if (fresh.snapshot) {
          snapshotUpdate = {
            canvasSnapshot: fresh.snapshot,
            ...(fresh.revision !== undefined
              ? { canvasRevision: fresh.revision }
              : {}),
            canvasStateContext: formatSnapshotCanvasState(fresh.snapshot),
            webPageSliceCache: {},
          };
        }
      } catch (err) {
        logger.warn(
          `[customToolNode] Failed to refresh canvasSnapshot after tool mutation: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    } else if (hasMutatingSuccess) {
      snapshotUpdate = { webPageSliceCache: {} };
    } else if (Object.keys(hydratedSliceUpdates).length > 0) {
      snapshotUpdate = {
        webPageSliceCache: {
          ...(state.webPageSliceCache ?? {}),
          ...hydratedSliceUpdates,
        },
      };
    }

    return { ...result, messages, toolCallCount: numCalls, ...snapshotUpdate };
  };

  return { customToolNode };
}
