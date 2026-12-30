import { z } from "zod";
import { HumanMessage } from "@langchain/core/messages";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import {
  findAndRemoveOrphanedGraphEdges,
  getConsumedEventInHandle,
  isBackendEdgeType,
  isBackendNode,
  getEndpointInHandle,
  getMessagingResourceInHandle,
  getMessagingResourceOutHandle,
  getPublishedEventOutHandle,
  getSectionStateInHandle,
  getStateStoreFieldOutHandle,
  getWebAppZoneHandleId,
  getWebPageActionOutHandle,
  LANGGRAPH_OUT_HANDLE,
  mergeLangGraphBundleIntoData,
  WEB_APP_AUTH_IN_HANDLE,
  WEB_PAGE_IN_HANDLE,
  AUTH_OUT_HANDLE,
  type BackendEdgeType,
  type BackendNodeData,
  type BackendNodeType,
  type EdgeData,
  type LangGraphBundleRecord,
  type RawEventRecord,
} from "@workspace/canvas";
import { sectionComponentBindingSchema } from "@workspace/canvas/schemas";
import type {
  CanvasNodeDataRecord,
  CanvasSnapshotEndpointRecord,
  FetchedCanvasEdge,
  FetchedCanvasNode,
} from "../utils";

function asBackendNodeType(raw: unknown): BackendNodeType {
  if (typeof raw === "string" && isBackendNode(raw)) {
    return raw;
  }
  return "webPage";
}

function asBackendEdgeType(raw: unknown): BackendEdgeType {
  if (typeof raw === "string" && isBackendEdgeType(raw)) {
    return raw;
  }
  return "connection";
}

function toNodeDataRecord(raw: unknown, fallbackLabel: string): CanvasNodeDataRecord {
  const data: CanvasNodeDataRecord = { label: fallbackLabel };
  if (raw && typeof raw === "object") {
    Object.assign(data, raw);
  }
  if (typeof data.label !== "string" || !data.label) {
    data.label = fallbackLabel;
  }
  return data;
}

function toPosition(raw: unknown): { x: number; y: number } {
  if (raw && typeof raw === "object") {
    const pos = raw as { x?: unknown; y?: unknown };
    if (typeof pos.x === "number" && typeof pos.y === "number") {
      return { x: pos.x, y: pos.y };
    }
  }
  return { x: 0, y: 0 };
}

function toEdgeDataRecord(raw: unknown): (EdgeData & Record<string, unknown>) | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: EdgeData & Record<string, unknown> = {};
  Object.assign(out, raw);
  return out;
}

// In-memory Convex canvas store for integration testing AI tools end-to-end
const mockStore = {
  nodes: new Map<string, FetchedCanvasNode>(),
  edges: new Map<string, FetchedCanvasEdge>(),
  endpoints: new Map<string, CanvasSnapshotEndpointRecord & Record<string, unknown>>(),
  events: new Map<string, RawEventRecord & Record<string, unknown>>(),
  identityProviders: new Map<string, Record<string, unknown>>(),
  langgraphBundles: new Map<string, LangGraphBundleRecord>(),
};

function hydrateMockNode(node: FetchedCanvasNode): FetchedCanvasNode {
  if (node.type !== "langgraph") return node;
  const nodeId = node.nodeId;
  const bundle = mockStore.langgraphBundles.get(nodeId);
  if (!bundle) return node;
  const merged = mergeLangGraphBundleIntoData(
    (node.data as BackendNodeData) || { label: nodeId },
    bundle,
  );
  const nextData: CanvasNodeDataRecord = { label: nodeId };
  Object.assign(nextData, merged);
  return {
    ...node,
    data: nextData,
  };
}

