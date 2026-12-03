import { describe, it, expect } from "vitest";
import type { BackendEdge, BackendNode } from "@workspace/canvas";
import { buildPageHandMap, buildStateStoreHandMap, resolveGraphEdgeZIndex } from "../stackLayering";

function makeNode(
  id: string,
  type: BackendNode["type"],
  data: BackendNode["data"] = { label: id },
): BackendNode {
  return {
    id,
    type,
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data,
  };
}

function makeEdge(
  id: string,
  source: string,
  target: string,
  sourceHandle?: string,
  targetHandle?: string,
): BackendEdge {
  return {
    id,
    source,
    target,
    sourceHandle,
    targetHandle,
    type: "connection",
    fractionalIndex: "a0",
  };
}

describe("stackLayering", () => {
  const webApp = makeNode("web-1", "webApp", {
    label: "Web",
    zones: [
      { id: "zone-public", handleId: "public-in", name: "Public", accessType: "public" },
    ],
    expandedZones: [],
  });
  const store = makeNode("store-1", "state_store", { label: "AuthStore" });
  const p0 = makeNode("p0", "webPage", { label: "/", stackOrder: 0 });
  const p1 = makeNode("p1", "webPage", { label: "/about", stackOrder: 1 });
  const p2 = makeNode("p2", "webPage", { label: "/login", stackOrder: 2 });
  const p3 = makeNode("p3", "webPage", { label: "/register", stackOrder: 3 });
  const unstackedPage = makeNode("p-solo", "webPage", { label: "/solo" });

  const edges: BackendEdge[] = [
    makeEdge("e-wa-0", "web-1", "p0", "public-in", "page-in"),
    makeEdge("e-wa-1", "web-1", "p1", "public-in", "page-in"),
    makeEdge("e-wa-2", "web-1", "p2", "public-in", "page-in"),
    makeEdge("e-wa-3", "web-1", "p3", "public-in", "page-in"),
    makeEdge("e-st-0", "store-1", "p0", "store-field-out-f0", "section-state-in-s0-f0"),
    makeEdge("e-st-2", "store-1", "p2", "store-field-out-f2", "section-state-in-s2-f2"),
    makeEdge("e-st-3", "store-1", "p3", "store-field-out-f3", "section-state-in-s3-f3"),
    makeEdge("e-st-solo", "store-1", "p-solo", "store-field-out-f4", "section-state-in-s4-f4"),
  ];

  const nodes = [webApp, store, p0, p1, p2, p3, unstackedPage];
  const webPageNodeIdsSet = new Set(["p0", "p1", "p2", "p3", "p-solo"]);

  it("keeps edges connected to stacked cards below the front card underneath higher stacked cards", () => {
    const handMap = buildPageHandMap(nodes, edges);

    expect(handMap.get("p0")).toEqual({ cardIndex: 0, totalCards: 4, isStacked: true });
    expect(handMap.get("p3")).toEqual({ cardIndex: 3, totalCards: 4, isStacked: true });

    const z0 = resolveGraphEdgeZIndex({
      edge: edges[4]!, // store-1 -> p0 (cardIndex 0)
      handMap,
      webPageNodeIdsSet,
      selectedCanvasNodeIdSet: new Set(),
    });
    const z2 = resolveGraphEdgeZIndex({
      edge: edges[5]!, // store-1 -> p2 (cardIndex 2)
      handMap,
      webPageNodeIdsSet,
      selectedCanvasNodeIdSet: new Set(),
    });
    const z3 = resolveGraphEdgeZIndex({
      edge: edges[6]!, // store-1 -> p3 (front cardIndex 3)
      handMap,
      webPageNodeIdsSet,
      selectedCanvasNodeIdSet: new Set(),
    });

    // Non-front stacked card edges stay at 10 + cardIndex (strictly below front card z=13)
    expect(z0).toBe(10);
    expect(z2).toBe(12);
    // Front card edge sits at 13 (above cards 0..2, cleanly below front card 13 in NodeRenderer)
    expect(z3).toBe(13);
    expect(z0!).toBeLessThan(z2!);
    expect(z2!).toBeLessThan(z3!);
  });

  it("does not elevate edges to stacked non-front cards above the front card when source store is selected", () => {
    const handMap = buildPageHandMap(nodes, edges);

    const z0 = resolveGraphEdgeZIndex({
      edge: edges[4]!, // store-1 -> p0
      handMap,
      webPageNodeIdsSet,
      selectedCanvasNodeIdSet: new Set(["store-1"]),
    });

    expect(z0).toBe(10);
  });

  it("elevates front-card edges when the front card is selected, and selected edges directly", () => {
    const handMap = buildPageHandMap(nodes, edges);

    const zFrontSelected = resolveGraphEdgeZIndex({
      edge: edges[6]!, // store-1 -> p3
      handMap,
      webPageNodeIdsSet,
      selectedCanvasNodeIdSet: new Set(["p3"]),
    });
    expect(zFrontSelected).toBe(1000);

    const zEdgeSelected = resolveGraphEdgeZIndex({
      edge: { ...edges[4]!, selected: true },
      handMap,
      webPageNodeIdsSet,
      selectedCanvasNodeIdSet: new Set(),
    });
    expect(zEdgeSelected).toBe(2000);
  });

  it("assigns zIndex 1 to unstacked webPage edges when unselected", () => {
    const handMap = buildPageHandMap(nodes, edges);

    const zSolo = resolveGraphEdgeZIndex({
      edge: edges[7]!, // store-1 -> p-solo
      handMap,
      webPageNodeIdsSet,
      selectedCanvasNodeIdSet: new Set(),
    });
    expect(zSolo).toBe(1);
  });

  it("treats fanned-out zone pages as unstacked", () => {
    const expandedWebApp = makeNode("web-1", "webApp", {
      label: "Web",
      zones: [
        { id: "zone-public", handleId: "public-in", name: "Public", accessType: "public" },
      ],
      expandedZones: ["zone-public"],
    });
    const handMap = buildPageHandMap([expandedWebApp, store, p0, p1, p2, p3], edges);

    expect(handMap.get("p0")?.isStacked).toBe(false);
    const z0 = resolveGraphEdgeZIndex({
      edge: edges[4]!,
      handMap,
      webPageNodeIdsSet,
      selectedCanvasNodeIdSet: new Set(),
    });
    expect(z0).toBe(1);
  });

  it("builds per-zone StateStore hand map and tucks non-front store edges behind front store", () => {
    const storeA = makeNode("store-a", "state_store", { label: "AlphaStore", stackOrder: 0 });
    const storeB = makeNode("store-b", "state_store", { label: "BetaStore", stackOrder: 1 });
    const storePrivate = makeNode("store-priv", "state_store", { label: "DashStore" });
    const pPriv = makeNode("p-priv", "webPage", { label: "/dashboard" });

    const privWebApp = makeNode("web-1", "webApp", {
      label: "Web",
      zones: [
        { id: "zone-public", handleId: "public-in", name: "Public", accessType: "public" },
        { id: "zone-private", handleId: "private-in", name: "Private", accessType: "protected" },
      ],
      expandedZones: [],
      expandedStoreZones: [],
    });

    const storeEdges: BackendEdge[] = [
      makeEdge("e-wa-0", "web-1", "p0", "public-in", "page-in"),
      makeEdge("e-wa-priv", "web-1", "p-priv", "private-in", "page-in"),
      makeEdge("e-sa", "store-a", "p0", "store-field-out-a", "section-state-in-s0-a"),
      makeEdge("e-sb", "store-b", "p0", "store-field-out-b", "section-state-in-s0-b"),
      makeEdge("e-sp", "store-priv", "p-priv", "store-field-out-p", "section-state-in-sp-p"),
    ];

    const storeHandMap = buildStateStoreHandMap(
      [privWebApp, p0, pPriv, storeA, storeB, storePrivate],
      storeEdges,
    );

    expect(storeHandMap.get("store-a")).toEqual({ cardIndex: 0, totalCards: 2, isStacked: true });
    expect(storeHandMap.get("store-b")).toEqual({ cardIndex: 1, totalCards: 2, isStacked: true });
    expect(storeHandMap.has("store-priv")).toBe(false);

    const zNonFrontStore = resolveGraphEdgeZIndex({
      edge: storeEdges[2]!,
      handMap: storeHandMap,
      webPageNodeIdsSet: new Set(["p0", "p-priv"]),
      selectedCanvasNodeIdSet: new Set(),
    });
    const zFrontStore = resolveGraphEdgeZIndex({
      edge: storeEdges[3]!,
      handMap: storeHandMap,
      webPageNodeIdsSet: new Set(["p0", "p-priv"]),
      selectedCanvasNodeIdSet: new Set(),
    });

    expect(zNonFrontStore).toBe(10);
    expect(zFrontStore).toBe(11);
  });
});
