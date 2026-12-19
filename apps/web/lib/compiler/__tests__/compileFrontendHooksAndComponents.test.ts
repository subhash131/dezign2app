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

    expect(fileMap.has("packages/ui/src/hooks/useDebounce.ts")).toBe(true);
    const debounceContent = fileMap.get("packages/ui/src/hooks/useDebounce.ts")!;
    expect(debounceContent).toContain("export function useDebounce");
    expect(debounceContent).toContain("DebounceArgs");

    expect(fileMap.has("apps/admin-portal/hooks/useAdminStats.ts")).toBe(true);
    expect(fileMap.has("apps/storefront/hooks/useCartSync.ts")).toBe(true);

    expect(fileMap.has("apps/storefront/hooks/useAdminStats.ts")).toBe(false);
    expect(fileMap.has("apps/admin-portal/hooks/useCartSync.ts")).toBe(false);
  });
});
