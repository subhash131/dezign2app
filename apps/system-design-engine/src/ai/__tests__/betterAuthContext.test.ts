import { beforeEach, describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";

const mockStore = {
  nodes: new Map<string, Record<string, unknown>>(),
  edges: new Map<string, Record<string, unknown>>(),
  endpoints: new Map<string, Record<string, unknown>>(),
  events: new Map<string, Record<string, unknown>>(),
  identityProviders: new Map<string, Record<string, unknown>>(),
};

vi.mock("convex/browser", () => {
  class MockConvexHttpClient {
    setAuth(_token: string) { }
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
          mockStore.nodes.set(String(args.nodeId), {
            nodeId: args.nodeId,
            type: args.type,
            position: args.position,
            data: args.data,
          });
          return null;
        }
        case "canvas:patchNodeData": {
          const existing = mockStore.nodes.get(String(args.nodeId));
          if (existing) {
            existing.data = {
              ...((existing.data as Record<string, unknown>) || {}),
              ...((args.patch as Record<string, unknown>) || {}),
            };
          }
          return null;
        }
        case "canvas:removeBackendNode": {
          mockStore.nodes.delete(String(args.nodeId));
          return null;
        }
        case "canvas:upsertBackendEdge": {
          mockStore.edges.set(String(args.edgeId), {
            edgeId: args.edgeId,
            source: args.source,
            target: args.target,
            type: args.type,
            sourceHandle: args.sourceHandle,
            targetHandle: args.targetHandle,
            data: args.data,
          });
          return null;
        }
        case "canvas:removeBackendEdge": {
          mockStore.edges.delete(String(args.edgeId));
          return null;
        }
        case "canvas:upsertBackendEndpoint": {
          mockStore.endpoints.set(String(args.endpointId), {
            endpointId: args.endpointId,
            nodeId: args.nodeId,
            ...(args.data as Record<string, unknown>),
          });
          return null;
        }
        default:
          return null;
      }
    }
  }
  return { ConvexHttpClient: MockConvexHttpClient };
});

import {
  addWebPageActionTool,
  designWebAppAndPagesTool,
  upsertAuthNodeTool,
  upsertServiceEndpointTool,
  upsertServiceTool,
  upsertWebPageSectionTool,
  upsertWebPageTool,
} from "../tools";
import {
  isApiRoutePath,
  isBetterAuthBuiltinEndpointRoute,
} from "../tools/routeNaming";
import {
  normalizeUpsertWebPageSectionInput,
  upsertWebPageSectionBaseSchema,
} from "../tools/gateway-and-auth/web-page/sectionInputNormalization";
import {
  auditCanvasInvariants,
  filterAuditWarningsForDirectEdit,
} from "../agent/nodes/audit";
import {
  NEXTJS_BETTER_AUTH_ARCHITECTURE,
  PLATFORM_STACK_CAPABILITIES,
} from "../prompts";
import { FRONTEND_ACTION_STEP_KNOWLEDGE } from "../prompts/stepKnowledge";
import { SPECIALIST_CONFIGS } from "../agent/nodes/specialists";

const toolCfg = {
  configurable: {
    state: {
      projectId: "proj-auth-test",
      convexUrl: "https://mock.convex.cloud",
      messages: [],
    },
  },
};

