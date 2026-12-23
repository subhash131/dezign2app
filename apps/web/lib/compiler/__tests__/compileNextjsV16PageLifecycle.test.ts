import { describe, it, expect } from "vitest";
import { compileNextjsV16WebClient } from "../webClients/nextjs/v16";
import { BackendNode, BackendEdge } from "@/types/canvas";
import { Endpoint } from "@workspace/canvas/types";

describe("compileNextjsV16WebClient - Page Lifecycle and Reactive Effects", () => {
  it("compiles interval timers, route parameter watchers, state watchers, and unmount cleanups", () => {
    const webAppNode: BackendNode = {
      id: "node-webapp-lifecycle",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "LifecycleApp",
        appSlug: "lifecycle-app",
      },
    };

    const webPageNode: BackendNode = {
      id: "node-page-lifecycle",
      type: "webPage",
      position: { x: 200, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/dashboard",
        pathParams: [{ id: "p1", name: "userId", type: "string", required: true }],
        queryParams: [{ id: "q1", name: "filter", type: "string", required: false, value: "active" }],
        sections: [
          {
            id: "sec-main",
            name: "MainSection",
            renderMode: "client",
            stateObjects: [
              {
                id: "st-search",
                name: "searchQuery",
                type: "string",
                defaultValue: "",
              },
            ],
            actions: [
              {
                id: "act-mount",
                name: "fetchInitialData",
                event: "onMount",
              },
              {
                id: "act-unmount",
                name: "cleanupPage",
                event: "unmount",
                storeActionBinding: {
                  storeNodeId: "node-store-metrics",
                  storeName: "Metrics",
                  actionName: "reset",
                  actionType: "reset",
                },
              },
              {
                id: "act-interval",
                name: "pollMetrics",
                event: "interval",
                intervalConfig: {
                  intervalMs: 15000,
                  runImmediately: true,
                },
              },
              {
                id: "act-param-change",
                name: "onUserChange",
                event: "paramChange",
                paramChangeConfig: {
                  watchPathParams: ["userId"],
                  watchQueryParams: ["filter"],
                },
              },
              {
                id: "act-effect",
                name: "onSearchDebounce",
                event: "effect",
                effectConfig: {
                  dependencies: ["searchQuery"],
                  variableMappings: [
                    {
                      id: "vm-1",
                      variableName: "searchQuery",
                      source: "section_state",
                      varType: "string",
                    },
                    {
                      id: "vm-2",
                      variableName: "totalCount",
                      storeName: "MetricsStore",
                      source: "store",
                      varType: "number",
                    },
                  ],
                  debounceMs: 300,
                },
              },
              {
                id: "act-visibility",
                name: "revalidateOnFocus",
                event: "visibilityChange",
              },
              {
                id: "act-beforeunload",
                name: "warnUnsaved",
                event: "beforeUnload",
              },
            ],
          },
        ],
      },
    };

    const serviceNode: BackendNode = {
      id: "node-service-api",
      type: "service",
      position: { x: 600, y: 0 },
      fractionalIndex: "a2",
      data: {
        label: "MetricsService",
        port: "8080",
        endpoints: [],
      },
    };

    const stateStoreNode: BackendNode = {
      id: "node-store-metrics",
      type: "state_store",
      position: { x: 400, y: 200 },
      fractionalIndex: "a3",
      data: {
        label: "Metrics",
        storeName: "Metrics",
        fields: [{ id: "f-count", name: "count", type: "number", defaultValue: 0 }],
        actions: [{ id: "a-reset", name: "reset", actionType: "reset" }],
      },
    };

    const endpoints: (Endpoint & { nodeId: string })[] = [
      {
        id: "ep-metrics",
        nodeId: "node-service-api",
        name: "/api/metrics",
        type: "GET",
      },
    ];

    const edges: BackendEdge[] = [
      {
        id: "edge-webapp-page",
        source: "node-webapp-lifecycle",
        target: "node-page-lifecycle",
        sourceHandle: "public-in",
        targetHandle: "page-in",
        type: "connection",
        fractionalIndex: "a0",
      },
      {
        id: "edge-interval-metrics",
        source: "node-page-lifecycle",
        target: "node-service-api",
        sourceHandle: "events-act-interval",
        targetHandle: "endpoint-in-ep-metrics",
        type: "connection",
        fractionalIndex: "a1",
      },
    ];

    const allNodes = [webAppNode, webPageNode, serviceNode, stateStoreNode];
    const result = compileNextjsV16WebClient(
      [webPageNode],
      endpoints,
      [],
      allNodes,
      edges,
      "LifecycleApp",
      undefined,
      "lifecycle-app",
      webAppNode,
    );

    const pageFile = result.files.find((f) => f.filename === "app/(public)/dashboard/page.tsx");
    expect(pageFile).toBeDefined();
    const content = pageFile!.content;

    // 1. Verifies interval timer generation with auto-cleanup
    expect(content).toContain("setInterval");
    expect(content).toContain("clearInterval(timer)");
    expect(content).toContain("15000");

    // 2. Verifies route parameter watcher with useParams & useSearchParams
    expect(content).toContain("useParams");
    expect(content).toContain("useSearchParams");
    expect(content).toContain("routeParams?.userId");
    expect(content).toContain('routeSearchParams?.get("filter")');

    // 3. Verifies reactive state watcher with debounce and variable mappings
    expect(content).toContain("setTimeout");
    expect(content).toContain("clearTimeout(handler)");
    expect(content).toContain("300");
    expect(content).toContain("useMetricsStore((s) => s.totalCount)");
    expect(content).toContain("metricsTotalCount");
    expect(content).toContain("searchQuery");

    // 4. Verifies tab visibility listener & cleanup
    expect(content).toContain("visibilitychange");
    expect(content).toContain('removeEventListener("visibilitychange"');

    // 5. Verifies beforeunload confirmation guard
    expect(content).toContain("beforeunload");
    expect(content).toContain('removeEventListener("beforeunload"');

    // 6. Verifies unmount cleanup calls Zustand store reset
    expect(content).toContain("useMetricsStore.getState().reset();");

    // 7. Verifies onMount lifecycle loads initial data
    expect(content).toContain("fetchInitialData");
  });

  it("compiles Server-Side Rendering (SSR) mount action into async Server Component and Client View", () => {
    const webAppNode: BackendNode = {
      id: "node-webapp-ssr",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "SsrApp",
        appSlug: "ssr-app",
      },
    };

    const webPageNode: BackendNode = {
      id: "node-page-ssr",
      type: "webPage",
      position: { x: 200, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/products",
        sections: [
          {
            id: "sec-products",
            name: "ProductsSection",
            renderMode: "client",
            actions: [
              {
                id: "act-mount-ssr",
                name: "loadProducts",
                event: "onMount",
                mountConfig: {
                  strategy: "ssr",
                  cacheMode: "revalidate",
                  revalidateSeconds: 60,
                },
                storeActionBinding: {
                  storeName: "ProductsStore",
                  actionName: "populate",
                  actionType: "populate",
                },
              },
            ],
          },
        ],
      },
    };

    const serviceNode: BackendNode = {
      id: "node-service-products",
      type: "service",
      position: { x: 500, y: 0 },
      fractionalIndex: "a2",
      data: {
        label: "ProductService",
        port: "4000",
        endpoints: [],
      },
    };

    const endpoints: (Endpoint & { nodeId: string })[] = [
      {
        id: "ep-products",
        nodeId: "node-service-products",
        name: "/api/products",
        type: "GET",
      },
    ];

    const edges: BackendEdge[] = [
      {
        id: "edge-webapp-page",
        source: "node-webapp-ssr",
        target: "node-page-ssr",
        sourceHandle: "public-in",
        targetHandle: "page-in",
        type: "connection",
        fractionalIndex: "a0",
      },
      {
        id: "edge-mount-service",
        source: "node-page-ssr",
        target: "node-service-products",
        sourceHandle: "events-act-mount-ssr",
        targetHandle: "endpoint-in-ep-products",
        type: "connection",
        fractionalIndex: "a1",
      },
    ];

    const allNodes = [webAppNode, webPageNode, serviceNode];
    const result = compileNextjsV16WebClient(
      [webPageNode],
      endpoints,
      [],
      allNodes,
      edges,
      "SsrApp",
      undefined,
      "ssr-app",
      webAppNode,
    );

    // 1. Verifies Server Component page.tsx
    const serverPageFile = result.files.find(
      (f) => f.filename === "app/(public)/products/page.tsx",
    );
    expect(serverPageFile).toBeDefined();
    const serverContent = serverPageFile!.content;

    expect(serverContent).not.toContain('"use client"');
    expect(serverContent).toContain("export default async function ProductsPage()");
    expect(serverContent).toContain("fetch(");
    expect(serverContent).toContain("/api/products");
    expect(serverContent).not.toContain('cache: "revalidate"');
    expect(serverContent).toContain("next: { revalidate: 60 }");
    expect(serverContent).toContain("<ProductsPageClient initialData={initialData}");

    // 2. Verifies Client View Component ProductsPageClient.tsx
    const clientViewFile = result.files.find(
      (f) => f.filename === "app/(public)/products/_components/ProductsPageClient.tsx",
    );
    expect(clientViewFile).toBeDefined();
    const clientContent = clientViewFile!.content;

    expect(clientContent).toContain('"use client"');
    expect(clientContent).toContain("export default function ProductsPageClient(");
    expect(clientContent).toContain("initialData = null");
    expect(clientContent).toContain("initialData ?? null");
    expect(clientContent).toContain("useProductsStore.getState().populate(initialData);");
  });

  it("compiles clean Server Component without fetch or missing JSONValue when SSR onMount has no connected endpoint", () => {
    const webAppNode: BackendNode = {
      id: "node-webapp-chat",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "ChatApp",
        appSlug: "chat-app",
      },
    };

    const webPageNode: BackendNode = {
      id: "node-page-chat",
      type: "webPage",
      position: { x: 200, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/chat/[id]",
        sections: [
          {
            id: "sec-chat",
            name: "ChatSection",
            renderMode: "client",
            actions: [
              {
                id: "act-mount-chat",
                name: "onMount",
                event: "onMount",
                mountConfig: {
                  strategy: "ssr",
                  cacheMode: "no-store",
                },
              },
            ],
          },
        ],
      },
    };

    const edges: BackendEdge[] = [
      {
        id: "edge-webapp-chat",
        source: "node-webapp-chat",
        target: "node-page-chat",
        sourceHandle: "public-in",
        targetHandle: "page-in",
        type: "connection",
        fractionalIndex: "a0",
      },
    ];

    const result = compileNextjsV16WebClient(
      [webPageNode],
      [],
      [],
      [webAppNode, webPageNode],
      edges,
      "ChatApp",
      undefined,
      "chat-app",
      webAppNode,
    );

    const serverPageFile = result.files.find(
      (f) => f.filename === "app/(public)/chat/[id]/page.tsx",
    );
    expect(serverPageFile).toBeDefined();
    const serverContent = serverPageFile!.content;

    // Should be a clean Server Component with NO fetch call and NO unimported JSONValue
    expect(serverContent).not.toContain('"use client"');
    expect(serverContent).not.toContain("fetch(");
    expect(serverContent).not.toContain('"/api"');
    expect(serverContent).not.toContain("JSONValue");
    expect(serverContent).not.toContain("Suspense");
    expect(serverContent).toContain("export default async function ChatIdPage()");
    expect(serverContent).toContain("<ChatIdPageClient initialData={null} initialError={null} />");

    const clientViewFile = result.files.find(
      (f) => f.filename === "app/(public)/chat/[id]/_components/ChatIdPageClient.tsx",
    );
    expect(clientViewFile).toBeDefined();
    const clientContent = clientViewFile!.content;

    expect(clientContent).toContain('"use client"');
    expect(clientContent).toContain("export default function ChatIdPageClient(");
    expect(clientContent).toContain("type JSONValue");
  });

  it("compiles section load strategies (eager, dynamic, and dynamic-no-ssr)", () => {
    const webAppNode: BackendNode = {
      id: "node-webapp-split",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "SplitApp",
        appSlug: "split-app",
      },
    };

    const webPageNode: BackendNode = {
      id: "node-page-split",
      type: "webPage",
      position: { x: 200, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/analytics",
        sections: [
          {
            id: "sec-nav",
            name: "Navigation Header",
            renderMode: "server",
            loadStrategy: "eager",
            actions: [],
          },
          {
            id: "sec-chart",
            name: "Analytics Chart",
            renderMode: "client",
            loadStrategy: "dynamic",
            actions: [],
          },
          {
            id: "sec-canvas",
            name: "Interactive Canvas",
            renderMode: "client",
            loadStrategy: "dynamic-no-ssr",
            actions: [],
          },
        ],
      },
    };

    const result = compileNextjsV16WebClient(
      [webPageNode],
      [],
      [],
      [webAppNode, webPageNode],
      [],
      "SplitApp",
      undefined,
      "split-app",
      webAppNode,
    );

    const pageFile = result.files.find(
      (f) => f.filename === "app/(public)/analytics/page.tsx",
    );
    expect(pageFile).toBeDefined();
    const content = pageFile!.content;

    // dynamic import statement present
    expect(content).toContain('import dynamic from "next/dynamic";');
    // eager section statically imported
    expect(content).toContain(
      'import { NavigationHeaderSection } from "./_components/navigation-header";',
    );
    // dynamic section code-split
    expect(content).toContain(
      'const AnalyticsChartSection = dynamic(\n  () => import("./_components/analytics-chart").then((mod) => mod.AnalyticsChartSection)\n);',
    );
    // dynamic-no-ssr section with { ssr: false }
    expect(content).toContain(
      'const InteractiveCanvasSection = dynamic(\n  () => import("./_components/interactive-canvas").then((mod) => mod.InteractiveCanvasSection),\n  { ssr: false }\n);',
    );
    expect(content).toContain("export default function AnalyticsPage() {");
  });

  it("compiles section load strategies in SSR mode (PageClient relative paths)", () => {
    const webAppNode: BackendNode = {
      id: "node-webapp-split-ssr",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "SplitSsrApp",
        appSlug: "split-ssr-app",
      },
    };

    const webPageNode: BackendNode = {
      id: "node-page-split-ssr",
      type: "webPage",
      position: { x: 200, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/dashboard",
        sections: [
          {
            id: "sec-sidebar",
            name: "App Sidebar",
            renderMode: "server",
            loadStrategy: "eager",
            actions: [
              {
                id: "act-ssr-mount",
                name: "loadDashboard",
                event: "onMount",
                mountConfig: {
                  strategy: "ssr",
                  cacheMode: "no-store",
                },
              },
            ],
          },
          {
            id: "sec-flow",
            name: "Node Flow View",
            renderMode: "client",
            loadStrategy: "dynamic-no-ssr",
            actions: [],
          },
        ],
      },
    };

    const result = compileNextjsV16WebClient(
      [webPageNode],
      [],
      [],
      [webAppNode, webPageNode],
      [],
      "SplitSsrApp",
      undefined,
      "split-ssr-app",
      webAppNode,
    );

    const clientViewFile = result.files.find(
      (f) => f.filename === "app/(public)/dashboard/_components/DashboardPageClient.tsx",
    );
    expect(clientViewFile).toBeDefined();
    const clientContent = clientViewFile!.content;

    // Must import dynamic from next/dynamic
    expect(clientContent).toContain('import dynamic from "next/dynamic";');
    // Eager section imported relative to _components
    expect(clientContent).toContain(
      'import { AppSidebarSection } from "./app-sidebar";',
    );
    // Dynamic-no-ssr section with relative path and ssr: false
    expect(clientContent).toContain(
      'const NodeFlowViewSection = dynamic(\n  () => import("./node-flow-view").then((mod) => mod.NodeFlowViewSection),\n  { ssr: false }\n);',
    );
    expect(clientContent).toContain("export default function DashboardPageClient(");
  });

  it("compiles page-level unmountCleanup for whole Zustand stores and individual store fields", () => {
    const webAppNode: BackendNode = {
      id: "node-webapp-cleanup",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "CleanupApp", appSlug: "cleanup-app" },
    };

    const formStoreNode: BackendNode = {
      id: "node-store-form",
      type: "state_store",
      position: { x: 100, y: 200 },
      fractionalIndex: "a1",
      data: {
        label: "DraftFormStore",
        storeName: "DraftFormStore",
        targetWebAppId: "node-webapp-cleanup",
        fields: [
          { id: "f-title", name: "title", type: "string", defaultValue: "" },
          { id: "f-notes", name: "notes", type: "string", defaultValue: "" },
        ],
        actions: [{ id: "a-reset", name: "reset", actionType: "reset" }],
      },
    };

    const sessionStoreNode: BackendNode = {
      id: "node-store-session",
      type: "state_store",
      position: { x: 100, y: 360 },
      fractionalIndex: "a2",
      data: {
        label: "SessionStore",
        storeName: "SessionStore",
        targetWebAppId: "node-webapp-cleanup",
        fields: [
          { id: "f-user", name: "currentUser", type: "string", defaultValue: "" },
          { id: "f-filter", name: "tempFilter", type: "string", defaultValue: "all" },
        ],
        actions: [],
      },
    };

    const webPageNode: BackendNode = {
      id: "node-page-cleanup",
      type: "webPage",
      position: { x: 350, y: 200 },
      fractionalIndex: "a3",
      data: {
        label: "/editor",
        unmountCleanup: {
          enabled: true,
          resetStoreIds: ["node-store-form"],
          resetFields: [
            {
              storeId: "node-store-session",
              storeName: "SessionStore",
              fieldId: "f-filter",
              fieldName: "tempFilter",
            },
          ],
        },
        sections: [
          {
            id: "sec-main",
            name: "Editor Section",
            renderMode: "client",
            actions: [],
          },
        ],
      },
    };

    const result = compileNextjsV16WebClient(
      [webPageNode],
      [],
      [],
      [webAppNode, webPageNode, formStoreNode, sessionStoreNode],
      [],
      "CleanupApp",
      undefined,
      "cleanup-app",
      webAppNode,
    );

    const pageFile = result.files.find((f) => f.filename === "app/(public)/editor/page.tsx");
    expect(pageFile).toBeDefined();
    expect(pageFile!.content).toContain("useDraftFormStore.getState().reset();");
    expect(pageFile!.content).toContain("useSessionStore.getState().resetTempFilter();");

    const sessionStoreFile = result.files.find((f) => f.filename === "lib/stores/useSessionStore.ts");
    expect(sessionStoreFile).toBeDefined();
    expect(sessionStoreFile!.content).toContain("resetTempFilter: () => void;");
    expect(sessionStoreFile!.content).toContain('resetTempFilter: () => set({ tempFilter: "all" }),');
  });

  it("compiles api_call requestBindings referencing Zustand state_var into executeApiAction", () => {
    const webAppNode: BackendNode = {
      id: "node-webapp-bindings",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "BindingsApp", appSlug: "bindings-app" },
    };

    const serviceNode: BackendNode = {
      id: "node-svc-bindings",
      type: "service",
      position: { x: 600, y: 0 },
      fractionalIndex: "a1",
      data: { label: "AuthService", port: 4001 },
    };

    const endpoint: Endpoint & { nodeId: string } = {
      id: "ep-login",
      nodeId: "node-svc-bindings",
      name: "/api/auth/login",
      type: "POST",
      requireAuth: false,
      requestBody: {
        id: "rb-1",
        fields: [{ id: "bf-email", name: "email", type: "string", required: true }],
      },
    };

    const authStoreNode: BackendNode = {
      id: "node-store-auth",
      type: "state_store",
      position: { x: 100, y: 200 },
      fractionalIndex: "a2",
      data: {
        label: "AuthStore",
        storeName: "AuthStore",
        targetWebAppId: "node-webapp-bindings",
        fields: [{ id: "f-email", name: "email", type: "string", defaultValue: "" }],
        actions: [],
      },
    };

    const webPageNode: BackendNode = {
      id: "node-page-login",
      type: "webPage",
      position: { x: 300, y: 0 },
      fractionalIndex: "a3",
      data: {
        label: "/login-bound",
        sections: [
          {
            id: "sec-login",
            name: "Login Section",
            renderMode: "client",
            actions: [
              {
                id: "act-login",
                name: "submitLogin",
                event: "click",
                actionSteps: [
                  {
                    id: "step-api-login",
                    order: 1,
                    type: "api_call",
                    serviceNodeId: "node-svc-bindings",
                    endpointId: "ep-login",
                    requestBindings: [
                      {
                        id: "bind-email",
                        slot: "body",
                        targetField: "email",
                        source: {
                          kind: "state_var",
                          sourceType: "store",
                          storeNodeId: "node-store-auth",
                          storeName: "AuthStore",
                          stateKey: "email",
                        },
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const edges: BackendEdge[] = [
      {
        id: "edge-login-api",
        source: "node-page-login",
        target: "node-svc-bindings",
        sourceHandle: "events-act-login",
        targetHandle: "endpoint-in-ep-login",
        type: "connection",
        fractionalIndex: "a1",
      },
    ];

    const result = compileNextjsV16WebClient(
      [webPageNode],
      [endpoint],
      [],
      [webAppNode, serviceNode, authStoreNode, webPageNode],
      edges,
      "BindingsApp",
      undefined,
      "bindings-app",
      webAppNode,
    );

    const actionFile = result.files.find(
      (f) => f.filename.includes("login-section/") && f.filename.endsWith("Action.tsx"),
    );
    expect(actionFile).toBeDefined();
    expect(actionFile!.content).toContain('import { useAuthStore } from "@/lib/stores";');
    expect(actionFile!.content).toContain("useAuthStore.getState().email");
    expect(actionFile!.content).toContain('payloadBody["email"] = _v');
  });

  it("compiles page-scoped unmount actionSteps (transform, api_call keepalive, browser_storage, custom_code) into page cleanup", () => {
    const webAppNode: BackendNode = {
      id: "node-webapp-unmount-steps",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "UnmountStepsApp", appSlug: "unmount-steps-app" },
    };

    const serviceNode: BackendNode = {
      id: "node-svc-telemetry",
      type: "service",
      position: { x: 500, y: 0 },
      fractionalIndex: "a1",
      data: { label: "TelemetryService", port: 4005 },
    };

    const endpoint: Endpoint & { nodeId: string } = {
      id: "ep-release-lock",
      nodeId: "node-svc-telemetry",
      name: "/api/session/release",
      type: "POST",
      requireAuth: false,
      requestBody: {
        id: "rb-release",
        fields: [{ id: "bf-draft", name: "draftId", type: "string", required: true }],
      },
    };

    const draftStoreNode: BackendNode = {
      id: "node-store-draft",
      type: "state_store",
      position: { x: 100, y: 200 },
      fractionalIndex: "a2",
      data: {
        label: "DraftStore",
        storeName: "DraftStore",
        targetWebAppId: "node-webapp-unmount-steps",
        fields: [{ id: "f-draft-id", name: "draftId", type: "string", defaultValue: "" }],
        actions: [],
      },
    };

    const webPageNode: BackendNode = {
      id: "node-page-editor",
      type: "webPage",
      position: { x: 250, y: 0 },
      fractionalIndex: "a3",
      data: {
        label: "/editor/[docId]",
        sections: [
          {
            id: "sec-editor",
            name: "Editor Panel",
            renderMode: "client",
            actions: [
              {
                id: "act-page-unmount",
                name: "Release Editor Session",
                event: "unmount",
                unmountConfig: {
                  scope: "page",
                  keepalive: true,
                },
                storeActionBindings: [
                  {
                    storeNodeId: "node-store-draft",
                    storeName: "DraftStore",
                    actionName: "reset",
                    actionType: "reset",
                  },
                ],
                actionSteps: [
                  {
                    id: "step-tr",
                    order: 1,
                    type: "transform",
                    transformerName: "formatTelemetry",
                    outputVariable: "telemetryPayload",
                    transformBindings: [
                      {
                        argName: "docId",
                        source: { kind: "route_param", paramName: "docId" },
                      },
                    ],
                  },
                  {
                    id: "step-api",
                    order: 2,
                    type: "api_call",
                    serviceNodeId: "node-svc-telemetry",
                    endpointId: "ep-release-lock",
                    requestBindings: [
                      {
                        id: "b-draft",
                        slot: "body",
                        targetField: "draftId",
                        source: {
                          kind: "state_var",
                          sourceType: "store",
                          storeNodeId: "node-store-draft",
                          storeName: "DraftStore",
                          stateKey: "draftId",
                        },
                      },
                    ],
                  },
                  {
                    id: "step-bs",
                    order: 3,
                    type: "browser_storage",
                    storageEngine: "sessionStorage",
                    storageOperation: "remove",
                    storageKey: "editor_lock_token",
                  },
                  {
                    id: "step-code",
                    order: 4,
                    type: "custom_code",
                    code: 'console.info("Editor unmount completed");',
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const result = compileNextjsV16WebClient(
      [webPageNode],
      [endpoint],
      [],
      [webAppNode, serviceNode, draftStoreNode, webPageNode],
      [],
      "UnmountStepsApp",
      undefined,
      "unmount-steps-app",
      webAppNode,
    );

    const apiClientFile = result.files.find((f) => f.filename === "lib/api-client.ts");
    expect(apiClientFile?.content).toContain("keepalive?: boolean;");
    expect(apiClientFile?.content).toContain("...(keepalive ? { keepalive: true } : {})");

    const handlerFile = result.files.find(
      (f) =>
        f.filename.includes("editor-panel/") &&
        f.filename.endsWith("ReleaseEditorSessionAction.ts"),
    );
    expect(handlerFile).toBeDefined();
    expect(handlerFile!.content).toContain("export async function handleReleaseEditorSessionAction");
    expect(handlerFile!.content).toContain("await formatTelemetry(");
    expect(handlerFile!.content).toContain("keepalive: true");
    expect(handlerFile!.content).toContain('sessionStorage.removeItem("editor_lock_token")');
    expect(handlerFile!.content).toContain('console.info("Editor unmount completed")');
    expect(handlerFile!.content).toContain("useDraftStore.getState().reset();");

    const pageFile = result.files.find(
      (f) => f.filename.includes("editor") && f.filename.endsWith("page.tsx"),
    );
    expect(pageFile).toBeDefined();
    expect(pageFile!.content).toContain(
      'import { handleReleaseEditorSessionAction } from "./_components/editor-panel/ReleaseEditorSessionAction";',
    );
    expect(pageFile!.content).toContain("void handleReleaseEditorSessionAction({ routeParams });");
  });

  it("compiles section-scoped unmount actions inside the section component rather than page.tsx, and supports SSR client unmount", () => {
    const webAppNode: BackendNode = {
      id: "node-webapp-sec-unmount",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "SecUnmountApp", appSlug: "sec-unmount-app" },
    };

    const cartStoreNode: BackendNode = {
      id: "node-store-cart",
      type: "state_store",
      position: { x: 100, y: 200 },
      fractionalIndex: "a1",
      data: {
        label: "CartStore",
        storeName: "CartStore",
        targetWebAppId: "node-webapp-sec-unmount",
        fields: [{ id: "f-items", name: "items", type: "string[]", defaultValue: [] }],
        actions: [],
      },
    };

    const webPageNode: BackendNode = {
      id: "node-page-checkout",
      type: "webPage",
      position: { x: 250, y: 0 },
      fractionalIndex: "a2",
      data: {
        label: "/checkout",
        sections: [
          {
            id: "sec-summary",
            name: "Summary Panel",
            renderMode: "server",
            actions: [
              {
                id: "act-sec-unmount-fn",
                name: "Clear Local Draft",
                event: "unmount",
                unmountConfig: { scope: "section" },
                actionSteps: [
                  {
                    id: "step-sec-bs",
                    order: 1,
                    type: "browser_storage",
                    storageEngine: "localStorage",
                    storageOperation: "remove",
                    storageKey: "checkout_coupon",
                  },
                ],
              },
              {
                id: "act-sec-unmount-store",
                name: "resetCartOnSectionLeave",
                event: "unmount",
                unmountConfig: { scope: "section" },
                storeActionBindings: [
                  {
                    storeNodeId: "node-store-cart",
                    storeName: "CartStore",
                    actionName: "reset",
                    actionType: "reset",
                  },
                ],
              },
              {
                id: "act-ssr-mount",
                name: "loadCheckout",
                event: "onMount",
                mountConfig: { strategy: "ssr", cacheMode: "no-store" },
              },
              {
                id: "act-page-unmount-ssr",
                name: "Flush Checkout Audit",
                event: "unmount",
                unmountConfig: { scope: "page" },
                actionSteps: [
                  {
                    id: "step-ssr-code",
                    order: 1,
                    type: "custom_code",
                    code: 'window.localStorage.removeItem("ssr_audit");',
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const result = compileNextjsV16WebClient(
      [webPageNode],
      [],
      [],
      [webAppNode, cartStoreNode, webPageNode],
      [],
      "SecUnmountApp",
      undefined,
      "sec-unmount-app",
      webAppNode,
    );

    const sectionFile = result.files.find((f) =>
      f.filename.endsWith("summary-panel/SummaryPanelSection.tsx"),
    );
    expect(sectionFile).toBeDefined();
    expect(sectionFile!.content).toMatch(/^"use client";/);
    expect(sectionFile!.content).toContain("import React, { useEffect } from \"react\";");
    expect(sectionFile!.content).toContain(
      'import { handleClearLocalDraftAction } from "./ClearLocalDraftAction";',
    );
    expect(sectionFile!.content).toContain("useCartStore.getState().reset();");
    expect(sectionFile!.content).toContain("void handleClearLocalDraftAction();");

    const clientViewFile = result.files.find((f) =>
      f.filename.endsWith("/_components/CheckoutPageClient.tsx"),
    );
    expect(clientViewFile).toBeDefined();
    expect(clientViewFile!.content).toContain(
      'import { handleFlushCheckoutAuditAction } from "./summary-panel/FlushCheckoutAuditAction";',
    );
    expect(clientViewFile!.content).toContain("void handleFlushCheckoutAuditAction();");
    expect(clientViewFile!.content).not.toContain("handleClearLocalDraftAction");
  });

  it("compiles page-level unmountCleanup.actionSteps configured directly in the Page Unmount panel alongside store resets", () => {
    const webAppNode: BackendNode = {
      id: "node-webapp-direct-unmount",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "DirectUnmountApp", appSlug: "direct-unmount-app" },
    };

    const sessionStoreNode: BackendNode = {
      id: "node-store-session",
      type: "state_store",
      position: { x: 100, y: 200 },
      fractionalIndex: "a1",
      data: {
        label: "SessionStore",
        storeName: "SessionStore",
        targetWebAppId: "node-webapp-direct-unmount",
        fields: [{ id: "f-token", name: "tempToken", type: "string", defaultValue: "" }],
        actions: [],
      },
    };

    const webPageNode: BackendNode = {
      id: "node-page-direct",
      type: "webPage",
      position: { x: 250, y: 0 },
      fractionalIndex: "a2",
      data: {
        label: "/settings",
        unmountCleanup: {
          enabled: true,
          keepalive: true,
          resetStoreIds: ["node-store-session"],
          actionSteps: [
            {
              id: "step-direct-tr",
              order: 1,
              type: "transform",
              transformerName: "logSettingsExit",
              outputVariable: "exitResult",
              transformBindings: [],
            },
            {
              id: "step-direct-bs",
              order: 2,
              type: "browser_storage",
              storageEngine: "localStorage",
              storageOperation: "remove",
              storageKey: "settings_unsaved_draft",
            },
          ],
        },
        sections: [
          {
            id: "sec-settings",
            name: "Settings Form",
            renderMode: "client",
            actions: [],
          },
        ],
      },
    };

    const result = compileNextjsV16WebClient(
      [webPageNode],
      [],
      [],
      [webAppNode, sessionStoreNode, webPageNode],
      [],
      "DirectUnmountApp",
      undefined,
      "direct-unmount-app",
      webAppNode,
    );

    const handlerFile = result.files.find((f) =>
      f.filename.endsWith("/_components/PageUnmountCleanupAction.ts"),
    );
    expect(handlerFile).toBeDefined();
    expect(handlerFile!.content).toContain("export async function handlePageUnmountCleanupAction");
    expect(handlerFile!.content).toContain("await logSettingsExit()");
    expect(handlerFile!.content).toContain('localStorage.removeItem("settings_unsaved_draft")');

    const pageFile = result.files.find(
      (f) => f.filename.includes("settings") && f.filename.endsWith("page.tsx"),
    );
    expect(pageFile).toBeDefined();
    expect(pageFile!.content).toContain(
      'import { handlePageUnmountCleanupAction } from "./_components/PageUnmountCleanupAction";',
    );
    expect(pageFile!.content).toContain("useSessionStore.getState().reset();");
    expect(pageFile!.content).toContain("void handlePageUnmountCleanupAction();");

    const browserStorageHelper = result.files.find((f) =>
      f.filename.endsWith("lib/storage/browserStorage.ts"),
    );
    expect(browserStorageHelper).toBeDefined();
  });

  it("compiles timingConfig debounce and throttle on paramChange and section interaction events", () => {
    const webAppNode: BackendNode = {
      id: "node-webapp-timing",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "TimingApp",
        appSlug: "timing-app",
      },
    };

    const webPageNode: BackendNode = {
      id: "node-page-timing",
      type: "webPage",
      position: { x: 200, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/search",
        queryParams: [{ id: "q1", name: "q", type: "string", required: false }],
        sections: [
          {
            id: "sec-search",
            name: "SearchSection",
            renderMode: "client",
            stateObjects: [
              {
                id: "st-query",
                name: "query",
                type: "string",
                defaultValue: "",
                renderConfig: {
                  enabled: true,
                  component: "input",
                  componentProps: {
                    onChangeMode: "action",
                    onChangeActionId: "act-search-change",
                  },
                },
              },
            ],
            actions: [
              {
                id: "act-param-debounce",
                name: "onQueryParamDebounce",
                event: "paramChange",
                paramChangeConfig: { watchQueryParams: ["q"] },
                timingConfig: { mode: "debounce", delayMs: 250 },
              },
              {
                id: "act-param-throttle",
                name: "onQueryParamThrottle",
                event: "paramChange",
                paramChangeConfig: { watchQueryParams: ["q"] },
                timingConfig: { mode: "throttle", delayMs: 400 },
              },
              {
                id: "act-search-change",
                name: "searchChange",
                event: "change",
                url: "/api/search",
                method: "GET",
                timingConfig: { mode: "debounce", delayMs: 300 },
              },
              {
                id: "act-submit-throttle",
                name: "submitSearch",
                event: "click",
                url: "/api/search",
                method: "POST",
                timingConfig: { mode: "throttle", delayMs: 500 },
              },
            ],
            componentBindings: [
              {
                id: "cb-submit",
                name: "SubmitButton",
                label: "Search",
                componentType: "button",
                actionId: "act-submit-throttle",
                actionName: "submitSearch",
                triggerEvent: "click",
              },
            ],
          },
        ],
      },
    };

    const result = compileNextjsV16WebClient(
      [webPageNode],
      [],
      [],
      [webAppNode, webPageNode],
      [
        {
          id: "edge-webapp-timing",
          source: "node-webapp-timing",
          target: "node-page-timing",
          sourceHandle: "public-in",
          targetHandle: "page-in",
          type: "connection",
          fractionalIndex: "a0",
        },
      ],
      "TimingApp",
      undefined,
      "timing-app",
      webAppNode,
    );

    const pageFile = result.files.find((f) => f.filename === "app/(public)/search/page.tsx");
    expect(pageFile).toBeDefined();
    expect(pageFile!.content).toContain("useRef");
    expect(pageFile!.content).toContain("Route parameter change watcher with 250ms debounce");
    expect(pageFile!.content).toContain("}, 250);");
    expect(pageFile!.content).toContain("Route parameter change watcher with 400ms throttle");
    expect(pageFile!.content).toContain("_throttleLast_act_param_throttle");
    expect(pageFile!.content).toContain(">= 400");

    const sectionFile = result.files.find((f) => f.filename.includes("SearchSection") && f.filename.endsWith(".tsx"));
    expect(sectionFile).toBeDefined();
    expect(sectionFile!.content).toContain("useRef");
    expect(sectionFile!.content).toContain("useEffect");
    expect(sectionFile!.content).toContain("const _val = e.target.value;");
    expect(sectionFile!.content).toContain("_debounceTimer_act_search_change");
    expect(sectionFile!.content).toContain("clearTimeout(_debounceTimer_act_search_change.current)");
    expect(sectionFile!.content).toContain("300);");
    expect(sectionFile!.content).toContain("_throttleLast_act_submit_throttle");
    expect(sectionFile!.content).toContain(">= 500");
  });
});

