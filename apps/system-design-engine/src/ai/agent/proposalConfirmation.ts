import type { BaseMessage } from "@langchain/core/messages";
import { getMessageToolCalls } from "./utils";

export interface PrecedingAssistantContext {
  latestUserText: string;
  assistantMessageText: string;
  initiatingUserText: string;
}

const ASSISTANT_ERROR_MARKER_RE =
  /Sorry,\s*I\s+encountered\s+an\s+error\s+while\s+designing\s+the\s+architecture:/i;

const CARD_OR_FAILURE_MARKER_RE =
  /<!--\s*(?:MINI_DESIGN_CARD|DISCOVERY_CARD|STAGE_APPROVAL_CARD)\s*-->|^Verification found unresolved gaps|Sorry,\s*I\s+encountered\s+an\s+error\s+while\s+designing\s+the\s+architecture:/im;

const DIRECT_EDIT_VERIFICATION_FAILURE_RE =
  /^Verification found unresolved gaps:/i;

const GENERIC_CONTINUATION_RE =
  /^(?:please\s+)?(?:continue|resume|try\s+again|keep\s+going|go\s+on|finish(?:\s+(?:it|this))?|complete(?:\s+(?:it|this))?)[!.\s]*$/i;

const ROADMAP_APPROVAL_OR_CONTINUE_RE =
  /^(?:please\s+)?(?:approve|approved|continue|next|proceed|resume|go\s+ahead|looks\s+good|build\s+it)[!.\s]*$/i;

const PROPOSAL_CONFIRMATION_REPLY_RE =
  /^(?:please\s+)?(?:yes|yeah|yep|yup|ok|okay|sure|proceed|approve|approved|lgtm|plan\s+(?:is\s+ok(?:ay)?|looks\s+good)|go\s+ahead|sounds\s+good|looks\s+good|do\s+it|yes\s*,?\s*proceed|yes\s*,?\s*please|yes\s*,?\s*go\s+ahead|use\s+defaults?|defaults?|confirm(?:ed)?|agreed?|let'?s\s+do\s+(?:it|that|this))[!.\s]*$/i;

const ROADMAP_NEXT_FEATURE_PROMPT_RE =
  /Reply\s+\*{0,2}continue\*{0,2}\s+to\s+implement\s+the\s+next\s+feature/i;

export interface InterruptedEditContext {
  kind: "interrupted_turn" | "error_turn" | "direct_edit_failure";
  unresolvedUserText: string;
  unresolvedHumanIndex?: number;
  failureSummary?: string;
  precedingProposal: PrecedingAssistantContext | null;
}

export function isGenericContinuationText(text: string): boolean {
  return GENERIC_CONTINUATION_RE.test(text.trim());
}

export function isProposalConfirmationReply(text: string): boolean {
  return PROPOSAL_CONFIRMATION_REPLY_RE.test(text.trim());
}

export function isAssistantProposalOrClarificationPrompt(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (ROADMAP_NEXT_FEATURE_PROMPT_RE.test(trimmed)) return false;
  return (
    trimmed.includes("?") ||
    /Would\s+you\s+like\s+me\s+to\s+proceed/i.test(trimmed) ||
    /###\s+Proposed\s+(?:Plan|Design)/i.test(trimmed)
  );
}

export function isAssistantProposedPlanText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || ROADMAP_NEXT_FEATURE_PROMPT_RE.test(trimmed)) return false;
  return (
    /###\s+Proposed\s+(?:Plan|Design)/i.test(trimmed) ||
    /Would\s+you\s+like\s+me\s+to\s+proceed\s+this\s+way\?/i.test(trimmed)
  );
}

export function isProposedPlanRevisionReply(
  userText: string,
  assistantText: string,
): boolean {
  const trimmedUser = userText.trim();
  if (!trimmedUser) return false;
  if (!isAssistantProposedPlanText(assistantText)) return false;
  if (isProposalConfirmationReply(trimmedUser)) return false;
  if (isGenericContinuationText(trimmedUser)) return false;
  return true;
}

function extractRawMessageText(msg: BaseMessage | undefined): string {
  if (!msg) return "";
  if (typeof msg.content === "string") return msg.content;
  if (Array.isArray(msg.content)) {
    return msg.content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) {
          const textVal = (part as { text?: unknown }).text;
          return typeof textVal === "string" ? textVal : "";
        }
        return "";
      })
      .filter(Boolean)
      .join("");
  }
  return JSON.stringify(msg.content ?? "");
}

function stripAssistantTraceNoise(raw: string): string {
  return raw
    .replace(/<!--\s*(?:AGENT_TRACE:[\s\S]*?|PLAN_STEPS:[\s\S]*?)\s*-->/g, "")
    .split("\n")
    .filter(
      (line) =>
        !/^\s*\*?(?:🔧\s*Tool used:|⏳\s*Tool running:|❌\s*Tool failed:)/i.test(
          line,
        ),
    )
    .join("\n")
    .trim();
}

