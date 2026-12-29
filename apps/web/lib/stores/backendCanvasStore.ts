import { create } from "zustand";
import {
  BackendCanvasState,
  CanvasSnapshotState,
  EndpointWithNode,
  EventWithNode,
  IdentityProviderWithNode,
} from "./backendCanvas/types";
import { parseResourceHandle, mergeNodePools, findNodeInPools } from "./backendCanvas/utils";
import { createNodeSlice } from "./backendCanvas/slices/nodeSlice";
import { createEdgeSlice } from "./backendCanvas/slices/edgeSlice";
import { createEndpointSlice } from "./backendCanvas/slices/endpointSlice";
import { createEventSlice } from "./backendCanvas/slices/eventSlice";
import { createIdentityProviderSlice } from "./backendCanvas/slices/identityProviderSlice";
import { createSyncSlice } from "./backendCanvas/slices/syncSlice";
import { createHistorySlice } from "./backendCanvas/slices/historySlice";

import { isSchemaCanvasNodeType } from "@workspace/canvas";

export { parseResourceHandle };
export type {
  BackendCanvasState,
  CanvasSnapshotState,
  EndpointWithNode,
  EventWithNode,
  IdentityProviderWithNode,
};

const EMPTY_SCHEMA_NODES: BackendNode[] = [];
import type { BackendNode } from "@/types/canvas";

const schemaNodesFallbackCache = new WeakMap<BackendNode[], BackendNode[]>();
/**
 * Selects schema nodes cleanly across both views:
 * - In ArchitectureView, `state.schemaNodes` holds the read-only schema catalog (stable reference across architecture drags).
 * - In SchemaView (or unit tests populating only `state.nodes`), falls back to schema nodes in `state.nodes`.
 * Memoized by `state.nodes` reference so Zustand/React useSyncExternalStore snapshots stay referentially stable.
 */
export function selectSchemaNodes(
  state: Pick<BackendCanvasState, "nodes" | "schemaNodes">,
): BackendNode[] {
  if (state.schemaNodes.length > 0) {
    return state.schemaNodes;
  }
  const cached = schemaNodesFallbackCache.get(state.nodes);
  if (cached) return cached;
  const fromNodes = state.nodes.filter((n) => isSchemaCanvasNodeType(n.type));
  const result = fromNodes.length > 0 ? fromNodes : EMPTY_SCHEMA_NODES;
  schemaNodesFallbackCache.set(state.nodes, result);
  return result;
}

/**
 * Finds a node by ID in either `state.nodes` or `state.schemaNodes`.
 */
export function selectCanvasNodeById(
  state: Pick<BackendCanvasState, "nodes" | "schemaNodes">,
  nodeId: string | null | undefined,
): BackendNode | undefined {
  return findNodeInPools(state.nodes, state.schemaNodes, nodeId);
}

/**
 * Combines `state.nodes` and `state.schemaNodes` without duplicates.
 * Memoized by `(state.nodes, state.schemaNodes)` references so Zustand selectors remain referentially stable.
 */
export function getCombinedCanvasNodes(
  state: Pick<BackendCanvasState, "nodes" | "schemaNodes">,
): BackendNode[] {
  return mergeNodePools(state.nodes, state.schemaNodes);
}

export const useBackendCanvasStore = create<BackendCanvasState>((set, get) => ({
  ...createSyncSlice(set),
  ...createHistorySlice(set, get),
  ...createNodeSlice(set, get),
  ...createEdgeSlice(set, get),
  ...createEndpointSlice(set, get),
  ...createEventSlice(set, get),
  ...createIdentityProviderSlice(set, get),
}));
