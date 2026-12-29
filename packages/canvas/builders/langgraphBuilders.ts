import { getDefaultNodeEnvVars } from "../constants/envVars";
import {
  DEFAULT_LANGGRAPH_MESSAGE_PACKAGE_IMPORTS,
  ensureLangGraphDataReachability,
  HANDLE_LLM_IN,
  HANDLE_LLM_OUT,
  HANDLE_MIDDLEWARE_IN,
  HANDLE_MIDDLEWARE_OUT,
  HANDLE_TOOL_IN,
  HANDLE_TOOL_OUT,
  LANGGRAPH_POSTGRES_TABLE_DEFINITIONS,
  LANGGRAPH_REDIS_SCHEMA_DEFINITIONS,
} from "../constants/langgraph";
import { generateCanvasId, toTableName } from "../naming";
import type {
  CanvasEntityColumn,
  LangGraphEdgeConfig,
  LangGraphStateChannel,
  LangGraphStepConfig,
} from "../types";
import type { NodeLike } from "./types";

export interface BuildLangGraphDataInput {
  label: string;
  description?: string;
  recursionLimit?: number;
  stepTimeoutMs?: number;
  provider?: string;
  model?: string;
  systemPrompt?: string;
  checkpointer?: string;
  checkpointerNodeId?: string;
  checkpointerEnvVar?: string;
  memoryEnabled?: boolean;
  stateChannels?: Array<LangGraphStateChannel>;
  inputChannels?: Array<{
    key: string;
    type?: "string" | "messages" | "json" | "number" | "boolean" | "object" | "array";
    required?: boolean;
    stateChannelKey?: string;
  }>;
  outputChannels?: Array<{
    id?: string;
    name: string;
    type?: "sse" | "websocket" | "event" | "webhook" | "rest";
    targetStateChannel?: string;
  }>;
  graphSteps?: Array<
    Omit<Partial<LangGraphStepConfig>, "name" | "type"> & {
      name: string;
      type: LangGraphStepConfig["type"];
    }
  >;
  graphEdges?: Array<
    Omit<Partial<LangGraphEdgeConfig>, "source" | "targets"> & {
      source: string;
      targets: LangGraphEdgeConfig["targets"];
    }
  >;
  customReducers?: Array<{
    id?: string;
    name: string;
    code: string;
    description?: string;
  }>;
  customLlmNodes?: Array<{
    id?: string;
    label: string;
    provider: string;
    model: string;
    temperature?: number;
    maxTokens?: number;
    position?: { x: number; y: number };
  }>;
  toolDefinitions?: Array<Record<string, unknown>>;
  customLlmRefNodes?: Array<{
    id: string;
    label?: string;
    llmRef?: string;
    position?: { x: number; y: number };
  }>;
  customToolRefNodes?: Array<{
    id: string;
    label?: string;
    toolRef?: string;
    toolRefs?: string[];
    position?: { x: number; y: number };
  }>;
  customMiddlewareRefNodes?: Array<{
    id: string;
    label?: string;
    middlewareRef?: string;
    middlewareRefs?: string[];
    position?: { x: number; y: number };
  }>;
  middlewareDefinitions?: Array<Record<string, unknown>>;
  memoryDefinitions?: Array<Record<string, unknown>>;
  agentDefinitions?: Array<Record<string, unknown>>;
}

