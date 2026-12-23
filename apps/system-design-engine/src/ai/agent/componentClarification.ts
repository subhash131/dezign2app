import { BaseMessage } from "@langchain/core/messages";
import type { CanvasContextReference } from "@workspace/types";
import type { SupportedChatModel } from "../llmFactory";
import { hasLiveCanvasState } from "../prompts";
import { isAddWebPageRequest } from "./webpageClarification";
import {
  ALGO_MATCH_THRESHOLD,
  normalizeComponentSlug,
  scoreNameSimilarity,
  singularizeSlug,
  slugifyName,
} from "./nameSimilarity";
import {
  resolveSemanticComponentMatchWithAI,
  type SemanticMatchCandidate,
} from "./semanticNodeMatcher";
import { isAssistantDesignProposalMessage } from "./proposalConfirmation";

export interface ExistingCanvasEndpointInfo {
  id: string;
  serviceId: string;
  serviceLabel: string;
  method: string;
  route: string;
}

export interface ExistingCanvasNodeInfo {
  id: string;
  type: string;
  label: string;
  tableName?: string;
  storeName?: string;
  hookName?: string;
  functionName?: string;
  endpoints: ExistingCanvasEndpointInfo[];
}

export type EndpointVisibility = "public" | "protected" | "unknown";

export type DirectComponentConflictAnalysis =
  | { status: "not_applicable" }
  | {
    status: "existing_component_conflict";
    kind: "service" | "endpoint" | "entity" | "transformer" | "node";
    matchKind?: "exact" | "similar" | "existing_present";
    userHint: string;
    matchSummary: string;
    existingId: string;
    existingLabel: string;
    parentServiceId?: string;
    similarityPercent?: number;
    reason?: string;
  }
  | {
    status: "update_existing";
    kind: "service" | "endpoint" | "entity" | "transformer" | "node";
    userHint: string;
    existingId: string;
    existingLabel: string;
    parentServiceId?: string;
    similarityPercent?: number;
    reason?: string;
  }
  | {
    status: "needs_service_details";
    userHint: string;
    targetLabel?: string;
    needsDistinctName?: boolean;
  }
  | {
    status: "needs_transformer_details";
    userHint: string;
    targetLabel?: string;
    needsDistinctName?: boolean;
  }
  | {
    status: "needs_endpoint_details";
    userHint: string;
    missingVisibility: boolean;
    missingAction: boolean;
    knownVisibility: EndpointVisibility;
    method?: string;
    route?: string;
  }
  | {
    status: "needs_component_details";
    kind: "entity" | "node";
    nodeType?: string;
    userHint: string;
    existingLabel?: string;
  }
  | {
    status: "ready";
    kind: "service" | "endpoint" | "transformer";
    userHint: string;
    combinedDetails: string;
    targetLabel?: string;
    endpointVisibility?: "public" | "protected";
    accessControlSummary?: string;
    method?: string;
    route?: string;
  };

const WORKFLOW_COMMAND_RE =
  /^(?:Confirmed Design Input:|Confirmed Design Spec:|Approved Design Spec:|Approve (?:design|Schema|Nodes)|Execute Stage [123]:|Propose the |Revise current stage:)/i;

const PLAN_OR_WORKFLOW_TERM_RE =
  /\b(design\s*plan|design\s*spec|architecture\s*(?:plan|design|spec)|requirements?|discovery|revise\s+(?:the\s+)?(?:design|plan|spec)|from\s+scratch|entire\s+(?:app|system)|whole\s+(?:app|system))\b/i;

const ADD_ACTION_VERB_RE =
  /\b(?:add|create|insert|put|make|spin\s*up|set\s*up|build|need|want)\b/i;

const NON_ADD_EDIT_VERB_RE =
  /^(?:please\s+)?(?:update|edit|modify|patch|rename|change|remove|delete|drop|connect|wire|link|bind|attach|hook\s*up|disconnect|unwire|invoke|call|trigger)\b/i;

const PAGE_UI_SUBELEMENT_RE =
  /\b(?:page\s*section|ui\s*action|button|form|widget|modal|card)\b|\b(?:section|action|event|handler|field|api\s*call)\b[\s\S]{0,45}\b(?:on|to|in|for|inside)\s+(?:the\s+|this\s+|that\s+|a\s+)?(?:[^\s,;.!?]+\s+){0,4}(?:web\s*page|webpage|page|route|section)\b/i;

const GRAPH_WIRING_RE =
  /\b(?:invoke|call|trigger|hook\s*up|connect|wire|link|bind|attach|disconnect|unwire)\b[\s\S]{0,80}\b(?:web\s*page|webpage|page|endpoint|service|action)\b/i;

const PUBLIC_ENDPOINT_RE =
  /\b(?:public|unauthenticated|unsecured|open\s+to\s+(?:everyone|all|anyone)|no\s+(?:auth|login|token)|without\s+(?:auth|login|token|signing\s+in))\b/i;

const PROTECTED_ENDPOINT_RE =
  /\b(?:private|protected|authenticated|logged[\s-]?in|signed[\s-]?in|auth(?:entication)?\s+(?:required|protected|gated)|requires?\s+(?:auth|login|jwt|token|session)|jwt|bearer|role[\s-]?gated|rbac|org[\s-]?gated|payment[\s-]?gated|admin[\s-]?only|members?\s+only|subscribers?\s+only)\b/i;

const ENDPOINT_ACCESS_DETAIL_RE =
  /\b(?:any\s+(?:signed[\s-]?in|logged[\s-]?in|authenticated)\s+user|role[\s-]?gated|rbac|admin|moderator|editor|staff|manager|org[\s-]?gated|organization|tenant|owner|member|payment[\s-]?gated|paid|subscription|subscriber|plan|tier)\b/i;

const SERVICE_EXPLICIT_ENDPOINTS_RE =
  /\b(?:GET|POST|PUT|PATCH|DELETE)\s+\/\S+|\bendpoints?\s*[:=-]|\broutes?\s*[:=-]|\bno\s+(?:extra\s+)?endpoints?\b/i;

const SERVICE_CONFIG_OR_DEFAULTS_RE =
  /\b(?:use\s+defaults?|with\s+defaults?|default\s+(?:config|settings|setup|server|options)|defaults?\s+(?:are\s+)?fine|skip\s+config|no\s+extra\s+config|port\s*[:=]?\s*\d+|cors|allowed\s+origins?|rate[\s-]*limit|grpc|inter[\s-]?service|websocket|sse|express(?:\.js)?|fastapi|golang|next\.?js\s+api|env\s*(?:vars?|variables?)|consume\s+events?|publish\s+events?)\b/i;