vi.mock("convex/browser", () => {
  class MockConvexHttpClient {
    setAuth(_token: string) { }
    async query(ref: unknown, args?: Record<string, unknown>) {
      const name = getFunctionName(ref as Parameters<typeof getFunctionName>[0]);
      if (name === "canvas:getBackendElements") {
        return {
          nodes: Array.from(mockStore.nodes.values()).map(hydrateMockNode),
          edges: Array.from(mockStore.edges.values()),
          endpoints: Array.from(mockStore.endpoints.values()),
          events: Array.from(mockStore.events.values()),
          identityProviders: Array.from(mockStore.identityProviders.values()),
          testCases: [],
        };
      }
      if (name === "canvas:getTargetedBackendElements") {
        const requestedIds = new Set(
          Array.isArray(args?.nodeIds) ? args.nodeIds.map(String) : [],
        );
        const nodes = Array.from(mockStore.nodes.values())
          .filter((n) => requestedIds.size === 0 || requestedIds.has(String(n.nodeId)))
          .map(hydrateMockNode);
        return {
          nodes,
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
          const nodeId = String(args.nodeId);
          mockStore.nodes.set(nodeId, {
            nodeId,
            type: asBackendNodeType(args.type),
            position: toPosition(args.position),
            data: toNodeDataRecord(args.data, nodeId),
          });
          return null;
        }
        case "canvas:patchNodeData": {
          const existing = mockStore.nodes.get(String(args.nodeId));
          if (existing) {
            const nextData: CanvasNodeDataRecord = { label: existing.nodeId };
            Object.assign(nextData, existing.data ?? {}, args.patch && typeof args.patch === "object" ? args.patch : {});
            existing.data = nextData;
          }
          return null;
        }
        case "canvas:removeBackendNode": {
          mockStore.nodes.delete(String(args.nodeId));
          return null;
        }
        case "canvas:upsertBackendEdge": {
          const edgeId = String(args.edgeId);
          mockStore.edges.set(edgeId, {
            edgeId,
            source: String(args.source),
            target: String(args.target),
            type: asBackendEdgeType(args.type),
            sourceHandle: typeof args.sourceHandle === "string" ? args.sourceHandle : undefined,
            targetHandle: typeof args.targetHandle === "string" ? args.targetHandle : undefined,
            data: toEdgeDataRecord(args.data),
          });
          return null;
        }
        case "canvas:removeBackendEdge": {
          mockStore.edges.delete(String(args.edgeId));
          return null;
        }
        case "canvas:upsertBackendEndpoint": {
          const nodeId = String(args.nodeId);
          const endpointId = String(args.endpointId);
          const key = `${nodeId}::${endpointId}`;
          const epData = (args.data && typeof args.data === "object" ? args.data : {}) as Record<string, unknown>;
          const epRecord: CanvasSnapshotEndpointRecord & Record<string, unknown> = {
            id: endpointId,
            nodeId,
            name: typeof epData.name === "string" ? epData.name : "/",
            type: typeof epData.type === "string" ? epData.type : "GET",
          };
          Object.assign(epRecord, epData, { id: endpointId, nodeId });
          mockStore.endpoints.set(key, epRecord);
          return null;
        }
        case "canvas:upsertBackendEvent": {
          const nodeId = String(args.nodeId);
          const variant = args.variant === "consume" ? "consume" : "publish";
          const eventId = String(args.eventId);
          const key = `${nodeId}::${variant}::${eventId}`;
          const evData = (args.data && typeof args.data === "object" ? args.data : {}) as Record<string, unknown>;
          const evRecord: RawEventRecord & Record<string, unknown> = {
            id: eventId,
            nodeId,
            variant,
            name: typeof evData.name === "string" ? evData.name : eventId,
          };
          Object.assign(evRecord, evData, { id: eventId, nodeId, variant });
          mockStore.events.set(key, evRecord);
          return null;
        }
        case "langgraph:syncLangGraphStudioState": {
          const nodeId = String(args.nodeId);
          const graphArg = args.graph as Record<string, unknown> | undefined;
          const toolsArg = (args.tools as Array<Record<string, unknown>>) || [];
          const agentsArg = (args.agents as Array<Record<string, unknown>>) || [];
          const resourcesArg = (args.resources as Array<Record<string, unknown>>) || [];
          const stepsArg = (args.steps as Array<Record<string, unknown>>) || [];
          const edgesArg = (args.edges as Array<Record<string, unknown>>) || [];
          mockStore.langgraphBundles.set(nodeId, {
            nodeId,
            ...(graphArg
              ? {
                  graph: {
                    ...graphArg,
                    nodeId,
                  } as LangGraphBundleRecord["graph"],
                }
              : {}),
            tools: toolsArg.map((t) => ({
              ...t,
              id: String(t.toolId),
              toolId: String(t.toolId),
              nodeId,
            })) as LangGraphBundleRecord["tools"],
            agents: agentsArg.map((a) => ({
              ...a,
              id: String(a.agentId),
              agentId: String(a.agentId),
              nodeId,
            })) as LangGraphBundleRecord["agents"],
            resources: resourcesArg.map((r) => ({
              ...r,
              nodeId,
            })) as LangGraphBundleRecord["resources"],
            steps: stepsArg.map((s) => ({
              ...s,
              id: String(s.stepId),
              stepId: String(s.stepId),
              nodeId,
            })) as LangGraphBundleRecord["steps"],
            edges: edgesArg.map((e) => ({
              ...e,
              id: String(e.edgeId),
              edgeId: String(e.edgeId),
              nodeId,
            })) as LangGraphBundleRecord["edges"],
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

import { formatCanvasState, formatToolCallLog, formatToolErrorSummary } from "../utils";
import { sliceAuthAndWebAppContext } from "../tools/action-generators/canvasSlice";
import { auditCanvasInvariants } from "../agent/nodes/audit";
import {
  addWebPageActionTool,
  allTools,
  configureAuthTool,
  configureTransformerPackagesTool,
  connectGraphNodesTool,
  connectWebPageToZoneTool,
  designWebAppAndPagesTool,
  inspectCanvasGraphTool,
  manageWebAppZoneTool,
  patchNodeDataTool,
  removeGraphElementTool,
  removeWebPageActionTool,
  removeWebPageComponentTool,
  renameWebPageActionTool,
  runTransformerTestsTool,
  searchNpmPackagesTool,
  selectToolsForPlanStatus,
  upsertAuthNodeTool,
  upsertBrowserStorageTool,
  upsertCustomHookTool,
  upsertDatabaseAndEntityTool,
  upsertDbRefTool,
  upsertEntityDbOperationTool,
  upsertEmailNodeTool,
  upsertEndpointPipelineStepsTool,
  upsertKafkaAndEventsTool,
  upsertLangGraphAgentTool,
  upsertLangGraphInvokeStepTool,
  upsertLangGraphStudioGraphTool,
  upsertLangGraphToolPipelineStepsTool,
  upsertPaymentsNodeTool,
  upsertServiceEndpointTool,
  upsertServiceTool,
  upsertStateStoreTool,
  upsertTransformerTool,
  updateTransformerFunctionTool,
  upsertTypesNodeTool,
  upsertWebAppTool,
  upsertWebPageSectionTool,
  upsertWebPageTool,
  upsertWebSocketTool,
} from "../tools";

const RUN_CONFIG = {
  configurable: {
    state: {
      projectId: "proj_test_1",
      convexUrl: "https://mock.convex.cloud",
      token: "tok_test",
    },
  },
};

function parseToolResult(raw: unknown): Record<string, unknown> {
  return JSON.parse(String(raw)) as Record<string, unknown>;
}

describe("system-design-engine modern canvas AI tools", () => {
  beforeEach(() => {
    mockStore.nodes.clear();
    mockStore.edges.clear();
    mockStore.endpoints.clear();
    mockStore.events.clear();
    mockStore.identityProviders.clear();
    mockStore.langgraphBundles.clear();
  });

  it("registers unique tools and scopes stage-specific toolsets", () => {
    const names = allTools.map((t) => t.name);
    expect(new Set(names).size).toBe(allTools.length);
    expect(allTools.length).toBeGreaterThanOrEqual(27);

    const schemaPhaseNames = selectToolsForPlanStatus("approved").map((t) => t.name);
    expect(schemaPhaseNames).toContain("upsert_database_and_entity");
    expect(schemaPhaseNames).toContain("upsert_redis_instance_and_schema");
    expect(schemaPhaseNames).not.toContain("upsert_web_page");

    const buildPhaseNames = selectToolsForPlanStatus("schema_approved").map((t) => t.name);
    expect(buildPhaseNames).toEqual(names);

    const wirePhaseNames = selectToolsForPlanStatus("nodes_approved").map((t) => t.name);
    expect(wirePhaseNames).toContain("connect_graph_nodes");
    expect(wirePhaseNames).toContain("upsert_web_page_section");
  });

  it("constructs Cluster 1 (Auth, Payments, WebApp Zones, WebPages, Section Actions, StateStore) without orphans or route collisions", async () => {
    // 1. Auth with BetterAuth auto-provisioned PostgreSQL tables + Creem payments plugin
    const authRes = parseToolResult(
      await upsertAuthNodeTool.invoke(
        {
          label: "App Auth",
          oauthProviders: ["google", "github"],
          organization: { enabled: true },
          autoProvisionAuthTables: true,
        },
        RUN_CONFIG,
      ),
    );
    expect(authRes.ok).toBe(true);
    const authId = String(authRes.nodeId);
    const createdEntities = Array.from(mockStore.nodes.values()).filter((n) => n.type === "entity");
    expect(createdEntities.map((e) => (e.data as { tableName?: string }).tableName)).toEqual(
      expect.arrayContaining(["user", "session", "account", "verification", "organization", "member"]),
    );

    const payRes = parseToolResult(
      await upsertPaymentsNodeTool.invoke(
        {
          authNodeId: authId,
          plans: [{ name: "Pro", price: "$29", interval: "monthly" }],
        },
        RUN_CONFIG,
      ),
    );
    expect(payRes.ok).toBe(true);
    expect((mockStore.nodes.get(authId)?.data as { paymentsPlugin?: { provider?: string } }).paymentsPlugin?.provider).toBe("creem");

    // 2. WebApp + admin zone + Auth wiring (auth-out -> auth-in)
    const appRes = parseToolResult(
      await upsertWebAppTool.invoke(
        {
          label: "SaaS Portal",
          defaultLoginRoute: "/login",
        },
        RUN_CONFIG,
      ),
    );
    expect(appRes.ok).toBe(true);
    const webAppId = String(appRes.nodeId);

    const zoneRes = parseToolResult(
      await manageWebAppZoneTool.invoke(
        {
          webAppNodeId: webAppId,
          zoneId: "admin",
          name: "Admin",
          accessType: "protected",
          protectionMode: "middleware",
          redirects: { unauthenticated: "/login", forbidden: "/403" },
        },
        RUN_CONFIG,
      ),
    );
    expect(zoneRes.ok).toBe(true);
    expect(zoneRes.handleId).toBe(getWebAppZoneHandleId("admin"));

    const authWire = parseToolResult(
      await connectGraphNodesTool.invoke(
        {
          sourceNodeId: authId,
          targetNodeId: webAppId,
          sourceHandle: AUTH_OUT_HANDLE,
          targetHandle: WEB_APP_AUTH_IN_HANDLE,
        },
        RUN_CONFIG,
      ),
    );
    expect(authWire.ok).toBe(true);
    const webAppData = mockStore.nodes.get(webAppId)?.data as {
      authNodeId?: string;
      authMode?: string;
      envVars?: Array<{ name: string }>;
    };
    expect(webAppData.authNodeId).toBe(authId);
    expect(webAppData.authMode).toBe("better_auth");
    expect(webAppData.envVars?.some((e) => e.name === "BETTER_AUTH_URL")).toBe(true);

    // 3. Layout + Dashboard page in private zone, plus duplicate guards
    const layoutRes = parseToolResult(
      await upsertWebPageTool.invoke(
        {
          webAppNodeId: webAppId,
          zoneId: "private",
          label: "layout",
          isLayout: true,
          layoutSidebarInitialized: true,
        },
        RUN_CONFIG,
      ),
    );
    expect(layoutRes.ok).toBe(true);

    const dupLayoutRes = parseToolResult(
      await upsertWebPageTool.invoke(
        {
          webAppNodeId: webAppId,
          zoneId: "private",
          label: "layout",
          isLayout: true,
        },
        RUN_CONFIG,
      ),
    );
    expect(dupLayoutRes.ok).toBe(false);

    const dashRes = parseToolResult(
      await upsertWebPageTool.invoke(
        {
          webAppNodeId: webAppId,
          zoneId: "private",
          label: "Dashboard",
          route: "/dashboard",
          accessType: "private",
          requireAuth: true,
        },
        RUN_CONFIG,
      ),
    );
    expect(dashRes.ok).toBe(true);
    const dashId = String(dashRes.nodeId);

    const settingsRes = parseToolResult(
      await upsertWebPageTool.invoke(
        {
          webAppNodeId: webAppId,
          zoneId: "private",
          label: "/settings",
          route: "/settings",
          accessType: "private",
          requireAuth: true,
        },
        RUN_CONFIG,
      ),
    );
    expect(settingsRes.ok).toBe(true);
    const dupRouteRes = parseToolResult(
      await upsertWebPageTool.invoke(
        {
          nodeId: String(settingsRes.nodeId),
          webAppNodeId: webAppId,
          zoneId: "private",
          label: "/dashboard",
          route: "/dashboard",
        },
        RUN_CONFIG,
      ),
    );
    expect(dupRouteRes.ok).toBe(false);

    // 4. WebPage Section + componentBindings (sidebar creates global NavItem type) + StateStore binding
    const secRes = parseToolResult(
      await upsertWebPageSectionTool.invoke(
        {
          webPageNodeId: dashId,
          name: "Orders Table",
          stateObjects: [{ name: "orders", type: "Order[]" }],
          actions: [{ name: "loadOrders", event: "onMount" }],
          componentBindings: [{ component: "sidebar" }, { component: "table", stateName: "orders", actionName: "loadOrders" }],
        },
        RUN_CONFIG,
      ),
    );
    expect(secRes.ok).toBe(true);
    const secId = String(secRes.sectionId);
    const globalTypes = Array.from(mockStore.nodes.values()).find((n) => n.type === "types");
    expect((globalTypes?.data as { types?: Array<{ name: string }> })?.types?.some((t) => t.name === "NavItem")).toBe(true);

    const storeRes = parseToolResult(
      await upsertStateStoreTool.invoke(
        {
          storeName: "useOrdersStore",
          targetWebAppId: webAppId,
          fields: [{ name: "selectedOrderId", type: "string" }],
          actions: [{ name: "selectOrder", targetFieldName: "selectedOrderId", actionType: "set" }],
          bindToSection: {
            webPageNodeId: dashId,
            sectionId: secId,
          },
        },
        RUN_CONFIG,
      ),
    );
    expect(storeRes.ok).toBe(true);
    const fieldId = String((storeRes.fields as Array<{ id: string }>)[0]!.id);
    const storeWireEdge = Array.from(mockStore.edges.values()).find(
      (e) => e.source === storeRes.nodeId && e.target === dashId,
    );
    expect(storeWireEdge?.sourceHandle).toBe(getStateStoreFieldOutHandle(fieldId));
    expect(String(storeWireEdge?.targetHandle)).toContain(`section-state-in-${secId}-`);

    // 5. Verify zero orphaned handles across entire Cluster 1 graph
    const orphaned = findAndRemoveOrphanedGraphEdges({
      nodes: Array.from(mockStore.nodes.values()).map((n) => ({
        id: String(n.nodeId),
        type: String(n.type),
        data: (n.data as Record<string, unknown>) || {},
      })),
      edges: Array.from(mockStore.edges.values()).map((e) => ({
        id: String(e.edgeId),
        source: String(e.source),
        target: String(e.target),
        sourceHandle: e.sourceHandle as string | undefined,
        targetHandle: e.targetHandle as string | undefined,
        type: String(e.type),
      })),
    });
    expect(orphaned.orphanedEdgeIds).toHaveLength(0);
  });

  it("constructs Clusters 2-5 (Service, Endpoint, db_ref, Transformer bridge, Kafka, LangGraph) and inspects cleanly", async () => {
    const dbRes = parseToolResult(
      await upsertDatabaseAndEntityTool.invoke(
        {
          dbEngine: "postgres",
          entities: [
            {
              label: "Order",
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
    const entityId = String((dbRes.entities as Array<{ id: string }>)[0]!.id);

    const svcRes = parseToolResult(
      await upsertServiceTool.invoke({ label: "Orders Service", techStack: "express" }, RUN_CONFIG),
    );
    const serviceId = String(svcRes.nodeId);

    const epRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: serviceId,
          method: "POST",
          route: "/api/orders",
          requestBodyFields: [{ name: "total", type: "number", required: true }],
        },
        RUN_CONFIG,
      ),
    );
    const endpointId = String(epRes.endpointId);

    const dbRefRes = parseToolResult(
      await upsertDbRefTool.invoke(
        {
          entityNodeId: entityId,
          databaseId: String(dbRes.databaseId),
          wireToService: {
            serviceNodeId: serviceId,
            endpointId,
            operationName: "createOrder",
          },
        },
        RUN_CONFIG,
      ),
    );
    expect(dbRefRes.ok).toBe(true);

    // Global transformer attached to endpoint automatically creates a transformer_ref bridge node
    const txRes = parseToolResult(
      await upsertTransformerTool.invoke(
        {
          functionName: "normalizeOrderInput",
          scope: "global",
          inputSchema: [{ name: "raw", type: "object" }],
          returnSchema: [{ name: "normalized", type: "object" }],
          customDependencies: [{ name: "lodash-es", version: "^4.17.21" }],
          packageImports: [
            { packageName: "lodash-es", namedImports: ["omit"] },
            { packageName: "slugify", defaultImport: "slugify" },
          ],
          attachToTargetNodeId: serviceId,
          attachToTargetHandle: getEndpointInHandle(endpointId),
        },
        RUN_CONFIG,
      ),
    );
    expect(txRes.ok).toBe(true);
    expect(txRes.packageImportsCount).toBe(2);
    expect(txRes.installedPackages).toEqual(
      expect.arrayContaining(["lodash-es@^4.17.21", "slugify@latest"]),
    );
    const txNode = mockStore.nodes.get(txRes.nodeId as string);
    const txData = txNode?.data as
      | { packageImports?: unknown[]; customDependencies?: unknown[] }
      | undefined;
    expect(txData?.packageImports).toHaveLength(2);
    expect(txData?.customDependencies).toHaveLength(2);

    // configure_transformer_packages: add another package + update code by functionName
    const pkgAddRes = parseToolResult(
      await configureTransformerPackagesTool.invoke(
        {
          functionName: "normalizeOrderInput",
          action: "add",
          packages: [{ packageName: "uuid", version: "^11.1.0", namedImports: ["v4"] }],
          code: "return { id: v4(), ...omit(raw, ['internal']) };",
        },
        RUN_CONFIG,
      ),
    );
    expect(pkgAddRes.ok).toBe(true);
    expect(pkgAddRes.installedPackages).toEqual(
      expect.arrayContaining(["lodash-es@^4.17.21", "slugify@latest", "uuid@^11.1.0"]),
    );
    const updatedTxData = mockStore.nodes.get(txRes.nodeId as string)?.data as
      | {
        packageImports?: Array<{ packageName: string; namedImports?: string[] }>;
        customDependencies?: Array<{ name: string; version?: string }>;
        code?: string;
        logicMode?: string;
      }
      | undefined;
    expect(updatedTxData?.packageImports).toHaveLength(3);
    expect(updatedTxData?.customDependencies).toHaveLength(3);
    expect(updatedTxData?.logicMode).toBe("code");
    expect(updatedTxData?.code).toContain("v4()");

    // configure_transformer_packages: remove slugify
    const pkgRemoveRes = parseToolResult(
      await configureTransformerPackagesTool.invoke(
        {
          nodeId: txRes.nodeId as string,
          action: "remove",
          packages: [{ packageName: "slugify" }],
        },
        RUN_CONFIG,
      ),
    );
    expect(pkgRemoveRes.ok).toBe(true);
    expect(pkgRemoveRes.installedPackages).toHaveLength(2);

    // search_npm_packages: queries registry.npmjs.org/-/v1/search
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        objects: [
          {
            package: {
              name: "uuid",
              version: "11.1.0",
              description: "RFC4122 (v1, v4, and v5) UUIDs",
              keywords: ["uuid", "guid", "rfc4122"],
              links: { npm: "https://www.npmjs.com/package/uuid" },
            },
          },
        ],
      }),
    } as Response);
    try {
      const searchRes = parseToolResult(
        await searchNpmPackagesTool.invoke({ query: "uuid", limit: 3 }, RUN_CONFIG),
      );
      expect(searchRes.ok).toBe(true);
      expect(searchRes.count).toBe(1);
      expect(searchRes.packages).toEqual([
        expect.objectContaining({
          name: "uuid",
          version: "11.1.0",
          npmUrl: "https://www.npmjs.com/package/uuid",
        }),
      ]);
    } finally {
      fetchSpy.mockRestore();
    }

    const refNodes = Array.from(mockStore.nodes.values()).filter((n) => n.type === "transformer_ref");
    expect(refNodes).toHaveLength(1);

    // Kafka topic + producer + consumer
    const kafkaRes = parseToolResult(
      await upsertKafkaAndEventsTool.invoke(
        {
          label: "Order Events",
          topics: [{ name: "order.created", fields: [{ name: "orderId", type: "string" }] }],
          producers: [{ serviceNodeId: serviceId, endpointId, topicName: "order.created" }],
          consumers: [{ serviceNodeId: serviceId, topicName: "order.created" }],
        },
        RUN_CONFIG,
      ),
    );
    expect(kafkaRes.ok).toBe(true);
    expect((kafkaRes.producerEventIds as string[]).length).toBe(1);
    expect((kafkaRes.consumerEventIds as string[]).length).toBe(1);

    const kafkaEdges = Array.from(mockStore.edges.values()).filter((e) => e.type === "message");
    expect(kafkaEdges).toHaveLength(2);
    expect(kafkaEdges.some((e) => String(e.targetHandle).startsWith("topics:in:"))).toBe(true);
    expect(kafkaEdges.some((e) => String(e.sourceHandle).startsWith("topics:out:"))).toBe(true);

    // LangGraph agent wired into endpoint
    const lgRes = parseToolResult(
      await upsertLangGraphAgentTool.invoke(
        {
          label: "FraudReviewer",
          provider: "groq",
          outputChannels: [{ name: "verdict", type: "sse" }],
          wireToService: { serviceNodeId: serviceId, endpointId },
        },
        RUN_CONFIG,
      ),
    );
    expect(lgRes.ok).toBe(true);
    expect(
      Array.from(mockStore.edges.values()).some(
        (e) =>
          e.source === lgRes.nodeId &&
          e.sourceHandle === LANGGRAPH_OUT_HANDLE &&
          e.target === serviceId &&
          e.targetHandle === getEndpointInHandle(endpointId),
      ),
    ).toBe(true);

    const summary = String(await inspectCanvasGraphTool.invoke({}, RUN_CONFIG));
    expect(summary).toContain("Orders Service");
    expect(summary).toContain("POST /api/orders");
    expect(summary).toContain("Order Events");
    expect(summary).toContain("FraudReviewer");
    expect(summary).toContain("transformer_ref");

    // Verify helper exports remain clean
    expect(getPublishedEventOutHandle("ev_1")).toBe("publishedEvents-out-ev_1");
    expect(getConsumedEventInHandle("ev_2")).toBe("consumedEvents-in-ev_2");
    expect(getMessagingResourceInHandle("topics", "t1")).toBe("topics:in:t1");
    expect(getMessagingResourceOutHandle("topics", "t1")).toBe("topics:out:t1");
    expect(getWebPageActionOutHandle("act_1")).toBe("events-act_1");
    expect(getSectionStateInHandle("sec_1", "st_1")).toBe("section-state-in-sec_1-st_1");
    expect(WEB_PAGE_IN_HANDLE).toBe("page-in");
  });

  it("coordinates WebApp, zones, layouts, and deduplicated WebPages via design_web_app_and_pages", async () => {
    const publicRes = parseToolResult(
      await designWebAppAndPagesTool.invoke(
        {
          appName: "Marketing Site",
          securityPosture: "public",
          pages: [
            { route: "/", label: "Landing", accessType: "public" },
            { route: "/pricing", label: "Pricing", accessType: "public" },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(publicRes.ok).toBe(true);
    expect(publicRes.securityPosture).toBe("public");
    expect((publicRes.zones as Array<{ id: string }>).map((z) => z.id)).toEqual(["public"]);
    const webAppId = String(publicRes.webAppNodeId);

    // Upgrade same WebApp to hybrid protected app with server-guard and auto-wired AuthNode
    const authRes = parseToolResult(
      await upsertAuthNodeTool.invoke(
        { label: "BetterAuth", autoProvisionAuthTables: false },
        RUN_CONFIG,
      ),
    );
    const authId = String(authRes.nodeId);

    const hybridRes = parseToolResult(
      await designWebAppAndPagesTool.invoke(
        {
          webAppNodeId: webAppId,
          appName: "Marketing Site",
          securityPosture: "hybrid",
          protectionMode: "server-guard",
          authNodeId: authId,
          pages: [
            { route: "/", label: "Landing", accessType: "public" },
            { route: "/pricing", label: "Pricing", accessType: "public" },
            { route: "/dashboard", label: "Dashboard", accessType: "private" },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(hybridRes.ok).toBe(true);
    expect(hybridRes.securityPosture).toBe("hybrid");
    const routes = (hybridRes.pages as Array<{ route?: string; isLayout: boolean }>)
      .filter((p) => !p.isLayout)
      .map((p) => p.route);
    expect(routes).toEqual(
      expect.arrayContaining(["/", "/not-found", "/pricing", "/login", "/register", "/dashboard"]),
    );

    // Auth -> WebApp edge auto-wired
    const authEdge = Array.from(mockStore.edges.values()).find(
      (e) => e.source === authId && e.target === webAppId && e.sourceHandle === AUTH_OUT_HANDLE,
    );
    expect(authEdge).toBeDefined();
  });

  it("configures BetterAuth canonical SchemaView tables, FKs, and links all 8 redirect pages", async () => {
    const authRes = parseToolResult(
      await configureAuthTool.invoke(
        {
          label: "SaaS Auth",
          oauthProviders: ["google"],
          passkey: true,
          twoFactor: true,
          rbac: { roles: ["user", "admin"], defaultRole: "user", adminRoles: ["admin"] },
          organization: { enabled: true, roles: ["owner", "admin", "member"], teams: true },
          redirects: {
            signInPageUrl: "/login",
            signUpPageUrl: "/register",
            signInRedirectUrl: "/dashboard",
            signUpRedirectUrl: "/onboarding",
            signOutRedirectUrl: "/",
            unauthorizedUrl: "/unauthorized",
            pricingUrl: "/pricing",
            callbackUrl: "/api/auth/callback",
          },
        },
        RUN_CONFIG,
      ),
    );
    expect(authRes.ok).toBe(true);
    const authId = String(authRes.nodeId);

    const entityNames = Array.from(mockStore.nodes.values())
      .filter((n) => n.type === "entity")
      .map((n) => (n.data as { tableName?: string }).tableName);
    expect(entityNames).toEqual(
      expect.arrayContaining([
        "user",
        "session",
        "account",
        "verification",
        "organization",
        "member",
        "invitation",
        "team",
        "teamMember",
        "passkey",
        "twoFactor",
        "jwks",
      ]),
    );
    const fkEdges = Array.from(mockStore.edges.values()).filter((e) => e.type === "foreign-key");
    expect(fkEdges.length).toBeGreaterThanOrEqual(4);

    // Build WebApp + pages and verify AuthNode redirects.*NodeId auto-link to created pages
    const appRes = parseToolResult(
      await designWebAppAndPagesTool.invoke(
        {
          appName: "Protected Portal",
          authNodeId: authId,
          securityPosture: "hybrid",
          redirects: {
            signInPageUrl: "/login",
            signUpPageUrl: "/register",
            signInRedirectUrl: "/dashboard",
            signUpRedirectUrl: "/onboarding",
            signOutRedirectUrl: "/",
            unauthorizedUrl: "/unauthorized",
            pricingUrl: "/pricing",
          },
          pages: [
            { route: "/", label: "Landing", accessType: "public" },
            { route: "/dashboard", label: "Dashboard", accessType: "private" },
            { route: "/admin", label: "Admin", accessType: "role-gated", allowedRoles: ["admin"] },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(appRes.ok).toBe(true);
    const routes = (appRes.pages as Array<{ route?: string; isLayout: boolean }>)
      .filter((p) => !p.isLayout)
      .map((p) => p.route);
    expect(routes).toEqual(
      expect.arrayContaining([
        "/",
        "/not-found",
        "/login",
        "/register",
        "/dashboard",
        "/onboarding",
        "/unauthorized",
        "/pricing",
        "/admin",
      ]),
    );

    const updatedAuth = mockStore.nodes.get(authId)?.data as {
      redirects?: Record<string, string | undefined>;
    };
    expect(updatedAuth.redirects?.signInPageNodeId).toBeDefined();
    expect(updatedAuth.redirects?.signUpPageNodeId).toBeDefined();
    expect(updatedAuth.redirects?.signInRedirectNodeId).toBeDefined();
    expect(updatedAuth.redirects?.signUpRedirectNodeId).toBeDefined();
    expect(updatedAuth.redirects?.unauthorizedNodeId).toBeDefined();
    expect(updatedAuth.redirects?.pricingNodeId).toBeDefined();
  });

  it("formats human-readable summaries for all schema, gateway, and service tool arguments", () => {
    expect(
      formatToolCallLog("upsert_database_and_entity", {
        databaseLabel: "Core DB",
        dbEngine: "postgres",
        entities: [{ label: "Users", tableName: "users" }, { label: "Tasks" }],
      }),
    ).toBe("Schema DB/Entity: Core DB (Users, Tasks)");

    expect(
      formatToolCallLog("upsert_database_and_entity", {
        dbEngine: "postgres",
        entities: [{ tableName: "orders" }],
      }),
    ).toBe("Schema DB/Entity: POSTGRES (orders)");

    expect(formatToolCallLog("upsert_database_and_entity", {})).toBe(
      "Schema DB/Entity: Database",
    );

    expect(
      formatToolCallLog("upsert_redis_instance_and_schema", {
        instanceLabel: "Session Cache",
        schemaLabel: "UserSession",
      }),
    ).toBe("Schema Redis: UserSession");

    expect(
      formatToolCallLog("upsert_service_endpoint", {
        method: "POST",
        route: "/api/tasks",
      }),
    ).toBe("Endpoint: POST /api/tasks");

    expect(
      formatToolCallLog("upsert_custom_hook", {
        hookName: "useTaskStream",
      }),
    ).toBe("Hook: useTaskStream");

    expect(
      formatToolCallLog("design_web_app_and_pages", {
        appName: "TaskFlow",
        pages: [{ route: "/" }, { route: "/dashboard" }],
      }),
    ).toBe("WebApp & Pages: TaskFlow (2 pages)");

    expect(formatToolCallLog("configure_auth", { label: "Auth" })).toBe(
      "Auth Server: Auth",
    );

    expect(formatToolCallLog("delete_graph_edge", { edgeId: "edge_1" })).toBe(
      "Removing edge edge_1",
    );
  });

  it("rejects WebApp-vs-Service confusion across upsert_service, upsert_web_app, and design_web_app_and_pages", async () => {
    const confusedServiceRes = parseToolResult(
      await upsertServiceTool.invoke(
        {
          label: "webApp",
          description: "Next.js v16 web application with public and private zones",
          techStack: "nextjs",
          techVersion: "16.x",
          port: 3000,
        },
        RUN_CONFIG,
      ),
    );
    expect(confusedServiceRes.ok).toBe(false);
    expect(confusedServiceRes.error).toBe("wrong_node_type_for_webapp");
    expect(Array.from(mockStore.nodes.values()).filter((n) => n.type === "service")).toHaveLength(0);

    // Legitimate standalone Next.js API backend service still succeeds
    const validApiServiceRes = parseToolResult(
      await upsertServiceTool.invoke(
        {
          label: "Orders API",
          description: "REST API service for order processing",
          techStack: "nextjs",
          techVersion: "16.x",
        },
        RUN_CONFIG,
      ),
    );
    expect(validApiServiceRes.ok).toBe(true);
    const serviceId = String(validApiServiceRes.nodeId);

    // Create real WebApp node
    const webAppRes = parseToolResult(
      await upsertWebAppTool.invoke({ label: "Customer Portal" }, RUN_CONFIG),
    );
    expect(webAppRes.ok).toBe(true);
    const webAppId = String(webAppRes.nodeId);

    // Passing webApp nodeId to upsert_service fails with node_type_mismatch
    const mismatchSvcRes = parseToolResult(
      await upsertServiceTool.invoke(
        { nodeId: webAppId, label: "Orders API" },
        RUN_CONFIG,
      ),
    );
    expect(mismatchSvcRes.ok).toBe(false);
    expect(mismatchSvcRes.error).toBe("node_type_mismatch");

    // Passing service nodeId to upsert_web_app or design_web_app_and_pages fails with node_type_mismatch
    const mismatchAppRes = parseToolResult(
      await upsertWebAppTool.invoke(
        { nodeId: serviceId, label: "Customer Portal" },
        RUN_CONFIG,
      ),
    );
    expect(mismatchAppRes.ok).toBe(false);
    expect(mismatchAppRes.error).toBe("node_type_mismatch");

    const mismatchBundleRes = parseToolResult(
      await designWebAppAndPagesTool.invoke(
        {
          webAppNodeId: serviceId,
          appName: "Customer Portal",
          pages: [{ route: "/", label: "Landing" }],
        },
        RUN_CONFIG,
      ),
    );
    expect(mismatchBundleRes.ok).toBe(false);
    expect(mismatchBundleRes.error).toBe("node_type_mismatch");
  });

  it("persists declarative WebPageNode events/actionSteps and ServiceNode pipelineSteps without code and wires cleanly without duplicates", async () => {
    const dbRes = parseToolResult(
      await upsertDatabaseAndEntityTool.invoke(
        {
          dbEngine: "postgres",
          entities: [
            {
              label: "Task",
              tableName: "tasks",
              columns: [
                { name: "id", type: "uuid", isPrimaryKey: true, isNotNull: true },
                { name: "title", type: "text", isNotNull: true },
              ],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    const taskEntityId = String((dbRes.entities as Array<{ id: string }>)[0]!.id);

    const bundleRes = parseToolResult(
      await designWebAppAndPagesTool.invoke(
        {
          appName: "Tasks App",
          securityPosture: "public",
          pages: [{ route: "/tasks", label: "Tasks", accessType: "public" }],
        },
        RUN_CONFIG,
      ),
    );
    const tasksPageId = String(
      (bundleRes.pages as Array<{ nodeId: string; route: string }>).find((p) => p.route === "/tasks")!.nodeId,
    );

    const secRes = parseToolResult(
      await upsertWebPageSectionTool.invoke(
        {
          webPageNodeId: tasksPageId,
          name: "Task Creator",
          stateObjects: [
            { name: "title", type: "string", defaultValue: "" },
            { name: "tasks", type: "Task[]", isArray: true },
          ],
          actions: [
            {
              name: "createTask",
              event: "submit",
              actionSteps: [
                {
                  type: "api_call",
                  method: "POST",
                  route: "/api/tasks",
                  requestBindings: [
                    { slot: "body", targetField: "title", source: { kind: "state_var", stateKey: "title" } },
                  ],
                },
                {
                  type: "state_mutation",
                  stateTargetKind: "local",
                  stateKey: "tasks",
                  stateUpdateType: "append",
                },
                {
                  type: "notification",
                  notifyType: "toast",
                  notifyLevel: "success",
                  notifyMessage: "Task created",
                },
              ],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(secRes.ok).toBe(true);
    const actionId = String((secRes.actions as Array<{ id: string }>)[0]!.id);

    const svcRes = parseToolResult(
      await upsertServiceTool.invoke({ label: "Tasks Service", techStack: "express" }, RUN_CONFIG),
    );
    const serviceId = String(svcRes.nodeId);

    const epRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: serviceId,
          method: "POST",
          route: "/api/tasks",
          requestBodyFields: [{ name: "title", type: "string", required: true }],
          responseBodyFields: [{ name: "id", type: "string" }, { name: "title", type: "string" }],
          pipelineSteps: [
            {
              name: "createTaskRecord",
              type: "db_operation",
              tableNodeId: taskEntityId,
              operationId: "createTask",
              outputVariable: "createdTask",
              inputBindings: [{ argName: "title", source: { kind: "req_body", field: "title" } }],
            },
            {
              name: "returnCreated",
              type: "return_response",
              statusCode: 201,
              inputBindings: [{ argName: "body", source: { kind: "step_output", stepId: "createTaskRecord" } }],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(epRes.ok).toBe(true);
    const endpointId = String(epRes.endpointId);

    // Wire WebPage action -> Service endpoint and db_ref -> Service endpoint
    const pageWire = parseToolResult(
      await connectGraphNodesTool.invoke(
        {
          sourceNodeId: tasksPageId,
          targetNodeId: serviceId,
          sourceHandle: getWebPageActionOutHandle(actionId),
          targetHandle: getEndpointInHandle(endpointId),
        },
        RUN_CONFIG,
      ),
    );
    expect(pageWire.ok).toBe(true);

    const dbRefWire = parseToolResult(
      await upsertDbRefTool.invoke(
        {
          entityNodeId: taskEntityId,
          databaseId: String(dbRes.databaseId),
          wireToService: { serviceNodeId: serviceId, endpointId, operationName: "createTask" },
        },
        RUN_CONFIG,
      ),
    );
    expect(dbRefWire.ok).toBe(true);

    const pageSections = (mockStore.nodes.get(tasksPageId)?.data as {
      sections?: Array<{ name?: string; actions: Array<{ event: string; actionSteps: Array<Record<string, unknown>> }> }>;
    }).sections!;
    const creatorSection = pageSections.find((s) => s.name === "Task Creator")!;
    const createAction = creatorSection.actions[0]!;
    expect(createAction.event).toBe("submit");
    expect(createAction.actionSteps).toHaveLength(3);
    expect(createAction.actionSteps[0]!.order).toBe(1);
    expect(createAction.actionSteps[0]!.endpointId).toBe(endpointId);

    const epSteps = (mockStore.endpoints.get(`${serviceId}::${endpointId}`)?.pipelineSteps as Array<
      Record<string, unknown>
    >)!;
    expect(epSteps).toHaveLength(2);
    expect(epSteps[0]!.type).toBe("db_operation");
    expect(epSteps[0]!.dbRefNodeId).toBe(dbRefWire.nodeId);
    expect(epSteps[1]!.type).toBe("return_response");
  });

  it("enforces fixed read-only schema on canonical BetterAuth entities across auth provisioning, db tools, and patch_node_data", async () => {
    const authRes = parseToolResult(
      await configureAuthTool.invoke(
        {
          label: "Auth",
          autoProvisionAuthTables: true,
        },
        RUN_CONFIG,
      ),
    );
    expect(authRes.ok).toBe(true);

    const userNode = Array.from(mockStore.nodes.values()).find(
      (n) => n.type === "entity" && (n.data as { tableName?: string }).tableName === "user",
    )!;
    expect(userNode).toBeDefined();
    expect((userNode.data as { readOnly?: boolean }).readOnly).toBe(true);
    expect((userNode.data as { systemBadge?: string }).systemBadge).toBe("auth");
    const canonicalUserColCount = ((userNode.data as { columns?: unknown[] }).columns || []).length;

    // Attempting to overwrite `user` with custom columns via upsert_database_and_entity keeps canonical schema
    const dbOverwrite = parseToolResult(
      await upsertDatabaseAndEntityTool.invoke(
        {
          dbEngine: "postgres",
          entities: [
            {
              label: "user",
              tableName: "user",
              columns: [{ name: "id", type: "TEXT", isPrimaryKey: true }],
              indexes: [{ name: "idx_bad", columns: "id" }],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(dbOverwrite.ok).toBe(true);
    const userNodeId = String(userNode.nodeId);
    const afterOverwrite = mockStore.nodes.get(userNodeId)!;
    expect(((afterOverwrite.data as { columns?: unknown[] }).columns || []).length).toBe(canonicalUserColCount);
    expect((afterOverwrite.data as { readOnly?: boolean }).readOnly).toBe(true);
    expect((afterOverwrite.data as { systemBadge?: string }).systemBadge).toBe("auth");

    // Attempting to mutate columns via patch_node_data is rejected
    const patchRes = parseToolResult(
      await patchNodeDataTool.invoke(
        {
          nodeId: userNodeId,
          dataPatch: {
            columns: [{ name: "id", type: "TEXT", isPrimaryKey: true }],
          },
        },
        RUN_CONFIG,
      ),
    );
    expect(patchRes.ok).toBe(false);
    expect(patchRes.error).toBe("readonly_system_entity");
  });

  it("auto-provisions and locks canonical LangGraph checkpointer SchemaView tables just like BetterAuth", async () => {
    const lgRes = parseToolResult(
      await upsertLangGraphAgentTool.invoke(
        {
          label: "Support Agent",
          provider: "groq",
          checkpointer: "postgres",
        },
        RUN_CONFIG,
      ),
    );
    expect(lgRes.ok).toBe(true);
    expect(lgRes.checkpointer).toBe("postgres");
    expect(lgRes.checkpointerNodeId).toBeDefined();

    const entityTables = Array.from(mockStore.nodes.values())
      .filter((n) => n.type === "entity")
      .map((n) => (n.data as { tableName?: string }).tableName);
    expect(entityTables).toEqual(
      expect.arrayContaining([
        "checkpoints",
        "checkpoint_blobs",
        "checkpoint_writes",
        "checkpoint_migrations",
      ]),
    );

    const checkpointsNode = Array.from(mockStore.nodes.values()).find(
      (n) => n.type === "entity" && (n.data as { tableName?: string }).tableName === "checkpoints",
    )!;
    expect((checkpointsNode.data as { readOnly?: boolean }).readOnly).toBe(true);
    expect((checkpointsNode.data as { systemBadge?: string }).systemBadge).toBe("langgraph");
    const canonicalColCount = ((checkpointsNode.data as { columns?: unknown[] }).columns || []).length;

    // Attempting to overwrite `checkpoints` via upsert_database_and_entity keeps canonical schema
    await upsertDatabaseAndEntityTool.invoke(
      {
        dbEngine: "postgres",
        entities: [
          {
            label: "checkpoints",
            tableName: "checkpoints",
            columns: [{ name: "id", type: "TEXT", isPrimaryKey: true }],
          },
        ],
      },
      RUN_CONFIG,
    );
    const afterOverwrite = mockStore.nodes.get(String(checkpointsNode.nodeId))!;
    expect(((afterOverwrite.data as { columns?: unknown[] }).columns || []).length).toBe(canonicalColCount);
    expect((afterOverwrite.data as { systemBadge?: string }).systemBadge).toBe("langgraph");

    const patchRes = parseToolResult(
      await patchNodeDataTool.invoke(
        {
          nodeId: String(checkpointsNode.nodeId),
          dataPatch: { columns: [{ name: "id", type: "TEXT", isPrimaryKey: true }] },
        },
        RUN_CONFIG,
      ),
    );
    expect(patchRes.ok).toBe(false);
    expect(patchRes.error).toBe("readonly_system_entity");
  });

  it("auto-maps db_operation inputBindings across upsert_service_endpoint and upsert_db_ref wireToService", async () => {
    const dbRes = parseToolResult(
      await upsertDatabaseAndEntityTool.invoke(
        {
          dbEngine: "postgres",
          entities: [
            {
              label: "conversations",
              tableName: "conversations",
              columns: [
                { name: "id", type: "uuid", isPrimaryKey: true, isNotNull: true },
                { name: "user_id", type: "uuid", isNotNull: true },
                { name: "title", type: "text", isNotNull: true },
              ],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    const convEntityId = String((dbRes.entities as Array<{ id: string }>)[0]!.id);

    const svcRes = parseToolResult(
      await upsertServiceTool.invoke({ label: "Conversations API", techStack: "express" }, RUN_CONFIG),
    );
    const svcId = String(svcRes.nodeId);

    // 1. upsert_service_endpoint with tableName instead of entityId and empty inputBindings
    const createEpRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: svcId,
          method: "POST",
          route: "/api/conversations",
          requireAuth: true,
          requestBodyFields: [{ name: "title", type: "string", required: true }],
          pipelineSteps: [
            {
              name: "insertConversation",
              type: "db_operation",
              tableNodeId: "conversations",
              operationId: "createConversation",
              outputVariable: "createdConversation",
            },
            {
              name: "sendCreated",
              type: "return_response",
              statusCode: 201,
              inputBindings: [{ argName: "body", source: { kind: "step_output", stepId: "insertConversation" } }],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(createEpRes.ok).toBe(true);
    const createEpId = String(createEpRes.endpointId);
    const createEp = mockStore.endpoints.get(`${svcId}::${createEpId}`)!;
    const createStep = (createEp.pipelineSteps as Array<Record<string, unknown>>)[0]!;
    expect(createStep.tableNodeId).toBe(convEntityId);
    expect(createStep.operationId).toBe("auto-create-conversations");
    expect((createStep.functionRef as { name?: string })?.name).toBe("createConversation");
    expect(createStep.inputBindings).toEqual(
      expect.arrayContaining([
        { argName: "user_id", source: { kind: "auth", field: "userId" } },
        { argName: "title", source: { kind: "req_body", field: "title" } },
      ]),
    );

    // 2. upsert_db_ref wireToService on GET /api/conversations/:id auto-maps PK from req_params
    const getEpRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: svcId,
          method: "GET",
          route: "/api/conversations/:id",
          pipelineSteps: [
            {
              name: "returnConversation",
              type: "return_response",
              statusCode: 200,
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    const getEpId = String(getEpRes.endpointId);

    const wireRes = parseToolResult(
      await upsertDbRefTool.invoke(
        {
          entityNodeId: convEntityId,
          databaseId: String(dbRes.databaseId),
          wireToService: {
            serviceNodeId: svcId,
            endpointId: getEpId,
            operationName: "findConversationById",
          },
        },
        RUN_CONFIG,
      ),
    );
    expect(wireRes.ok).toBe(true);

    const getEp = mockStore.endpoints.get(`${svcId}::${getEpId}`)!;
    const getSteps = getEp.pipelineSteps as Array<Record<string, unknown>>;
    const dbStep = getSteps.find((s) => s.type === "db_operation")!;
    expect(dbStep.dbRefNodeId).toBe(wireRes.nodeId);
    expect((dbStep.functionRef as { name?: string })?.name).toBe("findConversationById");
    expect(dbStep.inputBindings).toEqual([
      { argName: "id", source: { kind: "req_params", field: "id" } },
    ]);

    // 3. Index-based and custom entity dbOperations are checked, resolved, and mapped
    const entityRecord = mockStore.nodes.get(convEntityId)!;
    entityRecord.data = toNodeDataRecord(
      {
        ...(entityRecord.data || {}),
        indexes: [{ name: "idx_conversations_user_id", columns: "user_id" }],
        dbOperations: [
          {
            id: "custom-archive-conv",
            name: "archiveConversation",
            kind: "custom",
            params: [
              { name: "conversationId", type: "string", required: true },
              { name: "archivedBy", type: "string", required: true },
            ],
          },
        ],
      },
      convEntityId,
    );

    const byUserEpRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: svcId,
          method: "GET",
          route: "/api/users/:user_id/conversations",
          pipelineSteps: [
            {
              name: "loadUserConversations",
              type: "db_operation",
              tableNodeId: convEntityId,
              operationId: "findAllConversationsByUserId",
              outputVariable: "conversations",
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    const byUserEp = mockStore.endpoints.get(`${svcId}::${byUserEpRes.endpointId}`)!;
    const byUserStep = (byUserEp.pipelineSteps as Array<Record<string, unknown>>)[0]!;
    expect((byUserStep.functionRef as { name?: string })?.name).toBe("findAllConversationsByUserId");
    expect(byUserStep.inputBindings).toEqual([
      { argName: "user_id", source: { kind: "req_params", field: "user_id" } },
    ]);

    const archiveEpRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: svcId,
          method: "POST",
          route: "/api/conversations/:conversationId/archive",
          requestBodyFields: [{ name: "archivedBy", type: "string", required: true }],
          pipelineSteps: [
            {
              name: "archive",
              type: "db_operation",
              tableNodeId: convEntityId,
              operationId: "archiveConversation",
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    const archiveEp = mockStore.endpoints.get(`${svcId}::${archiveEpRes.endpointId}`)!;
    const archiveStep = (archiveEp.pipelineSteps as Array<Record<string, unknown>>)[0]!;
    expect(archiveStep.operationId).toBe("custom-archive-conv");
    expect((archiveStep.functionRef as { name?: string })?.name).toBe("archiveConversation");
    expect(archiveStep.inputBindings).toEqual(
      expect.arrayContaining([
        { argName: "conversationId", source: { kind: "req_params", field: "conversationId" } },
        { argName: "archivedBy", source: { kind: "req_body", field: "archivedBy" } },
      ]),
    );

    // 4. pipelineSteps items omitting `name` are accepted by schema and receive sensible default names
    const namelessStepsRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: svcId,
          method: "POST",
          route: "/api/conversations/quick",
          pipelineSteps: [
            { type: "auth_verify", outputVariable: "verifiedAuth" },
            { type: "db_operation", tableNodeId: convEntityId, operationId: "createConversation" },
            { type: "return_response", statusCode: 201 },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(namelessStepsRes.ok).toBe(true);
    const namelessEp = mockStore.endpoints.get(`${svcId}::${namelessStepsRes.endpointId}`)!;
    const namelessSteps = namelessEp.pipelineSteps as Array<{ name: string; type: string }>;
    expect(namelessSteps.map((s) => s.name)).toEqual([
      "verifiedAuth",
      "createConversation",
      "return_response",
    ]);

    // 5. Calling upsert_service_endpoint for same method+route reuses existing endpoint (no duplicate /health or POST /conversations)
    //    and upsert_db_ref without operationName links the existing create step instead of adding findAllConversationsResult
    const postAgainRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: svcId,
          method: "POST",
          route: "/api/conversations",
          requireAuth: true,
          requestBodyFields: [{ name: "title", type: "string", required: true }],
          pipelineSteps: [
            {
              name: "newConversation",
              type: "db_operation",
              tableNodeId: convEntityId,
              operationId: "createConversation",
              outputVariable: "newConversation",
            },
            {
              name: "Return Created",
              type: "return_response",
              statusCode: 201,
              inputBindings: [{ argName: "body", source: { kind: "step_output", stepId: "newConversation" } }],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(postAgainRes.endpointId).toBe(createEpId);

    const wirePostWithoutOpName = parseToolResult(
      await upsertDbRefTool.invoke(
        {
          entityNodeId: convEntityId,
          databaseId: String(dbRes.databaseId),
          wireToService: {
            serviceNodeId: svcId,
            endpointId: createEpId,
          },
        },
        RUN_CONFIG,
      ),
    );
    expect(wirePostWithoutOpName.ok).toBe(true);
    const finalPostEp = mockStore.endpoints.get(`${svcId}::${createEpId}`)!;
    const finalDbSteps = (finalPostEp.pipelineSteps as Array<Record<string, unknown>>).filter(
      (s) => s.type === "db_operation",
    );
    expect(finalDbSteps).toHaveLength(1);
    expect((finalDbSteps[0]!.functionRef as { name?: string })?.name).toBe("createConversation");
    expect(finalDbSteps[0]!.dbRefNodeId).toBe(wirePostWithoutOpName.nodeId);
  });

  it("auto-wires WebPage section api_call actions to matching Service endpoints and keeps connect_graph_nodes idempotent", async () => {
    const appRes = parseToolResult(
      await designWebAppAndPagesTool.invoke(
        {
          appName: "Chat App",
          securityPosture: "public",
          pages: [{ route: "/conversations/new", label: "New Conversation", accessType: "public" }],
        },
        RUN_CONFIG,
      ),
    );
    const pageId = String(
      (appRes.pages as Array<{ nodeId: string; route: string }>).find(
        (p) => p.route === "/conversations/new",
      )!.nodeId,
    );

    const svcRes = parseToolResult(
      await upsertServiceTool.invoke(
        { label: "Conversation Service", techStack: "express" },
        RUN_CONFIG,
      ),
    );
    const serviceId = String(svcRes.nodeId);

    const epRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: serviceId,
          method: "POST",
          route: "/conversations",
          requestBodyFields: [{ name: "title", type: "string", required: true }],
        },
        RUN_CONFIG,
      ),
    );
    const endpointId = String(epRes.endpointId);

    // Adding an action referencing POST /conversations auto-wires the edge to the Service endpoint
    const secRes = parseToolResult(
      await upsertWebPageSectionTool.invoke(
        {
          webPageNodeId: pageId,
          name: "New Conversation Form",
          actions: [
            {
              name: "createConversation",
              event: "submit",
              actionSteps: [
                {
                  type: "api_call",
                  method: "POST",
                  route: "/conversations",
                },
              ],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(secRes.ok).toBe(true);
    const sectionId = String(secRes.sectionId);
    const actionId = String((secRes.actions as Array<{ id: string }>)[0]!.id);
    expect(secRes.wiredEndpoints).toEqual([
      expect.objectContaining({
        actionId,
        actionName: "createConversation",
        serviceNodeId: serviceId,
        endpointId,
        method: "POST",
        route: "/conversations",
      }),
    ]);

    const matchingEdges = Array.from(mockStore.edges.values()).filter(
      (e) =>
        e.source === pageId &&
        e.target === serviceId &&
        e.sourceHandle === getWebPageActionOutHandle(actionId) &&
        e.targetHandle === getEndpointInHandle(endpointId),
    );
    expect(matchingEdges).toHaveLength(1);

    // Calling connect_graph_nodes again for the same edge is idempotent and does not duplicate or error
    const repeatWire = parseToolResult(
      await connectGraphNodesTool.invoke(
        {
          sourceNodeId: pageId,
          targetNodeId: serviceId,
          sourceHandle: getWebPageActionOutHandle(actionId),
          targetHandle: getEndpointInHandle(endpointId),
        },
        RUN_CONFIG,
      ),
    );
    expect(repeatWire.ok).toBe(true);
    expect(
      Array.from(mockStore.edges.values()).filter(
        (e) =>
          e.source === pageId &&
          e.target === serviceId &&
          e.sourceHandle === getWebPageActionOutHandle(actionId) &&
          e.targetHandle === getEndpointInHandle(endpointId),
      ),
    ).toHaveLength(1);

    // Updating the same section without passing action.id preserves the existing action ID & edge
    const secUpdateRes = parseToolResult(
      await upsertWebPageSectionTool.invoke(
        {
          webPageNodeId: pageId,
          sectionId,
          name: "New Conversation Form",
          actions: [
            {
              name: "createConversation",
              event: "submit",
              actionSteps: [
                {
                  type: "api_call",
                  method: "POST",
                  route: "/conversations",
                },
              ],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect((secUpdateRes.actions as Array<{ id: string }>)[0]!.id).toBe(actionId);
  });

  it("reuses existing service, endpoint, and page sections/actions instead of creating duplicates", async () => {
    const svc1 = parseToolResult(
      await upsertServiceTool.invoke(
        { label: "Conversation Service", techStack: "express" },
        RUN_CONFIG,
      ),
    );
    const serviceId = String(svc1.nodeId);

    // Calling upsert_service without nodeId but matching label reuses existing service node
    const svc2 = parseToolResult(
      await upsertServiceTool.invoke(
        { label: "conversation service", techStack: "express" },
        RUN_CONFIG,
      ),
    );
    expect(svc2.nodeId).toBe(serviceId);
    expect(Array.from(mockStore.nodes.values()).filter((n) => n.type === "service")).toHaveLength(1);

    const ep1 = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: serviceId,
          method: "POST",
          route: "/conversations",
          requestBodyFields: [{ name: "title", type: "string", required: true }],
          pipelineSteps: [
            {
              name: "createConv",
              type: "db_operation",
              operationId: "createConversation",
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    const epId = String(ep1.endpointId);

    // Calling upsert_service_endpoint with guessed endpointId and unnormalized route reuses existing endpoint and preserves pipelineSteps
    const ep2 = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: serviceId,
          endpointId: "guessed-create-conv",
          method: "POST",
          route: "conversations/",
        },
        RUN_CONFIG,
      ),
    );
    expect(ep2.endpointId).toBe(epId);
    const svcEndpoints = Array.from(mockStore.endpoints.values()).filter(
      (e) => e.nodeId === serviceId && e.type === "POST",
    );
    expect(svcEndpoints).toHaveLength(1);
    expect((svcEndpoints[0]!.pipelineSteps as unknown[]).length).toBe(1);

    const appRes = parseToolResult(
      await designWebAppAndPagesTool.invoke(
        {
          appName: "Chat App",
          securityPosture: "public",
          pages: [{ route: "/conversations/new", label: "New Conversation", accessType: "public" }],
        },
        RUN_CONFIG,
      ),
    );
    const pageId = String(
      (appRes.pages as Array<{ nodeId: string; route: string }>).find(
        (p) => p.route === "/conversations/new",
      )!.nodeId,
    );

    // First action reuses the empty default section instead of adding a second section
    const sec1 = parseToolResult(
      await upsertWebPageSectionTool.invoke(
        {
          webPageNodeId: pageId,
          name: "Conversation Form",
          actions: [{ name: "loadTemplates", event: "onMount" }],
        },
        RUN_CONFIG,
      ),
    );
    expect((mockStore.nodes.get(pageId)?.data as { sections?: unknown[] }).sections).toHaveLength(1);

    // Adding a second action to the same section (without sectionId) merges instead of replacing loadTemplates
    const sec2 = parseToolResult(
      await upsertWebPageSectionTool.invoke(
        {
          webPageNodeId: pageId,
          name: "Conversation Form",
          actions: [
            {
              name: "createConversation",
              event: "submit",
              actionSteps: [{ type: "api_call", method: "POST", route: "/conversations" }],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(sec2.sectionId).toBe(sec1.sectionId);
    const pageSections = (mockStore.nodes.get(pageId)?.data as {
      sections: Array<{ actions: Array<{ name: string }> }>;
    }).sections;
    expect(pageSections).toHaveLength(1);
    expect(pageSections[0]!.actions.map((a) => a.name)).toEqual([
      "loadTemplates",
      "createConversation",
    ]);
  });

  it("enforces auth protection and zone/RBAC/Org/Payments prerequisites in upsert_web_page", async () => {
    // Public-only WebApp with no AuthNode
    const appRes = parseToolResult(
      await upsertWebAppTool.invoke(
        {
          label: "Marketing Portal",
          zones: [{ id: "public", name: "Public", accessType: "public" }],
        },
        RUN_CONFIG,
      ),
    );
    expect(appRes.ok).toBe(true);
    const webAppId = String(appRes.nodeId);

    // Adding a private page without AuthNode fails with auth_protection_missing
    const noAuthPrivateRes = parseToolResult(
      await upsertWebPageTool.invoke(
        {
          webAppNodeId: webAppId,
          label: "Settings",
          route: "/settings",
          accessType: "private",
        },
        RUN_CONFIG,
      ),
    );
    expect(noAuthPrivateRes.ok).toBe(false);
    expect(noAuthPrivateRes.error).toBe("auth_protection_missing");

    // Adding a public page succeeds cleanly
    const publicRes = parseToolResult(
      await upsertWebPageTool.invoke(
        {
          webAppNodeId: webAppId,
          label: "About",
          route: "/about",
          accessType: "public",
        },
        RUN_CONFIG,
      ),
    );
    expect(publicRes.ok).toBe(true);
    expect(publicRes.accessType).toBe("public");

    // Configure AuthNode with empty RBAC roles and Org disabled first
    const authRes = parseToolResult(
      await upsertAuthNodeTool.invoke(
        { label: "BetterAuth", rbac: { roles: [] }, autoProvisionAuthTables: false },
        RUN_CONFIG,
      ),
    );
    expect(authRes.ok).toBe(true);
    const authId = String(authRes.nodeId);

    // Private page on a WebApp that has NO protected zone fails with protected_zone_missing
    const noZonePrivateRes = parseToolResult(
      await upsertWebPageTool.invoke(
        {
          webAppNodeId: webAppId,
          label: "Settings",
          route: "/settings",
          accessType: "private",
        },
        RUN_CONFIG,
      ),
    );
    expect(noZonePrivateRes.ok).toBe(false);
    expect(noZonePrivateRes.error).toBe("protected_zone_missing");

    // Add a protected zone
    const zoneRes = parseToolResult(
      await manageWebAppZoneTool.invoke(
        {
          webAppNodeId: webAppId,
          zoneId: "private",
          name: "Protected Routes",
          accessType: "protected",
          protectionMode: "middleware",
        },
        RUN_CONFIG,
      ),
    );
    expect(zoneRes.ok).toBe(true);

    // Role-gated page fails when AuthNode has no rbac.roles configured
    const noRbacRes = parseToolResult(
      await upsertWebPageTool.invoke(
        {
          webAppNodeId: webAppId,
          label: "Admin",
          route: "/admin",
          accessType: "role-gated",
          allowedRoles: ["admin"],
        },
        RUN_CONFIG,
      ),
    );
    expect(noRbacRes.ok).toBe(false);
    expect(noRbacRes.error).toBe("rbac_not_configured");

    // Org-gated page fails when AuthNode has organization disabled
    const noOrgRes = parseToolResult(
      await upsertWebPageTool.invoke(
        {
          webAppNodeId: webAppId,
          label: "Team",
          route: "/team",
          accessType: "org-gated",
          allowedOrgRoles: ["owner", "admin"],
        },
        RUN_CONFIG,
      ),
    );
    expect(noOrgRes.ok).toBe(false);
    expect(noOrgRes.error).toBe("org_not_configured");

    // Payment-gated page fails when no PaymentsNode is configured
    const noPayRes = parseToolResult(
      await upsertWebPageTool.invoke(
        {
          webAppNodeId: webAppId,
          label: "Pro",
          route: "/pro",
          accessType: "payment-gated",
          requiredPlans: ["pro"],
        },
        RUN_CONFIG,
      ),
    );
    expect(noPayRes.ok).toBe(false);
    expect(noPayRes.error).toBe("payments_not_configured");

    // Enable RBAC on AuthNode, then role-gated without allowedRoles fails, and with allowedRoles succeeds
    await upsertAuthNodeTool.invoke(
      {
        nodeId: authId,
        rbac: { roles: ["user", "admin"], defaultRole: "user", adminRoles: ["admin"] },
        autoProvisionAuthTables: false,
      },
      RUN_CONFIG,
    );

    const missingRolesRes = parseToolResult(
      await upsertWebPageTool.invoke(
        {
          webAppNodeId: webAppId,
          label: "Admin",
          route: "/admin",
          accessType: "role-gated",
        },
        RUN_CONFIG,
      ),
    );
    expect(missingRolesRes.ok).toBe(false);
    expect(missingRolesRes.error).toBe("allowed_roles_missing");

    const adminRes = parseToolResult(
      await upsertWebPageTool.invoke(
        {
          webAppNodeId: webAppId,
          label: "Admin",
          route: "/admin",
          accessType: "role-gated",
          allowedRoles: ["admin"],
        },
        RUN_CONFIG,
      ),
    );
    expect(adminRes.ok).toBe(true);
    expect(adminRes.accessType).toBe("role-gated");
    expect(adminRes.zoneId).toBe("private");
    const savedAdmin = mockStore.nodes.get(String(adminRes.nodeId))?.data as {
      accessType?: string;
      requireAuth?: boolean;
      allowedRoles?: string[];
      authNodeId?: string;
    };
    expect(savedAdmin.accessType).toBe("role-gated");
    expect(savedAdmin.requireAuth).toBe(true);
    expect(savedAdmin.allowedRoles).toEqual(["admin"]);
    expect(savedAdmin.authNodeId).toBe(authId);

    // Explicitly wiring a private page into public zone is rejected
    const mismatchRes = parseToolResult(
      await upsertWebPageTool.invoke(
        {
          webAppNodeId: webAppId,
          zoneId: "public",
          label: "Secret",
          route: "/secret",
          accessType: "private",
        },
        RUN_CONFIG,
      ),
    );
    expect(mismatchRes.ok).toBe(false);
    expect(mismatchRes.error).toBe("zone_access_mismatch");
  });

  it("wires newly added WebPage to exact WebApp zone handleId even for UI zone-private / custom handleIds", async () => {
    const authRes = parseToolResult(
      await upsertAuthNodeTool.invoke(
        { label: "Auth", autoProvisionAuthTables: false },
        RUN_CONFIG,
      ),
    );
    const uiWebAppId = "99aa3381-4f48-4f85-b421-54d9ce663f3b";
    mockStore.nodes.set(uiWebAppId, {
      nodeId: uiWebAppId,
      type: "webApp",
      position: { x: 0, y: 0 },
      data: {
        label: "Web App",
        authNodeId: String(authRes.nodeId),
        zones: [
          { id: "zone-public", name: "Public", handleId: "public-in", accessType: "public" },
          { id: "zone-private", name: "Private", handleId: "private-in", accessType: "protected" },
        ],
      },
    });

    const settingsRes = parseToolResult(
      await upsertWebPageTool.invoke(
        {
          webAppNodeId: uiWebAppId,
          label: "Settings",
          route: "/settings",
          accessType: "private",
        },
        RUN_CONFIG,
      ),
    );
    expect(settingsRes.ok).toBe(true);
    expect(settingsRes.zoneId).toBe("zone-private");

    const wiredEdge = Array.from(mockStore.edges.values()).find(
      (e) => e.source === uiWebAppId && e.target === settingsRes.nodeId,
    );
    expect(wiredEdge).toBeDefined();
    expect(wiredEdge?.sourceHandle).toBe("private-in");
    expect(wiredEdge?.targetHandle).toBe(WEB_PAGE_IN_HANDLE);
  });

  it("forces created_at/updated_at timestamp columns to isNotNull: false when creating entity nodes", async () => {
    const dbRes = parseToolResult(
      await upsertDatabaseAndEntityTool.invoke(
        {
          dbEngine: "postgres",
          entities: [
            {
              label: "Tasks",
              tableName: "tasks",
              columns: [
                { name: "id", type: "uuid", isPrimaryKey: true, isNotNull: true },
                { name: "title", type: "text", isNotNull: true },
                { name: "created_at", type: "timestamptz", isNotNull: true },
                { name: "updated_at", type: "timestamptz", isNotNull: true },
                { name: "createdAt", type: "timestamptz", isNotNull: true },
                { name: "updatedAt", type: "timestamptz", isNotNull: true },
              ],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(dbRes.ok).toBe(true);
    const entityId = String((dbRes.entities as Array<{ id: string }>)[0]!.id);
    const entityNode = mockStore.nodes.get(entityId);
    const entityData = entityNode?.data as
      | { columns?: Array<{ name: string; isNotNull?: boolean }> }
      | undefined;
    const cols = entityData?.columns || [];
    expect(cols.find((c) => c.name === "id")?.isNotNull).toBe(true);
    expect(cols.find((c) => c.name === "title")?.isNotNull).toBe(true);
    expect(cols.find((c) => c.name === "created_at")?.isNotNull).toBe(false);
    expect(cols.find((c) => c.name === "updated_at")?.isNotNull).toBe(false);
    expect(cols.find((c) => c.name === "createdAt")?.isNotNull).toBe(false);
    expect(cols.find((c) => c.name === "updatedAt")?.isNotNull).toBe(false);
  });

  it("resolves step_output stepId references and step-specific configs in upsert_service_endpoint", async () => {
    mockStore.nodes.set("auth-1", {
      nodeId: "auth-1",
      type: "auth",
      position: { x: 0, y: 0 },
      data: { label: "Auth", framework: "better_auth" },
    });

    const dbRes = parseToolResult(
      await upsertDatabaseAndEntityTool.invoke(
        {
          dbEngine: "postgres",
          entities: [
            {
              label: "Tasks",
              tableName: "tasks",
              columns: [
                { name: "id", type: "uuid", isPrimaryKey: true, isNotNull: true },
                { name: "user_id", type: "uuid", isNotNull: true },
                { name: "title", type: "text", isNotNull: true },
              ],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(dbRes.ok).toBe(true);

    const svcRes = parseToolResult(
      await upsertServiceTool.invoke({ label: "Tasks API", techStack: "express" }, RUN_CONFIG),
    );
    const svcId = String(svcRes.nodeId);

    const epRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: svcId,
          method: "POST",
          route: "/api/tasks",
          requestBodyFields: [{ name: "title", type: "string", required: true }],
          pipelineSteps: [
            {
              name: "Verify Auth",
              type: "auth_verify",
            },
            {
              name: "insertTask",
              type: "db_operation",
              tableNodeId: "tasks",
              operationId: "createTask",
              outputVariable: "createdTask",
            },
            {
              name: "Send Created",
              type: "return_response",
              inputBindings: [
                {
                  argName: "body",
                  source: { kind: "step_output", stepId: "insertTask" },
                },
              ],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(epRes.ok).toBe(true);
    const epId = String(epRes.endpointId);
    const ep = mockStore.endpoints.get(`${svcId}::${epId}`)!;
    const steps = ep.pipelineSteps as Array<Record<string, unknown>>;
    expect(steps).toHaveLength(3);

    const authStep = steps[0]!;
    expect(authStep.authVerifyAuthNodeId).toBe("auth-1");
    expect(authStep.authVerifyMode).toBe("auto");
    expect(authStep.outputVariable).toBe("authUser");
    expect(authStep.inputBindings).toEqual([
      { argName: "token", source: { kind: "req_headers", field: "Authorization" } },
    ]);
    expect(
      (ep.headers as Array<{ name: string }>).some((h) => h.name === "Authorization"),
    ).toBe(true);

    const dbStep = steps[1]!;
    expect(dbStep.inputBindings).toEqual(
      expect.arrayContaining([
        {
          argName: "user_id",
          source: { kind: "step_output", stepId: authStep.id, field: "userId" },
        },
        { argName: "title", source: { kind: "req_body", field: "title" } },
      ]),
    );

    const retStep = steps[2]!;
    expect(retStep.statusCode).toBe(201);
    expect(retStep.responseMode).toBe("json");
    expect(retStep.inputBindings).toEqual([
      {
        argName: "body",
        source: { kind: "step_output", stepId: dbStep.id, field: "" },
      },
    ]);

    // Re-updating without explicit step IDs preserves existing step IDs, resolves outputVariable refs,
    // and strips accidental step-name/outputVariable values from `source.field`
    const updateRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: svcId,
          endpointId: epId,
          method: "POST",
          route: "/api/tasks",
          pipelineSteps: [
            { name: "Verify Auth", type: "auth_verify" },
            {
              name: "insertTask",
              type: "db_operation",
              tableNodeId: "tasks",
              operationId: "createTask",
              outputVariable: "createdTask",
            },
            {
              name: "Send Created",
              type: "return_response",
              inputBindings: [
                {
                  argName: "body",
                  source: { kind: "step_output", stepId: "createdTask", field: "insertTask" },
                },
                {
                  argName: "id",
                  source: { kind: "step_output", stepId: "createdTask", field: "createdTask" },
                },
              ],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(updateRes.ok).toBe(true);
    const updatedEp = mockStore.endpoints.get(`${svcId}::${epId}`)!;
    const updatedSteps = updatedEp.pipelineSteps as Array<Record<string, unknown>>;
    expect(updatedSteps[0]!.id).toBe(authStep.id);
    expect(updatedSteps[1]!.id).toBe(dbStep.id);
    expect(updatedSteps[2]!.id).toBe(retStep.id);
    expect(updatedSteps[2]!.inputBindings).toEqual([
      {
        argName: "body",
        source: { kind: "step_output", stepId: dbStep.id, field: "" },
      },
      {
        argName: "id",
        source: { kind: "step_output", stepId: dbStep.id, field: "id" },
      },
    ]);
  });

  it("auto-provisions and wires a Resend email node when email-based auth (magicLink / verification) is enabled", async () => {
    const magicAuthRes = parseToolResult(
      await configureAuthTool.invoke(
        {
          label: "MagicAuth",
          magicLink: true,
        },
        RUN_CONFIG,
      ),
    );
    expect(magicAuthRes.ok).toBe(true);
    expect(magicAuthRes.emailNodeId).toBeTruthy();

    const emailNodes = Array.from(mockStore.nodes.values()).filter((n) => n.type === "email");
    expect(emailNodes).toHaveLength(1);
    const emailNode = emailNodes[0]!;
    expect(emailNode.nodeId).toBe(magicAuthRes.emailNodeId);

    const emailAuthEdge = Array.from(mockStore.edges.values()).find(
      (e) =>
        e.source === emailNode.nodeId &&
        e.target === magicAuthRes.nodeId &&
        e.sourceHandle === "injects-plugin-out" &&
        e.targetHandle === "email-plugin-in",
    );
    expect(emailAuthEdge).toBeDefined();

    // Non-email-based auth should not auto-create an email node
    mockStore.nodes.clear();
    mockStore.edges.clear();
    const passwordOnlyRes = parseToolResult(
      await configureAuthTool.invoke(
        {
          label: "PasswordAuth",
          emailPasswordEnabled: true,
          emailPasswordRequireVerification: false,
        },
        RUN_CONFIG,
      ),
    );
    expect(passwordOnlyRes.ok).toBe(true);
    expect(passwordOnlyRes.emailNodeId).toBeUndefined();
    expect(Array.from(mockStore.nodes.values()).filter((n) => n.type === "email")).toHaveLength(0);

    // Enabling email verification + calling upsert_email_node without authNodeId auto-wires to AuthNode
    await upsertAuthNodeTool.invoke(
      {
        nodeId: passwordOnlyRes.nodeId as string,
        emailPasswordEnabled: true,
        emailPasswordRequireVerification: true,
      },
      RUN_CONFIG,
    );
    // Remove the auto-provisioned email node to test upsertEmailNodeTool auto-wiring
    for (const [id, n] of mockStore.nodes.entries()) {
      if (n.type === "email") mockStore.nodes.delete(id);
    }
    for (const [id, e] of mockStore.edges.entries()) {
      if (e.targetHandle === "email-plugin-in") mockStore.edges.delete(id);
    }
    const emailRes = parseToolResult(
      await upsertEmailNodeTool.invoke({ label: "Resend" }, RUN_CONFIG),
    );
    expect(emailRes.ok).toBe(true);
    const wiredAfterEmail = Array.from(mockStore.edges.values()).find(
      (e) =>
        e.source === emailRes.nodeId &&
        e.target === passwordOnlyRes.nodeId &&
        e.sourceHandle === "injects-plugin-out" &&
        e.targetHandle === "email-plugin-in",
    );
    expect(wiredAfterEmail).toBeDefined();
  });

  it("auditCanvasInvariants flags missing email node or missing email->auth edge for email-based auth", () => {
    const missingEmailSnapshot = {
      rawNodes: [
        {
          nodeId: "auth-1",
          type: "auth",
          position: { x: 0, y: 0 },
          data: {
            label: "Auth",
            plugins: ["bearer", "jwt", "magicLink"],
            providers: { magicLink: true },
          },
        },
      ],
      rawEdges: [],
      endpoints: [],
      entities: [],
      events: [],
      identityProviders: [],
      testCases: [],
    };
    const missingWarnings = auditCanvasInvariants(missingEmailSnapshot);
    expect(missingWarnings.some((w) => w.includes("enables email-based auth (magicLink)") && w.includes("upsert_email_node"))).toBe(true);

    const unwiredEmailSnapshot = {
      rawNodes: [
        ...missingEmailSnapshot.rawNodes,
        {
          nodeId: "email-1",
          type: "email",
          position: { x: -320, y: 0 },
          data: { label: "Email" },
        },
      ],
      rawEdges: [],
      endpoints: [],
      entities: [],
      events: [],
      identityProviders: [],
      testCases: [],
    };
    const unwiredWarnings = auditCanvasInvariants(unwiredEmailSnapshot);
    expect(unwiredWarnings.some((w) => w.includes("is not wired to it") && w.includes("email-plugin-in"))).toBe(true);
  });

  it("supports multi-step LangGraphStudioView authoring and full langgraph_invoke step configuration", async () => {
    const lgRes = parseToolResult(
      await upsertLangGraphAgentTool.invoke(
        {
          label: "Support Copilot",
          provider: "openai",
          model: "gpt-4o-mini",
          checkpointer: "memory",
          autoProvisionCheckpointerTables: false,
          inputChannels: [
            { key: "message", type: "string", required: true, stateChannelKey: "messages" },
            { key: "ticketId", type: "string", required: true, stateChannelKey: "ticketId" },
          ],
          stateChannels: [
            { key: "messages", type: "messages", reducer: "add_messages" },
            { key: "ticketId", type: "string", reducer: "replace" },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(lgRes.ok).toBe(true);
    const lgNodeId = String(lgRes.nodeId);

    // Update inner LangGraphStudioView graph with multi-step nodes, router, tools & middleware
    const studioRes = parseToolResult(
      await upsertLangGraphStudioGraphTool.invoke(
        {
          nodeId: lgNodeId,
          toolDefinitions: [{ id: "tool_lookup", name: "lookupTicket", description: "Fetch ticket" }],
          middlewareDefinitions: [{ id: "mw_guard", name: "piiGuard", type: "guardrail" }],
          graphSteps: [
            { id: "step_router", name: "Intent Router", type: "router" },
            { id: "step_tools", name: "Ticket Lookup", type: "tool_node", tools: ["tool_lookup"] },
            { id: "step_llm", name: "Draft Reply", type: "llm_call" },
          ],
          graphEdges: [
            { source: "START", targets: [{ id: "step_router", kind: "step" }], isDefault: true },
            {
              source: "step_router",
              targets: [
                { id: "step_tools", kind: "step" },
                { id: "step_llm", kind: "step" },
              ],
            },
            { source: "step_tools", targets: [{ id: "step_llm", kind: "step" }], isDefault: true },
            { source: "step_llm", targets: [{ id: "END", kind: "end" }], isDefault: true },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(studioRes.ok).toBe(true);
    expect(studioRes.graphEdgeCount).toBe(4);
    expect(studioRes.toolDefinitionCount).toBe(1);
    expect(studioRes.middlewareDefinitionCount).toBe(1);

    const lgNode = mockStore.nodes.get(lgNodeId)!;
    expect((lgNode.data as { studioNormalized?: boolean }).studioNormalized).toBe(true);
    const lgBundle = mockStore.langgraphBundles.get(lgNodeId)!;
    expect(lgBundle.steps.map((s) => s.type)).toEqual(["router", "tool_node", "llm_call"]);
    expect(lgBundle.edges.length).toBe(4);
    expect(lgBundle.tools.map((t) => t.name)).toEqual(["lookupTicket"]);

    // Create a service with an invoke endpoint (streaming) and a history endpoint
    const svcRes = parseToolResult(
      await upsertServiceTool.invoke({ label: "Copilot API", techStack: "express", enableSse: true }, RUN_CONFIG),
    );
    const svcId = String(svcRes.nodeId);

    const invokeEpRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: svcId,
          method: "POST",
          route: "/api/copilot/chat",
          requestBodyFields: [
            { name: "threadId", type: "string", required: true },
            { name: "message", type: "string", required: true },
            { name: "ticketId", type: "string", required: true },
          ],
          pipelineSteps: [
            {
              name: "Support Copilot",
              type: "langgraph_invoke",
              langGraphStreamingEnabled: true,
              langGraphTrackTokenUsage: true,
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(invokeEpRes.ok).toBe(true);
    const invokeEp = mockStore.endpoints.get(`${svcId}::${String(invokeEpRes.endpointId)}`)!;
    const invokeStep = (invokeEp.pipelineSteps as Array<Record<string, unknown>>)[0]!;
    expect(invokeStep.langGraphTargetNodeId).toBe(lgNodeId);
    expect(invokeStep.langGraphAction).toBe("invoke");
    expect(invokeStep.langGraphThreadIdSource).toBe("body.threadId");
    expect(invokeStep.langGraphStateMapping).toEqual({ ticketId: "body.ticketId" });
    expect(invokeStep.langGraphMessagesConfig).toEqual({
      mode: "single",
      userMessageSource: "body.message",
      operation: "append",
    });
    expect(invokeStep.langGraphStreamingEnabled).toBe(true);
    expect(invokeStep.langGraphStreamingProtocol).toBe("sse");
    expect(invokeStep.langGraphStreamModes).toEqual(["messages"]);

    const historyEpRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: svcId,
          method: "GET",
          route: "/api/copilot/history/:threadId",
          pathParams: [{ name: "threadId", type: "string", required: true }],
          pipelineSteps: [
            {
              name: "Fetch Chat History",
              type: "langgraph_invoke",
              langGraphTargetNodeId: lgNodeId,
              langGraphAction: "history",
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(historyEpRes.ok).toBe(true);
    const historyEp = mockStore.endpoints.get(`${svcId}::${String(historyEpRes.endpointId)}`)!;
    const historyStep = (historyEp.pipelineSteps as Array<Record<string, unknown>>)[0]!;
    expect(historyStep.langGraphAction).toBe("history");
    expect(historyStep.langGraphThreadIdSource).toBe("params.threadId");
    expect(historyStep.langGraphHistoryFormat).toBe("chat_messages");
  });

  it("auto-creates and wires a default WebAppNode when upsert_web_page is called with 0 WebAppNodes", async () => {
    const aboutRes = parseToolResult(
      await upsertWebPageTool.invoke(
        {
          label: "About",
          route: "/about",
          accessType: "public",
        },
        RUN_CONFIG,
      ),
    );
    expect(aboutRes.ok).toBe(true);
    const webApps = Array.from(mockStore.nodes.values()).filter(
      (n) => n.type === "webApp",
    );
    expect(webApps).toHaveLength(1);
    const wired = Array.from(mockStore.edges.values()).find(
      (e) =>
        e.source === webApps[0]!.nodeId &&
        e.target === String(aboutRes.nodeId) &&
        e.targetHandle === WEB_PAGE_IN_HANDLE,
    );
    expect(wired).toBeDefined();
  });

  it("creates populated zone layout sections and supports adding layout actions/events & SidebarActionButton bindings", async () => {
    const authRes = parseToolResult(
      await upsertAuthNodeTool.invoke(
        { label: "Auth", autoProvisionAuthTables: false },
        RUN_CONFIG,
      ),
    );
    expect(authRes.ok).toBe(true);

    const appRes = parseToolResult(
      await upsertWebAppTool.invoke({ label: "Workspace App" }, RUN_CONFIG),
    );
    const appId = String(appRes.nodeId);

    const svcRes = parseToolResult(
      await upsertServiceTool.invoke({ label: "Workspace API" }, RUN_CONFIG),
    );
    const svcId = String(svcRes.nodeId);
    const meEpRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: svcId,
          method: "GET",
          route: "/api/me",
          requireAuth: true,
        },
        RUN_CONFIG,
      ),
    );
    const meEpId = String(meEpRes.endpointId);

    const layoutRes = parseToolResult(
      await upsertWebPageTool.invoke(
        {
          webAppNodeId: appId,
          zoneId: "private",
          label: "layout",
          isLayout: true,
          accessType: "private",
        },
        RUN_CONFIG,
      ),
    );
    expect(layoutRes.ok).toBe(true);
    const layoutId = String(layoutRes.nodeId);
    const layoutData = mockStore.nodes.get(layoutId)?.data as
      | { sections?: Array<Record<string, unknown>> }
      | undefined;
    const layoutSections = layoutData?.sections || [];
    expect(layoutSections).toHaveLength(2);
    const navBinding = (layoutSections[0]?.componentBindings as Array<Record<string, unknown>>)?.[0];
    expect(navBinding?.componentType).toBe("sidebar");

    const secRes = parseToolResult(
      await upsertWebPageSectionTool.invoke(
        {
          webPageNodeId: layoutId,
          sectionId: String(layoutSections[0]!.id),
          name: "App Sidebar Navigation",
          stateObjects: [{ name: "currentUser", type: "object" }],
          actions: [
            {
              name: "fetchCurrentUser",
              event: "onMount",
              actionSteps: [
                { type: "api_call", method: "GET", route: "/api/me" },
                { type: "state_mutation", stateKey: "currentUser" },
              ],
            },
            {
              name: "handleSignOut",
              event: "click",
              actionSteps: [{ type: "auth", authOperation: "signOut" }],
            },
          ],
          componentBindings: [
            {
              id: String(navBinding?.id || "comp-sidebar"),
              name: "AppSidebar",
              component: "sidebar",
              propMappings: {
                sidebarTitle: "Workspace",
                sidebarStaticItems: [
                  { id: "nav-1", name: "Dashboard", link: "/dashboard" },
                  {
                    id: "nav-signout",
                    name: "Sign Out",
                    itemType: "action",
                    actionName: "handleSignOut",
                  },
                ],
              },
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(secRes.ok).toBe(true);
    const wiredEndpoints = (secRes.wiredEndpoints as Array<Record<string, unknown>>) || [];
    expect(wiredEndpoints.some((w) => w.endpointId === meEpId)).toBe(true);
    const updatedData = mockStore.nodes.get(layoutId)?.data as
      | { sections?: Array<Record<string, unknown>> }
      | undefined;
    const updatedBindings = (
      updatedData?.sections?.[0]?.componentBindings as Array<Record<string, unknown>>
    ) || [];
    expect(updatedBindings[0]?.componentType).toBe("sidebar");
  });

  it("reuses existing state_store, browser_storage, and hook nodes by name and preserves field IDs and audit invariants", async () => {
    // 1. Create useAppStore with initial fields
    const firstStore = parseToolResult(
      await upsertStateStoreTool.invoke(
        {
          storeName: "useAppStore",
          fields: [
            { name: "auth", type: "object" },
            { name: "ui", type: "object" },
            { name: "chat", type: "object" },
          ],
          actions: [
            { name: "setAuth", targetFieldName: "auth", actionType: "set" },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(firstStore.ok).toBe(true);
    const storeId = String(firstStore.nodeId);
    const firstAuthFieldId = (
      firstStore.fields as Array<{ id: string; name: string }>
    ).find((f) => f.name === "auth")!.id;

    // 2. Calling upsert_state_store again WITHOUT nodeId and with case variant updates same store
    const secondStore = parseToolResult(
      await upsertStateStoreTool.invoke(
        {
          storeName: "useappstore",
          fields: [
            { name: "auth", type: "object" },
            { name: "admin", type: "object" },
          ],
          actions: [
            { name: "setAdmin", targetFieldName: "admin", actionType: "set" },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(secondStore.ok).toBe(true);
    expect(secondStore.nodeId).toBe(storeId);
    expect(
      Array.from(mockStore.nodes.values()).filter((n) => n.type === "state_store"),
    ).toHaveLength(1);
    const updatedFields = secondStore.fields as Array<{ id: string; name: string }>;
    expect(updatedFields.map((f) => f.name)).toEqual(["auth", "admin", "ui", "chat"]);
    expect(updatedFields.find((f) => f.name === "auth")?.id).toBe(firstAuthFieldId);

    // 3. Browser storage and custom hook also deduplicate by name when nodeId is omitted
    const storage1 = parseToolResult(
      await upsertBrowserStorageTool.invoke(
        {
          storageName: "appLocalStorage",
          storageEngine: "localStorage",
          keys: [{ name: "theme", type: "string" }],
        },
        RUN_CONFIG,
      ),
    );
    const storage2 = parseToolResult(
      await upsertBrowserStorageTool.invoke(
        {
          storageName: "appLocalStorage",
          storageEngine: "localStorage",
          keys: [{ name: "sidebarOpen", type: "boolean" }],
        },
        RUN_CONFIG,
      ),
    );
    expect(storage2.nodeId).toBe(storage1.nodeId);
    expect((storage2.keys as Array<{ name: string }>).map((k) => k.name)).toEqual([
      "sidebarOpen",
      "theme",
    ]);

    const hook1 = parseToolResult(
      await upsertCustomHookTool.invoke(
        { hookName: "useChatStream", scope: "app" },
        RUN_CONFIG,
      ),
    );
    const hook2 = parseToolResult(
      await upsertCustomHookTool.invoke(
        { hookName: "useChatStream", scope: "app", description: "Updated hook" },
        RUN_CONFIG,
      ),
    );
    expect(hook2.nodeId).toBe(hook1.nodeId);

    // 4. auditCanvasInvariants flags legacy duplicate state_store nodes if present
    mockStore.nodes.set("store_dup_legacy", {
      nodeId: "store_dup_legacy",
      type: "state_store",
      position: { x: 0, y: 0 },
      data: { label: "useAppStore", storeName: "useAppStore", fields: [], actions: [] },
    });
    const auditWarnings = auditCanvasInvariants({
      rawNodes: Array.from(mockStore.nodes.values()),
      rawEdges: [],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    });
    expect(
      auditWarnings.some((w) => w.includes("Duplicate `state_store` name")),
    ).toBe(true);
  });

  it("resolves customTypeId from TypesNode and entities across upsert_types_node, upsert_state_store, and upsert_web_page_section", async () => {
    // 1. upsert_types_node creates and reuses global TypesNode without duplicating
    const types1 = parseToolResult(
      await upsertTypesNodeTool.invoke(
        {
          label: "Shared Types",
          scope: "global",
          types: [
            {
              name: "ChatSummary",
              kind: "interface",
              fields: [
                { name: "id", type: "string" },
                { name: "title", type: "string" },
              ],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    const typesNodeId = String(types1.nodeId);
    const chatSummaryTypeId = (types1.types as Array<{ id: string; name: string }>)[0]!.id;

    const types2 = parseToolResult(
      await upsertTypesNodeTool.invoke(
        {
          label: "Domain DTOs",
          scope: "global",
          types: [
            {
              name: "AgentReply",
              kind: "interface",
              fields: [{ name: "content", type: "string" }],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(types2.nodeId).toBe(typesNodeId);
    expect((types2.types as Array<{ name: string }>).map((t) => t.name)).toEqual([
      "AgentReply",
      "ChatSummary",
    ]);

    // 2. upsert_state_store resolves customTypeId automatically when type matches TypesNode
    const chatStore = parseToolResult(
      await upsertStateStoreTool.invoke(
        {
          storeName: "useChatStore",
          fields: [
            { name: "summaries", type: "ChatSummary[]", isArray: true },
            { name: "isLoading", type: "boolean" },
          ],
        },
        RUN_CONFIG,
      ),
    );
    const storeId = String(chatStore.nodeId);
    const summariesField = (
      chatStore.fields as Array<{ id: string; name: string; customTypeId?: string }>
    ).find((f) => f.name === "summaries")!;
    expect(summariesField.customTypeId).toBe(chatSummaryTypeId);

    // 3. upsert_web_page_section binds stateObjects & actions -> auto-wires store-field-out & events->store-field-in
    const pageBundle = parseToolResult(
      await designWebAppAndPagesTool.invoke(
        {
          appName: "Chat App",
          pages: [{ route: "/chat", label: "Chat", accessType: "public" }],
        },
        RUN_CONFIG,
      ),
    );
    const chatPageId = String(
      (pageBundle.pages as Array<{ nodeId: string; route: string }>)[0]!.nodeId,
    );

    const secRes = parseToolResult(
      await upsertWebPageSectionTool.invoke(
        {
          webPageNodeId: chatPageId,
          name: "Chat Sidebar",
          stateObjects: [
            {
              name: "summaries",
              type: "ChatSummary[]",
              storeName: "useChatStore",
            },
          ],
          actions: [
            {
              name: "loadSummaries",
              event: "onMount",
              actionSteps: [
                {
                  type: "state_mutation",
                  stateTargetKind: "store",
                  stateStoreNodeId: storeId,
                  stateKey: "summaries",
                  stateUpdateType: "set",
                },
              ],
            },
          ],
          componentBindings: [{ component: "sidebar", stateName: "summaries" }],
        },
        RUN_CONFIG,
      ),
    );
    expect(secRes.ok).toBe(true);
    const secStates = secRes.stateObjects as Array<{
      storeId?: string;
      fieldId?: string;
      customTypeId?: string;
    }>;
    expect(secStates[0]?.storeId).toBe(storeId);
    expect(secStates[0]?.fieldId).toBe(summariesField.id);
    expect(secStates[0]?.customTypeId).toBe(chatSummaryTypeId);

    const wiredEdges = Array.from(mockStore.edges.values());
    expect(
      wiredEdges.some(
        (e) =>
          e.source === storeId &&
          e.target === chatPageId &&
          String(e.sourceHandle || "").startsWith("store-field-out-"),
      ),
    ).toBe(true);
    expect(
      wiredEdges.some(
        (e) =>
          e.source === chatPageId &&
          e.target === storeId &&
          String(e.targetHandle || "").startsWith("store-field-in-"),
      ),
    ).toBe(true);

    // 4. auditCanvasInvariants flags unresolved non-primitive type on state_store and missing storeKey mutation
    const untypedStoreRes = parseToolResult(
      await upsertStateStoreTool.invoke(
        {
          storeName: "useBrokenStore",
          fields: [{ name: "mystery", type: "UnknownPhantomDTO" }],
        },
        RUN_CONFIG,
      ),
    );
    expect(untypedStoreRes.ok).toBe(true);
    const brokenWarnings = auditCanvasInvariants({
      rawNodes: Array.from(mockStore.nodes.values()),
      rawEdges: Array.from(mockStore.edges.values()),
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    });
    expect(
      brokenWarnings.some((w) => w.includes("UnknownPhantomDTO") && w.includes("missing from `TypesNode`")),
    ).toBe(true);
  });

  it("supports nested WebApp zones (parentId + additive conditions), preserves parentId in formatCanvasState, and audits invalid nesting", async () => {
    const authRes = parseToolResult(
      await upsertAuthNodeTool.invoke(
        {
          label: "BetterAuth",
          rbac: { roles: ["user", "admin"], defaultRole: "user", adminRoles: ["admin"] },
          autoProvisionAuthTables: false,
        },
        RUN_CONFIG,
      ),
    );
    const authId = String(authRes.nodeId);

    // 1. design_web_app_and_pages with explicit nested zones (auth -> auth-subscribed & auth-admin)
    const bundleRes = parseToolResult(
      await designWebAppAndPagesTool.invoke(
        {
          appName: "Creator Studio",
          authNodeId: authId,
          zones: [
            { id: "public", name: "Public Routes", accessType: "public" },
            { id: "auth", name: "Auth Routes", accessType: "protected" },
            {
              id: "auth-subscribed",
              name: "Auth + Subscribed",
              parentId: "auth",
              accessType: "protected",
              requiredPlans: ["pro", "enterprise"],
            },
            {
              id: "auth-admin",
              name: "Auth + Admin",
              parentId: "auth",
              accessType: "protected",
              allowedRoles: ["admin"],
            },
          ],
          pages: [
            { route: "/", label: "Landing", accessType: "public", zoneId: "public" },
            { route: "/dashboard", label: "Dashboard", accessType: "private", zoneId: "auth" },
            {
              route: "/pro-studio",
              label: "Pro Studio",
              accessType: "payment-gated",
              requiredPlans: ["pro", "enterprise"],
              zoneId: "auth-subscribed",
            },
            {
              route: "/admin",
              label: "Admin Panel",
              accessType: "role-gated",
              allowedRoles: ["admin"],
              zoneId: "auth-admin",
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(bundleRes.ok).toBe(true);
    const webAppId = String(bundleRes.webAppNodeId);
    const bundleZones = bundleRes.zones as Array<{ id: string; parentId?: string }>;
    expect(bundleZones.find((z) => z.id === "auth-subscribed")?.parentId).toBe("auth");
    expect(bundleZones.find((z) => z.id === "auth-admin")?.parentId).toBe("auth");

    // 2. manage_web_app_zone rejects nesting under public zone, accepts nesting under protected zone
    const badNest = parseToolResult(
      await manageWebAppZoneTool.invoke(
        {
          webAppNodeId: webAppId,
          zoneId: "bad-child",
          name: "Bad Child",
          parentId: "public",
          accessType: "protected",
        },
        RUN_CONFIG,
      ),
    );
    expect(badNest.ok).toBe(false);
    expect(badNest.error).toBe("invalid_zone_hierarchy");

    const goodNest = parseToolResult(
      await manageWebAppZoneTool.invoke(
        {
          webAppNodeId: webAppId,
          zoneId: "auth-mod",
          name: "Auth + Moderator",
          parentId: "auth",
          accessType: "protected",
          allowedRoles: ["moderator"],
        },
        RUN_CONFIG,
      ),
    );
    expect(goodNest.ok).toBe(true);
    expect(goodNest.parentId).toBe("auth");

    // 3. formatCanvasState includes parentId and condition rule summaries
    const formatted = formatCanvasState({
      nodes: Array.from(mockStore.nodes.values()),
      edges: Array.from(mockStore.edges.values()),
      endpoints: [],
      events: [],
    });
    expect(formatted).toContain('auth-subscribed(handle="auth-subscribed-in", access=protected, name="Auth + Subscribed", parentId="auth"');
    expect(formatted).toContain("plan(pro|enterprise)");
    expect(formatted).toContain('parentId="auth"');

    // 4. auditCanvasInvariants catches dangling parentId if mutated directly
    const appNode = mockStore.nodes.get(webAppId)!;
    const appData = (appNode.data || {}) as Record<string, unknown>;
    const origZones = (appData.zones as Array<Record<string, unknown>>) || [];
    mockStore.nodes.set(webAppId, {
      ...appNode,
      data: toNodeDataRecord(
        {
          ...appData,
          zones: [...origZones, { id: "orphan-sub", name: "Orphan", parentId: "missing-zone", handleId: "orphan-sub-in", accessType: "protected" }],
        },
        webAppId,
      ),
    });
    const auditWarnings = auditCanvasInvariants({
      rawNodes: Array.from(mockStore.nodes.values()),
      rawEdges: Array.from(mockStore.edges.values()),
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    });
    expect(auditWarnings.some((w) => w.includes('references missing `parentId` "missing-zone"'))).toBe(true);
  });

  it("auto-wires auth-out -> auth-in when upsert_web_app creates or updates a protected WebApp", async () => {
    const authRes = parseToolResult(
      await upsertAuthNodeTool.invoke(
        { label: "BetterAuth", autoProvisionAuthTables: false },
        RUN_CONFIG,
      ),
    );
    const authId = String(authRes.nodeId);

    const webAppRes = parseToolResult(
      await upsertWebAppTool.invoke(
        {
          label: "WebApp WhatsApp",
          zones: [
            { id: "public", name: "Public", accessType: "public" },
            { id: "private", name: "Private", accessType: "protected" },
            { id: "chat", name: "Chat", parentId: "private", accessType: "protected" },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(webAppRes.ok).toBe(true);
    expect(webAppRes.authNodeId).toBe(authId);
    const webAppId = String(webAppRes.nodeId);

    const authEdges = Array.from(mockStore.edges.values()).filter(
      (e) =>
        e.source === authId &&
        e.target === webAppId &&
        e.sourceHandle === "auth-out" &&
        e.targetHandle === "auth-in",
    );
    expect(authEdges).toHaveLength(1);

    // Calling upsert_web_app again stays idempotent (still 1 edge)
    const updateRes = parseToolResult(
      await upsertWebAppTool.invoke(
        { nodeId: webAppId, label: "WebApp WhatsApp v2" },
        RUN_CONFIG,
      ),
    );
    expect(updateRes.ok).toBe(true);
    const authEdgesAfter = Array.from(mockStore.edges.values()).filter(
      (e) => e.source === authId && e.target === webAppId,
    );
    expect(authEdgesAfter).toHaveLength(1);
  });

  it("normalizes actionSteps aliases & page label refs in upsert_web_page_section and resolves handle IDs passed as nodeIds in connect_graph_nodes", async () => {
    const appRes = parseToolResult(
      await designWebAppAndPagesTool.invoke(
        {
          appName: "Demo App",
          securityPosture: "public",
          pages: [{ route: "/demo", label: "Demo Page", accessType: "public" }],
        },
        RUN_CONFIG,
      ),
    );
    const pageId = String(
      (appRes.pages as Array<{ nodeId: string; route: string }>).find(
        (p) => p.route === "/demo",
      )!.nodeId,
    );

    const svcRes = parseToolResult(
      await upsertServiceTool.invoke(
        { label: "Demo Service", techStack: "express" },
        RUN_CONFIG,
      ),
    );
    const serviceId = String(svcRes.nodeId);

    const epRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: serviceId,
          method: "GET",
          route: "/health",
        },
        RUN_CONFIG,
      ),
    );
    const endpointId = String(epRes.endpointId);

    // Call upsert_web_page_section using label as webPageNodeId, trigger/steps aliases,
    // omitted type (inferred from method/route), and stepType alias ("toast")
    const secRes = parseToolResult(
      await upsertWebPageSectionTool.invoke(
        upsertWebPageSectionTool.schema.parse({
          webPageNodeId: "Demo Page",
          name: "Check Service Health",
          actions: [
            {
              name: "checkHealth",
              trigger: "click",
              steps: [
                {
                  method: "GET",
                  route: "/health",
                  serviceNodeId: serviceId,
                  endpointId,
                },
                {
                  stepType: "toast",
                  notifyMessage: "Healthy",
                  notifyLevel: "success",
                },
              ],
            },
          ],
          componentBindings: [
            {
              type: "button",
              label: "Check Health",
              actionName: "checkHealth",
            },
          ],
        }),
        RUN_CONFIG,
      ),
    );
    expect(secRes.ok).toBe(true);
    expect(secRes.webPageNodeId).toBe(pageId);
    const actionId = String((secRes.actions as Array<{ id: string }>)[0]!.id);

    const pageNode = mockStore.nodes.get(pageId)!;
    const savedSections = (((pageNode.data as Record<string, unknown> | undefined)?.sections) as Array<{
      actions?: Array<{ event?: string; actionSteps?: Array<{ type?: string }> }>;
    }>) || [];
    expect(savedSections[0]?.actions?.[0]?.event).toBe("click");
    expect(savedSections[0]?.actions?.[0]?.actionSteps?.map((s) => s.type)).toEqual([
      "api_call",
      "notification",
    ]);

    // Remove auto-wired edge so we can verify connect_graph_nodes resolves handle IDs passed as node IDs
    for (const [edgeId, edge] of mockStore.edges.entries()) {
      if (edge.source === pageId && edge.target === serviceId) {
        mockStore.edges.delete(edgeId);
      }
    }

    const handleAsNodeWire = parseToolResult(
      await connectGraphNodesTool.invoke(
        {
          sourceNodeId: `events-${actionId}`,
          targetNodeId: `endpoint-in-${endpointId}`,
        },
        RUN_CONFIG,
      ),
    );
    expect(handleAsNodeWire.ok).toBe(true);
    expect(handleAsNodeWire.sourceHandle).toBe(`events-${actionId}`);
    expect(handleAsNodeWire.targetHandle).toBe(`endpoint-in-${endpointId}`);
    const wiredEdge = Array.from(mockStore.edges.values()).find(
      (e) =>
        e.source === pageId &&
        e.target === serviceId &&
        e.sourceHandle === `events-${actionId}` &&
        e.targetHandle === `endpoint-in-${endpointId}`,
    );
    expect(wiredEdge).toBeDefined();
  });

  it("handles null optional fields, label aliases, camelCase step types, object defaultValues, and UI component aliases in upsert_web_page_section", async () => {
    const appRes = z
      .object({
        pages: z.array(z.object({ nodeId: z.string(), route: z.string().optional() })),
      })
      .parse(
        await designWebAppAndPagesTool
          .invoke(
            {
              appName: "Ops App",
              securityPosture: "public",
              pages: [{ route: "/dashboard", label: "Dashboard", accessType: "public" }],
            },
            RUN_CONFIG,
          )
          .then((raw) => JSON.parse(String(raw))),
      );
    const pageId = appRes.pages.find((p) => p.route === "/dashboard")!.nodeId;

    const svcRes = parseToolResult(
      await upsertServiceTool.invoke(
        { label: "Dashboard Service", techStack: "express" },
        RUN_CONFIG,
      ),
    );
    const serviceId = String(svcRes.nodeId);

    const epRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: serviceId,
          method: "GET",
          route: "/health",
        },
        RUN_CONFIG,
      ),
    );
    const endpointId = String(epRes.endpointId);

    const parsedRawInput = upsertWebPageSectionTool.schema.parse({
      webPageNodeId: pageId,
      sectionId: null,
      label: "Check Dashboard Health",
      description: null,
      stateObjects: [
        {
          stateName: "healthStatus",
          valueType: null,
          defaultValue: { status: "idle", healthy: false, latencyMs: 0 },
        },
        {
          name: "isChecking",
          type: "boolean",
          defaultValue: false,
        },
      ],
      actions: {
        label: "Check Dashboard Health",
        trigger: "click",
        scope: "page",
        actionSteps: [
          {
            type: "stateMutation",
            order: "1",
            stateTargetKind: "section",
            stateKey: "isChecking",
            stateValueSource: true,
          },
          {
            type: "apiCall",
            method: "GET",
            route: "/health",
            serviceNodeId: serviceId,
            endpointId,
            requestBindings: [
              {
                slot: "queryParams",
                argName: "verbose",
                source: true,
              },
            ],
          },
          {
            type: "state_mutation",
            stateKey: "healthStatus",
            stateValueSource: { type: "prev_response", fieldPath: "data" },
          },
        ],
      },
      componentBindings: [
        {
          component: "Button",
          label: "Check Health",
          actionName: "Check Dashboard Health",
        },
        {
          component: "status",
          label: "Status",
          stateName: "healthStatus",
        },
        {
          component: "spinner",
          label: "Checking",
          stateName: "isChecking",
        },
      ],
    });

    const secRes = z
      .object({
        ok: z.boolean(),
        webPageNodeId: z.string(),
        wiredEndpoints: z.array(z.object({ endpointId: z.string() })).optional(),
      })
      .parse(
        JSON.parse(
          String(await upsertWebPageSectionTool.invoke(parsedRawInput, RUN_CONFIG)),
        ),
      );

    expect(secRes.ok).toBe(true);
    expect(secRes.webPageNodeId).toBe(pageId);
    expect(secRes.wiredEndpoints?.[0]?.endpointId).toBe(endpointId);

    const savedData = z
      .object({
        sections: z.array(
          z.object({
            name: z.string(),
            actions: z.array(
              z.object({
                name: z.string(),
                scope: z.string(),
                actionSteps: z.array(
                  z.object({
                    type: z.string(),
                    stateValueSource: z
                      .object({ kind: z.string(), value: z.boolean().optional() })
                      .optional(),
                  }),
                ),
              }),
            ),
            componentBindings: z.array(z.object({ componentType: z.string() })),
          }),
        ),
      })
      .parse(mockStore.nodes.get(pageId)!.data);

    const savedSection = savedData.sections[0]!;
    expect(savedSection.name).toBe("Check Dashboard Health");
    expect(savedSection.actions[0]?.name).toBe("Check Dashboard Health");
    expect(savedSection.actions[0]?.scope).toBe("section");
    expect(savedSection.actions[0]?.actionSteps.map((s) => s.type)).toEqual([
      "state_mutation",
      "api_call",
      "state_mutation",
    ]);
    expect(savedSection.actions[0]?.actionSteps[0]?.stateValueSource).toEqual({
      kind: "inline",
      value: true,
    });
    expect(savedSection.actions[0]?.actionSteps[2]?.stateValueSource?.kind).toBe("prev_response");
    expect(savedSection.componentBindings.map((c) => c.componentType)).toEqual([
      "button",
      "badge",
      "spinner",
    ]);
  });

  it("resolves slugified page refs like 'demopage' -> 'demo-page' and surfaces warnings for empty sections or unmatched api_call endpoints", async () => {
    const appRes = z
      .object({
        pages: z.array(z.object({ nodeId: z.string(), route: z.string().optional() })),
      })
      .parse(
        JSON.parse(
          String(
            await designWebAppAndPagesTool.invoke(
              {
                appName: "Slug App",
                securityPosture: "public",
                pages: [{ route: "/demo-page", label: "demo-page", accessType: "public" }],
              },
              RUN_CONFIG,
            ),
          ),
        ),
      );
    const pageId = appRes.pages.find((p) => p.route === "/demo-page")!.nodeId;

    const sectionOutSchema = z.object({
      ok: z.boolean(),
      webPageNodeId: z.string(),
      warnings: z.array(z.string()).optional(),
      unmatchedApiCalls: z.array(z.object({ route: z.string().optional() })).optional(),
    });

    const emptyRes = sectionOutSchema.parse(
      JSON.parse(
        String(
          await upsertWebPageSectionTool.invoke(
            {
              webPageNodeId: "demopage",
              name: "Check Service Health",
            },
            RUN_CONFIG,
          ),
        ),
      ),
    );
    expect(emptyRes.ok).toBe(true);
    expect(emptyRes.webPageNodeId).toBe(pageId);
    expect((emptyRes.warnings ?? []).length).toBeGreaterThan(0);

    const unmatchedRes = sectionOutSchema.parse(
      JSON.parse(
        String(
          await upsertWebPageSectionTool.invoke(
            {
              webPageNodeId: "demopage",
              name: "Check Service Health",
              actions: [
                {
                  name: "checkHealth",
                  event: "click",
                  actionSteps: [{ type: "api_call", method: "GET", route: "/missing-health" }],
                },
              ],
              componentBindings: [
                { component: "button", label: "Check Health", actionName: "checkHealth" },
              ],
            },
            RUN_CONFIG,
          ),
        ),
      ),
    );
    expect(unmatchedRes.ok).toBe(true);
    expect(unmatchedRes.unmatchedApiCalls?.[0]?.route).toBe("/missing-health");
    expect((unmatchedRes.warnings ?? []).some((w) => w.includes("did not match"))).toBe(true);

    const savedUnmatchedPage = mockStore.nodes.get(pageId) as {
      data?: { sections?: Array<{ name?: string; componentBindings?: unknown[] }> };
    };
    const savedUnmatchedSec = savedUnmatchedPage.data?.sections?.find(
      (s) => s.name === "Check Service Health",
    );
    expect(() =>
      z.array(sectionComponentBindingSchema.strict()).parse(savedUnmatchedSec?.componentBindings),
    ).not.toThrow();
  });

  it("adds action and bound button inside existing Main Content section and auto-wires endpoint via flat add_web_page_action", async () => {
    const appRes = z
      .object({
        pages: z.array(z.object({ nodeId: z.string(), route: z.string().optional() })),
      })
      .parse(
        JSON.parse(
          String(
            await designWebAppAndPagesTool.invoke(
              {
                appName: "Demo App",
                securityPosture: "public",
                pages: [{ route: "/demo-page", label: "demo-page", accessType: "public" }],
              },
              RUN_CONFIG,
            ),
          ),
        ),
      );
    const pageId = appRes.pages.find((p) => p.route === "/demo-page")!.nodeId;

    const svcRes = z
      .object({ nodeId: z.string() })
      .parse(
        JSON.parse(
          String(
            await upsertServiceTool.invoke(
              { label: "demo service", techStack: "express" },
              RUN_CONFIG,
            ),
          ),
        ),
      );

    const epRes = z
      .object({ endpointId: z.string() })
      .parse(
        JSON.parse(
          String(
            await upsertServiceEndpointTool.invoke(
              { serviceNodeId: svcRes.nodeId, method: "GET", route: "/health" },
              RUN_CONFIG,
            ),
          ),
        ),
      );

    const actionRes = z
      .object({
        ok: z.boolean(),
        webPageNodeId: z.string(),
        sectionName: z.string(),
        action: z.object({ id: z.string(), name: z.string(), event: z.string() }),
        componentBinding: z.object({
          componentType: z.string(),
          label: z.string(),
          actionName: z.string(),
        }),
        wiredEndpoints: z.array(z.object({ endpointId: z.string() })),
      })
      .parse(
        JSON.parse(
          String(
            await addWebPageActionTool.invoke(
              {
                webPageNodeId: "demopage",
                actionName: "checkHealth",
                event: "click",
                buttonLabel: "Check Health",
                method: "GET",
                route: "/health",
                serviceNodeId: svcRes.nodeId,
                endpointId: epRes.endpointId,
              },
              RUN_CONFIG,
            ),
          ),
        ),
      );

    expect(actionRes.ok).toBe(true);
    expect(actionRes.webPageNodeId).toBe(pageId);
    expect(actionRes.sectionName).toBe("Main Content");
    expect(actionRes.componentBinding.componentType).toBe("button");
    expect(actionRes.componentBinding.label).toBe("Check Health");
    expect(actionRes.wiredEndpoints[0]?.endpointId).toBe(epRes.endpointId);

    const wiredEdge = Array.from(mockStore.edges.values()).find(
      (e) =>
        e.source === pageId &&
        e.target === svcRes.nodeId &&
        e.sourceHandle === `events-${actionRes.action.id}` &&
        e.targetHandle === `endpoint-in-${epRes.endpointId}`,
    );
    expect(wiredEdge).toBeDefined();

    const savedPage = mockStore.nodes.get(pageId) as {
      data?: { sections?: Array<{ name?: string; componentBindings?: unknown[] }> };
    };
    const savedSec = savedPage.data?.sections?.find((s) => s.name === "Main Content");
    expect(() =>
      z.array(sectionComponentBindingSchema.strict()).parse(savedSec?.componentBindings),
    ).not.toThrow();
  });

  it("recovers missing pipelineSteps[].type in upsert_service_endpoint, supports upsert_endpoint_pipeline_steps, and accepts name fallback in upsert_langgraph_agent", async () => {
    const svcRes = parseToolResult(
      await upsertServiceTool.invoke(
        { label: "AI API", techStack: "express" },
        RUN_CONFIG,
      ),
    );
    const serviceId = String(svcRes.nodeId);

    // 1. upsert_langgraph_agent accepts `name` alias when `label` is omitted
    const lgRes = parseToolResult(
      await upsertLangGraphAgentTool.invoke(
        upsertLangGraphAgentTool.schema.parse({
          name: "AIConsultantAgent",
          provider: "openai",
          model: "gpt-4o-mini",
          autoProvisionCheckpointerTables: false,
        }),
        RUN_CONFIG,
      ),
    );
    expect(lgRes.ok).toBe(true);
    const lgId = String(lgRes.nodeId);

    // 2. upsert_service_endpoint infers pipelineSteps[0].type when omitted (e.g. from langGraphTargetNodeId)
    const epRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        upsertServiceEndpointTool.schema.parse({
          serviceNodeId: serviceId,
          method: "POST",
          route: "/conversations/ai",
          requestBodyFields: [{ name: "message", type: "string", required: true }],
          pipelineSteps: [
            {
              name: "Invoke Consultant",
              langgraphTargetNodeId: lgId,
              langGraphAction: "invoke",
            },
            {
              name: "Return AI Reply",
              statusCode: 200,
              inputBindings: [{ argName: "body", source: { kind: "step_output", stepId: "Invoke Consultant" } }],
            },
          ],
        }),
        RUN_CONFIG,
      ),
    );
    expect(epRes.ok).toBe(true);
    expect(epRes.pipelineStepsCount).toBe(2);
    const endpointId = String(epRes.endpointId);

    // 3. upsert_endpoint_pipeline_steps appends a variable step before return_response while preserving requestBodyFields
    const appendRes = parseToolResult(
      await upsertEndpointPipelineStepsTool.invoke(
        upsertEndpointPipelineStepsTool.schema.parse({
          serviceNodeId: serviceId,
          endpointId,
          mode: "append",
          pipelineSteps: [
            {
              name: "Track Usage",
              variableOperation: "mutate",
              outputVariable: "usageTracked",
            },
          ],
        }),
        RUN_CONFIG,
      ),
    );
    expect(appendRes.ok).toBe(true);
    expect(appendRes.pipelineStepsCount).toBe(3);

    const savedEp = mockStore.endpoints.get(`${serviceId}::${endpointId}`) as {
      requestBody?: { fields?: Array<{ name: string }> };
      pipelineSteps?: Array<{ type: string; variableOperation?: string }>;
    };
    expect(savedEp.requestBody?.fields?.[0]?.name).toBe("message");
    expect(savedEp.pipelineSteps?.map((s) => s.type)).toEqual([
      "langgraph_invoke",
      "variable",
      "return_response",
    ]);
    expect(savedEp.pipelineSteps?.[1]?.variableOperation).toBe("assign");
  });

  it("normalizes, enriches, and merges LangGraphCanvasToolNode pipelineSteps via upsert_langgraph_studio_graph and upsert_langgraph_tool_pipeline_steps without wiping sibling tools", async () => {
    const dbRes = parseToolResult(
      await upsertDatabaseAndEntityTool.invoke(
        {
          databaseLabel: "AppDB",
          dbEngine: "postgres",
          entities: [
            {
              label: "tickets",
              tableName: "tickets",
              columns: [
                { name: "id", type: "uuid", isPrimaryKey: true },
                { name: "subject", type: "string", isNotNull: true },
              ],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(dbRes.ok).toBe(true);
    const ticketEntityId = String((dbRes.entities as Array<{ id: string }>)[0]!.id);

    const lgRes = parseToolResult(
      await upsertLangGraphAgentTool.invoke(
        upsertLangGraphAgentTool.schema.parse({
          label: "Support Copilot",
          checkpointer: "memory",
          toolDefinitions: [
            { id: "tool_ticket", name: "lookup_ticket", description: "Fetch ticket" },
            { id: "tool_ping", name: "ping_health", description: "Ping health" },
          ],
          graphSteps: [
            { id: "step_llm", name: "Agent", type: "llm_call", tools: ["tool_ticket", "tool_ping"] },
          ],
        }),
        RUN_CONFIG,
      ),
    );
    expect(lgRes.ok).toBe(true);
    const lgId = String(lgRes.nodeId);

    // 1. Update one tool via upsert_langgraph_studio_graph without step IDs, inputField IDs, or req_body kind
    const studioRes = parseToolResult(
      await upsertLangGraphStudioGraphTool.invoke(
        upsertLangGraphStudioGraphTool.schema.parse({
          nodeId: lgId,
          toolDefinitions: [
            {
              id: "tool_ticket",
              name: "lookup_ticket",
              description: "Fetch ticket",
              inputFields: [{ name: "ticketId", type: "string" }],
              pipelineSteps: [
                {
                  name: "fetchTicket",
                  type: "db",
                  tableNodeId: ticketEntityId,
                  operationId: "findTicketById",
                  outputVariable: "ticketRow",
                  inputBindings: [
                    { argName: "id", source: { kind: "input", field: "ticketId" } },
                  ],
                },
              ],
            },
          ],
        }),
        RUN_CONFIG,
      ),
    );
    expect(studioRes.ok).toBe(true);
    expect(studioRes.toolDefinitionCount).toBe(2);

    // 2. Append a transform + returnBinding via dedicated upsert_langgraph_tool_pipeline_steps
    const appendRes = parseToolResult(
      await upsertLangGraphToolPipelineStepsTool.invoke(
        upsertLangGraphToolPipelineStepsTool.schema.parse({
          nodeId: lgId,
          toolName: "lookup_ticket",
          mode: "append",
          pipelineSteps: [
            {
              name: "formatTicket",
              type: "transformer",
              outputVariable: "formattedTicket",
              inputBindings: [
                { argName: "ticket", source: { kind: "step_output", stepId: "ticketRow" } },
              ],
            },
          ],
          returnType: "object",
          returnBinding: {
            argName: "returnValue",
            source: { kind: "step_output", stepId: "formattedTicket" },
          },
        }),
        RUN_CONFIG,
      ),
    );
    expect(appendRes.ok).toBe(true);
    expect(appendRes.pipelineStepsCount).toBe(2);

    const bundle = mockStore.langgraphBundles.get(lgId)!;
    expect(bundle.tools.map((t) => t.name)).toEqual(["lookup_ticket", "ping_health"]);
    const ticketTool = bundle.tools.find((t) => t.name === "lookup_ticket")!;
    expect(ticketTool.implementationMode).toBe("pipeline");
    expect(ticketTool.inputFields?.[0]).toMatchObject({ name: "ticketId", required: true });
    expect(ticketTool.pipelineSteps).toHaveLength(2);
    const dbStep = ticketTool.pipelineSteps![0]!;
    expect(dbStep.type).toBe("db_operation");
    expect(dbStep.tableNodeId).toBe(ticketEntityId);
    expect(dbStep.functionRef?.name).toBe("findTicketById");
    expect(dbStep.inputBindings?.[0]).toEqual({
      argName: "id",
      source: { kind: "req_body", field: "ticketId" },
    });
    const trStep = ticketTool.pipelineSteps![1]!;
    expect(trStep.type).toBe("transformer");
    expect(trStep.inputBindings?.[0]?.source).toMatchObject({
      kind: "step_output",
      stepId: dbStep.id,
    });
    expect(ticketTool.returnBinding?.source).toMatchObject({
      kind: "step_output",
      stepId: trStep.id,
    });

    // 3. Create a TransformerNode via upsert_transformer and bind it to ping_health via type:"transformer" without customCode
    const trNodeRes = parseToolResult(
      await upsertTransformerTool.invoke(
        {
          functionName: "pingPayload",
          scope: "global",
          inputSchema: [{ name: "target", type: "string", required: true }],
          returnSchema: [{ name: "ok", type: "boolean", required: true }],
          logicMode: "code",
          code: "return { ok: Boolean(target) };",
        },
        RUN_CONFIG,
      ),
    );
    expect(trNodeRes.ok).toBe(true);
    const trNodeId = String(trNodeRes.nodeId);

    const bindRes = parseToolResult(
      await upsertLangGraphToolPipelineStepsTool.invoke(
        upsertLangGraphToolPipelineStepsTool.schema.parse({
          nodeId: lgId,
          toolName: "ping_health",
          mode: "replace",
          inputFields: [{ name: "target", type: "string", required: true }],
          pipelineSteps: [
            {
              name: "pingPayload",
              type: "transformer",
              outputVariable: "pingResult",
            },
          ],
          returnType: "object",
          returnBinding: {
            argName: "returnValue",
            source: { kind: "step_output", stepId: "pingResult" },
          },
        }),
        RUN_CONFIG,
      ),
    );
    expect(bindRes.ok).toBe(true);

    const updatedBundle = mockStore.langgraphBundles.get(lgId)!;
    const pingTool = updatedBundle.tools.find((t) => t.name === "ping_health")!;
    expect(pingTool.pipelineSteps).toHaveLength(1);
    expect(pingTool.pipelineSteps![0]).toMatchObject({
      type: "transform",
      transformerNodeId: trNodeId,
      functionRef: {
        name: "pingPayload",
        importPath: "@workspace/transformers",
        isGlobal: true,
      },
      inputBindings: [
        { argName: "target", source: { kind: "req_body", field: "target" } },
      ],
    });
    expect(pingTool.pipelineSteps![0]?.customCode).toBeUndefined();
  });

  it("configures langgraph_invoke streaming, PageRef + WebPage realtimeConnections, contract auto-sync, and history pagination via upsert_langgraph_invoke_step", async () => {
    const pageRes = parseToolResult(
      await upsertWebPageTool.invoke(
        {
          label: "Chat",
          route: "/chat/:id",
          accessType: "public",
        },
        RUN_CONFIG,
      ),
    );
    expect(pageRes.ok).toBe(true);
    const chatPageId = String(pageRes.nodeId);

    const svcRes = parseToolResult(
      await upsertServiceTool.invoke(
        { label: "AI Backend", techStack: "express" },
        RUN_CONFIG,
      ),
    );
    expect(svcRes.ok).toBe(true);
    const serviceId = String(svcRes.nodeId);

    const lgRes = parseToolResult(
      await upsertLangGraphAgentTool.invoke(
        {
          label: "Support Agent",
          inputChannels: [{ key: "ticketId", type: "string", required: true }],
          stateChannels: [{ key: "ticketId", type: "string", reducer: "replace" }],
        },
        RUN_CONFIG,
      ),
    );
    expect(lgRes.ok).toBe(true);
    const lgId = String(lgRes.nodeId);

    const invokeEpRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: serviceId,
          method: "POST",
          route: "/api/chat",
        },
        RUN_CONFIG,
      ),
    );
    expect(invokeEpRes.ok).toBe(true);
    const invokeEpId = String(invokeEpRes.endpointId);

    const lgStepRes = parseToolResult(
      await upsertLangGraphInvokeStepTool.invoke(
        {
          serviceNodeId: serviceId,
          endpointId: invokeEpId,
          langGraphTargetNodeId: lgId,
          action: "invoke",
          threadIdSource: "body.threadId",
          messagesConfig: {
            mode: "single",
            userMessageSource: "body.message",
            operation: "append",
          },
          stateMapping: { ticketId: "body.ticketId" },
          streamingEnabled: true,
          streamingProtocol: "sse",
          streamModes: ["messages", "updates"],
          includeReasoning: false,
          includeSubgraphs: true,
          targetPageId: chatPageId,
          eventName: "agent token",
          pathParamBindings: { id: "body.threadId" },
          trackTokenUsage: true,
        },
        RUN_CONFIG,
      ),
    );
    expect(lgStepRes.ok).toBe(true);
    expect(lgStepRes.streamingEnabled).toBe(true);
    expect(lgStepRes.streamingProtocol).toBe("sse");
    expect(lgStepRes.streamModes).toEqual(["messages", "updates"]);
    expect(lgStepRes.targetPageId).toBe(chatPageId);
    expect(lgStepRes.eventName).toBe("agent.token");
    const pageRefId = String(lgStepRes.pageRefNodeId);
    expect(pageRefId).toBeTruthy();

    // Auto-synced requestBody fields
    const savedInvokeEp = mockStore.endpoints.get(`${serviceId}::${invokeEpId}`) as {
      requestBody?: { fields?: Array<{ name: string }> };
      pipelineSteps?: Array<Record<string, unknown>>;
    };
    const reqFieldNames = (savedInvokeEp.requestBody?.fields || []).map((f) => f.name);
    expect(reqFieldNames).toEqual(
      expect.arrayContaining(["threadId", "message", "ticketId"]),
    );

    // Service enableSse patched
    const svcNode = mockStore.nodes.get(serviceId) as { data?: { enableSse?: boolean } };
    expect(svcNode.data?.enableSse).toBe(true);

    // Edges: langgraph -> service, service -> page_ref, page_ref -> webPage
    const edges = Array.from(mockStore.edges.values()) as Array<{
      source: string;
      target: string;
      sourceHandle?: string;
      targetHandle?: string;
    }>;
    expect(
      edges.some(
        (e) =>
          e.source === lgId &&
          e.target === serviceId &&
          e.targetHandle === getEndpointInHandle(invokeEpId),
      ),
    ).toBe(true);
    expect(
      edges.some(
        (e) =>
          e.source === serviceId &&
          e.target === pageRefId &&
          e.targetHandle === "page-ref-in",
      ),
    ).toBe(true);
    const stepId = String(lgStepRes.stepId);
    expect(
      edges.some(
        (e) =>
          e.source === pageRefId &&
          e.target === chatPageId &&
          e.targetHandle === `rtc-right-in-${stepId}`,
      ),
    ).toBe(true);

    // WebPage realtimeConnections updated
    const chatPageNode = mockStore.nodes.get(chatPageId) as {
      data?: { realtimeConnections?: Array<Record<string, unknown>> };
    };
    const rtc = chatPageNode.data?.realtimeConnections?.find((c) => c.id === stepId);
    expect(rtc).toBeDefined();
    expect(rtc?.protocol).toBe("SSE");
    expect(rtc?.eventName).toBe("agent.token");
    expect(rtc?.isLangGraph).toBe(true);
    expect(rtc?.langGraphStreamModes).toEqual(["messages", "updates"]);
    expect(rtc?.langGraphStreamIncludeReasoning).toBe(false);
    expect(rtc?.pathParamBindings).toEqual({ id: "body.threadId" });

    // formatCanvasState displays langgraph_invoke config even with 0 errors
    const canvasSummary = formatCanvasState({
      nodes: Array.from(mockStore.nodes.values()),
      edges: Array.from(mockStore.edges.values()),
      endpoints: Array.from(mockStore.endpoints.values()),
      events: Array.from(mockStore.events.values()),
    });
    expect(canvasSummary).toContain("stream=sse[messages+updates]");
    expect(canvasSummary).toContain(`targetPage=${chatPageId}`);
    expect(canvasSummary).toContain("event=agent.token");
    expect(canvasSummary).toContain("subgraphs=true");
    expect(canvasSummary).toContain("tokenUsage=true");

    // Disable streaming cleans up WebPage realtimeConnections
    const disableRes = parseToolResult(
      await upsertLangGraphInvokeStepTool.invoke(
        {
          serviceNodeId: serviceId,
          endpointId: invokeEpId,
          stepId,
          action: "invoke",
          streamingEnabled: false,
          outputMode: "last_message",
        },
        RUN_CONFIG,
      ),
    );
    expect(disableRes.ok).toBe(true);
    expect(disableRes.streamingEnabled).toBe(false);
    const updatedChatPage = mockStore.nodes.get(chatPageId) as {
      data?: { realtimeConnections?: Array<Record<string, unknown>> };
    };
    expect(
      updatedChatPage.data?.realtimeConnections?.some((c) => c.id === stepId),
    ).toBe(false);

    // History action with cursor pagination auto-provisions limit & before queryParams
    const historyEpRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: serviceId,
          method: "GET",
          route: "/api/chat/:threadId/history",
          pathParams: [{ name: "threadId", type: "string", required: true }],
        },
        RUN_CONFIG,
      ),
    );
    const historyEpId = String(historyEpRes.endpointId);

    const historyStepRes = parseToolResult(
      await upsertLangGraphInvokeStepTool.invoke(
        {
          serviceNodeId: serviceId,
          endpointId: historyEpId,
          langGraphTargetNodeId: lgId,
          action: "history",
          threadIdSource: "params.threadId",
          historyFormat: "chat_messages",
          paginationEnabled: true,
        },
        RUN_CONFIG,
      ),
    );
    expect(historyStepRes.ok).toBe(true);
    expect(historyStepRes.action).toBe("history");

    const savedHistoryEp = mockStore.endpoints.get(`${serviceId}::${historyEpId}`) as {
      queryParams?: Array<{ name: string }>;
      pipelineSteps?: Array<Record<string, unknown>>;
    };
    expect((savedHistoryEp.queryParams || []).map((q) => q.name)).toEqual(
      expect.arrayContaining(["limit", "before"]),
    );
    expect(savedHistoryEp.pipelineSteps?.[0]?.langGraphHistoryPaginationEnabled).toBe(true);
    expect(savedHistoryEp.pipelineSteps?.[0]?.langGraphHistoryLimitSource).toBe("query.limit");
    expect(savedHistoryEp.pipelineSteps?.[0]?.langGraphHistoryBeforeSource).toBe("query.before");

    expect(
      formatToolCallLog("upsert_langgraph_invoke_step", {
        method: "POST",
        route: "/api/chat",
        action: "invoke",
      }),
    ).toBe("LangGraph Step (invoke): POST /api/chat");
  });

  it("surfaces verbose schema validation details in upsert_web_page_section and formatToolErrorSummary", async () => {
    let thrownMessage = "";
    try {
      await upsertWebPageSectionTool.invoke(
        {
          webPageNodeId: "page-1",
          name: "Dashboard Overview",
          actions: [
            {
              name: "checkHealth",
              actionSteps: [
                {
                  type: "invalid_step_kind",
                },
              ],
            },
          ],
        },
        RUN_CONFIG,
      );
    } catch (err) {
      thrownMessage = err instanceof Error ? err.message : String(err);
    }

    expect(thrownMessage).toContain("Received tool input did not match expected schema");
    expect(thrownMessage).toContain("Details:");
    expect(thrownMessage).toContain("✖");
    expect(thrownMessage).toContain("actions[0].actionSteps[0].type");

    const prettySummary = formatToolErrorSummary(`Error: ${thrownMessage}`, {
      stripErrorPrefix: true,
    });
    expect(prettySummary).toContain("Received tool input did not match expected schema");
    expect(prettySummary).toContain("actions[0].actionSteps[0].type");

    const detailsJsonOnly = formatToolErrorSummary(
      `Error: Received tool input did not match expected schema\nDetails: [{"path":["actions",0,"name"],"message":"Required"}]\n Please fix your mistakes.`,
      { stripErrorPrefix: true },
    );
    expect(detailsJsonOnly).toBe(
      "Received tool input did not match expected schema (✖ Required → at actions.0.name)",
    );

    const detailsPlainOnly = formatToolErrorSummary(
      "Error: Received tool input did not match expected schema\nDetails: Cannot read properties of undefined\n Please fix your mistakes.",
    );
    expect(detailsPlainOnly).toBe(
      "Error: Received tool input did not match expected schema (Cannot read properties of undefined)",
    );
  });

  it("deduplicates redundant db_operation and return_response steps across upsert_service_endpoint, upsert_endpoint_pipeline_steps, and upsert_db_ref", async () => {
    const dbRes = parseToolResult(
      await upsertDatabaseAndEntityTool.invoke(
        {
          dbEngine: "postgres",
          entities: [
            {
              label: "conversations",
              tableName: "conversations",
              columns: [
                { name: "id", type: "uuid", isPrimaryKey: true, isNotNull: true },
                { name: "title", type: "text", isNotNull: true },
              ],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    const convEntityId = String((dbRes.entities as Array<{ id: string }>)[0]!.id);

    const svcRes = parseToolResult(
      await upsertServiceTool.invoke({ label: "Demo Service", techStack: "express" }, RUN_CONFIG),
    );
    const svcId = String(svcRes.nodeId);

    // 1. upsert_service_endpoint receives singular table name, duplicate db_operation, and mislabeled return_response
    const epRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: svcId,
          method: "GET",
          route: "/conversations",
          pipelineSteps: [
            {
              name: "conversationsList",
              type: "db_operation",
              tableNodeId: "conversation",
              operationId: "findAllConversations",
              outputVariable: "conversationsList",
            },
            {
              name: "return_response",
              type: "db_operation",
              statusCode: 200,
            },
            {
              name: "findAllConversationsResult",
              type: "db_operation",
              tableNodeId: convEntityId,
              operationId: "findAllConversations",
              outputVariable: "findAllConversationsResult",
            },
            {
              name: "Return 200",
              type: "return_response",
              statusCode: 200,
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(epRes.ok).toBe(true);
    const epId = String(epRes.endpointId);
    const savedEp = mockStore.endpoints.get(`${svcId}::${epId}`)!;
    const savedSteps = savedEp.pipelineSteps as Array<Record<string, unknown>>;
    expect(savedSteps.map((s) => s.type)).toEqual(["db_operation", "return_response"]);
    expect(savedSteps[0]?.tableNodeId).toBe(convEntityId);
    expect((savedSteps[0]?.functionRef as { name?: string })?.name).toBe("findAllConversations");

    // 2. upsert_db_ref links the existing db_operation step instead of adding a duplicate
    const wireRes = parseToolResult(
      await upsertDbRefTool.invoke(
        {
          entityNodeId: convEntityId,
          databaseId: String(dbRes.databaseId),
          wireToService: {
            serviceNodeId: svcId,
            endpointId: epId,
          },
        },
        RUN_CONFIG,
      ),
    );
    expect(wireRes.ok).toBe(true);
    const wiredEp = mockStore.endpoints.get(`${svcId}::${epId}`)!;
    const wiredSteps = wiredEp.pipelineSteps as Array<Record<string, unknown>>;
    expect(wiredSteps.filter((s) => s.type === "db_operation")).toHaveLength(1);
    expect(wiredSteps[0]?.dbRefNodeId).toBe(wireRes.nodeId);

    // 3. upsert_endpoint_pipeline_steps append with same db_operation + return_response preserves dbRefNodeId and avoids duplicates
    const appendRes = parseToolResult(
      await upsertEndpointPipelineStepsTool.invoke(
        {
          serviceNodeId: svcId,
          endpointId: epId,
          mode: "append",
          pipelineSteps: [
            {
              name: "fetchConversations",
              type: "db_operation",
              tableNodeId: "conversations",
              operationId: "findAllConversations",
              outputVariable: "conversationsList",
            },
            {
              name: "Return Conversations",
              type: "return_response",
              statusCode: 200,
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(appendRes.ok).toBe(true);
    const appendedEp = mockStore.endpoints.get(`${svcId}::${epId}`)!;
    const appendedSteps = appendedEp.pipelineSteps as Array<Record<string, unknown>>;
    expect(appendedEp).toBeDefined();
    expect(appendedSteps.map((s) => s.type)).toEqual(["db_operation", "return_response"]);
    expect(appendedSteps[0]?.dbRefNodeId).toBe(wireRes.nodeId);
  });

  it("normalizes unknown store stateUpdateType aliases in upsert_web_page_section", async () => {
    const appRes = parseToolResult(
      await designWebAppAndPagesTool.invoke(
        {
          appName: "Test App",
          pages: [{ route: "/demo-page", label: "demo-page", accessType: "public" }],
        },
        RUN_CONFIG,
      ),
    ) as { pages: Array<{ nodeId: string; route: string }> };
    const pageId = appRes.pages.find((p) => p.route === "/demo-page")!.nodeId;

    const storeRes = parseToolResult(
      await upsertStateStoreTool.invoke(
        {
          storeName: "useTestStore",
          fields: [{ name: "statusText", type: "string" }],
        },
        RUN_CONFIG,
      ),
    ) as { nodeId: string };

    const secRes = parseToolResult(
      await upsertWebPageSectionTool.invoke(
        {
          webPageNodeId: pageId,
          name: "Test Section",
          actions: [
            {
              name: "runTest",
              event: "click",
              actionSteps: [
                {
                  type: "state_mutation",
                  stateTargetKind: "store",
                  stateStoreNodeId: storeRes.nodeId,
                  stateKey: "statusText",
                  stateUpdateType: "replace",
                  stateValueSource: { kind: "literal", value: "ok" },
                },
              ],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(secRes.ok).toBe(true);

    const savedPage = mockStore.nodes.get(pageId)!;
    const savedData = savedPage.data as {
      sections?: Array<{
        name: string;
        actions: Array<{ storeActionBinding?: { actionType?: string } }>;
      }>;
    };
    const savedSections = savedData.sections ?? [];
    const testSec = savedSections.find((s) => s.name === "Test Section");
    expect(testSec?.actions[0]?.storeActionBinding?.actionType).toBe("set");
  });

  it("remove_web_page_action deletes only the targeted action, bound component, and edge while preserving the WebPage; remove_graph_element blocks deleting the parent page for a sub-item", async () => {
    const appRes = parseToolResult(
      await designWebAppAndPagesTool.invoke(
        {
          appName: "Test App",
          pages: [{ route: "/demo-page", label: "demo-page", accessType: "public" }],
        },
        RUN_CONFIG,
      ),
    ) as { pages: Array<{ nodeId: string; route: string }> };
    const pageId = appRes.pages.find((p) => p.route === "/demo-page")!.nodeId;

    const svcRes = parseToolResult(
      await upsertServiceTool.invoke({ label: "Demo API", port: 3001 }, RUN_CONFIG),
    ) as { nodeId: string };
    const epRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        { serviceNodeId: svcRes.nodeId, method: "GET", route: "/demo" },
        RUN_CONFIG,
      ),
    ) as { endpointId: string };

    const add1 = parseToolResult(
      await addWebPageActionTool.invoke(
        {
          webPageNodeId: pageId,
          actionName: "demo-action",
          event: "click",
          buttonLabel: "Run Demo",
          serviceNodeId: svcRes.nodeId,
          endpointId: epRes.endpointId,
          method: "GET",
          route: "/demo",
        },
        RUN_CONFIG,
      ),
    ) as { sectionId: string; action: { id: string } };
    const add2 = parseToolResult(
      await addWebPageActionTool.invoke(
        {
          webPageNodeId: pageId,
          sectionId: add1.sectionId,
          actionName: "keep-action",
          event: "click",
          buttonLabel: "Keep Me",
          notifyMessage: "kept",
        },
        RUN_CONFIG,
      ),
    ) as { action: { id: string } };

    // Attempting to delete the WebPage via remove_graph_element when targeting the sub-item is BLOCKED
    const blockedByRef = parseToolResult(
      await removeGraphElementTool.invoke(
        { nodeId: pageId },
        {
          configurable: {
            state: {
              ...RUN_CONFIG.configurable.state,
              referencedEntities: [
                {
                  kind: "subItem",
                  subKind: "sectionAction",
                  id: add1.action.id,
                  name: "demo-action",
                  path: "demo-page > Main Content > Actions > demo-action",
                  parentNodeId: pageId,
                  parentNodeName: "demo-page",
                  parentNodeType: "webPage",
                  ancestorIds: [add1.sectionId],
                },
              ],
            },
          },
        },
      ),
    ) as { ok: boolean; error?: string; message?: string };
    expect(blockedByRef.ok).toBe(false);
    expect(blockedByRef.error).toBe("cannot_delete_parent_node_for_subitem");
    expect(blockedByRef.message).toContain("remove_web_page_action");
    expect(mockStore.nodes.has(pageId)).toBe(true);

    // Also blocked without @-mentions when user message asks to delete an action (not the page)
    const blockedByText = parseToolResult(
      await removeGraphElementTool.invoke(
        { nodeId: pageId },
        {
          configurable: {
            state: {
              ...RUN_CONFIG.configurable.state,
              messages: [{ type: "human", content: "delete the action demo-action on demo-page" }],
            },
          },
        },
      ),
    ) as { ok: boolean; error?: string };
    expect(blockedByText.ok).toBe(false);
    expect(blockedByText.error).toBe("cannot_delete_parent_node_for_subitem");
    expect(mockStore.nodes.has(pageId)).toBe(true);

    // Calling remove_web_page_action deletes ONLY demo-action + its button + its edge
    const removeRes = parseToolResult(
      await removeWebPageActionTool.invoke(
        {
          webPageNodeId: "demo-page",
          sectionId: add1.sectionId,
          actionId: add1.action.id,
          actionName: "demo-action",
        },
        RUN_CONFIG,
      ),
    ) as { ok: boolean; removedComponentCount: number; removedEdgeCount: number };
    expect(removeRes.ok).toBe(true);
    expect(removeRes.removedComponentCount).toBe(1);
    expect(removeRes.removedEdgeCount).toBe(1);

    // WebPage & section still exist, with keep-action intact and demo-action + button removed
    expect(mockStore.nodes.has(pageId)).toBe(true);
    const savedPage = mockStore.nodes.get(pageId)!.data as {
      sections?: Array<{
        id: string;
        actions: Array<{ id: string; name: string }>;
        componentBindings: Array<{ actionId?: string; label?: string }>;
      }>;
    };
    const sec = savedPage.sections?.find((s) => s.id === add1.sectionId)!;
    expect(sec.actions.map((a) => a.id)).toEqual([add2.action.id]);
    expect(sec.componentBindings.map((c) => c.label)).toEqual(["Keep Me"]);
    expect(
      Array.from(mockStore.edges.values()).some(
        (e) => e.source === pageId && e.sourceHandle === `events-${add1.action.id}`,
      ),
    ).toBe(false);

    // Explicit page deletion via remove_graph_element when user targets the node directly still works
    const allowedDelete = parseToolResult(
      await removeGraphElementTool.invoke(
        { nodeId: pageId },
        {
          configurable: {
            state: {
              ...RUN_CONFIG.configurable.state,
              referencedEntities: [
                {
                  kind: "node",
                  id: pageId,
                  name: "demo-page",
                  nodeType: "webPage",
                },
              ],
            },
          },
        },
      ),
    ) as { ok: boolean; removedNodeId?: string };
    expect(allowedDelete.ok).toBe(true);
    expect(allowedDelete.removedNodeId).toBe(pageId);
    expect(mockStore.nodes.has(pageId)).toBe(false);
  });

  it("remove_web_page_component deletes only the targeted UI component while preserving renderMode and section; upsert_web_page_section preserves renderMode when omitted", async () => {
    const layoutId = "page-layout-main";
    mockStore.nodes.set(layoutId, {
      nodeId: layoutId,
      type: "webPage",
      position: { x: 0, y: 0 },
      data: {
        label: "layout",
        route: "/_layout",
        isLayout: true,
        sections: [
          {
            id: "sec-header-nav",
            name: "Header Navigation",
            renderMode: "server",
            loadStrategy: "eager",
            actions: [],
            stateObjects: [],
            componentBindings: [
              {
                id: "comp-topbar-1",
                name: "AppTopbar",
                componentType: "topbar",
                label: "App Topbar",
              },
              {
                id: "comp-badge-1",
                name: "StatusBadge",
                componentType: "badge",
                label: "Live",
              },
            ],
          },
        ],
      },
    });

    // Guard blocks deleting the layout node when user targets a sectionComponent
    const blocked = parseToolResult(
      await removeGraphElementTool.invoke(
        { nodeId: layoutId },
        {
          configurable: {
            state: {
              ...RUN_CONFIG.configurable.state,
              referencedEntities: [
                {
                  kind: "subItem",
                  subKind: "sectionComponent",
                  id: "comp-topbar-1",
                  name: "AppTopbar",
                  path: "layout > Header Navigation > Components > AppTopbar",
                  parentNodeId: layoutId,
                  parentNodeName: "layout",
                  parentNodeType: "webPage",
                  ancestorIds: ["sec-header-nav"],
                },
              ],
            },
          },
        },
      ),
    ) as { ok: boolean; error?: string; message?: string };
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toBe("cannot_delete_parent_node_for_subitem");
    expect(blocked.message).toContain("remove_web_page_component");

    // remove_web_page_component removes only AppTopbar and preserves renderMode="server" & StatusBadge
    const removeRes = parseToolResult(
      await removeWebPageComponentTool.invoke(
        {
          webPageNodeId: "layout",
          sectionName: "Header-Navigation",
          componentName: "AppTopbar",
        },
        RUN_CONFIG,
      ),
    ) as {
      ok: boolean;
      removedComponent?: { id: string; name: string; componentType?: string };
      remainingComponentCount?: number;
    };
    expect(removeRes.ok).toBe(true);
    expect(removeRes.removedComponent?.id).toBe("comp-topbar-1");
    expect(removeRes.removedComponent?.name).toBe("AppTopbar");
    expect(removeRes.remainingComponentCount).toBe(1);

    const savedAfterRemove = mockStore.nodes.get(layoutId)!.data as {
      sections: Array<{
        id: string;
        renderMode: string;
        componentBindings: Array<{ id: string; name: string }>;
      }>;
    };
    expect(savedAfterRemove.sections[0]!.renderMode).toBe("server");
    expect(savedAfterRemove.sections[0]!.componentBindings.map((c) => c.id)).toEqual([
      "comp-badge-1",
    ]);

    // upsert_web_page_section without renderMode preserves existing renderMode="server"
    const upsertRes = parseToolResult(
      await upsertWebPageSectionTool.invoke(
        {
          webPageNodeId: layoutId,
          sectionId: "sec-header-nav",
          name: "Header Navigation",
          description: "Updated header description",
        },
        RUN_CONFIG,
      ),
    ) as { ok: boolean };
    expect(upsertRes.ok).toBe(true);

    const savedAfterUpsert = mockStore.nodes.get(layoutId)!.data as {
      sections: Array<{ renderMode: string; description?: string }>;
    };
    expect(savedAfterUpsert.sections[0]!.renderMode).toBe("server");
    expect(savedAfterUpsert.sections[0]!.description).toBe("Updated header description");
  });

  it("rename_web_page_action renames an action in-place preserving actionSteps, bindings, and edges while remove_web_page_action blocks rename-only requests", async () => {
    const appRes = parseToolResult(
      await designWebAppAndPagesTool.invoke(
        {
          appName: "Chat App",
          pages: [
            {
              route: "/ai-conversation-interface",
              label: "ai-conversation-interface",
              accessType: "public",
            },
          ],
        },
        RUN_CONFIG,
      ),
    ) as { pages: Array<{ nodeId: string; route: string }> };
    const pageId = appRes.pages.find((p) => p.route === "/ai-conversation-interface")!.nodeId;

    const svcRes = parseToolResult(
      await upsertServiceTool.invoke({ label: "Chat API", port: 3001 }, RUN_CONFIG),
    ) as { nodeId: string };
    const epRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        { serviceNodeId: svcRes.nodeId, method: "POST", route: "/conversations/invoke" },
        RUN_CONFIG,
      ),
    ) as { endpointId: string };

    const addRes = parseToolResult(
      await addWebPageActionTool.invoke(
        {
          webPageNodeId: pageId,
          actionName: "invokeConversationApi",
          event: "click",
          buttonLabel: "Send",
          serviceNodeId: svcRes.nodeId,
          endpointId: epRes.endpointId,
          method: "POST",
          route: "/conversations/invoke",
          notifyMessage: "Sent!",
        },
        RUN_CONFIG,
      ),
    ) as { sectionId: string; action: { id: string } };

    // Guardrail: remove_web_page_action blocks when the user asked to rename (not delete)
    const blockedRemove = parseToolResult(
      await removeWebPageActionTool.invoke(
        {
          webPageNodeId: pageId,
          sectionId: addRes.sectionId,
          actionName: "invokeConversationApi",
        },
        {
          configurable: {
            state: {
              ...RUN_CONFIG.configurable.state,
              messages: [
                {
                  type: "human",
                  content: "bro rename the action name to send message",
                },
              ],
            },
          },
        },
      ),
    ) as { ok: boolean; error?: string; message?: string };
    expect(blockedRemove.ok).toBe(false);
    expect(blockedRemove.error).toBe("cannot_remove_action_on_rename");
    expect(blockedRemove.message).toContain("rename_web_page_action");

    // Rename in-place with rename_web_page_action
    const renameRes = parseToolResult(
      await renameWebPageActionTool.invoke(
        {
          webPageNodeId: "ai-conversation-interface",
          sectionId: addRes.sectionId,
          actionName: "invokeConversationApi",
          newActionName: "send message",
        },
        RUN_CONFIG,
      ),
    ) as {
      ok: boolean;
      actionId: string;
      previousActionName: string;
      newActionName: string;
      preservedStepCount: number;
      updatedBindingsCount: number;
    };
    expect(renameRes.ok).toBe(true);
    expect(renameRes.actionId).toBe(addRes.action.id);
    expect(renameRes.previousActionName).toBe("invokeConversationApi");
    expect(renameRes.newActionName).toBe("send message");
    expect(renameRes.preservedStepCount).toBe(2);
    expect(renameRes.updatedBindingsCount).toBe(1);

    const savedPage = mockStore.nodes.get(pageId)!.data as {
      sections?: Array<{
        id: string;
        actions: Array<{ id: string; name: string; actionSteps: Array<{ type: string }> }>;
        componentBindings: Array<{ actionId?: string; actionName?: string; label?: string }>;
      }>;
    };
    const sec = savedPage.sections?.find((s) => s.id === addRes.sectionId)!;
    expect(sec.actions).toHaveLength(1);
    expect(sec.actions[0]!.id).toBe(addRes.action.id);
    expect(sec.actions[0]!.name).toBe("send message");
    expect(sec.actions[0]!.actionSteps.map((s) => s.type)).toEqual([
      "api_call",
      "notification",
    ]);
    expect(sec.componentBindings[0]!.actionId).toBe(addRes.action.id);
    expect(sec.componentBindings[0]!.actionName).toBe("send message");
    expect(sec.componentBindings[0]!.label).toBe("Send");

    // Existing edge stays connected on events-<actionId>
    expect(
      Array.from(mockStore.edges.values()).some(
        (e) =>
          e.source === pageId &&
          e.sourceHandle === getWebPageActionOutHandle(addRes.action.id),
      ),
    ).toBe(true);

    expect(
      formatToolCallLog("rename_web_page_action", {
        actionName: "invokeConversationApi",
        newActionName: "send message",
      }),
    ).toBe("Rename Page Action: invokeConversationApi → send message");
  });

  it("strips spurious 'Page'/'-page' and endpoint '-endpoint'/'-route'/'-page' suffixes unless explicitly requested by user", async () => {
    const webAppRes = parseToolResult(
      await upsertWebAppTool.invoke({ label: "Main App" }, RUN_CONFIG),
    );
    const webAppId = String(webAppRes.nodeId);

    // 1. User asked "add a web page /chat" -> AI passed "Chat Page" / "/chat-page" -> cleaned to "Chat" / "/chat"
    const chatPageConfig = {
      configurable: {
        state: {
          projectId: "proj_test_1",
          convexUrl: "https://mock.convex.cloud",
          messages: [new HumanMessage("add a web page /chat"), new HumanMessage("public no actions")],
        },
      },
    };
    const chatPageRes = parseToolResult(
      await upsertWebPageTool.invoke(
        {
          webAppNodeId: webAppId,
          label: "Chat Page",
          route: "/chat-page",
          accessType: "public",
        },
        chatPageConfig,
      ),
    );
    expect(chatPageRes.ok).toBe(true);
    expect(chatPageRes.route).toBe("/chat");
    const chatPageNode = mockStore.nodes.get(String(chatPageRes.nodeId))!.data as Record<string, unknown>;
    expect(chatPageNode.label).toBe("/chat");
    expect(chatPageNode.route).toBe("/chat");
    expect(chatPageNode.pageSlug).toBe("chat");

    // 2. User explicitly asked for "chat-page" -> "/chat-page" is preserved
    const explicitChatPageConfig = {
      configurable: {
        state: {
          projectId: "proj_test_1",
          convexUrl: "https://mock.convex.cloud",
          messages: [new HumanMessage("add a web page /chat-page"), new HumanMessage("public")],
        },
      },
    };
    const explicitChatPageRes = parseToolResult(
      await upsertWebPageTool.invoke(
        {
          webAppNodeId: webAppId,
          label: "Chat Page",
          route: "/chat-page",
          accessType: "public",
        },
        explicitChatPageConfig,
      ),
    );
    expect(explicitChatPageRes.ok).toBe(true);
    expect(explicitChatPageRes.route).toBe("/chat-page");
    const explicitNode = mockStore.nodes.get(String(explicitChatPageRes.nodeId))!.data as Record<string, unknown>;
    expect(explicitNode.route).toBe("/chat-page");
    expect(explicitNode.pageSlug).toBe("chat-page");

    // 3. design_web_app_and_pages also strips "Page"/"-page" when not explicitly requested
    const bundleRes = parseToolResult(
      await designWebAppAndPagesTool.invoke(
        {
          webAppNodeId: webAppId,
          appName: "Main App",
          securityPosture: "public",
          pages: [
            { route: "/settings-page", label: "Settings Page", accessType: "public" },
            { route: "/profile", label: "Profile Page", accessType: "public" },
          ],
        },
        {
          configurable: {
            state: {
              projectId: "proj_test_1",
              convexUrl: "https://mock.convex.cloud",
              messages: [new HumanMessage("add settings page and profile page")],
            },
          },
        },
      ),
    );
    expect(bundleRes.ok).toBe(true);
    const createdRoutes = (bundleRes.pages as Array<{ route?: string; isLayout: boolean }>)
      .filter((p) => !p.isLayout)
      .map((p) => p.route);
    expect(createdRoutes).toEqual(expect.arrayContaining(["/settings", "/profile"]));
    expect(createdRoutes).not.toContain("/settings-page");

    // 4. Service endpoints strip spurious -endpoint / -route / -page unless explicitly requested, while preserving plurals
    const svcRes = parseToolResult(
      await upsertServiceTool.invoke({ label: "Chat Service" }, RUN_CONFIG),
    );
    const svcId = String(svcRes.nodeId);

    const epCleanRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        { serviceNodeId: svcId, method: "POST", route: "/chat-endpoint" },
        {
          configurable: {
            state: {
              projectId: "proj_test_1",
              convexUrl: "https://mock.convex.cloud",
              messages: [new HumanMessage("add a chat endpoint")],
            },
          },
        },
      ),
    );
    expect(epCleanRes.ok).toBe(true);
    expect(epCleanRes.route).toBe("/chat");

    const epRouteSuffixRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        { serviceNodeId: svcId, method: "GET", route: "/users-route/:id" },
        {
          configurable: {
            state: {
              projectId: "proj_test_1",
              convexUrl: "https://mock.convex.cloud",
              messages: [new HumanMessage("add a users endpoint")],
            },
          },
        },
      ),
    );
    expect(epRouteSuffixRes.ok).toBe(true);
    expect(epRouteSuffixRes.route).toBe("/users/:id");

    const epExplicitRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        { serviceNodeId: svcId, method: "GET", route: "/chat-page" },
        {
          configurable: {
            state: {
              projectId: "proj_test_1",
              convexUrl: "https://mock.convex.cloud",
              messages: [new HumanMessage("add GET /chat-page endpoint")],
            },
          },
        },
      ),
    );
    expect(epExplicitRes.ok).toBe(true);
    expect(epExplicitRes.route).toBe("/chat-page");

    const epPluralRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        { serviceNodeId: svcId, method: "GET", route: "/api/pages" },
        RUN_CONFIG,
      ),
    );
    expect(epPluralRes.ok).toBe(true);
    expect(epPluralRes.route).toBe("/api/pages");
  });

  it("serializes parallel configure_auth + upsert_auth_node into one singleton AuthNode (Better Auth v1.4) and unblocks parallel private WebPages", async () => {
    const [auth1Raw, auth2Raw, newPageRaw, chatPageRaw] = await Promise.all([
      upsertAuthNodeTool.invoke(
        {
          label: "Auth Node",
          framework: "better-auth",
          version: "v1.6",
        },
        RUN_CONFIG,
      ),
      configureAuthTool.invoke(
        {
          label: "Auth Configuration",
        },
        RUN_CONFIG,
      ),
      upsertWebPageTool.invoke(
        {
          label: "New",
          route: "/new",
          accessType: "private",
          requireAuth: true,
          zoneId: "private",
        },
        RUN_CONFIG,
      ),
      upsertWebPageTool.invoke(
        {
          label: "Chat",
          route: "/chat/:id",
          accessType: "private",
          requireAuth: true,
          zoneId: "private",
        },
        RUN_CONFIG,
      ),
    ]);

    const auth1 = parseToolResult(auth1Raw);
    const auth2 = parseToolResult(auth2Raw);
    const newPage = parseToolResult(newPageRaw);
    const chatPage = parseToolResult(chatPageRaw);

    expect(auth1.ok).toBe(true);
    expect(auth2.ok).toBe(true);
    expect(auth1.nodeId).toBe(auth2.nodeId);

    if (!newPage.ok) throw new Error(`newPage failed: ${JSON.stringify(newPage)}`);
    if (!chatPage.ok) throw new Error(`chatPage failed: ${JSON.stringify(chatPage)}`);
    expect(newPage).toMatchObject({ ok: true, route: "/new" });
    expect(chatPage).toMatchObject({ ok: true, route: "/chat/id" });

    const authNodes = Array.from(mockStore.nodes.values()).filter((n) => n.type === "auth");
    expect(authNodes).toHaveLength(1);
    const authData = authNodes[0]?.data as Record<string, unknown> | undefined;
    expect(authData?.framework).toBe("better_auth");
    expect(authData?.provider).toBe("Better Auth");
    expect(authData?.version).toBe("v1.4");
  });

  it("unifies WebPage label and route and configures pathParams/queryParams for dynamic routes in upsert_web_page", async () => {
    const createRes = parseToolResult(
      await upsertWebPageTool.invoke(
        {
          label: "Chat Thread",
          route: "/c/[id]?tab=messages",
          pathParams: [
            { name: "id", type: "string", required: true, description: "Conversation ID" },
          ],
          queryParams: [
            { name: "limit", type: "number", required: false, defaultValue: "20" },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(createRes.ok).toBe(true);
    expect(createRes.label).toBe("/c/[id]");
    expect(createRes.route).toBe("/c/[id]");

    const pageId = String(createRes.nodeId);
    const saved = mockStore.nodes.get(pageId)?.data as Record<string, unknown>;
    expect(saved.label).toBe("/c/[id]");
    expect(saved.route).toBe("/c/[id]");
    expect(saved.path).toBe("/c/[id]");
    expect(saved.pathParams).toEqual([
      expect.objectContaining({
        name: "id",
        type: "string",
        required: true,
        description: "Conversation ID",
      }),
    ]);
    expect(saved.queryParams).toEqual([
      expect.objectContaining({ name: "tab", type: "string", defaultValue: "messages" }),
      expect.objectContaining({ name: "limit", type: "number", defaultValue: "20" }),
    ]);

    // Updating the same route with a different human label reuses the existing nodeId
    const updateRes = parseToolResult(
      await upsertWebPageTool.invoke(
        {
          label: "Conversation View",
          route: "/c/[id]",
          description: "Updated dynamic chat thread",
        },
        RUN_CONFIG,
      ),
    );
    expect(updateRes.ok).toBe(true);
    expect(updateRes.nodeId).toBe(pageId);
    expect(updateRes.label).toBe("/c/[id]");
    expect((mockStore.nodes.get(pageId)?.data as Record<string, unknown>)?.description).toBe(
      "Updated dynamic chat thread",
    );
  });

  it("normalizes webPage aliases (access/zone), syncs zone edge, unifies route/label, and rejects invalid fields in patch_node_data", async () => {
    const appRes = parseToolResult(
      await designWebAppAndPagesTool.invoke(
        {
          appName: "Auth App",
          securityPosture: "hybrid",
          pages: [
            { route: "/", label: "Landing", accessType: "public" },
            { route: "/dashboard", label: "Dashboard", accessType: "private" },
          ],
        },
        RUN_CONFIG,
      ),
    );
    const webAppId = String(appRes.webAppNodeId);
    const publicPage = parseToolResult(
      await upsertWebPageTool.invoke(
        {
          webAppNodeId: webAppId,
          label: "/notes",
          route: "/notes",
          zoneId: "public",
          accessType: "public",
        },
        RUN_CONFIG,
      ),
    );
    const pageId = String(publicPage.nodeId);

    const patchRes = parseToolResult(
      await patchNodeDataTool.invoke(
        {
          nodeId: pageId,
          dataPatch: { access: "private", zone: "private", route: "/notes/[noteId]?view=edit" },
        },
        RUN_CONFIG,
      ),
    );
    expect(patchRes.ok).toBe(true);
    const patchedData = mockStore.nodes.get(pageId)?.data as Record<string, unknown>;
    expect(patchedData.access).toBeUndefined();
    expect(patchedData.zone).toBeUndefined();
    expect(patchedData.accessType).toBe("private");
    expect(patchedData.requireAuth).toBe(true);
    expect(patchedData.zoneId).toBe("private");
    expect(patchedData.label).toBe("/notes/[noteId]");
    expect(patchedData.route).toBe("/notes/[noteId]");
    expect(patchedData.path).toBe("/notes/[noteId]");
    expect(patchedData.pathParams).toEqual([
      expect.objectContaining({ name: "noteId" }),
    ]);
    expect(patchedData.queryParams).toEqual([
      expect.objectContaining({ name: "view", defaultValue: "edit" }),
    ]);

    const rewiredEdge = Array.from(mockStore.edges.values()).find(
      (e) => e.source === webAppId && e.target === pageId,
    );
    expect(rewiredEdge?.sourceHandle).toBe("private-in");

    const invalidPatchRes = parseToolResult(
      await patchNodeDataTool.invoke(
        {
          nodeId: pageId,
          dataPatch: { unknownField: 123 },
        },
        RUN_CONFIG,
      ),
    );
    expect(invalidPatchRes.ok).toBe(false);
    expect(invalidPatchRes.error).toBe("invalid_patch_fields");
  });

  it("connects WebApp zone handles (zones[].handleId) with WebPage page-in across partial, zone-id, handle-as-nodeId, and reversed calls", async () => {
    const webAppId = "webapp-zone-test";
    const protectedPageId = "page-protected-test";
    const loginPageId = "page-login-test";

    mockStore.nodes.set(webAppId, {
      nodeId: webAppId,
      type: "webApp",
      position: { x: 0, y: 0 },
      data: {
        label: "Web App",
        appSlug: "web-app",
        authMode: "better_auth",
        zones: [
          {
            accessType: "protected",
            handleId: "protected-in",
            hasLayout: true,
            id: "protected",
            name: "Protected Area",
            protectionMode: "middleware",
          },
          {
            accessType: "public",
            handleId: "public-in",
            id: "public-in",
            name: "Public Login Zone",
          },
        ],
      },
    });
    mockStore.nodes.set(protectedPageId, {
      nodeId: protectedPageId,
      type: "webPage",
      position: { x: 400, y: 0 },
      data: { label: "/dashboard", route: "/dashboard" },
    });
    mockStore.nodes.set(loginPageId, {
      nodeId: loginPageId,
      type: "webPage",
      position: { x: 400, y: 200 },
      data: { label: "/login", route: "/login" },
    });

    // 1. Partial handle: sourceHandle="protected-in", omitted targetHandle -> resolves targetHandle="page-in"
    const res1 = parseToolResult(
      await connectGraphNodesTool.invoke(
        {
          sourceNodeId: webAppId,
          targetNodeId: protectedPageId,
          sourceHandle: "protected-in",
        },
        RUN_CONFIG,
      ),
    );
    expect(res1.ok).toBe(true);
    expect(res1.sourceHandle).toBe("protected-in");
    expect(res1.targetHandle).toBe(WEB_PAGE_IN_HANDLE);
    expect((mockStore.nodes.get(protectedPageId)?.data as Record<string, unknown>)?.zoneId).toBe(
      "protected",
    );
    expect((mockStore.nodes.get(protectedPageId)?.data as Record<string, unknown>)?.requireAuth).toBe(
      true,
    );

    // 2. Reversed direction: WebPage -> WebApp zone
    const res2 = parseToolResult(
      await connectGraphNodesTool.invoke(
        {
          sourceNodeId: loginPageId,
          targetNodeId: webAppId,
          sourceHandle: WEB_PAGE_IN_HANDLE,
          targetHandle: "public-in",
        },
        RUN_CONFIG,
      ),
    );
    expect(res2.ok).toBe(true);
    expect(res2.sourceHandle).toBe("public-in");
    expect(res2.targetHandle).toBe(WEB_PAGE_IN_HANDLE);
    const loginEdge = Array.from(mockStore.edges.values()).find(
      (e) => e.source === webAppId && e.target === loginPageId,
    );
    expect(loginEdge?.sourceHandle).toBe("public-in");
    expect(loginEdge?.targetHandle).toBe(WEB_PAGE_IN_HANDLE);

    // 3. Zone handleId passed as sourceNodeId (and zone.id passed as sourceHandle)
    mockStore.edges.clear();
    const res3 = parseToolResult(
      await connectGraphNodesTool.invoke(
        {
          sourceNodeId: "protected-in",
          targetNodeId: protectedPageId,
        },
        RUN_CONFIG,
      ),
    );
    expect(res3.ok).toBe(true);
    expect(res3.sourceHandle).toBe("protected-in");
    expect(res3.targetHandle).toBe(WEB_PAGE_IN_HANDLE);
  });

  it("connect_web_page_to_zone resolves WebApp, page by route/label or ID, and zone by keyword/id/handleId while replacing stale zone edges", async () => {
    const webAppId = "webapp-dedicated-tool";
    const dashboardId = "page-dashboard-dedicated";

    mockStore.nodes.set(webAppId, {
      nodeId: webAppId,
      type: "webApp",
      position: { x: 0, y: 0 },
      data: {
        label: "Web App",
        appSlug: "web-app",
        authMode: "better_auth",
        zones: [
          {
            accessType: "protected",
            handleId: "protected-in",
            hasLayout: true,
            id: "protected",
            name: "Protected Area",
            protectionMode: "middleware",
          },
          {
            accessType: "public",
            handleId: "public-in",
            id: "public-in",
            name: "Public Login Zone",
          },
        ],
      },
    });
    mockStore.nodes.set(dashboardId, {
      nodeId: dashboardId,
      type: "webPage",
      position: { x: 400, y: 0 },
      data: { label: "/dashboard", route: "/dashboard" },
    });
    // Pre-existing public-in edge that should be replaced when moving to private/protected
    mockStore.edges.set("edge-old-public", {
      edgeId: "edge-old-public",
      source: webAppId,
      target: dashboardId,
      type: "connection",
      sourceHandle: "public-in",
      targetHandle: WEB_PAGE_IN_HANDLE,
    });

    const moveRes = parseToolResult(
      await connectWebPageToZoneTool.invoke(
        {
          webPageNodeId: "dashboard",
          zone: "private section",
        },
        RUN_CONFIG,
      ),
    );
    expect(moveRes.ok).toBe(true);
    expect(moveRes.webAppNodeId).toBe(webAppId);
    expect(moveRes.webPageNodeId).toBe(dashboardId);
    expect(moveRes.zoneId).toBe("protected");
    expect(moveRes.zoneHandleId).toBe("protected-in");
    expect(mockStore.edges.has("edge-old-public")).toBe(false);

    const newEdge = Array.from(mockStore.edges.values()).find(
      (e) => e.source === webAppId && e.target === dashboardId,
    );
    expect(newEdge?.sourceHandle).toBe("protected-in");
    expect(newEdge?.targetHandle).toBe(WEB_PAGE_IN_HANDLE);

    const dashData = mockStore.nodes.get(dashboardId)?.data as Record<string, unknown>;
    expect(dashData.zoneId).toBe("protected");
    expect(dashData.accessType).toBe("private");
    expect(dashData.requireAuth).toBe(true);
  });

  it("creates TransformerNode with testCases, executes generated logic, validates returnSchema, and supports reused transformers", async () => {
    // 1. Create a helper transformer to reuse
    const helperRes = parseToolResult(
      await upsertTransformerTool.invoke(
        {
          functionName: "formatPrefix",
          scope: "global",
          inputSchema: [{ name: "prefix", type: "string", required: true }],
          returnSchema: [{ name: "formatted", type: "string", required: true }],
          logicMode: "code",
          code: "return { formatted: String(prefix).trim().toUpperCase() };",
          testCases: [{ label: "uppercases prefix", inputs: { prefix: "usr" } }],
        },
        RUN_CONFIG,
      ),
    );
    expect(helperRes.ok).toBe(true);
    const helperId = String(helperRes.nodeId);

    const helperTestRes = parseToolResult(
      await runTransformerTestsTool.invoke({ nodeId: helperId }, RUN_CONFIG),
    );
    expect(helperTestRes.ok).toBe(true);
    expect(helperTestRes.allPassed).toBe(true);
    expect(helperTestRes.passed).toBe(1);
    const helperNodeData = mockStore.nodes.get(helperId)?.data as {
      testCases?: Array<{ lastOutput?: unknown; lastError?: string; lastRunAt?: string }>;
    };
    expect(helperNodeData.testCases?.[0]?.lastOutput).toEqual({ formatted: "USR" });
    expect(helperNodeData.testCases?.[0]?.lastError).toBeUndefined();
    expect(helperNodeData.testCases?.[0]?.lastRunAt).toBeTruthy();

    // 2. Create a UUID transformer using node:crypto + reusing formatPrefix
    const uuidRes = parseToolResult(
      await upsertTransformerTool.invoke(
        {
          functionName: "generatePrefixedUuid",
          scope: "global",
          inputSchema: [{ name: "prefix", type: "string", required: true }],
          returnSchema: [{ name: "id", type: "string", required: true }],
          packageImports: [{ packageName: "node:crypto", namedImports: ["randomUUID"] }],
          logicMode: "code",
          code: "const { formatted } = await formatPrefix({ prefix }); return { id: `${formatted}_${randomUUID()}` };",
          isAsync: true,
          testCases: [{ label: "prefixed uuid", inputs: { prefix: "ord" } }],
        },
        RUN_CONFIG,
      ),
    );
    expect(uuidRes.ok).toBe(true);
    const uuidId = String(uuidRes.nodeId);

    await connectGraphNodesTool.invoke(
      {
        sourceNodeId: helperId,
        targetNodeId: uuidId,
        sourceHandle: "transformer-out",
        targetHandle: "transformer-in",
      },
      RUN_CONFIG,
    );

    const uuidTestRes = parseToolResult(
      await runTransformerTestsTool.invoke({ nodeId: uuidId }, RUN_CONFIG),
    );
    expect(uuidTestRes.ok).toBe(true);
    expect(uuidTestRes.allPassed).toBe(true);
    expect(uuidTestRes.passed).toBe(1);
    const uuidData = mockStore.nodes.get(uuidId)?.data as {
      testCases?: Array<{ lastOutput?: { id?: string } }>;
    };
    expect(uuidData.testCases?.[0]?.lastOutput?.id).toMatch(/^ORD_[0-9a-f-]{36}$/i);

    // 3. Failing returnSchema validation catches bug and records lastError
    await upsertTransformerTool.invoke(
      {
        nodeId: uuidId,
        functionName: "generatePrefixedUuid",
        inputSchema: [{ name: "prefix", type: "string", required: true }],
        returnSchema: [{ name: "id", type: "string", required: true }],
        logicMode: "code",
        code: "return { wrongKey: 123 };",
      },
      RUN_CONFIG,
    );
    const failRes = parseToolResult(
      await runTransformerTestsTool.invoke({ nodeId: uuidId }, RUN_CONFIG),
    );
    expect(failRes.ok).toBe(false);
    expect(failRes.allPassed).toBe(false);
    expect(failRes.failed).toBe(1);

    // 4. expectedOutput & expectedPattern assertions catch semantic requirement mismatches
    await upsertTransformerTool.invoke(
      {
        nodeId: uuidId,
        functionName: "generatePrefixedUuid",
        inputSchema: [{ name: "prefix", type: "string", required: true }],
        returnSchema: [{ name: "id", type: "string", required: true }],
        packageImports: [{ packageName: "node:crypto", namedImports: ["randomUUID"] }],
        logicMode: "code",
        code: "const { formatted } = await formatPrefix({ prefix }); return { id: `${formatted}_${randomUUID()}` };",
        isAsync: true,
        testCases: [
          {
            label: "matches prefixed UUID v4 format",
            inputs: { prefix: "ord" },
            expectedPattern: "ORD_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}",
          },
        ],
      },
      RUN_CONFIG,
    );
    const patternPassRes = parseToolResult(
      await runTransformerTestsTool.invoke({ nodeId: uuidId }, RUN_CONFIG),
    );
    expect(patternPassRes.ok).toBe(true);
    expect(patternPassRes.allPassed).toBe(true);

    // Mismatched expectedOutput fails verification
    await upsertTransformerTool.invoke(
      {
        nodeId: helperId,
        functionName: "formatPrefix",
        inputSchema: [{ name: "prefix", type: "string", required: true }],
        returnSchema: [{ name: "formatted", type: "string", required: true }],
        logicMode: "code",
        code: "return { formatted: String(prefix).trim().toLowerCase() };",
        testCases: [
          {
            label: "must uppercase prefix",
            inputs: { prefix: "usr" },
            expectedOutput: { formatted: "USR" },
          },
        ],
      },
      RUN_CONFIG,
    );
    const expectedFailRes = parseToolResult(
      await runTransformerTestsTool.invoke({ nodeId: helperId }, RUN_CONFIG),
    );
    expect(expectedFailRes.ok).toBe(false);
    expect(expectedFailRes.allPassed).toBe(false);
    expect(expectedFailRes.failed).toBe(1);

    // 5. Rejects require(...) and export declarations inside transformer code
    await upsertTransformerTool.invoke(
      {
        nodeId: helperId,
        functionName: "formatPrefix",
        inputSchema: [{ name: "prefix", type: "string", required: true }],
        returnSchema: [{ name: "formatted", type: "string", required: true }],
        logicMode: "code",
        code: "const { v4 } = require('uuid'); return { formatted: v4() };",
      },
      RUN_CONFIG,
    );
    const requireFailRes = parseToolResult(
      await runTransformerTestsTool.invoke({ nodeId: helperId }, RUN_CONFIG),
    );
    expect(requireFailRes.ok).toBe(false);
    expect(String((requireFailRes.results as Array<{ error?: string }>)[0]?.error)).toContain("require(...)");

    await upsertTransformerTool.invoke(
      {
        nodeId: helperId,
        functionName: "formatPrefix",
        inputSchema: [{ name: "prefix", type: "string", required: true }],
        returnSchema: [{ name: "formatted", type: "string", required: true }],
        logicMode: "code",
        code: "export function formatPrefix({ prefix }) { return { formatted: prefix }; }",
      },
      RUN_CONFIG,
    );
    const exportFailRes = parseToolResult(
      await runTransformerTestsTool.invoke({ nodeId: helperId }, RUN_CONFIG),
    );
    expect(exportFailRes.ok).toBe(false);
    expect(String((exportFailRes.results as Array<{ error?: string }>)[0]?.error)).toContain("export function");

    // 6. Enforces that return value is ALWAYS a plain object (even for single-field or empty returnSchema)
    await upsertTransformerTool.invoke(
      {
        nodeId: helperId,
        functionName: "formatPrefix",
        inputSchema: [{ name: "prefix", type: "string", required: true }],
        returnSchema: [{ name: "formatted", type: "string", required: true }],
        logicMode: "code",
        code: "return String(prefix).toUpperCase();",
        testCases: [{ label: "must return object", inputs: { prefix: "usr" } }],
      },
      RUN_CONFIG,
    );
    const nonObjectFailRes = parseToolResult(
      await runTransformerTestsTool.invoke({ nodeId: helperId }, RUN_CONFIG),
    );
    expect(nonObjectFailRes.ok).toBe(false);
    expect(String((nonObjectFailRes.results as Array<{ error?: string }>)[0]?.error)).toContain(
      "Return value must always be an object",
    );

    // 7. update_transformer_function preserves schemas/imports and unwraps full function declarations
    const uuidCreated = parseToolResult(
      await upsertTransformerTool.invoke(
        {
          functionName: "generateUuid",
          scope: "global",
          packageImports: [{ packageName: "uuid", namedImports: ["v4"] }],
          inputSchema: [{ name: "inputId", type: "string", required: true }],
          returnSchema: [{ name: "id", type: "string", required: true }],
          logicMode: "code",
          code: 'return { id: "" };',
        },
        RUN_CONFIG,
      ),
    );
    const uuidNodeId = String(uuidCreated.nodeId);

    const updatedWithWrapper = parseToolResult(
      await updateTransformerFunctionTool.invoke(
        {
          nodeId: uuidNodeId,
          functionBody: [
            'import { v4 } from "uuid";',
            "",
            "export interface GenerateUuidInput {",
            "  inputId: string;",
            "}",
            "",
            "export interface GenerateUuidOutput {",
            "  id: string;",
            "}",
            "",
            "export function generateUuid({ inputId }: GenerateUuidInput): GenerateUuidOutput {",
            "  const resolved = inputId || v4();",
            "  return { id: resolved };",
            "}",
          ].join("\n"),
        },
        RUN_CONFIG,
      ),
    );
    expect(updatedWithWrapper.ok).toBe(true);
    expect(updatedWithWrapper.strippedWrapper).toBe(true);
    expect(String(updatedWithWrapper.compiledCode)).toContain('import { v4 } from "uuid";');
    expect(String(updatedWithWrapper.compiledCode)).toContain("export function generateUuid(");

    const savedUuidNode = mockStore.nodes.get(uuidNodeId);
    const savedUuidData = (savedUuidNode?.data ?? {}) as Record<string, unknown>;
    expect(savedUuidData.code).toBe(
      "const resolved = inputId || v4();\nreturn { id: resolved };",
    );
    expect(savedUuidData.inputSchema).toHaveLength(1);
    expect(savedUuidData.returnSchema).toHaveLength(1);
    expect(savedUuidData.packageImports).toHaveLength(1);

    // 8. update_transformer_function rejects require(...) and function(input) / input.field
    const requireRejected = parseToolResult(
      await updateTransformerFunctionTool.invoke(
        {
          nodeId: uuidNodeId,
          functionBody:
            "const { v4: uuidv4 } = require('uuid');\nreturn { id: inputId || uuidv4() };",
        },
        RUN_CONFIG,
      ),
    );
    expect(requireRejected.ok).toBe(false);
    expect(requireRejected.error).toBe("FORBIDDEN_REQUIRE_IN_FUNCTION_BODY");
    expect(String(requireRejected.message)).toContain('v4 (from "uuid")');

    const inputWrapperRejected = parseToolResult(
      await updateTransformerFunctionTool.invoke(
        {
          nodeId: uuidNodeId,
          functionBody:
            "function generateUuid(input) {\n  if (input && input.inputId) return { id: input.inputId };\n  return { id: v4() };\n}",
        },
        RUN_CONFIG,
      ),
    );
    expect(inputWrapperRejected.ok).toBe(false);
    expect(inputWrapperRejected.error).toBe("INVALID_INPUT_PARAMETER_OR_WRAPPER");
    expect(String(inputWrapperRejected.message)).toContain("inputId");

    const inputDestructureRejected = parseToolResult(
      await updateTransformerFunctionTool.invoke(
        {
          nodeId: uuidNodeId,
          functionBody:
            "const { inputId } = input;\nif (inputId) {\n  return { id: inputId };\n}\nreturn { id: v4() };",
        },
        RUN_CONFIG,
      ),
    );
    expect(inputDestructureRejected.ok).toBe(false);
    expect(inputDestructureRejected.error).toBe("INVALID_INPUT_PARAMETER_OR_WRAPPER");
    expect(String(inputDestructureRejected.message)).toContain("inputId");
  });

  it("auto-extracts ES imports from functionBody into packageImports in update_transformer_function", async () => {
    const created = parseToolResult(
      await upsertTransformerTool.invoke(
        {
          functionName: "generateUuid",
          scope: "global",
          customDependencies: [{ name: "uuid", version: "^11.1.0", isDev: false }],
          inputSchema: [{ name: "id", type: "string", required: false }],
          returnSchema: [{ name: "id", type: "string", required: true }],
          logicMode: "code",
          code: 'return { id: id || "" };',
        },
        RUN_CONFIG,
      ),
    );
    expect(created.ok).toBe(true);
    const nodeId = String(created.nodeId);

    const updated = parseToolResult(
      await updateTransformerFunctionTool.invoke(
        {
          nodeId,
          functionBody: [
            'import { v5 } from "uuid";',
            "export function generateUuid({ id }: GenerateUuidInput): GenerateUuidOutput {",
            '  return { id: id || v5("test", "6ba7b810-9dad-11d1-80b4-00c04fd430c8") };',
            "}",
          ].join("\n"),
        },
        RUN_CONFIG,
      ),
    );
    expect(updated.ok).toBe(true);
    expect(String(updated.compiledCode)).toContain('import { v5 } from "uuid";');

    const saved = (mockStore.nodes.get(nodeId)?.data ?? {}) as {
      packageImports?: Array<{ packageName: string; namedImports?: string[] }>;
      code?: string;
    };
    expect(saved.packageImports).toHaveLength(1);
    expect(saved.packageImports?.[0]?.packageName).toBe("uuid");
    expect(saved.packageImports?.[0]?.namedImports).toEqual(["v5"]);
    expect(saved.code).not.toContain("import ");

    // patch_node_data must reject raw packageImports / code patches on transformer nodes
    const badPatch = parseToolResult(
      await patchNodeDataTool.invoke(
        {
          nodeId,
          dataPatch: { packageImports: ["v4"] },
        },
        RUN_CONFIG,
      ),
    );
    expect(badPatch.ok).toBe(false);
    expect(badPatch.error).toBe("use_configure_transformer_packages");
  });

  it("exposes TransformerConfig installed customDependencies across configure_transformer_packages(list) and update_transformer_function", async () => {
    const created = parseToolResult(
      await upsertTransformerTool.invoke(
        {
          functionName: "formatDateSlug",
          scope: "global",
          customDependencies: [
            { name: "date-fns", version: "^3.6.0", isDev: false, source: "manual" },
            { name: "slugify", version: "^1.6.6", isDev: false, source: "manual" },
          ],
          inputSchema: [{ name: "title", type: "string", required: true }],
          returnSchema: [{ name: "slug", type: "string", required: true }],
          logicMode: "code",
          code: "return { slug: title.toLowerCase() };",
        },
        RUN_CONFIG,
      ),
    );
    expect(created.ok).toBe(true);
    const nodeId = String(created.nodeId);

    const listed = parseToolResult(
      await configureTransformerPackagesTool.invoke(
        {
          nodeId,
          action: "list",
        },
        RUN_CONFIG,
      ),
    );
    expect(listed.ok).toBe(true);
    expect(listed.action).toBe("list");
    expect(listed.installedPackages).toEqual(["date-fns@^3.6.0", "slugify@^1.6.6"]);
    expect(listed.unimportedInstalledPackages).toEqual(["date-fns", "slugify"]);

    const requireRejected = parseToolResult(
      await updateTransformerFunctionTool.invoke(
        {
          nodeId,
          functionBody: "const slugify = require('slugify');\nreturn { slug: slugify(title) };",
        },
        RUN_CONFIG,
      ),
    );
    expect(requireRejected.ok).toBe(false);
    expect(requireRejected.error).toBe("FORBIDDEN_REQUIRE_IN_FUNCTION_BODY");
    expect(String(requireRejected.message)).toContain("date-fns@^3.6.0");
    expect(String(requireRejected.message)).toContain("slugify@^1.6.6");

    const updated = parseToolResult(
      await updateTransformerFunctionTool.invoke(
        {
          nodeId,
          functionBody: 'import slugify from "slugify";\nreturn { slug: slugify(title) };',
        },
        RUN_CONFIG,
      ),
    );
    expect(updated.ok).toBe(true);
    expect(updated.installedPackages).toEqual(["date-fns@^3.6.0", "slugify@^1.6.6"]);
    expect(updated.unimportedInstalledPackages).toEqual(["date-fns"]);
  });

  it("enforces shared LangGraph topology, DB engine, WebApp route/layout uniqueness, transformer uniqueness, and WebPage rename cascades", async () => {
    // 1. LangGraph topology validation on upsert_langgraph_studio_graph
    const lgCreate = parseToolResult(
      await upsertLangGraphAgentTool.invoke(
        { label: "Support Agent", checkpointer: "memory" },
        RUN_CONFIG,
      ),
    );
    expect(lgCreate.ok).toBe(true);
    const lgId = String(lgCreate.nodeId);

    const badLgTopology = parseToolResult(
      await upsertLangGraphStudioGraphTool.invoke(
        {
          nodeId: lgId,
          graphSteps: [{ id: "step-a", name: "Analyze", type: "llm_call" }],
          graphEdges: [
            {
              source: "START",
              targets: [{ id: "step-a", kind: "step" }],
              isDefault: true,
              condition: { field: "intent", operator: "eq", value: "help" },
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(badLgTopology.ok).toBe(false);
    expect(badLgTopology.error).toBe("invalid_langgraph_schema");
    expect(String(badLgTopology.message)).toContain("isDefault");

    // 2. DB engine compatibility check via connect_graph_nodes
    mockStore.nodes.set("redis-inst-1", {
      nodeId: "redis-inst-1",
      type: "redis_instance",
      position: { x: 0, y: 0 },
      data: { label: "Redis", dbEngine: "redis" },
    });
    mockStore.nodes.set("sql-ent-1", {
      nodeId: "sql-ent-1",
      type: "entity",
      position: { x: 250, y: 0 },
      data: { label: "users", tableName: "users", dbType: "relational", columns: [] },
    });
    const dbMismatch = parseToolResult(
      await connectGraphNodesTool.invoke(
        {
          sourceNodeId: "redis-inst-1",
          targetNodeId: "sql-ent-1",
          sourceHandle: "database-source",
          targetHandle: "database-entity-target",
        },
        RUN_CONFIG,
      ),
    );
    expect(dbMismatch.ok).toBe(false);
    expect(String(dbMismatch.message)).toContain("Redis");

    // 3. WebApp layout & route uniqueness enforced even when connecting pre-existing WebPages
    const appRes = parseToolResult(
      await upsertWebAppTool.invoke({ label: "Shop App" }, RUN_CONFIG),
    );
    const appId = String(appRes.nodeId);
    const authRes = parseToolResult(
      await upsertAuthNodeTool.invoke(
        {
          label: "Auth",
          webAppNodeId: appId,
          redirects: { signInPageUrl: "/login" },
        },
        RUN_CONFIG,
      ),
    );
    expect(authRes.ok).toBe(true);
    const authId = String(authRes.nodeId);

    const loginPage = parseToolResult(
      await upsertWebPageTool.invoke(
        { webAppNodeId: appId, label: "/login", route: "/login", zoneId: "public", accessType: "public" },
        RUN_CONFIG,
      ),
    );
    expect(loginPage.ok).toBe(true);
    const loginPageId = String(loginPage.nodeId);

    // Pre-existing unattached duplicate /login page rejected by connect_web_page_to_zone
    mockStore.nodes.set("page-dup-login", {
      nodeId: "page-dup-login",
      type: "webPage",
      position: { x: 400, y: 200 },
      data: { label: "/login", route: "/login", zoneId: "public" },
    });
    const dupZoneConnect = parseToolResult(
      await connectWebPageToZoneTool.invoke(
        { webAppNodeId: appId, webPageNodeId: "page-dup-login", zone: "public-in" },
        RUN_CONFIG,
      ),
    );
    expect(dupZoneConnect.ok).toBe(false);
    expect(String(dupZoneConnect.message)).toContain("unique");

    // 4. WebPage rename cascades to Auth redirects via patch_node_data
    const renamePatch = parseToolResult(
      await patchNodeDataTool.invoke(
        { nodeId: loginPageId, dataPatch: { route: "/auth/login", label: "/auth/login" } },
        RUN_CONFIG,
      ),
    );
    expect(renamePatch.ok).toBe(true);
    const updatedAuth = mockStore.nodes.get(authId)?.data as
      | { redirects?: Record<string, unknown> }
      | undefined;
    expect(updatedAuth?.redirects?.signInPageUrl).toBe("/auth/login");
    expect(updatedAuth?.redirects?.signInPageNodeId).toBe(loginPageId);

    // 5. Transformer camelCase & uniqueness guard across upsert_transformer and patch_node_data
    const tx1 = parseToolResult(
      await upsertTransformerTool.invoke(
        {
          functionName: "Compute Discount",
          scope: "global",
          logicMode: "code",
          code: "return { total: 0 };",
        },
        RUN_CONFIG,
      ),
    );
    expect(tx1.ok).toBe(true);
    expect(tx1.functionName).toBe("computeDiscount");

    const txDup = parseToolResult(
      await upsertTransformerTool.invoke(
        {
          functionName: "compute_discount",
          scope: "global",
          logicMode: "code",
          code: "return { total: 1 };",
        },
        RUN_CONFIG,
      ),
    );
    expect(txDup.ok).toBe(false);
    expect(txDup.error).toBe("duplicate_transformer_name");

    const tx2 = parseToolResult(
      await upsertTransformerTool.invoke(
        {
          functionName: "applyTax",
          scope: "global",
          logicMode: "code",
          code: "return { tax: 0 };",
        },
        RUN_CONFIG,
      ),
    );
    expect(tx2.ok).toBe(true);
    const patchTxDup = parseToolResult(
      await patchNodeDataTool.invoke(
        { nodeId: String(tx2.nodeId), dataPatch: { functionName: "computeDiscount" } },
        RUN_CONFIG,
      ),
    );
    expect(patchTxDup.ok).toBe(false);
    expect(patchTxDup.error).toBe("duplicate_transformer_name");
  });

  it("supports creating and updating custom dbOperations via upsert_database_and_entity and upsert_entity_db_operation", async () => {
    const schemaNames = selectToolsForPlanStatus("approved").map((t) => t.name);
    expect(schemaNames).toContain("upsert_entity_db_operation");
    expect(allTools.map((t) => t.name)).toContain("upsert_entity_db_operation");

    expect(
      formatToolCallLog("upsert_entity_db_operation", {
        tableName: "orders",
        operation: { name: "getOrderRevenueSummary" },
      }),
    ).toBe("DB Operation: orders.getOrderRevenueSummary");

    // 1. Create entity with an inline custom dbOperation
    const dbRes = parseToolResult(
      await upsertDatabaseAndEntityTool.invoke(
        {
          dbEngine: "postgres",
          entities: [
            {
              label: "orders",
              tableName: "orders",
              columns: [
                { name: "id", type: "uuid", isPrimaryKey: true },
                { name: "user_id", type: "uuid", isNotNull: true },
                { name: "total_cents", type: "integer", isNotNull: true },
                { name: "status", type: "text", isNotNull: true },
              ],
              dbOperations: [
                {
                  name: "hasActiveOrdersForUser",
                  kind: "custom",
                  description: "Check if user has at least one active order",
                  params: [{ name: "userId", type: "string", required: true }],
                  returnType: "boolean",
                  code: `export async function hasActiveOrdersForUser(userId: string): Promise<boolean> { const res = await query('SELECT 1 FROM "orders" WHERE "user_id" = $1 AND "status" = $2 LIMIT 1', [userId, "active"]); return (res.rowCount ?? 0) > 0; }`,
                },
              ],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(dbRes.ok).toBe(true);
    const orderEntityId = (dbRes.entities as Array<{ id: string }>)[0]!.id;
    const savedEntity = mockStore.nodes.get(orderEntityId)!;
    const initialOps = ((savedEntity.data as Record<string, unknown>)?.dbOperations as Array<Record<string, unknown>>) || [];
    expect(initialOps).toHaveLength(1);
    expect(initialOps[0]!.name).toBe("hasActiveOrdersForUser");
    expect(initialOps[0]!.signature).toBe("hasActiveOrdersForUser(userId: string): Promise<boolean>");

    // 2. Add a complex aggregation operation via upsert_entity_db_operation (by tableName)
    const addOpRes = parseToolResult(
      await upsertEntityDbOperationTool.invoke(
        {
          tableName: "orders",
          operation: {
            name: "getOrderRevenueSummary",
            kind: "custom",
            description: "Aggregate total revenue and order count for a user",
            params: [
              { name: "userId", type: "string", required: true },
              { name: "minTotalCents", type: "number", required: false },
            ],
            returnType: "{ totalCents: number; orderCount: number }",
            prompt: "Sum total_cents and count rows for user_id filtered by optional minTotalCents",
            pagination: { enabled: true, defaultLimit: 20, maxLimit: 100, mode: "offset" },
            generateCode: false,
          },
        },
        RUN_CONFIG,
      ),
    );
    expect(addOpRes.ok).toBe(true);
    expect(addOpRes.entityNodeId).toBe(orderEntityId);
    expect(addOpRes.totalCustomOperations).toBe(2);

    // 3. Update existing operation in-place without duplicating
    const updateOpRes = parseToolResult(
      await upsertEntityDbOperationTool.invoke(
        {
          entityNodeId: orderEntityId,
          operation: {
            name: "getOrderRevenueSummary",
            kind: "custom",
            params: [{ name: "userId", type: "string", required: true }],
            returnType: "{ totalCents: number; orderCount: number }",
            code: `export async function getOrderRevenueSummary(userId: string): Promise<{ totalCents: number; orderCount: number }> { const res = await query('SELECT COALESCE(SUM("total_cents"), 0) AS "totalCents", COUNT(*)::int AS "orderCount" FROM "orders" WHERE "user_id" = $1', [userId]); return res.rows[0]; }`,
          },
        },
        RUN_CONFIG,
      ),
    );
    expect(updateOpRes.ok).toBe(true);
    expect(updateOpRes.totalCustomOperations).toBe(2);

    const updatedEntity = mockStore.nodes.get(orderEntityId)!;
    const opsAfterUpdate = ((updatedEntity.data as Record<string, unknown>)?.dbOperations as Array<Record<string, unknown>>) || [];
    const revenueOp = opsAfterUpdate.find((o) => o.name === "getOrderRevenueSummary");
    expect(revenueOp).toBeDefined();
    expect(revenueOp?.logicMode).toBe("code");
    expect(String(revenueOp?.code)).toContain("SUM");

    // 4. Consume the custom operation in a Service endpoint db_operation step
    const svcRes = parseToolResult(
      await upsertServiceTool.invoke(
        { label: "Orders Service", port: 3005 },
        RUN_CONFIG,
      ),
    );
    const epRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: String(svcRes.nodeId),
          method: "GET",
          route: "/api/users/:userId/revenue",
          pipelineSteps: [
            {
              name: "fetchRevenue",
              type: "db_operation",
              tableNodeId: orderEntityId,
              operationId: "getOrderRevenueSummary",
              outputVariable: "summary",
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(epRes.ok).toBe(true);
    const ep = mockStore.endpoints.get(`${svcRes.nodeId}::${epRes.endpointId}`)!;
    const dbStep = (ep.pipelineSteps as Array<Record<string, unknown>>)[0]!;
    expect((dbStep.functionRef as { name?: string })?.name).toBe("getOrderRevenueSummary");
    expect(dbStep.inputBindings).toEqual([
      { argName: "userId", source: { kind: "req_params", field: "userId" } },
    ]);
  });

  it("auto-provisions StateStoreNode and subscription edges when adding stateObjects to a WebPage/layout section", async () => {
    const bundleRes = parseToolResult(
      await designWebAppAndPagesTool.invoke(
        {
          appName: "Workspace App",
          zones: [{ id: "public", name: "Public", accessType: "public", hasLayout: true }],
          pages: [{ route: "/", label: "/", accessType: "public" }],
        },
        RUN_CONFIG,
      ),
    );
    expect(bundleRes.ok).toBe(true);
    const layoutNode = Array.from(mockStore.nodes.values()).find(
      (n) => n.type === "webPage" && (n.data as { isLayout?: boolean })?.isLayout === true,
    )!;
    expect(layoutNode).toBeDefined();

    // 1. Add stateObjects to layout section WITHOUT calling upsert_state_store first
    const sec1Res = parseToolResult(
      await upsertWebPageSectionTool.invoke(
        {
          webPageNodeId: String(layoutNode.nodeId),
          name: "Page Content ({children})",
          stateObjects: [
            { name: "sidebarCollapsed", type: "boolean", defaultValue: false },
            { name: "sidebarMobileOpen", type: "boolean", defaultValue: false },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(sec1Res.ok).toBe(true);

    const storeNodesAfterFirst = Array.from(mockStore.nodes.values()).filter(
      (n) => n.type === "state_store",
    );
    expect(storeNodesAfterFirst).toHaveLength(1);
    const storeNode = storeNodesAfterFirst[0]!;
    const storeFields = ((storeNode.data as { fields?: Array<{ id: string; name: string }> })?.fields || []);
    expect(storeFields.map((f) => f.name)).toEqual(["sidebarCollapsed", "sidebarMobileOpen"]);

    const sec1States = sec1Res.stateObjects as Array<{
      id: string;
      name: string;
      storeId?: string;
      fieldId?: string;
    }>;
    expect(sec1States).toHaveLength(2);
    expect(sec1States[0]?.storeId).toBe(storeNode.nodeId);
    expect(sec1States[1]?.storeId).toBe(storeNode.nodeId);

    // Subscription edges store-field-out -> section-state-in must exist
    const edgesAfterFirst = Array.from(mockStore.edges.values());
    for (const st of sec1States) {
      expect(
        edgesAfterFirst.some(
          (e) =>
            e.source === storeNode.nodeId &&
            e.target === layoutNode.nodeId &&
            e.sourceHandle === getStateStoreFieldOutHandle(st.fieldId!) &&
            e.targetHandle === `section-state-in-${sec1Res.sectionId}-${st.id}`,
        ),
      ).toBe(true);
    }

    // 2. Adding another stateObject reuses the same StateStoreNode instead of duplicating
    const sec2Res = parseToolResult(
      await upsertWebPageSectionTool.invoke(
        {
          webPageNodeId: String(layoutNode.nodeId),
          sectionId: String(sec1Res.sectionId),
          name: "Page Content ({children})",
          stateObjects: [
            { name: "activeTheme", type: "string", defaultValue: "dark" },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(sec2Res.ok).toBe(true);
    const storeNodesAfterSecond = Array.from(mockStore.nodes.values()).filter(
      (n) => n.type === "state_store",
    );
    expect(storeNodesAfterSecond).toHaveLength(1);
    const updatedFields = ((storeNodesAfterSecond[0]!.data as { fields?: Array<{ name: string }> })?.fields || []);
    expect(updatedFields).toHaveLength(3);
    expect(updatedFields.map((f) => f.name)).toEqual(
      expect.arrayContaining(["sidebarCollapsed", "sidebarMobileOpen", "activeTheme"]),
    );

    // 3. auditCanvasInvariants passes for the wired layout, and flags an unbound stateObject
    const cleanWarnings = auditCanvasInvariants({
      rawNodes: Array.from(mockStore.nodes.values()),
      rawEdges: Array.from(mockStore.edges.values()),
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    });
    expect(
      cleanWarnings.filter((w) => w.includes("StateStoreNode") || w.includes("subscription edge")),
    ).toEqual([]);

    const orphanAudit = auditCanvasInvariants({
      rawNodes: [
        {
          nodeId: "page_orphan",
          type: "webPage",
          position: { x: 0, y: 0 },
          data: {
            route: "/orphan",
            label: "/orphan",
            sections: [
              {
                id: "sec_1",
                name: "Main",
                actions: [],
                stateObjects: [{ id: "st_1", name: "sidebarCollapsed", type: "boolean" }],
              },
            ],
          },
        },
      ],
      rawEdges: [],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    });
    expect(orphanAudit.some((w) => w.includes("missing a backing `StateStoreNode`"))).toBe(true);
  });

  it("normalizes button extraProps, skips valueStateName on button, and syncs disabledStateName/loadingStateName", async () => {
    const appRes = parseToolResult(
      await designWebAppAndPagesTool.invoke(
        {
          appName: "Props App",
          securityPosture: "public",
          pages: [{ route: "/props-demo", label: "props-demo", accessType: "public" }],
        },
        RUN_CONFIG,
      ),
    );
    const pageId = ((appRes.pages as Array<{ nodeId: string }>)[0]!).nodeId;

    const secRes = parseToolResult(
      await upsertWebPageSectionTool.invoke(
        {
          webPageNodeId: pageId,
          name: "Actions",
          stateObjects: [{ name: "isSaving", type: "boolean", defaultValue: false }],
          actions: [{ name: "saveItem", event: "click", actionSteps: [] }],
          componentBindings: [
            {
              component: "button",
              name: "SaveBtn",
              label: "SaveBtn",
              stateName: "isSaving",
              actionName: "saveItem",
              propMappings: {
                labelBinding: "Save Now",
                buttonSize: "lg",
                extraProps: {
                  "data-testid": "save-btn",
                  className: "w-full",
                  disabled: {
                    mode: "store_var",
                    value: "isSaving",
                    storeName: "PropsStore",
                    valueType: "boolean",
                  },
                  loading: {
                    mode: "store_var",
                    value: "isSaving",
                    storeName: "PropsStore",
                    valueType: "boolean",
                  },
                },
              },
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(secRes.ok).toBe(true);

    const savedPage = mockStore.nodes.get(pageId) as {
      data?: { sections?: Array<{ name?: string; componentBindings?: Array<Record<string, unknown>> }> };
    };
    const sec = savedPage.data?.sections?.find((s) => s.name === "Actions");
    const btn = sec?.componentBindings?.[0];
    expect(btn).toBeDefined();
    expect(btn?.valueStateName).toBeUndefined();
    expect(btn?.disabledStateName).toBe("isSaving");
    expect(btn?.disabledStoreName).toBe("PropsStore");
    expect(btn?.loadingStateName).toBe("isSaving");
    expect(btn?.loadingStoreName).toBe("PropsStore");
    const pm = btn?.propMappings as { extraProps?: Record<string, Record<string, unknown>> } | undefined;
    expect(pm?.extraProps?.["data-testid"]).toEqual({
      mode: "inline",
      value: "save-btn",
      valueType: "string",
    });
    expect(() =>
      z.array(sectionComponentBindingSchema.strict()).parse(sec?.componentBindings),
    ).not.toThrow();

    // Updating the action via add_web_page_action preserves existing propMappings & guard bindings
    const updRes = parseToolResult(
      await addWebPageActionTool.invoke(
        {
          webPageNodeId: pageId,
          sectionId: String(secRes.sectionId),
          actionName: "saveItem",
          buttonLabel: "Save Now",
        },
        RUN_CONFIG,
      ),
    );
    expect(updRes.ok).toBe(true);
    const updatedPage = mockStore.nodes.get(pageId) as {
      data?: { sections?: Array<{ name?: string; componentBindings?: Array<Record<string, unknown>> }> };
    };
    const updatedBtn = updatedPage.data?.sections
      ?.find((s) => s.name === "Actions")
      ?.componentBindings?.[0];
    expect(updatedBtn?.disabledStateName).toBe("isSaving");
    expect(updatedBtn?.loadingStateName).toBe("isSaving");
    expect(
      (updatedBtn?.propMappings as { extraProps?: Record<string, unknown> } | undefined)?.extraProps?.[
        "data-testid"
      ],
    ).toBeDefined();
  });

  it("auto-provisions BetterAuth AuthNode in design_web_app_and_pages and audits missing AuthNode for protected endpoints/pages/webApps", async () => {
    const bundleRes = parseToolResult(
      await designWebAppAndPagesTool.invoke(
        {
          appName: "SaaS Portal",
          securityPosture: "hybrid",
          pages: [
            { route: "/", label: "Landing", accessType: "public" },
            { route: "/dashboard", label: "Dashboard", accessType: "private" },
            {
              route: "/admin",
              label: "Admin",
              accessType: "role-gated",
              allowedRoles: ["admin", "moderator"],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(bundleRes.ok).toBe(true);
    expect(typeof bundleRes.authNodeId).toBe("string");

    const authNodes = Array.from(mockStore.nodes.values()).filter((n) => n.type === "auth");
    expect(authNodes).toHaveLength(1);
    const authData = authNodes[0]!.data as {
      framework?: string;
      rbac?: { roles?: string[] };
    };
    expect(authData.framework).toBe("better_auth");
    expect(authData.rbac?.roles).toEqual(
      expect.arrayContaining(["user", "admin", "moderator"]),
    );

    const authEdge = Array.from(mockStore.edges.values()).find(
      (e) =>
        e.source === bundleRes.authNodeId &&
        e.target === bundleRes.webAppNodeId &&
        e.sourceHandle === AUTH_OUT_HANDLE &&
        e.targetHandle === WEB_APP_AUTH_IN_HANDLE,
    );
    expect(authEdge).toBeDefined();

    // auditCanvasInvariants flags missing AuthNode across webApp.authMode, protected webPages, and protected service endpoints
    const missingAuthAudit = auditCanvasInvariants({
      rawNodes: [
        {
          nodeId: "app_no_auth",
          type: "webApp",
          position: { x: 0, y: 0 },
          data: {
            label: "Portal",
            authMode: "better_auth",
            zones: [{ id: "public", name: "Public", handleId: "public-in", accessType: "public" }],
          },
        },
        {
          nodeId: "page_priv",
          type: "webPage",
          position: { x: 250, y: 0 },
          data: {
            label: "/settings",
            route: "/settings",
            accessType: "private",
            requireAuth: true,
          },
        },
        {
          nodeId: "svc_auth",
          type: "service",
          position: { x: 250, y: 200 },
          data: { label: "API" },
        },
      ],
      rawEdges: [
        {
          edgeId: "e_app_page",
          source: "app_no_auth",
          target: "page_priv",
          type: "connection",
          sourceHandle: "public-in",
          targetHandle: "page-in",
        },
      ],
      endpoints: [
        {
          id: "ep_1",
          nodeId: "svc_auth",
          type: "GET",
          name: "/me",
          requireAuth: true,
          pipelineSteps: [{ id: "s1", name: "Verify Auth", type: "auth_verify" }],
        },
      ],
      events: [],
      identityProviders: [],
      testCases: [],
    });
    expect(
      missingAuthAudit.some((w) => w.includes('WebApp "app_no_auth" requires authentication')),
    ).toBe(true);
    expect(
      missingAuthAudit.some(
        (w) => w.includes('Protected WebPage "page_priv"') && w.includes("requires authentication"),
      ),
    ).toBe(true);
    expect(
      missingAuthAudit.some((w) =>
        w.includes('Service "svc_auth" endpoint GET /me (`ep_1`) requires authentication'),
      ),
    ).toBe(true);
  });

  it("configures, preserves, and formats all AuthConfig sections (session, secondaryStorage, jwtConfig, hooks, password policy, accountLinking, rbac, org)", async () => {
    const firstRes = parseToolResult(
      await configureAuthTool.invoke(
        {
          label: "Enterprise Auth",
          oauthProviders: ["google"],
          emailPassword: {
            enabled: true,
            requireVerification: true,
            minLength: 12,
            requireUppercase: true,
            requireNumbers: true,
            requireSpecialChars: true,
            rateLimit: { maxAttempts: 5, windowSeconds: 60, lockoutDurationSeconds: 900 },
          },
          accountLinking: {
            enabled: true,
            policy: "prompt",
            trustedProviders: ["google"],
            allowDifferentEmails: false,
          },
          session: {
            expiresInSeconds: 86400,
            updateAgeSeconds: 3600,
            cookieCache: { enabled: true, maxAgeSeconds: 300, strategy: "jwt", refreshCache: true },
            storeSessionInDatabase: true,
            claims: [{ key: "orgRole", source: "orgRole", destination: "jwt" }],
          },
          secondaryStorage: { enabled: true, keyPrefix: "auth:", useForRateLimit: true },
          jwtConfig: { algorithm: "EdDSA", expirationTime: "15m", issuer: "https://auth.app" },
          serviceAuthStrategy: "jwks",
          revocationCheck: { enabled: true },
          rbac: { roles: ["user", "admin", "auditor"], defaultRole: "user", adminRoles: ["admin"] },
          organization: {
            enabled: true,
            roles: ["owner", "admin", "member"],
            teams: true,
            multiOrg: true,
            invitations: true,
            invitationsConfig: {
              deliveryMethod: "email",
              inviteExpiresInDays: 7,
              defaultRole: "member",
              allowMemberInvites: false,
            },
          },
          hooks: [
            {
              hookType: "endpoint",
              event: "/sign-up",
              phase: "after",
              enabled: true,
              mode: "naturalLanguage",
              prompt: "Create default workspace",
            },
          ],
          trustedOrigins: ["http://localhost:3000", "https://app.example.com"],
          autoProvisionAuthTables: false,
        },
        RUN_CONFIG,
      ),
    );
    expect(firstRes.ok).toBe(true);
    const authId = String(firstRes.nodeId);

    // Partial update preserves previously configured session/jwtConfig/hooks/rbac/org
    const secondRes = parseToolResult(
      await upsertAuthNodeTool.invoke(
        {
          nodeId: authId,
          trustedOrigins: ["https://app.example.com", "https://admin.example.com"],
          autoProvisionAuthTables: false,
        },
        RUN_CONFIG,
      ),
    );
    expect(secondRes.ok).toBe(true);

    const saved = mockStore.nodes.get(authId)!;
    const savedData = saved.data as Record<string, unknown>;
    expect((savedData.jwtConfig as { algorithm?: string })?.algorithm).toBe("EdDSA");
    expect((savedData.secondaryStorage as { keyPrefix?: string })?.keyPrefix).toBe("auth:");
    expect((savedData.session as { cookieCache?: { strategy?: string } })?.cookieCache?.strategy).toBe("jwt");
    expect((savedData.hooks as Array<{ event?: string }>)?.[0]?.event).toBe("/sign-up");
    expect((savedData.rbac as { roles?: string[] })?.roles).toEqual(["user", "admin", "auditor"]);
    expect(savedData.trustedOrigins).toEqual(["https://app.example.com", "https://admin.example.com"]);

    const formatted = formatCanvasState({
      nodes: [saved],
      edges: [],
      endpoints: [],
      events: [],
    });
    expect(formatted).toContain("serviceAuthStrategy=jwks");
    expect(formatted).toContain("minLength:12");
    expect(formatted).toContain("accountLinking=");
    expect(formatted).toContain("secondaryStorage=");
    expect(formatted).toContain("jwtConfig=");
    expect(formatted).toContain("hooks=[endpoint:after:/sign-up(enabled=true)]");
    expect(formatted).toContain("https://admin.example.com");

    const sliced = sliceAuthAndWebAppContext([
      { id: authId, type: "auth", data: savedData },
    ]);
    expect(sliced).toContain("serviceAuthStrategy=jwks");
    expect(sliced).toContain("claims=[orgRole:orgRole]");
    expect(sliced).toContain("hooksCount=1");
    expect(sliced).toContain("https://admin.example.com");
  });

  it("persists websocketNodeId, websocketResourceId, and ws-out edge on service endpoints with websocket_emit steps", async () => {
    const svcRes = parseToolResult(
      await upsertServiceTool.invoke(
        { label: "Realtime Service", techStack: "express" },
        RUN_CONFIG,
      ),
    );
    expect(svcRes.ok).toBe(true);
    const serviceId = String(svcRes.nodeId);

    const wsRes = parseToolResult(
      await upsertWebSocketTool.invoke(
        {
          label: "Chat Hub",
          attachMode: "attach",
          hostServiceNodeId: serviceId,
          emitters: [
            {
              name: "chat.message",
              payloadFields: [{ name: "content", type: "string", required: true }],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(wsRes.ok).toBe(true);
    const wsNodeId = String(wsRes.websocketNodeId);
    const emitterId = String((wsRes.emitters as Array<{ id: string }>)[0]!.id);

    const epRes = parseToolResult(
      await upsertServiceEndpointTool.invoke(
        {
          serviceNodeId: serviceId,
          method: "POST",
          route: "/messages",
          requestBodyFields: [{ name: "content", type: "string", required: true }],
          pipelineSteps: [
            {
              name: "Emit Chat Message",
              type: "websocket_emit",
              websocketNodeId: wsNodeId,
              websocketResourceId: emitterId,
            },
            {
              name: "Return 201",
              type: "return_response",
              statusCode: 201,
              inputBindings: [{ argName: "body", source: { kind: "inline", value: "{ ok: true }" } }],
            },
          ],
        },
        RUN_CONFIG,
      ),
    );
    expect(epRes.ok).toBe(true);
    const endpointId = String(epRes.endpointId);

    const savedEp = mockStore.endpoints.get(`${serviceId}::${endpointId}`) as {
      pipelineSteps?: Array<Record<string, unknown>>;
    };
    const wsStep = savedEp.pipelineSteps?.[0];
    expect(wsStep).toMatchObject({
      type: "websocket_emit",
      websocketNodeId: wsNodeId,
      websocketResourceId: emitterId,
      functionRef: {
        name: "emitChatMessage",
        importPath: "../lib/wsEmitters",
      },
    });

    const edges = Array.from(mockStore.edges.values());
    expect(edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: serviceId,
          target: wsNodeId,
          sourceHandle: `ws-out-${String(wsStep?.id)}`,
          targetHandle: `ws-emit-in-${emitterId}`,
        }),
      ]),
    );
  });
});
