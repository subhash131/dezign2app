import { describe, expect, it } from "vitest";
import type { BackendNode } from "@/types/canvas";
import { serializeBackendCanvasForAI } from "../serializeCanvasForAI";
import {
  isPlanApprovalPrompt,
  parseAssistantMessageSegments,
} from "../aiMessageUtils";
import {
  extractPageSpecsFromCanvasNodes,
  parseRequirementsModel,
  serializeRequirementsModel,
} from "../requirementsUtils";

describe("serializeBackendCanvasForAI", () => {
  it("serializes modern Cluster 1-5 GraphView nodes, handles, and normalized endpoints", () => {
    const output = serializeBackendCanvasForAI(
      [
        {
          id: "webapp_1",
          type: "webApp",
          data: {
            label: "Portal",
            authMode: "better_auth",
            authNodeId: "auth_1",
            zones: [
              { id: "public", name: "Public", accessType: "public" },
              { id: "private", name: "Private", handleId: "private-in", accessType: "protected" },
            ],
          },
        },
        {
          id: "page_1",
          type: "webPage",
          data: {
            label: "Dashboard",
            compiledRoute: "/dashboard",
            zoneId: "private",
            isLayout: false,
            sections: [
              {
                id: "sec_1",
                name: "Orders",
                stateObjects: [{ id: "st_1", name: "orders", type: "Order[]" }],
                actions: [{ id: "act_1", name: "loadOrders", event: "onMount" }],
              },
            ],
          },
        },
        {
          id: "pay_1",
          type: "payments",
          data: { label: "Creem", provider: "creem" },
        },
        {
          id: "store_1",
          type: "state_store",
          data: {
            label: "Cart",
            storeName: "useCartStore",
            fields: [{ id: "f_1", name: "items", type: "string[]" }],
          },
        },
        {
          id: "svc_1",
          type: "service",
          data: { label: "Orders API" },
        },
        {
          id: "kafka_1",
          type: "kafka",
          data: {
            label: "Events",
            topics: [{ id: "t_1", name: "order.created" }],
          },
        },
      ],
      [
        {
          source: "webapp_1",
          target: "page_1",
          type: "connection",
          sourceHandle: "private-in",
          targetHandle: "page-in",
        },
      ],
      {
        endpoints: [
          {
            id: "ep_1",
            nodeId: "svc_1",
            type: "POST",
            name: "/api/orders",
          },
        ],
        events: [
          {
            id: "ev_1",
            nodeId: "svc_1",
            variant: "publish",
            name: "order.created",
          },
        ],
      },
    );

    expect(output).toContain(`handle="public-in"`);
    expect(output).toContain(`handle="private-in"`);
    expect(output).toContain(`in="section-state-in-sec_1-st_1"`);
    expect(output).toContain(`out="events-act_1"`);
    expect(output).toContain(`in="pageload-in-act_1"`);
    expect(output).toContain("injects-plugin-out");
    expect(output).toContain(`in="store-field-in-f_1", out="store-field-out-f_1"`);
    expect(output).toContain(`POST /api/orders id=ep_1 sourceHandle="endpoint-out-ep_1" targetHandle="endpoint-in-ep_1"`);
    expect(output).toContain(`in="topics:in:t_1", out="topics:out:t_1"`);
  });
});

describe("aiMessageUtils", () => {
  it("groups consecutive tool-call markdown lines into structured tool blocks without altering prose", () => {
    const content = [
      "Building your architecture now.",
      "",
      "*🔧 Tool used: `upsert_auth_node`*Auth Server: BetterAuth",
      "*🔧 Tool used: `upsert_web_app`*WebApp: SaaS Portal",
      "*🔧 Tool used: `upsert_web_page`*WebPage: Dashboard (/dashboard)",
      "",
      "Ready! Let me know if you want to approve and proceed to stage 2.",
    ].join("\n");

    const segments = parseAssistantMessageSegments(content);
    expect(segments).toHaveLength(3);
    expect(segments[0]).toEqual({ kind: "text", content: "Building your architecture now." });
    expect(segments[1]).toEqual({
      kind: "tools",
      items: [
        { name: "upsert_auth_node", summary: "Auth Server: BetterAuth", category: "auth" },
        { name: "upsert_web_app", summary: "WebApp: SaaS Portal", category: "gateway" },
        { name: "upsert_web_page", summary: "WebPage: Dashboard (/dashboard)", category: "gateway" },
      ],
    });
    expect(segments[2]).toEqual({
      kind: "text",
      content: "Ready! Let me know if you want to approve and proceed to stage 2.",
    });
    expect(isPlanApprovalPrompt(content)).toBe(true);
    expect(isPlanApprovalPrompt("Added PostgreSQL orders table.")).toBe(false);
  });
});

