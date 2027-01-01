import React, { useCallback, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useMutation } from "convex/react";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import {
  ReactFlow,
  MiniMap,
  Panel,
  MarkerType,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { LayoutTemplate, AlertTriangle, ExternalLink, Plus, RotateCcw } from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { toast } from "sonner";
import type { BackendCanvasView, BackendNode } from "@/types/canvas";
import {
  useBackendCanvasStore,
  selectSchemaNodes,
  getCombinedCanvasNodes,
} from "@/lib/stores/backendCanvasStore";
import { useShallow } from "zustand/react/shallow";
import { useSidebarStore } from "@/lib/stores/sidebarStore";
import { AiPanel } from "../../../AiPanel";
import {
  checkCheckpointerTablesStatus,
  provisionDatabaseAndCheckpointerTables,
  provisionCheckpointerTables,
} from "./langgraph-canvas/utils/checkpointerTables";
import {
  useLangGraphAutoLayout,
  getLangGraphFlowNodes,
} from "../../../hooks/useAutoLayout";
import { useAutoLayoutShortcut } from "../../../hooks/useAutoLayoutShortcut";
import { useCanvasKeyboardZoom } from "../../../hooks/useCanvasKeyboardZoom";
import { CanvasControls } from "../../../ArchitectureView/CanvasControls";
import { useSmoothWheelZoom } from "../../../ArchitectureView/useSmoothWheelZoom";
import { useSmoothPan } from "../../../ArchitectureView/useSmoothPan";
import { langGraphCanvasNodeTypes } from "./langgraph-canvas/nodes";
import {
  StudioInspectorContext,
  type OpenStudioInspectorFn,
} from "./langgraph-canvas/nodes/shared/StudioNodePrimitives";
import { useLangGraphCanvasState } from "./langgraph-canvas/hooks/useLangGraphCanvasState";
import { useLangGraphGranularPersistence } from "./langgraph-canvas/hooks/useLangGraphGranularPersistence";
import { useProvisionCheckpointerToConvex } from "./langgraph-canvas/hooks/useProvisionCheckpointerToConvex";
import {
  StudioPersistenceProvider,
  type StudioPersistenceActions,
} from "./langgraph-canvas/context/StudioPersistenceContext";
import { LangGraphCanvasHeader } from "./langgraph-canvas/components/LangGraphCanvasHeader";
import { ToolsSidebar } from "./langgraph-canvas/components/ToolsSidebar";
import { InspectorSidebar } from "./langgraph-canvas/components/InspectorSidebar";
import { LangGraphReferenceEdge } from "./langgraph-canvas/components/LangGraphReferenceEdge";
import { LangGraphFlowEdge } from "./langgraph-canvas/components/LangGraphFlowEdge";
import { CompilerDialog } from "../../../compiler";
import { compileLangGraph } from "@/lib/compiler";
import { simulateLangGraphTestCase } from "@/lib/simulation/runtime";
import { useSimulationStore } from "@/lib/stores/simulationStore";
import {
  executeBrowserLangGraph,
  type BrowserExecutionResult,
} from "@/lib/simulation/browserLangGraphRunner";
import { mergeGlobalTransformerNodes } from "@/lib/simulation/transformerRuntime";
import type {
  CanvasNode,
  StepNode,
  SimulationTestCase,
  NodeDependencyItem,
} from "@workspace/canvas";
import type {
  LangGraphCanvasNode,
  LangGraphCanvasEdge,
} from "./langgraph-canvas/types";
import {
  getToolRefIds,
  getMiddlewareRefIds,
  HANDLE_LLM_IN,
  HANDLE_TOOL_IN,
  HANDLE_MIDDLEWARE_IN,
  HANDLE_MEMORY_IN,
  LANGGRAPH_CANVAS_NODE_AGENT_REF,
  LANGGRAPH_CANVAS_NODE_NODE_REF,
} from "./langgraph-canvas/constants";
import type { LangGraphStepConfig } from "@/types/canvas";

import { useConnectedRoutes } from "./LangGraphNode";
import { detectInfiniteLoops, type LoopWarning } from "./langgraph-canvas/utils/loopDetection";
import {
  validateGraphConnectivity,
  type GraphNodeError,
} from "./langgraph-canvas/utils/graphValidation";

const langGraphCanvasEdgeTypes = {
  "langgraph-reference": LangGraphReferenceEdge,
  "langgraph-flow": LangGraphFlowEdge,
};

const DEFAULT_EDGE_OPTIONS = {
  animated: true,
  style: { stroke: "#a1a1aa", strokeWidth: 2 },
  markerEnd: {
    type: MarkerType.ArrowClosed,
    width: 14,
    height: 14,
    color: "#a1a1aa",
  },
  interactionWidth: 20,
};

function haveNodeContentRefsChanged(
  prev: LangGraphCanvasNode[],
  next: LangGraphCanvasNode[],
): boolean {
  if (prev.length !== next.length) return true;
  for (let i = 0; i < prev.length; i++) {
    const a = prev[i]!;
    const b = next[i]!;
    if (a.id !== b.id || a.type !== b.type || a.data !== b.data) {
      return true;
    }
  }
  return false;
}

interface LangGraphStudioViewProps {
  node: BackendNode;
  onClose: () => void;
  projectId?: string;
}

export function LangGraphStudioView({
  node,
  onClose,
  projectId: propProjectId,
}: LangGraphStudioViewProps) {
  const params = useParams();
  const router = useRouter();
  const routeProjectId = (params?.projectId as string) || "";
  const projectId = propProjectId || routeProjectId;

  const handleOpenSchemaView = useCallback(() => {
    useBackendCanvasStore.getState().setView("schema");
    if (projectId) {
      router.push(`/project/${projectId}?view=schema`);
    }
  }, [projectId, router]);

  const terminalOpen = useSidebarStore((s) => s.terminalOpen);
  const toggleTerminal = useSidebarStore((s) => s.toggleTerminal);
  const terminalHeight = useSidebarStore((s) => s.terminalHeight);
  const aiPanelOpen = useSidebarStore((s) => s.aiPanelOpen);
  const setAiPanelOpen = useSidebarStore((s) => s.setAiPanelOpen);
  const langGraphToolsOpen = useSidebarStore((s) => s.langGraphToolsOpen);
  const langGraphInspectorOpen = useSidebarStore(
    (s) => s.langGraphInspectorOpen,
  );
  const handleAiSetView = useCallback((nextView: BackendCanvasView) => {
    useBackendCanvasStore.getState().setView(nextView);
  }, []);

  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const patchNodeData = useMutation(api.canvas.patchNodeData);
  const persistDiff = useLangGraphGranularPersistence(projectId, node.id);
  const {
    addNodeAndPersist,
    updateNodeAndPersist,
    addEdgeAndPersist,
    patchNodeEnvVars,
  } = useProvisionCheckpointerToConvex(projectId);
  const studioPersistenceValue = useMemo<StudioPersistenceActions>(
    () => ({
      addNode: addNodeAndPersist,
      updateNode: updateNodeAndPersist,
      addEdge: addEdgeAndPersist,
      patchNodeEnvVars,
    }),
    [addNodeAndPersist, addEdgeAndPersist, patchNodeEnvVars, updateNodeAndPersist],
  );
  const connectedRoutes = useConnectedRoutes(node.id);
  const customDependencies = useMemo<NodeDependencyItem[]>(
    () => (node.data.customDependencies as NodeDependencyItem[] | undefined) || [],
    [node.data.customDependencies],
  );
  const handleUpdateCustomDependencies = useCallback(
    (deps: NodeDependencyItem[]) => {
      updateNode(node.id, {
        data: {
          ...node.data,
          customDependencies: deps,
        },
      });
      if (projectId) {
        void patchNodeData({
          projectId: projectId as Id<"projects">,
          nodeId: node.id,
          patch: { customDependencies: deps },
        });
      }
    },
    [node.id, node.data, updateNode, projectId, patchNodeData],
  );
  const allTestCases = useSimulationStore((state) => state.testCases);
  const graphTestCases = useMemo(
    () => allTestCases.filter((testCase) => testCase.targetNodeId === node.id),
    [allTestCases, node.id],
  );

  const {
    nodes,
    setNodes,
    edges,
    setEdges,
    inputChannels,
    setInputChannels,
    stateChannels,
    setStateChannels,
    customReducers,
    handleAddCustomReducer,
    handleUpdateCustomReducer,
    handleDeleteCustomReducer,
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
    selectedTransformerData,
    selectedTransformerRefData,
    selectedTypesData,
    selectedTypesRefData,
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
  } = useLangGraphCanvasState({ node, updateNode, persistDiff, onClose });

  const handleSyncRouterBranchEdge = useCallback(
    (
      branchId: string,
      targetCanvasNodeId: string | null | undefined,
      edgeLabel?: string,
    ) => {
      if (!selectedNodeId) return;
      setEdges((prev) => {
        if (targetCanvasNodeId === undefined) {
          let changed = false;
          const next = prev.map((e) => {
            if (e.source === selectedNodeId && e.sourceHandle === branchId) {
              changed = true;
              return {
                ...e,
                ...(edgeLabel
                  ? {
                      label: edgeLabel,
                      labelStyle: {
                        fill: "#bae6fd",
                        fontSize: 10,
                        fontWeight: "bold",
                      },
                      labelBgStyle: { fill: "#0c4a6e", rx: 4, ry: 4 },
                    }
                  : { label: undefined }),
              };
            }
            return e;
          });
          return changed ? next : prev;
        }

        const remaining = prev.filter(
          (e) => !(e.source === selectedNodeId && e.sourceHandle === branchId),
        );
        if (targetCanvasNodeId === null) return remaining;

        const targetNode = nodes.find((n) => n.id === targetCanvasNodeId);
        const isRefTarget =
          targetNode?.type === LANGGRAPH_CANVAS_NODE_AGENT_REF ||
          targetNode?.type === LANGGRAPH_CANVAS_NODE_NODE_REF;

        const nextEdge: LangGraphCanvasEdge = {
          id: `edge_${selectedNodeId}_${branchId}_${targetCanvasNodeId}`,
          source: selectedNodeId,
          sourceHandle: branchId,
          target: targetCanvasNodeId,
          targetHandle: isRefTarget ? "target" : "in",
          animated: true,
          style: { stroke: "#38bdf8", strokeWidth: 2 },
          ...(edgeLabel
            ? {
                label: edgeLabel,
                labelStyle: {
                  fill: "#bae6fd",
                  fontSize: 10,
                  fontWeight: "bold",
                },
                labelBgStyle: { fill: "#0c4a6e", rx: 4, ry: 4 },
              }
            : {}),
        };
        return [...remaining, nextEdge];
      });
    },
    [selectedNodeId, nodes, setEdges],
  );

  const [outputMode, setOutputMode] = useState<"app" | "package">("app");

  const openNodeInspector = useCallback<OpenStudioInspectorFn>(
    (nodeId, tab) => {
      setSelectedNodeId(nodeId);
      if (tab) {
        setActiveSideTab(tab);
      } else if (nodeId === "START") {
        setActiveSideTab("inputs");
      } else if (nodeId === "STATE_GLOBAL") {
        setActiveSideTab("state");
        setSelectedStateChannelIndex(null);
        setStateFocusNonce((count) => count + 1);
      } else if (nodeId === "CHECKPOINTER" || nodeId === "MEMORY") {
        setActiveSideTab("memory");
      } else {
        setActiveSideTab("inspector");
      }
      setNodes((nds) =>
        nds.map((n) =>
          n.id === nodeId
            ? n.selected
              ? n
              : { ...n, selected: true }
            : n.selected
              ? { ...n, selected: false }
              : n,
        ),
      );
      setEdges((eds) =>
        eds.some((e) => e.selected)
          ? eds.map((e) => (e.selected ? { ...e, selected: false } : e))
          : eds,
      );
    },
    [setSelectedNodeId, setActiveSideTab, setNodes, setEdges],
  );

  const handleCloseInspector = useCallback(() => {
    setSelectedNodeId(null);
    setSelectedStateChannelIndex(null);
    setActiveSideTab("inspector");
    setNodes((nds) =>
      nds.some((n) => n.selected)
        ? nds.map((n) => (n.selected ? { ...n, selected: false } : n))
        : nds,
    );
    setEdges((eds) =>
      eds.some((e) => e.selected)
        ? eds.map((e) => (e.selected ? { ...e, selected: false } : e))
        : eds,
    );
  }, [setSelectedNodeId, setActiveSideTab, setNodes, setEdges]);

  const handleSelectionChange = useCallback(() => {
    // Selection on canvas does not auto-open InspectorSidebar (matches ArchitectureView).
  }, []);

  const { zoomIn } = useReactFlow();
  const containerRef = useRef<HTMLDivElement>(null);

  useSmoothWheelZoom({
    containerRef,
    minZoom: 0.01,
    maxZoom: 3,
  });

  useSmoothPan({
    containerRef,
  });

  const { handleLayout } = useLangGraphAutoLayout({
    nodes,
    edges,
    onNodesChange,
  });

  useAutoLayoutShortcut(
    useCallback(() => handleLayout("LR"), [handleLayout]),
  );

  // Preserve topology/data-derived outputs across pure node-drag/selection updates
  const prevTopologyNodesRef = useRef<LangGraphCanvasNode[]>([]);
  const stableTopologyNodes = useMemo(() => {
    if (!haveNodeContentRefsChanged(prevTopologyNodesRef.current, nodes)) {
      return prevTopologyNodesRef.current;
    }
    prevTopologyNodesRef.current = nodes;
    return nodes;
  }, [nodes]);

  const prevFlowNodesIdsKeyRef = useRef<string>("");
  const prevFlowNodesToFitRef = useRef<{ id: string }[]>([]);
  const flowNodesToFit = useMemo(() => {
    const flowNodes = getLangGraphFlowNodes(stableTopologyNodes, edges);
    const idsKey = flowNodes.map((n) => n.id).join("\0");
    if (idsKey === prevFlowNodesIdsKeyRef.current) {
      return prevFlowNodesToFitRef.current;
    }
    prevFlowNodesIdsKeyRef.current = idsKey;
    const next = flowNodes.map((n) => ({ id: n.id }));
    prevFlowNodesToFitRef.current = next;
    return next;
  }, [stableTopologyNodes, edges]);

  useCanvasKeyboardZoom({
    fitViewNodes: flowNodesToFit,
    padding: 0.2,
    maxZoom: 0.85,
  });

  const graphSteps = useMemo<LangGraphStepConfig[]>(
    () =>
      stableTopologyNodes
        .filter(
          (canvasNode): canvasNode is CanvasNode | StepNode =>
            canvasNode.type === "step" ||
            canvasNode.type === "langgraph_node" ||
            canvasNode.type === "langgraph_agent",
        )
        .map((canvasNode) => {
          if (canvasNode.type === "step") {
            const d = canvasNode.data;
            return {
              id: canvasNode.id,
              name: d.label || canvasNode.id,
              type: d.stepType || "llm_call",
              routerConfig: d.routerConfig,
              stateUpdates: d.stateUpdates,
              modelConfig: d.modelConfig,
              customCode: d.customCode,
            };
          }
          const d = canvasNode.data;
          const stepTypeVal = Reflect.get(d, "stepType");
          const labelStr = typeof d.label === "string" ? d.label : "";
          const rawName = Reflect.get(d, "name");
          const nameStr = typeof rawName === "string" ? rawName : "";
          return {
            id: canvasNode.id,
            name: labelStr || nameStr || canvasNode.id,
            type:
              typeof stepTypeVal === "string"
                ? (stepTypeVal as LangGraphStepConfig["type"])
                : "llm_call",
            routerConfig: Reflect.get(d, "routerConfig") as LangGraphStepConfig["routerConfig"],
            stateUpdates: d.stateUpdates,
            modelConfig: d.modelConfig,
            customCode: Reflect.get(d, "customCode") as LangGraphStepConfig["customCode"],
          };
        }),
    [stableTopologyNodes],
  );
  const graphPathEdges = useMemo(
    () =>
      edges.map((edge) => ({
        source: edge.source,
        sourceHandle: edge.sourceHandle,
        target: edge.target,
      })),
    [edges],
  );
  const graphNodeLabels = useMemo(
    () =>
      Object.fromEntries(
        stableTopologyNodes.map((canvasNode) => [
          canvasNode.id,
          (canvasNode.data as { label?: string }).label || canvasNode.id,
        ]),
      ),
    [stableTopologyNodes],
  );
  // Subscribe only to schema storage/entity nodes & DB edges so unrelated ArchitectureView edits don't re-render studio
  const schemaCanvasNodes = useBackendCanvasStore(
    useShallow((s) =>
      selectSchemaNodes(s).filter(
        (n) =>
          n.type === "database" ||
          n.type === "redis_instance" ||
          n.type === "entity" ||
          n.type === "redis_schema",
      ),
    ),
  );
  const schemaCanvasEdges = useBackendCanvasStore(
    useShallow((s) => s.edges.filter((e) => e.type === "database-connection")),
  );

  const checkpointerTablesStatus = useMemo(() => {
    return checkCheckpointerTablesStatus(
      schemaCanvasNodes,
      schemaCanvasEdges,
      memoryConfig?.enabled !== false,
      memoryConfig?.checkpointer || "memory",
      memoryConfig?.checkpointerNodeId,
    );
  }, [schemaCanvasNodes, schemaCanvasEdges, memoryConfig]);

  const hasStorageNodes = useMemo(() => {
    return !checkpointerTablesStatus.isMissingStorage;
  }, [checkpointerTablesStatus]);

  const checkpointerMissingError = useMemo(() => {
    if (!memoryConfig || memoryConfig.enabled === false || memoryConfig.checkpointer === "memory") return null;
    const isPg = memoryConfig.checkpointer === "postgres";
    const isRedis = memoryConfig.checkpointer === "redis";
    if (!isPg && !isRedis) return null;

    if (checkpointerTablesStatus.isMissingStorage) {
      return `No ${isPg ? "PostgreSQL database" : "Redis instance"} found in SchemaView. Please create one in SchemaView.`;
    }

    if (!checkpointerTablesStatus.isConfigured) {
      return `No ${isPg ? "PostgreSQL database" : "Redis instance"} linked from SchemaView. Please link one in the Memory tab.`;
    }

    if (!checkpointerTablesStatus.areTablesCreated) {
      return checkpointerTablesStatus.errorMessage || `Checkpointer tables are missing in SchemaView.`;
    }

    return null;
  }, [memoryConfig, checkpointerTablesStatus]);

  const handleCreateStudioCheckpointerTables = () => {
    const store = useBackendCanvasStore.getState();
    const currentEngine = memoryConfig?.checkpointer || "postgres";
    if (checkpointerTablesStatus.isMissingStorage || !checkpointerTablesStatus.configuredNodeId) {
      const result = provisionDatabaseAndCheckpointerTables({
        nodes: getCombinedCanvasNodes(store),
        edges: store.edges,
        addNode: addNodeAndPersist,
        updateNode: updateNodeAndPersist,
        addEdge: addEdgeAndPersist,
        checkpointerType: currentEngine,
      });

      if (result.configuredNodeId) {
        setMemoryConfig({ ...memoryConfig, checkpointerNodeId: result.configuredNodeId });
        toast.success(
          `Created ${currentEngine === "redis" ? "Redis instance" : "PostgreSQL database"} and ${result.createdCount} checkpointer tables in SchemaView!`,
        );
      }
      return;
    }

    const created = provisionCheckpointerTables({
      linkedNodeId: checkpointerTablesStatus.configuredNodeId,
      checkpointerType: currentEngine,
      nodes: getCombinedCanvasNodes(store),
      edges: store.edges,
      addNode: addNodeAndPersist,
      updateNode: updateNodeAndPersist,
      addEdge: addEdgeAndPersist,
    });

    if (created > 0) {
      toast.success(
        `Created ${created} LangGraph checkpointer ${currentEngine === "postgres" ? "table" : "schema"}${created > 1 ? "s" : ""} in SchemaView!`,
      );
    } else {
      toast.info("All LangGraph checkpointer tables already exist in SchemaView.");
    }
  };

  const loopWarnings = useMemo(() => {
    return detectInfiniteLoops({ nodes: stableTopologyNodes, edges });
  }, [stableTopologyNodes, edges]);

  const graphErrorsMap = useMemo(() => {
    return validateGraphConnectivity({ nodes: stableTopologyNodes, edges });
  }, [stableTopologyNodes, edges]);

  const graphErrorList = useMemo(
    () => Array.from(graphErrorsMap.values()),
    [graphErrorsMap],
  );

  const simulationStatus = useSimulationStore((s) => s.status);
  const clearSimulation = useSimulationStore((s) => s.clear);
  const activeNodeIds = useSimulationStore((s) => s.activeNodeIds);
  const activeEdgeIds = useSimulationStore((s) => s.activeEdgeIds);
  const currentNodeId = useSimulationStore((s) => s.currentNodeId);
  const currentEdgeId = useSimulationStore((s) => s.currentEdgeId);

  const selectedNodeIdsKey = useMemo(
    () =>
      nodes
        .filter((n) => n.selected)
        .map((n) => n.id)
        .join("\0"),
    [nodes],
  );

  const nodeXKey = useMemo(
    () =>
      nodes
        .map((n) => `${n.id}:${n.type}:${Math.round(n.position.x)}`)
        .join("\0"),
    [nodes],
  );

  const RESOURCE_WIRING_SOURCE_TYPES = useMemo(
    () =>
      new Set([
        "langgraph_llm",
        "langgraph_llm_ref",
        "langgraph_tool",
        "langgraph_tool_ref",
        "langgraph_middleware",
        "langgraph_middleware_ref",
        "langgraph_memory",
        "langgraph_memory_ref",
        "langgraph_types_ref",
        "langgraph_state_reducer_ref",
        "langgraph_transformer_ref",
        "state_global",
        "database",
        "redis_instance",
        "entity",
        "redis_schema",
      ]),
    [],
  );

  const isResourceWiringEdge = useCallback(
    (edge: LangGraphCanvasEdge, nodeTypeMap?: Map<string, string>) => {
      if (
        edge.targetHandle === HANDLE_LLM_IN ||
        edge.targetHandle === HANDLE_TOOL_IN ||
        edge.targetHandle === HANDLE_MIDDLEWARE_IN ||
        edge.targetHandle === HANDLE_MEMORY_IN
      ) {
        return true;
      }
      if (
        edge.source.startsWith("llm_") ||
        edge.source.startsWith("tool_") ||
        edge.source.startsWith("mw_") ||
        edge.source.startsWith("mem_") ||
        edge.source.startsWith("db_") ||
        edge.source.startsWith("state_")
      ) {
        return true;
      }
      const srcType = nodeTypeMap?.get(edge.source);
      return Boolean(srcType && RESOURCE_WIRING_SOURCE_TYPES.has(srcType));
    },
    [RESOURCE_WIRING_SOURCE_TYPES],
  );

  const { backEdgeLaneMap, nodeTypeMap } = useMemo(() => {
    const xMap = new Map<string, number>();
    const typeMap = new Map<string, string>();
    for (const part of nodeXKey ? nodeXKey.split("\0") : []) {
      const lastSep = part.lastIndexOf(":");
      const prevSep = lastSep > 0 ? part.lastIndexOf(":", lastSep - 1) : -1;
      if (prevSep > 0 && lastSep > prevSep) {
        const id = part.slice(0, prevSep);
        const type = part.slice(prevSep + 1, lastSep);
        const x = Number(part.slice(lastSep + 1));
        xMap.set(id, x);
        typeMap.set(id, type);
      }
    }

    const backEdges: Array<{ id: string; span: number }> = [];
    for (const edge of edges) {
      if (edge.type === "langgraph-reference") continue;
      if (isResourceWiringEdge(edge, typeMap)) continue;
      const sx = xMap.get(edge.source);
      const tx = xMap.get(edge.target);
      if (
        edge.source === edge.target ||
        (sx !== undefined && tx !== undefined && sx > tx + 24)
      ) {
        backEdges.push({
          id: edge.id,
          span: sx !== undefined && tx !== undefined ? Math.abs(sx - tx) : 0,
        });
      }
    }

    // Shorter inner loops sit closest to the nodes; wider loops nest underneath
    backEdges.sort((a, b) => a.span - b.span || a.id.localeCompare(b.id));
    const laneMap = new Map<string, number>();
    backEdges.forEach((b, idx) => laneMap.set(b.id, idx));
    return { backEdgeLaneMap: laneMap, nodeTypeMap: typeMap };
  }, [edges, nodeXKey, isResourceWiringEdge]);

  const displayEdges = useMemo(() => {
    const selectedSet = new Set(
      selectedNodeIdsKey ? selectedNodeIdsKey.split("\0") : [],
    );
    const activeEdgeSet = new Set(activeEdgeIds);

    return edges.map((edge) => {
      if (edge.type === "langgraph-reference") {
        const isConnectedToSelected = Boolean(
          selectedNodeId &&
          (edge.source === selectedNodeId || edge.target === selectedNodeId),
        );
        const isNodeSelected = Boolean(
          selectedSet.has(edge.source) ||
          selectedSet.has(edge.target) ||
          isConnectedToSelected ||
          edge.selected,
        );

        return {
          ...edge,
          hidden: !isNodeSelected,
          data: {
            ...edge.data,
            isActive: isNodeSelected,
          },
        };
      }

      const isCurrent = currentEdgeId === edge.id;
      const isActive = activeEdgeSet.has(edge.id);
      const isSelected = Boolean(edge.selected);
      const loopLaneIndex = backEdgeLaneMap.get(edge.id);
      const isBackEdge = loopLaneIndex !== undefined;
      const strokeColor = isCurrent
        ? "#38bdf8"
        : isActive
          ? "#818cf8"
          : isSelected
            ? "#38bdf8"
            : isBackEdge
              ? "#818cf8"
              : edge.style?.stroke || "#a1a1aa";

      return {
        ...edge,
        type: isResourceWiringEdge(edge, nodeTypeMap) ? edge.type : "langgraph-flow",
        animated: edge.animated !== undefined ? edge.animated : true,
        data: isBackEdge ? { ...edge.data, loopLaneIndex } : edge.data,
        style: {
          ...edge.style,
          stroke: strokeColor,
          strokeWidth: isCurrent
            ? 3.5
            : isActive
              ? 2.5
              : isSelected
                ? 3
                : edge.style?.strokeWidth || 2,
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 14,
          height: 14,
          color: strokeColor,
        },
      };
    });
  }, [
    edges,
    selectedNodeId,
    selectedNodeIdsKey,
    activeEdgeIds,
    currentEdgeId,
    backEdgeLaneMap,
    nodeTypeMap,
    isResourceWiringEdge,
  ]);

  const displayNodeCacheRef = useRef(
    new WeakMap<
      LangGraphCanvasNode,
      {
        isSelected: boolean;
        isCurrent: boolean;
        isActive: boolean;
        loopWarning: LoopWarning | undefined;
        graphError: GraphNodeError | undefined;
        result: LangGraphCanvasNode;
      }
    >(),
  );

  const displayNodes = useMemo(() => {
    // Build a map of nodeId -> loopWarning
    const loopWarningMap = new Map<string, LoopWarning>();
    for (const warning of loopWarnings) {
      for (const id of warning.cycleNodeIds) {
        if (!loopWarningMap.has(id)) {
          loopWarningMap.set(id, warning);
        }
      }
    }

    // Also associate warning with any AgentRef node that links to a master node in the cycle
    for (const node of nodes) {
      if (
        node.type === "langgraph_agent_ref" ||
        node.type === "langgraph_node_ref"
      ) {
        const refData = node.data as { agentRef?: string; nodeRef?: string } | undefined;
        const targetMasterId = refData?.agentRef || refData?.nodeRef;
        if (targetMasterId && loopWarningMap.has(targetMasterId) && !loopWarningMap.has(node.id)) {
          loopWarningMap.set(node.id, loopWarningMap.get(targetMasterId)!);
        }
      }
    }

    const activeNodeSet = new Set(activeNodeIds);
    const cache = displayNodeCacheRef.current;

    return nodes.map((n) => {
      const isSelected = Boolean(
        n.selected || (selectedNodeId && n.id === selectedNodeId),
      );
      const isCurrent = currentNodeId === n.id;
      const isActive = activeNodeSet.has(n.id);
      const loopWarning = loopWarningMap.get(n.id);
      const graphError = graphErrorsMap.get(n.id);

      const cached = cache.get(n);
      if (
        cached &&
        cached.isSelected === isSelected &&
        cached.isCurrent === isCurrent &&
        cached.isActive === isActive &&
        cached.loopWarning === loopWarning &&
        cached.graphError === graphError
      ) {
        return cached.result;
      }

      const isLoopNode = Boolean(loopWarning);
      const baseRounded = "rounded-xl";

      const existingLoopWarning = (n.data as Record<string, unknown> | undefined)?.loopWarning;
      const existingGraphError = (n.data as Record<string, unknown> | undefined)?.graphError;
      const nextData =
        loopWarning === undefined &&
        existingLoopWarning === undefined &&
        graphError === undefined &&
        existingGraphError === undefined
          ? n.data
          : {
            ...n.data,
            loopWarning,
            graphError,
          };

      const existingClass = n.className || "";
      const result = (!isCurrent && !isActive
        ? {
          ...n,
          selected: isSelected,
          data: nextData,
          className: `${existingClass} ${baseRounded} ${isLoopNode && (n.type === "langgraph_agent_ref" || n.type === "langgraph_node_ref")
            ? "ring-2 ring-amber-500/80 shadow-[0_0_15px_rgba(245,158,11,0.25)]"
            : ""
            }`,
        }
        : {
          ...n,
          selected: isSelected,
          data: nextData,
          className: `${existingClass} ${baseRounded} ${isCurrent
            ? "ring-2 ring-sky-500 ring-offset-2 ring-offset-background shadow-lg shadow-sky-500/40 transition-all duration-200"
            : "ring-2 ring-emerald-500/60 transition-all duration-200"
            }`,
        }) as LangGraphCanvasNode;

      cache.set(n, { isSelected, isCurrent, isActive, loopWarning, graphError, result });
      return result;
    });
  }, [nodes, activeNodeIds, currentNodeId, loopWarnings, graphErrorsMap, selectedNodeId]);

  const runGraphTestCase = async (testCase: SimulationTestCase) => {
    // If the test case has explicit mock overrides configured, simulate with those mocks.
    // Otherwise, execute using the real in-browser execution runner!
    const hasCustomMocks = testCase.mocks && Object.keys(testCase.mocks).length > 0;
    if (!hasCustomMocks) {
      const combinedInputs: Record<string, boolean | number | string | null | undefined> = {};
      if (testCase.initialState) {
        Object.assign(combinedInputs, testCase.initialState);
      }
      if (testCase.request?.body && typeof testCase.request.body === "object") {
        Object.assign(combinedInputs, testCase.request.body);
      }

      const executionNodes = mergeGlobalTransformerNodes(
        nodes,
        useBackendCanvasStore.getState().nodes,
      );

      let execResult: BrowserExecutionResult | undefined;
      try {
        const response = await fetch("/api/langgraph/execute", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            nodes: executionNodes,
            edges,
            stateChannels,
            inputChannels,
            memoryConfig,
            inputValues: combinedInputs,
            threadId: `test-${testCase.id}`,
            provider: "groq",
            modelName: "openai/gpt-oss-120b",
          }),
        });
        if (response.ok) {
          execResult = await response.json();
        }
      } catch {
        // fallback to in-browser execution
      }

      if (!execResult) {
        execResult = await executeBrowserLangGraph({
          nodes: executionNodes as LangGraphCanvasNode[],
          edges,
          stateChannels,
          inputChannels,
          memoryConfig,
          inputValues: combinedInputs,
          threadId: `test-${testCase.id}`,
          provider: "groq",
          modelName: "openai/gpt-oss-120b",
        });
      }

      const assertions = [
        {
          name: "execution error check",
          passed: !execResult.error,
          detail: execResult.error,
        },
        {
          name: "expected status",
          passed:
            testCase.expectedStatus === undefined ||
            testCase.expectedStatus === (execResult.error ? 500 : 200),
          detail:
            testCase.expectedStatus === undefined
              ? undefined
              : `Expected ${testCase.expectedStatus}, received ${execResult.error ? 500 : 200}`,
        },
        {
          name: "expected graph path",
          passed:
            testCase.expectedPath === undefined ||
            JSON.stringify(testCase.expectedPath) ===
            JSON.stringify(execResult.visitedNodes),
          detail:
            testCase.expectedPath === undefined
              ? undefined
              : `Expected ${JSON.stringify(testCase.expectedPath)}, received ${JSON.stringify(execResult.visitedNodes)}`,
        },
      ];

      const passed = assertions.every((a) => a.passed);
      const res = {
        status: execResult.error ? 500 : 200,
        statusText: execResult.error ? "Execution Failed" : "OK",
        headers: { "x-runtime": "browser-real" },
        body: execResult.finalState,
        trace: execResult.trace,
        testCaseId: testCase.id,
        testCaseName: testCase.name,
        assertions,
      };
      useSimulationStore.getState().start(res.trace);
      return res;
    }

    const graphEdges = edges
      .filter(
        (edge) =>
          edge.source !== "STATE_GLOBAL" && edge.target !== "STATE_GLOBAL",
      )
      .map((edge) => ({
        id: edge.id,
        source: edge.source,
        sourceHandle: edge.sourceHandle,
        targets: [
          {
            id: edge.target,
            kind: edge.target === "END" ? ("end" as const) : ("step" as const),
            targetHandle: edge.targetHandle,
          },
        ],
      }));
    const result = await simulateLangGraphTestCase({
      graph: { ...node, data: { ...node.data, graphSteps, graphEdges } },
      testCase,
    });
    useSimulationStore.getState().start(result.trace);
    return result;
  };

  const fitViewOptions = useMemo(
    () => ({
      padding: 0.2,
      maxZoom: 0.85,
      nodes: flowNodesToFit.length > 0 ? flowNodesToFit : undefined,
    }),
    [flowNodesToFit],
  );

  const handleBeforeDelete = useCallback(async () => {
    // ReactFlow should not delete any nodes or edges via uncontrolled keypress.
    // Intentional deletion is handled cleanly by handleDeleteSelected on explicit Delete key.
    return false;
  }, []);

  const handleEdgeClick = useCallback(
    (_: React.MouseEvent, edge: LangGraphCanvasEdge) => {
      setEdges((eds) =>
        eds.some((e) => (e.id === edge.id ? !e.selected : Boolean(e.selected)))
          ? eds.map((e) => ({ ...e, selected: e.id === edge.id }))
          : eds,
      );
    },
    [setEdges],
  );

  const handleNodeClick = useCallback(
    (_: React.MouseEvent, _n: LangGraphCanvasNode) => {
      setEdges((eds) =>
        eds.some((e) => e.selected)
          ? eds.map((e) => (e.selected ? { ...e, selected: false } : e))
          : eds,
      );
    },
    [setEdges],
  );

  const handleNodeDoubleClick = useCallback(
    (_: React.MouseEvent, n: LangGraphCanvasNode) => {
      if (
        n.type === "langgraph_llm_ref" ||
        n.type === "langgraph_tool_ref" ||
        n.type === "langgraph_middleware_ref" ||
        n.type === "langgraph_agent_ref" ||
        n.type === "langgraph_node_ref"
      ) {
        const refData = n.data as {
          llmRef?: string;
          toolRef?: string;
          toolRefs?: string[];
          middlewareRef?: string;
          middlewareRefs?: string[];
          agentRef?: string;
          nodeRef?: string;
        };
        const targetId =
          refData.llmRef ||
          getToolRefIds(refData)[0] ||
          getMiddlewareRefIds(refData)[0] ||
          refData.agentRef ||
          refData.nodeRef;
        if (targetId) {
          openNodeInspector(targetId);
        }
        return;
      }
      if (n.type === "langgraph_state_reducer_ref") {
        openNodeInspector("STATE_GLOBAL", "state");
        return;
      }
      if (n.type === "end" || n.type === "port") {
        return;
      }
      openNodeInspector(n.id);
    },
    [openNodeInspector],
  );

  const handlePaneClick = useCallback(() => {
    setEdges((eds) =>
      eds.some((e) => e.selected)
        ? eds.map((e) => (e.selected ? { ...e, selected: false } : e))
        : eds,
    );
  }, [setEdges]);

  const handlePaneDoubleClick = useCallback(
    (event: React.MouseEvent) => {
      if (
        event.target instanceof HTMLElement &&
        event.target.classList.contains("react-flow__pane")
      ) {
        zoomIn({ duration: 300 });
      }
    },
    [zoomIn],
  );

  const controlsAndMinimapStyle = useMemo(
    () => ({
      bottom: terminalOpen ? `${terminalHeight + 14}px` : "16px",
      transition: "bottom 0.2s cubic-bezier(0.16,1,0.3,1)",
    }),
    [terminalOpen, terminalHeight],
  );

  return (
    <StudioPersistenceProvider value={studioPersistenceValue}>
      <div
        className="flex flex-col h-screen w-screen bg-background text-foreground outline-none overflow-hidden"
      tabIndex={0}
      onKeyDown={(e) => {
        const activeEl =
          typeof document !== "undefined" && document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        const targetEl = e.target instanceof HTMLElement ? e.target : null;

        const isInputTarget = (el: Element | null) => {
          if (!el) return false;
          const isContentEditable = el instanceof HTMLElement ? el.isContentEditable : false;
          return (
            el.tagName === "INPUT" ||
            el.tagName === "TEXTAREA" ||
            el.tagName === "SELECT" ||
            isContentEditable ||
            Boolean(
              el.closest(
                "input, textarea, select, [contenteditable='true'], [role='textbox'], [role='combobox'], [data-inspector], .inspector-sidebar, .nodrag, .nowheel, .nopan, .nokey"
              )
            )
          );
        };

        const isEditingInput = isInputTarget(targetEl) || isInputTarget(activeEl);

        if (e.key === "Escape") {
          e.preventDefault();
          if (targetEl) {
            targetEl.blur();
          }
          if (selectedNodeId) {
            handleCloseInspector();
          }
          return;
        }

        // Never delete nodes with Backspace (which is used for editing text)
        if (e.key === "Backspace") {
          return;
        }

        if (isEditingInput) {
          return;
        }

        // Only delete nodes with dedicated Delete key, never Backspace which is used for editing text
        if (e.key === "Delete") {
          e.preventDefault();
          handleDeleteSelected();
        }
      }}
    >
      {/* Header */}
      <LangGraphCanvasHeader
        label={node.data.label}
        onUpdateLabel={(newLabel) => {
          updateNode(node.id, { data: { ...node.data, label: newLabel } });
          if (projectId) {
            void patchNodeData({
              projectId: projectId as Id<"projects">,
              nodeId: node.id,
              patch: { label: newLabel },
            });
          }
        }}
        onSave={handleSave}
        onClose={onClose}
        onAutoLayout={(dir) => handleLayout(dir || "LR")}
        onCompile={() => setShowCompileModal(true)}
        saveStatus={saveStatus}
        terminalOpen={terminalOpen}
        onToggleTerminal={toggleTerminal}
      />

      {/* Graph Connectivity Error Banner */}
      {graphErrorList.length > 0 && (
        <div className="bg-destructive/15 border-b border-destructive/30 px-4 py-1.5 flex items-center justify-between text-xs text-destructive font-medium backdrop-blur-sm z-20">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="truncate">
              {graphErrorList.length === 1
                ? `Invalid graph: "${graphNodeLabels[graphErrorList[0]!.nodeId] || graphErrorList[0]!.nodeId}" — ${graphErrorList[0]!.message}`
                : `Invalid graph: ${graphErrorList.length} agent/step nodes are disconnected or unreachable between START and END.`}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {graphErrorList.slice(0, 3).map((err) => (
              <Button
                key={err.nodeId}
                size="sm"
                variant="outline"
                className="h-6 text-[11px] px-2 py-0 border-destructive/40 text-destructive hover:bg-destructive/20 cursor-pointer"
                onClick={() => openNodeInspector(err.nodeId)}
                title={err.message}
              >
                {graphNodeLabels[err.nodeId] || err.nodeId}
              </Button>
            ))}
          </div>
        </div>
      )}

      {/* Checkpointer Configuration Warning Banner */}
      {checkpointerMissingError && (
        <div className="bg-destructive/15 border-b border-destructive/30 px-4 py-2 flex items-center justify-between text-xs text-destructive font-medium backdrop-blur-sm z-20">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{checkpointerMissingError}</span>
          </div>
          <div className="flex items-center gap-2">
            {!checkpointerTablesStatus.areTablesCreated && (
              <Button
                size="sm"
                variant="destructive"
                className="h-6 text-[11px] px-2.5 py-0 gap-1 font-bold cursor-pointer"
                onClick={handleCreateStudioCheckpointerTables}
              >
                <Plus className="w-3 h-3" />
                <span>
                  {checkpointerTablesStatus.isMissingStorage
                    ? `Create DB & Tables`
                    : `Create Tables`}
                </span>
              </Button>
            )}
            {hasStorageNodes && (
              <Button
                size="sm"
                variant="outline"
                className="h-6 text-[11px] px-2.5 py-0 border-destructive/40 text-destructive hover:bg-destructive/20"
                onClick={() => {
                  setSelectedNodeId("CHECKPOINTER");
                  setActiveSideTab("memory");
                }}
              >
                Configure Memory
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              className="h-6 text-[11px] px-2.5 py-0 border-destructive/40 text-destructive hover:bg-destructive/20 gap-1.5"
              onClick={handleOpenSchemaView}
            >
              <span>Open Schema View</span>
              <ExternalLink className="w-3 h-3" />
            </Button>
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        {/* Left Inspector Sidebar (Config Sidebar) */}
        <InspectorSidebar
          selectedNodeId={selectedNodeId}
          onClose={handleCloseInspector}
          activeSideTab={activeSideTab}
          setActiveSideTab={setActiveSideTab}
          selectedStepData={selectedStepData}
          selectedLLMData={selectedLLMData}
          selectedToolData={selectedToolData}
          selectedMiddlewareData={selectedMiddlewareData}
          selectedAgentData={selectedAgentData}
          selectedMemoryData={selectedMemoryData}
          selectedOutputData={selectedOutputData}
          selectedStartData={selectedStartData}
          graphNodeId={node.id}
          graphSteps={graphSteps}
          graphEdges={graphPathEdges}
          graphNodeLabels={graphNodeLabels}
          onRunTestCase={runGraphTestCase}
          availableLLMNodes={availableLLMNodes}
          availableToolNodes={availableToolNodes}
          availableMiddlewareNodes={availableMiddlewareNodes}
          availableMemoryNodes={availableMemoryNodes}
          connectedRoutes={connectedRoutes}
          masterToolNodes={masterToolNodes}
          masterMiddlewareNodes={masterMiddlewareNodes}
          onSelectLLM={(llmId) =>
            selectedNodeId && handleSelectLLMForAgent(selectedNodeId, llmId)
          }
          onToggleTool={(toolId, connect) =>
            selectedNodeId &&
            handleToggleToolForAgent(selectedNodeId, toolId, connect)
          }
          onAddToolRef={(masterToolId) =>
            selectedNodeId &&
            handleAddToolRefForAgent(selectedNodeId, masterToolId)
          }
          onRemoveToolRef={(toolRefId, masterToolId) =>
            handleRemoveToolRefForAgent(toolRefId, masterToolId)
          }
          onToggleMiddleware={(mwId, connect) =>
            selectedNodeId &&
            handleToggleMiddlewareForAgent(selectedNodeId, mwId, connect)
          }
          onAddMiddlewareRef={(masterMwId) =>
            selectedNodeId &&
            handleAddMiddlewareRefForAgent(selectedNodeId, masterMwId)
          }
          onRemoveMiddlewareRef={(mwRefId, masterMwId) =>
            handleRemoveMiddlewareRefForAgent(mwRefId, masterMwId)
          }
          onToggleMemory={(memId, connect) =>
            selectedNodeId &&
            handleToggleMemoryForAgent(selectedNodeId, memId, connect)
          }
          onDeleteStep={handleDeleteStep}
          onUpdateStep={updateSelectedStep}
          onSyncRouterBranchEdge={handleSyncRouterBranchEdge}
          onUpdateLLM={updateSelectedLLM}
          onUpdateTool={updateSelectedTool}
          onUpdateMiddleware={updateSelectedMiddleware}
          onUpdateAgent={updateSelectedAgent}
          onUpdateMemory={updateSelectedMemory}
          onUpdateOutput={updateSelectedOutput}
          selectedTransformerData={selectedTransformerData}
          selectedTransformerRefData={selectedTransformerRefData}
          selectedTypesData={selectedTypesData}
          selectedTypesRefData={selectedTypesRefData}
          onUpdateTransformer={updateSelectedTransformer}
          onUpdateTypes={updateSelectedTypes}
          onUpdateTypesRef={updateSelectedTypesRef}
          onSelectNode={(nodeId) => setSelectedNodeId(nodeId)}
          inputChannels={inputChannels}
          setInputChannels={setInputChannels}
          stateChannels={stateChannels}
          setStateChannels={setStateChannels}
          selectedStateChannelIndex={selectedStateChannelIndex}
          onSelectStateChannelIndex={setSelectedStateChannelIndex}
          stateFocusNonce={stateFocusNonce}
          customReducers={customReducers}
          customDependencies={customDependencies}
          onUpdateCustomDependencies={handleUpdateCustomDependencies}
          onAddCustomReducer={handleAddCustomReducer}
          onUpdateCustomReducer={handleUpdateCustomReducer}
          onDeleteCustomReducer={handleDeleteCustomReducer}
          memoryConfig={memoryConfig}
          setMemoryConfig={setMemoryConfig}
          suggestedParams={suggestedParams}
          connectedCallers={connectedCallers}
          onRefreshInputs={handleRefreshInputs}
          nodes={nodes}
          edges={edges}
          graphLabel={node.data.label}
        />

        {/* Left Sidebar Tools (collapsable, hidden when InspectorSidebar is open) */}
        <ToolsSidebar
          onAddStep={handleAddStep}
          hidden={langGraphInspectorOpen}
        />

        {/* Center Canvas */}
        <StudioInspectorContext.Provider value={openNodeInspector}>
          <div ref={containerRef} className="flex-1 min-w-0 relative bg-muted/20">
            <ReactFlow
              nodes={displayNodes}
              edges={displayEdges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              isValidConnection={isValidConnection}
              nodeTypes={langGraphCanvasNodeTypes}
              edgeTypes={langGraphCanvasEdgeTypes}
              deleteKeyCode={null}
              onBeforeDelete={handleBeforeDelete}
              edgesReconnectable={true}
              edgesFocusable={true}
              elementsSelectable={true}
              minZoom={0.01}
              maxZoom={3}
              panOnDrag={false}
              zoomOnScroll={false}
              zoomOnPinch={false}
              zoomOnDoubleClick={false}
              onDoubleClick={handlePaneDoubleClick}
              onEdgeClick={handleEdgeClick}
              onNodeClick={handleNodeClick}
              onNodeDoubleClick={handleNodeDoubleClick}
              onPaneClick={handlePaneClick}
              onSelectionChange={handleSelectionChange}
              fitView
              fitViewOptions={fitViewOptions}
              defaultEdgeOptions={DEFAULT_EDGE_OPTIONS}
            >
            <CanvasControls
              minZoom={0.01}
              maxZoom={3}
              flowNodesToFit={flowNodesToFit}
              style={controlsAndMinimapStyle}
            />
            <MiniMap
              position="bottom-right"
              style={controlsAndMinimapStyle}
            />
            <Panel
              position="top-left"
              style={{
                left:
                  !langGraphInspectorOpen && !langGraphToolsOpen
                    ? "100px"
                    : undefined,
              }}
              className="flex items-center gap-1 p-1 rounded-xl bg-sidebar/95 backdrop-blur-md border border-sidebar-border shadow-lg transition-[left] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
            >
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2.5 text-xs text-sidebar-foreground hover:bg-sidebar-accent gap-1.5"
                onClick={() => handleLayout("LR")}
                title="Auto Layout Left to Right (Shift + A)"
              >
                <LayoutTemplate className="w-3.5 h-3.5 text-primary" />
                <span>Auto layout</span>
                <kbd className="hidden sm:inline-flex items-center text-[10px] font-mono font-medium text-muted-foreground/80 bg-sidebar-accent/80 border border-sidebar-border px-1 py-0.5 rounded leading-none ml-0.5">
                  ⇧A
                </kbd>
              </Button>
              {simulationStatus !== "idle" && (
                <>
                  <div className="w-px h-4 bg-sidebar-border mx-0.5" />
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2.5 text-xs text-amber-500 hover:text-amber-400 hover:bg-amber-500/10 gap-1.5"
                    onClick={clearSimulation}
                    title="Reset simulation and restore canvas view"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset simulation</span>
                  </Button>
                </>
              )}
            </Panel>
          </ReactFlow>
        </div>
        </StudioInspectorContext.Provider>

        {/* Right AI Architect Panel */}
        {projectId && (
          <AiPanel
            projectId={projectId}
            isOpen={aiPanelOpen}
            onClose={() => setAiPanelOpen(false)}
            setView={handleAiSetView}
          />
        )}
      </div>

      {/* Compiled Code Dialog */}
      <CompilerDialog
        open={showCompileModal}
        onOpenChange={setShowCompileModal}
        projectName={node.data.label || "LangGraph Agent Project"}
        overrideTitle={`${node.data.label || "LangGraph Agent"} Compiler Engine`}
        outputMode={outputMode}
        onOutputModeChange={setOutputMode}
        overrideFiles={useMemo(() => {
          if (!showCompileModal) return [];
          return compileLangGraph({
            graphLabel: node.data.label || "LangGraph Agent",
            stateChannels,
            inputChannels,
            nodes,
            edges,
            memoryConfig,
            testCases: graphTestCases,
            outputMode,
            customDependencies,
          });
        }, [
          showCompileModal,
          node.data.label,
          stateChannels,
          inputChannels,
          nodes,
          edges,
          memoryConfig,
          graphTestCases,
          outputMode,
          customDependencies,
        ])}
      />
      </div>
    </StudioPersistenceProvider>
  );
}
