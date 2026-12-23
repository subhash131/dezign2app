import {
  resolveNodeEffectiveLayout,
  type StudioBreakpoint,
  type StudioFrameDisplay,
  type StudioFrameNode,
  type StudioNode,
} from "@workspace/canvas";
import {
  formatMentionSegment,
  parseActiveMentionQuery,
  type ActiveMentionQuery,
} from "../../../../_components/ai-panel/nodeMentionUtils";

export interface StudioMentionItem {
  nodeId: string;
  slug: string;
  label: string;
  kind: "frame" | "component" | "children-slot";
  typeLabel: string;
  depth: number;
  pathLabel: string;
  display?: StudioFrameDisplay;
}

export interface StudioMentionRefPayload {
  nodeId: string;
  name: string;
  kind: "frame" | "component" | "children-slot";
  typeLabel?: string;
  pathLabel?: string;
}

export { parseActiveMentionQuery, type ActiveMentionQuery };

function resolveNodeTypeLabel(
  node: StudioNode,
  display?: StudioFrameDisplay,
): string {
  if (node.nodeType === "frame") {
    switch (display) {
      case "stack-h":
        return "Stack H";
      case "grid":
        return "Grid";
      case "free":
        return "Free";
      case "stack-v":
      default:
        return "Stack V";
    }
  }
  if (node.nodeType === "children-slot") {
    return "{children}";
  }
  return node.componentType;
}

function normalizeForSearch(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function scoreStudioMention(query: string, item: StudioMentionItem): number {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return 1;
  const compact = normalizeForSearch(trimmed);

  const labelLower = item.label.toLowerCase();
  const slugLower = item.slug.toLowerCase();
  const typeLower = item.typeLabel.toLowerCase();
  const pathLower = item.pathLabel.toLowerCase();
  const idLower = item.nodeId.toLowerCase();

  if (slugLower === trimmed || labelLower === trimmed) return 100;
  if (slugLower.startsWith(trimmed) || labelLower.startsWith(trimmed)) return 80;
  if (labelLower.includes(trimmed) || slugLower.includes(trimmed)) return 60;
  if (typeLower.includes(trimmed)) return 45;
  if (pathLower.includes(trimmed) || idLower.includes(trimmed)) return 30;
  if (
    compact &&
    (normalizeForSearch(labelLower).includes(compact) ||
      normalizeForSearch(slugLower).includes(compact) ||
      normalizeForSearch(typeLower).includes(compact) ||
      normalizeForSearch(pathLower).includes(compact))
  ) {
    return 25;
  }
  return 0;
}

/**
 * Flattens a Studio v2 node tree (including composite component slots) into
 * mentionable items with unique `@slug` handles and effective display labels.
 */
export function flattenStudioMentionItems(
  root: StudioFrameNode,
  viewport: StudioBreakpoint = "desktop",
): StudioMentionItem[] {
  const items: StudioMentionItem[] = [];
  const usedSlugs = new Map<string, number>();

  const allocateSlug = (baseLabel: string, fallback: string): string => {
    const rawSlug = formatMentionSegment(baseLabel || fallback) || "node";
    const count = usedSlugs.get(rawSlug) ?? 0;
    usedSlugs.set(rawSlug, count + 1);
    return count === 0 ? rawSlug : `${rawSlug}-${count + 1}`;
  };

  const visit = (node: StudioNode, depth: number, ancestorLabels: string[]) => {
    const effective = resolveNodeEffectiveLayout(node, viewport);
    const display =
      node.nodeType === "frame" ? effective.frameLayout?.display : undefined;
    const typeLabel = resolveNodeTypeLabel(node, display);
    const label = (node.label || node.name || typeLabel).trim();
    const pathParts = [...ancestorLabels, label];
    const slug = allocateSlug(label, typeLabel);

    items.push({
      nodeId: node.id,
      slug,
      label,
      kind: node.nodeType,
      typeLabel,
      depth,
      pathLabel: pathParts.join(" / "),
      ...(display ? { display } : {}),
    });

    if (node.nodeType === "frame") {
      for (const child of node.children) {
        visit(child, depth + 1, pathParts);
      }
    } else if (node.nodeType === "component" && node.slots) {
      for (const slotFrame of Object.values(node.slots)) {
        visit(slotFrame, depth + 1, pathParts);
      }
    }
  };

  visit(root, 0, []);
  return items;
}

/**
 * Filters and ranks Studio mention items for the active `@query` token.
 */
export function filterStudioMentionItems(
  items: StudioMentionItem[],
  query: string,
): StudioMentionItem[] {
  if (!query.trim()) return items;
  return items
    .map((item, originalIndex) => ({
      item,
      score: scoreStudioMention(query, item),
      originalIndex,
    }))
    .filter((entry) => entry.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.item.depth - b.item.depth ||
        a.originalIndex - b.originalIndex,
    )
    .map((entry) => entry.item);
}

/**
 * Replaces the active `@...` token in the textarea with `@<slug> `.
 */
export function applyStudioMentionSelection({
  text,
  parsed,
  item,
}: {
  text: string;
  parsed: ActiveMentionQuery;
  item: StudioMentionItem;
}): { nextText: string; nextCursorIndex: number } {
  const replacement = `@${item.slug} `;
  const before = text.slice(0, parsed.startIndex);
  const after = text.slice(parsed.endIndex);
  const trimmedAfter = after.startsWith(" ") ? after.slice(1) : after;
  return {
    nextText: `${before}${replacement}${trimmedAfter}`,
    nextCursorIndex: before.length + replacement.length,
  };
}

/**
 * Resolves all unique `@<slug>` component mentions present in a prompt text
 * into structured payload references with exact Studio node IDs.
 */
export function resolveStudioMentionsInText(
  text: string,
  items: StudioMentionItem[],
): StudioMentionRefPayload[] {
  if (!text || items.length === 0) return [];

  const bySlug = new Map<string, StudioMentionItem>();
  for (const item of items) {
    bySlug.set(item.slug.toLowerCase(), item);
  }

  const seenIds = new Set<string>();
  const resolved: StudioMentionRefPayload[] = [];
  const tokenRe = /(^|[\s(\[{,"'`])(@[^\s)\]}",']+)/g;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(text)) !== null) {
    const raw = match[2] ?? "";
    const cleanSlug = raw.slice(1).replace(/[.,!?;:]+$/, "").toLowerCase();
    if (!cleanSlug) continue;
    const found = bySlug.get(cleanSlug);
    if (!found || seenIds.has(found.nodeId)) continue;
    seenIds.add(found.nodeId);
    resolved.push({
      nodeId: found.nodeId,
      name: found.label,
      kind: found.kind,
      typeLabel: found.typeLabel,
      pathLabel: found.pathLabel,
    });
  }

  return resolved;
}