describe("Next.js + Better Auth context and guardrails", () => {
  beforeEach(() => {
    mockStore.nodes.clear();
    mockStore.edges.clear();
    mockStore.endpoints.clear();
    mockStore.events.clear();
    mockStore.identityProviders.clear();
  });

  it("embeds Next.js + Better Auth catch-all route and client auth knowledge in prompts and specialists", () => {
    expect(NEXTJS_BETTER_AUTH_ARCHITECTURE).toContain("/api/auth/[...all]/route.ts");
    expect(NEXTJS_BETTER_AUTH_ARCHITECTURE).toContain("toNextJsHandler(auth)");
    expect(NEXTJS_BETTER_AUTH_ARCHITECTURE).toContain("lib/auth-client.ts");
    expect(NEXTJS_BETTER_AUTH_ARCHITECTURE).toContain("auth.api.getSession");
    expect(PLATFORM_STACK_CAPABILITIES).toContain("/api/auth/[...all]/route.ts");
    expect(FRONTEND_ACTION_STEP_KNOWLEDGE).toContain("toNextJsHandler(auth)");
    expect(SPECIALIST_CONFIGS.auth.systemPrompt).toContain("/api/auth/[...all]/route.ts");
    expect(SPECIALIST_CONFIGS.webPage.systemPrompt).toContain('type: "auth"');
    expect(SPECIALIST_CONFIGS.service.systemPrompt).toContain("/api/auth/[...all]");
  });

  it("detects /api/* page paths and redundant Better Auth built-in endpoints", () => {
    expect(isApiRoutePath("/api/auth/login")).toBe(true);
    expect(isApiRoutePath("/api/auth/register")).toBe(true);
    expect(isApiRoutePath("/api/auth/callback")).toBe(true);
    expect(isApiRoutePath("/api/auth/signout")).toBe(true);
    expect(isApiRoutePath("/api")).toBe(true);
    expect(isApiRoutePath("/auth/login")).toBe(false);
    expect(isApiRoutePath("/login")).toBe(false);

    expect(isBetterAuthBuiltinEndpointRoute("/api/auth/login")).toBe(true);
    expect(isBetterAuthBuiltinEndpointRoute("/api/auth/register")).toBe(true);
    expect(isBetterAuthBuiltinEndpointRoute("/api/auth/signup")).toBe(true);
    expect(isBetterAuthBuiltinEndpointRoute("/api/auth/signout")).toBe(true);
    expect(isBetterAuthBuiltinEndpointRoute("/api/auth/callback")).toBe(true);
    expect(isBetterAuthBuiltinEndpointRoute("/api/auth/session")).toBe(true);
    expect(isBetterAuthBuiltinEndpointRoute("/auth/login")).toBe(true);
    expect(isBetterAuthBuiltinEndpointRoute("/api/orders")).toBe(false);
    expect(isBetterAuthBuiltinEndpointRoute("/conversations")).toBe(false);
  });

  it("rejects creating /api/* routes as WebPage nodes in upsert_web_page and design_web_app_and_pages", async () => {
    const singleRes = JSON.parse(
      await upsertWebPageTool.invoke(
        {
          label: "/api/auth/register",
          route: "/api/auth/register",
          accessType: "public",
        },
        toolCfg,
      ),
    );
    expect(singleRes.ok).toBe(false);
    expect(singleRes.error).toBe("invalid_page_route_api");

    const bundleRes = JSON.parse(
      await designWebAppAndPagesTool.invoke(
        {
          appName: "My App",
          securityPosture: "hybrid",
          pages: [
            { route: "/", accessType: "public" },
            { route: "/auth/login", accessType: "public" },
            { route: "/api/auth/login", accessType: "public" },
            { route: "/api/auth/callback", accessType: "public" },
          ],
        },
        toolCfg,
      ),
    );
    expect(bundleRes.ok).toBe(false);
    expect(bundleRes.error).toBe("invalid_page_route_api");
    expect(bundleRes.message).toContain("/api/auth/login");
    expect(bundleRes.message).toContain("/api/auth/callback");
    expect(
      Array.from(mockStore.nodes.values()).filter((n) => n.type === "webPage"),
    ).toHaveLength(0);
  });

  it("rejects creating redundant Better Auth endpoints on ServiceNode when Better Auth AuthNode exists", async () => {
    await upsertAuthNodeTool.invoke({ label: "BetterAuth" }, toolCfg);
    const svcRes = JSON.parse(
      await upsertServiceTool.invoke({ label: "API Server" }, toolCfg),
    );
    const serviceNodeId = svcRes.nodeId as string;

    const redundantRes = JSON.parse(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId,
          method: "POST",
          route: "/api/auth/login",
          summary: "Custom login wrapper",
        },
        toolCfg,
      ),
    );
    expect(redundantRes.ok).toBe(false);
    expect(redundantRes.error).toBe("redundant_better_auth_endpoint");

    const domainRes = JSON.parse(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId,
          method: "GET",
          route: "/api/orders",
          requireAuth: true,
          pipelineSteps: [
            { name: "Verify Auth", type: "auth_verify" },
            { name: "Return", type: "return_response", statusCode: 200 },
          ],
        },
        toolCfg,
      ),
    );
    expect(domainRes.ok).toBe(true);
    expect(domainRes.route).toBe("/api/orders");
  });

  it("normalizes and enriches Better Auth type='auth' steps in upsert_web_page_section and add_web_page_action", async () => {
    await upsertAuthNodeTool.invoke({ label: "BetterAuth" }, toolCfg);
    const pageRes = JSON.parse(
      await upsertWebPageTool.invoke(
        {
          label: "/auth/login",
          route: "/auth/login",
          accessType: "public",
        },
        toolCfg,
      ),
    );
    const dashRes = JSON.parse(
      await upsertWebPageTool.invoke(
        {
          label: "/dashboard",
          route: "/dashboard",
          accessType: "private",
        },
        toolCfg,
      ),
    );

    const normalized = normalizeUpsertWebPageSectionInput({
      webPageNodeId: pageRes.nodeId,
      name: "Login Form",
      actions: [
        {
          name: "handleLogin",
          event: "submit",
          actionSteps: [
            {
              type: "better_auth",
              authOperation: "signInWithEmail",
              authEmailSource: "email",
              authPasswordSource: { kind: "state_var", stateKey: "password" },
              onSuccessSteps: [{ type: "navigation", targetRoute: "/dashboard" }],
              onErrorSteps: [{ type: "notification", notifyMessage: "Invalid login" }],
            },
          ],
        },
      ],
    });

    const parsedSectionInput = upsertWebPageSectionBaseSchema.parse(normalized);
    const sectionRes = JSON.parse(
      await upsertWebPageSectionTool.invoke(parsedSectionInput, toolCfg),
    );
    expect(sectionRes.ok).toBe(true);

    const loginPage = mockStore.nodes.get(pageRes.nodeId as string);
    const sections = (loginPage?.data as { sections?: Array<Record<string, unknown>> })?.sections ?? [];
    const actions = (sections[0]?.actions as Array<Record<string, unknown>>) ?? [];
    const step = ((actions[0]?.actionSteps as Array<Record<string, unknown>>) ?? [])[0]!;
    expect(step.type).toBe("auth");
    expect(step.authOperation).toBe("signInWithEmail");
    expect(step.enableOnSuccess).toBe(true);
    expect(step.enableOnError).toBe(true);
    expect((step.onSuccessSteps as Array<Record<string, unknown>>)[0]?.targetPageId).toBe(
      dashRes.nodeId,
    );
    expect((step.onErrorSteps as Array<Record<string, unknown>>)[0]?.notifyLevel).toBe("info");

    const addActionRes = JSON.parse(
      await addWebPageActionTool.invoke(
        {
          webPageNodeId: dashRes.nodeId,
          actionName: "handleSignOut",
          event: "click",
          buttonLabel: "Sign Out",
          authOperation: "signOut",
        },
        toolCfg,
      ),
    );
    expect(addActionRes.ok).toBe(true);
    const dashPage = mockStore.nodes.get(dashRes.nodeId as string);
    const dashSec = ((dashPage?.data as { sections?: Array<Record<string, unknown>> })?.sections ?? [])[0]!;
    const dashAction = ((dashSec.actions as Array<Record<string, unknown>>) ?? []).find(
      (a) => a.name === "handleSignOut",
    )!;
    expect(((dashAction.actionSteps as Array<Record<string, unknown>>) ?? [])[0]?.type).toBe("auth");
    expect(
      ((dashAction.actionSteps as Array<Record<string, unknown>>) ?? [])[0]?.authOperation,
    ).toBe("signOut");
  });

  it("audits existing /api/* WebPage nodes and redundant Better Auth Service endpoints", () => {
    const warnings = auditCanvasInvariants({
      rawNodes: [
        {
          nodeId: "auth-1",
          type: "auth",
          position: { x: 0, y: 0 },
          data: {
            label: "BetterAuth",
            framework: "better_auth",
            tableMappings: { userEntityId: "ent-user" },
          },
        },
        {
          nodeId: "webapp-1",
          type: "webApp",
          position: { x: 200, y: 0 },
          data: {
            label: "Web App",
            authNodeId: "auth-1",
            zones: [{ id: "public", name: "Public", handleId: "public-in", accessType: "public" }],
          },
        },
        {
          nodeId: "page-api-login",
          type: "webPage",
          position: { x: 400, y: 0 },
          data: {
            label: "/api/auth/login",
            route: "/api/auth/login",
            accessType: "public",
          },
        },
        {
          nodeId: "svc-1",
          type: "service",
          position: { x: 400, y: 200 },
          data: { label: "API Server", port: "3001" },
        },
      ],
      rawEdges: [
        {
          edgeId: "e-auth",
          source: "auth-1",
          target: "webapp-1",
          type: "connection",
          sourceHandle: "auth-out",
          targetHandle: "auth-in",
        },
        {
          edgeId: "e-page",
          source: "webapp-1",
          target: "page-api-login",
          type: "connection",
          sourceHandle: "public-in",
          targetHandle: "page-in",
        },
      ],
      endpoints: [
        {
          id: "ep-auth-reg",
          nodeId: "svc-1",
          name: "/api/auth/register",
          type: "POST",
          pipelineSteps: [],
        },
      ],
      events: [],
      identityProviders: [],
      testCases: [],
    });

    expect(warnings.some((w) => w.includes('uses an `/api/*` path'))).toBe(true);
    expect(warnings.some((w) => w.includes("duplicates Better Auth's built-in"))).toBe(true);

    const directFiltered = filterAuditWarningsForDirectEdit(warnings, {
      isWebPageOrAuthEdit: false,
    });
    expect(directFiltered.some((w) => w.includes('uses an `/api/*` path'))).toBe(true);
    expect(directFiltered.some((w) => w.includes("duplicates Better Auth's built-in"))).toBe(true);
  });
});
