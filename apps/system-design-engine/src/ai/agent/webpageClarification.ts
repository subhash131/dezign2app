import { BaseMessage } from "@langchain/core/messages";
import type { CanvasContextReference } from "@workspace/types";
import type { SupportedChatModel } from "../llmFactory";
import { hasLiveCanvasState } from "../prompts";
import {
  ALGO_MATCH_THRESHOLD,
  normalizeComponentSlug,
  scoreNameSimilarity,
} from "./nameSimilarity";
import {
  resolveSemanticComponentMatchWithAI,
  type SemanticMatchCandidate,
} from "./semanticNodeMatcher";

export type WebpageAccessType =
  | "public"
  | "private"
  | "role-gated"
  | "org-gated"
  | "payment-gated";

export interface ExistingCanvasWebPageInfo {
  id: string;
  label: string;
  route: string;
  access?: string;
  zoneId?: string;
  webAppId?: string;
}

export interface ExistingCanvasWebAppZoneInfo {
  id: string;
  name?: string;
  parentId?: string;
  accessType: string;
  hasLayout?: boolean;
}

export interface ExistingCanvasWebAppInfo {
  id: string;
  label: string;
  appSlug?: string;
  port?: string;
  zones?: ExistingCanvasWebAppZoneInfo[];
}

export interface ExistingCanvasLayoutInfo {
  id: string;
  zoneId: string;
  webAppId?: string;
  access?: string;
}

export type ZoneLayoutAdditionAnalysis =
  | { status: "not_applicable" }
  | {
      status: "needs_webapp_selection";
      pageHint: string;
      webApps: ExistingCanvasWebAppInfo[];
    }
  | {
      status: "needs_layout_details";
      pageHint: string;
      targetWebApp?: ExistingCanvasWebAppInfo;
      noWebAppExists?: boolean;
      availableZones: ExistingCanvasWebAppZoneInfo[];
    }
  | {
      status: "existing_layout_conflict";
      pageHint: string;
      existingLayout: ExistingCanvasLayoutInfo;
      targetZoneId: string;
      targetWebApp?: ExistingCanvasWebAppInfo;
    }
  | {
      status: "ready_layout";
      mode: "create" | "update_existing";
      existingLayout?: ExistingCanvasLayoutInfo;
      targetZoneId: string;
      isProtectedZone: boolean;
      layoutNavVariant?: "topbar" | "sidebar" | "both";
      pageHint: string;
      targetWebApp?: ExistingCanvasWebAppInfo;
      noWebAppExists?: boolean;
    };

export type WebPageAdditionAnalysis =
  | { status: "not_applicable" }
  | {
      status: "needs_webapp_selection";
      pageHint: string;
      webApps: ExistingCanvasWebAppInfo[];
    }
  | {
      status: "existing_page_conflict";
      matchKind?: "exact" | "similar";
      pageHint: string;
      existingPage: ExistingCanvasWebPageInfo;
      similarityPercent?: number;
      reason?: string;
      targetWebApp?: ExistingCanvasWebAppInfo;
      noWebAppExists?: boolean;
    }
  | {
      status: "needs_visibility";
      pageHint: string;
      targetWebApp?: ExistingCanvasWebAppInfo;
      noWebAppExists?: boolean;
    }
  | {
      status: "needs_access_control";
      pageHint: string;
      targetWebApp?: ExistingCanvasWebAppInfo;
      noWebAppExists?: boolean;
    }
  | {
      status: "needs_page_details";
      visibility: "public" | "private";
      suggestedAccessType: WebpageAccessType;
      accessControlSummary: string;
      pageHint: string;
      targetWebApp?: ExistingCanvasWebAppInfo;
      noWebAppExists?: boolean;
    }
  | {
      status: "ready";
      mode: "create" | "update_existing";
      existingPage?: ExistingCanvasWebPageInfo;
      visibility: "public" | "private";
      suggestedAccessType: WebpageAccessType;
      accessControlSummary: string;
      pageHint: string;
      targetWebApp?: ExistingCanvasWebAppInfo;
      noWebAppExists?: boolean;
    };

const PLAN_OR_WORKFLOW_TERM_RE =
  /\b(design\s*plan|design\s*spec|architecture\s*(?:plan|design|spec)|requirements?|discovery|revise\s+(?:the\s+)?(?:design|plan|spec)|from\s+scratch|entire\s+(?:app|system)|whole\s+(?:app|system))\b/i;

const WORKFLOW_COMMAND_RE =
  /^(?:Confirmed Design Input:|Confirmed Design Spec:|Approved Design Spec:|Approve (?:design|Schema|Nodes)|Execute Stage [123]:|Propose the |Revise current stage:)/i;

const CREATE_WEB_APP_RE =
  /\b(?:add|create|make|build|spin\s*up|set\s*up)\b(?:\s+[^\s,;.!?]+){0,4}\s+(?:web\s*app|webapp|web\s*application)s?\b/i;

const PAGE_SUBELEMENT_ON_PAGE_RE =
  /\b(?:page\s*section|section|ui\s*action|action|event|handler|button|form|field|state|hook|api\s*call|endpoint|component|widget|table|modal|card)\b[\s\S]{0,45}\b(?:on|to|in|for|inside)\s+(?:the\s+|this\s+|that\s+|a\s+)?(?:[^\s,;.!?]+\s+){0,4}?(?:@?[^\s,;.!?]*[-/])?(?:web\s*page|webpage|page|route|layout)s?\b/i;

const LAYOUT_SUBELEMENT_RE =
  /\b(?:page\s*section|section|ui\s*action|action|event|handler|button|form|field|state|hook|api\s*call|endpoint|component|widget|nav\s*item|link|topbar|sidebar)\b[\s\S]{0,45}\b(?:on|to|in|for|inside)\s+(?:the\s+|this\s+|that\s+|a\s+)?(?:[^\s,;.!?]+\s+){0,4}(?:section\s+|zone\s+)?layout\b/i;

const ADD_ZONE_LAYOUT_RE =
  /\b(?:add|create|insert|put|make|enable|build)\b(?:\s+[^\s,;.!?]+){0,6}\s+(?:section\s+|zone\s+)?layout\b/i;

const NON_PAGE_COMPONENT_GAP_RE =
  /\b(?:add|create|insert|put|make|build|need|want)\b(?:\s+[^\s,;.!?]+){0,4}\s+(?:server|service|microservice|endpoint|database|db|table|entity|redis|cache|kafka|topic|broker|queue|storage|bucket|auth|payments?|email|webhook|transformer|state\s*store|hook|page\s*section|section|ui\s*action|action|event|handler|button|form)\b|\b(?:GET|POST|PUT|PATCH|DELETE)\s+\/\S+|\b(?:api|backend)\s+routes?\b/i;

const ADD_WEBPAGE_RE =
  /\b(?:add|create|insert|put|make|build)\b(?:\s+[^\s,;.!?]+){0,6}\s+(?:web\s*page|webpage|page|route)s?\b(?![\s-]*(?:section|action|ref|proxy))/i;

