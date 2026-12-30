import { useState, useEffect, useMemo } from "react";
import { useReactFlow, NodeProps, type Edge } from "@xyflow/react";
import type {
  CanvasNode,
  StepNode,
  LangGraphCanvasNode,
  LangGraphCanvasNodeUnion,
  LangGraphAgentStreamConfig,
  LangGraphAgentResponseFormatConfig,
  UseLangGraphCanvasNodeReturn,
  LangGraphLLMNode,
  LangGraphLLMRefNode,
  LangGraphStateReducerRefNode,
  MiddlewareNode,
  LangGraphMiddlewareRefNode,
} from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_NODE,
  LANGGRAPH_CANVAS_NODE_AGENT,
  LANGGRAPH_CANVAS_NODE_STEP,
  LANGGRAPH_CANVAS_NODE_LLM,
  LANGGRAPH_CANVAS_NODE_LLM_REF,
  LANGGRAPH_CANVAS_NODE_TOOL,
  LANGGRAPH_CANVAS_NODE_TOOL_REF,
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
  LANGGRAPH_CANVAS_NODE_STATE_REDUCER_REF,
  HANDLE_LLM_IN,
  HANDLE_LLM_OUT,
  HANDLE_TOOL_IN,
  HANDLE_MIDDLEWARE_IN,
  HANDLE_MIDDLEWARE_OUT,
  HANDLE_STATE_IN,
  HANDLE_STATE_OUT,
  getToolRefIds,
  getMiddlewareRefIds,
  DEFAULT_STREAM_ENVELOPE,
  DEFAULT_STREAM_TRANSFORMER_MODE,
  DEFAULT_SELECTED_STREAM_EVENTS,
  DEFAULT_LLM_PROVIDER,
  DEFAULT_LLM_MODEL,
  DEFAULT_LLM_TEMPERATURE,
  DEFAULT_LLM_BASE_URL,
  DEFAULT_MIDDLEWARE_TYPE,
  LLM_PROVIDER_PRESETS,
  LLM_PROVIDERS,
} from "../../constants";

import {
  computeMiddlewareRefLabel,
  removeMiddlewareIdFromMiddlewareRefNodes,
} from "../../hooks/utils/middlewareRefHelpers";

function isStateReducerRefNode(
  node: LangGraphCanvasNodeUnion | undefined,
): node is LangGraphStateReducerRefNode {
  return node?.type === LANGGRAPH_CANVAS_NODE_STATE_REDUCER_REF;
}

