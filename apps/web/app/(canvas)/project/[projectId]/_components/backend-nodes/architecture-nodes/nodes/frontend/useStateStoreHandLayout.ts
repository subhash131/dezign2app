import React, { useCallback, useMemo } from "react";
import type { NodeChange } from "@xyflow/react";
import { BackendNode, BackendEdge } from "@/types/canvas";
import {
  extractComponentValueStoreRef,
  parseSectionComponentInHandle,
  WebAppZone,
  type ComponentOrElementLike,
  type PageStateObject,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";

export const STORE_CARD_HEADER_OFFSET_Y = 44;
export const STORE_CARD_HEADER_OFFSET_X = -8;
export const STORE_CARD_EXPANDED_GAP_Y = 300;

const DEFAULT_WEB_APP_ZONES: WebAppZone[] = [
  { id: "zone-public", handleId: "public-in", name: "Public Section", accessType: "public" },
  { id: "zone-private", handleId: "private-in", name: "Private Section", accessType: "protected" },
];

export interface StateStoreZoneNodeLike {
  id: string;
  type?: string;
  position?: { x: number; y: number };
  data?: {
    label?: string;
    storeName?: string;
    zones?: WebAppZone[];
    sections?: PageSectionRef[];
    [key: string]: unknown;
  };
}

export interface StateStoreZoneEdgeLike {
  id?: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}

export interface StateStoreZoneGroup<N extends StateStoreZoneNodeLike = BackendNode> {
  webAppNode: N;
  zone: WebAppZone;
  zoneIndex: number;
  pages: N[];
  stores: N[];
}

export interface StateStoreZoneResolution<N extends StateStoreZoneNodeLike = BackendNode> {
  groups: StateStoreZoneGroup<N>[];
  storeAssignment: Map<string, StateStoreZoneGroup<N>>;
  unassignedStores: N[];
}

export interface StateStoreHandLayoutInfo {
  connectedWebAppNode: BackendNode | null;
  connectedZone: WebAppZone | null;
  siblingStores: BackendNode[];
  cardIndex: number;
  totalCards: number;
  hasMultipleCards: boolean;
  isStacked: boolean;
  isZoneExpanded: boolean;
  toggleZoneHand: () => void;
  selectCard: (targetIndex: number) => void;
  moveCard: (direction: "up" | "down") => void;
  bringCardToFront: () => void;
}

export function getWebAppZones(webAppNode: StateStoreZoneNodeLike): WebAppZone[] {
  const zones = webAppNode.data?.zones;
  if (Array.isArray(zones) && zones.length > 0) {
    return zones as WebAppZone[];
  }
  return DEFAULT_WEB_APP_ZONES;
}

/**
 * Sorts StateStore nodes within a zone stack:
 * 1. Explicit custom stackOrder if present
 * 2. Alphabetical by storeName / label / id
 */
export function sortZoneStateStores<N extends StateStoreZoneNodeLike>(stores: N[]): N[] {
  return [...stores].sort((a, b) => {
    const orderA = typeof a.data?.stackOrder === "number" ? a.data.stackOrder : undefined;
    const orderB = typeof b.data?.stackOrder === "number" ? b.data.stackOrder : undefined;

    if (orderA !== undefined && orderB !== undefined && orderA !== orderB) {
      return orderA - orderB;
    }
    if (orderA !== undefined && orderB === undefined) return -1;
    if (orderB !== undefined && orderA === undefined) return 1;

    const nameA = String(a.data?.storeName || a.data?.label || a.id).trim().toLowerCase();
    const nameB = String(b.data?.storeName || b.data?.label || b.id).trim().toLowerCase();
    return nameA.localeCompare(nameB);
  });
}

const INTERMEDIATE_STEP_TYPES = new Set([
  "transformer_ref",
  "transformer",
  "hook",
]);

/**
 * Resolves how StateStore nodes map to WebApp zones based on their connected WebPage nodes.
 * Supports direct StateStore <-> WebPage edges as well as indirect edges via transformer_ref/hook nodes
 * and fallback targetPageId / zoneId metadata.
 */
export function resolveStateStoreZoneGroups<
  N extends StateStoreZoneNodeLike,
  E extends StateStoreZoneEdgeLike,
>(nodes: N[], edges: E[]): StateStoreZoneResolution<N> {
  const webAppNodes = nodes.filter((n) => n.type === "webApp");
  const webPageNodes = nodes.filter((n) => n.type === "webPage");
  const stateStoreNodes = nodes.filter((n) => n.type === "state_store");

  const nodeById = new Map<string, N>();
  nodes.forEach((n) => nodeById.set(n.id, n));

  const groups: StateStoreZoneGroup<N>[] = [];
  const groupByKey = new Map<string, StateStoreZoneGroup<N>>();
  const pageToGroup = new Map<string, StateStoreZoneGroup<N>>();

  webAppNodes.forEach((webAppNode) => {
    const zones = getWebAppZones(webAppNode);
    zones.forEach((zone, zoneIndex) => {
      const key = `${webAppNode.id}::${zone.id}`;
      const group: StateStoreZoneGroup<N> = {
        webAppNode,
        zone,
        zoneIndex,
        pages: [],
        stores: [],
      };
      groups.push(group);
      groupByKey.set(key, group);

      const zoneEdges = edges.filter(
        (e) =>
          (e.source === webAppNode.id && e.sourceHandle === zone.handleId) ||
          (e.target === webAppNode.id && e.targetHandle === zone.handleId),
      );
      const connectedPageIds = new Set(
        zoneEdges.map((e) => (e.source === webAppNode.id ? e.target : e.source)),
      );

      webPageNodes.forEach((page) => {
        if (connectedPageIds.has(page.id) && !pageToGroup.has(page.id)) {
          group.pages.push(page);
          pageToGroup.set(page.id, group);
        }
      });
    });
  });

  // Fallback page-to-zone mapping by page metadata when not explicitly wired to a zone handle
  webPageNodes.forEach((page) => {
    if (pageToGroup.has(page.id)) return;
    const zId = page.data?.zoneId;
    const zName = page.data?.zoneName;
    if (!zId && !zName) return;

    const matchedGroup = groups.find(
      (g) => (zId && g.zone.id === zId) || (zName && g.zone.name === zName),
    );
    if (matchedGroup) {
      matchedGroup.pages.push(page);
      pageToGroup.set(page.id, matchedGroup);
    }
  });

  // Precompute intermediate (transformer_ref / hook) -> connected webPage IDs
  const intermediateToPageIds = new Map<string, string[]>();
  edges.forEach((e) => {
    const src = nodeById.get(e.source);
    const tgt = nodeById.get(e.target);
    if (!src || !tgt) return;

    if (INTERMEDIATE_STEP_TYPES.has(src.type || "") && tgt.type === "webPage") {
      const arr = intermediateToPageIds.get(src.id) ?? [];
      arr.push(tgt.id);
      intermediateToPageIds.set(src.id, arr);
    } else if (INTERMEDIATE_STEP_TYPES.has(tgt.type || "") && src.type === "webPage") {
      const arr = intermediateToPageIds.get(tgt.id) ?? [];
      arr.push(src.id);
      intermediateToPageIds.set(tgt.id, arr);
    }
  });

  const storeAssignment = new Map<string, StateStoreZoneGroup<N>>();
  const unassignedStores: N[] = [];

  stateStoreNodes.forEach((store) => {
    const scores = new Map<string, { group: StateStoreZoneGroup<N>; score: number }>();

    const addScore = (group: StateStoreZoneGroup<N> | undefined, weight: number) => {
      if (!group) return;
      const key = `${group.webAppNode.id}::${group.zone.id}`;
      const existing = scores.get(key);
      if (existing) {
        existing.score += weight;
      } else {
        scores.set(key, { group, score: weight });
      }
    };

    edges.forEach((e) => {
      if (e.source !== store.id && e.target !== store.id) return;
      const otherId = e.source === store.id ? e.target : e.source;
      const otherNode = nodeById.get(otherId);
      if (!otherNode) return;

      if (otherNode.type === "webPage") {
        addScore(pageToGroup.get(otherNode.id), 2);
      } else if (INTERMEDIATE_STEP_TYPES.has(otherNode.type || "")) {
        const linkedPages = intermediateToPageIds.get(otherNode.id) ?? [];
        linkedPages.forEach((pId) => addScore(pageToGroup.get(pId), 1));
      }
    });

    if (scores.size === 0 && typeof store.data?.targetPageId === "string") {
      addScore(pageToGroup.get(store.data.targetPageId), 1);
    }

    if (scores.size === 0 && typeof store.data?.zoneId === "string") {
      const targetAppId =
        typeof store.data?.targetWebAppId === "string"
          ? store.data.targetWebAppId
          : webAppNodes[0]?.id;
      if (targetAppId) {
        addScore(groupByKey.get(`${targetAppId}::${store.data.zoneId}`), 1);
      }
    }

    if (scores.size > 0) {
      const best = [...scores.values()].sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.group.zoneIndex - b.group.zoneIndex;
      })[0]!;
      best.group.stores.push(store);
      storeAssignment.set(store.id, best.group);
    } else {
      unassignedStores.push(store);
    }
  });

  groups.forEach((g) => {
    g.stores = sortZoneStateStores(g.stores);
  });

  return {
    groups,
    storeAssignment,
    unassignedStores: sortZoneStateStores(unassignedStores),
  };
}

