import { z } from "zod";
import { RunnableConfig } from "@langchain/core/runnables";
import { AIMessage, BaseMessage, SystemMessage } from "@langchain/core/messages";
import { api } from "@workspace/backend/_generated/api";
import { normalizePageRoute } from "@workspace/canvas";
import { groupContextReferencesToQueryInput, type DirectEditPlanStep } from "@workspace/types";
import {
  DEFAULT_PLAN,
  DEFAULT_REQUIREMENTS,
  GraphAnnotation,
  ImplementationPlanState,
} from "../../state";
import { SupportedChatModel } from "../../llmFactory";
import { buildVerificationPrompt } from "../../prompts";
import { ensureFreshCanvasSnapshot } from "../../canvasFreshness";
import {
  formatSnapshotCanvasState,
  formatToolErrorSummary,
  getConvexClient,
  fetchTransformerTestCases,
} from "../../utils";
import { executeTransformerTests } from "../../tools/transformerRunner";
import { getMessageToolCalls, invokeStructuredOutputLLM, sanitizeMessages } from "../utils";
import { summarizeAgentEditsInTurn } from "./reflect";
import {
  auditCanvasInvariants,
  filterAuditWarningsForDirectEdit,
  isWebPageOrAuthToolBatch,
} from "./audit";
import { analyzeWebPageAdditionConversation } from "../webpageClarification";
import {
  finalizeDirectEditStepsAfterVerify,
  formatDirectEditPlanDirective,
} from "../directEditPlanner";
import {
  getActiveFeatureProgress,
  markFeatureCompletedInPlan,
} from "../featureSlices";
import { getReferenceParentNodeId } from "../../tools/nodes";
import { snapshotToCanvasRecords } from "../../tools";
import { hydrateSnapshotWebPagesById } from "../../tools/gateway-and-auth/web-page/webPageReadHelpers";
import { fetchStudioSummaryBlock } from "../../tools/gateway-and-auth/web-page/studioHelpers";
import { formatWebPageSectionTraversal } from "../../tools/canvasQuery";
import { runVerificationSubagents } from "./verifySubagents";

export const MAX_VERIFY_RETRIES = 2;
export const MAX_VERIFY_BATCHES = 12;

export interface VerifyNodeResult {
  messages: BaseMessage[];
  verifyRetries?: number;
  lastVerifyToolCallCount?: number;
  implementationPlan?: ImplementationPlanState;
  directEditPlan?: DirectEditPlanStep[];
  verificationResult: (typeof GraphAnnotation.State)["verificationResult"];
}

const NON_GAP_PLACEHOLDER_RE =
  /^(?:none|n\/a|na|nil|nothing|no\s+(?:remaining\s+)?gaps?)\.?$/i;

const READ_ONLY_TOOL_NAMES = new Set([
  "inspect_canvas_graph",
  "query_canvas_nodes",
  "get_node_details",
  "traverse_canvas_graph",
  "get_webpage_sections",
  "get_webpage_hooks",
  "get_webpage_actions",
  "get_webpage_components",
  "get_webpage_realtime",
  "search_npm_packages",
  "run_transformer_tests",
]);

function isToolErrorContent(content: unknown): boolean {
  if (typeof content !== "string") return false;
  const trimmed = content.trim();
  return (
    trimmed.startsWith("Failed") ||
    /^error\b[:\s]/i.test(trimmed) ||
    /Received tool input did not match expected schema/i.test(trimmed) ||
    /Invalid enum value|Schema validation|ToolException/i.test(trimmed) ||
    /"ok"\s*:\s*false/.test(trimmed) ||
    /"error"\s*:\s*"[^"]+"/.test(trimmed)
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

function getCurrentTurnToolMessages(messages: BaseMessage[]): BaseMessage[] {
  const turnTools: BaseMessage[] = [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg) continue;
    if (msg.type === "human") break;
    if (msg.type === "tool") {
      turnTools.unshift(msg);
    }
  }
  return turnTools;
}

