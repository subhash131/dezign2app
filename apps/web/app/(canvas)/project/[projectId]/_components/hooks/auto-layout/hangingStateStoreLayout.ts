import type { LayoutNode, LayoutEdge } from "./types";
import { getNodeDimensions } from "./nodeDimensions";
import {
  STORE_CARD_HEADER_OFFSET_X,
  STORE_CARD_HEADER_OFFSET_Y,
  estimateStoreTargetHandleY,
  findMajorWebPagesForStore,
  resolveStateStoreZoneGroups,
} from "../../backend-nodes/graph-nodes/nodes/frontend/useStateStoreHandLayout";

export interface HangingStateStoreLayoutParams {
  nodes: LayoutNode[];
  positionsMap: Map<string, { x: number; y: number }>;
  hangingStateStoreEdges: LayoutEdge[];
  hangingStateStoreNodes: LayoutNode[];
  allEdges?: LayoutEdge[];
  hangingEdges?: LayoutEdge[];
  isHorizontal?: boolean;
  stackedZonesList?: Array<{
    leadPage: LayoutNode;
    sortedPages: LayoutNode[];
  }>;
}

export interface HangingStateStoreLayoutResult {
  stackedStoreDeckGroups: string[][];
}

export const STATE_STORE_WEBAPP_GAP = 60;
export const STATE_STORE_WEBPAGE_GAP = 80;
export const STATE_STORE_TRANSFORMER_RESERVE = 340;
export const STATE_STORE_VERTICAL_GAP = 30;
export const STATE_STORE_WEBPAGE_BODY_OFFSET_MIN = 80;
export const STATE_STORE_WEBPAGE_BODY_OFFSET_MAX = 140;

/**
 * Positions StateStore nodes (Zustand state stores) in the column between WebApp and WebPage
 * (to the left of WebPage nodes, to the right of WebApp nodes), grouped and stacked per zone
 * using the hand-of-cards deck pattern.
 *
 * If no WebApp node exists, falls back gracefully to placing to the left of the connected WebPage node.
 */
