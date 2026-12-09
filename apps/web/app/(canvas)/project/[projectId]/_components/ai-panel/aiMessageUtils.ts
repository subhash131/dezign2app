import {
  formatPageAccessClause,
  parseRequirementsModel,
  parseSecuritySpecState,
  SCALE_TIER_CHIPS,
  SCALE_WORKLOAD_CHIPS,
} from "./requirementsUtils";

export type MessageSegment =
  | { kind: "text"; content: string }
  | { kind: "tools"; items: ToolActivityItem[] };

export type ToolCategory =
  | "gateway"
  | "auth"
  | "state"
  | "service"
  | "data"
  | "messaging"
  | "agent"
  | "wire"
  | "inspect";

export type ToolExecutionStatus = "running" | "success" | "error";

export interface ToolActivityDetail {
  args?: Record<string, unknown>;
  output?: unknown;
}

export interface ToolActivityItem {
  name: string;
  summary: string;
  category: ToolCategory;
  status?: ToolExecutionStatus;
  error?: string;
  args?: Record<string, unknown>;
  output?: unknown;
}

const TOOL_LINE_REGEX = /^\*(🔧 Tool used|⏳ Tool running|❌ Tool failed): `([^`]+)`\*(.*)$/;
const TOOL_DETAIL_REGEX = /<!--\s*TOOL_DETAIL:([\s\S]*?)\s*-->/;

export function encodeToolDetailComment(detail: ToolActivityDetail | undefined): string {
  if (!detail) return "";
  const hasArgs = detail.args && typeof detail.args === "object" && Object.keys(detail.args).length > 0;
  const hasOutput = detail.output !== undefined;
  if (!hasArgs && !hasOutput) return "";
  try {
    const json = JSON.stringify({
      ...(hasArgs ? { args: detail.args } : {}),
      ...(hasOutput ? { output: detail.output } : {}),
    }).replace(/-->/g, "--\\u003E");
    return `<!-- TOOL_DETAIL:${json} -->`;
  } catch {
    return "";
  }
}

function extractToolDetailFromSuffix(rawSuffix: string): {
  cleanSuffix: string;
  detail?: ToolActivityDetail;
} {
  const match = rawSuffix.match(TOOL_DETAIL_REGEX);
  if (!match) return { cleanSuffix: rawSuffix };
  const cleanSuffix = rawSuffix.replace(TOOL_DETAIL_REGEX, "").trim();
  const rawJson = match[1]?.trim();
  if (!rawJson) return { cleanSuffix };
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { cleanSuffix };
    }
    const args =
      parsed.args && typeof parsed.args === "object" && !Array.isArray(parsed.args)
        ? (parsed.args as Record<string, unknown>)
        : undefined;
    const output = "output" in parsed ? parsed.output : undefined;
    if (!args && output === undefined) return { cleanSuffix };
    return {
      cleanSuffix,
      detail: {
        ...(args ? { args } : {}),
        ...(output !== undefined ? { output } : {}),
      },
    };
  } catch {
    return { cleanSuffix };
  }
}

function classifyToolCategory(toolName: string): ToolCategory {
  if (
    toolName === "design_web_app_and_pages" ||
    toolName === "upsert_web_app" ||
    toolName === "manage_web_app_zone" ||
    toolName === "upsert_web_page" ||
    toolName === "add_web_page_action" ||
    toolName === "remove_web_page_action" ||
    toolName === "rename_web_page_action" ||
    toolName === "upsert_web_page_section" ||
    toolName === "upsert_page_ref"
  ) {
    return "gateway";
  }
  if (
    toolName === "configure_auth" ||
    toolName === "upsert_auth_node" ||
    toolName === "upsert_payments_node" ||
    toolName === "upsert_email_node"
  ) {
    return "auth";
  }
  if (
    toolName === "upsert_state_store" ||
    toolName === "upsert_browser_storage" ||
    toolName === "upsert_custom_hook" ||
    toolName === "upsert_types_node"
  ) {
    return "state";
  }
  if (
    toolName === "upsert_service" ||
    toolName === "upsert_service_endpoint" ||
    toolName === "upsert_transformer" ||
    toolName === "upsert_external_api"
  ) {
    return "service";
  }
  if (
    toolName === "upsert_database_and_entity" ||
    toolName === "upsert_redis_instance_and_schema" ||
    toolName === "upsert_db_ref" ||
    toolName === "upsert_redis_cache_ref" ||
    toolName === "upsert_vector_db_ref" ||
    toolName === "upsert_storage_and_op_ref"
  ) {
    return "data";
  }
  if (toolName === "upsert_kafka_and_events") {
    return "messaging";
  }
  if (
    toolName === "upsert_langgraph_agent" ||
    toolName === "upsert_langgraph_studio_graph"
  ) {
    return "agent";
  }
  if (
    toolName === "connect_graph_nodes" ||
    toolName === "delete_graph_edge" ||
    toolName === "patch_node_data" ||
    toolName === "remove_graph_element"
  ) {
    return "wire";
  }
  return "inspect";
}

function cleanToolSummary(toolName: string, rawSuffix: string): string {
  const cleaned = rawSuffix
    .replace(/^[\s:—-]+/, "")
    .replace(/:\s*$/, "")
    .trim();
  if (cleaned) return cleaned;
  return toolName.replace(/_/g, " ");
}

/**
 * Splits persisted or streaming assistant message markdown into clean text prose blocks
 * and grouped tool-activity sequences so tool logs render in compact collapsible steps.
 */
export function parseAssistantMessageSegments(content: string): MessageSegment[] {
  if (!content) return [];
  const lines = content.split("\n");
  const segments: MessageSegment[] = [];
  let textBuffer: string[] = [];
  let toolBuffer: ToolActivityItem[] = [];

  const flushText = () => {
    const joined = textBuffer
      .join("\n")
      .replace(
        /<!--\s*(DISCOVERY_CARD|CONFIRMED_DISCOVERY|DISCOVERY_DRAFT|\/DISCOVERY_DRAFT|DESIGN_SPEC_CARD|CONFIRMED_DESIGN_SPEC|STAGE_APPROVAL_CARD|CONFIRMED_STAGE_APPROVAL|STAGE_APPROVAL_NOTES)\s*-->/g,
        "",
      )
      .trim();
    if (joined) {
      segments.push({ kind: "text", content: joined });
    }
    textBuffer = [];
  };

  const flushTools = () => {
    if (toolBuffer.length > 0) {
      segments.push({ kind: "tools", items: toolBuffer });
      toolBuffer = [];
    }
  };

  for (const line of lines) {
    const match = line.trim().match(TOOL_LINE_REGEX);
    if (match) {
      flushText();
      const markerKind = match[1] ?? "🔧 Tool used";
      const toolName = match[2] ?? "canvas_tool";
      const rawSuffix = match[3] ?? "";
      const { cleanSuffix, detail } = extractToolDetailFromSuffix(rawSuffix);
      if (markerKind === "❌ Tool failed") {
        const errorSplitIdx = cleanSuffix.indexOf(" :: ");
        const summaryPart =
          errorSplitIdx >= 0 ? cleanSuffix.slice(0, errorSplitIdx) : cleanSuffix;
        const errorPart =
          errorSplitIdx >= 0 ? cleanSuffix.slice(errorSplitIdx + 4).trim() : "";
        toolBuffer.push({
          name: toolName,
          summary: cleanToolSummary(toolName, summaryPart),
          category: classifyToolCategory(toolName),
          status: "error",
          ...(errorPart ? { error: errorPart } : {}),
          ...(detail?.args ? { args: detail.args } : {}),
          ...(detail?.output !== undefined ? { output: detail.output } : {}),
        });
      } else if (markerKind === "⏳ Tool running") {
        toolBuffer.push({
          name: toolName,
          summary: cleanToolSummary(toolName, cleanSuffix),
          category: classifyToolCategory(toolName),
          status: "running",
          ...(detail?.args ? { args: detail.args } : {}),
          ...(detail?.output !== undefined ? { output: detail.output } : {}),
        });
      } else {
        toolBuffer.push({
          name: toolName,
          summary: cleanToolSummary(toolName, cleanSuffix),
          category: classifyToolCategory(toolName),
          ...(detail?.args ? { args: detail.args } : {}),
          ...(detail?.output !== undefined ? { output: detail.output } : {}),
        });
      }
    } else if (toolBuffer.length > 0 && line.trim() === "") {
      // Keep consecutive tool calls separated only by blank lines in one group
      continue;
    } else {
      flushTools();
      textBuffer.push(line);
    }
  }

  flushTools();
  flushText();
  return segments;
}

const NON_NODE_ADDING_TOOL_NAMES = new Set([
  "inspect_canvas_graph",
  "deliver_response",
  "patch_node_data",
  "remove_graph_element",
  "delete_graph_edge",
  "delete_edge",
  "connect_graph_nodes",
  "add_web_page_action",
  "remove_web_page_action",
  "rename_web_page_action",
  "upsert_web_page_section",
  "manage_web_app_zone",
  "upsert_service_endpoint",
  "upsert_endpoint_pipeline_steps",
]);

/**
 * Returns true if any tool call in `segments` succeeded and belongs to a tool
 * capable of adding nodes (used to avoid showing the Auto-Layout chip after
 * pure inspection, deletion, patching, or edge-wiring turns).
 */
export function hasNodeAddingTools(segments: readonly MessageSegment[]): boolean {
  return segments.some(
    (seg) =>
      seg.kind === "tools" &&
      seg.items.some(
        (item) =>
          item.status !== "error" &&
          item.status !== "running" &&
          !NON_NODE_ADDING_TOOL_NAMES.has(item.name),
      ),
  );
}

export const DISCOVERY_CARD_MARKER = "<!-- DISCOVERY_CARD -->";
export const CONFIRMED_DISCOVERY_MARKER = "<!-- CONFIRMED_DISCOVERY -->";
export const DISCOVERY_DRAFT_START_MARKER = "<!-- DISCOVERY_DRAFT -->";
export const DISCOVERY_DRAFT_END_MARKER = "<!-- /DISCOVERY_DRAFT -->";
export const DESIGN_SPEC_CARD_MARKER = "<!-- DESIGN_SPEC_CARD -->";
export const CONFIRMED_DESIGN_SPEC_MARKER = "<!-- CONFIRMED_DESIGN_SPEC -->";
export const STAGE_APPROVAL_CARD_MARKER = "<!-- STAGE_APPROVAL_CARD -->";
export const CONFIRMED_STAGE_APPROVAL_MARKER = "<!-- CONFIRMED_STAGE_APPROVAL -->";
export const STAGE_APPROVAL_NOTES_MARKER = "<!-- STAGE_APPROVAL_NOTES -->";

export function isConfirmedDiscoveryPrompt(content: string): boolean {
  return content.includes(CONFIRMED_DISCOVERY_MARKER);
}

export function isConfirmedDesignSpecPrompt(content: string): boolean {
  return content.includes(CONFIRMED_DESIGN_SPEC_MARKER);
}

export function isConfirmedStageApprovalPrompt(content: string): boolean {
  return content.includes(CONFIRMED_STAGE_APPROVAL_MARKER);
}

/**
 * Detects whether an assistant message is a Capability & Security Discovery
 * questionnaire asking the user for posture, pages, and auth choices before planning.
 */
export function isDiscoveryPrompt(content: string): boolean {
  if (!content || isConfirmedDiscoveryPrompt(content)) return false;
  if (content.includes(DISCOVERY_CARD_MARKER)) return true;

  const normalized = content.toLowerCase();
  const looksLikeBlueprint =
    normalized.includes("## ") ||
    normalized.includes("schema view") ||
    normalized.includes("schemaview") ||
    normalized.includes("graphview") ||
    normalized.includes("approve or say what to change") ||
    normalized.includes("proceed to stage");
  if (looksLikeBlueprint) return false;

  const isSingleComponentClarification =
    (normalized.includes("access control") &&
      (normalized.includes("this private webpage") ||
        normalized.includes("this private page") ||
        normalized.includes("this webpage"))) ||
    normalized.includes("public or private webpage") ||
    normalized.includes("already exists on the canvas") ||
    normalized.includes("already on the canvas") ||
    normalized.includes("already exists in schemaview") ||
    normalized.includes("similar service") ||
    normalized.includes("similar webpage") ||
    normalized.includes("similar component") ||
    normalized.includes("distinct name") ||
    (normalized.includes("endpoints & actions") && normalized.includes("server config")) ||
    (normalized.includes("detailed action") &&
      (normalized.includes("protected or public") ||
        normalized.includes("public or protected")));
  if (isSingleComponentClarification) return false;

  const hasDiscoverySignals =
    normalized.includes("pages & zones") ||
    normalized.includes("pages & access") ||
    normalized.includes("auth methods") ||
    normalized.includes("public / unsecured") ||
    normalized.includes("once you provide those details") ||
    (normalized.includes("betterauth") &&
      (normalized.includes("role-gated") || normalized.includes("org-gated")));

  return hasDiscoverySignals && (content.includes("?") || normalized.includes("please confirm"));
}

export function splitDiscoveryContent(content: string): {
  promptMarkdown: string;
  suggestedDraft?: string;
} {
  const withoutCardMarkers = content
    .replace(DISCOVERY_CARD_MARKER, "")
    .replace(CONFIRMED_DISCOVERY_MARKER, "")
    .trim();

  const startIdx = withoutCardMarkers.indexOf(DISCOVERY_DRAFT_START_MARKER);
  if (startIdx === -1) {
    return {
      promptMarkdown: withoutCardMarkers
        .replace(/<!--\s*\/?DISCOVERY(?:_DRAFT)?[^>]*$/i, "")
        .trim(),
    };
  }

  const before = withoutCardMarkers.slice(0, startIdx);
  const afterStartIdx = startIdx + DISCOVERY_DRAFT_START_MARKER.length;
  const endIdx = withoutCardMarkers.indexOf(DISCOVERY_DRAFT_END_MARKER, afterStartIdx);

  if (endIdx === -1) {
    return {
      promptMarkdown: before.trim(),
    };
  }

  const rawDraft = withoutCardMarkers
    .slice(afterStartIdx, endIdx)
    .trim()
    .replace(/^```[^\n]*\n?/i, "")
    .replace(/\n?```$/i, "")
    .trim();
  const after = withoutCardMarkers.slice(endIdx + DISCOVERY_DRAFT_END_MARKER.length);
  const promptMarkdown = `${before}\n${after}`.trim();

  return {
    promptMarkdown,
    suggestedDraft: rawDraft ? reconcileDiscoveryDraft(rawDraft) : undefined,
  };
}

export function stripDiscoveryMarkers(content: string): string {
  return splitDiscoveryContent(content).promptMarkdown;
}

/**
 * Detects whether an assistant message is an Architecture Design Spec proposal
 * from planAgent (marked or structured blueprint) ready for inline editing & approval.
 */
export function isDesignSpecPrompt(content: string): boolean {
  if (
    !content ||
    isConfirmedDesignSpecPrompt(content) ||
    isDiscoveryPrompt(content) ||
    isConfirmedDiscoveryPrompt(content)
  ) {
    return false;
  }
  if (/\*(?:🔧 Tool used|⏳ Tool running|❌ Tool failed):/i.test(content)) {
    return false;
  }
  if (/sorry, i encountered an error|api request failed/i.test(content)) {
    return false;
  }
  if (content.includes(DESIGN_SPEC_CARD_MARKER)) {
    return true;
  }

  const normalized = content.toLowerCase();
  const hasArchitectureSection = /(\*\*architecture\*\*|#{1,3}\s*architecture)/i.test(
    content,
  );
  const hasCanvasSection =
    /(schemaview|graphview|cluster 1|cluster 2|services,\s*pipelines|messaging|langgraphstudioview)/i.test(
      normalized,
    );
  const looksLikeStageBuildSummary =
    /(schema\s*built|nodes\s*built|stage\s*[123]\s*(complete|finished|built))/i.test(
      normalized,
    );

  if (hasArchitectureSection && hasCanvasSection && !looksLikeStageBuildSummary) {
    return true;
  }
  if (
    isPlanApprovalPrompt(content) &&
    hasCanvasSection &&
    !looksLikeStageBuildSummary &&
    content.length > 120
  ) {
    return true;
  }
  return false;
}

export function stripDesignSpecMarkers(content: string): string {
  return content
    .replace(DESIGN_SPEC_CARD_MARKER, "")
    .replace(CONFIRMED_DESIGN_SPEC_MARKER, "")
    .trim();
}

export function splitStageApprovalContent(content: string): {
  summaryContent: string;
  notes: string;
} {
  const cleaned = content
    .replace(STAGE_APPROVAL_CARD_MARKER, "")
    .replace(CONFIRMED_STAGE_APPROVAL_MARKER, "")
    .trim();
  const markerIdx = cleaned.indexOf(STAGE_APPROVAL_NOTES_MARKER);
  if (markerIdx === -1) {
    return { summaryContent: cleaned, notes: "" };
  }
  return {
    summaryContent: cleaned.slice(0, markerIdx).trim(),
    notes: cleaned
      .slice(markerIdx + STAGE_APPROVAL_NOTES_MARKER.length)
      .trim(),
  };
}

export function isStageApprovalPrompt(params: {
  content: string;
  planStatus: string;
  isReqConfirmed: boolean;
  hasTools: boolean;
  isLast: boolean;
}): boolean {
  const { content, planStatus, isReqConfirmed, hasTools, isLast } = params;
  if (
    !content ||
    isConfirmedStageApprovalPrompt(content) ||
    isDiscoveryPrompt(content) ||
    isConfirmedDiscoveryPrompt(content) ||
    isDesignSpecPrompt(content) ||
    isConfirmedDesignSpecPrompt(content)
  ) {
    return false;
  }
  if (/sorry, i encountered an error|api request failed/i.test(content)) {
    return false;
  }
  if (content.includes(STAGE_APPROVAL_CARD_MARKER)) {
    return true;
  }
  return (
    isLast &&
    shouldShowPlanActionChips({
      content,
      planStatus,
      isReqConfirmed,
      hasTools,
    })
  );
}

/**
 * Detects whether an assistant message is explicitly asking the user to approve
 * or confirm a proposed architecture plan or build stage.
 */
export function isPlanApprovalPrompt(content: string): boolean {
  if (isDiscoveryPrompt(content) || isConfirmedDiscoveryPrompt(content)) {
    return false;
  }
  const normalized = content.toLowerCase();
  return (
    normalized.includes("approve or say what to change") ||
    normalized.includes("approve this plan") ||
    normalized.includes("approve to build") ||
    normalized.includes("approve to proceed") ||
    normalized.includes("approve and proceed") ||
    normalized.includes("proceed to stage") ||
    normalized.includes("confirm before proceeding") ||
    normalized.includes("let me know if you'd like any changes") ||
    normalized.includes("say what to change") ||
    normalized.includes("ready for me to build") ||
    normalized.includes("review before final wiring")
  );
}

/**
 * Determines whether the "Approve Design & Build / Revise" action chips belong
 * on a specific assistant message — preventing them from showing on greetings,
 * general Q&A, or error messages even when the project's planStatus is "proposed".
 */
export function shouldShowPlanActionChips(params: {
  content: string;
  planStatus: string;
  isReqConfirmed: boolean;
  hasTools: boolean;
}): boolean {
  const { content, planStatus, isReqConfirmed, hasTools } = params;
  if (
    !isReqConfirmed ||
    isDiscoveryPrompt(content) ||
    isConfirmedDiscoveryPrompt(content) ||
    isDesignSpecPrompt(content) ||
    isConfirmedDesignSpecPrompt(content)
  ) {
    return false;
  }
  if (/sorry, i encountered an error|api request failed/i.test(content)) {
    return false;
  }
  if (isPlanApprovalPrompt(content)) {
    return true;
  }
  if ((planStatus === "schema_built" || planStatus === "nodes_built") && hasTools) {
    return true;
  }
  if (planStatus === "proposed") {
    const normalized = content.toLowerCase();
    return (
      normalized.includes("**architecture**") ||
      normalized.includes("**schemaview") ||
      normalized.includes("**graphview")
    );
  }
  return false;
}

export const AUTH_PROVIDER_OPTIONS = [
  { id: "emailPassword", label: "Email/Password" },
  { id: "google", label: "Google" },
  { id: "github", label: "GitHub" },
  // { id: "magicLink", label: "Magic Link" },
  { id: "passkey", label: "Passkey" },
  { id: "twoFactor", label: "Two-Factor (2FA)" },
] as const;

export interface DiscoveryTemplateOptions {
  posture: "public" | "protected";
  protectionMode: "middleware" | "server-guard";
  scaleTier?: string;
  scaleTraits?: string[];
  providers: string[];
  globalRbac: boolean;
  orgEnabled: boolean;
  existingScaleLine?: string;
  existingPagesBlock?: string;
  existingAuthRedirects?: string;
}

export function formatDiscoveryScaleLine(
  scaleTier?: string,
  scaleTraits: readonly string[] = [],
): string {
  const parts: string[] = [];
  if (scaleTier?.trim()) parts.push(scaleTier.trim());
  for (const trait of scaleTraits) {
    const clean = trait.trim();
    if (clean && !parts.includes(clean)) parts.push(clean);
  }
  return parts.join(", ") || SCALE_TIER_CHIPS[0];
}

export function extractScaleLine(text: string): string | undefined {
  const match = text.match(/^Scale:\s*(.+)$/im);
  const value = match?.[1]?.trim();
  return value || undefined;
}

export function extractPagesBlock(text: string): string | undefined {
  const match = text.match(
    /Pages(?:\s*\([^)]*\))?:\s*\n([\s\S]*?)(?:\n+(?:Scale|Auth Providers|Auth Redirects|Roles \/ Org):|$)/i,
  );
  const block = match?.[1]?.replace(/\s+$/g, "");
  return block?.trim() ? block : undefined;
}

export function extractAuthRedirectsBlock(text: string): string | undefined {
  const match = text.match(
    /Auth Redirects:\s*\n([\s\S]*?)(?:\n+(?:Roles \/ Org|Scale|Pages|Auth Providers):|$)/i,
  );
  const block = match?.[1]?.replace(/\s+$/g, "");
  return block?.trim() ? block : undefined;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasRouteInPagesBlock(pagesBlock: string, route: string): boolean {
  const normalized = route.startsWith("/") ? route.trim() : `/${route.trim()}`;
  const pattern = new RegExp(`^\\s*-\\s+${escapeRegExp(normalized)}(?:\\s|$|\\()`, "im");
  return pattern.test(pagesBlock);
}

function insertPageIntoPagesBlock(
  pagesBlock: string,
  section: "private" | "public",
  route: string,
  pageLines: string[],
): string {
  if (hasRouteInPagesBlock(pagesBlock, route)) {
    return pagesBlock;
  }

  const lines = pagesBlock.split("\n");
  const sectionRegex =
    section === "private" ? /^\s*private\b.*:/i : /^\s*public\b.*:/i;
  const anySectionRegex = /^\s*(?:private|public)\b.*:/i;
  const placeholderRegex =
    section === "private"
      ? /^\s*-\s*\(add\s+private\s+pages:/i
      : /^\s*-\s*\(add\s+public\s+pages:/i;

  const sectionIdx = lines.findIndex((line) => sectionRegex.test(line));
  if (sectionIdx === -1) {
    if (section === "private") {
      return [
        "  private (logged in):",
        ...pageLines,
        "",
        pagesBlock,
      ]
        .join("\n")
        .trimEnd();
    }
    return [
      pagesBlock.trimEnd(),
      "",
      "  public:",
      ...pageLines,
    ].join("\n");
  }

  let sectionEndIdx = lines.length;
  for (let i = sectionIdx + 1; i < lines.length; i++) {
    if (anySectionRegex.test(lines[i] ?? "")) {
      sectionEndIdx = i;
      break;
    }
  }

  for (let i = sectionIdx + 1; i < sectionEndIdx; i++) {
    if (placeholderRegex.test(lines[i] ?? "")) {
      lines.splice(i, 0, ...pageLines);
      return lines.join("\n");
    }
  }

  let insertAt = sectionEndIdx;
  while (insertAt > sectionIdx + 1 && (lines[insertAt - 1] ?? "").trim() === "") {
    insertAt--;
  }
  lines.splice(insertAt, 0, ...pageLines);
  return lines.join("\n");
}

function defaultPageEntryForRoute(
  route: string,
  redirectKey?: string,
): { section: "private" | "public"; lines: string[] } {
  const normalized = route.startsWith("/") ? route.trim() : `/${route.trim()}`;
  const lower = normalized.toLowerCase();

  if (lower === "/") {
    return {
      section: "public",
      lines: [
        "    - / (Landing)",
        "      - Product overview & sign-in / sign-up CTAs",
      ],
    };
  }
  if (lower === "/login") {
    return {
      section: "public",
      lines: [
        "    - /login (Sign In)",
        "      - Sign-in form & auth provider buttons",
      ],
    };
  }
  if (lower === "/register") {
    return {
      section: "public",
      lines: [
        "    - /register (Sign Up)",
        "      - Account registration & post-signup redirect",
      ],
    };
  }
  if (lower === "/unauthorized") {
    return {
      section: "public",
      lines: [
        "    - /unauthorized (Unauthorized)",
        "      - 403 access denied page & return link",
      ],
    };
  }
  if (lower === "/onboarding") {
    return {
      section: "private",
      lines: [
        "    - /onboarding (Onboarding)",
        "      - Complete initial profile setup & preferences after sign-up",
      ],
    };
  }
  if (lower === "/dashboard") {
    return {
      section: "private",
      lines: [
        "    - /dashboard (Dashboard)",
        "      - <functionality: e.g. view KPIs, manage workspace items>",
      ],
    };
  }

  const lastSeg =
    normalized
      .split("/")
      .filter(Boolean)
      .pop()
      ?.replace(/^\[(.+)\]$/, "$1")
      .replace(/[-_]/g, " ") || "Page";
  const title = lastSeg.charAt(0).toUpperCase() + lastSeg.slice(1);
  const isPrivateRedirect =
    redirectKey === "onSignIn" || redirectKey === "onSignUp";

  return {
    section: isPrivateRedirect ? "private" : "public",
    lines: [
      `    - ${normalized} (${title})`,
      `      - ${isPrivateRedirect ? `Primary authenticated ${title.toLowerCase()} view` : `${title} view`}`,
    ],
  };
}

function reconcilePagesAndAuthRedirects(params: {
  pagesBlock: string;
  authRedirects: string;
  globalRbac: boolean;
  orgEnabled: boolean;
}): { pagesBlock: string; authRedirects: string } {
  let nextPagesBlock = params.pagesBlock;
  let redirectLines = params.authRedirects
    .split("\n")
    .filter((line) => line.trim().length > 0);

  if (params.globalRbac || params.orgEnabled) {
    if (!redirectLines.some((line) => /\bon403\s*=/i.test(line))) {
      redirectLines.push("  6. on403 = /unauthorized");
    }
  } else if (!hasRouteInPagesBlock(nextPagesBlock, "/unauthorized")) {
    redirectLines = redirectLines.filter((line) => !/\bon403\s*=/i.test(line));
  }

  if (params.globalRbac) {
    nextPagesBlock = insertPageIntoPagesBlock(nextPagesBlock, "private", "/admin", [
      "    - /admin (Admin, role-gated: admin)",
      "      - Manage users, roles & audit logs",
    ]);
  }
  if (params.orgEnabled) {
    nextPagesBlock = insertPageIntoPagesBlock(nextPagesBlock, "private", "/org", [
      "    - /org (Organization, org-gated: owner, admin, member)",
      "      - Manage members, teams & invites",
    ]);
  }

  for (const line of redirectLines) {
    const match = line.match(
      /^\s*(?:[-*]|\d+\.)?\s*(signIn|signUp|onSignIn|onSignUp|onSignOut|on403)\s*=\s*(\/[^\s]*)/i,
    );
    if (!match) continue;
    const key = match[1];
    const route = match[2];
    if (!route || hasRouteInPagesBlock(nextPagesBlock, route)) continue;
    const entry = defaultPageEntryForRoute(route, key);
    nextPagesBlock = insertPageIntoPagesBlock(
      nextPagesBlock,
      entry.section,
      route,
      entry.lines,
    );
  }

  return {
    pagesBlock: nextPagesBlock,
    authRedirects: redirectLines.join("\n"),
  };
}

/**
 * Ensures every route referenced in `Auth Redirects:` exists in `Pages:` and strips
 * spurious `on403` redirects when RBAC/Org are disabled and `/unauthorized` is absent.
 */
export function reconcileDiscoveryDraft(rawDraft: string): string {
  const trimmed = rawDraft.trim();
  if (!trimmed) return trimmed;

  const parsed = parseDiscoveryTemplateState(trimmed);
  if (parsed.posture === "public") return trimmed;

  const pagesBlock = extractPagesBlock(trimmed);
  const authRedirects = extractAuthRedirectsBlock(trimmed);
  if (!pagesBlock || !authRedirects) return trimmed;

  const reconciled = reconcilePagesAndAuthRedirects({
    pagesBlock,
    authRedirects,
    globalRbac: parsed.globalRbac,
    orgEnabled: parsed.orgEnabled,
  });

  return trimmed
    .replace(
      /(Pages(?:\s*\([^)]*\))?:\s*\n)([\s\S]*?)(\n+(?:Scale|Auth Providers|Auth Redirects|Roles \/ Org):|$)/i,
      `$1${reconciled.pagesBlock}$3`,
    )
    .replace(
      /(Auth Redirects:\s*\n)([\s\S]*?)(\n+(?:Roles \/ Org|Scale|Pages|Auth Providers):|$)/i,
      `$1${reconciled.authRedirects}$3`,
    );
}

/**
 * Builds the editable capability & security discovery specification template,
 * prompting for project scale and each page's functionality alongside auth/access rules.
 */
export function buildDiscoveryTemplate(opts: DiscoveryTemplateOptions): string {
  const scaleLine =
    opts.existingScaleLine?.trim() ||
    formatDiscoveryScaleLine(opts.scaleTier, opts.scaleTraits);

  if (opts.posture === "public") {
    const pagesBlock =
      opts.existingPagesBlock ||
      [
        "  public:",
        "    - / (Landing)",
        "      - <functionality: e.g. hero overview, features & CTA>",
        "    - /not-found (Not Found)",
        "      - 404 fallback page",
        "    - (add public pages: - /route followed by indented - functionality lines)",
      ].join("\n");
    return [
      "Security: Public / Unsecured (no authentication)",
      "",
      `Scale: ${scaleLine}`,
      "",
      "Pages:",
      pagesBlock,
    ].join("\n");
  }

  const protectedPagesLines = [
    "  private (logged in):",
    "    - /dashboard (Dashboard)",
    "      - <functionality: e.g. view KPIs, manage workspace items>",
    ...(opts.globalRbac
      ? [
        "    - /admin (Admin, role-gated: admin)",
        "      - <functionality: e.g. manage users, roles & audit logs>",
      ]
      : []),
    ...(opts.orgEnabled
      ? [
        "    - /org (Organization, org-gated: owner, admin, member)",
        "      - <functionality: e.g. manage members, teams & invites>",
      ]
      : []),
    "    - (add private pages: - /route followed by indented - functionality lines)",
    "",
    "  public:",
    "    - / (Landing)",
    "      - <functionality: e.g. hero overview, features & CTA>",
    "    - /not-found (Not Found)",
    "      - 404 fallback page",
    "    - /login (Sign In)",
    "      - Sign-in form & auth provider buttons",
    "    - /register (Sign Up)",
    "      - Account registration & post-signup redirect",
    ...(opts.globalRbac || opts.orgEnabled
      ? [
        "    - /unauthorized (Unauthorized)",
        "      - 403 access denied page & return link",
      ]
      : []),
    "    - (add public pages: - /route followed by indented - functionality lines)",
  ].join("\n");

  const rawPagesBlock = opts.existingPagesBlock || protectedPagesLines;
  const providerList =
    opts.providers.length > 0 ? opts.providers.join(", ") : "Email/Password";
  const rolesParts: string[] = [];
  if (opts.globalRbac) rolesParts.push("Global RBAC (user, admin)");
  if (opts.orgEnabled) rolesParts.push("Organizations (owner, admin, member)");
  const rolesLine = rolesParts.length > 0 ? rolesParts.join(" + ") : "none";
  const defaultAuthRedirects = [
    "  1. signIn = /login",
    "  2. signUp = /register",
    "  3. onSignIn = /dashboard",
    "  4. onSignUp = /dashboard",
    "  5. onSignOut = /login",
    ...(opts.globalRbac || opts.orgEnabled ? ["  6. on403 = /unauthorized"] : []),
  ].join("\n");
  const rawAuthRedirects = opts.existingAuthRedirects?.trim()
    ? opts.existingAuthRedirects
    : defaultAuthRedirects;
  const { pagesBlock, authRedirects } = reconcilePagesAndAuthRedirects({
    pagesBlock: rawPagesBlock,
    authRedirects: rawAuthRedirects,
    globalRbac: opts.globalRbac,
    orgEnabled: opts.orgEnabled,
  });

  return [
    `Security: Protected / Hybrid (BetterAuth v1.6, ${opts.protectionMode})`,
    "",
    `Scale: ${scaleLine}`,
    "",
    "Pages:",
    pagesBlock,
    "",
    `Auth Providers: ${providerList}`,
    "",
    "Auth Redirects:",
    authRedirects,
    "",
    `Roles / Org: ${rolesLine}`,
  ].join("\n");
}

/**
 * Parses quick-control states (posture, scale tier/traits, BetterAuth providers, RBAC/Org, guard)
 * from an existing discovery draft string so editing a confirmed card preserves its toggles.
 */
export function parseDiscoveryTemplateState(text?: string): {
  posture: "public" | "protected";
  protectionMode: "middleware" | "server-guard";
  scaleTier: string;
  scaleTraits: string[];
  providers: string[];
  globalRbac: boolean;
  orgEnabled: boolean;
} {
  const raw = text?.trim() ?? "";
  if (!raw) {
    return {
      posture: "protected",
      protectionMode: "middleware",
      scaleTier: SCALE_TIER_CHIPS[0],
      scaleTraits: [],
      providers: ["Email/Password"],
      globalRbac: false,
      orgEnabled: false,
    };
  }

  const securityLine = raw.match(/^Security:\s*(.+)$/im)?.[1] ?? "";
  const posture: "public" | "protected" = /\bpublic\s*\/\s*unsecured\b/i.test(
    securityLine,
  )
    ? "public"
    : "protected";
  const protectionMode: "middleware" | "server-guard" = /server-guard/i.test(
    securityLine,
  )
    ? "server-guard"
    : "middleware";

  const scaleLine = extractScaleLine(raw) ?? "";
  const matchedTier =
    SCALE_TIER_CHIPS.find((tier) =>
      scaleLine.toLowerCase().includes(tier.toLowerCase()),
    ) ?? SCALE_TIER_CHIPS[0];
  const scaleTraits = SCALE_WORKLOAD_CHIPS.filter((trait) =>
    scaleLine.toLowerCase().includes(trait.toLowerCase()),
  );

  const providersLine = raw.match(/^Auth Providers:\s*(.+)$/im)?.[1] ?? "";
  const matchedProviders = AUTH_PROVIDER_OPTIONS.filter((opt) =>
    providersLine.toLowerCase().includes(opt.label.toLowerCase()),
  ).map((opt) => opt.label);

  const rolesLine = raw.match(/^Roles \/ Org:\s*(.+)$/im)?.[1] ?? "";
  const globalRbac = /global rbac/i.test(rolesLine);
  const orgEnabled = /organizations/i.test(rolesLine);

  return {
    posture,
    protectionMode,
    scaleTier: matchedTier,
    scaleTraits: [...scaleTraits],
    providers: matchedProviders.length > 0 ? matchedProviders : ["Email/Password"],
    globalRbac,
    orgEnabled,
  };
}

/**
 * Converts existing structured project requirements (from `1. Specs` / Convex)
 * into an editable Discovery Card draft so defined pages, access gates, and scale
 * are never replaced by generic `/dashboard` placeholders.
 */
export function buildDiscoveryDraftFromRequirements(req: {
  functional: string[];
  nonFunctional: string[];
  assumptions?: string[];
}): string | undefined {
  const meaningfulFunctional = req.functional.filter(
    (f) => !/architecture defined via approved design specification/i.test(f),
  );
  if (meaningfulFunctional.length === 0 && req.nonFunctional.length === 0) {
    return undefined;
  }

  const model = parseRequirementsModel({
    functional: meaningfulFunctional,
    nonFunctional: req.nonFunctional,
  });

  if (
    model.pages.length === 0 &&
    model.clients.length === 0 &&
    model.webhooks.length === 0 &&
    model.nonFunctional.length === 0
  ) {
    return undefined;
  }

  const nfrJoined = req.nonFunctional.join(" | ");
  const hasRoleGatedPage = model.pages.some((p) => p.access.includes("role-gated"));
  const hasOrgGatedPage = model.pages.some((p) => p.access.includes("org-gated"));
  const globalRbac =
    hasRoleGatedPage || /\b(global\s*rbac|role-based\s*access|rbac)\b/i.test(nfrJoined);
  const orgEnabled =
    hasOrgGatedPage || /\b(organizations?|multi-tenant)\b/i.test(nfrJoined);

  const publicPages = model.pages.filter(
    (p) => p.access.length === 1 && p.access[0] === "public",
  );
  const privatePages = model.pages.filter(
    (p) => !(p.access.length === 1 && p.access[0] === "public"),
  );

  const secState = parseSecuritySpecState(
    req.nonFunctional,
    privatePages.length > 0,
  );
  const posture: "public" | "protected" = secState.posture;
  const protectionMode = secState.guardMode;

  const matchedTier =
    SCALE_TIER_CHIPS.find((tier) =>
      nfrJoined.toLowerCase().includes(tier.toLowerCase()),
    ) ?? SCALE_TIER_CHIPS[0];
  const matchedTraits = SCALE_WORKLOAD_CHIPS.filter((trait) =>
    nfrJoined.toLowerCase().includes(trait.toLowerCase()),
  );
  const scaleLine = formatDiscoveryScaleLine(matchedTier, matchedTraits);

  const formatPageLines = (page: (typeof model.pages)[number]): string[] => {
    const clause = formatPageAccessClause(page);
    const gateSuffix =
      clause && clause !== "public" && clause !== "private" ? `, ${clause}` : "";
    const title = page.name || page.route;
    const feats =
      page.features.length > 0 ? page.features : ["Page interactions & views"];
    return [
      `    - ${page.route} (${title}${gateSuffix})`,
      ...feats.map((feat) => `      - ${feat}`),
    ];
  };

  if (posture === "public") {
    const publicLines =
      publicPages.length > 0
        ? publicPages.flatMap(formatPageLines)
        : [
          "    - / (Landing)",
          "      - Product overview & CTA",
          "    - /not-found (Not Found)",
          "      - 404 fallback page",
        ];
    return [
      "Security: Public / Unsecured (no authentication)",
      "",
      `Scale: ${scaleLine}`,
      "",
      "Pages:",
      "  public:",
      ...publicLines,
    ].join("\n");
  }

  const providerList =
    secState.providers.length > 0
      ? secState.providers.join(", ")
      : "Email/Password";

  const rolesParts: string[] = [];
  if (globalRbac) rolesParts.push("Global RBAC (user, admin)");
  if (orgEnabled) rolesParts.push("Organizations (owner, admin, member)");
  const rolesLine = rolesParts.length > 0 ? rolesParts.join(" + ") : "none";

  const privateLines =
    privatePages.length > 0
      ? privatePages.flatMap(formatPageLines)
      : ["    - /dashboard (Dashboard)", "      - Primary authenticated view"];
  const publicLines =
    publicPages.length > 0
      ? publicPages.flatMap(formatPageLines)
      : [
        "    - / (Landing)",
        "      - Product overview & CTA",
        "    - /login (Sign In)",
        "      - Sign-in form & auth provider buttons",
        "    - /register (Sign Up)",
        "      - Account registration & post-signup redirect",
      ];

  const primaryPrivateRoute =
    privatePages.find(
      (p) =>
        p.route !== "/admin" &&
        p.route !== "/org" &&
        p.route !== "/onboarding",
    )?.route ??
    privatePages[0]?.route ??
    "/dashboard";
  const signUpRoute = privatePages.some((p) => p.route === "/onboarding")
    ? "/onboarding"
    : primaryPrivateRoute;
  const hasUnauthorized = publicPages.some((p) => p.route === "/unauthorized");

  const redirectLines = [
    "  1. signIn = /login",
    "  2. signUp = /register",
    `  3. onSignIn = ${primaryPrivateRoute}`,
    `  4. onSignUp = ${signUpRoute}`,
    "  5. onSignOut = /login",
    ...(hasUnauthorized || globalRbac || orgEnabled
      ? ["  6. on403 = /unauthorized"]
      : []),
  ];

  return [
    `Security: Protected / Hybrid (BetterAuth v1.6, ${protectionMode})`,
    "",
    `Scale: ${scaleLine}`,
    "",
    "Pages:",
    "  private (logged in):",
    ...privateLines,
    "",
    "  public:",
    ...publicLines,
    "",
    `Auth Providers: ${providerList}`,
    "",
    "Auth Redirects:",
    ...redirectLines,
    "",
    `Roles / Org: ${rolesLine}`,
  ].join("\n");
}

export interface CanvasNodeRefInfo {
  id: string;
  type?: string;
  data?: {
    label?: unknown;
    tableName?: unknown;
    route?: unknown;
    storeName?: unknown;
    functionName?: unknown;
  };
}

function getReadableNodeLabel(node: CanvasNodeRefInfo): string {
  const candidates = [
    node.data?.label,
    node.data?.tableName,
    node.data?.route,
    node.data?.storeName,
    node.data?.functionName,
    node.type,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim().length > 0) {
      return c.trim();
    }
  }
  return "Node";
}

const NODE_UUID_ID_RE =
  /\b(?:auth|webapp|webApp|webpage|webPage|service|entity|database|db|db_ref|redis|redis-cache|redis_instance|redis_schema|kafka|storage|storage_operation_ref|payments|email|langgraph|state_store|browser_storage|custom_hook|transformer|transformer_ref|external_api|types|page_ref|vector_db_ref|group)-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi;

/**
 * Replaces raw internal canvas node IDs in assistant markdown with clickable
 * `[Label](node:<id>)` links so raw UUIDs are never exposed to the user.
 */
export function formatCanvasNodeMentions(
  content: string,
  nodes: readonly CanvasNodeRefInfo[],
): string {
  if (!content) return content;

  const nodeMap = new Map<string, { id: string; label: string }>();
  for (const n of nodes) {
    if (n?.id) {
      nodeMap.set(n.id, { id: n.id, label: getReadableNodeLabel(n) });
    }
  }

  // Protect existing [Label](node:...) links so we don't rewrite inside them
  const protectedLinks: string[] = [];
  const protectLink = (linkMarkdown: string): string => {
    const idx = protectedLinks.push(linkMarkdown) - 1;
    return `__NODE_LINK_TOKEN_${idx}__`;
  };

  let text = content.replace(/\[([^\]]+)\]\((node:[^)]+)\)/g, (full) =>
    protectLink(full),
  );

  // 1. Match "**Label** (id)" or "Label (`id`)" when id is a known node ID or UUID node ID
  text = text.replace(
    /(\*\*[^*\n]+\*\*|`[^`\n]+`|[A-Za-z0-9_./][A-Za-z0-9_./:\s-]{0,48}?)\s*\(\s*`?([A-Za-z0-9_-]{8,})`?\s*\)/g,
    (full, rawLabel: string, candidateId: string) => {
      const known = nodeMap.get(candidateId);
      const isUuidNodeId = NODE_UUID_ID_RE.test(candidateId);
      NODE_UUID_ID_RE.lastIndex = 0;

      if (!known && !isUuidNodeId) {
        return full;
      }

      const cleanLabel = rawLabel
        .replace(/^\*\*|\*\*$/g, "")
        .replace(/^`|`$/g, "")
        .trim();
      if (known) {
        return protectLink(`[${cleanLabel || known.label}](node:${known.id})`);
      }
      return rawLabel;
    },
  );

  // 2. Replace any remaining bare known node IDs (optionally wrapped in backticks)
  if (nodeMap.size > 0) {
    const escapedIds = Array.from(nodeMap.keys())
      .sort((a, b) => b.length - a.length)
      .map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    if (escapedIds.length > 0) {
      const knownIdsRegex = new RegExp(
        `\`?(${escapedIds.join("|")})\`?`,
        "g",
      );
      text = text.replace(knownIdsRegex, (_full, id: string) => {
        const known = nodeMap.get(id);
        return known ? protectLink(`[${known.label}](node:${known.id})`) : id;
      });
    }
  }

  // 3. Strip any leftover unknown UUID node IDs in parentheses or backticks
  text = text
    .replace(
      new RegExp(`\\s*\\(\\s*\`?(${NODE_UUID_ID_RE.source})\`?\\s*\\)`, "gi"),
      "",
    )
    .replace(
      new RegExp(`\`(${NODE_UUID_ID_RE.source})\``, "gi"),
      (_full, id: string) => id.split("-")[0] || "node",
    );

  // Restore protected [Label](node:...) links
  return text.replace(/__NODE_LINK_TOKEN_(\d+)__/g, (_full, idxStr: string) => {
    const idx = Number(idxStr);
    return protectedLinks[idx] ?? "";
  });
}