function analyzeTurnToolOutcomes(turnTools: readonly BaseMessage[]): {
  unresolvedFailures: BaseMessage[];
  mutatingSuccessCount: number;
} {
  const succeededLaterByTool = new Set<string>();
  const unresolvedFailures: BaseMessage[] = [];
  let mutatingSuccessCount = 0;

  for (let i = turnTools.length - 1; i >= 0; i--) {
    const msg = turnTools[i];
    if (!msg) continue;
    const toolName =
      typeof (msg as { name?: string }).name === "string"
        ? (msg as { name?: string }).name!
        : "tool";
    const isErr = isToolErrorMessage(msg);
    if (!isErr) {
      succeededLaterByTool.add(toolName);
      if (!READ_ONLY_TOOL_NAMES.has(toolName)) {
        mutatingSuccessCount += 1;
      }
    } else if (!succeededLaterByTool.has(toolName)) {
      unresolvedFailures.unshift(msg);
    }
  }

  return { unresolvedFailures, mutatingSuccessCount };
}

function getMessageText(msg: BaseMessage | undefined): string {
  if (!msg) return "";
  return typeof msg.content === "string"
    ? msg.content
    : JSON.stringify(msg.content ?? "");
}

function isClarificationPromptAiMessage(msg: BaseMessage | undefined): boolean {
  if (!msg || msg.type !== "ai") return false;
  if (getMessageToolCalls(msg).length > 0) return false;
  const text = getMessageText(msg).trim();
  if (!text) return false;
  if (
    text.includes("STAGE_APPROVAL_CARD") ||
    text.startsWith("Verification found unresolved gaps")
  ) {
    return false;
  }
  return true;
}

/**
 * Extracts the active user request for verification, preserving the initiating
 * request when the latest HumanMessage is a short clarification answer
 * (e.g. "add private web pages /new and /chat/:id" -> AI asks -> "any signedin users").
 */
export function getEffectiveUserRequestText(messages: BaseMessage[]): string {
  let latestHumanIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.type === "human") {
      latestHumanIdx = i;
      break;
    }
  }
  if (latestHumanIdx === -1) return "";

  const humanTexts: string[] = [getMessageText(messages[latestHumanIdx])];
  let cursor = latestHumanIdx - 1;
  let rounds = 0;

  while (cursor >= 0 && rounds < 3) {
    let prevAiIdx = -1;
    for (let i = cursor; i >= 0; i--) {
      if (messages[i]?.type === "ai") {
        prevAiIdx = i;
        break;
      }
      if (messages[i]?.type === "human") break;
    }
    if (prevAiIdx === -1 || !isClarificationPromptAiMessage(messages[prevAiIdx])) {
      break;
    }

    let prevHumanIdx = -1;
    for (let i = prevAiIdx - 1; i >= 0; i--) {
      if (messages[i]?.type === "human") {
        prevHumanIdx = i;
        break;
      }
    }
    if (prevHumanIdx === -1) break;

    const prevHumanText = getMessageText(messages[prevHumanIdx]);
    if (prevHumanText.trim()) {
      humanTexts.unshift(prevHumanText);
    }
    cursor = prevHumanIdx - 1;
    rounds += 1;
  }

  if (humanTexts.length === 1) return humanTexts[0] ?? "";
  return `${humanTexts[0]}\n${humanTexts
    .slice(1)
    .map((t) => `[User clarification]: ${t}`)
    .join("\n")}`;
}