const DESIGN_DISCUSSION_PHRASE_RE =
  /\b(?:i\s+think|we\s+should|should\s+we|do\s+we\s+need|what\s+if|maybe|perhaps|could\s+we|let'?s\s+discuss|in\s+the\s+design)\b/i;

const PUBLIC_SIGNAL_RE =
  /\b(?:public|unauthenticated|unsecured|open\s+to\s+(?:everyone|all|anyone)|no\s+(?:auth|login)|without\s+(?:auth|login|signing\s+in))\b/i;

const PRIVATE_SIGNAL_RE =
  /\b(?:private|protected|authenticated|logged[\s-]?in|signed[\s-]?in|auth(?:entication)?\s+(?:required|protected|gated)|requires?\s+(?:auth|login)|role[\s-]?gated|org[\s-]?gated|payment[\s-]?gated|paid[\s-]?only|subscribers?\s+only|admin[\s-]?only|members?\s+only|only\s+(?:logged|signed|authenticated|admin|admins|owner|owners|member|members|paid|pro))\b/i;

const ROLE_GATED_RE =
  /\b(?:role[\s-]?gated|rbac|role[\s-]?based|specific\s+roles?|only\s+(?:admin|admins|moderator|moderators|editor|editors|staff|manager|managers|superadmin)s?|(?:admin|moderator|editor|staff|manager)\s+(?:role|roles|only)|roles?\s*:\s*\w+|allowedRoles)\b/i;

const ORG_GATED_RE =
  /\b(?:org[\s-]?gated|org(?:anization)?\s+(?:members?|roles?|only)|multi[\s-]?tenant|tenant\s+members?|(?:org\s+)?(?:owner|owners|member|members)\s+(?:only|role|roles)|allowedOrgRoles)\b/i;

const PAYMENT_GATED_RE =
  /\b(?:payment[\s-]?gated|paid\s+(?:users?|subscribers?|members?|plan|plans|tier|tiers|only)|subscription[\s-]?(?:gated|only|required)|(?:pro|enterprise|premium|plus|starter|team)\s+(?:plan|tier|subscribers?|only)|subscribers?\s+only|requiredPlans)\b/i;

const ANY_AUTHENTICATED_USER_RE =
  /\b(?:any\s+(?:authenticated|signed[\s-]?in|logged[\s-]?in|registered)\s+users?|all\s+(?:authenticated|signed[\s-]?in|logged[\s-]?in|registered)\s+users?|anyone\s+(?:signed|logged)\s+in|every\s+(?:authenticated|signed[\s-]?in|logged[\s-]?in)\s+user|just\s+(?:login|auth|authenticated|signed[\s-]?in)|basic\s+auth|standard\s+(?:auth|private)|no\s+(?:extra\s+)?roles?|no\s+rbac)\b/i;

const SHORT_ANY_USER_ANSWER_RE =
  /^(?:any\s+user|all\s+users|anyone|every\s+user|just\s+auth|standard|default|normal\s+users?|logged[\s-]?in\s+users?|signed[\s-]?in\s+users?|authenticated\s+users?)[!.\s]*$/i;

const BARE_PRIVATE_ONLY_RE =
  /^(?:yes|ok|okay|sure|yeah|yup|private|protected|private\s+page|make\s+it\s+private|keep\s+it\s+private)[!.\s]*$/i;

const CANCEL_OR_PIVOT_RE =
  /^(?:cancel|nevermind|never\s*mind|forget\s+it|stop|skip\s+that|no\s+thanks)[!.\s]*$/i;

function messageText(msg: BaseMessage | undefined): string {
  if (!msg) return "";
  return (
    typeof msg.content === "string"
      ? msg.content
      : JSON.stringify(msg.content ?? "")
  ).trim();
}

function hasCardMarker(text: string): boolean {
  return /<!--\s*(?:DISCOVERY_CARD|DESIGN_SPEC_CARD|STAGE_APPROVAL_CARD)\s*-->/i.test(
    text,
  );
}

/**
 * Returns true when the user is asking to add/create a new webpage/route
 * (as opposed to adding an action/section on an existing page, creating a full
 * web app, or asking for a design plan / requirements discovery).
 */
export function isAddZoneLayoutRequest(userText: string): boolean {
  const trimmed = userText.trim();
  if (!trimmed) return false;
  if (WORKFLOW_COMMAND_RE.test(trimmed)) return false;
  if (PLAN_OR_WORKFLOW_TERM_RE.test(trimmed)) return false;
  if (DESIGN_DISCUSSION_PHRASE_RE.test(trimmed)) return false;
  if (CREATE_WEB_APP_RE.test(trimmed)) return false;
  if (LAYOUT_SUBELEMENT_RE.test(trimmed)) return false;
  return ADD_ZONE_LAYOUT_RE.test(trimmed);
}

export function isZoneLayoutDetailsQuestion(aiText: string): boolean {
  const trimmed = aiText.trim();
  if (!trimmed || hasCardMarker(trimmed) || !trimmed.includes("?")) return false;
  const mentionsLayout = /\b(?:section\s+|zone\s+)?layout\b/i.test(trimmed);
  const asksZoneOrNav = /\b(?:zone|section|topbar|sidebar|actions?|events?)\b/i.test(trimmed);
  return mentionsLayout && asksZoneOrNav;
}

export function isZoneLayoutConflictQuestion(aiText: string): boolean {
  const trimmed = aiText.trim();
  if (!trimmed || hasCardMarker(trimmed) || !trimmed.includes("?")) return false;
  return (
    /\balready\s+has\s+a\s+layout\b/i.test(trimmed) ||
    (/\blayout\b/i.test(trimmed) && /\balready\s+exists?\b/i.test(trimmed))
  );
}

export function isAddWebPageRequest(userText: string): boolean {
  const trimmed = userText.trim();
  if (!trimmed) return false;
  if (WORKFLOW_COMMAND_RE.test(trimmed)) return false;
  if (PLAN_OR_WORKFLOW_TERM_RE.test(trimmed)) return false;
  if (DESIGN_DISCUSSION_PHRASE_RE.test(trimmed)) return false;
  if (CREATE_WEB_APP_RE.test(trimmed)) return false;
  if (PAGE_SUBELEMENT_ON_PAGE_RE.test(trimmed)) return false;
  if (NON_PAGE_COMPONENT_GAP_RE.test(trimmed)) return false;
  return ADD_WEBPAGE_RE.test(trimmed);
}

export function isWebPageVisibilityQuestion(aiText: string): boolean {
  const trimmed = aiText.trim();
  if (!trimmed || hasCardMarker(trimmed) || !trimmed.includes("?")) return false;
  const hasPublicAndPrivate =
    /\bpublic\b[\s\S]{0,80}\bprivate\b|\bprivate\b[\s\S]{0,80}\bpublic\b/i.test(
      trimmed,
    );
  const mentionsPage = /\b(?:web\s*page|webpage|page|route)\b/i.test(trimmed);
  return hasPublicAndPrivate && mentionsPage;
}

export function isWebPageAccessControlQuestion(aiText: string): boolean {
  const trimmed = aiText.trim();
  if (!trimmed || hasCardMarker(trimmed) || !trimmed.includes("?")) return false;
  const mentionsAccessControl =
    /\b(?:access\s*control|who\s+(?:should|can)\s+(?:access|view)|role[\s-]?gated|org[\s-]?gated|payment[\s-]?gated|allowed\s+roles?|any\s+signed[\s-]?in\s+user)\b/i.test(
      trimmed,
    );
  const mentionsPageOrPrivate =
    /\b(?:web\s*page|webpage|page|route|private)\b/i.test(trimmed);
  return mentionsAccessControl && mentionsPageOrPrivate;
}

export function isWebPageExistingConflictQuestion(aiText: string): boolean {
  const trimmed = aiText.trim();
  if (!trimmed || hasCardMarker(trimmed) || !trimmed.includes("?")) return false;
  const mentionsExisting =
    /\balready\s+(?:exists?|on\s+the\s+canvas)\b/i.test(trimmed) ||
    /\bsimilar\s+(?:web\s*page|webpage|page|route)\b/i.test(trimmed);
  const mentionsPage = /\b(?:web\s*page|webpage|page|route)\b/i.test(trimmed);
  const asksChoice = /\b(?:edit|update|existing|different\s+route|new\s+route|separate|new)\b/i.test(
    trimmed,
  );
  return mentionsExisting && mentionsPage && asksChoice;
}

export function isWebPageAppSelectionQuestion(aiText: string): boolean {
  const trimmed = aiText.trim();
  if (!trimmed || hasCardMarker(trimmed) || !trimmed.includes("?")) return false;
  const mentionsWebApp = /\b(?:web\s*app|webapp|app\s+node)\b/i.test(trimmed);
  const asksWhich = /\b(?:which|select|choose)\b/i.test(trimmed);
  const mentionsPage = /\b(?:web\s*page|webpage|page|route)\b/i.test(trimmed);
  return mentionsWebApp && asksWhich && mentionsPage;
}

export function isWebPageDetailsQuestion(aiText: string): boolean {
  const trimmed = aiText.trim();
  if (!trimmed || hasCardMarker(trimmed) || !trimmed.includes("?")) return false;
  if (
    /\b(?:which\s+section|section\s*id|section\s*:|http\s+method|action\s+name|what\s+action|modify\s+the\s+existing\s+action|add\s+(?:a\s+)?(?:new\s+)?action|target\s+service\s+endpoint|route\s*\/\s*endpoint|reside\s+in)\b/i.test(
      trimmed,
    )
  ) {
    return false;
  }
  const mentionsPage = /\b(?:web\s*page|webpage|page)\b/i.test(trimmed);
  const asksRoute = /\broute\b/i.test(trimmed);
  const asksDetails =
    /\b(?:requirements?|content|ui|actions?|buttons?|forms?|purpose)\b/i.test(trimmed);
  return mentionsPage && asksRoute && asksDetails;
}

export function isWebPageAccessClarificationPrompt(aiText: string): boolean {
  return (
    isWebPageAppSelectionQuestion(aiText) ||
    isWebPageExistingConflictQuestion(aiText) ||
    isWebPageVisibilityQuestion(aiText) ||
    isWebPageAccessControlQuestion(aiText) ||
    isWebPageDetailsQuestion(aiText) ||
    isZoneLayoutDetailsQuestion(aiText) ||
    isZoneLayoutConflictQuestion(aiText)
  );
}

export function isWebPageClarificationFollowUp(
  latestUserText: string,
  prevAiText: string,
): boolean {
  const trimmed = latestUserText.trim();
  if (!trimmed || !prevAiText.trim()) return false;
  if (!isWebPageAccessClarificationPrompt(prevAiText)) return false;
  if (WORKFLOW_COMMAND_RE.test(trimmed)) return false;
  if (PLAN_OR_WORKFLOW_TERM_RE.test(trimmed)) return false;
  if (CANCEL_OR_PIVOT_RE.test(trimmed)) return false;
  if (NON_PAGE_COMPONENT_GAP_RE.test(trimmed)) return false;
  if (
    /^(?:hi|hello|hey|thanks?|thank\s+you|thx)[!.\s]*$/i.test(trimmed)
  ) {
    return false;
  }
  const looksLikeUnrelatedQuestion =
    trimmed.includes("?") &&
    /\b(?:what|why|how|list|show|explain)\b/i.test(trimmed) &&
    !PUBLIC_SIGNAL_RE.test(trimmed) &&
    !PRIVATE_SIGNAL_RE.test(trimmed) &&
    !ROLE_GATED_RE.test(trimmed) &&
    !ORG_GATED_RE.test(trimmed) &&
    !PAYMENT_GATED_RE.test(trimmed);
  return !looksLikeUnrelatedQuestion;
}

function resolveAccessControlFromText(
  combinedText: string,
  latestText: string,
  prevAiAskedAccessControl: boolean,
): {
  specified: boolean;
  suggestedAccessType: WebpageAccessType;
  summary: string;
} {
  if (ROLE_GATED_RE.test(combinedText)) {
    return {
      specified: true,
      suggestedAccessType: "role-gated",
      summary: combinedText,
    };
  }
  if (ORG_GATED_RE.test(combinedText)) {
    return {
      specified: true,
      suggestedAccessType: "org-gated",
      summary: combinedText,
    };
  }
  if (PAYMENT_GATED_RE.test(combinedText)) {
    return {
      specified: true,
      suggestedAccessType: "payment-gated",
      summary: combinedText,
    };
  }
  if (ANY_AUTHENTICATED_USER_RE.test(combinedText)) {
    return {
      specified: true,
      suggestedAccessType: "private",
      summary: "Any signed-in/authenticated user",
    };
  }
  if (prevAiAskedAccessControl) {
    const cleanLatest = latestText.trim();
    if (SHORT_ANY_USER_ANSWER_RE.test(cleanLatest)) {
      return {
        specified: true,
        suggestedAccessType: "private",
        summary: cleanLatest,
      };
    }
    if (/\b(?:admin|admins|moderator|editor|staff|manager)s?\b/i.test(cleanLatest)) {
      return {
        specified: true,
        suggestedAccessType: "role-gated",
        summary: cleanLatest,
      };
    }
    if (/\b(?:org|organization|owner|member|tenant)s?\b/i.test(cleanLatest)) {
      return {
        specified: true,
        suggestedAccessType: "org-gated",
        summary: cleanLatest,
      };
    }
    if (/\b(?:pro|paid|plan|subscription|subscriber|enterprise|tier)\b/i.test(cleanLatest)) {
      return {
        specified: true,
        suggestedAccessType: "payment-gated",
        summary: cleanLatest,
      };
    }
    if (!BARE_PRIVATE_ONLY_RE.test(cleanLatest) && cleanLatest.length >= 3) {
      return {
        specified: true,
        suggestedAccessType: "private",
        summary: cleanLatest,
      };
    }
  }
  return {
    specified: false,
    suggestedAccessType: "private",
    summary: "",
  };
}

function normalizeRoutePath(route: string): string {
  const trimmed = route.trim().split("?")[0] || "/";
  if (trimmed === "/") return "/";
  return `/${trimmed.replace(/^\/+|\/+$/g, "").toLowerCase()}`;
}

export function parseExistingWebAppsFromContext(
  canvasStateContext?: string,
): ExistingCanvasWebAppInfo[] {
  if (!canvasStateContext || !hasLiveCanvasState(canvasStateContext)) return [];
  const lines = canvasStateContext.split(/\r?\n/);
  const apps: ExistingCanvasWebAppInfo[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const formattedMatch = line.match(
      /^-\s+\*\*(.+?)\*\*\s+\[id:\s*`?([^`,\]]+)`?,\s*type:\s*`?webApp`?\]/i,
    );
    const serializedMatch = !formattedMatch
      ? line.match(/^-\s+\[webApp\]\s+id:\s*([^,]+),\s*label:\s*"([^"]*)"/i)
      : null;
    if (!formattedMatch && !serializedMatch) continue;
    const label = formattedMatch
      ? formattedMatch[1]!.trim()
      : serializedMatch![2]!.trim();
    const id = formattedMatch
      ? formattedMatch[2]!.trim()
      : serializedMatch![1]!.trim();
    let appSlug: string | undefined;
    let port: string | undefined;
    const zones: ExistingCanvasWebAppZoneInfo[] = [];

    for (let j = i + 1; j < lines.length; j++) {
      const sub = lines[j] ?? "";
      if (!sub.trim() || sub.startsWith("- **") || /^-\s+\[/.test(sub) || sub.startsWith("###")) {
        break;
      }
      const slugMatch = sub.match(/\bappSlug=([^\s,;]+)/i);
      if (slugMatch?.[1]) appSlug = slugMatch[1].trim();
      const portMatch = sub.match(/\bport=([^\s,;]+)/i);
      if (portMatch?.[1]) port = portMatch[1].trim();
      const zonesLine = sub.match(/^\s*zones:\s*(.+)$/i);
      if (zonesLine?.[1]) {
        for (const chunk of zonesLine[1].split(";")) {
          const zm = chunk
            .trim()
            .match(/^([^\s(]+)\(handle="[^"]*",\s*access=([^,)]+)/i);
          if (zm) {
            const nameMatch = chunk.match(/\bname="([^"]+)"/i);
            const parentMatch = chunk.match(/\bparentId="([^"]+)"/i);
            zones.push({
              id: zm[1]!.trim(),
              ...(nameMatch?.[1] ? { name: nameMatch[1].trim() } : {}),
              ...(parentMatch?.[1] ? { parentId: parentMatch[1].trim() } : {}),
              accessType: zm[2]!.trim(),
              hasLayout: /\bhasLayout\b/i.test(chunk),
            });
          }
        }
      }
      const serializedZones = sub.match(/^\s*zones=\[(.+)\]\s*$/i);
      if (serializedZones?.[1]) {
        for (const chunk of serializedZones[1].split(",")) {
          const zm = chunk
            .trim()
            .match(/^([^(]+)\(handle="[^"]*",\s*([^)]+)\)/i);
          if (zm) {
            const nameOrId = zm[1]!.trim();
            zones.push({
              id: nameOrId.toLowerCase(),
              name: nameOrId,
              accessType: zm[2]!.trim(),
            });
          }
        }
      }
    }

    apps.push({
      id,
      label: label || id,
      appSlug,
      port,
      ...(zones.length > 0 ? { zones } : {}),
    });
  }

  return apps;
}

function parseWebAppToPageLinksFromContext(
  canvasStateContext?: string,
  webAppIds?: Set<string>,
): Map<string, string> {
  const pageToApp = new Map<string, string>();
  if (!canvasStateContext || !hasLiveCanvasState(canvasStateContext)) return pageToApp;
  const lines = canvasStateContext.split(/\r?\n/);
  for (const line of lines) {
    const formattedEdge = line.match(
      /^-\s+\[[^\]]+\]\s+`([^`]+)`\s+\([^)]*\)\s+--\[[^\]]+\]-->\s+`([^`]+)`/,
    );
    const serializedEdge = !formattedEdge
      ? line.match(/^-\s+([^\s]+)\s+->\s+([^\s]+)\s+\[/)
      : null;
    const src = formattedEdge?.[1] ?? serializedEdge?.[1];
    const tgt = formattedEdge?.[2] ?? serializedEdge?.[2];
    if (!src || !tgt) continue;
    if (!webAppIds || webAppIds.has(src)) {
      pageToApp.set(tgt, src);
    }
  }
  return pageToApp;
}

export function parseExistingWebPagesFromContext(
  canvasStateContext?: string,
): ExistingCanvasWebPageInfo[] {
  if (!canvasStateContext || !hasLiveCanvasState(canvasStateContext)) return [];
  const webApps = parseExistingWebAppsFromContext(canvasStateContext);
  const pageToApp = parseWebAppToPageLinksFromContext(
    canvasStateContext,
    new Set(webApps.map((a) => a.id)),
  );
  const lines = canvasStateContext.split(/\r?\n/);
  const pages: ExistingCanvasWebPageInfo[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const formattedMatch = line.match(
      /^-\s+\*\*(.+?)\*\*\s+\[id:\s*`?([^`,\]]+)`?,\s*type:\s*`?webPage`?\]/i,
    );
    const serializedMatch = !formattedMatch
      ? line.match(/^-\s+\[webPage\]\s+id:\s*([^,]+),\s*label:\s*"([^"]*)"/i)
      : null;
    if (!formattedMatch && !serializedMatch) continue;
    const label = formattedMatch
      ? formattedMatch[1]!.trim()
      : serializedMatch![2]!.trim();
    const id = formattedMatch
      ? formattedMatch[2]!.trim()
      : serializedMatch![1]!.trim();
    let route = "/";
    let isLayout = label.toLowerCase() === "layout";
    let zoneId: string | undefined;
    let access: string | undefined;

    for (let j = i + 1; j < lines.length; j++) {
      const sub = lines[j] ?? "";
      if (!sub.trim() || sub.startsWith("- **") || /^-\s+\[/.test(sub) || sub.startsWith("###")) {
        break;
      }
      const routeMatch = sub.match(/\broute=([^\s,;]+)/i);
      if (routeMatch?.[1]) route = routeMatch[1].trim();
      if (/\bisLayout=true\b/i.test(sub)) isLayout = true;
      const zoneMatch = sub.match(/\bzoneId=([^\s,;]+)/i);
      if (zoneMatch?.[1] && zoneMatch[1] !== "none") zoneId = zoneMatch[1].trim();
      const accessMatch = sub.match(/\baccess=([^\s,;]+)/i);
      if (accessMatch?.[1]) access = accessMatch[1].trim();
    }

    if (!isLayout) {
      pages.push({
        id,
        label,
        route: normalizeRoutePath(route),
        access,
        zoneId,
        webAppId: pageToApp.get(id),
      });
    }
  }

  return pages;
}

