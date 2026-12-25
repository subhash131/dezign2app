import type { RunnableConfig } from "@langchain/core/runnables";
import { BaseMessage, HumanMessage, SystemMessage } from "@langchain/core/messages";
import type {
  CanvasContextReference,
  DirectEditPlanStep,
} from "@workspace/types";
import { z } from "zod";
import type { SupportedChatModel } from "../llmFactory";
import { compactCanvasTextToTopology } from "../utils";
import { invokeStructuredOutputLLM, sanitizeMessages } from "./utils";

const directEditStepSchema = z.object({
  title: z.string().min(1),
  operation: z.enum(["inspect", "create", "update", "delete", "wire", "verify"]),
  target: z.string().optional(),
});

export const DIRECT_EDIT_BATCH_SIZE = 10;

const directEditPlanResponseSchema = z.object({
  isValid: z.boolean(),
  needsClarification: z.boolean().optional(),
  clarificationMessage: z.string().optional(),
  validationMessage: z.string().optional(),
  steps: z.array(directEditStepSchema).optional(),
});

export interface DirectEditPlanResult {
  isValid: boolean;
  needsClarification?: boolean;
  clarificationMessage?: string;
  validationMessage?: string;
  steps: DirectEditPlanStep[];
}

function buildSilentConfig(config?: RunnableConfig): RunnableConfig {
  return {
    ...(config ?? {}),
    tags: [...(config?.tags ?? []), "internal_silent"],
    metadata: {
      ...(config?.metadata ?? {}),
      internalSilent: true,
    },
  };
}

function formatReferencedEntitiesSummary(
  refs?: readonly CanvasContextReference[],
): string {
  if (!Array.isArray(refs) || refs.length === 0) return "none";
  return refs
    .map((r) => {
      const label =
        "name" in r
          ? String(r.name)
          : String((r as { kind?: string }).kind ?? "reference");
      const kind = "kind" in r ? String(r.kind) : "node";
      const parent =
        "parentNodeName" in r && r.parentNodeName
          ? ` (in ${r.parentNodeName})`
          : "";
      return `- [${kind}] ${label}${parent}`;
    })
    .join("\n");
}

function formatRecentConversationForPlanner(
  recentMessages?: readonly BaseMessage[],
): string {
  if (!Array.isArray(recentMessages) || recentMessages.length === 0) {
    return "";
  }
  const cleaned = sanitizeMessages([...recentMessages]).slice(-6);
  if (cleaned.length <= 1) return "";
  // Include turns prior to the latest message so confirmations/follow-ups resolve against history
  const prior = cleaned.slice(0, -1);
  const lines = prior
    .map((m, idx) => {
      const role = m.type === "human" ? "USER" : "ASSISTANT";
      const raw =
        typeof m.content === "string"
          ? m.content
          : JSON.stringify(m.content ?? "");
      const maxChars = idx === prior.length - 1 ? 3000 : 800;
      const body =
        raw.length > maxChars ? `${raw.slice(0, maxChars)}\n...` : raw;
      return `${role}: ${body.trim()}`;
    })
    .filter((line) => line.length > 10);
  return lines.length > 0
    ? `\n\nRecent Conversation History:\n${lines.join("\n\n")}`
    : "";
}

/**
 * Validates a direct canvas edit request against the live canvas state and
 * produces an ordered list of execution steps (e.g. create target -> copy item -> delete source).
 */
