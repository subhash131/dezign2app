import type { RunnableConfig } from "@langchain/core/runnables";
import { ToolMessage } from "@langchain/core/messages";
import { ToolNode } from "@langchain/langgraph/prebuilt";
import { logger } from "@workspace/logger";
import { GraphAnnotation } from "../../state";
import { allTools } from "../../tools";
import { getMessageToolCalls } from "../utils";

const UPSERT_SECTION_SCHEMA_HINT =
  '\nFix the exact validation issue(s) listed above (✖ ... → at <field>). Example valid payload: { "webPageNodeId": "<pageId>", "name": "Check Health", "actions": [{ "name": "checkHealth", "event": "click", "actionSteps": [{ "type": "api_call", "method": "GET", "route": "/health", "serviceNodeId": "<serviceId>", "endpointId": "<endpointId>" }] }], "componentBindings": [{ "component": "button", "label": "Check Health", "actionName": "checkHealth" }] }.';

export function createToolExecutorNode() {
  const toolNode = new ToolNode(allTools);

  const customToolNode = async (
    state: typeof GraphAnnotation.State,
    config?: RunnableConfig,
  ) => {
    const lastMessage = state.messages[state.messages.length - 1];
    const toolCalls = getMessageToolCalls(lastMessage);
    if (!lastMessage || toolCalls.length === 0) {
      return { messages: [] };
    }

    const numCalls = toolCalls.length;
    logger.info(
      `[customToolNode] Executing ${numCalls} tool call(s): ${toolCalls.map((c) => `${c.name}(keys=[${Object.keys(c.args || {}).join(",")}])`).join("; ")}`,
    );
    const result = (await toolNode.invoke(
      { messages: [lastMessage] },
      {
        ...config,
        configurable: {
          ...(config?.configurable || {}),
          state,
        },
      },
    )) as { messages?: unknown[] };

    const messages = Array.isArray(result?.messages)
      ? result.messages.map((msg) => {
          if (msg instanceof ToolMessage) {
            const contentPreview =
              typeof msg.content === "string"
                ? msg.content.replace(/\s+/g, " ").slice(0, 240)
                : "";
            const logFn = msg.status === "error" ? logger.error : logger.info;
            logFn(
              `[customToolNode] Result name=${msg.name} status=${msg.status ?? "success"} preview="${contentPreview}"`,
            );
          }
          if (
            msg instanceof ToolMessage &&
            msg.name === "upsert_web_page_section" &&
            typeof msg.content === "string" &&
            msg.content.includes("Received tool input did not match expected schema")
          ) {
            return new ToolMessage({
              content: `${msg.content}${UPSERT_SECTION_SCHEMA_HINT}`,
              tool_call_id: msg.tool_call_id,
              name: msg.name,
              status: msg.status,
            });
          }
          return msg;
        })
      : [];

    return { ...result, messages, toolCallCount: numCalls };
  };

  return { customToolNode };
}
