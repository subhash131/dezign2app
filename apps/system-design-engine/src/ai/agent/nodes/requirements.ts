import { RunnableConfig } from "@langchain/core/runnables";
import { AIMessage, BaseMessage, SystemMessage } from "@langchain/core/messages";
import { api } from "@workspace/backend/_generated/api";
import { DEFAULT_REQUIREMENTS, GraphAnnotation } from "../../state";
import { getConvexClient } from "../../utils";
import { SupportedChatModel } from "../../llmFactory";
import {
  buildRequirementsDiscoveryPrompt,
  buildSyncRequirementsPrompt,
} from "../../prompts";
import {
  invokeTextOnlyLLM,
  parseRequirementsWithRetry,
  sanitizeMessages,
} from "../utils";

export function createRequirementsNodes(llm: SupportedChatModel) {
  const syncRequirements = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const existing = state.requirements ?? {
      functional: [],
      nonFunctional: [],
      assumptions: [],
      status: "pending" as const,
    };

    const conversation = state.messages
      .slice(-12)
      .map(
        (m: BaseMessage) =>
          `${m.type}: ${typeof m.content === "string" ? m.content : JSON.stringify(m.content)}`,
      )
      .join("\n");

    const prompt = buildSyncRequirementsPrompt({
      existing,
      conversation,
      canvasStateContext: state.canvasStateContext,
    });

    const parsed = await parseRequirementsWithRetry(llm, prompt, config);

    const requirements = parsed
      ? { ...parsed, status: "confirmed" as const }
      : { ...existing, status: "confirmed" as const };

    const activePhase = state.phase ?? 1;

    if (state.projectId && state.convexUrl) {
      try {
        const convex = getConvexClient(state);
        await convex.mutation(api.requirements.upsert, {
          projectId: state.projectId,
          phase: activePhase,
          ...requirements,
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        console.error("[DEBUG] Error upserting requirements:", reason);
        throw new Error(`Failed to persist requirements to Convex: ${reason}`);
      }
    }

    return { requirements };
  };

  const requirementsAgent = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const activePhase = state.phase ?? 1;
    const req = state.requirements ?? DEFAULT_REQUIREMENTS;
    const meaningfulFunctional = req.functional.filter(
      (f) => !/architecture defined via approved design specification/i.test(f),
    );
    const hasBaseline =
      meaningfulFunctional.length > 0 ||
      req.nonFunctional.length > 0 ||
      req.assumptions.length > 0;

    const prompt = new SystemMessage(
      buildRequirementsDiscoveryPrompt({
        activePhase,
        req,
        hasBaseline,
        priorPhasesContext: state.priorPhasesContext,
        canvasStateContext: state.canvasStateContext,
      }),
    );

    console.log("[DEBUG] Node: requirementsAgent invoking LLM");
    const response = await invokeTextOnlyLLM(
      llm,
      [prompt, ...sanitizeMessages(state.messages)],
      config,
    );
    const rawContent =
      typeof response.content === "string"
        ? response.content
        : JSON.stringify(response.content ?? "");
    const markedContent = rawContent.includes("<!-- DISCOVERY_CARD -->")
      ? rawContent
      : `<!-- DISCOVERY_CARD -->\n${rawContent}`;
    return { messages: [new AIMessage(markedContent)] };
  };

  return { syncRequirements, requirementsAgent };
}
