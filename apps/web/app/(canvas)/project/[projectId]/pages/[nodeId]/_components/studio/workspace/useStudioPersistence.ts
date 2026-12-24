"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@workspace/backend/_generated/api";
import { Id } from "@workspace/backend/_generated/dataModel";
import {
  CustomStudioComponent,
  PageSection,
  PageStateObject,
  StudioFrameNode,
  ThemeDesignTokens,
  UIEventItem,
  areSectionsComponentBindingsEqual,
  ensureLayoutHasChildrenSlot,
  findEnclosingSectionId,
  flattenStudioTreeToRecords,
  getWebPageTypeMismatches,
  projectStudioTreeToSectionBindings,
  reconcileSectionsWithStudioTree,
} from "@workspace/canvas";
import { BackendEdge, BackendNode } from "@/types/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { toast } from "sonner";
import {
  StudioCatalogDataOption,
  resolveStudioDataAndFunctionCatalog,
} from "../studioCatalog";
import {
  StudioDocumentRecord,
  buildStudioDocsMap,
  isLayoutPageNode,
  listWebAppRouterEntries,
  mergeStudioDocumentsIntoNodes,
  resolveLayoutNodeForPage,
  resolveNextjsSegmentChain,
  resolveNodeStudioRoot,
} from "../studioLayoutUtils";
import {
  MAX_STUDIO_HISTORY,
  StudioHistoryEntry,
  StudioTargetHistory,
} from "./constants";

interface UseStudioPersistenceParams {
  projectId: string;
  pageNode: BackendNode;
  webAppNode: BackendNode | null;
  allNodes: BackendNode[];
  allEdges: BackendEdge[];
  activeTargetNodeId: string;
  selectedNodeId: string;
  selectedNodeIdsRef: React.MutableRefObject<string[]>;
  externalStudioSyncVersion?: number;
  onRestoreSelection: (root: StudioFrameNode, candidateIds: string[]) => void;
}

