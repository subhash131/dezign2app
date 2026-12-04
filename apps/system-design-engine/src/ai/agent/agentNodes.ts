import { RunnableConfig } from "@langchain/core/runnables";
import { ToolNode } from "@langchain/langgraph/prebuilt";
import {
  AIMessage,
  BaseMessage,
  HumanMessage,
  SystemMessage,
} from "@langchain/core/messages";
import { findAndRemoveOrphanedGraphEdges } from "@workspace/canvas";
import { api } from "@workspace/backend/_generated/api";
import {
  DEFAULT_PLAN,
  DEFAULT_REQUIREMENTS,
  GraphAnnotation,
  ImplementationPlanState,
} from "../state";
import {
  allTools,
  selectToolsForPlanStatus,
  snapshotToCanvasRecords,
} from "../tools";
import { systemPromptTemplate } from "../prompts";
import {
  convexRemoveEdge,
  fetchCanvasElements,
  formatCanvasState,
  getConvexClient,
} from "../utils";
import { invokeTextOnlyLLM, sanitizeMessages } from "./utils";
import { SupportedChatModel } from "../llmFactory";

interface ParsedZoneInfo {
  id: string;
  handleId?: string;
  accessType: string;
  redirects?: Record<string, string>;
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readZonesFromData(raw: unknown): ParsedZoneInfo[] {
  if (!Array.isArray(raw)) return [];
  const zones: ParsedZoneInfo[] = [];
  for (const item of raw) {
    if (!isObjectRecord(item) || typeof item.id !== "string" || typeof item.accessType !== "string") {
      continue;
    }
    const redirects: Record<string, string> = {};
    if (isObjectRecord(item.rule) && isObjectRecord(item.rule.redirects)) {
      for (const [k, v] of Object.entries(item.rule.redirects)) {
        if (typeof v === "string") redirects[k] = v;
      }
    }
    zones.push({
      id: item.id,
      handleId: typeof item.handleId === "string" ? item.handleId : undefined,
      accessType: item.accessType,
      redirects: Object.keys(redirects).length > 0 ? redirects : undefined,
    });
  }
  return zones;
}

export function auditCanvasInvariants(
  snapshot: Awaited<ReturnType<typeof fetchCanvasElements>>,
): string[] {
  const { nodes, edges } = snapshotToCanvasRecords(snapshot);
  const warnings: string[] = [];

  // 1. Check orphaned global transformers connected directly without transformer_ref
  for (const e of edges) {
    const src = nodes.find((n) => n.id === e.source);
    const tgt = nodes.find((n) => n.id === e.target);
    if (
      src?.type === "transformer" &&
      src.data?.scope !== "local" &&
      (tgt?.type === "service" || tgt?.type === "webPage")
    ) {
      warnings.push(
        `Global transformer "${src.id}" is wired directly to "${tgt.id}" (${e.id}); must bridge via a \`transformer_ref\` node.`,
      );
    }
  }

  // 2. Check WebApp protected zones without AuthNode
  for (const app of nodes.filter((n) => n.type === "webApp")) {
    const zones = readZonesFromData(app.data?.zones);
    const hasProtectedZone = zones.some((z) => z.accessType === "protected");
    const hasAuthEdge = edges.some(
      (e) =>
        (e.target === app.id && nodes.find((n) => n.id === e.source)?.type === "auth") ||
        (e.source === app.id && nodes.find((n) => n.id === e.target)?.type === "auth"),
    );
    if (hasProtectedZone && !app.data?.authNodeId && !hasAuthEdge) {
      warnings.push(
        `WebApp "${app.id}" has protected zones but no connected \`auth\` node (\`auth-out\` -> \`auth-in\`).`,
      );
    }

    // 2b. Check dangling zone redirect routes (e.g. unauthenticated -> /login without a /login WebPage)
    const appPageIds = new Set(
      edges
        .filter((e) => e.source === app.id && nodes.find((n) => n.id === e.target)?.type === "webPage")
        .map((e) => e.target),
    );
    const appPages = nodes.filter((n) => n.type === "webPage" && appPageIds.has(n.id));
    const definedRoutes = new Set(
      appPages
        .filter((p) => !p.data?.isLayout)
        .map((p) => String(p.data?.route || p.data?.path || "").trim())
        .filter(Boolean),
    );

    for (const z of zones) {
      if (z.redirects) {
        for (const targetRoute of Object.values(z.redirects)) {
          if (targetRoute.startsWith("/")) {
            const exists =
              definedRoutes.has(targetRoute.trim()) ||
              Array.from(definedRoutes).some((def) => {
                if (def.includes("[") && def.includes("]")) {
                  return targetRoute.trim().startsWith(def.split("[")[0] || "");
                }
                return false;
              });
            if (!exists) {
              warnings.push(
                `WebApp "${app.id}" zone "${z.id}" redirects to "${targetRoute}", but no WebPage defines route "${targetRoute}".`,
              );
            }
          }
        }
      }
    }

    // 2c. Check zone accessType vs connected WebPage accessType consistency
    const zoneByHandle = new Map(
      zones.map((z) => [z.handleId || `${z.id}-in`, z]),
    );
    for (const edge of edges) {
      if (edge.source !== app.id) continue;
      const page = appPages.find((p) => p.id === edge.target);
      if (!page || page.data?.isLayout) continue;
      const zone = zoneByHandle.get(edge.sourceHandle || "");
      if (!zone) continue;
      const pageAccess = String(page.data?.accessType || "public");
      const pageProtected = Boolean(page.data?.requireAuth) || pageAccess !== "public";
      if (pageProtected && zone.accessType === "public") {
        warnings.push(
          `Protected WebPage "${page.id}" (${page.data?.route || page.data?.label}) is wired to public zone "${zone.id}"; wire it to a protected zone handle instead.`,
        );
      }
    }

    // 2d. Check BetterAuth RBAC / Organization / Schema table alignment
    const authEdge = edges.find(
      (e) =>
        (e.target === app.id && nodes.find((n) => n.id === e.source)?.type === "auth") ||
        (e.source === app.id && nodes.find((n) => n.id === e.target)?.type === "auth"),
    );
    const connectedAuth = authEdge
      ? nodes.find(
          (n) => n.id === (authEdge.source === app.id ? authEdge.target : authEdge.source),
        )
      : app.data?.authNodeId
        ? nodes.find((n) => n.id === app.data?.authNodeId && n.type === "auth")
        : undefined;

    if (connectedAuth) {
      const hasRoleGatedPage = appPages.some(
        (p) => String(p.data?.accessType || "") === "role-gated",
      );
      const hasOrgGatedPage = appPages.some(
        (p) => String(p.data?.accessType || "") === "org-gated",
      );
      const authRbac = isObjectRecord(connectedAuth.data?.rbac)
        ? connectedAuth.data.rbac
        : undefined;
      const authOrg = isObjectRecord(connectedAuth.data?.organization)
        ? connectedAuth.data.organization
        : undefined;
      const authTableMappings = isObjectRecord(connectedAuth.data?.tableMappings)
        ? connectedAuth.data.tableMappings
        : undefined;

      const rbacRoles = authRbac && Array.isArray(authRbac.roles) ? authRbac.roles : [];
      if (hasRoleGatedPage && rbacRoles.length === 0) {
        warnings.push(
          `WebApp "${app.id}" has role-gated pages, but AuthNode "${connectedAuth.id}" has no \`rbac.roles\` configured.`,
        );
      }
      if (hasOrgGatedPage && authOrg?.enabled !== true) {
        warnings.push(
          `WebApp "${app.id}" has org-gated pages, but AuthNode "${connectedAuth.id}" has \`organization.enabled\` disabled.`,
        );
      }
      if (typeof authTableMappings?.userEntityId !== "string" || !authTableMappings.userEntityId) {
        warnings.push(
          `AuthNode "${connectedAuth.id}" has no mapped \`user\` entity in SchemaView (\`tableMappings.userEntityId\`).`,
        );
      }
    }
  }

  // 3. Check disconnected WebPages (not connected to any WebApp)
  for (const page of nodes.filter((n) => n.type === "webPage")) {
    const connected = edges.some(
      (e) =>
        (e.target === page.id && nodes.find((n) => n.id === e.source)?.type === "webApp") ||
        (e.source === page.id && nodes.find((n) => n.id === e.target)?.type === "webApp"),
    );
    if (!connected) {
      warnings.push(
        `WebPage "${page.id}" (${page.data?.label || page.data?.route || ""}) is not connected to any WebApp zone handle.`,
      );
    }
  }

  return warnings;
}

export function createAgentNodes(llm: SupportedChatModel) {
  if (!llm.bindTools) {
    throw new Error("Configured LLM model does not support tool calling.");
  }

  const bindStageModel = (planStatus?: string) => {
    const stageTools = selectToolsForPlanStatus(planStatus);
    return llm.bindTools!(stageTools);
  };

  const customToolNode = async (state: typeof GraphAnnotation.State) => {
    const lastMessage = state.messages[state.messages.length - 1];
    if (
      !lastMessage ||
      !("tool_calls" in lastMessage) ||
      !Array.isArray((lastMessage as AIMessage).tool_calls) ||
      (lastMessage as AIMessage).tool_calls!.length === 0
    ) {
      return { messages: [] };
    }

    const numCalls = (lastMessage as AIMessage).tool_calls!.length;
    const toolNode = new ToolNode(allTools);
    const result = await toolNode.invoke(
      { messages: [lastMessage] },
      { configurable: { state } },
    );
    return { ...result, toolCallCount: numCalls };
  };

  const intentIdentifier = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const lastMessage = state.messages[state.messages.length - 1];
    if (!lastMessage || lastMessage.type !== "human") return {};

    const conversationContext = sanitizeMessages(state.messages)
      .slice(-6)
      .map(
        (m: BaseMessage) =>
          `${m.type.toUpperCase()}: ${typeof m.content === "string" ? m.content : JSON.stringify(m.content)}`,
      )
      .join("\n\n");

    const existing = state.requirements ?? DEFAULT_REQUIREMENTS;
    const plan = state.implementationPlan ?? DEFAULT_PLAN;
    const hasPriorAssistantTurns = state.messages.some((m) => m.type === "ai");

    const gateContext =
      !hasPriorAssistantTurns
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

    const intentPrompt = new SystemMessage(
      `Analyze the user's latest message in the context of the recent conversation and determine the intent.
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
${conversationContext}`,
    );

    const response = await invokeTextOnlyLLM(llm, [intentPrompt], config);

    let intent = "CHAT";
    let affectsRequirements = false;
    let readyForRequirementsSync = false;
    let planDecision: "approve" | "revise" | "not_applicable" = "not_applicable";
    try {
      const cleaned = response.content
        .toString()
        .replace(/```json|```/g, "")
        .trim();
      const jsonText = cleaned.match(/\{[\s\S]*\}/)?.[0] ?? cleaned;
      const parsed = JSON.parse(jsonText);
      intent = parsed.intent ?? "CHAT";
      affectsRequirements = Boolean(parsed.affectsRequirements);
      readyForRequirementsSync = Boolean(parsed.readyForRequirementsSync);
      if (parsed.planDecision === "approve" || parsed.planDecision === "revise") {
        planDecision = parsed.planDecision;
      }
    } catch {
      intent = response.content.toString().trim();
    }

    const userText = (
      typeof lastMessage.content === "string"
        ? lastMessage.content
        : JSON.stringify(lastMessage.content)
    ).trim();
    const firstLine = (userText.split("\n")[0] ?? userText).trim();
    const isConfirmedDesignSpecSubmission =
      /^(Confirmed|Approved) Design Spec:/i.test(userText);
    const isStageExecutionCommand =
      /^Approve (design|Schema|Nodes) and (execute|build|complete)/i.test(
        firstLine,
      ) || /^Execute Stage [123]:/i.test(firstLine);
    const isActiveStageExecution =
      plan.status === "approved" ||
      plan.status === "schema_approved" ||
      plan.status === "nodes_approved";
    const isAwaitingApproval =
      plan.status === "proposed" ||
      plan.status === "schema_built" ||
      plan.status === "nodes_built";
    const isExplicitApproval =
      isConfirmedDesignSpecSubmission ||
      isStageExecutionCommand ||
      (/^(approve|approved|looks good|lgtm|proceed|go ahead|yes|ok|okay|start build|build it)\b/i.test(
        firstLine,
      ) &&
        !/\b(revise|change|instead|except|but|remove|delete|don't)\b/i.test(
          firstLine,
        ));

    const isExplicitStageRevision =
      isAwaitingApproval && /^Revise current stage:/i.test(firstLine);

    if (isAwaitingApproval && isExplicitApproval) {
      planDecision = "approve";
      affectsRequirements = false;
      if (intent === "CHAT") {
        intent = "EDIT_SYSTEM";
      }
    } else if (isExplicitStageRevision) {
      planDecision = "revise";
      affectsRequirements = false;
      if (intent === "CHAT") {
        intent = "EDIT_SYSTEM";
      }
    }

    const isUiDesignTrigger = /^Propose the (complete|incremental Phase \d+) architecture design plan/i.test(
      userText,
    );
    const hasDummyOrEmptySpecs =
      existing.functional.length === 0 ||
      existing.functional.every((f) =>
        /architecture defined via approved design specification/i.test(f),
      );
    const hasExplicitDefaultsCommand =
      /\b(use defaults|use sensible defaults|you decide|default setup|just build|skip questions)\b/i.test(
        userText,
      );
    const isConfirmedCardSubmission = /^Confirmed Design Input:/i.test(userText);
    const hasPriorAssistantQuestions = state.messages.some(
      (m) => m.type === "ai" && typeof m.content === "string" && m.content.includes("?"),
    );
    const isCanvasEmpty =
      !state.canvasStateContext ||
      /canvas is empty|no backend nodes/i.test(state.canvasStateContext);
    const isFreshChatBuildStart =
      !hasPriorAssistantTurns &&
      !isUiDesignTrigger &&
      !isConfirmedCardSubmission &&
      !isConfirmedDesignSpecSubmission &&
      !isStageExecutionCommand &&
      !isActiveStageExecution &&
      !hasExplicitDefaultsCommand &&
      !(isAwaitingApproval && isExplicitApproval) &&
      (intent === "CREATE_SYSTEM" ||
        (intent === "EDIT_SYSTEM" && (isCanvasEmpty || hasDummyOrEmptySpecs)));

    if (isConfirmedCardSubmission) {
      readyForRequirementsSync = true;
      affectsRequirements = false;
      if (intent === "CHAT") {
        intent = "CREATE_SYSTEM";
      }
    } else if (isConfirmedDesignSpecSubmission || isStageExecutionCommand) {
      readyForRequirementsSync = false;
      affectsRequirements = false;
      if (intent === "CHAT") {
        intent = "EDIT_SYSTEM";
      }
    } else if (isFreshChatBuildStart) {
      readyForRequirementsSync = false;
    } else if (
      existing.status !== "confirmed" &&
      readyForRequirementsSync &&
      !hasPriorAssistantQuestions &&
      !hasExplicitDefaultsCommand
    ) {
      const mentionsSecurityAndPages =
        /\b(public|unsecured|protected|private|login|auth|better\s*auth|rbac|org)\b/i.test(
          userText,
        ) && userText.length > 60;
      if (!mentionsSecurityAndPages) {
        readyForRequirementsSync = false;
      }
    }

    const update: Partial<typeof GraphAnnotation.State> = {
      intent,
      readyForRequirementsSync,
      planDecision,
    };

    if (isConfirmedCardSubmission) {
      // Re-route through syncRequirements -> planAgent so edited specs update 1. Specs only on user confirm
      update.requirements = { ...existing, status: "pending" };
      update.implementationPlan = { ...plan, status: "none" };
      update.readyForRequirementsSync = true;
    } else if (isConfirmedDesignSpecSubmission) {
      const submittedSpec = userText
        .replace(/^(Confirmed|Approved) Design Spec:\s*/i, "")
        .trim();
      if (plan.status === "none" || plan.status === "proposed") {
        update.planDecision = "approve";
        update.implementationPlan = {
          content: submittedSpec || plan.content,
          status: "proposed",
        };
      } else if (submittedSpec) {
        update.implementationPlan = {
          ...plan,
          content: submittedSpec,
        };
      }
    } else if (isFreshChatBuildStart) {
      // Starting a build in a brand-new chat must pause at the editable Discovery Card,
      // even if an earlier chat in this project left confirmed specs or a proposed plan in Convex.
      const keepExistingForIncrementalCanvas =
        intent === "EDIT_SYSTEM" && !isCanvasEmpty && !hasDummyOrEmptySpecs;
      update.requirements = {
        functional: keepExistingForIncrementalCanvas
          ? existing.functional.filter(
              (f) => !/architecture defined via approved design specification/i.test(f),
            )
          : [],
        nonFunctional: keepExistingForIncrementalCanvas ? existing.nonFunctional : [],
        assumptions: keepExistingForIncrementalCanvas ? existing.assumptions : [],
        status: "pending",
      };
      update.implementationPlan = { content: "", status: "none" };
      update.readyForRequirementsSync = false;
      if (state.projectId && state.convexUrl) {
        try {
          const convex = getConvexClient(state);
          await convex.mutation(api.requirements.upsert, {
            projectId: state.projectId,
            phase: state.phase ?? 1,
            functional: existing.functional.filter(
              (f) => !/architecture defined via approved design specification/i.test(f),
            ),
            nonFunctional: existing.nonFunctional,
            assumptions: existing.assumptions,
            status: "pending",
          });
        } catch {
          // Non-fatal if persistence fails during fresh discovery reset
        }
      }
    } else if (
      existing.status === "confirmed" &&
      hasDummyOrEmptySpecs &&
      !isUiDesignTrigger &&
      !hasExplicitDefaultsCommand &&
      !isConfirmedCardSubmission &&
      !isConfirmedDesignSpecSubmission &&
      !isStageExecutionCommand &&
      !isActiveStageExecution &&
      !(isAwaitingApproval && isExplicitApproval)
    ) {
      const resetRequirements = {
        ...existing,
        functional: existing.functional.filter(
          (f) => !/architecture defined via approved design specification/i.test(f),
        ),
        status: "pending" as const,
      };
      update.requirements = resetRequirements;
      update.implementationPlan = { content: "", status: "none" };
      update.readyForRequirementsSync = false;
      if (state.projectId && state.convexUrl) {
        try {
          const convex = getConvexClient(state);
          await convex.mutation(api.requirements.upsert, {
            projectId: state.projectId,
            phase: state.phase ?? 1,
            functional: resetRequirements.functional,
            nonFunctional: resetRequirements.nonFunctional,
            assumptions: resetRequirements.assumptions,
            status: "pending",
          });
        } catch {
          // Non-fatal if persistence fails during intent reset
        }
      }
    } else if (
      affectsRequirements &&
      planDecision !== "approve" &&
      existing.status === "confirmed" &&
      !isStageExecutionCommand &&
      !isActiveStageExecution
    ) {
      update.requirements = { ...existing, status: "pending" };
      update.implementationPlan = { ...plan, status: "none" };
      update.readyForRequirementsSync = hasExplicitDefaultsCommand;
      if (state.projectId && state.convexUrl) {
        try {
          const convex = getConvexClient(state);
          await convex.mutation(api.requirements.upsert, {
            projectId: state.projectId,
            phase: state.phase ?? 1,
            functional: existing.functional,
            nonFunctional: existing.nonFunctional,
            assumptions: existing.assumptions,
            status: "pending",
          });
        } catch {
          // Non-fatal
        }
      }
    }

    return update;
  };

