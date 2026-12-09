import { RunnableConfig } from "@langchain/core/runnables";
import { AIMessage, BaseMessage, SystemMessage } from "@langchain/core/messages";
import { api } from "@workspace/backend/_generated/api";
import {
  DEFAULT_PLAN,
  DEFAULT_REQUIREMENTS,
  GraphAnnotation,
  ImplementationPlanState,
} from "../../state";
import { SupportedChatModel } from "../../llmFactory";
import { buildVerificationPrompt } from "../../prompts";
import {
  fetchCanvasElements,
  formatSnapshotCanvasState,
  formatToolErrorSummary,
  getConvexClient,
} from "../../utils";
import { getMessageToolCalls, invokeTextOnlyLLM } from "../utils";
import {
  auditCanvasInvariants,
  filterAuditWarningsForDirectEdit,
  isWebPageOrAuthToolBatch,
} from "./audit";
import { analyzeWebPageAdditionConversation } from "../webpageClarification";
import { getReferenceParentNodeId } from "../../tools/nodes";

export const MAX_VERIFY_RETRIES = 2;

export interface VerifyNodeResult {
  messages: BaseMessage[];
  verifyRetries?: number;
  implementationPlan?: ImplementationPlanState;
  verificationResult: (typeof GraphAnnotation.State)["verificationResult"];
}

const NON_GAP_PLACEHOLDER_RE =
  /^(?:none|n\/a|na|nil|nothing|no\s+(?:remaining\s+)?gaps?)\.?$/i;

function isToolErrorContent(content: unknown): boolean {
  if (typeof content !== "string") return false;
  return (
    content.startsWith("Failed") ||
    content.startsWith("Error:") ||
    /"ok"\s*:\s*false/.test(content)
  );
}

function isToolErrorMessage(msg: BaseMessage): boolean {
  if ((msg as { status?: string }).status === "error") return true;
  return isToolErrorContent(msg.content);
}

function summarizeToolFailure(msg: BaseMessage): string {
  const toolName =
    typeof (msg as { name?: string }).name === "string" && (msg as { name?: string }).name
      ? (msg as { name?: string }).name
      : "tool";
  const raw =
    typeof msg.content === "string" ? msg.content : JSON.stringify(msg.content ?? "");
  const summaryLine = formatToolErrorSummary(raw, { maxLength: 420 });
  return summaryLine
    ? `Tool \`${toolName}\` failed: ${summaryLine}`
    : `Tool \`${toolName}\` returned an error.`;
}

function getLatestToolBatch(messages: BaseMessage[]): BaseMessage[] {
  const batch: BaseMessage[] = [];
  let inBatch = false;
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg) continue;
    if (msg.type === "tool") {
      inBatch = true;
      batch.unshift(msg);
    } else if (inBatch) {
      break;
    }
  }
  return batch;
}

function getLatestUserMessageText(messages: BaseMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg?.type === "human") {
      return typeof msg.content === "string"
        ? msg.content
        : JSON.stringify(msg.content ?? "");
    }
  }
  return "";
}

function parseVerificationJson(raw: string): {
  passed?: boolean;
  missingItems?: string[];
  hadOnlyNonePlaceholder?: boolean;
  summary?: string;
} | null {
  try {
    const cleaned = raw.replace(/```json|```/g, "").trim();
    const jsonText = cleaned.match(/\{[\s\S]*\}/)?.[0] ?? cleaned;
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    const rawMissing = Array.isArray(parsed.missingItems)
      ? parsed.missingItems.filter(
          (item): item is string => typeof item === "string" && item.trim().length > 0,
        )
      : undefined;
    const filteredMissing = rawMissing?.filter(
      (item) => !NON_GAP_PLACEHOLDER_RE.test(item.trim()),
    );
    const hadOnlyNonePlaceholder = Boolean(
      rawMissing && rawMissing.length > 0 && filteredMissing && filteredMissing.length === 0,
    );
    return {
      passed: typeof parsed.passed === "boolean" ? parsed.passed : undefined,
      missingItems: filteredMissing,
      hadOnlyNonePlaceholder,
      summary: typeof parsed.summary === "string" ? parsed.summary.trim() : undefined,
    };
  } catch {
    return null;
  }
}

