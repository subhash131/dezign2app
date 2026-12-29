import { dispatchCustomEvent } from "@langchain/core/callbacks/dispatch";
import { RunnableConfig } from "@langchain/core/runnables";
import { AIMessage, HumanMessage, SystemMessage } from "@langchain/core/messages";
import {
  groupContextReferencesToQueryInput,
  type DirectEditPlanStep,
  type SpecialistAgentKind,
} from "@workspace/types";
import { DEFAULT_PLAN, GraphAnnotation, type CachedWebPageSlices } from "../../state";
import {
  ALL_EDGE_TOOLS,
  allTools,
  CANVAS_QUERY_TOOLS,
  connectWebPageToZoneTool,
  toActionIntentTools,
  upsertServiceWebSocketListenerTool,
  upsertWebSocketTool,
} from "../../tools";
import { hasLiveCanvasState, systemPromptTemplate } from "../../prompts";
import { ensureFreshCanvasSnapshot } from "../../canvasFreshness";
import {
  compactCanvasTextToTopology,
  fetchCanvasElements,
  formatSnapshotCanvasState,
  formatSnapshotTopologyState,
  getConvexClient,
  type FetchedCanvasElements,
} from "../../utils";
import { SupportedChatModel } from "../../llmFactory";
import {
  getMessageToolCalls,
  invokeTextOnlyLLM,
  invokeWithToolsRecovery,
  sanitizeMessages,
  sliceCurrentTurnMessages,
} from "../utils";
import {
  analyzeWebPageAdditionConversationWithAI,
  analyzeZoneLayoutAdditionConversation,
  buildWebPageClarificationPrompt,
  buildZoneLayoutClarificationPrompt,
} from "../webpageClarification";
import {
  analyzeDirectComponentConflictWithAI,
  buildComponentConflictClarificationPrompt,
} from "../componentClarification";
import {
  analyzeErrorFixRequest,
  buildErrorFixClarificationPrompt,
  buildErrorFixExecutionDirective,
} from "../errorFixClarification";
import { buildDirectConnectionResolution } from "./directConnectionContext";
import {
  formatDirectEditPlanDirective,
  planDirectCanvasEdit,
} from "../directEditPlanner";
import {
  extractPrecedingAssistantContext,
  isProposedPlanRevisionReply,
} from "../proposalConfirmation";
import { SPECIALIST_CONFIGS } from "./specialists";
import {
  getWebPageSubagentPromptAndTools,
  planWebPageSubagents,
  runWebPageCoordinatorStep,
  type WebPageSubagentKind,
} from "./webPageSubagents";
import {
  getServiceSubagentPromptAndTools,
  planServiceSubagents,
} from "./serviceSubagents";
import { auditCanvasInvariants } from "./audit";
import { formatWebPageSectionTraversal } from "../../tools/canvasQuery";
import {
  ALL_WEBPAGE_SLICE_KINDS,
  applyWebPageSliceCacheToSnapshot,
  hydrateSnapshotWebPagesById,
} from "../../tools/gateway-and-auth/web-page/webPageReadHelpers";

export const NODE_BUILD_FLOW_DIRECTIVE = `NODE BUILD FLOW (1 feature end-to-end at a time — follow this vertical order for the CURRENT feature ONLY, skip any step not needed by this feature, NEVER start ArchitectureView with \`db_ref\` nodes, and NEVER jump to other endpoints or other features):
1. **Auth & Identity (if needed by THIS feature)**: Create/update the \`auth\` node (\`AuthNode\` via \`configure_auth\` / \`upsert_auth_node\`, plus \`payments\` / \`email\` if needed by this feature) FIRST whenever this feature requires auth, protected routes, or \`requireAuth\` / \`auth_verify\`.
2. **WebApp, Zones, WebPages & Action Steps (if THIS feature has UI)**: Create/update the \`webApp\` node (\`WebAppNode\`), connect \`auth\` -> \`webApp\` (\`auth-out\` -> \`auth-in\`) when auth is used, configure the required security zone, and create/update ONLY this feature's \`webPage\` node(s) (with \`sections[]\`, \`localHooks[]\` for single-page/section form inputs & toggles, \`actions[]\` / \`actionSteps[]\`, and shared \`state_store\` + \`stateObjects[]\` ONLY if state is shared across pages/layouts/sections) wired to their zone via \`design_web_app_and_pages\` / \`upsert_web_page\` + \`connect_web_page_to_zone\`.
3. **WebSockets & Realtime / Integrations (if needed by THIS feature)**: Create/update \`websocket\` (\`upsert_websocket\` with \`attachMode: "attach"\` + \`hostServiceNodeId\`, \`upsert_service_websocket_listener\`, plus \`webPage\` \`websocket_emit\` / \`websocketListeners[]\`), \`webrtc\`, or other integrations needed directly by this feature's flow.
4. **Feature Schema & Single-Feature Server Endpoint(s) (if THIS feature has backend logic)**: Build ONLY the SchemaView \`entity\` tables/columns/custom ops needed by THIS feature via \`upsert_database_and_entity\` / \`upsert_entity_db_operation\` (do NOT create ArchitectureView \`db_ref\` nodes yet), then create/update the backend \`service\` (\`upsert_service\`) and ONLY the specific endpoint(s) + declarative \`pipelineSteps[]\` for THIS feature (\`upsert_service_endpoint\` — NEVER jump to unrelated endpoints!).
5. **Refs & End-to-End Wiring for THIS feature**: Implement and wire ONLY the ArchitectureView ref nodes used by this feature's \`pipelineSteps[]\` — \`db_ref\` (\`upsert_db_ref\` with \`wireToService\`), \`redis_cache_ref\` / \`vector_db_ref\`, \`storage\` / \`storage_operation_ref\`, \`kafka\`, \`transformer\`, \`langgraph\`, \`external\` — and verify all end-to-end edges for this feature.`;

const DIRECT_CANVAS_EDIT_FOCUS =
  "Execute the user's targeted canvas edit immediately using dedicated node tools (`design_web_app_and_pages`, `upsert_web_app`, `manage_web_app_zone`, `connect_web_page_to_zone`, `upsert_web_page`, `upsert_web_page_section`, `upsert_web_page_hook`, `remove_web_page_hook`, `add_web_page_action`, `upsert_web_page_action`, `upsert_web_page_state`, `upsert_web_page_component`, `rename_web_page_action`, `remove_web_page_action`, `remove_web_page_component`, `upsert_state_store`, `upsert_service`, `upsert_service_endpoint`, `upsert_endpoint_pipeline_steps`, `upsert_langgraph_invoke_step`, `upsert_websocket`, `upsert_service_websocket_listener`, `upsert_webrtc`, `upsert_service_webrtc_listener`, `upsert_transformer`, `update_transformer_function`, `configure_transformer_packages`, `upsert_database_and_entity`, `upsert_entity_db_operation`, `upsert_db_ref`, `connect_graph_nodes`, `patch_node_data`, `remove_graph_element`). RULES: (1) Inspect `Current Canvas State` first and REUSE existing `nodeId`s, `endpointId`s, and `sectionId`s — never create duplicates. (2) NEVER use `patch_node_data` to create a new node or with a guessed `nodeId` or a `sectionId` (`sec-...` is a sub-item inside `webPageNodeId`, NOT a canvas node ID!), and NEVER use `remove_graph_element` on a parent node when removing a sub-item (use `remove_web_page_action` / `remove_web_page_component`). When **moving** a UI component or action from one `WebPage`/layout section to another, you MUST do BOTH steps: remove it from the source section (`remove_web_page_component` / `remove_web_page_action`) AND add it (including its `componentBindings[]` and `actions[]`) to the destination section (`upsert_web_page_section` / `upsert_web_page_action` / `add_web_page_action`). (3) `webApp` (`WebAppNode`, port 3000) is distinct from `service` (`ServiceNode`, port 3001+); keep `webPage` routes/labels unified as clean paths (never `-page`) and endpoint routes clean (never `-endpoint`/`-route`). (4) On `WebPage` sections, use `section.localHooks[]` (`useState`/`useReducer`/etc., mutated via `hook_call`) for single-page/section form inputs (`email`, `password`, etc.) and ephemeral UI state (toggles, drafts, refs, derived values); `StateStoreNode` + `section.stateObjects[]` (`RENDER STATE`) is ONLY for shared cross-page, layout-to-page, or multi-section Zustand state (with background store vars on `StateStoreNode` mutated via `state_mutation`, and `api_call` actions wired `events-<actId>` -> `endpoint-in-<endpointId>` via `add_web_page_action` / `upsert_web_page_section`). (5) Follow `NODE_BUILD_FLOW_DIRECTIVE` when creating multiple layers (SchemaView DB -> `webApp` + `auth` -> zones + `webPage` -> `service`/`websocket` -> `pipelineSteps[]` + `db_ref`s).";

