import { getFunctionName } from "convex/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockStore = {
  nodes: new Map<string, Record<string, unknown>>(),
  edges: new Map<string, Record<string, unknown>>(),
  endpoints: new Map<string, Record<string, unknown>>(),
  events: new Map<string, Record<string, unknown>>(),
  identityProviders: new Map<string, Record<string, unknown>>(),
};

vi.mock("convex/browser", () => {
  class MockConvexHttpClient {
    setAuth(_token: string) {}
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
          const key = `${args.nodeId}::${args.endpointId}`;
          const epData = (args.data as Record<string, unknown>) || {};
          mockStore.endpoints.set(key, {
            ...epData,
            id: args.endpointId,
            nodeId: args.nodeId,
          });
          return null;
        }
        case "canvas:upsertBackendEvent": {
          const key = `${args.nodeId}::${args.variant}::${args.eventId}`;
          const evData = (args.data as Record<string, unknown>) || {};
          mockStore.events.set(key, {
            ...evData,
            id: args.eventId,
            nodeId: args.nodeId,
            variant: args.variant,
          });
          return null;
        }
        default:
          throw new Error(`Unexpected mutation in mock: ${name}`);
      }
    }
  }
  return { ConvexHttpClient: MockConvexHttpClient };
});

import { SPECIALIST_CONFIGS } from "../agent/nodes/specialists";
import {
  ALL_EDGE_TOOLS,
  EDGE_TOOL_REGISTRY,
  TYPED_EDGE_TOOLS,
  allTools,
  connectActionFlowEdgeTool,
  connectDatabaseEdgeTool,
  connectEmailEdgeTool,
  connectForeignKeyEdgeTool,
  connectIdentityEdgeTool,
  connectLangGraphEdgeTool,
  connectMessagingEdgeTool,
  connectPaymentsEdgeTool,
  connectServiceCallEdgeTool,
  connectStateStoreEdgeTool,
  connectStorageEdgeTool,
  connectTypeReferenceEdgeTool,
  connectWebSocketEdgeTool,
  formatEdgeToolLog,
  getEdgeToolMetadata,
  selectToolsForPlanStatus,
} from "../tools";
import { formatToolCallLog } from "../utils";

const RUN_CONFIG = {
  configurable: {
    state: {
      projectId: "proj_edge_test",
      convexUrl: "https://mock.convex.cloud",
      token: "tok_test",
    },
  },
};

function parseResult(raw: unknown): Record<string, unknown> {
  return JSON.parse(String(raw)) as Record<string, unknown>;
}