export function parseExistingLayoutsFromContext(
  canvasStateContext?: string,
): ExistingCanvasLayoutInfo[] {
  if (!canvasStateContext || !hasLiveCanvasState(canvasStateContext)) return [];
  const webApps = parseExistingWebAppsFromContext(canvasStateContext);
  const pageToApp = parseWebAppToPageLinksFromContext(
    canvasStateContext,
    new Set(webApps.map((a) => a.id)),
  );
  const lines = canvasStateContext.split(/\r?\n/);
  const layouts: ExistingCanvasLayoutInfo[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const formattedMatch = line.match(
      /^-\s+\*\*(.+?)\*\*\s+\[id:\s*`?([^`,\]]+)`?,\s*type:\s*`?webPage`?\]/i,
    );
    const serializedMatch = !formattedMatch
      ? line.match(/^-\s+\[webPage\]\s+id:\s*([^,]+),\s*label:\s*"([^"]*)"/i)
      : null;
    if (!formattedMatch && !serializedMatch) continue;
    const label = formattedMatch
      ? formattedMatch[1]!.trim()
      : serializedMatch![2]!.trim();
    const id = formattedMatch
      ? formattedMatch[2]!.trim()
      : serializedMatch![1]!.trim();
    let isLayout = label.toLowerCase() === "layout";
    let zoneId = "public";
    let access: string | undefined;

    for (let j = i + 1; j < lines.length; j++) {
      const sub = lines[j] ?? "";
      if (!sub.trim() || sub.startsWith("- **") || /^-\s+\[/.test(sub) || sub.startsWith("###")) {
        break;
      }
      if (/\bisLayout=true\b/i.test(sub)) isLayout = true;
      const zoneMatch = sub.match(/\bzoneId=([^\s,;]+)/i);
      if (zoneMatch?.[1] && zoneMatch[1] !== "none") zoneId = zoneMatch[1].trim();
      const accessMatch = sub.match(/\baccess=([^\s,;]+)/i);
      if (accessMatch?.[1]) access = accessMatch[1].trim();
    }

    if (isLayout) {
      layouts.push({
        id,
        zoneId,
        webAppId: pageToApp.get(id),
        access,
      });
    }
  }

  return layouts;
}

function extractExplicitRoute(text: string): string | undefined {
  const match = text.match(/(?:^|\s)(\/[a-z0-9_-]+(?:\/[a-z0-9_[\]-]+)*)/i);
  return match?.[1] ? normalizeRoutePath(match[1]) : undefined;
}

function extractCandidatePageName(text: string): string | undefined {
  const match = text.match(
    /\b(?:add|create|insert|put|make|build|need|want)\b([\s\S]{0,60}?)\b(?:web\s*page|webpage|page|route)s?\b/i,
  );
  if (!match?.[1]) return undefined;
  const cleaned = match[1]
    .replace(
      /\b(?:a|an|the|new|another|extra|custom|one|separate|public|private|protected|role[\s-]?gated|org[\s-]?gated|payment[\s-]?gated|for|called|named|to|on|in)\b/gi,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned.startsWith("/")) return undefined;
  return cleaned;
}

const GENERIC_PAGE_NOISE_WORDS = new Set([
  "new",
  "custom",
  "sample",
  "test",
  "basic",
  "simple",
  "main",
  "default",
  "app",
  "user",
  "some",
  "extra",
  "another",
  "separate",
  "blank",
  "empty",
  "web",
  "page",
  "webpage",
]);

const CONCRETE_PAGE_CONTENT_RE =
  /\b(?:show|shows|display|displays|render|renders|list|lists|table|form|button|chart|submit|upload|search|filter|edit|delete|create|manage|chat|profile|settings|dashboard|pricing|about|contact|checkout|billing|admin|login|register|signup|onboarding|analytics|feed|notifications?|messages?|orders?|users?|products?|invoices?|reports?|home|landing|overview|account|workspace)\b/i;

function hasSpecificWebPageTargetOrDetails(
  combinedUserText: string,
  pageHint: string,
): boolean {
  if (extractExplicitRoute(combinedUserText)) return true;
  const candidateName =
    extractCandidatePageName(combinedUserText) ||
    extractCandidatePageName(pageHint);
  if (candidateName) {
    const tokens = candidateName
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t && !GENERIC_PAGE_NOISE_WORDS.has(t));
    if (tokens.length > 0) return true;
  }
  return CONCRETE_PAGE_CONTENT_RE.test(combinedUserText);
}

function resolveTargetWebAppFromTexts(
  webApps: ExistingCanvasWebAppInfo[],
  combinedUserText: string,
  latestText: string,
): ExistingCanvasWebAppInfo | undefined {
  if (webApps.length === 0) return undefined;
  if (webApps.length === 1) return webApps[0];

  const matchInText = (text: string): ExistingCanvasWebAppInfo | undefined => {
    const lower = text.toLowerCase();
    const byId = webApps.find((app) => lower.includes(app.id.toLowerCase()));
    if (byId) return byId;

    const scored: Array<{ app: ExistingCanvasWebAppInfo; score: number }> = [];
    const textSlug = normalizeComponentSlug(text, ["web", "webapp", "app", "portal", "site"]);
    for (const app of webApps) {
      const candidates = [app.label, app.appSlug].filter(
        (v): v is string => Boolean(v && v.trim()),
      );
      let best = 0;
      for (const raw of candidates) {
        const cleanLower = raw.trim().toLowerCase();
        if (cleanLower.length >= 3 && lower.includes(cleanLower)) {
          best = Math.max(best, 100);
        }
        const slug = normalizeComponentSlug(raw, ["web", "webapp", "app", "portal", "site"]);
        if (slug && textSlug) {
          best = Math.max(
            best,
            scoreNameSimilarity(slug, textSlug, { allowTokenAndPrefix: true }),
          );
        }
      }
      if (best >= ALGO_MATCH_THRESHOLD) {
        scored.push({ app, score: best });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    if (scored.length === 1) return scored[0]!.app;
    if (scored.length >= 2 && scored[0]!.score > scored[1]!.score) {
      return scored[0]!.app;
    }
    return undefined;
  };

  return matchInText(latestText) ?? matchInText(combinedUserText);
}

function filterPagesForWebApp(
  allPages: ExistingCanvasWebPageInfo[],
  targetWebAppId?: string,
): ExistingCanvasWebPageInfo[] {
  if (!targetWebAppId || !allPages.some((p) => Boolean(p.webAppId))) {
    return allPages;
  }
  return allPages.filter((p) => p.webAppId === targetWebAppId || !p.webAppId);
}

function findShortlistedWebPagesStep1(
  pageHint: string,
  latestText: string,
  canvasStateContext?: string,
  isFollowUp?: boolean,
  targetWebAppId?: string,
): Array<{ page: ExistingCanvasWebPageInfo; algoScore: number }> {
  const existingPages = filterPagesForWebApp(
    parseExistingWebPagesFromContext(canvasStateContext),
    targetWebAppId,
  );
  if (existingPages.length === 0) return [];

  const latestRoute = extractExplicitRoute(latestText);
  if (latestRoute) {
    const exact = existingPages.find((p) => p.route === latestRoute);
    if (exact) return [{ page: exact, algoScore: 100 }];
    // If user explicitly proposed a brand-new route (after a conflict or with explicit
    // separate/template phrasing like "based on @demo-page"), allow that distinct route.
    if (isFollowUp || EXPLICIT_SEPARATE_PAGE_RE.test(latestText)) return [];
  }

  const hintRoute = !latestRoute ? extractExplicitRoute(pageHint) : undefined;
  const candidateSlug = (() => {
    const rawRoute = latestRoute ?? hintRoute;
    if (rawRoute) return normalizeComponentSlug(rawRoute);
    const candidateName = extractCandidatePageName(pageHint);
    return candidateName ? normalizeComponentSlug(candidateName) : "";
  })();

  const matches: Array<{ page: ExistingCanvasWebPageInfo; algoScore: number }> = [];
  for (const p of existingPages) {
    if (hintRoute && p.route === hintRoute) {
      matches.push({ page: p, algoScore: 100 });
      continue;
    }
    if (!candidateSlug) continue;
    const routeSlug = normalizeComponentSlug(p.route);
    const labelSlug = normalizeComponentSlug(p.label);
    const score = Math.max(
      scoreNameSimilarity(candidateSlug, routeSlug, { allowTokenAndPrefix: true }),
      scoreNameSimilarity(candidateSlug, labelSlug, { allowTokenAndPrefix: true }),
    );
    if (score >= ALGO_MATCH_THRESHOLD) {
      matches.push({ page: p, algoScore: score });
    }
  }

  return matches.sort((a, b) => b.algoScore - a.algoScore);
}

function findMatchingExistingWebPage(
  pageHint: string,
  latestText: string,
  canvasStateContext?: string,
  isFollowUp?: boolean,
  targetWebAppId?: string,
):
  | { page: ExistingCanvasWebPageInfo; matchKind: "exact" | "similar"; algoScore: number }
  | undefined {
  const shortlisted = findShortlistedWebPagesStep1(
    pageHint,
    latestText,
    canvasStateContext,
    isFollowUp,
    targetWebAppId,
  );
  const top = shortlisted[0];
  if (!top) return undefined;
  return {
    page: top.page,
    algoScore: top.algoScore,
    matchKind: top.algoScore >= 100 ? "exact" : "similar",
  };
}

const UPDATE_EXISTING_PAGE_RE =
  /\b(?:update|modify|edit|reuse|extend|keep|change)\s+(?:the\s+)?(?:existing|current|that|this|same)\b|\b(?:update\s+it|modify\s+it|edit\s+it|overwrite\s+it|use\s+(?:the\s+)?existing|add\s+(?:it|actions?|sections?)\s+to\s+(?:the\s+)?existing)\b/i;

function resolveWebPageVisibilityAndDetails(params: {
  combinedUserText: string;
  latestText: string;
  prevAiText: string;
  pageHint: string;
  isFollowUp: boolean;
  targetWebApp?: ExistingCanvasWebAppInfo;
  noWebAppExists?: boolean;
}): WebPageAdditionAnalysis {
  const {
    combinedUserText,
    latestText,
    prevAiText,
    pageHint,
    isFollowUp,
    targetWebApp,
    noWebAppExists,
  } = params;

  let visibility: "public" | "private" | "unknown" = "unknown";
  if (isFollowUp && PUBLIC_SIGNAL_RE.test(latestText) && !PRIVATE_SIGNAL_RE.test(latestText)) {
    visibility = "public";
  } else if (
    isFollowUp &&
    PRIVATE_SIGNAL_RE.test(latestText) &&
    !PUBLIC_SIGNAL_RE.test(latestText)
  ) {
    visibility = "private";
  } else if (PRIVATE_SIGNAL_RE.test(combinedUserText)) {
    visibility = "private";
  } else if (PUBLIC_SIGNAL_RE.test(combinedUserText)) {
    visibility = "public";
  }

  if (visibility === "unknown") {
    return {
      status: "needs_visibility",
      pageHint,
      targetWebApp,
      noWebAppExists,
    };
  }

  const hasSpecificDetails = hasSpecificWebPageTargetOrDetails(
    combinedUserText,
    pageHint,
  );

  if (visibility === "public") {
    if (!hasSpecificDetails) {
      return {
        status: "needs_page_details",
        visibility: "public",
        suggestedAccessType: "public",
        accessControlSummary: "Public (no authentication required)",
        pageHint,
        targetWebApp,
        noWebAppExists,
      };
    }
    return {
      status: "ready",
      mode: "create",
      visibility: "public",
      suggestedAccessType: "public",
      accessControlSummary: "Public (no authentication required)",
      pageHint,
      targetWebApp,
      noWebAppExists,
    };
  }

  const prevAiAskedAccessControl = isWebPageAccessControlQuestion(prevAiText);
  const accessControl = resolveAccessControlFromText(
    combinedUserText,
    latestText,
    prevAiAskedAccessControl,
  );

  if (!accessControl.specified) {
    return {
      status: "needs_access_control",
      pageHint,
      targetWebApp,
      noWebAppExists,
    };
  }

  if (!hasSpecificDetails) {
    return {
      status: "needs_page_details",
      visibility: "private",
      suggestedAccessType: accessControl.suggestedAccessType,
      accessControlSummary: accessControl.summary,
      pageHint,
      targetWebApp,
      noWebAppExists,
    };
  }

  return {
    status: "ready",
    mode: "create",
    visibility: "private",
    suggestedAccessType: accessControl.suggestedAccessType,
    accessControlSummary: accessControl.summary,
    pageHint,
    targetWebApp,
    noWebAppExists,
  };
}

/**
 * Analyzes the current webpage-addition conversation turns to determine whether
 * the requested page already exists, or the assistant must ask (1) public vs
 * private, or (2) access control for a private page, or (3) can build/update it.
 */
function extractReferencedWebPageIds(
  referencedEntities?: readonly CanvasContextReference[],
): string[] {
  if (!referencedEntities || referencedEntities.length === 0) return [];
  const ids = new Set<string>();
  for (const ref of referencedEntities) {
    if (ref.kind === "node" && ref.nodeType === "webPage") {
      ids.add(ref.id);
    } else if (ref.kind === "subItem" && ref.parentNodeType === "webPage") {
      ids.add(ref.parentNodeId);
    }
  }
  return [...ids];
}

const EXPLICIT_SEPARATE_PAGE_RE =
  /\b(?:like|similar\s+to|based\s+on|inspired\s+by|mirror(?:ing)?|new\s+separate|separate\s+(?:page|route)|different\s+route|duplicate|clone|copy|second|another|v2|-v2)\b/i;

export function analyzeWebPageAdditionConversation(
  messages: BaseMessage[],
  canvasStateContext?: string,
  referencedEntities?: readonly CanvasContextReference[],
): WebPageAdditionAnalysis {
  let latestHumanIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.type === "human") {
      latestHumanIdx = i;
      break;
    }
  }
  if (latestHumanIdx === -1) return { status: "not_applicable" };

  const latestText = messageText(messages[latestHumanIdx]);
  let prevAiIdx = -1;
  for (let i = latestHumanIdx - 1; i >= 0; i--) {
    if (messages[i]?.type === "ai") {
      prevAiIdx = i;
      break;
    }
  }
  const prevAiText = prevAiIdx >= 0 ? messageText(messages[prevAiIdx]) : "";

  const isDirectAdd = isAddWebPageRequest(latestText);
  const isFollowUp =
    !isDirectAdd && isWebPageClarificationFollowUp(latestText, prevAiText);

  if (!isDirectAdd && !isFollowUp) {
    return { status: "not_applicable" };
  }

  // Collect the active webpage-addition exchange turns backwards
  const exchangeHumanTexts: string[] = [latestText];
  if (isFollowUp) {
    let cursor = prevAiIdx - 1;
    let steps = 0;
    while (cursor >= 0 && steps < 6) {
      const msg = messages[cursor];
      if (!msg) break;
      if (msg.type === "human") {
        const text = messageText(msg);
        exchangeHumanTexts.unshift(text);
        if (isAddWebPageRequest(text)) {
          break;
        }
        let priorAiText = "";
        for (let j = cursor - 1; j >= 0; j--) {
          if (messages[j]?.type === "ai") {
            priorAiText = messageText(messages[j]);
            break;
          }
        }
        if (!isWebPageAccessClarificationPrompt(priorAiText)) {
          break;
        }
      }
      cursor -= 1;
      steps += 1;
    }
  }

  const combinedUserText = exchangeHumanTexts.join("\n");
  const pageHint = exchangeHumanTexts[0] || latestText;
  if (isFollowUp && !isAddWebPageRequest(pageHint)) {
    return { status: "not_applicable" };
  }
  const webApps = parseExistingWebAppsFromContext(canvasStateContext);
  const noWebAppExists = webApps.length === 0;
  const targetWebApp = resolveTargetWebAppFromTexts(
    webApps,
    combinedUserText,
    latestText,
  );
  if (webApps.length >= 2 && !targetWebApp) {
    return {
      status: "needs_webapp_selection",
      pageHint,
      webApps,
    };
  }

  const prevAiAskedConflict = isWebPageExistingConflictQuestion(prevAiText);
  const existingResult = findMatchingExistingWebPage(
    pageHint,
    latestText,
    canvasStateContext,
    isFollowUp || prevAiAskedConflict,
    webApps.length >= 2 ? targetWebApp?.id : undefined,
  );
  const existingMatch = existingResult?.page;

  const referencedWebPageIds = extractReferencedWebPageIds(referencedEntities);
  const explicitlyWantsSeparatePage = EXPLICIT_SEPARATE_PAGE_RE.test(combinedUserText);

  const wantsUpdateExisting =
    UPDATE_EXISTING_PAGE_RE.test(combinedUserText) ||
    (!explicitlyWantsSeparatePage &&
      Boolean(existingMatch && referencedWebPageIds.includes(existingMatch.id))) ||
    (prevAiAskedConflict &&
      /\b(?:update|edit|modify|extend|reuse|same|existing)\b/i.test(latestText) &&
      !/\b(?:new|separate|different|another)\b/i.test(latestText));

  if (existingMatch && wantsUpdateExisting) {
    const existingVis =
      existingMatch.access && existingMatch.access !== "public"
        ? "private"
        : "public";
    const desiredVisibility = PRIVATE_SIGNAL_RE.test(latestText)
      ? "private"
      : PUBLIC_SIGNAL_RE.test(latestText)
        ? "public"
        : existingVis;
    const accessType = (
      existingMatch.access === "role-gated" ||
      existingMatch.access === "org-gated" ||
      existingMatch.access === "payment-gated"
        ? existingMatch.access
        : desiredVisibility
    ) as WebpageAccessType;
    return {
      status: "ready",
      mode: "update_existing",
      existingPage: existingMatch,
      visibility: desiredVisibility,
      suggestedAccessType: accessType,
      accessControlSummary: `Update existing page ${existingMatch.route}`,
      pageHint,
      targetWebApp,
      noWebAppExists,
    };
  }

  const hasDifferentRouteInFollowUp =
    isFollowUp &&
    Boolean(extractExplicitRoute(latestText)) &&
    !existingMatch;

  if (existingMatch && !hasDifferentRouteInFollowUp) {
    return {
      status: "existing_page_conflict",
      matchKind: existingResult?.matchKind,
      pageHint,
      existingPage: existingMatch,
      targetWebApp,
      noWebAppExists,
    };
  }

  return resolveWebPageVisibilityAndDetails({
    combinedUserText,
    latestText,
    prevAiText,
    pageHint,
    isFollowUp,
    targetWebApp,
    noWebAppExists,
  });
}

function resolveWebPageNewFlow(
  messages: BaseMessage[],
  latestHumanIdx: number,
  prevAiIdx: number,
  latestText: string,
  prevAiText: string,
  pageHint: string,
  isFollowUp: boolean,
  targetWebApp?: ExistingCanvasWebAppInfo,
  noWebAppExists?: boolean,
): WebPageAdditionAnalysis {
  const exchangeHumanTexts: string[] = [latestText];
  if (isFollowUp) {
    let cursor = prevAiIdx - 1;
    let steps = 0;
    while (cursor >= 0 && steps < 6) {
      const msg = messages[cursor];
      if (!msg) break;
      if (msg.type === "human") {
        const text = messageText(msg);
        exchangeHumanTexts.unshift(text);
        if (isAddWebPageRequest(text)) break;
        let priorAiText = "";
        for (let j = cursor - 1; j >= 0; j--) {
          if (messages[j]?.type === "ai") {
            priorAiText = messageText(messages[j]);
            break;
          }
        }
        if (!isWebPageAccessClarificationPrompt(priorAiText)) break;
      }
      cursor -= 1;
      steps += 1;
    }
  }
  const combinedUserText = exchangeHumanTexts.join("\n");
  return resolveWebPageVisibilityAndDetails({
    combinedUserText,
    latestText,
    prevAiText,
    pageHint,
    isFollowUp,
    targetWebApp,
    noWebAppExists,
  });
}

/**
 * 2-step webpage similarity pipeline:
 * Step 1: Algorithmic pattern match (`scoreNameSimilarity >= 50%`).
 * Step 2: Push only `>= 50%` shortlisted page(s) to AI; if AI similarity > 50%,
 *         ask the user for clarity; if <= 50%, treat as a new webpage.
 */
export async function analyzeWebPageAdditionConversationWithAI(
  messages: BaseMessage[],
  canvasStateContext?: string,
  llm?: SupportedChatModel,
  referencedEntities?: readonly CanvasContextReference[],
): Promise<WebPageAdditionAnalysis> {
  const deterministic = analyzeWebPageAdditionConversation(
    messages,
    canvasStateContext,
    referencedEntities,
  );
  if (
    !llm ||
    deterministic.status === "not_applicable" ||
    deterministic.status === "needs_webapp_selection"
  ) {
    return deterministic;
  }
  if (deterministic.status === "ready" && deterministic.mode === "update_existing") {
    return deterministic;
  }

  const webApps = parseExistingWebAppsFromContext(canvasStateContext);
  const targetWebApp =
    "targetWebApp" in deterministic ? deterministic.targetWebApp : undefined;
  const noWebAppExists = webApps.length === 0;
  const allPages = parseExistingWebPagesFromContext(canvasStateContext);
  const existingPages =
    webApps.length >= 2 && targetWebApp
      ? filterPagesForWebApp(allPages, targetWebApp.id)
      : allPages;
  if (existingPages.length === 0) return deterministic;

  let latestHumanIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.type === "human") {
      latestHumanIdx = i;
      break;
    }
  }
  if (latestHumanIdx === -1) return deterministic;

  const latestText = messageText(messages[latestHumanIdx]);
  let prevAiIdx = -1;
  for (let i = latestHumanIdx - 1; i >= 0; i--) {
    if (messages[i]?.type === "ai") {
      prevAiIdx = i;
      break;
    }
  }
  const prevAiText = prevAiIdx >= 0 ? messageText(messages[prevAiIdx]) : "";

  const prevWasVisibility = isWebPageVisibilityQuestion(prevAiText);
  const prevWasAccess = isWebPageAccessControlQuestion(prevAiText);
  const prevWasConflict = isWebPageExistingConflictQuestion(prevAiText);
  const prevWasDetails = isWebPageDetailsQuestion(prevAiText);
  if (prevWasVisibility || prevWasAccess || prevWasDetails) return deterministic;
  if (prevWasConflict && extractExplicitRoute(latestText)) return deterministic;
  if (deterministic.status === "ready" && deterministic.mode === "update_existing") {
    return deterministic;
  }

  const isDirectAdd = isAddWebPageRequest(latestText);
  const isFollowUp =
    !isDirectAdd && isWebPageClarificationFollowUp(latestText, prevAiText);
  const pageHint =
    deterministic.status === "existing_page_conflict" ||
    deterministic.status === "needs_visibility" ||
    deterministic.status === "needs_access_control" ||
    deterministic.status === "needs_page_details" ||
    deterministic.status === "ready"
      ? deterministic.pageHint
      : latestText;

  // Step 1: algorithmic pattern matching (>= 50%)
  const shortlisted = findShortlistedWebPagesStep1(
    pageHint,
    latestText,
    canvasStateContext,
    isFollowUp || prevWasConflict,
    webApps.length >= 2 ? targetWebApp?.id : undefined,
  );
  if (shortlisted.length === 0) {
    // Below 50% algorithmic match everywhere -> treat directly as a new webpage (zero AI calls)
    if (deterministic.status === "existing_page_conflict") {
      return resolveWebPageNewFlow(
        messages,
        latestHumanIdx,
        prevAiIdx,
        latestText,
        prevAiText,
        pageHint,
        isFollowUp,
        targetWebApp,
        noWebAppExists,
      );
    }
    return deterministic;
  }

  // Step 2: push only Step-1 >= 50% matching page(s) + user request to AI
  const step2Candidates: SemanticMatchCandidate[] = shortlisted.map((s) => ({
    id: s.page.id,
    type: "webPage",
    label: s.page.label,
    detail: `route=${s.page.route}${s.page.access ? `, access=${s.page.access}` : ""}`,
    algoScore: s.algoScore,
  }));

  const decision = await resolveSemanticComponentMatchWithAI({
    llm,
    requestedKind: "webPage",
    userHint: pageHint,
    latestText,
    prevAiText: prevWasConflict ? prevAiText : undefined,
    candidates: step2Candidates,
  });

  if (!decision) return deterministic;

  if (decision.intent === "update_existing") {
    const matchedPage =
      existingPages.find((p) => p.id === decision.matchedCandidateId) ??
      shortlisted[0]!.page;
    const existingVis =
      matchedPage.access && matchedPage.access !== "public" ? "private" : "public";
    const desiredVisibility = PRIVATE_SIGNAL_RE.test(latestText)
      ? "private"
      : PUBLIC_SIGNAL_RE.test(latestText)
        ? "public"
        : existingVis;
    return {
      status: "ready",
      mode: "update_existing",
      existingPage: matchedPage,
      visibility: desiredVisibility,
      suggestedAccessType:
        matchedPage.access === "role-gated" ||
        matchedPage.access === "org-gated" ||
        matchedPage.access === "payment-gated"
          ? (matchedPage.access as WebpageAccessType)
          : desiredVisibility,
      accessControlSummary: `Update existing page ${matchedPage.route}`,
      pageHint,
      targetWebApp,
      noWebAppExists,
    };
  }

  // Strictly > 50% similarity -> ask for clarity
  if (decision.similarityPercent > 50 && decision.matchedCandidateId) {
    const matchedPage = existingPages.find(
      (p) => p.id === decision.matchedCandidateId,
    );
    if (matchedPage) {
      return {
        status: "existing_page_conflict",
        matchKind: decision.similarityPercent >= 90 ? "exact" : "similar",
        pageHint,
        existingPage: matchedPage,
        similarityPercent: decision.similarityPercent,
        reason: decision.reason || undefined,
        targetWebApp,
        noWebAppExists,
      };
    }
  }

  // <= 50% similarity -> treat as a new webpage
  return resolveWebPageNewFlow(
    messages,
    latestHumanIdx,
    prevAiIdx,
    latestText,
    prevAiText,
    pageHint,
    isFollowUp,
    targetWebApp,
    noWebAppExists,
  );
}

function summarizeCanvasAuthForWebPagePrompt(canvasStateContext?: string): string {
  if (!hasLiveCanvasState(canvasStateContext)) {
    return "No existing Auth node on canvas yet.";
  }
  const text = canvasStateContext!;
  const hasAuth = /type:\s*`?auth`?/i.test(text);
  const hasPayments = /type:\s*`?payments`?/i.test(text);
  const rbacMatch = text.match(/rbac[^,\n]*roles[=:]\s*\[?([^\]\n]+)/i);
  const orgMatch = text.match(/organization[^,\n]*enabled[=:]\s*true/i);
  const parts = [
    hasAuth
      ? "An Auth node is already configured on the canvas."
      : "No Auth node is on the canvas yet (auth protection will be wired if this page is private).",
  ];
  if (rbacMatch?.[1]) parts.push(`Existing RBAC roles: ${rbacMatch[1].trim()}`);
  if (orgMatch) parts.push("Organizations are enabled.");
  if (hasPayments) parts.push("A Payments node with subscription plans is configured.");
  return parts.join(" ");
}

export function buildWebPageClarificationPrompt(params: {
  analysis: Extract<
    WebPageAdditionAnalysis,
    {
      status:
        | "needs_webapp_selection"
        | "existing_page_conflict"
        | "needs_visibility"
        | "needs_access_control"
        | "needs_page_details";
    }
  >;
  canvasStateContext?: string;
}): string {
  const { analysis, canvasStateContext } = params;

  if (analysis.status === "needs_webapp_selection") {
    const appList = analysis.webApps
      .map(
        (app) =>
          `- **${app.label}** (\`id: ${app.id}\`${app.port ? `, port ${app.port}` : ""})`,
      )
      .join("\n");
    return `You are a concise Dezign2App assistant proposing a plan to add ONE webpage ("${analysis.pageHint}").
Multiple \`WebAppNode\`s exist on the canvas. Do NOT create any nodes yet and do NOT ask open-ended requirement questions.
Available WebApps:
${appList}

Draft a concrete **### Proposed Plan** picking the best-fit target WebApp (e.g. **${analysis.webApps[0]?.label ?? "Primary WebApp"}**), a recommended route, access (\`public\` or \`private\`), UI sections, and actions using sensible defaults.
Note briefly that they can switch the target WebApp or adjust any step, and end with: **Would you like me to proceed this way?**

Reply in plain markdown text only (must name the WebApps above, include \`### Proposed Plan\`, and include a \`?\`).`;
  }

  if (analysis.status === "existing_page_conflict") {
    const ep = analysis.existingPage;
    const reasonNote = analysis.reason ? ` (${analysis.reason})` : "";
    const intro =
      analysis.matchKind === "similar"
        ? `a **similar** webpage **${ep.label}** (\`${ep.route}\`, id=\`${ep.id}\`${ep.access ? `, access=${ep.access}` : ""})${reasonNote} is already on the canvas`
        : `a matching webpage **${ep.label}** (\`${ep.route}\`, id=\`${ep.id}\`${ep.access ? `, access=${ep.access}` : ""})${reasonNote} **already exists** on the canvas`;
    return `You are a concise Dezign2App assistant.
The user asked ("${analysis.pageHint}"), and ${intro}.
Do NOT create a duplicate page or modify anything yet, and do NOT bring up unrelated full-system specs.
1. State clearly that ${analysis.matchKind === "similar" ? "a similar webpage " : ""}\`${ep.route}\` (**${ep.label}**) already exists on the canvas${ep.access ? ` (${ep.access})` : ""}.
2. Propose a concrete **### Proposed Plan** recommending the best default (updating the existing \`${ep.route}\` page in place with the requested changes, while noting they can instead ask to create a separate route like \`${ep.route}-v2\`).
3. End with: **Would you like me to proceed this way?**

Reply in plain markdown text only (must mention that a same/similar page already exists, include \`### Proposed Plan\`, and include a \`?\`).`;
  }

  const missingWebAppNote = analysis.noWebAppExists
    ? "\nNote: No `WebAppNode` exists on the canvas yet — include creating a Next.js WebApp node in the plan."
    : "";
  const existingLayouts = parseExistingLayoutsFromContext(canvasStateContext);
  const layoutHintNote =
    existingLayouts.length === 0
      ? "\n- Optionally include adding a shared **section layout** (Topbar or Sidebar + persistent layout actions like Sign Out or `onMount` data loading) if appropriate."
      : "";

  if (analysis.status === "needs_visibility") {
    return `You are a concise Dezign2App assistant proposing a plan to add ONE specific **webpage** ("${analysis.pageHint}").
Do NOT create any nodes yet, and NEVER ask the user to supply detailed requirements (never ask *"What content/UI should it show?"* or *"Should it be public or private?"* without a proposed plan).
Instead, infer sensible defaults from "${analysis.pageHint}" and draft a concrete **### Proposed Plan**:
- Recommended **route & name** (e.g. inferred from "${analysis.pageHint}")
- Recommended visibility (**public** or **private** — explain why and note they can flip it)
- Planned **sections, UI controls, local hooks/state, and actions** (e.g. \`onMount\` load, forms/buttons, API calls)${layoutHintNote}${missingWebAppNote}
End with a short note inviting changes and the exact confirmation question: **Would you like me to proceed this way?**

Reply in plain markdown text only (must include the words \`public\`, \`private\`, \`webpage\`, \`### Proposed Plan\`, and a \`?\`).`;
  }

  if (analysis.status === "needs_page_details") {
    return `You are a concise Dezign2App assistant proposing a plan to add ONE specific **${analysis.visibility}** **webpage** ("${analysis.pageHint}").
Do NOT create any nodes yet, and NEVER ask the user to invent the route, UI, or actions from scratch.
Instead, infer sensible defaults from "${analysis.pageHint}" and draft a concrete **### Proposed Plan**:
- Recommended **route and page name** (e.g. \`/pricing\`, \`/analytics\`, \`/profile\`, or inferred from "${analysis.pageHint}")
- Planned **sections, UI components, local hooks/state, and user actions** (buttons, forms, API calls)${layoutHintNote}${missingWebAppNote}
End with a short note inviting adjustments and the exact confirmation question: **Would you like me to proceed this way?**

Reply in plain markdown text only (must mention \`route\`, \`webpage\`, \`### Proposed Plan\`, and include a \`?\`).`;
  }

  const authSummary = summarizeCanvasAuthForWebPagePrompt(canvasStateContext);

  return `You are a concise Dezign2App assistant proposing a plan to add ONE specific **private** webpage ("${analysis.pageHint}").
Do NOT create any nodes yet, and NEVER ask open-ended requirement questions or show a full-app discovery checklist.
Instead, draft a concrete **### Proposed Plan** using sensible defaults:
1. **Access control**: Recommend the best-fit access control for "${analysis.pageHint}" (e.g. **any signed-in user** by default, or **role-gated** / **org-gated** / **payment-gated** if implied), noting they can request a different tier.
2. **Route, UI & actions**: Propose a clean route/name, sections, UI components, local hooks/state, and actions (forms, buttons, API calls).${layoutHintNote}

Auth status on canvas: ${authSummary}${missingWebAppNote}
End with: **Would you like me to proceed this way?**

Reply in plain markdown text only (must include the phrase \`access control\`, \`### Proposed Plan\`, and a \`?\`).`;
}

