import type {
  BackendNode,
  BackendNodeData,
  CanvasLangGraphNodeData,
  CustomAgentRefNodeDefinition,
  CustomLLMNodeDefinition,
  CustomLLMRefNodeDefinition,
  CustomMemoryRefNodeDefinition,
  CustomMiddlewareRefNodeDefinition,
  CustomNodeRefNodeDefinition,
  CustomStateReducerRefNodeDefinition,
  CustomToolRefNodeDefinition,
  CustomTransformerNodeDefinition,
  CustomTransformerRefNodeDefinition,
  CustomTypesNodeDefinition,
  CustomTypesRefNodeDefinition,
  LangGraphAgentDefinition,
  LangGraphAgentRecord,
  LangGraphBundleRecord,
  LangGraphEdgeConfig,
  LangGraphEdgeRecord,
  LangGraphGraphRecord,
  LangGraphMemoryDefinition,
  LangGraphMiddlewareDefinition,
  LangGraphResourceRecord,
  LangGraphSlimSummary,
  LangGraphStepConfig,
  LangGraphStepRecord,
  LangGraphToolDefinition,
  LangGraphToolRecord,
} from "../types";

export interface SplitLangGraphResult {
  slimData: BackendNodeData;
  bundle: LangGraphBundleRecord;
}

export type SplitLangGraphInput = Omit<BackendNodeData, "version"> & {
  version?: number | string;
};

function readLangGraphVersion(data: SplitLangGraphInput): number | undefined {
  if ("version" in data && typeof data.version === "number") {
    return data.version;
  }
  return undefined;
}

/**
 * Extracts normalized LangGraph Studio entities from a `langgraph` node's data
 * and returns a slim parent `BackendNodeData` suitable for `canvas_architecture_nodes`.
 */
