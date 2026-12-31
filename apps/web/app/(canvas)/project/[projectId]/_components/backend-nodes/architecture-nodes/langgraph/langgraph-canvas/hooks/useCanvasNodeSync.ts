import { useEffect } from "react";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import {
  type LangGraphStateChannel,
  type LangGraphInputChannel,
  type LangGraphCanvasNode,
  type LangGraphCanvasEdge,
  type StateGlobalNode,
  type MemoryNode,
  type LangGraphMemoryConfig,
  type LangGraphCustomReducer,
  type StartNodeConnectedCaller,
  type StartNodeSuggestedParam,
} from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_STEP,
  LANGGRAPH_CANVAS_NODE_START,
  LANGGRAPH_CANVAS_NODE_STATE_GLOBAL,
  LANGGRAPH_CANVAS_NODE_MEMORY,
  LANGGRAPH_CANVAS_NODE_MEMORY_REF,
  LANGGRAPH_CANVAS_NODE_LLM,
  LANGGRAPH_CANVAS_NODE_LLM_REF,
  LANGGRAPH_CANVAS_NODE_TOOL,
  LANGGRAPH_CANVAS_NODE_TOOL_REF,
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
  LANGGRAPH_CANVAS_NODE_NODE,
  LANGGRAPH_CANVAS_NODE_AGENT,
  LANGGRAPH_CANVAS_NODE_AGENT_REF,
  LANGGRAPH_CANVAS_NODE_NODE_REF,
  LANGGRAPH_CANVAS_NODE_OUTPUT,
  LANGGRAPH_CANVAS_NODE_STATE_REDUCER_REF,
  LANGGRAPH_CANVAS_NODE_TRANSFORMER,
  LANGGRAPH_CANVAS_NODE_TRANSFORMER_REF,
  LANGGRAPH_CANVAS_NODE_TYPES,
  LANGGRAPH_CANVAS_NODE_TYPES_REF,
  NODE_ID_START,
  NODE_ID_STATE_GLOBAL,
  NODE_ID_CHECKPOINTER,
  HANDLE_MEMORY_IN,
  HANDLE_MEMORY_OUT,
} from "../constants";
import { removeToolIdFromToolRefNodes } from "./utils/toolRefHelpers";
import { removeMiddlewareIdFromMiddlewareRefNodes } from "./utils/middlewareRefHelpers";

interface UseCanvasNodeSyncProps {
  nodes: LangGraphCanvasNode[];
  setNodes: React.Dispatch<React.SetStateAction<LangGraphCanvasNode[]>>;
  setEdges: React.Dispatch<React.SetStateAction<LangGraphCanvasEdge[]>>;
  inputChannels: LangGraphInputChannel[];
  stateChannels: LangGraphStateChannel[];
  memoryConfig?: LangGraphMemoryConfig;
  setMemoryConfig?: React.Dispatch<React.SetStateAction<LangGraphMemoryConfig>>;
  setSelectedNodeId: React.Dispatch<React.SetStateAction<string | null>>;
  setActiveSideTab: React.Dispatch<
    React.SetStateAction<"inspector" | "inputs" | "state" | "memory" | "testing">
  >;
  setSelectedStateChannelIndex?: React.Dispatch<
    React.SetStateAction<number | null>
  >;
  setStateFocusNonce?: React.Dispatch<React.SetStateAction<number>>;
  handleAddChannel: () => void;
  handleUpdateChannel?: (
    index: number,
    channel: Partial<LangGraphStateChannel>,
  ) => void;
  handleDeleteChannel?: (index: number) => void;
  handleDuplicateChannel?: (index: number) => void;
  customReducers?: LangGraphCustomReducer[];
  handleAddCustomReducer?: (reducer: LangGraphCustomReducer) => void;
  handleUpdateCustomReducer?: (
    idOrName: string,
    changes: Partial<LangGraphCustomReducer>,
  ) => void;
  handleDeleteCustomReducer?: (idOrName: string) => void;
  // Input channel callbacks (for StartNode inline editing)
  handleRefreshInputs?: () => void;
  handleAddInputChannel?: () => void;
  handleAddSuggestedChannel?: (channel: LangGraphInputChannel) => void;
  handleUpdateInputChannel?: (index: number, changes: Partial<LangGraphInputChannel>) => void;
  handleDeleteInputChannel?: (index: number) => void;
  handleAutoMapStateChannels?: () => void;
  handleMapStateToInput?: (stateKey: string, inputChannelIdOrKey?: string) => void;
  suggestedParams?: StartNodeSuggestedParam[];
  connectedCallers?: StartNodeConnectedCaller[];
}

