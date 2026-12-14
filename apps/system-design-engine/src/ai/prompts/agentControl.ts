import type { CanvasContextReference } from "@workspace/types";
import { ImplementationPlanState, RequirementsState } from "../state";
import {
  formatLiveCanvasBlock,
  formatReferencedEntitiesBlock,
  hasLiveCanvasState,
} from "./canvasContext";

function summarizeSpecsForIntent(items: string[], maxItems = 8, maxChars = 600): string {
  if (items.length === 0) return "none yet";
  const selected = items.slice(0, maxItems);
  let joined = selected.join("; ");
  if (joined.length > maxChars) {
    joined = `${joined.slice(0, maxChars)}...`;
  }
  const remaining = items.length - selected.length;
  return remaining > 0 ? `${joined} (+${remaining} more)` : joined;
}

export function buildIntentIdentifierPrompt(params: {
  hasPriorAssistantTurns: boolean;
  existing: RequirementsState;
  plan: ImplementationPlanState;
  conversationContext: string;
  canvasStateContext?: string;
  referencedEntities?: readonly CanvasContextReference[];
}): string {
  const {
    hasPriorAssistantTurns,
    existing,
    plan,
    conversationContext,
    canvasStateContext,
    referencedEntities,
  } = params;
  const isCanvasEmpty = !hasLiveCanvasState(canvasStateContext);
  const liveCanvasSummary = !isCanvasEmpty
    ? canvasStateContext!.trim().slice(0, 800)
    : "Canvas is empty.";
  const referencedBlock = formatReferencedEntitiesBlock(referencedEntities);

  const existingCanvasComponentRule = isCanvasEmpty
    ? `- Note: The canvas is currently EMPTY. If the user asks to build an app or AI Agent (e.g. "help me build an AI Agent"), set "intent": "CREATE_SYSTEM", "affectsRequirements": true, "readyForRequirementsSync": false, "planDecision": "not_applicable". Only set "intent": "EDIT_SYSTEM", "affectsRequirements": false when they explicitly ask to add a single concrete infrastructure node (e.g. "add a simple server").`
    : `- If the user asks to directly build, add, edit, fix, resolve, map, remove, or connect specific components/features/errors on the existing canvas (e.g. "build a simple ai agent", "add a simple server", "add an endpoint", "can you fix it?", "fix the mapping"), or is replying to an assistant clarification question (e.g. "public", "private", access control), set "intent": "EDIT_SYSTEM", "affectsRequirements": false, "readyForRequirementsSync": false, "planDecision": "not_applicable".`;

  const gateContext =
    existing.status === "confirmed" && plan.status === "none"
      ? `Requirements are already confirmed, and no architecture design plan exists yet.
Do NOT automatically return CREATE_SYSTEM unless the user EXPLICITLY asks to generate, propose, create, or move to the architecture design plan / design specification from the confirmed specs.
- If the user says something is missing in req/specs/requirements, or asks to add, update, change, or include an app-level feature/page/capability in requirements or specs, set "intent": "EDIT_SYSTEM", "affectsRequirements": true, "readyForRequirementsSync": false, "planDecision": "not_applicable".
${existingCanvasComponentRule}
- If the user is asking a question, discussing tradeoffs, or asking for an explanation (not requesting a Design Spec or canvas edit), set "intent": "CHAT", "affectsRequirements": false, "readyForRequirementsSync": false, "planDecision": "not_applicable".
- ONLY set "intent": "CREATE_SYSTEM", "affectsRequirements": false when the user explicitly requests generating/proposing the architecture design plan or starting a full-system design spec.`
      : !hasPriorAssistantTurns
        ? `This is the FIRST message in a brand-new chat (the assistant has not asked discovery questions or proposed a plan in this chat yet). If the user is asking to design or build an app, system, or AI agent from scratch on an empty canvas (e.g. "help me build a simple chat app", "help me build an AI Agent"), set "intent": "CREATE_SYSTEM", "affectsRequirements": true, "readyForRequirementsSync": false, "planDecision": "not_applicable". ${isCanvasEmpty ? 'Only if they ask to add a single concrete infrastructure node (e.g. "add a simple server"), set "intent": "EDIT_SYSTEM", "affectsRequirements": false.' : 'If they are asking to directly add/modify/remove/connect a specific canvas component (e.g. a server/service, endpoint, table, cache, or edge), set "intent": "EDIT_SYSTEM", "affectsRequirements": false, "readyForRequirementsSync": false, "planDecision": "not_applicable".'}`
        : existing.status !== "confirmed"
          ? `The assistant is currently gathering or refining requirements in Discovery. The UI already provides a "Confirm & Generate Design" button, so users will chat to discuss or edit requirements before confirming.
Set "readyForRequirementsSync": true ONLY if the user explicitly confirms the specs or asks to proceed/use defaults (e.g. "confirm requirements", "looks good, proceed to design", "use defaults", "skip questions").
If the user provides route/feature clarifications, corrections, or edits (e.g. clarifying what /chat vs /chat/:id should do), set "readyForRequirementsSync": false and "affectsRequirements": true so the Discovery Draft gets updated instead of jumping to Design.`
          : plan.status === "proposed" ||
              plan.status === "schema_built" ||
              plan.status === "nodes_built"
            ? `The assistant just proposed an architecture stage (plan, schema, or nodes) and is awaiting approval.
Determine "planDecision": "approve" if the user accepts it (e.g. "looks good", "proceed",
"build it"), "revise" if they explicitly want changes to the proposed design plan or stage, or "not_applicable" if their message is a pure question or a direct canvas component edit unrelated to approving/revising the plan.`
            : plan.status === "edges_built"
              ? `The architecture has already been built onto the live canvas (edges_built).
If the user asks to add, edit, remove, or connect specific canvas components (e.g. add a server/service, endpoint, database/table, cache, page, or edge), set "intent": "EDIT_SYSTEM", "affectsRequirements": false, "planDecision": "not_applicable".
Only set "affectsRequirements": true if the user explicitly asks to redesign the whole system or start a brand-new architecture plan.`
              : `The architecture plan is approved and in stage execution (${plan.status}).
If the user asks to execute the current build stage (Schema, Nodes, or Wiring) based on the approved plan, set "intent": "EDIT_SYSTEM", "affectsRequirements": false, "planDecision": "not_applicable".`;

  return `Analyze the user's latest message in the context of the recent conversation and determine the intent.
Available Intents:
- CREATE_SYSTEM: The user wants to build a new system architecture from scratch.
- EDIT_SYSTEM: The user wants to modify the existing system (add/edit/fix/map/delete/connect nodes, pipeline steps, endpoint schemas, webApp zones, pages, layouts, auth, state stores, services, endpoints, DBs, Kafka, external APIs, or LangGraph agents).
- CHAT: The user is ONLY asking a pure question or making a trivial comment that does NOT involve any canvas change whatsoever.

Also determine "affectsRequirements": true only if the message introduces a NEW app-level capability,
page, scale target, or constraint that requires updating Discovery/Requirements before planning.
Direct canvas component additions or structural edits (e.g. adding a server/service, endpoint, database, cache, or edge) MUST set "affectsRequirements": false.
Answers to clarifying questions or plan-approval replies are also false.

${gateContext}

Confirmed Requirements So Far:
Functional: ${summarizeSpecsForIntent(existing.functional)}
Non-Functional: ${summarizeSpecsForIntent(existing.nonFunctional, 6, 400)}

Live Canvas State (Current Codebase):
${liveCanvasSummary}${referencedBlock}

Return ONLY JSON, no prose, no markdown fences:
{
  "intent": "CREATE_SYSTEM" | "EDIT_SYSTEM" | "CHAT",
  "affectsRequirements": boolean,
  "readyForRequirementsSync": boolean,
  "planDecision": "approve" | "revise" | "not_applicable"
}

Recent Conversation Context:
${conversationContext}`;
}

