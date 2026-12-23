import type { RunnableConfig } from "@langchain/core/runnables";
import { BaseMessage, HumanMessage, SystemMessage } from "@langchain/core/messages";
import type {
  CanvasContextReference,
  DirectEditPlanStep,
  DirectEditStepOperation,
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

const directEditPlanResponseSchema = z.object({
  isValid: z.boolean(),
  validationMessage: z.string().optional(),
  steps: z.array(directEditStepSchema).max(10).optional(),
});

export interface DirectEditPlanResult {
  isValid: boolean;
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
  config?: RunnableConfig;
}): Promise<DirectEditPlanResult> {
  const {
    llm,
    userMessage,
    liveCanvasContext,
    referencedEntities,
    recentMessages,
    config,
  } = params;

  if (!userMessage.trim()) {
    return { isValid: true, steps: [] };
  }

  const systemPrompt = `You are a Direct Canvas Edit Validator & Planner.
Inspect the user's request (and Recent Conversation History, if provided) against the Live Canvas State and Referenced Entities.

1. VALIDATION:
- Check whether the request is valid and actionable against the Live Canvas State:
  - If the User Request is a confirmation or follow-up (e.g. "yes", "yes please", "yes proceed", "go ahead", "do option 1") to an Assistant proposal or question in Recent Conversation History, resolve the concrete target and actions from that history and set "isValid": true.
  - If the user asks to modify, move, rename, connect, or delete an existing node, section, component, action, endpoint, or table, verify that the referenced source element exists in Live Canvas State (or Referenced Entities).
  - Creating a NEW destination section, node, endpoint, or table that does not exist yet is VALID.
  - Only if the source element to move/modify/delete is missing from the canvas, or the request remains genuinely ambiguous/contradictory EVEN WITH Recent Conversation History, set "isValid": false and provide a clear, concise "validationMessage" explaining what is missing or unclear.
  - If the request is valid, set "isValid": true.

2. ORDERED EXECUTION STEPS (when isValid is true):
- List the exact ordered operations to perform (1 to 10 concise steps).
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

  const userPrompt = `User Request:
${userMessage}${recentHistoryBlock}

Referenced Entities:
${formatReferencedEntitiesSummary(referencedEntities)}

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

export function formatDirectEditPlanDirective(
  steps: readonly DirectEditPlanStep[],
): string {
  if (!Array.isArray(steps) || steps.length === 0) return "";
  const lines = steps.map((s) => {
    const tag = s.status.toUpperCase();
    const target = s.target ? ` [target: ${s.target}]` : "";
    return `${s.order}. [${tag}] (${s.operation}) ${s.title}${target}`;
  });
  return `\n\nDIRECT EDIT EXECUTION PLAN (execute ALL pending/in_progress steps in order; do NOT stop until every step is complete):\n${lines.join("\n")}`;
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
  "remove_graph_element",
  "delete_graph_edge",
  "delete_edge",
]);

const WIRE_TOOLS = new Set([
  "connect_graph_nodes",
  "connect_web_page_to_zone",
  "connect_hook_edge",
]);

interface ToolOutcomeRecord {
  name: string;
  content: string;
  isError: boolean;
}

function isStepOperationMatchedByTool(
  operation: DirectEditStepOperation,
  toolName: string,
  content: string,
): boolean {
  switch (operation) {
    case "create":
    case "update":
      return CREATE_UPDATE_TOOLS.has(toolName);
    case "delete":
      return (
        DELETE_TOOLS.has(toolName) ||
        (toolName === "upsert_web_page_section" && /removed state\(s\)/i.test(content))
      );
    case "wire":
      return WIRE_TOOLS.has(toolName) || CREATE_UPDATE_TOOLS.has(toolName);
    case "inspect":
      return toolName === "inspect_canvas_graph";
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
        isStepOperationMatchedByTool(step.operation, o.name, o.content) &&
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
