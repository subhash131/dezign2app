import { BaseMessage } from "@langchain/core/messages";
import { hasLiveCanvasState } from "../prompts";
import { isAddWebPageRequest } from "./webpageClarification";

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
  endpoints: ExistingCanvasEndpointInfo[];
}

export type DirectComponentConflictAnalysis =
  | { status: "not_applicable" }
  | {
      status: "existing_component_conflict";
      kind: "service" | "endpoint" | "entity" | "node";
      userHint: string;
      matchSummary: string;
      existingId: string;
      existingLabel: string;
      parentServiceId?: string;
    }
  | {
      status: "update_existing";
      kind: "service" | "endpoint" | "entity" | "node";
      userHint: string;
      existingId: string;
      existingLabel: string;
      parentServiceId?: string;
    };

const WORKFLOW_COMMAND_RE =
  /^(?:Confirmed Design Input:|Confirmed Design Spec:|Approved Design Spec:|Approve (?:design|Schema|Nodes)|Execute Stage [123]:|Propose the |Revise current stage:)/i;

const PLAN_OR_WORKFLOW_TERM_RE =
  /\b(design\s*plan|design\s*spec|architecture\s*(?:plan|design|spec)|requirements?|discovery|revise\s+(?:the\s+)?(?:design|plan|spec)|from\s+scratch|entire\s+(?:app|system)|whole\s+(?:app|system))\b/i;

const ADD_ACTION_VERB_RE =
  /\b(?:add|create|insert|put|make|spin\s*up|set\s*up|build|need|want)\b/i;

const NON_ADD_EDIT_VERB_RE =
  /^(?:please\s+)?(?:update|edit|modify|patch|rename|change|remove|delete|drop|connect|wire|link|bind|attach|hook\s*up|disconnect|unwire|invoke|call|trigger)\b/i;

const SUBELEMENT_OR_WIRING_RE =
  /\b(?:page\s*section|section|ui\s*action|action|event|handler|button|form|field|api\s*call|component|widget|modal|card)\b|\b(?:invoke|call|trigger|hook\s*up|connect|wire|link|bind|attach|disconnect|unwire)\b[\s\S]{0,80}\b(?:web\s*page|webpage|page|endpoint|service|action)\b/i;

const UPDATE_EXISTING_REPLY_RE =
  /\b(?:update|modify|edit|reuse|extend|keep|change|add\s+(?:to|it\s+to|endpoints?\s+to|columns?\s+to|topics?\s+to|buckets?\s+to))\s+(?:the\s+)?(?:existing|current|that|this|same)\b|\b(?:update\s+it|modify\s+it|edit\s+it|use\s+(?:the\s+)?existing|add\s+(?:to|on)\s+it)\b/i;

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

function normalizeRoute(route: string): string {
  const clean = (route || "").trim().split("?")[0] || "/";
  if (clean === "/") return "/";
  return `/${clean.replace(/^\/+|\/+$/g, "").toLowerCase()}`;
}

function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function singularizeSlug(slug: string): string {
  if (slug.endsWith("ies") && slug.length > 4) return `${slug.slice(0, -3)}y`;
  if (slug.endsWith("ses") && slug.length > 4) return slug.slice(0, -2);
  if (slug.endsWith("s") && !slug.endsWith("ss") && slug.length > 3) {
    return slug.slice(0, -1);
  }
  return slug;
}