/**
 * Finds the StateStore node most strongly linked to `pageId` (counting direct variable/action
 * edges, indirect transformer/hook edges, and fallback section state/action references).
 * On an exact tie, prefers a store that is already frontmost in its zone stack to avoid churn.
 */
export function findDominantStateStoreForPage<
  N extends StateStoreZoneNodeLike,
  E extends StateStoreZoneEdgeLike,
>(
  pageId: string,
  nodes: N[],
  edges: E[],
  resolution?: StateStoreZoneResolution<N>,
): N | null {
  const { storeAssignment } = resolution ?? resolveStateStoreZoneGroups(nodes, edges);
  const stateStores = nodes.filter((n) => n.type === "state_store");
  if (stateStores.length === 0) return null;

  const storeById = new Map<string, N>();
  const storeIdByName = new Map<string, string>();
  stateStores.forEach((s) => {
    storeById.set(s.id, s);
    const sName = String(s.data?.storeName || s.data?.label || "").trim().toLowerCase();
    if (sName) storeIdByName.set(sName, s.id);
  });

  const nodeById = new Map<string, N>();
  nodes.forEach((n) => nodeById.set(n.id, n));

  const counts = new Map<string, number>();
  const addCount = (storeId: string | undefined, delta = 1) => {
    if (!storeId || !storeById.has(storeId)) return;
    counts.set(storeId, (counts.get(storeId) ?? 0) + delta);
  };

  // 1. Direct edges between state_store and this webPage
  const stepToStores = new Map<string, string[]>();
  const pageSteps: string[] = [];

  edges.forEach((e) => {
    const srcNode = nodeById.get(e.source);
    const tgtNode = nodeById.get(e.target);
    if (!srcNode || !tgtNode) return;

    if (e.source === pageId && tgtNode.type === "state_store") {
      addCount(tgtNode.id, 1);
    } else if (e.target === pageId && srcNode.type === "state_store") {
      addCount(srcNode.id, 1);
    } else if (e.source === pageId && INTERMEDIATE_STEP_TYPES.has(tgtNode.type || "")) {
      pageSteps.push(tgtNode.id);
    } else if (e.target === pageId && INTERMEDIATE_STEP_TYPES.has(srcNode.type || "")) {
      pageSteps.push(srcNode.id);
    } else if (srcNode.type === "state_store" && INTERMEDIATE_STEP_TYPES.has(tgtNode.type || "")) {
      const arr = stepToStores.get(tgtNode.id) ?? [];
      arr.push(srcNode.id);
      stepToStores.set(tgtNode.id, arr);
    } else if (tgtNode.type === "state_store" && INTERMEDIATE_STEP_TYPES.has(srcNode.type || "")) {
      const arr = stepToStores.get(srcNode.id) ?? [];
      arr.push(tgtNode.id);
      stepToStores.set(srcNode.id, arr);
    }
  });

  // 2. Indirect edges through transformer_ref / hook nodes connected to this page
  pageSteps.forEach((stepId) => {
    (stepToStores.get(stepId) ?? []).forEach((storeId) => addCount(storeId, 1));
  });

  // 3. Fallback section metadata when edges are not yet synced
  const pageNode = nodeById.get(pageId);
  if (pageNode && Array.isArray(pageNode.data?.sections)) {
    const metadataCounts = new Map<string, number>();
    const addMeta = (storeId?: string, storeName?: string) => {
      const resolvedId =
        (storeId && storeById.has(storeId) ? storeId : undefined) ||
        (storeName ? storeIdByName.get(storeName.trim().toLowerCase()) : undefined);
      if (!resolvedId) return;
      metadataCounts.set(resolvedId, (metadataCounts.get(resolvedId) ?? 0) + 1);
    };

    pageNode.data.sections.forEach((sec) => {
      (sec?.stateObjects || []).forEach((st) => {
        addMeta(st?.storeId || st?.storeNodeId, st?.storeName);
      });
      (sec?.componentBindings || []).forEach((comp) => {
        const compRef = extractComponentValueStoreRef(comp, comp.componentType ?? "", sec);
        if (compRef) addMeta(compRef.storeId, compRef.storeName);
        (comp?.elements || []).forEach((el) => {
          const elRef = extractComponentValueStoreRef(el, el.elementType ?? "", sec);
          if (elRef) addMeta(elRef.storeId, elRef.storeName);
        });
      });
      (sec?.actions || []).forEach((act) => {
        const bindings = Array.isArray(act?.storeActionBindings) && act.storeActionBindings.length > 0
          ? act.storeActionBindings
          : act?.storeActionBinding
            ? [act.storeActionBinding]
            : [];
        bindings.forEach((b) => addMeta(b?.storeNodeId || b?.storeId, b?.storeName));
        (act?.actionSteps || []).forEach((step) => {
          if (step?.type === "state_mutation") {
            addMeta(step?.stateStoreNodeId, step?.storeName);
          }
        });
      });
    });

    metadataCounts.forEach((metaCount, storeId) => {
      if ((counts.get(storeId) ?? 0) === 0) {
        counts.set(storeId, metaCount);
      }
    });
  }

  let bestStore: N | null = null;
  let bestScore = 0;
  let bestIsFront = false;

  counts.forEach((score, storeId) => {
    if (score <= 0) return;
    const storeNode = storeById.get(storeId);
    if (!storeNode) return;

    const group = storeAssignment.get(storeId);
    const isFront = Boolean(
      group && group.stores.length > 0 && group.stores[group.stores.length - 1]?.id === storeId,
    );

    if (score > bestScore || (score === bestScore && isFront && !bestIsFront)) {
      bestStore = storeNode;
      bestScore = score;
      bestIsFront = isFront;
    }
  });

  return bestStore;
}