const NODE_REFERENCE_FORMAT_RULE =
  `\n- **Node references in replies**: NEVER print raw internal node IDs or UUIDs (e.g. \`auth-ec368948-...\`, \`webapp-62949b04-...\`, \`service-...\`, \`entity-...\`) in parentheses or prose. Refer to nodes by their human-readable label as clickable links \`[Node Label](node:<nodeId>)\` (using the exact \`id\` from Live Canvas State inside the \`node:\` link target) or plain readable labels.`;

export function buildChatAssistantPrompt(
  canvasStateContext?: string,
  requirements?: RequirementsState,
  options?: {
    askBeforeSpecOrPlanEdit?: boolean;
    plan?: ImplementationPlanState;
    referencedEntities?: readonly CanvasContextReference[];
  },
): string {
  const canvasBlock =
    formatLiveCanvasBlock(canvasStateContext, "Live Canvas State", 12000) ||
    "\n\nLive Canvas State: Canvas is empty.";
  const referencedBlock = formatReferencedEntitiesBlock(
    options?.referencedEntities,
  );
  const reqBlock =
    requirements && requirements.functional.length > 0
      ? `\n\nRequirements (${requirements.status}):\n- Functional: ${summarizeSpecsForIntent(requirements.functional, 12, 900)}\n- Non-Functional: ${summarizeSpecsForIntent(requirements.nonFunctional, 8, 500)}`
      : "";
  if (options?.askBeforeSpecOrPlanEdit) {
    const hasPlan = Boolean(options.plan && options.plan.status !== "none");
    return `You are a helpful, concise system architecture assistant.
Project Specs are already configured${hasPlan ? ` (and a Design Plan is already at status "${options.plan!.status}")` : ""}, so do NOT pull up the Design & Security Input form or regenerate the Design Plan automatically.
Briefly acknowledge the user's request and ask whether they want you to:
1. **Edit the existing Specs / Design Plan** first, or
2. **Apply changes directly** on the live canvas without changing Specs/Plan.${NODE_REFERENCE_FORMAT_RULE}${reqBlock}${referencedBlock}${canvasBlock}`;
  }
  return `You are a helpful, concise system architecture assistant. Answer the user's question directly based on the requirements and Live Canvas State below. When the user asks about errors, warnings, or unmapped fields, inspect \`DETECTED PIPELINE / STEP ERRORS\`, \`stepErrors=[...]\`, and \`unmappedDbSteps=[...]\` in Live Canvas State directly (never ask them to paste logs or code that is already shown in Live Canvas State), and offer clear next steps if relevant. When asked about installed packages on a \`TransformerNode\`, inspect BOTH \`installedPackages=[...]\` / \`data.customDependencies\` (packages installed via the UI Packages tab) AND \`packageImports\` (ES/TS imports wired into \`compiledCode\`). When updating a \`TransformerNode\`'s logic, use \`update_transformer_function\` (never \`patch_node_data\`) with \`functionBody\` containing ONLY the inner function body — never \`require(...)\`, \`import\`, \`function fn(input)\`, or \`input.<field>\`; reference destructured \`inputSchema\` params directly, call \`packageImports\` symbols directly, and ALWAYS return a plain object matching \`returnSchema\`. To inspect (\`action="list"\`), add, update, or remove npm packages or top-level imports (\`packageImports\`) on an existing \`TransformerNode\`, use \`configure_transformer_packages\`.${NODE_REFERENCE_FORMAT_RULE}${reqBlock}${referencedBlock}${canvasBlock}`;
}

