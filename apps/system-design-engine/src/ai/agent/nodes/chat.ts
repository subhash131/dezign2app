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
      buildChatAssistantPrompt(state.canvasStateContext, state.requirements, {
        referencedEntities: state.referencedEntities,
      }),
    );
    const recentHistory = sanitizeMessages(state.messages).slice(-8);
    const response = await invokeTextOnlyLLM(
      llm,
      [systemMsg, ...recentHistory],
      config,
    );
    return { messages: [response] };
  };

  return { chatAgent };
}
