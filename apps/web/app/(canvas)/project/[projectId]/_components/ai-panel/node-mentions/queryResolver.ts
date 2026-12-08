import type {
  ActiveMentionQuery,
  MatchedTextMention,
  MentionBreadcrumb,
  MentionNodeItem,
  MentionPartItem,
  ResolvedMentionMenuState,
} from "./types";
import { normalizeForMatch, scoreMatch } from "./helpers";

const MENTION_BOUNDARY_BEFORE_RE = /^[\s(\[{,"'`]$/;

/**
 * Parses the `@...` mention token immediately preceding `cursorIndex`, if any.
 */
export function parseActiveMentionQuery(
  text: string,
  cursorIndex: number,
): ActiveMentionQuery | null {
  if (!text || cursorIndex <= 0) return null;
  const clampedCursor = Math.min(cursorIndex, text.length);

  let i = clampedCursor - 1;
  while (i >= 0) {
    const ch = text[i]!;
    if (/\s/.test(ch)) {
      return null;
    }
    if (ch === "@") {
      if (i > 0 && !MENTION_BOUNDARY_BEFORE_RE.test(text[i - 1]!)) {
        return null;
      }
      const rawToken = text.slice(i + 1, clampedCursor);
      return {
        startIndex: i,
        endIndex: clampedCursor,
        rawToken,
        segments: rawToken.split(":"),
      };
    }
    i -= 1;
  }

  return null;
}

function findExactNode(
  tree: MentionNodeItem[],
  segment: string,
): MentionNodeItem | undefined {
  const lower = segment.toLowerCase();
  const compact = normalizeForMatch(segment);
  return (
    tree.find((n) => n.slug.toLowerCase() === lower) ??
    tree.find((n) => n.label.toLowerCase() === lower) ??
    tree.find((n) => normalizeForMatch(n.slug) === compact)
  );
}

function findExactPart(
  parts: MentionPartItem[],
  segment: string,
): MentionPartItem | undefined {
  const lower = segment.toLowerCase();
  const compact = normalizeForMatch(segment);
  return (
    parts.find((p) => p.slug.toLowerCase() === lower) ??
    parts.find((p) => p.label.toLowerCase() === lower) ??
    parts.find((p) => normalizeForMatch(p.slug) === compact)
  );
}

/**
 * Resolves the active `@...` token against the node tree to determine whether
 * we're picking a node or drilling into a node's section/part/subsection.
 */
export function resolveMentionMenuState(
  tree: MentionNodeItem[],
  parsed: ActiveMentionQuery,
): ResolvedMentionMenuState {
  if (parsed.segments.length <= 1) {
    const query = parsed.segments[0] ?? "";
    const scored = tree
      .map((node) => ({
        node,
        score: scoreMatch(query, [
          node.slug,
          node.label,
          node.nodeType,
          node.typeLabel,
          node.detail,
        ]),
      }))
      .filter((entry) => entry.score > 0)
      .sort(
        (a, b) => b.score - a.score || a.node.label.localeCompare(b.node.label),
      )
      .map((entry) => entry.node);

    return {
      level: "node",
      filterQuery: query,
      items: scored,
      breadcrumbs: [],
      currentPath: "@",
    };
  }

  const nodeSegment = parsed.segments[0] ?? "";
  const matchedNode = findExactNode(tree, nodeSegment);
  if (!matchedNode) {
    return {
      level: "unresolved",
      filterQuery: parsed.rawToken,
      items: [],
      breadcrumbs: [],
      currentPath: `@${nodeSegment}`,
    };
  }

  const breadcrumbs: MentionBreadcrumb[] = [
    { label: matchedNode.label, slug: matchedNode.slug },
  ];
  let currentChildren = matchedNode.children;

  const intermediateSegments = parsed.segments.slice(1, -1);
  for (const seg of intermediateSegments) {
    const matchedPart = findExactPart(currentChildren, seg);
    if (
      !matchedPart ||
      !matchedPart.children ||
      matchedPart.children.length === 0
    ) {
      return {
        level: "unresolved",
        filterQuery: parsed.rawToken,
        items: [],
        breadcrumbs: [],
        currentPath: `@${breadcrumbs.map((b) => b.slug).join(":")}`,
      };
    }
    breadcrumbs.push({ label: matchedPart.label, slug: matchedPart.slug });
    currentChildren = matchedPart.children;
  }

  const filterQuery = parsed.segments[parsed.segments.length - 1] ?? "";
  const scoredParts = currentChildren
    .map((part) => ({
      part,
      score: scoreMatch(filterQuery, [
        part.slug,
        part.label,
        part.kind,
        part.detail,
      ]),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.part);

  return {
    level: "part",
    node: matchedNode,
    filterQuery,
    items: scoredParts,
    breadcrumbs,
    currentPath: `@${breadcrumbs.map((b) => b.slug).join(":")}`,
  };
}

/**
 * Replaces the active `@...` token with the selected node or part/subsection.
 * If the selected item has children, appends `:` so the picker stays open at the next level.
 * If it is a leaf, appends a space so the user can continue typing their message.
 */
export function applyMentionSelection({
  text,
  parsed,
  breadcrumbs,
  selectedSlug,
  hasChildren,
}: {
  text: string;
  parsed: ActiveMentionQuery;
  breadcrumbs: MentionBreadcrumb[];
  selectedSlug: string;
  hasChildren: boolean;
}): { nextText: string; nextCursorIndex: number } {
  const prefixSlugs = breadcrumbs.map((b) => b.slug);
  const fullToken = `@${[...prefixSlugs, selectedSlug].join(":")}`;
  const suffix = hasChildren ? ":" : " ";
  const replacement = `${fullToken}${suffix}`;

  const before = text.slice(0, parsed.startIndex);
  const after = text.slice(parsed.endIndex);
  const trimmedAfter =
    !hasChildren && after.startsWith(" ") ? after.slice(1) : after;
  const nextText = `${before}${replacement}${trimmedAfter}`;
  const nextCursorIndex = before.length + replacement.length;

  return { nextText, nextCursorIndex };
}

/**
 * Finalizes an open `@node:` or `@node:part:` path when the user chooses
 * to stop at the current level (e.g., pressing Space or clicking "Use @Node").
 */
export function finalizeMentionAtCurrentPath({
  text,
  parsed,
  currentPath,
}: {
  text: string;
  parsed: ActiveMentionQuery;
  currentPath: string;
}): { nextText: string; nextCursorIndex: number } {
  const before = text.slice(0, parsed.startIndex);
  const after = text.slice(parsed.endIndex);
  const trimmedAfter = after.startsWith(" ") ? after.slice(1) : after;
  const replacement = `${currentPath} `;
  return {
    nextText: `${before}${replacement}${trimmedAfter}`,
    nextCursorIndex: before.length + replacement.length,
  };
}

/**
 * Finds all `@node...` mentions in a message that resolve to nodes (and optional
 * subsections) in the canvas tree.
 */
export function findMentionsInText(
  text: string,
  tree: MentionNodeItem[],
): MatchedTextMention[] {
  if (!text || tree.length === 0) return [];

  const results: MatchedTextMention[] = [];
  const tokenRe = /(^|[\s(\[{,"'`])(@[^\s)\]}",']+)/g;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(text)) !== null) {
    const leading = match[1] ?? "";
    const raw = match[2] ?? "";
    const start = match.index + leading.length;
    const cleanToken = raw.slice(1).replace(/[.,!?;:]+$/, "");
    if (!cleanToken) continue;

    const segments = cleanToken.split(":");
    const node = findExactNode(tree, segments[0] ?? "");
    if (!node) continue;

    const resolvedParts: MentionPartItem[] = [];
    let currentList = node.children;
    for (const seg of segments.slice(1)) {
      if (!seg) break;
      const part = findExactPart(currentList, seg);
      if (!part) break;
      resolvedParts.push(part);
      currentList = part.children ?? [];
    }

    const cleanRawEnd = start + 1 + cleanToken.length;
    results.push({
      raw: text.slice(start, cleanRawEnd),
      start,
      end: cleanRawEnd,
      node,
      resolvedParts,
    });
  }

  return results;
}

/**
 * Formats resolved `@node:section:subsection` mentions into a compact reference block
 * appended to AI canvas context so the backend receives exact node & item IDs.
 */
export function formatMentionContextForAI(
  userMessage: string,
  tree: MentionNodeItem[],
): string {
  const mentions = findMentionsInText(userMessage, tree);
  if (mentions.length === 0) return "";

  const seen = new Set<string>();
  const lines: string[] = ["Focused Canvas Mentions (user-selected targets):"];

  for (const m of mentions) {
    if (seen.has(m.raw)) continue;
    seen.add(m.raw);

    const lastMeta = m.resolvedParts.reduce<Record<string, string>>(
      (acc, part) => ({ ...acc, ...(part.meta ?? {}) }),
      {},
    );
    const metaStr = Object.entries(lastMeta)
      .map(([k, v]) => `${k}="${v}"`)
      .join(", ");
    const pathLabel =
      m.resolvedParts.length > 0
        ? ` -> path=[${m.resolvedParts.map((p) => `${p.kind}:"${p.label}"`).join(" > ")}]`
        : "";
    lines.push(
      `- ${m.raw} => nodeId="${m.node.nodeId}", type="${m.node.nodeType}", label="${m.node.label}"${pathLabel}${metaStr ? ` (${metaStr})` : ""}`,
    );
  }

  return `${lines.join("\n")}\n`;
}