export function splitLangGraphNodeData(
  nodeId: string,
  data: SplitLangGraphInput,
  updatedAt = Date.now(),
): SplitLangGraphResult {
  const version = readLangGraphVersion(data);

  const graph: LangGraphGraphRecord = {
    nodeId,
    ...(version !== undefined ? { version } : {}),
    ...(data.recursionLimit !== undefined
      ? { recursionLimit: data.recursionLimit }
      : {}),
    ...(data.stepTimeoutMs !== undefined
      ? { stepTimeoutMs: data.stepTimeoutMs }
      : {}),
    ...(data.trackTokenUsage !== undefined
      ? { trackTokenUsage: data.trackTokenUsage }
      : {}),
    ...(data.langGraphTrackTokenUsage !== undefined
      ? { langGraphTrackTokenUsage: data.langGraphTrackTokenUsage }
      : {}),
    inputChannels: data.inputChannels ?? [],
    stateChannels: data.stateChannels ?? [],
    ...(data.customReducers !== undefined
      ? { customReducers: data.customReducers }
      : {}),
    ...(data.outputChannels !== undefined
      ? { outputChannels: data.outputChannels }
      : {}),
    ...(data.outputPorts !== undefined ? { outputPorts: data.outputPorts } : {}),
    ...(data.memoryConfig !== undefined
      ? { memoryConfig: data.memoryConfig }
      : {}),
    ...(data.mcpServerConnections !== undefined
      ? { mcpServerConnections: data.mcpServerConnections }
      : {}),
    ...(data.startNodePosition !== undefined
      ? { startNodePosition: data.startNodePosition }
      : {}),
    ...(data.stateNodePosition !== undefined
      ? { stateNodePosition: data.stateNodePosition }
      : {}),
    ...(data.checkpointerNodePosition !== undefined
      ? { checkpointerNodePosition: data.checkpointerNodePosition }
      : {}),
    ...(data.endNodePosition !== undefined
      ? { endNodePosition: data.endNodePosition }
      : {}),
    ...(data.agentNodePosition !== undefined
      ? { agentNodePosition: data.agentNodePosition }
      : {}),
    ...(data.endNodes !== undefined ? { endNodes: data.endNodes } : {}),
    updatedAt,
  };

  const tools: LangGraphToolRecord[] = (data.toolDefinitions ?? []).map(
    (toolDef: LangGraphToolDefinition, index: number): LangGraphToolRecord => {
      const toolId = toolDef.toolId || toolDef.id || `tool_${index}`;
      return {
        ...toolDef,
        id: toolDef.id || toolId,
        toolId,
        nodeId,
        updatedAt,
      };
    },
  );

  const agents: LangGraphAgentRecord[] = (data.agentDefinitions ?? []).map(
    (
      agentDef: LangGraphAgentDefinition,
      index: number,
    ): LangGraphAgentRecord => {
      const agentId = agentDef.agentId || agentDef.id || `agent_${index}`;
      return {
        ...agentDef,
        id: agentDef.id || agentId,
        agentId,
        nodeId,
        updatedAt,
      };
    },
  );

  const steps: LangGraphStepRecord[] = (data.graphSteps ?? []).map(
    (step: LangGraphStepConfig): LangGraphStepRecord => ({
      ...step,
      nodeId,
      stepId: step.id,
      updatedAt,
    }),
  );

  const edges: LangGraphEdgeRecord[] = (data.graphEdges ?? []).map(
    (edge: LangGraphEdgeConfig): LangGraphEdgeRecord => ({
      ...edge,
      nodeId,
      edgeId: edge.id,
      updatedAt,
    }),
  );

  const resources: LangGraphResourceRecord[] = [];
  const seenResourceIds = new Set<string>();
  const pushResource = (record: LangGraphResourceRecord) => {
    const dedupeKey = `${record.kind}:${record.resourceId}`;
    if (seenResourceIds.has(dedupeKey)) return;
    seenResourceIds.add(dedupeKey);
    resources.push(record);
  };

  for (const llm of data.customLlmNodes ?? []) {
    pushResource({
      nodeId,
      resourceId: llm.id,
      kind: "llm",
      label: llm.label,
      position: llm.position,
      payload: { kind: "llm", llm },
      updatedAt,
    });
  }

  for (const llmRef of data.customLlmRefNodes ?? []) {
    pushResource({
      nodeId,
      resourceId: llmRef.id,
      kind: "llm_ref",
      label: llmRef.label,
      position: llmRef.position,
      payload: { kind: "llm_ref", llmRef },
      updatedAt,
    });
  }

  for (const toolRef of data.customToolRefNodes ?? []) {
    pushResource({
      nodeId,
      resourceId: toolRef.id,
      kind: "tool_ref",
      label: toolRef.label,
      position: toolRef.position,
      payload: { kind: "tool_ref", toolRef },
      updatedAt,
    });
  }

  for (const [idx, mw] of (data.middlewareDefinitions ?? []).entries()) {
    const resourceId = mw.middlewareId || mw.id || `mw_${idx}`;
    pushResource({
      nodeId,
      resourceId,
      kind: "middleware",
      label: mw.name,
      position: mw.position,
      payload: {
        kind: "middleware",
        middleware: { ...mw, id: mw.id || resourceId, middlewareId: resourceId },
      },
      updatedAt,
    });
  }

  for (const mwRef of data.customMiddlewareRefNodes ?? []) {
    pushResource({
      nodeId,
      resourceId: mwRef.id,
      kind: "middleware_ref",
      label: mwRef.label,
      position: mwRef.position,
      payload: { kind: "middleware_ref", middlewareRef: mwRef },
      updatedAt,
    });
  }

  for (const [idx, mem] of (data.memoryDefinitions ?? []).entries()) {
    const resourceId = mem.memoryId || mem.id || `mem_${idx}`;
    pushResource({
      nodeId,
      resourceId,
      kind: "memory",
      label: mem.name,
      position: mem.position,
      payload: {
        kind: "memory",
        memory: { ...mem, id: mem.id || resourceId, memoryId: resourceId },
      },
      updatedAt,
    });
  }

  for (const memRef of data.customMemoryRefNodes ?? []) {
    pushResource({
      nodeId,
      resourceId: memRef.id,
      kind: "memory_ref",
      label: memRef.label,
      position: memRef.position,
      payload: { kind: "memory_ref", memoryRef: memRef },
      updatedAt,
    });
  }

  for (const agentRef of data.customAgentRefNodes ?? []) {
    pushResource({
      nodeId,
      resourceId: agentRef.id,
      kind: "agent_ref",
      label: agentRef.label,
      position: agentRef.position,
      payload: { kind: "agent_ref", agentRef },
      updatedAt,
    });
  }

  for (const nodeRef of data.customNodeRefNodes ?? []) {
    pushResource({
      nodeId,
      resourceId: nodeRef.id,
      kind: "node_ref",
      label: nodeRef.label,
      position: nodeRef.position,
      payload: { kind: "node_ref", nodeRef },
      updatedAt,
    });
  }

  for (const reducerRef of data.customStateReducerRefNodes ?? []) {
    pushResource({
      nodeId,
      resourceId: reducerRef.id,
      kind: "state_reducer_ref",
      label: reducerRef.label,
      position: reducerRef.position,
      payload: { kind: "state_reducer_ref", stateReducerRef: reducerRef },
      updatedAt,
    });
  }

  const transformerList =
    data.transformerDefinitions && data.transformerDefinitions.length > 0
      ? data.transformerDefinitions
      : (data.customTransformerNodes ?? []);
  for (const transformer of transformerList) {
    pushResource({
      nodeId,
      resourceId: transformer.id,
      kind: "transformer",
      label: transformer.label || transformer.functionName,
      position: transformer.position,
      payload: { kind: "transformer", transformer },
      updatedAt,
    });
  }

  for (const transformerRef of data.customTransformerRefNodes ?? []) {
    pushResource({
      nodeId,
      resourceId: transformerRef.id,
      kind: "transformer_ref",
      label: transformerRef.label,
      position: transformerRef.position,
      payload: { kind: "transformer_ref", transformerRef },
      updatedAt,
    });
  }

  const typesList =
    data.typesDefinitions && data.typesDefinitions.length > 0
      ? data.typesDefinitions
      : (data.customTypesNodes ?? []);
  for (const typesNode of typesList) {
    pushResource({
      nodeId,
      resourceId: typesNode.id,
      kind: "types",
      label: typesNode.label,
      position: typesNode.position,
      payload: { kind: "types", typesNode },
      updatedAt,
    });
  }

  for (const typesRef of data.customTypesRefNodes ?? []) {
    pushResource({
      nodeId,
      resourceId: typesRef.id,
      kind: "types_ref",
      label: typesRef.label,
      position: typesRef.position,
      payload: { kind: "types_ref", typesRef },
      updatedAt,
    });
  }

  const {
    nodes: _droppedNodes,
    edges: _droppedEdges,
    inputChannels: _droppedInputChannels,
    stateChannels: _droppedStateChannels,
    customReducers: _droppedCustomReducers,
    graphSteps: _droppedGraphSteps,
    graphEdges: _droppedGraphEdges,
    outputPorts: _droppedOutputPorts,
    outputChannels: _droppedOutputChannels,
    memoryConfig: _droppedMemoryConfig,
    customLlmNodes: _droppedLlm,
    customLlmRefNodes: _droppedLlmRef,
    customToolRefNodes: _droppedToolRef,
    customMiddlewareRefNodes: _droppedMwRef,
    customMemoryRefNodes: _droppedMemRef,
    customAgentRefNodes: _droppedAgentRef,
    customNodeRefNodes: _droppedNodeRef,
    customStateReducerRefNodes: _droppedReducerRef,
    customTransformerNodes: _droppedTr,
    customTransformerRefNodes: _droppedTrRef,
    transformerDefinitions: _droppedTrDefs,
    customTypesNodes: _droppedTy,
    customTypesRefNodes: _droppedTyRef,
    typesDefinitions: _droppedTyDefs,
    toolDefinitions: _droppedTools,
    middlewareDefinitions: _droppedMw,
    agentDefinitions: _droppedAgents,
    memoryDefinitions: _droppedMemories,
    mcpServerConnections: _droppedMcp,
    startNodePosition: _droppedStartPos,
    stateNodePosition: _droppedStatePos,
    checkpointerNodePosition: _droppedCpPos,
    endNodePosition: _droppedEndPos,
    agentNodePosition: _droppedAgentPos,
    endNodes: _droppedEndNodes,
    version: _droppedVersion,
    ...slimRest
  } = data;

  void _droppedVersion;

  void _droppedNodes;
  void _droppedEdges;
  void _droppedInputChannels;
  void _droppedStateChannels;
  void _droppedCustomReducers;
  void _droppedGraphSteps;
  void _droppedGraphEdges;
  void _droppedOutputPorts;
  void _droppedOutputChannels;
  void _droppedMemoryConfig;
  void _droppedLlm;
  void _droppedLlmRef;
  void _droppedToolRef;
  void _droppedMwRef;
  void _droppedMemRef;
  void _droppedAgentRef;
  void _droppedNodeRef;
  void _droppedReducerRef;
  void _droppedTr;
  void _droppedTrRef;
  void _droppedTrDefs;
  void _droppedTy;
  void _droppedTyRef;
  void _droppedTyDefs;
  void _droppedTools;
  void _droppedMw;
  void _droppedAgents;
  void _droppedMemories;
  void _droppedMcp;
  void _droppedStartPos;
  void _droppedStatePos;
  void _droppedCpPos;
  void _droppedEndPos;
  void _droppedAgentPos;
  void _droppedEndNodes;

  const slimData: BackendNodeData = {
    ...slimRest,
    studioNormalized: true,
  };

  return {
    slimData,
    bundle: {
      nodeId,
      graph,
      tools,
      agents,
      resources,
      steps,
      edges,
    },
  };
}