const DIRECT_EDIT_AUTH_SIGNAL_RE =
  /\b(?:auth|betterauth|better-auth|oauth|rbac|login|signin|sign-in|signup|sign-up|register|session|private|protected|role[\s-]?gated|org[\s-]?gated|payment[\s-]?gated|requireauth|auth_verify)\b/i;

export function resolveDirectEditDomainScope(
  domains?: readonly SpecialistAgentKind[],
  options?: { includeAuth?: boolean; userText?: string; liveCanvas?: string },
) {
  if (!Array.isArray(domains) || domains.length === 0) return undefined;
  const effectiveDomains =
    options?.includeAuth && !domains.includes("auth")
      ? ([...domains, "auth"] as readonly SpecialistAgentKind[])
      : domains;
  const seenToolNames = new Set<string>();
  const scopedTools: typeof allTools[number][] = [];
  const promptParts: string[] = [];
  for (const domain of effectiveDomains) {
    if (domain === "webPage") {
      const subagentKinds = planWebPageSubagents({
        instruction: options?.userText ?? "",
        userText: options?.userText,
        liveCanvas: options?.liveCanvas,
      });
      const sub = getWebPageSubagentPromptAndTools(subagentKinds);
      promptParts.push(sub.prompt);
      for (const t of sub.tools) {
        if (!seenToolNames.has(t.name)) {
          seenToolNames.add(t.name);
          scopedTools.push(t);
        }
      }
      continue;
    }
    if (domain === "service") {
      const subagentKinds = planServiceSubagents({
        instruction: options?.userText ?? "",
        userText: options?.userText,
        liveCanvas: options?.liveCanvas,
      });
      const sub = getServiceSubagentPromptAndTools(subagentKinds);
      promptParts.push(sub.prompt);
      for (const t of sub.tools) {
        if (!seenToolNames.has(t.name)) {
          seenToolNames.add(t.name);
          scopedTools.push(t);
        }
      }
      continue;
    }
    const cfg = SPECIALIST_CONFIGS[domain as keyof typeof SPECIALIST_CONFIGS];
    if (!cfg) continue;
    promptParts.push(cfg.systemPrompt);
    for (const t of cfg.tools) {
      if (!seenToolNames.has(t.name)) {
        seenToolNames.add(t.name);
        scopedTools.push(t);
      }
    }
  }
  if (scopedTools.length === 0) return undefined;
  for (const qt of CANVAS_QUERY_TOOLS) {
    if (!seenToolNames.has(qt.name)) {
      seenToolNames.add(qt.name);
      scopedTools.push(qt);
    }
  }
  return {
    tools: scopedTools,
    focusPrompt: promptParts.join("\n\n"),
  };
}

