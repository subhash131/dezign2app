import { ConvexHttpClient } from "convex/browser";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import type {
  BackendEdgeType,
  BackendNodeData,
  BackendNodeType,
  CanvasAuthNodeData,
  CanvasEntityNodeData,
  CanvasWebAppNodeData,
  EdgeData,
  IdentityProviderWithNode,
  Parameter,
  PipelineStepDraft,
  RawEdgeRecord,
  RawEndpointRecord,
  RawEventRecord,
  RawNodeRecord,
  RawTestCaseRecord,
} from "@workspace/canvas";
import type { TargetedCanvasElementsInput } from "@workspace/types";

export type CanvasNodeDataRecord = Omit<
  BackendNodeData,
  "authMode" | "dbType" | "framework" | "inputSchema" | "returnSchema"
> & {
  authMode?: CanvasWebAppNodeData["authMode"] | CanvasAuthNodeData["authMode"];
  dbType?: CanvasEntityNodeData["dbType"] | "nosql";
  framework?: CanvasAuthNodeData["framework"] | string;
  inputSchema?: Array<
    | Parameter
    | {
        id?: string;
        name: string;
        type: string;
        required?: boolean;
        isArray?: boolean;
        description?: string;
      }
  >;
  returnSchema?: Array<
    | Parameter
    | {
        id?: string;
        name: string;
        type: string;
        required?: boolean;
        isArray?: boolean;
        description?: string;
      }
  >;
} & Record<string, unknown>;

export interface FetchedCanvasNode extends Omit<RawNodeRecord, "type" | "data"> {
  nodeId: string;
  type: BackendNodeType | (string & {});
  position: { x: number; y: number };
  data?: CanvasNodeDataRecord;
}

export interface FetchedCanvasEdge
  extends Omit<RawEdgeRecord, "type" | "sourceHandle" | "targetHandle" | "data"> {
  edgeId: string;
  source: string;
  target: string;
  type: BackendEdgeType | (string & {});
  sourceHandle?: string;
  targetHandle?: string;
  data?: EdgeData & Record<string, unknown>;
}

export type CanvasSnapshotEndpointRecord =
  | RawEndpointRecord
  | (Omit<Partial<RawEndpointRecord>, "pipelineSteps" | "publishedEvents"> & {
      id: string;
      nodeId: string;
      name: string;
      type: string;
      pipelineSteps?: Array<
        | PipelineStepDraft
        | (Omit<
            Partial<PipelineStepDraft>,
            "type" | "langGraphMessagesConfig" | "inputBindings" | "functionRef"
          > & {
            name: string;
            type: string;
            inputBindings?: Array<{
              argName: string;
              source: { kind: string; [k: string]: unknown };
            }>;
            functionRef?: { name?: string; importPath?: string; [k: string]: unknown };
            langGraphMessagesConfig?: Record<string, unknown>;
            [key: string]: unknown;
          })
      >;
      publishedEvents?: Array<Record<string, unknown>>;
      [key: string]: unknown;
    });

export type CanvasSnapshotTestCaseRecord = (
  | RawTestCaseRecord
  | (Partial<RawTestCaseRecord> & { id: string })
) & {
  label?: string;
  targetRouteId?: string;
  initialState?: Record<string, unknown>;
  expectedState?: Record<string, unknown>;
  expectedPath?: string[];
  lastError?: string;
};

export interface FetchedCanvasElements {
  rawNodes: FetchedCanvasNode[];
  rawEdges: FetchedCanvasEdge[];
  endpoints: Array<CanvasSnapshotEndpointRecord & Record<string, unknown>>;
  events: Array<RawEventRecord & Record<string, unknown>>;
  identityProviders: Array<IdentityProviderWithNode & Record<string, unknown>>;
  testCases: CanvasSnapshotTestCaseRecord[];
}

export type CanvasSnapshotNodeData = CanvasNodeDataRecord;

export interface CanvasSnapshotElements {
  nodes?: Array<
    Omit<RawNodeRecord, "type" | "data"> & {
      type?: BackendNodeType | (string & {});
      data?: CanvasNodeDataRecord | Record<string, unknown>;
      position?: { x: number; y: number };
      selected?: boolean;
      dragging?: boolean;
      measured?: { width?: number; height?: number };
    }
  >;
  edges?: Array<
    Omit<RawEdgeRecord, "type" | "sourceHandle" | "targetHandle" | "data"> & {
      source?: string;
      target?: string;
      type?: BackendEdgeType | (string & {});
      sourceHandle?: string | null;
      targetHandle?: string | null;
      label?: string;
      data?: EdgeData | Record<string, unknown>;
    }
  >;
  endpoints?: CanvasSnapshotEndpointRecord[];
  events?: Array<
    | RawEventRecord
    | (Partial<RawEventRecord> & {
        id: string;
        nodeId: string;
        name?: string;
        variant?: "publish" | "consume";
      })
  >;
  identityProviders?: Array<
    | IdentityProviderWithNode
    | { id?: string; nodeId?: string; name?: string; [key: string]: unknown }
  >;
  testCases?: CanvasSnapshotTestCaseRecord[];
}

export interface FreshCanvasSnapshotResult {
  snapshot?: FetchedCanvasElements;
  revision?: number;
  refreshed: boolean;
}

export async function fetchCanvasElements(
  convex: ConvexHttpClient,
  projectId: string,
  view: "all" | "architecture" | "schema" = "all",
): Promise<FetchedCanvasElements> {
  const elements = await convex.query(api.canvas.getBackendElements, {
    projectId: projectId as Id<"projects">,
    view,
  });
  return {
    rawNodes: (elements.nodes || []) as FetchedCanvasNode[],
    rawEdges: (elements.edges || []) as FetchedCanvasEdge[],
    endpoints: (elements.endpoints || []) as FetchedCanvasElements["endpoints"],
    events: (elements.events || []) as FetchedCanvasElements["events"],
    identityProviders: (elements.identityProviders ||
      []) as FetchedCanvasElements["identityProviders"],
    testCases: (elements.testCases || []) as CanvasSnapshotTestCaseRecord[],
  };
}

export async function fetchCanvasRevision(
  convex: ConvexHttpClient,
  projectId: string,
): Promise<number | null> {
  if (typeof convex?.query !== "function") {
    return null;
  }
  try {
    const res = await convex.query(api.canvas.getCanvasRevision, {
      projectId: projectId as Id<"projects">,
    });
    return typeof res?.revision === "number" ? res.revision : null;
  } catch {
    return null;
  }
}

export async function fetchTargetedCanvasElements(
  convex: ConvexHttpClient,
  projectId: string,
  input: TargetedCanvasElementsInput,
): Promise<FetchedCanvasElements> {
  const elements = await convex.query(api.canvas.getTargetedBackendElements, {
    projectId: projectId as Id<"projects">,
    ...input,
  });
  return {
    rawNodes: (elements.nodes || []) as FetchedCanvasNode[],
    rawEdges: (elements.edges || []) as FetchedCanvasEdge[],
    endpoints: (elements.endpoints || []) as FetchedCanvasElements["endpoints"],
    events: (elements.events || []) as FetchedCanvasElements["events"],
    identityProviders: (elements.identityProviders ||
      []) as FetchedCanvasElements["identityProviders"],
    testCases: (elements.testCases || []) as CanvasSnapshotTestCaseRecord[],
  };
}
