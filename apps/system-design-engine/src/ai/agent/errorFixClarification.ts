import { BaseMessage } from "@langchain/core/messages";
import { hasLiveCanvasState } from "../prompts";

export interface DetectedErrorEntry {
  serviceLabel: string;
  serviceNodeId?: string;
  method?: string;
  route?: string;
  endpointId?: string;
  stepName: string;
  issue: string;
  declaredContract: {
    params: string[];
    query: string[];
    headers: string[];
    body: string[];
  };
  priorStepOutputs: string[];
}

export type ErrorFixAnalysis =
  | { status: "not_applicable" }
  | {
      status: "needs_clarification";
      errors: DetectedErrorEntry[];
      ambiguousErrors: DetectedErrorEntry[];
    }
  | {
      status: "ready_to_fix";
      errors: DetectedErrorEntry[];
      userChoice: string;
      fromClarification: boolean;
    };

export const PLAN_OR_REQUIREMENTS_GUARD_RE =
  /\b(?:requirements?|design\s*plan|spec(?:ification)?s?|phase\s*[12]|approve|reject|regenerate)\b/i;

const ERROR_CONTEXT_SIGNAL_RE =
  /\b(?:error|errors|issue|issues|warning|warnings|unmapped|not configured|not declared|does not exist|missing|mismatch|stepErrors|unmappedDbSteps|DETECTED PIPELINE)\b/i;

const EXPLICIT_ERROR_FIX_RE =
  /\b(?:fix|resolve|repair|correct|patch|map|configure)\b[\s\S]{0,60}\b(?:error|errors|issue|issues|warning|warnings|mapping|mappings|pipeline|step|steps|thread_?id|unmapped|mismatch|endpoint|contract)\b/i;

const ANAPHORIC_FIX_RE =
  /^(?:can\s+you\s+|could\s+you\s+|would\s+you\s+|please\s+|go\s+ahead\s+and\s+)?(?:fix|resolve|repair|correct|patch|map)\s+(?:it|this|that|them|those|these)\b[?!.\s]*$/i;

const CLARIFICATION_MARKER_RE = /<!--\s*ERROR_FIX_OPTIONS\s*-->/i;

const EXPLICIT_SOURCE_CHOICE_RE =
  /\b(?:body\.[a-z0-9_]+|params\.[a-z0-9_]+|query\.[a-z0-9_]+|headers?\.[a-z0-9_-]+|x-thread-id|request\s*body|path\s*param(?:eter)?|query\s*param(?:eter)?|header|prior\s+step|step\s+output|auth\.userId|user\.id)\b/i;

const EXPLICIT_AUTO_DEFAULT_RE =
  /\b(?:auto(?:-?fix)?|default(?:s)?|recommended|whatever\s+(?:is\s+best|you\s+recommend)|just\s+fix(?:\s+it)?(?:\s+automatically)?|go\s+ahead\s+and\s+fix)\b/i;

const FOLLOWUP_OPTION_CHOICE_RE =
  /^(?:(?:go\s+with|use|pick|choose|select|apply|do|yes(?:,|\s+and)?|ok(?:ay)?(?:,|\s+do)?|sure(?:,|\s+do)?)\s+)?(?:option\s*#?\s*)?(?:[1-4]|first|second|third|fourth|last)(?:\s+one|\s+option)?\b/i;

const FOLLOWUP_AFFIRMATION_RE =
  /^(?:yes|yeah|yep|yup|ok|okay|sure|please\s+do|go\s+ahead|do\s+it|apply(?:\s+it)?|fix(?:\s+it)?|sounds\s+good|looks\s+good|use(?:\s+the)?\s+recommended(?:\s+one|\s+option)?|recommended(?:\s+one|\s+option)?|defaults?)\b/i;

function extractMessageText(message: BaseMessage | undefined): string {
  if (!message) return "";
  if (typeof message.content === "string") return message.content;
  if (Array.isArray(message.content)) {
    return message.content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) {
          return String((part as { text?: unknown }).text || "");
        }
        return "";
      })
      .join(" ");
  }
  return "";
}

