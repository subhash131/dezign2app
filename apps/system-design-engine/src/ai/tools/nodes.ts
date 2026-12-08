import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  isCanonicalBetterAuthEntityName,
  isCanonicalLangGraphEntityName,
} from "@workspace/canvas";
import { targetedCanvasElementsInputSchema } from "@workspace/canvas/schemas";
import {
  convexPatchNodeData,
  convexRemoveEdge,
  convexRemoveNode,
  fetchCanvasElements,
  fetchTargetedCanvasElements,
  formatCanvasState,
} from "../utils";
import { resolveToolContext } from "./shared";

export const inspectCanvasGraphTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const hasFilters = Boolean(
      input.nodeIds?.length ||
        input.endpointRefs?.length ||
        input.eventRefs?.length ||
        input.testCaseIds?.length ||
        input.identityProviderRefs?.length,
    );
    const snapshot = hasFilters
      ? await fetchTargetedCanvasElements(convex, projectId, input)
      : await fetchCanvasElements(convex, projectId);
    return formatCanvasState({
      nodes: snapshot.rawNodes.map((n) => ({
        id: n.nodeId,
        nodeId: n.nodeId,
        type: n.type,
        data: n.data,
        position: n.position,
      })),
      edges: snapshot.rawEdges.map((e) => ({
        id: e.edgeId,
        edgeId: e.edgeId,
        source: e.source,
        target: e.target,
        type: e.type,
        sourceHandle: e.sourceHandle,
        targetHandle: e.targetHandle,
        label: (e.data?.label as string | undefined) || undefined,
      })),
      endpoints: snapshot.endpoints,
      events: snapshot.events,
      identityProviders: snapshot.identityProviders,
      testCases: snapshot.testCases,
    });
  },
  {
    name: "inspect_canvas_graph",
    description:
      "Fetch live canvas state (nodes, handles, sections, stores, endpoints, events, test cases, and connections). Pass nodeIds/endpointRefs/eventRefs/testCaseIds to fetch only targeted items, or omit filters to inspect the full canvas.",
    schema: targetedCanvasElementsInputSchema,
  },
);

const READONLY_ENTITY_PROTECTED_KEYS = new Set([
  "label",
  "tableName",
  "columns",
  "indexes",
  "readOnly",
  "isReadOnly",
  "systemBadge",
  "databaseId",
  "dbType",
]);

export const patchNodeDataTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const targetNode = snapshot.rawNodes.find((n) => n.nodeId === input.nodeId);
    if (targetNode?.type === "entity") {
      const data = (targetNode.data || {}) as Record<string, unknown>;
      const isProtectedEntity =
        data.readOnly === true ||
        data.systemBadge === "auth" ||
        data.systemBadge === "langgraph" ||
        isCanonicalBetterAuthEntityName(
          String(data.tableName || data.label || ""),
        ) ||
        isCanonicalLangGraphEntityName(
          String(data.tableName || data.label || ""),
        );
      if (isProtectedEntity) {
        const blockedKeys = Object.keys(input.dataPatch || {}).filter((k) =>
          READONLY_ENTITY_PROTECTED_KEYS.has(k),
        );
        if (blockedKeys.length > 0) {
          return JSON.stringify({
            ok: false,
            error: "readonly_system_entity",
            message: `Entity "${String(data.tableName || data.label || input.nodeId)}" has a fixed system schema and cannot modify [${blockedKeys.join(", ")}].`,
          });
        }
      }
    }
    await convexPatchNodeData(convex, projectId, input.nodeId, input.dataPatch);
    return JSON.stringify({
      ok: true,
      nodeId: input.nodeId,
      nodeType: targetNode?.type,
      message: `Patched node ${input.nodeId}.`,
    });
  },
  {
    name: "patch_node_data",
    description:
      "Granularly merge partial updates into any existing node's `data` object without removing unrelated fields.",
    schema: z.object({
      nodeId: z.string(),
      dataPatch: z.record(z.any()),
    }),
  },
);

export const removeGraphElementTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    if (input.nodeId) {
      const snapshot = await fetchCanvasElements(convex, projectId);
      const attachedEdges = snapshot.rawEdges.filter(
        (e) => e.source === input.nodeId || e.target === input.nodeId,
      );
      for (const e of attachedEdges) {
        await convexRemoveEdge(convex, projectId, e.edgeId);
      }
      await convexRemoveNode(convex, projectId, input.nodeId);
      return JSON.stringify({
        ok: true,
        removedNodeId: input.nodeId,
        removedEdgeCount: attachedEdges.length,
      });
    }
    if (input.edgeId) {
      await convexRemoveEdge(convex, projectId, input.edgeId);
      return JSON.stringify({ ok: true, removedEdgeId: input.edgeId });
    }
    return JSON.stringify({ ok: false, message: "Provide either nodeId or edgeId." });
  },
  {
    name: "remove_graph_element",
    description:
      "Remove a node (plus all incident edges) OR remove a single edge by ID.",
    schema: z.object({
      nodeId: z.string().optional(),
      edgeId: z.string().optional(),
    }),
  },
);
