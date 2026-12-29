import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";
import React from "react";
import { render, act, screen } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import { ArchitectureView } from "../../../../../ArchitectureView";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { BackendNode, BackendEdge } from "@/types/canvas";
import { saveLocalEnvVariable } from "@/lib/utils/localEnvSync";

vi.mock("sonner", () => ({
  toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

vi.mock("next/navigation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/navigation")>();
  return {
    ...actual,
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
    useParams: () => ({ projectId: "proj-1" }),
  };
});

vi.mock("../../../../../ArchitectureView/TopToolbarPanel", () => ({
  TopToolbarPanel: () => null,
}));

vi.mock("../../../../../ArchitectureView/TestCaseDialogs", () => ({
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
  Object.defineProperty(window, "localStorage", {
    value: storageMock,
    configurable: true,
  });
  Object.defineProperty(globalThis, "localStorage", {
    value: storageMock,
    configurable: true,
  });

  if (typeof window.DOMMatrixReadOnly === "undefined") {
    Object.defineProperty(window, "DOMMatrixReadOnly", {
      value: class DOMMatrixReadOnly {
        m41 = 0;
        m42 = 0;
        a = 1;
        b = 0;
        c = 0;
        d = 1;
        e = 0;
        f = 0;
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
  global.ResizeObserver = class ResizeObserver {
    private cb: ResizeObserverCallback;
    constructor(cb: ResizeObserverCallback) {
      this.cb = cb;
    }
    observe(target: Element) {
      const entry: ResizeObserverEntry = {
        target,
        contentRect: {
          width: 320,
          height: 240,
          top: 0,
          left: 0,
          bottom: 240,
          right: 320,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        },
        borderBoxSize: [{ blockSize: 240, inlineSize: 320 }],
        contentBoxSize: [{ blockSize: 240, inlineSize: 320 }],
        devicePixelContentBoxSize: [{ blockSize: 240, inlineSize: 320 }],
      };
      this.cb([entry], this);
    }
    unobserve() {}
    disconnect() {}
  };
});

describe("ArchitectureView + AuthNode", () => {
  const authNode: BackendNode = {
    id: "auth-1",
    type: "auth",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "BetterAuth",
      framework: "better_auth",
      version: "v1.4",
    },
  };

  beforeEach(() => {
    window.localStorage.clear();
    useBackendCanvasStore.setState({
      projectId: "proj-1",
      nodes: [authNode],
      edges: [],
      endpoints: [],
      events: [],
      identityProviders: [],
      activeConfigItem: null,
      focusNodeRequest: null,
      highlightedNodeId: null,
    });
  });

  it("renders ArchitectureView with AuthNode inside StrictMode without Maximum update depth exceeded", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error");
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
      await new Promise((r) => setTimeout(r, 200));
    });

    const errors = consoleErrorSpy.mock.calls.map((c) => c.map(String).join(" "));
    consoleErrorSpy.mockRestore();
    expect(errors.filter((e) => e.includes("Maximum update depth"))).toEqual([]);
  });

  it("renders ArchitectureView with AuthNode connected to WebApp/Service/Database without Maximum update depth exceeded", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error");
    const nodes: BackendNode[] = [
      authNode,
      {
        id: "webapp-1",
        type: "webApp",
        position: { x: 400, y: 0 },
        fractionalIndex: "a1",
        data: { label: "WebApp", authNodeId: "auth-1" },
      },
      {
        id: "svc-1",
        type: "service",
        position: { x: 800, y: 0 },
        fractionalIndex: "a2",
        data: { label: "DemoService", port: "8080" },
      },
    ];
    const edges: BackendEdge[] = [
      {
        id: "e-auth-web",
        source: "auth-1",
        target: "webapp-1",
        sourceHandle: "auth-out",
        type: "connection",
        fractionalIndex: "a0",
      },
    ];
    useBackendCanvasStore.setState({
      nodes,
      edges,
      activeConfigItem: { type: "auth", id: "auth-1", nodeId: "auth-1" },
    });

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
      await new Promise((r) => setTimeout(r, 200));
    });

    const errors = consoleErrorSpy.mock.calls.map((c) => c.map(String).join(" "));
    consoleErrorSpy.mockRestore();
    expect(errors.filter((e) => e.includes("Maximum update depth"))).toEqual([]);
  });

  it("does not throw Maximum update depth exceeded when AuthNode data updates repeatedly across 60 renders", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error");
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
      for (let i = 0; i < 60; i++) {
        useBackendCanvasStore.getState().updateNode("auth-1", {
          data: {
            label: `BetterAuth ${i}`,
            framework: "better_auth",
            version: "v1.4",
          },
        });
      }
      await new Promise((r) => setTimeout(r, 50));
    });

    const errors = consoleErrorSpy.mock.calls.map((c) => c.map(String).join(" "));
    consoleErrorSpy.mockRestore();
    expect(errors.filter((e) => e.includes("Maximum update depth"))).toEqual([]);
  });

  it("auto-adds BETTER_AUTH_SECRET on AuthNode and shows an error when empty until configured", async () => {
    render(
      <div style={{ width: 1200, height: 800 }}>
        <ReactFlowProvider>
          <ArchitectureView projectId="proj-1" projectName="Demo" />
        </ReactFlowProvider>
      </div>,
    );

    await act(async () => {
      await new Promise((r) => setTimeout(r, 100));
    });

    const updatedAuth = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "auth-1");
    expect(
      updatedAuth?.data?.envVars?.some((v) => v.name === "BETTER_AUTH_SECRET"),
    ).toBe(true);
    expect(
      screen
        .getAllByRole("alert", { hidden: true })
        .some((el) => el.textContent?.includes("BETTER_AUTH_SECRET")),
    ).toBe(true);

    await act(async () => {
      await saveLocalEnvVariable("BETTER_AUTH_SECRET", "super-secret-32-character-key-123456");
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(
      screen
        .queryAllByRole("alert", { hidden: true })
        .some((el) => el.textContent?.includes("BETTER_AUTH_SECRET")),
    ).toBe(false);
  });

  it("shows an error on AuthNode when email verification or other email features are enabled without a connected Email node, and clears it when connected", async () => {
    await saveLocalEnvVariable("BETTER_AUTH_SECRET", "super-secret-32-character-key-123456");

    useBackendCanvasStore.setState({
      nodes: [
        {
          id: "auth-1",
          type: "auth",
          position: { x: 0, y: 0 },
          fractionalIndex: "a0",
          data: {
            label: "BetterAuth",
            framework: "better_auth",
            version: "v1.4",
            providers: {
              emailPassword: {
                enabled: true,
                requireVerification: true,
                minLength: 8,
              },
              magicLink: true,
            },
            plugins: ["bearer", "admin", "organization", "emailOtp"],
            organization: {
              enabled: true,
              invitations: true,
              invitationsConfig: { deliveryMethod: "email" },
            },
          },
        },
      ],
      edges: [],
    });

    render(
      <div style={{ width: 1200, height: 800 }}>
        <ReactFlowProvider>
          <ArchitectureView projectId="proj-1" projectName="Demo" />
        </ReactFlowProvider>
      </div>,
    );

    await act(async () => {
      await new Promise((r) => setTimeout(r, 100));
    });

    const missingEmailAlert = screen
      .getAllByRole("alert", { hidden: true })
      .find((el) => el.textContent?.includes("Email provider required"));
    expect(missingEmailAlert).toBeDefined();
    expect(missingEmailAlert?.textContent).toContain("Email Verification");
    expect(missingEmailAlert?.textContent).toContain("Magic Link");
    expect(missingEmailAlert?.textContent).toContain("Email OTP");
    expect(missingEmailAlert?.textContent).toContain("Org Invitations");

    // Connect an Email node via email-plugin-in handle -> error disappears
    await act(async () => {
      useBackendCanvasStore.setState((s) => ({
        nodes: [
          ...s.nodes,
          {
            id: "email-1",
            type: "email",
            position: { x: -350, y: 0 },
            fractionalIndex: "a1",
            data: { label: "Resend Email" },
          },
        ],
        edges: [
          {
            id: "e-email-auth",
            source: "email-1",
            target: "auth-1",
            sourceHandle: "injects-plugin-out",
            targetHandle: "email-plugin-in",
            type: "connection",
            fractionalIndex: "a0",
          },
        ],
      }));
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(
      screen
        .queryAllByRole("alert", { hidden: true })
        .some((el) => el.textContent?.includes("Email provider required")),
    ).toBe(false);

    // Disconnecting the Email node brings the error back even if data.emailPlugin was present
    await act(async () => {
      useBackendCanvasStore.setState((s) => ({
        nodes: s.nodes.map((n) =>
          n.id === "auth-1"
            ? {
                ...n,
                data: {
                  ...n.data,
                  emailPlugin: { provider: "resend" },
                },
              }
            : n,
        ),
        edges: [],
      }));
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(
      screen
        .getAllByRole("alert", { hidden: true })
        .some((el) => el.textContent?.includes("Email provider required")),
    ).toBe(true);
  });

  it("does not show an email error when org invitations use link-only delivery or no email features are enabled", async () => {
    await saveLocalEnvVariable("BETTER_AUTH_SECRET", "super-secret-32-character-key-123456");

    useBackendCanvasStore.setState({
      nodes: [
        {
          id: "auth-1",
          type: "auth",
          position: { x: 0, y: 0 },
          fractionalIndex: "a0",
          data: {
            label: "BetterAuth",
            framework: "better_auth",
            version: "v1.4",
            providers: {
              emailPassword: {
                enabled: true,
                requireVerification: false,
                minLength: 8,
              },
            },
            plugins: ["bearer", "admin", "organization"],
            organization: {
              enabled: true,
              invitations: true,
              invitationsConfig: { deliveryMethod: "link" },
            },
          },
        },
      ],
      edges: [],
    });

    render(
      <div style={{ width: 1200, height: 800 }}>
        <ReactFlowProvider>
          <ArchitectureView projectId="proj-1" projectName="Demo" />
        </ReactFlowProvider>
      </div>,
    );

    await act(async () => {
      await new Promise((r) => setTimeout(r, 100));
    });

    expect(
      screen
        .queryAllByRole("alert", { hidden: true })
        .some((el) => el.textContent?.includes("Email provider required")),
    ).toBe(false);
  });

  it("shows a 'Page route not found' error on AuthNode when configured redirects have no matching canvas page, and clears it when pages exist", async () => {
    await saveLocalEnvVariable("BETTER_AUTH_SECRET", "super-secret-32-character-key-123456");

    useBackendCanvasStore.setState({
      nodes: [
        {
          id: "auth-1",
          type: "auth",
          position: { x: 0, y: 0 },
          fractionalIndex: "a0",
          data: {
            label: "BetterAuth",
            framework: "better_auth",
            version: "v1.4",
            redirects: {
              signInPageUrl: "/signin",
              signUpPageUrl: "/signup",
            },
          },
        },
        {
          id: "page-signup",
          type: "webPage",
          position: { x: 400, y: 0 },
          fractionalIndex: "a1",
          data: { label: "/signup", path: "/signup" },
        },
      ],
      edges: [],
    });

    render(
      <div style={{ width: 1200, height: 800 }}>
        <ReactFlowProvider>
          <ArchitectureView projectId="proj-1" projectName="Demo" />
        </ReactFlowProvider>
      </div>,
    );

    await act(async () => {
      await new Promise((r) => setTimeout(r, 100));
    });

    const routeAlert = screen
      .getAllByRole("alert", { hidden: true })
      .find((el) => el.textContent?.includes("Page route not found"));
    expect(routeAlert).toBeDefined();
    expect(routeAlert?.textContent).toContain("Sign-In Page (/signin)");
    expect(routeAlert?.textContent).not.toContain("/signup");

    // Add matching /signin canvas page -> error disappears
    await act(async () => {
      useBackendCanvasStore.setState((s) => ({
        nodes: [
          ...s.nodes,
          {
            id: "page-signin",
            type: "webPage",
            position: { x: 400, y: 180 },
            fractionalIndex: "a2",
            data: { label: "/signin", path: "/signin" },
          },
        ],
      }));
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(
      screen
        .queryAllByRole("alert", { hidden: true })
        .some((el) => el.textContent?.includes("Page route not found")),
    ).toBe(false);
  });
});
