import { describe, it, expect, beforeEach, vi } from "vitest";
import { isValidConnection } from "@workspace/canvas/validators";
import type { BackendNode, BackendEdge } from "@workspace/canvas/types";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { createDefaultStepDraft } from "../pipelineStepFactory";
import {
  handleStepDeleteCanvasEffects,
  cleanupWebSocketListenerCanvasEffects,
} from "../pipelineStepCanvasCleanup";
import {
  getConnectedDbRefsForEndpoint,
  getConnectedLangGraphForEndpoint,
  getConnectedRedisForEndpoint,
  getConnectedTransformersForEndpoint,
} from "@/lib/utils/pipelineValidation";
import type { PipelineStepDraft } from "../types";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe("WebSocketNode listeners: PipelineStepEditor operations and hanging nodes", () => {
  const wsNodeId = "ws-node-1";
  const serverListenerId = "wsl-1";
  const clientListenerId = "wscl-1";
  const dbId = "db-1";
  const entityId = "entity-users";
  const redisInstanceId = "redis-inst-1";
  const redisSchemaId = "redis-schema-1";
  const storageId = "storage-1";
  const transformerId = "tr-global-1";
  const langGraphId = "lg-1";
  const emailId = "email-1";
  const paymentsId = "pay-1";
  const webPageId = "page-1";
  const otherWsId = "ws-node-2";

  beforeEach(() => {
    useBackendCanvasStore.setState({
      nodes: [
        {
          id: wsNodeId,
          type: "websocket",
          fractionalIndex: "a0",
          position: { x: 600, y: 200 },
          data: {
            label: "Realtime Hub",
            engine: "socket.io",
            listeners: [
              { id: serverListenerId, name: "chat.send", pipelineSteps: [] },
            ],
            clientListeners: [
              { id: clientListenerId, name: "chat.message", pipelineSteps: [] },
            ],
            emitters: [{ id: "wse-1", name: "chat.message", action: "emit" }],
            clientEmitters: [],
          },
        },
        {
          id: otherWsId,
          type: "websocket",
          fractionalIndex: "a1",
          position: { x: 1000, y: 200 },
          data: {
            label: "Notify Hub",
            engine: "socket.io",
            emitters: [{ id: "wse-2", name: "notify.user", action: "emit" }],
            listeners: [],
          },
        },
        {
          id: dbId,
          type: "database",
          fractionalIndex: "a2",
          position: { x: 100, y: 50 },
          data: { label: "Main DB", dbEngine: "postgres" },
        },
        {
          id: entityId,
          type: "entity",
          fractionalIndex: "a3",
          position: { x: 100, y: 150 },
          data: {
            label: "Messages",
            databaseId: dbId,
            columns: [{ name: "id", type: "UUID", isPrimaryKey: true }],
            dbOperations: [
              { id: "op-create-msg", name: "createMessages", kind: "create" },
            ],
          },
        },
        {
          id: redisInstanceId,
          type: "redis_instance",
          fractionalIndex: "a4",
          position: { x: 100, y: 250 },
          data: { label: "Cache", dbEngine: "redis" },
        },
        {
          id: redisSchemaId,
          type: "redis_schema",
          fractionalIndex: "a5",
          position: { x: 100, y: 320 },
          data: {
            label: "Presence",
            databaseId: redisInstanceId,
            dbType: "redis",
            dbOperations: [{ id: "op-set-pres", name: "setPresence", kind: "create" }],
          },
        },
        {
          id: "rc-existing",
          type: "redis-cache",
          fractionalIndex: "a6",
          position: { x: 200, y: 320 },
          data: {
            label: "Presence",
            schemaRef: redisSchemaId,
            databaseId: redisInstanceId,
          },
        },
        {
          id: storageId,
          type: "storage",
          fractionalIndex: "a7",
          position: { x: 100, y: 420 },
          data: {
            label: "Media Bucket",
            storageProvider: "s3",
            buckets: [{ id: "media", name: "media" }],
          },
        },
        {
          id: transformerId,
          type: "transformer",
          fractionalIndex: "a8",
          position: { x: 100, y: 520 },
          data: {
            label: "formatMessage",
            functionName: "formatMessage",
            scope: "global",
            inputSchema: [{ id: "i1", name: "text", type: "string", required: true }],
            returnSchema: [{ id: "r1", name: "formatted", type: "string", required: true }],
          },
        },
        {
          id: langGraphId,
          type: "langgraph",
          fractionalIndex: "a9",
          position: { x: 100, y: 620 },
          data: {
            label: "Support Agent",
            stateChannels: [{ key: "messages", type: "messages", reducer: "add_messages" }],
          },
        },
        {
          id: emailId,
          type: "email",
          fractionalIndex: "aA",
          position: { x: 100, y: 720 },
          data: {
            label: "Mailer",
            templates: [{ id: "tpl-1", name: "AlertEmail", subject: "Alert", variables: [] }],
          },
        },
        {
          id: paymentsId,
          type: "payments",
          fractionalIndex: "aB",
          position: { x: 100, y: 820 },
          data: {
            label: "Billing",
            plans: [{ id: "plan-pro", name: "Pro" }],
          },
        },
        {
          id: webPageId,
          type: "webPage",
          fractionalIndex: "aC",
          position: { x: 1000, y: 500 },
          data: { label: "/chat", realtimeConnections: [] },
        },
      ] as BackendNode[],
      edges: [],
      endpoints: [],
      events: [],
      pendingNodeUpserts: [],
      pendingNodeRemovals: [],
      pendingEdgeUpserts: [],
      pendingEdgeRemovals: [],
      pendingEndpointUpserts: [],
      pendingEndpointRemovals: [],
      pendingEventUpserts: [],
      pendingEventRemovals: [],
    });
  });

  function assertAllEdgesValid(nodes: BackendNode[], edges: BackendEdge[]) {
    for (const edge of edges) {
      const src = nodes.find((n) => n.id === edge.source);
      const tgt = nodes.find((n) => n.id === edge.target);
      expect(src).toBeDefined();
      expect(tgt).toBeDefined();
      const res = isValidConnection(
        src!.type,
        edge.sourceHandle,
        tgt!.type,
        edge.targetHandle,
        { sourceNodeId: edge.source, targetNodeId: edge.target },
      );
      expect(res.valid, `Edge ${edge.id} (${src!.type}:${edge.sourceHandle} -> ${tgt!.type}:${edge.targetHandle}) invalid: ${!res.valid ? res.message : ""}`).toBe(true);
    }
  }

  it("creates valid hanging nodes and canvas edges for every PipelineStepEditor operation on server and client WebSocket listeners", () => {
    const configs = [
      {
        listenerId: serverListenerId,
        targetHandle: `ws-listen-in-${serverListenerId}`,
        sourceHandle: `ws-listen-out-${serverListenerId}`,
        isClient: false,
      },
      {
        listenerId: clientListenerId,
        targetHandle: `ws-client-listen-in-${clientListenerId}`,
        sourceHandle: `ws-client-listen-out-${clientListenerId}`,
        isClient: true,
      },
    ];

    for (const cfg of configs) {
      const stateBefore = useBackendCanvasStore.getState();
      const listenerObj = {
        id: cfg.listenerId,
        name: "event",
      };

      const stepTypes = [
        "db_operation",
        "redis_operation",
        "storage_operation",
        "transform",
        "langgraph_invoke",
        "email_send",
        "payments_operation",
        "sse",
        "websocket_emit",
        "webrtc_emit",
        "webhook_push",
      ] as const;

      const createdSteps: PipelineStepDraft[] = [];
      for (let i = 0; i < stepTypes.length; i++) {
        const currentNodes = useBackendCanvasStore.getState().nodes;
        const step = createDefaultStepDraft({
          type: stepTypes[i]!,
          stepNumber: i + 1,
          allNodes: currentNodes,
          webSocketListener: listenerObj,
          canvasTargetNodeId: wsNodeId,
          canvasTargetHandle: cfg.targetHandle,
          canvasSourceHandle: cfg.sourceHandle,
          existingSteps: createdSteps,
        });
        createdSteps.push(step);
      }

      // Check redis_operation hanging node via ensureRedisCacheConnection (normally synced by useCanvasStepSync)
      const stateAfter = useBackendCanvasStore.getState();
      expect(stateAfter.edges.length).toBeGreaterThan(0);
      assertAllEdgesValid(stateAfter.nodes, stateAfter.edges);

      // Verify connected resource discovery detects hanging nodes wired to the WebSocket listener
      expect(
        getConnectedDbRefsForEndpoint(
          cfg.listenerId,
          wsNodeId,
          stateAfter.nodes,
          stateAfter.edges,
        ).length,
      ).toBeGreaterThan(0);
      expect(
        getConnectedLangGraphForEndpoint(
          cfg.listenerId,
          wsNodeId,
          stateAfter.nodes,
          stateAfter.edges,
        ).length,
      ).toBeGreaterThan(0);
      expect(
        getConnectedTransformersForEndpoint(
          cfg.listenerId,
          wsNodeId,
          stateAfter.nodes,
          stateAfter.edges,
        ).length,
      ).toBeGreaterThan(0);

      // Clean up all steps for this listener
      createdSteps.forEach((step, idx) => {
        handleStepDeleteCanvasEffects({
          stepToDelete: step,
          remainingSteps: createdSteps.slice(idx + 1),
          canvasTargetNodeId: wsNodeId,
          canvasTargetHandle: cfg.targetHandle,
          canvasSourceHandle: cfg.sourceHandle,
          targetId: cfg.listenerId,
          consumedEventId: cfg.listenerId,
          connectedTransformers: [],
          isNested: false,
        });
      });

      expect(stateBefore.nodes.length).toBeGreaterThan(0);
    }
  });

  it("wires manual canvas connections to WebSocket listener handles and cleans up listener steps when edge or hanging node is deleted", () => {
    const store = useBackendCanvasStore.getState();

    // 1. Add a db_ref node and connect it via onConnect to ws-listen-in-wsl-1
    store.addNode({
      id: "dbref-manual",
      type: "db_ref",
      position: { x: 260, y: 150 },
      data: { label: "Messages", tableRef: entityId, databaseId: dbId },
    });

    useBackendCanvasStore.getState().onConnect({
      source: "dbref-manual",
      target: wsNodeId,
      sourceHandle: "func-out-createMessages",
      targetHandle: `ws-listen-in-${serverListenerId}`,
    });

    let state = useBackendCanvasStore.getState();
    let wsNode = state.nodes.find((n) => n.id === wsNodeId)!;
    let listener = wsNode.data?.listeners?.find((l) => l.id === serverListenerId)!;
    expect(listener.pipelineSteps?.some((s) => s.type === "db_operation")).toBe(true);
    assertAllEdgesValid(state.nodes, state.edges);

    // 2. Connect redis-cache via onConnect to ws-listen-in-wsl-1
    state.onConnect({
      source: "rc-existing",
      target: wsNodeId,
      sourceHandle: "database-source",
      targetHandle: `ws-listen-in-${serverListenerId}`,
    });

    state = useBackendCanvasStore.getState();
    wsNode = state.nodes.find((n) => n.id === wsNodeId)!;
    listener = wsNode.data?.listeners?.find((l) => l.id === serverListenerId)!;
    expect(listener.pipelineSteps?.some((s) => s.type === "redis_operation")).toBe(true);
    expect(
      getConnectedRedisForEndpoint(serverListenerId, wsNodeId, state.nodes, state.edges).length,
    ).toBe(1);

    // 3. Deleting the redis edge removes the redis_operation step from the WebSocket listener
    const redisEdge = state.edges.find(
      (e) =>
        e.source === "rc-existing" &&
        e.target === wsNodeId &&
        e.targetHandle === `ws-listen-in-${serverListenerId}`,
    )!;
    state.deleteEdge(redisEdge.id);

    state = useBackendCanvasStore.getState();
    wsNode = state.nodes.find((n) => n.id === wsNodeId)!;
    listener = wsNode.data?.listeners?.find((l) => l.id === serverListenerId)!;
    expect(listener.pipelineSteps?.some((s) => s.type === "redis_operation")).toBe(false);
    expect(listener.pipelineSteps?.some((s) => s.type === "db_operation")).toBe(true);

    // 4. Deleting the db_ref node cleans up the db_operation step from the WebSocket listener
    state.deleteNode("dbref-manual");
    state = useBackendCanvasStore.getState();
    wsNode = state.nodes.find((n) => n.id === wsNodeId)!;
    listener = wsNode.data?.listeners?.find((l) => l.id === serverListenerId)!;
    expect(listener.pipelineSteps?.some((s) => s.type === "db_operation")).toBe(false);
  });

  it("cleans up hanging nodes and edges when a WebSocket listener is deleted", () => {
    const step = createDefaultStepDraft({
      type: "db_operation",
      stepNumber: 1,
      allNodes: useBackendCanvasStore.getState().nodes,
      webSocketListener: { id: serverListenerId, name: "chat.send" },
      canvasTargetNodeId: wsNodeId,
      canvasTargetHandle: `ws-listen-in-${serverListenerId}`,
      canvasSourceHandle: `ws-listen-out-${serverListenerId}`,
      existingSteps: [],
    });

    const dbRefId = step.dbRefNodeId!;
    expect(dbRefId).toBeDefined();
    expect(
      useBackendCanvasStore.getState().nodes.some((n) => n.id === dbRefId),
    ).toBe(true);

    // Simulate listener deletion
    const wsNode = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === wsNodeId)!;
    const listenerToDelete = {
      id: serverListenerId,
      name: "chat.send",
      pipelineSteps: [step],
    };
    useBackendCanvasStore.getState().updateNode(wsNodeId, {
      data: {
        ...wsNode.data,
        listeners: [],
      },
    });
    cleanupWebSocketListenerCanvasEffects({
      wsNodeId,
      listener: listenerToDelete,
      isClientListener: false,
    });

    const after = useBackendCanvasStore.getState();
    expect(after.nodes.some((n) => n.id === dbRefId)).toBe(false);
    expect(
      after.edges.some(
        (e) =>
          e.target === wsNodeId &&
          e.targetHandle === `ws-listen-in-${serverListenerId}`,
      ),
    ).toBe(false);
  });
});
