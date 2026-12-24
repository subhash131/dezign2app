import { dispatchCustomEvent } from "@langchain/core/callbacks/dispatch";
import {
  AIMessage,
  type BaseMessage,
  HumanMessage,
  SystemMessage,
} from "@langchain/core/messages";
import type { RunnableConfig } from "@langchain/core/runnables";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { BACKEND_NODE_SERVICE } from "@workspace/canvas";
import type { ArchitectDispatchStepRecord } from "@workspace/types";
import { z } from "zod";
import type { SupportedChatModel } from "../../llmFactory";
import { DEFAULT_PLAN, DEFAULT_REQUIREMENTS, GraphAnnotation } from "../../state";
import {
  CANVAS_QUERY_TOOLS,
  inspectCanvasGraphTool,
  patchNodeDataTool,
  removeGraphElementTool,
  snapshotToCanvasRecords,
  toActionIntentTools,
  upsertEndpointPipelineStepsTool,
  upsertServiceEndpointTool,
  upsertServiceTool,
} from "../../tools";
import {
  compactCanvasTextToTopology,
  formatSnapshotTopologyState,
  type FetchedCanvasElements,
} from "../../utils";
import { getActiveFeatureProgress } from "../featureSlices";
import {
  getMessageToolCalls,
  invokeStructuredOutputLLM,
  invokeWithToolsRecovery,
  sliceCurrentSpecialistMessages,
} from "../utils";

export const SERVICE_SUBAGENT_KINDS = [
  "serviceShell",
  "endpointContracts",
  "endpointPipelines",
] as const;

export type ServiceSubagentKind = (typeof SERVICE_SUBAGENT_KINDS)[number];

export const MAX_SERVICE_SUBAGENT_DISPATCHES = 15;
export const MAX_SERVICE_VERIFY_RETRIES = 3;

export interface ServiceSubagentConfig {
  kind: ServiceSubagentKind;
  nodeName: string;
  label: string;
  sectionsCovered: string;
  schemaSlice: string;
  tools: StructuredToolInterface[];
  systemPrompt: string;
}

export const SERVICE_SUBAGENT_CONFIGS: Record<
  ServiceSubagentKind,
  ServiceSubagentConfig