export async function planDirectCanvasEdit(params: {
  llm: SupportedChatModel;
  userMessage: string;
  liveCanvasContext: string;
  referencedEntities?: readonly CanvasContextReference[];
  recentMessages?: readonly BaseMessage[];
  targetWebPageInspectionSummary?: string;
  allowClarification?: boolean;
  config?: RunnableConfig;
}): Promise<DirectEditPlanResult> {
  const {
    llm,
    userMessage,
    liveCanvasContext,
    referencedEntities,
    recentMessages,
    targetWebPageInspectionSummary,
    allowClarification = true,
    config,
  } = params;

  if (!userMessage.trim()) {
    return { isValid: true, steps: [] };
  }

  const clarificationRules = allowClarification
    ? `
2. AMBIGUITY & PLAN PROPOSAL (propose a concrete plan instead of asking the user for detailed requirements):
- IMPORTANT — LIGHTWEIGHT TOPOLOGY INDEX: \`Live Canvas State\` intentionally omits \`webPage\` internal \`sections[]\`, \`localHooks[]\`, \`stateObjects[]\`, \`actions[]\`, and \`componentBindings[]\` to keep context compact. Subagents fetch those slices on demand via \`get_webpage_hooks\`, \`get_webpage_actions\`, \`get_webpage_sections\`, \`get_webpage_components\`, and \`get_webpage_realtime\`.
- NEVER set "needsClarification": true simply because a \`webPage\` node's internal \`sections\`, \`localHooks\`, \`actions\`, or \`componentBindings\` are absent from \`Live Canvas State\`! When the user gives a **specific, actionable** edit targeting an existing \`webPage\`'s slices (e.g., "add actions to update the hook state vars", "wire the existing form inputs to actions", "remove the duplicate submit action", "update the submit action to redirect to /chat"), set "needsClarification": false and plan an \`inspect\` step first (e.g. \`Inspect /login hooks and sections\`) followed by the \`create\`/\`update\`/\`wire\` steps so \`WebPage Architect\` and its subagents fetch the live slices and execute immediately.
- **PLAN REVISION LOOP**: If Recent Conversation History shows that the immediately preceding ASSISTANT message proposed a \`### Proposed Plan\` (or asked \`Would you like me to proceed this way?\`) AND the user's latest message **suggests changes, additions, removals, or adjustments** to that plan (rather than purely approving/confirming it as-is):
  - Set "isValid": true, "needsClarification": true, and "steps": [].
  - Re-analyze the original request + previous proposed plan + the user's requested changes, and draft a **revised \`### Proposed Plan\`** in "clarificationMessage" incorporating every requested change, ending with **Would you like me to proceed this way?**.
- Do NOT guess and execute immediately when the request itself is genuinely ambiguous/underspecified EVEN WITH full page knowledge and multiple materially different designs or fixes exist (unless the user already confirmed the latest proposal in Recent Conversation History):
  - Broad/vague requests like "add new UI components to @/login", "update @/page", "improve @/service", "make @/page better", or open-ended fix requests like "fix the @/login actions", "fix @/page", or "fix @/service endpoints" where the user has NOT specified which components, state, or behavior to add/change.
  - Asking to add brand-new state/handlers/endpoints from scratch where target state names, local vs shared store choice, or business behavior are completely unstated AND cannot be derived from existing page hooks/sections.
- When the request IS specific (no preceding proposal being revised) or unambiguously resolvable by inspecting the target \`webPage\`'s existing hooks/actions/sections, set "needsClarification": false and plan "steps" immediately.
- When "needsClarification": true, write "clarificationMessage" in concise, user-facing markdown (NEVER print raw internal node UUIDs) following these strict rules:
  1. Briefly note **what currently exists** on the target node from Live Canvas State / Target WebPage Inspection (if provided; without claiming internal WebPage config doesn't exist when it simply wasn't preloaded).
  2. **NEVER ask open-ended requirement questions** (NEVER write *"Could you let me know which UI components you'd like to introduce?"* or *"Please specify what fields/endpoints you want"*). Instead, **analyze the context and draft a concrete \`### Proposed Plan\`** with sensible, best-practice defaults (specific UI components, local hooks/stores, events, action steps, or endpoints) tailored to the target node.
  3. Optionally add a single short line below the plan inviting adjustments (e.g., *"Let me know if you'd like to add, remove, or adjust any part of this plan."*).
  4. End with the exact confirmation line: **Would you like me to proceed this way?**`
    : `
2. CONFIRMED EXECUTION MODE:
- The user already confirmed or clarified this edit. NEVER set "needsClarification": true — set "needsClarification": false, "isValid": true, and output the complete ordered "steps" now.`;

  const systemPrompt = `You are a Direct Canvas Edit Validator & Planner.
Inspect the user's request (and Recent Conversation History, if provided) against the Live Canvas State and Referenced Entities.

1. VALIDATION:
- Check whether the request is valid and actionable against the Live Canvas State:
  - If the User Request is a confirmation or follow-up (e.g. "yes", "yes please", "proceed", "yes proceed", "go ahead", "sounds good", "use defaults", "do option 1", or answers to prior questions) to an Assistant proposal or question in Recent Conversation History, resolve the concrete target and actions from that history and set "isValid": true, "needsClarification": false.
  - If the user asks to modify, move, rename, connect, or delete an existing node, section, component, action, endpoint, or table, verify that the referenced source element exists in Live Canvas State (or Referenced Entities).
  - Creating a NEW destination section, node, endpoint, or table that does not exist yet is VALID (subject to the ambiguity check below).
  - Only if the source element to move/modify/delete is missing from the canvas, or the request is contradictory EVEN WITH Recent Conversation History, set "isValid": false, "needsClarification": false, and provide a clear, concise "validationMessage" explaining what is missing or contradictory.
  - If the request is valid, set "isValid": true.
${clarificationRules}

3. ORDERED EXECUTION STEPS (when isValid is true and needsClarification is false):
- List ALL exact ordered operations needed to fully satisfy the request (no artificial cap — they will be executed automatically in batches of ${DIRECT_EDIT_BATCH_SIZE}, verified after each batch until 100% complete).
- Respect canonical graph topology & Better Auth rules (NEVER plan illegal edges):
  - \`auth\` connects ONLY to \`webApp\` (\`auth-out\` -> \`auth-in\`), **NEVER** directly to a \`webPage\` (\`auth <-> webPage\` is INVALID).
  - \`webApp\` connects to \`webPage\` via a zone handle (\`public-in\` / \`protected-in\` / \`<zoneId>-in\` -> \`page-in\`). Auth pages (\`/login\`, \`/signin\`, \`/register\`, \`/signup\`) MUST stay in \`public\`.
  - Better Auth client actions (\`type: "auth"\`, e.g. \`signInWithEmail\`, \`signUpWithEmail\`, \`signOut\`) call \`/api/auth/[...all]\` automatically with **NO** graph edge to \`auth\` or any backend endpoint.
- Think through ALL linked items required by the request and include them in dependency order:
  - For WebPage UI / feature edits, plan linked frontend dependencies as needed:
    1. \`TypesNode\` custom interfaces/DTOs/enums (when non-primitive/structured data is needed)
    2. \`StateStoreNode\` / \`BrowserStorageNode\` variables (ONLY for shared cross-page, layout-to-page, or multi-section state) and \`HooksNode\` (shared hooks) / \`localHooks\` (single-page/section \`useState\`/\`useReducer\` form inputs, toggles, refs, effects)
    3. \`WebPage\` route/access (if new) -> \`sections[]\` (\`localHooks[]\` for local state or \`stateObjects[]\` mapped to shared \`storeId\`+\`fieldId\`+\`customTypeId\`, \`componentBindings[]\`, \`actions[]\` + \`actionSteps[]\`)
    4. Realtime listeners / \`unmountCleanup\` (if requested)
    5. Webpage Studio v2 UI (\`studioDesign\`) and end-to-end edges (actions -> endpoints/stores/hooks)
- For MOVE requests (e.g. "move XYZ from ABC to PQR"):
  1. Create or ensure destination PQR exists (operation: "create", target: "PQR")
  2. Create/add XYZ (and any bound actions/steps) on PQR (operation: "create", target: "PQR")
  3. Delete/remove XYZ (and its old bound action if moved) from source ABC (operation: "delete", target: "ABC")
- Always put creating/updating the destination BEFORE deleting from the source so no configuration is lost.
- Keep each step title short and specific (3-10 words).`;

  const compactTopology = compactCanvasTextToTopology(liveCanvasContext);
  const recentHistoryBlock = formatRecentConversationForPlanner(recentMessages);
  const targetInspectionBlock = targetWebPageInspectionSummary?.trim()
    ? `\n\nTarget WebPage Inspection & Audit (live hydrated slices):\n${targetWebPageInspectionSummary.trim()}`
    : "";

  const userPrompt = `User Request:
${userMessage}${recentHistoryBlock}

Referenced Entities:
${formatReferencedEntitiesSummary(referencedEntities)}${targetInspectionBlock}

Live Canvas State:
${compactTopology || "(empty)"}`;

  try {
    const { parsed } = await invokeStructuredOutputLLM(
      llm,
      directEditPlanResponseSchema,
      [new SystemMessage(systemPrompt), new HumanMessage(userPrompt)],
      buildSilentConfig(config),
      { name: "plan_direct_canvas_edit" },
    );

    if (!parsed) {
      return { isValid: true, steps: [] };
    }

    const clarificationText = parsed.clarificationMessage?.trim() || "";
    if (
      allowClarification &&
      clarificationText &&
      (parsed.needsClarification ||
        (!parsed.steps?.length && parsed.isValid))
    ) {
      return {
        isValid: true,
        needsClarification: true,
        clarificationMessage: clarificationText,
        steps: [],
      };
    }

    if (!parsed.isValid) {
      return {
        isValid: false,
        validationMessage:
          parsed.validationMessage?.trim() ||
          "I couldn't validate this request against the current canvas state. Please check that the referenced node or section exists.",
        steps: [],
      };
    }

    const rawSteps = parsed.steps ?? [];
    const steps: DirectEditPlanStep[] = rawSteps.map((s, idx) => ({
      id: `step-${idx + 1}`,
      order: idx + 1,
      title: s.title.trim(),
      operation: s.operation,
      ...(s.target?.trim() ? { target: s.target.trim() } : {}),
      status: idx === 0 ? "in_progress" : "pending",
    }));

    return { isValid: true, steps };
  } catch {
    return { isValid: true, steps: [] };
  }
}

