import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  buildLangGraphData,
  generateCanvasId,
  getEndpointInHandle,
  LANGGRAPH_OUT_HANDLE,
} from "@workspace/canvas";
import { computeNextTierPosition } from "../layout/tierLayout";
import { convexUpsertNode, fetchCanvasElements } from "../utils";
import {
  applyConnectionWithEffects,
  resolveToolContext,
  snapshotToCanvasRecords,
} from "./shared";

export const upsertLangGraphAgentTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId && n.type === "langgraph")
      : undefined;
    const nodeId = existing?.id || generateCanvasId("lg");

    const built = buildLangGraphData({
      label: input.label,
      description: input.description,
      recursionLimit: input.recursionLimit,
      stepTimeoutMs: input.stepTimeoutMs,
      provider: input.provider,
      model: input.model,
      systemPrompt: input.systemPrompt,
      checkpointer: input.checkpointer,
      checkpointerNodeId: input.checkpointerNodeId,
      stateChannels: input.stateChannels,
      inputChannels: input.inputChannels,
      outputChannels: input.outputChannels,
    });

    const mergedData = existing ? { ...existing.data, ...built } : built;
    const position =
      existing?.position ||
      computeNextTierPosition(nodes, "langgraph", {
        anchorNodeId: input.wireToService?.serviceNodeId,
        offsetX: -360,
      });

    await convexUpsertNode(convex, projectId, nodeId, "langgraph", position, mergedData);

    let wireNote = "";
    if (input.wireToService) {
      const res = await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: nodeId,
        targetNodeId: input.wireToService.serviceNodeId,
        sourceHandle: LANGGRAPH_OUT_HANDLE,
        targetHandle: getEndpointInHandle(input.wireToService.endpointId),
      });
      wireNote = res.message;
    }

    return JSON.stringify({
      ok: true,
      nodeId,
      outHandle: LANGGRAPH_OUT_HANDLE,
      outputChannels: built.outputChannels.map((c) => ({
        id: c.id,
        name: c.name,
        outHandle: `channel-out-${c.id}`,
      })),
      wireNote,
    });
  },
  {
    name: "upsert_langgraph_agent",
    description:
      "Create or update a LangGraph AI Agent node (`stateChannels`, `inputChannels`, `outputChannels`, `graphSteps`, valid `START`->step->`END` `graphEdges`, LLM provider/model, memory checkpointer) and optionally wire `langgraph-out` -> a Service endpoint (`langgraph_invoke` pipeline step).",
    schema: z.object({
      nodeId: z.string().optional(),
      label: z.string(),
      description: z.string().optional(),
      provider: z.string().optional().describe("e.g. 'groq', 'openai', 'anthropic', 'google'"),
      model: z.string().optional(),
      systemPrompt: z.string().optional(),
      checkpointer: z.string().optional().describe("'memory' | 'postgres' | 'redis'"),
      checkpointerNodeId: z.string().optional(),
      recursionLimit: z.number().optional(),
      stepTimeoutMs: z.number().optional(),
      stateChannels: z
        .array(
          z.object({
            key: z.string(),
            type: z.enum(["messages", "string", "number", "boolean", "array", "object"]),
            reducer: z.string(),
          }),
        )
        .optional(),
      inputChannels: z
        .array(
          z.object({
            key: z.string(),
            type: z.enum(["string", "messages", "json", "number", "boolean", "object", "array"]).optional(),
            required: z.boolean().optional(),
            stateChannelKey: z.string().optional(),
          }),
        )
        .optional(),
      outputChannels: z
        .array(
          z.object({
            id: z.string().optional(),
            name: z.string(),
            type: z.enum(["sse", "websocket", "event", "webhook", "rest"]).optional(),
            targetStateChannel: z.string().optional(),
          }),
        )
        .optional(),
      wireToService: z
        .object({
          serviceNodeId: z.string(),
          endpointId: z.string(),
        })
        .optional(),
    }),
  },
);
