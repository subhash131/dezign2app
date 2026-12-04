import { SCALE_TIER_CHIPS, SCALE_WORKLOAD_CHIPS } from "./requirementsUtils";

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

export interface ToolActivityItem {
  name: string;
  summary: string;
  category: ToolCategory;
}

const TOOL_LINE_REGEX = /^\*🔧 Tool used: `([^`]+)`\*(.*)$/;

function classifyToolCategory(toolName: string): ToolCategory {
  if (
    toolName === "design_web_app_and_pages" ||
    toolName === "upsert_web_app" ||
    toolName === "manage_web_app_zone" ||
    toolName === "upsert_web_page" ||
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
  if (toolName === "upsert_langgraph_agent") {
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
        /<!--\s*(DISCOVERY_CARD|CONFIRMED_DISCOVERY|DESIGN_SPEC_CARD|CONFIRMED_DESIGN_SPEC|STAGE_APPROVAL_CARD|CONFIRMED_STAGE_APPROVAL|STAGE_APPROVAL_NOTES)\s*-->/g,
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
      const toolName = match[1] ?? "canvas_tool";
      const rawSuffix = match[2] ?? "";
      toolBuffer.push({
        name: toolName,
        summary: cleanToolSummary(toolName, rawSuffix),
        category: classifyToolCategory(toolName),
      });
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

export const DISCOVERY_CARD_MARKER = "<!-- DISCOVERY_CARD -->";
export const CONFIRMED_DISCOVERY_MARKER = "<!-- CONFIRMED_DISCOVERY -->";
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

  const hasDiscoverySignals =
    normalized.includes("pages & zones") ||
    normalized.includes("pages & access") ||
    normalized.includes("auth methods") ||
    normalized.includes("public / unsecured") ||
    normalized.includes("once you provide those details") ||
    normalized.includes("next steps") ||
    (normalized.includes("betterauth") &&
      (normalized.includes("role-gated") || normalized.includes("org-gated")));

  return hasDiscoverySignals && (content.includes("?") || normalized.includes("please confirm"));
}

export function stripDiscoveryMarkers(content: string): string {
  return content
    .replace(DISCOVERY_CARD_MARKER, "")
    .replace(CONFIRMED_DISCOVERY_MARKER, "")
    .trim();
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
  if (/\*🔧 Tool used:/i.test(content)) {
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
  { id: "magicLink", label: "Magic Link" },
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
    "      - Account registration & onboarding redirect",
    ...(opts.globalRbac || opts.orgEnabled
      ? [
          "    - /unauthorized (Unauthorized)",
          "      - 403 access denied page & return link",
        ]
      : []),
    "    - (add public pages: - /route followed by indented - functionality lines)",
  ].join("\n");

  const pagesBlock = opts.existingPagesBlock || protectedPagesLines;
  const providerList =
    opts.providers.length > 0 ? opts.providers.join(", ") : "Email/Password";
  const rolesParts: string[] = [];
  if (opts.globalRbac) rolesParts.push("Global RBAC (user, admin)");
  if (opts.orgEnabled) rolesParts.push("Organizations (owner, admin, member)");
  const rolesLine = rolesParts.length > 0 ? rolesParts.join(" + ") : "none";
  const authRedirects = [
    "  1. signIn = /login",
    "  2. signUp = /register",
    "  3. onSignIn = /dashboard",
    "  4. onSignUp = /onboarding",
    "  5. onSignOut = /login",
    ...(opts.globalRbac || opts.orgEnabled ? ["  6. on403 = /unauthorized"] : []),
  ].join("\n");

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
