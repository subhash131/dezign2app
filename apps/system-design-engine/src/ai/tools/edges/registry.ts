import { tool, type StructuredToolInterface } from "@langchain/core/tools";
import type { BackendEdgeType, EndpointLikeRecord, EventLikeRecord } from "@workspace/canvas";
import { z } from "zod";
import type { FetchedCanvasElements } from "../../utils";
import { fetchCanvasElements } from "../../utils";
import {
  applyConnectionWithEffects,
  normalizeNodeHandleId,
  resolveToolContext,
  snapshotToCanvasRecords,
  type CanvasEdgeRecord,
  type CanvasNodeRecord,
} from "../shared";

export interface EdgeBeforeConnectContext<TInput> {
  input: TInput;
  snapshot: FetchedCanvasElements;
  nodes: CanvasNodeRecord[];
  edges: CanvasEdgeRecord[];
  endpoints: EndpointLikeRecord[];
  events: EventLikeRecord[];
  sourceNode: CanvasNodeRecord;
  targetNode: CanvasNodeRecord;
  sourceHandle?: string;
  targetHandle?: string;
}

export type EdgeBeforeConnectResult =
  | {
      valid: true;
      sourceNodeId?: string;
      targetNodeId?: string;
      sourceHandle?: string;
      targetHandle?: string;
      extraEdgeData?: Record<string, unknown>;
      extraLabel?: string;
      extraNodePatches?: Array<{ nodeId: string; dataPatch: Record<string, unknown> }>;
    }
  | {
      valid: false;
      error: string;
      message: string;
    };

export interface EdgeToolMetadata {
  kind: string;
  name: string;
  description: string;
  edgeTypes: readonly BackendEdgeType[];
  allowedSourceNodeTypes?: readonly string[];
  allowedTargetNodeTypes?: readonly string[];
  requireAnyNodeTypes?: readonly string[];
  formatLog?: (args: Record<string, unknown>) => string;
}

export interface DefineEdgeToolConfig<TSchema extends z.ZodRawShape>
  extends EdgeToolMetadata {
  schema: z.ZodObject<TSchema>;
  beforeConnect?: (
    ctx: EdgeBeforeConnectContext<z.infer<z.ZodObject<TSchema>>>,
  ) => Promise<EdgeBeforeConnectResult> | EdgeBeforeConnectResult;
  extractEdgeData?: (
    input: z.infer<z.ZodObject<TSchema>>,
    ctx: EdgeBeforeConnectContext<z.infer<z.ZodObject<TSchema>>>,
  ) => Record<string, unknown> | undefined;
}

export interface RegisteredEdgeTool {
  metadata: EdgeToolMetadata;
  tool: StructuredToolInterface;
}

export const baseEdgeEndpointSchema = {
  sourceNodeId: z.string().describe("Source node ID"),
  targetNodeId: z.string().describe("Target node ID"),
  sourceHandle: z.string().optional().describe("Exact source handle ID"),
  targetHandle: z.string().optional().describe("Exact target handle ID"),
};

