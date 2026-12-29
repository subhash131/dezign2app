import { getFunctionName } from "convex/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getHookOutHandle,
  getSectionHookInHandle,
  isBackendEdgeType,
  isBackendNode,
  type BackendEdgeType,
  type BackendNodeType,
  type RawNodeRecord,
} from "@workspace/canvas";
import type { CanvasNodeDataRecord, FetchedCanvasEdge, FetchedCanvasNode } from "../utils";

type MockStoredNode = Omit<FetchedCanvasNode, "type" | "data"> & {
  type: BackendNodeType;
  data: CanvasNodeDataRecord;
};
type MockStoredEdge = Omit<FetchedCanvasEdge, "type"> & {
  type: BackendEdgeType;
};

function asBackendNodeType(raw: unknown): BackendNodeType {
  if (typeof raw === "string" && isBackendNode(raw)) {
    return raw;
  }
  return "webPage";
}

function asBackendEdgeType(raw: unknown): BackendEdgeType {
  if (typeof raw === "string" && isBackendEdgeType(raw)) {
    return raw;
  }
  return "connection";
}

function toCanvasNodeDataRecord(raw: unknown, fallbackLabel: string): CanvasNodeDataRecord {
  const data: CanvasNodeDataRecord = { label: fallbackLabel };
  if (raw && typeof raw === "object") {
    Object.assign(data, raw);
  }
  if (typeof data.label !== "string" || !data.label) {
    data.label = fallbackLabel;
  }
  return data;
}

function toPosition(raw: unknown): { x: number; y: number } {
  if (raw && typeof raw === "object") {
    const pos = raw as { x?: unknown; y?: unknown };
    if (typeof pos.x === "number" && typeof pos.y === "number") {
      return { x: pos.x, y: pos.y };
    }
  }
  return { x: 0, y: 0 };
}

function toRawNodes(nodes: Iterable<MockStoredNode>): RawNodeRecord[] {
  const out: RawNodeRecord[] = [];
  for (const n of nodes) {
    const rawData: RawNodeRecord["data"] = { label: typeof n.data.label === "string" ? n.data.label : n.nodeId };
    if (Array.isArray(n.data.sections)) {
      rawData.sections = n.data.sections;
    }
    if (Array.isArray(n.data.reactHooks)) {
      rawData.reactHooks = n.data.reactHooks;
    }
    if (Array.isArray(n.data.localHooks)) {
      rawData.localHooks = n.data.localHooks;
    }
    if (Array.isArray(n.data.zones)) {
      rawData.zones = n.data.zones;
    }
    out.push({
      nodeId: n.nodeId,
      type: n.type,
      data: rawData,
    });
  }
  return out;
}

const mockStore = {
  nodes: new Map<string, MockStoredNode>(),
  edges: new Map<string, MockStoredEdge>(),
  endpoints: new Map<string, Record<string, unknown>>(),
  events: new Map<string, Record<string, unknown>>(),
  identityProviders: new Map<string, Record<string, unknown>>(),
};

