import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { useReactFlow } from "@xyflow/react";
import {
  type BackendNode,
  type LangGraphStateChannel,
  type LangGraphInputChannel,
  type LangGraphMemoryConfig,
  type LangGraphCustomReducer,
  type LangGraphCanvasNode,
  type LangGraphCanvasEdge,
  type Endpoint,
  type EventWithNode,
  type StartNodeSuggestedParam,
} from "@workspace/canvas";
import {
  isReservedNodeId,
  NODE_ID_STATE_GLOBAL,
  DEFAULT_LANGGRAPH_INPUT_CHANNELS,
  DEFAULT_LANGGRAPH_STATE_CHANNELS,
  DEFAULT_LANGGRAPH_MEMORY_CONFIG,
} from "../constants";
import { getSuggestedReducerCodeForChannelType } from "../components/inspector/state-inspector/constants";

import { buildInitialNodes, buildInitialEdges } from "./utils/initializers";
import {
  extractConfiguredStepInputs,
  type StepInputEdgeLike,
} from "./utils/extractStepInputs";
import { removeToolIdFromToolRefNodes } from "./utils/toolRefHelpers";
import { useAgentResourceConnections } from "./useAgentResourceConnections";
import { useSelectedNodeState } from "./useSelectedNodeState";
import { useNodeFactory } from "./useNodeFactory";
import { useCanvasNodeSync } from "./useCanvasNodeSync";
import { useCanvasConnections } from "./useCanvasConnections";
import { useCanvasPersistence } from "./useCanvasPersistence";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { getLangGraphFlowNodes } from "../../../../../hooks/auto-layout/langGraphLayout";
import { toast } from "sonner";

export interface UseLangGraphCanvasStateProps {
  node: BackendNode;
  updateNode: (id: string, changes: Partial<BackendNode>) => void;
  persistDiff?: (
    prevData: BackendNode["data"],
    nextData: BackendNode["data"],
  ) => void | Promise<void>;
  onClose: () => void;
}

export function extractConfiguredEndpointInputs(
  nodeId: string,
  nodeLabel: string | undefined,
  allEdges: StepInputEdgeLike[],
  allEndpoints: Array<Endpoint & { nodeId?: string }>,
  allEvents: EventWithNode[] = [],
  allNodes: BackendNode[] = [],
): StartNodeSuggestedParam[] {
  return extractConfiguredStepInputs({
    nodeId,
    nodeLabel,
    allEdges,
    allEndpoints,
    allEvents,
    allNodes,
  }).suggestedParams;
}