interface StoreRefFields {
  storeId?: string;
  storeNodeId?: string;
  storeName?: string;
}

interface SectionActionStepRef {
  type?: string;
  stateStoreNodeId?: string;
  storeName?: string;
}

interface SectionActionRef {
  storeActionBinding?: StoreRefFields;
  storeActionBindings?: StoreRefFields[];
  actionSteps?: SectionActionStepRef[];
}

type PageSectionComponentRef = ComponentOrElementLike & {
  id?: string;
  componentType?: string;
  elements?: Array<ComponentOrElementLike & { id?: string; elementType?: string }>;
};

interface PageSectionRef {
  id?: string;
  stateObjects?: PageStateObject[];
  actions?: SectionActionRef[];
  componentBindings?: PageSectionComponentRef[];
  realtimeConnections?: Array<{ id?: string }>;
}

/**
 * Counts how strongly `storeId` is used by each WebPage node (via direct edges,
 * indirect transformer/hook edges, and fallback section state/action references)
 * and returns the WebPage node(s) tied for the highest usage count.
 */
export function findMajorWebPagesForStore<
  N extends StateStoreZoneNodeLike,
  E extends StateStoreZoneEdgeLike,
>(
  storeId: string,
  nodes: N[],
  edges: E[],
): N[] {
  const storeNode = nodes.find((n) => n.id === storeId && n.type === "state_store");
  if (!storeNode) return [];

  const nodeById = new Map<string, N>();
  const pageById = new Map<string, N>();
  nodes.forEach((n) => {
    nodeById.set(n.id, n);
    if (n.type === "webPage") {
      pageById.set(n.id, n);
    }
  });
  if (pageById.size === 0) return [];

  const counts = new Map<string, number>();
  const addCount = (pageId: string | undefined, delta = 1) => {
    if (!pageId || !pageById.has(pageId)) return;
    counts.set(pageId, (counts.get(pageId) ?? 0) + delta);
  };

  const stepToPages = new Map<string, string[]>();
  const storeSteps: string[] = [];

  edges.forEach((e) => {
    const srcNode = nodeById.get(e.source);
    const tgtNode = nodeById.get(e.target);
    if (!srcNode || !tgtNode) return;

    if (e.source === storeId && tgtNode.type === "webPage") {
      addCount(tgtNode.id, 1);
    } else if (e.target === storeId && srcNode.type === "webPage") {
      addCount(srcNode.id, 1);
    } else if (e.source === storeId && INTERMEDIATE_STEP_TYPES.has(tgtNode.type || "")) {
      storeSteps.push(tgtNode.id);
    } else if (e.target === storeId && INTERMEDIATE_STEP_TYPES.has(srcNode.type || "")) {
      storeSteps.push(srcNode.id);
    } else if (INTERMEDIATE_STEP_TYPES.has(srcNode.type || "") && tgtNode.type === "webPage") {
      const arr = stepToPages.get(srcNode.id) ?? [];
      arr.push(tgtNode.id);
      stepToPages.set(srcNode.id, arr);
    } else if (INTERMEDIATE_STEP_TYPES.has(tgtNode.type || "") && srcNode.type === "webPage") {
      const arr = stepToPages.get(tgtNode.id) ?? [];
      arr.push(srcNode.id);
      stepToPages.set(tgtNode.id, arr);
    }
  });

  storeSteps.forEach((stepId) => {
    (stepToPages.get(stepId) ?? []).forEach((pageId) => addCount(pageId, 1));
  });

  const storeName = String(storeNode.data?.storeName || storeNode.data?.label || "")
    .trim()
    .toLowerCase();
  const matchesStore = (refId?: string, refName?: string): boolean =>
    (typeof refId === "string" && refId.length > 0 && refId === storeId) ||
    (storeName.length > 0 &&
      typeof refName === "string" &&
      refName.trim().toLowerCase() === storeName);

  pageById.forEach((pageNode, pageId) => {
    if ((counts.get(pageId) ?? 0) > 0) return;
    const sections: PageSectionRef[] = Array.isArray(pageNode.data?.sections)
      ? pageNode.data.sections
      : [];
    if (sections.length === 0) return;

    let metaCount = 0;
    sections.forEach((sec: PageSectionRef) => {
      const stateObjects: StoreRefFields[] = Array.isArray(sec?.stateObjects)
        ? sec.stateObjects
        : [];
      stateObjects.forEach((st: StoreRefFields) => {
        if (matchesStore(st?.storeId || st?.storeNodeId, st?.storeName)) {
          metaCount += 1;
        }
      });

      const compBindings = Array.isArray(sec?.componentBindings) ? sec.componentBindings : [];
      compBindings.forEach((comp) => {
        const compRef = extractComponentValueStoreRef(
          comp,
          comp.componentType ?? "",
          sec,
        );
        if (compRef && matchesStore(compRef.storeId, compRef.storeName)) {
          metaCount += 1;
        }
        (comp?.elements || []).forEach((el) => {
          const elRef = extractComponentValueStoreRef(
            el,
            el.elementType ?? "",
            sec,
          );
          if (elRef && matchesStore(elRef.storeId, elRef.storeName)) {
            metaCount += 1;
          }
        });
      });

      const actions: SectionActionRef[] = Array.isArray(sec?.actions) ? sec.actions : [];
      actions.forEach((act: SectionActionRef) => {
        const bindings: StoreRefFields[] =
          Array.isArray(act?.storeActionBindings) && act.storeActionBindings.length > 0
            ? act.storeActionBindings
            : act?.storeActionBinding
              ? [act.storeActionBinding]
              : [];
        bindings.forEach((b: StoreRefFields) => {
          if (matchesStore(b?.storeNodeId || b?.storeId, b?.storeName)) {
            metaCount += 1;
          }
        });

        const actionSteps: SectionActionStepRef[] = Array.isArray(act?.actionSteps)
          ? act.actionSteps
          : [];
        actionSteps.forEach((step: SectionActionStepRef) => {
          if (
            step?.type === "state_mutation" &&
            matchesStore(step?.stateStoreNodeId, step?.storeName)
          ) {
            metaCount += 1;
          }
        });
      });
    });

    if (metaCount > 0) {
      counts.set(pageId, metaCount);
    }
  });

  let maxScore = 0;
  counts.forEach((score) => {
    if (score > maxScore) maxScore = score;
  });
  if (maxScore <= 0) return [];

  const result: N[] = [];
  pageById.forEach((pageNode, pageId) => {
    if (counts.get(pageId) === maxScore) {
      result.push(pageNode);
    }
  });
  return result;
}