export function useStudioPersistence({
  projectId,
  pageNode,
  webAppNode,
  allNodes,
  allEdges,
  activeTargetNodeId,
  selectedNodeId,
  selectedNodeIdsRef,
  externalStudioSyncVersion,
  onRestoreSelection,
}: UseStudioPersistenceParams) {
  // Dedicated webpage_studio_documents + webpage_studio_nodes tables (never mutates canvas_backend_nodes)
  const dbStudioDocs = useQuery(api.canvas.getStudioDocumentsByProject, {
    projectId: projectId as Id<"projects">,
  });
  const dbStudioNodes = useQuery(api.canvas.getStudioNodesByProject, {
    projectId: projectId as Id<"projects">,
  });
  const upsertStudioDocument = useMutation(api.canvas.upsertStudioDocument);
  const syncPageStudioNodes = useMutation(api.canvas.syncPageStudioNodes);
  const patchNodeData = useMutation(api.canvas.patchNodeData);

  const [localStudioDocs, setLocalStudioDocs] = useState<
    Record<string, StudioDocumentRecord>
  >({});
  const [localSectionsByTarget, setLocalSectionsByTarget] = useState<
    Record<string, { sections: PageSection[]; baseNodeSectionsRef: unknown }>
  >({});

  const studioDocsMap = useMemo(() => {
    const merged = buildStudioDocsMap(dbStudioDocs, dbStudioNodes);
    for (const [nodeId, localDoc] of Object.entries(localStudioDocs)) {
      const dbDoc = merged[nodeId];
      if (!dbDoc || (localDoc.updatedAt ?? 0) >= (dbDoc.updatedAt ?? 0)) {
        merged[nodeId] = localDoc;
      }
    }
    return merged;
  }, [dbStudioDocs, dbStudioNodes, localStudioDocs]);

  const studioDocsMapRef = useRef<Record<string, StudioDocumentRecord>>({});
  studioDocsMapRef.current = studioDocsMap;

  const effectiveAllNodes = useMemo(() => {
    const merged = mergeStudioDocumentsIntoNodes(allNodes, studioDocsMap);
    if (Object.keys(localSectionsByTarget).length === 0) return merged;
    return merged.map((n) => {
      const localSec = localSectionsByTarget[n.id];
      if (!localSec) return n;
      if (n.data?.sections !== localSec.baseNodeSectionsRef) return n;
      return {
        ...n,
        data: {
          ...n.data,
          sections: localSec.sections,
        },
      };
    });
  }, [allNodes, studioDocsMap, localSectionsByTarget]);
  const effectiveWebAppNode = useMemo(() => {
    if (webAppNode) {
      return effectiveAllNodes.find((n) => n.id === webAppNode.id) || webAppNode;
    }
    const webApps = effectiveAllNodes.filter((n) => n.type === "webApp");
    if (webApps.length === 1) return webApps[0]!;
    return null;
  }, [webAppNode, effectiveAllNodes]);
  const effectiveEntryPageNode = useMemo(
    () => effectiveAllNodes.find((n) => n.id === pageNode.id) || pageNode,
    [effectiveAllNodes, pageNode],
  );

  const activeTargetNode = useMemo(
    () =>
      effectiveAllNodes.find((n) => n.id === activeTargetNodeId) ||
      effectiveEntryPageNode,
    [effectiveAllNodes, activeTargetNodeId, effectiveEntryPageNode],
  );
  const isLayoutTarget = isLayoutPageNode(activeTargetNode);

  const studioRoot: StudioFrameNode = useMemo(
    () => resolveNodeStudioRoot(activeTargetNode),
    [activeTargetNode],
  );

  const studioRootRef = useRef<StudioFrameNode>(studioRoot);
  const prevStudioRootFromMemoRef = useRef<StudioFrameNode>(studioRoot);
  if (prevStudioRootFromMemoRef.current !== studioRoot) {
    prevStudioRootFromMemoRef.current = studioRoot;
    studioRootRef.current = studioRoot;
  }

  const [historyByTarget, setHistoryByTarget] = useState<
    Record<string, StudioTargetHistory>
  >({});
  const historyByTargetRef = useRef<Record<string, StudioTargetHistory>>({});

  const lastProjectedSignatureByTargetRef = useRef<Record<string, string>>({});
  const prevObservedSectionsSigByTargetRef = useRef<Record<string, string>>({});
  const reconciledSectionsTsByTargetRef = useRef<Record<string, number>>({});
  const patchSectionsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (patchSectionsTimerRef.current) {
        clearTimeout(patchSectionsTimerRef.current);
      }
    };
  }, []);

  const prevExternalSyncVersionRef = useRef(externalStudioSyncVersion ?? 0);
  useEffect(() => {
    const version = externalStudioSyncVersion ?? 0;
    if (version !== prevExternalSyncVersionRef.current) {
      prevExternalSyncVersionRef.current = version;
      if (patchSectionsTimerRef.current) {
        clearTimeout(patchSectionsTimerRef.current);
        patchSectionsTimerRef.current = null;
      }
      lastProjectedSignatureByTargetRef.current = {};
      reconciledSectionsTsByTargetRef.current = {};
      setLocalStudioDocs({});
      setLocalSectionsByTarget({});
    }
  }, [externalStudioSyncVersion]);

  const prevAiEditingRef = useRef<boolean>(Boolean(activeTargetNode.data?.aiEditing));
  useEffect(() => {
    const isEditing = Boolean(activeTargetNode.data?.aiEditing);
    if (prevAiEditingRef.current && !isEditing) {
      setLocalStudioDocs((prev) => {
        if (!prev[activeTargetNode.id] && (!effectiveWebAppNode?.id || !prev[effectiveWebAppNode.id])) {
          return prev;
        }
        const next = { ...prev };
        delete next[activeTargetNode.id];
        if (effectiveWebAppNode?.id) {
          delete next[effectiveWebAppNode.id];
        }
        return next;
      });
    }
    prevAiEditingRef.current = isEditing;
  }, [activeTargetNode.data?.aiEditing, activeTargetNode.id, effectiveWebAppNode?.id]);

  const customComponents: CustomStudioComponent[] =
    effectiveWebAppNode?.data?.customComponents || [];
  const themeTokens: ThemeDesignTokens = useMemo(
    () => effectiveWebAppNode?.data?.themeTokens || {},
    [effectiveWebAppNode?.data?.themeTokens],
  );

  const appRouterEntries = useMemo(
    () => listWebAppRouterEntries(effectiveWebAppNode, effectiveAllNodes, allEdges),
    [effectiveWebAppNode, effectiveAllNodes, allEdges],
  );

  const segmentChain = useMemo(
    () =>
      resolveNextjsSegmentChain(
        activeTargetNode,
        effectiveWebAppNode,
        effectiveAllNodes,
        allEdges,
      ),
    [activeTargetNode, effectiveWebAppNode, effectiveAllNodes, allEdges],
  );

  const directLayoutNode = useMemo(
    () =>
      resolveLayoutNodeForPage(
        activeTargetNode,
        effectiveWebAppNode,
        effectiveAllNodes,
        allEdges,
      ),
    [activeTargetNode, effectiveWebAppNode, effectiveAllNodes, allEdges],
  );

  const childPagesForLayout = useMemo(() => {
    if (!isLayoutTarget) return [];
    return appRouterEntries
      .filter((entry) => entry.kind === "page")
      .map((entry) => entry.node)
      .filter((candidate) => {
        const chain = resolveNextjsSegmentChain(
          candidate,
          effectiveWebAppNode,
          effectiveAllNodes,
          allEdges,
        );
        return chain.some((seg) => seg.node?.id === activeTargetNode.id);
      });
  }, [
    isLayoutTarget,
    appRouterEntries,
    effectiveWebAppNode,
    effectiveAllNodes,
    allEdges,
    activeTargetNode.id,
  ]);

  const activeSections: PageSection[] = useMemo(
    () => (Array.isArray(activeTargetNode.data?.sections) ? activeTargetNode.data.sections : []),
    [activeTargetNode.data?.sections],
  );

  const selectedEnclosingSectionId = useMemo(() => {
    if (isLayoutTarget) {
      return (
        activeSections.find((s) => !s.name?.toLowerCase().includes("children"))?.id ??
        null
      );
    }
    if (selectedNodeId) {
      const matched = findEnclosingSectionId(studioRoot, selectedNodeId);
      if (matched) return matched;
    }
    const hasAnySectionFrames = studioRoot.children.some(
      (c) => c.nodeType === "frame" && Boolean(c.sectionId),
    );
    if (!hasAnySectionFrames && activeSections.length === 1) {
      return activeSections[0]!.id;
    }
    return null;
  }, [isLayoutTarget, activeSections, selectedNodeId, studioRoot]);

  const studioCatalog = useMemo(
    () =>
      resolveStudioDataAndFunctionCatalog({
        pageNode: activeTargetNode,
        webAppNode: effectiveWebAppNode,
        allNodes: effectiveAllNodes,
        allEdges,
        sections: activeSections,
        studioRoot,
        appRouterEntries,
        targetSectionId: selectedEnclosingSectionId,
      }),
    [
      activeTargetNode,
      effectiveWebAppNode,
      effectiveAllNodes,
      allEdges,
      activeSections,
      studioRoot,
      appRouterEntries,
      selectedEnclosingSectionId,
    ],
  );

  const pageTypeMismatches = useMemo(
    () => getWebPageTypeMismatches(activeSections, effectiveAllNodes),
    [activeSections, effectiveAllNodes],
  );

  const projectAndPersistSections = useCallback(
    (nextRoot: StudioFrameNode, baseSections: PageSection[]) => {
      const projectedSections = projectStudioTreeToSectionBindings(
        nextRoot,
        baseSections,
        { isLayout: isLayoutTarget },
      );
      if (areSectionsComponentBindingsEqual(baseSections, projectedSections)) {
        return;
      }

      const targetId = activeTargetNode.id;
      const sig = JSON.stringify(
        projectedSections.map((s) => ({
          id: s.id,
          name: s.name,
          renderMode: s.renderMode,
          cb: s.componentBindings || [],
          actions: (s.actions || []).map((a) => ({ id: a.id, name: a.name })),
        })),
      );
      lastProjectedSignatureByTargetRef.current[targetId] = sig;

      const storeState = useBackendCanvasStore.getState();
      const storeNode = storeState.nodes.find((n) => n.id === targetId);
      if (storeNode) {
        storeState.updateNode(targetId, {
          data: {
            ...storeNode.data,
            sections: projectedSections,
          },
        });
      }

      if (patchSectionsTimerRef.current) {
        clearTimeout(patchSectionsTimerRef.current);
      }
      patchSectionsTimerRef.current = setTimeout(() => {
        patchSectionsTimerRef.current = null;
        void patchNodeData({
          projectId: projectId as Id<"projects">,
          nodeId: targetId,
          patch: { sections: projectedSections },
        }).catch(() => {});
      }, 250);
    },
    [activeTargetNode.id, isLayoutTarget, patchNodeData, projectId],
  );

  const persistStudioRoot = useCallback(
    (
      nextRoot: StudioFrameNode,
      options?: { recordHistory?: boolean; skipSectionProjection?: boolean },
    ) => {
      const normalizedRoot = isLayoutTarget
        ? ensureLayoutHasChildrenSlot(nextRoot)
        : nextRoot;
      const prevRoot = studioRootRef.current;

      if (options?.recordHistory !== false && normalizedRoot !== prevRoot) {
        const targetId = activeTargetNode.id;
        const existing = historyByTargetRef.current[targetId] ?? {
          past: [],
          future: [],
        };
        const nextPast = [
          ...existing.past,
          { root: prevRoot, selectedNodeIds: selectedNodeIdsRef.current },
        ].slice(-MAX_STUDIO_HISTORY);
        const nextHistoryMap: Record<string, StudioTargetHistory> = {
          ...historyByTargetRef.current,
          [targetId]: {
            past: nextPast,
            future: [],
          },
        };
        historyByTargetRef.current = nextHistoryMap;
        setHistoryByTarget(nextHistoryMap);
      }

      studioRootRef.current = normalizedRoot;
      const prevUpdatedAt = studioDocsMapRef.current[activeTargetNode.id]?.updatedAt ?? 0;
      const now = Math.max(Date.now(), prevUpdatedAt + 1);
      const layoutScope = activeTargetNode.data?.layoutScope;

      setLocalStudioDocs((prev) => ({
        ...prev,
        [activeTargetNode.id]: {
          ...(prev[activeTargetNode.id] || {}),
          nodeId: activeTargetNode.id,
          docType: "page",
          studioSchemaVersion: 2,
          studioRoot: normalizedRoot,
          ...(layoutScope ? { layoutScope } : {}),
          updatedAt: now,
        },
      }));

      const flatRecords = flattenStudioTreeToRecords(activeTargetNode.id, normalizedRoot);

      void syncPageStudioNodes({
        projectId: projectId as Id<"projects">,
        pageNodeId: activeTargetNode.id,
        rootNodeId: normalizedRoot.id,
        docType: "page",
        studioSchemaVersion: 2,
        ...(layoutScope ? { layoutScope } : {}),
        nodes: flatRecords,
      }).catch(() => {});

      if (!options?.skipSectionProjection) {
        projectAndPersistSections(normalizedRoot, activeSections);
      }
    },
    [
      isLayoutTarget,
      activeTargetNode.id,
      activeTargetNode.data?.layoutScope,
      activeSections,
      projectAndPersistSections,
      projectId,
      selectedNodeIdsRef,
      syncPageStudioNodes,
    ],
  );

  // Reconcile edits made on WebPageNode (`sections`, `actions`, `componentBindings`) into existing Studio tree
  useEffect(() => {
    const targetId = activeTargetNode.id;
    // Never overwrite Studio tree from sections while an AI Studio edit is in flight
    if (activeTargetNode.data?.aiEditing) {
      return;
    }

    const incomingSig = JSON.stringify(
      activeSections.map((s) => ({
        id: s.id,
        name: s.name,
        renderMode: s.renderMode,
        cb: s.componentBindings || [],
        actions: (s.actions || []).map((a) => ({ id: a.id, name: a.name })),
      })),
    );
    const prevObservedSig = prevObservedSectionsSigByTargetRef.current[targetId];
    prevObservedSectionsSigByTargetRef.current[targetId] = incomingSig;

    const studioDoc = studioDocsMap[targetId];
    if (!studioDoc?.studioRoot) return;

    // Skip when the sections change was caused by our own Studio -> WebPageNode projection
    if (lastProjectedSignatureByTargetRef.current[targetId] === incomingSig) {
      return;
    }

    const sectionsUpdatedAt =
      typeof activeTargetNode.data?.metadata?.sectionsUpdatedAt === "number"
        ? (activeTargetNode.data.metadata.sectionsUpdatedAt as number)
        : 0;
    const sectionsProjectedFromStudioAt =
      typeof activeTargetNode.data?.metadata?.sectionsProjectedFromStudioAt === "number"
        ? (activeTargetNode.data.metadata.sectionsProjectedFromStudioAt as number)
        : 0;
    const isFromStudioProjection =
      sectionsUpdatedAt > 0 && sectionsProjectedFromStudioAt === sectionsUpdatedAt;

    const hasPendingGraphTimestamp =
      !isFromStudioProjection &&
      sectionsUpdatedAt > (studioDoc.updatedAt ?? 0) &&
      reconciledSectionsTsByTargetRef.current[targetId] !== sectionsUpdatedAt;
    const hasExternalSectionsChange =
      prevObservedSig !== undefined && prevObservedSig !== incomingSig;

    if (!hasExternalSectionsChange && !hasPendingGraphTimestamp) {
      return;
    }

    // If the current Studio tree already projects identically to activeSections,
    // this update came from Studio -> WebPage projection; do not re-persist Studio.
    if (
      !hasPendingGraphTimestamp &&
      areSectionsComponentBindingsEqual(
        activeSections,
        projectStudioTreeToSectionBindings(studioRoot, activeSections, {
          isLayout: isLayoutTarget,
        }),
      )
    ) {
      return;
    }

    if (hasPendingGraphTimestamp) {
      reconciledSectionsTsByTargetRef.current[targetId] = sectionsUpdatedAt;
    }

    const pruneRemovedBindings = hasPendingGraphTimestamp;
    const reconciled = reconcileSectionsWithStudioTree(studioRoot, activeSections, {
      isLayout: isLayoutTarget,
      pruneRemovedBindings,
    });
    if (
      reconciled !== studioRoot &&
      JSON.stringify(reconciled) !== JSON.stringify(studioRoot)
    ) {
      persistStudioRoot(reconciled, {
        recordHistory: false,
        skipSectionProjection: !pruneRemovedBindings,
      });
    } else if (
      !areSectionsComponentBindingsEqual(
        activeSections,
        projectStudioTreeToSectionBindings(studioRoot, activeSections, {
          isLayout: isLayoutTarget,
        }),
      )
    ) {
      projectAndPersistSections(studioRoot, activeSections);
    }
  }, [
    activeTargetNode.id,
    activeTargetNode.data?.aiEditing,
    activeTargetNode.data?.metadata?.sectionsUpdatedAt,
    activeTargetNode.data?.metadata?.sectionsProjectedFromStudioAt,
    activeSections,
    studioDocsMap,
    studioRoot,
    isLayoutTarget,
    persistStudioRoot,
    projectAndPersistSections,
  ]);

  const resolveTargetSectionIdForSelection = useCallback((): string | null => {
    if (selectedEnclosingSectionId) return selectedEnclosingSectionId;
    return (
      (isLayoutTarget
        ? activeSections.find((s) => !s.name?.toLowerCase().includes("children"))
        : activeSections[0])?.id || null
    );
  }, [selectedEnclosingSectionId, isLayoutTarget, activeSections]);

  const handleEnsureStateSubscribed = useCallback(
    (opt: StudioCatalogDataOption) => {
      if (opt.alreadySubscribed) return;
      const targetId = activeTargetNode.id;
      const storeState = useBackendCanvasStore.getState();
      const storeNode = storeState.nodes.find((n) => n.id === targetId);
      const baseSections: PageSection[] = Array.isArray(storeNode?.data?.sections)
        ? storeNode!.data.sections
        : activeSections;

      const targetSecId = resolveTargetSectionIdForSelection();
      const ensuredSections: PageSection[] =
        baseSections.length > 0
          ? baseSections
          : [
              {
                id: `sec-${Date.now()}`,
                name: "Main",
                renderMode: "client",
                loadStrategy: "eager",
                actions: [],
                stateObjects: [],
                componentBindings: [],
              },
            ];
      const chosenSecId = targetSecId || ensuredSections[0]!.id;

      const isHook = Boolean(opt.hookNodeId && opt.hookId);
      const newObj: PageStateObject = isHook
        ? {
            id: `state-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: opt.stateName,
            type: opt.fieldType || "string",
            defaultValue: opt.defaultValue as PageStateObject["defaultValue"],
            sourceType: "hook",
            hookNodeId: opt.hookNodeId,
            hookId: opt.hookId,
            hookName: opt.hookName,
            hookScope: opt.hookScope,
            hookType: opt.hookType,
            renderConfig: { enabled: false, component: "badge" },
          }
        : {
            id: `state-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: opt.stateName,
            type: opt.fieldType || "string",
            defaultValue: opt.defaultValue as PageStateObject["defaultValue"],
            sourceType: "store",
            storeId: opt.storeId,
            storeName: opt.storeName,
            fieldId: opt.fieldId,
            renderConfig: { enabled: false, component: "badge" },
          };

      const nextSections = ensuredSections.map((sec) => {
        if (sec.id !== chosenSecId) return sec;
        const existingObjs = sec.stateObjects || [];
        if (existingObjs.some((s) => s.name === opt.stateName && s.storeName === opt.storeName)) {
          return sec;
        }
        const nextHookRefs =
          isHook && opt.hookNodeId && opt.hookId
            ? [
                ...(sec.hookRefs || []),
                ...((sec.hookRefs || []).some(
                  (r) => r.hookNodeId === opt.hookNodeId && r.hookId === opt.hookId,
                )
                  ? []
                  : [
                      {
                        hookNodeId: opt.hookNodeId,
                        hookId: opt.hookId,
                        hookName: opt.hookName,
                        hookType: opt.hookType,
                        hookScope: opt.hookScope,
                      },
                    ]),
              ]
            : sec.hookRefs;
        return {
          ...sec,
          stateObjects: [...existingObjs, newObj],
          ...(nextHookRefs ? { hookRefs: nextHookRefs } : {}),
        };
      });

      const updatedAt = Date.now();
      const nextMeta = {
        ...(storeNode?.data?.metadata || activeTargetNode.data?.metadata || {}),
        sectionsUpdatedAt: updatedAt,
      };
      const baseNodeSectionsRef = allNodes.find((n) => n.id === targetId)?.data?.sections;
      setLocalSectionsByTarget((prev) => ({
        ...prev,
        [targetId]: { sections: nextSections, baseNodeSectionsRef },
      }));
      if (storeNode) {
        storeState.updateNode(targetId, {
          data: {
            ...storeNode.data,
            sections: nextSections,
            metadata: nextMeta,
          },
        });
      }
      void patchNodeData({
        projectId: projectId as Id<"projects">,
        nodeId: targetId,
        patch: { sections: nextSections, metadata: nextMeta },
      }).catch(() => {});
    },
    [
      activeTargetNode.id,
      activeTargetNode.data?.metadata,
      activeSections,
      allNodes,
      resolveTargetSectionIdForSelection,
      patchNodeData,
      projectId,
    ],
  );

  const handleUpdateSections = useCallback(
    (nextSections: PageSection[]) => {
      const targetId = activeTargetNode.id;
      const storeState = useBackendCanvasStore.getState();
      const storeNode = storeState.nodes.find((n) => n.id === targetId);
      const updatedAt = Date.now();
      const nextMeta = {
        ...(storeNode?.data?.metadata || activeTargetNode.data?.metadata || {}),
        sectionsUpdatedAt: updatedAt,
      };
      const baseNodeSectionsRef = allNodes.find((n) => n.id === targetId)?.data?.sections;
      setLocalSectionsByTarget((prev) => ({
        ...prev,
        [targetId]: { sections: nextSections, baseNodeSectionsRef },
      }));
      if (storeNode) {
        storeState.updateNode(targetId, {
          data: {
            ...storeNode.data,
            sections: nextSections,
            metadata: nextMeta,
          },
        });
      }
      void patchNodeData({
        projectId: projectId as Id<"projects">,
        nodeId: targetId,
        patch: { sections: nextSections, metadata: nextMeta },
      }).catch(() => {});
    },
    [activeTargetNode.id, activeTargetNode.data?.metadata, allNodes, patchNodeData, projectId],
  );

  const handleCreateSectionAction = useCallback(
    (name: string, event: string): UIEventItem | null => {
      const targetId = activeTargetNode.id;
      const storeState = useBackendCanvasStore.getState();
      const storeNode = storeState.nodes.find((n) => n.id === targetId);
      const baseSections: PageSection[] = Array.isArray(storeNode?.data?.sections)
        ? storeNode!.data.sections
        : activeSections;
      const ensuredSections: PageSection[] =
        baseSections.length > 0
          ? baseSections
          : [
              {
                id: `sec-${Date.now()}`,
                name: "Main",
                renderMode: "client",
                loadStrategy: "eager",
                actions: [],
                componentBindings: [],
              },
            ];
      const chosenSecId = resolveTargetSectionIdForSelection() || ensuredSections[0]!.id;
      const newAction: UIEventItem = {
        id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: name || "handleAction",
        event: event || "click",
      };
      const nextSections = ensuredSections.map((sec) =>
        sec.id === chosenSecId
          ? { ...sec, actions: [...(sec.actions || []), newAction] }
          : sec,
      );
      const updatedAt = Date.now();
      const nextMeta = {
        ...(storeNode?.data?.metadata || activeTargetNode.data?.metadata || {}),
        sectionsUpdatedAt: updatedAt,
      };
      const baseNodeSectionsRef = allNodes.find((n) => n.id === targetId)?.data?.sections;
      setLocalSectionsByTarget((prev) => ({
        ...prev,
        [targetId]: { sections: nextSections, baseNodeSectionsRef },
      }));
      if (storeNode) {
        storeState.updateNode(targetId, {
          data: {
            ...storeNode.data,
            sections: nextSections,
            metadata: nextMeta,
          },
        });
      }
      void patchNodeData({
        projectId: projectId as Id<"projects">,
        nodeId: targetId,
        patch: { sections: nextSections, metadata: nextMeta },
      }).catch(() => {});
      return newAction;
    },
    [
      activeTargetNode.id,
      activeTargetNode.data?.metadata,
      activeSections,
      allNodes,
      resolveTargetSectionIdForSelection,
      patchNodeData,
      projectId,
    ],
  );

  const currentTargetHistory = historyByTarget[activeTargetNode.id];
  const canUndo = (currentTargetHistory?.past.length ?? 0) > 0;
  const canRedo = (currentTargetHistory?.future.length ?? 0) > 0;

  const handleUndo = useCallback(() => {
    const targetId = activeTargetNode.id;
    const current = historyByTargetRef.current[targetId];
    if (!current || current.past.length === 0) return;

    const previousEntry = current.past[current.past.length - 1]!;
    const nextPast = current.past.slice(0, -1);
    const redoEntry: StudioHistoryEntry = {
      root: studioRootRef.current,
      selectedNodeIds: selectedNodeIdsRef.current,
    };
    const nextHistoryMap: Record<string, StudioTargetHistory> = {
      ...historyByTargetRef.current,
      [targetId]: {
        past: nextPast,
        future: [redoEntry, ...current.future].slice(0, MAX_STUDIO_HISTORY),
      },
    };
    historyByTargetRef.current = nextHistoryMap;
    setHistoryByTarget(nextHistoryMap);

    persistStudioRoot(previousEntry.root, { recordHistory: false });
    onRestoreSelection(previousEntry.root, previousEntry.selectedNodeIds);
  }, [activeTargetNode.id, persistStudioRoot, onRestoreSelection, selectedNodeIdsRef]);

  const handleRedo = useCallback(() => {
    const targetId = activeTargetNode.id;
    const current = historyByTargetRef.current[targetId];
    if (!current || current.future.length === 0) return;

    const nextEntry = current.future[0]!;
    const nextFuture = current.future.slice(1);
    const undoEntry: StudioHistoryEntry = {
      root: studioRootRef.current,
      selectedNodeIds: selectedNodeIdsRef.current,
    };
    const nextHistoryMap: Record<string, StudioTargetHistory> = {
      ...historyByTargetRef.current,
      [targetId]: {
        past: [...current.past, undoEntry].slice(-MAX_STUDIO_HISTORY),
        future: nextFuture,
      },
    };
    historyByTargetRef.current = nextHistoryMap;
    setHistoryByTarget(nextHistoryMap);

    persistStudioRoot(nextEntry.root, { recordHistory: false });
    onRestoreSelection(nextEntry.root, nextEntry.selectedNodeIds);
  }, [activeTargetNode.id, persistStudioRoot, onRestoreSelection, selectedNodeIdsRef]);

  const handleSaveCustomComponent = useCallback(
    (component: CustomStudioComponent) => {
      if (!effectiveWebAppNode) {
        toast.error("Connect this page to a WebApp node to save reusable custom components.");
        return;
      }
      const nextCustom = [...customComponents, component];
      const now = Date.now();
      setLocalStudioDocs((prev) => ({
        ...prev,
        [effectiveWebAppNode.id]: {
          ...(prev[effectiveWebAppNode.id] || studioDocsMap[effectiveWebAppNode.id]),
          nodeId: effectiveWebAppNode.id,
          docType: "webapp",
          studioSchemaVersion: 2,
          customComponents: nextCustom,
          updatedAt: now,
        },
      }));
      void upsertStudioDocument({
        projectId: projectId as Id<"projects">,
        nodeId: effectiveWebAppNode.id,
        docType: "webapp",
        studioSchemaVersion: 2,
        customComponents: nextCustom,
      }).catch(() => {});
      toast.success(`Saved custom component "${component.name}"`);
    },
    [effectiveWebAppNode, customComponents, studioDocsMap, upsertStudioDocument, projectId],
  );

  const handleUpdateThemeTokens = useCallback(
    (patch: Partial<ThemeDesignTokens>) => {
      if (!effectiveWebAppNode) return;
      const nextTokens = { ...themeTokens, ...patch };
      const now = Date.now();
      setLocalStudioDocs((prev) => ({
        ...prev,
        [effectiveWebAppNode.id]: {
          ...(prev[effectiveWebAppNode.id] || studioDocsMap[effectiveWebAppNode.id]),
          nodeId: effectiveWebAppNode.id,
          docType: "webapp",
          studioSchemaVersion: 2,
          themeTokens: nextTokens,
          updatedAt: now,
        },
      }));
      const storeState = useBackendCanvasStore.getState();
      const rawWebAppNode = storeState.nodes.find(
        (n) => n.id === effectiveWebAppNode.id,
      );
      if (rawWebAppNode) {
        // Strip Studio-document-only overlay fields so canvas_backend_nodes
        // matches Convex's webApp validator (studioSchemaVersion lives in webpage_studio_documents).
        const cleanWebAppData: BackendNode["data"] = {
          ...(rawWebAppNode.data || { label: effectiveWebAppNode.data?.label || "Web App" }),
        };
        const cleanRecord = cleanWebAppData as Record<string, unknown>;
        delete cleanRecord.studioSchemaVersion;
        delete cleanRecord.studioRoot;
        delete cleanRecord.studioEnabled;
        delete cleanRecord.separateUiAndCode;
        delete cleanRecord.layoutScope;
        storeState.updateNode(rawWebAppNode.id, {
          data: {
            ...cleanWebAppData,
            themeTokens: nextTokens,
          },
        });
      }
      void upsertStudioDocument({
        projectId: projectId as Id<"projects">,
        nodeId: effectiveWebAppNode.id,
        docType: "webapp",
        studioSchemaVersion: 2,
        themeTokens: nextTokens,
      }).catch(() => {});
    },
    [effectiveWebAppNode, themeTokens, studioDocsMap, upsertStudioDocument, projectId],
  );

  return {
    effectiveAllNodes,
    effectiveWebAppNode,
    activeTargetNode,
    isLayoutTarget,
    studioRoot,
    studioRootRef,
    customComponents,
    themeTokens,
    appRouterEntries,
    segmentChain,
    directLayoutNode,
    childPagesForLayout,
    activeSections,
    studioCatalog,
    pageTypeMismatches,
    canUndo,
    canRedo,
    handleUndo,
    handleRedo,
    persistStudioRoot,
    handleEnsureStateSubscribed,
    handleUpdateSections,
    handleCreateSectionAction,
    handleSaveCustomComponent,
    handleUpdateThemeTokens,
  };
}
