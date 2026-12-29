import { describe, it, expect, vi } from "vitest";
import { performArchitectureLayout } from "../architectureLayout";
import type { LayoutNode, LayoutEdge, PositionNodeChange } from "../types";
import {
  STORE_CARD_HEADER_OFFSET_X,
  STORE_CARD_HEADER_OFFSET_Y,
} from "../../../backend-nodes/architecture-nodes/nodes/frontend/useStateStoreHandLayout";

describe("hangingStateStoreLayout - Auto-Layout for Zone-Stacked State Store Nodes", () => {
  it("positions a StateStore node between WebApp (left) and WebPage (right) aligned with its zone", () => {
    const nodes: LayoutNode[] = [
      {
        id: "web-app-1",
        type: "webApp",
        position: { x: 0, y: 0 },
        data: {
          label: "web",
          zones: [
            { id: "zone-public", handleId: "public-in", name: "Public Section", accessType: "public" },
          ],
        },
      },
      {
        id: "web-page-1",
        type: "webPage",
        position: { x: 0, y: 0 },
        data: {
          label: "conversations",
          sections: [
            {
              id: "sec-main",
              name: "Main Section",
              renderMode: "client",
              actions: [],
              stateObjects: [
                { id: "st-msg", name: "messages", type: "Message[]", storeId: "store-conv-1", fieldId: "f-msg" },
              ],
            },
          ],
        },
      },
      {
        id: "store-conv-1",
        type: "state_store",
        position: { x: 0, y: 0 },
        data: {
          label: "conversationStore",
          storeName: "conversationStore",
          fields: [
            { id: "f-msg", name: "messages", type: "Message[]", defaultValue: [] },
          ],
          actions: [],
        },
      },
    ];

    const edges: LayoutEdge[] = [
      {
        id: "e-app-page",
        source: "web-app-1",
        target: "web-page-1",
        sourceHandle: "public-in",
        targetHandle: "page-in",
        type: "connection",
      },
      {
        id: "e-store-page",
        source: "store-conv-1",
        target: "web-page-1",
        sourceHandle: "store-field-out-f-msg",
        targetHandle: "section-state-in-sec-main-st-msg",
        type: "connection",
      },
    ];

    let appliedChanges: PositionNodeChange[] = [];
    const onNodesChange = (changes: PositionNodeChange[]) => {
      appliedChanges = changes;
    };
    const fitView = vi.fn();

    performArchitectureLayout({
      nodes,
      edges,
      onNodesChange,
      fitView,
      direction: "LR",
    });

    expect(appliedChanges.length).toBe(3);

    const posMap = new Map(appliedChanges.map((c) => [c.id, c.position]));
    const webAppPos = posMap.get("web-app-1")!;
    const webPagePos = posMap.get("web-page-1")!;
    const storePos = posMap.get("store-conv-1")!;

    // Column ordering: WebApp | StateStore -> WebPage, lowered below WebPage header
    expect(storePos.x).toBeGreaterThanOrEqual(webAppPos.x + 310);
    expect(storePos.x + 390).toBeLessThanOrEqual(webPagePos.x);
    expect(storePos.y - webPagePos.y).toBeGreaterThanOrEqual(80);
    expect(storePos.y - webPagePos.y).toBeLessThanOrEqual(140);
  });

  it("stacks multiple StateStore nodes per zone as a hand of cards between WebApp and stacked WebPages", () => {
    const nodes: LayoutNode[] = [
      {
        id: "web-app-1",
        type: "webApp",
        position: { x: 0, y: 0 },
        data: {
          label: "web",
          zones: [
            { id: "zone-public", handleId: "public-in", name: "Public Section", accessType: "public" },
            { id: "zone-private", handleId: "private-in", name: "Private Section", accessType: "protected" },
          ],
          expandedZones: [],
          expandedStoreZones: [],
        },
      },
      { id: "page-root", type: "webPage", position: { x: 0, y: 0 }, data: { label: "/" } },
      { id: "page-login", type: "webPage", position: { x: 0, y: 0 }, data: { label: "/login" } },
      { id: "page-register", type: "webPage", position: { x: 0, y: 0 }, data: { label: "/register" } },
      { id: "page-dash", type: "webPage", position: { x: 0, y: 0 }, data: { label: "/dashboard" } },
      { id: "store-login", type: "state_store", position: { x: 0, y: 0 }, data: { label: "LoginForm", storeName: "LoginForm" } },
      { id: "store-register", type: "state_store", position: { x: 0, y: 0 }, data: { label: "RegisterForm", storeName: "RegisterForm" } },
      { id: "store-dash", type: "state_store", position: { x: 0, y: 0 }, data: { label: "DashboardStore", storeName: "DashboardStore" } },
    ];

    const edges: LayoutEdge[] = [
      { id: "e1", source: "web-app-1", target: "page-root", sourceHandle: "public-in", targetHandle: "page-in" },
      { id: "e2", source: "web-app-1", target: "page-login", sourceHandle: "public-in", targetHandle: "page-in" },
      { id: "e3", source: "web-app-1", target: "page-register", sourceHandle: "public-in", targetHandle: "page-in" },
      { id: "e4", source: "web-app-1", target: "page-dash", sourceHandle: "private-in", targetHandle: "page-in" },
      { id: "e-st-login", source: "store-login", target: "page-login", sourceHandle: "store-field-out-email", targetHandle: "section-state-in-s1-email" },
      { id: "e-st-reg", source: "store-register", target: "page-register", sourceHandle: "store-field-out-email", targetHandle: "section-state-in-s2-email" },
      { id: "e-st-dash", source: "store-dash", target: "page-dash", sourceHandle: "store-field-out-items", targetHandle: "section-state-in-s3-items" },
    ];

    let appliedChanges: PositionNodeChange[] = [];
    performArchitectureLayout({
      nodes,
      edges,
      onNodesChange: (c) => {
        appliedChanges = c;
      },
      fitView: vi.fn(),
      direction: "LR",
    });

    const posMap = new Map(appliedChanges.map((c) => [c.id, c.position]));
    const webAppPos = posMap.get("web-app-1")!;
    const loginPos = posMap.get("store-login")!;
    const regPos = posMap.get("store-register")!;
    const dashStorePos = posMap.get("store-dash")!;
    const pageRootPos = posMap.get("page-root")!;
    const pageDashPos = posMap.get("page-dash")!;

    // 1. All StateStores sit cleanly between WebApp and WebPage
    expect(loginPos.x).toBeGreaterThan(webAppPos.x + 310);
    expect(regPos.x).toBeGreaterThan(webAppPos.x + 310);
    expect(dashStorePos.x).toBeGreaterThan(webAppPos.x + 310);

    expect(loginPos.x + 390).toBeLessThan(pageRootPos.x);
    expect(dashStorePos.x + 390).toBeLessThan(pageDashPos.x);

    // 2. Public zone stores (LoginForm, RegisterForm) are stacked with hand-of-cards offsets
    expect(regPos.y - loginPos.y).toBeCloseTo(STORE_CARD_HEADER_OFFSET_Y, 0);
    expect(regPos.x - loginPos.x).toBeCloseTo(STORE_CARD_HEADER_OFFSET_X, 0);

    // 3. Private zone store (DashboardStore) sits below the Public store stack without overlapping it
    expect(dashStorePos.y).toBeGreaterThan(regPos.y + 150);
  });

  it("fans out StateStore nodes vertically when expandedStoreZones includes the zone", () => {
    const nodes: LayoutNode[] = [
      {
        id: "web-app-1",
        type: "webApp",
        position: { x: 0, y: 0 },
        data: {
          label: "web",
          zones: [{ id: "zone-public", handleId: "public-in", name: "Public Section", accessType: "public" }],
          expandedStoreZones: ["zone-public"],
        },
      },
      { id: "page-dash", type: "webPage", position: { x: 0, y: 0 }, data: { label: "dashboard" } },
      { id: "store-theme", type: "state_store", position: { x: 0, y: 0 }, data: { label: "themeStore", storeName: "themeStore" } },
      { id: "store-user", type: "state_store", position: { x: 0, y: 0 }, data: { label: "userStore", storeName: "userStore" } },
    ];

    const edges: LayoutEdge[] = [
      { id: "e1", source: "web-app-1", target: "page-dash", sourceHandle: "public-in", targetHandle: "page-in" },
      { id: "e-user", source: "store-user", target: "page-dash", sourceHandle: "store-field-out-user", targetHandle: "section-state-in-sec-user" },
      { id: "e-theme", source: "store-theme", target: "page-dash", sourceHandle: "store-field-out-theme", targetHandle: "section-state-in-sec-theme" },
    ];

    let appliedChanges: PositionNodeChange[] = [];
    performArchitectureLayout({
      nodes,
      edges,
      onNodesChange: (c) => {
        appliedChanges = c;
      },
      fitView: vi.fn(),
      direction: "LR",
    });

    const posMap = new Map(appliedChanges.map((c) => [c.id, c.position]));
    const themeStorePos = posMap.get("store-theme")!;
    const userStorePos = posMap.get("store-user")!;
    const webAppPos = posMap.get("web-app-1")!;
    const pageDashPos = posMap.get("page-dash")!;

    // Both sit in the store column between WebApp and WebPage
    expect(themeStorePos.x).toBeCloseTo(userStorePos.x, 0);
    expect(themeStorePos.x).toBeGreaterThan(webAppPos.x + 310);
    expect(themeStorePos.x + 390).toBeLessThan(pageDashPos.x);

    // Fanned out vertically without overlap
    expect(userStorePos.y - themeStorePos.y).toBeGreaterThanOrEqual(180);
  });

  it("handles unattached StateStore nodes placed cleanly in the store column to the right of WebApp", () => {
    const nodes: LayoutNode[] = [
      {
        id: "web-app-1",
        type: "webApp",
        position: { x: 100, y: 100 },
        data: { label: "web" },
      },
      {
        id: "unattached-store",
        type: "state_store",
        position: { x: 500, y: 400 },
        data: { label: "freeStore" },
      },
    ];

    let appliedChanges: PositionNodeChange[] = [];
    performArchitectureLayout({
      nodes,
      edges: [],
      onNodesChange: (c) => {
        appliedChanges = c;
      },
      fitView: vi.fn(),
      direction: "LR",
    });

    const posMap = new Map(appliedChanges.map((c) => [c.id, c.position]));
    const webAppPos = posMap.get("web-app-1")!;
    const storePos = posMap.get("unattached-store")!;
    expect(storePos).toBeDefined();
    expect(storePos.x).toBeGreaterThan(webAppPos.x + 310);
  });

  it("aligns a StateStore node right before the webpage where it is majorly used when pages are spread", () => {
    const nodes: LayoutNode[] = [
      {
        id: "web-app-1",
        type: "webApp",
        position: { x: 0, y: 0 },
        data: {
          label: "web",
          zones: [{ id: "zone-public", handleId: "public-in", name: "Public", accessType: "public" }],
          expandedZones: ["zone-public"],
          expandedStoreZones: ["zone-public"],
        },
      },
      { id: "page-home", type: "webPage", position: { x: 0, y: 0 }, data: { label: "/" } },
      { id: "page-chat", type: "webPage", position: { x: 0, y: 0 }, data: { label: "/chat" } },
      { id: "page-chat-id", type: "webPage", position: { x: 0, y: 0 }, data: { label: "/chat/[id]" } },
      { id: "store-chat-id", type: "state_store", position: { x: 0, y: 0 }, data: { label: "useChatIdStore", storeName: "useChatIdStore" } },
    ];

    const edges: LayoutEdge[] = [
      { id: "e1", source: "web-app-1", target: "page-home", sourceHandle: "public-in", targetHandle: "page-in" },
      { id: "e2", source: "web-app-1", target: "page-chat", sourceHandle: "public-in", targetHandle: "page-in" },
      { id: "e3", source: "web-app-1", target: "page-chat-id", sourceHandle: "public-in", targetHandle: "page-in" },
      // Minor usage on /chat (1 edge), major usage on /chat/[id] (3 edges)
      { id: "e-c1", source: "store-chat-id", target: "page-chat", sourceHandle: "store-field-out-id", targetHandle: "section-state-in-s1-id" },
      { id: "e-cid1", source: "store-chat-id", target: "page-chat-id", sourceHandle: "store-field-out-draft", targetHandle: "section-state-in-s2-draft" },
      { id: "e-cid2", source: "store-chat-id", target: "page-chat-id", sourceHandle: "store-field-out-msgs", targetHandle: "section-state-in-s2-msgs" },
      { id: "e-cid3", source: "page-chat-id", target: "store-chat-id", sourceHandle: "action-out-send", targetHandle: "store-action-in-send" },
    ];

    let appliedChanges: PositionNodeChange[] = [];
    performArchitectureLayout({
      nodes,
      edges,
      onNodesChange: (c) => {
        appliedChanges = c;
      },
      fitView: vi.fn(),
      direction: "LR",
    });

    const posMap = new Map(appliedChanges.map((c) => [c.id, c.position]));
    const chatIdPagePos = posMap.get("page-chat-id")!;
    const chatIdStorePos = posMap.get("store-chat-id")!;

    expect(chatIdStorePos.x + 390).toBeLessThanOrEqual(chatIdPagePos.x);
    expect(chatIdStorePos.y - chatIdPagePos.y).toBeGreaterThanOrEqual(80);
    expect(chatIdStorePos.y - chatIdPagePos.y).toBeLessThanOrEqual(140);
  });

  it("aligns the frontmost StateStore in a stacked zone deck with the webpage where it is majorly used", () => {
    const nodes: LayoutNode[] = [
      {
        id: "web-app-1",
        type: "webApp",
        position: { x: 0, y: 0 },
        data: {
          label: "web",
          zones: [{ id: "zone-public", handleId: "public-in", name: "Public", accessType: "public" }],
          expandedZones: [],
          expandedStoreZones: [],
        },
      },
      { id: "page-1", type: "webPage", position: { x: 0, y: 0 }, data: { label: "/not-found", stackOrder: 0 } },
      { id: "page-2", type: "webPage", position: { x: 0, y: 0 }, data: { label: "/chat", stackOrder: 1 } },
      { id: "page-3", type: "webPage", position: { x: 0, y: 0 }, data: { label: "/layout", stackOrder: 2 } },
      { id: "page-4", type: "webPage", position: { x: 0, y: 0 }, data: { label: "/", stackOrder: 3 } },
      { id: "page-5", type: "webPage", position: { x: 0, y: 0 }, data: { label: "/chat/[id]", stackOrder: 4 } },
      { id: "store-layout", type: "state_store", position: { x: 0, y: 0 }, data: { label: "useLayoutStore", storeName: "useLayoutStore", stackOrder: 0 } },
      { id: "store-chat-id", type: "state_store", position: { x: 0, y: 0 }, data: { label: "useChatIdStore", storeName: "useChatIdStore", stackOrder: 1 } },
    ];

    const edges: LayoutEdge[] = [
      { id: "e1", source: "web-app-1", target: "page-1", sourceHandle: "public-in", targetHandle: "page-in" },
      { id: "e2", source: "web-app-1", target: "page-2", sourceHandle: "public-in", targetHandle: "page-in" },
      { id: "e3", source: "web-app-1", target: "page-3", sourceHandle: "public-in", targetHandle: "page-in" },
      { id: "e4", source: "web-app-1", target: "page-4", sourceHandle: "public-in", targetHandle: "page-in" },
      { id: "e5", source: "web-app-1", target: "page-5", sourceHandle: "public-in", targetHandle: "page-in" },
      { id: "e-lay", source: "store-layout", target: "page-3", sourceHandle: "store-field-out-nav", targetHandle: "section-state-in-s1-nav" },
      { id: "e-cid1", source: "store-chat-id", target: "page-5", sourceHandle: "store-field-out-draft", targetHandle: "section-state-in-s2-draft" },
      { id: "e-cid2", source: "store-chat-id", target: "page-5", sourceHandle: "store-field-out-msgs", targetHandle: "section-state-in-s2-msgs" },
    ];

    let appliedChanges: PositionNodeChange[] = [];
    performArchitectureLayout({
      nodes,
      edges,
      onNodesChange: (c) => {
        appliedChanges = c;
      },
      fitView: vi.fn(),
      direction: "LR",
    });

    const posMap = new Map(appliedChanges.map((c) => [c.id, c.position]));
    const page5Pos = posMap.get("page-5")!;
    const chatIdStorePos = posMap.get("store-chat-id")!;
    const layoutStorePos = posMap.get("store-layout")!;

    // Frontmost store (useChatIdStore) sits below page-5's header, aligned with its body
    expect(chatIdStorePos.y - page5Pos.y).toBeGreaterThanOrEqual(80);
    expect(chatIdStorePos.y - page5Pos.y).toBeLessThanOrEqual(140);
    // Deck offset is preserved
    expect(chatIdStorePos.y - layoutStorePos.y).toBeCloseTo(STORE_CARD_HEADER_OFFSET_Y, 0);
  });

  it("does not stack StateStore nodes when their target WebPages are far apart and stores do not overlap", () => {
    const nodes: LayoutNode[] = [
      {
        id: "web-app-1",
        type: "webApp",
        position: { x: 0, y: 0 },
        data: {
          label: "web",
          zones: [{ id: "zone-public", handleId: "public-in", name: "Public", accessType: "public" }],
          expandedZones: ["zone-public"],
          expandedStoreZones: [],
        },
      },
      { id: "page-home", type: "webPage", position: { x: 0, y: 0 }, data: { label: "/" } },
      { id: "page-mid", type: "webPage", position: { x: 0, y: 0 }, data: { label: "/mid" } },
      { id: "page-far", type: "webPage", position: { x: 0, y: 0 }, data: { label: "/far" } },
      { id: "store-home", type: "state_store", position: { x: 0, y: 0 }, data: { label: "homeStore", storeName: "homeStore" } },
      { id: "store-far", type: "state_store", position: { x: 0, y: 0 }, data: { label: "farStore", storeName: "farStore" } },
    ];

    const edges: LayoutEdge[] = [
      { id: "e1", source: "web-app-1", target: "page-home", sourceHandle: "public-in", targetHandle: "page-in" },
      { id: "e2", source: "web-app-1", target: "page-mid", sourceHandle: "public-in", targetHandle: "page-in" },
      { id: "e3", source: "web-app-1", target: "page-far", sourceHandle: "public-in", targetHandle: "page-in" },
      { id: "e-s1", source: "store-home", target: "page-home", sourceHandle: "store-field-out-a", targetHandle: "section-state-in-s1-a" },
      { id: "e-s2", source: "store-far", target: "page-far", sourceHandle: "store-field-out-b", targetHandle: "section-state-in-s2-b" },
    ];

    let appliedChanges: PositionNodeChange[] = [];
    performArchitectureLayout({
      nodes,
      edges,
      onNodesChange: (c) => {
        appliedChanges = c;
      },
      fitView: vi.fn(),
      direction: "LR",
    });

    const posMap = new Map(appliedChanges.map((c) => [c.id, c.position]));
    const pageHomePos = posMap.get("page-home")!;
    const pageFarPos = posMap.get("page-far")!;
    const storeHomePos = posMap.get("store-home")!;
    const storeFarPos = posMap.get("store-far")!;

    // Neither store is stacked; each sits individually next to its own target webpage
    expect(storeHomePos.x).toBeCloseTo(storeFarPos.x, 0);
    expect(storeHomePos.y - pageHomePos.y).toBeGreaterThanOrEqual(80);
    expect(storeHomePos.y - pageHomePos.y).toBeLessThanOrEqual(140);
    expect(storeFarPos.y - pageFarPos.y).toBeGreaterThanOrEqual(80);
    expect(storeFarPos.y - pageFarPos.y).toBeLessThanOrEqual(140);
  });
});
