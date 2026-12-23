import type { RunnableConfig } from "@langchain/core/runnables";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { z } from "zod";
import type { SupportedChatModel } from "../llmFactory";
import { invokeStructuredOutputLLM } from "./utils";

export interface FeatureSlice {
  order: number;
  title: string;
  description: string;
  completed: boolean;
}

export interface FeatureRoadmapProgress {
  features: FeatureSlice[];
  activeFeature: FeatureSlice | null;
  pendingFeatures: FeatureSlice[];
  remainingFeatures: FeatureSlice[];
  completedFeatures: FeatureSlice[];
}

const ROADMAP_HEADING_RE =
  /^#{2,6}\s*(?:\d+\.?\s*)?(?:Feature Implementation Roadmap|Feature Roadmap|Implementation Slices|Vertical Feature Slices)\b.*$/im;

const FEATURE_CHECKLIST_LINE_RE =
  /^(\s*[-*]\s*\[([ xX])\]\s*)(.+)$/;

const FEATURE_TITLE_SPLIT_RE =
  /^\*{0,2}(?:Feature\s+(\d+)\s*:\s*)?([^—\-\n:]+?)\*{0,2}(?:\s*(?:—|--|:)\s*(.*))?$/i;

function cleanFeatureTitle(raw: string): string {
  return raw
    .replace(/\*{1,2}/g, "")
    .replace(/^Feature\s+\d+\s*:\s*/i, "")
    .trim();
}

function buildSilentConfig(config?: RunnableConfig): RunnableConfig {
  return {
    ...(config ?? {}),
    tags: [...(config?.tags ?? []), "internal_silent"],
    metadata: {
      ...(config?.metadata ?? {}),
      internalSilent: true,
    },
  };
}

/**
 * Parses an ordered vertical-feature checklist from `implementationPlan.content`.
 * Recognizes markdown checklist lines like:
 * `- [ ] **Feature 1: Send Message** — Auth -> /chat send action -> WebSocket -> POST /messages -> DB`
 */
export function parseFeatureRoadmap(planContent: string): FeatureSlice[] {
  const trimmed = planContent.trim();
  if (!trimmed) return [];

  const lines = trimmed.split(/\r?\n/);
  const features: FeatureSlice[] = [];
  let inRoadmapSection = false;

  for (const line of lines) {
    if (/^#{2,6}\s+/.test(line)) {
      inRoadmapSection = ROADMAP_HEADING_RE.test(line.trim());
      continue;
    }

    const checkMatch = line.match(FEATURE_CHECKLIST_LINE_RE);
    if (!checkMatch) continue;

    const mark = checkMatch[2] ?? " ";
    const body = (checkMatch[3] ?? "").trim();
    const isExplicitFeatureLine = /^\*{0,2}Feature\s+\d+\s*:/i.test(body);

    if (!inRoadmapSection && !isExplicitFeatureLine) {
      continue;
    }

    const titleMatch = body.match(FEATURE_TITLE_SPLIT_RE);
    const parsedOrder = titleMatch?.[1] ? Number(titleMatch[1]) : features.length + 1;
    const rawTitle = titleMatch?.[2] ?? body;
    const title = cleanFeatureTitle(rawTitle) || `Feature ${features.length + 1}`;
    const description = (titleMatch?.[3] ?? "").trim();

    features.push({
      order: Number.isFinite(parsedOrder) && parsedOrder > 0 ? parsedOrder : features.length + 1,
      title,
      description,
      completed: mark.toLowerCase() === "x",
    });
  }

  return features;
}

function pickPreferredPendingFeature(
  pending: readonly FeatureSlice[],
  userMessage?: string,
): FeatureSlice | null {
  if (pending.length === 0) return null;
  const text = (userMessage ?? "").trim().toLowerCase();
  if (!text) return pending[0] ?? null;

  const featureNumMatch = text.match(/\bfeature\s+(\d+)\b/i);
  if (featureNumMatch?.[1]) {
    const requestedOrder = Number(featureNumMatch[1]);
    const exactOrder = pending.find((f) => f.order === requestedOrder);
    if (exactOrder) return exactOrder;
  }

  const isGenericContinue =
    /^(?:please\s+)?(?:continue|next|proceed|resume|go ahead|keep going|build next|next feature)[!.\s]*$/i.test(
      text,
    );
  if (isGenericContinue) {
    return pending[0] ?? null;
  }

  let bestFeature: FeatureSlice | null = null;
  let bestScore = 0;
  for (const f of pending) {
    const tokens = f.title
      .toLowerCase()
      .split(/[^a-z0-9/]+/)
      .filter((t) => t.length >= 3);
    if (tokens.length === 0) continue;
    let hits = 0;
    for (const tok of tokens) {
      if (text.includes(tok)) hits += 1;
    }
    const score = hits / tokens.length;
    if (hits >= 1 && score > bestScore && score >= 0.5) {
      bestScore = score;
      bestFeature = f;
    }
  }

  return bestFeature ?? pending[0] ?? null;
}

/**
 * Computes completed, active, and remaining feature slices from `implementationPlan.content`.
 */
export function getActiveFeatureProgress(
  planContent: string,
  userMessage?: string,
): FeatureRoadmapProgress {
  const features = parseFeatureRoadmap(planContent);
  const completedFeatures = features.filter((f) => f.completed);
  const pendingFeatures = features.filter((f) => !f.completed);
  const activeFeature = pickPreferredPendingFeature(pendingFeatures, userMessage);
  const remainingFeatures = activeFeature
    ? pendingFeatures.filter(
        (f) => !(f.order === activeFeature.order && f.title === activeFeature.title),
      )
    : [];

  return {
    features,
    activeFeature,
    pendingFeatures,
    remainingFeatures,
    completedFeatures,
  };
}