export function getActiveDirectEditBatch(
  steps: readonly DirectEditPlanStep[],
  batchSize = DIRECT_EDIT_BATCH_SIZE,
): {
  completedSteps: DirectEditPlanStep[];
  activeBatch: DirectEditPlanStep[];
  queuedCount: number;
  totalRemaining: number;
} {
  const completedSteps = steps.filter(
    (s) => s.status === "done" || s.status === "skipped",
  );
  const remaining = steps.filter(
    (s) => s.status !== "done" && s.status !== "skipped",
  );
  const activeBatch = remaining.slice(0, batchSize);
  return {
    completedSteps,
    activeBatch,
    queuedCount: Math.max(0, remaining.length - activeBatch.length),
    totalRemaining: remaining.length,
  };
}

export function formatDirectEditPlanDirective(
  steps: readonly DirectEditPlanStep[],
): string {
  if (!Array.isArray(steps) || steps.length === 0) return "";
  const { completedSteps, activeBatch, queuedCount, totalRemaining } =
    getActiveDirectEditBatch(steps);
  if (totalRemaining === 0) {
    return `\n\nDIRECT EDIT EXECUTION PLAN (ALL ${steps.length} step(s) completed):\n${steps.map((s) => `${s.order}. [${s.status.toUpperCase()}] (${s.operation}) ${s.title}${s.target ? ` [target: ${s.target}]` : ""}`).join("\n")}`;
  }
  const doneSummary =
    completedSteps.length > 0
      ? `\nCompleted so far: ${completedSteps.length}/${steps.length} step(s).`
      : "";
  const batchHeader =
    queuedCount > 0
      ? `CURRENT BATCH (${activeBatch.length} of ${totalRemaining} remaining steps — ${queuedCount} more queued for the next batch after verification):`
      : `REMAINING STEPS (${activeBatch.length} of ${steps.length}):`;
  const lines = activeBatch.map((s) => {
    const tag = s.status.toUpperCase();
    const target = s.target ? ` [target: ${s.target}]` : "";
    return `${s.order}. [${tag}] (${s.operation}) ${s.title}${target}`;
  });
  return `\n\nDIRECT EDIT EXECUTION PLAN — ${batchHeader}${doneSummary}\nExecute ALL steps in this batch before finishing (do NOT stop early):\n${lines.join("\n")}`;
}