/**
 * Purely structural extractor (no keyword/regex guessing): returns the latest
 * user message, the immediately preceding non-card assistant message, and the
 * user message that initiated that assistant turn.
 */
export function extractPrecedingAssistantContext(
  messages: readonly BaseMessage[],
): PrecedingAssistantContext | null {
  let latestHumanIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.type === "human") {
      latestHumanIdx = i;
      break;
    }
  }
  if (latestHumanIdx <= 0) return null;

  const latestUserText = extractRawMessageText(messages[latestHumanIdx]).trim();
  if (!latestUserText) return null;

  let prevAiIdx = -1;
  for (let i = latestHumanIdx - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg) continue;
    if (msg.type === "human") break;
    if (msg.type === "ai" && getMessageToolCalls(msg).length === 0) {
      const candidate = extractRawMessageText(msg).trim();
      if (candidate) {
        prevAiIdx = i;
        break;
      }
    }
  }
  if (prevAiIdx === -1) return null;

  const rawAssistant = extractRawMessageText(messages[prevAiIdx]);
  if (CARD_OR_FAILURE_MARKER_RE.test(rawAssistant)) {
    return null;
  }
  const assistantMessageText = stripAssistantTraceNoise(rawAssistant);
  if (!assistantMessageText) return null;

  let initiatingUserText = "";
  for (let i = prevAiIdx - 1; i >= 0; i--) {
    if (messages[i]?.type === "human") {
      initiatingUserText = extractRawMessageText(messages[i]).trim();
      break;
    }
  }

  return {
    latestUserText,
    assistantMessageText,
    initiatingUserText,
  };
}

/**
 * Detects when the user's latest turn follows either:
 * 1) an unanswered HumanMessage whose turn stopped before an AI reply was saved, or
 * 2) a direct-edit verification failure ("Verification found unresolved gaps:").
 * Used so generic "continue" resumes that interrupted/failed edit instead of
 * falling back to an older approved multi-feature roadmap.
 */
export function extractInterruptedEditContext(
  messages: readonly BaseMessage[],
): InterruptedEditContext | null {
  let latestHumanIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.type === "human") {
      latestHumanIdx = i;
      break;
    }
  }
  if (latestHumanIdx <= 0) return null;

  // Case 1: One or more unanswered HumanMessages right before latestHumanIdx
  let prevAiAfterHuman = false;
  let lastUnansweredHumanIdx = -1;
  for (let i = latestHumanIdx - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg) continue;
    if (msg.type === "ai" && getMessageToolCalls(msg).length === 0) {
      if (extractRawMessageText(msg).trim()) {
        prevAiAfterHuman = true;
        break;
      }
    }
    if (msg.type === "human") {
      const text = extractRawMessageText(msg).trim();
      if (text && !GENERIC_CONTINUATION_RE.test(text)) {
        lastUnansweredHumanIdx = i;
        break;
      }
    }
  }

  if (!prevAiAfterHuman && lastUnansweredHumanIdx !== -1) {
    const unresolvedUserText = extractRawMessageText(
      messages[lastUnansweredHumanIdx],
    ).trim();
    const precedingProposal = extractPrecedingAssistantContext(
      messages.slice(0, lastUnansweredHumanIdx + 1),
    );
    // Do not hijack when the unanswered human message was a plain roadmap "approve"/"continue"
    // without an accompanying assistant proposal.
    if (
      ROADMAP_APPROVAL_OR_CONTINUE_RE.test(unresolvedUserText) &&
      !precedingProposal
    ) {
      return null;
    }
    return {
      kind: "interrupted_turn",
      unresolvedUserText,
      unresolvedHumanIndex: lastUnansweredHumanIdx,
      precedingProposal,
    };
  }

  // Case 2 & 3: Immediately preceding AI message is a direct-edit verification failure
  // or a failed turn with an assistant error message.
  let prevAiIdx = -1;
  for (let i = latestHumanIdx - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg) continue;
    if (msg.type === "human") break;
    if (msg.type === "ai" && getMessageToolCalls(msg).length === 0) {
      if (extractRawMessageText(msg).trim()) {
        prevAiIdx = i;
        break;
      }
    }
  }
  if (prevAiIdx !== -1) {
    const failureText = stripAssistantTraceNoise(
      extractRawMessageText(messages[prevAiIdx]),
    );
    const isDirectVerifyFailure =
      DIRECT_EDIT_VERIFICATION_FAILURE_RE.test(failureText);
    const isAssistantError = ASSISTANT_ERROR_MARKER_RE.test(failureText);

    if (isDirectVerifyFailure || isAssistantError) {
      // Walk backwards past any chained ("Continue" -> error) pairs to recover the
      // original user request that failed.
      let initiatingHumanIdx = -1;
      let scanIdx = prevAiIdx - 1;
      while (scanIdx >= 0) {
        let foundHumanIdx = -1;
        for (let i = scanIdx; i >= 0; i--) {
          if (messages[i]?.type === "human") {
            foundHumanIdx = i;
            break;
          }
        }
        if (foundHumanIdx === -1) break;
        const txt = extractRawMessageText(messages[foundHumanIdx]).trim();
        if (txt && !GENERIC_CONTINUATION_RE.test(txt)) {
          initiatingHumanIdx = foundHumanIdx;
          break;
        }
        // Check if the message immediately before this generic continuation is
        // another failed/error AI message (or unanswered), and keep walking back.
        let earlierAiIdx = -1;
        for (let j = foundHumanIdx - 1; j >= 0; j--) {
          const m = messages[j];
          if (!m) continue;
          if (m.type === "human") break;
          if (m.type === "ai" && getMessageToolCalls(m).length === 0) {
            if (extractRawMessageText(m).trim()) {
              earlierAiIdx = j;
              break;
            }
          }
        }
        if (earlierAiIdx === -1) {
          scanIdx = foundHumanIdx - 1;
          continue;
        }
        const earlierText = stripAssistantTraceNoise(
          extractRawMessageText(messages[earlierAiIdx]),
        );
        if (
          DIRECT_EDIT_VERIFICATION_FAILURE_RE.test(earlierText) ||
          ASSISTANT_ERROR_MARKER_RE.test(earlierText)
        ) {
          scanIdx = earlierAiIdx - 1;
          continue;
        }
        break;
      }

      const unresolvedUserText =
        initiatingHumanIdx !== -1
          ? extractRawMessageText(messages[initiatingHumanIdx]).trim()
          : "";
      const precedingProposal =
        initiatingHumanIdx !== -1
          ? extractPrecedingAssistantContext(
              messages.slice(0, initiatingHumanIdx + 1),
            )
          : null;
      if (
        !isDirectVerifyFailure &&
        ROADMAP_APPROVAL_OR_CONTINUE_RE.test(unresolvedUserText) &&
        !precedingProposal
      ) {
        return null;
      }
      return {
        kind: isDirectVerifyFailure ? "direct_edit_failure" : "error_turn",
        unresolvedUserText,
        ...(initiatingHumanIdx !== -1
          ? { unresolvedHumanIndex: initiatingHumanIdx }
          : {}),
        failureSummary: failureText,
        precedingProposal,
      };
    }
  }

  return null;
}

