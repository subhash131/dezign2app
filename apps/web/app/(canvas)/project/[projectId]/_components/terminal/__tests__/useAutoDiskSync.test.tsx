import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

const memoryStorage = vi.hoisted(() => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: mockStorage,
  });
  if (typeof window !== "undefined") {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: mockStorage,
    });
  }
  return store;
});

const mockWriteProject = vi.fn();
const mockConvexQuery = vi.fn();
let mockRevisionValue = 1;

vi.mock("convex/react", () => ({
  useConvex: () => ({ query: mockConvexQuery }),
  useQuery: () => ({ revision: mockRevisionValue }),
}));

vi.mock("@/lib/electron", () => ({
  isElectron: () => true,
  getElectronAPI: () => ({
    fs: {
      writeProject: mockWriteProject,
    },
  }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

import { useAutoDiskSync } from "../hooks/useAutoDiskSync";
import { useDiskSyncStore } from "@/lib/stores/diskSyncStore";
import { getFunctionName } from "convex/server";

describe("useAutoDiskSync", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockWriteProject.mockReset().mockResolvedValue({ success: true, writtenCount: 1 });
    mockConvexQuery.mockReset();
    mockRevisionValue = 1;
    memoryStorage.clear();
    useDiskSyncStore.setState({
      hardSyncPendingByProject: {},
      inFlightLocalMutationsByProject: {},
      lastLocalMutationAtByProject: {},
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("performs passive scoped auto-save with cleanStale: false", async () => {
    renderHook(() =>
      useAutoDiskSync({
        projectId: "proj-1",
        projectName: "Test App",
        outputDir: "/tmp/proj-1",
        files: [
          {
            filename: "packages/langgraph/agent/src/index.ts",
            language: "typescript",
            content: "export const x = 1;",
          },
        ],
      }),
    );

    await act(async () => {
      vi.advanceTimersByTime(650);
      await Promise.resolve();
    });

    expect(mockWriteProject).toHaveBeenCalledTimes(1);
    expect(mockWriteProject.mock.calls[0]?.[2]).toEqual({ cleanStale: false });
  });

  it("flags hardSyncPending when canvasRevision bumps outside local mutation window (MCP)", () => {
    const { result, rerender } = renderHook(() =>
      useAutoDiskSync({
        projectId: "proj-1",
        projectName: "Test App",
        outputDir: "/tmp/proj-1",
        files: [],
      }),
    );

    expect(result.current.hardSyncPending).toBe(false);

    mockRevisionValue = 2;
    rerender();

    expect(result.current.hardSyncPending).toBe(true);
    expect(result.current.hardSyncReason).toBe("mcp");
  });

  it("does not flag hardSyncPending when canvasRevision bumps during local mutation window", () => {
    const { result, rerender } = renderHook(() =>
      useAutoDiskSync({
        projectId: "proj-1",
        projectName: "Test App",
        outputDir: "/tmp/proj-1",
        files: [],
      }),
    );

    act(() => {
      useDiskSyncStore.getState().beginLocalMutation("proj-1");
      useDiskSyncStore.getState().endLocalMutation("proj-1");
    });

    mockRevisionValue = 2;
    rerender();

    expect(result.current.hardSyncPending).toBe(false);
  });

  it("runs full view='all' + LangGraph bundle compilation with cleanStale: true and preserves checkpointer on forceSyncNow", async () => {
    mockConvexQuery.mockImplementation(async (fn: unknown, args: { view?: string }) => {
      if (args?.view === "all") {
        return {
          nodes: [
            {
              nodeId: "lg-1",
              type: "langgraph",
              position: { x: 0, y: 0 },
              fractionalIndex: "a0",
              data: { label: "Agent One" },
            },
            {
              nodeId: "db-1",
              type: "database",
              position: { x: 0, y: 0 },
              fractionalIndex: "a1",
              data: { label: "Main DB", dbEngine: "postgres" },
            },
          ],
          edges: [],
          schemaNodes: [],
          endpoints: [],
          events: [],
          testCases: [],
          identityProviders: [],
        };
      }
      if (getFunctionName(fn as Parameters<typeof getFunctionName>[0]) === "langgraph:getLangGraphBundleByProject") {
        return {
          "lg-1": {
            nodeId: "lg-1",
            graph: {
              inputChannels: [],
              stateChannels: [
                { key: "messages", type: "messages", reducer: "add_messages", defaultValue: [] },
              ],
              memoryConfig: {
                enabled: true,
                checkpointer: "postgres",
                checkpointerNodeId: "db-1",
              },
            },
            tools: [],
            agents: [],
            resources: [],
            steps: [],
            edges: [],
          },
        };
      }
      return [];
    });

    act(() => {
      useDiskSyncStore.getState().markHardSyncPending("proj-1", "ai");
    });

    const { result } = renderHook(() =>
      useAutoDiskSync({
        projectId: "proj-1",
        projectName: "Test App",
        outputDir: "/tmp/proj-1",
        files: [],
      }),
    );

    expect(result.current.hardSyncPending).toBe(true);

    await act(async () => {
      await result.current.forceSyncNow();
    });

    expect(mockConvexQuery).toHaveBeenCalledTimes(4);
    expect(mockWriteProject).toHaveBeenCalledTimes(1);
    const writtenFiles = mockWriteProject.mock.calls[0]?.[1] as Array<{
      filename: string;
      content: string;
    }>;
    const graphFile = writtenFiles.find(
      (f) => f.filename === "packages/langgraph/Agent-One/src/graph.ts",
    );
    expect(graphFile).toBeDefined();
    expect(graphFile!.content).toContain("new PostgresSaver(pool)");
    expect(graphFile!.content).toContain(".compile({ checkpointer })");
    expect(writtenFiles.some((f) => f.filename.startsWith("packages/db/"))).toBe(true);
    expect(mockWriteProject.mock.calls[0]?.[2]).toEqual({ cleanStale: true });
    expect(result.current.hardSyncPending).toBe(false);
  });

  it("skips passive auto-save and cancels pending debounce when ready is false", async () => {
    const { rerender } = renderHook(
      ({ ready }: { ready: boolean }) =>
        useAutoDiskSync({
          projectId: "proj-1",
          projectName: "Test App",
          outputDir: "/tmp/proj-1",
          ready,
          files: [
            {
              filename: "packages/langgraph/agent/src/graph.ts",
              language: "typescript",
              content: "export const x = 1;",
            },
          ],
        }),
      { initialProps: { ready: true } },
    );

    await act(async () => {
      vi.advanceTimersByTime(300);
    });

    // Simulate navigating before debounce completes (ready switches to false)
    rerender({ ready: false });

    await act(async () => {
      vi.advanceTimersByTime(500);
      await Promise.resolve();
    });

    expect(mockWriteProject).not.toHaveBeenCalled();
  });
});