function getLatestHumanAndPrevAi(messages: BaseMessage[]): {
  latestUserText: string;
  prevAiText: string;
} {
  let latestUserIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    const t = messages[i]?.type;
    if (t === "human") {
      latestUserIdx = i;
      break;
    }
  }
  if (latestUserIdx < 0) return { latestUserText: "", prevAiText: "" };
  const latestUserText = extractMessageText(messages[latestUserIdx]);
  let prevAiText = "";
  for (let i = latestUserIdx - 1; i >= 0; i--) {
    if (messages[i]?.type === "ai") {
      prevAiText = extractMessageText(messages[i]);
      break;
    }
  }
  return { latestUserText, prevAiText };
}

/**
 * Returns true if the user is asking to fix/map a pipeline or step validation
 * error on the existing canvas (either explicitly or anaphorically like "can you fix it?").
 */
export function isCanvasErrorFixRequest(
  userText: string,
  prevAiText = "",
  canvasStateContext = "",
  hasExistingCanvas = false,
): boolean {
  if (!hasExistingCanvas) return false;
  const trimmed = userText.trim();
  if (!trimmed || PLAN_OR_REQUIREMENTS_GUARD_RE.test(trimmed)) return false;
  if (EXPLICIT_ERROR_FIX_RE.test(trimmed)) return true;
  if (
    ANAPHORIC_FIX_RE.test(trimmed) &&
    (ERROR_CONTEXT_SIGNAL_RE.test(prevAiText) ||
      ERROR_CONTEXT_SIGNAL_RE.test(canvasStateContext))
  ) {
    return true;
  }
  return false;
}

/**
 * Detects whether a previous AI response just presented concrete fix options for
 * detected pipeline/step/contract errors and asked the user to choose/confirm.
 */
export function isErrorFixClarificationMessage(prevAiText: string): boolean {
  const trimmed = prevAiText.trim();
  if (!trimmed) return false;
  if (CLARIFICATION_MARKER_RE.test(trimmed)) return true;

  const hasNumberedOptions =
    /(?:^|\n)\s*1\.\s+/.test(trimmed) && /(?:^|\n)\s*2\.\s+/.test(trimmed);
  const hasMappingContext =
    /\b(?:thread_id|Request Body|Path Param|Header|body\.|params\.|headers\.|Recommended|pipeline|endpoint contract|mapping)\b/i.test(
      trimmed,
    );
  const asksUserChoice =
    /\?/.test(trimmed) ||
    /\b(?:which\s+option|would\s+you\s+like|how\s+would\s+you\s+like|prefer|confirm|let\s+me\s+know)\b/i.test(
      trimmed,
    );

  return hasNumberedOptions && hasMappingContext && asksUserChoice;
}

/**
 * Returns true when the user replies to an error-fix clarification message by
 * picking an option number, confirming the recommendation, or naming a contract source.
 */
export function isErrorFixClarificationFollowUp(
  userText: string,
  prevAiText: string,
): boolean {
  if (!isErrorFixClarificationMessage(prevAiText)) return false;
  const trimmed = userText.trim();
  if (!trimmed || PLAN_OR_REQUIREMENTS_GUARD_RE.test(trimmed)) return false;
  if (
    FOLLOWUP_OPTION_CHOICE_RE.test(trimmed) ||
    FOLLOWUP_AFFIRMATION_RE.test(trimmed) ||
    EXPLICIT_SOURCE_CHOICE_RE.test(trimmed) ||
    EXPLICIT_AUTO_DEFAULT_RE.test(trimmed)
  ) {
    return true;
  }
  if (
    trimmed.length <= 80 &&
    /\b(?:use|add|map|set|pick|choose|thread_?id|threadId|body|params|headers?|query)\b/i.test(
      trimmed,
    )
  ) {
    return true;
  }
  return false;
}