const TRANSFORMER_PACKAGE_OR_REUSE_RE =
  /\b(?:npm|packages?|install|imports?|from\s+['"][^'"]+['"]|require\s*\(|built[\s-]?in|native|no\s+(?:external\s+)?packages?|no\s+deps?|no\s+dependencies|crypto\.randomUUID|reuse|existing\s+transformer|other\s+transformer)\b/i;

const TRANSFORMER_INPUT_VARS_RE =
  /\b(?:input\s*(?:vars?|variables?|schema|fields?|params?|parameters?)?|params?|parameters?|args?|arguments?|no\s+inputs?|zero[\s-]arg|takes?\s+nothing|empty\s+input)\b/i;

const TRANSFORMER_OUTPUT_VARS_RE =
  /\b(?:output\s*(?:vars?|variables?|schema|fields?|type)?|returns?|return\s*(?:vars?|variables?|type|schema|fields?|object|value))\b/i;

const TRANSFORMER_LOGIC_RE =
  /\b(?:logic|code|prompt|impl(?:ementation)?|behavior|algorithm|body)\b|\breturn\s+\{/i;

const TRANSFORMER_DETAIL_SIGNAL_RE = new RegExp(
  `(?:${TRANSFORMER_PACKAGE_OR_REUSE_RE.source}|${TRANSFORMER_INPUT_VARS_RE.source}|${TRANSFORMER_OUTPUT_VARS_RE.source}|${TRANSFORMER_LOGIC_RE.source})`,
  "i",
);

const ENDPOINT_ACTION_VERB_RE =
  /\b(?:validat|verif|check|authenticat|authoriz|quer(?:y|ies)|fetch|select|find|list|paginat|creat|insert|save|writ|upsert|updat|patch|modif|delet|remov|calculat|aggregat|transform|hash|send|email|notify|publish|emit|enqueue|webhook|prox(?:y|ies)|call\s+\S+|stripe|creem|redis|cache|upload|download|s3|storage|langgraph|return|respond|redirect)\w*\b|\b(?:action|business\s*logic|pipeline|steps?|behavior|logic)\s*[:=-]/i;

const UPDATE_EXISTING_REPLY_RE =
  /\b(?:update|modify|edit|reuse|extend|keep|change|add\s+(?:to|it\s+to|endpoints?\s+to|columns?\s+to|topics?\s+to|buckets?\s+to))\s+(?:the\s+)?(?:existing|current|that|this|same)\b|\b(?:update\s+it|modify\s+it|edit\s+it|use\s+(?:the\s+)?existing|add\s+(?:to|on)\s+it|edit\s+existing)\b/i;

const CREATE_NEW_FROM_CONFLICT_RE =
  /\b(?:add|create|make)\s+(?:a\s+)?(?:new|separate|different|another)(?:\s+one|\s+(?:service|server|endpoint|table|entity|node))?\b|\b(?:new\s+one|separate\s+one|add\s+new|create\s+new)\b/i;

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
  return /<!--\s*MINI_DESIGN_CARD\s*-->/i.test(text);
}

function normalizeRoute(route: string): string {
  const clean = (route || "").trim().split("?")[0] || "/";
  if (clean === "/") return "/";
  return `/${clean.replace(/^\/+|\/+$/g, "").toLowerCase()}`;
}

function normalizeServiceSlug(text: string): string {
  return normalizeComponentSlug(text, ["handler", "worker", "handlers", "workers"]);
}

export function isExistingComponentConflictQuestion(aiText: string): boolean {
  const trimmed = aiText.trim();
  if (!trimmed || hasCardMarker(trimmed) || !trimmed.includes("?")) return false;
  return (
    (/\balready\s+(?:exists?|on\s+the\s+canvas)\b/i.test(trimmed) ||
      /\bsimilar\s+(?:service|server|endpoint|table|entity|node|component)\b/i.test(
        trimmed,
      )) &&
    /\b(?:service|server|endpoint|table|entity|transformer|database|redis|cache|kafka|storage|bucket|state\s*store|hook|auth|payments|email|langgraph|node|component)\b/i.test(
      trimmed,
    ) &&
    /\b(?:edit|update|existing|extend|different|separate|new)\b/i.test(trimmed)
  );
}

export function isServiceDetailsQuestion(aiText: string): boolean {
  const trimmed = aiText.trim();
  if (!trimmed || hasCardMarker(trimmed) || !trimmed.includes("?")) return false;
  if (isExistingComponentConflictQuestion(trimmed)) return false;
  return (
    /\b(?:service|server|microservice)\b/i.test(trimmed) &&
    (/\b(?:endpoints?|routes?)\b/i.test(trimmed) ||
      /\bserver\s*config\b/i.test(trimmed)) &&
    /\b(?:actions?|config|port|cors|rate\s*limit|framework|events?)\b/i.test(trimmed)
  );
}

export function isEndpointDetailsQuestion(aiText: string): boolean {
  const trimmed = aiText.trim();
  if (!trimmed || hasCardMarker(trimmed) || !trimmed.includes("?")) return false;
  if (isExistingComponentConflictQuestion(trimmed)) return false;
  if (/\b(?:web\s*page|webpage)\b/i.test(trimmed)) return false;
  return (
    (/\b(?:endpoint|route)\b/i.test(trimmed) ||
      /\b(?:GET|POST|PUT|PATCH|DELETE)\s+\/\S+/i.test(trimmed)) &&
    (/\b(?:protected|public)\b/i.test(trimmed) ||
      /\b(?:detailed?\s+action|step-by-step|business\s+logic|what\s+action)\b/i.test(
        trimmed,
      ))
  );
}

export function isDistinctComponentDetailsQuestion(aiText: string): boolean {
  const trimmed = aiText.trim();
  if (!trimmed || hasCardMarker(trimmed) || !trimmed.includes("?")) return false;
  if (isExistingComponentConflictQuestion(trimmed)) return false;
  return (
    /\bdistinct\s+(?:name|table|route)\b/i.test(trimmed) &&
    /\b(?:table|entity|database|db|kafka|redis|storage|bucket|state\s*store|hook|langgraph|node|component)\b/i.test(
      trimmed,
    )
  );
}

export function isTransformerDetailsQuestion(aiText: string): boolean {
  const trimmed = aiText.trim();
  if (!trimmed || hasCardMarker(trimmed) || !trimmed.includes("?")) return false;
  if (isExistingComponentConflictQuestion(trimmed)) return false;
  return (
    /\btransformer\b/i.test(trimmed) &&
    (/\b(?:external\s+packages?|npm\s+packages?|install|import\s+(?:a\s+)?function|reuse)\b/i.test(
      trimmed,
    ) ||
      /\b(?:input\s*(?:vars?|variables?)|output\s*(?:vars?|variables?))\b/i.test(
        trimmed,
      ))
  );
}

export function isComponentClarificationQuestion(aiText: string): boolean {
  if (isAssistantDesignProposalMessage(aiText)) {
    return false;
  }
  return (
    isExistingComponentConflictQuestion(aiText) ||
    isServiceDetailsQuestion(aiText) ||
    isEndpointDetailsQuestion(aiText) ||
    isTransformerDetailsQuestion(aiText) ||
    isDistinctComponentDetailsQuestion(aiText)
  );
}

export function isComponentClarificationFollowUp(
  latestUserText: string,
  prevAiText: string,
): boolean {
  const trimmed = latestUserText.trim();
  if (!trimmed || !prevAiText.trim()) return false;
  if (!isComponentClarificationQuestion(prevAiText)) return false;
  if (WORKFLOW_COMMAND_RE.test(trimmed) || PLAN_OR_WORKFLOW_TERM_RE.test(trimmed)) {
    return false;
  }
  if (CANCEL_OR_PIVOT_RE.test(trimmed)) return false;
  if (/^(?:hi|hello|hey|thanks?|thank\s+you|thx)[!.\s]*$/i.test(trimmed)) {
    return false;
  }
  const hasDomainSignal =
    PUBLIC_ENDPOINT_RE.test(trimmed) ||
    PROTECTED_ENDPOINT_RE.test(trimmed) ||
    SERVICE_EXPLICIT_ENDPOINTS_RE.test(trimmed) ||
    SERVICE_CONFIG_OR_DEFAULTS_RE.test(trimmed) ||
    TRANSFORMER_DETAIL_SIGNAL_RE.test(trimmed) ||
    ENDPOINT_ACTION_VERB_RE.test(trimmed) ||
    UPDATE_EXISTING_REPLY_RE.test(trimmed);
  const looksLikePureQuestion =
    trimmed.includes("?") &&
    /\b(?:what|why|how|list|show|explain)\b/i.test(trimmed) &&
    !hasDomainSignal;
  return !looksLikePureQuestion;
}

export const isExistingComponentConflictFollowUp = isComponentClarificationFollowUp;

export function parseExistingComponentsFromContext(
  canvasStateContext?: string,
): ExistingCanvasNodeInfo[] {
  if (!canvasStateContext || !hasLiveCanvasState(canvasStateContext)) return [];
  const lines = canvasStateContext.split(/\r?\n/);
  const result: ExistingCanvasNodeInfo[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const formattedMatch = line.match(
      /^-\s+\*\*(.+?)\*\*\s+\[id:\s*`?([^`,\]]+)`?,\s*type:\s*`?([^`\]]+)`?\]/i,
    );
    const serializedMatch = !formattedMatch
      ? line.match(/^-\s+\[([^\]]+)\]\s+id:\s*([^,]+),\s*label:\s*"([^"]*)"/i)
      : null;

    if (!formattedMatch && !serializedMatch) continue;

    const label = formattedMatch
      ? formattedMatch[1]!.trim()
      : serializedMatch![3]!.trim();
    const id = formattedMatch
      ? formattedMatch[2]!.trim()
      : serializedMatch![2]!.trim();
    const type = formattedMatch
      ? formattedMatch[3]!.trim()
      : serializedMatch![1]!.trim();

    const info: ExistingCanvasNodeInfo = {
      id,
      type,
      label: label || id,
      endpoints: [],
    };

    for (let j = i + 1; j < lines.length; j++) {
      const sub = lines[j] ?? "";
      if (!sub.trim() || sub.startsWith("- **") || /^-\s+\[/.test(sub) || sub.startsWith("###")) {
        break;
      }

      const tableMatch = sub.match(/\btable=([^\s,;]+)/i);
      if (tableMatch?.[1]) info.tableName = tableMatch[1].trim();

      const storeMatch = sub.match(/\b(?:storeName|store)=([^\s,;]+)/i);
      if (storeMatch?.[1]) info.storeName = storeMatch[1].trim();

      const hookMatch = sub.match(/\bhookName=([^\s,;]+)/i);
      if (hookMatch?.[1]) info.hookName = hookMatch[1].trim();

      const fnMatch = sub.match(/\bfn=([^\s,;]+)/i);
      if (fnMatch?.[1]) info.functionName = fnMatch[1].trim();

      // Format A (utils.ts): endpoints: POST /conversations(id="ep_1", ...); GET /health(...)
      const epsInlineMatch = sub.match(/^\s*endpoints:\s*(.+)$/i);
      if (epsInlineMatch?.[1]) {
        const epRegex =
          /\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+([^\s(]+)\(id="([^"]+)"/gi;
        let m: RegExpExecArray | null;
        while ((m = epRegex.exec(epsInlineMatch[1])) !== null) {
          info.endpoints.push({
            id: m[3]!,
            serviceId: id,
            serviceLabel: info.label,
            method: m[1]!.toUpperCase(),
            route: normalizeRoute(m[2]!),
          });
        }
      }

      // Format B (serializeCanvasForAI.ts): - POST /conversations id=ep_1 ...
      const epLineMatch = sub.match(
        /^\s*-\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\S+)\s+id=([^\s]+)/i,
      );
      if (epLineMatch) {
        info.endpoints.push({
          id: epLineMatch[3]!,
          serviceId: id,
          serviceLabel: info.label,
          method: epLineMatch[1]!.toUpperCase(),
          route: normalizeRoute(epLineMatch[2]!),
        });
      }
    }

    result.push(info);
  }

  return result;
}

type DetectedComponentTarget =
  | { kind: "endpoint"; method?: string; route?: string; nameSlug?: string }
  | { kind: "service"; nameSlug?: string; generic: boolean }
  | { kind: "transformer"; nameSlug?: string; generic: boolean }
  | { kind: "entity"; nameSlug?: string }
  | { kind: "node"; nodeType: string; nameSlug?: string; singleton: boolean };