describe("requirementsUtils", () => {
  it("parses and serializes developer Page cards with role/org/payment gates and Scale NFRs cleanly", () => {
    const model = parseRequirementsModel({
      functional: [
        "[Page / | Landing | public] Hero banner and pricing preview",
        "[Page /admin | Admin Panel | role-gated: admin, support] Review audit logs",
        "[Page /team | Team Workspace | org-gated: owner, admin] Manage org members",
        "[Page /pro | Pro Reports | payment-gated: pro, enterprise] Export analytics",
        "Legacy behavior bullet",
      ],
      nonFunctional: ["Organizations / Multi-Tenant", "10k–100k DAU"],
    });

    expect(model.pages).toHaveLength(5);
    expect(model.pages[0]?.route).toBe("/");
    expect(model.pages[1]?.access).toBe("role-gated");
    expect(model.pages[1]?.accessTargets).toEqual(["admin", "support"]);
    expect(model.pages[2]?.access).toBe("org-gated");
    expect(model.pages[2]?.accessTargets).toEqual(["owner", "admin"]);
    expect(model.pages[3]?.access).toBe("payment-gated");
    expect(model.pages[3]?.accessTargets).toEqual(["pro", "enterprise"]);
    expect(model.pages[4]?.route).toBe("/app");

    const serialized = serializeRequirementsModel(model);
    expect(serialized.functional).toEqual([
      "[Page / | Landing | public] Hero banner and pricing preview",
      "[Page /admin | Admin Panel | role-gated: admin, support] Review audit logs",
      "[Page /team | Team Workspace | org-gated: owner, admin] Manage org members",
      "[Page /pro | Pro Reports | payment-gated: pro, enterprise] Export analytics",
      "[Page /app | Core App | private] Legacy behavior bullet",
    ]);
    expect(serialized.nonFunctional).toEqual(["Organizations / Multi-Tenant", "10k–100k DAU"]);
  });

  it("extracts page specs including roles, org roles, and plans from GraphView webPage nodes", () => {
    const nodes: BackendNode[] = [
      {
        id: "layout_1",
        type: "webPage",
        position: { x: 0, y: 0 },
        fractionalIndex: "a0",
        data: { label: "layout", isLayout: true, route: "/dashboard" },
      },
      {
        id: "page_1",
        type: "webPage",
        position: { x: 100, y: 0 },
        fractionalIndex: "a1",
        data: {
          label: "Orders",
          route: "/orders",
          accessType: "role-gated",
          allowedRoles: ["admin", "ops"],
          sections: [
            {
              id: "sec_1",
              name: "Orders Table",
              renderMode: "client",
              loadStrategy: "eager",
              stateObjects: [],
              componentBindings: [],
              actions: [
                {
                  id: "act_1",
                  name: "loadOrders",
                  event: "onMount",
                  actionSteps: [],
                },
              ],
            },
          ],
        },
      },
    ];

    const specs = extractPageSpecsFromCanvasNodes(nodes);
    expect(specs).toHaveLength(1);
    expect(specs[0]?.route).toBe("/orders");
    expect(specs[0]?.access).toBe("role-gated");
    expect(specs[0]?.accessTargets).toEqual(["admin", "ops"]);
    expect(specs[0]?.features).toEqual(["Orders Table: loadOrders"]);
  });
});