export function createVerifyNode(llm: SupportedChatModel) {
  const verifyAgent = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ): Promise<VerifyNodeResult> => {
    const plan = state.implementationPlan ?? DEFAULT_PLAN;
    const req = state.requirements ?? DEFAULT_REQUIREMENTS;
    const latestUserMessage = getLatestUserMessageText(state.messages);

    const recentToolMsgs = state.messages
      .slice(-12)
      .filter((m) => m.type === "tool");
    const trailingToolBatch = getLatestToolBatch(state.messages);
    const trailingFailures = trailingToolBatch.filter((m) => isToolErrorMessage(m));
    const hasTrailingToolFailure = trailingFailures.length > 0;
    const recentToolOutput = recentToolMsgs
      .map((m) =>
        typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? ""),
      )
      .join("\n");

    let currentCanvasState = state.canvasStateContext ?? "";
    let auditWarnings: string[] = [];
    const missingParentErrors: string[] = [];
    let parentMissingFromLiveCanvas = false;
    const refs = state.referencedEntities ?? [];
    const explicitNodeRefIds = new Set(
      refs.filter((r) => r.kind === "node").map((r) => r.id),
    );
    const hasConvex = Boolean(state.projectId && state.convexUrl);
    const convex = hasConvex ? getConvexClient(state) : null;

    if (convex && state.projectId) {
      const snapshot = await fetchCanvasElements(convex, state.projectId);
      currentCanvasState = formatSnapshotCanvasState(snapshot);
      const liveNodeIds = new Set(snapshot.rawNodes.map((n) => n.nodeId));
      for (const ref of refs) {
        const parentId = getReferenceParentNodeId(ref);
        if (!parentId || explicitNodeRefIds.has(parentId)) continue;
        if (!liveNodeIds.has(parentId)) {
          parentMissingFromLiveCanvas = true;
          const parentLabel =
            ref.kind !== "node" && ref.kind !== "testCase"
              ? ref.parentNodeName || parentId
              : parentId;
          missingParentErrors.push(
            `Parent node "${parentLabel}" (${parentId}) is missing from the live canvas even though only "${ref.name}" was targeted.`,
          );
        }
      }
      const rawWarnings =
        plan.status === "approved" ? [] : auditCanvasInvariants(snapshot);
      const recentToolNames = recentToolMsgs
        .map((m) => (typeof m.name === "string" ? m.name : ""))
        .filter(Boolean);
      const isWebPageOrAuthEdit =
        isWebPageOrAuthToolBatch(recentToolNames) ||
        analyzeWebPageAdditionConversation(state.messages).status !== "not_applicable";
      auditWarnings = state.directCanvasEdit
        ? filterAuditWarningsForDirectEdit(rawWarnings, { isWebPageOrAuthEdit })
        : plan.status === "schema_approved"
          ? rawWarnings.filter((w) => !w.includes("is missing an edge from"))
          : rawWarnings;
    }

    for (const msg of recentToolMsgs) {
      if ((msg as { name?: string }).name !== "remove_graph_element") continue;
      const content =
        typeof msg.content === "string" ? msg.content : JSON.stringify(msg.content ?? "");
      try {
        const parsedTool = JSON.parse(content) as { ok?: boolean; removedNodeId?: string };
        if (parsedTool.ok && parsedTool.removedNodeId) {
          const matchingRef = refs.find(
            (r) =>
              getReferenceParentNodeId(r) === parsedTool.removedNodeId &&
              !explicitNodeRefIds.has(parsedTool.removedNodeId!),
          );
          if (matchingRef) {
            parentMissingFromLiveCanvas = true;
            const err = `\`remove_graph_element\` deleted parent node "${parsedTool.removedNodeId}" even though only "${matchingRef.name}" was targeted.`;
            if (!missingParentErrors.includes(err)) {
              missingParentErrors.push(err);
            }
          }
        }
      } catch {
        // Ignore non-JSON tool output
      }
    }

    const verificationPrompt = new SystemMessage(
      buildVerificationPrompt({
        latestUserMessage,
        functionalRequirements: req.functional,
        nonFunctionalRequirements: req.nonFunctional,
        assumptions: req.assumptions,
        planStatus: plan.status,
        approvedPlanContent: plan.content,
        currentCanvasState,
        recentToolOutput,
        auditWarnings: [...auditWarnings, ...missingParentErrors],
        isDirectCanvasEdit: state.directCanvasEdit,
        referencedEntities: state.referencedEntities,
      }),
    );

    const response = await invokeTextOnlyLLM(llm, [verificationPrompt], config);
    const rawContent =
      typeof response.content === "string"
        ? response.content
        : JSON.stringify(response.content ?? "");

    const parsed = parseVerificationJson(rawContent);
    const missingItems = [...(parsed?.missingItems ?? [])];

    for (const warning of [...auditWarnings, ...missingParentErrors]) {
      if (!missingItems.includes(warning)) {
        missingItems.push(warning);
      }
    }
    if (hasTrailingToolFailure) {
      for (const failMsg of trailingFailures.slice(0, 3)) {
        const desc = summarizeToolFailure(failMsg);
        if (!missingItems.includes(desc)) {
          missingItems.push(desc);
        }
      }
      if (missingItems.length === 0) {
        missingItems.push("One or more tool calls in the latest batch returned an error.");
      }
    }

    const hasMissingParent = missingParentErrors.length > 0;
    const llmPassed =
      parsed?.passed === false &&
      parsed.hadOnlyNonePlaceholder &&
      !hasTrailingToolFailure &&
      auditWarnings.length === 0 &&
      !hasMissingParent
        ? true
        : (parsed?.passed ??
          (!hasTrailingToolFailure && auditWarnings.length === 0 && !hasMissingParent));

    const passed =
      llmPassed &&
      auditWarnings.length === 0 &&
      !hasTrailingToolFailure &&
      !hasMissingParent;

    const summary = hasMissingParent
      ? "Verification failed: a parent node was deleted when only a child sub-item was targeted."
      : hasTrailingToolFailure && !passed
        ? "One or more canvas tool calls failed, so the requested update could not be completed."
        : parsed?.summary ||
          (passed
            ? "Verified the live canvas against your request and stage requirements."
            : "Verification detected remaining gaps between your request and the live canvas.");

    if (!passed) {
      const lastMsg = state.messages[state.messages.length - 1];
      const repairAttemptedTools =
        lastMsg?.type === "tool" ||
        (lastMsg?.type === "ai" && getMessageToolCalls(lastMsg).length > 0);
      const gaveUpWithoutTools =
        (state.verifyRetries ?? 0) > 0 && !repairAttemptedTools;
      const canRetry =
        !parentMissingFromLiveCanvas &&
        !gaveUpWithoutTools &&
        (state.verifyRetries ?? 0) < MAX_VERIFY_RETRIES;
      if (canRetry) {
        return {
          messages: [],
          verifyRetries: 1,
          verificationResult: {
            passed: false,
            canRetry: true,
            missingItems,
            auditWarnings,
            summary,
          },
        };
      }

      const gapLines =
        missingItems.length > 0
          ? `\n\n**Remaining gaps:**\n${missingItems.map((item) => `- ${item}`).join("\n")}`
          : "";
      const failureHeader = state.directCanvasEdit
        ? "Verification found unresolved gaps:"
        : "Verification found unresolved gaps and did not mark this stage complete:";
      const failureMessage = `${failureHeader}\n\n${summary}${gapLines}\n\nTell me how you'd like to adjust or fix these items.`;
      return {
        messages: [new AIMessage(failureMessage)],
        verificationResult: {
          passed: false,
          canRetry: false,
          missingItems,
          auditWarnings,
          summary,
        },
      };
    }

    type ValidStatus = Exclude<ImplementationPlanState["status"], "none">;
    let nextStatus: ValidStatus | "none" = plan.status;
    if (!state.directCanvasEdit) {
      if (plan.status === "approved") nextStatus = "schema_built";
      else if (plan.status === "schema_approved") nextStatus = "nodes_built";
      else if (plan.status === "nodes_approved") nextStatus = "edges_built";
    }

    const cleanSummary = summary
      .replace(/<!--\s*(STAGE_APPROVAL_CARD|CONFIRMED_STAGE_APPROVAL)\s*-->/g, "")
      .trim();

    const userFacingText =
      !state.directCanvasEdit &&
      (nextStatus === "schema_built" || nextStatus === "nodes_built")
        ? `<!-- STAGE_APPROVAL_CARD -->\n${cleanSummary}`
        : cleanSummary;

    const update: VerifyNodeResult = {
      messages: [new AIMessage(userFacingText)],
      verificationResult: {
        passed: true,
        canRetry: false,
        missingItems: [],
        auditWarnings: [],
        summary: cleanSummary,
      },
    };

    if (nextStatus !== plan.status && nextStatus !== "none") {
      const nextPlan: ImplementationPlanState = { ...plan, status: nextStatus };
      update.implementationPlan = nextPlan;
      if (convex && state.projectId) {
        try {
          await convex.mutation(api.requirements.upsertPlan, {
            projectId: state.projectId,
            phase: state.phase ?? 1,
            content: nextPlan.content,
            status: nextStatus,
          });
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          console.error(`[DEBUG] Error upserting plan (${nextStatus}):`, reason);
          throw new Error(`Failed to advance design stage (${nextStatus}): ${reason}`);
        }
      }
    }

    return update;
  };

  return { verifyAgent };
}