/** Drops undefined values before merging into persisted edge.data. */
export function pickDefinedEdgeData(
  entries: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entries)) {
    if (value !== undefined) {
      cleaned[key] = value;
    }
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

export function failEdgeResult(error: string, message: string) {
  return JSON.stringify({
    ok: false,
    error,
    message,
    createdNodeIds: [],
  });
}

function defaultFormatEdgeLog(name: string, args: Record<string, unknown>): string {
  const src = typeof args.sourceNodeId === "string" ? args.sourceNodeId : "";
  const tgt = typeof args.targetNodeId === "string" ? args.targetNodeId : "";
  const srcHandle = typeof args.sourceHandle === "string" ? args.sourceHandle : "";
  const tgtHandle = typeof args.targetHandle === "string" ? args.targetHandle : "";
  if (src && tgt) {
    const srcPart = srcHandle ? `${src}:${srcHandle}` : src;
    const tgtPart = tgtHandle ? `${tgtHandle}:${tgt}` : tgt;
    return `${name}: ${srcPart} -> ${tgtPart}`;
  }
  return typeof args.intent === "string" && args.intent
    ? `${name}: ${args.intent.slice(0, 60)}`
    : name;
}

/**
 * Factory for schema-typed, rule-enforced edge connection tools with upsert semantics.
 * Adding a new edge kind only requires calling `defineEdgeTool(...)` in a new file
 * under `src/ai/tools/edges/` and exporting it from `edges/index.ts`.
 */
export function defineEdgeTool<
  TSchema extends z.ZodRawShape & {
    sourceNodeId: z.ZodTypeAny;
    targetNodeId: z.ZodTypeAny;
    sourceHandle?: z.ZodTypeAny;
    targetHandle?: z.ZodTypeAny;
  },
>(config: DefineEdgeToolConfig<TSchema>): RegisteredEdgeTool {
  const edgeTool = tool(
    async (rawInput, runConfig) => {
      const input = rawInput as z.infer<z.ZodObject<TSchema>> & {
        sourceNodeId: string;
        targetNodeId: string;
        sourceHandle?: string;
        targetHandle?: string;
        label?: string;
      };
      const { projectId, convex } = resolveToolContext(runConfig);
      const snapshot = await fetchCanvasElements(convex, projectId);
      const { nodes, edges, endpoints, events } = snapshotToCanvasRecords(snapshot);

      const sourceNode = nodes.find((n) => n.id === input.sourceNodeId);
      const targetNode = nodes.find((n) => n.id === input.targetNodeId);

      if (!sourceNode || !targetNode) {
        const missingId = !sourceNode ? input.sourceNodeId : input.targetNodeId;
        return failEdgeResult(
          "missing_node",
          `Node "${missingId}" not found on canvas for ${config.name}.`,
        );
      }

      const sType = sourceNode.type || "";
      const tType = targetNode.type || "";

      if (
        config.allowedSourceNodeTypes &&
        config.allowedSourceNodeTypes.length > 0 &&
        !config.allowedSourceNodeTypes.includes(sType)
      ) {
        return failEdgeResult(
          "invalid_source_node_type",
          `${config.name} does not accept source node type "${sType}" (${sourceNode.id}). Expected one of: ${config.allowedSourceNodeTypes.join(", ")}.`,
        );
      }

      if (
        config.allowedTargetNodeTypes &&
        config.allowedTargetNodeTypes.length > 0 &&
        !config.allowedTargetNodeTypes.includes(tType)
      ) {
        return failEdgeResult(
          "invalid_target_node_type",
          `${config.name} does not accept target node type "${tType}" (${targetNode.id}). Expected one of: ${config.allowedTargetNodeTypes.join(", ")}.`,
        );
      }

      if (
        config.requireAnyNodeTypes &&
        config.requireAnyNodeTypes.length > 0 &&
        !config.requireAnyNodeTypes.includes(sType) &&
        !config.requireAnyNodeTypes.includes(tType)
      ) {
        return failEdgeResult(
          "invalid_edge_participants",
          `${config.name} requires at least one participant of type [${config.requireAnyNodeTypes.join(", ")}], got "${sType}" -> "${tType}".`,
        );
      }

      const normalizedSourceHandle = normalizeNodeHandleId({
        node: sourceNode,
        handleId: input.sourceHandle,
        direction: "source",
        endpoints,
        events,
      });
      const normalizedTargetHandle = normalizeNodeHandleId({
        node: targetNode,
        handleId: input.targetHandle,
        direction: "target",
        endpoints,
        events,
      });

      const ctx: EdgeBeforeConnectContext<z.infer<z.ZodObject<TSchema>>> = {
        input,
        snapshot,
        nodes,
        edges,
        endpoints,
        events,
        sourceNode,
        targetNode,
        sourceHandle: normalizedSourceHandle,
        targetHandle: normalizedTargetHandle,
      };

      let effectiveSourceNodeId: string = input.sourceNodeId;
      let effectiveTargetNodeId: string = input.targetNodeId;
      let effectiveSourceHandle: string | undefined = normalizedSourceHandle;
      let effectiveTargetHandle: string | undefined = normalizedTargetHandle;
      let extraEdgeData = config.extractEdgeData?.(input, ctx);
      let extraLabel = typeof input.label === "string" ? input.label : undefined;
      let extraNodePatches:
        | Array<{ nodeId: string; dataPatch: Record<string, unknown> }>
        | undefined;

      if (config.beforeConnect) {
        const pre = await config.beforeConnect(ctx);
        if (!pre.valid) {
          return failEdgeResult(pre.error, pre.message);
        }
        if (pre.sourceNodeId) effectiveSourceNodeId = pre.sourceNodeId;
        if (pre.targetNodeId) effectiveTargetNodeId = pre.targetNodeId;
        if (pre.sourceHandle !== undefined) effectiveSourceHandle = pre.sourceHandle;
        if (pre.targetHandle !== undefined) effectiveTargetHandle = pre.targetHandle;
        if (pre.extraEdgeData) {
          extraEdgeData = { ...(extraEdgeData || {}), ...pre.extraEdgeData };
        }
        if (pre.extraLabel !== undefined) extraLabel = pre.extraLabel;
        if (pre.extraNodePatches) extraNodePatches = pre.extraNodePatches;
      }

      const res = await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: effectiveSourceNodeId,
        targetNodeId: effectiveTargetNodeId,
        sourceHandle: effectiveSourceHandle,
        targetHandle: effectiveTargetHandle,
        extraEdgeData,
        extraLabel,
        extraNodePatches,
        allowedEdgeTypes: config.edgeTypes,
        upsertExisting: true,
        preloadedSnapshot: snapshot,
      });

      return JSON.stringify({
        ...res,
        edgeKind: config.kind,
      });
    },
    {
      name: config.name,
      description: config.description,
      schema: config.schema,
    },
  );

  return {
    metadata: {
      kind: config.kind,
      name: config.name,
      description: config.description,
      edgeTypes: config.edgeTypes,
      allowedSourceNodeTypes: config.allowedSourceNodeTypes,
      allowedTargetNodeTypes: config.allowedTargetNodeTypes,
      requireAnyNodeTypes: config.requireAnyNodeTypes,
      formatLog: config.formatLog ?? ((args) => defaultFormatEdgeLog(config.name, args)),
    },
    tool: edgeTool,
  };
}
