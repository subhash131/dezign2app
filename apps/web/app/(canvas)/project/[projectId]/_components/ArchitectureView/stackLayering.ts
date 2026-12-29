import { WebAppZone, type BackendEdge, type BackendNode } from "@workspace/canvas";
import { sortZonePages } from "@/app/(canvas)/project/[projectId]/_components/backend-nodes/architecture-nodes/nodes/gateway/web-page";
import { resolveStateStoreZoneGroups } from "@/app/(canvas)/project/[projectId]/_components/backend-nodes/architecture-nodes/nodes/frontend/useStateStoreHandLayout";

export interface StackHandInfo {
  cardIndex: number;
  totalCards: number;
  isStacked: boolean;
}

const DEFAULT_WEB_APP_ZONES: WebAppZone[] = [
  { id: "zone-public", handleId: "public-in", name: "Public Section", accessType: "public" },
  { id: "zone-private", handleId: "private-in", name: "Private Section", accessType: "protected" },
];

/**
 * Builds stacked hand-of-cards metadata for all WebPage nodes grouped by WebApp zone.
 */
export function buildPageHandMap(
  graphNodes: BackendNode[],
  graphEdges: BackendEdge[],
): Map<string, StackHandInfo> {
  const webAppNodes = graphNodes.filter((n) => n.type === "webApp");
  const pageHandMap = new Map<string, StackHandInfo>();

  webAppNodes.forEach((webApp) => {
    const zones: WebAppZone[] =
      Array.isArray(webApp.data?.zones) && webApp.data.zones.length > 0
        ? webApp.data.zones
        : DEFAULT_WEB_APP_ZONES;
    const expandedZones = Array.isArray(webApp.data?.expandedZones)
      ? webApp.data.expandedZones
      : [];

    zones.forEach((zone: WebAppZone) => {
      const isFannedOut = expandedZones.includes(zone.id);
      const handleId = zone.handleId;
      const zoneEdges = graphEdges.filter(
        (e) =>
          (e.source === webApp.id && e.sourceHandle === handleId) ||
          (e.target === webApp.id && e.targetHandle === handleId),
      );
      const pageIds = new Set(
        zoneEdges.map((e) => (e.source === webApp.id ? e.target : e.source)),
      );
      const zonePages = graphNodes.filter((n) => n.type === "webPage" && pageIds.has(n.id));

      if (zonePages.length > 1) {
        const sorted = sortZonePages(zonePages);
        sorted.forEach((page, idx) => {
          pageHandMap.set(page.id, {
            cardIndex: idx,
            totalCards: sorted.length,
            isStacked: !isFannedOut,
          });
        });
      }
    });
  });

  return pageHandMap;
}

/**
 * Builds stacked hand-of-cards metadata for all StateStore nodes grouped by WebApp zone.
 */
export function buildStateStoreHandMap(
  graphNodes: BackendNode[],
  graphEdges: BackendEdge[],
): Map<string, StackHandInfo> {
  const { groups } = resolveStateStoreZoneGroups(graphNodes, graphEdges);
  const storeHandMap = new Map<string, StackHandInfo>();

  groups.forEach(({ webAppNode, zone, stores }) => {
    if (stores.length <= 1) return;
    const expandedStoreZones = Array.isArray(webAppNode.data?.expandedStoreZones)
      ? webAppNode.data.expandedStoreZones
      : [];
    const isFannedOut = expandedStoreZones.includes(zone.id);

    stores.forEach((store, idx) => {
      storeHandMap.set(store.id, {
        cardIndex: idx,
        totalCards: stores.length,
        isStacked: !isFannedOut,
      });
    });
  });

  return storeHandMap;
}

/**
 * Resolves edge z-index so edges connected to stacked cards below the front card
 * remain tucked behind all higher cards in the stack, while front-card edges
 * stay visible above cards behind them.
 */
export function resolveGraphEdgeZIndex({
  edge,
  handMap,
  webPageNodeIdsSet,
  selectedCanvasNodeIdSet,
}: {
  edge: BackendEdge & { selected?: boolean };
  handMap: Map<string, StackHandInfo>;
  webPageNodeIdsSet: Set<string>;
  selectedCanvasNodeIdSet: Set<string>;
}): number | undefined {
  if (edge.selected) {
    return 2000;
  }

  const srcHand = handMap.get(edge.source);
  const tgtHand = handMap.get(edge.target);
  const srcStackedNonFront = Boolean(
    srcHand?.isStacked && srcHand.cardIndex < srcHand.totalCards - 1,
  );
  const tgtStackedNonFront = Boolean(
    tgtHand?.isStacked && tgtHand.cardIndex < tgtHand.totalCards - 1,
  );

  if (srcStackedNonFront || tgtStackedNonFront) {
    const srcZ = srcStackedNonFront && srcHand ? 10 + srcHand.cardIndex : Infinity;
    const tgtZ = tgtStackedNonFront && tgtHand ? 10 + tgtHand.cardIndex : Infinity;
    return Math.min(srcZ, tgtZ);
  }

  if (srcHand?.isStacked || tgtHand?.isStacked) {
    const isFrontSelected =
      (srcHand?.isStacked && selectedCanvasNodeIdSet.has(edge.source)) ||
      (tgtHand?.isStacked && selectedCanvasNodeIdSet.has(edge.target));
    if (isFrontSelected) {
      return 1000;
    }
    const srcZ = srcHand?.isStacked ? 10 + srcHand.cardIndex : 0;
    const tgtZ = tgtHand?.isStacked ? 10 + tgtHand.cardIndex : 0;
    return Math.max(srcZ, tgtZ);
  }

  if (
    selectedCanvasNodeIdSet.has(edge.source) ||
    selectedCanvasNodeIdSet.has(edge.target)
  ) {
    return 1000;
  }

  if (webPageNodeIdsSet.has(edge.source) || webPageNodeIdsSet.has(edge.target)) {
    return 1;
  }

  return edge.zIndex;
}
