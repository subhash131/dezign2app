import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { convexRemoveEdge } from "../../utils";
import { applyConnectionWithEffects, resolveToolContext } from "../shared";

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
      upsertExisting: Boolean(input.sequenceOrder),
    });
    return JSON.stringify(res);
  },
  {
    name: "connect_graph_nodes",
    description:
      "Generic fallback tool to validate and wire two ArchitectureView or SchemaView nodes using `@workspace/canvas` `isValidConnection()`. Prefer the dedicated typed edge tools (`connect_web_page_to_zone`, `connect_foreign_key_edge`, `connect_database_edge`, `connect_identity_edge`, `connect_messaging_edge`, `connect_langgraph_edge`, `connect_websocket_edge`, `connect_state_store_edge`, `connect_storage_edge`, `connect_type_reference_edge`, `connect_payments_edge`, `connect_email_edge`, `connect_action_flow_edge`, `connect_service_call_edge`) whenever configuring edge-specific schema metadata or restrictions.",
    schema: z.object({
      sourceNodeId: z
        .string()
        .describe("Source node ID"),
      targetNodeId: z
        .string()
        .describe("Target node ID"),
      sourceHandle: z
        .string()
        .optional()
        .describe(
          "Exact ReactFlow source handle ID. Examples: 'auth-out', 'events-act_1', 'rtc-out-rtc_1', 'store-field-out-f_1', 'endpoint-out-ep_1', 'publishedEvents-out-ev_1', 'topics:out:t_1', 'func-out-createOrder', 'buckets:out:b_1', 'langgraph-out', 'ref-out', 'ws-emit-out-wse_1', 'ws-listen-out-wsl_1', 'ws-client-emit-out-wsce_1', 'ws-client-listen-out-wscl_1'.",
        ),
      targetHandle: z
        .string()
        .optional()
        .describe(
          "Exact ReactFlow target handle ID. Examples: 'auth-in', 'payments-plugin-in', 'section-state-in-sec_1-st_1', 'event-in-act_1', 'pageload-in-act_1', 'websocket-in-act_1', 'endpoint-in-ep_1', 'consumedEvents-in-ev_1', 'topics:in:t_1', 'store-field-in-f_1', 'page-ref-in', 'rtc-right-in-rtc_1', 'ws-listen-in-wsl_<wsId>_<lsId>', 'database-target', 'storage-ref-header', 'ws-node-in', 'ws-emit-in-wse_1', 'ws-listen-in-wsl_1', 'ws-client-emit-in-wsce_1', 'ws-client-listen-in-wscl_1'.",
        ),
      sequenceOrder: z
        .number()
        .optional()
        .describe("Optional execution order for multi-step WebPage action wires"),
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
