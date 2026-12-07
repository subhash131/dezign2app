import { describe, it, expect } from "vitest";
import { computeWebAppCenterViewport } from "../webAppViewport";
import type { LayoutEdge, LayoutNode } from "../types";

describe("computeWebAppCenterViewport", () => {
  it("centers the WebApp node in the viewport and ignores far-left types nodes", () => {
    const nodes: LayoutNode[] = [
      {
        id: "types-entity-schemas",
        type: "types",
        position: { x: 60, y: 60 },
        data: { label: "Entity Types" },
      },
      {
        id: "types-app",
        type: "types",
        position: { x: 410, y: 60 },
        data: { label: "app-types" },
      },
      {
        id: "auth-1",
        type: "auth",
        position: { x: 1000, y: 540 },
        data: { label: "BetterAuth" },
      },
      {
        id: "webapp-1",
        type: "webApp",
        position: { x: 1500, y: 500 },
        measured: { width: 390, height: 320 },
        data: { label: "ChatApp" },
      },
      {
        id: "state-1",
        type: "state_store",
        position: { x: 1950, y: 520 },
        measured: { width: 390, height: 240 },
        data: { label: "ChatStore" },
      },
      {
        id: "page-1",
        type: "webPage",
        position: { x: 2420, y: 480 },
        data: { label: "HomePage" },
      },
      {
        id: "service-1",
        type: "service",
        position: { x: 3100, y: 900 },
        data: { label: "ChatService" },
      },
    ];

    const edges: LayoutEdge[] = [
      { id: "e-auth", source: "auth-1", target: "webapp-1", type: "connection" },
      { id: "e-state", source: "webapp-1", target: "state-1", type: "connection" },
      { id: "e-page", source: "webapp-1", target: "page-1", type: "connection" },
      { id: "e-svc", source: "page-1", target: "service-1", type: "connection" },
    ];

    const viewportSize = { width: 1440, height: 900 };
    const vp = computeWebAppCenterViewport({
      nodes,
      edges,
      viewportSize,
    });

    expect(vp).not.toBeNull();
    expect(vp!.webAppNodeId).toBe("webapp-1");

    // WebApp center (1500 + 390/2 = 1695, 500 + 320/2 = 660) maps to screen center (720, 450)
    const screenCenterX = vp!.x + (1500 + 390 / 2) * vp!.zoom;
    const screenCenterY = vp!.y + (500 + 320 / 2) * vp!.zoom;
    expect(screenCenterX).toBeCloseTo(viewportSize.width / 2, 5);
    expect(screenCenterY).toBeCloseTo(viewportSize.height / 2, 5);

    // Immediate left (auth-1) and right (state-1) neighbors are both visible inside the screen
    const authLeftOnScreen = vp!.x + 1000 * vp!.zoom;
    const stateRightOnScreen = vp!.x + (1950 + 390) * vp!.zoom;
    expect(authLeftOnScreen).toBeGreaterThanOrEqual(0);
    expect(stateRightOnScreen).toBeLessThanOrEqual(viewportSize.width);

    // Far-left Entity Types node at x=60 is off-screen left rather than pulling the camera away
    const typesRightOnScreen = vp!.x + (60 + 270) * vp!.zoom;
    expect(typesRightOnScreen).toBeLessThan(0);
  });

  it("centers the WebApp node within the visible region when sidebars/toolbar/terminal are open", () => {
    const nodes: LayoutNode[] = [
      {
        id: "webapp-1",
        type: "webApp",
        position: { x: 800, y: 400 },
        measured: { width: 390, height: 300 },
        data: { label: "WebApp" },
      },
    ];

    const insets = { left: 220, right: 380, top: 56, bottom: 260 };
    const viewportSize = { width: 1600, height: 1000 };
    const vp = computeWebAppCenterViewport({
      nodes,
      edges: [],
      viewportSize,
      insets,
    });

    expect(vp).not.toBeNull();

    const expectedVisCenterX = 220 + (1600 - 380 - 220) / 2; // 220 + 500 = 720
    const expectedVisCenterY = 56 + (1000 - 260 - 56) / 2; // 56 + 342 = 398

    const screenCenterX = vp!.x + (800 + 390 / 2) * vp!.zoom;
    const screenCenterY = vp!.y + (400 + 300 / 2) * vp!.zoom;
    expect(screenCenterX).toBeCloseTo(expectedVisCenterX, 5);
    expect(screenCenterY).toBeCloseTo(expectedVisCenterY, 5);
  });

  it("frames top, below, left, and right around WebApp even on narrower split-pane viewports", () => {
    const nodes: LayoutNode[] = [
      {
        id: "auth-1",
        type: "auth",
        position: { x: 500, y: 500 },
        data: { label: "Auth" },
      },
      {
        id: "webapp-1",
        type: "webApp",
        position: { x: 1000, y: 460 },
        measured: { width: 390, height: 320 },
        data: { label: "WebApp" },
      },
      {
        id: "state-1",
        type: "state_store",
        position: { x: 1450, y: 480 },
        measured: { width: 390, height: 260 },
        data: { label: "Store" },
      },
    ];
    const edges: LayoutEdge[] = [
      { id: "e1", source: "auth-1", target: "webapp-1", type: "connection" },
      { id: "e2", source: "webapp-1", target: "state-1", type: "connection" },
    ];

    const viewportSize = { width: 960, height: 1020 };
    const vp = computeWebAppCenterViewport({
      nodes,
      edges,
      viewportSize,
      insets: { top: 56 },
    });

    expect(vp).not.toBeNull();
    expect(vp!.zoom).toBeGreaterThanOrEqual(0.35);
    expect(vp!.zoom).toBeLessThanOrEqual(0.68);

    // WebApp dead-center horizontally and vertically within visible region
    const screenCenterX = vp!.x + (1000 + 195) * vp!.zoom;
    const screenCenterY = vp!.y + (460 + 160) * vp!.zoom;
    expect(screenCenterX).toBeCloseTo(480, 5);
    expect(screenCenterY).toBeCloseTo(56 + (1020 - 56) / 2, 5);

    // Both left (auth) and right (state_store) fit inside the 960px viewport
    expect(vp!.x + 500 * vp!.zoom).toBeGreaterThan(0);
    expect(vp!.x + (1450 + 390) * vp!.zoom).toBeLessThan(960);
  });

  it("returns null when no webApp node exists", () => {
    const nodes: LayoutNode[] = [
      {
        id: "svc-1",
        type: "service",
        position: { x: 200, y: 200 },
        data: { label: "API" },
      },
    ];

    expect(
      computeWebAppCenterViewport({
        nodes,
        edges: [],
        viewportSize: { width: 1280, height: 800 },
      }),
    ).toBeNull();
  });
});
