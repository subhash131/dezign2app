import type { FunctionReturnType } from "convex/server";
import type { api } from "@workspace/backend/_generated/api";
import type { Doc } from "@workspace/backend/_generated/dataModel";
import {
  isBackendNode,
  isBackendEdgeType,
  type Endpoint,
  type AnyMessagingResource,
} from "@workspace/canvas";
import {
  endpointSchema,
  publishedEventSchema,
  consumedEventSchema,
  nodeDataSchemas,
} from "@workspace/canvas/schemas";
import { parseResourceHandle } from "@/lib/stores/backendCanvasStore";
import type { BackendEdge, BackendNode, SimulationTestCase } from "@/types/canvas";

export type BackendElementsResult = FunctionReturnType<
  typeof api.canvas.getBackendElements
>;

export interface HydratedProjectElements {
  nodes: BackendNode[];
  edges: BackendEdge[];
  endpoints: Array<Endpoint & { nodeId: string }>;
  events: Array<
    AnyMessagingResource & {
      nodeId: string;
      variant: "publish" | "consume";
    }
  >;
  testCases: SimulationTestCase[];
}

/**
 * Maps raw Convex `getBackendElements` output into typed `BackendNode[]`,
 * `BackendEdge[]`, endpoints, events, and test cases for compiler consumption.
 */
export function hydrateBackendElementsResult(
  fullElements: BackendElementsResult,
  fallbackTestCases: SimulationTestCase[] = [],
): HydratedProjectElements {
  const nodes: BackendNode[] = (fullElements.nodes ?? [])
    .filter(
      (
        row,
      ): row is (Doc<"canvas_architecture_nodes"> | Doc<"canvas_schema_nodes">) & {
        type: BackendNode["type"];
      } => isBackendNode(row.type),
    )
    .map((row): BackendNode => {
      const pos = row.data?.position ?? row.position;
      const schema = nodeDataSchemas[row.type];
      const parsed = schema?.safeParse({
        label: row.data?.label ?? row.nodeId,
        ...row.data,
        position: pos,
      });
      const data: BackendNode["data"] =
        parsed && parsed.success
          ? parsed.data
          : ({
              label: row.data?.label ?? row.nodeId,
              ...row.data,
              position: pos,
            } as BackendNode["data"]);
      return {
        id: row.nodeId,
        type: row.type,
        position: pos,
        data,
        fractionalIndex: row.fractionalIndex,
        parentId: row.data?.parentId,
      };
    });

  const edges: BackendEdge[] = (fullElements.edges ?? [])
    .filter((row) => isBackendEdgeType(row.type))
    .map((row): BackendEdge => {
      const src = parseResourceHandle(row.sourceHandle);
      const tgt = parseResourceHandle(row.targetHandle);
      return {
        id: row.edgeId,
        source: row.source,
        target: row.target,
        type: isBackendEdgeType(row.type) ? row.type : "connection",
        sourceHandle: row.sourceHandle ?? undefined,
        targetHandle: row.targetHandle ?? undefined,
        sourceResourceId: src?.resourceId,
        targetResourceId: tgt?.resourceId,
        resourceType: tgt?.resourceType ?? src?.resourceType,
        data: row.data,
        fractionalIndex: row.fractionalIndex,
      };
    });

  const endpoints = (fullElements.endpoints ?? []).map((ep) => ({
    ...endpointSchema.parse(ep),
    nodeId: ep.nodeId,
  }));

  const events = (fullElements.events ?? []).map((ev) => {
    if (ev.variant === "consume") {
      return {
        ...consumedEventSchema.parse(ev),
        nodeId: ev.nodeId,
        variant: "consume" as const,
      };
    }
    return {
      ...publishedEventSchema.parse(ev),
      nodeId: ev.nodeId,
      variant: "publish" as const,
    };
  });

  return {
    nodes,
    edges,
    endpoints,
    events,
    testCases: fullElements.testCases ?? fallbackTestCases,
  };
}