/**
 * Estimates the average vertical Y coordinate of the target handles on WebPage nodes
 * connected to `storeId`, so multiple stores can be ordered top-to-bottom without edge crossings.
 */
export function estimateStoreTargetHandleY<
  N extends StateStoreZoneNodeLike,
  E extends StateStoreZoneEdgeLike,
>(
  storeId: string,
  nodes: N[],
  edges: E[],
  getPageY: (page: N) => number | undefined,
): number | null {
  const pageById = new Map<string, N>();
  nodes.forEach((n) => {
    if (n.type === "webPage") {
      pageById.set(n.id, n);
    }
  });

  const estimateHandleOffsetInPage = (page: N, handleId?: string | null): number => {
    const hasDesc = Boolean(page.data?.description);
    const baseChrome = 160 + (hasDesc ? 44 : 0);
    const sections: PageSectionRef[] = Array.isArray(page.data?.sections)
      ? page.data.sections
      : [];

    if (!handleId || sections.length === 0) {
      return baseChrome + 80;
    }

    let cursorY = baseChrome;
    for (const sec of sections) {
      const actions = Array.isArray(sec.actions) ? sec.actions : [];
      const comps = Array.isArray(sec.componentBindings) ? sec.componentBindings : [];
      const rts = Array.isArray(sec.realtimeConnections) ? sec.realtimeConnections : [];

      if (handleId.includes("action")) {
        return cursorY + 36 + 26;
      }

      const actBlockH = 26 + 28 + actions.length * 34;
      const parsedComp = parseSectionComponentInHandle(handleId);
      if (parsedComp && sec.id === parsedComp.sectionId) {
        const compIdx = comps.findIndex((c) => c.id === parsedComp.componentId);
        return cursorY + 36 + actBlockH + 26 + Math.max(0, compIdx) * 28;
      }

      const compBlockH = comps.length > 0 ? 26 + comps.length * 28 : 58;
      const rtBlockH = rts.length > 0 ? 26 + rts.length * 28 : 58;
      cursorY += 36 + actBlockH + compBlockH + rtBlockH;
    }

    return baseChrome + 80;
  };

  const sampleYs: number[] = [];
  edges.forEach((e) => {
    if (e.source !== storeId && e.target !== storeId) return;
    const otherId = e.source === storeId ? e.target : e.source;
    const page = pageById.get(otherId);
    if (!page) return;
    const pageY = getPageY(page);
    if (typeof pageY !== "number") return;

    const pageHandle = e.source === storeId ? e.targetHandle : e.sourceHandle;
    sampleYs.push(pageY + estimateHandleOffsetInPage(page, pageHandle));
  });

  if (sampleYs.length === 0) {
    const majorPages = findMajorWebPagesForStore(storeId, nodes, edges);
    majorPages.forEach((page) => {
      const pageY = getPageY(page);
      if (typeof pageY === "number") {
        sampleYs.push(pageY + estimateHandleOffsetInPage(page, undefined));
      }
    });
  }

  if (sampleYs.length === 0) return null;
  return sampleYs.reduce((sum, y) => sum + y, 0) / sampleYs.length;
}

