import React, { useEffect, useRef } from "react";
import { useQuery, useMutation } from "convex/react";
import { useShallow } from "zustand/react/shallow";
import { api } from "@workspace/backend/_generated/api";
import { Id, Doc } from "@workspace/backend/_generated/dataModel";
import {
  useBackendCanvasStore,
  parseResourceHandle,
  EndpointWithNode,
  EventWithNode,
  IdentityProviderWithNode,
} from "@/lib/stores/backendCanvasStore";
import { useDiskSyncStore } from "@/lib/stores/diskSyncStore";
import {
  ensureLangGraphDataReachability,
  hasLegacyEmbeddedLangGraphData,
  isBackendEdgeType,
  isBackendNode,
  isBackendNodeOfType,
  splitLangGraphNodeData,
} from "@workspace/canvas";
import { toSyncLangGraphStudioArgs } from "@workspace/backend/canvas/langgraphSyncPayload";
import {
  toConvexHookItem,
  toConvexPageSection,
  toConvexRealtimeConnection,
  toConvexWebPageAction,
} from "@workspace/backend/canvas/webPageSyncPayload";
import { sanitizeForConvex } from "@/lib/utils/convexSanitizer";
import {
  BackendCanvasView,
  BackendNode,
  BackendEdge,
  SimulationTestCase,
} from "@/types/canvas";

import { BackendCanvasAdapter } from "@/lib/canvas-adapters/backendAdapter";
import { useSimulationStore } from "@/lib/stores/simulationStore";
import { buildCompanionTypesNodeAndEdge } from "@/lib/stores/backendCanvas/node";
import { generateKeyBetween } from "fractional-indexing";
import { getLastIndex } from "@/lib/stores/backendCanvas/utils";
import { z } from "zod";
import { healDirectTransformerEdges } from "@/lib/stores/backendCanvas/edge/handlers/transformerConnect";
import { healOrphanedWebPageEdges } from "@/lib/stores/backendCanvas/edge/handlers/healOrphanedWebPageEdges";
import {
  endpointSchema,
  publishedEventSchema,
  consumedEventSchema,
  identityProviderSchema,
  nodeDataSchemas,
} from "@workspace/canvas/schemas";
import { healEndpointPipelineStepImportPaths, type StudioFrameNode } from "@workspace/canvas";
import {
  buildStudioDocsMap,
  type StudioDocumentRecord,
  type StudioNodeRowLike,
} from "@/lib/compiler/mergeStudioIntoNodes";

type CanvasNodeDoc = Doc<"canvas_architecture_nodes"> | Doc<"canvas_schema_nodes">;
type CanvasEdgeDoc = Doc<"canvas_architecture_edges"> | Doc<"canvas_schema_edges">;

function mapConvexRowToBackendNode(row: CanvasNodeDoc): BackendNode {
  const activePosition = row.data?.position ?? row.position;
  const rowWidth =
    typeof row.data?.width === "number" ? row.data.width : undefined;
  const rowHeight =
    typeof row.data?.height === "number" ? row.data.height : undefined;
  const rowStyle = row.data?.style;
  const nodeType: BackendNode["type"] = isBackendNode(row.type)
    ? row.type
    : "service";
  const schema = nodeDataSchemas[nodeType];
  const parsed = schema?.safeParse({
    label: row.data?.label ?? row.nodeId,
    ...row.data,
    position: activePosition,
  });
  const data: BackendNode["data"] =
    parsed && parsed.success
      ? parsed.data
      : { label: row.data?.label ?? row.nodeId, position: activePosition };

  return {
    id: row.nodeId,
    type: nodeType,
    position: activePosition,
    data,
    fractionalIndex: row.fractionalIndex,
    parentId: row.data?.parentId,
    width: rowWidth,
    height: rowHeight,
    style: rowStyle,
  };
}

function reconcileHydratedNodes(
  rawList: BackendNode[],
  localList: BackendNode[],
  isFirstHydration: boolean,
  pendingNodeIds: Set<string>,
  pendingNodeRemovalIds: Set<string>,
): BackendNode[] {
  const result: BackendNode[] = [];
  const addedIds = new Set<string>();

  const addNode = (node: BackendNode) => {
    if (addedIds.has(node.id)) return;
    if (!isFirstHydration && pendingNodeRemovalIds.has(node.id)) return;

    if (node.parentId && !addedIds.has(node.parentId)) {
      const parent =
        rawList.find((n) => n.id === node.parentId) ||
        (!isFirstHydration
          ? localList.find((n) => n.id === node.parentId)
          : undefined);
      if (parent) addNode(parent);
    }

    // Preserve local state for nodes currently being edited/dragged
    if (!isFirstHydration && pendingNodeIds.has(node.id)) {
      const localNode = localList.find((n) => n.id === node.id);
      if (localNode) {
        result.push(localNode);
        addedIds.add(node.id);
        return;
      }
    }

    result.push(node);
    addedIds.add(node.id);
  };

  rawList.forEach(addNode);

  // Also include any locally added nodes not yet returned by Convex
  if (!isFirstHydration) {
    localList.forEach((localNode) => {
      if (
        pendingNodeIds.has(localNode.id) &&
        !addedIds.has(localNode.id) &&
        !pendingNodeRemovalIds.has(localNode.id)
      ) {
        addNode(localNode);
      }
    });
  }

  return result;
}