function normalizeServiceSlug(text: string): string {
  const stripped = text
    .toLowerCase()
    .replace(
      /\b(?:api|service|server|microservice|backend|node|app|handler|worker)s?\b/g,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
  return singularizeSlug(slugify(stripped));
}

export function isExistingComponentConflictQuestion(aiText: string): boolean {
  const trimmed = aiText.trim();
  if (!trimmed || hasCardMarker(trimmed) || !trimmed.includes("?")) return false;
  return (
    /\balready\s+exists\b/i.test(trimmed) &&
    /\b(?:service|server|endpoint|table|entity|database|redis|cache|kafka|storage|bucket|state\s*store|hook|auth|payments|email|langgraph|node|component)\b/i.test(
      trimmed,
    ) &&
    /\b(?:update|existing|extend|different|separate|new)\b/i.test(trimmed)
  );
}

export function isExistingComponentConflictFollowUp(
  latestUserText: string,
  prevAiText: string,
): boolean {
  const trimmed = latestUserText.trim();
  if (!trimmed || !prevAiText.trim()) return false;
  if (!isExistingComponentConflictQuestion(prevAiText)) return false;
  if (WORKFLOW_COMMAND_RE.test(trimmed) || PLAN_OR_WORKFLOW_TERM_RE.test(trimmed)) {
    return false;
  }
  if (CANCEL_OR_PIVOT_RE.test(trimmed)) return false;
  if (/^(?:hi|hello|hey|thanks?|thank\s+you|thx)[!.\s]*$/i.test(trimmed)) {
    return false;
  }
  const looksLikePureQuestion =
    trimmed.includes("?") &&
    /\b(?:what|why|how|list|show|explain)\b/i.test(trimmed) &&
    !UPDATE_EXISTING_REPLY_RE.test(trimmed);
  return !looksLikePureQuestion;
}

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
  if (SUBELEMENT_OR_WIRING_RE.test(trimmed)) return null;
  if (!ADD_ACTION_VERB_RE.test(trimmed)) return null;

  // 1. Endpoint
  const endpointMatch = trimmed.match(
    /\b(?:add|create|insert|put|make|build|need|want)\b(?:\s+[^\s,;.!?]+){0,6}\s+(?:api\s+)?endpoints?\b/i,
  );
  if (endpointMatch) {
    const methodMatch = trimmed.match(/\b(GET|POST|PUT|PATCH|DELETE)\b/i);
    const routeMatch = trimmed.match(/(?:^|\s)(\/[a-z0-9_-]+(?:\/[a-z0-9_{}[\]:-]+)*)/i);
    const nameMatch = trimmed.match(
      /\b(?:add|create|insert|put|make|build|need|want)\b([\s\S]{0,45}?)\b(?:api\s+)?endpoints?\b/i,
    );
    const cleanedName = (nameMatch?.[1] || "")
      .replace(
        /\b(?:a|an|the|new|another|extra|custom|simple|basic|rest|api|get|post|put|patch|delete|for|to|on)\b/gi,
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
          ? singularizeSlug(slugify(cleanedName))
          : undefined,
    };
  }

  // 2. Service / Server
  const serviceMatch = trimmed.match(
    /\b(?:add|create|insert|put|make|spin\s*up|set\s*up|build|need|want)\b([\s\S]{0,50}?)\b(services?|servers?|microservices?|backends?)\b/i,
  );
  if (serviceMatch) {
    const rawMiddle = (serviceMatch[1] || "")
      .replace(
        /\b(?:a|an|the|new|another|extra|custom|simple|basic|backend|rest|api|for|to|called|named)\b/gi,
        " ",
      )
      .replace(/\s+/g, " ")
      .trim();
    const afterClause = trimmed
      .slice((serviceMatch.index ?? 0) + serviceMatch[0].length)
      .trim();
    const forMatch = afterClause.match(/^(?:for|called|named)\s+([a-z0-9_-]+(?:\s+[a-z0-9_-]+){0,2})/i);
    const rawName = rawMiddle || forMatch?.[1] || "";
    const slug = rawName ? normalizeServiceSlug(rawName) : "";
    return {
      kind: "service",
      nameSlug: slug || undefined,
      generic: !slug,
    };
  }

  // 3. Entity / Table
  const entityMatch = trimmed.match(
    /\b(?:add|create|insert|put|make|build|need|want)\b([\s\S]{0,50}?)\b(?:tables?|entities|entity|models?|schemas?)\b(?:\s+(?:called|named)\s+([a-z0-9_-]+))?/i,
  );
  if (entityMatch) {
    const rawName = (entityMatch[2] || entityMatch[1] || "")
      .replace(
        /\b(?:a|an|the|new|another|extra|custom|simple|db|database|postgres|sql|for|called|named)\b/gi,
        " ",
      )
      .replace(/\s+/g, " ")
      .trim();
    const slug = rawName ? singularizeSlug(slugify(rawName)) : "";
    return {
      kind: "entity",
      nameSlug: slug || undefined,
    };
  }

  // 4. Other canvas node types
  const nodePatterns: Array<{
    re: RegExp;
    nodeType: string;
    singleton: boolean;
  }> = [
    { re: /\b(?:auth\s*node|authentication|better\s*auth)\b/i, nodeType: "auth", singleton: true },
    { re: /\b(?:payments?\s*node|creem|billing\s*node)\b/i, nodeType: "payments", singleton: true },
    { re: /\b(?:email\s*node|resend|mailbox\s*node)\b/i, nodeType: "email", singleton: true },
    { re: /\b(?:web\s*app|webapp)\b/i, nodeType: "webApp", singleton: true },
    { re: /\b(?:database|db)\b(?![\s-]*(?:ref|table))/i, nodeType: "database", singleton: false },
    { re: /\b(?:redis|cache)\b(?![\s-]*ref)/i, nodeType: "redis_instance", singleton: false },
    { re: /\b(?:kafka|message\s*broker)\b/i, nodeType: "kafka", singleton: false },
    { re: /\b(?:storage|s3|bucket)\b(?![\s-]*ref)/i, nodeType: "storage", singleton: false },
    { re: /\b(?:state\s*store|zustand)\b/i, nodeType: "state_store", singleton: false },
    { re: /\b(?:custom\s*hook|hook)\b/i, nodeType: "hook", singleton: false },
    { re: /\b(?:langgraph\s*agent|ai\s*agent)\b/i, nodeType: "langgraph", singleton: false },
  ];

  for (const np of nodePatterns) {
    const m = trimmed.match(
      new RegExp(
        `\\b(?:add|create|insert|put|make|spin\\s*up|set\\s*up|build|need|want)\\b([\\s\\S]{0,40}?)${np.re.source}`,
        "i",
      ),
    );
    if (m) {
      const cleaned = (m[1] || "")
        .replace(/\b(?:a|an|the|new|another|extra|custom|simple|for|called|named)\b/gi, " ")
        .replace(/\s+/g, " ")
        .trim();
      return {
        kind: "node",
        nodeType: np.nodeType,
        nameSlug: cleaned ? singularizeSlug(slugify(cleaned)) : undefined,
        singleton: np.singleton,
      };
    }
  }

  return null;
}