function resolveTargetZoneFromText(
  combinedUserText: string,
  latestText: string,
  zones: ExistingCanvasWebAppZoneInfo[],
): ExistingCanvasWebAppZoneInfo | undefined {
  const tryMatch = (text: string): ExistingCanvasWebAppZoneInfo | undefined => {
    const lower = text.toLowerCase();
    for (const z of zones) {
      if (lower.includes(z.id.toLowerCase())) return z;
      if (z.name && z.name.trim().length >= 3 && lower.includes(z.name.trim().toLowerCase())) {
        return z;
      }
    }
    if (/\b(?:role[\s-]?gated|roles?)\b/i.test(text)) {
      return zones.find((z) => z.id === "roles" || /role/i.test(z.name || ""));
    }
    if (/\b(?:org[\s-]?gated|org(?:anization)?)\b/i.test(text)) {
      return zones.find((z) => z.id === "org" || /org/i.test(z.name || ""));
    }
    if (/\b(?:payment[\s-]?gated|billing|paid|subscription)\b/i.test(text)) {
      return zones.find((z) => z.id === "billing" || /billing|payment/i.test(z.name || ""));
    }
    if (PRIVATE_SIGNAL_RE.test(text) && !PUBLIC_SIGNAL_RE.test(text)) {
      return zones.find((z) => z.id === "private" || z.id === "zone-private" || z.accessType === "protected");
    }
    if (PUBLIC_SIGNAL_RE.test(text) && !PRIVATE_SIGNAL_RE.test(text)) {
      return zones.find((z) => z.id === "public" || z.id === "zone-public" || z.accessType === "public");
    }
    return undefined;
  };
  return tryMatch(latestText) ?? tryMatch(combinedUserText);
}