/**
 * Marks a single feature slice completed (`[ ]` -> `[x]`) inside `planContent`.
 */
export function markFeatureCompletedInPlan(
  planContent: string,
  feature: Pick<FeatureSlice, "order" | "title">,
): string {
  const lines = planContent.split(/\r?\n/);
  let inRoadmapSection = false;
  let updated = false;
  let fallbackChecklistIdx = 0;

  const nextLines = lines.map((line) => {
    if (/^#{2,6}\s+/.test(line)) {
      inRoadmapSection = ROADMAP_HEADING_RE.test(line.trim());
      return line;
    }
    if (updated) return line;

    const checkMatch = line.match(FEATURE_CHECKLIST_LINE_RE);
    if (!checkMatch) return line;

    const prefix = checkMatch[1] ?? "- [ ] ";
    const mark = checkMatch[2] ?? " ";
    const body = (checkMatch[3] ?? "").trim();
    const isExplicitFeatureLine = /^\*{0,2}Feature\s+\d+\s*:/i.test(body);
    if (!inRoadmapSection && !isExplicitFeatureLine) {
      return line;
    }

    fallbackChecklistIdx += 1;
    if (mark.toLowerCase() === "x") {
      return line;
    }

    const titleMatch = body.match(FEATURE_TITLE_SPLIT_RE);
    const parsedOrder = titleMatch?.[1] ? Number(titleMatch[1]) : fallbackChecklistIdx;
    const parsedTitle = cleanFeatureTitle(titleMatch?.[2] ?? body);

    const orderMatches = parsedOrder === feature.order;
    const titleMatches =
      parsedTitle.toLowerCase() === feature.title.trim().toLowerCase();

    if (orderMatches || titleMatches) {
      updated = true;
      return `${prefix.replace(/\[\s\]/, "[x]")}${body}`;
    }

    return line;
  });

  return nextLines.join("\n");
}

/**
 * Formats the ordered feature roadmap checklist for display or prompt injection.
 */
export function formatFeatureRoadmapChecklist(
  features: readonly FeatureSlice[],
): string {
  return features
    .map((f) => {
      const box = f.completed ? "[x]" : "[ ]";
      const desc = f.description ? ` — ${f.description}` : "";
      return `- ${box} **Feature ${f.order}: ${f.title}**${desc}`;
    })
    .join("\n");
}

const featureExtractionSchema = z.object({
  features: z
    .array(
      z.object({
        title: z.string().min(1),
        description: z.string().min(1),
      }),
    )
    .min(1)
    .max(12),
});

function extractDesignTitle(planContent: string): string {
  const m = planContent.match(/^#{2,4}\s*Design\s*:\s*(.+)$/im);
  if (m?.[1]?.trim()) return m[1].trim();
  const firstHeading = planContent.match(/^#{2,4}\s*(.+)$/m);
  if (firstHeading?.[1]?.trim()) return firstHeading[1].trim();
  return "Implement Requested Feature";
}

/**
 * Ensures an approved design has an explicit `#### 4. Feature Implementation Roadmap`
 * checklist so execution always proceeds 1 vertical feature end-to-end at a time.
 */
export async function ensureFeatureRoadmapInPlan(params: {
  planContent: string;
  llm?: SupportedChatModel;
  config?: RunnableConfig;
}): Promise<string> {
  const { planContent, llm, config } = params;
  const trimmed = planContent.trim();
  if (!trimmed) return trimmed;

  if (parseFeatureRoadmap(trimmed).length > 0) {
    return trimmed;
  }

  let extracted: Array<{ title: string; description: string }> = [];
  if (llm && trimmed.length >= 160) {
    try {
      const prompt = new SystemMessage(
        `Break the approved system design below into an ordered list of vertical end-to-end features (1 to 10 features).
Rules:
- Each feature MUST be a self-contained end-to-end vertical slice (auth if needed -> WebApp/WebPage & actionSteps -> WebSocket/realtime if needed -> SchemaView entity + single feature Service endpoint(s)/pipelineSteps -> db_ref & wiring).
- NEVER group by horizontal layer (do NOT create a "Database Tables" feature or "All Backend Endpoints" feature).
- If the design is already a single focused feature, return exactly 1 item.
- If the design covers a multi-feature app (e.g. Slack-like app), put foundational Auth & App Shell as Feature 1 (when auth is used), followed by 1 core user capability per feature.
Return ONLY valid JSON: { "features": [{ "title": string, "description": string }] }`,
      );
      const { parsed } = await invokeStructuredOutputLLM(
        llm,
        featureExtractionSchema,
        [prompt, new HumanMessage(trimmed)],
        buildSilentConfig(config),
        { name: "extract_feature_roadmap" },
      );
      if (parsed?.features && parsed.features.length > 0) {
        extracted = parsed.features;
      }
    } catch {
      // Fall back to single feature slice
    }
  }

  if (extracted.length === 0) {
    extracted = [
      {
        title: extractDesignTitle(trimmed),
        description:
          "Implement this feature end-to-end (Auth if needed -> WebApp/WebPage & actionSteps -> Realtime/Integrations if needed -> Entity/Service endpoint & pipelineSteps -> db_ref & wiring).",
      },
    ];
  }

  const slices: FeatureSlice[] = extracted.map((item, idx) => ({
    order: idx + 1,
    title: cleanFeatureTitle(item.title) || `Feature ${idx + 1}`,
    description: item.description.trim(),
    completed: false,
  }));

  const cleanedPlan = trimmed
    .replace(/\n*Reply\s+\*{0,2}approve\*{0,2}\s+to\s+implement[\s\S]*$/i, "")
    .trim();

  return `${cleanedPlan}\n\n#### 4. Feature Implementation Roadmap\n${formatFeatureRoadmapChecklist(slices)}`;
}
