import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { resolveHandleLabel } from "../../graph/engine/formatters";
import { auditCanvasInvariants } from "../agent/nodes/audit";
import { createVerifyNode } from "../agent/nodes/verify";
import type { SupportedChatModel } from "../llmFactory";
import { DEFAULT_PLAN, DEFAULT_REQUIREMENTS, type GraphAnnotation } from "../state";
import { enrichEndpointPipelineSteps, enrichWebSocketListenerPipelineSteps } from "../tools/pipelineStepConfig";
import { normalizePipelineStepItem } from "../tools/pipeline-steps/inputNormalization";
import { sliceBackendContext, sliceFrontendContext } from "../tools/action-generators/canvasSlice";
import { upsertWebSocketTool } from "../tools/websocket";
import { formatNodeSchemaContextForSpecialist } from "../tools/nodeSchemaContext";
import {
  webSocketClientConfigSchema,
  webSocketNodeDataSchema,
  webSocketServerConfigSchema,
  type GraphNode,
} from "@workspace/canvas";
import type { NodeLike } from "@workspace/types";

describe("WebSocketNode system-design-engine integration", () => {
  it("resolves all 4 WebSocketNode section handles, ServiceNode listeners, and WebPageNode websocketListeners", () => {
    const wsNode: GraphNode = {
      nodeId: "ws-1",
      type: "websocket",
      label: "Realtime Hub",
      description: "",
      data: {
        label: "Realtime Hub",
        emitters: [{ id: "wse-1", name: "chat.message" }],
        listeners: [{ id: "wsl-1", name: "typing.start" }],
        clientEmitters: [{ id: "wsce-1", name: "room.join" }],
        clientListeners: [{ id: "wscl-1", name: "notification.new" }],
      },
    };
    const svcNode: GraphNode = {
      nodeId: "svc-1",
      type: "service",
      label: "API",
      description: "",
      data: {
        label: "API",
        webSocketListeners: [{ id: "wsl-svc-1", name: "presence.ping" }],
      },
    };
    const pageNode: GraphNode = {
      nodeId: "page-1",
      type: "webPage",
      label: "/chat",
      description: "",
      data: {
        label: "/chat",
        websocketEnabled: true,
        websocketListeners: [
          {
            id: "wpwl-1",
            websocketNodeId: "ws-1",
            websocketListenerId: "wscl-1",
            eventName: "notification.new",
          },
        ],
      },
    };

    expect(resolveHandleLabel(wsNode, "ws-node-in")).toBe("ws-node-in");
    expect(resolveHandleLabel(wsNode, "ws-emit-in-wse-1")).toBe("ws-emit: chat.message");
    expect(resolveHandleLabel(wsNode, "ws-emit-out-wse-1")).toBe("ws-emit: chat.message");
    expect(resolveHandleLabel(wsNode, "ws-listen-in-wsl-1")).toBe("ws-listen: typing.start");
    expect(resolveHandleLabel(wsNode, "ws-listen-out-wsl-1")).toBe("ws-listen: typing.start");
    expect(resolveHandleLabel(wsNode, "ws-client-emit-in-wsce-1")).toBe("ws-client-emit: room.join");
    expect(resolveHandleLabel(wsNode, "ws-client-emit-out-wsce-1")).toBe("ws-client-emit: room.join");
    expect(resolveHandleLabel(wsNode, "ws-client-listen-in-wscl-1")).toBe("ws-client-listen: notification.new");
    expect(resolveHandleLabel(wsNode, "ws-client-listen-out-wscl-1")).toBe("ws-client-listen: notification.new");
    expect(resolveHandleLabel(svcNode, "ws-listen-in-wsl-svc-1")).toBe("ws-listen: presence.ping");
    expect(resolveHandleLabel(pageNode, "rtc-out-wpwl-1")).toBe("ws: notification.new");
  });

  it("includes WebSocketNode 4 sections in backend and frontend canvas slices", () => {
    const nodes: NodeLike[] = [
      {
        id: "ws-1",
        type: "websocket",
        position: { x: 0, y: 0 },
        data: {
          label: "Realtime Hub",
          engine: "socket.io",
          attachMode: "attach",
          hostServiceNodeId: "svc-1",
          emitters: [{ id: "wse-1", name: "chat.message" }],
          listeners: [{ id: "wsl-1", name: "typing.start" }],
          clientEmitters: [{ id: "wsce-1", name: "room.join" }],
          clientListeners: [{ id: "wscl-1", name: "notification.new" }],
        },
      },
    ];

    const backendCtx = sliceBackendContext(nodes, []);
    expect(backendCtx).toContain("websocket ws-1");
    expect(backendCtx).toContain("emitters=[wse-1:chat.message]");
    expect(backendCtx).toContain("listeners=[wsl-1:typing.start]");
    expect(backendCtx).toContain("clientEmitters=[wsce-1:room.join]");
    expect(backendCtx).toContain("clientListeners=[wscl-1:notification.new]");

    const frontendCtx = sliceFrontendContext(nodes, []);
    expect(frontendCtx).toContain("WebSocket Nodes:");
    expect(frontendCtx).toContain("clientListeners=[wscl-1:notification.new]");
  });

  it("normalizes ws_event_meta bindings and configures websocket_emit pipeline steps", () => {
    const nodes: NodeLike[] = [
      {
        id: "svc-1",
        type: "service",
        position: { x: 0, y: 0 },
        data: { label: "API" },
      },
      {
        id: "ws-1",
        type: "websocket",
        position: { x: 100, y: 0 },
        data: {
          label: "Realtime Hub",
          hostServiceNodeId: "svc-1",
          emitters: [{ id: "wse-1", name: "chat.message" }],
          clientEmitters: [{ id: "wsce-1", name: "room.join" }],
        },
      },
    ];

    const normalized = normalizePipelineStepItem({
      name: "Emit chat message",
      type: "websocket",
      clientDeliveryEventName: "chat.message",
      inputBindings: [
        {
          argName: "socketId",
          source: { kind: "ws_event_meta", field: "socketId" },
        },
      ],
    });
    expect(normalized).toMatchObject({
      type: "websocket_emit",
      inputBindings: [
        { argName: "socketId", source: { kind: "ws_event_meta", field: "socketId" } },
      ],
    });

    const enrichedEndpoint = enrichEndpointPipelineSteps(
      {
        type: "POST",
        name: "/messages",
        pipelineSteps: [normalized as { id?: string; name: string; type: string }],
      },
      nodes,
      { serviceNode: nodes[0] },
    );
    expect(enrichedEndpoint.pipelineSteps?.[0]).toMatchObject({
      type: "websocket_emit",
      websocketNodeId: "ws-1",
      websocketResourceId: "wse-1",
      clientDeliveryProtocol: "WEBSOCKET",
      clientDeliveryEventName: "chat.message",
    });

    const listenerSteps = enrichWebSocketListenerPipelineSteps(
      [
        {
          name: "Broadcast",
          type: "websocket_emit",
          clientDeliveryEventName: "chat.message",
        },
      ],
      nodes,
      { serviceNode: nodes[0] },
    );
    expect(listenerSteps[0]).toMatchObject({
      websocketNodeId: "ws-1",
      websocketResourceId: "wse-1",
      clientDeliveryEventName: "chat.message",
    });
  });

  it("preprocesses listener pipelineSteps on upsert_websocket so alias step types do not fail schema validation", () => {
    const parsed = (upsertWebSocketTool.schema as z.ZodTypeAny).safeParse({
      label: "Chat Socket",
      listeners: [
        {
          name: "chat.send",
          pipelineSteps: [
            {
              name: "Broadcast",
              type: "websocket",
              clientDeliveryEventName: "chat.message",
            },
          ],
        },
      ],
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.listeners[0].pipelineSteps[0].type).toBe("websocket_emit");
    }

    const sanitizedParsed = (upsertWebSocketTool.schema as z.ZodTypeAny).safeParse({
      label: "Chat Socket",
      clientConfig: { enabled: true, autoConnect: true, path: "/ws" },
      clientEmitters: [{ name: "init connection", action: "io" }],
    });
    expect(sanitizedParsed.success).toBe(true);
    if (sanitizedParsed.success) {
      expect(sanitizedParsed.data.path).toBe("/ws");
      expect(sanitizedParsed.data.clientConfig.path).toBeUndefined();
      expect(sanitizedParsed.data.clientEmitters[0].action).toBe("emit");
      expect(sanitizedParsed.data.clientEmitters[0].socketIo?.scope).toBe("io");
      const cfgCheck = webSocketClientConfigSchema.strip().safeParse(sanitizedParsed.data.clientConfig);
      expect(cfgCheck.success).toBe(true);
      const srvCheck = webSocketServerConfigSchema.strip().safeParse({ enabled: true, path: sanitizedParsed.data.path });
      expect(srvCheck.success).toBe(true);
      const nodeCheck = webSocketNodeDataSchema.strip().safeParse({
        label: sanitizedParsed.data.label,
        serverConfig: srvCheck.success ? srvCheck.data : undefined,
        clientConfig: cfgCheck.success ? cfgCheck.data : undefined,
      });
      expect(nodeCheck.success).toBe(true);
    }
  });

  it("enforces WebSocket connection-first, client->server flow, and room ID rules in auditCanvasInvariants", () => {
    const warnings = auditCanvasInvariants({
      rawNodes: [
        {
          nodeId: "ws-1",
          type: "websocket",
          position: { x: 0, y: 0 },
          data: {
            label: "Chat Hub",
            attachMode: "attach",
            clientEmitters: [
              { id: "wsce-1", name: "room.join", action: "join" },
            ],
            listeners: [],
            emitters: [],
            clientListeners: [],
          },
        },
        {
          nodeId: "page-1",
          type: "webPage",
          position: { x: 0, y: 200 },
          data: {
            label: "/",
            route: "/",
            websocketEnabled: false,
            sections: [
              {
                id: "sec-1",
                name: "Main",
                actions: [
                  {
                    id: "act-1",
                    name: "sendMessage",
                    event: "click",
                    actionSteps: [
                      {
                        id: "st-1",
                        order: 0,
                        type: "websocket_emit",
                        websocketNodeId: "ws-1",
                        websocketEmitterId: "wsce-1",
                      },
                    ],
                  },
                ],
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

    expect(warnings.some((w) => w.includes("without a valid `hostServiceNodeId`"))).toBe(true);
    expect(warnings.some((w) => w.includes('client emitter "room.join" has no matching server listener'))).toBe(true);
    expect(warnings.some((w) => w.includes('uses room-scoped action "join" without maintaining a room ID'))).toBe(true);
    expect(warnings.some((w) => w.includes("without `websocketEnabled: true`"))).toBe(true);
    expect(warnings.some((w) => w.includes("missing edge `events-act-1`"))).toBe(true);
  });

  it("rejects false-positive verify passes when a mutating tool failed schema validation before inspect_canvas_graph", async () => {
    const fakeLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () => new AIMessage(JSON.stringify({ passed: true, missingItems: [] })),
    });
    const { verifyAgent } = createVerifyNode(fakeLlm);

    const state: typeof GraphAnnotation.State = {
      messages: [
        new HumanMessage("create a new action on the web page to send message"),
        new ToolMessage({
          name: "upsert_websocket",
          tool_call_id: "call_1",
          content:
            "Received tool input did not match expected schema (✖ Invalid enum value. Expected 'websocket_emit', received 'websocket')",
        }),
        new ToolMessage({
          name: "inspect_canvas_graph",
          tool_call_id: "call_2",
          content: "{}",
        }),
      ],
      projectId: "",
      convexUrl: "",
      token: "",
      viewportCenter: { x: 0, y: 0 },
      canvasStateContext: "",
      requirements: DEFAULT_REQUIREMENTS,
      implementationPlan: DEFAULT_PLAN,
      phase: 1,
      priorPhasesContext: "",
      intent: "EDIT_SYSTEM",
      planDecision: "not_applicable",
      planMode: false,
      directCanvasEdit: true,
      readyForRequirementsSync: false,
      askBeforeSpecOrPlanEdit: false,
      referencedEntities: [],
      activeBuilder: "canvasAgent",
      specialistQueue: [],
      activeSpecialistTask: null,
      architectAction: "idle",
      architectDispatchCount: 0,
      completedSpecialistSteps: [],
      frontendToolTurns: 0,
      backendToolTurns: 0,
      clientStateToolTurns: 0,
      verifyRetries: 0,
      lastVerifyToolCallCount: 0,
      toolCallCount: 2,
      verificationResult: {
        passed: false,
        missingItems: [],
        canRetry: false,
        auditWarnings: [],
        summary: "",
      },
    };

    const res = await verifyAgent(state, {});
    expect(res.verificationResult.passed).toBe(false);
    expect(res.verificationResult.missingItems.some((m) => m.includes("upsert_websocket"))).toBe(true);
    expect(res.verificationResult.missingItems.some((m) => m.includes("No canvas mutation succeeded"))).toBe(true);
  });

  it("supports native listenerMode ('connection', 'open') and normalizes unknown modes + socketIo.scope ('broadcast') in upsert_websocket while keeping full WebSocket sections in nodeSchemaContext", () => {
    const parsedInput = upsertWebSocketTool.schema.parse({
      label: "Chat Socket",
      emitters: [
        {
          name: "chat.message",
          action: "broadcast",
          socketIo: { scope: "broadcast", rooms: ["roomId"] },
        },
      ],
      listeners: [
        {
          name: "chat.send",
          listenerMode: "connection",
        },
        {
          name: "custom.sub",
          listenerMode: "subscribe",
        },
      ],
      clientListeners: [
        {
          name: "chat.message",
          listenerMode: "open",
        },
      ],
    });

    expect(parsedInput.listeners?.[0]?.listenerMode).toBe("connection");
    expect(parsedInput.listeners?.[1]?.listenerMode).toBe("on");
    expect(parsedInput.clientListeners?.[0]?.listenerMode).toBe("open");
    expect(parsedInput.emitters?.[0]?.action).toBe("emit");
    expect(parsedInput.emitters?.[0]?.socketIo?.scope).toBe("io");
    expect(parsedInput.emitters?.[0]?.deliveryOptions?.broadcast).toBe(true);

    const wsSchemaText = formatNodeSchemaContextForSpecialist("websocket");
    expect(wsSchemaText).toContain("emitters?:");
    expect(wsSchemaText).toContain("listeners?:");
    expect(wsSchemaText).toContain("clientEmitters?:");
    expect(wsSchemaText).toContain("clientListeners?:");
    expect(wsSchemaText).toContain("listenerMode?:");
    expect(wsSchemaText).toContain("socketIo?:");
    expect(wsSchemaText).toContain("pipelineSteps?:");
  });
});
