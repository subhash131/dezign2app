import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import type { DirectEditPlanStep } from "@workspace/types";
import {
  ensureFeatureRoadmapInPlan,
  getActiveFeatureProgress,
} from "../../../agent/featureSlices";
import { invokeStructuredOutputLLM } from "../../../agent/utils";
import {
  buildClarifyPrompt,
  buildDesignPlannerPrompt,
  buildEditPlannerPrompt,
  filterUnsupportedStudioQuestions,
} from "../prompts";
import type { StudioPipelineRuntime } from "../runtime";
import {
  clarifySchema,
  editPlanSchema,
  type StudioAgentState,
  type StudioRequirementsState,
} from "../types";

export function createClarifyAgentNode(rt: StudioPipelineRuntime) {
  const { prompt, signal } = rt.input;

  return async (state: StudioAgentState) => {
    return await rt.withAgentStep<Partial<StudioAgentState>>(
      "clarifyAgent",
      async () => {
        const hasDefaultsOrConfirm =
          /\b(use defaults|use sensible defaults|you decide|default setup|just build|skip questions|confirm|proceed|go ahead)\b/i.test(
            prompt,
          );
        if (
          hasDefaultsOrConfirm ||
          rt.inferred.prevAiWasClarification ||
          state.requirements.status === "confirmed"
        ) {
          return {
            result: {
              requirements: {
                ...state.requirements,
                status: "confirmed" as const,
                functional:
                  state.requirements.functional.length > 0
                    ? state.requirements.functional
                    : [prompt],
              },
            },
            summary: "Confirmed requirements",
          };
        }

        const clarifyPrompt = new SystemMessage(
          buildClarifyPrompt({
            studioSummaryJson: rt.initialStudio.studioSummaryJson,
            historyText: rt.historyText,
          }),
        );

        const { parsed } = await invokeStructuredOutputLLM(
          rt.models.router,
          clarifySchema,
          [clarifyPrompt, new HumanMessage(prompt)],
          { signal, tags: ["internal_silent"], metadata: { internalSilent: true } },
          { name: "studio_clarify" },
        );

        const questions = filterUnsupportedStudioQuestions(
          parsed?.questions ?? [],
        );
        const shouldAsk =
          Boolean(parsed?.needsClarification) && questions.length > 0;
        const reqState: StudioRequirementsState = {
          status: shouldAsk ? "pending" : "confirmed",
          functional: parsed?.functional?.length ? parsed.functional : [prompt],
          nonFunctional: parsed?.nonFunctional ?? [],
          assumptions: parsed?.assumptions ?? [],
        };

        if (shouldAsk) {
          const qLines = questions
            .slice(0, 4)
            .map(
              (q, idx) => `${idx + 1}. ${q.replace(/^\d+[.)]\s*/, "").trim()}`,
            )
            .join("\n");
          const msgText = `Before drafting the Studio design & roadmap, please clarify these details (or reply **"use defaults"**):\n\n${qLines}`;
          rt.emitText(msgText);
          return {
            result: {
              requirements: reqState,
              finalSummary: msgText,
              emittedDirectReply: true,
            },
            summary: `Asked ${Math.min(questions.length, 4)} clarifying questions`,
          };
        }

        return {
          result: { requirements: reqState },
          summary: "Confirmed requirements",
        };
      },
    );
  };
}

export function createDesignPlannerAgentNode(rt: StudioPipelineRuntime) {
  const { prompt, onPlan } = rt.input;

  return async (state: StudioAgentState) => {
    return await rt.withAgentStep("designPlannerAgent", async () => {
      const isRevision =
        state.planStatus === "proposed" && state.planContent.trim().length > 0;
      const designSystemPrompt = new SystemMessage(
        buildDesignPlannerPrompt({
          baseSystemPrompt: rt.baseSystemPrompt,
          isRevision,
          planContent: state.planContent,
          requirements: state.requirements,
          prompt,
        }),
      );

      const content = await rt.streamModelOutput(
        rt.models.planner,
        [designSystemPrompt, new HumanMessage(prompt)],
        "designPlannerAgent",
        { forwardText: true },
      );

      if (!content) {
        throw new Error(
          "Studio Design Planner returned an empty response. Please retry or check your model configuration.",
        );
      }

      onPlan?.(content);

      return {
        result: {
          planContent: content,
          planStatus: "proposed" as const,
          finalSummary: `<!-- MINI_DESIGN_CARD -->\n${content}`,
          emittedDirectReply: true,
        },
        summary: isRevision
          ? "Revised Studio design"
          : "Drafted Studio design & roadmap",
      };
    });
  };
}

