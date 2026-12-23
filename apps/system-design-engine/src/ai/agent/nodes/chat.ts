import { RunnableConfig } from "@langchain/core/runnables";
import { SystemMessage } from "@langchain/core/messages";
import { GraphAnnotation } from "../../state";
import { SupportedChatModel } from "../../llmFactory";
import { buildChatAssistantPrompt } from "../../prompts";
import { ensureFreshCanvasSnapshot } from "../../canvasFreshness";
import { formatSnapshotCanvasState } from "../../utils";
import { invokeTextOnlyLLM, sanitizeMessages } from "../utils";

export function createChatNode(llm: SupportedChatModel) {
  const chatAgent = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    let canvasText = state.canvasStateContext;
    if (state.projectId && state.convexUrl) {
      try {
        const fresh = await ensureFreshCanvasSnapshot(state);
        if (fresh.snapshot) {
          canvasText = formatSnapshotCanvasState(fresh.snapshot, {
            includeToon: false,
          });
        }
      } catch {
        // Fallback to existing state context
      }
    }
    const systemMsg = new SystemMessage(
      buildChatAssistantPrompt(canvasText, state.requirements, {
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