export function buildLangGraphData(input: BuildLangGraphDataInput) {
  const stepId = generateCanvasId("lgstep");
  const customLlmId = generateCanvasId("lgllm");
  const provider = input.provider || "groq";
  const model = input.model || (provider === "openai" ? "gpt-4o-mini" : "llama-3.3-70b-versatile");
  const checkpointer = input.checkpointer || "postgres";
  const memoryEnabled = input.memoryEnabled ?? true;

  const stateChannels =
    input.stateChannels && input.stateChannels.length > 0
      ? input.stateChannels.map((ch) =>
          (ch.key === "messages" || ch.type === "messages") &&
          (!ch.packageImports || ch.packageImports.length === 0)
            ? { ...ch, packageImports: DEFAULT_LANGGRAPH_MESSAGE_PACKAGE_IMPORTS }
            : ch,
        )
      : [
          {
            key: "messages",
            type: "messages" as const,
            reducer: "add_messages",
            defaultValue: [],
            packageImports: DEFAULT_LANGGRAPH_MESSAGE_PACKAGE_IMPORTS,
          },
          { key: "summary", type: "string" as const, reducer: "replace", defaultValue: "" },
          { key: "intent", type: "string" as const, reducer: "replace", defaultValue: "" },
        ];

  const customLlmNodes =
    input.customLlmNodes && input.customLlmNodes.length > 0
      ? input.customLlmNodes.map((llm, idx) => ({
          ...llm,
          id: llm.id || (idx === 0 ? customLlmId : generateCanvasId("lgllm")),
          position: llm.position || { x: 260 + idx * 260, y: 40 },
        }))
      : [
          {
            id: customLlmId,
            label: `${provider.toUpperCase()} Model`,
            provider,
            model,
            position: { x: 260, y: 40 },
          },
        ];
  const primaryLlmId = customLlmNodes[0]!.id;

  const dataForEnv = {
    customLlmNodes,
    memoryConfig: {
      enabled: memoryEnabled,
      checkpointer,
      checkpointerNodeId: input.checkpointerNodeId,
      ...(input.checkpointerEnvVar ? { checkpointerEnvVar: input.checkpointerEnvVar } : {}),
    },
  };

  const resolvedSteps: LangGraphStepConfig[] =
    input.graphSteps && input.graphSteps.length > 0
      ? input.graphSteps.map((s, idx) => {
          const resolvedId = s.id || generateCanvasId("lgstep");
          const isLlmStep =
            s.type === "llm_call" || s.type === "evaluator" || s.type === "summarizer";
          const modelConfig =
            s.modelConfig ||
            (isLlmStep
              ? {
                  provider,
                  model,
                  temperature: 0.2,
                  maxTokens: 4000,
                  systemPrompt:
                    input.systemPrompt ||
                    `You are ${input.label || "a helpful AI assistant"}. Respond clearly and concisely.`,
                  customLlmNodeId: primaryLlmId,
                }
              : undefined);
          return {
            ...s,
            id: resolvedId,
            ...(modelConfig
              ? {
                  modelConfig: {
                    provider,
                    model,
                    ...modelConfig,
                    customLlmNodeId: modelConfig.customLlmNodeId || primaryLlmId,
                  },
                }
              : {}),
            position: s.position || { x: 260 + idx * 320, y: 200 },
          };
        })
      : [
          {
            id: stepId,
            name: "Agent Reasoning",
            type: "llm_call" as const,
            modelConfig: {
              provider,
              model,
              temperature: 0.2,
              maxTokens: 4000,
              systemPrompt:
                input.systemPrompt ||
                `You are ${input.label || "a helpful AI assistant"}. Respond clearly and concisely.`,
              customLlmNodeId: primaryLlmId,
            },
            tools: [],
            position: { x: 260, y: 200 },
          },
        ];

  const stepRefMap = new Map<string, string>();
  for (const s of resolvedSteps) {
    stepRefMap.set(s.id, s.id);
    stepRefMap.set(s.name.toLowerCase(), s.id);
  }
  const resolveEdgeRef = (ref: string): string => {
    if (ref === "START" || ref === "END") return ref;
    return stepRefMap.get(ref) || stepRefMap.get(ref.toLowerCase()) || ref;
  };

  const resolvedEdges: LangGraphEdgeConfig[] =
    input.graphEdges && input.graphEdges.length > 0
      ? input.graphEdges.map((e) => ({
          ...e,
          id: e.id || generateCanvasId("lgedge"),
          source: resolveEdgeRef(e.source),
          targets: e.targets.map((t) => ({
            ...t,
            id: t.kind === "step" ? resolveEdgeRef(t.id) : t.id,
          })),
        }))
      : [
          {
            id: generateCanvasId("lgedge"),
            source: "START",
            targets: [{ id: resolvedSteps[0]!.id, kind: "step" as const }],
            isDefault: true,
          },
          ...resolvedSteps.slice(0, -1).map((s, idx) => ({
            id: generateCanvasId("lgedge"),
            source: s.id,
            targets: [{ id: resolvedSteps[idx + 1]!.id, kind: "step" as const }],
            isDefault: true,
          })),
          {
            id: generateCanvasId("lgedge"),
            source: resolvedSteps[resolvedSteps.length - 1]!.id,
            targets: [{ id: "END", kind: "end" as const }],
            isDefault: true,
          },
        ];

  const resolvedCustomReducers = (input.customReducers || []).map((r) => ({
    ...r,
    id: r.id || generateCanvasId("lgred"),
  }));

  const resolvedTools = (input.toolDefinitions || []).map((t) => ({
    ...t,
    id: (t.id as string | undefined) || generateCanvasId("lgtool"),
    description: typeof t.description === "string" ? t.description : "",
    source:
      typeof t.source === "string" &&
      ["inline", "mcp_server", "canvas_edge", "api_endpoint"].includes(t.source)
        ? t.source
        : "inline",
  }));
  const resolvedMiddleware = (input.middlewareDefinitions || []).map((m) => {
    const rawType = typeof m.type === "string" ? m.type : "";
    const rawName = typeof m.name === "string" ? m.name.toLowerCase() : "";
    const normalizedType =
      rawType === "guardrail"
        ? rawName.includes("pii")
          ? "pii_detection"
          : "custom"
        : rawType || "custom";
    return {
      ...m,
      id: (m.id as string | undefined) || generateCanvasId("lgmw"),
      type: normalizedType,
    };
  });
  const resolvedMemory = (input.memoryDefinitions || []).map((m) => ({
    ...m,
    id: (m.id as string | undefined) || generateCanvasId("lgmem"),
  }));
  const resolvedAgents = (input.agentDefinitions || []).map((a) => ({
    ...a,
    id: (a.id as string | undefined) || generateCanvasId("lgagent"),
  }));

  // Strict Tool -> ToolRef -> Agent/Step bridge:
  // Any direct master tool IDs referenced on an agent or step are bridged through a ToolRef node.
  const resolvedToolRefs: Array<{
    id: string;
    label?: string;
    toolRef?: string;
    toolRefs?: string[];
    position?: { x: number; y: number };
  }> = [...(input.customToolRefNodes || [])];
  const masterToolIdSet = new Set(resolvedTools.map((t) => t.id));
  const existingToolRefIdSet = new Set(resolvedToolRefs.map((r) => r.id));

  const ensureToolRefBridge = (
    ownerId: string,
    rawTools: unknown,
    ownerPos?: { x?: number; y?: number },
  ): string[] | undefined => {
    if (!Array.isArray(rawTools)) return undefined;
    const toolIds = rawTools.filter((id): id is string => typeof id === "string" && id.length > 0);
    const directMasterIds = toolIds.filter((id) => masterToolIdSet.has(id));
    if (directMasterIds.length === 0) return toolIds;

    const existingRefIds = toolIds.filter((id) => existingToolRefIdSet.has(id));
    const bridgeId = existingRefIds[0] || `tool_ref_${ownerId}`;
    let bridge = resolvedToolRefs.find((r) => r.id === bridgeId);
    if (!bridge) {
      bridge = {
        id: bridgeId,
        label: "Tool Ref",
        toolRefs: [...directMasterIds],
        toolRef: directMasterIds[0],
        position: {
          x: typeof ownerPos?.x === "number" ? ownerPos.x - 240 : 820,
          y: typeof ownerPos?.y === "number" ? ownerPos.y + 180 : 350,
        },
      };
      resolvedToolRefs.push(bridge);
      existingToolRefIdSet.add(bridgeId);
    } else {
      const mergedRefs = Array.from(
        new Set([...(bridge.toolRefs || (bridge.toolRef ? [bridge.toolRef] : [])), ...directMasterIds]),
      );
      bridge.toolRefs = mergedRefs;
      bridge.toolRef = mergedRefs[0];
    }

    // Add ToolNode -> ToolRefNode edges
    for (const toolId of directMasterIds) {
      const hasToolToRef = resolvedEdges.some(
        (e) => e.source === toolId && e.targets.some((t) => t.id === bridgeId),
      );
      if (!hasToolToRef) {
        resolvedEdges.push({
          id: `edge_${toolId}_${bridgeId}`,
          source: toolId,
          sourceHandle: HANDLE_TOOL_OUT,
          targetHandle: HANDLE_TOOL_IN,
          targets: [{ id: bridgeId, kind: "step" as const, targetHandle: HANDLE_TOOL_IN }],
        });
      }
    }

    // Add ToolRefNode -> Agent/Step edge
    const hasRefToOwner = resolvedEdges.some(
      (e) => e.source === bridgeId && e.targets.some((t) => t.id === ownerId),
    );
    if (!hasRefToOwner) {
      resolvedEdges.push({
        id: `edge_${bridgeId}_${ownerId}`,
        source: bridgeId,
        sourceHandle: HANDLE_TOOL_OUT,
        targetHandle: HANDLE_TOOL_IN,
        targets: [{ id: ownerId, kind: "step" as const, targetHandle: HANDLE_TOOL_IN }],
      });
    }

    // Remove any direct ToolNode -> Agent/Step edges that violate the strict rule
    for (let i = resolvedEdges.length - 1; i >= 0; i--) {
      const edge = resolvedEdges[i]!;
      if (
        directMasterIds.includes(edge.source) &&
        edge.targets.some((t) => t.id === ownerId)
      ) {
        resolvedEdges.splice(i, 1);
      }
    }

    return Array.from(new Set([...existingRefIds, bridgeId]));
  };

  for (const ag of resolvedAgents) {
    const agRecord = ag as Record<string, unknown>;
    const bridged = ensureToolRefBridge(
      ag.id,
      agRecord.tools,
      agRecord.position as { x?: number; y?: number } | undefined,
    );
    if (bridged) {
      agRecord.tools = bridged;
    }
  }

  for (const st of resolvedSteps) {
    const stRecord = st as Record<string, unknown>;
    const bridged = ensureToolRefBridge(
      st.id,
      stRecord.tools,
      stRecord.position as { x?: number; y?: number } | undefined,
    );
    if (bridged) {
      stRecord.tools = bridged;
    }
  }

  // Strict LLM -> LLMRef -> Agent/Step bridge
  const resolvedLlmRefs: Array<{
    id: string;
    label?: string;
    llmRef?: string;
    position?: { x: number; y: number };
  }> = [...(input.customLlmRefNodes || [])];
  const masterLlmIdSet = new Set(customLlmNodes.map((l) => l.id));
  const existingLlmRefIdSet = new Set(resolvedLlmRefs.map((r) => r.id));

  const ensureLlmRefBridge = (
    ownerId: string,
    rawLlmId: unknown,
    ownerPos?: { x?: number; y?: number },
  ): string | undefined => {
    if (typeof rawLlmId !== "string" || !rawLlmId) return undefined;
    if (!masterLlmIdSet.has(rawLlmId)) return rawLlmId;

    const existingForOwner = resolvedLlmRefs.find(
      (r) => r.id === `llm_ref_${ownerId}` || (r.llmRef === rawLlmId && existingLlmRefIdSet.has(r.id)),
    );
    const bridgeId = existingForOwner?.id || `llm_ref_${ownerId}`;
    if (!existingForOwner) {
      resolvedLlmRefs.push({
        id: bridgeId,
        label: "LLM Ref",
        llmRef: rawLlmId,
        position: {
          x: typeof ownerPos?.x === "number" ? ownerPos.x - 240 : 820,
          y: typeof ownerPos?.y === "number" ? ownerPos.y - 40 : 120,
        },
      });
      existingLlmRefIdSet.add(bridgeId);
    }

    if (!resolvedEdges.some((e) => e.source === rawLlmId && e.targets.some((t) => t.id === bridgeId))) {
      resolvedEdges.push({
        id: `edge_${rawLlmId}_${bridgeId}`,
        source: rawLlmId,
        sourceHandle: HANDLE_LLM_OUT,
        targetHandle: HANDLE_LLM_IN,
        targets: [{ id: bridgeId, kind: "step" as const, targetHandle: HANDLE_LLM_IN }],
      });
    }
    if (!resolvedEdges.some((e) => e.source === bridgeId && e.targets.some((t) => t.id === ownerId))) {
      resolvedEdges.push({
        id: `edge_${bridgeId}_${ownerId}`,
        source: bridgeId,
        sourceHandle: HANDLE_LLM_OUT,
        targetHandle: HANDLE_LLM_IN,
        targets: [{ id: ownerId, kind: "step" as const, targetHandle: HANDLE_LLM_IN }],
      });
    }

    for (let i = resolvedEdges.length - 1; i >= 0; i--) {
      const edge = resolvedEdges[i]!;
      if (edge.source === rawLlmId && edge.targets.some((t) => t.id === ownerId)) {
        resolvedEdges.splice(i, 1);
      }
    }

    return bridgeId;
  };

  for (const ag of resolvedAgents) {
    const agRecord = ag as Record<string, unknown>;
    const bridgedLlm = ensureLlmRefBridge(
      ag.id,
      agRecord.llmNodeId,
      agRecord.position as { x?: number; y?: number } | undefined,
    );
    if (bridgedLlm) {
      agRecord.llmNodeId = bridgedLlm;
    }
  }

  for (const st of resolvedSteps) {
    const mc = st.modelConfig as Record<string, unknown> | undefined;
    if (mc?.customLlmNodeId) {
      const bridgedLlm = ensureLlmRefBridge(
        st.id,
        mc.customLlmNodeId,
        st.position,
      );
      if (bridgedLlm) {
        mc.customLlmNodeId = bridgedLlm;
      }
    }
  }

  // Strict Middleware -> MiddlewareRef -> Agent/Step bridge
  const resolvedMiddlewareRefs: Array<{
    id: string;
    label?: string;
    middlewareRef?: string;
    middlewareRefs?: string[];
    position?: { x: number; y: number };
  }> = [...(input.customMiddlewareRefNodes || [])];
  const masterMwIdSet = new Set(resolvedMiddleware.map((m) => m.id));
  const existingMwRefIdSet = new Set(resolvedMiddlewareRefs.map((r) => r.id));

  const ensureMiddlewareRefBridge = (
    ownerId: string,
    rawMws: unknown,
    ownerPos?: { x?: number; y?: number },
  ): string[] | undefined => {
    if (!Array.isArray(rawMws)) return undefined;
    const mwIds = rawMws.filter((id): id is string => typeof id === "string" && id.length > 0);
    const directMasterIds = mwIds.filter((id) => masterMwIdSet.has(id));
    if (directMasterIds.length === 0) return mwIds;

    const existingRefIds = mwIds.filter((id) => existingMwRefIdSet.has(id));
    const bridgeId = existingRefIds[0] || `mw_ref_${ownerId}`;
    let bridge = resolvedMiddlewareRefs.find((r) => r.id === bridgeId);
    if (!bridge) {
      bridge = {
        id: bridgeId,
        label: "Middleware Ref",
        middlewareRefs: [...directMasterIds],
        middlewareRef: directMasterIds[0],
        position: {
          x: typeof ownerPos?.x === "number" ? ownerPos.x - 240 : 820,
          y: typeof ownerPos?.y === "number" ? ownerPos.y + 80 : 240,
        },
      };
      resolvedMiddlewareRefs.push(bridge);
      existingMwRefIdSet.add(bridgeId);
    } else {
      const mergedRefs = Array.from(
        new Set([
          ...(bridge.middlewareRefs || (bridge.middlewareRef ? [bridge.middlewareRef] : [])),
          ...directMasterIds,
        ]),
      );
      bridge.middlewareRefs = mergedRefs;
      bridge.middlewareRef = mergedRefs[0];
    }

    for (const mwId of directMasterIds) {
      if (!resolvedEdges.some((e) => e.source === mwId && e.targets.some((t) => t.id === bridgeId))) {
        resolvedEdges.push({
          id: `edge_${mwId}_${bridgeId}`,
          source: mwId,
          sourceHandle: HANDLE_MIDDLEWARE_OUT,
          targetHandle: HANDLE_MIDDLEWARE_IN,
          targets: [{ id: bridgeId, kind: "step" as const, targetHandle: HANDLE_MIDDLEWARE_IN }],
        });
      }
    }

    if (!resolvedEdges.some((e) => e.source === bridgeId && e.targets.some((t) => t.id === ownerId))) {
      resolvedEdges.push({
        id: `edge_${bridgeId}_${ownerId}`,
        source: bridgeId,
        sourceHandle: HANDLE_MIDDLEWARE_OUT,
        targetHandle: HANDLE_MIDDLEWARE_IN,
        targets: [{ id: ownerId, kind: "step" as const, targetHandle: HANDLE_MIDDLEWARE_IN }],
      });
    }

    for (let i = resolvedEdges.length - 1; i >= 0; i--) {
      const edge = resolvedEdges[i]!;
      if (directMasterIds.includes(edge.source) && edge.targets.some((t) => t.id === ownerId)) {
        resolvedEdges.splice(i, 1);
      }
    }

    return Array.from(new Set([...existingRefIds, bridgeId]));
  };

  for (const ag of resolvedAgents) {
    const agRecord = ag as Record<string, unknown>;
    const bridgedMw = ensureMiddlewareRefBridge(
      ag.id,
      agRecord.middleware,
      agRecord.position as { x?: number; y?: number } | undefined,
    );
    if (bridgedMw) {
      agRecord.middleware = bridgedMw;
    }
  }

  return ensureLangGraphDataReachability({
    label: input.label || "AI Agent Graph",
    ...(input.description ? { description: input.description } : {}),
    version: 2,
    recursionLimit: input.recursionLimit ?? 25,
    stepTimeoutMs: input.stepTimeoutMs ?? 30000,
    stateChannels,
    inputChannels: (input.inputChannels || [
      { key: "message", type: "string" as const, required: true, stateChannelKey: "messages" },
    ]).map((ch) => ({
      key: ch.key,
      type: ch.type === "json" ? ("object" as const) : ch.type || ("string" as const),
      required: ch.required ?? true,
      stateChannelKey: ch.stateChannelKey,
    })),
    outputChannels: (input.outputChannels || []).map((ch) => ({
      id: ch.id || generateCanvasId("lgout"),
      name: ch.name,
      type: ch.type || ("sse" as const),
      ...(ch.targetStateChannel ? { targetStateChannel: ch.targetStateChannel } : {}),
    })),
    outputPorts: [
      { id: "tool_call", label: "Tool Output Port" },
      { id: "human_gate", label: "Human Approval Port" },
      { id: "completed", label: "Completed Output Port" },
      { id: "error", label: "Error Output Port" },
    ],
    customLlmNodes,
    graphSteps: resolvedSteps,
    graphEdges: resolvedEdges,
    ...(resolvedCustomReducers.length > 0 ? { customReducers: resolvedCustomReducers } : {}),
    ...(resolvedTools.length > 0 ? { toolDefinitions: resolvedTools } : {}),
    ...(resolvedLlmRefs.length > 0 ? { customLlmRefNodes: resolvedLlmRefs } : {}),
    ...(resolvedToolRefs.length > 0 ? { customToolRefNodes: resolvedToolRefs } : {}),
    ...(resolvedMiddlewareRefs.length > 0 ? { customMiddlewareRefNodes: resolvedMiddlewareRefs } : {}),
    ...(resolvedMiddleware.length > 0 ? { middlewareDefinitions: resolvedMiddleware } : {}),
    ...(resolvedMemory.length > 0 ? { memoryDefinitions: resolvedMemory } : {}),
    ...(resolvedAgents.length > 0 ? { agentDefinitions: resolvedAgents } : {}),
    memoryConfig: {
      enabled: memoryEnabled,
      checkpointer,
      ...(input.checkpointerNodeId ? { checkpointerNodeId: input.checkpointerNodeId } : {}),
      ...(input.checkpointerEnvVar ? { checkpointerEnvVar: input.checkpointerEnvVar } : {}),
      threadScope: "session" as const,
      autoSummarize: true,
      maxWindowMessages: 12,
    },
    envVars: getDefaultNodeEnvVars("langgraph", dataForEnv),
  });
}

