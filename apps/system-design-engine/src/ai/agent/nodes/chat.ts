import { RunnableConfig } from "@langchain/core/runnables";
import { AIMessage, SystemMessage } from "@langchain/core/messages";
import { GraphAnnotation } from "../../state";
import { SupportedChatModel } from "../../llmFactory";
import { buildChatAssistantPrompt } from "../../prompts";
import { invokeTextOnlyLLM, sanitizeMessages } from "../utils";
import { TRIVIAL_GREETING_RE } from "./intent";

export function createChatNode(llm: SupportedChatModel) {
  const chatAgent = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const lastMessage = state.messages[state.messages.length - 1];
    const lastText =
      lastMessage?.type === "human"
        ? (typeof lastMessage.content === "string"
            ? lastMessage.content
            : JSON.stringify(lastMessage.content)
          ).trim()
        : "";

    if (lastText.length > 0 && lastText.length <= 40 && TRIVIAL_GREETING_RE.test(lastText)) {
      const reply = /^(?:thanks?|thank\s+you|thx)[!.\s]*$/i.test(lastText)
        ? "You're welcome! Let me know whenever you want to inspect, modify, or build out your architecture."
        : "Hello! How can I help you with your system architecture today?";
      return { messages: [new AIMessage(reply)] };
    }

    const systemMsg = new SystemMessage(
      buildChatAssistantPrompt(state.canvasStateContext, state.requirements, {
        askBeforeSpecOrPlanEdit: state.askBeforeSpecOrPlanEdit,
        plan: state.implementationPlan,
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
