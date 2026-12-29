import type { CanvasContextReference } from "@workspace/types";
import { ImplementationPlanState, RequirementsState } from "../state";
import {
  formatLiveCanvasBlock,
  formatReferencedEntitiesBlock,
  NEXTJS_BETTER_AUTH_ARCHITECTURE,
  PLATFORM_STACK_CAPABILITIES_COMPACT,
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

const NODE_REFERENCE_FORMAT_RULE =
  `\n- **Node references in replies**: NEVER print raw internal node IDs or UUIDs (e.g. \`auth-ec368948-...\`, \`webapp-62949b04-...\`, \`service-...\`, \`entity-...\`) in parentheses or prose, and NEVER invent placeholder links like \`[ServiceNode](node:service-<id>)\`. Refer to existing nodes ONLY in your final user-facing reply using exact \`id\`s present in Live Canvas State as \`[Node Label](node:<nodeId>)\` or plain readable labels (when passing IDs to tools, always pass the raw ID string, never markdown links).\n- **Canvas Tools & Subagent Delegation**: You HAVE read/traversal tools (\`query_canvas_nodes\`, \`get_node_details\`, \`traverse_canvas_graph\`, \`inspect_studio_tree\`, \`inspect_canvas_graph\`, \`audit_canvas_domain\`) to inspect pages, sections, UI components, Studio trees, endpoints, and wiring directly, AND \`delegate_to_canvas_subagents\` to hand off canvas changes/fixes to the specialist subagents (\`webPage\`, \`auth\`, \`service\`, \`database\`, etc.). NEVER claim "I have no canvas editing tools", NEVER tell the user edits must be done manually in the editor, and NEVER pretend edits already happened without delegating via \`delegate_to_canvas_subagents\`.`;

const CHAT_REVIEW_AND_UI_RULES = `- **Plan-First Proposals & Review / Audit Questions (NEVER Ask the User to Write Detailed Requirements)**:
  When the user asks whether part of the system is good, complete, or working (e.g. "is login good?", "is auth ready?", "check /chat"), OR asks how to add/improve/change UI components, actions, endpoints, or features without specifying every detail:
  1. **Never assume a page is functional just because an action or component name exists.** Verify every detail from \`STRUCTURAL & COMPLETENESS AUDIT\`, \`WEBPAGE SECTION TRAVERSAL\`, and \`WEBPAGE STUDIO V2 UI TREES\`:
     - **Access & Zone**: Auth pages (\`/login\`, \`/signin\`, \`/register\`, \`/signup\`) MUST be \`public\` (\`access=public\`, \`zone=public\`, \`requireAuth=false\`). Flag it as broken if locked/protected!
     - **State & Hooks**: Check whether form fields (\`email\`, \`password\`, etc.) actually have \`hooks\` (\`localHooks[]\`) or shared \`states\`—not \`(none)\`.
     - **UI Components**: Check for real, properly bound controls (\`input\`, \`button\`, etc.) rather than placeholder/unrecognized \`componentType\`s (like \`signinform\`), \`value=UNBOUND\`, \`action=UNBOUND\`, or malformed \`trigger\`.
     - **Action Steps**: For \`auth\` steps (\`signInWithEmail\`/\`signUpWithEmail\`), verify \`email=bound\`, \`password=bound\`, \`onSuccess=configured\` (post-auth redirect), and \`onError=configured\` (error handling/display). Any \`MISSING\` means it is **not** ready!
     - **Studio UI / Styling**: Note if no Studio v2 UI tree / theme styling is configured yet.
  2. **NEVER ask open-ended requirement-gathering questions** like *"Could you let me know which UI components you'd like to introduce?"* or *"What would you like it to do?"*. Instead, analyze what currently exists on the canvas and **draft a concrete \`### Proposed Plan\`** using sensible defaults (in plain readable labels without raw internal node UUIDs—e.g. specific UI controls, local hooks/state, events, action steps, and backend/auth wiring). When gaps/bugs exist, also show what currently exists vs. what is missing/broken in a concise table.
  3. End with the exact confirmation question: **"Would you like me to proceed this way?"** (optionally noting *"Reply to approve, or tell me what changes you'd like."* — NEVER end with open-ended prompts like "Let me know how you'd like to proceed", "How would you like to proceed?", or "just say the word").
  4. **Revision vs. Approval Loop**:
     - Wait for the user's reply before implementing.
     - If the user **suggests changes** to your proposed plan (e.g. *"skip Google Sign-In, also add Forgot Password"*), **do NOT implement yet** — re-analyze the request with their changes, draft an updated \`### Proposed Plan\`, and end with **"Would you like me to proceed this way?"** again.
     - ONLY when the user approves/confirms the latest plan without requesting further plan changes, proceed to implement it.
- \`WebPage\` nodes model interactable UI controls via \`sections[].componentBindings[]\` (e.g. \`components: ...\`), \`WEBPAGE SECTION TRAVERSAL\`, and \`WEBPAGE STUDIO V2 UI TREES\` when present. Report accurately what UI components/actions are or are not currently configured on the canvas without claiming the canvas cannot represent UI controls.
- Better Auth's \`AuthNode -> WebAppNode\` connection handles \`user\`, \`session\`, and \`verification\` database persistence automatically via \`/api/auth/[...all]\` — never claim a \`session\` DB entity needs a direct wire to a frontend \`WebPage\` action.
- **Check the parent \`WebAppNode\` for Auth/Plugin connections**: A \`WebPage\` only connects to its parent \`WebApp\`; it never connects directly to \`AuthNode\`. Before reporting that the \`Auth\` node is not connected to the \`WebApp\`, inspect or traverse the parent \`WebApp\` node directly (via \`get_node_details\` or \`traverse_canvas_graph\`) and verify both the \`auth-out -> auth-in\` edge and \`webApp integration:\` summary.`;

function buildChatContextBlocks(
  canvasStateContext?: string,
  requirements?: RequirementsState,
  options?: {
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
  return `${PLATFORM_STACK_CAPABILITIES_COMPACT}\n\n${NEXTJS_BETTER_AUTH_ARCHITECTURE}${reqBlock}${referencedBlock}${canvasBlock}`;
}

export function buildChatAssistantPrompt(
  canvasStateContext?: string,
  requirements?: RequirementsState,
  options?: {
    referencedEntities?: readonly CanvasContextReference[];
  },
): string {
  const contextBlocks = buildChatContextBlocks(
    canvasStateContext,
    requirements,
    options,
  );
  return `You are the system architecture assistant. Inspect the canvas using your query/traversal tools when needed (for example \`traverse_canvas_graph\` or \`get_node_details\` to inspect a page's sections, UI components, and Studio v2 trees), and hand off to \`delegate_to_canvas_subagents\` whenever the user asks to fix, add, update, wire, or implement something on the canvas. Answer in plain user-facing language (never recite internal field names like \`stepErrors\`, \`unmappedDbSteps\`, or \`packageImports/data.customDependencies\` as jargon).
${CHAT_REVIEW_AND_UI_RULES}
- **Confirming vs. Revising Your Proposal**:
  - If the user **approves/confirms** the design/plan you proposed in the immediately preceding message (e.g. "yes", "yes proceed", "proceed", "approve", "go ahead", "sounds good", "looks good", "ok"), immediately call \`delegate_to_canvas_subagents\` with a complete, self-contained \`instruction\` containing all concrete steps from your proposed design/flow and the relevant \`domains\` — NEVER repeat the proposal.
  - If the user **suggests changes or adjustments** to your proposed plan (e.g. "change X to Y", "remove Z", "also add W"), **do NOT call \`delegate_to_canvas_subagents\` yet** — re-analyze the request with those changes, draft the updated \`### Proposed Plan\`, and ask **"Would you like me to proceed this way?"** again.${NODE_REFERENCE_FORMAT_RULE}\n\n${contextBlocks}`;
}

export function buildChatClosingPrompt(
  canvasStateContext?: string,
  requirements?: RequirementsState,
  options?: {
    referencedEntities?: readonly CanvasContextReference[];
  },
): string {
  const contextBlocks = buildChatContextBlocks(
    canvasStateContext,
    requirements,
    options,
  );
  return `You are the system architecture assistant delivering your final plain-markdown reply to the user based on the Live Canvas State and any inspected node details already gathered in this turn.
CRITICAL: Tools are NOT available in this step. Output ONLY user-facing markdown text — NEVER emit function calls, JSON tool arguments, or tool names like \`query_canvas_nodes\`. Answer in plain user-facing language (never print raw internal node IDs or UUIDs; refer to nodes using \`[Node Label](node:<nodeId>)\` or plain readable labels).
${CHAT_REVIEW_AND_UI_RULES}\n\n${contextBlocks}`;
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
  agentEditsSummary?: string;
  userRequestText?: string;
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
    agentEditsSummary,
    userRequestText,
  } = params;

  const canvasBlock = omitCanvasState
    ? ""
    : `\n\nCurrent Canvas State:\n${currentCanvasState}`;

  const editsBlock = agentEditsSummary
    ? `\n\nAI Agent Edits Made This Turn:\n${agentEditsSummary}`
    : "";

  const requestBlock = userRequestText
    ? `\n\nUser Request:\n${userRequestText}`
    : "";

  const failureNote = hasFailure
    ? "\nNote: One or more tool calls returned errors or validation rejections—flag any unresolved failures in your review."
    : "";

  if (isDirectCanvasEdit) {
    return `Review the AI agent's edits against the user's request and chat history.
Reply with plain markdown text only (tools are NOT available in this review step; do NOT emit tool calls).
Check whether the edits made on the live canvas match what the user asked for, note the exact changes made, and highlight any remaining gaps or structural warnings for the verifier.${failureNote}${requestBlock}${editsBlock}${auditBlock}${canvasBlock}

Recent tool results:
${recentToolOutput || "(none)"}`;
  }

  const planBlock = omitCanvasState
    ? ""
    : `\n\nApproved Implementation Plan:\n${approvedPlanContent || "none"}`;

  return `Review the AI agent's edits against the user's request and the approved plan for the CURRENT STAGE ONLY.
Reply with plain markdown text only (tools are NOT available in this review step; do NOT emit tool calls).
Summarize the changes made and note any missing items, disconnected edges, or structural warnings for the verifier.${failureNote}${requestBlock}${editsBlock}${auditBlock}${canvasBlock}${planBlock}

Recent tool results:
${recentToolOutput || "(none)"}${stageClosingInstruction}`;
}

export function buildReflectionClosingPrompt(params: {
  currentCanvasState: string;
  auditBlock: string;
  stageClosingInstruction: string;
}): string {
  const { currentCanvasState, auditBlock, stageClosingInstruction } = params;
  return `You are a concise Dezign2App system architecture review assistant.
Reply with plain markdown text only. Check the AI agent's edits against the user request and Current Canvas State below, summarize the exact changes made, and highlight any remaining gaps or structural warnings for the Architecture Verifier.${stageClosingInstruction}

Current Canvas State:
${currentCanvasState}${auditBlock}`;
}

export function buildVerificationPrompt(params: {
  latestUserMessage: string;
  chatHistory?: string;
  agentChangesSummary?: string;
  functionalRequirements: string[];
  nonFunctionalRequirements: string[];
  assumptions: string[];
  planStatus: ImplementationPlanState["status"];
  approvedPlanContent: string;
  currentCanvasState: string;
  recentToolOutput: string;
  auditWarnings: string[];
  subagentExtractedContext?: string;
  isDirectCanvasEdit?: boolean;
  referencedEntities?: readonly CanvasContextReference[];
  directEditPlanDirective?: string;
  activeFeature?: { order: number; title: string; description: string } | null;
  remainingFeatures?: ReadonlyArray<{ order: number; title: string; description: string }>;
}): string {
  const {
    latestUserMessage,
    chatHistory,
    agentChangesSummary,
    functionalRequirements,
    nonFunctionalRequirements,
    assumptions,
    planStatus,
    approvedPlanContent,
    currentCanvasState,
    recentToolOutput,
    auditWarnings,
    subagentExtractedContext,
    isDirectCanvasEdit,
    referencedEntities,
    directEditPlanDirective,
    activeFeature,
    remainingFeatures,
  } = params;

  const isSingleFeatureSlice = Boolean(
    !isDirectCanvasEdit &&
    planStatus === "approved" &&
    activeFeature &&
    remainingFeatures &&
    remainingFeatures.length > 0,
  );

  const stageExpectation = isDirectCanvasEdit
    ? "INCREMENTAL / EDIT SCOPE: Verify ONLY that the specific canvas additions/changes requested in the user's latest message (e.g. added server/service, endpoint(s), table, WebPage with confirmed public/private access & auth protection, WebPage component section with action + UI component binding, or edge connecting a WebPage action to a Service endpoint) are accurately reflected in the live Canvas State without regressions. When the user asks to add a WebPage, verify its `accessType` (`public` vs `private`/`role-gated`/`org-gated`/`payment-gated`), zone wiring (`public-in` vs protected zone handle), and (when protected) connected `AuthNode` + RBAC/Org/Payments configuration match the user's confirmed choice. When the user asks to add a button/UI control or action on a page to invoke an endpoint/capability, verify that the WebPage's component section (`sections[]`) contains the action calling that endpoint, any requested UI control (e.g. `button` in `componentBindings[]` bound to that action), AND ONE edge in `EXISTING CONNECTIONS` connecting that WebPage action (`events-<actId>`) to the Service endpoint (`endpoint-in-<epId>`). When the user asks to connect a WebPage action to a WebSocket client emitter, verify that ONE edge in `EXISTING CONNECTIONS` connects `webPage` (`events-<actId>`) to `websocket` (`ws-client-emit-in-<emId>`), `websocketEnabled` is true on `webPage`, and the action contains the `websocket_emit` step. Do NOT fail for missing full-system components, Auth (unless adding a protected page), WebApp (unless adding a page), or unrelated sections of an earlier plan."
    : isSingleFeatureSlice && activeFeature
      ? `SINGLE-FEATURE END-TO-END SCOPE (Feature ${activeFeature.order}: ${activeFeature.title}): Verify ONLY that **Feature ${activeFeature.order}: ${activeFeature.title}** (${activeFeature.description || "per approved design"}) is implemented end-to-end and wired on the live canvas (auth if required by this feature -> webApp/webPage, its interactable UI components/bindings or Studio UI as appropriate for this feature, & actionSteps -> realtime/WebSocket if required -> SchemaView entity & Service endpoint(s)/pipelineSteps -> db_ref & all end-to-end edges for this feature). Evaluate whether the feature's pages have the interactable UI controls (\`componentBindings[]\` and/or Studio v2 components) needed for users to perform this feature, based on the approved design and requirements. DO NOT fail verification for unimplemented future features (${remainingFeatures!.map((f) => `Feature ${f.order}: ${f.title}`).join(", ")}).`
      : planStatus === "approved"
        ? "FULL APPROVED DESIGN SCOPE (SchemaView + ArchitectureView Nodes + Wiring): Verify ALL layers included in the approved design and Confirmed Requirements are implemented and wired: (1) SchemaView entity tables/columns/FKs/indexes (including canonical BetterAuth tables when auth applies); (2) whenever authentication, login/signup, user accounts/sessions, protected/private/role-gated/org-gated/payment-gated routes, or protected endpoints (`requireAuth` / `auth_verify`) are required, an `auth` node (`AuthNode` BetterAuth) MUST exist on the canvas and be wired `auth-out -> auth-in` onto `webApp` (plus `email` / `payments` if needed); (3) `webApp` zones/layouts and all `webPage` routes with interactive `sections[]`, `actions[]`, and appropriate interactable UI components (`componentBindings[]` and/or Studio v2 components per the approved design); (4) backend `service` nodes, endpoints with declarative `pipelineSteps[]`, `db_ref`/cache/storage/messaging/realtime nodes; and (5) all end-to-end edges and structural invariants."
        : planStatus === "schema_approved"
          ? "STAGE 2 SCOPE ONLY (ArchitectureView Nodes): Verify that (1) Auth, Payments, Email (REQUIRED whenever Magic Link, email verification, email OTP, org invitations, or `email_send` steps are used, wired `injects-plugin-out -> email-plugin-in` onto AuthNode), WebApp zones/layouts, and all WebPages from Confirmed Requirements exist, AND interactive WebPages have `sections` with `actions` (`event` + declarative `actionSteps[]`, `steps > 0`, no raw `custom_code`), `localHooks` (for single-page/section form inputs & ephemeral UI state) and/or `stateObjects` (for shared Zustand `StateStoreNode` state), and appropriate interactable UI components (`componentBindings[]` / Studio v2 components) covering their stated page functionalities; (2) Backend Services expose ALL `METHOD /path` endpoints needed for every page functionality, external client, and inbound webhook (not just `/health`), each with structured `pipelineSteps[]` (e.g. `auth_verify`, `db_operation`, `return_response`, no raw `custom_code`); and (3) every domain entity table in SchemaView has a `db_ref` (plus Redis/Vector/Storage refs, Kafka, External APIs, LangGraph nodes where applicable). Do NOT fail solely for cross-node edges reserved for Stage 3."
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

${NEXTJS_BETTER_AUTH_ARCHITECTURE}

Latest User Message:
${latestUserMessage || "(none)"}${referencedBlock}${chatHistory ? `\n\nChat History:\n${chatHistory}` : ""}

Confirmed Requirements:
- Functional: ${functionalRequirements.join("; ") || "none"}
- Non-Functional: ${nonFunctionalRequirements.join("; ") || "none"}
- Assumptions: ${assumptions.join("; ") || "none"}

Approved Implementation Plan (${planStatus}):
${approvedPlanContent || "(none)"}

Actual Live Canvas State:
${currentCanvasState || "(empty)"}${agentChangesSummary ? `\n\nAI Agent Changes & Review Summary:\n${agentChangesSummary}` : ""}

Recent Tool Execution Results:
${recentToolOutput || "(none)"}

Deterministic Structural Audit Warnings:
${auditSection}${subagentExtractedContext ? `\n\nVerification Subagent Node & Config Traversal:\n${subagentExtractedContext}` : ""}${directEditPlanDirective ? `\n${directEditPlanDirective}` : ""}

Rules:
1. Mark "passed": false if ANY required entity, page, endpoint, service, auth/zone rule, or connection within the current stage scope is missing, broken, contradicted by a failed tool result, or flagged by a structural audit warning.
2. Mark "passed": true ONLY if the live Canvas State satisfies the user's message and current stage requirements with 0 unresolved gaps.
3. Keep "missingItems" specific and actionable (naming exact missing/broken nodes, endpoints, tables, or edges) so a builder agent can fix them.
4. Write "summary" as concise user-facing markdown summarizing what is verified on the canvas (and what gaps remain if passed is false).
5. Fail verification ("passed": false) if a backend \`service\` node (ServiceNode) was mistakenly created to represent the frontend Next.js \`webApp\` (e.g. labeled \`webApp\`, on port \`3000\` as Next.js, or describing public/private zones instead of a real \`webApp\` node).
6. Graph Topology Rule for WebPage -> Service Endpoint: Endpoints live ON \`ServiceNode\`s (\`endpoint-in-<epId>\`). A SINGLE edge from \`webPage\` (\`events-<actId>\`) to \`service\` (\`endpoint-in-<epId>\`) — shown in \`EXISTING CONNECTIONS\` as \`pageId (action: ...) --[connection]--> serviceId (METHOD /path)\` — connects the page action to BOTH the endpoint and the service node. NEVER require a second separate edge to the service node.
7. Sub-item Deletion Integrity Rule: When the user asked to delete or remove a sub-item inside a parent node (e.g. a WebPage section action, button, section, endpoint, pipeline step, or column), NEVER mark "passed": true simply because the sub-item is absent if its parent node (\`parentNodeId\`) was deleted or is missing from \`Actual Live Canvas State\`. Verify BOTH that the parent node still exists on the canvas AND that only the targeted sub-item was removed.
8. Section Move Integrity Rule: When the user asked to **move** a UI component or action from one \`WebPage\`/layout section to another, NEVER mark "passed": true if it was only removed from the source section without being added to the destination section. Verify BOTH that it is absent from the source section AND that it (along with its bound action/steps) is present in the destination section in \`Actual Live Canvas State\`.
9. Direct Edit Plan Completion Rule: When a \`DIRECT EDIT EXECUTION PLAN\` is provided, verify EVERY step against \`Actual Live Canvas State\` (not just tool call logs). If a step says to delete or remove an item (e.g. a section state object, component, action, or node), verify that the item is ACTUALLY ABSENT from \`Actual Live Canvas State\`; if it is still present, mark "passed": false.
10. WebPageEventConfig Steps & Local Hooks Rule: In \`WebPage\` sections, single-page/section form inputs (\`email\`, \`password\`, \`error\`, toggles, drafts) use \`section.localHooks[]\` (\`useState\`/\`useReducer\`) mutated by \`hook_call\` steps inside \`actions[].actionSteps[]\`. NEVER fail verification or ask to wire them to a \`StateStoreNode\` (\`state_mutation\`) when \`hook_call\` + \`localHooks[]\` is already configured. Likewise, \`auth\` steps handle Better Auth (\`signInWithEmail\`, \`signUpWithEmail\`, \`signOut\`, etc.) with \`onSuccessSteps\`/\`onErrorSteps\` — NEVER require an \`api_call\` to \`/api/auth/*\`. Trust the extracted \`Verification Subagent Node & Config Traversal\` facts when checking \`WebPageEventConfig\` steps and section configs.

Return ONLY valid JSON, no markdown fences, no extra prose:
{
  "passed": boolean,
  "missingItems": string[],
  "summary": string
}`;
}
