import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import {
  getActiveFeatureProgress,
  markFeatureCompletedInPlan,
} from "../../../agent/featureSlices";
import { invokeStructuredOutputLLM } from "../../../agent/utils";
import {
  auditStudioTreeInvariants,
  findDefaultPlaceholderNodes,
} from "../audits";
import { finalizePlanSteps } from "../helpers";
import { buildSummaryPrompt, buildVerifyPrompt } from "../prompts";
import type { StudioPipelineRuntime } from "../runtime";
import {
  MAX_STUDIO_VERIFY_RETRIES,
  verifySchema,
  type StudioAgentState,
} from "../types";

export function createVerifyAgentNode(rt: StudioPipelineRuntime) {
  const { prompt, signal, onPlan, onPlanSteps } = rt.input;

  return async (state: StudioAgentState) => {
    return await rt.withAgentStep("verifyAgent", async () => {
      const freshCtx = await rt.fetchLiveStudioContext();
      const auditWarnings = auditStudioTreeInvariants(
        freshCtx.root,
        rt.isLayout,
      );
      const newPlaceholderNodes = findDefaultPlaceholderNodes(
        freshCtx.root,
      ).filter((p) => !rt.initialPlaceholderIds.has(p.nodeId));
      const placeholderWarnings = newPlaceholderNodes.map(
        (p) =>
          `Unedited default placeholder "${p.value}" (${p.componentType}, targetNodeId: \`${p.nodeId}\` at ${p.slotPath}). Update it with real content (for \`text\` nodes, update both \`label\` and \`bindings.text\`) or delete it if unused.`,
      );
      const missingItems = [
        ...auditWarnings,
        ...placeholderWarnings,
        ...state.trailingFailures,
      ];

      const zeroMutation =
        state.mutatingSuccessCount === 0 && !state.studioUpdated;
      if (zeroMutation) {
        missingItems.push(
          "No Studio mutation tool succeeded in this turn; the requested edit was not persisted.",
        );
      }

      const verifyPrompt = new SystemMessage(
        buildVerifyPrompt({
          prompt,
          activeFeatureTitle: state.activeFeature?.title,
          mentionedText: rt.mentionedText,
          directEditPlan: state.directEditPlan,
          toolSummaries: state.toolSummaries,
          missingItems,
          studioSummaryJson: freshCtx.studioSummaryJson,
        }),
      );

      const { parsed } = await invokeStructuredOutputLLM(
        rt.models.verifier,
        verifySchema,
        [verifyPrompt],
        { signal, tags: ["internal_silent"], metadata: { internalSilent: true } },
        { name: "studio_verify" },
      );

      for (const item of parsed?.missingItems ?? []) {
        const trimmed = item.trim();
        if (
          trimmed &&
          !/^(?:none|n\/a|nothing)\.?$/i.test(trimmed) &&
          !missingItems.includes(trimmed)
        ) {
          missingItems.push(trimmed);
        }
      }

      const passed =
        Boolean(parsed?.passed ?? missingItems.length === 0) &&
        auditWarnings.length === 0 &&
        placeholderWarnings.length === 0 &&
        state.trailingFailures.length === 0 &&
        !zeroMutation;

      const summary =
        parsed?.summary?.trim() ||
        (passed
          ? "Verified the updated Studio tree against your request."
          : "Verification found gaps in the updated Studio tree.");

      const canRetry = !passed && state.verifyRetries < MAX_STUDIO_VERIFY_RETRIES;

      let nextPlanContent = state.planContent;
      let nextPlanStatus = state.planStatus;
      let nextRemaining = state.remainingFeatures;
      if (
        passed &&
        state.planStatus === "approved" &&
        state.activeFeature &&
        state.planContent
      ) {
        nextPlanContent = markFeatureCompletedInPlan(
          state.planContent,
          state.activeFeature,
        );
        const afterProgress = getActiveFeatureProgress(nextPlanContent);
        nextRemaining = afterProgress.remainingFeatures;
        nextPlanStatus =
          afterProgress.pendingFeatures.length > 0 ? "approved" : "completed";
        onPlan?.(nextPlanContent);
      }

      const nextSteps =
        state.directEditPlan.length > 0
          ? finalizePlanSteps(
              state.directEditPlan,
              passed || !canRetry ? passed : false,
            )
          : [];
      if (nextSteps.length > 0) {
        onPlanSteps?.(canRetry ? state.directEditPlan : nextSteps);
      }

      return {
        result: {
          currentTreeSummary: freshCtx.studioSummaryJson.slice(0, 6000),
          verifyRetries: canRetry ? 1 : 0,
          builderFeedback: canRetry
            ? `Verification failed: ${summary}\nFix ALL remaining gaps:\n${missingItems.map((m) => `- ${m}`).join("\n")}`
            : "",
          verificationResult: {
            passed,
            canRetry,
            missingItems,
            auditWarnings,
            summary,
          },
          planContent: nextPlanContent,
          planStatus: nextPlanStatus,
          remainingFeatures: nextRemaining,
          directEditPlan: canRetry ? state.directEditPlan : nextSteps,
        },
        summary: passed
          ? "All Studio checks passed"
          : canRetry
            ? `Found ${missingItems.length} gap${missingItems.length === 1 ? "" : "s"} — repairing`
            : `Unresolved gaps (${missingItems.length})`,
      };
    });
  };
}

