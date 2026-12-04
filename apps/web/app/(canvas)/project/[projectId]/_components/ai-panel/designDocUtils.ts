import {
  BETTER_AUTH_TABLE_DEFINITIONS,
  getBetterAuthTableDefinition,
  isCanonicalBetterAuthEntityName,
  PAYMENTS_CREDIT_ACCOUNT_TABLE_DEFINITION,
  PAYMENTS_CREDIT_LEDGER_TABLE_DEFINITION,
  PAYMENTS_LICENSE_TABLE_DEFINITION,
  PAYMENTS_ORDER_TABLE_DEFINITION,
  PAYMENTS_SUBSCRIPTION_TABLE_DEFINITION,
  PAYMENTS_WEBHOOK_EVENT_TABLE_DEFINITION,
} from "@workspace/canvas";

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

export interface SchemaIndexSpec {
  name: string;
  columns: string;
  isUnique: boolean;
}

export interface SchemaColumnSpec {
  name: string;
  type?: string;
  isPrimaryKey?: boolean;
  isForeignKey?: boolean;
  isUnique?: boolean;
  references?: string;
}

export interface SchemaTableSpec {
  name: string;
  category?: string;
  description?: string;
  columns: SchemaColumnSpec[];
  columnsSource: "explicit" | "canonical" | "none";
  columnsSummary?: string;
  indexes: SchemaIndexSpec[];
  isCanonicalAuthOrBilling: boolean;
}

export interface SchemaStoreGroup {
  id: string;
  title: string;
  kind: "relational" | "redis" | "other";
  tables: SchemaTableSpec[];
  notes: string[];
}

const CANONICAL_TABLE_DEFINITIONS = [
  ...BETTER_AUTH_TABLE_DEFINITIONS,
  PAYMENTS_SUBSCRIPTION_TABLE_DEFINITION,
  PAYMENTS_WEBHOOK_EVENT_TABLE_DEFINITION,
  PAYMENTS_ORDER_TABLE_DEFINITION,
  PAYMENTS_LICENSE_TABLE_DEFINITION,
  PAYMENTS_CREDIT_ACCOUNT_TABLE_DEFINITION,
  PAYMENTS_CREDIT_LEDGER_TABLE_DEFINITION,
];

const CANONICAL_TABLE_LOOKUP = new Map<
  string,
  {
    category: string;
    description: string;
    columns: SchemaColumnSpec[];
  }
>(
  CANONICAL_TABLE_DEFINITIONS.map((def) => [
    def.name.trim().toLowerCase(),
    {
      category: def.category,
      description: def.description,
      columns: def.defaultColumns.map((c) => ({
        name: c.name,
        type: c.type,
        isPrimaryKey: Boolean(c.isPrimaryKey),
        isForeignKey: Boolean(c.isForeignKey || c.references),
        isUnique: Boolean(c.isUnique),
        references: c.references
          ? `${c.references.table}.${c.references.column}`
          : undefined,
      })),
    },
  ]),
);

function isCanonicalTableName(name: string): boolean {
  return CANONICAL_TABLE_LOOKUP.has(name.trim().toLowerCase());
}

