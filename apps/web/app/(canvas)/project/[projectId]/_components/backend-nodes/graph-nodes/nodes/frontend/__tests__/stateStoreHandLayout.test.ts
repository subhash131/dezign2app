import { describe, it, expect, vi } from "vitest";
import { BackendEdge, BackendNode } from "@/types/canvas";
import {
  resolveStateStoreZoneGroups,
  toggleStateStoreZoneHandLayout,
  findDominantStateStoreForPage,
  bringDominantStateStoreToFrontForPage,
  STORE_CARD_HEADER_OFFSET_X,
  STORE_CARD_HEADER_OFFSET_Y,
  STORE_CARD_EXPANDED_GAP_Y,
} from "../useStateStoreHandLayout";

function makeNode(
  id: string,
  type: BackendNode["type"],
  data: BackendNode["data"] = { label: id },
  position = { x: 0, y: 0 },
): BackendNode {
  return {
    id,
    type,
    position,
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

describe("useStateStoreHandLayout", () => {
  const webApp = makeNode("web-1", "webApp", {
    label: "web",
    zones: [
      { id: "zone-public", handleId: "public-in", name: "Public Section", accessType: "public" },
      { id: "zone-private", handleId: "private-in", name: "Private Section", accessType: "protected" },
    ],
    expandedStoreZones: [],
  });

  const loginPage = makeNode("page-login", "webPage", { label: "/login" });
  const registerPage = makeNode("page-register", "webPage", { label: "/register" });
  const dashPage = makeNode("page-dash", "webPage", { label: "/dashboard" });

  const loginStore = makeNode("store-login", "state_store", { label: "LoginForm" }, { x: 450, y: 100 });
  const regStore = makeNode("store-reg", "state_store", { label: "RegisterForm" }, { x: 442, y: 144 });
  const dashStore = makeNode("store-dash", "state_store", { label: "DashboardStore" }, { x: 450, y: 500 });

  const edges: BackendEdge[] = [
    makeEdge("e1", "web-1", "page-login", "public-in", "page-in"),
    makeEdge("e2", "web-1", "page-register", "public-in", "page-in"),
    makeEdge("e3", "web-1", "page-dash", "private-in", "page-in"),
    makeEdge("e4", "store-login", "page-login", "store-field-out-email", "section-state-in-s1-email"),
    makeEdge("e5", "store-reg", "page-register", "store-field-out-email", "section-state-in-s2-email"),
    makeEdge("e6", "store-dash", "page-dash", "store-field-out-items", "section-state-in-s3-items"),
  ];

  it("groups StateStore nodes by their connected WebApp zone", () => {
    const nodes = [webApp, loginPage, registerPage, dashPage, loginStore, regStore, dashStore];
    const { groups, storeAssignment } = resolveStateStoreZoneGroups(nodes, edges);

    const pubGroup = groups.find((g) => g.zone.id === "zone-public")!;
    const privGroup = groups.find((g) => g.zone.id === "zone-private")!;

    expect(pubGroup.stores.map((s) => s.id)).toEqual(["store-login", "store-reg"]);
    expect(privGroup.stores.map((s) => s.id)).toEqual(["store-dash"]);
    expect(storeAssignment.get("store-login")?.zone.id).toBe("zone-public");
    expect(storeAssignment.get("store-dash")?.zone.id).toBe("zone-private");
  });

  it("toggles a zone's StateStore stack between stacked and fanned-out layouts", () => {
    const updateNode = vi.fn();
    const nodes = [webApp, loginPage, registerPage, loginStore, regStore];

    // 1. Spread currently stacked zone stores
    toggleStateStoreZoneHandLayout({
      webAppNode: webApp,
      zoneId: "zone-public",
      allNodes: nodes,
      allEdges: edges.slice(0, 5),
      updateNode,
    });

    expect(updateNode).toHaveBeenCalledWith("web-1", {
      data: {
        ...webApp.data,
        expandedStoreZones: ["zone-public"],
      },
    });
    expect(updateNode).toHaveBeenCalledWith("store-login", {
      position: { x: 450, y: 100 },
    });
    expect(updateNode).toHaveBeenCalledWith("store-reg", {
      position: { x: 450, y: 100 + STORE_CARD_EXPANDED_GAP_Y },
    });

    // 2. Stack back into hand-of-cards
    updateNode.mockClear();
    const expandedWebApp = {
      ...webApp,
      data: { ...webApp.data, expandedStoreZones: ["zone-public"] },
    };
    toggleStateStoreZoneHandLayout({
      webAppNode: expandedWebApp,
      zoneId: "zone-public",
      allNodes: [expandedWebApp, loginPage, registerPage, loginStore, regStore],
      allEdges: edges.slice(0, 5),
      updateNode,
    });

    expect(updateNode).toHaveBeenCalledWith("web-1", {
      data: {
        ...expandedWebApp.data,
        expandedStoreZones: [],
      },
    });
    expect(updateNode).toHaveBeenCalledWith("store-login", {
      position: { x: 450, y: 100 },
    });
    expect(updateNode).toHaveBeenCalledWith("store-reg", {
      position: {
        x: 450 + STORE_CARD_HEADER_OFFSET_X,
        y: 100 + STORE_CARD_HEADER_OFFSET_Y,
      },
    });
  });

  it("picks the StateStore with the most linked variables/edges for a page and brings it to front", () => {
    const updateNode = vi.fn();
    const sessionStore = makeNode("store-session", "state_store", { label: "SessionStore", stackOrder: 1 }, { x: 442, y: 144 });
    const backLoginStore = makeNode("store-login", "state_store", { label: "LoginForm", stackOrder: 0 }, { x: 450, y: 100 });
    const frontRegStore = makeNode("store-reg", "state_store", { label: "RegisterForm", stackOrder: 2 }, { x: 434, y: 188 });

    const multiLinkEdges: BackendEdge[] = [
      makeEdge("e1", "web-1", "page-login", "public-in", "page-in"),
      makeEdge("e2", "web-1", "page-register", "public-in", "page-in"),
      // Login page links 1 var from SessionStore, 2 vars from LoginForm
      makeEdge("e-l-sess", "store-session", "page-login", "store-field-out-token", "section-state-in-s1-token"),
      makeEdge("e-l-email", "store-login", "page-login", "store-field-out-email", "section-state-in-s1-email"),
      makeEdge("e-l-pass", "store-login", "page-login", "store-field-out-pass", "section-state-in-s1-pass"),
      // Register page links 3 vars from RegisterForm
      makeEdge("e-r-1", "store-reg", "page-register", "store-field-out-name", "section-state-in-s2-name"),
      makeEdge("e-r-2", "store-reg", "page-register", "store-field-out-email", "section-state-in-s2-email"),
      makeEdge("e-r-3", "store-reg", "page-register", "store-field-out-pass", "section-state-in-s2-pass"),
    ];

    const nodes = [webApp, loginPage, registerPage, backLoginStore, sessionStore, frontRegStore];

    const dominant = findDominantStateStoreForPage("page-login", nodes, multiLinkEdges);
    expect(dominant?.id).toBe("store-login");

    bringDominantStateStoreToFrontForPage({
      pageId: "page-login",
      nodes,
      edges: multiLinkEdges,
      updateNode,
    });

    // Order becomes: store-session (0), store-reg (1), store-login (2 - front)
    expect(updateNode).toHaveBeenCalledWith("store-session", {
      position: { x: 450, y: 100 },
      data: { ...sessionStore.data, stackOrder: 0 },
    });
    expect(updateNode).toHaveBeenCalledWith("store-reg", {
      position: { x: 450 + STORE_CARD_HEADER_OFFSET_X, y: 100 + STORE_CARD_HEADER_OFFSET_Y },
      data: { ...frontRegStore.data, stackOrder: 1 },
    });
    expect(updateNode).toHaveBeenCalledWith("store-login", {
      position: { x: 450 + 2 * STORE_CARD_HEADER_OFFSET_X, y: 100 + 2 * STORE_CARD_HEADER_OFFSET_Y },
      data: { ...backLoginStore.data, stackOrder: 2 },
    });
  });

  it("no-ops when the dominant StateStore is already frontmost or its zone is spread", () => {
    const updateNode = vi.fn();
    const backLoginStore = makeNode("store-login", "state_store", { label: "LoginForm", stackOrder: 0 }, { x: 450, y: 100 });
    const frontRegStore = makeNode("store-reg", "state_store", { label: "RegisterForm", stackOrder: 1 }, { x: 442, y: 144 });

    // page-register's dominant store is store-reg, which is already frontmost (index 1)
    bringDominantStateStoreToFrontForPage({
      pageId: "page-register",
      nodes: [webApp, loginPage, registerPage, backLoginStore, frontRegStore],
      edges: [
        makeEdge("e1", "web-1", "page-login", "public-in", "page-in"),
        makeEdge("e2", "web-1", "page-register", "public-in", "page-in"),
        makeEdge("e-l", "store-login", "page-login", "store-field-out-email", "section-state-in-s1-email"),
        makeEdge("e-r", "store-reg", "page-register", "store-field-out-email", "section-state-in-s2-email"),
      ],
      updateNode,
    });
    expect(updateNode).not.toHaveBeenCalled();

    // When zone is expanded (spread), do not reorder positions
    const expandedApp = { ...webApp, data: { ...webApp.data, expandedStoreZones: ["zone-public"] } };
    bringDominantStateStoreToFrontForPage({
      pageId: "page-login",
      nodes: [expandedApp, loginPage, registerPage, backLoginStore, frontRegStore],
      edges: [
        makeEdge("e1", "web-1", "page-login", "public-in", "page-in"),
        makeEdge("e2", "web-1", "page-register", "public-in", "page-in"),
        makeEdge("e-l", "store-login", "page-login", "store-field-out-email", "section-state-in-s1-email"),
        makeEdge("e-r", "store-reg", "page-register", "store-field-out-email", "section-state-in-s2-email"),
      ],
      updateNode,
    });
    expect(updateNode).not.toHaveBeenCalled();
  });
});