const CREATE_UPDATE_TOOLS = new Set([
  "design_web_app_and_pages",
  "upsert_web_app",
  "manage_web_app_zone",
  "upsert_web_page",
  "configure_web_page_realtime_and_cleanup",
  "upsert_web_page_section",
  "add_web_page_action",
  "upsert_web_page_action",
  "upsert_web_page_hook",
  "upsert_web_page_state",
  "upsert_web_page_component",
  "rename_web_page_action",
  "upsert_state_store",
  "upsert_browser_storage",
  "upsert_custom_hook",
  "upsert_types_node",
  "upsert_service",
  "upsert_service_endpoint",
  "upsert_endpoint_pipeline_steps",
  "upsert_websocket",
  "upsert_service_websocket_listener",
  "upsert_webrtc",
  "upsert_service_webrtc_listener",
  "upsert_transformer",
  "update_transformer_function",
  "configure_transformer_packages",
  "upsert_database_and_entity",
  "upsert_entity_db_operation",
  "upsert_db_ref",
  "upsert_auth_node",
  "configure_auth",
  "upsert_payments_node",
  "upsert_email_node",
  "patch_node_data",
]);

const DELETE_TOOLS = new Set([
  "remove_web_page_component",
  "remove_web_page_action",
  "remove_web_page_hook",
  "remove_graph_element",
  "delete_graph_edge",
  "delete_edge",
]);

