import { ImplementationPlanState, RequirementsState } from "../state";

export function buildIntentIdentifierPrompt(params: {
  hasPriorAssistantTurns: boolean;
  existing: RequirementsState;
  plan: ImplementationPlanState;
  conversationContext: string;
}): string {
  const { hasPriorAssistantTurns, existing, plan, conversationContext } = params;

  const gateContext = !hasPriorAssistantTurns
    ? `This is the FIRST message in a brand-new chat (the assistant has not asked discovery questions or proposed a plan in this chat yet). If the user is asking to design or build an app/system (e.g. "help me build a simple chat app"), set "intent": "CREATE_SYSTEM", "affectsRequirements": true, "readyForRequirementsSync": false, "planDecision": "not_applicable".`
    : existing.status !== "confirmed"
      ? `The assistant is currently gathering requirements and may have just asked clarifying
questions. Determine "readyForRequirementsSync": true if the user's latest message
sufficiently answers those questions, or explicitly says to proceed / use assumptions.
Otherwise false.`
      : plan.status === "none"
        ? `Requirements are already confirmed, and no architecture design plan exists yet.
If the user asks to generate, propose, or create the design plan / architecture from confirmed requirements, set "intent": "CREATE_SYSTEM", "affectsRequirements": false, "planDecision": "not_applicable".`
        : plan.status === "proposed" ||
            plan.status === "schema_built" ||
            plan.status === "nodes_built"
          ? `The assistant just proposed an architecture stage (plan, schema, or nodes) and is awaiting approval.
Determine "planDecision": "approve" if the user accepts it (e.g. "looks good", "proceed",
"build it"), "revise" if they want changes to the plan, or "not_applicable" if their message
doesn't address the approval at all.`
          : `The architecture plan is approved and in stage execution (${plan.status}).
If the user asks to execute the current build stage (Schema, Nodes, or Wiring) based on the approved plan, set "intent": "EDIT_SYSTEM", "affectsRequirements": false, "planDecision": "not_applicable".`;

  return `Analyze the user's latest message in the context of the recent conversation and determine the intent.
Available Intents:
- CREATE_SYSTEM: The user wants to build a new system architecture from scratch.
- EDIT_SYSTEM: The user wants to modify the existing system (add/edit/delete/connect nodes, webApp zones, pages, layouts, auth, state stores, services, endpoints, DBs, Kafka, external APIs, or LangGraph agents).
- CHAT: The user is ONLY asking a pure question or making a trivial comment that does NOT involve any canvas change whatsoever.

Also determine "affectsRequirements": true only if the message introduces a NEW capability,
feature, scale target, or constraint that is NOT already covered by the confirmed requirements
below. Cosmetic/structural canvas edits are always false.
Answers to clarifying questions or plan-approval replies are also false.

${gateContext}

Confirmed Requirements So Far:
Functional: ${existing.functional.join("; ") || "none yet"}
Non-Functional: ${existing.nonFunctional.join("; ") || "none yet"}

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

export function buildChatAssistantPrompt(canvasStateContext?: string): string {
  return `You are a concise system architecture assistant. Answer in 1-3 sentences of plain text. Base your answer on the live canvas state: ${canvasStateContext ?? "Canvas is empty."}`;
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
}): string {
  const {
    hasFailure,
    recentToolOutput,
    currentCanvasState,
    approvedPlanContent,
    auditBlock,
    stageClosingInstruction,
  } = params;

  if (hasFailure) {
    return `Some tool calls returned errors or validation rejections. Inspect the messages below, fix ONLY the failing calls with accurate node IDs and modern handles via \`connect_graph_nodes\` / cluster upsert tools, and do not re-create already succeeded nodes.\n\nRecent tool results:\n${recentToolOutput}\n\nCurrent Canvas State:\n${currentCanvasState}${auditBlock}`;
  }

  return `Verify the live Canvas State against the approved plan for the CURRENT STAGE ONLY.
If everything required for this stage is created and properly wired (no missing entities, zones, layouts, sections, state stores, endpoints, or connections), respond concisely WITHOUT calling tools.
If anything is still missing or disconnected for the current stage, call the exact modern tools now.${auditBlock}

Current Canvas State:
${currentCanvasState}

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
