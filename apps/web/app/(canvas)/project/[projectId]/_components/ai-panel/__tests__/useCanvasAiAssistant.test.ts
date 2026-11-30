import { describe, expect, it } from "vitest";
import { serializeBackendCanvasForAI } from "../serializeCanvasForAI";
import {
  isPlanApprovalPrompt,
  parseAssistantMessageSegments,
} from "../aiMessageUtils";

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