describe("schema-typed extensible edge tools", () => {
  beforeEach(() => {
    mockStore.nodes.clear();
    mockStore.edges.clear();
    mockStore.endpoints.clear();
    mockStore.events.clear();
    mockStore.identityProviders.clear();
  });

  it("registers all typed edge tools in registry, allTools, plan phases, specialist config, and log formatting", () => {
    expect(TYPED_EDGE_TOOLS.length).toBe(EDGE_TOOL_REGISTRY.size);
    expect(TYPED_EDGE_TOOLS.length).toBeGreaterThanOrEqual(14);
    expect(getEdgeToolMetadata("connect_foreign_key_edge")?.kind).toBe("foreign_key");
    expect(getEdgeToolMetadata("connect_langgraph_edge")?.edgeTypes).toContain("connection");

    const allNames = new Set(allTools.map((t) => t.name));
    const specialistNames = new Set(SPECIALIST_CONFIGS.edgeWiring.tools.map((t) => t.name));
    const wirePhaseNames = new Set(selectToolsForPlanStatus("nodes_approved").map((t) => t.name));
    const schemaPhaseNames = new Set(selectToolsForPlanStatus("approved").map((t) => t.name));

    for (const toolItem of ALL_EDGE_TOOLS) {
      expect(allNames.has(toolItem.name)).toBe(true);
      expect(specialistNames.has(toolItem.name)).toBe(true);
      expect(wirePhaseNames.has(toolItem.name)).toBe(true);
    }

    expect(schemaPhaseNames.has("connect_foreign_key_edge")).toBe(true);
    expect(schemaPhaseNames.has("connect_database_edge")).toBe(true);
    expect(schemaPhaseNames.has("connect_type_reference_edge")).toBe(true);

    expect(
      formatToolCallLog("connect_langgraph_edge", {
        sourceNodeId: "svc-1",
        targetNodeId: "lg-1",
        sourceHandle: "endpoint-out-ep-1",
        targetHandle: "langgraph-in",
      }),
    ).toBe("connect_langgraph_edge: svc-1 : endpoint-out-ep-1 -> langgraph-in : lg-1");

    expect(
      formatEdgeToolLog("connect_foreign_key_edge", {
        sourceNodeId: "ent-users",
        targetNodeId: "ent-orders",
        sourceCardinality: "1",
        targetCardinality: "N",
      }),
    ).toBe("Foreign Key: ent-users -> ent-orders (1:N)");
  });

  it("wires foreign-key edges by column names, syncs FK references, rejects self-loops, and upserts cardinality", async () => {
    mockStore.nodes.set("ent-users", {
      nodeId: "ent-users",
      type: "entity",
      position: { x: 0, y: 0 },
      data: {
        label: "Users",
        tableName: "users",
        columns: [{ name: "id", type: "uuid", isPrimaryKey: true }],
      },
    });
    mockStore.nodes.set("ent-orders", {
      nodeId: "ent-orders",
      type: "entity",
      position: { x: 300, y: 0 },
      data: {
        label: "Orders",
        tableName: "orders",
        columns: [
          { name: "id", type: "uuid", isPrimaryKey: true },
          { name: "userId", type: "uuid" },
        ],
      },
    });

    const selfErr = parseResult(
      await connectForeignKeyEdgeTool.invoke(
        { sourceNodeId: "ent-users", targetNodeId: "ent-users" },
        RUN_CONFIG,
      ),
    );
    expect(selfErr.ok).toBe(false);

    const created = parseResult(
      await connectForeignKeyEdgeTool.invoke(
        {
          sourceNodeId: "ent-users",
          targetNodeId: "ent-orders",
          sourceColumnName: "id",
          targetColumnName: "userId",
          sourceCardinality: "1",
          targetCardinality: "N",
          label: "belongs to user",
        },
        RUN_CONFIG,
      ),
    );
    expect(created.ok).toBe(true);
    expect(created.updated).toBe(false);
    expect(created.edgeType).toBe("foreign-key");
    expect(created.sourceHandle).toBe("source-0");
    expect(created.targetHandle).toBe("target-1");

    const ordersCols = (
      mockStore.nodes.get("ent-orders")?.data as {
        columns: Array<{ name: string; isForeignKey?: boolean; references?: { table: string; column: string } }>;
      }
    ).columns;
    expect(ordersCols[1]?.isForeignKey).toBe(true);
    expect(ordersCols[1]?.references).toEqual({ table: "users", column: "id" });

    // Upsert updated cardinality on the existing edge without creating a duplicate edge
    const updated = parseResult(
      await connectForeignKeyEdgeTool.invoke(
        {
          sourceNodeId: "ent-users",
          targetNodeId: "ent-orders",
          sourceHandle: "source-0",
          targetHandle: "target-1",
          sourceCardinality: "1",
          targetCardinality: "1",
          label: "one-to-one user profile",
        },
        RUN_CONFIG,
      ),
    );
    expect(updated.ok).toBe(true);
    expect(updated.updated).toBe(true);
    expect(updated.edgeId).toBe(created.edgeId);
    expect(mockStore.edges.size).toBe(1);
    expect(
      (mockStore.edges.get(String(created.edgeId))?.data as { targetCardinality?: string })
        ?.targetCardinality,
    ).toBe("1");
  });

  it("enforces DB engine compatibility on connect_database_edge and syncs databaseId", async () => {
    mockStore.nodes.set("db-pg", {
      nodeId: "db-pg",
      type: "database",
      position: { x: 0, y: 0 },
      data: { label: "Postgres", dbEngine: "postgres" },
    });
    mockStore.nodes.set("ent-users", {
      nodeId: "ent-users",
      type: "entity",
      position: { x: 0, y: 200 },
      data: { label: "Users", tableName: "users", columns: [] },
    });
    mockStore.nodes.set("rschema-1", {
      nodeId: "rschema-1",
      type: "redis_schema",
      position: { x: 200, y: 200 },
      data: { label: "SessionCache", columns: [] },
    });

    const mismatch = parseResult(
      await connectDatabaseEdgeTool.invoke(
        { sourceNodeId: "db-pg", targetNodeId: "rschema-1" },
        RUN_CONFIG,
      ),
    );
    expect(mismatch.ok).toBe(false);
    expect(String(mismatch.message)).toContain("Redis");

    const okRes = parseResult(
      await connectDatabaseEdgeTool.invoke(
        { sourceNodeId: "db-pg", targetNodeId: "ent-users" },
        RUN_CONFIG,
      ),
    );
    expect(okRes.ok).toBe(true);
    expect(okRes.edgeType).toBe("database-connection");
    expect((mockStore.nodes.get("ent-users")?.data as { databaseId?: string })?.databaseId).toBe(
      "db-pg",
    );
  });

  it("wires and upserts identity, messaging, langgraph, websocket, state_store, type_reference, storage, payments, email, action_flow, and service_call edges", async () => {
    mockStore.nodes.set("auth-1", {
      nodeId: "auth-1",
      type: "auth",
      position: { x: 0, y: 0 },
      data: { label: "Auth" },
    });
    mockStore.nodes.set("webapp-1", {
      nodeId: "webapp-1",
      type: "webApp",
      position: { x: 200, y: 0 },
      data: { label: "WebApp", zones: [{ id: "public", handleId: "public-in", name: "Public", accessType: "public" }] },
    });
    const idRes = parseResult(
      await connectIdentityEdgeTool.invoke(
        {
          sourceNodeId: "auth-1",
          targetNodeId: "webapp-1",
          protocol: "oidc",
          grantType: "authorization_code",
          pkce: true,
          scopes: ["openid", "profile"],
        },
        RUN_CONFIG,
      ),
    );
    expect(idRes.ok).toBe(true);
    expect(idRes.edgeType).toBe("identity-connection");
    const idUpsert = parseResult(
      await connectIdentityEdgeTool.invoke(
        {
          sourceNodeId: "auth-1",
          targetNodeId: "webapp-1",
          scopes: ["openid", "profile", "email"],
        },
        RUN_CONFIG,
      ),
    );
    expect(idUpsert.updated).toBe(true);
    expect(
      (mockStore.edges.get(String(idRes.edgeId))?.data as { scopes?: string[] })?.scopes,
    ).toEqual(["openid", "profile", "email"]);

    // Messaging: reject singular topic:in:, resolve resourceName
    mockStore.nodes.set("svc-1", {
      nodeId: "svc-1",
      type: "service",
      position: { x: 0, y: 300 },
      data: { label: "API" },
    });
    mockStore.endpoints.set("svc-1::ep-chat", {
      id: "ep-chat",
      nodeId: "svc-1",
      type: "POST",
      name: "/chat",
      pipelineSteps: [],
    });
    mockStore.events.set("svc-1::publish::ev-pub", {
      id: "ev-pub",
      nodeId: "svc-1",
      variant: "publish",
      name: "order.created",
    });
    mockStore.nodes.set("kafka-1", {
      nodeId: "kafka-1",
      type: "kafka",
      position: { x: 300, y: 300 },
      data: { label: "Kafka", topics: [{ id: "t-orders", name: "orders" }] },
    });
    const badMsg = parseResult(
      await connectMessagingEdgeTool.invoke(
        {
          sourceNodeId: "svc-1",
          targetNodeId: "kafka-1",
          sourceHandle: "publishedEvents-out-ev-pub",
          targetHandle: "topic:in:t-orders",
        },
        RUN_CONFIG,
      ),
    );
    expect(badMsg.ok).toBe(false);
    expect(badMsg.error).toBe("invalid_singular_messaging_handle");

    const okMsg = parseResult(
      await connectMessagingEdgeTool.invoke(
        {
          sourceNodeId: "svc-1",
          targetNodeId: "kafka-1",
          sourceHandle: "publishedEvents-out-ev-pub",
          resourceType: "topics",
          resourceName: "orders",
        },
        RUN_CONFIG,
      ),
    );
    expect(okMsg.ok).toBe(true);
    expect(okMsg.edgeType).toBe("message");
    expect(okMsg.targetHandle).toBe("topics:in:t-orders");

    // LangGraph edge: payloadMapping + responseExecutionMode + upsert
    mockStore.nodes.set("lg-1", {
      nodeId: "lg-1",
      type: "langgraph",
      position: { x: 500, y: 300 },
      data: { label: "Chat Agent" },
    });
    const lgRes = parseResult(
      await connectLangGraphEdgeTool.invoke(
        {
          sourceNodeId: "svc-1",
          targetNodeId: "lg-1",
          sourceHandle: "endpoint-out-ep-chat",
          payloadMapping: { messages: "body.message" },
          responseExecutionMode: "stream",
          responseOutputMode: "selected",
          responseFields: ["messages"],
        },
        RUN_CONFIG,
      ),
    );
    expect(lgRes.ok).toBe(true);
    expect(lgRes.targetHandle).toBe("langgraph-in");
    expect(
      (mockStore.edges.get(String(lgRes.edgeId))?.data as { payloadMapping?: Record<string, string> })
        ?.payloadMapping,
    ).toEqual({ messages: "body.message" });

    // WebSocket edge restrictions & valid 4-section wiring
    mockStore.nodes.set("ws-1", {
      nodeId: "ws-1",
      type: "websocket",
      position: { x: 400, y: 500 },
      data: {
        label: "Socket Hub",
        emitters: [{ id: "wse-1", name: "msg.out" }],
        listeners: [{ id: "wsl-1", name: "msg.in" }],
        clientEmitters: [{ id: "wsce-1", name: "send" }],
        clientListeners: [{ id: "wscl-1", name: "recv" }],
      },
    });
    mockStore.nodes.set("page-1", {
      nodeId: "page-1",
      type: "webPage",
      position: { x: 100, y: 500 },
      data: {
        label: "/chat",
        route: "/chat",
        websocketListeners: [
          { id: "wpwl-1", websocketNodeId: "ws-1", websocketListenerId: "wscl-1" },
        ],
        sections: [
          {
            id: "sec-1",
            name: "Main",
            stateObjects: [{ id: "st-1", name: "items", type: "string[]" }],
            actions: [{ id: "act-1", name: "Send", event: "click", actionSteps: [] }],
          },
        ],
      },
    });

    const badWsSvcOut = parseResult(
      await connectWebSocketEdgeTool.invoke(
        {
          sourceNodeId: "svc-1",
          targetNodeId: "ws-1",
          sourceHandle: "service-out",
          targetHandle: "ws-node-in",
        },
        RUN_CONFIG,
      ),
    );
    expect(badWsSvcOut.ok).toBe(false);
    expect(badWsSvcOut.error).toBe("invalid_service_out_handle");

    const badWsLegacyRtc = parseResult(
      await connectWebSocketEdgeTool.invoke(
        {
          sourceNodeId: "ws-1",
          targetNodeId: "svc-1",
          sourceHandle: "ws-listen-out-wsl-1",
          targetHandle: "rtc-in-wsl-ws-1-wsl-1",
        },
        RUN_CONFIG,
      ),
    );
    expect(badWsLegacyRtc.ok).toBe(false);
    expect(badWsLegacyRtc.error).toBe("legacy_rtc_handle_forbidden");

    const okWs = parseResult(
      await connectWebSocketEdgeTool.invoke(
        {
          sourceNodeId: "ws-1",
          targetNodeId: "svc-1",
          sourceHandle: "ws-listen-out-wsl-1",
          targetHandle: "ws-listen-in-wsl-ws-1-wsl-1",
          isPushToClient: false,
        },
        RUN_CONFIG,
      ),
    );
    expect(okWs.ok).toBe(true);

    // StateStore, TypeReference, Storage, Payments, Email, ActionFlow, ServiceCall
    mockStore.nodes.set("store-1", {
      nodeId: "store-1",
      type: "state_store",
      position: { x: 0, y: 600 },
      data: {
        label: "useChatStore",
        storeName: "useChatStore",
        fields: [{ id: "f-1", name: "messages", type: "string[]" }],
      },
    });
    const ssRes = parseResult(
      await connectStateStoreEdgeTool.invoke(
        {
          sourceNodeId: "store-1",
          targetNodeId: "page-1",
          sourceHandle: "store-field-out-f-1",
          targetHandle: "section-state-in-sec-1-st-1",
          storeId: "store-1",
          fieldId: "f-1",
        },
        RUN_CONFIG,
      ),
    );
    expect(ssRes.ok).toBe(true);
    expect(
      (mockStore.edges.get(String(ssRes.edgeId))?.data as { isStateSubscription?: boolean })
        ?.isStateSubscription,
    ).toBe(true);

    mockStore.nodes.set("types-1", {
      nodeId: "types-1",
      type: "types",
      position: { x: 0, y: 700 },
      data: { label: "Shared Types", types: [{ id: "t-msg", name: "MessageDTO" }] },
    });
    const typeRes = parseResult(
      await connectTypeReferenceEdgeTool.invoke(
        {
          sourceNodeId: "types-1",
          targetNodeId: "store-1",
          baseTypeName: "MessageDTO",
          targetHandle: "store-field-in-f-1",
        },
        RUN_CONFIG,
      ),
    );
    expect(typeRes.ok).toBe(true);
    expect(typeRes.edgeType).toBe("type-reference");

    mockStore.nodes.set("storage-1", {
      nodeId: "storage-1",
      type: "storage",
      position: { x: 0, y: 800 },
      data: { label: "S3", buckets: [{ id: "b-1", name: "uploads" }] },
    });
    mockStore.nodes.set("sref-1", {
      nodeId: "sref-1",
      type: "storage_operation_ref",
      position: { x: 200, y: 800 },
      data: { label: "Uploads Ref" },
    });
    const stgRes = parseResult(
      await connectStorageEdgeTool.invoke(
        {
          sourceNodeId: "storage-1",
          targetNodeId: "sref-1",
          bucketId: "b-1",
        },
        RUN_CONFIG,
      ),
    );
    expect(stgRes.ok).toBe(true);
    expect(stgRes.edgeType).toBe("storage-reference");

    mockStore.nodes.set("pay-1", {
      nodeId: "pay-1",
      type: "payments",
      position: { x: 0, y: 900 },
      data: { label: "Creem", plans: [{ id: "plan-pro", name: "Pro" }] },
    });
    const payRes = parseResult(
      await connectPaymentsEdgeTool.invoke(
        {
          sourceNodeId: "pay-1",
          targetNodeId: "svc-1",
          targetHandle: "endpoint-in-ep-chat",
          paymentsProductId: "plan-pro",
          paymentsProductName: "Pro",
        },
        RUN_CONFIG,
      ),
    );
    expect(payRes.ok).toBe(true);

    mockStore.nodes.set("email-1", {
      nodeId: "email-1",
      type: "email",
      position: { x: 0, y: 1000 },
      data: { label: "Resend", templates: [{ id: "tpl-welcome", name: "Welcome" }] },
    });
    const emailRes = parseResult(
      await connectEmailEdgeTool.invoke(
        {
          sourceNodeId: "email-1",
          targetNodeId: "svc-1",
          targetHandle: "endpoint-in-ep-chat",
          emailTemplateId: "tpl-welcome",
          emailTemplateName: "Welcome",
        },
        RUN_CONFIG,
      ),
    );
    expect(emailRes.ok).toBe(true);

    const actionRes = parseResult(
      await connectActionFlowEdgeTool.invoke(
        {
          sourceNodeId: "page-1",
          targetNodeId: "svc-1",
          sourceHandle: "events-act-1",
          targetHandle: "endpoint-in-ep-chat",
          sequenceOrder: 2,
        },
        RUN_CONFIG,
      ),
    );
    expect(actionRes.ok).toBe(true);
    expect(
      (mockStore.edges.get(String(actionRes.edgeId))?.data as { sequenceOrder?: number })
        ?.sequenceOrder,
    ).toBe(2);

    mockStore.nodes.set("svc-2", {
      nodeId: "svc-2",
      type: "service",
      position: { x: 600, y: 300 },
      data: { label: "Billing API" },
    });
    mockStore.endpoints.set("svc-2::ep-bill", {
      id: "ep-bill",
      nodeId: "svc-2",
      type: "POST",
      name: "/charge",
      pipelineSteps: [],
    });
    const svcCallRes = parseResult(
      await connectServiceCallEdgeTool.invoke(
        {
          sourceNodeId: "svc-1",
          targetNodeId: "svc-2",
          sourceHandle: "endpoint-out-ep-chat",
          targetHandle: "endpoint-in-ep-bill",
          isServiceCall: true,
          sourceEndpointId: "ep-chat",
          targetServiceId: "svc-2",
          targetEndpointId: "ep-bill",
        },
        RUN_CONFIG,
      ),
    );
    expect(svcCallRes.ok).toBe(true);
    expect(
      (mockStore.edges.get(String(svcCallRes.edgeId))?.data as { isServiceCall?: boolean })
        ?.isServiceCall,
    ).toBe(true);
  });

  it("normalizes bare endpoint and action IDs passed as handles in connect_action_flow_edge and connect_service_call_edge", async () => {
    mockStore.nodes.set("page-1", {
      nodeId: "page-1",
      type: "webPage",
      position: { x: 0, y: 0 },
      data: {
        label: "/chat",
        route: "/chat",
        sections: [
          {
            id: "sec-1",
            name: "Main",
            actions: [
              {
                id: "act-0ddb9863-56e1-46f2-abcb-60528935ec16",
                name: "Send",
                event: "click",
                actionSteps: [],
              },
            ],
          },
        ],
      },
    });
    mockStore.nodes.set("svc-1", {
      nodeId: "svc-1",
      type: "service",
      position: { x: 300, y: 0 },
      data: { label: "Chat API" },
    });
    mockStore.endpoints.set("svc-1::ep-3ba03f0e-9f99-4b19-8651-769eebe1a57c", {
      id: "ep-3ba03f0e-9f99-4b19-8651-769eebe1a57c",
      nodeId: "svc-1",
      type: "POST",
      name: "/messages",
      pipelineSteps: [],
    });
    mockStore.nodes.set("svc-2", {
      nodeId: "svc-2",
      type: "service",
      position: { x: 600, y: 0 },
      data: { label: "Audit API" },
    });
    mockStore.endpoints.set("svc-2::ep-audit", {
      id: "ep-audit",
      nodeId: "svc-2",
      type: "POST",
      name: "/audit",
      pipelineSteps: [],
    });

    // Bare ep-... passed as targetHandle for WebPage action -> Service endpoint
    const actionRes = parseResult(
      await connectActionFlowEdgeTool.invoke(
        {
          sourceNodeId: "page-1",
          targetNodeId: "svc-1",
          sourceHandle: "events-act-0ddb9863-56e1-46f2-abcb-60528935ec16",
          targetHandle: "ep-3ba03f0e-9f99-4b19-8651-769eebe1a57c",
        },
        RUN_CONFIG,
      ),
    );
    expect(actionRes.ok).toBe(true);
    expect(actionRes.sourceHandle).toBe("events-act-0ddb9863-56e1-46f2-abcb-60528935ec16");
    expect(actionRes.targetHandle).toBe("endpoint-in-ep-3ba03f0e-9f99-4b19-8651-769eebe1a57c");

    const savedPage = mockStore.nodes.get("page-1")?.data as {
      sections?: Array<{ actions?: Array<{ actionSteps?: Array<{ type?: string; endpointId?: string }> }> }>;
    };
    expect(savedPage.sections?.[0]?.actions?.[0]?.actionSteps).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "api_call",
          endpointId: "ep-3ba03f0e-9f99-4b19-8651-769eebe1a57c",
        }),
      ]),
    );

    // Bare action ID passed as sourceHandle + bare endpoint ID passed as targetHandle
    mockStore.edges.clear();
    const bareBothRes = parseResult(
      await connectActionFlowEdgeTool.invoke(
        {
          sourceNodeId: "page-1",
          targetNodeId: "svc-1",
          sourceHandle: "act-0ddb9863-56e1-46f2-abcb-60528935ec16",
          targetHandle: "ep-3ba03f0e-9f99-4b19-8651-769eebe1a57c",
        },
        RUN_CONFIG,
      ),
    );
    expect(bareBothRes.ok).toBe(true);
    expect(bareBothRes.sourceHandle).toBe("events-act-0ddb9863-56e1-46f2-abcb-60528935ec16");
    expect(bareBothRes.targetHandle).toBe("endpoint-in-ep-3ba03f0e-9f99-4b19-8651-769eebe1a57c");

    // Bare endpoint IDs passed to connect_service_call_edge
    const svcCallRes = parseResult(
      await connectServiceCallEdgeTool.invoke(
        {
          sourceNodeId: "svc-1",
          targetNodeId: "svc-2",
          sourceHandle: "ep-3ba03f0e-9f99-4b19-8651-769eebe1a57c",
          targetHandle: "ep-audit",
          isServiceCall: true,
        },
        RUN_CONFIG,
      ),
    );
    expect(svcCallRes.ok).toBe(true);
    expect(svcCallRes.sourceHandle).toBe("endpoint-out-ep-3ba03f0e-9f99-4b19-8651-769eebe1a57c");
    expect(svcCallRes.targetHandle).toBe("endpoint-in-ep-audit");

    // Helpful errors when endpoint belongs to a different service or does not exist
    const wrongOwnerRes = parseResult(
      await connectActionFlowEdgeTool.invoke(
        {
          sourceNodeId: "page-1",
          targetNodeId: "svc-1",
          sourceHandle: "events-act-0ddb9863-56e1-46f2-abcb-60528935ec16",
          targetHandle: "ep-audit",
        },
        RUN_CONFIG,
      ),
    );
    expect(wrongOwnerRes.ok).toBe(false);
    expect(String(wrongOwnerRes.message)).toContain('belongs to node "svc-2"');

    const missingEpRes = parseResult(
      await connectActionFlowEdgeTool.invoke(
        {
          sourceNodeId: "page-1",
          targetNodeId: "svc-1",
          sourceHandle: "events-act-0ddb9863-56e1-46f2-abcb-60528935ec16",
          targetHandle: "ep-nonexistent",
        },
        RUN_CONFIG,
      ),
    );
    expect(missingEpRes.ok).toBe(false);
    expect(String(missingEpRes.message)).toContain("was not found on");
  });
});
