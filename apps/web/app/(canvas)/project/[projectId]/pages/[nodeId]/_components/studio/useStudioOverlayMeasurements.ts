import { useCallback, useEffect, useRef, useState } from "react";

export interface MeasuredOverlayRect {
  key: string;
  artboardId: string;
  nodeId: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HoveredOverlayTarget {
  nodeId: string;
  artboardId?: string;
}

export interface UseStudioOverlayMeasurementsOptions {
  stageViewportRef: React.RefObject<HTMLElement | null>;
  artboardIds: string[];
  selectedNodeId: string | null;
  selectedNodeIds?: string[];
  hoveredTarget: HoveredOverlayTarget | null;
  allowHoverOnSelected?: boolean;
  enabled?: boolean;
  layoutDeps?: unknown[];
}

export interface StudioOverlayMeasurements {
  selectedRects: MeasuredOverlayRect[];
  hoveredRects: MeasuredOverlayRect[];
  viewportBounds: { width: number; height: number } | null;
  recompute: () => void;
}

function escapeAttrValue(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }
  return value.replace(/["\\]/g, "\\$&");
}

function rectsEqual(a: MeasuredOverlayRect[], b: MeasuredOverlayRect[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const r1 = a[i]!;
    const r2 = b[i]!;
    if (
      r1.key !== r2.key ||
      r1.artboardId !== r2.artboardId ||
      r1.nodeId !== r2.nodeId ||
      Math.abs(r1.x - r2.x) > 0.25 ||
      Math.abs(r1.y - r2.y) > 0.25 ||
      Math.abs(r1.width - r2.width) > 0.25 ||
      Math.abs(r1.height - r2.height) > 0.25
    ) {
      return false;
    }
  }
  return true;
}

function resolveVisualBoundsElement(nodeEl: HTMLElement): HTMLElement {
  if (nodeEl.dataset.studioNodeType !== "component") return nodeEl;
  const explicit = nodeEl.querySelector(
    '[data-studio-visual-bounds="true"]',
  ) as HTMLElement | null;
  if (explicit && explicit.closest("[data-node-id]") === nodeEl) {
    const rect = explicit.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return explicit;
    }
  }
  const brickWrapper = nodeEl.querySelector(
    '[data-studio-brick-root="true"]',
  ) as HTMLElement | null;
  if (brickWrapper && brickWrapper.closest("[data-node-id]") === nodeEl) {
    if (
      brickWrapper.children.length === 1 &&
      brickWrapper.firstElementChild instanceof HTMLElement
    ) {
      const inner = brickWrapper.firstElementChild;
      if (inner.closest("[data-node-id]") === nodeEl) {
        const innerRect = inner.getBoundingClientRect();
        if (innerRect.width > 0 && innerRect.height > 0) {
          return inner;
        }
      }
    }
    const wrapperRect = brickWrapper.getBoundingClientRect();
    if (wrapperRect.width > 0 && wrapperRect.height > 0) {
      return brickWrapper;
    }
  }
  return nodeEl;
}

function measureTargetInViewport(
  targetEl: HTMLElement,
  viewportEl: HTMLElement,
  viewportRect: DOMRect,
  artboardId: string,
  nodeId: string,
): MeasuredOverlayRect | null {
  const measuredEl = resolveVisualBoundsElement(targetEl);
  const targetRect = measuredEl.getBoundingClientRect();
  if (targetRect.width <= 0 || targetRect.height <= 0) {
    return null;
  }

  let left = targetRect.left;
  let top = targetRect.top;
  let right = targetRect.right;
  let bottom = targetRect.bottom;

  // Clip only against the outer DevicePreviewFrame screen viewport (never nested user overflow:hidden)
  const deviceViewportClip = targetEl.closest(
    '[data-device-viewport-clip="true"]',
  ) as HTMLElement | null;
  if (deviceViewportClip && viewportEl.contains(deviceViewportClip)) {
    const clipRect = deviceViewportClip.getBoundingClientRect();
    left = Math.max(left, clipRect.left);
    top = Math.max(top, clipRect.top);
    right = Math.min(right, clipRect.right);
    bottom = Math.min(bottom, clipRect.bottom);
    if (right <= left || bottom <= top) {
      return null;
    }
  }

  const visibleWidth = viewportEl.clientWidth || viewportRect.width;
  const visibleHeight = viewportEl.clientHeight || viewportRect.height;

  const x = left - viewportRect.left;
  const y = top - viewportRect.top;
  const width = right - left;
  const height = bottom - top;

  // Skip rects completely outside the visible stage viewport
  if (
    visibleWidth > 0 &&
    visibleHeight > 0 &&
    (x + width < 0 || y + height < 0 || x > visibleWidth || y > visibleHeight)
  ) {
    return null;
  }

  return {
    key: `${artboardId}:${nodeId}`,
    artboardId,
    nodeId,
    x,
    y,
    width,
    height,
  };
}

/**
 * Measures screen-space coordinates of selected and hovered studio nodes relative to
 * the stage viewport container, coalesced with requestAnimationFrame across scroll,
 * resize, DOM mutations, and CSS transform transitions.
 */
export function useStudioOverlayMeasurements({
  stageViewportRef,
  artboardIds,
  selectedNodeId,
  selectedNodeIds,
  hoveredTarget,
  allowHoverOnSelected = false,
  enabled = true,
  layoutDeps = [],
}: UseStudioOverlayMeasurementsOptions): StudioOverlayMeasurements {
  const [selectedRects, setSelectedRects] = useState<MeasuredOverlayRect[]>([]);
  const [hoveredRects, setHoveredRects] = useState<MeasuredOverlayRect[]>([]);
  const [viewportBounds, setViewportBounds] = useState<{
    width: number;
    height: number;
  } | null>(null);

  const selectedRef = useRef<MeasuredOverlayRect[]>([]);
  const hoveredRef = useRef<MeasuredOverlayRect[]>([]);
  const boundsRef = useRef<{ width: number; height: number } | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const transitionRafRef = useRef<number | null>(null);
  const transitionEndTimeRef = useRef<number>(0);

  const artboardIdsKey = artboardIds.join("|");
  const effectiveSelectedIds =
    selectedNodeIds && selectedNodeIds.length > 0
      ? selectedNodeIds
      : selectedNodeId
        ? [selectedNodeId]
        : [];
  const selectedIdsKey = effectiveSelectedIds.join("|");
  const hoveredNodeId = hoveredTarget?.nodeId ?? null;
  const hoveredArtboardId = hoveredTarget?.artboardId;

  const measureNow = useCallback(() => {
    const viewportEl = stageViewportRef.current;
    if (!viewportEl || !enabled) {
      if (selectedRef.current.length > 0) {
        selectedRef.current = [];
        setSelectedRects([]);
      }
      if (hoveredRef.current.length > 0) {
        hoveredRef.current = [];
        setHoveredRects([]);
      }
      return;
    }

    const viewportRect = viewportEl.getBoundingClientRect();
    const nextBounds = {
      width: viewportEl.clientWidth || viewportRect.width,
      height: viewportEl.clientHeight || viewportRect.height,
    };

    if (
      !boundsRef.current ||
      Math.abs(boundsRef.current.width - nextBounds.width) > 0.25 ||
      Math.abs(boundsRef.current.height - nextBounds.height) > 0.25
    ) {
      boundsRef.current = nextBounds;
      setViewportBounds(nextBounds);
    }

    const nextSelected: MeasuredOverlayRect[] = [];
    const nextHovered: MeasuredOverlayRect[] = [];

    const activeArtboards = artboardIdsKey ? artboardIdsKey.split("|") : [];

    const activeSelectedIds = selectedIdsKey ? selectedIdsKey.split("|") : [];
    const activeSelectedSet = new Set(activeSelectedIds);

    for (const selId of activeSelectedIds) {
      const escapedNode = escapeAttrValue(selId);
      for (const abId of activeArtboards) {
        const escapedAb = escapeAttrValue(abId);
        const el = viewportEl.querySelector(
          `[data-artboard-id="${escapedAb}"][data-node-id="${escapedNode}"]`,
        ) as HTMLElement | null;
        if (el) {
          const measured = measureTargetInViewport(
            el,
            viewportEl,
            viewportRect,
            abId,
            selId,
          );
          if (measured) nextSelected.push(measured);
        }
      }
    }

    if (hoveredNodeId) {
      const escapedNode = escapeAttrValue(hoveredNodeId);
      const hoverArtboards = hoveredArtboardId
        ? activeArtboards.filter((id) => id === hoveredArtboardId)
        : activeArtboards;

      for (const abId of hoverArtboards) {
        if (!allowHoverOnSelected && activeSelectedSet.has(hoveredNodeId)) {
          continue;
        }
        const escapedAb = escapeAttrValue(abId);
        const el = viewportEl.querySelector(
          `[data-artboard-id="${escapedAb}"][data-node-id="${escapedNode}"]`,
        ) as HTMLElement | null;
        if (el) {
          const measured = measureTargetInViewport(
            el,
            viewportEl,
            viewportRect,
            abId,
            hoveredNodeId,
          );
          if (measured) nextHovered.push(measured);
        }
      }
    }

    if (!rectsEqual(selectedRef.current, nextSelected)) {
      selectedRef.current = nextSelected;
      setSelectedRects(nextSelected);
    }
    if (!rectsEqual(hoveredRef.current, nextHovered)) {
      hoveredRef.current = nextHovered;
      setHoveredRects(nextHovered);
    }
  }, [
    stageViewportRef,
    enabled,
    artboardIdsKey,
    selectedIdsKey,
    hoveredNodeId,
    hoveredArtboardId,
    allowHoverOnSelected,
  ]);

  const scheduleMeasure = useCallback(() => {
    if (rafIdRef.current !== null) return;
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      measureNow();
    });
  }, [measureNow]);

  // Measure immediately on dependency changes and schedule a post-layout frame
  useEffect(() => {
    measureNow();
    scheduleMeasure();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measureNow, scheduleMeasure, ...layoutDeps]);

  // Observe scroll (capture), window resize, ResizeObserver, MutationObserver, and CSS transitions
  useEffect(() => {
    const viewportEl = stageViewportRef.current;
    if (!viewportEl || !enabled) return;

    const handleScroll = () => scheduleMeasure();
    const handleWindowResize = () => scheduleMeasure();

    viewportEl.addEventListener("scroll", handleScroll, {
      capture: true,
      passive: true,
    });
    window.addEventListener("resize", handleWindowResize, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => scheduleMeasure());
      resizeObserver.observe(viewportEl);

      const artboardEls = viewportEl.querySelectorAll("[data-studio-artboard]");
      artboardEls.forEach((el) => resizeObserver?.observe(el));

      if (selectedNodeId) {
        const escapedNode = escapeAttrValue(selectedNodeId);
        viewportEl
          .querySelectorAll(`[data-node-id="${escapedNode}"]`)
          .forEach((el) => {
            resizeObserver?.observe(el);
            const visualEl = resolveVisualBoundsElement(el as HTMLElement);
            if (visualEl !== el) {
              resizeObserver?.observe(visualEl);
            }
          });
      }
      if (hoveredNodeId && hoveredNodeId !== selectedNodeId) {
        const escapedNode = escapeAttrValue(hoveredNodeId);
        viewportEl
          .querySelectorAll(`[data-node-id="${escapedNode}"]`)
          .forEach((el) => resizeObserver?.observe(el));
      }
    }

    let mutationObserver: MutationObserver | null = null;
    if (typeof MutationObserver !== "undefined") {
      mutationObserver = new MutationObserver(() => scheduleMeasure());
      mutationObserver.observe(viewportEl, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["style", "class", "data-artboard-id", "data-node-id"],
      });
    }

    // Track CSS transition-transform animations (e.g. stageZoom or DevicePreviewFrame scaling)
    const stopTransitionLoop = () => {
      if (transitionRafRef.current !== null) {
        cancelAnimationFrame(transitionRafRef.current);
        transitionRafRef.current = null;
      }
    };

    const tickTransition = () => {
      measureNow();
      if (performance.now() < transitionEndTimeRef.current) {
        transitionRafRef.current = requestAnimationFrame(tickTransition);
      } else {
        transitionRafRef.current = null;
      }
    };

    const handleTransitionRun = () => {
      transitionEndTimeRef.current = performance.now() + 350;
      if (transitionRafRef.current === null) {
        transitionRafRef.current = requestAnimationFrame(tickTransition);
      }
    };

    const handleTransitionEnd = () => {
      transitionEndTimeRef.current = 0;
      stopTransitionLoop();
      scheduleMeasure();
    };

    viewportEl.addEventListener("transitionrun", handleTransitionRun, true);
    viewportEl.addEventListener("transitionend", handleTransitionEnd, true);
    viewportEl.addEventListener("transitioncancel", handleTransitionEnd, true);

    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      stopTransitionLoop();
      viewportEl.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", handleWindowResize);
      viewportEl.removeEventListener("transitionrun", handleTransitionRun, true);
      viewportEl.removeEventListener("transitionend", handleTransitionEnd, true);
      viewportEl.removeEventListener("transitioncancel", handleTransitionEnd, true);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [
    stageViewportRef,
    enabled,
    selectedNodeId,
    hoveredNodeId,
    artboardIdsKey,
    measureNow,
    scheduleMeasure,
  ]);

  return {
    selectedRects,
    hoveredRects,
    viewportBounds,
    recompute: measureNow,
  };
}