export interface PlannedLangGraphEntity {
  entityId: string;
  nodeType: "entity" | "redis_schema";
  tableName: string;
  description: string;
  dbType: "relational" | "redis";
  redisDataStructure?: "hash" | "string" | "list" | "set" | "zset" | "stream";
  keyTemplate?: string;
  columns: CanvasEntityColumn[];
  indexes: Array<{ name: string; columns: string; isUnique?: boolean }>;
  isExisting: boolean;
}

/**
 * Canonical LangGraph checkpointer SchemaView table/schema planner powered by
 * `LANGGRAPH_POSTGRES_TABLE_DEFINITIONS` and `LANGGRAPH_REDIS_SCHEMA_DEFINITIONS`.
 * Note: LangGraph checkpointer tables use composite PKs and intentionally omit physical FK edges.
 */
export function planLangGraphSchemaTables(input: {
  databaseId: string;
  checkpointerType?: "postgres" | "redis" | string;
  existingEntities?: readonly NodeLike[];
}): {
  checkpointerType: "postgres" | "redis";
  entities: PlannedLangGraphEntity[];
} {
  const checkpointerType: "postgres" | "redis" =
    input.checkpointerType === "redis" ? "redis" : "postgres";
  const existingNodes = (input.existingEntities || []).filter((n) =>
    checkpointerType === "redis"
      ? n.type === "redis_schema" || n.type === "entity"
      : n.type === "entity",
  );

  if (checkpointerType === "redis") {
    const entities: PlannedLangGraphEntity[] = LANGGRAPH_REDIS_SCHEMA_DEFINITIONS.map(
      (def) => {
        const defLower = def.name.toLowerCase();
        const match = existingNodes.find((n) => {
          if (n.data?.databaseId && n.data.databaseId !== input.databaseId) {
            return false;
          }
          const tbl = String(n.data?.tableName || "").toLowerCase();
          const lbl = toTableName(String(n.data?.label || "")).toLowerCase();
          return tbl === defLower || lbl === defLower;
        });

        return {
          entityId: match?.id || generateCanvasId("rschema"),
          nodeType: "redis_schema",
          tableName: def.name,
          description: def.description,
          dbType: "redis",
          redisDataStructure: def.redisDataStructure,
          keyTemplate: def.keyTemplate,
          columns: def.columns.map((c) => ({ ...c })),
          indexes: (def.indexes || []).map((idx) => ({ ...idx })),
          isExisting: Boolean(match),
        };
      },
    );
    return { checkpointerType, entities };
  }

  const entities: PlannedLangGraphEntity[] = LANGGRAPH_POSTGRES_TABLE_DEFINITIONS.map(
    (def) => {
      const defLower = def.name.toLowerCase();
      const match = existingNodes.find((n) => {
        if (n.data?.databaseId && n.data.databaseId !== input.databaseId) {
          return false;
        }
        const tbl = String(n.data?.tableName || "").toLowerCase();
        const lbl = toTableName(String(n.data?.label || "")).toLowerCase();
        return (
          tbl === defLower ||
          lbl === defLower ||
          tbl === `langgraph_${defLower}` ||
          lbl === `langgraph_${defLower}`
        );
      });

      return {
        entityId: match?.id || generateCanvasId("entity"),
        nodeType: "entity",
        tableName: def.name,
        description: def.description,
        dbType: "relational",
        columns: def.columns.map((c) => ({ ...c })),
        indexes: (def.indexes || []).map((idx) => ({ ...idx })),
        isExisting: Boolean(match),
      };
    },
  );

  return { checkpointerType, entities };
}

