export type DesignDocCategory =
  | "architecture"
  | "schema"
  | "frontend"
  | "backend"
  | "messaging"
  | "agent"
  | "general";

export interface DesignDocSection {
  id: string;
  title: string;
  category: DesignDocCategory;
  body: string;
  itemCount: number;
}

export interface ParsedDesignDoc {
  title?: string;
  intro?: string;
  sections: DesignDocSection[];
}

export function classifyDesignSectionCategory(title: string): DesignDocCategory {
  const lower = title.toLowerCase();
  if (/(schema|database|data storage|postgres|mysql|sqlite|mongo|redis|table|entity)/.test(lower)) {
    return "schema";
  }
  if (/(cluster 1|webapp|webpage|pages|frontend|security|auth|billing|payments)/.test(lower)) {
    return "frontend";
  }
  if (/(cluster 2|cluster 3|cluster 4|service|server|api|endpoint|pipeline|transform|backend)/.test(lower)) {
    return "backend";
  }
  if (/(messag|kafka|event|broker|webhook|external)/.test(lower)) {
    return "messaging";
  }
  if (/(langgraph|studio|agent|ai workflow|llm)/.test(lower)) {
    return "agent";
  }
  if (/(architecture|overview|summary|pattern)/.test(lower)) {
    return "architecture";
  }
  return "general";
}

function countBodyItems(body: string): number {
  const lines = body
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return 0;
  const bulletLines = lines.filter((l) => /^([-*]|\d+\.)\s+/.test(l));
  return bulletLines.length > 0 ? bulletLines.length : lines.length;
}

function stripLeadingIndent(line: string, spaces = 2): string {
  let removed = 0;
  let idx = 0;
  while (idx < line.length && removed < spaces) {
    if (line[idx] === " ") {
      removed += 1;
      idx += 1;
    } else if (line[idx] === "\t") {
      removed += spaces;
      idx += 1;
    } else {
      break;
    }
  }
  return line.slice(idx);
}

/**
 * Parses a Phase architecture design document (Markdown) into structured visual sections
 * without reading or coupling to live canvas state.
 */