export function createApprovePlanAgentNode(rt: StudioPipelineRuntime) {
  const { prompt, onPlan, onPlanSteps } = rt.input;

  return async (state: StudioAgentState) => {
    return await rt.withAgentStep("approvePlanAgent", async () => {
      const withRoadmap = await ensureFeatureRoadmapInPlan({
        planContent: state.planContent || "",
        llm: rt.models.router,
      });
      const progress = getActiveFeatureProgress(withRoadmap, prompt);
      const activeFeature = progress.activeFeature;
      const steps: DirectEditPlanStep[] = activeFeature
        ? [
            {
              id: "step-1",
              order: 1,
              title: `Build ${activeFeature.title}`,
              operation: "update",
              status: "in_progress",
            },
            {
              id: "step-2",
              order: 2,
              title: "Verify Studio tree & invariants",
              operation: "verify",
              status: "pending",
            },
          ]
        : [];
      if (steps.length > 0) {
        onPlanSteps?.(steps);
      }
      onPlan?.(withRoadmap);

      return {
        result: {
          planContent: withRoadmap,
          planStatus: "approved" as const,
          activeFeature,
          remainingFeatures: progress.remainingFeatures,
          directEditPlan: steps,
        },
        summary: activeFeature
          ? `Starting Feature ${activeFeature.order}: ${activeFeature.title}`
          : "Roadmap approved — starting build",
      };
    });
  };
}

export function createEditPlannerAgentNode(rt: StudioPipelineRuntime) {
  const { prompt, signal, onPlan, onPlanSteps } = rt.input;

  return async () => {
    return await rt.withAgentStep<Partial<StudioAgentState>>(
      "editPlannerAgent",
      async () => {
        const plannerPrompt = new SystemMessage(
          buildEditPlannerPrompt({
            studioSummaryJson: rt.initialStudio.studioSummaryJson,
            mentionedText: rt.mentionedText,
            historyText: rt.historyText,
          }),
        );

        const { parsed } = await invokeStructuredOutputLLM(
          rt.models.planner,
          editPlanSchema,
          [plannerPrompt, new HumanMessage(prompt)],
          { signal, tags: ["internal_silent"], metadata: { internalSilent: true } },
          { name: "studio_edit_plan" },
        );

        if (parsed && !parsed.isValid) {
          const msg =
            parsed.validationMessage?.trim() ||
            "I couldn't find the referenced component in the current Studio tree. Try @mentioning the exact frame or component.";
          rt.emitText(msg);
          return {
            result: {
              editPlanValid: false,
              directEditPlan: [],
              finalSummary: msg,
              emittedDirectReply: true,
            },
            summary: "Target missing or ambiguous",
          };
        }

        const rawSteps = parsed?.steps ?? [];
        const steps: DirectEditPlanStep[] =
          rawSteps.length > 0
            ? rawSteps.map((s, idx) => ({
                id: `step-${idx + 1}`,
                order: idx + 1,
                title: s.title.trim(),
                operation: s.operation,
                ...(s.target?.trim() ? { target: s.target.trim() } : {}),
                status: idx === 0 ? "in_progress" : "pending",
              }))
            : [
                {
                  id: "step-1",
                  order: 1,
                  title: "Apply requested Studio edit",
                  operation: "update",
                  status: "in_progress",
                },
                {
                  id: "step-2",
                  order: 2,
                  title: "Verify updated Studio tree",
                  operation: "verify",
                  status: "pending",
                },
              ];

        onPlanSteps?.(steps);
        const planMarkdown = steps.map((s) => `- ${s.title}`).join("\n");
        onPlan?.(planMarkdown);

        return {
          result: {
            editPlanValid: true,
            directEditPlan: steps,
          },
          summary: `Planned ${steps.length} ${steps.length === 1 ? "step" : "steps"}`,
        };
      },
    );
  };
}
