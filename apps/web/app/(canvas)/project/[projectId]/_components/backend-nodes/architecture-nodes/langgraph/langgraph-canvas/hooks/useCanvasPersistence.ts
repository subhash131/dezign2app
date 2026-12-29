import { useState, useCallback, useEffect, useRef } from "react";
import { toast } from "sonner";
import {
  type BackendNode,
  type LangGraphStateChannel,
  type LangGraphInputChannel,
  type LangGraphMemoryConfig,
  type LangGraphCustomReducer,
  type LangGraphCanvasNode,
  type LangGraphCanvasEdge,
  ensureLangGraphDataReachability,
} from "@workspace/canvas";
import {
  DEFAULT_LANGGRAPH_INPUT_CHANNELS,
  DEFAULT_LANGGRAPH_STATE_CHANNELS,
  DEFAULT_LANGGRAPH_MEMORY_CONFIG,
} from "@workspace/canvas/constants";
import { buildGraphData as buildGraphDataUtil } from "./utils/serializer";

interface UseCanvasPersistenceProps {
  node: BackendNode;
  updateNode: (id: string, changes: Partial<BackendNode>) => void;
  persistDiff?: (
    prevData: BackendNode["data"],
    nextData: BackendNode["data"],
  ) => void | Promise<void>;
  onClose: () => void;
  nodes: LangGraphCanvasNode[];
  edges: LangGraphCanvasEdge[];
  inputChannels: LangGraphInputChannel[];
  stateChannels: LangGraphStateChannel[];
  customReducers?: LangGraphCustomReducer[];
  memoryConfig: LangGraphMemoryConfig;
  onExternalSync?: (nextData: BackendNode["data"]) => {
    nodes: LangGraphCanvasNode[];
    edges: LangGraphCanvasEdge[];
    inputChannels: LangGraphInputChannel[];
    stateChannels: LangGraphStateChannel[];
    customReducers: LangGraphCustomReducer[];
    memoryConfig: LangGraphMemoryConfig;
  };
}

export function normalizeLangGraphStudioData(
  data: BackendNode["data"],
): BackendNode["data"] {
  return ensureLangGraphDataReachability({
    ...data,
    graphSteps: data.graphSteps || [],
    graphEdges: data.graphEdges || [],
    inputChannels:
      data.inputChannels && data.inputChannels.length > 0
        ? data.inputChannels
        : [...DEFAULT_LANGGRAPH_INPUT_CHANNELS],
    stateChannels:
      data.stateChannels && data.stateChannels.length > 0
        ? data.stateChannels
        : [...DEFAULT_LANGGRAPH_STATE_CHANNELS],
    customReducers: data.customReducers || [],
    memoryConfig: {
      ...DEFAULT_LANGGRAPH_MEMORY_CONFIG,
      ...(data.memoryConfig || {}),
    },
    customLlmNodes: data.customLlmNodes || [],
    customLlmRefNodes: data.customLlmRefNodes || [],
    customToolRefNodes: data.customToolRefNodes || [],
    customMiddlewareRefNodes: data.customMiddlewareRefNodes || [],
    customMemoryRefNodes: data.customMemoryRefNodes || [],
    customAgentRefNodes: data.customAgentRefNodes || [],
    toolDefinitions: data.toolDefinitions || [],
    middlewareDefinitions: data.middlewareDefinitions || [],
    memoryDefinitions: data.memoryDefinitions || [],
    agentDefinitions: data.agentDefinitions || [],
  });
}

export function getLangGraphStudioDataSignature(
  data: BackendNode["data"],
): string {
  const normalized = normalizeLangGraphStudioData(data);
  return JSON.stringify({
    label: normalized.label ?? "",
    description: normalized.description ?? "",
    graphSteps: normalized.graphSteps ?? [],
    graphEdges: normalized.graphEdges ?? [],
    inputChannels: normalized.inputChannels ?? [],
    stateChannels: normalized.stateChannels ?? [],
    customReducers: normalized.customReducers ?? [],
    memoryConfig: normalized.memoryConfig ?? {},
    outputChannels: normalized.outputChannels ?? [],
    startNodePosition: normalized.startNodePosition ?? null,
    stateNodePosition: normalized.stateNodePosition ?? null,
    endNodePosition: normalized.endNodePosition ?? null,
    endNodes: normalized.endNodes ?? [],
    customLlmNodes: normalized.customLlmNodes ?? [],
    customLlmRefNodes: normalized.customLlmRefNodes ?? [],
    customToolRefNodes: normalized.customToolRefNodes ?? [],
    customMiddlewareRefNodes: normalized.customMiddlewareRefNodes ?? [],
    customMemoryRefNodes: normalized.customMemoryRefNodes ?? [],
    customAgentRefNodes: normalized.customAgentRefNodes ?? [],
    customTransformerNodes: normalized.customTransformerNodes ?? [],
    customTransformerRefNodes: normalized.customTransformerRefNodes ?? [],
    customTypesNodes: normalized.customTypesNodes ?? [],
    customTypesRefNodes: normalized.customTypesRefNodes ?? [],
    toolDefinitions: normalized.toolDefinitions ?? [],
    middlewareDefinitions: normalized.middlewareDefinitions ?? [],
    memoryDefinitions: normalized.memoryDefinitions ?? [],
    agentDefinitions: normalized.agentDefinitions ?? [],
  });
}