function findMatchingExistingComponent(
  target: DetectedComponentTarget,
  existingNodes: ExistingCanvasNodeInfo[],
):
  | {
      kind: "service" | "endpoint" | "entity" | "node";
      existingId: string;
      existingLabel: string;
      matchSummary: string;
      parentServiceId?: string;
    }
  | undefined {
  if (target.kind === "endpoint") {
    const allEndpoints = existingNodes.flatMap((n) => n.endpoints);
    let matched: ExistingCanvasEndpointInfo | undefined;
    if (target.route) {
      matched = allEndpoints.find(
        (ep) =>
          ep.route === target.route &&
          (!target.method || ep.method === target.method),
      );
    } else if (target.nameSlug) {
      matched = allEndpoints.find((ep) => {
        const epSlug = singularizeSlug(slugify(ep.route));
        return (
          epSlug === target.nameSlug &&
          (!target.method || ep.method === target.method)
        );
      });
    }
    if (!matched) return undefined;
    return {
      kind: "endpoint",
      existingId: matched.id,
      existingLabel: `${matched.method} ${matched.route}`,
      parentServiceId: matched.serviceId,
      matchSummary: `Endpoint \`${matched.method} ${matched.route}\` on **${matched.serviceLabel}** (\`${matched.serviceId}\`, endpointId=\`${matched.id}\`)`,
    };
  }

  if (target.kind === "service") {
    const services = existingNodes.filter((n) => n.type === "service");
    if (services.length === 0) return undefined;
    const matched = target.nameSlug
      ? services.find((s) => normalizeServiceSlug(s.label) === target.nameSlug)
      : services[0];
    if (!matched) return undefined;
    return {
      kind: "service",
      existingId: matched.id,
      existingLabel: matched.label,
      matchSummary: `Service **${matched.label}** (\`${matched.id}\`)`,
    };
  }

  if (target.kind === "entity") {
    const entities = existingNodes.filter(
      (n) => n.type === "entity" || n.type === "redis_schema",
    );
    if (!target.nameSlug) return undefined;
    const matched = entities.find((e) => {
      const tblSlug = e.tableName ? singularizeSlug(slugify(e.tableName)) : "";
      const lblSlug = singularizeSlug(slugify(e.label));
      return tblSlug === target.nameSlug || lblSlug === target.nameSlug;
    });
    if (!matched) return undefined;
    return {
      kind: "entity",
      existingId: matched.id,
      existingLabel: matched.tableName || matched.label,
      matchSummary: `Table **${matched.tableName || matched.label}** (\`${matched.id}\`)`,
    };
  }

  const matchingTypeNodes = existingNodes.filter((n) => n.type === target.nodeType);
  if (matchingTypeNodes.length === 0) return undefined;
  if (target.singleton) {
    const first = matchingTypeNodes[0]!;
    return {
      kind: "node",
      existingId: first.id,
      existingLabel: first.label,
      matchSummary: `\`${first.type}\` node **${first.label}** (\`${first.id}\`)`,
    };
  }
  const matched = target.nameSlug
    ? matchingTypeNodes.find((n) => {
        const candidates = [n.label, n.storeName, n.hookName].filter(
          (v): v is string => Boolean(v),
        );
        return candidates.some(
          (c) => singularizeSlug(slugify(c)) === target.nameSlug,
        );
      })
    : matchingTypeNodes[0];
  if (!matched) return undefined;
  return {
    kind: "node",
    existingId: matched.id,
    existingLabel: matched.label,
    matchSummary: `\`${matched.type}\` node **${matched.label}** (\`${matched.id}\`)`,
  };
}