/**
 * Formats a self-contained canvas edit instruction when intent matching
 * determines the user is confirming an assistant proposal.
 */
export function buildConfirmedProposalInstruction(params: {
  ctx: PrecedingAssistantContext | null;
  resolvedInstruction?: string;
  latestUserText?: string;
}): string {
  const { ctx, resolvedInstruction, latestUserText } = params;
  const trimmedResolved = resolvedInstruction?.trim();
  if (!ctx) {
    return trimmedResolved || latestUserText?.trim() || "";
  }
  const parts = [
    `Implement the proposed design/changes that the user just confirmed ("${ctx.latestUserText}").`,
  ];
  if (ctx.initiatingUserText) {
    parts.push(`Original user request: "${ctx.initiatingUserText}"`);
  }
  if (trimmedResolved) {
    parts.push(`Intent summary: ${trimmedResolved}`);
  }
  parts.push(`Confirmed Assistant Proposal:\n${ctx.assistantMessageText}`);
  return parts.join("\n\n");
}

/**
 * Formats a self-contained instruction when resuming an interrupted direct edit
 * or direct-edit verification failure.
 */
export function buildContinuationInstruction(params: {
  ctx: InterruptedEditContext;
  resolvedInstruction?: string;
  latestUserText?: string;
}): string {
  const { ctx, resolvedInstruction, latestUserText } = params;
  if (ctx.precedingProposal) {
    const base = buildConfirmedProposalInstruction({
      ctx: ctx.precedingProposal,
      resolvedInstruction,
      latestUserText: ctx.unresolvedUserText || latestUserText,
    });
    return ctx.failureSummary
      ? `${base}\n\nPrevious Verification Gaps to Finish Fixing:\n${ctx.failureSummary}`
      : `${base}\n\nNote: The previous execution stopped before finishing. Complete all remaining changes and verify end-to-end.`;
  }
  const parts: string[] = [];
  if (ctx.unresolvedUserText) {
    parts.push(`Continue and complete this requested canvas edit: "${ctx.unresolvedUserText}"`);
  }
  if (resolvedInstruction?.trim()) {
    parts.push(`Intent summary: ${resolvedInstruction.trim()}`);
  }
  if (ctx.failureSummary) {
    parts.push(`Previous Verification Gaps to Fix:\n${ctx.failureSummary}`);
  }
  return parts.join("\n\n") || latestUserText?.trim() || "";
}