export function extractRequestedPageRoutes(text: string): string[] {
  const routes: string[] = [];
  const seen = new Set<string>();
  const re =
    /(?:^|[\s(,`'"])(\/(?:[a-z0-9_-]+|:[a-zA-Z0-9_]+|\[[^\]]+\])(?:\/(?:[a-z0-9_-]+|:[a-zA-Z0-9_]+|\[[^\]]+\]))*)/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const raw = match[1];
    if (!raw) continue;
    if (/^\/api(?:\/|$)/i.test(raw)) continue;
    const normalized = normalizePageRoute(raw);
    if (!seen.has(normalized)) {
      seen.add(normalized);
      routes.push(normalized);
    }
  }
  return routes;
}

const verificationResponseSchema = z.object({
  passed: z.boolean().optional(),
  missingItems: z.array(z.string()).optional(),
  summary: z.string().optional(),
});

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
    const rawEffectiveRequest = getEffectiveUserRequestText(state.messages);
    const taskInstruction = state.activeSpecialistTask?.instruction?.trim();
    const latestUserMessage =
      state.directCanvasEdit && taskInstruction
        ? rawEffectiveRequest && rawEffectiveRequest !== taskInstruction
          ? `${rawEffectiveRequest}\n[Task]: ${taskInstruction}`
          : taskInstruction
        : rawEffectiveRequest;
    const chatHistory = sanitizeMessages(state.messages)
      .slice(-10)
      .map((m) => {
        const role = m.type === "human" ? "User" : "Assistant";
        const text = getMessageText(m).trim();
        const clipped = text.length > 500 ? `${text.slice(0, 500)}... [truncated]` : text;
        return `${role}: ${clipped}`;
      })
      .filter((line) => !line.endsWith(": "))
      .join("\n");
    const turnEdits = summarizeAgentEditsInTurn(state.messages);
    const reflectReviewMsg = [...state.messages]
      .reverse()
      .find((m) => m.type === "ai" && (m as { name?: string }).name === "reflectAgent");
    const reflectReviewText = reflectReviewMsg ? getMessageText(reflectReviewMsg).trim() : "";
    const agentChangesSummary = [
      turnEdits ? `Edits executed:\n${turnEdits}` : "",
      reflectReviewText ? `Review against user request:\n${reflectReviewText}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    const recentToolMsgs = state.messages
      .slice(-12)
      .filter((m) => m.type === "tool");
    const turnToolMsgs = getCurrentTurnToolMessages(state.messages);
    const {
      unresolvedFailures: trailingFailures,
      mutatingSuccessCount,
    } = analyzeTurnToolOutcomes(turnToolMsgs);
    const hasTrailingToolFailure = trailingFailures.length > 0;
    const hasPendingPlannedMutations = (state.directEditPlan ?? []).some(
      (s) => s.operation !== "inspect" && s.operation !== "verify",
    );
    const zeroMutationInDirectEdit =
      Boolean(state.directCanvasEdit) &&
      (turnToolMsgs.length > 0 || hasPendingPlannedMutations) &&
      mutatingSuccessCount === 0;
    const zeroMutationInApprovedBuild =
      !state.directCanvasEdit &&
      plan.status === "approved" &&
      mutatingSuccessCount === 0;
    const zeroMutationFailure =
      zeroMutationInDirectEdit || zeroMutationInApprovedBuild;
    const recentToolOutput = recentToolMsgs
      .map((m) =>
        typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? ""),
      )
      .join("\n");

    let currentCanvasState = state.canvasStateContext ?? "";
    let subagentExtractedContext = "";
    let auditWarnings: string[] = [];
    const missingParentErrors: string[] = [];
    let parentMissingFromLiveCanvas = false;
    const refs = state.referencedEntities ?? [];
    const explicitNodeRefIds = new Set(
      refs.filter((r) => r.kind === "node").map((r) => r.id),
    );
    const directEditPlanDirective =
      state.directEditPlan && state.directEditPlan.length > 0
        ? formatDirectEditPlanDirective(state.directEditPlan)
        : "";
    const hasConvex = Boolean(state.projectId && state.convexUrl);
    const convex = hasConvex ? getConvexClient(state) : null;

    if (convex && state.projectId) {
      const fresh = await ensureFreshCanvasSnapshot(state, {
        ignoreTargetedRefs: true,
      });
      let snapshot = fresh.snapshot!;
      const touchedWebPageIds = new Set<string>(
        state.activeSpecialistTask?.targetNodeIds ?? [],
      );
      for (const ref of refs) {
        if ("nodeType" in ref && ref.nodeType === "webPage" && ref.id) {
          touchedWebPageIds.add(ref.id);
        } else if (
          "parentNodeType" in ref &&
          ref.parentNodeType === "webPage" &&
          ref.parentNodeId
        ) {
          touchedWebPageIds.add(ref.parentNodeId);
        }
      }
      for (const tm of turnToolMsgs) {
        const txt = typeof tm.content === "string" ? tm.content : "";
        for (const m of txt.matchAll(/(?:page=|"nodeId"\s*:\s*"|"webPageNodeId"\s*:\s*")([a-zA-Z0-9_-]+)/g)) {
          if (m[1]) touchedWebPageIds.add(m[1]);
        }
      }
      if (touchedWebPageIds.size > 0) {
        snapshot = await hydrateSnapshotWebPagesById({
          convex,
          projectId: state.projectId,
          snapshot,
          targetNodeIds: touchedWebPageIds,
          force: true,
        });
      }
      currentCanvasState = formatSnapshotCanvasState(snapshot, {
        includeToon: false,
      });
      const snapshotRecords = snapshotToCanvasRecords(snapshot);
      const sectionTraversal = formatWebPageSectionTraversal(
        snapshotRecords.nodes,
        snapshotRecords.edges,
      );
      const studioSummary = await fetchStudioSummaryBlock({
        convex,
        projectId: state.projectId,
        nodes: snapshotRecords.nodes,
      });
      currentCanvasState = [currentCanvasState, sectionTraversal, studioSummary]
        .filter(Boolean)
        .join("\n\n");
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
      const rawWarnings = auditCanvasInvariants(snapshot);
      const recentToolNames = recentToolMsgs
        .map((m) => (typeof m.name === "string" ? m.name : ""))
        .filter(Boolean);
      const webPageAnalysis = analyzeWebPageAdditionConversation(
        state.messages,
        currentCanvasState,
        state.referencedEntities,
      );
      const isWebPageOrAuthEdit =
        isWebPageOrAuthToolBatch(recentToolNames) ||
        webPageAnalysis.status !== "not_applicable";
      auditWarnings = state.directCanvasEdit
        ? filterAuditWarningsForDirectEdit(rawWarnings, { isWebPageOrAuthEdit })
        : rawWarnings;

      const subagentResult = await runVerificationSubagents({
        llm,
        config,
        snapshot,
        studioSummary,
        recentToolNames,
        recentToolOutput,
        referencedEntities: state.referencedEntities,
        isDirectCanvasEdit: state.directCanvasEdit,
        latestUserMessage,
        chatHistory,
        agentChangesSummary,
        approvedPlanContent: plan.content,
        directEditPlanDirective,
      });
      subagentExtractedContext = subagentResult.extractedContextBlock;

      const touchedTransformerTool = recentToolNames.some(
        (n) =>
          n === "upsert_transformer" ||
          n === "update_transformer_function" ||
          n === "configure_transformer_packages" ||
          n === "run_transformer_tests",
      );
      if (touchedTransformerTool) {
        const touchedIds = new Set<string>();
        for (const tm of recentToolMsgs) {
          const tName = typeof tm.name === "string" ? tm.name : "";
          if (
            tName !== "upsert_transformer" &&
            tName !== "update_transformer_function" &&
            tName !== "configure_transformer_packages" &&
            tName !== "run_transformer_tests"
          ) {
            continue;
          }
          const contentStr = typeof tm.content === "string" ? tm.content : "";
          const idMatch = contentStr.match(/"nodeId"\s*:\s*"([^"]+)"/);
          if (idMatch?.[1]) touchedIds.add(idMatch[1]);
        }

        const transformerNodes = snapshot.rawNodes.filter(
          (n) =>
            n.type === "transformer" &&
            (touchedIds.size === 0 || touchedIds.has(n.nodeId)),
        );
        const runnerNodes = snapshot.rawNodes.map((n) => ({
          id: n.nodeId,
          type: n.type,
          data: (n.data || {}) as Record<string, unknown>,
        }));
        const runnerEdges = snapshot.rawEdges.map((e) => ({
          source: e.source,
          target: e.target,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
        }));

        const transformerRunSummaries: string[] = [];
        for (const trNode of transformerNodes) {
          const dbTestCases = await fetchTransformerTestCases(
            convex,
            state.projectId,
            trNode.nodeId,
          );
          const testResult = await executeTransformerTests({
            targetNode: {
              id: trNode.nodeId,
              type: trNode.type,
              data: (trNode.data || {}) as Record<string, unknown>,
            },
            allNodes: runnerNodes,
            allEdges: runnerEdges,
            testCases: dbTestCases.length > 0 ? dbTestCases : undefined,
          });
          if (!testResult.skipped && !testResult.skippedExecution) {
            for (const r of testResult.results) {
              transformerRunSummaries.push(
                `- Transformer \`${testResult.functionName}\` (${trNode.nodeId}) test "${r.label}" inputs=${JSON.stringify(r.inputs)} -> ${r.passed ? `PASSED output=${JSON.stringify(r.output)}` : `FAILED error=${r.error}`}`,
              );
            }
          }
          if (!testResult.allPassed) {
            for (const f of testResult.results.filter((r) => !r.passed)) {
              auditWarnings.push(
                `Transformer "${testResult.functionName}" (${trNode.nodeId}) failed test "${f.label}": ${f.error ?? "Assertion failed"}. Fix the transformer \`code\` or \`packageImports\` via \`upsert_transformer\` and re-run \`run_transformer_tests\`.`,
              );
            }
          }
        }
        if (transformerRunSummaries.length > 0) {
          currentCanvasState = `${currentCanvasState}\n\n### TRANSFORMER TEST EXECUTION RESULTS\n${transformerRunSummaries.join("\n")}`;
        }
      }

      if (webPageAnalysis.status === "ready") {
        const requestedRoutes = extractRequestedPageRoutes(webPageAnalysis.pageHint);
        const existingPageRoutes = new Set(
          snapshot.rawNodes
            .filter((n) => n.type === "webPage" && !n.data?.isLayout)
            .map((n) => {
              const rawRoute =
                typeof n.data?.route === "string"
                  ? n.data.route
                  : typeof n.data?.path === "string"
                    ? n.data.path
                    : "";
              return rawRoute ? normalizePageRoute(rawRoute) : "";
            })
            .filter(Boolean),
        );
        const targetZoneId =
          webPageAnalysis.visibility === "public"
            ? "public"
            : webPageAnalysis.suggestedAccessType === "role-gated"
              ? "roles"
              : webPageAnalysis.suggestedAccessType === "org-gated"
                ? "org"
                : webPageAnalysis.suggestedAccessType === "payment-gated"
                  ? "billing"
                  : "private";
        for (const reqRoute of requestedRoutes) {
          if (!existingPageRoutes.has(reqRoute)) {
            const msg = `Requested WebPage with route "${reqRoute}" is missing from the live canvas (call \`upsert_web_page\` with \`route: "${reqRoute}"\`, \`accessType: "${webPageAnalysis.suggestedAccessType}"\`, \`requireAuth: ${webPageAnalysis.visibility !== "public"}\`, \`zoneId: "${targetZoneId}"\`).`;
            if (!auditWarnings.includes(msg)) {
              auditWarnings.push(msg);
            }
          }
        }
      }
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

    const featureProgress =
      !state.directCanvasEdit && plan.status === "approved"
        ? getActiveFeatureProgress(plan.content, latestUserMessage)
        : null;
    const activeFeature = featureProgress?.activeFeature ?? null;
    const remainingFeatures = featureProgress?.remainingFeatures ?? [];
    const verificationPrompt = new SystemMessage(
      buildVerificationPrompt({
        latestUserMessage,
        chatHistory,
        agentChangesSummary,
        functionalRequirements: req.functional,
        nonFunctionalRequirements: req.nonFunctional,
        assumptions: req.assumptions,
        planStatus: plan.status,
        approvedPlanContent: plan.content,
        currentCanvasState,
        recentToolOutput,
        auditWarnings: [...auditWarnings, ...missingParentErrors],
        subagentExtractedContext,
        isDirectCanvasEdit: state.directCanvasEdit,
        referencedEntities: state.referencedEntities,
        directEditPlanDirective,
        activeFeature,
        remainingFeatures,
      }),
    );

    const structuredVerify = await invokeStructuredOutputLLM(
      llm,
      verificationResponseSchema,
      [verificationPrompt],
      config,
      { name: "verification_critic_result" },
    );
    const structuredVal = structuredVerify.parsed;
    const rawFallbackParsed = parseVerificationJson(structuredVerify.rawText);
    const parsed =
      structuredVal &&
      !structuredVal.missingItems?.some((item) => NON_GAP_PLACEHOLDER_RE.test(item.trim()))
        ? {
            passed: structuredVal.passed,
            missingItems: structuredVal.missingItems?.filter((s) => s.trim().length > 0),
            hadOnlyNonePlaceholder: false,
            summary: structuredVal.summary?.trim(),
          }
        : rawFallbackParsed ??
          (structuredVal
            ? {
                passed: structuredVal.passed,
                missingItems: structuredVal.missingItems?.filter(
                  (item) => item.trim().length > 0 && !NON_GAP_PLACEHOLDER_RE.test(item.trim()),
                ),
                hadOnlyNonePlaceholder: Boolean(
                  structuredVal.missingItems &&
                    structuredVal.missingItems.length > 0 &&
                    structuredVal.missingItems.every((item) =>
                      NON_GAP_PLACEHOLDER_RE.test(item.trim()),
                    ),
                ),
                summary: structuredVal.summary?.trim(),
              }
            : null);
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
        missingItems.push("One or more tool calls in this turn returned an error.");
      }
    }
    if (zeroMutationFailure) {
      const noOpMsg =
        "No canvas mutation succeeded in this turn; the requested change was not applied to the live canvas.";
      if (!missingItems.includes(noOpMsg)) {
        missingItems.push(noOpMsg);
      }
    }

    const hasMissingParent = missingParentErrors.length > 0;
    const llmPassed =
      parsed?.passed === false &&
      parsed.hadOnlyNonePlaceholder &&
      !hasTrailingToolFailure &&
      !zeroMutationFailure &&
      auditWarnings.length === 0 &&
      !hasMissingParent
        ? true
        : (parsed?.passed ?? false);

    const passed =
      llmPassed &&
      auditWarnings.length === 0 &&
      !hasTrailingToolFailure &&
      !zeroMutationFailure &&
      !hasMissingParent;

    const summary = hasMissingParent
      ? "Verification failed: a parent node was deleted when only a child sub-item was targeted."
      : hasTrailingToolFailure && !passed
        ? "One or more canvas tool calls failed, so the requested update could not be completed."
        : zeroMutationFailure && !passed
          ? "No canvas mutation succeeded in this turn, so the requested update was not applied."
          : parsed?.summary ||
            (passed
              ? "Verified the live canvas against your request and stage requirements."
              : "Verification detected remaining gaps between your request and the live canvas.");

    if (!passed) {
      if (missingItems.length === 0) {
        missingItems.push(summary);
      }
      const lastMsg = state.messages[state.messages.length - 1];
      const repairAttemptedTools =
        (state.toolCallCount ?? 0) > (state.lastVerifyToolCallCount ?? 0) ||
        lastMsg?.type === "tool" ||
        (lastMsg?.type === "ai" && getMessageToolCalls(lastMsg).length > 0);
      const gaveUpWithoutTools =
        (state.verifyRetries ?? 0) > 0 && !repairAttemptedTools;
      const prevVerify = state.verificationResult;
      const doneStepCount = (state.directEditPlan ?? []).filter(
        (s) => s.status === "done" || s.status === "skipped",
      ).length;
      const madePlanProgress =
        doneStepCount > (prevVerify?.lastDoneStepCount ?? 0);
      const madeGapProgress =
        prevVerify?.lastMissingCount !== undefined &&
        missingItems.length < prevVerify.lastMissingCount;
      const madeProgress =
        mutatingSuccessCount > 0 && (madePlanProgress || madeGapProgress);
      const nextStalledCount = madeProgress
        ? 0
        : (prevVerify?.stalledVerifyCount ?? 0) + 1;
      const totalVerifyRounds = state.verifyRetries ?? 0;
      const hasMoreBatches =
        madeProgress &&
        totalVerifyRounds < MAX_VERIFY_BATCHES;
      const hasRetryBudget =
        totalVerifyRounds < MAX_VERIFY_RETRIES ||
        (hasMoreBatches && nextStalledCount < MAX_VERIFY_RETRIES);
      const canRetry =
        !parentMissingFromLiveCanvas &&
        !gaveUpWithoutTools &&
        hasRetryBudget;
      if (canRetry) {
        return {
          messages: [],
          verifyRetries: 1,
          lastVerifyToolCallCount: state.toolCallCount ?? 0,
          ...(state.directEditPlan && state.directEditPlan.length > 0
            ? {
                directEditPlan: finalizeDirectEditStepsAfterVerify(
                  state.directEditPlan,
                  { passed: false, canRetry: true },
                ),
              }
            : {}),
          verificationResult: {
            passed: false,
            canRetry: true,
            missingItems,
            auditWarnings,
            summary,
            lastDoneStepCount: doneStepCount,
            lastMissingCount: missingItems.length,
            stalledVerifyCount: nextStalledCount,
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
        lastVerifyToolCallCount: state.toolCallCount ?? 0,
        ...(state.directEditPlan && state.directEditPlan.length > 0
          ? {
              directEditPlan: finalizeDirectEditStepsAfterVerify(
                state.directEditPlan,
                { passed: false, canRetry: false },
              ),
            }
          : {}),
        verificationResult: {
          passed: false,
          canRetry: false,
          missingItems,
          auditWarnings,
          summary,
          lastDoneStepCount: doneStepCount,
          lastMissingCount: missingItems.length,
          stalledVerifyCount: nextStalledCount,
        },
      };
    }

    type ValidStatus = Exclude<ImplementationPlanState["status"], "none">;
    let nextStatus: ValidStatus | "none" = plan.status;
    let nextContent = plan.content;
    if (!state.directCanvasEdit && plan.status === "approved") {
      if (activeFeature) {
        nextContent = markFeatureCompletedInPlan(plan.content, activeFeature);
        const afterProgress = getActiveFeatureProgress(nextContent);
        nextStatus =
          afterProgress.pendingFeatures.length > 0 ? "approved" : "edges_built";
      } else {
        nextStatus = "edges_built";
      }
    }

    const cleanSummary = summary
      .replace(/<!--\s*(STAGE_APPROVAL_CARD|CONFIRMED_STAGE_APPROVAL)\s*-->/g, "")
      .trim();

    const userFacingText = cleanSummary;

    const update: VerifyNodeResult = {
      messages: [new AIMessage(userFacingText)],
      lastVerifyToolCallCount: state.toolCallCount ?? 0,
      ...(state.directEditPlan && state.directEditPlan.length > 0
        ? {
            directEditPlan: finalizeDirectEditStepsAfterVerify(
              state.directEditPlan,
              { passed: true, canRetry: false },
            ),
          }
        : {}),
      verificationResult: {
        passed: true,
        canRetry: false,
        missingItems: [],
        auditWarnings: [],
        summary: cleanSummary,
      },
    };

    if (
      (nextStatus !== plan.status || nextContent !== plan.content) &&
      nextStatus !== "none"
    ) {
      const nextPlan: ImplementationPlanState = {
        ...plan,
        content: nextContent,
        status: nextStatus,
      };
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
