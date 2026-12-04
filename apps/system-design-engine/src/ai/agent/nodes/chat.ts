import { RunnableConfig } from "@langchain/core/runnables";
import { SystemMessage } from "@langchain/core/messages";
import { GraphAnnotation } from "../../state";
import { SupportedChatModel } from "../../llmFactory";
import { buildChatAssistantPrompt } from "../../prompts";
import { invokeTextOnlyLLM, sanitizeMessages } from "../utils";

export function createChatNode(llm: SupportedChatModel) {
  const chatAgent = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const systemMsg = new SystemMessage(
      buildChatAssistantPrompt(state.canvasStateContext),
    );
    const response = await invokeTextOnlyLLM(
      llm,
      [systemMsg, ...sanitizeMessages(state.messages)],
      config,
    );
    return { messages: [response] };
  };

  return { chatAgent };
}