export function layoutHangingStateStoreNodes({
  nodes,
  positionsMap,
  hangingStateStoreEdges,
  hangingStateStoreNodes,
  allEdges,
  hangingEdges = [],
}: HangingStateStoreLayoutParams): HangingStateStoreLayoutResult {
  const stackedStoreDeckGroups: string[][] = [];
  if (hangingStateStoreNodes.length === 0) return { stackedStoreDeckGroups };

  const edgesForResolution = allEdges && allEdges.length > 0 ? allEdges : hangingStateStoreEdges;
  const webAppNodes = nodes.filter((n) => n.type === "webApp");

  if (webAppNodes.length > 0) {
    const { groups, unassignedStores } = resolveStateStoreZoneGroups(nodes, edgesForResolution);

    // Assign unassigned stores to the first matching webApp (via targetWebAppId or default webAppNodes[0])
    const unassignedByWebApp = new Map<string, LayoutNode[]>();
    webAppNodes.forEach((w) => unassignedByWebApp.set(w.id, []));
    unassignedStores.forEach((store) => {
      const targetId =
        store.data &&
        typeof store.data === "object" &&
        "targetWebAppId" in store.data &&
        typeof store.data.targetWebAppId === "string" &&
        unassignedByWebApp.has(store.data.targetWebAppId)
          ? store.data.targetWebAppId
          : webAppNodes[0]!.id;
      unassignedByWebApp.get(targetId)?.push(store);
    });

    webAppNodes.forEach((webAppNode) => {
      const webAppPos = positionsMap.get(webAppNode.id);
      if (!webAppPos) return;

      const zoneGroupsForApp = groups.filter(
        (g) => g.webAppNode.id === webAppNode.id && g.stores.length > 0,
      );
      const appUnassigned = unassignedByWebApp.get(webAppNode.id) ?? [];
      if (zoneGroupsForApp.length === 0 && appUnassigned.length === 0) return;

      const { width: webAppW } = getNodeDimensions(webAppNode);
      const webAppRight = webAppPos.x + webAppW;

      // Determine all pages belonging to this WebApp (from zone groups or all webPages as fallback)
      const appPages = groups
        .filter((g) => g.webAppNode.id === webAppNode.id)
        .flatMap((g) => g.pages);
      const candidatePages =
        appPages.length > 0 ? appPages : nodes.filter((n) => n.type === "webPage");

      let minPageX = Infinity;
      candidatePages.forEach((p) => {
        const pos = positionsMap.get(p.id);
        if (pos && pos.x < minPageX) {
          minPageX = pos.x;
        }
      });

      const appPageIds = new Set(candidatePages.map((p) => p.id));
      const hasTransformersBetween = hangingEdges.some((e) => {
        const srcNode = nodes.find((n) => n.id === e.source);
        const tgtNode = nodes.find((n) => n.id === e.target);
        const touchesAppPage = appPageIds.has(e.source) || appPageIds.has(e.target);
        const isTrans =
          srcNode?.type === "transformer_ref" ||
          tgtNode?.type === "transformer_ref" ||
          srcNode?.type === "hook" ||
          tgtNode?.type === "hook" ||
          srcNode?.type === "hook_ref" ||
          tgtNode?.type === "hook_ref";
        return touchesAppPage && isTrans;
      });

      const allAppStores = [
        ...zoneGroupsForApp.flatMap((g) => g.stores),
        ...appUnassigned,
      ];
      const maxStoreW = Math.max(
        ...allAppStores.map((s) => getNodeDimensions(s).width),
        390,
      );
      const maxCascadeX = Math.max(
        0,
        ...zoneGroupsForApp.map(
          (g) => Math.max(0, g.stores.length - 1) * Math.abs(STORE_CARD_HEADER_OFFSET_X),
        ),
      );

      let frontCardX: number;
      if (minPageX !== Infinity) {
        const rightReserve = hasTransformersBetween
          ? STATE_STORE_TRANSFORMER_RESERVE + 60
          : STATE_STORE_WEBPAGE_GAP;
        frontCardX = Math.max(
          webAppRight + STATE_STORE_WEBAPP_GAP,
          minPageX - rightReserve - maxStoreW - maxCascadeX,
        );
      } else {
        frontCardX = webAppRight + STATE_STORE_WEBAPP_GAP;
      }

      const expandedStoreZones: string[] =
        webAppNode.data &&
        typeof webAppNode.data === "object" &&
        "expandedStoreZones" in webAppNode.data &&
        Array.isArray(webAppNode.data.expandedStoreZones)
          ? (webAppNode.data.expandedStoreZones as string[])
          : [];

      const getZoneFallbackY = (g: (typeof zoneGroupsForApp)[number]): number => {
        const ys = g.pages
          .map((p) => positionsMap.get(p.id)?.y)
          .filter((y): y is number => typeof y === "number");
        return ys.length > 0 ? Math.min(...ys) : webAppPos.y;
      };

      const getPagesBodyAlignedY = (store: LayoutNode, pages: LayoutNode[]): number | null => {
        const positionedPages = pages.filter((p) => positionsMap.has(p.id));
        if (positionedPages.length === 0) return null;

        const avgPageY =
          positionedPages.reduce((sum, p) => sum + (positionsMap.get(p.id)?.y ?? 0), 0) /
          positionedPages.length;
        const avgPageH =
          positionedPages.reduce((sum, p) => sum + getNodeDimensions(p).height, 0) /
          positionedPages.length;
        const { height: storeH } = getNodeDimensions(store);
        const bodyOffsetY = Math.min(
          STATE_STORE_WEBPAGE_BODY_OFFSET_MAX,
          Math.max(STATE_STORE_WEBPAGE_BODY_OFFSET_MIN, Math.round((avgPageH - storeH) / 2)),
        );
        return avgPageY + bodyOffsetY;
      };

      const getStoreTargetY = (
        store: LayoutNode,
        g: (typeof zoneGroupsForApp)[number],
      ): number | null => {
        const majorPages = findMajorWebPagesForStore(store.id, nodes, edgesForResolution);
        const zonePageIds = new Set(g.pages.map((p) => p.id));
        const zoneMajorPages = majorPages.filter((p) => zonePageIds.has(p.id));
        const targetPages = zoneMajorPages.length > 0 ? zoneMajorPages : majorPages;
        return getPagesBodyAlignedY(store, targetPages);
      };

      const doesZoneStoreGroupOverlap = (g: (typeof zoneGroupsForApp)[number]): boolean => {
        if (g.stores.length <= 1) return false;
        const fallbackY = getZoneFallbackY(g);
        const items = g.stores
          .map((store, idx) => ({
            idx,
            targetY: getStoreTargetY(store, g) ?? fallbackY,
            height: getNodeDimensions(store).height,
          }))
          .sort((a, b) => {
            const diff = a.targetY - b.targetY;
            return Math.abs(diff) > 1 ? diff : a.idx - b.idx;
          });

        for (let i = 1; i < items.length; i++) {
          const prev = items[i - 1]!;
          const curr = items[i]!;
          if (curr.targetY < prev.targetY + prev.height + STATE_STORE_VERTICAL_GAP) {
            return true;
          }
        }
        return false;
      };

      const shouldStackZoneStores = (g: (typeof zoneGroupsForApp)[number]): boolean =>
        g.stores.length > 1 &&
        !expandedStoreZones.includes(g.zone.id) &&
        doesZoneStoreGroupOverlap(g);

      const getZoneTargetY = (g: (typeof zoneGroupsForApp)[number]): number => {
        const isStacked = shouldStackZoneStores(g);
        if (isStacked) {
          for (let i = g.stores.length - 1; i >= 0; i--) {
            const targetY = getStoreTargetY(g.stores[i]!, g);
            if (targetY !== null) {
              return targetY - (g.stores.length - 1) * STORE_CARD_HEADER_OFFSET_Y;
            }
          }
          return getZoneFallbackY(g);
        }

        const storeTargetYs = g.stores
          .map((s) => getStoreTargetY(s, g))
          .filter((y): y is number => y !== null);
        if (storeTargetYs.length > 0) {
          return Math.min(...storeTargetYs);
        }
        return getZoneFallbackY(g);
      };

      const sortedZoneGroups = [...zoneGroupsForApp].sort((a, b) => {
        const yDiff = getZoneTargetY(a) - getZoneTargetY(b);
        if (Math.abs(yDiff) > 1) return yDiff;
        return a.zoneIndex - b.zoneIndex;
      });

      let prevBottomY = -Infinity;

      sortedZoneGroups.forEach((g) => {
        const isStacked = shouldStackZoneStores(g);

        if (isStacked) {
          let startY = getZoneTargetY(g);
          if (prevBottomY !== -Infinity && startY < prevBottomY + STATE_STORE_VERTICAL_GAP) {
            startY = prevBottomY + STATE_STORE_VERTICAL_GAP;
          }

          const baseX =
            frontCardX + (g.stores.length - 1) * Math.abs(STORE_CARD_HEADER_OFFSET_X);
          g.stores.forEach((store, idx) => {
            positionsMap.set(store.id, {
              x: baseX + idx * STORE_CARD_HEADER_OFFSET_X,
              y: startY + idx * STORE_CARD_HEADER_OFFSET_Y,
            });
          });
          const maxStoreH = Math.max(
            ...g.stores.map((s) => getNodeDimensions(s).height),
          );
          prevBottomY =
            startY + (g.stores.length - 1) * STORE_CARD_HEADER_OFFSET_Y + maxStoreH;
          stackedStoreDeckGroups.push(g.stores.map((s) => s.id));
        } else {
          const fallbackY = getZoneFallbackY(g);
          const storesWithTargetY = g.stores
            .map((store, idx) => {
              const targetY = getStoreTargetY(store, g) ?? fallbackY;
              const handleY =
                estimateStoreTargetHandleY(
                  store.id,
                  nodes,
                  edgesForResolution,
                  (p) => positionsMap.get(p.id)?.y,
                ) ?? targetY;
              return { store, idx, targetY, handleY };
            })
            .sort((a, b) => {
              const handleDiff = a.handleY - b.handleY;
              if (Math.abs(handleDiff) > 1) return handleDiff;
              const targetDiff = a.targetY - b.targetY;
              return Math.abs(targetDiff) > 1 ? targetDiff : a.idx - b.idx;
            });

          let cursorY =
            prevBottomY !== -Infinity
              ? prevBottomY + STATE_STORE_VERTICAL_GAP
              : -Infinity;
          storesWithTargetY.forEach(({ store, targetY }) => {
            const { height: storeH } = getNodeDimensions(store);
            const y = cursorY === -Infinity ? targetY : Math.max(cursorY, targetY);
            positionsMap.set(store.id, {
              x: frontCardX,
              y,
            });
            cursorY = y + storeH + STATE_STORE_VERTICAL_GAP;
          });
          if (cursorY !== -Infinity) {
            prevBottomY = cursorY - STATE_STORE_VERTICAL_GAP;
          }
        }
      });

      if (appUnassigned.length > 0) {
        let cursorY =
          prevBottomY !== -Infinity
            ? prevBottomY + STATE_STORE_VERTICAL_GAP
            : webAppPos.y;
        appUnassigned.forEach((store) => {
          const { height: storeH } = getNodeDimensions(store);
          positionsMap.set(store.id, {
            x: frontCardX,
            y: cursorY,
          });
          cursorY += storeH + STATE_STORE_VERTICAL_GAP;
        });
      }
    });

    return { stackedStoreDeckGroups };
  }

  // Fallback: If no WebApp node exists on the canvas (e.g. standalone page + store),
  // place StateStore node directly to the left of its connected WebPage node.
  const storesByPage = new Map<string, LayoutNode[]>();
  const standaloneStores: LayoutNode[] = [];

  hangingStateStoreNodes.forEach((storeNode) => {
    const majorPages = findMajorWebPagesForStore(storeNode.id, nodes, edgesForResolution);
    const positionedMajorPage = majorPages.find((p) => positionsMap.has(p.id));
    const targetPageId = positionedMajorPage?.id;

    if (targetPageId && positionsMap.has(targetPageId)) {
      const arr = storesByPage.get(targetPageId) ?? [];
      arr.push(storeNode);
      storesByPage.set(targetPageId, arr);
    } else {
      standaloneStores.push(storeNode);
    }
  });

  storesByPage.forEach((stores, pageId) => {
    const pagePos = positionsMap.get(pageId);
    const pageNode = nodes.find((n) => n.id === pageId);
    if (!pagePos) return;
    const pageH = pageNode ? getNodeDimensions(pageNode).height : 260;
    const firstStoreH = stores[0] ? getNodeDimensions(stores[0]).height : 220;
    const bodyOffsetY = Math.min(
      STATE_STORE_WEBPAGE_BODY_OFFSET_MAX,
      Math.max(STATE_STORE_WEBPAGE_BODY_OFFSET_MIN, Math.round((pageH - firstStoreH) / 2)),
    );
    let cursorY = pagePos.y + bodyOffsetY;
    stores.forEach((storeNode) => {
      const { width: storeW, height: storeH } = getNodeDimensions(storeNode);
      positionsMap.set(storeNode.id, {
        x: pagePos.x - storeW - STATE_STORE_WEBPAGE_GAP,
        y: cursorY,
      });
      cursorY += storeH + STATE_STORE_VERTICAL_GAP;
    });
  });

  standaloneStores.forEach((storeNode, idx) => {
    const { width: storeW } = getNodeDimensions(storeNode);
    positionsMap.set(storeNode.id, {
      x: 60 + idx * (storeW + 30),
      y: 60,
    });
  });

  return { stackedStoreDeckGroups };
}
