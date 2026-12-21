import { describe, expect, it } from "vitest";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
  type StudioComponentNode,
  type StudioFrameNode,
} from "@workspace/canvas";
import type { BackendEdge, BackendNode } from "@/types/canvas";
import { compileStudioTreeToFiles } from "@/lib/compiler/webClients/nextjs/v16/studioTreeCompiler";
import { resolveStudioDataAndFunctionCatalog } from "../studioCatalog";
import { listWebAppRouterEntries } from "../studioLayoutUtils";

describe("Studio Data/Function Catalog & Conditional Rendering Compiler", () => {
  it("resolves data and functions from stores, hooks, route params, overlays, and sections", () => {
    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "MainApp",
        zones: [
          { id: "zone-public", handleId: "public-in", name: "Public", accessType: "public" },
          { id: "zone-private", handleId: "private-in", name: "Private", accessType: "protected" },
        ],
      },
    };

    const pageNode: BackendNode = {
      id: "page-1",
      type: "webPage",
      position: { x: 200, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/users/[userId]",
        zoneId: "zone-private",
        pathParams: [{ id: "pp-1", name: "userId", type: "string", required: true }],
        queryParams: [{ id: "qp-1", name: "tab", type: "string", required: false }],
        sections: [
          {
            id: "sec-1",
            name: "Profile",
            renderMode: "client",
            states: [{ id: "st-local", name: "isEditing", type: "boolean", defaultValue: false }],
            actions: [{ id: "act-save", name: "saveProfile", event: "click" }],
            componentBindings: [],
          },
        ],
      },
    };

    const storeNode: BackendNode = {
      id: "store-1",
      type: "state_store",
      position: { x: 400, y: 0 },
      fractionalIndex: "a2",
      data: {
        label: "AuthStore",
        storeName: "AuthStore",
        fields: [
          { id: "f-user", name: "currentUser", type: "object" },
          { id: "f-admin", name: "isAdmin", type: "boolean" },
        ],
      },
    };

    const appHookNode: BackendNode = {
      id: "hook-app",
      type: "hook",
      position: { x: 400, y: 150 },
      fractionalIndex: "a3",
      data: {
        label: "GlobalHooks",
        scope: "app",
        targetWebAppId: "webapp-1",
        reactHooks: [{ id: "hk-1", name: "useSession", hookType: "custom", valueType: "object" }],
      },
    };

    const otherZoneHookNode: BackendNode = {
      id: "hook-public",
      type: "hook",
      position: { x: 400, y: 300 },
      fractionalIndex: "a4",
      data: {
        label: "PublicOnlyHooks",
        scope: "zone",
        zoneId: "zone-public",
        targetWebAppId: "webapp-1",
        reactHooks: [{ id: "hk-2", name: "publicPromo", hookType: "useState", valueType: "boolean" }],
      },
    };

    const allNodes = [webAppNode, pageNode, storeNode, appHookNode, otherZoneHookNode];
    const allEdges: BackendEdge[] = [
      {
        id: "e-app",
        source: "webapp-1",
        target: "page-1",
        sourceHandle: "private-in",
        targetHandle: "page-in",
        type: "connection",
        fractionalIndex: "a0",
      },
    ];

    let studioRoot = buildDefaultPageStudioRoot("Profile", false);
    const modal = buildDefaultStudioNode({
      id: "dlg-edit",
      name: "Edit Modal",
      componentType: "dialog",
    });
    studioRoot = insertStudioNode(studioRoot, studioRoot.id, modal);

    const routerEntries = listWebAppRouterEntries(webAppNode, allNodes, allEdges);
    const catalog = resolveStudioDataAndFunctionCatalog({
      pageNode,
      webAppNode,
      allNodes,
      allEdges,
      sections: pageNode.data.sections!,
      studioRoot,
      appRouterEntries: routerEntries,
    });

    // Subscribed local state + unsubscribed store fields + accessible app hook (excludes other zone hook)
    const dataNames = catalog.dataOptions.map((d) => d.stateName);
    expect(dataNames).toContain("isEditing");
    expect(dataNames).toContain("currentUser");
    expect(dataNames).toContain("isAdmin");
    expect(dataNames).toContain("useSession");
    expect(dataNames).not.toContain("publicPromo");

    // Route params
    expect(catalog.routeParams).toEqual([
      { source: "param", key: "userId", label: "params.userId" },
      { source: "query", key: "tab", label: "query.tab" },
    ]);

    // Actions, setters, overlays, pages
    expect(catalog.actions.map((a) => a.id)).toEqual(["act-save"]);
    expect(catalog.setters.some((s) => s.stateName === "isAdmin" && s.storeName === "AuthStore")).toBe(true);
    expect(catalog.overlays.map((o) => o.id)).toEqual(["dlg-edit"]);
    expect(catalog.pages.map((p) => p.routeUrl)).toContain("/users/[userId]");
  });

  it("compiles frame visibilityRule and setter/navigate/overlay eventBindings", () => {
    let root = buildDefaultPageStudioRoot("Dashboard", false);

    const condFrame: StudioFrameNode = {
      id: "frame-admin",
      nodeType: "frame",
      name: "Admin Panel",
      label: "Admin Panel",
      visibilityRule: {
        mode: "state_truthy",
        stateName: "isAdmin",
        storeName: "AuthStore",
      },
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
      frameLayout: { display: "stack-v", gap: 8 },
      children: [],
    };

    const toggleBtn = buildDefaultStudioNode({
      id: "btn-toggle",
      name: "Toggle",
      componentType: "button",
    }) as StudioComponentNode;
    toggleBtn.eventBindings = {
      click: {
        event: "click",
        targetKind: "setter",
        setterStateName: "showSidebar",
      },
    };

    const navBtn = buildDefaultStudioNode({
      id: "btn-nav",
      name: "GoSettings",
      componentType: "button",
    }) as StudioComponentNode;
    navBtn.eventBindings = {
      click: {
        event: "click",
        targetKind: "navigate",
        navigateTo: "/settings",
      },
    };

    const openModalBtn = buildDefaultStudioNode({
      id: "btn-open-modal",
      name: "OpenModal",
      componentType: "button",
    }) as StudioComponentNode;
    openModalBtn.eventBindings = {
      click: {
        event: "click",
        targetKind: "overlay",
        overlayNodeId: "dlg-confirm",
      },
    };

    const dialogNode = buildDefaultStudioNode({
      id: "dlg-confirm",
      name: "Confirm",
      componentType: "dialog",
    }) as StudioComponentNode;
    dialogNode.visibilityRule = {
      mode: "not_equals",
      stateName: "role",
      compareValue: "guest",
    };

    root = insertStudioNode(root, root.id, condFrame);
    root = insertStudioNode(root, condFrame.id, toggleBtn);
    root = insertStudioNode(root, root.id, navBtn);
    root = insertStudioNode(root, root.id, openModalBtn);
    root = insertStudioNode(root, root.id, dialogNode);

    const files = compileStudioTreeToFiles({
      rootFrame: root,
      outputDir: "app/dashboard/_components/studio",
      compName: "StudioPageView",
      isLayout: false,
      sections: [],
    });

    const controllerFile = files.find((f) => f.filename.endsWith("useStudioPageViewController.ts"));
    const uiFile = files.find((f) => f.filename.endsWith("StudioPageView.tsx"));

    expect(controllerFile).toBeDefined();
    expect(uiFile).toBeDefined();

    // Frame visibilityRule declares AuthStore subscription & visibility predicate
    expect(controllerFile!.content).toContain("useAuthStore");
    expect(controllerFile!.content).toContain("frame_admin: Boolean(isAdmin)");
    // Setter, navigate, and overlay eventBindings emit controller handlers
    expect(controllerFile!.content).toContain("useRouter");
    expect(controllerFile!.content).toContain('router.push("/settings")');
    expect(controllerFile!.content).toContain("setShowSidebar");
    expect(controllerFile!.content).toContain("overlayOpen_dlg_confirm");
    expect(controllerFile!.content).toContain("setOverlayOpen_dlg_confirm(true)");
    // not_equals visibility predicate
    expect(controllerFile!.content).toContain('dlg_confirm: String(role ?? "") !== "guest"');

    // UI TSX wires controlled Dialog open/onOpenChange and visibility checks
    expect(uiFile!.content).toContain("ctrl.visibility.frame_admin");
    expect(uiFile!.content).toContain("ctrl.visibility.dlg_confirm");
    expect(uiFile!.content).toContain("open={Boolean(ctrl.values.overlayOpen_dlg_confirm)}");
  });
});