/**
 * Reconstructs full `CanvasLangGraphNodeData` onto a `BackendNodeData` object
 * from a normalized `LangGraphBundleRecord`, preserving legacy fallback fields
 * when the normalized bundle does not yet exist.
 */
export function mergeLangGraphBundleIntoData(
  baseData: BackendNodeData,
  bundle: LangGraphBundleRecord,
): BackendNodeData {
  const customLlmNodes: CustomLLMNodeDefinition[] = [];
  const customLlmRefNodes: CustomLLMRefNodeDefinition[] = [];
  const customToolRefNodes: CustomToolRefNodeDefinition[] = [];
  const middlewareDefinitions: LangGraphMiddlewareDefinition[] = [];
  const customMiddlewareRefNodes: CustomMiddlewareRefNodeDefinition[] = [];
  const memoryDefinitions: LangGraphMemoryDefinition[] = [];
  const customMemoryRefNodes: CustomMemoryRefNodeDefinition[] = [];
  const customAgentRefNodes: CustomAgentRefNodeDefinition[] = [];
  const customNodeRefNodes: CustomNodeRefNodeDefinition[] = [];
  const customStateReducerRefNodes: CustomStateReducerRefNodeDefinition[] = [];
  const customTransformerNodes: CustomTransformerNodeDefinition[] = [];
  const customTransformerRefNodes: CustomTransformerRefNodeDefinition[] = [];
  const customTypesNodes: CustomTypesNodeDefinition[] = [];
  const customTypesRefNodes: CustomTypesRefNodeDefinition[] = [];

  for (const res of bundle.resources) {
    switch (res.payload.kind) {
      case "llm":
        customLlmNodes.push({
          ...res.payload.llm,
          id: res.resourceId,
          position: res.position ?? res.payload.llm.position,
        });
        break;
      case "llm_ref":
        customLlmRefNodes.push({
          ...res.payload.llmRef,
          id: res.resourceId,
          position: res.position ?? res.payload.llmRef.position,
        });
        break;
      case "tool_ref":
        customToolRefNodes.push({
          ...res.payload.toolRef,
          id: res.resourceId,
          position: res.position ?? res.payload.toolRef.position,
        });
        break;
      case "middleware":
        middlewareDefinitions.push({
          ...res.payload.middleware,
          id: res.resourceId,
          middlewareId: res.resourceId,
          position: res.position ?? res.payload.middleware.position,
        });
        break;
      case "middleware_ref":
        customMiddlewareRefNodes.push({
          ...res.payload.middlewareRef,
          id: res.resourceId,
          position: res.position ?? res.payload.middlewareRef.position,
        });
        break;
      case "memory":
        memoryDefinitions.push({
          ...res.payload.memory,
          id: res.resourceId,
          memoryId: res.resourceId,
          position: res.position ?? res.payload.memory.position,
        });
        break;
      case "memory_ref":
        customMemoryRefNodes.push({
          ...res.payload.memoryRef,
          id: res.resourceId,
          position: res.position ?? res.payload.memoryRef.position,
        });
        break;
      case "agent_ref":
        customAgentRefNodes.push({
          ...res.payload.agentRef,
          id: res.resourceId,
          position: res.position ?? res.payload.agentRef.position,
        });
        break;
      case "node_ref":
        customNodeRefNodes.push({
          ...res.payload.nodeRef,
          id: res.resourceId,
          position: res.position ?? res.payload.nodeRef.position,
        });
        break;
      case "state_reducer_ref":
        customStateReducerRefNodes.push({
          ...res.payload.stateReducerRef,
          id: res.resourceId,
          position: res.position ?? res.payload.stateReducerRef.position,
        });
        break;
      case "transformer":
        customTransformerNodes.push({
          ...res.payload.transformer,
          id: res.resourceId,
          position: res.position ?? res.payload.transformer.position,
        });
        break;
      case "transformer_ref":
        customTransformerRefNodes.push({
          ...res.payload.transformerRef,
          id: res.resourceId,
          position: res.position ?? res.payload.transformerRef.position,
        });
        break;
      case "types":
        customTypesNodes.push({
          ...res.payload.typesNode,
          id: res.resourceId,
          position: res.position ?? res.payload.typesNode.position,
        });
        break;
      case "types_ref":
        customTypesRefNodes.push({
          ...res.payload.typesRef,
          id: res.resourceId,
          position: res.position ?? res.payload.typesRef.position,
        });
        break;
    }
  }

  const graph = bundle.graph;
  const toolDefinitions: LangGraphToolDefinition[] = bundle.tools.map((t) => {
    const { nodeId: _nid, updatedAt: _u, ...rest } = t;
    void _nid;
    void _u;
    return rest;
  });
  const agentDefinitions: LangGraphAgentDefinition[] = bundle.agents.map(
    (a) => {
      const { nodeId: _nid, updatedAt: _u, ...rest } = a;
      void _nid;
      void _u;
      return rest;
    },
  );
  const graphSteps: LangGraphStepConfig[] = bundle.steps.map((s) => {
    const { nodeId: _nid, stepId: _sid, updatedAt: _u, ...rest } = s;
    void _nid;
    void _sid;
    void _u;
    return rest;
  });
  const graphEdges: LangGraphEdgeConfig[] = bundle.edges.map((e) => {
    const { nodeId: _nid, edgeId: _eid, updatedAt: _u, ...rest } = e;
    void _nid;
    void _eid;
    void _u;
    return rest;
  });

  const hasNormalizedBundle =
    graph !== undefined ||
    bundle.tools.length > 0 ||
    bundle.agents.length > 0 ||
    bundle.resources.length > 0 ||
    bundle.steps.length > 0 ||
    bundle.edges.length > 0;

  const mergedFields: Partial<CanvasLangGraphNodeData> = {
    ...(hasNormalizedBundle ? { studioNormalized: true } : {}),
    ...(graph?.recursionLimit !== undefined
      ? { recursionLimit: graph.recursionLimit }
      : {}),
    ...(graph?.stepTimeoutMs !== undefined
      ? { stepTimeoutMs: graph.stepTimeoutMs }
      : {}),
    ...(graph?.trackTokenUsage !== undefined
      ? { trackTokenUsage: graph.trackTokenUsage }
      : {}),
    ...(graph?.langGraphTrackTokenUsage !== undefined
      ? { langGraphTrackTokenUsage: graph.langGraphTrackTokenUsage }
      : {}),
    ...(graph ? { inputChannels: graph.inputChannels } : {}),
    ...(graph ? { stateChannels: graph.stateChannels } : {}),
    ...(graph?.customReducers !== undefined
      ? { customReducers: graph.customReducers }
      : {}),
    ...(graph?.outputChannels !== undefined
      ? { outputChannels: graph.outputChannels }
      : {}),
    ...(graph?.outputPorts !== undefined
      ? { outputPorts: graph.outputPorts }
      : {}),
    ...(graph?.memoryConfig !== undefined
      ? { memoryConfig: graph.memoryConfig }
      : {}),
    ...(graph?.mcpServerConnections !== undefined
      ? { mcpServerConnections: graph.mcpServerConnections }
      : {}),
    ...(graph?.startNodePosition !== undefined
      ? { startNodePosition: graph.startNodePosition }
      : {}),
    ...(graph?.stateNodePosition !== undefined
      ? { stateNodePosition: graph.stateNodePosition }
      : {}),
    ...(graph?.checkpointerNodePosition !== undefined
      ? { checkpointerNodePosition: graph.checkpointerNodePosition }
      : {}),
    ...(graph?.endNodePosition !== undefined
      ? { endNodePosition: graph.endNodePosition }
      : {}),
    ...(graph?.agentNodePosition !== undefined
      ? { agentNodePosition: graph.agentNodePosition }
      : {}),
    ...(graph?.endNodes !== undefined ? { endNodes: graph.endNodes } : {}),
    ...(graph !== undefined || bundle.steps.length > 0 ? { graphSteps } : {}),
    ...(graph !== undefined || bundle.edges.length > 0 ? { graphEdges } : {}),
    ...(graph !== undefined || toolDefinitions.length > 0
      ? { toolDefinitions }
      : {}),
    ...(graph !== undefined || agentDefinitions.length > 0
      ? { agentDefinitions }
      : {}),
    ...(graph !== undefined || middlewareDefinitions.length > 0
      ? { middlewareDefinitions }
      : {}),
    ...(graph !== undefined || memoryDefinitions.length > 0
      ? { memoryDefinitions }
      : {}),
    ...(graph !== undefined || customLlmNodes.length > 0
      ? { customLlmNodes }
      : {}),
    ...(graph !== undefined || customLlmRefNodes.length > 0
      ? { customLlmRefNodes }
      : {}),
    ...(graph !== undefined || customToolRefNodes.length > 0
      ? { customToolRefNodes }
      : {}),
    ...(graph !== undefined || customMiddlewareRefNodes.length > 0
      ? { customMiddlewareRefNodes }
      : {}),
    ...(graph !== undefined || customMemoryRefNodes.length > 0
      ? { customMemoryRefNodes }
      : {}),
    ...(graph !== undefined || customAgentRefNodes.length > 0
      ? { customAgentRefNodes }
      : {}),
    ...(graph !== undefined || customNodeRefNodes.length > 0
      ? { customNodeRefNodes }
      : {}),
    ...(graph !== undefined || customStateReducerRefNodes.length > 0
      ? { customStateReducerRefNodes }
      : {}),
    ...(graph !== undefined || customTransformerNodes.length > 0
      ? {
          customTransformerNodes,
          transformerDefinitions: customTransformerNodes,
        }
      : {}),
    ...(graph !== undefined || customTransformerRefNodes.length > 0
      ? { customTransformerRefNodes }
      : {}),
    ...(graph !== undefined || customTypesNodes.length > 0
      ? { customTypesNodes, typesDefinitions: customTypesNodes }
      : {}),
    ...(graph !== undefined || customTypesRefNodes.length > 0
      ? { customTypesRefNodes }
      : {}),
  };

  return {
    ...baseData,
    ...mergedFields,
  };
}