vi.mock("convex/browser", () => {
  class MockConvexHttpClient {
    setAuth(_token: string) {}
    async query(ref: unknown) {
      const name = getFunctionName(ref as Parameters<typeof getFunctionName>[0]);
      if (name === "canvas:getBackendElements") {
        return {
          nodes: Array.from(mockStore.nodes.values()),
          edges: Array.from(mockStore.edges.values()),
          endpoints: Array.from(mockStore.endpoints.values()),
          events: Array.from(mockStore.events.values()),
          identityProviders: Array.from(mockStore.identityProviders.values()),
          testCases: [],
        };
      }
      throw new Error(`Unexpected query in mock: ${name}`);
    }
    async mutation(ref: unknown, args: Record<string, unknown>) {
      const name = getFunctionName(ref as Parameters<typeof getFunctionName>[0]);
      switch (name) {
        case "canvas:upsertBackendNode": {
          const nodeId = String(args.nodeId);
          mockStore.nodes.set(nodeId, {
            nodeId,
            type: asBackendNodeType(args.type),
            position: toPosition(args.position),
            data: toCanvasNodeDataRecord(args.data, nodeId),
          });
          return null;
        }
        case "canvas:patchNodeData": {
          const existing = mockStore.nodes.get(String(args.nodeId));
          if (existing) {
            const nextData: CanvasNodeDataRecord = { ...existing.data };
            if (args.patch && typeof args.patch === "object") {
              Object.assign(nextData, args.patch);
            }
            existing.data = nextData;
          }
          return null;
        }
        case "canvas:removeBackendNode": {
          mockStore.nodes.delete(String(args.nodeId));
          return null;
        }
        case "canvas:upsertBackendEdge": {
          const edgeId = String(args.edgeId);
          mockStore.edges.set(edgeId, {
            edgeId,
            source: String(args.source),
            target: String(args.target),
            type: asBackendEdgeType(args.type),
            sourceHandle: typeof args.sourceHandle === "string" ? args.sourceHandle : undefined,
            targetHandle: typeof args.targetHandle === "string" ? args.targetHandle : undefined,
            data: args.data && typeof args.data === "object" ? { ...(args.data as Record<string, unknown>) } : undefined,
          });
          return null;
        }
        case "canvas:removeBackendEdge": {
          mockStore.edges.delete(String(args.edgeId));
          return null;
        }
        default:
          throw new Error(`Unexpected mutation in mock: ${name}`);
      }
    }
  }
  return { ConvexHttpClient: MockConvexHttpClient };
});

import {
  connectHookEdgeTool,
  getActionBodyGenerator,
  getEdgeToolMetadata,
  upsertCustomHookTool,
  upsertWebPageSectionTool,
  upsertWebPageTool,
} from "../tools";
import { sliceFrontendContext } from "../tools/action-generators/canvasSlice";
import { auditCanvasInvariants } from "../agent/nodes/audit";
import { formatCanvasState } from "../utils";
import { buildGraph } from "../../graph/engine/builder";
import { resolveHandleLabel } from "../../graph/engine/formatters";

const RUN_CONFIG = {
  configurable: {
    state: {
      projectId: "proj_hook_test",
      convexUrl: "https://mock.convex.cloud",
      token: "tok_test",
    },
  },
};

function parseResult(raw: unknown): Record<string, unknown> {
  return JSON.parse(String(raw)) as Record<string, unknown>;
}