> = {
  serviceShell: {
    kind: "serviceShell",
    nodeName: "serviceShellAgent",
    label: "Service Shell & Runtime Subagent",
    sectionsCovered:
      "ServiceNode Shell (label, port, runtime, CORS, envVars, workers/serverless)",
    schemaSlice: `- \`${BACKEND_NODE_SERVICE}\` (\`upsert_service\`): { nodeId?, label, port?: number (3001+), corsOrigins?: string[], envVars?: [{ key, value?, description? }], description? }`,
    tools: [
      inspectCanvasGraphTool,
      upsertServiceTool,
      patchNodeDataTool,
      removeGraphElementTool,
    ],
    systemPrompt: `You are the **Service Shell & Runtime Subagent**.
You own ONLY the \`${BACKEND_NODE_SERVICE}\` shell (port 3001+, label, CORS, envVars, worker/serverless metadata).
STRICT RULES:
1. \`service\` (port 3001+) is the TypeScript backend API server — NEVER confuse it with \`webApp\` (port 3000) or create \`/api/auth/*\` Better Auth routes (those are auto-generated on \`webApp\`).
2. Always reuse existing \`service\` \`nodeId\`s from Canvas Topology when updating an existing service.
3. Do NOT create or modify endpoints or \`pipelineSteps[]\` — sibling subagents (\`endpointContracts\` and \`endpointPipelines\`) own those.`,
  },

  endpointContracts: {
    kind: "endpointContracts",
    nodeName: "serviceEndpointsAgent",
    label: "Service Endpoint Contracts Subagent",
    sectionsCovered:
      "ServiceNode Endpoints (route, method, auth guards, params, requestBodyFields, responseBodyFields)",
    schemaSlice: `- \`upsert_service_endpoint\`: { serviceNodeId, endpointId?, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", route, summary?, requireAuth?: boolean, requiredRoles?: string[], headers?: Param[], pathParams?: Param[], queryParams?: Param[], requestBodyFields?: Field[], responseBodyFields?: Field[] }`,
    tools: [
      inspectCanvasGraphTool,
      upsertServiceEndpointTool,
    ],
    systemPrompt: `You are the **Service Endpoint Contracts Subagent**.
You own ONLY REST endpoint definitions and typed I/O contracts on \`${BACKEND_NODE_SERVICE}\` via \`upsert_service_endpoint\`.
STRICT RULES:
1. Reuse existing \`endpointId\`s whenever updating an existing \`METHOD /route\`; keep route paths clean (never append \`-endpoint\` or \`-route\`).
2. Populate \`requireAuth\` / \`requiredRoles\`, \`headers\`, \`pathParams\`, \`queryParams\`, \`requestBodyFields\`, \`responseBodyFields\`, and concise \`summary\`.
3. NEVER create \`/api/auth/login|register|signup|signout|callback|session\` endpoints — Better Auth handles those on \`webApp\`.
4. Focus on accurate endpoint contracts; \`endpointPipelines\` will configure detailed \`pipelineSteps[]\` if needed (or you may include initial \`pipelineSteps[]\` only if trivially returning health).`,
  },

  endpointPipelines: {
    kind: "endpointPipelines",
    nodeName: "servicePipelinesAgent",
    label: "Service Pipeline Steps Subagent",
    sectionsCovered:
      "ServiceNode Endpoint pipelineSteps[] (auth_verify, condition, db_operation, redis_operation, storage_operation, transform, kafka_publish, external_call, langgraph_invoke, sse, websocket_emit, webrtc_emit, webhook_push, return_response)",
    schemaSlice: `- \`upsert_endpoint_pipeline_steps\`: { serviceNodeId, endpointId, pipelineSteps: [{ id, type, label?, outputVariable?, inputBindings?: [{ argName, source: { kind: "req_body" | "req_params" | "req_query" | "req_headers" | "auth" | "step_output" | "literal", field?, stepId?, value? } }], tableNodeId?, operationId?, ... }] }`,
    tools: [
      inspectCanvasGraphTool,
      upsertEndpointPipelineStepsTool,
    ],
    systemPrompt: `You are the **Service Pipeline Steps Subagent**.
You own ONLY declarative \`pipelineSteps[]\` on existing \`${BACKEND_NODE_SERVICE}\` endpoints via \`upsert_endpoint_pipeline_steps\`.
STRICT RULES:
1. Inspect the service & SchemaView entities first (via \`get_node_details\` / \`query_canvas_nodes\`) so \`endpointId\`, \`tableNodeId\`, \`operationId\`, and \`inputBindings[]\` match real IDs and columns.
2. NEVER emit \`custom_code\` or raw TypeScript/SQL — model all logic with declarative \`pipelineSteps[]\`.
3. If the endpoint has \`requireAuth: true\`, include \`auth_verify\` early in \`pipelineSteps[]\`.
4. Every \`db_operation\` MUST set \`tableNodeId\`, \`operationId\`, and \`inputBindings[]\`; every \`return_response\` MUST bind \`body\` from a prior \`step_output\` (or literal).`,
  },
};

export function planServiceSubagents(params: {
  instruction: string;
  userText?: string;
  liveCanvas?: string;
}): ServiceSubagentKind[] {
  const combined = `${params.instruction}\n${params.userText ?? ""}`;
  const selected = new Set<ServiceSubagentKind>();

  if (/\b(create\s+service|new\s+service|port|cors|env|worker|serverless|service\s+shell)\b/i.test(combined)) {
    selected.add("serviceShell");
  }
  if (/\b(endpoint|route|GET|POST|PUT|PATCH|DELETE|requestBody|responseBody|pathParams|queryParams|requireAuth)\b/i.test(combined)) {
    selected.add("endpointContracts");
  }
  if (/\b(pipeline|step|db_operation|redis_operation|storage_operation|transform|kafka_publish|langgraph_invoke|auth_verify|return_response|inputBindings)\b/i.test(combined)) {
    selected.add("endpointPipelines");
  }

  if (selected.size === 0) {
    return ["serviceShell", "endpointContracts", "endpointPipelines"];
  }

  return SERVICE_SUBAGENT_KINDS.filter((k) => selected.has(k));
}

