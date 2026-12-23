import {
  BaseMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
} from "@langchain/core/messages";
import { logger } from "@workspace/logger";
import { extractChunkReasoningAndText } from "../../../reasoningStream";
import {
  getMessageToolCalls,
  invokeWithToolsRecovery,
} from "../../../agent/utils";
import { getActiveFeatureProgress } from "../../../agent/featureSlices";
import {
  buildPlanStepsDirective,
  formatStudioToolSummary,
  isToolResultError,
  markNextPlanStep,
  sanitizeArgsPreview,
  truncatePreview,
} from "../helpers";
import type { StudioPipelineRuntime } from "../runtime";
import {
  MAX_BUILDER_TOOL_ROUNDS,
  READ_ONLY_STUDIO_TOOLS,
  STUDIO_DESIGN_TOOLS,
  type StudioAgentState,
} from "../types";

export function createStudioBuilderAgentNode(rt: StudioPipelineRuntime) {
  const { prompt, signal, onStatus, onPlanSteps, onToolCall, onToolResult } =
    rt.input;

  return async (state: StudioAgentState) => {
    const activeFeature =
      state.activeFeature ??
      (state.planStatus === "approved" && state.planContent
        ? getActiveFeatureProgress(state.planContent, prompt).activeFeature
        : null);
    const remainingFeatures =
      state.planStatus === "approved" && state.planContent
        ? getActiveFeatureProgress(state.planContent, prompt).remainingFeatures
        : [];

    const taskLabel = activeFeature
      ? `Feature ${activeFeature.order}: ${activeFeature.title}${activeFeature.description ? ` — ${activeFeature.description}` : ""}`
      : state.verifyRetries > 0
        ? "Repair remaining verification gaps"
        : prompt;

    return await rt.withAgentStep(
      "studioBuilderAgent",
      async (stepId) => {
        const freshCtx = await rt.fetchLiveStudioContext();
        const builderSystemPrompt = rt.makeSystemPrompt(
          freshCtx.studioSummaryJson,
          freshCtx.themeJson,
          freshCtx.sectionsSummaryJson,
        );

        let steps = [...state.directEditPlan];
        if (steps.length === 0 && activeFeature) {
          steps = [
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
          ];
          onPlanSteps?.(steps);
        }

        const planDirective =
          steps.length > 0
            ? `\n\n### Execution Checklist\n${buildPlanStepsDirective(steps)}`
            : "";
        const featureDirective = activeFeature
          ? `\n\n### Active Roadmap Slice\nImplement **Feature ${activeFeature.order}: ${activeFeature.title}**${activeFeature.description ? ` — ${activeFeature.description}` : ""}.\nStay focused on this slice.`
          : "";
        const feedbackDirective = state.builderFeedback
          ? `\n\n### Verification Feedback to Fix\n${state.builderFeedback}`
          : "";

        const messages: BaseMessage[] = [
          new SystemMessage(builderSystemPrompt),
          new HumanMessage(
            `${prompt}${featureDirective}${planDirective}${feedbackDirective}`,
          ),
        ];

        let studioUpdated = false;
        let mutatingSuccessCount = 0;
        const toolSummaries: string[] = [];
        const unresolvedFailures = new Map<string, string>();
        let nudgedForToolCall = false;

        for (let round = 0; round < MAX_BUILDER_TOOL_ROUNDS; round++) {
          if (signal?.aborted) break;

          const aiResponse = await invokeWithToolsRecovery(
            rt.models.builder,
            STUDIO_DESIGN_TOOLS,
            messages,
            rt.toolConfig,
          );
          const extracted = extractChunkReasoningAndText(aiResponse);
          if (extracted.reasoning) {
            rt.emitReasoning(extracted.reasoning, "studioBuilderAgent");
          }
          messages.push(aiResponse);

          const toolCalls = getMessageToolCalls(aiResponse);
          if (toolCalls.length === 0) {
            if (
              !studioUpdated &&
              !state.studioUpdated &&
              !nudgedForToolCall &&
              round < MAX_BUILDER_TOOL_ROUNDS - 1
            ) {
              nudgedForToolCall = true;
              messages.push(
                new HumanMessage(
                  `You have NOT called any Studio mutation tool yet. Call \`mutate_studio_node\`, \`upsert_studio_tree\`, or \`upsert_studio_theme_and_components\` for page "${rt.targetPageId}" to actually apply the requested change.`,
                ),
              );
              continue;
            }
            break;
          }

          for (const tc of toolCalls) {
            if (signal?.aborted) break;
            const callId =
              tc.id || `${tc.name}-${round}-${toolSummaries.length}`;
            const argsPreview = sanitizeArgsPreview(tc.args);
            const msgSummary = formatStudioToolSummary(tc.name, argsPreview);
            onStatus?.(`${msgSummary}...`);
            onToolCall?.({
              id: callId,
              name: tc.name,
              message: msgSummary,
              agentStepId: stepId,
              agent: "studioBuilderAgent",
              args: argsPreview,
            });

            const toolImpl = rt.toolMap.get(tc.name);
            if (!toolImpl) {
              const errMsg = `Unknown tool: ${tc.name}`;
              unresolvedFailures.set(tc.name, errMsg);
              onToolResult?.({
                id: callId,
                name: tc.name,
                message: msgSummary,
                status: "error",
                agentStepId: stepId,
                agent: "studioBuilderAgent",
                error: errMsg,
              });
              messages.push(
                new ToolMessage({
                  content: JSON.stringify({ ok: false, error: errMsg }),
                  tool_call_id: callId,
                  name: tc.name,
                }),
              );
              continue;
            }

            try {
              const rawResult = await toolImpl.invoke(tc.args, rt.toolConfig);
              const resultStr =
                typeof rawResult === "string"
                  ? rawResult
                  : JSON.stringify(rawResult);
              const outcome = isToolResultError(resultStr);
              if (outcome.isError) {
                unresolvedFailures.set(tc.name, outcome.error || "Failed");
                onToolResult?.({
                  id: callId,
                  name: tc.name,
                  message: msgSummary,
                  status: "error",
                  agentStepId: stepId,
                  agent: "studioBuilderAgent",
                  error: outcome.error,
                  args: argsPreview,
                  output: truncatePreview(resultStr),
                });
              } else {
                unresolvedFailures.delete(tc.name);
                if (!READ_ONLY_STUDIO_TOOLS.has(tc.name)) {
                  studioUpdated = true;
                  mutatingSuccessCount += 1;
                  toolSummaries.push(msgSummary);
                  if (steps.length > 0) {
                    const nextNonVerify = steps.find(
                      (s) =>
                        s.status === "in_progress" && s.operation !== "verify",
                    );
                    if (nextNonVerify) {
                      steps = markNextPlanStep(steps, "done");
                      onPlanSteps?.(steps);
                    }
                  }
                }
                onToolResult?.({
                  id: callId,
                  name: tc.name,
                  message: msgSummary,
                  status: "success",
                  agentStepId: stepId,
                  agent: "studioBuilderAgent",
                  args: argsPreview,
                  output: truncatePreview(resultStr),
                });
              }
              messages.push(
                new ToolMessage({
                  content: resultStr,
                  tool_call_id: callId,
                  name: tc.name,
                }),
              );
            } catch (err) {
              const errMsg = err instanceof Error ? err.message : String(err);
              logger.warn(`[studioDesignAgent] Tool ${tc.name} failed:`, errMsg);
              unresolvedFailures.set(tc.name, errMsg);
              onToolResult?.({
                id: callId,
                name: tc.name,
                message: msgSummary,
                status: "error",
                agentStepId: stepId,
                agent: "studioBuilderAgent",
                error: errMsg,
              });
              messages.push(
                new ToolMessage({
                  content: JSON.stringify({ ok: false, error: errMsg }),
                  tool_call_id: callId,
                  name: tc.name,
                }),
              );
            }
          }
        }

        return {
          result: {
            studioUpdated,
            mutatingSuccessCount,
            trailingFailures: Array.from(unresolvedFailures.entries()).map(
              ([name, err]) => `Tool \`${name}\` failed: ${err}`,
            ),
            toolSummaries,
            activeFeature,
            remainingFeatures,
            directEditPlan: steps,
          },
          summary: studioUpdated
            ? `Applied ${mutatingSuccessCount} Studio ${mutatingSuccessCount === 1 ? "update" : "updates"}`
            : "No Studio mutation applied",
        };
      },
      taskLabel,
    );
  };
}