function mergeStepParamsIntoInputChannels(
  prevChannels: LangGraphInputChannel[],
  foundParams: StartNodeSuggestedParam[],
  stateChannels: LangGraphStateChannel[],
): LangGraphInputChannel[] {
  const customChannels = prevChannels.filter((c) => c.source === "custom");
  const existingRequestChannels = prevChannels.filter(
    (c) => c.source !== "custom",
  );
  const validStateKeys = new Set(
    stateChannels.map((sc) => sc.key?.trim()).filter(Boolean),
  );

  const nextRequestChannels: LangGraphInputChannel[] = foundParams.map((p) => {
    let targetState = p.targetStateChannel;
    if (!targetState) {
      if (validStateKeys.has(p.key)) {
        targetState = p.key;
      } else if (p.type === "messages" && validStateKeys.has("messages")) {
        targetState = "messages";
      }
    }

    const existing = existingRequestChannels.find((c) => c.key === p.key);
    const resolvedStateKey = existing?.stateChannelKey || targetState;

    if (existing) {
      return {
        ...existing,
        key: existing.key,
        type: p.type || existing.type,
        required: p.required ?? existing.required ?? true,
        description: p.description || existing.description || "",
        source: "request",
        ...(resolvedStateKey ? { stateChannelKey: resolvedStateKey } : {}),
        ...(existing.transition
          ? { transition: existing.transition }
          : p.transitionHint
            ? { transition: p.transitionHint }
            : {}),
        ...(existing.reducerAction ? { reducerAction: existing.reducerAction } : {}),
      };
    }

    return {
      id: `input_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      key: p.key,
      type: p.type,
      required: p.required ?? true,
      description: p.description || "",
      source: "request",
      ...(resolvedStateKey ? { stateChannelKey: resolvedStateKey } : {}),
      ...(p.transitionHint ? { transition: p.transitionHint } : {}),
    };
  });

  const next = [...nextRequestChannels, ...customChannels];
  if (
    prevChannels.length === next.length &&
    prevChannels.every((c, idx) => {
      const n = next[idx];
      return (
        n &&
        c.key === n.key &&
        c.type === n.type &&
        c.required === n.required &&
        c.description === n.description &&
        c.source === n.source &&
        c.stateChannelKey === n.stateChannelKey &&
        c.transition === n.transition &&
        c.reducerAction === n.reducerAction &&
        c.transformerRef === n.transformerRef
      );
    })
  ) {
    return prevChannels;
  }

  return next;
}

export function useLangGraphCanvasState({
  node,
  updateNode,
  persistDiff,
  onClose,
}: UseLangGraphCanvasStateProps) {
  const data = node.data;

  const [inputChannels, setInputChannels] = useState<LangGraphInputChannel[]>(
    () => {
      const existing = data.inputChannels;
      if (existing && existing.length > 0) {
        return existing.map((ch, idx) => ({
          ...ch,
          id:
            ch.id ||
            `input_${idx}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        }));
      }
      return [...DEFAULT_LANGGRAPH_INPUT_CHANNELS];
    },
  );
  const [stateChannels, setStateChannels] = useState<LangGraphStateChannel[]>(
    () => {
      if (data.stateChannels && data.stateChannels.length > 0) {
        return data.stateChannels;
      }
      return [...DEFAULT_LANGGRAPH_STATE_CHANNELS];
    },
  );
  const [customReducers, setCustomReducers] = useState<LangGraphCustomReducer[]>(
    data.customReducers || [],
  );
  const [memoryConfig, setMemoryConfig] = useState<LangGraphMemoryConfig>(
    () => ({
      ...DEFAULT_LANGGRAPH_MEMORY_CONFIG,
      ...(data.memoryConfig || {}),
    }),
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedStateChannelIndex, setSelectedStateChannelIndex] = useState<number | null>(null);
  const [stateFocusNonce, setStateFocusNonce] = useState<number>(0);
  const [activeSideTab, setActiveSideTab] = useState<
    "inspector" | "inputs" | "state" | "memory" | "testing"
  >("inspector");
  const [showCompileModal, setShowCompileModal] = useState(false);

  const { fitView: triggerFitView } = useReactFlow();

  // ── Build initial nodes & edges ──
  const initialNodes = useMemo(() => buildInitialNodes(data), []);
  const initialEdges = useMemo(() => buildInitialEdges(data, initialNodes), []);

  const [nodes, setNodes] = useState<LangGraphCanvasNode[]>(initialNodes);
  const [edges, setEdges] = useState<LangGraphCanvasEdge[]>(initialEdges);

  useEffect(() => {
    const timer = setTimeout(() => {
      const flowNodes = getLangGraphFlowNodes(initialNodes, initialEdges);
      triggerFitView({
        nodes:
          flowNodes.length > 0
            ? flowNodes.map((n) => ({ id: n.id }))
            : undefined,
        padding: 0.35,
        duration: 200,
        maxZoom: 0.85,
      });
    }, 50);
    return () => clearTimeout(timer);
  }, [triggerFitView, initialNodes, initialEdges]);

  const handleAddChannel = useCallback(() => {
    const newChannel: LangGraphStateChannel = {
      key: "",
      type: "string",
      reducer: "replace",
      defaultValue: "",
      customReducerCode: getSuggestedReducerCodeForChannelType("string"),
    };
    setStateChannels((prev) => [...prev, newChannel]);
    setSelectedStateChannelIndex(null);
    setStateFocusNonce((n) => n + 1);
    setSelectedNodeId(NODE_ID_STATE_GLOBAL);
    setActiveSideTab("state");
  }, [setSelectedNodeId, setActiveSideTab]);

  const handleUpdateChannel = useCallback(
    (index: number, channelChanges: Partial<LangGraphStateChannel>) => {
      setStateChannels((prev) =>
        prev.map((c, i) => (i === index ? { ...c, ...channelChanges } : c)),
      );
    },
    [],
  );

  const handleDeleteChannel = useCallback((index: number) => {
    setStateChannels((prev) => {
      if (prev[index]?.key === "messages") return prev;
      return prev.filter((_, i) => i !== index);
    });
    setSelectedStateChannelIndex((curr) => {
      if (curr === null) return null;
      if (curr === index) return null;
      if (index < curr) return curr - 1;
      return curr;
    });
  }, []);

  const handleDuplicateChannel = useCallback((index: number) => {
    setStateChannels((prev) => {
      const target = prev[index];
      if (!target) return prev;
      const copy: LangGraphStateChannel = {
        ...target,
        key: target.key ? `${target.key}_copy` : "",
      };
      return [...prev.slice(0, index + 1), copy, ...prev.slice(index + 1)];
    });
  }, []);

  const handleAddCustomReducer = useCallback((reducer: LangGraphCustomReducer) => {
    setCustomReducers((prev) => {
      if (prev.some((r) => r.name === reducer.name)) return prev;
      return [...prev, reducer];
    });
    if (reducer.targetField) {
      setStateChannels((prevChannels) =>
        prevChannels.map((c) =>
          c.key === reducer.targetField
            ? {
                ...c,
                reducer: reducer.name,
                customReducerCode: reducer.code,
              }
            : c,
        ),
      );
    }
  }, []);

  const handleUpdateCustomReducer = useCallback(
    (idOrName: string, changes: Partial<LangGraphCustomReducer>) => {
      setCustomReducers((prev) => {
        const target = prev.find(
          (r) => r.id === idOrName || r.name === idOrName,
        );
        if (!target) return prev;
        const oldName = target.name;
        const newName = changes.name ?? oldName;
        const newCode = changes.code ?? target.code;

        // If the reducer name, code, or targetField changed, sync channels
        setStateChannels((prevChannels) =>
          prevChannels.map((c) => {
            if (changes.targetField && c.key === changes.targetField) {
              return {
                ...c,
                reducer: newName,
                customReducerCode: newCode,
              };
            }
            if (c.reducer === oldName) {
              return {
                ...c,
                reducer: newName,
                customReducerCode: newCode,
              };
            }
            return c;
          }),
        );

        return prev.map((r) =>
          r.id === idOrName || r.name === idOrName ? { ...r, ...changes } : r,
        );
      });
    },
    [],
  );

  const handleDeleteCustomReducer = useCallback((idOrName: string) => {
    setCustomReducers((prev) =>
      prev.filter((r) => r.id !== idOrName && r.name !== idOrName),
    );
    setStateChannels((prev) =>
      prev.map((c) =>
        c.reducer === idOrName
          ? { ...c, reducer: "replace", customReducerCode: undefined }
          : c,
      ),
    );
  }, []);

  // ── Input channel CRUD handlers ──
  const handleAddInputChannel = useCallback(() => {
    const newChannel: LangGraphInputChannel = {
      id: `input_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      key: `var_${inputChannels.length + 1}`,
      type: "string",
      required: false,
      description: "",
      source: "custom",
    };
    setInputChannels((prev) => [...prev, newChannel]);
  }, [inputChannels.length]);

  const handleUpdateInputChannel = useCallback(
    (index: number, changes: Partial<LangGraphInputChannel>) => {
      setInputChannels((prev) =>
        prev.map((c, i) => (i === index ? { ...c, ...changes } : c)),
      );
    },
    [],
  );

  const handleDeleteInputChannel = useCallback((index: number) => {
    setInputChannels((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const handleAddSuggestedChannel = useCallback((channel: LangGraphInputChannel) => {
    setInputChannels((prev) => [
      ...prev,
      {
        ...channel,
        id:
          channel.id ||
          `input_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        source: channel.source || "request",
      },
    ]);
  }, []);

  const handleAutoMapStateChannels = useCallback(() => {
    setInputChannels((prev) => {
      const validStateKeys = new Set(
        stateChannels.map((s) => s.key?.trim()).filter(Boolean),
      );
      return prev.map((ch) => {
        if (ch.stateChannelKey && validStateKeys.has(ch.stateChannelKey)) {
          return ch;
        }
        if (validStateKeys.has(ch.key)) {
          return { ...ch, stateChannelKey: ch.key };
        }
        if (ch.type === "messages" && validStateKeys.has("messages")) {
          return { ...ch, stateChannelKey: "messages" };
        }
        return ch;
      });
    });
  }, [stateChannels]);

  const handleMapStateToInput = useCallback(
    (stateKey: string, inputChannelIdOrKey?: string) => {
      setInputChannels((prev) => {
        return prev.map((ch) => {
          const isTarget =
            Boolean(inputChannelIdOrKey) &&
            (ch.id === inputChannelIdOrKey || ch.key === inputChannelIdOrKey);
          if (isTarget) {
            return { ...ch, stateChannelKey: stateKey };
          }
          if (ch.stateChannelKey === stateKey && !isTarget) {
            return { ...ch, stateChannelKey: undefined };
          }
          return ch;
        });
      });
    },
    [],
  );

  // ── Derive suggested params & callers from connected PipelineStepEditor steps ──
  const allEdges = useBackendCanvasStore((s) => s.edges);
  const allEndpoints = useBackendCanvasStore((s) => s.endpoints);
  const allEvents = useBackendCanvasStore((s) => s.events);
  const allCanvasNodes = useBackendCanvasStore((s) => s.nodes);

  const { suggestedParams, connectedCallers } = useMemo(
    () =>
      extractConfiguredStepInputs({
        nodeId: node.id,
        nodeLabel: node.data?.label,
        allEdges,
        allEndpoints,
        allEvents,
        allNodes: allCanvasNodes,
      }),
    [allEdges, allEndpoints, allEvents, allCanvasNodes, node.id, node.data?.label],
  );

  // ── Explicit refresh/check button handler ──
  const handleRefreshInputs = useCallback(() => {
    const storeState = useBackendCanvasStore.getState();
    const { suggestedParams: foundParams, connectedCallers: foundCallers } =
      extractConfiguredStepInputs({
        nodeId: node.id,
        nodeLabel: node.data?.label,
        allEdges: storeState.edges || [],
        allEndpoints: storeState.endpoints || [],
        allEvents: storeState.events || [],
        allNodes: storeState.nodes || [],
      });

    if (foundParams.length === 0 && foundCallers.length === 0) {
      toast.info(
        "No invoking pipeline steps found. Connect an endpoint, event, or WebSocket listener to auto-sync inputs.",
      );
      return;
    }

    if (foundParams.length === 0) {
      toast.info(
        `Found ${foundCallers.length} connected caller${foundCallers.length === 1 ? "" : "s"}, but no mapped inputs yet. Configure payload mappings in Pipeline Step Editor.`,
      );
      return;
    }

    setInputChannels((prevChannels) =>
      mergeStepParamsIntoInputChannels(prevChannels, foundParams, stateChannels),
    );

    toast.success(
      `Synced ${foundParams.length} mapped input${foundParams.length === 1 ? "" : "s"} from ${foundCallers.length || 1} pipeline step${foundCallers.length === 1 ? "" : "s"}.`,
    );
  }, [node.id, node.data?.label, stateChannels]);

  // Synchronize inputChannels from connected PipelineStepEditor steps
  useEffect(() => {
    if (suggestedParams.length === 0 && connectedCallers.length === 0) return;

    setInputChannels((prev) =>
      mergeStepParamsIntoInputChannels(prev, suggestedParams, stateChannels),
    );
  }, [suggestedParams, connectedCallers.length, stateChannels]);

  // ── Sync node callbacks and internal attributes ──
  useCanvasNodeSync({
    nodes,
    setNodes,
    setEdges,
    inputChannels,
    stateChannels,
    customReducers,
    memoryConfig,
    setMemoryConfig,
    setSelectedNodeId,
    setActiveSideTab,
    setSelectedStateChannelIndex,
    setStateFocusNonce,
    handleAddChannel,
    handleUpdateChannel,
    handleDeleteChannel,
    handleDuplicateChannel,
    handleAddCustomReducer,
    handleUpdateCustomReducer,
    handleDeleteCustomReducer,
    handleRefreshInputs,
    handleAddInputChannel,
    handleAddSuggestedChannel,
    handleUpdateInputChannel,
    handleDeleteInputChannel,
    handleAutoMapStateChannels,
    handleMapStateToInput,
    suggestedParams,
    connectedCallers,
  });

  // ── Connection handling hook ──
  const { onNodesChange, onEdgesChange, isValidConnection, onConnect } =
    useCanvasConnections({
      nodes,
      edges,
      setNodes,
      setEdges,
    });

  // ── Sub-hooks for focused responsibility areas ──
  const {
    selectedStepData,
    selectedLLMData,
    selectedToolData,
    selectedMiddlewareData,
    selectedAgentData,
    selectedMemoryData,
    selectedOutputData,
    selectedStartData,
    selectedTransformerData,
    selectedTransformerRefData,
    selectedTypesData,
    selectedTypesRefData,
    updateSelectedStep,
    updateSelectedLLM,
    updateSelectedTool,
    updateSelectedMiddleware,
    updateSelectedAgent,
    updateSelectedMemory,
    updateSelectedOutput,
    updateSelectedTransformer,
    updateSelectedTypes,
    updateSelectedTypesRef,
  } = useSelectedNodeState({ nodes, selectedNodeId, setNodes, setEdges });

  const { handleAddStep } = useNodeFactory({
    setNodes,
    setEdges,
    setSelectedNodeId,
    setActiveSideTab,
    stateChannels,
  });

  const {
    availableLLMNodes,
    availableToolNodes,
    availableMiddlewareNodes,
    availableMemoryNodes,
    masterToolNodes,
    masterMiddlewareNodes,
    handleSelectLLMForAgent,
    handleToggleToolForAgent,
    handleToggleMiddlewareForAgent,
    handleToggleMemoryForAgent,
    handleAddToolRefForAgent,
    handleRemoveToolRefForAgent,
    handleAddMiddlewareRefForAgent,
    handleRemoveMiddlewareRefForAgent,
  } = useAgentResourceConnections({ nodes, edges, setEdges, setNodes });

  const handleExternalNodeDataSync = useCallback(
    (nextData: BackendNode["data"]) => {
      const nextNodes = buildInitialNodes(nextData);
      const nextEdges = buildInitialEdges(nextData, nextNodes);
      const nextInputChannels: LangGraphInputChannel[] =
        nextData.inputChannels && nextData.inputChannels.length > 0
          ? nextData.inputChannels.map((ch, idx) => ({
              ...ch,
              id:
                ch.id ||
                `input_${idx}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            }))
          : [...DEFAULT_LANGGRAPH_INPUT_CHANNELS];
      const nextStateChannels: LangGraphStateChannel[] =
        nextData.stateChannels && nextData.stateChannels.length > 0
          ? [...nextData.stateChannels]
          : [...DEFAULT_LANGGRAPH_STATE_CHANNELS];
      const nextCustomReducers: LangGraphCustomReducer[] = [
        ...(nextData.customReducers || []),
      ];
      const nextMemoryConfig: LangGraphMemoryConfig = {
        ...DEFAULT_LANGGRAPH_MEMORY_CONFIG,
        ...(nextData.memoryConfig || {}),
      };

      setNodes(nextNodes);
      setEdges(nextEdges);
      setInputChannels(nextInputChannels);
      setStateChannels(nextStateChannels);
      setCustomReducers(nextCustomReducers);
      setMemoryConfig(nextMemoryConfig);

      return {
        nodes: nextNodes,
        edges: nextEdges,
        inputChannels: nextInputChannels,
        stateChannels: nextStateChannels,
        customReducers: nextCustomReducers,
        memoryConfig: nextMemoryConfig,
      };
    },
    [],
  );

  // ── Persistence & Auto-Save ──
  const { saveStatus, handleSave } = useCanvasPersistence({
    node,
    updateNode,
    persistDiff,
    onClose,
    nodes,
    edges,
    inputChannels,
    stateChannels,
    customReducers,
    memoryConfig,
    onExternalSync: handleExternalNodeDataSync,
  });

  // ── Delete selected step ──
  const handleDeleteStep = () => {
    if (!selectedNodeId || isReservedNodeId(selectedNodeId)) return;
    const nodeId = selectedNodeId;
    setNodes((nds) => {
      const cleaned = nds
        .filter((n) => n.id !== nodeId)
        .map((n) => {
          if (
            n.type === "langgraph_llm_ref" &&
            n.data &&
            "llmRef" in n.data &&
            n.data.llmRef === nodeId
          ) {
            return {
              ...n,
              data: {
                ...n.data,
                llmRef: undefined,
                label: "LLM Ref",
              },
            };
          }
          return n;
        });
      return removeToolIdFromToolRefNodes(cleaned, nodeId);
    });
    const edgesToRemove = edges
      .filter((e) => e.source === nodeId || e.target === nodeId)
      .map((e) => e.id);
    if (edgesToRemove.length > 0) {
      onEdgesChange(edgesToRemove.map((id) => ({ type: "remove", id })));
    } else {
      setEdges((eds) =>
        eds.filter((e) => e.source !== nodeId && e.target !== nodeId),
      );
    }
    setSelectedNodeId(null);
  };

  const handleDeleteSelected = useCallback(() => {
    // Never delete nodes while user is focused on an input, textarea, select, or inspector field
    const activeEl = typeof document !== "undefined" ? document.activeElement : null;
    const isTyping =
      activeEl instanceof HTMLElement &&
      (activeEl.tagName === "INPUT" ||
        activeEl.tagName === "TEXTAREA" ||
        activeEl.tagName === "SELECT" ||
        activeEl.isContentEditable ||
        Boolean(
          activeEl.closest(
            "input, textarea, select, [contenteditable='true'], [role='textbox'], [role='combobox'], [data-inspector], .inspector-sidebar, .nodrag, .nowheel, .nopan, .nokey"
          )
        ));
    if (isTyping) {
      return;
    }

    const selectedEdges = edges.filter((e) => e.selected);
    const selectedNodes = nodes.filter((n) => n.selected);

    // If an edge is selected and NO node is selected: only delete the selected edge(s)
    if (selectedEdges.length > 0 && selectedNodes.length === 0) {
      onEdgesChange(selectedEdges.map((e) => ({ type: "remove", id: e.id })));
      return;
    }

    // Determine nodes to delete
    const nodesToDelete = new Set<string>();
    for (const n of selectedNodes) {
      if (!isReservedNodeId(n.id)) {
        nodesToDelete.add(n.id);
      }
    }

    // Fallback to selectedNodeId ONLY IF no edges are selected
    if (
      nodesToDelete.size === 0 &&
      selectedNodeId &&
      !isReservedNodeId(selectedNodeId) &&
      selectedEdges.length === 0
    ) {
      nodesToDelete.add(selectedNodeId);
    }

    if (nodesToDelete.size > 0) {
      setNodes((nds) => {
        let next = nds
          .filter((n) => !nodesToDelete.has(n.id))
          .map((n) => {
            if (
              n.type === "langgraph_llm_ref" &&
              n.data &&
              "llmRef" in n.data &&
              n.data.llmRef &&
              nodesToDelete.has(n.data.llmRef)
            ) {
              return {
                ...n,
                data: {
                  ...n.data,
                  llmRef: undefined,
                  label: "LLM Ref",
                },
              };
            }
            return n;
          });
        for (const deletedId of nodesToDelete) {
          next = removeToolIdFromToolRefNodes(next, deletedId);
        }
        return next;
      });
      const edgeIdsToRemove = new Set(
        edges
          .filter(
            (e) =>
              nodesToDelete.has(e.source) ||
              nodesToDelete.has(e.target) ||
              e.selected,
          )
          .map((e) => e.id),
      );

      if (edgeIdsToRemove.size > 0) {
        onEdgesChange(
          Array.from(edgeIdsToRemove).map((id) => ({ type: "remove", id })),
        );
      }

      if (selectedNodeId && nodesToDelete.has(selectedNodeId)) {
        setSelectedNodeId(null);
      }
    } else if (selectedEdges.length > 0) {
      onEdgesChange(selectedEdges.map((e) => ({ type: "remove", id: e.id })));
    }
  }, [edges, nodes, selectedNodeId, setNodes, onEdgesChange, setSelectedNodeId]);

  return {
    nodes,
    setNodes,
    edges,
    setEdges,
    inputChannels,
    setInputChannels,
    stateChannels,
    setStateChannels,
    memoryConfig,
    setMemoryConfig,
    selectedNodeId,
    setSelectedNodeId,
    selectedStateChannelIndex,
    setSelectedStateChannelIndex,
    stateFocusNonce,
    setStateFocusNonce,
    activeSideTab,
    setActiveSideTab,
    selectedStepData,
    selectedLLMData,
    selectedToolData,
    selectedMiddlewareData,
    selectedAgentData,
    selectedMemoryData,
    selectedOutputData,
    selectedStartData,
    selectedTransformerData,
    selectedTransformerRefData,
    selectedTypesData,
    selectedTypesRefData,
    onNodesChange,
    onEdgesChange,
    onConnect,
    isValidConnection,
    handleAddStep,
    updateSelectedStep,
    updateSelectedLLM,
    updateSelectedTool,
    updateSelectedMiddleware,
    updateSelectedAgent,
    updateSelectedMemory,
    updateSelectedOutput,
    updateSelectedTransformer,
    updateSelectedTypes,
    updateSelectedTypesRef,
    customReducers,
    setCustomReducers,
    handleAddCustomReducer,
    handleUpdateCustomReducer,
    handleDeleteCustomReducer,
    handleAddChannel,
    handleUpdateChannel,
    handleDeleteChannel,
    handleDeleteStep,
    handleDeleteSelected,
    handleSave,
    saveStatus,
    availableLLMNodes,
    availableToolNodes,
    availableMiddlewareNodes,
    availableMemoryNodes,
    masterToolNodes,
    masterMiddlewareNodes,
    handleSelectLLMForAgent,
    handleToggleToolForAgent,
    handleToggleMiddlewareForAgent,
    handleToggleMemoryForAgent,
    handleAddToolRefForAgent,
    handleRemoveToolRefForAgent,
    handleAddMiddlewareRefForAgent,
    handleRemoveMiddlewareRefForAgent,
    showCompileModal,
    setShowCompileModal,
    suggestedParams,
    connectedCallers,
    handleRefreshInputs,
  };
}