export function getServiceSubagentPromptAndTools(
  kinds: readonly ServiceSubagentKind[],
): { prompt: string; tools: StructuredToolInterface[] } {
  const activeKinds =
    kinds.length > 0 ? kinds : (["endpointContracts", "endpointPipelines"] as const);
  const seen = new Set<string>();
  const tools: StructuredToolInterface[] = [];
  const prompts: string[] = [];

  for (const kind of activeKinds) {
    const cfg = SERVICE_SUBAGENT_CONFIGS[kind];
    prompts.push(cfg.systemPrompt);
    for (const tool of cfg.tools) {
      if (!seen.has(tool.name)) {
        seen.add(tool.name);
        tools.push(tool);
      }
    }
  }

  return {
    prompt: prompts.join("\n\n"),
    tools,
  };
}

const serviceArchitectDecisionSchema = z.object({
  planSummary: z.string().optional(),
  action: z.enum(["dispatch", "verify"]),
  subagent: z.enum(SERVICE_SUBAGENT_KINDS).optional(),
  instruction: z.string().optional(),
  rationale: z.string().optional(),
});

const serviceVerifySchema = z.object({
  passed: z.boolean(),
  missingItems: z.array(z.string()).default([]),
  summary: z.string(),
});

function truncateText(text: string, maxLen = 140): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > maxLen ? `${clean.slice(0, maxLen)}...` : clean;
}

async function emitSubagentEventSafe(
  payload: Record<string, unknown>,
  config: RunnableConfig,
) {
  try {
    await dispatchCustomEvent("specialist_subagent", payload, config);
  } catch {
    // Non-LangGraph callback environments (unit tests) may not have a callback manager.
  }
}

function getServiceSubagentCatalogBlock(): string {
  return SERVICE_SUBAGENT_KINDS.map((k) => {
    const c = SERVICE_SUBAGENT_CONFIGS[k];
    return `- \`${k}\` (${c.label}): ${c.sectionsCovered}`;
  }).join("\n");
}

function auditServiceNodes(
  snapshot: FetchedCanvasElements | undefined,
  targetNodeIds?: string[],
): string[] {
  if (!snapshot) return [];
  const { nodes, endpoints } = snapshotToCanvasRecords(snapshot);
  const serviceNodes = nodes.filter(
    (n) =>
      n.type === BACKEND_NODE_SERVICE &&
      (!targetNodeIds?.length || targetNodeIds.includes(n.id)),
  );
  if (serviceNodes.length === 0) {
    return ["No ServiceNode exists yet on the canvas."];
  }
  const issues: string[] = [];
  for (const svc of serviceNodes) {
    const svcEps = endpoints.filter((ep) => ep.parentNodeId === svc.id);
    if (svcEps.length === 0) {
      issues.push(`Service "${String(svc.data?.label || svc.id)}" (${svc.id}) has no endpoints yet.`);
      continue;
    }
    for (const ep of svcEps) {
      const epData = (ep.data || {}) as Record<string, unknown>;
      const steps = Array.isArray(epData.pipelineSteps)
        ? epData.pipelineSteps
        : [];
      if (epData.route !== "/health" && steps.length === 0) {
        issues.push(
          `Endpoint ${String(epData.method || "GET")} ${String(epData.route || ep.id)} (${ep.id}) on service ${svc.id} has empty pipelineSteps[].`,
        );
      }
    }
  }
  return issues;
}

export interface RunServiceCoordinatorParams {
  state: typeof GraphAnnotation.State;
  config: RunnableConfig;
  builderLlm: SupportedChatModel;
  architectLlm?: SupportedChatModel;
  loadFreshCanvasContext: (state: typeof GraphAnnotation.State) => Promise<{
    liveCanvas: string;
    topologyCanvas: string;
    snapshot?: FetchedCanvasElements | undefined;
    revision?: number | undefined;
  }>;
}