/**
 * Brings the dominant StateStore linked to `pageId` to the front of its stacked zone deck
 * (without altering node selection). No-op if the store is unstacked or already in front.
 */
export function bringDominantStateStoreToFrontForPage({
  pageId,
  nodes,
  edges,
  updateNode,
}: {
  pageId: string;
  nodes: BackendNode[];
  edges: BackendEdge[];
  updateNode: (id: string, changes: Partial<BackendNode>) => void;
}): BackendNode | null {
  const resolution = resolveStateStoreZoneGroups(nodes, edges);
  const dominantStore = findDominantStateStoreForPage(pageId, nodes, edges, resolution);
  if (!dominantStore) return null;

  const group = resolution.storeAssignment.get(dominantStore.id);
  if (!group || group.stores.length <= 1) return dominantStore;

  const expandedStoreZones = Array.isArray(group.webAppNode.data?.expandedStoreZones)
    ? group.webAppNode.data.expandedStoreZones
    : [];
  if (expandedStoreZones.includes(group.zone.id)) return dominantStore;

  const currentIndex = group.stores.findIndex((s) => s.id === dominantStore.id);
  if (currentIndex === -1 || currentIndex === group.stores.length - 1) {
    return dominantStore;
  }

  const nextStores = group.stores.filter((s) => s.id !== dominantStore.id);
  nextStores.push(dominantStore);

  const baseX = group.stores[0]?.position?.x ?? 0;
  const baseY = group.stores[0]?.position?.y ?? 0;

  nextStores.forEach((storeNode, idx) => {
    updateNode(storeNode.id, {
      position: {
        x: baseX + idx * STORE_CARD_HEADER_OFFSET_X,
        y: baseY + idx * STORE_CARD_HEADER_OFFSET_Y,
      },
      data: {
        ...storeNode.data,
        stackOrder: idx,
      },
    });
  });

  return dominantStore;
}