  const chatAgent = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const systemMsg = new SystemMessage(
      `You are a concise system architecture assistant. Answer in 1-3 sentences of plain text. Base your answer on the live canvas state: ${state.canvasStateContext ?? "Canvas is empty."}`,
    );
    const response = await invokeTextOnlyLLM(
      llm,
      [systemMsg, ...sanitizeMessages(state.messages)],
      config,
    );
    return { messages: [response] };
  };

  const canvasAgent = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const plan = state.implementationPlan ?? DEFAULT_PLAN;
    const model = bindStageModel(plan.status);

    // Refresh canvas state directly from Convex so sequential stages see latest IDs
    let liveCanvasContext = state.canvasStateContext ?? "";
    if (state.projectId && state.convexUrl) {
      try {
        const convex = getConvexClient(state);
        const snapshot = await fetchCanvasElements(convex, state.projectId);
        liveCanvasContext = formatCanvasState({
          nodes: snapshot.rawNodes.map((n) => ({
            id: n.nodeId,
            nodeId: n.nodeId,
            type: n.type,
            data: n.data,
            position: n.position,
          })),
          edges: snapshot.rawEdges.map((e) => ({
            id: e.edgeId,
            edgeId: e.edgeId,
            source: e.source,
            target: e.target,
            type: e.type,
            sourceHandle: e.sourceHandle,
            targetHandle: e.targetHandle,
          })),
          endpoints: snapshot.endpoints,
          events: snapshot.events,
          identityProviders: snapshot.identityProviders,
        });
      } catch {
        // Fallback to initial context
      }
    }

    const systemMsg = new SystemMessage(
      systemPromptTemplate(
        liveCanvasContext,
        state.requirements,
        plan,
        state.phase,
        state.priorPhasesContext,
      ),
    );
    const response = await model.invoke([systemMsg, ...state.messages], config);
    return { messages: [response] };
  };

  const reflectAgent = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const recentToolMsgs = state.messages.slice(-12).filter((m) => m.type === "tool");
    const hasFailure = recentToolMsgs.some(
      (m) =>
        typeof m.content === "string" &&
        (m.content.startsWith("Failed") ||
          m.content.startsWith("Error:") ||
          m.content.includes('"ok":false')),
    );

    const plan = state.implementationPlan ?? DEFAULT_PLAN;
    const convex = getConvexClient(state);
    let snapshot = await fetchCanvasElements(convex, state.projectId);

    // Deterministic pre-LLM orphan pruning so stale handles never linger
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);
    const healed = findAndRemoveOrphanedGraphEdges({ nodes, edges });
    if (healed.changed && healed.orphanedEdgeIds.length > 0) {
      for (const orphanId of healed.orphanedEdgeIds) {
        await convexRemoveEdge(convex, state.projectId, orphanId);
      }
      snapshot = await fetchCanvasElements(convex, state.projectId);
    }

    const auditWarnings =
      plan.status === "approved" ? [] : auditCanvasInvariants(snapshot);
    const currentCanvasState = formatCanvasState({
      nodes: snapshot.rawNodes.map((n) => ({
        id: n.nodeId,
        nodeId: n.nodeId,
        type: n.type,
        data: n.data,
        position: n.position,
      })),
      edges: snapshot.rawEdges.map((e) => ({
        id: e.edgeId,
        edgeId: e.edgeId,
        source: e.source,
        target: e.target,
        type: e.type,
        sourceHandle: e.sourceHandle,
        targetHandle: e.targetHandle,
      })),
      endpoints: snapshot.endpoints,
      events: snapshot.events,
      identityProviders: snapshot.identityProviders,
    });

    const stageClosingInstruction =
      plan.status === "approved"
        ? `\n\nSTAGE CLOSING: If all SchemaView & shared Types items for Stage 1 are complete (no more tool calls needed), ask the user to confirm before proceeding to build the GraphView nodes (Auth, WebApp, Pages, State Stores, Services, Refs, Brokers, AI).`
        : plan.status === "schema_approved"
          ? `\n\nSTAGE CLOSING: If all GraphView nodes & sub-configs for Stage 2 are complete (no more tool calls needed), ask the user to review before final wiring/verification.`
          : plan.status === "nodes_approved"
            ? `\n\nSTAGE CLOSING: If all connections, side-effects, and audit checks are complete, give a concise summary of the finished architecture.`
            : "";

    const auditBlock =
      auditWarnings.length > 0
        ? `\n\nDETECTED STRUCTURAL WARNINGS (fix using modern tools if applicable to current stage):\n- ${auditWarnings.join("\n- ")}`
        : "\n\nStructural Audit: 0 invariant violations.";

    const reflectionPrompt = new HumanMessage(
      hasFailure
        ? `Some tool calls returned errors or validation rejections. Inspect the messages below, fix ONLY the failing calls with accurate node IDs and modern handles via \`connect_graph_nodes\` / cluster upsert tools, and do not re-create already succeeded nodes.\n\nRecent tool results:\n${recentToolMsgs
            .map((m) => m.content)
            .join("\n")}\n\nCurrent Canvas State:\n${currentCanvasState}${auditBlock}`
        : `Verify the live Canvas State against the approved plan for the CURRENT STAGE ONLY.
If everything required for this stage is created and properly wired (no missing entities, zones, layouts, sections, state stores, endpoints, or connections), respond concisely WITHOUT calling tools.
If anything is still missing or disconnected for the current stage, call the exact modern tools now.${auditBlock}

Current Canvas State:
${currentCanvasState}

Approved Implementation Plan:
${plan.content || "none"}

Recent tool results:
${recentToolMsgs.map((m) => m.content).join("\n")}${stageClosingInstruction}`,
    );

    const aiMessagesWithToolsCount = state.messages.filter(
      (m) =>
        m.type === "ai" &&
        "tool_calls" in m &&
        Array.isArray((m as AIMessage).tool_calls) &&
        (m as AIMessage).tool_calls!.length > 0,
    ).length;
    const allowMoreToolCalls = aiMessagesWithToolsCount < 3;

    let response: BaseMessage;
    if (allowMoreToolCalls) {
      const model = bindStageModel(plan.status);
      const systemMsg = new SystemMessage(
        systemPromptTemplate(
          currentCanvasState,
          state.requirements,
          plan,
          state.phase,
          state.priorPhasesContext,
        ),
      );
      response = await model.invoke(
        [systemMsg, ...state.messages, reflectionPrompt],
        config,
      );
    } else {
      // Never pass tool-calling directives or raw tool_calls history when tools are unbound;
      // doing so triggers `400 Tool choice is none, but model called a tool`.
      const closingSystemMsg = new SystemMessage(
        `You are a concise Dezign2App system architecture assistant summarizing the completed stage.
Reply with plain markdown text only. Base your summary strictly on the Current Canvas State below, highlight any remaining structural warnings, and tell the user what to review or confirm next.${stageClosingInstruction}

Current Canvas State:
${currentCanvasState}${auditBlock}`,
      );
      const closingHumanMsg = new HumanMessage(
        `Summarize what was just built or updated for the current stage and ask the user how they would like to proceed.`,
      );
      response = await invokeTextOnlyLLM(
        llm,
        [closingSystemMsg, ...sanitizeMessages(state.messages), closingHumanMsg],
        config,
      );
    }

    const update: {
      messages: BaseMessage[];
      implementationPlan?: ImplementationPlanState;
    } = { messages: [response] };

    const hasNewToolCalls =
      allowMoreToolCalls &&
      "tool_calls" in response &&
      Array.isArray(response.tool_calls) &&
      response.tool_calls.length > 0;
    if (!hasNewToolCalls) {
      type ValidStatus =
        | "proposed"
        | "approved"
        | "schema_built"
        | "schema_approved"
        | "nodes_built"
        | "nodes_approved"
        | "edges_built";
      let nextStatus: ValidStatus | "none" = plan.status;

      if (plan.status === "approved") nextStatus = "schema_built";
      else if (plan.status === "schema_approved") nextStatus = "nodes_built";
      else if (plan.status === "nodes_approved") nextStatus = "edges_built";

      if (nextStatus === "schema_built" || nextStatus === "nodes_built") {
        const rawText =
          typeof response.content === "string"
            ? response.content
            : JSON.stringify(response.content ?? "");
        const cleanText = rawText
          .replace(/<!--\s*(STAGE_APPROVAL_CARD|CONFIRMED_STAGE_APPROVAL)\s*-->/g, "")
          .trim();
        update.messages = [
          new AIMessage(`<!-- STAGE_APPROVAL_CARD -->\n${cleanText}`),
        ];
      }

      if (nextStatus !== plan.status && nextStatus !== "none") {
        const nextPlan: ImplementationPlanState = { ...plan, status: nextStatus };
        update.implementationPlan = nextPlan;
        if (state.projectId && state.convexUrl) {
          try {
            await convex.mutation(api.requirements.upsertPlan, {
              projectId: state.projectId,
              phase: state.phase ?? 1,
              content: nextPlan.content,
              status: nextStatus,
            });
          } catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            console.error(`[DEBUG] Error upserting plan (${nextStatus}):`, reason);
            throw new Error(`Failed to advance design stage (${nextStatus}): ${reason}`);
          }
        }
      }
    }

    return update;
  };

  return {
    customToolNode,
    intentIdentifier,
    chatAgent,
    canvasAgent,
    reflectAgent,
  };
}