function resolveLayoutNavVariant(
  combinedUserText: string,
): "topbar" | "sidebar" | "both" | undefined {
  const hasTopbar = /\b(?:topbar|top\s*bar|navbar|nav\s*bar|header)\b/i.test(combinedUserText);
  const hasSidebar = /\b(?:sidebar|side\s*bar|side\s*nav)\b/i.test(combinedUserText);
  if (hasTopbar && hasSidebar) return "both";
  if (hasSidebar) return "sidebar";
  if (hasTopbar) return "topbar";
  return undefined;
}

export function analyzeZoneLayoutAdditionConversation(
  messages: BaseMessage[],
  canvasStateContext?: string,
): ZoneLayoutAdditionAnalysis {
  let latestHumanIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.type === "human") {
      latestHumanIdx = i;
      break;
    }
  }
  if (latestHumanIdx === -1) return { status: "not_applicable" };

  const latestText = messageText(messages[latestHumanIdx]);
  let prevAiIdx = -1;
  for (let i = latestHumanIdx - 1; i >= 0; i--) {
    if (messages[i]?.type === "ai") {
      prevAiIdx = i;
      break;
    }
  }
  const prevAiText = prevAiIdx >= 0 ? messageText(messages[prevAiIdx]) : "";

  const isDirectAddLayout = isAddZoneLayoutRequest(latestText);
  const isLayoutFollowUp =
    !isDirectAddLayout &&
    !isAddWebPageRequest(latestText) &&
    (isZoneLayoutDetailsQuestion(prevAiText) ||
      isZoneLayoutConflictQuestion(prevAiText) ||
      (isWebPageAppSelectionQuestion(prevAiText) && /\blayout\b/i.test(prevAiText))) &&
    isWebPageClarificationFollowUp(latestText, prevAiText);

  if (!isDirectAddLayout && !isLayoutFollowUp) {
    return { status: "not_applicable" };
  }

  const exchangeHumanTexts: string[] = [latestText];
  if (isLayoutFollowUp) {
    let cursor = prevAiIdx - 1;
    let steps = 0;
    while (cursor >= 0 && steps < 6) {
      const msg = messages[cursor];
      if (!msg) break;
      if (msg.type === "human") {
        const text = messageText(msg);
        exchangeHumanTexts.unshift(text);
        if (isAddZoneLayoutRequest(text)) break;
        let priorAiText = "";
        for (let j = cursor - 1; j >= 0; j--) {
          if (messages[j]?.type === "ai") {
            priorAiText = messageText(messages[j]);
            break;
          }
        }
        if (!isWebPageAccessClarificationPrompt(priorAiText)) break;
      }
      cursor -= 1;
      steps += 1;
    }
  }

  const combinedUserText = exchangeHumanTexts.join("\n");
  const pageHint = exchangeHumanTexts[0] || latestText;
  const webApps = parseExistingWebAppsFromContext(canvasStateContext);
  const noWebAppExists = webApps.length === 0;
  const targetWebApp = resolveTargetWebAppFromTexts(
    webApps,
    combinedUserText,
    latestText,
  );
  if (webApps.length >= 2 && !targetWebApp) {
    return {
      status: "needs_webapp_selection",
      pageHint,
      webApps,
    };
  }

  const availableZones: ExistingCanvasWebAppZoneInfo[] =
    targetWebApp?.zones && targetWebApp.zones.length > 0
      ? targetWebApp.zones
      : [
          { id: "public", name: "Public Section", accessType: "public" },
          { id: "private", name: "Private Section", accessType: "protected" },
        ];

  const matchedZone = resolveTargetZoneFromText(
    combinedUserText,
    latestText,
    availableZones,
  );
  if (!matchedZone) {
    return {
      status: "needs_layout_details",
      pageHint,
      targetWebApp,
      noWebAppExists,
      availableZones,
    };
  }

  const layouts = parseExistingLayoutsFromContext(canvasStateContext);
  const existingLayout = layouts.find(
    (l) =>
      l.zoneId.toLowerCase() === matchedZone.id.toLowerCase() &&
      (!targetWebApp || !l.webAppId || l.webAppId === targetWebApp.id),
  );
  const wantsUpdateExisting =
    UPDATE_EXISTING_PAGE_RE.test(combinedUserText) ||
    (isZoneLayoutConflictQuestion(prevAiText) &&
      /\b(?:update|edit|modify|extend|reuse|same|existing|add)\b/i.test(latestText));

  if (existingLayout && !wantsUpdateExisting) {
    return {
      status: "existing_layout_conflict",
      pageHint,
      existingLayout,
      targetZoneId: matchedZone.id,
      targetWebApp,
    };
  }

  const isProtectedZone =
    matchedZone.accessType === "protected" ||
    (matchedZone.id !== "public" && matchedZone.id !== "zone-public");

  return {
    status: "ready_layout",
    mode: existingLayout ? "update_existing" : "create",
    existingLayout,
    targetZoneId: matchedZone.id,
    isProtectedZone,
    layoutNavVariant: resolveLayoutNavVariant(combinedUserText),
    pageHint,
    targetWebApp,
    noWebAppExists,
  };
}

