import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  applyConnectionWithEffects,
  resolveToolContext,
} from "./shared";
import { convexRemoveEdge } from "../utils";

export const connectGraphNodesTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const res = await applyConnectionWithEffects({
      convex,
      projectId,
      sourceNodeId: input.sourceNodeId,
      targetNodeId: input.targetNodeId,
      sourceHandle: input.sourceHandle,
      targetHandle: input.targetHandle,
      extraEdgeData: input.sequenceOrder
        ? { sequenceOrder: input.sequenceOrder, label: String(input.sequenceOrder) }
        : undefined,
    });
    return JSON.stringify(res);
  },
  {
    name: "connect_graph_nodes",
    description:
      "Validate and wire ANY two GraphView or SchemaView nodes using `@workspace/canvas` `isValidConnection()` and automatic side-effect resolution (`actionSteps`, `sequenceOrder`, `pipelineSteps`, orphan-safe `stateObjects`, `authNodeId`, `transformer_ref` auto-bridging, `envVars`, and `brokerNodeId`).",
    schema: z.object({
      sourceNodeId: z
        .string()
        .describe("Source node ID (e.g. the WebApp node ID when connecting a WebApp zone to a WebPage)"),
      targetNodeId: z
        .string()
        .describe("Target node ID (e.g. the WebPage node ID when connecting a WebApp zone to a WebPage)"),
      sourceHandle: z
        .string()
        .optional()
        .describe(
          "Exact ReactFlow source handle ID. For WebApp -> WebPage, use the zone's `handleId` from `webApp.data.zones[].handleId` (e.g. 'protected-in', 'public-in', 'private-in'). Other examples: 'auth-out', 'events-act_1', 'store-field-out-f_1', 'endpoint-out-ep_1', 'publishedEvents-out-ev_1', 'topics:out:t_1', 'func-out-createOrder', 'buckets:out:b_1', 'langgraph-out', 'ref-out'",
        ),
      targetHandle: z
        .string()
        .optional()
        .describe(
          "Exact ReactFlow target handle ID. For WebApp zone -> WebPage, use 'page-in'. Other examples: 'auth-in', 'payments-plugin-in', 'section-state-in-sec_1-st_1', 'event-in-act_1', 'pageload-in-act_1', 'endpoint-in-ep_1', 'consumedEvents-in-ev_1', 'topics:in:t_1', 'store-field-in-f_1', 'page-ref-in', 'rtc-right-in-rtc_1', 'database-target', 'storage-ref-header'",
        ),
      sequenceOrder: z.number().optional().describe("Optional execution order for multi-step WebPage action wires"),
    }),
  },
);

export const deleteEdgeTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    await convexRemoveEdge(convex, projectId, input.edgeId);
    return JSON.stringify({
      ok: true,
      edgeId: input.edgeId,
      message: `Removed edge ${input.edgeId}.`,
    });
  },
  {
    name: "delete_graph_edge",
    description: "Remove an existing edge from the canvas by its edgeId.",
    schema: z.object({
      edgeId: z.string(),
    }),
  },
);