export function useCanvasPersistence({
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
  onExternalSync,
}: UseCanvasPersistenceProps) {
  const data = node.data;
  const dataRef = useRef(data);
  dataRef.current = data;

  // ── Build sanitized graph data ──
  const buildGraphData = useCallback(() => {
    return buildGraphDataUtil({
      nodes,
      edges,
      inputChannels,
      stateChannels,
      customReducers,
      memoryConfig,
      data: dataRef.current,
    });
  }, [nodes, edges, inputChannels, stateChannels, customReducers, memoryConfig]);

  const [saveStatus, setSaveStatus] = useState<"saved" | "saving" | "idle">(
    "idle",
  );
  const isFirstRenderRef = useRef(true);
  const isExternalSyncingRef = useRef(false);
  const isMountedRef = useRef(true);
  const saveSeqRef = useRef(0);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialNormalizedData = normalizeLangGraphStudioData(data);
  const lastSavedDataRef = useRef<BackendNode["data"]>(initialNormalizedData);
  const lastSavedSignatureRef = useRef<string | null>(null);
  const lastSyncedSignatureRef = useRef<string>(
    getLangGraphStudioDataSignature(data),
  );
  const onExternalSyncRef = useRef(onExternalSync);
  onExternalSyncRef.current = onExternalSync;
  const persistDiffRef = useRef(persistDiff);
  persistDiffRef.current = persistDiff;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const commitData = useCallback(
    async (nextData: BackendNode["data"], updateStatus = true) => {
      const prevData = lastSavedDataRef.current;
      const nextSignature = getLangGraphStudioDataSignature(nextData);
      lastSyncedSignatureRef.current = nextSignature;
      lastSavedDataRef.current = nextData;
      lastSavedSignatureRef.current = nextSignature;

      const seq = ++saveSeqRef.current;

      if (persistDiffRef.current) {
        if (updateStatus && isMountedRef.current) {
          setSaveStatus("saving");
        }
        try {
          await persistDiffRef.current(prevData, nextData);
          if (
            updateStatus &&
            isMountedRef.current &&
            saveSeqRef.current === seq
          ) {
            setSaveStatus("saved");
          }
        } catch (err) {
          console.error("[useCanvasPersistence] Auto-save failed:", err);
          if (
            updateStatus &&
            isMountedRef.current &&
            saveSeqRef.current === seq
          ) {
            setSaveStatus("idle");
          }
        }
      } else {
        updateNode(node.id, { data: nextData });
        if (updateStatus && isMountedRef.current && saveSeqRef.current === seq) {
          setSaveStatus("saved");
        }
      }
    },
    [node.id, updateNode],
  );
  const commitDataRef = useRef(commitData);
  commitDataRef.current = commitData;

  // ── Re-hydrate local studio state when Convex/AI updates node.data externally ──
  useEffect(() => {
    const incomingSignature = getLangGraphStudioDataSignature(data);
    if (incomingSignature === lastSyncedSignatureRef.current) {
      return;
    }

    lastSyncedSignatureRef.current = incomingSignature;
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    if (onExternalSyncRef.current) {
      isExternalSyncingRef.current = true;
      const synced = onExternalSyncRef.current(data);
      const syncedBuilt = buildGraphDataUtil({
        nodes: synced.nodes,
        edges: synced.edges,
        inputChannels: synced.inputChannels,
        stateChannels: synced.stateChannels,
        customReducers: synced.customReducers,
        memoryConfig: synced.memoryConfig,
        data,
      });
      lastSavedDataRef.current = syncedBuilt;
      lastSavedSignatureRef.current =
        getLangGraphStudioDataSignature(syncedBuilt);
      setSaveStatus("idle");
    }
  }, [data]);

  // ── Auto-save with 400ms debounce ──
  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      const initialBuilt = buildGraphData();
      lastSavedDataRef.current = initialBuilt;
      lastSavedSignatureRef.current =
        getLangGraphStudioDataSignature(initialBuilt);
      return;
    }

    if (isExternalSyncingRef.current) {
      isExternalSyncingRef.current = false;
      return;
    }

    // Do not schedule saves or flash "Saving..." mid-drag on every mousemove frame.
    if (nodes.some((n) => Reflect.get(n, "dragging") === true)) {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      return;
    }

    const currentData = buildGraphData();
    const currentSignature = getLangGraphStudioDataSignature(currentData);

    if (currentSignature === lastSavedSignatureRef.current) {
      return;
    }

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      void commitDataRef.current(currentData, true);
    }, 400);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [
    nodes,
    edges,
    inputChannels,
    stateChannels,
    customReducers,
    memoryConfig,
    buildGraphData,
  ]);

  // ── Flush auto-save on unmount if pending changes exist ──
  const buildGraphDataRef = useRef(buildGraphData);
  buildGraphDataRef.current = buildGraphData;

  useEffect(() => {
    return () => {
      const currentData = buildGraphDataRef.current();
      const currentSignature = getLangGraphStudioDataSignature(currentData);
      if (currentSignature !== lastSavedSignatureRef.current) {
        void commitDataRef.current(currentData, false);
      }
    };
  }, [node.id]);

  // ── Manual Save & Close ──
  const handleSave = () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const currentData = buildGraphData();
    void commitDataRef.current(currentData, false);
    setSaveStatus("saved");
    toast.success("LangGraph saved!");
    onClose();
  };

  return {
    buildGraphData,
    saveStatus,
    handleSave,
  };
}