export function getStageClosingInstruction(planStatus: ImplementationPlanState["status"]): string {
  if (planStatus === "approved") {
    return `\n\nSTAGE CLOSING: If all SchemaView & shared Types items for Stage 1 are complete (no more tool calls needed), ask the user to confirm before proceeding to build the GraphView nodes (Auth, WebApp, Pages, State Stores, Services, Refs, Brokers, AI).`;
  }
  if (planStatus === "schema_approved") {
    return `\n\nSTAGE CLOSING: If all GraphView nodes & sub-configs for Stage 2 are complete (no more tool calls needed), ask the user to review before final wiring/verification.`;
  }
  if (planStatus === "nodes_approved") {
    return `\n\nSTAGE CLOSING: If all connections, side-effects, and audit checks are complete, give a concise summary of the finished architecture.`;
  }
  return "";
}

export function buildReflectionPrompt(params: {
  hasFailure: boolean;
  recentToolOutput: string;
  currentCanvasState: string;
  approvedPlanContent?: string;
  auditBlock: string;
  stageClosingInstruction: string;
  isDirectCanvasEdit?: boolean;
  omitCanvasState?: boolean;
}): string {
  const {
    hasFailure,
    recentToolOutput,
    currentCanvasState,
    approvedPlanContent,
    auditBlock,
    stageClosingInstruction,
    isDirectCanvasEdit,
    omitCanvasState,
  } = params;

  const canvasBlock = omitCanvasState
    ? ""
    : `\n\nCurrent Canvas State:\n${currentCanvasState}`;

  if (hasFailure) {
    return `Some tool calls returned errors or validation rejections. Inspect the messages below, fix ONLY the failing calls with accurate node IDs and modern handles via \`connect_graph_nodes\` / cluster upsert tools, and do not re-create already succeeded nodes.\n\nRecent tool results:\n${recentToolOutput}${canvasBlock}${auditBlock}`;
  }

  if (isDirectCanvasEdit) {
    return `Verify the live Canvas State against the user's latest direct edit request (do NOT rebuild unrelated parts of any prior plan and do NOT ask for confirmation).
If the requested component(s) and their sub-configs are complete — for example:
- if the user asked to add a server/service for an action like creating a conversation, verify BOTH the \`service\` node (\`upsert_service\`) AND its endpoint(s) (\`upsert_service_endpoint\`) exist;
- if the user asked to add a button/control or action on a page to invoke/call a service endpoint (or connect a page to an endpoint), verify BOTH that the \`webPage\` component section contains the action with its \`api_call\` step (and \`componentBindings[]\` such as a \`button\` bound to \`actionName\` when a UI control was requested) via \`add_web_page_action\` or \`upsert_web_page_section\` (reusing the existing \`secId\` and existing \`endpointId\` — never duplicating an existing \`service\` endpoint or \`webPage\`) AND that ONE edge in \`EXISTING CONNECTIONS\` connects \`webPage\` (\`events-<actId>\`) to \`service\` (\`endpoint-in-<epId>\`) (\`connect_graph_nodes\`) —
- if the user asked to connect a WebPage action to a WebSocket client emitter, verify BOTH that \`webPage\` has \`websocketEnabled: true\` + a \`websocket_emit\` step on that action AND that ONE edge in \`EXISTING CONNECTIONS\` connects \`webPage\` (\`events-<actId>\`) to \`websocket\` (\`ws-client-emit-in-<emId>\`) —
- if the user asked to rename an action on a \`webPage\`, verify that \`rename_web_page_action\` renamed ONLY that action in-place (preserving its \`actionId\`, \`actionSteps\`, and connected edges) —
- if the user asked to delete/remove an action from a \`webPage\`, verify that \`remove_web_page_action\` removed ONLY that action (and NOT the \`webPage\` node itself!) —
- if the user asked to add a new \`webPage\`, verify its \`accessType\` (\`public\` vs \`private\`/\`role-gated\`/\`org-gated\`/\`payment-gated\`) and \`webApp\` zone handle match what the user confirmed, and when protected, verify an \`auth\` node (\`AuthNode\`) is configured and wired (\`auth-out -> auth-in\`) with any required RBAC/Org/Payments config —
respond concisely WITHOUT calling tools.
If a requested action, endpoint, DB ref, or connection from the user's edit request is still missing, call the exact modern tools now.${auditBlock}${canvasBlock}

Recent tool results:
${recentToolOutput}`;
  }

  return `Verify the live Canvas State against the approved plan for the CURRENT STAGE ONLY.
If everything required for this stage is created and properly wired (no missing entities, zones, layouts, sections, state stores, endpoints, or connections), respond concisely WITHOUT calling tools.
If anything is still missing or disconnected for the current stage, call the exact modern tools now.${auditBlock}${canvasBlock}

Approved Implementation Plan:
${approvedPlanContent || "none"}

Recent tool results:
${recentToolOutput}${stageClosingInstruction}`;
}

