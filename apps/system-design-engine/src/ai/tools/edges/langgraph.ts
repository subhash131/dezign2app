import {
  BACKEND_EDGE_CONNECTION,
  BACKEND_EDGE_MESSAGE,
  LANGGRAPH_OUT_HANDLE,
} from "@workspace/canvas";
import { langGraphEdgeDataSchema } from "@workspace/canvas/schemas";
import { z } from "zod";
import {
  baseEdgeEndpointSchema,
  defineEdgeTool,
  pickDefinedEdgeData,
} from "./registry";

const LANGGRAPH_PARTICIPANT_TYPES = ["langgraph", "langgraph_step", "llm"] as const;

export const langGraphEdgeEntry = defineEdgeTool({
  kind: "langgraph",
  name: "connect_langgraph_edge",
  description:
    "Create or update a LangGraph route invocation or agent step edge (`service`/`event`/`worker` <-> `langgraph`, `llm` <-> `langgraph_step`, `langgraph_step` <-> `langgraph_step`/`service`/`database`). Supports `payloadMapping`, `preInvokeLogicMode`/`Prompt`/`Code`, `responseExecutionMode` ('sync'|'stream'|'async_ack'), `responseOutputMode` ('full'|'selected'), `responseFields`, and `postInvokeLogicMode`/`Prompt`/`Code`. Auto-adds/syncs `langgraph_invoke` pipeline steps.",
  edgeTypes: [BACKEND_EDGE_CONNECTION, BACKEND_EDGE_MESSAGE],
  requireAnyNodeTypes: LANGGRAPH_PARTICIPANT_TYPES,
  schema: z.object({
    ...baseEdgeEndpointSchema,
    ...langGraphEdgeDataSchema.shape,
  }),
  beforeConnect: ({ sourceNode, targetNode, sourceHandle, targetHandle }) => {
    const sType = sourceNode.type || "";
    const tType = targetNode.type || "";
    let effSourceHandle = sourceHandle;
    let effTargetHandle = targetHandle;

    if (sType === "langgraph" && !effSourceHandle) {
      effSourceHandle = LANGGRAPH_OUT_HANDLE;
    }
    if (tType === "langgraph" && !effTargetHandle) {
      effTargetHandle = "langgraph-in";
    }

    return {
      valid: true,
      sourceHandle: effSourceHandle,
      targetHandle: effTargetHandle,
    };
  },
  extractEdgeData: (input) =>
    pickDefinedEdgeData({
      payloadMapping: input.payloadMapping,
      preInvokeLogicMode: input.preInvokeLogicMode,
      preInvokePrompt: input.preInvokePrompt,
      preInvokeCode: input.preInvokeCode,
      responseExecutionMode: input.responseExecutionMode,
      responseOutputMode: input.responseOutputMode,
      responseFields: input.responseFields,
      postInvokeLogicMode: input.postInvokeLogicMode,
      postInvokePrompt: input.postInvokePrompt,
      postInvokeCode: input.postInvokeCode,
      label: input.label,
    }),
  formatLog: (args) => {
    const src = typeof args.sourceNodeId === "string" ? args.sourceNodeId : "source";
    const tgt = typeof args.targetNodeId === "string" ? args.targetNodeId : "langgraph";
    return `LangGraph Wire: ${src} -> ${tgt}`;
  },
});

export const connectLangGraphEdgeTool = langGraphEdgeEntry.tool;