/**
 * Checks whether a direct-edit component addition request matches an existing
 * service, endpoint, table, or infra node on the canvas so the assistant asks
 * before creating duplicates or silently overwriting.
 */
export function analyzeDirectComponentConflict(
  messages: BaseMessage[],
  canvasStateContext?: string,
): DirectComponentConflictAnalysis {
  const existingNodes = parseExistingComponentsFromContext(canvasStateContext);
  if (existingNodes.length === 0) return { status: "not_applicable" };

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
    !directTarget && isExistingComponentConflictFollowUp(latestText, prevAiText);

  if (!directTarget && !isFollowUp) {
    return { status: "not_applicable" };
  }

  let originalHint = latestText;
  let effectiveTarget = directTarget;
  if (isFollowUp) {
    for (let i = prevAiIdx - 1; i >= 0; i--) {
      if (messages[i]?.type === "human") {
        originalHint = messageText(messages[i]);
        effectiveTarget = extractTargetFromAddPhrase(originalHint);
        break;
      }
    }
  }

  if (!effectiveTarget) return { status: "not_applicable" };

  const matched = findMatchingExistingComponent(effectiveTarget, existingNodes);
  if (!matched) return { status: "not_applicable" };

  const wantsUpdateExisting =
    UPDATE_EXISTING_REPLY_RE.test(latestText) ||
    (isFollowUp &&
      /^(?:update|existing|yes|reuse|same)[!.\s]*$/i.test(latestText.trim()));

  if (wantsUpdateExisting) {
    return {
      status: "update_existing",
      kind: matched.kind,
      userHint: `${originalHint}\n${latestText}`,
      existingId: matched.existingId,
      existingLabel: matched.existingLabel,
      parentServiceId: matched.parentServiceId,
    };
  }

  // If user replied in follow-up with a distinct new name/route/method, check if that new one conflicts
  if (isFollowUp) {
    const newRoute = latestText.match(/(?:^|\s)(\/[a-z0-9_-]+(?:\/[a-z0-9_{}[\]:-]+)*)/i)?.[1];
    const newMethod = latestText.match(/\b(GET|POST|PUT|PATCH|DELETE)\b/i)?.[1]?.toUpperCase();
    if (effectiveTarget.kind === "endpoint" && (newRoute || newMethod)) {
      const candidateTarget: DetectedComponentTarget = {
        kind: "endpoint",
        method: newMethod ?? effectiveTarget.method,
        route: newRoute ? normalizeRoute(newRoute) : effectiveTarget.route,
      };
      const stillConflicts = findMatchingExistingComponent(
        candidateTarget,
        existingNodes,
      );
      if (!stillConflicts) return { status: "not_applicable" };
    } else if (
      effectiveTarget.kind !== "endpoint" &&
      /\b(?:new|separate|different|called|named|create)\b/i.test(latestText)
    ) {
      const explicitNameMatch = latestText.match(
        /\b(?:called|named)\s+["']?([a-z0-9 _-]+)["']?/i,
      );
      const newSlug = explicitNameMatch?.[1]
        ? effectiveTarget.kind === "service"
          ? normalizeServiceSlug(explicitNameMatch[1])
          : singularizeSlug(slugify(explicitNameMatch[1]))
        : undefined;
      if (newSlug) {
        const recheck = findMatchingExistingComponent(
          { ...effectiveTarget, nameSlug: newSlug } as DetectedComponentTarget,
          existingNodes,
        );
        if (!recheck) return { status: "not_applicable" };
      }
    }
  }

  return {
    status: "existing_component_conflict",
    kind: matched.kind,
    userHint: originalHint,
    matchSummary: matched.matchSummary,
    existingId: matched.existingId,
    existingLabel: matched.existingLabel,
    parentServiceId: matched.parentServiceId,
  };
}

export function buildComponentConflictClarificationPrompt(
  analysis: Extract<
    DirectComponentConflictAnalysis,
    { status: "existing_component_conflict" }
  >,
): string {
  return `You are a concise Dezign2App assistant.
The user asked ("${analysis.userHint}"), and a matching component **already exists** on the canvas: ${analysis.matchSummary}.
Do NOT create a duplicate component or modify anything yet, and do NOT bring up unrelated full-system specs.
Tell the user concisely:
1. That ${analysis.matchSummary} already exists on the canvas.
2. Ask whether they would like to:
   - **Update/extend the existing one** (and what specific requirements, fields, endpoints, or actions to change/add), OR
   - **Create a separate new one** with a distinct name/route (and share its specific details).

Reply in plain markdown text only (must mention that it already exists and include a \`?\`).`;
}
