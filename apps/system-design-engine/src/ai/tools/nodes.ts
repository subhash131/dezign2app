import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  convexPatchNodeData,
  convexRemoveEdge,
  convexRemoveNode,
  fetchCanvasElements,
  formatCanvasState,
} from "../utils";
import { resolveToolContext } from "./shared";

export const inspectCanvasGraphTool = tool(
  async (_input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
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
    });
  },
  {
    name: "inspect_canvas_graph",
    description:
      "Fetch the complete live canvas state (GraphView + SchemaView nodes, exact handle IDs, sections, stores, endpoints, events, and connections).",
    schema: z.object({}),
  },
);

export const patchNodeDataTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    await convexPatchNodeData(convex, projectId, input.nodeId, input.dataPatch);
    return JSON.stringify({
      ok: true,
      nodeId: input.nodeId,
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