describe("HookNode and WebPageNode hooks section support", () => {
  beforeEach(() => {
    mockStore.nodes.clear();
    mockStore.edges.clear();
    mockStore.endpoints.clear();
    mockStore.events.clear();
    mockStore.identityProviders.clear();

    mockStore.nodes.set("webapp-1", {
      nodeId: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      data: {
        label: "Web App",
        appSlug: "web-app",
        zones: [
          { id: "public", name: "Public", handleId: "public-in", accessType: "public" },
          { id: "private", name: "Private", handleId: "private-in", accessType: "protected" },
        ],
        customDependencies: [
          Object.assign({ name: "zod", version: "^3.25.0" }, { id: "dep-1" }),
        ],
      },
    });

    mockStore.nodes.set("page-pub", {
      nodeId: "page-pub",
      type: "webPage",
      position: { x: 400, y: 0 },
      data: {
        label: "/",
        route: "/",
        zoneId: "public",
        parentId: "webapp-1",
        sections: [
          {
            id: "sec-main",
            name: "Main",
            renderMode: "client",
            actions: [],
            stateObjects: [],
            componentBindings: [],
          },
        ],
      },
    });

    mockStore.nodes.set("page-priv", {
      nodeId: "page-priv",
      type: "webPage",
      position: { x: 400, y: 300 },
      data: {
        label: "/dashboard",
        route: "/dashboard",
        zoneId: "private",
        accessType: "private",
        parentId: "webapp-1",
        sections: [
          {
            id: "sec-dash",
            name: "Dashboard",
            renderMode: "client",
            actions: [],
            stateObjects: [],
            componentBindings: [],
          },
        ],
      },
    });

    mockStore.edges.set("edge-zone-pub", {
      edgeId: "edge-zone-pub",
      source: "webapp-1",
      target: "page-pub",
      sourceHandle: "public-in",
      targetHandle: "page-in",
      type: "connection",
    });
    mockStore.edges.set("edge-zone-priv", {
      edgeId: "edge-zone-priv",
      source: "webapp-1",
      target: "page-priv",
      sourceHandle: "private-in",
      targetHandle: "page-in",
      type: "connection",
    });
  });

  it("enforces HookNode scope rules and supports extended HookItem fields", async () => {
    const invalid = parseResult(
      await upsertCustomHookTool.invoke(
        {
          hookName: "count",
          hookType: "useState",
          scope: "app",
          targetWebAppId: "webapp-1",
        },
        RUN_CONFIG,
      ),
    );
    expect(invalid.ok).toBe(false);
    expect(invalid.error).toBe("invalid_hook_scope");

    const ctxRes = parseResult(
      await upsertCustomHookTool.invoke(
        {
          hookName: "useTheme",
          hookType: "useContext",
          scope: "app",
          targetWebAppId: "webapp-1",
          valueType: "ThemeState",
          providerName: "ThemeProvider",
          logicMode: "steps",
        },
        RUN_CONFIG,
      ),
    );
    expect(ctxRes.ok).toBe(true);
    expect(ctxRes.shareMode).toBe("provider");
    expect(ctxRes.outHandle).toBe(getHookOutHandle(String(ctxRes.hookId)));
  });

  it("wires section.hookRefs, manages section localHooks, and enriches hook_call action steps", async () => {
    const hookRes = parseResult(
      await upsertCustomHookTool.invoke(
        {
          hookName: "useDashboardMetrics",
          hookType: "custom",
          scope: "zone",
          zoneId: "private",
          targetWebAppId: "webapp-1",
          attachToSections: [{ webPageNodeId: "page-priv", sectionId: "sec-dash" }],
        },
        RUN_CONFIG,
      ),
    );
    expect(hookRes.ok).toBe(true);
    const hookNodeId = String(hookRes.nodeId);
    const hookId = String(hookRes.hookId);

    // Cross-zone attachment via upsert_web_page_section is rejected
    const crossZoneRes = parseResult(
      await upsertWebPageSectionTool.invoke(
        {
          webPageNodeId: "page-pub",
          sectionId: "sec-main",
          name: "Main",
          hookRefs: [{ hookNodeId, hookId }],
        },
        RUN_CONFIG,
      ),
    );
    expect(crossZoneRes.ok).toBe(false);
    expect(crossZoneRes.error).toBe("hook_scope_mismatch");

    // Same-zone section localHooks + hookRefs + hook_call action steps
    const secRes = parseResult(
      await upsertWebPageSectionTool.invoke(
        {
          webPageNodeId: "page-priv",
          sectionId: "sec-dash",
          name: "Dashboard",
          hookRefs: [{ hookName: "useDashboardMetrics" }],
          localHooks: [
            {
              name: "filterText",
              hookType: "useState",
              valueType: "string",
              initialValue: '""',
            },
          ],
          actions: [
            {
              name: "applyFilter",
              event: "click",
              actionSteps: [
                {
                  type: "hook_call",
                  hookName: "filterText",
                  hookValueSource: { kind: "literal", value: "active" },
                },
                {
                  type: "hook_call",
                  hookName: "useDashboardMetrics",
                  hookBindings: [{ argName: "range", source: { kind: "literal", value: "7d" } }],
                  outputVariable: "metrics",
                },
              ],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );

    expect(secRes.ok).toBe(true);
    const localHooks = secRes.localHooks as Array<{ id: string; name: string; hookType: string }>;
    expect(localHooks).toHaveLength(1);
    expect(localHooks[0]?.name).toBe("filterText");

    const hookRefs = secRes.hookRefs as Array<{ hookId: string; hookName: string; inHandle: string }>;
    expect(hookRefs).toHaveLength(1);
    expect(hookRefs[0]?.inHandle).toBe(getSectionHookInHandle("sec-dash", hookId));

    const privPageData = mockStore.nodes.get("page-priv")?.data as {
      sections: Array<{
        actions: Array<{
          actionSteps: Array<Record<string, unknown>>;
        }>;
      }>;
    };
    const steps = privPageData.sections[0]!.actions[0]!.actionSteps;
    expect(steps[0]).toMatchObject({
      type: "hook_call",
      hookNodeId: "local:section:sec-dash",
      hookId: localHooks[0]!.id,
      hookCallMode: "setter",
      hookSetterName: "setFilterText",
    });
    expect(steps[1]).toMatchObject({
      type: "hook_call",
      hookNodeId,
      hookId,
      hookScope: "zone",
      hookCallMode: "call",
    });

    // Edge exists with section-hook-in handle
    const hookEdge = Array.from(mockStore.edges.values()).find(
      (e) =>
        e.source === hookNodeId &&
        e.target === "page-priv" &&
        e.targetHandle === getSectionHookInHandle("sec-dash", hookId),
    );
    expect(hookEdge).toBeDefined();
    expect(hookEdge?.type).toBe("hook-reference");

    // Formatting & slicing reflect HookNode + section hookRefs + localHooks
    const formatted = formatCanvasState({
      nodes: Array.from(mockStore.nodes.values()),
      edges: Array.from(mockStore.edges.values()),
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    });
    expect(formatted).toContain("hookRefs: useDashboardMetrics");
    expect(formatted).toContain("localHooks: filterText:useState");
    expect(formatted).toContain("hook_call setFilterText(setter)");

    const sliced = sliceFrontendContext(
      Array.from(mockStore.nodes.values()).map((n) => ({
        id: n.nodeId,
        type: n.type,
        data: n.data,
      })),
      [],
    );
    expect(sliced).toContain("HookNodes:");
    expect(sliced).toContain("useDashboardMetrics");
    expect(sliced).toContain("filterText:useState");

    // Graph formatter resolves section-hook-in handle label cleanly
    const graph = buildGraph({
      nodes: toRawNodes(mockStore.nodes.values()),
      edges: Array.from(mockStore.edges.values()),
      endpoints: [],
      events: [],
      testCases: [],
    });
    expect(
      resolveHandleLabel(
        graph.nodes.get("page-priv"),
        getSectionHookInHandle("sec-dash", hookId),
      ),
    ).toBe("section(Dashboard): hook useDashboardMetrics");
  });

  it("supports connect_hook_edge, page-level localHooks, hook removal cleanup, and audit checks", async () => {
    expect(getEdgeToolMetadata("connect_hook_edge")?.kind).toBe("hook_reference");
    expect(getActionBodyGenerator("connect_hook_edge")).toBeDefined();

    // Add page-level localHooks via upsert_web_page
    const pageUpdate = parseResult(
      await upsertWebPageTool.invoke(
        {
          nodeId: "page-pub",
          webAppNodeId: "webapp-1",
          zoneId: "public",
          label: "/",
          route: "/",
          localHooks: [
            { name: "mounted", hookType: "useState", valueType: "boolean", initialValue: "false" },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(pageUpdate.ok).toBe(true);
    expect((mockStore.nodes.get("page-pub")?.data as { localHooks?: unknown[] }).localHooks).toHaveLength(1);

    // Create app-scoped hook and wire via connect_hook_edge to section
    const appHook = parseResult(
      await upsertCustomHookTool.invoke(
        {
          hookName: "useAnalytics",
          hookType: "custom",
          scope: "app",
          targetWebAppId: "webapp-1",
        },
        RUN_CONFIG,
      ),
    );
    const hookNodeId = String(appHook.nodeId);
    const hookId = String(appHook.hookId);

    const wireRes = parseResult(
      await connectHookEdgeTool.invoke(
        {
          sourceNodeId: hookNodeId,
          targetNodeId: "page-pub",
          hookName: "useAnalytics",
          sectionId: "sec-main",
        },
        RUN_CONFIG,
      ),
    );
    expect(wireRes.ok).toBe(true);
    expect(wireRes.edgeType).toBe("hook-reference");
    expect(wireRes.targetHandle).toBe(getSectionHookInHandle("sec-main", hookId));

    const pubSections = (mockStore.nodes.get("page-pub")?.data as {
      sections: Array<{ hookRefs?: Array<{ hookId: string }> }>;
    }).sections;
    expect(pubSections[0]?.hookRefs?.some((r) => r.hookId === hookId)).toBe(true);

    // Audit passes cleanly for valid setup
    const cleanWarnings = auditCanvasInvariants({
      rawNodes: Array.from(mockStore.nodes.values()),
      rawEdges: Array.from(mockStore.edges.values()),
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    });
    expect(
      cleanWarnings.filter((w) => w.includes("HookNode") || w.includes("hookRefs")),
    ).toEqual([]);

    // Removing the hook from HookNode cleans up edges and section.hookRefs
    const removeRes = parseResult(
      await upsertCustomHookTool.invoke(
        {
          nodeId: hookNodeId,
          scope: "app",
          removeHookNames: ["useAnalytics"],
        },
        RUN_CONFIG,
      ),
    );
    expect(removeRes.ok).toBe(true);
    expect(removeRes.removedHookIds).toEqual([hookId]);
    expect(
      Array.from(mockStore.edges.values()).filter((e) => e.source === hookNodeId),
    ).toHaveLength(0);
    const afterRemoveSections = (mockStore.nodes.get("page-pub")?.data as {
      sections: Array<{ hookRefs?: Array<{ hookId: string }> }>;
    }).sections;
    expect(afterRemoveSections[0]?.hookRefs ?? []).toHaveLength(0);
  });

  it("supports define_hook steps inside custom HookNode items and rejects invalid define_hook usage", async () => {
    // Reject define_hook on non-custom HookNode item (e.g. useContext)
    const invalidParent = parseResult(
      await upsertCustomHookTool.invoke(
        {
          hookName: "useBadCtx",
          hookType: "useContext",
          scope: "app",
          targetWebAppId: "webapp-1",
          actionSteps: [
            {
              type: "define_hook",
              defineHookType: "useState",
              defineHookVarName: "flag",
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(invalidParent.ok).toBe(false);
    expect(invalidParent.error).toBe("invalid_hook_scope");

    // Reject defineHookType="custom" or "useDebugValue"
    const invalidKind = parseResult(
      await upsertCustomHookTool.invoke(
        {
          hookName: "useBadKind",
          hookType: "custom",
          scope: "app",
          targetWebAppId: "webapp-1",
          actionSteps: [
            {
              type: "define_hook",
              defineHookType: "custom",
              defineHookVarName: "nested",
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(invalidKind.ok).toBe(false);
    expect(invalidKind.error).toBe("invalid_hook_scope");

    // Valid custom hook with define_hook steps
    const validRes = parseResult(
      await upsertCustomHookTool.invoke(
        {
          hookName: "useDebouncedSearch",
          hookType: "custom",
          scope: "app",
          targetWebAppId: "webapp-1",
          inputParams: [{ name: "query", type: "string", required: true }],
          returnSchema: [{ name: "debouncedQuery", type: "string" }],
          actionSteps: [
            {
              type: "define_hook",
              defineHookType: "useState",
              defineHookVarName: "debouncedQuery",
              defineHookValueType: "string",
              defineHookInitialValue: "query",
            },
            {
              type: "define_hook",
              defineHookType: "useEffect",
              defineHookVarName: "debounceEffect",
              defineHookDeps: ["query"],
              defineHookCode: "const t = setTimeout(() => setDebouncedQuery(query), 250);\nreturn () => clearTimeout(t);",
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(validRes.ok).toBe(true);

    const hookNodeData = mockStore.nodes.get(String(validRes.nodeId))?.data as {
      reactHooks: Array<{
        logicMode?: string;
        actionSteps?: Array<Record<string, unknown>>;
      }>;
    };
    const savedHook = hookNodeData.reactHooks[0]!;
    expect(savedHook.logicMode).toBe("steps");
    expect(savedHook.actionSteps?.[0]).toMatchObject({
      type: "define_hook",
      defineHookType: "useState",
      defineHookVarName: "debouncedQuery",
      defineHookSetterName: "setDebouncedQuery",
    });

    const formatted = formatCanvasState({
      nodes: Array.from(mockStore.nodes.values()),
      edges: Array.from(mockStore.edges.values()),
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    });
    expect(formatted).toContain("define_hook useState(debouncedQuery)");
    expect(formatted).toContain("define_hook useEffect(debounceEffect)");

    const warnings = auditCanvasInvariants({
      rawNodes: Array.from(mockStore.nodes.values()),
      rawEdges: Array.from(mockStore.edges.values()),
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    });
    expect(warnings.filter((w) => w.includes("HookNode"))).toEqual([]);
  });

  it("rejects trivial single-field state wrappers on HookNode and falls back to localHooks on stale hookNodeId", async () => {
    for (const badName of ["useEmail", "usePassword", "useError", "useIsLoading"]) {
      const res = parseResult(
        await upsertCustomHookTool.invoke(
          {
            hookName: badName,
            hookType: "custom",
            scope: "app",
            targetWebAppId: "webapp-1",
          },
          RUN_CONFIG,
        ),
      );
      expect(res.ok).toBe(false);
      expect(res.error).toBe("prefer_local_hook");
    }

    // Even if a stale/wrong hookNodeId is passed, hook_call resolves to section localHooks when present
    const secRes = parseResult(
      await upsertWebPageSectionTool.invoke(
        {
          webPageNodeId: "page-pub",
          sectionId: "sec-main",
          name: "LoginSection",
          localHooks: [
            {
              name: "password",
              hookType: "useState",
              valueType: "string",
              initialValue: '""',
            },
          ],
          actions: [
            {
              name: "setPassword",
              event: "change",
              eventHandlerConfig: {
                defaultTargetRef: "currentTarget",
                ignoreComposing: true,
              },
              timingConfig: {
                mode: "debounce",
                delayMs: 300,
              },
              actionSteps: [
                {
                  type: "hook_call",
                  hookNodeId: "hook-deleted-123",
                  hookName: "password",
                  hookValueSource: { kind: "user_input" },
                },
              ],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(secRes.ok).toBe(true);
    const pubData = mockStore.nodes.get("page-pub")?.data as {
      sections: Array<{
        actions: Array<{
          eventHandlerConfig?: Record<string, unknown>;
          timingConfig?: Record<string, unknown>;
          actionSteps: Array<Record<string, unknown>>;
        }>;
      }>;
    };
    const action = pubData.sections[0]!.actions[0]!;
    expect(action.eventHandlerConfig).toEqual({
      defaultTargetRef: "currentTarget",
      ignoreComposing: true,
    });
    expect(action.timingConfig).toEqual({
      mode: "debounce",
      delayMs: 300,
    });
    const step = action.actionSteps[0]!;
    expect(step).toMatchObject({
      type: "hook_call",
      hookNodeId: "local:section:sec-main",
      hookName: "password",
      hookCallMode: "setter",
      hookSetterName: "setPassword",
      hookValueSource: {
        kind: "event_target",
        targetRef: "currentTarget",
        propPath: "value",
      },
    });
    expect(step.hookScope).toBeUndefined();
  });
});
