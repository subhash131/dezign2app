import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderHook, act, render, screen } from "@testing-library/react";
import { BackendNode, BackendEdge } from "@/types/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import {
  getConfiguredPages,
  getMissingAuthRedirectRoutes,
} from "../security/securityUtils";
import { RedirectRouteSelector } from "../security/RedirectRouteSelector";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));
import { buildAuthPageTemplate } from "../security/authPageTemplates";
import { useAuthPageCreation } from "../security/useAuthPageCreation";
import { webPageDataSchema } from "@workspace/canvas";
import { handlePageRename } from "@/app/(canvas)/project/[projectId]/_components/node-deletion-dialog/subitem-handlers/handlePageRename";

describe("AuthConfig On-Demand WebPage Creation & Route Linking", () => {
  it("creates a WebPageNode with sign-in form boilerplate and links to WebApp public zone", () => {
    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      fractionalIndex: "a0",
      position: { x: 100, y: 100 },
      data: {
        label: "My Web App",
        appSlug: "my-web-app",
        zones: [
          { id: "zone-public", handleId: "public-in", name: "Public Section", accessType: "public" },
          { id: "zone-private", handleId: "private-in", name: "Private Section", accessType: "protected" },
        ],
      },
    };

    const authNode: BackendNode = {
      id: "auth-1",
      type: "auth",
      fractionalIndex: "a1",
      position: { x: -200, y: 100 },
      data: {
        label: "Auth Server",
        redirects: {
          signInPageUrl: "/login",
          signUpPageUrl: "/register",
          signInRedirectUrl: "/dashboard",
        },
      },
    };

    const authToWebAppEdge: BackendEdge = {
      id: "edge-auth-webapp",
      source: "auth-1",
      target: "webapp-1",
      type: "connection",
      fractionalIndex: "a0",
    };

    // Initialize Zustand store
    useBackendCanvasStore.setState({
      nodes: [webAppNode, authNode],
      edges: [authToWebAppEdge],
    });

    const store = useBackendCanvasStore.getState();

    // Simulate creating a /login WebPage node on demand
    const newPageId = "webPage-login-test";
    const newPageNode: BackendNode = {
      id: newPageId,
      type: "webPage",
      fractionalIndex: "a2",
      position: { x: 500, y: 100 },
      data: {
        label: "/login",
        path: "/login",
        appSlug: "my-web-app",
        description: "User sign-in and authentication page",
        useZoneDefault: true,
        sections: [
          {
            id: "sec-login-1",
            name: "Sign In Form",
            renderMode: "client",
            loadStrategy: "eager",
            actions: [
              {
                id: "act-login-1",
                name: "Sign In",
                event: "submit",
              },
            ],
          },
        ],
      },
    };

    store.addNode(newPageNode);

    // Wire to public-in handle of webapp
    const newEdgeId = `edge-${webAppNode.id}-public-in-${newPageId}-page-in`;
    store.addEdge({
      id: newEdgeId,
      source: webAppNode.id,
      sourceHandle: "public-in",
      target: newPageId,
      targetHandle: "page-in",
      type: "connection",
    });

    const updatedNodes = useBackendCanvasStore.getState().nodes;
    const updatedEdges = useBackendCanvasStore.getState().edges;

    // Verify WebPage node was added
    const createdPage = updatedNodes.find((n) => n.id === newPageId);
    expect(createdPage).toBeDefined();
    expect(createdPage?.data?.label).toBe("/login");
    expect(createdPage?.data?.path).toBe("/login");
    expect(createdPage?.data?.sections?.[0]?.name).toBe("Sign In Form");

    // Verify edge was added with public-in handle
    const createdEdge = updatedEdges.find((e) => e.id === newEdgeId);
    expect(createdEdge).toBeDefined();
    expect(createdEdge?.source).toBe("webapp-1");
    expect(createdEdge?.sourceHandle).toBe("public-in");
    expect(createdEdge?.target).toBe(newPageId);
    expect(createdEdge?.targetHandle).toBe("page-in");
  });

  it("creates a WebPageNode for dashboard and links to WebApp private zone", () => {
    const store = useBackendCanvasStore.getState();
    const webAppNode = store.nodes.find((n) => n.id === "webapp-1");
    expect(webAppNode).toBeDefined();

    const dashPageId = "webPage-dashboard-test";
    const dashPageNode: BackendNode = {
      id: dashPageId,
      type: "webPage",
      fractionalIndex: "a3",
      position: { x: 500, y: 260 },
      data: {
        label: "/dashboard",
        path: "/dashboard",
        appSlug: "my-web-app",
        description: "Authenticated user dashboard overview",
        useZoneDefault: true,
        sections: [
          {
            id: "sec-dash-1",
            name: "Dashboard Overview",
            renderMode: "server",
            loadStrategy: "eager",
            actions: [
              {
                id: "act-dash-1",
                name: "View Dashboard",
                event: "pageLoad",
              },
            ],
          },
        ],
      },
    };

    store.addNode(dashPageNode);

    // Wire to private-in handle of webapp
    const newEdgeId = `edge-${webAppNode!.id}-private-in-${dashPageId}-page-in`;
    store.addEdge({
      id: newEdgeId,
      source: webAppNode!.id,
      sourceHandle: "private-in",
      target: dashPageId,
      targetHandle: "page-in",
      type: "connection",
    });

    const updatedNodes = useBackendCanvasStore.getState().nodes;
    const updatedEdges = useBackendCanvasStore.getState().edges;

    const createdDash = updatedNodes.find((n) => n.id === dashPageId);
    expect(createdDash).toBeDefined();
    expect(createdDash?.data?.label).toBe("/dashboard");

    const createdEdge = updatedEdges.find((e) => e.id === newEdgeId);
    expect(createdEdge).toBeDefined();
    expect(createdEdge?.sourceHandle).toBe("private-in");
    expect(createdEdge?.targetHandle).toBe("page-in");
  });

  it("getConfiguredPages derives path from label and ignores stale legacy path", () => {
    // When a page had path: "/dashboard", but was renamed to label: "/c"
    const nodes: BackendNode[] = [
      {
        id: "webPage-renamed",
        type: "webPage",
        fractionalIndex: "a1",
        position: { x: 0, y: 0 },
        data: {
          label: "/c",
          path: "/dashboard", // Legacy stale path
        },
      },
    ];

    const pages = getConfiguredPages(nodes);
    expect(pages).toHaveLength(1);
    expect(pages[0]?.id).toBe("webPage-renamed");
    expect(pages[0]?.label).toBe("/c");
    expect(pages[0]?.path).toBe("/c"); // Must be /c, NOT /dashboard!
  });

  it("store.updateNode synchronizes path and cascades to referencing auth redirects on page rename", () => {
    const pageId = "webPage-dash-to-c";
    const authId = "auth-server-test";

    useBackendCanvasStore.setState({
      nodes: [
        {
          id: pageId,
          type: "webPage",
          fractionalIndex: "a1",
          position: { x: 0, y: 0 },
          data: {
            label: "/dashboard",
            path: "/dashboard",
          },
        },
        {
          id: authId,
          type: "auth",
          fractionalIndex: "a2",
          position: { x: 100, y: 100 },
          data: {
            label: "Auth Server",
            redirects: {
              signInRedirectUrl: "/dashboard",
              signInRedirectNodeId: pageId,
            },
          },
        },
      ],
      edges: [],
    });

    const store = useBackendCanvasStore.getState();

    // Rename page from /dashboard to /c
    store.updateNode(pageId, {
      data: {
        ...store.nodes.find((n) => n.id === pageId)!.data,
        label: "/c",
      },
    });

    const updatedNodes = useBackendCanvasStore.getState().nodes;
    const updatedPage = updatedNodes.find((n) => n.id === pageId);
    const updatedAuth = updatedNodes.find((n) => n.id === authId);

    // Page node paths should be updated
    expect(updatedPage?.data?.label).toBe("/c");
    expect(updatedPage?.data?.path).toBe("/c");
    expect(updatedPage?.data?.route).toBe("/c");
    expect(updatedPage?.data?.pageSlug).toBe("c");

    // Auth node redirects should be updated to new path
    expect(updatedAuth?.data?.redirects?.signInRedirectUrl).toBe("/c");
    expect(updatedAuth?.data?.redirects?.signInRedirectNodeId).toBe(pageId);
  });

  it("handlePageRename simulation updates node data and cascades auth redirects", () => {
    const pageId = "page-123";
    const authId = "auth-123";
    const ctx = {
      nodes: [
        {
          id: pageId,
          type: "webPage" as const,
          fractionalIndex: "a1",
          position: { x: 0, y: 0 },
          data: {
            label: "/dashboard",
            path: "/dashboard",
          },
        },
        {
          id: authId,
          type: "auth" as const,
          fractionalIndex: "a2",
          position: { x: 0, y: 0 },
          data: {
            label: "Auth",
            redirects: {
              signInRedirectUrl: "/dashboard",
              signInRedirectNodeId: pageId,
            },
          },
        },
      ],
      endpoints: [],
      events: [],
      edges: [],
    };

    const res = handlePageRename(ctx, {
      type: "pageRename",
      nodeId: pageId,
      oldLabel: "/dashboard",
      newLabel: "/c",
      onConfirm: () => { },
    });

    const simPage = res.nextNodes.find((n) => n.id === pageId);
    const simAuth = res.nextNodes.find((n) => n.id === authId);

    expect(simPage?.data?.label).toBe("/c");
    expect(simPage?.data?.path).toBe("/c");
    expect(simPage?.data?.pageSlug).toBe("c");
    expect(simAuth?.data?.redirects?.signInRedirectUrl).toBe("/c");
    expect(res.cascadeElements.some((e) => e.type === "auth")).toBe(true);
  });

  it("buildAuthPageTemplate scaffolds login & register with Zustand state_store, stateObjects, Better Auth action steps, componentBindings, and unmountCleanup", () => {
    const authNodeData = {
      redirects: {
        signInRedirectUrl: "/app",
        signUpRedirectUrl: "/onboarding",
      },
      providers: {
        emailPassword: { enabled: true },
        socialEnabled: true,
        oauth: [
          {
            id: "oa-google",
            provider: "google",
            clientIdEnv: "GOOGLE_CLIENT_ID",
            clientSecretEnv: "GOOGLE_CLIENT_SECRET",
          },
        ],
      },
    };

    const loginTpl = buildAuthPageTemplate({
      cleanPath: "/login",
      isProtected: false,
      pageKey: "signIn",
      redirects: authNodeData.redirects,
      authNodeData,
    });

    expect(loginTpl.isAuthPage).toBe(true);
    expect(loginTpl.stateStore).toBeDefined();
    expect(loginTpl.stateStore?.label).toBe("LoginFormStore");
    expect(loginTpl.stateStore?.storeName).toBe("LoginForm");
    expect(loginTpl.stateStore?.fields.map((f) => f.name)).toEqual(["email", "password"]);
    expect(loginTpl.unmountCleanup).toEqual({
      enabled: true,
      resetStoreIds: [loginTpl.stateStore!.id],
      resetFields: [],
    });

    const loginSec = loginTpl.sections[0]!;
    expect(loginSec.states).toEqual([]);
    expect(loginSec.stateObjects?.map((s) => s.name)).toEqual(["email", "password"]);
    expect(loginSec.stateObjects?.every((s) => s.storeId === loginTpl.stateStore!.id && s.storeName === "LoginFormStore")).toBe(true);
    expect(loginSec.actions.map((a) => a.name)).toEqual(["signInWithEmail", "signInWithGoogle"]);

    const signInAction = loginSec.actions[0]!;
    expect(signInAction.actionSteps?.[0]).toMatchObject({
      type: "auth",
      authOperation: "signInWithEmail",
      authEmailSource: {
        kind: "state_var",
        sourceType: "store",
        storeNodeId: loginTpl.stateStore!.id,
        storeName: "LoginFormStore",
        stateKey: "email",
      },
      authPasswordSource: {
        kind: "state_var",
        sourceType: "store",
        storeNodeId: loginTpl.stateStore!.id,
        storeName: "LoginFormStore",
        stateKey: "password",
      },
      authCallbackUrl: "/app",
      enableOnSuccess: true,
      enableOnError: true,
    });
    expect(signInAction.actionSteps?.[0]?.onSuccessSteps?.some((s) => s.type === "navigation" && s.targetRoute === "/app")).toBe(true);

    expect(loginSec.componentBindings).toHaveLength(2);
    expect(loginSec.componentBindings?.[0]?.elements?.map((e) => e.name)).toEqual([
      "EmailInput",
      "PasswordInput",
      "SignInButton",
    ]);
    expect(loginSec.componentBindings?.[0]?.elements?.[0]).toMatchObject({
      valueStateName: "email",
      valueStoreName: "LoginFormStore",
      valueSourceType: "store",
    });
    expect(loginSec.componentBindings?.[1]?.name).toBe("GoogleSignInButton");

    const loginParsed = webPageDataSchema.safeParse({
      label: loginTpl.pageLabel,
      path: "/login",
      isAuthPage: loginTpl.isAuthPage,
      unmountCleanup: loginTpl.unmountCleanup,
      sections: loginTpl.sections,
    });
    expect(loginParsed.success).toBe(true);

    const regTpl = buildAuthPageTemplate({
      cleanPath: "/register",
      isProtected: false,
      pageKey: "signUp",
      redirects: authNodeData.redirects,
      authNodeData,
    });

    expect(regTpl.stateStore).toBeDefined();
    expect(regTpl.stateStore?.label).toBe("RegisterFormStore");
    expect(regTpl.stateStore?.storeName).toBe("RegisterForm");
    expect(regTpl.stateStore?.fields.map((f) => f.name)).toEqual(["name", "email", "password"]);
    expect(regTpl.unmountCleanup).toEqual({
      enabled: true,
      resetStoreIds: [regTpl.stateStore!.id],
      resetFields: [],
    });

    const regSec = regTpl.sections[0]!;
    expect(regSec.states).toEqual([]);
    expect(regSec.stateObjects?.map((s) => s.name)).toEqual(["name", "email", "password"]);
    expect(regSec.actions[0]?.actionSteps?.[0]).toMatchObject({
      type: "auth",
      authOperation: "signUpWithEmail",
      authNameSource: {
        kind: "state_var",
        sourceType: "store",
        storeNodeId: regTpl.stateStore!.id,
        storeName: "RegisterFormStore",
        stateKey: "name",
      },
      authEmailSource: {
        kind: "state_var",
        sourceType: "store",
        storeNodeId: regTpl.stateStore!.id,
        storeName: "RegisterFormStore",
        stateKey: "email",
      },
      authPasswordSource: {
        kind: "state_var",
        sourceType: "store",
        storeNodeId: regTpl.stateStore!.id,
        storeName: "RegisterFormStore",
        stateKey: "password",
      },
      authCallbackUrl: "/onboarding",
    });
    expect(regSec.componentBindings?.[0]?.elements?.map((e) => e.name)).toEqual([
      "NameInput",
      "EmailInput",
      "PasswordInput",
      "SignUpButton",
    ]);

    const regParsed = webPageDataSchema.safeParse({
      label: regTpl.pageLabel,
      path: "/register",
      isAuthPage: regTpl.isAuthPage,
      unmountCleanup: regTpl.unmountCleanup,
      sections: regTpl.sections,
    });
    expect(regParsed.success).toBe(true);
  });

  it("useAuthPageCreation adds Zustand state_store nodes, field edges, and page unmountCleanup on canvas", () => {
    const webAppNode: BackendNode = {
      id: "webapp-auto-1",
      type: "webApp",
      fractionalIndex: "a0",
      position: { x: 100, y: 100 },
      data: {
        label: "My App",
        appSlug: "my-app",
        zones: [
          { id: "zone-public", handleId: "public-in", name: "Public", accessType: "public" },
          { id: "zone-private", handleId: "private-in", name: "Private", accessType: "protected" },
        ],
      },
    };
    const authNode: BackendNode = {
      id: "auth-auto-1",
      type: "auth",
      fractionalIndex: "a1",
      position: { x: -200, y: 100 },
      data: {
        label: "Auth Server",
        redirects: {
          signInPageUrl: "/login",
          signUpPageUrl: "/register",
          signInRedirectUrl: "/dashboard",
        },
      },
    };
    const authEdge: BackendEdge = {
      id: "edge-auth-webapp-auto",
      source: "auth-auto-1",
      target: "webapp-auto-1",
      type: "connection",
      fractionalIndex: "a0",
    };

    useBackendCanvasStore.setState({
      nodes: [webAppNode, authNode],
      edges: [authEdge],
    });

    const updateData = vi.fn();
    const { result } = renderHook(() =>
      useAuthPageCreation({
        allNodes: useBackendCanvasStore.getState().nodes,
        edges: useBackendCanvasStore.getState().edges,
        nodeId: "auth-auto-1",
        redirects: authNode.data.redirects!,
        updateData,
      }),
    );

    act(() => {
      result.current.handleCreateAllMissingAuthPages();
    });

    const nodes = useBackendCanvasStore.getState().nodes;
    const edges = useBackendCanvasStore.getState().edges;

    const loginPage = nodes.find((n) => n.type === "webPage" && n.data?.label === "/login");
    const registerPage = nodes.find((n) => n.type === "webPage" && n.data?.label === "/register");
    const loginStore = nodes.find((n) => n.type === "state_store" && n.data?.label === "LoginFormStore");
    const registerStore = nodes.find((n) => n.type === "state_store" && n.data?.label === "RegisterFormStore");

    expect(loginPage).toBeDefined();
    expect(registerPage).toBeDefined();
    expect(loginStore).toBeDefined();
    expect(registerStore).toBeDefined();

    expect(loginStore?.data?.targetWebAppId).toBe("webapp-auto-1");
    expect(loginStore?.data?.fields?.map((f) => f.name)).toEqual(["email", "password"]);
    expect(registerStore?.data?.fields?.map((f) => f.name)).toEqual(["name", "email", "password"]);

    expect(loginPage?.data?.unmountCleanup).toEqual({
      enabled: true,
      resetStoreIds: [loginStore!.id],
      resetFields: [],
    });
    expect(registerPage?.data?.unmountCleanup).toEqual({
      enabled: true,
      resetStoreIds: [registerStore!.id],
      resetFields: [],
    });

    // State subscription edges from store fields -> webPage section stateObjects
    const loginStateEdges = edges.filter(
      (e) => e.source === loginStore!.id && e.target === loginPage!.id && e.data?.isStateSubscription,
    );
    const registerStateEdges = edges.filter(
      (e) => e.source === registerStore!.id && e.target === registerPage!.id && e.data?.isStateSubscription,
    );
    expect(loginStateEdges).toHaveLength(2);
    expect(registerStateEdges).toHaveLength(3);
  });

  it("getMissingAuthRedirectRoutes reports missing configured routes and ignores unset ones when onlyConfigured is true", () => {
    const pages = getConfiguredPages([
      {
        id: "page-signup",
        type: "webPage",
        fractionalIndex: "a0",
        position: { x: 0, y: 0 },
        data: { label: "/signup", path: "/signup" },
      },
    ]);

    const allMissing = getMissingAuthRedirectRoutes(
      { signInPageUrl: "/signin", signUpPageUrl: "/signup" },
      pages,
    );
    expect(allMissing.map((m) => m.urlKey)).toEqual([
      "signInPageUrl",
      "signInRedirectUrl",
      "signUpRedirectUrl",
      "signOutRedirectUrl",
      "unauthorizedUrl",
      "pricingUrl",
    ]);

    const configuredMissing = getMissingAuthRedirectRoutes(
      { signInPageUrl: "/signin", signUpPageUrl: "/signup" },
      pages,
      { onlyConfigured: true },
    );
    expect(configuredMissing).toEqual([
      { urlKey: "signInPageUrl", label: "Sign-In Page", route: "/signin" },
    ]);
  });

  it("RedirectRouteSelector renders an error state with meaningful text when no canvas page matches and Canvas Node when matched", () => {
    const pages = getConfiguredPages([
      {
        id: "page-signup",
        type: "webPage",
        fractionalIndex: "a0",
        position: { x: 0, y: 0 },
        data: { label: "/signup", path: "/signup" },
      },
    ]);

    const { rerender } = render(
      React.createElement(RedirectRouteSelector, {
        label: "Sign-In / Login Page Path",
        value: "/signin",
        placeholder: "/login",
        configuredPages: pages,
        targetZoneType: "public",
        projectId: "proj-1",
        onChange: vi.fn(),
        onCreatePageNode: vi.fn(),
      }),
    );

    expect(screen.getByText("Page route not found")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      'Route "/signin" was not found on the canvas.',
    );

    rerender(
      React.createElement(RedirectRouteSelector, {
        label: "Sign-Up / Register Page Path",
        value: "/signup",
        nodeIdValue: "page-signup",
        placeholder: "/register",
        configuredPages: pages,
        targetZoneType: "public",
        projectId: "proj-1",
        onChange: vi.fn(),
        onCreatePageNode: vi.fn(),
      }),
    );

    expect(screen.queryByText("Page route not found")).toBeNull();
    expect(screen.getByText("Canvas Node")).toBeTruthy();
  });
});