const WIRE_TOOLS = new Set([
  "connect_graph_nodes",
  "connect_web_page_to_zone",
  "connect_hook_edge",
]);

const INSPECT_TOOLS = new Set([
  "inspect_canvas_graph",
  "get_node_details",
  "query_canvas_nodes",
  "traverse_canvas_graph",
  "get_webpage_sections",
  "get_webpage_hooks",
  "get_webpage_actions",
  "get_webpage_components",
  "get_webpage_realtime",
  "inspect_studio_tree",
  "inspect_studio_components",
]);

interface ToolOutcomeRecord {
  name: string;
  content: string;
  isError: boolean;
}

const AUTH_TOOLS = new Set(["upsert_auth_node", "configure_auth"]);
const STUDIO_TOOLS = new Set([
  "upsert_studio_tree",
  "mutate_studio_node",
  "upsert_studio_theme_and_components",
]);
const COMPONENT_TOOLS = new Set([
  "upsert_web_page_component",
  "upsert_web_page_section",
  "add_web_page_action",
]);
const THEME_OR_STUDIO_STEP_RE = /\b(?:theme|style|styling|studio|tailwind|css|palette|responsive|spacing|padding)\b/i;
const REDIRECT_STEP_RE = /\b(?:redirect|navigate|navigation)\b/i;
const ERROR_HANDLING_STEP_RE = /\b(?:error\s*handling|error\s*message|display.*error|show.*error|validation\s*error)\b/i;
const LOCAL_STATE_OR_HOOK_STEP_RE = /\b(?:local\s*state|local\s*hook|usestate|usereducer|bind.*state)\b/i;
const ADD_COMPONENT_STEP_RE = /\b(?:add|create|insert|replace|bind)\b[\s\S]{0,40}\b(?:component|input|button|form|card|field)\b/i;
const WEBPAGE_UI_OR_ACTION_STEP_RE =
  /\b(?:form|input|button|component|action|submit|click|hook|state|redirect|error|theme|style|styling|studio)\b/i;