/**
 * Toggles a zone's StateStore stack between hand-of-cards mode and fanned-out expanded mode.
 */
export function toggleStateStoreZoneHandLayout({
  webAppNode,
  zoneId,
  allNodes,
  allEdges,
  updateNode,
}: {
  webAppNode: BackendNode;
  zoneId: string;
  allNodes: BackendNode[];
  allEdges: BackendEdge[];
  updateNode: (id: string, changes: Partial<BackendNode>) => void;
}) {
  const { groups } = resolveStateStoreZoneGroups(allNodes, allEdges);
  const targetGroup = groups.find(
    (g) => g.webAppNode.id === webAppNode.id && g.zone.id === zoneId,
  );
  if (!targetGroup || targetGroup.stores.length <= 1) return;

  const stores = targetGroup.stores;
  const currentExpanded = Array.isArray(webAppNode.data?.expandedStoreZones)
    ? webAppNode.data.expandedStoreZones
    : [];
  const isCurrentlyExpanded = currentExpanded.includes(zoneId);

  const baseX = stores[0]?.position?.x ?? ((webAppNode.position?.x ?? 200) + 420);
  const baseY = stores[0]?.position?.y ?? (webAppNode.position?.y ?? 200);

  if (isCurrentlyExpanded) {
    const nextExpanded = currentExpanded.filter((id) => id !== zoneId);
    updateNode(webAppNode.id, {
      data: {
        ...webAppNode.data,
        expandedStoreZones: nextExpanded,
      },
    });

    stores.forEach((store, index) => {
      updateNode(store.id, {
        position: {
          x: baseX + index * STORE_CARD_HEADER_OFFSET_X,
          y: baseY + index * STORE_CARD_HEADER_OFFSET_Y,
        },
      });
    });
  } else {
    const nextExpanded = [...currentExpanded, zoneId];
    updateNode(webAppNode.id, {
      data: {
        ...webAppNode.data,
        expandedStoreZones: nextExpanded,
      },
    });

    const orderedStores = stores
      .map((store, idx) => ({
        store,
        idx,
        handleY:
          estimateStoreTargetHandleY(store.id, allNodes, allEdges, (p) => p.position?.y) ??
          Infinity,
      }))
      .sort((a, b) => {
        const diff = a.handleY - b.handleY;
        return Math.abs(diff) > 1 ? diff : a.idx - b.idx;
      })
      .map((item) => item.store);

    let cursorY = baseY;
    orderedStores.forEach((store) => {
      const fieldsCount = Array.isArray(store.data?.fields) ? store.data.fields.length : 0;
      const estimatedCardHeight = Math.max(220, 140 + fieldsCount * 42);
      updateNode(store.id, {
        position: {
          x: baseX,
          y: cursorY,
        },
      });
      cursorY += Math.max(STORE_CARD_EXPANDED_GAP_Y, estimatedCardHeight + 36);
    });
  }
}