function extractTargetFromAddPhrase(userText: string): DetectedComponentTarget | null {
  const trimmed = userText.trim();
  if (!trimmed) return null;
  if (WORKFLOW_COMMAND_RE.test(trimmed) || PLAN_OR_WORKFLOW_TERM_RE.test(trimmed)) {
    return null;
  }
  if (NON_ADD_EDIT_VERB_RE.test(trimmed)) return null;
  if (isAddWebPageRequest(trimmed)) return null;
  if (PAGE_UI_SUBELEMENT_RE.test(trimmed) || GRAPH_WIRING_RE.test(trimmed)) return null;
  if (!ADD_ACTION_VERB_RE.test(trimmed)) return null;

  const serviceMatch = trimmed.match(
    /\b(?:add|create|insert|put|make|spin\s*up|set\s*up|build|need|want)\b([\s\S]{0,50}?)\b(services?|servers?|microservices?|backends?)\b/i,
  );
  const endpointMatch = trimmed.match(
    /\b(?:add|create|insert|put|make|build|need|want)\b(?:\s+[^\s,;.!?]+){0,6}\s+(?:(?:api\s+)?endpoints?|(?:GET|POST|PUT|PATCH|DELETE)\s+\/\S+(?:\s+route)?|(?:api|backend)\s+routes?)\b/i,
  );
  const serviceEnd =
    serviceMatch && serviceMatch.index !== undefined
      ? serviceMatch.index + serviceMatch[0].length
      : Number.POSITIVE_INFINITY;
  const endpointEnd =
    endpointMatch && endpointMatch.index !== undefined
      ? endpointMatch.index + endpointMatch[0].length
      : Number.POSITIVE_INFINITY;

  // 1. Endpoint (wins if endpoint appears before service, e.g. "add POST /orders endpoint to Orders service")
  if (endpointMatch && endpointEnd <= serviceEnd) {
    const methodMatch = trimmed.match(/\b(GET|POST|PUT|PATCH|DELETE)\b/i);
    const routeMatch = trimmed.match(/(?:^|\s)(\/[a-z0-9_-]+(?:\/[a-z0-9_{}[\]:-]+)*)/i);
    const nameMatch = trimmed.match(
      /\b(?:add|create|insert|put|make|build|need|want)\b([\s\S]{0,45}?)\b(?:(?:api\s+)?endpoints?|routes?)\b/i,
    );
    const cleanedName = (nameMatch?.[1] || "")
      .replace(
        /\b(?:a|an|the|new|another|extra|custom|simple|basic|separate|public|private|protected|rest|api|get|post|put|patch|delete|for|to|on)\b/gi,
        " ",
      )
      .replace(/\s+/g, " ")
      .trim();
    return {
      kind: "endpoint",
      method: methodMatch?.[1]?.toUpperCase(),
      route: routeMatch?.[1] ? normalizeRoute(routeMatch[1]) : undefined,
      nameSlug:
        cleanedName && !cleanedName.startsWith("/")
          ? singularizeSlug(slugifyName(cleanedName))
          : undefined,
    };
  }

  // 2. Service / Server
  if (serviceMatch) {
    const rawMiddle = (serviceMatch[1] || "")
      .replace(
        /\b(?:a|an|the|new|another|extra|custom|simple|basic|separate|node|backend|rest|api|for|to|called|named)\b/gi,
        " ",
      )
      .replace(/\s+/g, " ")
      .trim();
    const afterClause = trimmed
      .slice((serviceMatch.index ?? 0) + serviceMatch[0].length)
      .trim();
    const forMatch = afterClause.match(
      /^(?:node\s+)?(?:for|called|named)\s+([a-z0-9_-]+(?:\s+[a-z0-9_-]+){0,2})/i,
    );
    const rawName = rawMiddle || forMatch?.[1] || "";
    const slug = rawName ? normalizeServiceSlug(rawName) : "";
    return {
      kind: "service",
      nameSlug: slug || undefined,
      generic: !slug,
    };
  }

  // 2b. TransformerNode
  const transformerMatch = trimmed.match(
    /\b(?:add|create|insert|put|make|spin\s*up|set\s*up|build|need|want)\b([\s\S]{0,40}?)\b(?:transformers?(?:\s*node)?|transformernode)\b(?:\s+(?:for|to|called|named)\s+([a-z0-9 _-]+?))?(?=$|[,.!?\n]|\s+(?:with|using|that|which|from|returning|inputs?|outputs?)\b)/i,
  );
  if (transformerMatch) {
    const rawPre = (transformerMatch[1] || "")
      .replace(
        /\b(?:a|an|the|new|another|extra|custom|simple|basic|separate|node|function|helper|for|to|called|named)\b/gi,
        " ",
      )
      .replace(/\s+/g, " ")
      .trim();
    const rawPost = (transformerMatch[2] || "")
      .replace(
        /\b(?:a|an|the|new|another|extra|custom|simple|basic|separate|node|function|helper|for|to|called|named)\b/gi,
        " ",
      )
      .replace(/\s+/g, " ")
      .trim();
    const rawName = rawPre || rawPost;
    const slug = rawName ? normalizeComponentSlug(rawName, ["transformer"]) : "";
    return {
      kind: "transformer",
      nameSlug: slug || undefined,
      generic: !slug,
    };
  }

  // 3. Entity / Table (including EntityNode)
  const entityMatch = trimmed.match(
    /\b(?:add|create|insert|put|make|build|need|want)\b([\s\S]{0,50}?)\b(?:tables?|entities(?:\s*node)?|entity(?:\s*node)?|entitynode|models?|schemas?)\b(?:\s+(?:for|called|named)\s+([a-z0-9 _-]+?))?(?=$|[,.!?\n]|\s+with\b)/i,
  );
  if (entityMatch) {
    const rawName = (entityMatch[2] || entityMatch[1] || "")
      .replace(
        /\b(?:a|an|the|new|another|extra|custom|simple|separate|db|database|postgres|sql|for|called|named|node)\b/gi,
        " ",
      )
      .replace(/\s+/g, " ")
      .trim();
    const slug = rawName ? normalizeComponentSlug(rawName) : "";
    return {
      kind: "entity",
      nameSlug: slug || undefined,
    };
  }

  // 4. Other canvas node types (WebAppNode, Kafka, DB node, Redis, Storage, StateStore, Hook, LangGraph, Auth, Payments, Email)
  const nodePatterns: Array<{
    re: RegExp;
    nodeType: string;
    singleton: boolean;
    noiseWords: readonly string[];
  }> = [
      { re: /\b(?:auth(?:\s*node)?|authnode|authentication|better\s*auth)\b/i, nodeType: "auth", singleton: true, noiseWords: ["auth", "authentication"] },
      { re: /\b(?:payments?(?:\s*node)?|payments?node|creem|billing\s*node)\b/i, nodeType: "payments", singleton: true, noiseWords: ["payment", "payments", "billing"] },
      { re: /\b(?:email(?:\s*node)?|emailnode|resend|mailbox\s*node)\b/i, nodeType: "email", singleton: true, noiseWords: ["email", "mailbox"] },
      { re: /\b(?:web\s*app(?:\s*node)?|webapp(?:\s*node)?|webappnode)\b/i, nodeType: "webApp", singleton: true, noiseWords: ["web", "webapp"] },
      { re: /\b(?:database(?:\s*node)?|db(?:\s*node)?|dbnode|postgres(?:ql)?|mongo(?:db)?)\b(?![\s-]*(?:ref|table))/i, nodeType: "database", singleton: false, noiseWords: ["db", "database", "postgres", "postgresql", "mongo", "mongodb", "sql"] },
      { re: /\b(?:redis(?:\s*node)?|cache(?:\s*node)?)\b(?![\s-]*ref)/i, nodeType: "redis_instance", singleton: false, noiseWords: ["redis", "cache", "instance"] },
      { re: /\b(?:kafka(?:\s*node)?|kafkanode|message\s*broker(?:\s*node)?)\b/i, nodeType: "kafka", singleton: false, noiseWords: ["kafka", "broker", "message", "queue"] },
      { re: /\b(?:storage(?:\s*node)?|storagenode|s3(?:\s*node)?|bucket)\b(?![\s-]*ref)/i, nodeType: "storage", singleton: false, noiseWords: ["storage", "s3", "bucket"] },
      { re: /\b(?:state\s*store(?:\s*node)?|zustand(?:\s*node)?)\b/i, nodeType: "state_store", singleton: false, noiseWords: ["state", "store", "zustand"] },
      { re: /\b(?:custom\s*hook(?:\s*node)?|hook(?:\s*node)?)\b/i, nodeType: "hook", singleton: false, noiseWords: ["custom", "hook"] },
      { re: /\b(?:langgraph(?:\s*agent|\s*node)?|ai\s*agent(?:\s*node)?)\b/i, nodeType: "langgraph", singleton: false, noiseWords: ["langgraph", "agent", "ai"] },
    ];

  for (const np of nodePatterns) {
    const m = trimmed.match(
      new RegExp(
        `\\b(?:add|create|insert|put|make|spin\\s*up|set\\s*up|build|need|want)\\b([\\s\\S]{0,40}?)${np.re.source}`,
        "i",
      ),
    );
    if (m) {
      const preName = (m[1] || "")
        .replace(/\b(?:a|an|the|new|another|extra|custom|simple|separate|for|called|named|node)\b/gi, " ")
        .replace(/\s+/g, " ")
        .trim();
      const afterClause = trimmed.slice((m.index ?? 0) + m[0].length).trim();
      const postMatch = afterClause.match(
        /^(?:node\s+)?(?:for|called|named)\s+([a-z0-9_-]+(?:\s+[a-z0-9_-]+){0,2})/i,
      );
      const rawName = preName || postMatch?.[1] || "";
      const slug = rawName ? normalizeComponentSlug(rawName, np.noiseWords) : "";
      return {
        kind: "node",
        nodeType: np.nodeType,
        nameSlug: slug || undefined,
        singleton: np.singleton,
      };
    }
  }

  return null;
}

