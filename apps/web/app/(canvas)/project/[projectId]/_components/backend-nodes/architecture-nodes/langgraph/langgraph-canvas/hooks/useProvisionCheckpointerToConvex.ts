"use client";

import { useCallback, useRef } from "react";
import { useMutation } from "convex/react";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { sanitizeForConvex } from "@/lib/utils/convexSanitizer";
import type { BackendEdge, BackendNode } from "@/types/canvas";

type NodeEnvVarList = NonNullable<BackendNode["data"]["envVars"]>;

/**
 * Wraps Zustand catalog mutations (`addNode`, `updateNode`, `addEdge`) so that
 * provisioning checkpointer databases/tables or syncing envVars inside LangGraph
 * Studio (where `useBackendSync` is not mounted and `isPreviewMode` is true)
 * persists those SchemaView/ArchitectureView entities directly to Convex in strict
 * dependency order (nodes before edges).
 */
export function useProvisionCheckpointerToConvex(projectId: string | undefined) {
  const upsertNode = useMutation(api.canvas.upsertBackendNode);
  const upsertEdge = useMutation(api.canvas.upsertBackendEdge);
  const patchNodeData = useMutation(api.canvas.patchNodeData);
  const chainRef = useRef<Promise<void>>(Promise.resolve());

  const enqueue = useCallback((task: () => Promise<void>) => {
    chainRef.current = chainRef.current.then(task).catch((err) => {
      console.error("[useProvisionCheckpointerToConvex] Mutation failed:", err);
    });
  }, []);

  const addNodeAndPersist = useCallback(
    (nodeInput: Omit<BackendNode, "fractionalIndex">) => {
      const store = useBackendCanvasStore.getState();
      const prevIds = new Set(store.nodes.map((n) => n.id));
      store.addNode(nodeInput);

      if (!store.isPreviewMode || !projectId) return;

      const afterStore = useBackendCanvasStore.getState();
      const created =
        afterStore.nodes.find((n) => n.id === nodeInput.id) ??
        afterStore.nodes.find((n) => !prevIds.has(n.id));
      if (!created) return;

      const convexProjectId = projectId as Id<"projects">;
      enqueue(async () => {
        await upsertNode({
          projectId: convexProjectId,
          nodeId: created.id,
          type: created.type,
          position: created.position,
          data: sanitizeForConvex(created.data),
          fractionalIndex: created.fractionalIndex || "a0",
        });
      });
    },
    [enqueue, projectId, upsertNode],
  );

  const updateNodeAndPersist = useCallback(
    (id: string, changes: Partial<BackendNode>) => {
      const store = useBackendCanvasStore.getState();
      store.updateNode(id, changes);

      if (!store.isPreviewMode || !projectId) return;

      const updated = useBackendCanvasStore
        .getState()
        .nodes.find((n) => n.id === id);
      if (!updated) return;

      const convexProjectId = projectId as Id<"projects">;
      enqueue(async () => {
        await upsertNode({
          projectId: convexProjectId,
          nodeId: updated.id,
          type: updated.type,
          position: updated.position,
          data: sanitizeForConvex(updated.data),
          fractionalIndex: updated.fractionalIndex || "a0",
        });
      });
    },
    [enqueue, projectId, upsertNode],
  );

  const addEdgeAndPersist = useCallback(
    (edgeInput: Omit<BackendEdge, "fractionalIndex">) => {
      const store = useBackendCanvasStore.getState();
      const prevIds = new Set(store.edges.map((e) => e.id));
      store.addEdge(edgeInput);

      if (!store.isPreviewMode || !projectId) return;

      const afterStore = useBackendCanvasStore.getState();
      const created =
        afterStore.edges.find((e) => e.id === edgeInput.id) ??
        afterStore.edges.find((e) => !prevIds.has(e.id));
      if (!created) return;

      const convexProjectId = projectId as Id<"projects">;
      enqueue(async () => {
        await upsertEdge({
          projectId: convexProjectId,
          edgeId: created.id,
          source: created.source,
          target: created.target,
          type: created.type,
          ...(created.sourceHandle != null
            ? { sourceHandle: created.sourceHandle }
            : {}),
          ...(created.targetHandle != null
            ? { targetHandle: created.targetHandle }
            : {}),
          ...(created.data !== undefined
            ? { data: sanitizeForConvex(created.data) }
            : {}),
          fractionalIndex: created.fractionalIndex || "a0",
        });
      });
    },
    [enqueue, projectId, upsertEdge],
  );

  const patchNodeEnvVars = useCallback(
    (targetNodeId: string, nextEnvVars: NodeEnvVarList) => {
      const store = useBackendCanvasStore.getState();
      const targetNode = store.nodes.find((n) => n.id === targetNodeId);
      if (targetNode) {
        store.updateNode(targetNodeId, {
          data: {
            ...targetNode.data,
            envVars: nextEnvVars,
          },
        });
      }

      if (!store.isPreviewMode || !projectId) return;
      const convexProjectId = projectId as Id<"projects">;
      enqueue(async () => {
        await patchNodeData({
          projectId: convexProjectId,
          nodeId: targetNodeId,
          patch: { envVars: nextEnvVars },
        });
      });
    },
    [enqueue, patchNodeData, projectId],
  );

  return {
    addNodeAndPersist,
    updateNodeAndPersist,
    addEdgeAndPersist,
    patchNodeEnvVars,
  };
}
