import type { LayoutEdge, LayoutNode, LayoutNodeLike } from "./types";
import { getNodeDimensions } from "./nodeDimensions";

export interface ViewportSize {
  width: number;
  height: number;
}

export interface CanvasViewportInsets {
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
}

export interface ComputeWebAppCenterViewportParams {
  nodes: LayoutNodeLike[];
  edges?: LayoutEdge[];
  viewportSize: ViewportSize;
  insets?: CanvasViewportInsets;
  minZoom?: number;
  maxZoom?: number;
}

export interface WebAppCenteredViewport {
  x: number;
  y: number;
  zoom: number;
  webAppNodeId: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function selectPrimaryWebAppNode(
  webAppNodes: LayoutNodeLike[],
  edges: LayoutEdge[],
): LayoutNodeLike | undefined {
  if (webAppNodes.length === 0) return undefined;
  if (webAppNodes.length === 1) return webAppNodes[0];

  const connectedIds = new Set<string>();
  for (const edge of edges) {
    connectedIds.add(edge.source);
    connectedIds.add(edge.target);
  }

  return webAppNodes.find((n) => connectedIds.has(n.id)) ?? webAppNodes[0];
}

/**
 * Computes a React Flow viewport ({ x, y, zoom }) that keeps the primary WebApp node
 * centered within the visible canvas area (excluding open sidebars/toolbars/terminal)
 * while choosing a zoom level that cleanly frames its immediate top, bottom, left,
 * and right neighbors.
 *
 * Returns null if the graph has no `webApp` node.
 */
export function computeWebAppCenterViewport({
  nodes,
  edges = [],
  viewportSize,
  insets,
  minZoom = 0.35,
  maxZoom = 0.68,
}: ComputeWebAppCenterViewportParams): WebAppCenteredViewport | null {
  const webAppNodes = nodes.filter((n) => n.type === "webApp");
  const webApp = selectPrimaryWebAppNode(webAppNodes, edges);
  if (!webApp) return null;

  const { width: appW, height: appH } = getNodeDimensions(webApp);
  const centerX = webApp.position.x + appW / 2;
  const centerY = webApp.position.y + appH / 2;

  const containerW = Math.max(1, viewportSize.width);
  const containerH = Math.max(1, viewportSize.height);

  const leftInset = Math.max(0, insets?.left ?? 0);
  const rightInset = Math.max(0, insets?.right ?? 0);
  const topInset = Math.max(0, insets?.top ?? 0);
  const bottomInset = Math.max(0, insets?.bottom ?? 0);

  const visLeft = Math.min(leftInset, Math.max(0, containerW - 120));
  const visRight = Math.max(visLeft + 120, containerW - rightInset);
  const visTop = Math.min(topInset, Math.max(0, containerH - 120));
  const visBottom = Math.max(visTop + 120, containerH - bottomInset);

  const visWidth = visRight - visLeft;
  const visHeight = visBottom - visTop;
  const visCenterX = visLeft + visWidth / 2;
  const visCenterY = visTop + visHeight / 2;

  // Measure immediate 1-hop neighbors around the WebApp node (excluding parked types/schema nodes)
  // so zoom frames top, below, left, and right symmetrically around the WebApp center.
  const neighborIds = new Set<string>();
  for (const edge of edges) {
    if (edge.source === webApp.id && edge.target !== webApp.id) {
      neighborIds.add(edge.target);
    } else if (edge.target === webApp.id && edge.source !== webApp.id) {
      neighborIds.add(edge.source);
    }
  }

  let observedMaxDx = appW / 2;
  let observedMaxDy = appH / 2;

  for (const node of nodes) {
    if (!neighborIds.has(node.id)) continue;
    if (
      node.type === "types" ||
      node.type === "entity" ||
      node.type === "database" ||
      node.type === "redis_instance" ||
      node.type === "redis_schema" ||
      node.type === "group"
    ) {
      continue;
    }

    const { width: nbW, height: nbH } = getNodeDimensions(node);
    const dx = Math.max(
      Math.abs(node.position.x - centerX),
      Math.abs(node.position.x + nbW - centerX),
    );
    const dy = Math.max(
      Math.abs(node.position.y - centerY),
      Math.abs(node.position.y + nbH - centerY),
    );

    if (dx > observedMaxDx) observedMaxDx = dx;
    if (dy > observedMaxDy) observedMaxDy = dy;
  }

  const minHalfSpanX = appW / 2 + 480;
  const maxHalfSpanX = appW / 2 + 880;
  const minHalfSpanY = appH / 2 + 340;
  const maxHalfSpanY = appH / 2 + 640;

  const halfSpanX = clamp(observedMaxDx + 80, minHalfSpanX, maxHalfSpanX);
  const halfSpanY = clamp(observedMaxDy + 80, minHalfSpanY, maxHalfSpanY);

  const zoomX = visWidth / 2 / halfSpanX;
  const zoomY = visHeight / 2 / halfSpanY;
  const zoom = clamp(Math.min(zoomX, zoomY), minZoom, maxZoom);

  return {
    x: visCenterX - centerX * zoom,
    y: visCenterY - centerY * zoom,
    zoom,
    webAppNodeId: webApp.id,
  };
}

export function getArchitectureNodesFromStore(nodes: LayoutNode[]): LayoutNode[] {
  return nodes.filter(
    (n) =>
      n.type !== "group" &&
      n.type !== "entity" &&
      n.type !== "database" &&
      n.type !== "redis_instance" &&
      n.type !== "redis_schema",
  );
}