function splitCommaTopLevel(raw: string): string[] {
  const chunks: string[] = [];
  let current = "";
  let depth = 0;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (ch === "(") {
      depth += 1;
      current += ch;
    } else if (ch === ")") {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if (ch === "," && depth === 0) {
      if (current.trim()) chunks.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

function parseColumnsSummary(summary: string): SchemaColumnSpec[] {
  return splitCommaTopLevel(summary)
    .map((rawToken): SchemaColumnSpec | null => {
      const cleaned = rawToken.replace(/`/g, "").trim();
      if (!cleaned) return null;

      let work = cleaned;
      let isPrimaryKey = false;
      let isForeignKey = false;
      let isUnique = false;
      let references: string | undefined;

      // Extract FK->table.col or FK -> table.col
      const fkRefMatch = work.match(
        /\bFK\s*(?:->|→)\s*([a-zA-Z_][a-zA-Z0-9_.]*)/i,
      );
      if (fkRefMatch) {
        isForeignKey = true;
        references = fkRefMatch[1];
        work = work.replace(fkRefMatch[0], " ");
      }

      if (/\bPK\b/i.test(work)) {
        isPrimaryKey = true;
        work = work.replace(/\bPK\b/gi, " ");
      }
      if (/\bFK\b/i.test(work)) {
        isForeignKey = true;
        work = work.replace(/\bFK\b/gi, " ");
      }
      if (/\b(?:UQ|UNIQUE)\b/i.test(work)) {
        isUnique = true;
        work = work.replace(/\b(?:UQ|UNIQUE)\b/gi, " ");
      }
      work = work.replace(/\bNOT\s+NULL\b/gi, " ");

      // Clean empty parens left after extracting flags e.g. "id ()"
      work = work
        .replace(/\(\s*,*\s*\)/g, " ")
        .replace(/\s+/g, " ")
        .trim();

      // Match "colName: type" or "colName (type)" or "colName type" or "colName"
      const colonMatch = work.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*:\s*(.+)$/);
      if (colonMatch) {
        return {
          name: colonMatch[1]!,
          type: colonMatch[2]!.replace(/[()]/g, "").trim() || undefined,
          isPrimaryKey,
          isForeignKey,
          isUnique,
          references,
        };
      }

      const parenTypeMatch = work.match(
        /^([a-zA-Z_][a-zA-Z0-9_]*)\s*\(([^)]+)\)$/,
      );
      if (parenTypeMatch) {
        return {
          name: parenTypeMatch[1]!,
          type: parenTypeMatch[2]!.trim() || undefined,
          isPrimaryKey,
          isForeignKey,
          isUnique,
          references,
        };
      }

      const spaceParts = work.replace(/[()]/g, "").trim().split(/\s+/);
      const colName = spaceParts[0];
      if (!colName) return null;
      const colType =
        spaceParts.length > 1 ? spaceParts.slice(1).join(" ") : undefined;

      return {
        name: colName,
        type: colType,
        isPrimaryKey,
        isForeignKey,
        isUnique,
        references,
      };
    })
    .filter((item): item is SchemaColumnSpec => item !== null);
}

function buildSchemaTableSpec(params: {
  name: string;
  category?: string;
  columnsSummary?: string;
  indexes: SchemaIndexSpec[];
}): SchemaTableSpec {
  const { name, category, columnsSummary, indexes } = params;
  const canonical = CANONICAL_TABLE_LOOKUP.get(name.trim().toLowerCase());
  const parsedExplicitCols = columnsSummary
    ? parseColumnsSummary(columnsSummary)
    : [];

  if (parsedExplicitCols.length > 0) {
    return {
      name,
      category: category ?? canonical?.category,
      description: canonical?.description,
      columns: parsedExplicitCols,
      columnsSource: "explicit",
      columnsSummary,
      indexes,
      isCanonicalAuthOrBilling: Boolean(canonical),
    };
  }

  if (canonical) {
    return {
      name,
      category: category ?? canonical.category,
      description: canonical.description,
      columns: canonical.columns,
      columnsSource: "canonical",
      columnsSummary,
      indexes,
      isCanonicalAuthOrBilling: true,
    };
  }

  return {
    name,
    category,
    columns: [],
    columnsSource: "none",
    columnsSummary,
    indexes,
    isCanonicalAuthOrBilling: false,
  };
}

function inferStoreKind(title: string): "relational" | "redis" | "other" {
  const lower = title.toLowerCase();
  if (/redis|upstash|cache|pub\/sub/.test(lower)) return "redis";
  if (
    /postgres|postgresql|mysql|sqlite|mariadb|relational|sql|auth|billing|app tables|domain tables/.test(
      lower,
    )
  ) {
    return "relational";
  }
  return "other";
}

function splitIndexesList(raw: string): SchemaIndexSpec[] {
  const chunks: string[] = [];
  let current = "";
  let depth = 0;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (ch === "(") {
      depth += 1;
      current += ch;
    } else if (ch === ")") {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if (ch === "," && depth === 0) {
      if (current.trim()) chunks.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) chunks.push(current.trim());

  return chunks
    .map((chunk): SchemaIndexSpec | null => {
      const cleaned = chunk.replace(/^`|`$/g, "").trim();
      if (!cleaned) return null;
      const parenMatch = cleaned.match(/^([^(]+?)\s*\(([^)]+)\)\s*$/);
      if (!parenMatch) {
        return {
          name: cleaned,
          columns: "",
          isUnique: /\bunique\b/i.test(cleaned),
        };
      }
      const idxName = parenMatch[1]!.trim();
      const insideParts = parenMatch[2]!
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      let isUnique = false;
      const colParts: string[] = [];
      for (const part of insideParts) {
        if (/^unique$/i.test(part)) {
          isUnique = true;
        } else {
          colParts.push(part);
        }
      }
      return {
        name: idxName,
        columns: colParts.join(", "),
        isUnique,
      };
    })
    .filter((item): item is SchemaIndexSpec => item !== null);
}

function parseSchemaTableLine(
  line: string,
  allowSimpleTableWithoutIndexes: boolean,
): SchemaTableSpec | null {
  const withoutBullet = line
    .trim()
    .replace(/^[-*]\s+/, "")
    .replace(/^\*\*(`?[a-zA-Z_][a-zA-Z0-9_-]*`?)\*\*/, "$1")
    .trim();
  if (!withoutBullet) return null;

  const hasPipeIndexes = /\s*\|\s*Index(?:es)?:\s*/i.test(withoutBullet);
  if (hasPipeIndexes) {
    const [leftRaw = "", rightRaw = ""] = withoutBullet.split(
      /\s*\|\s*Index(?:es)?:\s*/i,
    );
    const leftTrimmed = leftRaw.trim();
    const tableMatch = leftTrimmed.match(
      /^`?([a-zA-Z_][a-zA-Z0-9_-]*)`?(?:\s*\[([^\]]+)\])?(?:\s*\((.+)\)|\s*:\s*(.+))?$/,
    );
    if (!tableMatch) return null;
    const name = tableMatch[1]!.trim();
    if (/^engine$/i.test(name)) return null;
    const category = tableMatch[2]?.trim();
    const columnsSummary = (tableMatch[3] ?? tableMatch[4])?.trim() || undefined;
    const indexes = rightRaw ? splitIndexesList(rightRaw) : [];

    return buildSchemaTableSpec({
      name,
      category,
      columnsSummary,
      indexes,
    });
  }

  if (!allowSimpleTableWithoutIndexes) return null;

  const backtickTableMatch = withoutBullet.match(
    /^`([a-zA-Z_][a-zA-Z0-9_-]*)`(?:\s*\[([^\]]+)\])?(?:\s*\((.+)\)|\s*:\s*(.+))?$/,
  );
  if (backtickTableMatch) {
    const name = backtickTableMatch[1]!.trim();
    if (/^engine$/i.test(name)) return null;
    const category = backtickTableMatch[2]?.trim();
    const columnsSummary =
      (backtickTableMatch[3] ?? backtickTableMatch[4])?.trim() || undefined;
    return buildSchemaTableSpec({
      name,
      category,
      columnsSummary,
      indexes: [],
    });
  }

  const typedPlainTableMatch = withoutBullet.match(
    /^([a-zA-Z_][a-zA-Z0-9_-]*)\s+\(([^)]*\b(?:PK|FK|UQ|UUID|TEXT|INT|SERIAL|BOOLEAN|TIMESTAMP|JSONB|VARCHAR)\b[^)]*)\)$/,
  );
  if (typedPlainTableMatch) {
    const name = typedPlainTableMatch[1]!.trim();
    if (/^engine$/i.test(name)) return null;
    return buildSchemaTableSpec({
      name,
      columnsSummary: typedPlainTableMatch[2]!.trim(),
      indexes: [],
    });
  }

  return null;
}

/**
 * Parses a SchemaView markdown body into store groups (PostgreSQL, Redis, etc.)
 * with structured table + index records so UI cards render cleanly instead of flat text.
 */
export function parseSchemaSection(body: string): SchemaStoreGroup[] {
  const rawLines = body.split("\n");
  // Rejoin soft-wrapped index continuation lines (e.g. lines ending with "," followed by "idx_...")
  const lines: string[] = [];
  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    const prev = lines.length > 0 ? lines[lines.length - 1]! : "";
    const looksLikeIndexContinuation =
      trimmed.length > 0 &&
      !/^([-*]|\d+\.|#{1,4})\s/.test(trimmed) &&
      !trimmed.includes("|") &&
      (/(?:^|\s)(?:u?idx_[a-zA-Z0-9_]+)\s*\(/.test(trimmed) &&
        (/,\s*$/.test(prev.trim()) || /\|\s*Index(?:es)?:/i.test(prev)));

    if (looksLikeIndexContinuation && lines.length > 0) {
      lines[lines.length - 1] = `${prev.trimEnd()} ${trimmed}`;
    } else {
      lines.push(rawLine);
    }
  }

  const groups: SchemaStoreGroup[] = [];
  let activeGroup: SchemaStoreGroup | null = null;

  const ensureGroup = (title: string): SchemaStoreGroup => {
    const cleanTitle = title.trim() || "Database Schema";
    const group: SchemaStoreGroup = {
      id: `schema-grp-${groups.length}-${cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "store"}`,
      title: cleanTitle,
      kind: inferStoreKind(cleanTitle),
      tables: [],
      notes: [],
    };
    groups.push(group);
    activeGroup = group;
    return group;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // 1. Markdown heading (### PostgreSQL — App Tables)
    const headingMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      ensureGroup(headingMatch[1]!);
      continue;
    }

    // 2. Engine: PostgreSQL / **Engine**: PostgreSQL
    const engineMatch = trimmed.match(
      /^(?:[-*]\s+)?(?:\*\*Engine\*\*|Engine)\s*:\s*(.+)$/i,
    );
    if (engineMatch) {
      ensureGroup(engineMatch[1]!.replace(/\*\*/g, "").trim());
      continue;
    }

    // 3. Standalone bold store heading: - **PostgreSQL** or **Redis**
    const storeHeaderOnlyMatch = trimmed.match(
      /^(?:[-*]\s+)?\*\*([^*]+?)\*\*:?\s*$/,
    );
    if (storeHeaderOnlyMatch) {
      const candidate = storeHeaderOnlyMatch[1]!.trim();
      if (
        /postgres|postgresql|mysql|sqlite|mongo|redis|upstash|storage|table|schema|cache|billing|auth/i.test(
          candidate,
        )
      ) {
        ensureGroup(candidate);
        continue;
      }
    }

    // 4. Inline store + note: - **Redis**: session cache & pub/sub
    const inlineStoreMatch = trimmed.match(
      /^(?:[-*]\s+)?\*\*(Redis|Upstash[^*]*|PostgreSQL|Postgres|MySQL|SQLite|MongoDB)\*\*\s*:\s*(.+)$/i,
    );
    if (inlineStoreMatch) {
      const grp = ensureGroup(inlineStoreMatch[1]!.trim());
      const rest = inlineStoreMatch[2]!.trim();
      if (rest) grp.notes.push(`- ${rest}`);
      continue;
    }

    const currentGroup = activeGroup ?? ensureGroup("Database Schema");
    const allowSimple = currentGroup.kind === "relational" || currentGroup.tables.length > 0;
    const parsedTable = parseSchemaTableLine(rawLine, allowSimple);
    if (parsedTable) {
      currentGroup.tables.push(parsedTable);
    } else {
      currentGroup.notes.push(rawLine);
    }
  }

  return groups.filter((g) => g.tables.length > 0 || g.notes.length > 0);
}

function getLockedAuthTableKey(line: string): string | null {
  const parsed = parseSchemaTableLine(line, true);
  if (!parsed) return null;
  const def = getBetterAuthTableDefinition(parsed.name);
  return def ? def.name.toLowerCase() : null;
}

export interface SplitSchemaBodyResult {
  editableBody: string;
  lockedAuthBody: string;
  lockedAuthLines: string[];
  hadDedicatedAuthHeading: boolean;
}

/**
 * Splits a SchemaView section body into user-editable lines (App Tables, Billing, Redis)
 * and fixed BetterAuth lines so the Auth node schema cannot be edited in the UI.
 */
export function splitSchemaBodyForEditing(body: string): SplitSchemaBodyResult {
  const rawLines = body.split("\n");
  const editableLines: string[] = [];
  const lockedAuthLines: string[] = [];
  let hadDedicatedAuthHeading = false;

  // Group lines by subheading so we can tell if an Auth heading only has locked lines
  interface SubBlock {
    headingLine?: string;
    isAuthHeading: boolean;
    lines: string[];
  }
  const blocks: SubBlock[] = [];
  let current: SubBlock = { isAuthHeading: false, lines: [] };

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    const isSubheading =
      /^#{1,4}\s+/.test(trimmed) || /^\*\*[^*]+?\*\*:?\s*$/.test(trimmed);
    if (isSubheading) {
      if (current.headingLine !== undefined || current.lines.length > 0) {
        blocks.push(current);
      }
      current = {
        headingLine: rawLine,
        isAuthHeading: /auth|betterauth/i.test(trimmed),
        lines: [],
      };
    } else {
      current.lines.push(rawLine);
    }
  }
  if (current.headingLine !== undefined || current.lines.length > 0) {
    blocks.push(current);
  }

  const lockedPreviewChunks: string[] = [];

  for (const block of blocks) {
    const blockLocked: string[] = [];
    const blockEditable: string[] = [];
    for (const line of block.lines) {
      if (getLockedAuthTableKey(line)) {
        blockLocked.push(line);
        lockedAuthLines.push(line);
      } else {
        blockEditable.push(line);
      }
    }

    const hasNonEmptyEditable = blockEditable.some((l) => l.trim().length > 0);
    if (blockLocked.length > 0) {
      if (block.headingLine && !hasNonEmptyEditable && block.isAuthHeading) {
        hadDedicatedAuthHeading = true;
        lockedPreviewChunks.push(block.headingLine, ...blockLocked, "");
      } else {
        if (block.headingLine) {
          editableLines.push(block.headingLine);
        }
        editableLines.push(...blockEditable);
        if (block.headingLine && block.isAuthHeading) {
          lockedPreviewChunks.push(block.headingLine, ...blockLocked, "");
        } else {
          lockedPreviewChunks.push(...blockLocked);
        }
      }
    } else {
      if (block.headingLine) editableLines.push(block.headingLine);
      editableLines.push(...blockEditable);
    }
  }

  return {
    editableBody: editableLines.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
    lockedAuthBody: lockedPreviewChunks.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
    lockedAuthLines,
    hadDedicatedAuthHeading,
  };
}

/**
 * Recombines user-edited SchemaView body with the locked BetterAuth table lines,
 * preserving placement inside any Auth & Billing subsection or before Redis.
 */
export function mergeSchemaBodyAfterEditing(
  editableBody: string,
  splitResult: SplitSchemaBodyResult,
): string {
  const { lockedAuthLines, lockedAuthBody, hadDedicatedAuthHeading } = splitResult;
  if (lockedAuthLines.length === 0) {
    return editableBody.trim();
  }

  const cleanEditable = editableBody.trim();
  if (!cleanEditable) {
    return lockedAuthBody;
  }

  const lines = cleanEditable.split("\n");

  if (!hadDedicatedAuthHeading) {
    const authHeadingIdx = lines.findIndex((l) => {
      const t = l.trim();
      return (
        (/^#{1,4}\s+/.test(t) || /^\*\*[^*]+?\*\*:?\s*$/.test(t)) &&
        /auth|betterauth/i.test(t)
      );
    });
    if (authHeadingIdx >= 0) {
      const before = lines.slice(0, authHeadingIdx + 1);
      const after = lines.slice(authHeadingIdx + 1);
      return [...before, ...lockedAuthLines, ...after]
        .join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
    }
  }

  const redisHeadingIdx = lines.findIndex((l) => {
    const t = l.trim();
    return (
      (/^#{1,4}\s+/.test(t) || /^\*\*[^*]+?\*\*:?\s*$/.test(t)) &&
      /redis|upstash|cache/i.test(t)
    );
  });

  if (redisHeadingIdx >= 0) {
    const before = lines.slice(0, redisHeadingIdx);
    const after = lines.slice(redisHeadingIdx);
    return [...before, "", lockedAuthBody, "", ...after]
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  return `${cleanEditable}\n\n${lockedAuthBody}`.trim();
}

export function schemaSectionHasLockedAuthTables(body: string): boolean {
  return body.split("\n").some((line) => Boolean(getLockedAuthTableKey(line)));
}

/**
 * Ensures canonical BetterAuth table lines from `baselineMarkdown` cannot be altered
 * or removed when a user edits raw markdown or saves the Design Spec.
 */
export function enforceCanonicalAuthSchemaInMarkdown(
  nextMarkdown: string,
  baselineMarkdown: string,
): { markdown: string; restoredTables: string[] } {
  const baselineParsed = parseDesignDoc(baselineMarkdown);
  const baselineSchemaSec = baselineParsed.sections.find((s) => s.category === "schema");
  if (!baselineSchemaSec) {
    return { markdown: nextMarkdown, restoredTables: [] };
  }

  const baselineAuthLines = new Map<string, { displayName: string; line: string }>();
  for (const line of baselineSchemaSec.body.split("\n")) {
    const parsed = parseSchemaTableLine(line, true);
    if (!parsed) continue;
    const def = getBetterAuthTableDefinition(parsed.name);
    if (def && !baselineAuthLines.has(def.name.toLowerCase())) {
      baselineAuthLines.set(def.name.toLowerCase(), {
        displayName: def.name,
        line,
      });
    }
  }

  if (baselineAuthLines.size === 0) {
    return { markdown: nextMarkdown, restoredTables: [] };
  }

  const nextParsed = parseDesignDoc(nextMarkdown);
  const nextSchemaIdx = nextParsed.sections.findIndex((s) => s.category === "schema");
  const restoredSet = new Set<string>();

  if (nextSchemaIdx < 0) {
    // User deleted the entire SchemaView section; restore the baseline SchemaView section
    const restoredSec = { ...baselineSchemaSec };
    const nextSections = [...nextParsed.sections];
    const insertIdx = Math.min(1, nextSections.length);
    nextSections.splice(insertIdx, 0, restoredSec);
    for (const entry of baselineAuthLines.values()) {
      restoredSet.add(entry.displayName);
    }
    return {
      markdown: serializeDesignDoc({ ...nextParsed, sections: nextSections }),
      restoredTables: Array.from(restoredSet),
    };
  }

  const nextSchemaSec = nextParsed.sections[nextSchemaIdx]!;
  const seenKeys = new Set<string>();
  const updatedBodyLines = nextSchemaSec.body.split("\n").map((line) => {
    const key = getLockedAuthTableKey(line);
    if (!key) return line;
    const baseline = baselineAuthLines.get(key);
    if (!baseline) return line;
    seenKeys.add(key);
    if (line.trim() !== baseline.line.trim()) {
      restoredSet.add(baseline.displayName);
      return baseline.line;
    }
    return line;
  });

  const missingEntries: Array<{ displayName: string; line: string }> = [];
  for (const [key, entry] of baselineAuthLines.entries()) {
    if (!seenKeys.has(key)) {
      missingEntries.push(entry);
      restoredSet.add(entry.displayName);
    }
  }

  if (restoredSet.size === 0) {
    return { markdown: nextMarkdown, restoredTables: [] };
  }

  let nextBody = updatedBodyLines.join("\n");
  if (missingEntries.length > 0) {
    const missingLines = missingEntries.map((e) => e.line);
    const lines = nextBody.split("\n");
    const authHeadingIdx = lines.findIndex((l) => {
      const t = l.trim();
      return (
        (/^#{1,4}\s+/.test(t) || /^\*\*[^*]+?\*\*:?\s*$/.test(t)) &&
        /auth|betterauth/i.test(t)
      );
    });
    if (authHeadingIdx >= 0) {
      const before = lines.slice(0, authHeadingIdx + 1);
      const after = lines.slice(authHeadingIdx + 1);
      nextBody = [...before, ...missingLines, ...after].join("\n");
    } else {
      const redisHeadingIdx = lines.findIndex((l) => {
        const t = l.trim();
        return (
          (/^#{1,4}\s+/.test(t) || /^\*\*[^*]+?\*\*:?\s*$/.test(t)) &&
          /redis|upstash|cache/i.test(t)
        );
      });
      const block = ["### PostgreSQL — Auth & Billing Tables", ...missingLines];
      if (redisHeadingIdx >= 0) {
        nextBody = [
          ...lines.slice(0, redisHeadingIdx),
          "",
          ...block,
          "",
          ...lines.slice(redisHeadingIdx),
        ].join("\n");
      } else {
        nextBody = `${nextBody.trim()}\n\n${block.join("\n")}`;
      }
    }
  }

  const nextSections = nextParsed.sections.map((sec, idx) =>
    idx === nextSchemaIdx
      ? {
          ...sec,
          body: nextBody.replace(/\n{3,}/g, "\n\n").trim(),
        }
      : sec,
  );

  return {
    markdown: serializeDesignDoc({ ...nextParsed, sections: nextSections }),
    restoredTables: Array.from(restoredSet),
  };
}

export { isCanonicalBetterAuthEntityName };