function pickBestMatchingNode(
  requestedSlug: string,
  candidates: ExistingCanvasNodeInfo[],
  extraNoiseWords: readonly string[] = [],
): { node: ExistingCanvasNodeInfo; matchKind: "exact" | "similar" } | undefined {
  let bestNode: ExistingCanvasNodeInfo | undefined;
  let bestScore = 0;

  for (const node of candidates) {
    const names = [
      node.label,
      node.tableName,
      node.storeName,
      node.hookName,
      node.functionName,
    ].filter((v): v is string => Boolean(v && v.trim()));
    let nodeScore = 0;
    for (const raw of names) {
      const normalized = normalizeComponentSlug(raw, extraNoiseWords);
      const rawSlug = singularizeSlug(slugifyName(raw));
      nodeScore = Math.max(
        nodeScore,
        scoreNameSimilarity(requestedSlug, normalized, { allowTokenAndPrefix: true }),
        scoreNameSimilarity(requestedSlug, rawSlug, { allowTokenAndPrefix: true }),
      );
    }
    if (nodeScore > bestScore) {
      bestScore = nodeScore;
      bestNode = node;
    }
  }

  if (!bestNode || bestScore === 0) return undefined;
  return {
    node: bestNode,
    matchKind: bestScore >= 100 ? "exact" : "similar",
  };
}

function findMatchingExistingComponent(
  target: DetectedComponentTarget,
  existingNodes: ExistingCanvasNodeInfo[],
):
  | {
    kind: "service" | "endpoint" | "entity" | "transformer" | "node";
    matchKind: "exact" | "similar" | "existing_present";
    existingId: string;
    existingLabel: string;
    matchSummary: string;
    parentServiceId?: string;
  }
  | undefined {
  if (target.kind === "endpoint") {
    const allEndpoints = existingNodes.flatMap((n) => n.endpoints);
    let matched: ExistingCanvasEndpointInfo | undefined;
    let matchKind: "exact" | "similar" = "exact";

    if (target.route) {
      matched = allEndpoints.find(
        (ep) =>
          ep.route === target.route &&
          (!target.method || ep.method === target.method),
      );
      if (!matched) {
        const reqRouteSlug = normalizeComponentSlug(target.route, ["v1", "v2", "v3"]);
        let bestScore = 0;
        for (const ep of allEndpoints) {
          if (target.method && ep.method !== target.method) continue;
          const epRouteSlug = normalizeComponentSlug(ep.route, ["v1", "v2", "v3"]);
          const score = scoreNameSimilarity(reqRouteSlug, epRouteSlug, {
            allowTokenAndPrefix: true,
          });
          if (score > bestScore) {
            bestScore = score;
            matched = ep;
          }
        }
        if (matched && bestScore > 0) {
          matchKind = bestScore >= 100 ? "exact" : "similar";
        }
      }
    } else if (target.nameSlug) {
      let bestScore = 0;
      for (const ep of allEndpoints) {
        if (target.method && ep.method !== target.method) continue;
        const epSlug = normalizeComponentSlug(ep.route, ["v1", "v2", "v3"]);
        const score = scoreNameSimilarity(target.nameSlug, epSlug, {
          allowTokenAndPrefix: true,
        });
        if (score > bestScore) {
          bestScore = score;
          matched = ep;
        }
      }
      matchKind = bestScore >= 100 ? "exact" : "similar";
    }

    if (!matched) return undefined;
    return {
      kind: "endpoint",
      matchKind,
      existingId: matched.id,
      existingLabel: `${matched.method} ${matched.route}`,
      parentServiceId: matched.serviceId,
      matchSummary: `Endpoint \`${matched.method} ${matched.route}\` on **${matched.serviceLabel}** (\`${matched.serviceId}\`, endpointId=\`${matched.id}\`)`,
    };
  }

  if (target.kind === "service") {
    const services = existingNodes.filter((n) => n.type === "service");
    if (services.length === 0) return undefined;
    if (!target.nameSlug) {
      const first = services[0]!;
      return {
        kind: "service",
        matchKind: "existing_present",
        existingId: first.id,
        existingLabel: first.label,
        matchSummary: `Service **${first.label}** (\`${first.id}\`)`,
      };
    }
    const best = pickBestMatchingNode(target.nameSlug, services, ["handler", "worker"]);
    if (!best) return undefined;
    return {
      kind: "service",
      matchKind: best.matchKind,
      existingId: best.node.id,
      existingLabel: best.node.label,
      matchSummary: `Service **${best.node.label}** (\`${best.node.id}\`)`,
    };
  }

  if (target.kind === "entity") {
    const entities = existingNodes.filter(
      (n) => n.type === "entity" || n.type === "redis_schema",
    );
    if (entities.length === 0) return undefined;
    if (!target.nameSlug) {
      const first = entities[0]!;
      return {
        kind: "entity",
        matchKind: "existing_present",
        existingId: first.id,
        existingLabel: first.tableName || first.label,
        matchSummary: `Table **${first.tableName || first.label}** (\`${first.id}\`)`,
      };
    }
    const best = pickBestMatchingNode(target.nameSlug, entities, ["postgres", "sql"]);
    if (!best) return undefined;
    return {
      kind: "entity",
      matchKind: best.matchKind,
      existingId: best.node.id,
      existingLabel: best.node.tableName || best.node.label,
      matchSummary: `Table **${best.node.tableName || best.node.label}** (\`${best.node.id}\`)`,
    };
  }

  if (target.kind === "transformer") {
    const transformers = existingNodes.filter((n) => n.type === "transformer");
    if (transformers.length === 0) return undefined;
    if (!target.nameSlug) {
      const first = transformers[0]!;
      return {
        kind: "transformer",
        matchKind: "existing_present",
        existingId: first.id,
        existingLabel: first.functionName || first.label,
        matchSummary: `Transformer **${first.functionName || first.label}** (\`${first.id}\`)`,
      };
    }
    const best = pickBestMatchingNode(target.nameSlug, transformers, ["transformer"]);
    if (!best) return undefined;
    return {
      kind: "transformer",
      matchKind: best.matchKind,
      existingId: best.node.id,
      existingLabel: best.node.functionName || best.node.label,
      matchSummary: `Transformer **${best.node.functionName || best.node.label}** (\`${best.node.id}\`)`,
    };
  }

  const matchingTypeNodes = existingNodes.filter((n) => n.type === target.nodeType);
  if (matchingTypeNodes.length === 0) return undefined;
  if (target.singleton || !target.nameSlug) {
    const first = matchingTypeNodes[0]!;
    return {
      kind: "node",
      matchKind: target.singleton ? "exact" : "existing_present",
      existingId: first.id,
      existingLabel: first.label,
      matchSummary: `\`${first.type}\` node **${first.label}** (\`${first.id}\`)`,
    };
  }
  const best = pickBestMatchingNode(target.nameSlug, matchingTypeNodes);
  if (!best) return undefined;
  return {
    kind: "node",
    matchKind: best.matchKind,
    existingId: best.node.id,
    existingLabel: best.node.label,
    matchSummary: `\`${best.node.type}\` node **${best.node.label}** (\`${best.node.id}\`)`,
  };
}

