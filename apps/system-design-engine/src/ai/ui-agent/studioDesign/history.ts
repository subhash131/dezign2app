import type {
  InferredStudioPlan,
  StudioMentionedComponent,
} from "./types";

const MINI_DESIGN_CARD_MARKER_RE = /<!--\s*MINI_DESIGN_CARD\s*-->/i;
const STUDIO_ROADMAP_APPROVED_MARKER_RE = /<!--\s*STUDIO_ROADMAP_APPROVED\s*-->/i;
const ROADMAP_REPLY_APPROVE_RE =
  /Reply\s+\*{0,2}approve\*{0,2}\s+to\s+implement\s+this\s+design/i;
const UNCHECKED_FEATURE_LINE_RE = /^\s*[-*]\s*\[\s\]\s+/m;
const CHECKED_FEATURE_LINE_RE = /^\s*[-*]\s*\[[xX]\]\s+/m;

export function stripStudioMarkers(text: string): string {
  return text
    .replace(
      /<!--\s*(?:MINI_DESIGN_CARD|STUDIO_ROADMAP_APPROVED|AGENT_TRACE:[\s\S]*?|PLAN_STEPS:[\s\S]*?)\s*-->/g,
      "",
    )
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
 * Infers any active proposed design card, approved roadmap, or pending
 * clarification question directly from prior conversation history so no
 * Convex schema migration is needed.
 */
export function inferStudioPlanFromHistory(
  history?: ReadonlyArray<{ role: string; content: string; plan?: string }>,
): InferredStudioPlan {
  if (!history || history.length === 0) {
    return {
      planStatus: "none",
      planContent: "",
      prevAiWasClarification: false,
    };
  }

  let prevAiWasClarification = false;
  let checkedLatestAi = false;

  for (let i = history.length - 1; i >= 0; i--) {
    const msg = history[i];
    if (!msg) continue;
    const role = msg.role.toLowerCase();
    if (role !== "assistant" && role !== "ai") continue;

    const raw = msg.content || "";
    const planField = (msg.plan || "").trim();
    const cleaned = stripStudioMarkers(raw);

    if (!checkedLatestAi) {
      checkedLatestAi = true;
      if (
        cleaned &&
        !MINI_DESIGN_CARD_MARKER_RE.test(raw) &&
        !STUDIO_ROADMAP_APPROVED_MARKER_RE.test(raw) &&
        (/Before drafting the Studio design/i.test(cleaned) ||
          (cleaned.includes("?") &&
            !/Reply\s+\*{0,2}approve\*{0,2}/i.test(cleaned) &&
            /\b(?:clarify|which|would you prefer|should (?:it|we|this)|do you want)\b/i.test(
              cleaned,
            )))
      ) {
        prevAiWasClarification = true;
      }
    }

    if (
      STUDIO_ROADMAP_APPROVED_MARKER_RE.test(raw) ||
      (planField && CHECKED_FEATURE_LINE_RE.test(planField))
    ) {
      const candidatePlan = planField || cleaned;
      const hasUnchecked = UNCHECKED_FEATURE_LINE_RE.test(candidatePlan);
      return {
        planStatus: hasUnchecked ? "approved" : "completed",
        planContent: candidatePlan,
        prevAiWasClarification,
      };
    }

    if (
      MINI_DESIGN_CARD_MARKER_RE.test(raw) ||
      ROADMAP_REPLY_APPROVE_RE.test(cleaned)
    ) {
      return {
        planStatus: "proposed",
        planContent: cleaned,
        prevAiWasClarification,
      };
    }
  }

  return {
    planStatus: "none",
    planContent: "",
    prevAiWasClarification,
  };
}

export function formatHistory(
  history?: Array<{ role: string; content: string; plan?: string }>,
): string {
  if (!history || history.length === 0) return "";
  return history
    .slice(-10)
    .map(
      (m) =>
        `- **${m.role.toUpperCase()}**: ${stripStudioMarkers(m.content).slice(0, 1200)}`,
    )
    .filter((line) => line.length > 10)
    .join("\n");
}

export function formatMentionedComponents(
  mentioned?: StudioMentionedComponent[],
): string {
  if (!mentioned || mentioned.length === 0) return "";
  const lines = mentioned.map((m) => {
    const kindInfo = m.typeLabel ? `${m.kind}:${m.typeLabel}` : m.kind;
    const pathInfo = m.pathLabel ? ` (path: ${m.pathLabel})` : "";
    return `- [${kindInfo}] "${m.name}" -> targetNodeId: \`${m.nodeId}\`${pathInfo}`;
  });
  return `### Explicitly @Mentioned Target Components\nFocus edits on these exact Studio node IDs unless the user says otherwise:\n${lines.join("\n")}\n`;
}
