import type { CanvasContextReference } from "@workspace/types";
import { ImplementationPlanState, RequirementsState } from "../state";
import {
  formatLiveCanvasBlock,
  formatReferencedEntitiesBlock,
  PLATFORM_STACK_CAPABILITIES,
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
  `\n- **Node references in replies**: NEVER print raw internal node IDs or UUIDs (e.g. \`auth-ec368948-...\`, \`webapp-62949b04-...\`, \`service-...\`, \`entity-...\`) in parentheses or prose, and NEVER invent placeholder links like \`[ServiceNode](node:service-<id>)\`. Refer to existing nodes ONLY using exact \`id\`s present in Live Canvas State as \`[Node Label](node:<nodeId>)\` or plain readable labels.\n- **Read-Only Honesty Rule**: You have NO canvas editing tools in Chat mode. NEVER pretend to create, update, or wire nodes/endpoints/tables (e.g. never write "Continuing: ... ServiceNode creation:" or "Routes to add:").`;

export function buildChatAssistantPrompt(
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
  return `You are a helpful, concise system architecture assistant. Answer the user's question directly based on the requirements and Live Canvas State below. When the user asks about errors, warnings, or unmapped fields, inspect \`DETECTED PIPELINE / STEP ERRORS\`, \`stepErrors=[...]\`, and \`unmappedDbSteps=[...]\` in Live Canvas State directly (never ask them to paste logs or code that is already shown in Live Canvas State), and offer clear next steps if relevant. When asked about installed packages on a \`TransformerNode\`, inspect BOTH \`installedPackages=[...]\` / \`data.customDependencies\` (packages installed via the UI Packages tab) AND \`packageImports\` (ES/TS imports wired into \`compiledCode\`). When updating a \`TransformerNode\`'s logic, use \`update_transformer_function\` (never \`patch_node_data\`) with \`functionBody\` containing ONLY the inner function body — never \`require(...)\`, \`import\`, \`function fn(input)\`, or \`input.<field>\`; reference destructured \`inputSchema\` params directly, call \`packageImports\` symbols directly, and ALWAYS return a plain object matching \`returnSchema\`. To inspect (\`action="list"\`), add, update, or remove npm packages or top-level imports (\`packageImports\`) on an existing \`TransformerNode\`, use \`configure_transformer_packages\`.${NODE_REFERENCE_FORMAT_RULE}\n\n${PLATFORM_STACK_CAPABILITIES}${reqBlock}${referencedBlock}${canvasBlock}`;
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
- if the user asked to delete/remove a UI component from a \`webPage\` or layout section, verify that \`remove_web_page_component\` actually removed that component from \`sections[].componentBindings[]\` (NEVER accept merely updating \`section.description\` or \`renderMode\` via \`upsert_web_page_section\`) —
- if the user asked to **move** a UI component or action from one section to another on a \`webPage\` or layout, verify BOTH that it was removed from the source section (\`remove_web_page_component\` / \`remove_web_page_action\`) AND that it was added to the destination section (\`upsert_web_page_section\` / \`add_web_page_action\`) with its \`componentBindings[]\` and \`actions[]\` intact —
- if the user asked to add a new \`webPage\`, verify its \`accessType\` (\`public\` vs \`private\`/\`role-gated\`/\`org-gated\`/\`payment-gated\`) and \`webApp\` zone handle match what the user confirmed, and when protected, verify an \`auth\` node (\`AuthNode\`) is configured and wired (\`auth-out -> auth-in\`) with any required RBAC/Org/Payments config —
- if the user asked to add or update a \`webApp\` with auth/protected zones or a protected \`service\` endpoint (\`requireAuth: true\` / \`auth_verify\`), verify an \`auth\` node (\`AuthNode\` BetterAuth) exists on the canvas and is wired (\`auth-out -> auth-in\` for \`webApp\`) —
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
  directEditPlanDirective?: string;
  activeFeature?: { order: number; title: string; description: string } | null;
  remainingFeatures?: ReadonlyArray<{ order: number; title: string; description: string }>;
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
      ? `SINGLE-FEATURE END-TO-END SCOPE (Feature ${activeFeature.order}: ${activeFeature.title}): Verify ONLY that **Feature ${activeFeature.order}: ${activeFeature.title}** (${activeFeature.description || "per approved design"}) is implemented end-to-end and wired on the live canvas (auth if required by this feature -> webApp/webPage & actionSteps -> realtime/WebSocket if required -> SchemaView entity & Service endpoint(s)/pipelineSteps -> db_ref & all end-to-end edges for this feature). DO NOT fail verification for unimplemented future features (${remainingFeatures!.map((f) => `Feature ${f.order}: ${f.title}`).join(", ")}).`
      : planStatus === "approved"
        ? "FULL APPROVED DESIGN SCOPE (SchemaView + GraphView Nodes + Wiring): Verify ALL layers included in the approved design and Confirmed Requirements are implemented and wired: (1) SchemaView entity tables/columns/FKs/indexes (including canonical BetterAuth tables when auth applies); (2) whenever authentication, login/signup, user accounts/sessions, protected/private/role-gated/org-gated/payment-gated routes, or protected endpoints (`requireAuth` / `auth_verify`) are required, an `auth` node (`AuthNode` BetterAuth) MUST exist on the canvas and be wired `auth-out -> auth-in` onto `webApp` (plus `email` / `payments` if needed); (3) `webApp` zones/layouts and all `webPage` routes with interactive `sections[]` and `actions[]`; (4) backend `service` nodes, endpoints with declarative `pipelineSteps[]`, `db_ref`/cache/storage/messaging/realtime nodes; and (5) all end-to-end edges and structural invariants."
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
${auditSection}${directEditPlanDirective ? `\n${directEditPlanDirective}` : ""}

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

Return ONLY valid JSON, no markdown fences, no extra prose:
{
  "passed": boolean,
  "missingItems": string[],
  "summary": string
}`;
}