export function useBackendSync(
  projectId: string,
  view: BackendCanvasView | "all",
) {
  const {
    setNodesAndEdges,
    pendingNodeUpserts,
    pendingNodeRemovals,
    pendingEdgeUpserts,
    pendingEdgeRemovals,
    pendingEndpointUpserts,
    pendingEndpointRemovals,
    pendingEventUpserts,
    pendingEventRemovals,
    pendingIdentityProviderUpserts,
    pendingIdentityProviderRemovals,
    clearPending,
  } = useBackendCanvasStore(
    useShallow((s) => ({
      setNodesAndEdges: s.setNodesAndEdges,
      pendingNodeUpserts: s.pendingNodeUpserts,
      pendingNodeRemovals: s.pendingNodeRemovals,
      pendingEdgeUpserts: s.pendingEdgeUpserts,
      pendingEdgeRemovals: s.pendingEdgeRemovals,
      pendingEndpointUpserts: s.pendingEndpointUpserts,
      pendingEndpointRemovals: s.pendingEndpointRemovals,
      pendingEventUpserts: s.pendingEventUpserts,
      pendingEventRemovals: s.pendingEventRemovals,
      pendingIdentityProviderUpserts: s.pendingIdentityProviderUpserts,
      pendingIdentityProviderRemovals: s.pendingIdentityProviderRemovals,
      clearPending: s.clearPending,
    })),
  );

  const storeProjectId = useBackendCanvasStore((s) => s.projectId);
  const isPreviewMode = useBackendCanvasStore((s) => s.isPreviewMode);
  const hasHydrated = useRef(false);
  const [isHydrated, setIsHydrated] = React.useState(false);
  const needsReset = storeProjectId !== projectId;

  // Reset must happen in a useEffect, NOT in the render body.
  // Calling set() during render triggers "Cannot update a component while
  // rendering a different component" because Zustand's set() schedules a
  // React state update synchronously.
  useEffect(() => {
    if (needsReset) {
      hasHydrated.current = false;
      setIsHydrated(false);
      useDiskSyncStore.getState().setHydratedScope(null);
      useBackendCanvasStore.getState().reset(projectId);
      useSimulationStore.setState({ testCases: [], selectedCaseId: undefined });
    }
  }, [needsReset, projectId]);

  const initialElements = useQuery(api.canvas.getBackendElements, {
    projectId: projectId as Id<"projects">,
    view,
  });

  const dbStudioDocs = useQuery(
    api.canvas.getStudioDocumentsByProject,
    !isPreviewMode && projectId && view === "architecture"
      ? { projectId: projectId as Id<"projects"> }
      : "skip",
  );
  const dbStudioNodes = useQuery(
    api.canvas.getStudioNodesByProject,
    !isPreviewMode && projectId && view === "architecture"
      ? { projectId: projectId as Id<"projects"> }
      : "skip",
  );

  useEffect(() => {
    if (isPreviewMode || view !== "architecture") return;
    if (dbStudioDocs === undefined && dbStudioNodes === undefined) return;
    const docsMap = buildStudioDocsMap(
      dbStudioDocs as StudioDocumentRecord[] | undefined,
      dbStudioNodes as StudioNodeRowLike[] | undefined,
    );
    const nextRoots: Record<string, StudioFrameNode> = {};
    for (const [pageId, doc] of Object.entries(docsMap)) {
      if (doc.studioRoot) {
        nextRoots[pageId] = doc.studioRoot;
      }
    }
    useBackendCanvasStore.getState().setStudioRootsByPageId(nextRoots);
  }, [dbStudioDocs, dbStudioNodes, isPreviewMode, view]);

  useEffect(() => {
    if (initialElements === undefined) {
      useDiskSyncStore.getState().setHydratedScope(null);
    }
  }, [initialElements, projectId, view]);

  const upsertNode = useMutation(api.canvas.upsertBackendNode);
  const syncWebPageSubResources = useMutation(api.canvas.syncWebPageSubResources);
  const syncLangGraphStudioState = useMutation(
    api.langgraph.syncLangGraphStudioState,
  );
  const removeNode = useMutation(api.canvas.removeBackendNode);
  const upsertEdge = useMutation(api.canvas.upsertBackendEdge);
  const removeEdge = useMutation(api.canvas.removeBackendEdge);
  const upsertEndpoint = useMutation(api.canvas.upsertBackendEndpoint);
  const removeEndpoint = useMutation(api.canvas.removeBackendEndpoint);
  const upsertEvent = useMutation(api.canvas.upsertBackendEvent);
  const removeEvent = useMutation(api.canvas.removeBackendEvent);
  const upsertIdentityProvider = useMutation(
    api.canvas.upsertBackendIdentityProvider,
  );
  const removeIdentityProvider = useMutation(
    api.canvas.removeBackendIdentityProvider,
  );

  // Hydrate from Convex
  useEffect(() => {
    if (initialElements === undefined || isPreviewMode) return;

    const isFirstHydration = !hasHydrated.current;
    hasHydrated.current = true;

    const rawNodes: BackendNode[] = (initialElements.nodes ?? []).map(
      (row: CanvasNodeDoc) => mapConvexRowToBackendNode(row),
    );
    const rawSchemaNodes: BackendNode[] = (
      initialElements.schemaNodes ?? []
    ).map((row: Doc<"canvas_schema_nodes">) => mapConvexRowToBackendNode(row));

    const store = useBackendCanvasStore.getState();
    const pendingNodeIds = new Set(store.pendingNodeUpserts.map((n) => n.id));
    const pendingNodeRemovalIds = new Set(store.pendingNodeRemovals);

    const pendingEdgeIds = new Set(store.pendingEdgeUpserts.map((e) => e.id));
    const pendingEdgeRemovalIds = new Set(store.pendingEdgeRemovals);

    const pendingEndpointIds = new Set(
      store.pendingEndpointUpserts.map((ep) => ep.id),
    );
    const pendingEndpointRemovalIds = new Set(
      store.pendingEndpointRemovals.map((r) => r.endpointId),
    );

    const pendingEventIds = new Set(
      store.pendingEventUpserts.map((ev) => ev.id),
    );
    const pendingEventRemovalIds = new Set(
      store.pendingEventRemovals.map((r) => r.eventId),
    );

    const pendingProviderIds = new Set(
      store.pendingIdentityProviderUpserts.map((p) => p.id),
    );
    const pendingProviderRemovalIds = new Set(
      store.pendingIdentityProviderRemovals.map((r) => r.providerId),
    );

    // Ensure parent nodes appear before child nodes for React Flow
    let nodesToSet = reconcileHydratedNodes(
      rawNodes,
      store.nodes,
      isFirstHydration,
      pendingNodeIds,
      pendingNodeRemovalIds,
    );
    const schemaNodesToSet = reconcileHydratedNodes(
      rawSchemaNodes,
      store.schemaNodes,
      isFirstHydration,
      pendingNodeIds,
      pendingNodeRemovalIds,
    );

    const edgesToSet: BackendEdge[] = [];
    const addedEdgeIds = new Set<string>();

    (initialElements.edges ?? []).forEach((row: CanvasEdgeDoc) => {
      if (!isFirstHydration && pendingEdgeRemovalIds.has(row.edgeId)) {
        return;
      }

      if (!isFirstHydration && pendingEdgeIds.has(row.edgeId)) {
        const localEdge = store.edges.find((e) => e.id === row.edgeId);
        if (localEdge) {
          edgesToSet.push(localEdge);
          addedEdgeIds.add(localEdge.id);
          return;
        }
      }

      if (!isBackendEdgeType(row.type)) return;
      const sourceResource = parseResourceHandle(row.sourceHandle);
      const targetResource = parseResourceHandle(row.targetHandle);
      const edge: BackendEdge = {
        id: row.edgeId,
        source: row.source,
        target: row.target,
        type: row.type,
        sourceHandle: row.sourceHandle ?? undefined,
        targetHandle: row.targetHandle ?? undefined,
        sourceResourceId: sourceResource?.resourceId,
        targetResourceId: targetResource?.resourceId,
        resourceType:
          targetResource?.resourceType ?? sourceResource?.resourceType,
        data: row.data,
        fractionalIndex: row.fractionalIndex,
      };
      edgesToSet.push(edge);
      addedEdgeIds.add(edge.id);
    });

    // Also include any locally added edges not yet in Convex
    if (!isFirstHydration) {
      store.edges.forEach((localEdge) => {
        if (
          pendingEdgeIds.has(localEdge.id) &&
          !addedEdgeIds.has(localEdge.id) &&
          !pendingEdgeRemovalIds.has(localEdge.id)
        ) {
          edgesToSet.push(localEdge);
          addedEdgeIds.add(localEdge.id);
        }
      });
    }

    // Only retain edges whose source and target nodes exist in the loaded node pools
    const nodeMap = new Map(
      [...nodesToSet, ...schemaNodesToSet].map((n) => [n.id, n]),
    );
    const validEdges = edgesToSet.filter(
      (e) => nodeMap.has(e.source) && nodeMap.has(e.target),
    );

    // Heal FK edges that were saved without column handles (e.g. created by AI).
    // Without handles, ReactFlow falls back to the first handle it finds on the node
    // which is `database-entity-target` at the top — making edges point to the card head.
    let healedEdges =
      view === "schema" || view === "all"
        ? validEdges.map((edge) => {
            if (
              edge.type !== "foreign-key" ||
              (edge.sourceHandle && edge.targetHandle)
            ) {
              return edge;
            }
            const srcNode = nodeMap.get(edge.source);
            const tgtNode = nodeMap.get(edge.target);
            if (
              srcNode?.type !== "entity" ||
              tgtNode?.type !== "entity" ||
              !srcNode.data?.columns ||
              !tgtNode.data?.columns
            ) {
              return edge;
            }
            const fkIdx = tgtNode.data.columns.findIndex(
              (c) =>
                c.isForeignKey &&
                (c.references?.table === srcNode.data.label ||
                  c.references?.table === srcNode.data.tableName),
            );
            const fkCol = fkIdx !== -1 ? tgtNode.data.columns[fkIdx] : undefined;
            let pkIdx = -1;
            if (fkCol?.references?.column) {
              pkIdx = srcNode.data.columns.findIndex(
                (c) => c.name === fkCol.references?.column,
              );
            }
            if (pkIdx === -1) {
              pkIdx = srcNode.data.columns.findIndex((c) => c.isPrimaryKey);
            }
            return {
              ...edge,
              sourceHandle:
                edge.sourceHandle ?? (pkIdx !== -1 ? `source-${pkIdx}` : undefined),
              targetHandle:
                edge.targetHandle ?? (fkIdx !== -1 ? `target-${fkIdx}` : undefined),
            };
          })
        : validEdges;

    const fullEndpointSchema = endpointSchema.extend({ nodeId: z.string() });
    const fullEventSchema = z.union([
      publishedEventSchema.extend({
        nodeId: z.string(),
        variant: z.literal("publish"),
      }),
      consumedEventSchema.extend({
        nodeId: z.string(),
        variant: z.literal("consume"),
      }),
    ]);
    const fullIdentityProviderSchema = identityProviderSchema.extend({
      nodeId: z.string(),
    });

    const healedEndpointsInput = healEndpointPipelineStepImportPaths(
      initialElements.endpoints || [],
      nodesToSet,
    );
    const rawEndpoints = z
      .array(fullEndpointSchema)
      .parse(healedEndpointsInput);
    const endpointsToSet: EndpointWithNode[] = [];
    const addedEndpointIds = new Set<string>();

    rawEndpoints.forEach((ep) => {
      if (!isFirstHydration && pendingEndpointRemovalIds.has(ep.id)) {
        return;
      }
      if (!isFirstHydration && pendingEndpointIds.has(ep.id)) {
        const local = store.endpoints.find((e) => e.id === ep.id);
        if (local) {
          endpointsToSet.push(local);
          addedEndpointIds.add(local.id);
          return;
        }
      }
      endpointsToSet.push(ep);
      addedEndpointIds.add(ep.id);
    });

    if (!isFirstHydration) {
      store.endpoints.forEach((local) => {
        if (
          pendingEndpointIds.has(local.id) &&
          !addedEndpointIds.has(local.id) &&
          !pendingEndpointRemovalIds.has(local.id)
        ) {
          endpointsToSet.push(local);
          addedEndpointIds.add(local.id);
        }
      });
    }

    const rawEvents = z
      .array(fullEventSchema)
      .parse(initialElements.events || []);
    const eventsToSet: EventWithNode[] = [];
    const addedEventIds = new Set<string>();

    rawEvents.forEach((ev) => {
      if (!isFirstHydration && pendingEventRemovalIds.has(ev.id)) {
        return;
      }
      if (!isFirstHydration && pendingEventIds.has(ev.id)) {
        const local = store.events.find((e) => e.id === ev.id);
        if (local) {
          eventsToSet.push(local);
          addedEventIds.add(local.id);
          return;
        }
      }
      eventsToSet.push(ev);
      addedEventIds.add(ev.id);
    });

    if (!isFirstHydration) {
      store.events.forEach((local) => {
        if (
          pendingEventIds.has(local.id) &&
          !addedEventIds.has(local.id) &&
          !pendingEventRemovalIds.has(local.id)
        ) {
          eventsToSet.push(local);
          addedEventIds.add(local.id);
        }
      });
    }

    const rawProviders = z
      .array(fullIdentityProviderSchema)
      .parse(initialElements.identityProviders || []);
    const providersToSet: IdentityProviderWithNode[] = [];
    const addedProviderIds = new Set<string>();

    rawProviders.forEach((p) => {
      if (!isFirstHydration && pendingProviderRemovalIds.has(p.id)) {
        return;
      }
      if (!isFirstHydration && pendingProviderIds.has(p.id)) {
        const local = store.identityProviders.find((ip) => ip.id === p.id);
        if (local) {
          providersToSet.push(local);
          addedProviderIds.add(local.id);
          return;
        }
      }
      providersToSet.push(p);
      addedProviderIds.add(p.id);
    });

    if (!isFirstHydration) {
      store.identityProviders.forEach((local) => {
        if (
          pendingProviderIds.has(local.id) &&
          !addedProviderIds.has(local.id) &&
          !pendingProviderRemovalIds.has(local.id)
        ) {
          providersToSet.push(local);
          addedProviderIds.add(local.id);
        }
      });
    }

    // Auto-reconcile and consolidate companion TypesNodes into a single EntityTypes node
    const schemaPoolForSync = view === "all" ? nodesToSet : schemaNodesToSet;
    const entityNodes = schemaPoolForSync.filter(
      (n) =>
        (n.type === "entity" || n.type === "redis_schema") &&
        !n.data?.skipTypesNode,
    );

    if (view !== "schema") {
      // Identify legacy individual entity types nodes to merge and eliminate
      const legacyEntityTypesNodes = nodesToSet.filter(
        (n) =>
          n.type === "types" &&
          n.id !== "types-entity-schemas" &&
          !n.data?.isEntitySchemas &&
          !n.data?.isExtended &&
          !n.data?.isPackageNode &&
          !n.data?.isServiceEndpointSchemas &&
          !n.id.startsWith("types-service-") &&
          (Boolean(n.data?.sourceEntityId) ||
            n.id.startsWith("types-from-entity-") ||
            n.data?.types?.some((t) => t.id.startsWith("type-entity-"))),
      );

      let consolidatedNode = nodesToSet.find(
        (n) =>
          n.type === "types" &&
          (n.id === "types-entity-schemas" ||
            Boolean(n.data?.isEntitySchemas) ||
            n.data?.label === "Entity Types"),
      );

      if (legacyEntityTypesNodes.length > 0) {
        const mergedTypes = [...(consolidatedNode?.data?.types || [])];
        const legacyNodeIds = new Set(legacyEntityTypesNodes.map((n) => n.id));

        legacyEntityTypesNodes.forEach((legNode) => {
          (legNode.data?.types || []).forEach((t) => {
            if (
              !mergedTypes.some(
                (existing) => existing.id === t.id || existing.name === t.name,
              )
            ) {
              mergedTypes.push(t);
            }
          });
        });

        const firstLegacyNode = legacyEntityTypesNodes[0];
        const fallbackIndex = generateKeyBetween(getLastIndex(nodesToSet), null);
        const fractionalIndex = firstLegacyNode
          ? firstLegacyNode.fractionalIndex
          : fallbackIndex;
        const initialPosition = firstLegacyNode
          ? firstLegacyNode.position
          : { x: 60, y: 60 };

        if (!consolidatedNode) {
          consolidatedNode = {
            id: "types-entity-schemas",
            type: "types",
            position: initialPosition,
            fractionalIndex,
            data: {
              label: "Entity Types",
              scope: "global",
              isEntitySchemas: true,
              sourceEntityName: "All Entities",
              entityUpdatedAt: Date.now(),
              types: mergedTypes,
            },
          };
          nodesToSet.push(consolidatedNode);
        } else {
          consolidatedNode = {
            ...consolidatedNode,
            data: {
              ...consolidatedNode.data,
              label: "Entity Types",
              isEntitySchemas: true,
              sourceEntityName: "All Entities",
              types: mergedTypes,
            },
          };
          const currentConsolidated = consolidatedNode;
          nodesToSet = nodesToSet.map((n) =>
            n.id === currentConsolidated.id ? currentConsolidated : n,
          );
        }

        const consolidatedId = consolidatedNode.id;

        const droppedEdgeIds = healedEdges
          .filter((edge) => legacyNodeIds.has(edge.target))
          .map((e) => e.id);

        // Re-route outgoing edges from legacy nodes to consolidated node, and drop incoming 'generates' to legacy nodes
        healedEdges = healedEdges
          .map((edge) => {
            if (legacyNodeIds.has(edge.source)) {
              return { ...edge, source: consolidatedId };
            }
            return edge;
          })
          .filter((edge) => !legacyNodeIds.has(edge.target));

        // Remove legacy nodes from state and record deletion in pendingNodeRemovals
        nodesToSet = nodesToSet.filter((n) => !legacyNodeIds.has(n.id));
        useBackendCanvasStore.setState((s) => ({
          pendingNodeRemovals: [
            ...s.pendingNodeRemovals,
            ...Array.from(legacyNodeIds),
          ],
          pendingEdgeRemovals: [
            ...s.pendingEdgeRemovals,
            ...droppedEdgeIds,
          ],
        }));
      }

      // Track truly-new nodes (not yet in DB) vs existing ones (already persisted).
      // Only new nodes go into pendingNodeUpserts — re-queuing existing nodes on every
      // Convex delivery was the source of the infinite upsertBackendNode write loop.
      const newlyCreatedTypesNodes: BackendNode[] = [];
      const newlyCreatedTypesEdges: BackendEdge[] = [];

      entityNodes.forEach((entity) => {
        const { typesNode, typesEdge, isExistingNode } =
          buildCompanionTypesNodeAndEdge(
            entity,
            [...nodesToSet, ...newlyCreatedTypesNodes],
            [...healedEdges, ...newlyCreatedTypesEdges],
          );

        if (isExistingNode) {
          // Node already exists in Convex — only update local state, do NOT enqueue a write.
          nodesToSet = nodesToSet.map((n) =>
            n.id === typesNode.id ? typesNode : n,
          );
        } else {
          // Genuinely new node — add to local state AND queue a DB write.
          nodesToSet.push(typesNode);
          newlyCreatedTypesNodes.push(typesNode);
        }

        if (
          !healedEdges.some((e) => e.id === typesEdge.id) &&
          !newlyCreatedTypesEdges.some((e) => e.id === typesEdge.id)
        ) {
          newlyCreatedTypesEdges.push(typesEdge);
          healedEdges.push(typesEdge);
        }
      });

      if (
        newlyCreatedTypesNodes.length > 0 ||
        newlyCreatedTypesEdges.length > 0
      ) {
        useBackendCanvasStore.setState((s) => ({
          pendingNodeUpserts: [
            ...s.pendingNodeUpserts,
            ...newlyCreatedTypesNodes,
          ],
          pendingEdgeUpserts: [
            ...s.pendingEdgeUpserts,
            ...newlyCreatedTypesEdges,
          ],
        }));
      }
    }

    if (view === "schema" || view === "all") {
      const schemaEntities = nodesToSet.filter(
        (n) =>
          (n.type === "entity" || n.type === "redis_schema") &&
          !n.data?.skipTypesNode,
      );
      const newlyCreatedFkEdges: BackendEdge[] = [];
      schemaEntities.forEach((entity) => {
        (entity.data?.columns || []).forEach((col, colIdx) => {
          if (
            col.isForeignKey &&
            col.references?.table &&
            col.references?.column
          ) {
            const refTableName = col.references.table;
            const refColName = col.references.column;
            const refNode = schemaEntities.find(
              (n) =>
                n.id !== entity.id &&
                (n.data?.label === refTableName ||
                  n.data?.tableName === refTableName ||
                  (refTableName === "checkpoints" &&
                    (n.data?.label === "langgraph_checkpoints" ||
                      n.data?.tableName === "langgraph_checkpoints"))),
            );
            if (refNode && refNode.data?.columns) {
              const refColIdx = refNode.data.columns.findIndex(
                (c) => c.name === refColName,
              );
              if (refColIdx !== -1) {
                const expectedSourceHandle = `source-${refColIdx}`;
                const expectedTargetHandle = `target-${colIdx}`;
                const allEdgesPool = [
                  ...healedEdges,
                  ...newlyCreatedFkEdges,
                  ...store.pendingEdgeUpserts,
                ];
                const existingFk = allEdgesPool.some(
                  (e) =>
                    (e.source === refNode.id &&
                      e.target === entity.id &&
                      (e.sourceHandle === expectedSourceHandle ||
                        !e.sourceHandle) &&
                      (e.targetHandle === expectedTargetHandle ||
                        !e.targetHandle)) ||
                    (e.source === entity.id &&
                      e.target === refNode.id &&
                      e.sourceHandle === expectedTargetHandle &&
                      e.targetHandle === expectedSourceHandle),
                );
                if (!existingFk) {
                  const lastEdgeIdx = getLastIndex(allEdgesPool);
                  const fractionalIndex = generateKeyBetween(lastEdgeIdx, null);
                  const newFkEdge: BackendEdge = {
                    id: `edge-fk-${entity.id}-${refNode.id}-${col.name}`,
                    source: refNode.id,
                    target: entity.id,
                    sourceHandle: expectedSourceHandle,
                    targetHandle: expectedTargetHandle,
                    type: "foreign-key",
                    fractionalIndex,
                  };
                  newlyCreatedFkEdges.push(newFkEdge);
                  healedEdges.push(newFkEdge);
                }
              }
            }
          }
        });
      });

      if (newlyCreatedFkEdges.length > 0) {
        useBackendCanvasStore.setState((s) => ({
          pendingEdgeUpserts: [
            ...s.pendingEdgeUpserts,
            ...newlyCreatedFkEdges,
          ],
        }));
      }
    }

    if (view !== "schema") {
      // Auto-heal legacy or direct edges saved between global transformers and WebPages / Services
      const healedTrans = healDirectTransformerEdges({
        nodes: nodesToSet,
        edges: healedEdges,
        pendingEdgeRemovals: Array.from(pendingEdgeRemovalIds),
        pendingEdgeUpserts: store.pendingEdgeUpserts,
        pendingNodeUpserts: store.pendingNodeUpserts,
        pendingNodeRemovals: store.pendingNodeRemovals,
      });

      if (healedTrans.changed) {
        nodesToSet = healedTrans.nodes;
        healedEdges = healedTrans.edges;
        useBackendCanvasStore.setState({
          pendingEdgeRemovals: healedTrans.pendingEdgeRemovals,
          pendingEdgeUpserts: healedTrans.pendingEdgeUpserts,
          pendingNodeUpserts: healedTrans.pendingNodeUpserts,
          pendingNodeRemovals: healedTrans.pendingNodeRemovals,
        });
      }

      // Auto-heal orphaned edges connected to WebPage nodes whose handles were removed
      const currentRemovals =
        useBackendCanvasStore.getState().pendingEdgeRemovals || [];
      const healedWpEdges = healOrphanedWebPageEdges({
        nodes: nodesToSet,
        edges: healedEdges,
        pendingEdgeRemovals: currentRemovals,
        pendingEdgeUpserts: store.pendingEdgeUpserts,
        pendingNodeUpserts: store.pendingNodeUpserts,
      });

      if (healedWpEdges.changed) {
        nodesToSet = healedWpEdges.nodes;
        healedEdges = healedWpEdges.edges;
        useBackendCanvasStore.setState({
          pendingEdgeRemovals: healedWpEdges.pendingEdgeRemovals,
          pendingEdgeUpserts: healedWpEdges.pendingEdgeUpserts,
          pendingNodeUpserts: healedWpEdges.pendingNodeUpserts,
        });
      }
    }

    setNodesAndEdges(
      nodesToSet,
      healedEdges,
      endpointsToSet,
      eventsToSet,
      providersToSet,
      projectId,
      schemaNodesToSet,
    );
    useSimulationStore
      .getState()
      .setTestCases(initialElements.testCases || []);
    setIsHydrated(true);
    useDiskSyncStore.getState().setHydratedScope(`${projectId}:${view}`);
  }, [initialElements, setNodesAndEdges, projectId, isPreviewMode, view]);

  // Handle view changes: swap active positions for existing nodes
  const prevViewRef = useRef(view);
  useEffect(() => {
    if (prevViewRef.current !== view && hasHydrated.current) {
      const store = useBackendCanvasStore.getState();
      const nextNodes = store.nodes.map((n) => {
        let newPos = n.data?.position ?? n.position;
        return { ...n, position: newPos };
      });
      useBackendCanvasStore.setState({ nodes: nextNodes });
    }
    prevViewRef.current = view;
  }, [view]);

  // Sync pending ops to Convex with a small debounce
  useEffect(() => {
    if (isPreviewMode) return;

    if (
      pendingNodeUpserts.length === 0 &&
      pendingNodeRemovals.length === 0 &&
      pendingEdgeUpserts.length === 0 &&
      pendingEdgeRemovals.length === 0 &&
      pendingEndpointUpserts.length === 0 &&
      pendingEndpointRemovals.length === 0 &&
      pendingEventUpserts.length === 0 &&
      pendingEventRemovals.length === 0 &&
      pendingIdentityProviderUpserts.length === 0 &&
      pendingIdentityProviderRemovals.length === 0
    ) {
      return;
    }

    const timer = setTimeout(async () => {
      const pid = projectId as Id<"projects">;

      // Capture the exact references being synced so we can clear only them
      const syncingNodes = [...pendingNodeUpserts];
      const syncingNodeRemovals = [...pendingNodeRemovals];
      const syncingEdges = [...pendingEdgeUpserts];
      const syncingEdgeRemovals = [...pendingEdgeRemovals];
      const syncingEndpoints = [...pendingEndpointUpserts];
      const syncingEndpointRemovals = [...pendingEndpointRemovals];
      const syncingEvents = [...pendingEventUpserts];
      const syncingEventRemovals = [...pendingEventRemovals];
      const syncingIdentityProviders = [...pendingIdentityProviderUpserts];
      const syncingIdentityProviderRemovals = [
        ...pendingIdentityProviderRemovals,
      ];

      const uniqueNodeRemovals = Array.from(
        new Set(syncingNodeRemovals.filter(Boolean)),
      );
      const uniqueEdgeRemovals = Array.from(
        new Set(syncingEdgeRemovals.filter(Boolean)),
      );
      const uniqueNodeRemovalSet = new Set(uniqueNodeRemovals);
      const uniqueEdgeRemovalSet = new Set(uniqueEdgeRemovals);

      const uniqueEndpointRemovalSet = new Set(
        syncingEndpointRemovals.map((r) => r.endpointId),
      );
      const uniqueEventRemovalSet = new Set(
        syncingEventRemovals.map((r) => r.eventId),
      );
      const uniqueProviderRemovalSet = new Set(
        syncingIdentityProviderRemovals.map((r) => r.providerId),
      );

      // Deduplicate for actual API calls (excluding items being deleted)
      const uniqueNodesToSync = Array.from(
        new Map(
          syncingNodes
            .filter(
              (n): n is typeof n =>
                Boolean(n?.id) && !uniqueNodeRemovalSet.has(n.id),
            )
            .map((n) => [n.id, n]),
        ).values(),
      );
      const edgesById = Array.from(
        new Map(
          syncingEdges
            .filter(
              (e): e is typeof e =>
                Boolean(e?.id) &&
                !uniqueEdgeRemovalSet.has(e.id) &&
                !uniqueNodeRemovalSet.has(e.source) &&
                !uniqueNodeRemovalSet.has(e.target),
            )
            .map((e) => [e.id, e]),
        ).values(),
      );

      const seenEdgeHandleKeys = new Set<string>();
      const uniqueEdgesToSync: typeof syncingEdges = [];
      for (const edge of edgesById) {
        const key = `${edge.source}:${edge.sourceHandle ?? ""}->${edge.target}:${edge.targetHandle ?? ""}`;
        const revKey = `${edge.target}:${edge.targetHandle ?? ""}->${edge.source}:${edge.sourceHandle ?? ""}`;
        if (!seenEdgeHandleKeys.has(key) && !seenEdgeHandleKeys.has(revKey)) {
          seenEdgeHandleKeys.add(key);
          uniqueEdgesToSync.push(edge);
        }
      }

      const uniqueEndpointsToSync = Array.from(
        new Map(
          syncingEndpoints
            .filter(
              (e): e is typeof e =>
                Boolean(e?.id) && !uniqueEndpointRemovalSet.has(e.id),
            )
            .map((e) => [e.id, e]),
        ).values(),
      );
      const uniqueEventsToSync = Array.from(
        new Map(
          syncingEvents
            .filter(
              (e): e is typeof e =>
                Boolean(e?.id) && !uniqueEventRemovalSet.has(e.id),
            )
            .map((e) => [e.id, e]),
        ).values(),
      );
      const uniqueIdentityProvidersToSync = Array.from(
        new Map(
          syncingIdentityProviders
            .filter(
              (p): p is typeof p =>
                Boolean(p?.id) && !uniqueProviderRemovalSet.has(p.id),
            )
            .map((p) => [p.id, p]),
        ).values(),
      );

      try {
        useDiskSyncStore.getState().beginLocalMutation(projectId);
        // 1. Execute all removals first so old edges and nodes in Convex are removed before any upserts
        await Promise.all([
          ...uniqueEdgeRemovals.map((id) =>
            removeEdge({ projectId: pid, edgeId: id }),
          ),
          ...uniqueNodeRemovals.map((id) =>
            removeNode({ projectId: pid, nodeId: id }),
          ),
          ...syncingEndpointRemovals.map((r) =>
            removeEndpoint({
              projectId: pid,
              nodeId: r.nodeId,
              endpointId: r.endpointId,
            }),
          ),
          ...syncingEventRemovals.map((r) =>
            removeEvent({ projectId: pid, nodeId: r.nodeId, eventId: r.eventId }),
          ),
          ...syncingIdentityProviderRemovals.map((r) =>
            removeIdentityProvider({
              projectId: pid,
              nodeId: r.nodeId,
              providerId: r.providerId,
            }),
          ),
        ]);

        // 2a. Execute all node upserts first so source & target nodes are committed in Convex before edges reference them
        const failedNodeIds = new Set<string>();
        await Promise.all(
          uniqueNodesToSync.map(async (n) => {
            let position = n.position;

            let cleanStyle:
              | Record<string, string | number | boolean | null>
              | undefined = undefined;
            if (n.style) {
              const temp: Record<string, string | number | boolean | null> = {};
              for (const [k, v] of Object.entries(n.style)) {
                if (v !== undefined) {
                  temp[k] = v;
                }
              }
              cleanStyle = temp;
            }

            const rawData = {
              ...n.data,
              position,
              ...(n.parentId !== undefined && { parentId: n.parentId }),
              ...(cleanStyle !== undefined && { style: cleanStyle }),
              ...(n.width !== undefined && { width: n.width }),
              ...(n.height !== undefined && { height: n.height }),
            };

            const baseData =
              n.type === "langgraph"
                ? ensureLangGraphDataReachability(rawData)
                : rawData;

            const finalData = sanitizeForConvex(baseData) as typeof baseData;

            try {
              if (isBackendNodeOfType(n, "webPage")) {
                const {
                  sections: wpSections,
                  events: wpEvents,
                  localHooks: wpLocalHooks,
                  realtimeConnections: wpRealtimeConnections,
                  ...pageNodeFields
                } = n.data;

                const sanitizedPageData = sanitizeForConvex({
                  ...pageNodeFields,
                  position,
                  ...(n.parentId !== undefined && { parentId: n.parentId }),
                  ...(cleanStyle !== undefined && { style: cleanStyle }),
                  ...(n.width !== undefined && { width: n.width }),
                  ...(n.height !== undefined && { height: n.height }),
                });

                await upsertNode({
                  projectId: pid,
                  nodeId: n.id,
                  type: n.type,
                  position: position,
                  data: sanitizedPageData,
                  fractionalIndex: n.fractionalIndex,
                });

                if (
                  wpSections !== undefined ||
                  wpEvents !== undefined ||
                  wpLocalHooks !== undefined ||
                  wpRealtimeConnections !== undefined
                ) {
                  await syncWebPageSubResources({
                    projectId: pid,
                    nodeId: n.id,
                    ...(wpSections !== undefined
                      ? {
                          sections: wpSections.map((s) =>
                            toConvexPageSection(sanitizeForConvex(s)),
                          ),
                        }
                      : {}),
                    ...(wpEvents !== undefined
                      ? {
                          events: wpEvents.map((e) =>
                            toConvexWebPageAction(sanitizeForConvex(e)),
                          ),
                        }
                      : {}),
                    ...(wpLocalHooks !== undefined
                      ? {
                          localHooks: wpLocalHooks.map((h) =>
                            toConvexHookItem(sanitizeForConvex(h)),
                          ),
                        }
                      : {}),
                    ...(wpRealtimeConnections !== undefined
                      ? {
                          realtimeConnections: wpRealtimeConnections.map((c) =>
                            toConvexRealtimeConnection(sanitizeForConvex(c)),
                          ),
                        }
                      : {}),
                  });
                }
              } else if (n.type === "langgraph") {
                const alreadyNormalizedOnServer = Boolean(
                  initialElements?.nodes?.some(
                    (row) =>
                      row.nodeId === n.id &&
                      row.data &&
                      "studioNormalized" in row.data &&
                      row.data.studioNormalized,
                  ),
                );
                const alreadyNormalized =
                  Boolean(n.data?.studioNormalized) || alreadyNormalizedOnServer;
                const split = splitLangGraphNodeData(n.id, baseData);
                const slimForConvex = sanitizeForConvex(
                  split.slimData,
                ) as typeof baseData;

                await upsertNode({
                  projectId: pid,
                  nodeId: n.id,
                  type: n.type,
                  position: position,
                  data: slimForConvex,
                  fractionalIndex: n.fractionalIndex,
                });

                if (
                  !alreadyNormalized &&
                  hasLegacyEmbeddedLangGraphData(baseData)
                ) {
                  await syncLangGraphStudioState(
                    toSyncLangGraphStudioArgs(pid, split.bundle),
                  );
                }
              } else {
                await upsertNode({
                  projectId: pid,
                  nodeId: n.id,
                  type: n.type,
                  position: position,
                  data: finalData,
                  fractionalIndex: n.fractionalIndex,
                });
              }
            } catch (err) {
              failedNodeIds.add(n.id);
              console.warn(`[useBackendSync] Error upserting node ${n.id}:`, err);
            }
          }),
        );

        // Filter out edges whose source or target node failed to upsert to avoid SOURCE_NODE_NOT_FOUND,
        // and skip edges whose exact handle pair already exists on the server to avoid DUPLICATE_EDGE.
        const serverEdges = initialElements?.edges ?? [];
        const duplicateServerEdgeIds = new Set<string>();
        const validEdgesToSync = uniqueEdgesToSync.filter((e) => {
          if (failedNodeIds.has(e.source) || failedNodeIds.has(e.target)) {
            return false;
          }
          const alreadyOnServer = serverEdges.some(
            (se) =>
              se.edgeId !== e.id &&
              se.source === e.source &&
              se.target === e.target &&
              (se.sourceHandle ?? undefined) === (e.sourceHandle ?? undefined) &&
              (se.targetHandle ?? undefined) === (e.targetHandle ?? undefined),
          );
          if (alreadyOnServer) {
            duplicateServerEdgeIds.add(e.id);
            return false;
          }
          return true;
        });
        if (duplicateServerEdgeIds.size > 0) {
          const currentStore = useBackendCanvasStore.getState();
          useBackendCanvasStore.setState({
            edges: currentStore.edges.filter((item) => !duplicateServerEdgeIds.has(item.id)),
            pendingEdgeUpserts: currentStore.pendingEdgeUpserts.filter(
              (item) => !duplicateServerEdgeIds.has(item.id),
            ),
          });
        }

        // 2b. Execute edges, endpoints, events, and identity provider upserts after nodes are saved
        await Promise.all([
          ...validEdgesToSync.map((e) =>
            upsertEdge({
              projectId: pid,
              edgeId: e.id,
              source: e.source,
              target: e.target,
              type: e.type,
              sourceHandle: e.sourceHandle ?? undefined,
              targetHandle: e.targetHandle ?? undefined,
              data: e.data,
              fractionalIndex: e.fractionalIndex,
            }).catch((err) => {
              const errMsg = err?.message || String(err);
              const errCode = err?.data?.code;
              if (
                errCode === "DUPLICATE_EDGE" ||
                errMsg.includes("DUPLICATE_EDGE") ||
                errMsg.includes("An edge already exists between these exact handles")
              ) {
                console.warn(
                  `[useBackendSync] Edge ${e.id} already exists in database; dropping duplicate.`,
                );
                const currentStore = useBackendCanvasStore.getState();
                useBackendCanvasStore.setState({
                  edges: currentStore.edges.filter((item) => item.id !== e.id),
                  pendingEdgeUpserts: currentStore.pendingEdgeUpserts.filter(
                    (item) => item.id !== e.id,
                  ),
                });
                return;
              }
              throw err;
            }),
          ),
          ...uniqueEndpointsToSync.map((e) =>
            upsertEndpoint({
              projectId: pid,
              nodeId: e.nodeId,
              endpointId: e.id,
              data: endpointSchema.parse(e),
            }),
          ),
          ...uniqueEventsToSync.map((e) => {
            const data =
              e.variant === "publish"
                ? publishedEventSchema.parse(e)
                : consumedEventSchema.parse(e);
            return upsertEvent({
              projectId: pid,
              nodeId: e.nodeId,
              eventId: e.id,
              variant: e.variant,
              data,
            });
          }),
          ...uniqueIdentityProvidersToSync.map((p) =>
            upsertIdentityProvider({
              projectId: pid,
              nodeId: p.nodeId,
              providerId: p.id,
              data: identityProviderSchema.parse(p),
            }),
          ),
        ]);

        clearPending(
          syncingNodes.filter((n) => !failedNodeIds.has(n.id)),
          syncingNodeRemovals,
          syncingEdges,
          syncingEdgeRemovals,
          syncingEndpoints,
          syncingEndpointRemovals,
          syncingEvents,
          syncingEventRemovals,
          syncingIdentityProviders,
          syncingIdentityProviderRemovals,
        );
      } catch (err) {
        console.error("Canvas backend sync failed:", err);
      } finally {
        useDiskSyncStore.getState().endLocalMutation(projectId);
      }
    }, 500);

    return () => clearTimeout(timer);
  }, [
    pendingNodeUpserts,
    pendingNodeRemovals,
    pendingEdgeUpserts,
    pendingEdgeRemovals,
    pendingEndpointUpserts,
    pendingEndpointRemovals,
    pendingEventUpserts,
    pendingEventRemovals,
    pendingIdentityProviderUpserts,
    pendingIdentityProviderRemovals,
    projectId,
    isPreviewMode,
    upsertNode,
    syncWebPageSubResources,
    syncLangGraphStudioState,
    removeNode,
    upsertEdge,
    removeEdge,
    upsertEndpoint,
    removeEndpoint,
    upsertEvent,
    removeEvent,
    upsertIdentityProvider,
    removeIdentityProvider,
    clearPending,
  ]);

  useEffect(() => {
    (
      window as Window &
        typeof globalThis & { backendAdapter?: BackendCanvasAdapter }
    ).backendAdapter = new BackendCanvasAdapter(
      useBackendCanvasStore.getState(),
    );
  }, []);

  return {
    isLoading: initialElements === undefined || !isHydrated,
    hasHydrated: isHydrated,
  };
}