/**
 * Formats canonical LangGraph checkpointer tables/schemas as compact Design Doc markdown lines.
 */
export function formatLangGraphPredefinedSchemaLines(
  checkpointerType: "postgres" | "redis" = "postgres",
): string[] {
  if (checkpointerType === "redis") {
    return LANGGRAPH_REDIS_SCHEMA_DEFINITIONS.map(
      (def) => `- **\`${def.name}\`** [langgraph]`,
    );
  }
  return LANGGRAPH_POSTGRES_TABLE_DEFINITIONS.map((def) => {
    const idxs = (def.indexes || [])
      .map((i) => `${i.name}(${i.columns}${i.isUnique ? ", unique" : ""})`)
      .join(", ");
    return `- **\`${def.name}\`** [langgraph]${idxs ? ` | Indexes: ${idxs}` : ""}`;
  });
}

/**
 * Detects whether LangGraph AI Agent is selected in text/specs and which checkpointer engine applies.
 */
export function detectLangGraphCheckpointerInText(
  text: string,
): { enabled: boolean; checkpointer: "postgres" | "redis" | "memory" } {
  const sanitized = text
    .replace(/\b(?:no|without|skip|exclude)\s+langgraph\b/gi, "")
    .replace(/\blanggraph\s*[:=-]\s*(?:none|n\/a|disabled|false)\b/gi, "");
  const lower = sanitized.toLowerCase();
  const hasLangGraphSignal =
    /\blanggraph\b|\blanggraphstudioview\b|\blanggraph_invoke\b|\bpostgressaver\b|\bredissaver\b|\bmemorysaver\b|\bcheckpoint_blobs\b|\bcheckpoint_writes\b|\blanggraph_checkpoints\b/i.test(
      lower,
    );
  if (!hasLangGraphSignal) {
    return { enabled: false, checkpointer: "postgres" };
  }

  const explicitlyMemory =
    /(?:checkpointer|persistence|memory\s*saver)\s*[:=*\-` ]+\s*(?:in-?memory|memory|memorysaver)\b|\buse\s+(?:in-?memory|memory)\s+checkpointer\b|\bmemorysaver\b/i.test(
      lower,
    ) &&
    !/\b(postgressaver|redissaver|checkpoints|checkpoint_blobs|checkpoint_writes|langgraph_checkpoints)\b/i.test(
      lower,
    );
  if (explicitlyMemory) {
    return { enabled: true, checkpointer: "memory" };
  }

  const explicitlyRedis =
    /(?:checkpointer|persistence)\s*[:=*\-` ]+\s*redis\b|\bredissaver\b|\blanggraph_checkpoints\b/i.test(
      lower,
    ) &&
    !/(?:checkpointer|persistence)\s*[:=*\-` ]+\s*postgres(?:ql)?\b|\bpostgressaver\b/i.test(
      lower,
    );
  if (explicitlyRedis) {
    return { enabled: true, checkpointer: "redis" };
  }

  return { enabled: true, checkpointer: "postgres" };
}

/**
 * Deterministically ensures canonical LangGraph checkpointer schema entries
 * (`checkpoints`, `checkpoint_blobs`, `checkpoint_writes`, `checkpoint_migrations` for PostgreSQL,
 * or `langgraph_checkpoints`, `langgraph_checkpoint_writes`, `langgraph_checkpoint_blobs` for Redis)
 * are present inside the Design Doc's SchemaView section whenever LangGraph is selected with a
 * persistent checkpointer (`postgres` or `redis`).
 */
export function ensureCanonicalLangGraphSchemaInMarkdown(
  markdown: string,
  extraContext?: string,
): {
  markdown: string;
  addedTables: string[];
  checkpointer: "postgres" | "redis" | "memory" | null;
} {
  const trimmed = markdown.trim();
  if (!trimmed) {
    return { markdown, addedTables: [], checkpointer: null };
  }

  const docDetected = detectLangGraphCheckpointerInText(trimmed);
  const detected = docDetected.enabled
    ? docDetected
    : extraContext?.trim()
      ? detectLangGraphCheckpointerInText(extraContext)
      : docDetected;
  if (!detected.enabled || detected.checkpointer === "memory") {
    return {
      markdown,
      addedTables: [],
      checkpointer: detected.enabled ? "memory" : null,
    };
  }

  const checkpointer = detected.checkpointer;
  const targetDefs =
    checkpointer === "redis"
      ? LANGGRAPH_REDIS_SCHEMA_DEFINITIONS
      : LANGGRAPH_POSTGRES_TABLE_DEFINITIONS;
  const canonicalLines = formatLangGraphPredefinedSchemaLines(checkpointer);

  const lines = trimmed.split("\n");
  const isSchemaHeading = (line: string) => {
    const t = line.trim();
    return (
      (/^(?:#{1,3}\s+|\*\*)/.test(t) || /^[-*]\s+\*\*/.test(t)) &&
      /(schemaview|schema\s*view|data\s*storage)/i.test(t)
    );
  };
  const isTopSectionHeading = (line: string) => {
    const t = line.trim();
    return (
      /^#{1,2}\s+/.test(t) ||
      /^\*\*[^*]+?\*\*:?\s*$/.test(t)
    );
  };

  const schemaIdx = lines.findIndex(isSchemaHeading);
  let schemaEndIdx = lines.length;
  if (schemaIdx >= 0) {
    for (let i = schemaIdx + 1; i < lines.length; i += 1) {
      if (isTopSectionHeading(lines[i] ?? "") && !/^###/.test((lines[i] ?? "").trim())) {
        schemaEndIdx = i;
        break;
      }
    }
  }

  const schemaSlice =
    schemaIdx >= 0 ? lines.slice(schemaIdx, schemaEndIdx).join("\n") : "";
  const missingEntries: Array<{ name: string; line: string }> = [];
  targetDefs.forEach((def, idx) => {
    const escaped = def.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const presentInSchema = new RegExp(
      `(?:^|\\s|\\*|\\\`)${escaped}(?:\\\`|\\*|\\s|:|\\[|\\(|$)`,
      "im",
    ).test(schemaSlice);
    if (!presentInSchema) {
      missingEntries.push({
        name: def.name,
        line: canonicalLines[idx]!,
      });
    }
  });

  if (missingEntries.length === 0) {
    return { markdown, addedTables: [], checkpointer };
  }

  const addedTables = missingEntries.map((e) => e.name);
  const missingLines = missingEntries.map((e) => e.line);

  if (schemaIdx < 0) {
    const heading =
      checkpointer === "redis"
        ? "### Redis — LangGraph Checkpointer"
        : "### PostgreSQL — LangGraph Checkpointer Tables";
    const block = [
      "## SchemaView (Data Storage & Auth Tables)",
      "",
      heading,
      ...missingLines,
    ].join("\n");
    return {
      markdown: `${trimmed}\n\n${block}`,
      addedTables,
      checkpointer,
    };
  }

  const sectionLines = lines.slice(schemaIdx, schemaEndIdx);
  if (checkpointer === "redis") {
    const redisHeadingIdx = sectionLines.findIndex((l) => {
      const t = l.trim();
      return (
        (/^#{1,4}\s+/.test(t) || /^(?:[-*]\s+)?\*\*[^*]+?\*\*:?\s*$/.test(t)) &&
        /\bredis\b/i.test(t)
      );
    });
    if (redisHeadingIdx >= 0) {
      sectionLines.splice(redisHeadingIdx + 1, 0, ...missingLines);
    } else {
      sectionLines.push("", "### Redis — LangGraph Checkpointer", ...missingLines);
    }
  } else {
    const lgSubIdx = sectionLines.findIndex((l) => {
      const t = l.trim();
      return (
        (/^#{1,4}\s+/.test(t) || /^(?:[-*]\s+)?\*\*[^*]+?\*\*:?\s*$/.test(t)) &&
        /langgraph|checkpointer/i.test(t)
      );
    });
    if (lgSubIdx >= 0) {
      sectionLines.splice(lgSubIdx + 1, 0, ...missingLines);
    } else {
      const redisHeadingIdx = sectionLines.findIndex((l) => {
        const t = l.trim();
        return (
          (/^#{1,4}\s+/.test(t) || /^(?:[-*]\s+)?\*\*[^*]+?\*\*:?\s*$/.test(t)) &&
          /\bredis\b/i.test(t)
        );
      });
      const lgBlock = [
        "### PostgreSQL — LangGraph Checkpointer Tables",
        ...missingLines,
      ];
      if (redisHeadingIdx >= 0) {
        sectionLines.splice(redisHeadingIdx, 0, ...lgBlock, "");
      } else {
        sectionLines.push("", ...lgBlock);
      }
    }
  }

  const updatedLines = [
    ...lines.slice(0, schemaIdx),
    ...sectionLines,
    ...lines.slice(schemaEndIdx),
  ];

  return {
    markdown: updatedLines.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
    addedTables,
    checkpointer,
  };
}



