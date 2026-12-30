import {
  type CustomLlmNodeConfig,
  type EnvVarTemplate,
  type NodeEnvDataConfig,
  getLangGraphLlmBaseUrlEnvKey,
  getLangGraphLlmProviderEnvKey,
  isBackendNodeOfType,
  resolveLangGraphEnvVarEntries,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import {
  getLocalEnvVariable,
  saveLocalEnvVariable,
} from "@/lib/utils/localEnvSync";
import type { BackendNode } from "@/types/canvas";
import type { StudioPersistenceActions } from "@/app/(canvas)/project/[projectId]/_components/backend-nodes/architecture-nodes/langgraph/langgraph-canvas/context/StudioPersistenceContext";
import { toast } from "sonner";

type NodeEnvVarList = NonNullable<BackendNode["data"]["envVars"]>;

const STALE_BASE_URL_PLACEHOLDER = "http://localhost:8080";

function isConnectedToLangGraph(
  node: BackendNode,
  langGraphNodeId: string,
  allEdges: ReturnType<typeof useBackendCanvasStore.getState>["edges"],
  allEndpoints: ReturnType<typeof useBackendCanvasStore.getState>["endpoints"],
): boolean {
  if (
    node.type !== "service" &&
    node.type !== "serverless" &&
    node.type !== "worker"
  ) {
    return false;
  }

  const hasDirectEdge = allEdges.some(
    (e) =>
      (e.source === langGraphNodeId && e.target === node.id) ||
      (e.target === langGraphNodeId && e.source === node.id),
  );
  if (hasDirectEdge) return true;

  const nodeEndpoints = allEndpoints.filter((ep) => ep.nodeId === node.id);
  const hasEndpointStep = nodeEndpoints.some((ep) =>
    (ep.pipelineSteps || []).some(
      (s) =>
        s.type === "langgraph_invoke" &&
        s.enabled !== false &&
        s.langGraphTargetNodeId === langGraphNodeId,
    ),
  );
  if (hasEndpointStep) return true;

  return (node.data?.webSocketListeners || []).some((listener) =>
    (listener.pipelineSteps || []).some(
      (s) =>
        s.type === "langgraph_invoke" &&
        s.enabled !== false &&
        s.langGraphTargetNodeId === langGraphNodeId,
    ),
  );
}

function mergeNodeEnvVars(
  existingVars: NodeEnvVarList,
  entries: EnvVarTemplate[],
  obsoleteKeys: Set<string>,
): { nextVars: NodeEnvVarList; changed: boolean } {
  const filtered =
    obsoleteKeys.size > 0
      ? existingVars.filter((v) => !obsoleteKeys.has(v.name))
      : existingVars;
  let changed = filtered.length !== existingVars.length;
  const seen = new Set(filtered.map((v) => v.name));
  const nextVars = [...filtered];

  for (const entry of entries) {
    if (!entry.name || seen.has(entry.name)) continue;
    seen.add(entry.name);
    nextVars.push({
      id: `env-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: entry.name,
      ...(entry.description ? { description: entry.description } : {}),
    });
    changed = true;
  }

  return { nextVars, changed };
}

/**
 * Persists all `.env` keys and values from a LangGraph node's LLM & checkpointer config
 * into browser localStorage and local `.env` files.
 */
export function syncLangGraphNodeEnvValuesToLocalEnv(
  lgData: NodeEnvDataConfig | undefined,
  projectId?: string,
  options?: { overwrite?: boolean; previousValues?: Map<string, string> },
): void {
  if (!lgData) return;
  const entries = resolveLangGraphEnvVarEntries(lgData);
  const customLLMs = lgData.customLlmNodes || [];

  for (const entry of entries) {
    if (!entry.name || !entry.value) continue;
    const currentCached = getLocalEnvVariable(entry.name);
    const prevValue = options?.previousValues?.get(entry.name);
    const valueChanged = prevValue !== undefined && prevValue !== entry.value;
    const isStalePlaceholder =
      currentCached === STALE_BASE_URL_PLACEHOLDER &&
      entry.value !== STALE_BASE_URL_PLACEHOLDER;

    if (
      options?.overwrite ||
      !currentCached ||
      isStalePlaceholder ||
      valueChanged
    ) {
      void saveLocalEnvVariable(entry.name, entry.value, projectId).catch(() => {});
    }
  }

  if (typeof window !== "undefined") {
    for (const llm of customLLMs) {
      const p = (llm.provider || "openai").toLowerCase();
      if (p === "ollama") continue;
      const rawKey = String(llm.apiKeyHeader || "")
        .replace(/^Bearer\s+/i, "")
        .trim();
      const keyVal =
        rawKey && !/^[A-Z][A-Z0-9_]*$/.test(rawKey)
          ? rawKey
          : String(llm.apiKey || "").trim();
      if (keyVal) {
        try {
          localStorage.setItem(`dezign2app_lg_key_${p}`, keyVal);
        } catch {}
      }
    }
  }
}

export interface SyncLangGraphLlmConfigParams {
  llmId?: string;
  llmConfig: CustomLlmNodeConfig;
  prevLlmConfig?: CustomLlmNodeConfig;
  studioPersistence?: StudioPersistenceActions | null;
  projectId?: string;
  notifyOnApiKeySave?: boolean;
}

/**
 * Syncs a `LangGraphCanvasLLMNode` configuration (provider, label, base URL, and API key)
 * to local `.env` / `localStorage`, the parent `LangGraphNode`, and all connected `ServiceNode`s.
 */
export function syncLangGraphLlmConfigToEnv({
  llmId,
  llmConfig,
  prevLlmConfig,
  studioPersistence,
  projectId,
  notifyOnApiKeySave = false,
}: SyncLangGraphLlmConfigParams): void {
  const entries = resolveLangGraphEnvVarEntries({
    customLlmNodes: [llmConfig],
  });
  const provider = (llmConfig.provider || "openai").toLowerCase();
  const apiKeyEnvName = getLangGraphLlmProviderEnvKey(provider);

  for (const entry of entries) {
    if (!entry.name || !entry.value) continue;

    if (
      typeof window !== "undefined" &&
      provider !== "ollama" &&
      entry.name !== getLangGraphLlmBaseUrlEnvKey(llmConfig)
    ) {
      try {
        localStorage.setItem(`dezign2app_lg_key_${provider}`, entry.value);
      } catch {}
    }

    const isApiKeyEntry =
      entry.name === apiKeyEnvName ||
      (entry.name !== getLangGraphLlmBaseUrlEnvKey(llmConfig) &&
        provider !== "ollama");

    saveLocalEnvVariable(entry.name, entry.value, projectId)
      .then((res) => {
        if (notifyOnApiKeySave && isApiKeyEntry && res.success) {
          toast.success(`Saved ${entry.name} to local .env`);
        }
      })
      .catch(() => {});
  }

  const store = useBackendCanvasStore.getState();
  const allCanvasNodes = store.nodes || [];
  const allEdges = store.edges || [];
  const allEndpoints = store.endpoints || [];

  const lgNodes = allCanvasNodes.filter((n) =>
    isBackendNodeOfType(n, "langgraph"),
  );
  const parentLangGraphNode =
    (llmId
      ? lgNodes.find((n) =>
          (n.data?.customLlmNodes || []).some((llm) => llm.id === llmId),
        )
      : undefined) || (lgNodes.length === 1 ? lgNodes[0] : undefined);

  if (!parentLangGraphNode || !isBackendNodeOfType(parentLangGraphNode, "langgraph")) {
    return;
  }

  const obsoleteKeys = new Set<string>();
  if (prevLlmConfig) {
    const prevProvider = (prevLlmConfig.provider || "openai").toLowerCase();
    const otherLlms = (parentLangGraphNode.data?.customLlmNodes || []).filter(
      (llm) => llm.id !== llmId,
    );
    const otherActiveNames = new Set(
      resolveLangGraphEnvVarEntries({ customLlmNodes: otherLlms }).map(
        (e) => e.name,
      ),
    );
    const currentActiveNames = new Set(entries.map((e) => e.name));

    if (prevProvider === "custom" || prevProvider === "ollama") {
      const prevUrlKey = getLangGraphLlmBaseUrlEnvKey(prevLlmConfig);
      if (!currentActiveNames.has(prevUrlKey) && !otherActiveNames.has(prevUrlKey)) {
        obsoleteKeys.add(prevUrlKey);
      }
    }
  }

  const applyEnvVarUpdate = (targetNodeId: string, nextVars: NodeEnvVarList) => {
    if (studioPersistence) {
      studioPersistence.patchNodeEnvVars(targetNodeId, nextVars);
      return;
    }
    const targetNode = store.nodes.find((n) => n.id === targetNodeId);
    if (targetNode) {
      store.updateNode(targetNodeId, {
        data: {
          ...targetNode.data,
          envVars: nextVars,
        },
      });
    }
  };

  const parentSync = mergeNodeEnvVars(
    parentLangGraphNode.data?.envVars || [],
    entries,
    obsoleteKeys,
  );
  if (parentSync.changed) {
    applyEnvVarUpdate(parentLangGraphNode.id, parentSync.nextVars);
  }

  for (const candidate of allCanvasNodes) {
    if (!isConnectedToLangGraph(candidate, parentLangGraphNode.id, allEdges, allEndpoints)) {
      continue;
    }
    const srvSync = mergeNodeEnvVars(
      candidate.data?.envVars || [],
      entries,
      obsoleteKeys,
    );
    if (srvSync.changed) {
      applyEnvVarUpdate(candidate.id, srvSync.nextVars);
    }
  }
}
