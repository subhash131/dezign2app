import { describe, it, expect } from "vitest";
import { BackendNode, BackendEdge } from "@/types/canvas";
import { compileMonorepo } from "../compileMonorepo";

describe("Frontend Hooks Compilation", () => {
  it("compiles app-scoped hooks to packages/ui/ and zone-scoped hooks to their owning apps", () => {
    const adminApp: BackendNode = {
      id: "webapp-admin",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Admin Portal",
        appSlug: "admin-portal",
      },
    };

    const storeApp: BackendNode = {
      id: "webapp-store",
      type: "webApp",
      position: { x: 500, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "Storefront",
        appSlug: "storefront",
      },
    };

    const adminDashboard: BackendNode = {
      id: "page-admin-dash",
      type: "webPage",
      position: { x: 0, y: 200 },
      fractionalIndex: "a2",
      data: {
        label: "/dashboard",
        appSlug: "admin-portal",
        zoneId: "zone-private",
      },
    };

    const storeHome: BackendNode = {
      id: "page-store-home",
      type: "webPage",
      position: { x: 500, y: 200 },
      fractionalIndex: "a3",
      data: {
        label: "/",
        appSlug: "storefront",
        isRoot: true,
        zoneId: "zone-public",
        localHooks: [
          {
            id: "h-page-memo",
            name: "sortedItems",
            hookType: "useMemo",
            deps: ["items"],
            code: "return [...items];",
          },
        ],
        sections: [
          {
            id: "sec-hero",
            name: "HeroSection",
            renderMode: "server",
            actions: [],
            localHooks: [
              {
                id: "h-sec-ref",
                name: "heroInputRef",
                hookType: "useRef",
                valueType: "HTMLInputElement | null",
              },
            ],
          },
          {
            id: "sec-split",
            name: "SplitSection",
            renderMode: "client",
            separateUiAndCode: true,
            actions: [],
            localHooks: [
              {
                id: "h-split-memo",
                name: "derivedLabel",
                hookType: "useMemo",
                code: 'return "ready";',
              },
            ],
          },
        ],
      },
    };

    const sharedAppHooks: BackendNode = {
      id: "hooks-shared",
      type: "hook",
      position: { x: 200, y: -200 },
      fractionalIndex: "a4",
      data: {
        label: "App Hooks",
        scope: "app",
        reactHooks: [
          {
            id: "h-debounce",
            name: "useDebounce",
            hookType: "custom",
            inputParams: [{ id: "1", name: "value", type: "string", required: true }],
            returnSchema: [{ id: "2", name: "debouncedValue", type: "string", required: true }],
          },
        ],
      },
    };

    const adminZoneHooks: BackendNode = {
      id: "hooks-admin-zone",
      type: "hook",
      position: { x: -200, y: 200 },
      fractionalIndex: "a6",
      data: {
        label: "Admin Zone Hooks",
        scope: "zone",
        targetWebAppId: "webapp-admin",
        zoneId: "zone-private",
        reactHooks: [
          {
            id: "h-admin-stats",
            name: "useAdminStats",
            hookType: "useContext",
          },
        ],
      },
    };

    const storeZoneHooks: BackendNode = {
      id: "hooks-store-zone",
      type: "hook",
      position: { x: 700, y: 200 },
      fractionalIndex: "a8",
      data: {
        label: "Store Zone Hooks",
        scope: "zone",
        targetWebAppId: "webapp-store",
        zoneId: "zone-public",
        reactHooks: [
          {
            id: "h-cart-sync",
            name: "useCartSync",
            hookType: "useEffect",
          },
        ],
      },
    };

    const allNodes = [
      adminApp,
      storeApp,
      adminDashboard,
      storeHome,
      sharedAppHooks,
      adminZoneHooks,
      storeZoneHooks,
    ];

    const edges: BackendEdge[] = [
      {
        id: "edge-admin-page",
        source: "webapp-admin",
        target: "page-admin-dash",
        type: "connection",
        fractionalIndex: "e0",
      },
      {
        id: "edge-store-page",
        source: "webapp-store",
        target: "page-store-home",
        type: "connection",
        fractionalIndex: "e1",
      },
      {
        id: "edge-debounce-store-home",
        source: "hooks-shared",
        target: "page-store-home",
        sourceHandle: "hook-out-h-debounce",
        targetHandle: "page-in",
        type: "hook-reference",
        fractionalIndex: "e2",
        data: {
          hookId: "h-debounce",
          hookName: "useDebounce",
          hookType: "custom",
          hookScope: "app",
        },
      },
    ];

    const result = compileMonorepo(
      allNodes,
      [],
      [],
      edges,
      [],
      "MultiAppFrontendMonorepo",
    );

    const fileMap = new Map(result.files.map((f) => [f.filename, f.content]));

    // 1. Cross-app custom hook emitted to packages/ui and imported by consuming page
    expect(fileMap.has("packages/ui/src/hooks/useDebounce.ts")).toBe(true);
    const debounceContent = fileMap.get("packages/ui/src/hooks/useDebounce.ts")!;
    expect(debounceContent).toContain("export function useDebounce");
    expect(debounceContent).toContain("DebounceArgs");

    const storeHomePage = fileMap.get("apps/storefront/app/(public)/page.tsx") || "";
    expect(storeHomePage).toContain('import { useDebounce } from "@workspace/ui/hooks/useDebounce";');
    expect(storeHomePage).toContain("useMemo");
    expect(storeHomePage).toContain("sortedItems");

    // 2. Zone useContext emits Context Provider and mounts in ZoneProviders.tsx + layout.tsx
    expect(fileMap.has("apps/admin-portal/context/AdminStatsContext.tsx")).toBe(true);
    const adminCtx = fileMap.get("apps/admin-portal/context/AdminStatsContext.tsx")!;
    expect(adminCtx).toContain("export function AdminStatsProvider");
    expect(adminCtx).toContain("export function useAdminStats");
    expect(fileMap.has("apps/admin-portal/hooks/useAdminStats.ts")).toBe(false);

    const adminZoneProviders = fileMap.get("apps/admin-portal/app/(private)/_components/ZoneProviders.tsx") || "";
    expect(adminZoneProviders).toContain("AdminStatsProvider");
    const adminLayout = fileMap.get("apps/admin-portal/app/(private)/layout.tsx") || "";
    expect(adminLayout).toContain("<ZoneProviders>");

    // 3. Zone useEffect defaults to custom hook module
    expect(fileMap.has("apps/storefront/hooks/useCartSync.ts")).toBe(true);
    expect(fileMap.get("apps/storefront/hooks/useCartSync.ts")!).toContain("useEffect");

    // 4. App isolation
    expect(fileMap.has("apps/storefront/context/AdminStatsContext.tsx")).toBe(false);
    expect(fileMap.has("apps/admin-portal/hooks/useCartSync.ts")).toBe(false);

    // 5. Section localHooks inlined (forcing client boundary on that section)
    const heroEntry = [...fileMap.entries()].find(
      ([k]) => k.startsWith("apps/storefront/") && k.toLowerCase().includes("hero") && k.endsWith(".tsx"),
    );
    expect(heroEntry, `Available storefront files: ${[...fileMap.keys()].filter((k) => k.startsWith("apps/storefront/")).join(", ")}`).toBeDefined();
    const heroFile = heroEntry![1];
    expect(heroFile).toContain('"use client";');
    expect(heroFile).toContain("useRef");
    expect(heroFile).toContain("heroInputRef");

    // 6. separateUiAndCode section compiles localHooks into controller hook
    const ctrlEntry = [...fileMap.entries()].find(([k]) => k.endsWith("Controller.ts"));
    expect(ctrlEntry).toBeDefined();
    expect(ctrlEntry![1]).toContain("derivedLabel");
    expect(ctrlEntry![1]).toContain("useMemo");
  });
});
