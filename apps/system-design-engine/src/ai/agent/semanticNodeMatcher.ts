import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import type { SupportedChatModel } from "../llmFactory";
import { invokeTextOnlyLLM } from "./utils";

export interface SemanticMatchCandidate {
  id: string;
  type: string;
  label: string;
  detail?: string;
  algoScore?: number;
}

export interface SemanticMatchDecision {
  intent: "unresolved" | "update_existing" | "create_new";
  matchedCandidateId: string | null;
  similarityPercent: number;
  matchKind: "same" | "similar" | null;
  extractedNewName: string | null;
  extractedNewRoute: string | null;
  reason: string;
}

/**
 * Step 2 AI similarity verification:
 * Evaluates ONLY the shortlisted existing canvas node(s) whose Step-1
 * algorithmic match score was >= 50%, computes semantic `similarityPercent`
 * (0..100), and resolves natural conflict follow-up replies.
 * - `similarityPercent <= 50` -> treat as a genuinely new component.
 * - `similarityPercent > 50`  -> ask the user for clarity (edit existing vs add new).
 */
export async function resolveSemanticComponentMatchWithAI(params: {
  llm?: SupportedChatModel;
  requestedKind: string;
  userHint: string;
  latestText: string;
  prevAiText?: string;
  requestedMethod?: string;
  requestedRoute?: string;
  candidates: SemanticMatchCandidate[];
}): Promise<SemanticMatchDecision | null> {
  const { llm, candidates } = params;
  if (!llm || candidates.length === 0) return null;

  const candidateLines = candidates
    .slice(0, 20)
    .map(
      (c) =>
        `- id="${c.id}", type="${c.type}", label="${c.label}"${c.algoScore !== undefined ? `, algoMatch=${c.algoScore}%` : ""}${c.detail ? ` (${c.detail})` : ""}`,
    )
    .join("\n");

  const systemPrompt = `You perform Step 2 similarity evaluation between a user's component request and shortlisted existing canvas nodes (each already passed >=50% algorithmic pattern matching).

Target kind requested: ${params.requestedKind}${params.requestedMethod ? `, method: ${params.requestedMethod}` : ""}${params.requestedRoute ? `, route: ${params.requestedRoute}` : ""}

Shortlisted existing node(s):
${candidateLines}

Return STRICT JSON ONLY (no markdown, no prose):
{
  "intent": "unresolved" | "update_existing" | "create_new",
  "matchedCandidateId": string | null,
  "similarityPercent": number,
  "matchKind": "same" | "similar" | null,
  "extractedNewName": string | null,
  "extractedNewRoute": string | null,
  "reason": string
}

Rules:
- Score "similarityPercent" from 0 to 100 comparing the user's requested component against the closest candidate:
  - 90-100: same component or casing/plural variant (e.g. "ConversationService" vs "conversation service", "/settings" vs "settings page").
  - 51-89: clearly overlapping/similar domain where confusion or duplication is likely (e.g. "chat conversation" vs "ConversationService", "/account-settings" vs "/settings").
  - 0-50: distinct separate responsibility even though names share a word (e.g. "order_items" child table vs "orders" table -> 25; "BillingHub" -> 10). If <= 50, set "matchedCandidateId": null and "matchKind": null.
- If answering a prior conflict question to edit/modify/extend the existing node, set "intent": "update_existing", "matchedCandidateId", and "similarityPercent": 100.
- If answering a prior conflict question to add a new/separate component with a distinct name/route (even without saying "called"/"named"), set "intent": "create_new", extract "extractedNewName" / "extractedNewRoute", and score its similarity against the candidates (0-50 if genuinely distinct).`;

  const userPayload = [
    `Original request: ${params.userHint}`,
    params.prevAiText ? `Prior assistant question: ${params.prevAiText}` : "",
    `Latest user message: ${params.latestText}`,
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const res = await invokeTextOnlyLLM(
      llm,
      [new SystemMessage(systemPrompt), new HumanMessage(userPayload)],
      {
        tags: ["internal_silent"],
        metadata: { internalSilent: true },
      },
    );
    const raw =
      typeof res.content === "string"
        ? res.content
        : JSON.stringify(res.content ?? "");
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]) as Partial<SemanticMatchDecision>;

    const candidateIds = new Set(candidates.map((c) => c.id));
    const matchedCandidateId =
      typeof parsed.matchedCandidateId === "string" &&
      candidateIds.has(parsed.matchedCandidateId)
        ? parsed.matchedCandidateId
        : null;

    const hasExplicitUpdateSignal =
      Boolean(params.prevAiText?.trim()) ||
      /\b(?:update|modify|edit|reuse|extend|configure|change|patch|fix|rename|delete|remove)\b/i.test(
        params.latestText,
      );
    const rawIntent =
      parsed.intent === "update_existing" ||
      parsed.intent === "create_new" ||
      parsed.intent === "unresolved"
        ? parsed.intent
        : "unresolved";
    const intent =
      rawIntent === "update_existing" && !hasExplicitUpdateSignal
        ? "unresolved"
        : rawIntent;

    const rawPercent =
      typeof parsed.similarityPercent === "number" &&
      Number.isFinite(parsed.similarityPercent)
        ? Math.max(0, Math.min(100, Math.round(parsed.similarityPercent)))
        : matchedCandidateId
          ? parsed.matchKind === "same"
            ? 95
            : 75
          : 0;

    const matchKind =
      matchedCandidateId && rawPercent > 50
        ? parsed.matchKind === "same" || rawPercent >= 90
          ? "same"
          : "similar"
        : null;

    return {
      intent,
      matchedCandidateId: rawPercent > 50 || intent === "update_existing" ? matchedCandidateId : null,
      similarityPercent: rawPercent,
      matchKind,
      extractedNewName:
        typeof parsed.extractedNewName === "string" &&
        parsed.extractedNewName.trim()
          ? parsed.extractedNewName.trim()
          : null,
      extractedNewRoute:
        typeof parsed.extractedNewRoute === "string" &&
        parsed.extractedNewRoute.trim()
          ? parsed.extractedNewRoute.trim()
          : null,
      reason:
        typeof parsed.reason === "string" ? parsed.reason.trim() : "",
    };
  } catch {
    return null;
  }
}