/**
 * Overlays full `LangGraphBundleRecord` entries onto in-memory `BackendNode[]`
 * projections for compiler, export, and simulation hydration.
 */
export function mergeLangGraphBundlesIntoNodes(
  nodes: BackendNode[],
  bundlesByNodeId: Record<string, LangGraphBundleRecord>,
): BackendNode[] {
  return nodes.map((node) => {
    if (node.type !== "langgraph") return node;
    const bundle = bundlesByNodeId[node.id];
    if (!bundle) return node;
    return {
      ...node,
      data: mergeLangGraphBundleIntoData(node.data, bundle),
    };
  });
}

/**
 * Projects slim ArchitectureView summary metadata onto a `langgraph` node without
 * fetching or attaching full tool pipelines, test cases, or studio resources.
 */
export function mergeLangGraphSummaryIntoData(
  baseData: BackendNodeData,
  summary: LangGraphSlimSummary,
): BackendNodeData {
  const slimSteps: LangGraphStepConfig[] = summary.summarySteps.map((s) => ({
    id: s.id,
    name: s.name,
    type: s.type,
    ...(s.hasUpdates
      ? { stateUpdates: [{ channelKey: "messages", mode: "set" }] }
      : {}),
  }));

  const slimAgents: LangGraphAgentDefinition[] = summary.summaryAgents.map(
    (a) => ({
      id: a.id,
      agentId: a.id,
      name: a.name,
      ...(a.hasUpdates
        ? { stateUpdates: [{ channelKey: "messages", mode: "set" }] }
        : {}),
      ...(a.responseFormat ? { responseFormat: a.responseFormat } : {}),
    }),
  );

  return {
    ...baseData,
    ...(summary.inputChannels !== undefined
      ? { inputChannels: summary.inputChannels }
      : {}),
    ...(summary.stateChannels !== undefined
      ? { stateChannels: summary.stateChannels }
      : {}),
    ...(summary.outputChannels !== undefined
      ? { outputChannels: summary.outputChannels }
      : {}),
    ...(summary.memoryConfig !== undefined
      ? { memoryConfig: summary.memoryConfig }
      : {}),
    ...(slimSteps.length > 0 ? { graphSteps: slimSteps } : {}),
    ...(slimAgents.length > 0 ? { agentDefinitions: slimAgents } : {}),
  };
}

