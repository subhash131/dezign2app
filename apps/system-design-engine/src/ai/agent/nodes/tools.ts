import { ToolNode } from "@langchain/langgraph/prebuilt";
import { GraphAnnotation } from "../../state";
import { allTools } from "../../tools";
import { getMessageToolCalls } from "../utils";

export function createToolExecutorNode() {
  const toolNode = new ToolNode(allTools);

  const customToolNode = async (state: typeof GraphAnnotation.State) => {
    const lastMessage = state.messages[state.messages.length - 1];
    const toolCalls = getMessageToolCalls(lastMessage);
    if (!lastMessage || toolCalls.length === 0) {
      return { messages: [] };
    }

    const numCalls = toolCalls.length;
    const result = await toolNode.invoke(
      { messages: [lastMessage] },
      { configurable: { state } },
    );
    return { ...result, toolCallCount: numCalls };
  };

  return { customToolNode };
}