export function useLangGraphCanvasNode({
  id,
  data,
}: NodeProps<CanvasNode | StepNode>): UseLangGraphCanvasNodeReturn {
  const { setNodes, getNodes, getEdges, setEdges } = useReactFlow<LangGraphCanvasNodeUnion>();
  const readStr = (obj: object, key: string): string => {
    const val = Reflect.get(obj, key);
    return typeof val === "string" ? val : "";
  };
  const readBool = (obj: object, key: string): boolean | undefined => {
    const val = Reflect.get(obj, key);
    return typeof val === "boolean" ? val : undefined;
  };
  const initialName = readStr(data, "name") || data.label || "Node";
  const initialExpanded = readBool(data, "isExpanded") ?? false;
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameValue, setNameValue] = useState(initialName);
  const [isExpanded, setIsExpanded] = useState(initialExpanded);

  useEffect(() => {
    setNameValue(readStr(data, "name") || data.label || "Node");
  }, [data]);

  useEffect(() => {
    const exp = readBool(data, "isExpanded");
    if (exp !== undefined) {
      setIsExpanded(exp);
    }
  }, [data]);

  const updateAgentData = (changes: Partial<CanvasNode["data"]>) => {
    setNodes((nds) =>
      nds.map((n) => {
        if (n.id !== id) return n;
        if (
          n.type === LANGGRAPH_CANVAS_NODE_NODE ||
          n.type === LANGGRAPH_CANVAS_NODE_AGENT
        ) {
          return { ...n, data: { ...n.data, ...changes } };
        }
        if (n.type === LANGGRAPH_CANVAS_NODE_STEP) {
          return {
            ...n,
            data: {
              ...n.data,
              ...(changes.label !== undefined ? { label: changes.label } : {}),
              ...(changes.name !== undefined ? { label: changes.name } : {}),
              ...(changes.llmConfig !== undefined ? { llmConfig: changes.llmConfig } : {}),
              ...(changes.modelConfig !== undefined ? { modelConfig: changes.modelConfig } : {}),
              ...(changes.stateUpdates !== undefined ? { stateUpdates: changes.stateUpdates } : {}),
            },
          };
        }
        return n;
      }),
    );
  };

  const toggleExpand = () => {
    const next = !isExpanded;
    setIsExpanded(next);
    updateAgentData({ isExpanded: next });
  };

  const handleDelete = () => {
    const onDelAgent = Reflect.get(data, "onDeleteAgent");
    const onDelStep = Reflect.get(data, "onDeleteStep");
    if (typeof onDelAgent === "function") {
      onDelAgent();
    } else if (typeof onDelStep === "function") {
      onDelStep();
    } else {
      setNodes((nds) => nds.filter((n) => n.id !== id));
      setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
    }
  };

  const edges = getEdges();

  const boundLLMs = edges.filter(
    (e) => e.target === id && e.targetHandle === HANDLE_LLM_IN,
  );
  const boundTools = edges.filter(
    (e) => e.target === id && e.targetHandle === HANDLE_TOOL_IN,
  );
  const boundMiddlewares = edges.filter(
    (e) => e.target === id && e.targetHandle === HANDLE_MIDDLEWARE_IN,
  );
  const boundStateReducers = edges.filter(
    (e) =>
      e.target === id &&
      (e.targetHandle === HANDLE_STATE_IN || e.sourceHandle === HANDLE_STATE_OUT),
  );

  const isLlmEnabled =
    data.llmConfig?.enabled !== undefined
      ? Boolean(data.llmConfig.enabled)
      : boundLLMs.length > 0
        ? true
        : false;

  const llmConfig = {
    enabled: isLlmEnabled,
    provider:
      data.llmConfig?.provider ||
      data.modelConfig?.provider ||
      DEFAULT_LLM_PROVIDER,
    model:
      data.llmConfig?.model || data.modelConfig?.model || DEFAULT_LLM_MODEL,
    temperature:
      data.llmConfig?.temperature ??
      data.modelConfig?.temperature ??
      DEFAULT_LLM_TEMPERATURE,
  };

  const mwConfig =
    "middlewareConfig" in data
      ? (data.middlewareConfig as { enabled?: boolean } | undefined)
      : undefined;
  const isMiddlewareEnabled =
    mwConfig?.enabled !== undefined
      ? Boolean(mwConfig.enabled)
      : boundMiddlewares.length > 0;

  const middlewareConfig = {
    enabled: isMiddlewareEnabled,
  };

  const rawStreamConfig = Reflect.get(data, "streamConfig") as
    | LangGraphAgentStreamConfig
    | undefined;
  const streamConfig: LangGraphAgentStreamConfig =
    rawStreamConfig || {
    enabled: false,
    version: "v3",
    selectedEvents: DEFAULT_SELECTED_STREAM_EVENTS,
    envelope: DEFAULT_STREAM_ENVELOPE,
    transformer: {
      mode: DEFAULT_STREAM_TRANSFORMER_MODE,
    },
  };

  const rawResponseFormat = Reflect.get(data, "responseFormat") as
    | LangGraphAgentResponseFormatConfig
    | undefined;
  const responseFormat: LangGraphAgentResponseFormatConfig =
    rawResponseFormat || {
      enabled: false,
      strategy: "auto",
      schemaType: "json_schema",
      schemaJson: "",
      handleErrorMode: "default",
    };

  const allNodes = getNodes();
  const boundToolCount = useMemo(() => {
    const seenIds = new Set<string>();
    for (const edge of boundTools) {
      const srcNode = allNodes.find((n) => n.id === edge.source);
      if (!srcNode) continue;
      if (srcNode.type === LANGGRAPH_CANVAS_NODE_TOOL_REF) {
        for (const tid of getToolRefIds(srcNode.data)) {
          seenIds.add(tid);
        }
      } else if (srcNode.type === LANGGRAPH_CANVAS_NODE_TOOL) {
        seenIds.add(srcNode.id);
      }
    }
    return seenIds.size;
  }, [boundTools, allNodes]);
  const boundMiddlewareCount = useMemo(() => {
    const seenIds = new Set<string>();
    for (const edge of boundMiddlewares) {
      const srcNode = allNodes.find((n) => n.id === edge.source);
      if (!srcNode) continue;
      if (srcNode.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF) {
        for (const mid of getMiddlewareRefIds(srcNode.data)) {
          seenIds.add(mid);
        }
      } else if (srcNode.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE) {
        seenIds.add(srcNode.id);
      }
    }
    return seenIds.size;
  }, [boundMiddlewares, allNodes]);
  const connectedStateUpdates = boundStateReducers.map((edge) => {
    const srcNode = allNodes.find((n) => n.id === edge.source);
    if (isStateReducerRefNode(srcNode)) {
      return {
        channelKey: srcNode.data.targetChannelKey || "messages",
        mode: srcNode.data.mode || "append",
        value: srcNode.data.customValue,
      };
    }
    return {
      channelKey: "messages",
      mode: "append",
      value: undefined,
    };
  });

  const stateUpdates =
    connectedStateUpdates.length > 0
      ? connectedStateUpdates
      : data.stateUpdates || [];
  const availableFields = (data.availableStateChannels || []).map((c) => c.key);

  const handleToggleLLMConfig = (enabled: boolean) => {
    if (!enabled) {
      const currentEdges = getEdges();
      const boundLlmEdge = currentEdges.find(
        (e) => e.target === id && e.targetHandle === HANDLE_LLM_IN,
      );
      const boundLlmSourceId = boundLlmEdge?.source;

      // Disconnect any existing LLM edge targeting this node
      setEdges((eds) =>
        eds.filter(
          (e) => !(e.target === id && e.targetHandle === HANDLE_LLM_IN),
        ),
      );

      // If the bound node was an LLM Ref node, remove it from the canvas
      if (boundLlmSourceId && boundLlmSourceId.startsWith("llm_ref")) {
        setNodes((nds) => nds.filter((n) => n.id !== boundLlmSourceId));
      }

      updateAgentData({
        llmConfig: {
          ...llmConfig,
          enabled: false,
        },
        modelConfig: undefined,
      });
      return;
    }

    // When enabling, check if there's an existing bound edge
    const currentEdges = getEdges();
    const hasBound = currentEdges.some(
      (e) => e.target === id && e.targetHandle === HANDLE_LLM_IN,
    );

    if (hasBound) {
      updateAgentData({
        llmConfig: {
          ...llmConfig,
          enabled: true,
        },
        modelConfig: data.modelConfig || {
          provider: llmConfig.provider || DEFAULT_LLM_PROVIDER,
          model: llmConfig.model || DEFAULT_LLM_MODEL,
          temperature: llmConfig.temperature ?? DEFAULT_LLM_TEMPERATURE,
        },
      });
      return;
    }

    // Check if there is an available master LLM node on canvas
    const allNodes = getNodes();
    let masterLLM = allNodes.find(
      (n): n is LangGraphLLMNode => n.type === LANGGRAPH_CANVAS_NODE_LLM,
    );

    const agentNode = allNodes.find((n) => n.id === id);
    const agentX = agentNode?.position?.x ?? 400;
    const agentY = agentNode?.position?.y ?? 200;
    const newNodesToAdd: LangGraphCanvasNodeUnion[] = [];

    let masterId: string;
    let masterLabel: string;
    let resolvedProvider: string = DEFAULT_LLM_PROVIDER;
    let resolvedModel: string = DEFAULT_LLM_MODEL;
    let resolvedTemp: number = DEFAULT_LLM_TEMPERATURE;

    if (!masterLLM) {
      masterId = `llm_${Date.now().toString(36).slice(-4)}`;
      masterLabel = "LLM";
      const defaultPreset =
        LLM_PROVIDER_PRESETS[DEFAULT_LLM_PROVIDER] ??
        LLM_PROVIDER_PRESETS[LLM_PROVIDERS.CUSTOM];
      masterLLM = {
        id: masterId,
        type: LANGGRAPH_CANVAS_NODE_LLM,
        position: {
          x: agentX - 340,
          y: Math.max(40, agentY - 220),
        },
        data: {
          label: "LLM",
          llmId: masterId,
          provider: DEFAULT_LLM_PROVIDER,
          baseUrl: defaultPreset?.defaultUrl ?? DEFAULT_LLM_BASE_URL,
          model: defaultPreset?.defaultModel ?? DEFAULT_LLM_MODEL,
          apiKeyHeader: "",
          temperature: DEFAULT_LLM_TEMPERATURE,
          onDeleteLLM: () => {
            setNodes((nodes) => nodes.filter((node) => node.id !== masterId));
            setEdges((edges) =>
              edges.filter(
                (edge) => edge.source !== masterId && edge.target !== masterId,
              ),
            );
          },
        },
      };
      newNodesToAdd.push(masterLLM);
    } else {
      masterId = masterLLM.id;
      masterLabel = masterLLM.data.label || masterLLM.data.model || "LLM";
      resolvedProvider = masterLLM.data.provider || DEFAULT_LLM_PROVIDER;
      resolvedModel = masterLLM.data.model || DEFAULT_LLM_MODEL;
      resolvedTemp = masterLLM.data.temperature ?? DEFAULT_LLM_TEMPERATURE;
    }

    // Create the LLM Ref node pointing to master LLM
    const refId = `llm_ref_${Date.now().toString(36).slice(-4)}_${Math.random().toString(36).slice(2, 6)}`;
    const newLLMRefNode: LangGraphLLMRefNode = {
      id: refId,
      type: LANGGRAPH_CANVAS_NODE_LLM_REF,
      position: {
        x: agentX - 320,
        y: agentY,
      },
      data: {
        label: `${masterLabel} (Ref)`,
        refId,
        llmRef: masterId,
        onDeleteLLMRef: () => {
          setNodes((all) => all.filter((n) => n.id !== refId));
          setEdges((eds) =>
            eds.filter((e) => e.source !== refId && e.target !== refId),
          );
        },
      },
    };
    newNodesToAdd.push(newLLMRefNode);

    // Add nodes to canvas
    setNodes((nds) => [...nds, ...newNodesToAdd]);

    // Connect the LLM Ref node to this agent node with an edge
    const newEdge: Edge = {
      id: `xy-edge__${refId}${HANDLE_LLM_OUT}-${id}${HANDLE_LLM_IN}`,
      source: refId,
      sourceHandle: HANDLE_LLM_OUT,
      target: id,
      targetHandle: HANDLE_LLM_IN,
      animated: true,
      style: { stroke: "#38bdf8", strokeWidth: 2, strokeDasharray: "5 5" },
    };
    setEdges((eds) => [
      ...eds.filter(
        (e) => !(e.target === id && e.targetHandle === HANDLE_LLM_IN),
      ),
      newEdge,
    ]);

    updateAgentData({
      llmConfig: {
        ...llmConfig,
        enabled: true,
        provider: resolvedProvider,
        model: resolvedModel,
        temperature: resolvedTemp,
      },
      modelConfig: {
        provider: resolvedProvider,
        model: resolvedModel,
        temperature: resolvedTemp,
      },
    });
  };

  const updateStreamConfig = (changes: Partial<LangGraphAgentStreamConfig>) => {
    const updated: LangGraphAgentStreamConfig = {
      version: "v3",
      selectedEvents: DEFAULT_SELECTED_STREAM_EVENTS,
      envelope: DEFAULT_STREAM_ENVELOPE,
      transformer: {
        mode: DEFAULT_STREAM_TRANSFORMER_MODE,
      },
      ...streamConfig,
      ...changes,
    };
    updateAgentData({ streamConfig: updated });
  };

  const updateResponseFormat = (
    changes: Partial<LangGraphAgentResponseFormatConfig>,
  ) => {
    const base: LangGraphAgentResponseFormatConfig = {
      enabled: false,
      strategy: "auto",
      schemaType: "json_schema",
      schemaJson: "",
      handleErrorMode: "default",
      ...responseFormat,
    };
    const updated: LangGraphAgentResponseFormatConfig = {
      ...base,
      ...changes,
    };
    updateAgentData({ responseFormat: updated });
  };

  const handleToggleStreaming = (enabled: boolean) => {
    updateStreamConfig({ enabled });
  };

  const handleToggleResponseFormat = (enabled: boolean) => {
    updateResponseFormat({ enabled });
  };

  const handleToggleEvent = (eventId: string) => {
    const currentEvents =
      streamConfig.selectedEvents || DEFAULT_SELECTED_STREAM_EVENTS;
    const isSelected = currentEvents.includes(eventId);
    const updated = isSelected
      ? currentEvents.filter((ev) => ev !== eventId)
      : [...currentEvents, eventId];
    updateStreamConfig({ selectedEvents: updated });
  };

  const handleToggleMiddlewareConfig = (enabled: boolean) => {
    if (!enabled) {
      const currentEdges = getEdges();
      const boundMwEdges = currentEdges.filter(
        (e) => e.target === id && e.targetHandle === HANDLE_MIDDLEWARE_IN,
      );
      const boundMwSourceIds = boundMwEdges.map((e) => e.source);

      // Disconnect middleware edges targeting this node
      setEdges((eds) =>
        eds.filter(
          (e) => !(e.target === id && e.targetHandle === HANDLE_MIDDLEWARE_IN),
        ),
      );

      // Clean up attached middleware ref nodes if not used elsewhere
      if (boundMwSourceIds.length > 0) {
        setNodes((nds) =>
          nds.filter((n) => {
            if (!boundMwSourceIds.includes(n.id) || !n.id.startsWith("mw_ref")) {
              return true;
            }
            const remainingEdges = currentEdges.filter(
              (e) =>
                !(e.target === id && e.targetHandle === HANDLE_MIDDLEWARE_IN),
            );
            return remainingEdges.some((e) => e.source === n.id);
          }),
        );
      }

      updateAgentData({
        middlewareConfig: { enabled: false },
      });
      return;
    }

    // When enabling:
    const currentEdges = getEdges();
    const hasBound = currentEdges.some(
      (e) => e.target === id && e.targetHandle === HANDLE_MIDDLEWARE_IN,
    );

    if (hasBound) {
      updateAgentData({
        middlewareConfig: { enabled: true },
      });
      return;
    }

    // If no bound middleware on this node, check if master middleware exists on canvas
    const allNodes = getNodes();
    let masterMw = allNodes.find(
      (n): n is MiddlewareNode => n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
    );

    const agentNode = allNodes.find((n) => n.id === id);
    const agentX = agentNode?.position?.x ?? 400;
    const agentY = agentNode?.position?.y ?? 200;
    const newNodesToAdd: LangGraphCanvasNodeUnion[] = [];

    let masterId: string;
    let masterLabel: string;

    if (!masterMw) {
      masterId = `mw_${Date.now().toString(36).slice(-4)}`;
      masterLabel = "Logging & Tracing";
      masterMw = {
        id: masterId,
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
        position: {
          x: agentX - 340,
          y: agentY + 240,
        },
        data: {
          label: "Logging & Tracing",
          name: "Logging & Tracing",
          middlewareId: masterId,
          type: DEFAULT_MIDDLEWARE_TYPE,
          humanInTheLoopConfig: {
            interruptOn: { writeFile: true },
            approvalPrompt: "Requires approval before writing files...",
          },
          onDeleteMiddleware: () => {
            setNodes((all) =>
              removeMiddlewareIdFromMiddlewareRefNodes(
                all.filter((node) => node.id !== masterId),
                masterId,
              ),
            );
            setEdges((allEds) =>
              allEds.filter(
                (edge) => edge.source !== masterId && edge.target !== masterId,
              ),
            );
          },
        },
      };
      newNodesToAdd.push(masterMw);
    } else {
      masterId = masterMw.id;
      masterLabel =
        (masterMw.data as { name?: string; label?: string }).name ||
        (masterMw.data as { label?: string }).label ||
        "Middleware";
    }

    // Create the Middleware Ref node pointing to master middleware
    const refId = `mw_ref_${Date.now().toString(36).slice(-4)}_${Math.random().toString(36).slice(2, 6)}`;
    const newMwRefNode: LangGraphMiddlewareRefNode = {
      id: refId,
      type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
      position: {
        x: agentX - 320,
        y: agentY + 160,
      },
      data: {
        label: `${masterLabel} (Ref)`,
        refId,
        middlewareRef: masterId,
        middlewareRefs: [masterId],
        onDeleteMiddlewareRef: () => {
          setNodes((all) => all.filter((n) => n.id !== refId));
          setEdges((eds) =>
            eds.filter((e) => e.source !== refId && e.target !== refId),
          );
        },
      },
    };
    newNodesToAdd.push(newMwRefNode);

    // Add nodes to canvas
    setNodes((nds) => [...nds, ...newNodesToAdd]);

    // Connect the Middleware Ref node to this agent node with an edge
    const newEdge: Edge = {
      id: `xy-edge__${refId}${HANDLE_MIDDLEWARE_OUT}-${id}${HANDLE_MIDDLEWARE_IN}`,
      source: refId,
      sourceHandle: HANDLE_MIDDLEWARE_OUT,
      target: id,
      targetHandle: HANDLE_MIDDLEWARE_IN,
      animated: true,
      style: { stroke: "#a855f7", strokeWidth: 2, strokeDasharray: "5 5" },
    };
    setEdges((eds) => [
      ...eds.filter(
        (e) => !(e.target === id && e.targetHandle === HANDLE_MIDDLEWARE_IN),
      ),
      newEdge,
    ]);

    updateAgentData({
      middlewareConfig: { enabled: true },
    });
  };

  const handleRemoveMiddleware = (sourceId: string, masterMwId?: string) => {
    const allCanvasNodes = getNodes();
    const targetRefNode = allCanvasNodes.find(
      (n): n is LangGraphMiddlewareRefNode =>
        n.id === sourceId && n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
    );

    if (masterMwId && targetRefNode) {
      const remainingIds = getMiddlewareRefIds(targetRefNode.data).filter(
        (mid) => mid !== masterMwId,
      );
      const shouldRemoveNode = remainingIds.length === 0;

      setNodes((nds) => {
        let emptyAfterUpdate = false;
        const mapped = nds.map((n) => {
          if (
            n.id !== sourceId ||
            n.type !== LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF
          ) {
            return n;
          }
          const nextIds = getMiddlewareRefIds(n.data).filter(
            (mid) => mid !== masterMwId,
          );
          if (nextIds.length === 0) {
            emptyAfterUpdate = true;
          }
          return {
            ...n,
            data: {
              ...n.data,
              middlewareRefs: nextIds,
              middlewareRef: nextIds[0],
              label: computeMiddlewareRefLabel(n.data.label, nextIds, nds),
            },
          };
        });
        return emptyAfterUpdate
          ? mapped.filter((n) => n.id !== sourceId)
          : mapped;
      });

      setEdges((eds) => {
        if (shouldRemoveNode) {
          return eds.filter(
            (e) =>
              !(
                e.source === sourceId &&
                e.target === id &&
                e.targetHandle === HANDLE_MIDDLEWARE_IN
              ),
          );
        }
        return eds.filter(
          (e) =>
            !(
              e.type === "langgraph-reference" &&
              e.target === sourceId &&
              e.source === masterMwId
            ),
        );
      });

      if (shouldRemoveNode) {
        const remainingBound = edges.filter(
          (e) =>
            e.target === id &&
            e.targetHandle === HANDLE_MIDDLEWARE_IN &&
            e.source !== sourceId,
        );
        if (remainingBound.length === 0) {
          updateAgentData({
            middlewareConfig: { enabled: false },
          });
        }
      }
      return;
    }

    setEdges((eds) =>
      eds.filter(
        (e) =>
          !(
            e.source === sourceId &&
            e.target === id &&
            e.targetHandle === HANDLE_MIDDLEWARE_IN
          ),
      ),
    );
    if (sourceId.startsWith("mw_ref")) {
      const currentEdges = getEdges();
      const remainingEdges = currentEdges.filter(
        (e) =>
          !(
            e.source === sourceId &&
            e.target === id &&
            e.targetHandle === HANDLE_MIDDLEWARE_IN
          ),
      );
      if (!remainingEdges.some((e) => e.source === sourceId)) {
        setNodes((nds) => nds.filter((n) => n.id !== sourceId));
      }
    }
    const remainingBound = edges.filter(
      (e) =>
        e.target === id &&
        e.targetHandle === HANDLE_MIDDLEWARE_IN &&
        e.source !== sourceId,
    );
    if (remainingBound.length === 0) {
      updateAgentData({
        middlewareConfig: { enabled: false },
      });
    }
  };

  const handleNameSave = () => {
    setIsEditingName(false);
    let trimmed = nameValue.trim();
    if (!trimmed) trimmed = "Node";
    setNameValue(trimmed);
    const currentName = readStr(data, "name") || data.label;
    if (trimmed !== currentName) {
      updateAgentData({ name: trimmed, label: trimmed });
    }
  };

  return {
    isEditingName,
    setIsEditingName,
    nameValue,
    setNameValue,
    isExpanded,
    toggleExpand,
    handleDelete,
    handleNameSave,
    boundLLMs,
    boundTools,
    boundToolCount,
    boundMiddlewares,
    boundMiddlewareCount,
    boundStateReducers,
    llmConfig,
    middlewareConfig,
    streamConfig,
    responseFormat,
    stateUpdates,
    availableFields,
    updateAgentData,
    handleToggleLLMConfig,
    handleToggleMiddlewareConfig,
    handleRemoveMiddleware,
    handleAddDefaultMiddleware: () => handleToggleMiddlewareConfig(true),
    handleToggleStreaming,
    handleToggleResponseFormat,
    handleToggleEvent,
  };
}
