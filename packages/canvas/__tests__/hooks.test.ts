import { describe, it, expect } from "vitest";
import {
  REACT_HOOK_CATALOG,
  getHookCatalogEntry,
  getHookInHandle,
  getHookOutHandle,
  getSectionHookInHandle,
  parseHookHandleId,
  parseSectionHookInHandle,
  classifyHandle,
  buildHookData,
  buildHookItem,
  hookNodeDataSchema,
  pageSectionSchema,
  resolveEffectiveShareMode,
  isClientOnlyHook,
  isAmbiguousSharedHook,
  resolveConnectionSideEffects,
  findAndRemoveOrphanedGraphEdges,
} from "../index";

describe("Scoped React Hooks", () => {
  it("provides all 18 React 19 hooks, the use API, and custom hook", () => {
    const types = new Set(REACT_HOOK_CATALOG.map((e) => e.type));
    expect(types.has("useState")).toBe(true);
    expect(types.has("useReducer")).toBe(true);
    expect(types.has("useContext")).toBe(true);
    expect(types.has("useRef")).toBe(true);
    expect(types.has("useImperativeHandle")).toBe(true);
    expect(types.has("useEffect")).toBe(true);
    expect(types.has("useLayoutEffect")).toBe(true);
    expect(types.has("useInsertionEffect")).toBe(true);
    expect(types.has("useMemo")).toBe(true);
    expect(types.has("useCallback")).toBe(true);
    expect(types.has("useTransition")).toBe(true);
    expect(types.has("useDeferredValue")).toBe(true);
    expect(types.has("useId")).toBe(true);
    expect(types.has("useSyncExternalStore")).toBe(true);
    expect(types.has("useDebugValue")).toBe(true);
    expect(types.has("useActionState")).toBe(true);
    expect(types.has("useOptimistic")).toBe(true);
    expect(types.has("useFormStatus")).toBe(true);
    expect(types.has("use")).toBe(true);
    expect(types.has("custom")).toBe(true);
    expect(getHookCatalogEntry("useFormStatus").category).toBe("react-dom");
    expect(getHookCatalogEntry("use").category).toBe("api");
    expect(getHookCatalogEntry("useContext").category).toBe("context");
    expect(getHookCatalogEntry("unknown").type).toBe("custom");
  });

  it("builds and parses per-row hook handles", () => {
    expect(parseHookHandleId(getHookOutHandle("h-123"))).toEqual({
      direction: "out",
      hookId: "h-123",
    });
    expect(parseHookHandleId(getHookInHandle("h-456"))).toEqual({
      direction: "in",
      hookId: "h-456",
    });
    expect(parseHookHandleId("hook-out-")).toBeNull();
    expect(parseHookHandleId("page-in")).toBeNull();
  });

  it("builds multi-hook node data with default labels by scope", () => {
    const appData = buildHookData({
      scope: "app",
      hooks: [buildHookItem({ id: "h1", name: "useTheme", hookType: "useContext" })],
    });
    expect(appData.label).toBe("App Hooks");
    expect(appData.scope).toBe("app");
    expect(appData.zoneId).toBeUndefined();
    expect(appData.reactHooks).toHaveLength(1);

    const zoneData = buildHookData({
      scope: "zone",
      zoneId: "zone-private",
      hooks: [],
    });
    expect(zoneData.label).toBe("Zone Hooks");
    expect(zoneData.zoneId).toBe("zone-private");
  });

  it("enforces zone scope and attaches metadata on hook -> webPage edges", () => {
    const zoneHooksNode = {
      id: "hooks-private",
      type: "hook",
      data: {
        label: "Private Hooks",
        scope: "zone",
        zoneId: "zone-private",
        reactHooks: [{ id: "h-auth", name: "useAuth", hookType: "useContext" }],
      },
    };
    const appHooksNode = {
      id: "hooks-app",
      type: "hook",
      data: {
        label: "App Hooks",
        scope: "app",
        reactHooks: [{ id: "h-theme", name: "useTheme", hookType: "useContext" }],
      },
    };
    const privatePage = {
      id: "page-dash",
      type: "webPage",
      data: { label: "Dashboard", zoneId: "zone-private" },
    };
    const publicPage = {
      id: "page-home",
      type: "webPage",
      data: { label: "Home", zoneId: "zone-public" },
    };

    // Same zone allowed & tagged hook-reference
    const okRes = resolveConnectionSideEffects({
      sourceNode: zoneHooksNode,
      targetNode: privatePage,
      sourceHandle: getHookOutHandle("h-auth"),
      targetHandle: "page-in",
      nodes: [zoneHooksNode, privatePage],
      edges: [],
      endpoints: [],
      events: [],
    });
    expect(okRes.valid).toBe(true);
    expect(okRes.edgeType).toBe("hook-reference");
    expect(okRes.sourceHandle).toBe("hook-out-h-auth");
    expect(okRes.edgeData).toMatchObject({
      hookId: "h-auth",
      hookName: "useAuth",
      hookType: "useContext",
      hookScope: "zone",
    });

    // Cross-zone rejected
    const badRes = resolveConnectionSideEffects({
      sourceNode: zoneHooksNode,
      targetNode: publicPage,
      sourceHandle: getHookOutHandle("h-auth"),
      targetHandle: "page-in",
      nodes: [zoneHooksNode, publicPage],
      edges: [],
      endpoints: [],
      events: [],
    });
    expect(badRes.valid).toBe(false);

    // App-scoped hook allowed into any zone
    const appRes = resolveConnectionSideEffects({
      sourceNode: appHooksNode,
      targetNode: publicPage,
      sourceHandle: getHookOutHandle("h-theme"),
      targetHandle: "page-in",
      nodes: [appHooksNode, publicPage],
      edges: [],
      endpoints: [],
      events: [],
    });
    expect(appRes.valid).toBe(true);
    expect(appRes.edgeType).toBe("hook-reference");
  });

  it("removes orphaned per-row hook edges when a hook item is deleted", () => {
    const nodes = [
      { id: "hooks-1", type: "hook", data: { reactHooks: [{ id: "keep" }] } },
      { id: "page-1", type: "webPage", data: {} },
    ];
    const edges = [
      {
        id: "edge-keep",
        source: "hooks-1",
        target: "page-1",
        sourceHandle: getHookOutHandle("keep"),
        targetHandle: "page-in",
      },
      {
        id: "edge-stale",
        source: "hooks-1",
        target: "page-1",
        sourceHandle: getHookOutHandle("deleted"),
        targetHandle: "page-in",
      },
    ];
    const healed = findAndRemoveOrphanedGraphEdges({ nodes, edges });
    expect(healed.changed).toBe(true);
    expect(healed.orphanedEdgeIds).toEqual(["edge-stale"]);
    expect(healed.edges.map((e) => e.id)).toEqual(["edge-keep"]);
  });

  it("resolves effective shareMode, client boundaries, and rejects legacy page scope on HookNode", () => {
    expect(resolveEffectiveShareMode({ hookType: "useState" }, "section")).toBe("inline");
    expect(resolveEffectiveShareMode({ hookType: "useMemo" }, "page")).toBe("inline");
    expect(resolveEffectiveShareMode({ hookType: "useContext" }, "zone")).toBe("provider");
    expect(resolveEffectiveShareMode({ hookType: "useState" }, "app")).toBe("provider");
    expect(resolveEffectiveShareMode({ hookType: "custom" }, "app")).toBe("custom-hook");
    expect(
      resolveEffectiveShareMode({ hookType: "useState", shareMode: "custom-hook" }, "zone"),
    ).toBe("custom-hook");

    expect(isClientOnlyHook("useState")).toBe(true);
    expect(isClientOnlyHook("useMemo")).toBe(true);
    expect(isClientOnlyHook("use")).toBe(false);
    expect(isAmbiguousSharedHook("useState")).toBe(true);
    expect(isAmbiguousSharedHook("custom")).toBe(false);

    // HookNode schema strictly allows only app | zone
    expect(hookNodeDataSchema.safeParse({ scope: "app" }).success).toBe(true);
    expect(hookNodeDataSchema.safeParse({ scope: "zone" }).success).toBe(true);
    expect(hookNodeDataSchema.safeParse({ scope: "page" }).success).toBe(false);

    // PageSection accepts section-scoped localHooks
    const parsedSection = pageSectionSchema.safeParse({
      id: "sec-1",
      name: "FilterBar",
      actions: [],
      localHooks: [{ id: "h1", name: "filtered", hookType: "useMemo" }],
    });
    expect(parsedSection.success).toBe(true);
  });

  it("strictly parses and classifies section-hook-in handles with hyphenated IDs", () => {
    const handle = getSectionHookInHandle(
      "sec-nav-1797436276031",
      "hook-c65a384c-3e1c-40cd-b5e8-0fa74f366ad2",
    );
    expect(handle).toBe(
      "section-hook-in:sec-nav-1797436276031:hook-c65a384c-3e1c-40cd-b5e8-0fa74f366ad2",
    );
    expect(parseSectionHookInHandle(handle)).toEqual({
      sectionId: "sec-nav-1797436276031",
      hookId: "hook-c65a384c-3e1c-40cd-b5e8-0fa74f366ad2",
    });

    // Rejects malformed / ambiguous handles
    expect(parseSectionHookInHandle("section-hook-in:")).toBeNull();
    expect(parseSectionHookInHandle("section-hook-in:only-one-part")).toBeNull();
    expect(parseSectionHookInHandle("section-hook-in:a:b:c")).toBeNull();
    expect(parseSectionHookInHandle("section-hook-in::hook-1")).toBeNull();
    expect(parseSectionHookInHandle("section-hook-in-sec-1-hook-1")).toBeNull();

    // Classifies strictly only as a target on webPage
    expect(classifyHandle("webPage", handle, "target")).toBe("section-hook-in");
    expect(classifyHandle("webPage", handle, "source")).not.toBe("section-hook-in");
    expect(classifyHandle("hook", handle, "target")).not.toBe("section-hook-in");
    expect(classifyHandle("service", handle, "target")).not.toBe("section-hook-in");
    expect(classifyHandle("webPage", "section-hook-in:bad", "target")).toBe("unknown");
  });
});
