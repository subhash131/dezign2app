import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { performArchitectureLayout } from "../architectureLayout";
import { performSchemaLayout } from "../schemaLayout";
import { performLangGraphLayout } from "../langGraphLayout";
import { resolveFocusTargetNodes } from "../focusViewport";
import { useAiAutoLayoutListener } from "../../useAutoLayout";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import type { LayoutNode, LayoutEdge } from "../types";
import type { BackendNode } from "@/types/canvas";

describe("Auto-Layout Focus Panning onto Added Nodes", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useBackendCanvasStore.setState({ nodes: [], edges: [] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("resolveFocusTargetNodes prefers primary content nodes over auxiliary types/group nodes", () => {
    const nodes: LayoutNode[] = [
      { id: "svc-new", type: "service", position: { x: 0, y: 0 }, data: { label: "Orders" } },
      { id: "types-new", type: "types", position: { x: 0, y: 0 }, data: { label: "Orders Types" } },
      { id: "group-1", type: "group", position: { x: 0, y: 0 }, data: { label: "App" } },
      { id: "entity-1", type: "entity", position: { x: 0, y: 0 }, data: { label: "orders" } },
    ];

    expect(
      resolveFocusTargetNodes(nodes, ["svc-new", "types-new"]).map((n) => n.id),
    ).toEqual(["svc-new"]);

    expect(
      resolveFocusTargetNodes(nodes, ["group-1", "entity-1"]).map((n) => n.id),
    ).toEqual(["entity-1"]);

    // Falls back to auxiliary node if it was the only node added
    expect(
      resolveFocusTargetNodes(nodes, ["types-new"]).map((n) => n.id),
    ).toEqual(["types-new"]);
  });

  it("performArchitectureLayout pans onto the newly added node instead of fitting the whole flow", () => {
    const nodes: LayoutNode[] = [
      { id: "webApp-1", type: "webApp", position: { x: 0, y: 0 }, data: { label: "WebApp" } },
      { id: "svc-existing", type: "service", position: { x: 0, y: 0 }, data: { label: "Users" } },
      { id: "svc-added", type: "service", position: { x: 0, y: 0 }, data: { label: "Billing" } },
      { id: "types-billing", type: "types", position: { x: 0, y: 0 }, data: { label: "Billing Types" } },
    ];
    const edges: LayoutEdge[] = [
      { id: "e1", source: "webApp-1", target: "svc-existing", type: "connection" },
      { id: "e2", source: "webApp-1", target: "svc-added", type: "connection" },
    ];

    const fitView = vi.fn();
    performArchitectureLayout({
      nodes,
      edges,
      onNodesChange: vi.fn(),
      fitView,
      direction: "LR",
      focusNodeIds: ["svc-added", "types-billing"],
    });

    vi.runAllTimers();

    expect(fitView).toHaveBeenCalledTimes(1);
    const args = fitView.mock.calls[0]![0];
    expect(args.nodes).toEqual([{ id: "svc-added" }]);
    expect(args.padding).toBe(0.75);
    expect(args.maxZoom).toBe(1.15);
  });

  it("performSchemaLayout pans onto the newly added schema node", () => {
    const nodes: LayoutNode[] = [
      { id: "db-1", type: "database", position: { x: 0, y: 0 }, data: { label: "Main DB" } },
      { id: "ent-1", type: "entity", position: { x: 0, y: 0 }, data: { label: "users", databaseId: "db-1" } },
      { id: "ent-added", type: "entity", position: { x: 0, y: 0 }, data: { label: "invoices", databaseId: "db-1" } },
    ];
    const edges: LayoutEdge[] = [
      { id: "e1", source: "db-1", target: "ent-1", type: "database-connection" },
      { id: "e2", source: "db-1", target: "ent-added", type: "database-connection" },
    ];

    const fitView = vi.fn();
    performSchemaLayout({
      nodes,
      edges,
      onNodesChange: vi.fn(),
      fitView,
      direction: "LR",
      focusNodeIds: ["ent-added"],
    });

    vi.runAllTimers();

    expect(fitView).toHaveBeenCalledTimes(1);
    const args = fitView.mock.calls[0]![0];
    expect(args.nodes).toEqual([{ id: "ent-added" }]);
    expect(args.padding).toBe(0.75);
    expect(args.maxZoom).toBe(1.15);
  });

  it("performLangGraphLayout pans onto multiple newly added nodes when more than one is added", () => {
    const nodes: LayoutNode[] = [
      { id: "START", type: "start", position: { x: 0, y: 0 }, data: { label: "START" } },
      { id: "step-1", type: "step", position: { x: 0, y: 0 }, data: { label: "Step 1" } },
      { id: "step-2", type: "step", position: { x: 0, y: 0 }, data: { label: "Step 2" } },
      { id: "END", type: "end", position: { x: 0, y: 0 }, data: { label: "END" } },
    ];
    const edges: LayoutEdge[] = [
      { id: "e1", source: "START", target: "step-1" },
      { id: "e2", source: "step-1", target: "step-2" },
      { id: "e3", source: "step-2", target: "END" },
    ];

    const fitView = vi.fn();
    performLangGraphLayout({
      nodes,
      edges,
      onNodesChange: vi.fn(),
      fitView,
      direction: "LR",
      focusNodeIds: ["step-1", "step-2"],
    });

    vi.runAllTimers();

    expect(fitView).toHaveBeenCalledTimes(1);
    const args = fitView.mock.calls[0]![0];
    expect(args.nodes).toEqual([{ id: "step-1" }, { id: "step-2" }]);
    expect(args.padding).toBe(0.35);
    expect(args.maxZoom).toBe(0.95);
  });

  it("useAiAutoLayoutListener skips auto-layout when no addedNodeIds are provided (e.g. deletion/edit)", () => {
    const handleLayout = vi.fn();
    renderHook(() =>
      useAiAutoLayoutListener({
        projectId: "proj-1",
        view: "architecture",
        handleLayout,
      }),
    );

    act(() => {
      window.dispatchEvent(
        new CustomEvent("canvas:ai-run-auto-layout", {
          detail: { projectId: "proj-1" },
        }),
      );
      window.dispatchEvent(
        new CustomEvent("canvas:ai-run-auto-layout", {
          detail: { projectId: "proj-1", addedNodeIds: [] },
        }),
      );
      vi.runAllTimers();
    });

    expect(handleLayout).not.toHaveBeenCalled();
  });

  it("useAiAutoLayoutListener runs auto-layout and focuses the added node matching the active view", () => {
    const handleLayout = vi.fn();
    useBackendCanvasStore.setState({
      nodes: [
        {
          id: "svc-added",
          type: "service",
          position: { x: 0, y: 0 },
          data: { label: "Orders" },
          fractionalIndex: "a0",
        } as BackendNode,
        {
          id: "ent-added",
          type: "entity",
          position: { x: 0, y: 0 },
          data: { label: "orders" },
          fractionalIndex: "a1",
        } as BackendNode,
      ],
    });

    renderHook(() =>
      useAiAutoLayoutListener({
        projectId: "proj-1",
        view: "architecture",
        handleLayout,
      }),
    );

    act(() => {
      window.dispatchEvent(
        new CustomEvent("canvas:ai-run-auto-layout", {
          detail: {
            projectId: "proj-1",
            addedNodeIds: ["svc-added", "ent-added"],
          },
        }),
      );
      vi.advanceTimersByTime(200);
    });

    expect(handleLayout).toHaveBeenCalledTimes(1);
    expect(handleLayout).toHaveBeenCalledWith("LR", {
      focusNodeIds: ["svc-added"],
    });
  });

  it("useAiAutoLayoutListener waits for Convex-synced added node to enter the store before running layout", () => {
    const handleLayout = vi.fn();
    renderHook(() =>
      useAiAutoLayoutListener({
        projectId: "proj-1",
        view: "schema",
        handleLayout,
      }),
    );

    act(() => {
      window.dispatchEvent(
        new CustomEvent("canvas:ai-run-auto-layout", {
          detail: {
            projectId: "proj-1",
            addedNodeIds: ["ent-late"],
          },
        }),
      );
      vi.advanceTimersByTime(200);
    });

    // Not in store yet -> should not have run yet
    expect(handleLayout).not.toHaveBeenCalled();

    // Simulate Convex subscription delivering the new node
    act(() => {
      useBackendCanvasStore.setState({
        nodes: [
          {
            id: "ent-late",
            type: "entity",
            position: { x: 0, y: 0 },
            data: { label: "payments" },
            fractionalIndex: "a0",
          } as BackendNode,
        ],
      });
      vi.advanceTimersByTime(200);
    });

    expect(handleLayout).toHaveBeenCalledTimes(1);
    expect(handleLayout).toHaveBeenCalledWith("LR", {
      focusNodeIds: ["ent-late"],
    });
  });

  it("useAiAutoLayoutListener runs full layout when manually triggered from chat chip", () => {
    const handleLayout = vi.fn();
    renderHook(() =>
      useAiAutoLayoutListener({
        projectId: "proj-1",
        view: "architecture",
        handleLayout,
      }),
    );

    act(() => {
      window.dispatchEvent(
        new CustomEvent("canvas:ai-run-auto-layout", {
          detail: { projectId: "proj-1", manual: true },
        }),
      );
      vi.advanceTimersByTime(200);
    });

    expect(handleLayout).toHaveBeenCalledTimes(1);
    expect(handleLayout).toHaveBeenCalledWith("LR");
  });
});