function stripComponentAddBoilerplate(text: string): string {
  return text
    .replace(
      /\b(?:can\s+you\s+)?(?:please\s+)?(?:add|create|insert|put|make|spin\s*up|set\s*up|build|need|want)\b[\s\S]{0,60}?\b(?:api\s+)?(?:endpoints?|routes?|services?|servers?|microservices?|backends?)(?:\s+node)?\b(?:\s+(?:called|named)\s+["']?[^"'\n,;]+["']?)?/gi,
      " ",
    )
    .replace(/\b(?:GET|POST|PUT|PATCH|DELETE)\b/gi, " ")
    .replace(/(?:^|\s)\/[a-z0-9_{}[\]:/-]+/gi, " ")
    .replace(PUBLIC_ENDPOINT_RE, " ")
    .replace(PROTECTED_ENDPOINT_RE, " ")
    .replace(/\b(?:separate|different|new|another|one|for|on|to|with|a|an|the)\b/gi, " ")
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function collectComponentExchangeTexts(
  messages: BaseMessage[],
  latestHumanIdx: number,
  prevAiIdx: number,
): string[] {
  const exchange: string[] = [messageText(messages[latestHumanIdx])];
  if (!extractTargetFromAddPhrase(exchange[0]!)) {
    let cursor = prevAiIdx - 1;
    let steps = 0;
    while (cursor >= 0 && steps < 6) {
      const msg = messages[cursor];
      if (!msg) break;
      if (msg.type === "human") {
        const text = messageText(msg);
        exchange.unshift(text);
        if (extractTargetFromAddPhrase(text)) break;
        let priorAiText = "";
        for (let j = cursor - 1; j >= 0; j--) {
          if (messages[j]?.type === "ai") {
            priorAiText = messageText(messages[j]);
            break;
          }
        }
        if (!isComponentClarificationQuestion(priorAiText)) break;
      }
      cursor -= 1;
      steps += 1;
    }
  }
  return exchange;
}

function resolveEndpointClarificationState(
  exchangeTexts: string[],
  latestText: string,
  prevAiAskedEndpoint: boolean,
): {
  visibility: EndpointVisibility;
  accessSummary: string;
  hasDetailedAction: boolean;
} {
  const combined = exchangeTexts.join("\n");
  let visibility: EndpointVisibility = "unknown";
  if (PUBLIC_ENDPOINT_RE.test(latestText) && !PROTECTED_ENDPOINT_RE.test(latestText)) {
    visibility = "public";
  } else if (PROTECTED_ENDPOINT_RE.test(latestText) && !PUBLIC_ENDPOINT_RE.test(latestText)) {
    visibility = "protected";
  } else if (PROTECTED_ENDPOINT_RE.test(combined)) {
    visibility = "protected";
  } else if (PUBLIC_ENDPOINT_RE.test(combined)) {
    visibility = "public";
  }

  let accessSummary =
    visibility === "public"
      ? "Public (unauthenticated route, requireAuth: false)"
      : visibility === "protected"
        ? "Protected (authenticated route, requireAuth: true)"
        : "";
  if (visibility === "protected" && ENDPOINT_ACCESS_DETAIL_RE.test(combined)) {
    accessSummary = `Protected (${combined.replace(/\s+/g, " ").trim()})`;
  }

  const residualCombined = stripComponentAddBoilerplate(combined);
  const residualLatest = stripComponentAddBoilerplate(latestText);
  const hasRichVerb = ENDPOINT_ACTION_VERB_RE.test(residualCombined);
  const hasDetailedAction = prevAiAskedEndpoint
    ? hasRichVerb ||
    residualCombined.split(/\s+/).filter(Boolean).length >= 3 ||
    /\b(?:defaults?|simple|none|basic\s+200)\b/i.test(residualLatest)
    : hasRichVerb && residualCombined.split(/\s+/).filter(Boolean).length >= 3;

  return { visibility, accessSummary, hasDetailedAction };
}

function resolveServiceHasEnoughDetails(
  combinedText: string,
  prevAiAskedService: boolean,
): boolean {
  if (prevAiAskedService) return true;
  const hasEndpoints = SERVICE_EXPLICIT_ENDPOINTS_RE.test(combinedText);
  const hasConfig = SERVICE_CONFIG_OR_DEFAULTS_RE.test(combinedText);
  return hasEndpoints && hasConfig;
}

function resolveTransformerHasEnoughDetails(
  combinedText: string,
  prevAiAskedTransformer: boolean,
): boolean {
  if (prevAiAskedTransformer) return true;
  const hasPackageOrReuse = TRANSFORMER_PACKAGE_OR_REUSE_RE.test(combinedText);
  const hasInputs = TRANSFORMER_INPUT_VARS_RE.test(combinedText);
  const hasOutputs = TRANSFORMER_OUTPUT_VARS_RE.test(combinedText);
  const hasLogic = TRANSFORMER_LOGIC_RE.test(combinedText);
  return hasPackageOrReuse && hasInputs && hasOutputs && hasLogic;
}

/**
 * Checks whether a direct-edit component addition request matches an existing
 * canvas component OR needs feature/action/config clarification (for services
 * and endpoints) before modifying the canvas.
 */
const REFERENCE_AS_TEMPLATE_RE =
  /\b(?:like|similar\s+to|based\s+on|inspired\s+by|mirror(?:ing)?|clone|copy|v2|-v2|second|separate|different|another)\b/i;

function isTargetExplicitlyReferenced(
  matched: { kind: string; existingId: string; parentServiceId?: string },
  referencedEntities?: readonly CanvasContextReference[],
): boolean {
  if (!referencedEntities || referencedEntities.length === 0) return false;
  return referencedEntities.some((ref) => {
    if (ref.kind === "node") return ref.id === matched.existingId;
    if (ref.kind === "endpoint") {
      return (
        matched.kind === "endpoint" &&
        ref.id === matched.existingId &&
        (!matched.parentServiceId || ref.parentNodeId === matched.parentServiceId)
      );
    }
    if (ref.kind === "subItem") return ref.parentNodeId === matched.existingId;
    return false;
  });
}

export function analyzeDirectComponentConflict(
  messages: BaseMessage[],
  canvasStateContext?: string,
  referencedEntities?: readonly CanvasContextReference[],
): DirectComponentConflictAnalysis {
  const existingNodes = parseExistingComponentsFromContext(canvasStateContext);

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

  const directTarget = extractTargetFromAddPhrase(latestText);
  const isFollowUp =
    !directTarget && isComponentClarificationFollowUp(latestText, prevAiText);

  if (!directTarget && !isFollowUp) {
    return { status: "not_applicable" };
  }

  const exchangeTexts = collectComponentExchangeTexts(
    messages,
    latestHumanIdx,
    prevAiIdx,
  );
  const originalHint = exchangeTexts[0] || latestText;
  const combinedDetails = exchangeTexts.join("\n");
  const prevWasConflict = isExistingComponentConflictQuestion(prevAiText);
  const prevWasServiceQ = isServiceDetailsQuestion(prevAiText);
  const prevWasEndpointQ = isEndpointDetailsQuestion(prevAiText);
  const prevWasTransformerQ = isTransformerDetailsQuestion(prevAiText);
  const prevWasDistinctDetailsQ = isDistinctComponentDetailsQuestion(prevAiText);

  let effectiveTarget = directTarget ?? extractTargetFromAddPhrase(originalHint);
  if (!effectiveTarget) return { status: "not_applicable" };

  // Extract explicit distinct name/route/method OR "add a new one" intent chosen after a conflict prompt
  let resolvedSeparateFromConflict = false;
  let needsDistinctName = false;
  if (prevWasConflict && !directTarget) {
    const newRoute = latestText.match(/(?:^|\s)(\/[a-z0-9_-]+(?:\/[a-z0-9_{}[\]:-]+)*)/i)?.[1];
    const newMethod = latestText.match(/\b(GET|POST|PUT|PATCH|DELETE)\b/i)?.[1]?.toUpperCase();
    if (effectiveTarget.kind === "endpoint" && (newRoute || newMethod)) {
      effectiveTarget = {
        kind: "endpoint",
        method: newMethod ?? effectiveTarget.method,
        route: newRoute ? normalizeRoute(newRoute) : effectiveTarget.route,
      };
      resolvedSeparateFromConflict = true;
    } else if (
      /\b(?:new|separate|different|called|named|create|add)\b/i.test(latestText)
    ) {
      const explicitNameMatch = latestText.match(
        /\b(?:called|named|use|rename\s+to|make\s+it|call\s+it)\s+["']?([a-z0-9 _-]+)["']?/i,
      );
      const newSlug = explicitNameMatch?.[1]
        ? effectiveTarget.kind === "service"
          ? normalizeServiceSlug(explicitNameMatch[1])
          : normalizeComponentSlug(explicitNameMatch[1])
        : undefined;
      if (newSlug) {
        effectiveTarget = { ...effectiveTarget, nameSlug: newSlug } as DetectedComponentTarget;
        resolvedSeparateFromConflict = true;
      } else if (CREATE_NEW_FROM_CONFLICT_RE.test(latestText)) {
        resolvedSeparateFromConflict = true;
        needsDistinctName = true;
      }
    }
  }

  // 1. Existing-component conflict check (skipped if user is already answering follow-up details)
  const matched =
    !prevWasServiceQ &&
      !prevWasEndpointQ &&
      !prevWasTransformerQ &&
      !prevWasDistinctDetailsQ &&
      existingNodes.length > 0
      ? findMatchingExistingComponent(effectiveTarget, existingNodes)
      : undefined;

  if (matched) {
    const wantsUpdateExisting =
      UPDATE_EXISTING_REPLY_RE.test(latestText) ||
      (isTargetExplicitlyReferenced(matched, referencedEntities) &&
        !CREATE_NEW_FROM_CONFLICT_RE.test(combinedDetails) &&
        !REFERENCE_AS_TEMPLATE_RE.test(combinedDetails)) ||
      (prevWasConflict &&
        /\b(?:update|edit|modify|extend|reuse|same|existing)\b/i.test(latestText) &&
        !/\b(?:new|separate|different|another)\b/i.test(latestText));

    if (wantsUpdateExisting) {
      return {
        status: "update_existing",
        kind: matched.kind,
        userHint: combinedDetails,
        existingId: matched.existingId,
        existingLabel: matched.existingLabel,
        parentServiceId: matched.parentServiceId,
      };
    }

    if (!resolvedSeparateFromConflict) {
      return {
        status: "existing_component_conflict",
        kind: matched.kind,
        matchKind: matched.matchKind,
        userHint: originalHint,
        matchSummary: matched.matchSummary,
        existingId: matched.existingId,
        existingLabel: matched.existingLabel,
        parentServiceId: matched.parentServiceId,
      };
    }

    if (needsDistinctName && (effectiveTarget.kind === "entity" || effectiveTarget.kind === "node")) {
      return {
        status: "needs_component_details",
        kind: effectiveTarget.kind,
        nodeType: effectiveTarget.kind === "node" ? effectiveTarget.nodeType : "entity",
        userHint: combinedDetails,
        existingLabel: matched.existingLabel,
      };
    }
  }

  return resolveNewComponentFlow({
    target: effectiveTarget,
    originalHint,
    combinedDetails,
    exchangeTexts,
    latestText,
    prevWasServiceQ,
    prevWasEndpointQ,
    prevWasTransformerQ,
    prevWasDistinctDetailsQ,
    needsDistinctName,
  });
}

function buildCandidatesForTarget(
  target: DetectedComponentTarget,
  existingNodes: ExistingCanvasNodeInfo[],
): SemanticMatchCandidate[] {
  if (target.kind === "endpoint") {
    return existingNodes.flatMap((n) =>
      n.endpoints.map((ep) => ({
        id: ep.id,
        type: "endpoint",
        label: `${ep.method} ${ep.route}`,
        detail: `on service ${ep.serviceLabel} (serviceId=${ep.serviceId})`,
      })),
    );
  }
  if (target.kind === "service") {
    return existingNodes
      .filter((n) => n.type === "service")
      .map((s) => ({
        id: s.id,
        type: "service",
        label: s.label,
        detail:
          s.endpoints.length > 0
            ? `endpoints: ${s.endpoints.map((e) => `${e.method} ${e.route}`).join(", ")}`
            : undefined,
      }));
  }
  if (target.kind === "entity") {
    return existingNodes
      .filter((n) => n.type === "entity" || n.type === "redis_schema")
      .map((e) => ({
        id: e.id,
        type: e.type,
        label: e.tableName || e.label,
      }));
  }
  if (target.kind === "transformer") {
    return existingNodes
      .filter((n) => n.type === "transformer")
      .map((t) => ({
        id: t.id,
        type: t.type,
        label: t.functionName || t.label,
      }));
  }
  return existingNodes
    .filter((n) => n.type === target.nodeType)
    .map((n) => ({
      id: n.id,
      type: n.type,
      label: n.label,
    }));
}

function buildMatchedInfoFromCandidateId(
  candidateId: string,
  target: DetectedComponentTarget,
  existingNodes: ExistingCanvasNodeInfo[],
):
  | {
    kind: "service" | "endpoint" | "entity" | "transformer" | "node";
    existingId: string;
    existingLabel: string;
    matchSummary: string;
    parentServiceId?: string;
  }
  | undefined {
  if (target.kind === "endpoint") {
    for (const n of existingNodes) {
      const ep = n.endpoints.find((e) => e.id === candidateId);
      if (ep) {
        return {
          kind: "endpoint",
          existingId: ep.id,
          existingLabel: `${ep.method} ${ep.route}`,
          parentServiceId: ep.serviceId,
          matchSummary: `Endpoint \`${ep.method} ${ep.route}\` on **${ep.serviceLabel}** (\`${ep.serviceId}\`, endpointId=\`${ep.id}\`)`,
        };
      }
    }
    return undefined;
  }
  const node = existingNodes.find((n) => n.id === candidateId);
  if (!node) return undefined;
  if (node.type === "service") {
    return {
      kind: "service",
      existingId: node.id,
      existingLabel: node.label,
      matchSummary: `Service **${node.label}** (\`${node.id}\`)`,
    };
  }
  if (node.type === "entity" || node.type === "redis_schema") {
    const lbl = node.tableName || node.label;
    return {
      kind: "entity",
      existingId: node.id,
      existingLabel: lbl,
      matchSummary: `Table **${lbl}** (\`${node.id}\`)`,
    };
  }
  if (node.type === "transformer") {
    const lbl = node.functionName || node.label;
    return {
      kind: "transformer",
      existingId: node.id,
      existingLabel: lbl,
      matchSummary: `Transformer **${lbl}** (\`${node.id}\`)`,
    };
  }
  return {
    kind: "node",
    existingId: node.id,
    existingLabel: node.label,
    matchSummary: `\`${node.type}\` node **${node.label}** (\`${node.id}\`)`,
  };
}

/**
 * Step 1: scores all existing canvas nodes/endpoints using algorithmic pattern
 * matching (`scoreNameSimilarity`) and returns every candidate at >= 50%.
 */
function findShortlistedCandidatesStep1(
  target: DetectedComponentTarget,
  existingNodes: ExistingCanvasNodeInfo[],
): SemanticMatchCandidate[] {
  const results: SemanticMatchCandidate[] = [];

  if (target.kind === "endpoint") {
    const allEndpoints = existingNodes.flatMap((n) => n.endpoints);
    for (const ep of allEndpoints) {
      if (target.method && ep.method !== target.method) continue;
      let score = 0;
      if (target.route) {
        if (ep.route === target.route) {
          score = 100;
        } else {
          const reqRouteSlug = normalizeComponentSlug(target.route, ["v1", "v2", "v3"]);
          const epRouteSlug = normalizeComponentSlug(ep.route, ["v1", "v2", "v3"]);
          score = scoreNameSimilarity(reqRouteSlug, epRouteSlug, {
            allowTokenAndPrefix: true,
          });
        }
      } else if (target.nameSlug) {
        const epSlug = normalizeComponentSlug(ep.route, ["v1", "v2", "v3"]);
        score = scoreNameSimilarity(target.nameSlug, epSlug, {
          allowTokenAndPrefix: true,
        });
      }
      if (score >= ALGO_MATCH_THRESHOLD) {
        results.push({
          id: ep.id,
          type: "endpoint",
          label: `${ep.method} ${ep.route}`,
          detail: `on service ${ep.serviceLabel} (serviceId=${ep.serviceId})`,
          algoScore: score,
        });
      }
    }
    return results.sort((a, b) => (b.algoScore ?? 0) - (a.algoScore ?? 0));
  }

  if (target.kind === "service") {
    const services = existingNodes.filter((n) => n.type === "service");
    for (const s of services) {
      const score = !target.nameSlug
        ? 80
        : Math.max(
            scoreNameSimilarity(
              target.nameSlug,
              normalizeServiceSlug(s.label),
              { allowTokenAndPrefix: true },
            ),
            scoreNameSimilarity(
              target.nameSlug,
              singularizeSlug(slugifyName(s.label)),
              { allowTokenAndPrefix: true },
            ),
          );
      if (score >= ALGO_MATCH_THRESHOLD) {
        results.push({
          id: s.id,
          type: "service",
          label: s.label,
          detail:
            s.endpoints.length > 0
              ? `endpoints: ${s.endpoints.map((e) => `${e.method} ${e.route}`).join(", ")}`
              : undefined,
          algoScore: score,
        });
      }
    }
    return results.sort((a, b) => (b.algoScore ?? 0) - (a.algoScore ?? 0));
  }

  if (target.kind === "entity") {
    const entities = existingNodes.filter(
      (n) => n.type === "entity" || n.type === "redis_schema",
    );
    for (const e of entities) {
      const score = !target.nameSlug
        ? 80
        : Math.max(
            e.tableName
              ? scoreNameSimilarity(
                  target.nameSlug,
                  normalizeComponentSlug(e.tableName, ["postgres", "sql"]),
                  { allowTokenAndPrefix: true },
                )
              : 0,
            scoreNameSimilarity(
              target.nameSlug,
              normalizeComponentSlug(e.label, ["postgres", "sql"]),
              { allowTokenAndPrefix: true },
            ),
          );
      if (score >= ALGO_MATCH_THRESHOLD) {
        results.push({
          id: e.id,
          type: e.type,
          label: e.tableName || e.label,
          algoScore: score,
        });
      }
    }
    return results.sort((a, b) => (b.algoScore ?? 0) - (a.algoScore ?? 0));
  }

  const matchingTypeNodes = existingNodes.filter((n) =>
    target.kind === "transformer" ? n.type === "transformer" : n.type === target.nodeType,
  );
  for (const n of matchingTypeNodes) {
    let score = 0;
    if (target.kind === "node" && target.singleton) {
      score = 90;
    } else if (!target.nameSlug) {
      score = 80;
    } else {
      const names = [n.label, n.storeName, n.hookName, n.functionName].filter(
        (v): v is string => Boolean(v && v.trim()),
      );
      for (const raw of names) {
        score = Math.max(
          score,
          scoreNameSimilarity(target.nameSlug, normalizeComponentSlug(raw), {
            allowTokenAndPrefix: true,
          }),
          scoreNameSimilarity(
            target.nameSlug,
            singularizeSlug(slugifyName(raw)),
            { allowTokenAndPrefix: true },
          ),
        );
      }
    }
    if (score >= ALGO_MATCH_THRESHOLD) {
      results.push({
        id: n.id,
        type: n.type,
        label: n.label,
        algoScore: score,
      });
    }
  }
  return results.sort((a, b) => (b.algoScore ?? 0) - (a.algoScore ?? 0));
}

function resolveNewComponentFlow(params: {
  target: DetectedComponentTarget;
  originalHint: string;
  combinedDetails: string;
  exchangeTexts: string[];
  latestText: string;
  prevWasServiceQ: boolean;
  prevWasEndpointQ: boolean;
  prevWasTransformerQ?: boolean;
  prevWasDistinctDetailsQ?: boolean;
  overrideLabel?: string;
  overrideRoute?: string;
  needsDistinctName?: boolean;
}): DirectComponentConflictAnalysis {
  const { target, originalHint, combinedDetails, exchangeTexts, latestText } = params;
  if (target.kind === "service") {
    const explicitServiceName = latestText
      .match(/\b(?:called|named)\s+["']?([a-z0-9 _-]+)["']?/i)?.[1]
      ?.trim();
    const targetLabel =
      params.overrideLabel ||
      explicitServiceName ||
      (!params.needsDistinctName ? target.nameSlug : undefined);
    if (!resolveServiceHasEnoughDetails(combinedDetails, params.prevWasServiceQ)) {
      return {
        status: "needs_service_details",
        userHint: combinedDetails,
        targetLabel,
        needsDistinctName: params.needsDistinctName,
      };
    }
    return {
      status: "ready",
      kind: "service",
      userHint: originalHint,
      combinedDetails,
      targetLabel,
    };
  }

  if (target.kind === "endpoint") {
    const methodMatch = combinedDetails.match(/\b(GET|POST|PUT|PATCH|DELETE)\b/i);
    const routeMatch = combinedDetails.match(
      /(?:^|\s)(\/[a-z0-9_-]+(?:\/[a-z0-9_{}[\]:-]+)*)/i,
    );
    const resolvedMethod = target.method ?? methodMatch?.[1]?.toUpperCase();
    const resolvedRoute =
      params.overrideRoute ??
      target.route ??
      (routeMatch?.[1] ? normalizeRoute(routeMatch[1]) : undefined);

    const epState = resolveEndpointClarificationState(
      exchangeTexts,
      latestText,
      params.prevWasEndpointQ,
    );

    if (epState.visibility === "unknown" || !epState.hasDetailedAction) {
      return {
        status: "needs_endpoint_details",
        userHint: combinedDetails,
        missingVisibility: epState.visibility === "unknown",
        missingAction: !epState.hasDetailedAction,
        knownVisibility: epState.visibility,
        method: resolvedMethod,
        route: resolvedRoute,
      };
    }

    return {
      status: "ready",
      kind: "endpoint",
      userHint: originalHint,
      combinedDetails,
      endpointVisibility: epState.visibility,
      accessControlSummary: epState.accessSummary,
      method: resolvedMethod,
      route: resolvedRoute,
    };
  }

  if (target.kind === "transformer") {
    const explicitFnName = latestText
      .match(/\b(?:called|named)\s+["']?([a-z0-9 _-]+)["']?/i)?.[1]
      ?.trim();
    const targetLabel =
      params.overrideLabel ||
      explicitFnName ||
      (!params.needsDistinctName ? target.nameSlug : undefined);
    if (!resolveTransformerHasEnoughDetails(combinedDetails, Boolean(params.prevWasTransformerQ))) {
      return {
        status: "needs_transformer_details",
        userHint: combinedDetails,
        targetLabel,
        needsDistinctName: params.needsDistinctName,
      };
    }
    return {
      status: "ready",
      kind: "transformer",
      userHint: originalHint,
      combinedDetails,
      targetLabel,
    };
  }

  if (
    !params.prevWasDistinctDetailsQ &&
    (target.kind === "entity" || (target.kind === "node" && !target.singleton)) &&
    !target.nameSlug &&
    !params.overrideLabel &&
    !/\b(?:columns?|fields?|topics?|buckets?|steps?|called|named)\b/i.test(
      combinedDetails,
    )
  ) {
    return {
      status: "needs_component_details",
      kind: target.kind,
      nodeType: target.kind === "node" ? target.nodeType : "entity",
      userHint: combinedDetails,
    };
  }

  return { status: "not_applicable" };
}

/**
 * 2-step conflict & similarity analysis across all canvas node types:
 * Step 1: Algorithmic pattern match (`>= 50%` via `findShortlistedCandidatesStep1`).
 * Step 2: Push ONLY `>= 50%` matching node(s) + user request to AI;
 *         if AI similarity > 50%, ask for clarity; if <= 50%, treat as a new node.
 */
export async function analyzeDirectComponentConflictWithAI(
  messages: BaseMessage[],
  canvasStateContext?: string,
  llm?: SupportedChatModel,
  referencedEntities?: readonly CanvasContextReference[],
): Promise<DirectComponentConflictAnalysis> {
  const deterministic = analyzeDirectComponentConflict(
    messages,
    canvasStateContext,
    referencedEntities,
  );
  if (!llm) return deterministic;

  const existingNodes = parseExistingComponentsFromContext(canvasStateContext);
  if (existingNodes.length === 0) return deterministic;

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

  const directTarget = extractTargetFromAddPhrase(latestText);
  const isFollowUp =
    !directTarget && isComponentClarificationFollowUp(latestText, prevAiText);
  if (!directTarget && !isFollowUp) return deterministic;

  const exchangeTexts = collectComponentExchangeTexts(
    messages,
    latestHumanIdx,
    prevAiIdx,
  );
  const originalHint = exchangeTexts[0] || latestText;
  const combinedDetails = exchangeTexts.join("\n");
  const prevWasConflict = isExistingComponentConflictQuestion(prevAiText);
  const prevWasServiceQ = isServiceDetailsQuestion(prevAiText);
  const prevWasEndpointQ = isEndpointDetailsQuestion(prevAiText);
  const prevWasTransformerQ = isTransformerDetailsQuestion(prevAiText);
  const prevWasDistinctDetailsQ = isDistinctComponentDetailsQuestion(prevAiText);

  if (prevWasServiceQ || prevWasEndpointQ || prevWasTransformerQ || prevWasDistinctDetailsQ) {
    return deterministic;
  }

  let effectiveTarget = directTarget ?? extractTargetFromAddPhrase(originalHint);
  if (!effectiveTarget) return deterministic;

  if (deterministic.status === "update_existing") return deterministic;

  // Handle follow-up replies to a conflict prompt cleanly first
  if (prevWasConflict && !directTarget) {
    const newRoute = latestText.match(/(?:^|\s)(\/[a-z0-9_-]+(?:\/[a-z0-9_{}[\]:-]+)*)/i)?.[1];
    const newMethod = latestText.match(/\b(GET|POST|PUT|PATCH|DELETE)\b/i)?.[1]?.toUpperCase();
    if (effectiveTarget.kind === "endpoint" && (newRoute || newMethod)) {
      effectiveTarget = {
        kind: "endpoint",
        method: newMethod ?? effectiveTarget.method,
        route: newRoute ? normalizeRoute(newRoute) : effectiveTarget.route,
      };
    } else if (/\b(?:new|separate|different|called|named|create|add)\b/i.test(latestText)) {
      const explicitNameMatch = latestText.match(
        /\b(?:called|named|use|rename\s+to|make\s+it|call\s+it)\s+["']?([a-z0-9 _-]+)["']?/i,
      );
      const newSlug = explicitNameMatch?.[1]
        ? effectiveTarget.kind === "service"
          ? normalizeServiceSlug(explicitNameMatch[1])
          : normalizeComponentSlug(explicitNameMatch[1])
        : undefined;
      if (newSlug) {
        effectiveTarget = { ...effectiveTarget, nameSlug: newSlug } as DetectedComponentTarget;
      }
    }
  }

  // Step 1: Algorithmic pattern match (>= 50%)
  const shortlisted = findShortlistedCandidatesStep1(effectiveTarget, existingNodes);

  // Also allow AI to inspect all target-type candidates ONLY if user replied to conflict
  // in free-form without "called"/"named" (so AI can extract `extractedNewName` or `update_existing`).
  const needsFreeFormConflictResolution =
    prevWasConflict &&
    !directTarget &&
    (deterministic.status === "existing_component_conflict" ||
      (deterministic.status === "needs_service_details" &&
        Boolean(deterministic.needsDistinctName)) ||
      deterministic.status === "needs_component_details");

  const step2Candidates =
    shortlisted.length > 0
      ? shortlisted
      : needsFreeFormConflictResolution
        ? buildCandidatesForTarget(effectiveTarget, existingNodes)
        : [];

  // Below 50% algorithmic match everywhere -> treat directly as a new component (no AI call)
  if (step2Candidates.length === 0) {
    return resolveNewComponentFlow({
      target: effectiveTarget,
      originalHint,
      combinedDetails,
      exchangeTexts,
      latestText,
      prevWasServiceQ,
      prevWasEndpointQ,
      overrideLabel: latestText.match(/\b(?:called|named)\s+["']?([a-z0-9 _-]+)["']?/i)?.[1]?.trim(),
    });
  }

  // Step 2: Push shortlisted >= 50% node(s) + user request to AI
  const decision = await resolveSemanticComponentMatchWithAI({
    llm,
    requestedKind:
      effectiveTarget.kind === "node"
        ? `${effectiveTarget.nodeType} node`
        : effectiveTarget.kind,
    userHint: originalHint,
    latestText,
    prevAiText: prevWasConflict ? prevAiText : undefined,
    requestedMethod: effectiveTarget.kind === "endpoint" ? effectiveTarget.method : undefined,
    requestedRoute: effectiveTarget.kind === "endpoint" ? effectiveTarget.route : undefined,
    candidates: step2Candidates,
  });

  if (!decision) return deterministic;

  if (decision.intent === "update_existing") {
    const matchedInfo = decision.matchedCandidateId
      ? buildMatchedInfoFromCandidateId(
          decision.matchedCandidateId,
          effectiveTarget,
          existingNodes,
        )
      : undefined;
    if (matchedInfo) {
      return {
        status: "update_existing",
        kind: matchedInfo.kind,
        userHint: combinedDetails,
        existingId: matchedInfo.existingId,
        existingLabel: matchedInfo.existingLabel,
        parentServiceId: matchedInfo.parentServiceId,
      };
    }
    if (deterministic.status === "existing_component_conflict") {
      return {
        status: "update_existing",
        kind: deterministic.kind,
        userHint: combinedDetails,
        existingId: deterministic.existingId,
        existingLabel: deterministic.existingLabel,
        parentServiceId: deterministic.parentServiceId,
      };
    }
  }

  // Strictly > 50% similarity -> ask user for clarity
  if (decision.similarityPercent > 50 && decision.matchedCandidateId) {
    const matchedInfo = buildMatchedInfoFromCandidateId(
      decision.matchedCandidateId,
      effectiveTarget,
      existingNodes,
    );
    if (matchedInfo) {
      return {
        status: "existing_component_conflict",
        kind: matchedInfo.kind,
        matchKind: decision.similarityPercent >= 90 ? "exact" : "similar",
        userHint: originalHint,
        matchSummary: matchedInfo.matchSummary,
        existingId: matchedInfo.existingId,
        existingLabel: matchedInfo.existingLabel,
        parentServiceId: matchedInfo.parentServiceId,
        similarityPercent: decision.similarityPercent,
        reason: decision.reason || undefined,
      };
    }
  }

  // <= 50% similarity (or create_new with distinct non-conflicting name) -> treat as a new component
  if (
    needsFreeFormConflictResolution &&
    !decision.extractedNewName &&
    !decision.extractedNewRoute &&
    (effectiveTarget.kind === "entity" || effectiveTarget.kind === "node") &&
    deterministic.status === "existing_component_conflict"
  ) {
    return {
      status: "needs_component_details",
      kind: effectiveTarget.kind,
      nodeType: effectiveTarget.kind === "node" ? effectiveTarget.nodeType : "entity",
      userHint: combinedDetails,
      existingLabel: deterministic.existingLabel,
    };
  }

  return resolveNewComponentFlow({
    target: effectiveTarget,
    originalHint,
    combinedDetails,
    exchangeTexts,
    latestText,
    prevWasServiceQ,
    prevWasEndpointQ,
    prevWasTransformerQ,
    overrideLabel: decision.extractedNewName ?? undefined,
    overrideRoute: decision.extractedNewRoute
      ? normalizeRoute(decision.extractedNewRoute)
      : undefined,
    needsDistinctName:
      needsFreeFormConflictResolution &&
      effectiveTarget.kind === "service" &&
      !decision.extractedNewName,
  });
}

export function buildComponentConflictClarificationPrompt(
  analysis: Extract<
    DirectComponentConflictAnalysis,
    {
      status:
      | "existing_component_conflict"
      | "needs_service_details"
      | "needs_transformer_details"
      | "needs_endpoint_details"
      | "needs_component_details";
    }
  >,
  canvasStateContext?: string,
): string {
  if (analysis.status === "needs_component_details") {
    const noun =
      analysis.kind === "entity"
        ? "table / entity"
        : `\`${analysis.nodeType ?? "canvas"}\` node`;
    const separateNote = analysis.existingLabel
      ? ` (separate from \`${analysis.existingLabel}\`)`
      : "";
    return `You are a concise Dezign2App assistant helping add ONE new ${noun}${separateNote}.
User request so far: "${analysis.userHint}".
Do NOT create the ${noun} yet and do NOT show a full-app discovery checklist.
Ask clearly and concisely for:
1. What **distinct name** this new ${noun} should have, and
2. Any specific fields, columns, topics, buckets, or configuration it should include?

Reply in plain markdown text only (must include \`distinct name\` and a \`?\`).`;
  }

  if (analysis.status === "existing_component_conflict") {
    const reasonNote = analysis.reason ? ` (${analysis.reason})` : "";
    const introPhrase =
      analysis.matchKind === "similar"
        ? `a **similar** component already exists on the canvas: ${analysis.matchSummary}${reasonNote}`
        : `a matching component **already exists** on the canvas: ${analysis.matchSummary}${reasonNote}`;
    const informLine =
      analysis.matchKind === "similar"
        ? `1. That a similar component (${analysis.matchSummary}) is already on the canvas${reasonNote}.`
        : `1. That ${analysis.matchSummary} already exists on the canvas${reasonNote}.`;
    return `You are a concise Dezign2App assistant.
The user asked ("${analysis.userHint}"), and ${introPhrase}.
Do NOT create a duplicate component or modify anything yet, and do NOT bring up unrelated full-system specs.
Inform the user clearly:
${informLine}
2. Ask for clarity on whether they would like to:
   - **Edit/update the existing one** (\`${analysis.existingLabel}\`) — and what endpoints, actions, fields, or config to change/add, OR
   - **Add a new separate one** — and what distinct name/route it should use.

Reply in plain markdown text only (must mention that a same/similar component already exists and include a \`?\`).`;
  }

  if (analysis.status === "needs_transformer_details") {
    const existingTransformers = parseExistingComponentsFromContext(canvasStateContext).filter(
      (n) => n.type === "transformer",
    );
    const existingTransformerNote =
      existingTransformers.length > 0
        ? `\nExisting transformers on the canvas you can reuse/import: ${existingTransformers
            .map((t) => `\`${t.functionName || t.label}\` (\`${t.id}\`)`)
            .join(", ")}.`
        : "\n(No other transformers currently exist on the canvas.)";
    const trTitle = analysis.targetLabel
      ? `transformer "${analysis.targetLabel}"`
      : "this new transformer";
    const nameAsk = analysis.needsDistinctName
      ? "1. **Transformer name**: What distinct `functionName` / label should this new transformer have?\n"
      : "";
    const offset = analysis.needsDistinctName ? 1 : 0;
    return `You are a concise Dezign2App assistant helping configure ONE Transformer node (${trTitle}).
User request so far: "${analysis.userHint}".
Do NOT create the transformer node yet, do NOT install packages yet, and do NOT show a full-app discovery checklist.
Before creating ${trTitle}, ask clearly and concisely for:
${nameAsk}${1 + offset}. **External packages & imports OR reuse another transformer**: Should this transformer install any external npm package(s) and import a function/symbol from it (e.g. \`uuid\` -> \`v4\`, or \`nanoid\`), use built-in APIs with no external package (e.g. \`crypto.randomUUID()\`), OR reuse/import another transformer?${existingTransformerNote}
${2 + offset}. **Input variables**: What input variables/parameters (name, type, required) should it accept (or none)?
${3 + offset}. **Logic**: What transformation logic should it run (how should it compute the result)?
${4 + offset}. **Output variables**: What output variable(s) (name, type) should it return?

Reply in plain markdown text only (must explicitly ask for external packages to install / function to import or reusing another transformer, input variables, logic, output variables, and include a \`?\`).`;
  }

  const hasAuth = Boolean(canvasStateContext && /type:\s*`?auth`?/i.test(canvasStateContext));

  if (analysis.status === "needs_service_details") {
    const svcTitle = analysis.targetLabel
      ? `service "${analysis.targetLabel}"`
      : "this new service node";
    const nameAsk = analysis.needsDistinctName
      ? "1. **Service name**: What distinct name should this new service have?\n"
      : "";
    const offset = analysis.needsDistinctName ? 1 : 0;
    return `You are a concise Dezign2App assistant helping configure ONE Service node (${svcTitle}).
User request so far: "${analysis.userHint}".
Do NOT create the service node or invent endpoints/config yet, and do NOT show a full-app discovery checklist.
Before creating ${svcTitle}, ask clearly and concisely for:
${nameAsk}${1 + offset}. **Endpoints & actions**: Which endpoints (\`METHOD /path\`, e.g. \`GET /items\`, \`POST /items\`) should this service expose, what **detailed action** each endpoint should perform (DB/cache/validation/external calls), and whether each route is **protected** or **public**?
${2 + offset}. **Events & integrations**: Should it consume or publish background events (e.g. Kafka/webhooks), or enable **WebSocket / SSE**?
${3 + offset}. **Server config**: Any preferred TypeScript runtime/framework (\`Express.js\` or \`Next.js API\`), HTTP **port** (e.g. \`3001\`), **CORS / allowed origins**, **rate limit**, **gRPC inter-service**, or \`.env\` variables (or confirm if defaults are fine)?

Reply in plain markdown text only (must mention endpoints, actions, server config, and include a \`?\`).`;
  }

  const epLabel = [analysis.method, analysis.route].filter(Boolean).join(" ") || "this endpoint";
  const authNote = hasAuth
    ? "Note: An Auth node already exists on the canvas."
    : "Note: No Auth node is on the canvas yet (choosing a protected route will ensure auth protection is wired).";

  const askVisibilityBlock = analysis.missingVisibility
    ? `1. **Route access (protected vs public)**: Should \`${epLabel}\` be **public** (no authentication required) or **protected** (requires auth — e.g. any signed-in user, specific roles, org members, or paid plan)?\n`
    : "";
  const askActionBlock = analysis.missingAction
    ? `${analysis.missingVisibility ? "2" : "1"}. **Detailed action & logic**: What exact step-by-step action should \`${epLabel}\` perform (request params/body validation, DB reads/writes, Redis caching, background events, external API calls, and response payload)?${analysis.route ? "" : " (Also confirm the HTTP method & route path, e.g. `POST /...`, and target service if not yet clear.)"}\n`
    : "";

  return `You are a concise Dezign2App assistant helping configure ONE backend API endpoint (\`${epLabel}\`).
User request so far: "${analysis.userHint}".
Do NOT create the endpoint yet and do NOT show a full-app discovery checklist.
Ask clearly and concisely ONLY about what is missing:
${askVisibilityBlock}${askActionBlock}${authNote}

Reply in plain markdown text only (must include a \`?\`).`;
}
