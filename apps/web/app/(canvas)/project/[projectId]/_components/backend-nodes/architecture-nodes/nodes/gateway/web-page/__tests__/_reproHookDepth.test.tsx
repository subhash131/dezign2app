import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";
import React from "react";
import { render, act } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import { ArchitectureView } from "../../../../../../ArchitectureView";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import type { BackendNode, BackendEdge } from "@/types/canvas";

vi.mock("sonner", () => ({
  toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/project/proj-1",
}));

vi.mock("../../../../../../ArchitectureView/TopToolbarPanel", () => ({
  TopToolbarPanel: () => null,
}));

vi.mock("../../../../../../ArchitectureView/TestCaseDialogs", () => ({
  TestCaseDialogs: () => null,
}));

beforeAll(() => {
  const storageMap = new Map<string, string>();
  const storageMock = {
    getItem: (k: string) => storageMap.get(k) ?? null,
    setItem: (k: string, v: string) => storageMap.set(k, String(v)),
    removeItem: (k: string) => storageMap.delete(k),
    clear: () => storageMap.clear(),
    key: (i: number) => Array.from(storageMap.keys())[i] ?? null,
    get length() {
      return storageMap.size;
    },
  };
  Object.defineProperty(window, "localStorage", { value: storageMock, configurable: true });
  Object.defineProperty(globalThis, "localStorage", { value: storageMock, configurable: true });

  if (typeof window.DOMMatrixReadOnly === "undefined") {
    Object.defineProperty(window, "DOMMatrixReadOnly", {
      value: class DOMMatrixReadOnly {
        m41 = 0; m42 = 0; a = 1; b = 0; c = 0; d = 1; e = 0; f = 0;
      },
      configurable: true,
    });
  }
  if (typeof window.matchMedia === "undefined") {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
  }
  if (typeof global.ResizeObserver === "undefined") {
    global.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

describe("ArchitectureView Maximum update depth repro with WebPageNode + HookNode", () => {
  beforeEach(() => {
    const nodes: BackendNode[] = [
      {
        id: "webapp-1",
        type: "webApp",
        position: { x: 0, y: 0 },
        fractionalIndex: "a0",
        data: {
          label: "WebApp",
          zones: [{ id: "zone-public", handleId: "public-in", name: "Public", accessType: "public" }],
        },
      },
      {
        id: "hook-1",
        type: "hook",
        position: { x: 200, y: 200 },
        fractionalIndex: "a1",
        data: {
          label: "App Hooks",
          scope: "app",
          targetWebAppId: "webapp-1",
          reactHooks: [
            { id: "h-1", name: "useCount", hookType: "custom" },
            { id: "h-2", name: "legacyState", hookType: "useState" },
          ],
        },
      },
      {
        id: "page-1",
        type: "webPage",
        position: { x: 600, y: 0 },
        fractionalIndex: "a2",
        data: {
          label: "/home",
          path: "/home",
          parentId: "webapp-1",
          zoneId: "zone-public",
          sections: [
            {
              id: "sec-1",
              name: "Main",
              renderMode: "client",
              actions: [],
              localHooks: [{ id: "lh-1", name: "state1", hookType: "useState", valueType: "string", initialValue: '""' }],
              hookRefs: [{ hookNodeId: "hook-1", hookId: "h-1", hookName: "useCount", hookScope: "app" }],
              stateObjects: [
                {
                  id: "st-1",
                  name: "legacyState",
                  type: "string",
                  sourceType: "hook",
                  hookNodeId: "hook-1",
                  hookId: "h-2",
                  hookName: "App Hooks",
                },
              ],
            },
          ],
        },
      },
    ];
    const edges: BackendEdge[] = [
      {
        id: "e-app-page",
        source: "webapp-1",
        target: "page-1",
        sourceHandle: "public-in",
        targetHandle: "page-in",
        type: "connection",
        fractionalIndex: "a0",
      },
      {
        id: "e-hook-ref",
        source: "hook-1",
        target: "page-1",
        sourceHandle: "hook-out-h-1",
        targetHandle: "section-hook-in:sec-1:h-1",
        type: "hook-reference",
        fractionalIndex: "a1",
        data: { hookId: "h-1", hookName: "useCount", hookScope: "app", sectionId: "sec-1" },
      },
    ];
    useBackendCanvasStore.setState({
      nodes,
      edges,
      endpoints: [],
      events: [],
      activeConfigItem: { type: "pageSection", id: "sec-1", nodeId: "page-1", initialTab: "state" },
      highlightedNodeId: null,
    });
  });

  it("renders ArchitectureView with WebPageNode + HookNode + localHooks + hookRefs + hook stateObjects", async () => {
    const errors: string[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...args) => {
      errors.push(args.map(String).join(" "));
    });

    try {
      render(
        <React.StrictMode>
          <div style={{ width: 1200, height: 800 }}>
            <ReactFlowProvider>
              <ArchitectureView projectId="proj-1" projectName="Demo" />
            </ReactFlowProvider>
          </div>
        </React.StrictMode>,
      );
      await act(async () => {
        await new Promise((r) => setTimeout(r, 250));
      });
    } catch (e) {
      errors.push(String(e));
    } finally {
      spy.mockRestore();
    }

    const depthErrors = errors.filter((e) => e.includes("Maximum update depth"));
    if (depthErrors.length > 0) {
      console.log("DEPTH ERRORS:", depthErrors);
    }
    expect(depthErrors).toEqual([]);
  });
});