export function buildReflectionClosingPrompt(params: {
  currentCanvasState: string;
  auditBlock: string;
  stageClosingInstruction: string;
}): string {
  const { currentCanvasState, auditBlock, stageClosingInstruction } = params;
  return `You are a concise Dezign2App system architecture assistant summarizing the completed stage.
Reply with plain markdown text only. Base your summary strictly on the Current Canvas State below, highlight any remaining structural warnings, and tell the user what to review or confirm next.${stageClosingInstruction}

Current Canvas State:
${currentCanvasState}${auditBlock}`;
}

export function buildVerificationPrompt(params: {
  latestUserMessage: string;
  functionalRequirements: string[];
  nonFunctionalRequirements: string[];
  assumptions: string[];
  planStatus: ImplementationPlanState["status"];
  approvedPlanContent: string;
  currentCanvasState: string;
  recentToolOutput: string;
  auditWarnings: string[];
  isDirectCanvasEdit?: boolean;
  referencedEntities?: readonly CanvasContextReference[];
}): string {
  const {
    latestUserMessage,
    functionalRequirements,
    nonFunctionalRequirements,
    assumptions,
    planStatus,
    approvedPlanContent,
    currentCanvasState,
    recentToolOutput,
    auditWarnings,
    isDirectCanvasEdit,
    referencedEntities,
  } = params;

  const stageExpectation = isDirectCanvasEdit
    ? "INCREMENTAL / EDIT SCOPE: Verify ONLY that the specific canvas additions/changes requested in the user's latest message (e.g. added server/service, endpoint(s), table, WebPage with confirmed public/private access & auth protection, WebPage component section with action + UI component binding, or edge connecting a WebPage action to a Service endpoint) are accurately reflected in the live Canvas State without regressions. When the user asks to add a WebPage, verify its `accessType` (`public` vs `private`/`role-gated`/`org-gated`/`payment-gated`), zone wiring (`public-in` vs protected zone handle), and (when protected) connected `AuthNode` + RBAC/Org/Payments configuration match the user's confirmed choice. When the user asks to add a button/UI control or action on a page to invoke an endpoint/capability, verify that the WebPage's component section (`sections[]`) contains the action calling that endpoint, any requested UI control (e.g. `button` in `componentBindings[]` bound to that action), AND ONE edge in `EXISTING CONNECTIONS` connecting that WebPage action (`events-<actId>`) to the Service endpoint (`endpoint-in-<epId>`). When the user asks to connect a WebPage action to a WebSocket client emitter, verify that ONE edge in `EXISTING CONNECTIONS` connects `webPage` (`events-<actId>`) to `websocket` (`ws-client-emit-in-<emId>`), `websocketEnabled` is true on `webPage`, and the action contains the `websocket_emit` step. Do NOT fail for missing full-system components, Auth (unless adding a protected page), WebApp (unless adding a page), or unrelated sections of an earlier plan."
    : planStatus === "approved"
      ? "STAGE 1 SCOPE ONLY (SchemaView & shared Types): Verify that ALL domain/application entity tables needed for every `[Page ...]`, `[Client ...]`, and `[Webhook ...]` functionality in Confirmed Requirements (not just BetterAuth/Creem/LangGraph tables), plus canonical BetterAuth/Creem tables and LangGraph checkpointer tables (if applicable), Redis schemas, and shared Types nodes exist in SchemaView with columns, FK relations, and explicit indexes. Fail if only auth/billing tables were created (or only LangGraph checkpointer tables) when the app has domain features. Do NOT fail for GraphView nodes (WebApp, WebPages, Auth, Services, Edges) yet."
      : planStatus === "schema_approved"
        ? "STAGE 2 SCOPE ONLY (GraphView Nodes): Verify that (1) Auth, Payments, Email (REQUIRED whenever Magic Link, email verification, email OTP, org invitations, or `email_send` steps are used, wired `injects-plugin-out -> email-plugin-in` onto AuthNode), WebApp zones/layouts, and all WebPages from Confirmed Requirements exist, AND interactive non-auth WebPages have `sections` with `actions` (`event` + declarative `actionSteps[]`, `steps > 0`, no raw `custom_code`) and `stateObjects` covering their stated page functionalities; (2) Backend Services expose ALL `METHOD /path` endpoints needed for every page functionality, external client, and inbound webhook (not just `/health`), each with structured `pipelineSteps[]` (e.g. `auth_verify`, `db_operation`, `return_response`, no raw `custom_code`); and (3) every domain entity table in SchemaView has a `db_ref` (plus Redis/Vector/Storage refs, Kafka, External APIs, LangGraph nodes where applicable). Do NOT fail solely for cross-node edges reserved for Stage 3."
        : planStatus === "nodes_approved"
          ? "STAGE 3 & FULL SYSTEM SCOPE (Wiring + End-to-End): Verify that all WebPages, WebPage action -> Service endpoint wires, Service <-> db_ref/Redis/Kafka connections, Auth <-> WebApp connections, and structural invariants are complete and aligned with the user request, requirements, and approved plan."
          : "INCREMENTAL / EDIT SCOPE: Verify that the specific changes requested in the user's latest message are accurately reflected in the live Canvas State without regressions.";

  const auditSection =
    auditWarnings.length > 0
      ? auditWarnings.map((w) => `- ${w}`).join("\n")
      : "None (0 structural invariant warnings)";

  const referencedBlock = formatReferencedEntitiesBlock(referencedEntities);

  return `You are a strict System Architecture Verification Agent.
Compare the USER'S MESSAGE, CONFIRMED REQUIREMENTS, and APPROVED PLAN against the ACTUAL LIVE CANVAS IMPLEMENTATION and TOOL RESULTS.

${stageExpectation}

Latest User Message:
${latestUserMessage || "(none)"}${referencedBlock}

Confirmed Requirements:
- Functional: ${functionalRequirements.join("; ") || "none"}
- Non-Functional: ${nonFunctionalRequirements.join("; ") || "none"}
- Assumptions: ${assumptions.join("; ") || "none"}

Approved Implementation Plan (${planStatus}):
${approvedPlanContent || "(none)"}

Actual Live Canvas State:
${currentCanvasState || "(empty)"}

Recent Tool Execution Results:
${recentToolOutput || "(none)"}

Deterministic Structural Audit Warnings:
${auditSection}

Rules:
1. Mark "passed": false if ANY required entity, page, endpoint, service, auth/zone rule, or connection within the current stage scope is missing, broken, contradicted by a failed tool result, or flagged by a structural audit warning.
2. Mark "passed": true ONLY if the live Canvas State satisfies the user's message and current stage requirements with 0 unresolved gaps.
3. Keep "missingItems" specific and actionable (naming exact missing/broken nodes, endpoints, tables, or edges) so a builder agent can fix them.
4. Write "summary" as concise user-facing markdown summarizing what is verified on the canvas (and what gaps remain if passed is false).
5. Fail verification ("passed": false) if a backend \`service\` node (ServiceNode) was mistakenly created to represent the frontend Next.js \`webApp\` (e.g. labeled \`webApp\`, on port \`3000\` as Next.js, or describing public/private zones instead of a real \`webApp\` node).
6. Graph Topology Rule for WebPage -> Service Endpoint: Endpoints live ON \`ServiceNode\`s (\`endpoint-in-<epId>\`). A SINGLE edge from \`webPage\` (\`events-<actId>\`) to \`service\` (\`endpoint-in-<epId>\`) — shown in \`EXISTING CONNECTIONS\` as \`pageId (action: ...) --[connection]--> serviceId (METHOD /path)\` — connects the page action to BOTH the endpoint and the service node. NEVER require a second separate edge to the service node.
7. Sub-item Deletion Integrity Rule: When the user asked to delete or remove a sub-item inside a parent node (e.g. a WebPage section action, button, section, endpoint, pipeline step, or column), NEVER mark "passed": true simply because the sub-item is absent if its parent node (\`parentNodeId\`) was deleted or is missing from \`Actual Live Canvas State\`. Verify BOTH that the parent node still exists on the canvas AND that only the targeted sub-item was removed.

Return ONLY valid JSON, no markdown fences, no extra prose:
{
  "passed": boolean,
  "missingItems": string[],
  "summary": string
}`;
}