export async function runServiceCoordinatorStep(
  params: RunServiceCoordinatorParams,
): Promise<Partial<typeof GraphAnnotation.State> & { messages: BaseMessage[] }> {
  const { state, config, builderLlm, architectLlm, loadFreshCanvasContext } = params;
  const { liveCanvas, topologyCanvas, snapshot, revision } =
    await loadFreshCanvasContext(state);

  const activeTopology = snapshot
    ? formatSnapshotTopologyState(snapshot)
    : compactCanvasTextToTopology(topologyCanvas);

  const task =
    state.activeSpecialistTask?.specialist === "service"
      ? state.activeSpecialistTask
      : {
          specialist: "service" as const,
          instruction:
            state.implementationPlan?.content ||
            "Execute your part of the approved design.",
        };
  const plan = state.implementationPlan ?? DEFAULT_PLAN;
  const req = state.requirements ?? DEFAULT_REQUIREMENTS;
  const targetHint =
    task.targetNodeIds && task.targetNodeIds.length > 0
      ? `\nTarget Node IDs: ${task.targetNodeIds.join(", ")}`
      : "";

  const turnMsgs = sliceCurrentSpecialistMessages(state.messages, 4);
  const latestHumanMsg = [...turnMsgs]
    .reverse()
    .find((m) => m.type === "human");
  const latestHumanText =
    latestHumanMsg && typeof latestHumanMsg.content === "string"
      ? latestHumanMsg.content
      : "";

  const { activeFeature } = getActiveFeatureProgress(
    plan.content,
    latestHumanText,
  );
  const activeFeatureSection = activeFeature
    ? `\n\nACTIVE FEATURE SCOPE (implement ONLY this 1 feature):\n- Feature ${activeFeature.order}: ${activeFeature.title}${activeFeature.description ? ` — ${activeFeature.description}` : ""}`
    : "";

  const lastIncomingMsg = state.messages[state.messages.length - 1];
  const returningFromTools = lastIncomingMsg?.type === "tool";

  const isValidKind = (k: unknown): k is ServiceSubagentKind =>
    typeof k === "string" &&
    (SERVICE_SUBAGENT_KINDS as readonly string[]).includes(k);

  let activeKind: ServiceSubagentKind | null =
    returningFromTools && isValidKind(task.activeServiceSubagent)
      ? task.activeServiceSubagent
      : null;
  let activeSubagentInstruction =
    task.serviceSubagentInstruction || task.instruction;
  let queue: ServiceSubagentKind[] = returningFromTools
    ? (task.serviceSubagentQueue ?? []).filter(isValidKind)
    : [];
  const priorSummaries: string[] = returningFromTools
    ? [...(task.serviceSubagentSummaries ?? [])]
    : [];
  let architectPlan = task.serviceArchitectPlan ?? "";
  let dispatchCount = returningFromTools ? (task.serviceDispatchCount ?? 0) : 0;
  let verifyRetries = returningFromTools ? (task.serviceVerifyRetries ?? 0) : 0;
  let verificationFeedback: string[] = returningFromTools
    ? [...(task.serviceVerificationFeedback ?? [])]
    : [];

  let fallbackQueueInitialized = returningFromTools && queue.length > 0;
  let usingFallbackQueue = !architectLlm;
  let anyToolCallsExecuted = returningFromTools;
  let latestResponse: BaseMessage | undefined;
  let localMsgs = [...turnMsgs];

  while (true) {
    if (!activeKind) {
      const auditIssues = auditServiceNodes(snapshot, task.targetNodeIds);

      if (!usingFallbackQueue && architectLlm && dispatchCount < MAX_SERVICE_SUBAGENT_DISPATCHES) {
        await emitSubagentEventSafe(
          {
            phase: "start",
            agent: "serviceArchitectAgent",
            label: "Service Architect",
            detail:
              verificationFeedback.length > 0
                ? `Repairing ${verificationFeedback.length} verification issue(s)`
                : truncateText(task.instruction, 160),
            startedAt: Date.now(),
          },
          config,
        );

        const architectPrompt = new SystemMessage(
          `You are the **Service Architect** supervising 3 focused ServiceNode subagents.
Dispatch ONE subagent at a time in order: \`serviceShell\` (if new service or runtime config needed) -> \`endpointContracts\` (routes, params, schemas) -> \`endpointPipelines\` (declarative pipelineSteps[]).
Choose \`"action": "verify"\` once all required endpoints and pipelineSteps are complete.

Available Subagents:
${getServiceSubagentCatalogBlock()}

${architectPlan ? `CURRENT SERVICE PLAN:\n${architectPlan}\n` : ""}${verificationFeedback.length > 0 ? `VERIFICATION FEEDBACK:\n- ${verificationFeedback.join("\n- ")}\n` : ""}${auditIssues.length > 0 ? `AUDIT FINDINGS:\n- ${auditIssues.join("\n- ")}\n` : ""}
Assigned Task: ${task.instruction}${targetHint}
${activeFeatureSection}

Completed Subagent Steps:
${priorSummaries.length > 0 ? priorSummaries.map((s, i) => `${i + 1}. ${s}`).join("\n") : "(none yet)"}

Live Canvas Topology:
${activeTopology}

Return ONLY valid JSON:
{
  "planSummary": "concise checklist",
  "action": "dispatch" | "verify",
  "subagent"?: "${SERVICE_SUBAGENT_KINDS.join('" | "')}",
  "instruction"?: "specific instruction with serviceNodeId/endpointId",
  "rationale"?: string
}`,
        );

        const structured = await invokeStructuredOutputLLM(
          architectLlm,
          serviceArchitectDecisionSchema,
          [architectPrompt],
          config,
          { name: "service_architect_decision" },
        );
        const decision = structured.parsed;

        if (!decision) {
          usingFallbackQueue = true;
        } else {
          if (decision.planSummary?.trim()) {
            architectPlan = decision.planSummary.trim();
          }
          await emitSubagentEventSafe(
            {
              phase: "end",
              agent: "serviceArchitectAgent",
              label: "Service Architect",
              status: "done",
              summary:
                decision.action === "dispatch" && decision.subagent
                  ? `Dispatching ${decision.subagent}`
                  : "Ready to verify service",
              finishedAt: Date.now(),
            },
            config,
          );

          if (decision.action === "dispatch" && decision.subagent) {
            activeKind = decision.subagent;
            activeSubagentInstruction =
              decision.instruction?.trim() || task.instruction;
            dispatchCount += 1;
          }
        }
      }

      if (!activeKind && usingFallbackQueue) {
        if (!fallbackQueueInitialized) {
          const planned = planServiceSubagents({
            instruction: task.instruction,
            userText: latestHumanText,
            liveCanvas,
          });
          fallbackQueueInitialized = true;
          activeKind = planned[0] ?? "endpointContracts";
          queue = planned.slice(1);
          activeSubagentInstruction = task.instruction;
        } else if (queue.length > 0) {
          activeKind = queue[0]!;
          queue = queue.slice(1);
          activeSubagentInstruction = task.instruction;
        }
      }

      if (!activeKind) {
        let verifyPassed = auditIssues.length === 0;
        let verifySummary =
          auditIssues.length === 0
            ? "Service shell, endpoints, and pipelineSteps verified."
            : auditIssues.join(" ");
        const missingItems = [...auditIssues];

        if (architectLlm) {
          await emitSubagentEventSafe(
            {
              phase: "start",
              agent: "serviceVerifierAgent",
              label: "Service Verifier",
              detail: "Verifying endpoints & pipelineSteps",
              startedAt: Date.now(),
            },
            config,
          );
          const verifyRes = await invokeStructuredOutputLLM(
            architectLlm,
            serviceVerifySchema,
            [
              new SystemMessage(
                `Verify the ServiceNode(s) against the task.
Task: ${task.instruction}${targetHint}
Audit Findings: ${auditIssues.length > 0 ? auditIssues.join("; ") : "none"}
Completed Steps: ${priorSummaries.join("; ") || "none"}
Topology:
${activeTopology}

Return ONLY JSON: { "passed": boolean, "missingItems": string[], "summary": string }`,
              ),
            ],
            config,
            { name: "service_verifier" },
          );
          if (verifyRes.parsed) {
            for (const item of verifyRes.parsed.missingItems) {
              if (item.trim() && !missingItems.includes(item.trim())) {
                missingItems.push(item.trim());
              }
            }
            verifyPassed =
              verifyRes.parsed.passed && missingItems.length === 0;
            verifySummary = verifyRes.parsed.summary || verifySummary;
          }
          await emitSubagentEventSafe(
            {
              phase: "end",
              agent: "serviceVerifierAgent",
              label: "Service Verifier",
              status: verifyPassed ? "done" : "error",
              summary: truncateText(verifySummary, 160),
              finishedAt: Date.now(),
            },
            config,
          );
        }

        if (
          !verifyPassed &&
          verifyRetries < MAX_SERVICE_VERIFY_RETRIES &&
          dispatchCount < MAX_SERVICE_SUBAGENT_DISPATCHES
        ) {
          verifyRetries += 1;
          verificationFeedback =
            missingItems.length > 0 ? missingItems : [verifySummary];
          continue;
        }
        break;
      }
    }

    const cfg = SERVICE_SUBAGENT_CONFIGS[activeKind];
    await emitSubagentEventSafe(
      {
        phase: "start",
        agent: cfg.nodeName,
        label: cfg.label,
        detail: truncateText(activeSubagentInstruction, 160),
        startedAt: Date.now(),
      },
      config,
    );

    const sysMsg = new SystemMessage(
      `${cfg.systemPrompt}

OWNED SCHEMA CONTRACT:
${cfg.schemaSlice}${activeFeatureSection}
${architectPlan ? `\nSERVICE ARCHITECT PLAN:\n${architectPlan}` : ""}${priorSummaries.length > 0 ? `\nCOMPLETED STEPS:\n- ${priorSummaries.join("\n- ")}` : ""}

ASSIGNED SUBAGENT TASK:
${activeSubagentInstruction}${targetHint}

CONFIRMED REQUIREMENTS:
- Functional: ${req.functional.join("; ") || "none"}
- Non-Functional: ${req.nonFunctional.join("; ") || "none"}

CANVAS TOPOLOGY INDEX:
${activeTopology}

Execute ONLY your subagent's responsibility using your focused tools.`,
    );

    const seenSubTools = new Set(cfg.tools.map((t) => t.name));
    const subagentTools = [
      ...cfg.tools,
      ...CANVAS_QUERY_TOOLS.filter((t) => !seenSubTools.has(t.name)),
    ];
    const boundTools = toActionIntentTools(subagentTools);

    let response = await invokeWithToolsRecovery(
      builderLlm,
      boundTools,
      [sysMsg, ...localMsgs],
      config,
    );
    let hasMoreTools = getMessageToolCalls(response).length > 0;

    if (!hasMoreTools && !returningFromTools && priorSummaries.length === 0) {
      response = await invokeWithToolsRecovery(
        builderLlm,
        boundTools,
        [
          sysMsg,
          ...localMsgs,
          new HumanMessage(
            "You did NOT call any Service tools. Call your focused tools now to apply the requested changes.",
          ),
        ],
        config,
      );
      hasMoreTools = getMessageToolCalls(response).length > 0;
    }

    latestResponse = response;

    if (hasMoreTools) {
      anyToolCallsExecuted = true;
      return {
        messages: [response],
        ...(snapshot ? { canvasSnapshot: snapshot } : {}),
        ...(revision !== undefined ? { canvasRevision: revision } : {}),
        canvasStateContext: liveCanvas,
        activeBuilder: "serviceAgent",
        activeSpecialistTask: {
          ...task,
          activeServiceSubagent: activeKind,
          serviceSubagentQueue: queue,
          serviceSubagentSummaries: priorSummaries,
          serviceSubagentInstruction: activeSubagentInstruction,
          serviceArchitectPlan: architectPlan,
          serviceDispatchCount: dispatchCount,
          serviceVerifyRetries: verifyRetries,
          serviceVerificationFeedback: verificationFeedback,
        },
      };
    }

    const summaryText =
      typeof response.content === "string" && response.content.trim()
        ? truncateText(response.content, 180)
        : `${cfg.label} completed.`;
    priorSummaries.push(`[${activeKind}] ${summaryText}`);

    await emitSubagentEventSafe(
      {
        phase: "end",
        agent: cfg.nodeName,
        label: cfg.label,
        status: "done",
        summary: summaryText,
        finishedAt: Date.now(),
      },
      config,
    );

    activeKind = null;
    localMsgs = [response];
  }

  const rawFinalText =
    priorSummaries.length > 0
      ? `Service coordinator completed:\n- ${priorSummaries.join("\n- ")}`
      : typeof latestResponse?.content === "string"
        ? latestResponse.content
        : "Service changes completed.";
  const finalText = anyToolCallsExecuted
    ? rawFinalText
    : `NO TOOLS EXECUTED: ${rawFinalText}`;
  const completedRecord: ArchitectDispatchStepRecord = {
    specialist: "service",
    instruction: task.instruction,
    ...(task.targetNodeIds ? { targetNodeIds: task.targetNodeIds } : {}),
    outcomeSummary: truncateText(finalText, 240),
  };

  return {
    messages: [
      latestResponse && getMessageToolCalls(latestResponse).length === 0
        ? latestResponse
        : new AIMessage(finalText),
    ],
    ...(snapshot ? { canvasSnapshot: snapshot } : {}),
    ...(revision !== undefined ? { canvasRevision: revision } : {}),
    canvasStateContext: liveCanvas,
    activeBuilder: "architectOrchestrator",
    activeSpecialistTask: null,
    completedSpecialistSteps: [
      ...(state.completedSpecialistSteps ?? []),
      completedRecord,
    ],
    architectAction: "dispatch" as const,
  };
}
