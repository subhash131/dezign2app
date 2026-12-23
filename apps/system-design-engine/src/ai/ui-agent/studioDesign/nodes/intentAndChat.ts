import {
  BaseMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
} from "@langchain/core/messages";
import {
  extractChunkReasoningAndText,
  extractVisibleTextFromMessage,
} from "../../../reasoningStream";
import {
  getMessageToolCalls,
  invokeStructuredOutputLLM,
  invokeWithToolsRecovery,
} from "../../../agent/utils";
import { isGenericContinuationText } from "../../../agent/proposalConfirmation";
import { inspectStudioTreeTool } from "../../../tools";
import {
  formatStudioToolSummary,
  sanitizeArgsPreview,
  truncatePreview,
} from "../helpers";
import { buildIntentRouterPrompt } from "../prompts";
import type { StudioPipelineRuntime } from "../runtime";
import {
  intentSchema,
  type StudioAgentState,
  type StudioIntentRoute,
} from "../types";

export function createIntentIdentifierNode(rt: StudioPipelineRuntime) {
  const { prompt, pageName, pageRoute, mentionedComponents, signal } = rt.input;

  return async (state: StudioAgentState) => {
    return await rt.withAgentStep<Partial<StudioAgentState>>(
      "intentIdentifier",
      async () => {
        const hasApproveWords =
          /^(?:please\s+)?(?:approve|approved|go ahead|looks good|sounds good|build it|let'?s do it|proceed|yes(?:,?\s*build)?)[!.\s]*$/i.test(
            prompt.trim(),
          );
        if (state.planStatus === "proposed" && hasApproveWords) {
          return {
            result: { intent: "APPROVE_PLAN" as const },
            summary: "Approved design — building roadmap",
          };
        }
        if (
          state.planStatus === "approved" &&
          isGenericContinuationText(prompt)
        ) {
          return {
            result: { intent: "CONTINUE_ROADMAP" as const },
            summary: "Continuing next roadmap slice",
          };
        }
        if (rt.inferred.prevAiWasClarification) {
          return {
            result: {
              intent: "DESIGN_ROADMAP" as const,
              requirements: {
                ...state.requirements,
                status: "confirmed" as const,
              },
            },
            summary: "Received clarification — planning design",
          };
        }

        const routerPrompt = new SystemMessage(
          buildIntentRouterPrompt({
            planStatus: state.planStatus,
            prevAiWasClarification: rt.inferred.prevAiWasClarification,
            mentionedComponents,
            pageName,
            pageRoute,
          }),
        );

        const { parsed } = await invokeStructuredOutputLLM(
          rt.models.router,
          intentSchema,
          [
            routerPrompt,
            new HumanMessage(
              `${rt.historyText ? `Recent History:\n${rt.historyText}\n\n` : ""}Latest Request: ${prompt}`,
            ),
          ],
          { signal, tags: ["internal_silent"], metadata: { internalSilent: true } },
          { name: "studio_intent_route" },
        );

        let route: StudioIntentRoute = parsed?.route ?? "DIRECT_EDIT";
        if (route === "APPROVE_PLAN" && state.planStatus !== "proposed") {
          route = "DIRECT_EDIT";
        }
        if (route === "REVISE_PLAN" && state.planStatus !== "proposed") {
          route = "DESIGN_ROADMAP";
        }
        if (route === "CONTINUE_ROADMAP" && state.planStatus !== "approved") {
          route = "DIRECT_EDIT";
        }

        const summaryMap: Record<StudioIntentRoute, string> = {
          CHAT: "Answering Studio question",
          DIRECT_EDIT: "Targeted Studio edit",
          DESIGN_ROADMAP: "Planning design & roadmap",
          APPROVE_PLAN: "Approved design — starting build",
          REVISE_PLAN: "Revising proposed design",
          CONTINUE_ROADMAP: "Continuing roadmap slice",
        };

        return {
          result: { intent: route },
          summary: summaryMap[route],
        };
      },
    );
  };
}

export function createChatAgentNode(rt: StudioPipelineRuntime) {
  const { prompt, signal, onToolCall, onToolResult } = rt.input;

  return async () => {
    return await rt.withAgentStep("chatAgent", async (stepId) => {
      const messages: BaseMessage[] = [
        new SystemMessage(
          `${rt.baseSystemPrompt}\n\nAnswer the user's question concisely and accurately using the live Studio tree, theme, and sections above. You may call \`inspect_studio_tree\` if you need deeper details, otherwise reply directly without modifying anything.`,
        ),
        new HumanMessage(prompt),
      ];

      let reply = "";
      for (let round = 0; round < 3; round++) {
        if (signal?.aborted) break;
        const aiMsg = await invokeWithToolsRecovery(
          rt.models.chat,
          [inspectStudioTreeTool],
          messages,
          rt.toolConfig,
        );
        const extracted = extractChunkReasoningAndText(aiMsg);
        if (extracted.reasoning) rt.emitReasoning(extracted.reasoning, "chatAgent");
        messages.push(aiMsg);
        const toolCalls = getMessageToolCalls(aiMsg);
        if (toolCalls.length === 0) {
          reply = extractVisibleTextFromMessage(aiMsg);
          break;
        }
        for (const tc of toolCalls) {
          const callId = tc.id || `${tc.name}-${round}`;
          const argsPreview = sanitizeArgsPreview(tc.args);
          const msgSummary = formatStudioToolSummary(tc.name, argsPreview);
          onToolCall?.({
            id: callId,
            name: tc.name,
            message: msgSummary,
            agentStepId: stepId,
            agent: "chatAgent",
            args: argsPreview,
          });
          try {
            const rawRes = await inspectStudioTreeTool.invoke(
              tc.args,
              rt.toolConfig,
            );
            const resStr =
              typeof rawRes === "string" ? rawRes : JSON.stringify(rawRes);
            onToolResult?.({
              id: callId,
              name: tc.name,
              message: msgSummary,
              status: "success",
              agentStepId: stepId,
              agent: "chatAgent",
              args: argsPreview,
              output: truncatePreview(resStr),
            });
            messages.push(
              new ToolMessage({
                content: resStr,
                tool_call_id: callId,
                name: tc.name,
              }),
            );
          } catch (err) {
            const errMsg = err instanceof Error ? err.message : String(err);
            onToolResult?.({
              id: callId,
              name: tc.name,
              message: msgSummary,
              status: "error",
              agentStepId: stepId,
              agent: "chatAgent",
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

      if (!reply) {
        reply = await rt.streamModelOutput(rt.models.chat, messages, "chatAgent", {
          forwardText: true,
        });
      } else {
        rt.emitText(reply);
      }

      return {
        result: {
          finalSummary:
            reply ||
            "I checked the Studio tree — let me know what you'd like to change.",
          emittedDirectReply: true,
        },
        summary: "Answered question",
      };
    });
  };
}