const STOP_TITLE_TOKENS = new Set([
  "the", "and", "for", "with", "into", "from", "that", "this", "add", "create",
  "update", "set", "make", "wire", "bind", "connect", "move", "put", "new",
  "component", "section", "page", "action", "state", "hook", "hooks", "local",
  "main", "content", "existing", "placeholder", "remove", "delete", "missing",
]);

function extractKeyStepTokens(title: string): string[] {
  const tokens = title
    .toLowerCase()
    .replace(/[`"'()[\]{},.;:!?/\\]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 4 && !STOP_TITLE_TOKENS.has(t));
  // Prefer specific PascalCase/camelCase identifiers (e.g. EmailInput, PasswordInput, SignInButton, signInWithEmail)
  const identifiers = title.match(/\b(?:[A-Z][a-z]+[A-Z][A-Za-z0-9]*|[a-z]+[A-Z][A-Za-z0-9]*)\b/g);
  if (identifiers && identifiers.length > 0) {
    return Array.from(new Set(identifiers.map((id) => id.toLowerCase())));
  }
  return Array.from(new Set(tokens)).slice(0, 3);
}

function isStepOperationMatchedByTool(
  step: DirectEditPlanStep,
  toolName: string,
  content: string,
): boolean {
  const { operation, title } = step;
  const lowerContent = content.toLowerCase();
  if (THEME_OR_STUDIO_STEP_RE.test(title) && !STUDIO_TOOLS.has(toolName)) {
    return false;
  }
  if (
    AUTH_TOOLS.has(toolName) &&
    WEBPAGE_UI_OR_ACTION_STEP_RE.test(title) &&
    !/\b(?:auth\s*node|betterauth|oauth|rbac|organization|trusted\s*origin|jwt|session\s*config)\b/i.test(
      title,
    )
  ) {
    return false;
  }
  if (REDIRECT_STEP_RE.test(title) && !/\b(?:onSuccessSteps|navigation|redirect|targetRoute)\b/i.test(content)) {
    return false;
  }
  if (ERROR_HANDLING_STEP_RE.test(title) && !/\b(?:onErrorSteps|notification|notifyMessage|error\s*handling|errorState)\b/i.test(content)) {
    return false;
  }
  if (
    LOCAL_STATE_OR_HOOK_STEP_RE.test(title) &&
    toolName !== "upsert_web_page_hook" &&
    toolName !== "remove_web_page_hook" &&
    toolName !== "upsert_web_page_section" &&
    toolName !== "upsert_web_page" &&
    toolName !== "upsert_web_page_state" &&
    toolName !== "upsert_state_store" &&
    toolName !== "upsert_custom_hook"
  ) {
    return false;
  }
  if (
    operation === "create" &&
    ADD_COMPONENT_STEP_RE.test(title) &&
    !COMPONENT_TOOLS.has(toolName)
  ) {
    return false;
  }
  // When a create/update/wire step names specific identifiers (e.g. EmailInput,
  // PasswordInput, SignInButton, signInWithEmail), require ALL of them to appear in
  // the tool output so updating one item never marks sibling items done.
  if (operation === "create" || operation === "update" || operation === "wire") {
    const keyTokens = extractKeyStepTokens(title);
    if (keyTokens.length > 0 && !keyTokens.every((tok) => lowerContent.includes(tok))) {
      return false;
    }
    // Never let a section update with 0 componentBindings satisfy a component creation step
    if (
      operation === "create" &&
      ADD_COMPONENT_STEP_RE.test(title) &&
      toolName === "upsert_web_page_section" &&
      /(?:"?componentbindings"?\s*[:=]\s*\[\s*\]|0\s+component|\bcomponents\s*[:=]\s*0\b)/i.test(
        content,
      )
    ) {
      return false;
    }
  }
  switch (operation) {
    case "create":
    case "update":
      return CREATE_UPDATE_TOOLS.has(toolName) || STUDIO_TOOLS.has(toolName);
    case "delete":
      return (
        DELETE_TOOLS.has(toolName) ||
        (toolName === "upsert_web_page_section" && /removed state\(s\)/i.test(content))
      );
    case "wire":
      return WIRE_TOOLS.has(toolName) || CREATE_UPDATE_TOOLS.has(toolName);
    case "inspect":
      return INSPECT_TOOLS.has(toolName);
    case "verify":
      return false;
  }
}

function doesToolOutputMentionTarget(
  target: string | undefined,
  content: string,
): boolean {
  if (!target) return true;
  const cleaned = target
    .toLowerCase()
    .replace(/[^a-z0-9\s/_-]/g, " ")
    .trim();
  if (!cleaned) return true;
  const lowerContent = content.toLowerCase();
  if (lowerContent.includes(cleaned)) return true;
  const tokens = cleaned.split(/[\s/]+/).filter((t) => t.length >= 3);
  if (tokens.length === 0) return true;
  return tokens.some((tok) => lowerContent.includes(tok));
}

/**
 * Updates step statuses based on succeeded tool outcomes in the current turn.
 */
export function reconcileDirectEditStepsWithToolOutcomes(
  steps: readonly DirectEditPlanStep[],
  toolMessages: ReadonlyArray<{ name?: unknown; content?: unknown; status?: unknown }>,
): DirectEditPlanStep[] {
  if (!Array.isArray(steps) || steps.length === 0) return [];

  const outcomes: ToolOutcomeRecord[] = toolMessages.map((m) => {
    const name = typeof m.name === "string" ? m.name : "";
    const content =
      typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? "");
    const isError =
      m.status === "error" ||
      content.startsWith("Failed") ||
      content.startsWith("Error:") ||
      content.startsWith("Blocked:") ||
      /"ok"\s*:\s*false/.test(content);
    return { name, content, isError };
  });

  const succeeded = outcomes.filter((o) => !o.isError && o.name);
  const nextSteps = steps.map((step) => {
    if (step.status === "done" || step.status === "skipped") {
      return { ...step };
    }
    const matchedSuccess = succeeded.some(
      (o) =>
        isStepOperationMatchedByTool(step, o.name, o.content) &&
        doesToolOutputMentionTarget(step.target, o.content),
    );
    if (matchedSuccess) {
      return { ...step, status: "done" as const };
    }
    return { ...step };
  });

  let assignedInProgress = false;
  return nextSteps.map((step) => {
    if (step.status === "done" || step.status === "skipped" || step.status === "failed") {
      return step;
    }
    if (!assignedInProgress) {
      assignedInProgress = true;
      return { ...step, status: "in_progress" as const };
    }
    return { ...step, status: "pending" as const };
  });
}

/**
 * Finalizes step statuses after verification completes.
 */
export function finalizeDirectEditStepsAfterVerify(
  steps: readonly DirectEditPlanStep[],
  params: { passed: boolean; canRetry: boolean },
): DirectEditPlanStep[] {
  if (!Array.isArray(steps) || steps.length === 0) return [];
  if (params.passed) {
    return steps.map((s) =>
      s.status === "skipped" ? s : { ...s, status: "done" as const },
    );
  }
  if (!params.canRetry) {
    return steps.map((s) =>
      s.status === "done" || s.status === "skipped"
        ? s
        : { ...s, status: "failed" as const },
    );
  }
  return [...steps];
}
