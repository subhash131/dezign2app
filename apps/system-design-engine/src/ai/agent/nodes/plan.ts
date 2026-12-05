import { RunnableConfig } from "@langchain/core/runnables";
import { AIMessage, SystemMessage } from "@langchain/core/messages";
import { ensureCanonicalLangGraphSchemaInMarkdown } from "@workspace/canvas";
import { api } from "@workspace/backend/_generated/api";
import {
  DEFAULT_PLAN,
  DEFAULT_REQUIREMENTS,
  GraphAnnotation,
  ImplementationPlanState,
} from "../../state";
import { getConvexClient } from "../../utils";
import { SupportedChatModel } from "../../llmFactory";
import {
  buildSchemaPlanPrompt,
  buildServicePlanPrompt,
  buildWebAppPlanPrompt,
} from "../../prompts";
import { invokeTextOnlyLLM, sanitizeMessages } from "../utils";

export function createPlanNodes(llm: SupportedChatModel) {
  const planAgent = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const activePhase = state.phase ?? 1;
    const req = state.requirements ?? DEFAULT_REQUIREMENTS;
    const priorPlan = state.implementationPlan ?? DEFAULT_PLAN;
    const isRevision =
      priorPlan.status === "proposed" && priorPlan.content.length > 0;

    const baseParams = {
      activePhase,
      req,
      priorPlan,
      isRevision,
      priorPhasesContext: state.priorPhasesContext,
      canvasStateContext: state.canvasStateContext,
    };
    const recentMsgs = sanitizeMessages(state.messages.slice(-8));
    const extractText = (res: { content?: unknown }) =>
      (typeof res.content === "string"
        ? res.content
        : JSON.stringify(res.content ?? "")
      )
        .replace(/<!--\s*(DESIGN_SPEC_CARD|CONFIRMED_DESIGN_SPEC)\s*-->/g, "")
        .trim();

    console.log("[DEBUG] Node: planAgent invoking LLM (1/3: Schema & Architecture)");
    const schemaRes = await invokeTextOnlyLLM(
      llm,
      [new SystemMessage(buildSchemaPlanPrompt(baseParams)), ...recentMsgs],
      config,
    );
    const schemaDraft = extractText(schemaRes);

    console.log("[DEBUG] Node: planAgent invoking LLM (2/3: WebApp & Pages)");
    const webAppRes = await invokeTextOnlyLLM(
      llm,
      [
        new SystemMessage(buildWebAppPlanPrompt({ ...baseParams, schemaDraft })),
        ...recentMsgs,
      ],
      config,
    );
    const webAppDraft = extractText(webAppRes);

    console.log("[DEBUG] Node: planAgent invoking LLM (3/3: Services & Pipelines)");
    const serviceRes = await invokeTextOnlyLLM(
      llm,
      [
        new SystemMessage(
          buildServicePlanPrompt({ ...baseParams, schemaDraft, webAppDraft }),
        ),
        ...recentMsgs,
      ],
      config,
    );
    const serviceDraft = extractText(serviceRes);

    const rawCleanContent = [schemaDraft, webAppDraft, serviceDraft]
      .filter(Boolean)
      .join("\n\n");
    const reqContext = [
      ...req.functional,
      ...req.nonFunctional,
      ...req.assumptions,
    ].join("\n");
    const { markdown: cleanContent } = ensureCanonicalLangGraphSchemaInMarkdown(
      rawCleanContent,
      reqContext,
    );
    const implementationPlan: ImplementationPlanState = {
      content: cleanContent,
      status: "proposed",
    };

    const markedContent = `<!-- DESIGN_SPEC_CARD -->\n${cleanContent}`;
    return { messages: [new AIMessage(markedContent)], implementationPlan };
  };

  async function persistPlanStatus(
    state: typeof GraphAnnotation.State,
    status: Exclude<ImplementationPlanState["status"], "none">,
    content: string,
  ) {
    if (!state.projectId || !state.convexUrl) return;
    try {
      const convex = getConvexClient(state);
      await convex.mutation(api.requirements.upsertPlan, {
        projectId: state.projectId,
        phase: state.phase ?? 1,
        content,
        status,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      console.error(`[DEBUG] Error upserting plan (${status}):`, reason);
      throw new Error(`Failed to save design plan (${status}) to Convex: ${reason}`);
    }
  }

  function resolveApprovedPlanContent(state: typeof GraphAnnotation.State): string {
    const existingContent = state.implementationPlan?.content?.trim();
    if (existingContent) return existingContent;

    for (let i = state.messages.length - 1; i >= 0; i--) {
      const msg = state.messages[i];
      if (msg?.type !== "ai") continue;
      const text = (
        typeof msg.content === "string"
          ? msg.content
          : JSON.stringify(msg.content)
      )
        .replace(/<!--\s*(DESIGN_SPEC_CARD|CONFIRMED_DESIGN_SPEC)\s*-->/g, "")
        .trim();
      if (text.length > 40) return text;
    }
    return "";
  }

  function createStageApprover(
    status: "approved" | "schema_approved" | "nodes_approved",
  ) {
    return async (state: typeof GraphAnnotation.State) => {
      const content =
        status === "approved"
          ? resolveApprovedPlanContent(state)
          : (state.implementationPlan ?? DEFAULT_PLAN).content;
      const approved: ImplementationPlanState = { content, status };
      await persistPlanStatus(state, status, content);
      return { implementationPlan: approved };
    };
  }

  return {
    planAgent,
    approvePlan: createStageApprover("approved"),
    approveSchema: createStageApprover("schema_approved"),
    approveNodes: createStageApprover("nodes_approved"),
  };
}
