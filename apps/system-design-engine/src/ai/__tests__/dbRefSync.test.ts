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

import {
  upsertDatabaseAndEntityTool,
  upsertDbRefTool,
  upsertEndpointPipelineStepsTool,
  upsertKafkaAndEventsTool,
  upsertServiceEndpointTool,
  upsertServiceTool,
  upsertServiceWebSocketListenerTool,
} from "../tools";

const RUN_CONFIG = {
  configurable: {
    state: {
      projectId: "proj_dbref_sync",
      convexUrl: "https://mock.convex.cloud",
      token: "tok_test",
    },
  },
};

function parseResult(raw: unknown): Record<string, unknown> {
  return JSON.parse(String(raw)) as Record<string, unknown>;
}

describe("db_operation step -> DatabaseTableRefNode & ServiceNode edge sync", () => {
  beforeEach(() => {
    mockStore.nodes.clear();
    mockStore.edges.clear();
    mockStore.endpoints.clear();
    mockStore.events.clear();
    mockStore.identityProviders.clear();
  });

  it("creates a db_ref node and connects func-out-<opName> to endpoint-in-<epId> when upsert_service_endpoint adds a db_operation step", async () => {
    const dbRes = parseResult(
      await upsertDatabaseAndEntityTool.invoke(
        {
          dbEngine: "postgres",
          entities: [
            {
              label: "Orders",
              tableName: "orders",
              columns: [
                { name: "id", type: "uuid", isPrimaryKey: true, isNotNull: true },
                { name: "total", type: "number", isNotNull: true },
              ],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    const orderEntityId = String((dbRes.entities as Array<{ id: string }>)[0]!.id);

    const svcRes = parseResult(
      await upsertServiceTool.invoke({ label: "Orders API", techStack: "express" }, RUN_CONFIG),
    );
    const serviceId = String(svcRes.nodeId);

    const epRes = parseResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: serviceId,
          method: "POST",
          route: "/api/orders",
          requestBodyFields: [{ name: "total", type: "number", required: true }],
          pipelineSteps: [
            {
              name: "insertOrder",
              type: "db_operation",
              tableNodeId: orderEntityId,
              operationId: "createOrder",
              outputVariable: "createdOrder",
            },
            {
              name: "Return Created",
              type: "return_response",
              statusCode: 201,
              inputBindings: [{ argName: "body", source: { kind: "step_output", stepId: "insertOrder" } }],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(epRes.ok).toBe(true);
    const endpointId = String(epRes.endpointId);

    const dbRefs = Array.from(mockStore.nodes.values()).filter((n) => n.type === "db_ref");
    expect(dbRefs).toHaveLength(1);
    const dbRef = dbRefs[0]!;
    expect((dbRef.data as Record<string, unknown>).tableRef).toBe(orderEntityId);
    expect((dbRef.data as Record<string, unknown>).targetServiceId).toBe(serviceId);

    const edge = Array.from(mockStore.edges.values()).find(
      (e) =>
        e.source === dbRef.nodeId &&
        e.target === serviceId &&
        e.sourceHandle === "func-out-createOrder" &&
        e.targetHandle === `endpoint-in-${endpointId}`,
    );
    expect(edge).toBeDefined();
    expect(edge?.type).toBe("connection");

    const savedEp = mockStore.endpoints.get(`${serviceId}::${endpointId}`)!;
    const dbStep = (savedEp.pipelineSteps as Array<Record<string, unknown>>)[0]!;
    expect(dbStep.dbRefNodeId).toBe(dbRef.nodeId);
    expect(savedEp.databaseNodeIds).toContain(dbRef.nodeId);

    // Calling upsert_db_ref afterwards reuses the same db_ref and edge without duplicating
    const refRes = parseResult(
      await upsertDbRefTool.invoke(
        {
          entityNodeId: orderEntityId,
          wireToService: { serviceNodeId: serviceId, endpointId, operationName: "createOrder" },
        },
        RUN_CONFIG,
      ),
    );
    expect(refRes.ok).toBe(true);
    expect(refRes.nodeId).toBe(dbRef.nodeId);
    expect(Array.from(mockStore.nodes.values()).filter((n) => n.type === "db_ref")).toHaveLength(1);
    expect(
      Array.from(mockStore.edges.values()).filter(
        (e) => e.source === dbRef.nodeId && e.target === serviceId && e.targetHandle === `endpoint-in-${endpointId}`,
      ),
    ).toHaveLength(1);
  });

  it("reuses the single db_ref per table per service across upsert_endpoint_pipeline_steps, handles nested steps, and cleans up replaced db_operation edges", async () => {
    const dbRes = parseResult(
      await upsertDatabaseAndEntityTool.invoke(
        {
          dbEngine: "postgres",
          entities: [
            {
              label: "Users",
              tableName: "users",
              columns: [
                { name: "id", type: "uuid", isPrimaryKey: true, isNotNull: true },
                { name: "email", type: "string", isNotNull: true },
              ],
            },
            {
              label: "AuditLogs",
              tableName: "audit_logs",
              columns: [
                { name: "id", type: "uuid", isPrimaryKey: true, isNotNull: true },
                { name: "action", type: "string", isNotNull: true },
              ],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    const entities = dbRes.entities as Array<{ id: string; label: string }>;
    const usersEntityId = entities.find((e) => e.label === "Users")!.id;
    const logsEntityId = entities.find((e) => e.label === "AuditLogs")!.id;

    const svcRes = parseResult(
      await upsertServiceTool.invoke({ label: "Users API", techStack: "express" }, RUN_CONFIG),
    );
    const serviceId = String(svcRes.nodeId);

    const listEpRes = parseResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: serviceId,
          method: "GET",
          route: "/api/users",
          pipelineSteps: [{ name: "Return", type: "return_response", statusCode: 200 }],
        },
        RUN_CONFIG,
      ),
    );
    const listEpId = String(listEpRes.endpointId);

    // 1. Append a db_operation step via upsert_endpoint_pipeline_steps
    const appendRes = parseResult(
      await upsertEndpointPipelineStepsTool.invoke(
        {
          serviceNodeId: serviceId,
          endpointId: listEpId,
          mode: "append",
          pipelineSteps: [
            {
              name: "fetchUsers",
              type: "db_operation",
              tableNodeId: usersEntityId,
              operationId: "findAllUsers",
              outputVariable: "usersList",
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(appendRes.ok).toBe(true);

    const dbRefsAfterAppend = Array.from(mockStore.nodes.values()).filter((n) => n.type === "db_ref");
    expect(dbRefsAfterAppend).toHaveLength(1);
    const usersRefId = String(dbRefsAfterAppend[0]!.nodeId);

    expect(
      Array.from(mockStore.edges.values()).some(
        (e) =>
          e.source === usersRefId &&
          e.target === serviceId &&
          e.sourceHandle === "func-out-findAllUsers" &&
          e.targetHandle === `endpoint-in-${listEpId}`,
      ),
    ).toBe(true);

    // 2. Add a second endpoint with a nested db_operation inside condition -> reuses usersRefId and creates logsRefId
    const detailEpRes = parseResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: serviceId,
          method: "GET",
          route: "/api/users/:id",
          pipelineSteps: [
            {
              name: "findUser",
              type: "db_operation",
              tableNodeId: usersEntityId,
              operationId: "findUserById",
              outputVariable: "user",
            },
            {
              name: "LogIfFound",
              type: "condition",
              conditionExpr: {
                mode: "visual",
                logic: "AND",
                clauses: [
                  {
                    left: { kind: "step_output", stepId: "findUser", field: "id" },
                    operator: "is_truthy",
                  },
                ],
              },
              thenSteps: [
                {
                  name: "writeAudit",
                  type: "db_operation",
                  tableNodeId: logsEntityId,
                  operationId: "createAuditLog",
                  inputBindings: [{ argName: "action", source: { kind: "inline", value: "view" } }],
                },
              ],
            },
            {
              name: "Return User",
              type: "return_response",
              statusCode: 200,
              inputBindings: [{ argName: "body", source: { kind: "step_output", stepId: "findUser" } }],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    const detailEpId = String(detailEpRes.endpointId);

    const dbRefsAfterDetail = Array.from(mockStore.nodes.values()).filter((n) => n.type === "db_ref");
    expect(dbRefsAfterDetail).toHaveLength(2);
    const logsRefId = String(
      dbRefsAfterDetail.find((n) => (n.data as Record<string, unknown>).tableRef === logsEntityId)!.nodeId,
    );

    expect(
      Array.from(mockStore.edges.values()).some(
        (e) =>
          e.source === usersRefId &&
          e.target === serviceId &&
          e.sourceHandle === "func-out-findUserById" &&
          e.targetHandle === `endpoint-in-${detailEpId}`,
      ),
    ).toBe(true);
    expect(
      Array.from(mockStore.edges.values()).some(
        (e) =>
          e.source === logsRefId &&
          e.target === serviceId &&
          e.sourceHandle === "func-out-createAuditLog" &&
          e.targetHandle === `endpoint-in-${detailEpId}`,
      ),
    ).toBe(true);

    // 3. Replace detailEp pipelineSteps removing AuditLogs db_operation -> stale edge and orphaned logsRefId are cleaned up
    const replaceRes = parseResult(
      await upsertEndpointPipelineStepsTool.invoke(
        {
          serviceNodeId: serviceId,
          endpointId: detailEpId,
          mode: "replace",
          pipelineSteps: [
            {
              name: "findUser",
              type: "db_operation",
              tableNodeId: usersEntityId,
              operationId: "findUserById",
              outputVariable: "user",
            },
            {
              name: "Return User",
              type: "return_response",
              statusCode: 200,
              inputBindings: [{ argName: "body", source: { kind: "step_output", stepId: "findUser" } }],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(replaceRes.ok).toBe(true);

    expect(mockStore.nodes.has(logsRefId)).toBe(false);
    expect(
      Array.from(mockStore.edges.values()).some(
        (e) => e.source === logsRefId || e.target === logsRefId,
      ),
    ).toBe(false);
    expect(
      Array.from(mockStore.edges.values()).some(
        (e) =>
          e.source === usersRefId &&
          e.target === serviceId &&
          e.sourceHandle === "func-out-findUserById" &&
          e.targetHandle === `endpoint-in-${detailEpId}`,
      ),
    ).toBe(true);
  });

  it("wires db_ref edges for db_operation steps on Kafka consumers and Service WebSocket listeners", async () => {
    const dbRes = parseResult(
      await upsertDatabaseAndEntityTool.invoke(
        {
          dbEngine: "postgres",
          entities: [
            {
              label: "Messages",
              tableName: "messages",
              columns: [
                { name: "id", type: "uuid", isPrimaryKey: true, isNotNull: true },
                { name: "content", type: "text", isNotNull: true },
              ],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    const msgEntityId = String((dbRes.entities as Array<{ id: string }>)[0]!.id);

    const svcRes = parseResult(
      await upsertServiceTool.invoke({ label: "Chat Service", techStack: "express" }, RUN_CONFIG),
    );
    const serviceId = String(svcRes.nodeId);

    const kafkaRes = parseResult(
      await upsertKafkaAndEventsTool.invoke(
        {
          label: "Chat Broker",
          topics: [{ name: "chat.message", fields: [{ name: "content", type: "string" }] }],
          consumers: [
            {
              serviceNodeId: serviceId,
              topicName: "chat.message",
              pipelineSteps: [
                {
                  name: "persistMessage",
                  type: "db_operation",
                  tableNodeId: msgEntityId,
                  operationId: "createMessage",
                  inputBindings: [{ argName: "content", source: { kind: "event", field: "content" } }],
                },
              ],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(kafkaRes.ok).toBe(true);
    const consumerEventId = String((kafkaRes.consumerEventIds as string[])[0]);

    const wsRes = parseResult(
      await upsertServiceWebSocketListenerTool.invoke(
        {
          serviceNodeId: serviceId,
          name: "chat.send",
          payloadFields: [{ name: "content", type: "string", required: true }],
          pipelineSteps: [
            {
              name: "saveWsMsg",
              type: "db_operation",
              tableNodeId: msgEntityId,
              operationId: "createMessage",
              inputBindings: [{ argName: "content", source: { kind: "req_body", field: "content" } }],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(wsRes.ok).toBe(true);
    const listenerId = String(wsRes.listenerId);

    const dbRefs = Array.from(mockStore.nodes.values()).filter((n) => n.type === "db_ref");
    expect(dbRefs).toHaveLength(1);
    const dbRefId = String(dbRefs[0]!.nodeId);

    expect(
      Array.from(mockStore.edges.values()).some(
        (e) =>
          e.source === dbRefId &&
          e.target === serviceId &&
          e.sourceHandle === "func-out-createMessage" &&
          e.targetHandle === `consumedEvents-in-${consumerEventId}`,
      ),
    ).toBe(true);

    expect(
      Array.from(mockStore.edges.values()).some(
        (e) =>
          e.source === dbRefId &&
          e.target === serviceId &&
          e.sourceHandle === "func-out-createMessage" &&
          e.targetHandle === `ws-listen-in-${listenerId}`,
      ),
    ).toBe(true);
  });
});