/**
 * Hook for StateStoreNode to determine its per-zone hand-of-cards status and controls.
 */
export function useStateStoreHandLayout(
  storeId: string,
  nodes: BackendNode[],
  edges: BackendEdge[],
  updateNode: (id: string, changes: Partial<BackendNode>) => void,
): StateStoreHandLayoutInfo {
  const { storeAssignment } = useMemo(
    () => resolveStateStoreZoneGroups(nodes, edges),
    [nodes, edges],
  );

  const assignedGroup = storeAssignment.get(storeId) ?? null;
  const connectedWebAppNode = assignedGroup?.webAppNode ?? null;
  const connectedZone = assignedGroup?.zone ?? null;
  const siblingStores = assignedGroup?.stores ?? [];

  const cardIndex = useMemo(() => {
    const idx = siblingStores.findIndex((s) => s.id === storeId);
    return idx >= 0 ? idx : 0;
  }, [siblingStores, storeId]);

  const totalCards = siblingStores.length;
  const hasMultipleCards = totalCards > 1;

  const isZoneExpanded = useMemo(() => {
    if (!connectedWebAppNode || !connectedZone) return false;
    const expandedList = Array.isArray(connectedWebAppNode.data?.expandedStoreZones)
      ? connectedWebAppNode.data.expandedStoreZones
      : [];
    return expandedList.includes(connectedZone.id);
  }, [connectedWebAppNode, connectedZone]);

  const hasOverlappingPositions = useMemo(() => {
    if (siblingStores.length <= 1) return false;
    const positioned = siblingStores
      .filter((s) => Boolean(s.position))
      .map((s) => {
        const fieldsCount = Array.isArray(s.data?.fields) ? s.data.fields.length : 0;
        const estHeight = Math.max(220, 140 + fieldsCount * 42);
        return {
          y: s.position?.y ?? 0,
          height: estHeight,
        };
      })
      .sort((a, b) => a.y - b.y);

    if (positioned.length <= 1) return true;
    for (let i = 1; i < positioned.length; i++) {
      const prev = positioned[i - 1]!;
      const curr = positioned[i]!;
      if (curr.y < prev.y + prev.height + 30) {
        return true;
      }
    }
    return false;
  }, [siblingStores]);

  const isStacked = hasMultipleCards && !isZoneExpanded && hasOverlappingPositions;

  const hasAlignedRef = React.useRef(false);
  React.useEffect(() => {
    if (hasAlignedRef.current) return;
    if (cardIndex !== 0 || !isStacked || !connectedWebAppNode || !connectedZone) {
      return;
    }

    const firstCard = siblingStores[0];
    if (!firstCard?.position) return;

    const baseX = firstCard.position.x;
    const baseY = firstCard.position.y;

    const needsAlignment = siblingStores.some((store, idx) => {
      if (!store.position) return true;
      const expectedX = baseX + idx * STORE_CARD_HEADER_OFFSET_X;
      const expectedY = baseY + idx * STORE_CARD_HEADER_OFFSET_Y;
      return (
        Math.abs(store.position.y - expectedY) > 2 ||
        Math.abs(store.position.x - expectedX) > 2
      );
    });

    hasAlignedRef.current = true;
    if (needsAlignment) {
      siblingStores.forEach((store, idx) => {
        updateNode(store.id, {
          position: {
            x: baseX + idx * STORE_CARD_HEADER_OFFSET_X,
            y: baseY + idx * STORE_CARD_HEADER_OFFSET_Y,
          },
        });
      });
    }
  }, [cardIndex, hasMultipleCards, isZoneExpanded, connectedWebAppNode, connectedZone, siblingStores, updateNode]);

  const selectCard = useCallback(
    (targetIndex: number) => {
      if (targetIndex < 0 || targetIndex >= siblingStores.length) return;
      const targetStore = siblingStores[targetIndex];
      if (!targetStore) return;

      const store = useBackendCanvasStore.getState();
      const selectChanges: NodeChange[] = store.nodes
        .filter((n) => n.type === "state_store")
        .map((s) => ({
          type: "select",
          id: s.id,
          selected: s.id === targetStore.id,
        }));
      store.onNodesChange(selectChanges);
    },
    [siblingStores],
  );

  const moveCard = useCallback(
    (direction: "up" | "down") => {
      if (siblingStores.length <= 1) return;
      const currentIndex = siblingStores.findIndex((s) => s.id === storeId);
      if (currentIndex === -1) return;

      const targetIndex = direction === "up" ? currentIndex - 1 : currentIndex + 1;
      if (targetIndex < 0 || targetIndex >= siblingStores.length) return;

      const nextStores = [...siblingStores];
      const currentCard = nextStores[currentIndex];
      const targetCard = nextStores[targetIndex];
      if (!currentCard || !targetCard) return;

      nextStores[currentIndex] = targetCard;
      nextStores[targetIndex] = currentCard;

      const baseX = siblingStores[0]?.position?.x ?? 0;
      const baseY = siblingStores[0]?.position?.y ?? 0;

      nextStores.forEach((storeNode, idx) => {
        updateNode(storeNode.id, {
          position: {
            x: baseX + idx * STORE_CARD_HEADER_OFFSET_X,
            y: baseY + idx * STORE_CARD_HEADER_OFFSET_Y,
          },
          data: {
            ...storeNode.data,
            stackOrder: idx,
          },
        });
      });

      const store = useBackendCanvasStore.getState();
      const selectChanges: NodeChange[] = store.nodes
        .filter((n) => n.type === "state_store")
        .map((s) => ({
          type: "select",
          id: s.id,
          selected: s.id === storeId,
        }));
      store.onNodesChange(selectChanges);
    },
    [siblingStores, storeId, updateNode],
  );

  const bringCardToFront = useCallback(() => {
    if (siblingStores.length <= 1) return;
    const currentIndex = siblingStores.findIndex((s) => s.id === storeId);
    if (currentIndex === -1) return;

    if (currentIndex === siblingStores.length - 1) {
      selectCard(currentIndex);
      return;
    }

    const nextStores = siblingStores.filter((s) => s.id !== storeId);
    const thisCard = siblingStores[currentIndex];
    if (!thisCard) return;
    nextStores.push(thisCard);

    const baseX = siblingStores[0]?.position?.x ?? 0;
    const baseY = siblingStores[0]?.position?.y ?? 0;

    nextStores.forEach((storeNode, idx) => {
      updateNode(storeNode.id, {
        position: {
          x: baseX + idx * STORE_CARD_HEADER_OFFSET_X,
          y: baseY + idx * STORE_CARD_HEADER_OFFSET_Y,
        },
        data: {
          ...storeNode.data,
          stackOrder: idx,
        },
      });
    });

    const store = useBackendCanvasStore.getState();
    const selectChanges: NodeChange[] = store.nodes
      .filter((n) => n.type === "state_store")
      .map((s) => ({
        type: "select",
        id: s.id,
        selected: s.id === storeId,
      }));
    store.onNodesChange(selectChanges);
  }, [siblingStores, storeId, updateNode, selectCard]);

  const toggleZoneHand = useCallback(() => {
    if (!connectedWebAppNode || !connectedZone) return;
    toggleStateStoreZoneHandLayout({
      webAppNode: connectedWebAppNode,
      zoneId: connectedZone.id,
      allNodes: nodes,
      allEdges: edges,
      updateNode,
    });
  }, [connectedWebAppNode, connectedZone, nodes, edges, updateNode]);

  return {
    connectedWebAppNode,
    connectedZone,
    siblingStores,
    cardIndex,
    totalCards,
    hasMultipleCards,
    isStacked,
    isZoneExpanded,
    toggleZoneHand,
    selectCard,
    moveCard,
    bringCardToFront,
  };
}