function splitFieldList(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function extractEndpointContractAndPipeline(
  canvasStateContext: string,
  endpointId?: string,
  method?: string,
  route?: string,
): {
  serviceNodeId?: string;
  declaredContract: DetectedErrorEntry["declaredContract"];
  priorStepOutputs: string[];
} {
  const empty = {
    serviceNodeId: undefined as string | undefined,
    declaredContract: { params: [], query: [], headers: [], body: [] },
    priorStepOutputs: [] as string[],
  };
  if (!canvasStateContext) return empty;

  const lines = canvasStateContext.split(/\r?\n/);
  let currentServiceId: string | undefined;
  for (const line of lines) {
    const nodeMatch = /^\s*-\s+\*\*[^*]+\*\*\s+\[id:\s*`([^`]+)`,\s*type:\s*`(?:service|serverless|api_gateway)`\]/i.exec(
      line,
    );
    if (nodeMatch) {
      currentServiceId = nodeMatch[1];
      continue;
    }
    if (/^\s*-\s+\*\*/.test(line) && !/\[id:/.test(line)) {
      currentServiceId = undefined;
    }

    if (!/endpoints:\s*/i.test(line)) continue;

    // Locate the matching endpoint segment by endpointId or METHOD ROUTE
    const targetNeedle = endpointId
      ? `id="${endpointId}"`
      : method && route
        ? `${method.toUpperCase()} ${route}(`
        : undefined;
    if (!targetNeedle) continue;
    const idx = line.indexOf(targetNeedle);
    if (idx < 0) continue;

    // Slice around this endpoint up to the next `, pipeline=` / next endpoint
    const start = Math.max(0, line.lastIndexOf(method && route ? `${method.toUpperCase()} ${route}` : "(", idx));
    const afterStart = line.slice(start);
    const nextEpMatch = /,\s*(?:GET|POST|PUT|PATCH|DELETE)\s+\//.exec(afterStart.slice(10));
    const segment = nextEpMatch
      ? afterStart.slice(0, 10 + nextEpMatch.index)
      : afterStart;

    const params = splitFieldList(/\bparams=\[([^\]]*)\]/.exec(segment)?.[1]);
    const query = splitFieldList(/\bquery=\[([^\]]*)\]/.exec(segment)?.[1]);
    const headers = splitFieldList(/\bheaders=\[([^\]]*)\]/.exec(segment)?.[1]);
    const body = splitFieldList(/\bbody=\[([^\]]*)\]/.exec(segment)?.[1]);

    const priorStepOutputs: string[] = [];
    const pipelineRaw = /\bpipeline=\[([^\]]*)\]/.exec(segment)?.[1];
    if (pipelineRaw) {
      const outMatches = pipelineRaw.matchAll(/->([a-zA-Z0-9_]+)/g);
      for (const m of outMatches) {
        if (m[1]) priorStepOutputs.push(m[1]);
      }
    }

    return {
      serviceNodeId: currentServiceId,
      declaredContract: { params, query, headers, body },
      priorStepOutputs,
    };
  }

  return empty;
}

/**
 * Parses detected error bullets from `### DETECTED PIPELINE / STEP ERRORS (...)`
 * in `formatCanvasState` output.
 */
export function parseDetectedErrorsFromCanvasContext(
  canvasStateContext: string,
): DetectedErrorEntry[] {
  const headerIdx = canvasStateContext.indexOf("### DETECTED PIPELINE / STEP ERRORS");
  if (headerIdx < 0) return [];

  const sectionBody = canvasStateContext.slice(headerIdx).split(/\r?\n###\s+/)[0] || "";
  const lines = sectionBody.split(/\r?\n/).slice(1);
  const entries: DetectedErrorEntry[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith("- ")) continue;

    const newFmt =
      /^- \*\*([^*]+)\*\*\s+\(serviceNodeId=`([^`]+)`,\s*endpointId=`([^`]+)`\)\s+`([A-Z]+)\s+([^`]+)`\s+step\s+"([^"]+)":\s*(.+)$/.exec(
        line,
      );
    const legacyFmt =
      /^- \*\*([^*]+)\*\*\s+`([A-Z]+)\s+([^`]+)`\s+\(id=`([^`]+)`\)\s+step\s+"([^"]+)":\s*(.+)$/.exec(
        line,
      );

    if (newFmt) {
      const [, serviceLabel, serviceNodeId, endpointId, method, route, stepName, issue] = newFmt;
      const ctx = extractEndpointContractAndPipeline(canvasStateContext, endpointId, method, route);
      entries.push({
        serviceLabel: serviceLabel!,
        serviceNodeId: serviceNodeId || ctx.serviceNodeId,
        endpointId,
        method,
        route,
        stepName: stepName!,
        issue: issue!,
        declaredContract: ctx.declaredContract,
        priorStepOutputs: ctx.priorStepOutputs,
      });
    } else if (legacyFmt) {
      const [, serviceLabel, method, route, endpointId, stepName, issue] = legacyFmt;
      const ctx = extractEndpointContractAndPipeline(canvasStateContext, endpointId, method, route);
      entries.push({
        serviceLabel: serviceLabel!,
        serviceNodeId: ctx.serviceNodeId,
        endpointId,
        method,
        route,
        stepName: stepName!,
        issue: issue!,
        declaredContract: ctx.declaredContract,
        priorStepOutputs: ctx.priorStepOutputs,
      });
    }
  }

  return entries;
}

function normalizeFieldToken(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function hasDeclaredMatch(entry: DetectedErrorEntry, candidateNames: string[]): boolean {
  const allDeclared = [
    ...entry.declaredContract.params,
    ...entry.declaredContract.query,
    ...entry.declaredContract.headers,
    ...entry.declaredContract.body,
    ...entry.priorStepOutputs,
  ].map(normalizeFieldToken);

  return candidateNames.some((c) => allDeclared.includes(normalizeFieldToken(c)));
}

/**
 * Returns true when fixing an error requires deciding how to change the public
 * endpoint contract (multiple valid locations/sources, none already declared).
 */
export function isContractAmbiguousError(entry: DetectedErrorEntry): boolean {
  const issue = entry.issue;

  if (
    /\bsession\s+thread_id\s+source\s+is\s+(?:not\s+configured|missing)\b/i.test(issue) ||
    /\bthread_id:\s*(?:Request Body has no declared fields|Field "thread_id" is not declared|Header .* is not declared|Path parameter .* does not exist|Query parameter .* does not exist)/i.test(
      issue,
    )
  ) {
    // If thread_id/threadId/sessionId already exists elsewhere on endpoint contract or prior step, mapping is unambiguous
    const hasThreadElsewhere =
      hasDeclaredMatch(entry, ["threadId", "thread_id", "x-thread-id", "sessionId", "session_id", "conversationId"]) &&
      !/not declared|does not exist|has no declared fields/i.test(issue)
        ? true
        : [...entry.declaredContract.params, ...entry.declaredContract.headers, ...entry.declaredContract.query].some((f) =>
            ["threadid", "xthreadid", "sessionid", "conversationid"].includes(normalizeFieldToken(f)),
          ) || entry.priorStepOutputs.length > 0;
    return !hasThreadElsewhere;
  }

  if (
    /\b(?:User Message|Messages array)\s+source\s+is\s+(?:not\s+configured|missing)\b/i.test(issue) ||
    /^User Message:\s*(?:Request Body has no declared fields|Field "[^"]+" is not declared)/i.test(issue)
  ) {
    return !hasDeclaredMatch(entry, ["message", "messages", "prompt", "input", "content"]);
  }

  const unmappedDbMatch = /unmapped\s+db_operation\s+args\s+\[([^\]]+)\]/i.exec(issue);
  if (unmappedDbMatch) {
    const missingArgs = splitFieldList(unmappedDbMatch[1]);
    return missingArgs.some((arg) => !hasDeclaredMatch(entry, [arg]));
  }

  const missingFieldMatch =
    /(?:Field|Path parameter|Query parameter|Header)\s+"([^"]+)"\s+(?:is not declared|does not exist)|has no declared fields;\s*"([^"]+)"\s+does not exist/i.exec(
      issue,
    );
  if (missingFieldMatch) {
    const missingName = missingFieldMatch[1] || missingFieldMatch[2] || "";
    if (!missingName) return true;
    return !hasDeclaredMatch(entry, [missingName]);
  }

  return false;
}

export function hasExplicitErrorFixChoice(userText: string): boolean {
  return EXPLICIT_SOURCE_CHOICE_RE.test(userText) || EXPLICIT_AUTO_DEFAULT_RE.test(userText);
}

/**
 * Classifies whether the current direct canvas edit turn is:
 * - `"not_applicable"` (not a detected error fix flow)
 * - `"needs_clarification"` (ambiguous contract-shaping error; propose options first)
 * - `"ready_to_fix"` (unambiguous OR user chose an option/confirmed/specified source)
 */
export function analyzeErrorFixRequest(
  messages: BaseMessage[],
  canvasStateContext: string,
): ErrorFixAnalysis {
  if (!hasLiveCanvasState(canvasStateContext)) {
    return { status: "not_applicable" };
  }

  const { latestUserText, prevAiText } = getLatestHumanAndPrevAi(messages);
  if (!latestUserText.trim()) return { status: "not_applicable" };

  const isFollowUp = isErrorFixClarificationFollowUp(latestUserText, prevAiText);
  const isFixRequest = isCanvasErrorFixRequest(
    latestUserText,
    prevAiText,
    canvasStateContext,
    true,
  );
  if (!isFollowUp && !isFixRequest) {
    return { status: "not_applicable" };
  }

  const errors = parseDetectedErrorsFromCanvasContext(canvasStateContext);
  if (errors.length === 0) {
    return { status: "not_applicable" };
  }

  if (isFollowUp || hasExplicitErrorFixChoice(latestUserText)) {
    return {
      status: "ready_to_fix",
      errors,
      userChoice: latestUserText.trim(),
      fromClarification: isFollowUp,
    };
  }

  const ambiguousErrors = errors.filter(isContractAmbiguousError);
  if (ambiguousErrors.length === 0) {
    return {
      status: "ready_to_fix",
      errors,
      userChoice: latestUserText.trim(),
      fromClarification: false,
    };
  }

  return {
    status: "needs_clarification",
    errors,
    ambiguousErrors,
  };
}

/**
 * System prompt for proposing concrete API-contract & mapping options when an
 * error fix has multiple valid solutions.
 */
export function buildErrorFixClarificationPrompt(params: {
  errors: DetectedErrorEntry[];
  ambiguousErrors: DetectedErrorEntry[];
}): string {
  const errorSummary = params.errors
    .map((e) => {
      const contractParts = [
        e.declaredContract.params.length ? `params=[${e.declaredContract.params.join(", ")}]` : "",
        e.declaredContract.query.length ? `query=[${e.declaredContract.query.join(", ")}]` : "",
        e.declaredContract.headers.length ? `headers=[${e.declaredContract.headers.join(", ")}]` : "",
        e.declaredContract.body.length ? `body=[${e.declaredContract.body.join(", ")}]` : "",
      ]
        .filter(Boolean)
        .join(", ");
      const priorStr =
        e.priorStepOutputs.length > 0
          ? `, prior step outputs=[${e.priorStepOutputs.join(", ")}]`
          : "";
      return `- **${e.serviceLabel}** \`${e.method || ""} ${e.route || ""}\` (endpointId=\`${e.endpointId || "unknown"}\`) step "${e.stepName}": ${e.issue}${contractParts ? ` (current contract: ${contractParts}${priorStr})` : priorStr ? ` (${priorStr})` : ""}`;
    })
    .join("\n");

  return `You are presenting concrete fix options for detected pipeline/step validation error(s) before mutating the public endpoint API contract.
DO NOT call any tools in this turn. Reply concisely in plain text with numbered options and end by asking which option the user would like to apply.
Include \`<!-- ERROR_FIX_OPTIONS -->\` on its own line at the very end (hidden HTML marker) or ask clearly with numbered choices.

Detected Error(s):
${errorSummary}

Rules for your response:
1. Briefly state the exact error and endpoint/step location. NEVER say you cannot modify the pipeline or tell the user to edit it manually — you WILL apply whichever option they choose.
2. Present 2–4 concrete options tailored to this endpoint's HTTP method, route, and existing contract/steps, marking the best default **(Recommended)** on option 1:
   - For missing/undeclared \`thread_id\` on a chat/AI endpoint:
     1. Add \`thread_id\` to the Request Body and map \`langGraphThreadIdSource\` to \`body.thread_id\` **(Recommended)** (unless \`POST /conversations/:threadId/messages\` uses a path param, in which case \`params.threadId\` is best!)
     2. Add \`x-thread-id\` Header and map \`headers.x-thread-id\`
     3. Add \`/:threadId\` Path Parameter and map \`params.threadId\` (if appropriate for REST routing)
     4. If creating a new conversation in the same endpoint, mention inserting/mapping from a prior DB step output (e.g. \`conv.id\`)
   - For other undeclared request/mapping fields (like \`message\` or \`db_operation\` args): offer adding the missing field(s) to Request Body **(Recommended)** vs Path/Query Params/Headers or prior step outputs.
3. End with a short one-line question such as: "Which option should I apply? (Reply with a number, e.g. \`1\`, or say \`yes\` to apply the recommended fix.)"`;
}

/**
 * Builds the execution directive appended to `DIRECT_CANVAS_EDIT_FOCUS` when
 * fixing detected errors directly with tools.
 */
export function buildErrorFixExecutionDirective(params: {
  errors: DetectedErrorEntry[];
  userChoice: string;
  fromClarification: boolean;
}): string {
  const errorLines = params.errors
    .map(
      (e) =>
        `- Service: **${e.serviceLabel}** (\`serviceNodeId: "${e.serviceNodeId || ""}"\`), Endpoint: \`${e.method || ""} ${e.route || ""}\` (\`endpointId: "${e.endpointId || ""}"\`), Step: "${e.stepName}" -> Issue: ${e.issue}`,
    )
    .join("\n");

  return `\n\nDETECTED ERROR FIX EXECUTION:
The user wants to apply the fix${params.fromClarification ? ` based on their selection: "${params.userChoice}"` : params.userChoice ? ` ("${params.userChoice}")` : ""}.
Target error(s):
${errorLines}

MANDATORY TOOL EXECUTION RULES:
1. ALWAYS pass \`serviceNodeId\` AND \`endpointId\` (\`method\` + \`route\`) when calling \`upsert_service_endpoint\` or \`upsert_endpoint_pipeline_steps\`.
2. If the fix adds or updates ANY endpoint contract fields (\`requestBodyFields\`, \`pathParams\`, \`queryParams\`, or \`headers\`, such as adding \`thread_id\` or \`message\` to request body, or \`x-thread-id\` header, or \`:threadId\` path param), you MUST call \`upsert_service_endpoint\` (NOT just \`upsert_endpoint_pipeline_steps\`) and include ALL existing fields alongside the new field(s), PLUS the full updated \`pipelineSteps[]\` array preserving every existing step!
3. If the fix ONLY changes step mappings (e.g. \`langGraphThreadIdSource\`, \`langGraphMessagesConfig\`, \`inputBindings[]\`, or prior step \`outputVariable\`) against already-declared fields, you may call \`upsert_endpoint_pipeline_steps\` or \`upsert_service_endpoint\` with the full updated \`pipelineSteps[]\`.
4. For \`langgraph_invoke\`: set explicit string accessors matching the contract (e.g., \`langGraphThreadIdSource: "body.thread_id"\`, \`"params.threadId"\`, or \`"headers.x-thread-id"\`, and \`langGraphMessagesConfig: { mode: "single", userMessageSource: "body.message" }\`).
5. Apply the fix immediately now with tool calls, then summarize concisely in 1-2 lines.`;
}