export function createCanvasBuilderNodes(
  llm: SupportedChatModel,
  semanticMatcherLlm?: SupportedChatModel,
) {
  if (!llm.bindTools) {
    throw new Error("Configured LLM model does not support tool calling.");
  }

  async function runCanvasBuilder(
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
    opts: {
      nodeName: string;
      tools: typeof allTools;
      focusDirective?: string;
      preloadedFullContext?: string;
      usePreloadedContext?: boolean;
      directEditPlan?: DirectEditPlanStep[];
    },
  ) {
    const plan = state.implementationPlan ?? DEFAULT_PLAN;

    let liveCanvasContext =
      opts.usePreloadedContext && opts.preloadedFullContext
        ? opts.preloadedFullContext
        : state.canvasStateContext ?? "";
    let topologyCanvasContext = compactCanvasTextToTopology(liveCanvasContext);
    let resolvedSnapshot: FetchedCanvasElements | undefined =
      state.canvasSnapshot ?? undefined;
    let resolvedRevision = state.canvasRevision;

    if (!opts.usePreloadedContext && state.projectId && state.convexUrl) {
      try {
        const fresh = await ensureFreshCanvasSnapshot(state, {
          ignoreTargetedRefs: true,
        });
        if (fresh.snapshot) {
          resolvedSnapshot = fresh.snapshot;
          resolvedRevision = fresh.revision;
          const fetchedState = formatSnapshotCanvasState(fresh.snapshot, {
            includeToon: false,
          });
          if (hasLiveCanvasState(fetchedState) || !hasLiveCanvasState(liveCanvasContext)) {
            liveCanvasContext = fetchedState;
            topologyCanvasContext = formatSnapshotTopologyState(fresh.snapshot);
          }
        }
      } catch {
        // Fallback to initial context
      }
    } else if (resolvedSnapshot && !opts.usePreloadedContext) {
      topologyCanvasContext = formatSnapshotTopologyState(resolvedSnapshot);
    }

    const verification = state.verificationResult;
    const isVerificationRepair =
      (state.verifyRetries ?? 0) > 0 &&
      Boolean(verification && !verification.passed);
    const feedbackItems =
      verification && !verification.passed
        ? verification.missingItems.length > 0
          ? verification.missingItems
          : verification.summary
            ? [verification.summary]
            : []
        : [];
    const verificationDirective =
      isVerificationRepair && feedbackItems.length > 0
        ? `\n\nVERIFICATION FEEDBACK (fix ONLY these missing/broken items from the previous pass):\n- ${feedbackItems.join("\n- ")}`
        : "";
    const delegatedDirective =
      state.activeSpecialistTask?.instruction && opts.nodeName === "canvasAgent"
        ? `\n\nDELEGATED SUBAGENT TASK:\n${state.activeSpecialistTask.instruction}`
        : "";
    const combinedFocusDirective =
      [opts.focusDirective, delegatedDirective, verificationDirective].filter(Boolean).join("") ||
      undefined;

    const systemMsg = new SystemMessage(
      systemPromptTemplate(
        opts.usePreloadedContext ? liveCanvasContext : topologyCanvasContext,
        state.requirements,
        plan,
        state.phase,
        state.priorPhasesContext,
        combinedFocusDirective,
        state.directCanvasEdit,
        state.referencedEntities,
        state.directEditDomains,
      ),
    );
    const repairFeedbackMessages =
      isVerificationRepair && feedbackItems.length > 0
        ? [
          new HumanMessage(
            `Continue executing the next batch / remaining gaps on the live canvas now using tool calls (update existing nodes/edges in place; do not create duplicates; do not stop until all items below are implemented):\n- ${feedbackItems.join("\n- ")}`,
          ),
        ]
        : [];
    let toolTurnsInCurrentTurn = 0;
    const recentSuccessfulSignatures: string[] = [];
    const toolErrorIds = new Set<string>();
    for (let i = state.messages.length - 1; i >= 0; i--) {
      const msg = state.messages[i];
      if (!msg) continue;
      if (msg.type === "human") break;
      if (msg.type === "tool") {
        const raw =
          typeof msg.content === "string"
            ? msg.content
            : JSON.stringify(msg.content ?? "");
        const isErr =
          (msg as { status?: string }).status === "error" ||
          raw.startsWith("Failed") ||
          raw.startsWith("Error:") ||
          /"ok"\s*:\s*false/.test(raw);
        const callId = (msg as { tool_call_id?: string }).tool_call_id;
        if (isErr && callId) toolErrorIds.add(callId);
        continue;
      }
      const calls = getMessageToolCalls(msg);
      if (calls.length > 0) {
        toolTurnsInCurrentTurn += 1;
        if (calls.every((c) => !c.id || !toolErrorIds.has(c.id))) {
          const sig = calls
            .map((c) => {
              try {
                return `${c.name}:${JSON.stringify(c.args ?? {})}`;
              } catch {
                return c.name;
              }
            })
            .join("|");
          recentSuccessfulSignatures.push(sig);
        }
      }
    }
    const hasRepeatedIdenticalSuccessCall =
      recentSuccessfulSignatures.length >= 2 &&
      recentSuccessfulSignatures[0] === recentSuccessfulSignatures[1];
    const maxBuilderToolTurns = (1 + (state.verifyRetries ?? 0)) * 8;
    const forceCloseBuilder =
      toolTurnsInCurrentTurn >= maxBuilderToolTurns ||
      hasRepeatedIdenticalSuccessCall;

    const response = forceCloseBuilder
      ? await invokeTextOnlyLLM(
          llm,
          [
            systemMsg,
            ...sanitizeMessages(state.messages).slice(-6),
            new HumanMessage(
              "Finalize this build pass without calling more tools and summarize the edits made.",
            ),
          ],
          config,
        )
      : await invokeWithToolsRecovery(
          llm,
          toActionIntentTools(opts.tools),
          [systemMsg, ...sliceCurrentTurnMessages(state.messages, 6), ...repairFeedbackMessages],
          config,
        );
    return {
      messages: [response],
      ...(resolvedSnapshot ? { canvasSnapshot: resolvedSnapshot } : {}),
      ...(resolvedRevision !== undefined ? { canvasRevision: resolvedRevision } : {}),
      canvasStateContext: liveCanvasContext,
      activeBuilder: opts.nodeName,
      ...(opts.directEditPlan ? { directEditPlan: opts.directEditPlan } : {}),
    };
  }

  const canvasAgent = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const plan = state.implementationPlan ?? DEFAULT_PLAN;

    let liveCanvasContext = state.canvasStateContext ?? "";
    let fullSnapshot: FetchedCanvasElements | undefined =
      state.canvasSnapshot ?? undefined;
    let fullSnapshotRevision: number | undefined = state.canvasRevision;
    let nextWebPageSliceCache: Record<string, CachedWebPageSlices> = {
      ...(state.webPageSliceCache ?? {}),
    };
    const hasTargetedRefs =
      Array.isArray(state.referencedEntities) &&
      state.referencedEntities.length > 0;
    if (state.projectId && state.convexUrl) {
      try {
        const fresh = await ensureFreshCanvasSnapshot(state, {
          ignoreTargetedRefs: true,
        });
        if (fresh.snapshot) {
          fullSnapshot = fresh.snapshot;
          if (fresh.revision !== undefined) {
            fullSnapshotRevision = fresh.revision;
          }
          if (fresh.refreshed) {
            nextWebPageSliceCache = {};
          }
          const fetchedState = formatSnapshotCanvasState(fresh.snapshot, {
            includeToon: false,
          });
          if (hasLiveCanvasState(fetchedState) || !hasLiveCanvasState(liveCanvasContext)) {
            liveCanvasContext = fetchedState;
          }
        }
      } catch {
        // Fallback to state context
      }
    }
    if (fullSnapshot) {
      fullSnapshot = applyWebPageSliceCacheToSnapshot(
        fullSnapshot,
        nextWebPageSliceCache,
        fullSnapshotRevision,
      );
    }

    const isVerificationRepair =
      (state.verifyRetries ?? 0) > 0 &&
      Boolean(state.verificationResult && !state.verificationResult.passed);

    const hasDelegatedInstruction = Boolean(
      state.activeSpecialistTask?.instruction?.trim(),
    );

    const isConfirmedOrDelegatedEditEarly =
      state.activeBuilder === "canvasAgent" ||
      Boolean(
        state.activeSpecialistTask?.instruction &&
          /^(?:Implement the proposed design\/changes that the user just confirmed|Continue and complete this requested canvas edit:)/i.test(
            state.activeSpecialistTask.instruction.trim(),
          ),
      );
    const precedingProposalCtx = extractPrecedingAssistantContext(state.messages);
    const isPlanRevisionTurn = Boolean(
      state.directCanvasEdit &&
        !isVerificationRepair &&
        !isConfirmedOrDelegatedEditEarly &&
        precedingProposalCtx &&
        isProposedPlanRevisionReply(
          precedingProposalCtx.latestUserText,
          precedingProposalCtx.assistantMessageText,
        ),
    );

    let focusDirective = state.directCanvasEdit ? DIRECT_CANVAS_EDIT_FOCUS : undefined;
    if (
      state.directCanvasEdit &&
      !isVerificationRepair &&
      !hasDelegatedInstruction
    ) {
      const errorFixAnalysis = analyzeErrorFixRequest(
        state.messages,
        liveCanvasContext,
      );
      if (errorFixAnalysis.status === "needs_clarification") {
        const clarificationPrompt = new SystemMessage(
          buildErrorFixClarificationPrompt({
            errors: errorFixAnalysis.errors,
            ambiguousErrors: errorFixAnalysis.ambiguousErrors,
          }),
        );
        const response = await invokeTextOnlyLLM(
          llm,
          [clarificationPrompt, ...sliceCurrentTurnMessages(state.messages, 6)],
          config,
        );
        return {
          messages: [response],
          activeBuilder: "canvasAgent",
        };
      }

      if (errorFixAnalysis.status === "ready_to_fix") {
        focusDirective = `${DIRECT_CANVAS_EDIT_FOCUS}${buildErrorFixExecutionDirective(
          errorFixAnalysis,
        )}`;
      } else {
        const webPageAnalysis = await analyzeWebPageAdditionConversationWithAI(
          state.messages,
          liveCanvasContext,
          semanticMatcherLlm,
          state.referencedEntities,
        );
        if (
          webPageAnalysis.status === "needs_webapp_selection" ||
          webPageAnalysis.status === "existing_page_conflict" ||
          webPageAnalysis.status === "needs_visibility" ||
          webPageAnalysis.status === "needs_access_control" ||
          webPageAnalysis.status === "needs_page_details"
        ) {
          const clarificationPrompt = new SystemMessage(
            buildWebPageClarificationPrompt({
              analysis: webPageAnalysis,
              canvasStateContext: liveCanvasContext,
            }),
          );
          const response = await invokeTextOnlyLLM(
            llm,
            [clarificationPrompt, ...sliceCurrentTurnMessages(state.messages, 6)],
            config,
          );
          return {
            messages: [response],
            activeBuilder: "canvasAgent",
          };
        }

        if (webPageAnalysis.status === "ready") {
          const updateTargetNote =
            webPageAnalysis.mode === "update_existing" && webPageAnalysis.existingPage
              ? `\n- UPDATE EXISTING PAGE IN PLACE: reuse existing \`nodeId: "${webPageAnalysis.existingPage.id}"\` (\`route: "${webPageAnalysis.existingPage.route}"\`) instead of creating a duplicate node or route.`
              : "";
          const targetWebAppNote = webPageAnalysis.targetWebApp
            ? `\n- TARGET WEBAPP: Attach this \`webPage\` to existing \`webAppNodeId: "${webPageAnalysis.targetWebApp.id}"\` ("${webPageAnalysis.targetWebApp.label}").`
            : webPageAnalysis.noWebAppExists
              ? `\n- NO WEBAPP EXISTS YET: Create a Next.js \`webApp\` node via \`upsert_web_app\` (or let \`upsert_web_page\` auto-create a default one) before/when adding this \`webPage\`.`
              : "";
          const accessInstruction =
            webPageAnalysis.visibility === "public"
              ? `\n\nCONFIRMED WEBPAGE ACCESS (${webPageAnalysis.pageHint}):${updateTargetNote}${targetWebAppNote}\n- The user confirmed this webpage is **public** (\`accessType: "public"\`, \`requireAuth: false\`, \`zoneId: "public"\`).\n- Ensure a \`webApp\` exists (create one with \`upsert_web_app\` if missing), create/update and wire the \`webPage\` into the \`public\` zone (\`public-in\`), and call \`upsert_web_page_section\` for the page's requested requirements, \`stateObjects[]\`, \`componentBindings[]\`, and \`actions[]\` (\`actionSteps[]\`). On \`webPage\` nodes \`label\` and \`route\` are unified as the route itself (e.g. use \`label: "/chat"\`, \`route: "/chat"\`, or \`label: "/c/[id]"\`, \`route: "/c/[id]"\`), and NEVER include "Page"/"page" or "-page" unless the user explicitly asked for a literal \`-page\` route like \`"chat-page"\`. Keep your reply concise and scoped ONLY to this webpage.`
              : `\n\nCONFIRMED WEBPAGE ACCESS (${webPageAnalysis.pageHint}):${updateTargetNote}${targetWebAppNote}\n- The user confirmed this webpage is **private** with access control: "${webPageAnalysis.accessControlSummary}" (target \`accessType: "${webPageAnalysis.suggestedAccessType}"\`).\n- MANDATORY AUTH PROTECTION CHECKLIST (never ignore auth protection):\n  1. Inspect Current Canvas State: if no \`auth\` node (\`AuthNode\`) exists on the canvas yet, FIRST call \`configure_auth\` (or \`upsert_auth_node\`) to configure BetterAuth v1.6 protection (plus \`rbac\` roles if \`role-gated\`, or \`organization.enabled: true\` if \`org-gated\`), and ensure \`/login\` + \`/register\` public pages exist on \`webApp\`.\n  2. If \`AuthNode\` already exists and lacks required \`rbac.roles\` (for \`role-gated\`) or \`organization.enabled\` (for \`org-gated\`), update it via \`configure_auth\` / \`upsert_auth_node\`.\n  3. If \`payment-gated\`, ensure a \`payments\` node (\`upsert_payments_node\`) with the required plans exists and is linked to \`AuthNode\`.\n  4. Ensure \`webApp\` has a matching protected zone (\`private\`, \`roles\`, \`org\`, or \`billing\` with \`accessType: "protected"\`) via \`upsert_web_app\` / \`manage_web_app_zone\`, and ensure \`auth -> webApp\` (\`auth-out -> auth-in\`) is connected.\n  5. Call \`upsert_web_page\` with \`webAppNodeId\`, the protected \`zoneId\`, \`accessType: "${webPageAnalysis.suggestedAccessType}"\`, \`requireAuth: true\`, and \`allowedRoles\` / \`allowedOrgRoles\` / \`requiredPlans\` as applicable (do NOT include "Page"/"page" or "-page" in \`label\` or \`route\` unless the user explicitly asked for e.g. \`"chat-page"\`), AND call \`upsert_web_page_section\` for the page's requested requirements, \`stateObjects[]\`, \`componentBindings[]\`, and \`actions[]\` (\`actionSteps[]\`). Keep your reply concise and scoped ONLY to this webpage.`;
          focusDirective = `${DIRECT_CANVAS_EDIT_FOCUS}${accessInstruction}`;
        } else {
          const layoutAnalysis = analyzeZoneLayoutAdditionConversation(
            state.messages,
            liveCanvasContext,
          );
          if (
            layoutAnalysis.status === "needs_webapp_selection" ||
            layoutAnalysis.status === "needs_layout_details" ||
            layoutAnalysis.status === "existing_layout_conflict"
          ) {
            const clarificationPrompt = new SystemMessage(
              buildZoneLayoutClarificationPrompt({ analysis: layoutAnalysis }),
            );
            const response = await invokeTextOnlyLLM(
              llm,
              [clarificationPrompt, ...sliceCurrentTurnMessages(state.messages, 6)],
              config,
            );
            return {
              messages: [response],
              activeBuilder: "canvasAgent",
            };
          }

          if (layoutAnalysis.status === "ready_layout") {
            const appNote = layoutAnalysis.targetWebApp
              ? `\n- TARGET WEBAPP: Attach this layout to \`webAppNodeId: "${layoutAnalysis.targetWebApp.id}"\` ("${layoutAnalysis.targetWebApp.label}").`
              : layoutAnalysis.noWebAppExists
                ? `\n- NO WEBAPP EXISTS YET: Create a Next.js \`webApp\` via \`upsert_web_app\` (or let \`upsert_web_page\` auto-create one) before/when adding this layout.`
                : "";
            const updateNote =
              layoutAnalysis.mode === "update_existing" && layoutAnalysis.existingLayout
                ? `\n- UPDATE EXISTING LAYOUT IN PLACE: Reuse \`nodeId: "${layoutAnalysis.existingLayout.id}"\`.`
                : "";
            const navVariantNote = layoutAnalysis.layoutNavVariant
              ? `, \`layoutNavVariant: "${layoutAnalysis.layoutNavVariant}"\``
              : "";
            focusDirective = `${DIRECT_CANVAS_EDIT_FOCUS}\n\nCONFIRMED ZONE / SECTION LAYOUT (${layoutAnalysis.pageHint}):${updateNote}${appNote}\n- Target zone: \`zoneId: "${layoutAnalysis.targetZoneId}"\` (${layoutAnalysis.isProtectedZone ? "protected" : "public"}).\n- Call \`upsert_web_page\` with \`isLayout: true\`, \`label: "layout"\`, \`zoneId: "${layoutAnalysis.targetZoneId}"\`, \`accessType: "${layoutAnalysis.isProtectedZone ? "private" : "public"}"\`${navVariantNote}.\n- If the user requested layout navigation customizations, \`SidebarActionButton\` items (\`itemType: "action"\`, \`actionName\`, \`actionId\`), \`stateObjects[]\`, or persistent **actions/events** (\`onMount\`, \`click\`, \`submit\`, \`sse\`, \`websocket\` + \`actionSteps[]\`), call \`upsert_web_page_section\` on the layout \`nodeId\` (and wire any matching Service endpoints automatically).`;
          } else {
            const componentConflict = await analyzeDirectComponentConflictWithAI(
              state.messages,
              liveCanvasContext,
              semanticMatcherLlm,
              state.referencedEntities,
            );
            if (
              componentConflict.status === "existing_component_conflict" ||
              componentConflict.status === "needs_service_details" ||
              componentConflict.status === "needs_transformer_details" ||
              componentConflict.status === "needs_endpoint_details" ||
              componentConflict.status === "needs_component_details"
            ) {
              const clarificationPrompt = new SystemMessage(
                buildComponentConflictClarificationPrompt(
                  componentConflict,
                  liveCanvasContext,
                ),
              );
              const response = await invokeTextOnlyLLM(
                llm,
                [clarificationPrompt, ...sliceCurrentTurnMessages(state.messages, 6)],
                config,
              );
              return {
                messages: [response],
                activeBuilder: "canvasAgent",
              };
            }
            if (componentConflict.status === "update_existing") {
              const parentNote = componentConflict.parentServiceId
                ? ` on parent service \`nodeId: "${componentConflict.parentServiceId}"\``
                : "";
              focusDirective = `${DIRECT_CANVAS_EDIT_FOCUS}\n\nUPDATE EXISTING COMPONENT IN PLACE:\n- The user chose to update the existing ${componentConflict.kind} (\`id: "${componentConflict.existingId}"\`, "${componentConflict.existingLabel}"${parentNote}) in place rather than creating a duplicate. Reuse that exact \`nodeId\` / \`endpointId\` / table name and leave unrelated nodes untouched.`;
            } else if (componentConflict.status === "ready") {
              if (componentConflict.kind === "service") {
                const labelNote = componentConflict.targetLabel
                  ? ` (${componentConflict.targetLabel})`
                  : "";
                focusDirective = `${DIRECT_CANVAS_EDIT_FOCUS}\n\nCONFIRMED SERVICE REQUIREMENTS${labelNote}:\n- User requirements & config:\n${componentConflict.combinedDetails}\n- Call \`upsert_service\` applying the confirmed runtime (\`techStack\`), \`port\`, \`cors\`, \`enableWebSocket\`, \`enableSse\`, \`interServiceProtocol\`, and any additional config via \`patch_node_data\` (e.g. allowed origins / rate limits / env vars).\n- For EVERY endpoint requested by the user, call \`upsert_service_endpoint\` on that \`serviceNodeId\` with full \`requestBodyFields\`/\`responseBodyFields\`, \`requireAuth\` (protected vs public), \`requiredRoles\` if specified, concise \`businessLogic\`, and ordered \`pipelineSteps[]\`. Keep your reply concise and scoped ONLY to this service.`;
              } else if (componentConflict.kind === "transformer") {
                const labelNote = componentConflict.targetLabel
                  ? ` (${componentConflict.targetLabel})`
                  : "";
                focusDirective = `${DIRECT_CANVAS_EDIT_FOCUS}\n\nCONFIRMED TRANSFORMER REQUIREMENTS${labelNote}:\n- User requirements & config:\n${componentConflict.combinedDetails}\n- If an external npm package was requested and its exact package name/version is uncertain, call \`search_npm_packages\` first.\n- Call \`upsert_transformer\` configuring the node's declarative fields (the UI/compiler algorithm auto-generates top-level \`import\` statements, \`Input\`/\`Output\` TypeScript interfaces, and the outer \`export [async] function <functionName>({ ... })\` wrapper from these, as previewed in \`compiledCode\` in \`Current Canvas State\`):\n  - \`functionName\`, \`label\`, \`scope\` (default \`"global"\` unless local was requested)\n  - \`customDependencies\` + \`packageImports\` for any external npm packages & imported symbols (e.g. \`packageImports: [{ packageName: "uuid", namedImports: ["v4"] }]\`)\n  - \`inputSchema\` (confirmed input variables, or \`[]\` if none) and \`returnSchema\` (confirmed output variables)\n  - \`logicMode: "code"\` with \`code\` containing **ONLY the inner function body** (or \`logicMode: "natural_language"\` + \`prompt\` if only a natural-language prompt was given):\n    - **NEVER** write \`import ...\`, \`require(...)\`, \`export interface ...\`, \`export function ...\`, or \`const input = {}\` inside \`code\` — call imported symbols directly by their \`packageImports\` identifier (e.g. \`v4()\`) and reference \`inputSchema\` fields directly as destructured parameters (e.g. \`id\`, NOT \`input.id\`).\n    - **IMPORTANT: \`code\` MUST ALWAYS \`return\` a plain object** matching \`returnSchema\` (e.g. \`return { id: newUuid };\` — NEVER return a primitive, \`null\`, \`undefined\`, or an array, even when \`returnSchema\` has only 1 field or is empty).\n  - \`testCases\` (1–2 representative test cases with \`label\`, \`inputs\`, and \`expectedOutput\` or \`expectedPattern\` regex to assert the requirement).\n- If the user chose to reuse/import another existing transformer on the canvas, ALSO call \`connect_graph_nodes\` wiring that existing transformer's \`transformer-out\` handle to the new transformer's \`transformer-in\` handle (\`sourceHandle: "transformer-out"\`, \`targetHandle: "transformer-in"\`).\n- After \`upsert_transformer\` (and any wiring), call \`run_transformer_tests\` with the created \`nodeId\` to execute and verify the generated logic (and fix \`code\` if any test fails). Keep your reply concise and scoped ONLY to this transformer.`;
              } else {
                const epName =
                  [componentConflict.method, componentConflict.route].filter(Boolean).join(" ") ||
                  "requested endpoint";
                const authDirective =
                  componentConflict.endpointVisibility === "public"
                    ? "- Route access confirmed **public** (`requireAuth: false`). Do NOT require auth verification on this route."
                    : `- Route access confirmed **protected**: "${componentConflict.accessControlSummary}" (\`requireAuth: true\`, include \`auth_verify\` at the start of \`pipelineSteps[]\`, and set \`requiredRoles\` if roles were specified). If no \`auth\` node (\`AuthNode\`) exists on the canvas yet, ensure \`configure_auth\` / \`upsert_auth_node\` configures auth protection first.`;
                focusDirective = `${DIRECT_CANVAS_EDIT_FOCUS}\n\nCONFIRMED ENDPOINT REQUIREMENTS (\`${epName}\`):\n- User requirements & detailed action:\n${componentConflict.combinedDetails}\n${authDirective}\n- Call \`upsert_service_endpoint\` on the appropriate \`serviceNodeId\` with complete \`pathParams\`/\`queryParams\`/\`requestBodyFields\`, \`responseBodyFields\`, concise \`businessLogic\`, and ordered declarative \`pipelineSteps[]\` implementing the detailed action. Keep your reply concise and scoped ONLY to this endpoint.`;
              }
            }
          }
        }
      }
    }

    const latestUserText = (() => {
      const turnMsgs = sliceCurrentTurnMessages(state.messages ?? []);
      const lastHuman = [...turnMsgs]
        .reverse()
        .find((m) => m.type === "human" || m._getType() === "human");
      if (!lastHuman) return "";
      return typeof lastHuman.content === "string"
        ? lastHuman.content
        : JSON.stringify(lastHuman.content ?? "");
    })();
    const effectiveUserText =
      state.activeSpecialistTask?.instruction?.trim() ||
      latestUserText;
    const isDirectZoneWireRequest =
      /\b(?:connect|move|wire|assign|attach|link|put)\b/i.test(latestUserText) &&
      /\b(?:private|protected|public|zone|webapp)\b/i.test(latestUserText) &&
      /\b(?:section|zone|area)\b/i.test(latestUserText) &&
      !/\b(?:endpoint|service|api|button|action|store|state|database|db|kafka|redis|transformer|hook)\b/i.test(
        latestUserText,
      );

    let directConnectionResolution =
      !isDirectZoneWireRequest &&
        fullSnapshot
        ? buildDirectConnectionResolution({
          userText: latestUserText,
          referencedEntities: state.referencedEntities,
          snapshot: fullSnapshot,
        })
        : undefined;

    if (
      directConnectionResolution?.isDirectConnection &&
      !directConnectionResolution.resolvedAllEndpoints &&
      hasTargetedRefs &&
      state.projectId &&
      state.convexUrl
    ) {
      try {
        const convex = getConvexClient(state);
        const expandedSnapshot = await fetchCanvasElements(convex, state.projectId);
        fullSnapshot = expandedSnapshot;
        const fetchedState = formatSnapshotCanvasState(expandedSnapshot);
        if (hasLiveCanvasState(fetchedState)) {
          liveCanvasContext = fetchedState;
        }
        directConnectionResolution = buildDirectConnectionResolution({
          userText: latestUserText,
          referencedEntities: state.referencedEntities,
          snapshot: expandedSnapshot,
        });
      } catch {
        // Keep targeted snapshot fallback
      }
    }

    const wsSubItemRefs = (state.referencedEntities ?? []).filter(
      (r): r is Extract<typeof r, { kind: "subItem" }> =>
        r.kind === "subItem" && r.parentNodeType === "websocket",
    );
    const isDirectWebSocketSubItemEdit =
      !isDirectZoneWireRequest &&
      !directConnectionResolution?.isDirectConnection &&
      wsSubItemRefs.length > 0 &&
      !/\b(?:add|create|remove|delete|drop|connect|wire|link)\b/i.test(
        latestUserText.replace(/@[^\s]+/g, " "),
      );

    const isConfirmedOrDelegatedEdit =
      state.activeBuilder === "canvasAgent" ||
      Boolean(
        state.activeSpecialistTask?.instruction &&
          /^(?:Implement the proposed design\/changes that the user just confirmed|Continue and complete this requested canvas edit:)/i.test(
            state.activeSpecialistTask.instruction.trim(),
          ),
      );

    const resolveTargetWebPageIds = (): string[] => {
      const ids = new Set(
        (state.referencedEntities ?? [])
          .map((r) =>
            "nodeType" in r && r.nodeType === "webPage"
              ? r.id
              : "parentNodeType" in r && r.parentNodeType === "webPage"
                ? r.parentNodeId
                : undefined,
          )
          .filter((id): id is string => Boolean(id)),
      );
      if (ids.size === 0 && fullSnapshot) {
        const lowerMsg = effectiveUserText.toLowerCase();
        for (const n of fullSnapshot.rawNodes) {
          if (n.type !== "webPage") continue;
          const route =
            typeof n.data?.route === "string" ? n.data.route.trim().toLowerCase() : "";
          const label =
            typeof n.data?.label === "string" ? n.data.label.trim().toLowerCase() : "";
          if (
            (route && route !== "/" && lowerMsg.includes(route)) ||
            (label && label !== "/" && lowerMsg.includes(label))
          ) {
            ids.add(n.nodeId);
          }
        }
      }
      return Array.from(ids);
    };

    const userTextWithoutRefsEarly = effectiveUserText.replace(/@[^\s]+/g, " ");
    const hasExistingWiredAuthEarly = (() => {
      const rawNodes = fullSnapshot?.rawNodes ?? [];
      const authNodes = rawNodes.filter((n) => n.type === "auth");
      if (authNodes.length === 0) return false;
      const authIds = new Set(authNodes.map((n) => n.nodeId));
      const webApps = rawNodes.filter((n) => n.type === "webApp");
      if (webApps.length === 0) return true;
      const rawEdges = fullSnapshot?.rawEdges ?? [];
      return webApps.some(
        (app) =>
          (typeof app.data?.authNodeId === "string" && authIds.has(app.data.authNodeId)) ||
          rawEdges.some(
            (e) =>
              (e.target === app.nodeId && authIds.has(e.source)) ||
              (e.source === app.nodeId && authIds.has(e.target)),
          ),
      );
    })();
    const authNodeExplicitlyRequestedEarly =
      Boolean(focusDirective && /\b(?:configure_auth|upsert_auth_node)\b/.test(focusDirective)) ||
      /\b(?:oauth|google|github|facebook|discord|apple|rbac|roles?|org(?:anization)?|multi[\s-]?tenant|passkey|two[\s-]?factor|2fa|magic[\s-]?link|session|jwt|jwks|trusted[\s-]?origins?|secondary[\s-]?storage|revocation|configure_auth|upsert_auth_node|auth\s+node|better\s*auth\s+config|rename\s+(?:the\s+)?auth)\b/i.test(
        userTextWithoutRefsEarly,
      );
    const effectiveDomainsEarly =
      hasExistingWiredAuthEarly &&
      !authNodeExplicitlyRequestedEarly &&
      Array.isArray(state.directEditDomains) &&
      state.directEditDomains.includes("webPage") &&
      state.directEditDomains.includes("auth")
        ? state.directEditDomains.filter((d) => d !== "auth")
        : state.directEditDomains;
    const earlyTargetPageIds = resolveTargetWebPageIds();
    const earlyPlannedSubagents =
      state.directCanvasEdit &&
      Array.isArray(effectiveDomainsEarly) &&
      effectiveDomainsEarly.includes("webPage") &&
      effectiveDomainsEarly.every((d) =>
        ["webPage", "stateStore", "types", "customHook", "browserStorage"].includes(d),
      )
        ? planWebPageSubagents({
            instruction: effectiveUserText,
            userText: effectiveUserText,
            liveCanvas: liveCanvasContext,
            referencedEntities: state.referencedEntities,
          })
        : [];
    const hasGenericUiComponentsRequest =
      /\b(?:new|some|more|additional)\s+(?:ui\s+)?(?:components?|elements?|controls?|fields?|buttons?|actions?|sections?)\b/i.test(
        userTextWithoutRefsEarly,
      ) &&
      !/\b(?:checkbox|switch|toggle|forgot\s+password|remember\s+me|google|github|oauth|social|modal|dialog|table|dropdown|select|textarea|email|password|submit|sign\s*out|logout)\b/i.test(
        userTextWithoutRefsEarly,
      );

    const isClearSingleSliceEditIntent =
      !isPlanRevisionTurn &&
      !hasGenericUiComponentsRequest &&
      earlyPlannedSubagents.length === 1 &&
      earlyPlannedSubagents[0] !== "routeAndAccess" &&
      earlyTargetPageIds.length > 0 &&
      Boolean(fullSnapshot) &&
      earlyTargetPageIds.every((id) =>
        fullSnapshot!.rawNodes.some((n) => n.nodeId === id && n.type === "webPage"),
      ) &&
      !/\b(?:fix|broken|issue|error|improve|better|refactor|clean\s*up)\b/i.test(
        userTextWithoutRefsEarly,
      ) &&
      !/^(?:update|edit|modify|change)\s*$/i.test(userTextWithoutRefsEarly.trim()) &&
      !/\bactions\b[\s\S]{0,40}\b(?:state\s+variable|hook\s+state)\b/i.test(
        userTextWithoutRefsEarly,
      );

    if (
      isClearSingleSliceEditIntent &&
      fullSnapshot &&
      state.projectId &&
      state.convexUrl
    ) {
      const uncachedPageIds = new Set(
        earlyTargetPageIds.filter((id) => {
          const cached = nextWebPageSliceCache[id];
          return (
            !cached ||
            (fullSnapshotRevision !== undefined &&
              cached.revision !== undefined &&
              cached.revision !== fullSnapshotRevision) ||
            !ALL_WEBPAGE_SLICE_KINDS.every((s) => cached.slices.includes(s))
          );
        }),
      );
      if (uncachedPageIds.size > 0) {
        try {
          const hydratedSnapshot = await hydrateSnapshotWebPagesById({
            convex: getConvexClient(state),
            projectId: state.projectId,
            snapshot: fullSnapshot,
            targetNodeIds: uncachedPageIds,
          });
          fullSnapshot = hydratedSnapshot;
          for (const n of hydratedSnapshot.rawNodes) {
            if (n.type === "webPage" && uncachedPageIds.has(n.nodeId) && n.data) {
              nextWebPageSliceCache[n.nodeId] = {
                revision: fullSnapshotRevision,
                slices: [...ALL_WEBPAGE_SLICE_KINDS],
                data: n.data,
              };
            }
          }
        } catch {
          // Non-fatal fallback
        }
      }
    }

    let plannedDirectEditSteps: DirectEditPlanStep[] | undefined;
    if (
      state.directCanvasEdit &&
      !isVerificationRepair &&
      (state.directEditPlan?.length ?? 0) === 0 &&
      !isDirectZoneWireRequest &&
      !directConnectionResolution?.resolvedAllEndpoints &&
      !isDirectWebSocketSubItemEdit &&
      !isClearSingleSliceEditIntent
    ) {
      let targetWebPageInspectionSummary: string | undefined;
      if (!isConfirmedOrDelegatedEdit && fullSnapshot) {
        const refPageIds = new Set(resolveTargetWebPageIds());
        if (refPageIds.size > 0) {
          try {
            const uncachedIds = new Set(
              Array.from(refPageIds).filter((id) => {
                const cached = nextWebPageSliceCache[id];
                return (
                  !cached ||
                  (fullSnapshotRevision !== undefined &&
                    cached.revision !== undefined &&
                    cached.revision !== fullSnapshotRevision) ||
                  !ALL_WEBPAGE_SLICE_KINDS.every((s) => cached.slices.includes(s))
                );
              }),
            );
            const hydratedSnapshot =
              state.projectId && state.convexUrl && uncachedIds.size > 0
                ? await hydrateSnapshotWebPagesById({
                    convex: getConvexClient(state),
                    projectId: state.projectId,
                    snapshot: fullSnapshot,
                    targetNodeIds: uncachedIds,
                  })
                : fullSnapshot;
            fullSnapshot = hydratedSnapshot;
            for (const n of hydratedSnapshot.rawNodes) {
              if (n.type === "webPage" && uncachedIds.has(n.nodeId) && n.data) {
                nextWebPageSliceCache[n.nodeId] = {
                  revision: fullSnapshotRevision,
                  slices: [...ALL_WEBPAGE_SLICE_KINDS],
                  data: n.data,
                };
              }
            }
            const targetPages = hydratedSnapshot.rawNodes.filter(
              (n) => n.type === "webPage" && refPageIds.has(n.nodeId),
            );
            const nonPageNodes = hydratedSnapshot.rawNodes.filter(
              (n) => n.type !== "webPage",
            );
            const traversal = formatWebPageSectionTraversal(
              [...targetPages, ...nonPageNodes].map((n) => ({
                id: n.nodeId,
                type: n.type,
                data: n.data as Record<string, unknown> | undefined,
              })),
              hydratedSnapshot.rawEdges,
            );
            const targetLabels = targetPages.map((p) =>
              String(p.data?.route || p.data?.label || p.nodeId),
            );
            const relevantWarnings = auditCanvasInvariants(hydratedSnapshot).filter(
              (w) =>
                targetPages.some((p) => w.includes(p.nodeId)) ||
                targetLabels.some((lbl) => lbl && w.includes(lbl)),
            );
            const parts = [
              traversal,
              relevantWarnings.length > 0
                ? `### TARGETED AUDIT FINDINGS (${relevantWarnings.length})\n${relevantWarnings.map((w) => `- ${w}`).join("\n")}`
                : "",
            ].filter(Boolean);
            if (parts.length > 0) {
              targetWebPageInspectionSummary = parts.join("\n\n");
            }
          } catch {
            // Non-fatal: fall back to liveCanvasContext alone
          }
        }
      }

      const planResult = await planDirectCanvasEdit({
        llm,
        userMessage: effectiveUserText,
        liveCanvasContext,
        referencedEntities: state.referencedEntities,
        recentMessages: state.messages,
        targetWebPageInspectionSummary,
        allowClarification: !isConfirmedOrDelegatedEdit,
        config,
      });
      if (!planResult.isValid) {
        return {
          messages: [
            new AIMessage(
              planResult.validationMessage ||
                "I couldn't validate this request against the current canvas state.",
            ),
          ],
          activeBuilder: "canvasAgent",
        };
      }
      if (planResult.needsClarification && planResult.clarificationMessage) {
        return {
          messages: [new AIMessage(planResult.clarificationMessage)],
          activeBuilder: "canvasAgent",
        };
      }
      if (planResult.steps.length > 0) {
        plannedDirectEditSteps = planResult.steps;
        try {
          await dispatchCustomEvent(
            "direct_edit_plan",
            { steps: plannedDirectEditSteps },
            config,
          );
        } catch {
          // Non-LangGraph environments in tests may lack a callback manager
        }
      }
    }
    const activeDirectEditSteps =
      plannedDirectEditSteps ??
      (state.directEditPlan && state.directEditPlan.length > 0
        ? state.directEditPlan
        : undefined);
    const directEditPlanDirective = activeDirectEditSteps
      ? formatDirectEditPlanDirective(activeDirectEditSteps)
      : "";

    const wsSubItemDirective = isDirectWebSocketSubItemEdit
      ? `\n\nTARGETED WEBSOCKET ITEM UPDATE (do NOT call \`patch_node_data\` or \`inspect_canvas_graph\`):\n${wsSubItemRefs
        .map((ref) => {
          const sectionKey = /client\s*emitters/i.test(ref.path)
            ? "clientEmitters"
            : /client\s*(?:consumers|listeners)/i.test(ref.path)
              ? "clientListeners"
              : /server\s*emitters/i.test(ref.path)
                ? "emitters"
                : "listeners";
          return `- Call \`upsert_websocket\` with \`nodeId: "${ref.parentNodeId}"\`, \`label: "${ref.parentNodeName}"\`, and \`${sectionKey}: [{ id: "${ref.id}", previousName: "${ref.name}", name: "<new name from user>" }]\` (preserving existing IDs, \`pipelineSteps[]\`, and edges).`;
        })
        .join("\n")}`
      : "";

    const hasApprovedMiniDesign = !state.directCanvasEdit && plan.status === "approved";
    const req = state.requirements;
    const miniDesignPrefix = hasApprovedMiniDesign
      ? `MINI-DESIGN EXECUTION MODE: Implement the approved Mini-Design below completely and accurately on the live canvas, then verify all connections and rules.\n\n${NODE_BUILD_FLOW_DIRECTIVE}\n\nAPPROVED DESIGN:\n${plan.content}\n\nCONFIRMED REQUIREMENTS:\n- Functional: ${req?.functional?.join("; ") || "none"}\n- Non-Functional: ${req?.nonFunctional?.join("; ") || "none"}\n- Assumptions: ${req?.assumptions?.join("; ") || "none"}\n\n`
      : "";
    const directModePrefix =
      !hasApprovedMiniDesign
        ? "DIRECT COMMAND MODE: Execute the user's instructions directly on the live canvas using the available tools, and respond concisely.\n\n"
        : "";
    const connectionResolutionSuffix = directConnectionResolution?.directive
      ? `\n\n${directConnectionResolution.directive}`
      : "";
    const userTextWithoutRefs = effectiveUserText.replace(/@[^\s]+/g, " ");
  const includeAuthInDirectScope =
    Boolean(focusDirective && /\b(?:configure_auth|upsert_auth_node|AuthNode)\b/.test(focusDirective)) ||
    (Boolean(
      state.directEditDomains?.some(
        (d) => d === "webApp" || d === "webPage" || d === "service",
      ),
    ) &&
      DIRECT_EDIT_AUTH_SIGNAL_RE.test(userTextWithoutRefs));
  const hasExistingWiredAuth = (() => {
    const rawNodes = fullSnapshot?.rawNodes ?? [];
    const authNodes = rawNodes.filter((n) => n.type === "auth");
    if (authNodes.length === 0) return false;
    const authIds = new Set(authNodes.map((n) => n.nodeId));
    const webApps = rawNodes.filter((n) => n.type === "webApp");
    if (webApps.length === 0) return true;
    const rawEdges = fullSnapshot?.rawEdges ?? [];
    return webApps.some(
      (app) =>
        (typeof app.data?.authNodeId === "string" && authIds.has(app.data.authNodeId)) ||
        rawEdges.some(
          (e) =>
            (e.target === app.nodeId && authIds.has(e.source)) ||
            (e.source === app.nodeId && authIds.has(e.target)),
        ),
    );
  })();
  const AUTH_NODE_CONFIG_CHANGE_RE =
    /\b(?:oauth|google|github|facebook|discord|apple|rbac|roles?|org(?:anization)?|multi[\s-]?tenant|passkey|two[\s-]?factor|2fa|magic[\s-]?link|session|jwt|jwks|trusted[\s-]?origins?|secondary[\s-]?storage|revocation|configure_auth|upsert_auth_node|auth\s+node|better\s*auth\s+config|rename\s+(?:the\s+)?auth)\b/i;
  const authNodeExplicitlyRequested =
    Boolean(focusDirective && /\b(?:configure_auth|upsert_auth_node)\b/.test(focusDirective)) ||
    AUTH_NODE_CONFIG_CHANGE_RE.test(userTextWithoutRefs);
  const effectiveIncludeAuth =
    includeAuthInDirectScope && (!hasExistingWiredAuth || authNodeExplicitlyRequested);
  const effectiveDirectEditDomains =
    hasExistingWiredAuth &&
    !authNodeExplicitlyRequested &&
    Array.isArray(state.directEditDomains) &&
    state.directEditDomains.includes("webPage") &&
    state.directEditDomains.includes("auth")
      ? state.directEditDomains.filter((d) => d !== "auth")
      : state.directEditDomains;
  const domainScope =
    state.directCanvasEdit &&
    !isDirectZoneWireRequest &&
    !directConnectionResolution?.resolvedAllEndpoints &&
    !isDirectWebSocketSubItemEdit
      ? resolveDirectEditDomainScope(effectiveDirectEditDomains, {
          includeAuth: effectiveIncludeAuth,
          userText: effectiveUserText,
          liveCanvas: liveCanvasContext,
        })
      : undefined;

    const focusExtraSuffix =
      domainScope && focusDirective && focusDirective.startsWith(DIRECT_CANVAS_EDIT_FOCUS)
        ? focusDirective.slice(DIRECT_CANVAS_EDIT_FOCUS.length)
        : "";
    const resolvedFocusBody = domainScope
      ? `${domainScope.focusPrompt}${focusExtraSuffix}`
      : (focusDirective ?? DIRECT_CANVAS_EDIT_FOCUS);

    const effectiveFocusDirective =
      miniDesignPrefix ||
        directModePrefix ||
        focusDirective ||
        domainScope ||
        connectionResolutionSuffix ||
        wsSubItemDirective ||
        directEditPlanDirective
        ? `${miniDesignPrefix}${directModePrefix}${resolvedFocusBody}${connectionResolutionSuffix}${wsSubItemDirective}${directEditPlanDirective}`
        : undefined;

    const focusedEdgeTools = ALL_EDGE_TOOLS.filter((t) => t.name !== "delete_graph_edge");

    const WEBPAGE_COORDINATOR_COMPATIBLE_DOMAINS = new Set<SpecialistAgentKind>([
      "webPage",
      "stateStore",
      "types",
      "customHook",
      "browserStorage",
    ]);
    const isPureWebPageDirectEdit =
      state.directCanvasEdit &&
      Array.isArray(effectiveDirectEditDomains) &&
      effectiveDirectEditDomains.includes("webPage") &&
      effectiveDirectEditDomains.every((d) =>
        WEBPAGE_COORDINATOR_COMPATIBLE_DOMAINS.has(d),
      ) &&
      !effectiveIncludeAuth &&
      !isDirectZoneWireRequest &&
      !directConnectionResolution?.resolvedAllEndpoints &&
      !isDirectWebSocketSubItemEdit;

    if (isPureWebPageDirectEdit) {
      const targetWebPageIds = resolveTargetWebPageIds();
      const repairNotes =
        isVerificationRepair && state.verificationResult
          ? `\n\nFix verification gaps: ${(state.verificationResult.missingItems.length > 0 ? state.verificationResult.missingItems : [state.verificationResult.summary]).join("; ")}`
          : "";
      const webPageInstruction = `${effectiveUserText || "Implement the requested WebPage changes."}${focusExtraSuffix}${directEditPlanDirective}${repairNotes}`.trim();
      const resumingWebPageCoordinator =
        state.activeSpecialistTask?.specialist === "webPage" &&
        Boolean(state.activeSpecialistTask.activeWebPageSubagent);
      const resumingFastPathSubagent =
        resumingWebPageCoordinator &&
        !state.activeSpecialistTask?.webPageArchitectPlan &&
        (state.activeSpecialistTask?.webPageSubagentQueue?.length ?? 0) === 0 &&
        (state.directEditPlan?.length ?? 0) === 0
          ? (state.activeSpecialistTask?.activeWebPageSubagent as WebPageSubagentKind)
          : undefined;
      const fastPathSingleSubagent =
        resumingFastPathSubagent ??
        (isClearSingleSliceEditIntent ? earlyPlannedSubagents[0] : undefined);
      const coordinatorResult = await runWebPageCoordinatorStep({
        state: {
          ...state,
          canvasStateContext: liveCanvasContext,
          ...(fullSnapshot ? { canvasSnapshot: fullSnapshot } : {}),
          ...(fullSnapshotRevision !== undefined
            ? { canvasRevision: fullSnapshotRevision }
            : {}),
          webPageSliceCache: nextWebPageSliceCache,
          ...(plannedDirectEditSteps
            ? { directEditPlan: plannedDirectEditSteps }
            : {}),
          activeSpecialistTask: resumingWebPageCoordinator
            ? state.activeSpecialistTask
            : {
                specialist: "webPage",
                instruction: webPageInstruction,
                ...(targetWebPageIds.length > 0
                  ? { targetNodeIds: Array.from(new Set(targetWebPageIds)) }
                  : {}),
              },
        },
        config,
        builderLlm: llm,
        architectLlm: semanticMatcherLlm,
        builderNodeName: "canvasAgent",
        ...(fastPathSingleSubagent ? { fastPathSingleSubagent } : {}),
        loadFreshCanvasContext: async () => ({
          liveCanvas: liveCanvasContext,
          snapshot: fullSnapshot,
          revision: fullSnapshotRevision,
        }),
      });
      return {
        ...coordinatorResult,
        webPageSliceCache: nextWebPageSliceCache,
        ...(plannedDirectEditSteps
          ? { directEditPlan: plannedDirectEditSteps }
          : {}),
      };
    }

    if (plannedDirectEditSteps && plannedDirectEditSteps.length > 0) {
      const planLines = plannedDirectEditSteps
        .map((s) => `${s.order}. ${s.title}`)
        .join("\n");
      try {
        await dispatchCustomEvent(
          "direct_edit_plan_text",
          { text: `**Plan:**\n${planLines}\n\n` },
          config,
        );
      } catch {
        // Non-LangGraph environments in tests may lack a callback manager
      }
    }

    return runCanvasBuilder(state, config, {
      nodeName: "canvasAgent",
      tools: isDirectZoneWireRequest
        ? [connectWebPageToZoneTool]
        : directConnectionResolution?.resolvedAllEndpoints
          ? focusedEdgeTools
          : isDirectWebSocketSubItemEdit
            ? [upsertWebSocketTool, upsertServiceWebSocketListenerTool]
            : domainScope
              ? domainScope.tools
              : allTools,
      focusDirective: effectiveFocusDirective,
      preloadedFullContext: liveCanvasContext,
      usePreloadedContext: Boolean(directConnectionResolution?.resolvedAllEndpoints),
      directEditPlan: plannedDirectEditSteps,
    });
  };

  return {
    canvasAgent,
  };
}