export function createSummarizeAgentNode(rt: StudioPipelineRuntime) {
  const { prompt, pageName, pageRoute } = rt.input;
  const pageLabel = pageName || rt.targetPageId;

  return async (state: StudioAgentState) => {
    return await rt.withAgentStep("summarizeAgent", async () => {
      const vr = state.verificationResult;
      const isRoadmapTurn =
        state.planStatus === "approved" || state.planStatus === "completed";

      if (!vr.passed) {
        const gaps =
          vr.missingItems.length > 0
            ? `\n\n**Remaining gaps:**\n${vr.missingItems.map((g) => `- ${g}`).join("\n")}`
            : "";
        const msg = `Verification found unresolved gaps:\n\n${vr.summary}${gaps}\n\nTell me how you'd like to adjust or fix these items.`;
        rt.emitText(msg);
        return {
          result: { finalSummary: msg, emittedDirectReply: true },
          summary: "Reported unresolved gaps",
          status: "error" as const,
        };
      }

      const summaryPrompt = new SystemMessage(
        buildSummaryPrompt({
          pageLabel,
          pageRoute,
          activeFeature: state.activeFeature,
          toolSummaries: state.toolSummaries,
          verificationSummary: vr.summary,
        }),
      );

      let summaryText = await rt.streamModelOutput(
        rt.models.chat,
        [summaryPrompt, new HumanMessage(prompt)],
        "summarizeAgent",
        { forwardText: true },
      );

      if (!summaryText) {
        summaryText =
          vr.summary || `Updated Webpage Studio for **${pageLabel}**.`;
        rt.emitText(summaryText);
      }

      let finalMessage = summaryText;
      if (isRoadmapTurn && state.planContent) {
        if (state.remainingFeatures.length > 0) {
          const nextFeat = state.remainingFeatures[0]!;
          const suffix = `\n\n**Next roadmap slice:** Feature ${nextFeat.order} — **${nextFeat.title}**\nReply **continue** to build the next slice.`;
          rt.emitText(suffix);
          finalMessage = `<!-- STUDIO_ROADMAP_APPROVED -->\n${finalMessage}${suffix}`;
        } else {
          const suffix = `\n\nAll roadmap slices for **${pageLabel}** are complete.`;
          rt.emitText(suffix);
          finalMessage = `<!-- STUDIO_ROADMAP_APPROVED -->\n${finalMessage}${suffix}`;
        }
      }

      return {
        result: {
          finalSummary: finalMessage,
          emittedDirectReply: true,
        },
        summary: "Completed Studio update",
      };
    });
  };
}