export function parseDesignDoc(markdown: string): ParsedDesignDoc {
  const trimmed = markdown.trim();
  if (!trimmed) {
    return { sections: [] };
  }

  const lines = trimmed.split("\n");
  const hasMarkdownHeadings =
    lines.filter((l) => /^#{1,3}\s+/.test(l.trim())).length >= 2;
  const isMajorSectionTitle = (title: string): boolean =>
    /^(architecture|overview|schema\s*view|graph\s*view|cluster\s*\d|messaging|langgraph)/i.test(
      title.trim(),
    );

  let docTitle: string | undefined;
  const introLines: string[] = [];
  const rawSections: Array<{ title: string; lines: string[]; headingLevel: number }> = [];
  let activeSection: { title: string; lines: string[]; headingLevel: number } | null = null;
  let insideTopBulletSection = false;
  let collectingSubsections = false;

  const flushActive = () => {
    if (!activeSection) return;
    rawSections.push(activeSection);
    activeSection = null;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i] ?? "";
    const trimmedLine = rawLine.trim();

    if (!trimmedLine) {
      if (activeSection) {
        activeSection.lines.push("");
      } else if (introLines.length > 0) {
        introLines.push("");
      }
      continue;
    }

    const headingMatch = trimmedLine.match(/^(#{1,3})\s+(.+)$/);
    const isIndented = rawLine.startsWith(" ") || rawLine.startsWith("\t");
    const boldHeadingMatch =
      !headingMatch && !hasMarkdownHeadings && !isIndented
        ? trimmedLine.match(/^\*\*([^*]+?)\*\*:?\s*$/)
        : null;
    const topBoldBulletMatch =
      !headingMatch && !boldHeadingMatch && !isIndented && !hasMarkdownHeadings
        ? rawLine.match(/^[-*]\s+\*\*([^*]+?)\*\*:?\s*(.*)$/)
        : null;

    if (headingMatch || boldHeadingMatch) {
      const headingLevel = headingMatch ? (headingMatch[1]?.length ?? 1) : 0;
      const headingTitle = (headingMatch?.[2] ?? boldHeadingMatch?.[1] ?? "").trim();

      const isDeeperMarkdownSubheading =
        Boolean(headingMatch) &&
        Boolean(activeSection) &&
        (activeSection?.headingLevel ?? 0) > 0 &&
        headingLevel > (activeSection?.headingLevel ?? 0) &&
        !isMajorSectionTitle(headingTitle);

      const isNestedBoldSubheading =
        Boolean(boldHeadingMatch) &&
        Boolean(activeSection) &&
        activeSection?.headingLevel === 0 &&
        !isMajorSectionTitle(headingTitle) &&
        (collectingSubsections ||
          Boolean(activeSection?.lines.every((l) => !l.trim())));

      if (activeSection && (isDeeperMarkdownSubheading || isNestedBoldSubheading)) {
        collectingSubsections = true;
        activeSection.lines.push(rawLine);
        continue;
      }

      // If the very first heading has no body before a subsequent heading, treat it as a document title banner.
      let hasImmediateBodyBeforeNextHeading = false;
      let hasFollowingHeading = false;
      for (let j = i + 1; j < lines.length; j += 1) {
        const nextTrimmed = (lines[j] ?? "").trim();
        if (!nextTrimmed) continue;
        if (
          /^#{1,3}\s+/.test(nextTrimmed) ||
          (!hasMarkdownHeadings &&
            (/^\*\*[^*]+?\*\*:?\s*$/.test(nextTrimmed) ||
              /^[-*]\s+\*\*[^*]+?\*\*:?/.test(nextTrimmed)))
        ) {
          hasFollowingHeading = true;
          break;
        }
        hasImmediateBodyBeforeNextHeading = true;
        break;
      }

      const isDocBanner =
        !docTitle &&
        !activeSection &&
        rawSections.length === 0 &&
        !isMajorSectionTitle(headingTitle) &&
        hasFollowingHeading &&
        !hasImmediateBodyBeforeNextHeading;

      if (isDocBanner) {
        docTitle = headingTitle;
        continue;
      }

      flushActive();
      insideTopBulletSection = false;
      collectingSubsections = false;
      activeSection = { title: headingTitle, lines: [], headingLevel };
      continue;
    }

    if (topBoldBulletMatch) {
      const title = (topBoldBulletMatch[1] ?? "").trim();
      const inlineTail = (topBoldBulletMatch[2] ?? "").trim();

      if (
        activeSection &&
        activeSection.headingLevel === 0 &&
        !isMajorSectionTitle(title) &&
        (collectingSubsections || activeSection.lines.every((l) => !l.trim()))
      ) {
        collectingSubsections = true;
        activeSection.lines.push(rawLine);
        continue;
      }

      flushActive();
      insideTopBulletSection = true;
      collectingSubsections = false;
      activeSection = {
        title,
        lines: inlineTail ? [`- ${inlineTail}`] : [],
        headingLevel: 0,
      };
      continue;
    }

    if (activeSection) {
      const normalizedLine =
        insideTopBulletSection && !collectingSubsections
          ? stripLeadingIndent(rawLine, 2)
          : rawLine;
      activeSection.lines.push(normalizedLine);
    } else {
      introLines.push(rawLine);
    }
  }

  flushActive();

  const sections: DesignDocSection[] = rawSections
    .map((sec, index) => {
      const body = sec.lines.join("\n").trim();
      return {
        id: `design-sec-${index}-${sec.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "section"}`,
        title: sec.title,
        category: classifyDesignSectionCategory(sec.title),
        body,
        itemCount: countBodyItems(body),
      };
    })
    .filter((sec) => sec.title.length > 0);

  const intro = introLines.join("\n").trim() || undefined;

  if (sections.length === 0 && trimmed.length > 0) {
    sections.push({
      id: "design-sec-0-overview",
      title: docTitle || "Architecture Overview",
      category: "architecture",
      body: trimmed,
      itemCount: countBodyItems(trimmed),
    });
    return { sections };
  }

  return {
    title: docTitle,
    intro,
    sections,
  };
}

export function serializeDesignDoc(doc: ParsedDesignDoc): string {
  const parts: string[] = [];
  if (doc.title?.trim()) {
    parts.push(`## ${doc.title.trim()}`);
  }
  if (doc.intro?.trim()) {
    parts.push(doc.intro.trim());
  }
  for (const sec of doc.sections) {
    const cleanTitle = sec.title.trim();
    const cleanBody = sec.body.trim();
    if (!cleanTitle && !cleanBody) continue;
    if (cleanBody) {
      parts.push(`### ${cleanTitle || "Section"}\n${cleanBody}`);
    } else {
      parts.push(`### ${cleanTitle}`);
    }
  }
  return parts.join("\n\n").trim();
}
