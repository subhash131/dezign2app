"use client";

import { useCallback } from "react";
import { useMutation } from "convex/react";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import { useDiskSyncStore } from "@/lib/stores/diskSyncStore";
import {
  hasLegacyEmbeddedLangGraphData,
  splitLangGraphNodeData,
  type BackendNode,
  type LangGraphAgentRecord,
  type LangGraphEdgeRecord,
  type LangGraphResourceRecord,
  type LangGraphStepRecord,
  type LangGraphToolRecord,
} from "@workspace/canvas";
import {
  toAgentMutationArgs,
  toEdgeMutationArgs,
  toGraphMutationArgs,
  toResourceMutationArgs,
  toStepMutationArgs,
  toSyncLangGraphStudioArgs,
  toToolMutationArgs,
} from "@workspace/backend/canvas/langgraphSyncPayload";

import { sanitizeForConvex } from "@/lib/utils/convexSanitizer";

const GRANULAR_DIFF_THRESHOLD = 3;

function diffRecords<T extends object>(
  prevItems: readonly T[],
  nextItems: readonly T[],
  getKey: (item: T) => string,
): { upserts: T[]; removals: T[] } {
  const prevMap = new Map<string, { item: T; json: string }>();
  for (const item of prevItems) {
    prevMap.set(getKey(item), { item, json: JSON.stringify(item) });
  }

  const nextKeys = new Set<string>();
  const upserts: T[] = [];
  for (const item of nextItems) {
    const key = getKey(item);
    nextKeys.add(key);
    const prevEntry = prevMap.get(key);
    if (!prevEntry || prevEntry.json !== JSON.stringify(item)) {
      upserts.push(item);
    }
  }

  const removals: T[] = [];
  for (const [key, entry] of prevMap) {
    if (!nextKeys.has(key)) {
      removals.push(entry.item);
    }
  }

  return { upserts, removals };
}

function resourceKey(resource: LangGraphResourceRecord): string {
  return `${resource.kind}:${resource.resourceId}`;
}

function toolKey(tool: LangGraphToolRecord): string {
  return tool.toolId;
}

function agentKey(agent: LangGraphAgentRecord): string {
  return agent.agentId;
}

function stepKey(step: LangGraphStepRecord): string {
  return step.stepId;
}

function edgeKey(edge: LangGraphEdgeRecord): string {
  return edge.edgeId;
}

/**
 * Persists LangGraph Studio edits directly to normalized `langgraph_*` tables
 * via granular per-entity mutations (when 1-3 entities changed) or atomic
 * `syncLangGraphStudioState` (on bulk layout/migration edits), avoiding full-blob
 * `upsertBackendNode` rewrites.
 */