export function buildZoneLayoutClarificationPrompt(params: {
  analysis: Extract<
    ZoneLayoutAdditionAnalysis,
    { status: "needs_webapp_selection" | "needs_layout_details" | "existing_layout_conflict" }
  >;
}): string {
  const { analysis } = params;
  if (analysis.status === "needs_webapp_selection") {
    const appList = analysis.webApps
      .map(
        (app) =>
          `- **${app.label}** (\`id: ${app.id}\`${app.port ? `, port ${app.port}` : ""})`,
      )
      .join("\n");
    return `You are a concise Dezign2App assistant proposing a plan to configure ONE section **layout** ("${analysis.pageHint}").
Multiple \`WebAppNode\`s exist on the canvas:
${appList}
Do NOT create any nodes yet. Draft a concrete **### Proposed Plan** picking the best-fit WebApp, zone/section, navigation style (**Topbar** or **Sidebar**), and layout **actions/events** (e.g. Sign Out, \`onMount\` session fetch) using sensible defaults, note they can adjust any part, and end with: **Would you like me to proceed this way?**

Reply in plain markdown text only (must mention which WebApp, \`layout\`, \`### Proposed Plan\`, and include a \`?\`).`;
  }

  if (analysis.status === "existing_layout_conflict") {
    return `You are a concise Dezign2App assistant.
Zone \`${analysis.targetZoneId}\` already has a layout node (\`${analysis.existingLayout.id}\`) on the canvas.
Do NOT create a duplicate layout node yet.
1. State clearly that zone \`${analysis.targetZoneId}\` already has a layout (\`${analysis.existingLayout.id}\`).
2. Propose a concrete **### Proposed Plan** to **update the existing layout** with recommended Topbar/Sidebar navigation items or layout **actions/events** (like Sign Out or \`onMount\` fetches), noting they can request changes.
3. End with: **Would you like me to proceed this way?**

Reply in plain markdown text only (must mention that a layout already exists, include \`### Proposed Plan\`, and include a \`?\`).`;
  }

  const zoneList = analysis.availableZones
    .map(
      (z) =>
        `\`${z.name || z.id}\` (${z.accessType}${z.parentId ? `, nested under \`${z.parentId}\`` : ""})`,
    )
    .join(", ");
  const noAppNote = analysis.noWebAppExists
    ? "\nNote: No `WebAppNode` exists on the canvas yet — include creating a Next.js WebApp node in the plan."
    : "";

  return `You are a concise Dezign2App assistant proposing a plan to add ONE section **layout** ("${analysis.pageHint}").
Do NOT create any nodes yet, and NEVER ask open-ended requirement questions.
Available zones: ${zoneList}.${noAppNote}
Draft a concrete **### Proposed Plan** recommending:
- Which **zone** this layout should wrap (e.g. \`Private Section\` with **Sidebar** for authenticated app shell, or \`Public Section\` with **Topbar** for public pages)
- Navigation style (**Topbar** or **Sidebar** or both)
- Recommended layout **actions/events** (e.g. \`onMount\` session fetch, Sign Out button, \`SidebarActionButton\`)
Note briefly that they can ask to change the zone, nav style, or actions, and end with: **Would you like me to proceed this way?**

Reply in plain markdown text only (must mention \`layout\`, \`zone\`, \`Topbar\`/\`Sidebar\`, \`actions/events\`, \`### Proposed Plan\`, and include a \`?\`).`;
}