function extractTransformerInfo(
  nodeId: string,
  nodeData: { functionName?: string; label?: string } | null | undefined,
): {
  id: string;
  name: string;
  functionName?: string;
  label?: string;
} {
  const functionName =
    nodeData && typeof nodeData.functionName === "string"
      ? nodeData.functionName
      : undefined;
  const label =
    nodeData && typeof nodeData.label === "string" ? nodeData.label : undefined;
  return {
    id: nodeId,
    name: functionName || label || nodeId,
    functionName,
    label,
  };
}

export function useCanvasNodeSync({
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
}: UseCanvasNodeSyncProps) {
  useEffect(() => {
    setNodes((nds) => {
      const hasStateGlobal = nds.some((n) => n.id === NODE_ID_STATE_GLOBAL);

      const localTransformers = nds
        .filter(
          (n) =>
            n.type === "transformer_ref" ||
            n.type === "transformer",
        )
        .map((n) => extractTransformerInfo(n.id, n.data));

      const rootTransformers = (useBackendCanvasStore.getState().nodes || [])
        .filter((n) => n.type === "transformer")
        .map((n) => extractTransformerInfo(n.id, n.data));

      const availableTransformers = [
        ...localTransformers,
        ...rootTransformers.filter(
          (rt) =>
            !localTransformers.some(
              (lt) => lt.id === rt.id || lt.name === rt.name,
            ),
        ),
      ];

      const threadIdSources: string[] = [];
      const seenThreadSources = new Set<string>();
      for (const ch of inputChannels) {
        if (ch.stateChannelKey === "configurable.thread_id") {
          const suggested = (suggestedParams || []).find((s) => s.key === ch.key);
          const src = (suggested?.sourceAccessor || ch.key || "").trim();
          if (src && !seenThreadSources.has(src)) {
            seenThreadSources.add(src);
            threadIdSources.push(src);
          }
        }
      }
      for (const caller of connectedCallers || []) {
        const src = caller.threadIdSource?.trim();
        if (src && !seenThreadSources.has(src)) {
          seenThreadSources.add(src);
          threadIdSources.push(src);
        }
      }

      let updated = nds.map((n): LangGraphCanvasNode => {
        if (n.id === NODE_ID_START && n.type === LANGGRAPH_CANVAS_NODE_START) {
          return {
            ...n,
            data: {
              ...n.data,
              inputChannels,
              stateChannels,
              customReducers,
              suggestedParams,
              connectedCallers,
              availableTransformers,
              onRefreshInputs: handleRefreshInputs,
              onAddInputChannel: handleAddInputChannel,
              onAddSuggestedChannel: handleAddSuggestedChannel,
              onUpdateInputChannel: handleUpdateInputChannel,
              onDeleteInputChannel: handleDeleteInputChannel,
              onAutoMapStateChannels: handleAutoMapStateChannels,
              onMapStateToInput: handleMapStateToInput,
              onOpenInputsTab: () => {
                setSelectedNodeId(NODE_ID_START);
                setActiveSideTab("inputs");
              },
              onOpenStateTab: (channelIndex?: number) => {
                setSelectedNodeId(NODE_ID_STATE_GLOBAL);
                setActiveSideTab("state");
                setSelectedStateChannelIndex?.(
                  typeof channelIndex === "number" ? channelIndex : null,
                );
                setStateFocusNonce?.((count) => count + 1);
              },
              onOpenTestingTab: () => {
                setSelectedNodeId(NODE_ID_START);
                setActiveSideTab("testing");
              },
            },
          };
        }
        if (
          n.id === NODE_ID_STATE_GLOBAL &&
          n.type === LANGGRAPH_CANVAS_NODE_STATE_GLOBAL
        ) {
          return {
            ...n,
            data: {
              ...n.data,
              stateChannels,
              customReducers,
              onOpenStateTab: (channelIndex?: number) => {
                setSelectedNodeId(NODE_ID_STATE_GLOBAL);
                setActiveSideTab("state");
                setSelectedStateChannelIndex?.(
                  typeof channelIndex === "number" ? channelIndex : null,
                );
                setStateFocusNonce?.((count) => count + 1);
              },
              onAddChannel: handleAddChannel,
              onUpdateChannel: handleUpdateChannel,
              onDeleteChannel: handleDeleteChannel,
              onDuplicateChannel: handleDuplicateChannel,
              onAddCustomReducer: handleAddCustomReducer,
              onUpdateCustomReducer: handleUpdateCustomReducer,
              onDeleteCustomReducer: handleDeleteCustomReducer,
            },
          };
        }
        if (n.type === LANGGRAPH_CANVAS_NODE_LLM) {
          return {
            ...n,
            data: {
              ...n.data,
              onDeleteLLM: () => {
                setNodes((nodes) => nodes.filter((node) => node.id !== n.id));
                setEdges((edges) =>
                  edges.filter(
                    (edge) => edge.source !== n.id && edge.target !== n.id,
                  ),
                );
                setSelectedNodeId((curr) => (curr === n.id ? null : curr));
              },
            },
          };
        }
        if (n.type === LANGGRAPH_CANVAS_NODE_TOOL) {
          return {
            ...n,
            data: {
              ...n.data,
              onDeleteTool: () => {
                setNodes((nodes) =>
                  removeToolIdFromToolRefNodes(
                    nodes.filter((node) => node.id !== n.id),
                    n.id,
                  ),
                );
                setEdges((edges) =>
                  edges.filter(
                    (edge) => edge.source !== n.id && edge.target !== n.id,
                  ),
                );
                setSelectedNodeId((curr) => (curr === n.id ? null : curr));
              },
              onOpenInspector: () => {
                setSelectedNodeId(n.id);
                setActiveSideTab("inspector");
              },
              onSelectNode: () => {
                setSelectedNodeId(n.id);
              },
            },
          };
        }
        if (n.type === LANGGRAPH_CANVAS_NODE_TOOL_REF) {
          return {
            ...n,
            data: {
              ...n.data,
              onDeleteToolRef: () => {
                setNodes((nodes) => nodes.filter((node) => node.id !== n.id));
                setEdges((edges) =>
                  edges.filter(
                    (edge) => edge.source !== n.id && edge.target !== n.id,
                  ),
                );
                setSelectedNodeId((curr) => (curr === n.id ? null : curr));
              },
            },
          };
        }
        if (n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE) {
          return {
            ...n,
            data: {
              ...n.data,
              onDeleteMiddleware: () => {
                setNodes((nodes) =>
                  removeMiddlewareIdFromMiddlewareRefNodes(
                    nodes.filter((node) => node.id !== n.id),
                    n.id,
                  ),
                );
                setEdges((edges) =>
                  edges.filter(
                    (edge) => edge.source !== n.id && edge.target !== n.id,
                  ),
                );
                setSelectedNodeId((curr) => (curr === n.id ? null : curr));
              },
            },
          };
        }
        if (n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF) {
          return {
            ...n,
            data: {
              ...n.data,
              onDeleteMiddlewareRef: () => {
                setNodes((nodes) => nodes.filter((node) => node.id !== n.id));
                setEdges((edges) =>
                  edges.filter(
                    (edge) => edge.source !== n.id && edge.target !== n.id,
                  ),
                );
                setSelectedNodeId((curr) => (curr === n.id ? null : curr));
              },
            },
          };
        }
        if (
          n.type === LANGGRAPH_CANVAS_NODE_NODE ||
          n.type === LANGGRAPH_CANVAS_NODE_AGENT
        ) {
          return {
            ...n,
            data: {
              ...n.data,
              availableStateChannels: stateChannels,
              onOpenInspector: () => {
                setSelectedNodeId(n.id);
                setActiveSideTab("inspector");
              },
              onSelectNode: () => {
                setSelectedNodeId(n.id);
              },
              onDeleteAgent: () => {
                setNodes((nodes) => nodes.filter((node) => node.id !== n.id));
                setEdges((edges) =>
                  edges.filter(
                    (edge) => edge.source !== n.id && edge.target !== n.id,
                  ),
                );
                setSelectedNodeId((curr) => (curr === n.id ? null : curr));
              },
            },
          };
        }
        if (n.type === LANGGRAPH_CANVAS_NODE_STEP) {
          return {
            ...n,
            data: {
              ...n.data,
              availableStateChannels: stateChannels,
              onOpenInspector: () => {
                setSelectedNodeId(n.id);
                setActiveSideTab("inspector");
              },
              onOpenInspectorRoute: (branchId: string) => {
                setSelectedNodeId(n.id);
                setNodes((nds) =>
                  nds.map((node) =>
                    node.id === n.id && node.type === LANGGRAPH_CANVAS_NODE_STEP
                      ? {
                          ...node,
                          data: { ...node.data, activeBranchId: branchId },
                        }
                      : node,
                  ),
                );
                setActiveSideTab("inspector");
              },
              onSelectNode: () => {
                setSelectedNodeId(n.id);
              },
              onDeleteStep: () => {
                setNodes((nodes) => nodes.filter((node) => node.id !== n.id));
                setEdges((edges) =>
                  edges.filter(
                    (edge) => edge.source !== n.id && edge.target !== n.id,
                  ),
                );
                setSelectedNodeId((curr) => (curr === n.id ? null : curr));
              },
            },
          };
        }
        if (
          n.type === LANGGRAPH_CANVAS_NODE_AGENT_REF ||
          n.type === LANGGRAPH_CANVAS_NODE_NODE_REF
        ) {
          return {
            ...n,
            data: {
              ...n.data,
              onDeleteAgentRef: () => {
                setNodes((nodes) => nodes.filter((node) => node.id !== n.id));
                setEdges((edges) =>
                  edges.filter(
                    (edge) => edge.source !== n.id && edge.target !== n.id,
                  ),
                );
                setSelectedNodeId((curr) => (curr === n.id ? null : curr));
              },
            },
          };
        }
        const deleteSimpleNode = () => {
          setNodes((nodes) => nodes.filter((node) => node.id !== n.id));
          setEdges((edges) =>
            edges.filter(
              (edge) => edge.source !== n.id && edge.target !== n.id,
            ),
          );
          setSelectedNodeId((curr) => (curr === n.id ? null : curr));
        };
        if (n.type === LANGGRAPH_CANVAS_NODE_TYPES) {
          return { ...n, data: { ...n.data, onDeleteTypes: deleteSimpleNode } };
        }
        if (n.type === LANGGRAPH_CANVAS_NODE_TYPES_REF) {
          return { ...n, data: { ...n.data, onDeleteTypesRef: deleteSimpleNode } };
        }
        if (n.type === LANGGRAPH_CANVAS_NODE_TRANSFORMER) {
          return { ...n, data: { ...n.data, onDeleteTransformer: deleteSimpleNode } };
        }
        if (n.type === LANGGRAPH_CANVAS_NODE_TRANSFORMER_REF) {
          return { ...n, data: { ...n.data, onDeleteTransformerRef: deleteSimpleNode } };
        }
        if (n.type === LANGGRAPH_CANVAS_NODE_STATE_REDUCER_REF) {
          return { ...n, data: { ...n.data, onDeleteStateReducerRef: deleteSimpleNode } };
        }
        if (n.type === LANGGRAPH_CANVAS_NODE_LLM_REF) {
          return { ...n, data: { ...n.data, onDeleteLLMRef: deleteSimpleNode } };
        }
        if (n.type === LANGGRAPH_CANVAS_NODE_OUTPUT) {
          return { ...n, data: { ...n.data, onDeleteOutput: deleteSimpleNode } };
        }
        if (
          n.id === NODE_ID_CHECKPOINTER ||
          n.type === LANGGRAPH_CANVAS_NODE_MEMORY
        ) {
          return {
            ...n,
            type: LANGGRAPH_CANVAS_NODE_MEMORY,
            data: {
              ...n.data,
              label: "Graph Checkpointer",
              name: "Graph Checkpointer",
              enabled: Boolean(memoryConfig?.enabled),
              checkpointer: memoryConfig?.checkpointer || "postgres",
              checkpointerConnectionId: memoryConfig?.checkpointerNodeId,
              threadIdKey: "thread_id",
              threadIdSources,
              threadScope: memoryConfig?.threadScope || "session",
              autoSummarize: memoryConfig?.autoSummarize ?? true,
              onOpenMemoryTab: () => {
                setSelectedNodeId(n.id);
                setActiveSideTab("memory");
              },
              onOpenStartInputsTab: () => {
                setSelectedNodeId(NODE_ID_START);
                setActiveSideTab("inputs");
              },
              onToggleEnabled: (checked: boolean) => {
                setMemoryConfig?.((prev) => ({ ...prev, enabled: checked }));
              },
              onUpdateMemoryConfig: (changes: Partial<LangGraphMemoryConfig>) => {
                setMemoryConfig?.((prev) => ({ ...prev, ...changes }));
              },
            },
            deletable: false,
          };
        }
        return n;
      });

      // Filter out any legacy memory ref nodes
      updated = updated.filter((n) => n.type !== LANGGRAPH_CANVAS_NODE_MEMORY_REF);

      if (!hasStateGlobal) {
        const stateNode: StateGlobalNode = {
          id: NODE_ID_STATE_GLOBAL,
          type: LANGGRAPH_CANVAS_NODE_STATE_GLOBAL,
          position: { x: 100, y: 60 },
          data: {
            label: "Global Graph State",
            stateChannels,
            customReducers,
            onOpenStateTab: (channelIndex?: number) => {
              setSelectedNodeId(NODE_ID_STATE_GLOBAL);
              setActiveSideTab("state");
              setSelectedStateChannelIndex?.(
                typeof channelIndex === "number" ? channelIndex : null,
              );
              setStateFocusNonce?.((count) => count + 1);
            },
            onAddChannel: handleAddChannel,
            onUpdateChannel: handleUpdateChannel,
            onDeleteChannel: handleDeleteChannel,
            onDuplicateChannel: handleDuplicateChannel,
            onAddCustomReducer: handleAddCustomReducer,
            onUpdateCustomReducer: handleUpdateCustomReducer,
            onDeleteCustomReducer: handleDeleteCustomReducer,
          },
          deletable: false,
        };
        updated = [stateNode, ...updated];
      }

      const hasCheckpointer = updated.some(
        (n) => n.id === NODE_ID_CHECKPOINTER || n.type === LANGGRAPH_CANVAS_NODE_MEMORY,
      );

      if (!hasCheckpointer) {
        const stateNode = updated.find((n) => n.id === NODE_ID_STATE_GLOBAL);
        const checkpointerPos = {
          x: stateNode?.position?.x ?? 100,
          y: (stateNode?.position?.y ?? 60) + 240,
        };
        const checkpointerNode: MemoryNode = {
          id: NODE_ID_CHECKPOINTER,
          type: LANGGRAPH_CANVAS_NODE_MEMORY,
          position: checkpointerPos,
          data: {
            label: "Graph Checkpointer",
            name: "Graph Checkpointer",
            enabled: Boolean(memoryConfig?.enabled),
            checkpointer: memoryConfig?.checkpointer || "postgres",
            checkpointerConnectionId: memoryConfig?.checkpointerNodeId,
            threadIdKey: "thread_id",
            threadIdSources,
            threadScope: memoryConfig?.threadScope || "session",
            autoSummarize: memoryConfig?.autoSummarize ?? true,
            onOpenMemoryTab: () => {
              setSelectedNodeId(NODE_ID_CHECKPOINTER);
              setActiveSideTab("memory");
            },
            onOpenStartInputsTab: () => {
              setSelectedNodeId(NODE_ID_START);
              setActiveSideTab("inputs");
            },
            onToggleEnabled: (checked: boolean) => {
              setMemoryConfig?.((prev) => ({ ...prev, enabled: checked }));
            },
            onUpdateMemoryConfig: (changes: Partial<LangGraphMemoryConfig>) => {
              setMemoryConfig?.((prev) => ({ ...prev, ...changes }));
            },
          },
          deletable: false,
        };
        updated = [...updated, checkpointerNode];
      }

      // Clean up legacy memory edges without valid handles (avoid creating a new array reference if none exist)
      setEdges((edges) => {
        const hasLegacyMemoryEdge = edges.some(
          (edge) =>
            edge.targetHandle === HANDLE_MEMORY_IN ||
            edge.sourceHandle === HANDLE_MEMORY_OUT ||
            edge.source.startsWith("mem_") ||
            edge.source === NODE_ID_CHECKPOINTER,
        );
        if (!hasLegacyMemoryEdge) return edges;
        return edges.filter(
          (edge) =>
            edge.targetHandle !== HANDLE_MEMORY_IN &&
            edge.sourceHandle !== HANDLE_MEMORY_OUT &&
            !edge.source.startsWith("mem_") &&
            edge.source !== NODE_ID_CHECKPOINTER,
        );
      });

      return updated;
    });
  }, [
    inputChannels,
    stateChannels,
    customReducers,
    memoryConfig,
    setMemoryConfig,
    suggestedParams,
    connectedCallers,
    handleRefreshInputs,
    handleAddChannel,
    handleUpdateChannel,
    handleDeleteChannel,
    handleDuplicateChannel,
    handleAddCustomReducer,
    handleUpdateCustomReducer,
    handleDeleteCustomReducer,
    handleAddInputChannel,
    handleAddSuggestedChannel,
    handleUpdateInputChannel,
    handleDeleteInputChannel,
    handleAutoMapStateChannels,
    handleMapStateToInput,
    setNodes,
    setEdges,
    setSelectedNodeId,
    setActiveSideTab,
    setSelectedStateChannelIndex,
    setStateFocusNonce,
  ]);
}