export function useLangGraphGranularPersistence(
  projectId: string,
  nodeId: string,
) {
  const upsertGraph = useMutation(api.langgraph.upsertLangGraphGraph);
  const upsertTool = useMutation(api.langgraph.upsertLangGraphTool);
  const removeTool = useMutation(api.langgraph.removeLangGraphTool);
  const upsertAgent = useMutation(api.langgraph.upsertLangGraphAgent);
  const removeAgent = useMutation(api.langgraph.removeLangGraphAgent);
  const upsertResource = useMutation(api.langgraph.upsertLangGraphResource);
  const removeResource = useMutation(api.langgraph.removeLangGraphResource);
  const upsertStep = useMutation(api.langgraph.upsertLangGraphStep);
  const removeStep = useMutation(api.langgraph.removeLangGraphStep);
  const upsertEdge = useMutation(api.langgraph.upsertLangGraphEdge);
  const removeEdge = useMutation(api.langgraph.removeLangGraphEdge);
  const syncStudioState = useMutation(api.langgraph.syncLangGraphStudioState);

  return useCallback(
    async (prevData: BackendNode["data"], nextData: BackendNode["data"]) => {
      if (!projectId) return;
      const convexProjectId = projectId as Id<"projects">;

      // Normalize timestamp to 0 when diffing so structural equality isn't broken
      const prevBundle = splitLangGraphNodeData(nodeId, prevData, 0).bundle;
      const nextBundle = splitLangGraphNodeData(nodeId, nextData, 0).bundle;

      const needsInitialMigration =
        !prevData.studioNormalized && hasLegacyEmbeddedLangGraphData(prevData);

      const graphChanged =
        Boolean(nextBundle.graph) &&
        JSON.stringify(prevBundle.graph ?? null) !==
          JSON.stringify(nextBundle.graph ?? null);

      const toolDiff = diffRecords(prevBundle.tools, nextBundle.tools, toolKey);
      const agentDiff = diffRecords(
        prevBundle.agents,
        nextBundle.agents,
        agentKey,
      );
      const resourceDiff = diffRecords(
        prevBundle.resources,
        nextBundle.resources,
        resourceKey,
      );
      const stepDiff = diffRecords(prevBundle.steps, nextBundle.steps, stepKey);
      const edgeDiff = diffRecords(prevBundle.edges, nextBundle.edges, edgeKey);

      const totalOps =
        (graphChanged ? 1 : 0) +
        toolDiff.upserts.length +
        toolDiff.removals.length +
        agentDiff.upserts.length +
        agentDiff.removals.length +
        resourceDiff.upserts.length +
        resourceDiff.removals.length +
        stepDiff.upserts.length +
        stepDiff.removals.length +
        edgeDiff.upserts.length +
        edgeDiff.removals.length;

      if (!needsInitialMigration && totalOps === 0) {
        return;
      }

      if (needsInitialMigration || totalOps > GRANULAR_DIFF_THRESHOLD) {
        const freshBundle = splitLangGraphNodeData(nodeId, nextData).bundle;
        useDiskSyncStore.getState().beginLocalMutation(projectId);
        try {
          await syncStudioState(
            sanitizeForConvex(
              toSyncLangGraphStudioArgs(convexProjectId, freshBundle),
            ),
          );
        } finally {
          useDiskSyncStore.getState().endLocalMutation(projectId);
        }
        return;
      }

      const promises: Array<Promise<unknown>> = [];

      if (graphChanged && nextBundle.graph) {
        promises.push(
          upsertGraph(
            sanitizeForConvex(
              toGraphMutationArgs(convexProjectId, nodeId, nextBundle.graph),
            ),
          ),
        );
      }

      for (const tool of toolDiff.upserts) {
        promises.push(
          upsertTool(
            sanitizeForConvex(
              toToolMutationArgs(convexProjectId, nodeId, tool),
            ),
          ),
        );
      }
      for (const removedTool of toolDiff.removals) {
        promises.push(
          removeTool({
            projectId: convexProjectId,
            nodeId,
            toolId: removedTool.toolId,
          }),
        );
      }

      for (const agent of agentDiff.upserts) {
        promises.push(
          upsertAgent(
            sanitizeForConvex(
              toAgentMutationArgs(convexProjectId, nodeId, agent),
            ),
          ),
        );
      }
      for (const removedAgent of agentDiff.removals) {
        promises.push(
          removeAgent({
            projectId: convexProjectId,
            nodeId,
            agentId: removedAgent.agentId,
          }),
        );
      }

      for (const resource of resourceDiff.upserts) {
        promises.push(
          upsertResource(
            sanitizeForConvex(
              toResourceMutationArgs(convexProjectId, nodeId, resource),
            ),
          ),
        );
      }
      for (const removedResource of resourceDiff.removals) {
        promises.push(
          removeResource({
            projectId: convexProjectId,
            nodeId,
            kind: removedResource.kind,
            resourceId: removedResource.resourceId,
          }),
        );
      }

      for (const step of stepDiff.upserts) {
        promises.push(
          upsertStep(
            sanitizeForConvex(
              toStepMutationArgs(convexProjectId, nodeId, step),
            ),
          ),
        );
      }
      for (const removedStep of stepDiff.removals) {
        promises.push(
          removeStep({
            projectId: convexProjectId,
            nodeId,
            stepId: removedStep.stepId,
          }),
        );
      }

      for (const edge of edgeDiff.upserts) {
        promises.push(
          upsertEdge(
            sanitizeForConvex(
              toEdgeMutationArgs(convexProjectId, nodeId, edge),
            ),
          ),
        );
      }
      for (const removedEdge of edgeDiff.removals) {
        promises.push(
          removeEdge({
            projectId: convexProjectId,
            nodeId,
            edgeId: removedEdge.edgeId,
          }),
        );
      }

      useDiskSyncStore.getState().beginLocalMutation(projectId);
      try {
        await Promise.all(promises);
      } finally {
        useDiskSyncStore.getState().endLocalMutation(projectId);
      }
    },
    [
      nodeId,
      projectId,
      removeAgent,
      removeEdge,
      removeResource,
      removeStep,
      removeTool,
      syncStudioState,
      upsertAgent,
      upsertEdge,
      upsertGraph,
      upsertResource,
      upsertStep,
      upsertTool,
    ],
  );
}