export function mergeLangGraphSummariesIntoNodes(
  nodes: BackendNode[],
  summariesByNodeId: Record<string, LangGraphSlimSummary>,
): BackendNode[] {
  return nodes.map((node) => {
    if (node.type !== "langgraph") return node;
    const summary = summariesByNodeId[node.id];
    if (!summary) return node;
    return {
      ...node,
      data: mergeLangGraphSummaryIntoData(node.data, summary),
    };
  });
}

export function hasLegacyEmbeddedLangGraphData(
  data: SplitLangGraphInput,
): boolean {
  return Boolean(
    (data.toolDefinitions && data.toolDefinitions.length > 0) ||
      (data.agentDefinitions && data.agentDefinitions.length > 0) ||
      (data.graphSteps && data.graphSteps.length > 0) ||
      (data.graphEdges && data.graphEdges.length > 0) ||
      (data.middlewareDefinitions && data.middlewareDefinitions.length > 0) ||
      (data.memoryDefinitions && data.memoryDefinitions.length > 0) ||
      (data.customLlmNodes && data.customLlmNodes.length > 0) ||
      (data.customLlmRefNodes && data.customLlmRefNodes.length > 0) ||
      (data.customToolRefNodes && data.customToolRefNodes.length > 0) ||
      (data.customMiddlewareRefNodes &&
        data.customMiddlewareRefNodes.length > 0) ||
      (data.customMemoryRefNodes && data.customMemoryRefNodes.length > 0) ||
      (data.customAgentRefNodes && data.customAgentRefNodes.length > 0) ||
      (data.customNodeRefNodes && data.customNodeRefNodes.length > 0) ||
      (data.customStateReducerRefNodes &&
        data.customStateReducerRefNodes.length > 0) ||
      (data.customTransformerNodes &&
        data.customTransformerNodes.length > 0) ||
      (data.customTransformerRefNodes &&
        data.customTransformerRefNodes.length > 0) ||
      (data.transformerDefinitions &&
        data.transformerDefinitions.length > 0) ||
      (data.customTypesNodes && data.customTypesNodes.length > 0) ||
      (data.customTypesRefNodes && data.customTypesRefNodes.length > 0) ||
      (data.typesDefinitions && data.typesDefinitions.length > 0) ||
      (data.inputChannels && data.inputChannels.length > 0) ||
      (data.stateChannels && data.stateChannels.length > 0) ||
      (data.customReducers && data.customReducers.length > 0) ||
      (data.outputChannels && data.outputChannels.length > 0) ||
      data.memoryConfig !== undefined,
  );
}
