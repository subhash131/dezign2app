import type { BaseMessage } from "@langchain/core/messages";
import { getMessageToolCalls } from "./utils";

export interface ProposalConfirmationContext {
  confirmationText: string;
  proposalText: string;
  initiatingUserText: string;
  effectiveInstruction: string;
}

const CARD_OR_FAILURE_MARKER_RE =
  /<!--\s*(?:MINI_DESIGN_CARD|DISCOVERY_CARD|STAGE_APPROVAL_CARD)\s*-->|^Verification found unresolved gaps/im;

const PROPOSAL_CONFIRMATION_PROMPT_RE =
  /(?:would\s+you\s+like(?:\s+me)?\s+to\s+proceed(?:\s+this\s+way)?|should\s+i\s+proceed(?:\s+this\s+way)?|do\s+you\s+want\s+me\s+to\s+(?:proceed|implement|add|build|apply|update|wire)|want\s+me\s+to\s+(?:proceed|implement|add|build|apply|update|wire)|shall\s+i\s+(?:proceed|implement|add|build|apply|update|wire)|let\s+me\s+know\s+how\s+you(?:'|’)?d\s+like\s+to\s+proceed|just\s+say\s+the\s+word|reply\s+\*{0,2}(?:yes|proceed)\*{0,2})/i;

const WORKFLOW_COMMAND_RE =
  /^(?:Confirmed Design Input:|Confirmed Design Spec:|Approved Design Spec:|Approve (?:design|Schema|Nodes)|Execute Stage [123]:|Propose the |Revise current stage:)/i;

const PURE_CONFIRM_PROCEED_RE =
  /^(?:(?:yes|yeah|yep|yup|sure|ok|okay|alright|sounds?\s+good|looks?\s+good|perfect|great|awesome|please|definitely|absolutely)[,\s!.]*)*(?:(?:yes|yeah|yep|yup|sure|ok|okay|proceed(?:\s+this\s+way)?|go\s+ahead|do\s+it|do\s+that|implement(?:\s+it|\s+this|\s+that)?|start\s+implementing(?:\s+it|\s+this)?|build(?:\s+it|\s+this)?|apply(?:\s+it|\s+this)?|make\s+(?:the\s+|those\s+)?changes?|let'?s\s+(?:do\s+it|proceed|go))[,\s!.]*)+$/i;

const PREFIX_CONFIRM_PROCEED_RE =
  /^(?:yes|yeah|yep|yup|sure|ok|okay)[,\s]+(?:please\s+)?(?:proceed(?:\s+this\s+way)?|go\s+ahead|implement|start\s+implementing|build|apply|do\s+(?:it|that))\b|^(?:proceed(?:\s+this\s+way)?|go\s+ahead)\b(?:[,\s]+(?:and|with|but)\b)/i;

const NEGATIVE_OR_CANCEL_RE =
  /^(?:no|nope|nah|cancel|nevermind|never\s*mind|stop|skip|don'?t|do\s+not)\b/i;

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

function cleanAssistantProposalText(raw: string): string {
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
 * Returns true when the user's message is confirming/accepting a previously
 * proposed design or flow (e.g., "yes proceed", "yes", "go ahead").
 */
export function isConfirmationProceedReply(userText: string): boolean {
  const trimmed = userText.trim();
  if (!trimmed || trimmed.length > 260) return false;
  if (WORKFLOW_COMMAND_RE.test(trimmed)) return false;
  if (NEGATIVE_OR_CANCEL_RE.test(trimmed)) return false;
  if (trimmed.endsWith("?")) return false;
  return (
    PURE_CONFIRM_PROCEED_RE.test(trimmed) ||
    PREFIX_CONFIRM_PROCEED_RE.test(trimmed)
  );
}

/**
 * Returns true when an assistant message is a concrete design/flow proposal
 * asking the user whether to proceed (not a clarification question or card).
 */
export function isAssistantDesignProposalMessage(aiText: string): boolean {
  const trimmed = cleanAssistantProposalText(aiText);
  if (!trimmed || trimmed.length < 60) return false;
  if (CARD_OR_FAILURE_MARKER_RE.test(aiText)) return false;
  if (/^Before drafting the mini-design, please clarify/i.test(trimmed)) {
    return false;
  }
  return PROPOSAL_CONFIRMATION_PROMPT_RE.test(trimmed);
}

/**
 * When the latest user message confirms a preceding assistant design/flow
 * proposal (e.g. "is login good?" -> AI proposes flow & asks "Would you like
 * me to proceed this way?" -> User says "yes proceed"), returns the full
 * actionable proposal context so planners, builders, and verifiers execute it
 * immediately instead of treating "yes proceed" in isolation.
 */
export function resolveProposalConfirmationContext(
  messages: readonly BaseMessage[],
): ProposalConfirmationContext | null {
  let latestHumanIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.type === "human") {
      latestHumanIdx = i;
      break;
    }
  }
  if (latestHumanIdx <= 0) return null;

  const confirmationText = extractRawMessageText(messages[latestHumanIdx]).trim();
  if (!isConfirmationProceedReply(confirmationText)) {
    return null;
  }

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

  const rawProposal = extractRawMessageText(messages[prevAiIdx]);
  if (!isAssistantDesignProposalMessage(rawProposal)) {
    return null;
  }
  const proposalText = cleanAssistantProposalText(rawProposal);

  let initiatingUserText = "";
  for (let i = prevAiIdx - 1; i >= 0; i--) {
    if (messages[i]?.type === "human") {
      initiatingUserText = extractRawMessageText(messages[i]).trim();
      break;
    }
  }

  const initLine = initiatingUserText
    ? `Original user question/request: "${initiatingUserText}"\n`
    : "";
  const effectiveInstruction = `Implement the following proposed design and flow that the user confirmed ("${confirmationText}"):\n${initLine}\nProposed Design & Flow:\n${proposalText}`;

  return {
    confirmationText,
    proposalText,
    initiatingUserText,
    effectiveInstruction,
  };
}
