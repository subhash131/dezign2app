import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { resolveHandleLabel } from "../../graph/engine/formatters";
import { auditCanvasInvariants } from "../agent/nodes/audit";
import { createCanvasBuilderNodes } from "../agent/nodes/canvasBuilders";
import { buildDirectConnectionResolution, isDirectNodeConnectionRequest } from "../agent/nodes/directConnectionContext";
import { createIntentIdentifierNode } from "../agent/nodes/intent";
import { createVerifyNode } from "../agent/nodes/verify";
import { routeAfterIntent } from "../agent/router";
import type { SupportedChatModel } from "../llmFactory";
import { DEFAULT_PLAN, DEFAULT_REQUIREMENTS, type GraphAnnotation } from "../state";
import { enrichEndpointPipelineSteps, enrichWebSocketListenerPipelineSteps } from "../tools/pipelineStepConfig";
import {
  normalizePipelineStepItem,
  sanitizeEndpointDataForConvex,
} from "../tools/pipeline-steps/inputNormalization";
import {
  sliceBackendContext,
  sliceFrontendContext,
  sliceGraphTopologyContext,
} from "../tools/action-generators/canvasSlice";
import { getActionBodyGenerator } from "../tools";
import { upsertWebSocketTool } from "../tools/websocket";
import { formatNodeSchemaContextForSpecialist } from "../tools/nodeSchemaContext";
import { fetchAndFormatWebPageSlice } from "../tools/gateway-and-auth/web-page/webPageReadHelpers";
import {
  webSocketClientConfigSchema,
  webSocketNodeDataSchema,
  webSocketServerConfigSchema,
  type GraphNode,
} from "@workspace/canvas";
import type { NodeLike } from "@workspace/types";
import type { FetchedCanvasNode } from "../utils";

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
    expect(resolveHandleLabel(pageNode, "ws-client-listen-out-wpwl-1")).toBe("ws-client-listen: notification.new");
    expect(resolveHandleLabel(pageNode, "ws-client-listen-in-wpwl-1")).toBe("ws-client-listen: notification.new");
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
      canvasSnapshot: null,
      canvasRevision: undefined,
      webPageSliceCache: {},
      requirements: DEFAULT_REQUIREMENTS,
      implementationPlan: DEFAULT_PLAN,
      phase: 1,
      priorPhasesContext: "",
      intent: "EDIT_SYSTEM",
      planDecision: "not_applicable",
      directCanvasEdit: true,
      directEditDomains: [],
      directEditPlan: [],
      referencedEntities: [],
      activeBuilder: "canvasAgent",
      specialistQueue: [],
      activeSpecialistTask: null,
      architectAction: "idle",
      architectDispatchCount: 0,
      completedSpecialistSteps: [],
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

  it("includes WebPage action handles and WebSocket 4-section handles in sliceGraphTopologyContext and sliceBackendContext for connect_graph_nodes & add_web_page_action", async () => {
    const nodes: NodeLike[] = [
      {
        id: "page-chat",
        type: "webPage",
        position: { x: 0, y: 0 },
        data: {
          label: "/chat",
          route: "/chat",
          sections: [
            {
              id: "sec-main",
              name: "Chat Form",
              actions: [
                {
                  id: "act-send",
                  name: "sendMessage",
                  event: "submit",
                  actionSteps: [],
                },
              ],
            },
          ],
        },
      },
      {
        id: "ws-1",
        type: "websocket",
        position: { x: 400, y: 0 },
        data: {
          label: "Chat Hub",
          clientEmitters: [{ id: "wsce-send", name: "sendmessage" }],
          listeners: [{ id: "wsl-send", name: "sendmessage" }],
          emitters: [{ id: "wse-msg", name: "newMessage" }],
          clientListeners: [{ id: "wscl-msg", name: "newMessage" }],
        },
      },
    ];

    const topology = sliceGraphTopologyContext(nodes, [], [], []);
    expect(topology).toContain('sendMessage[id="act-send", event=submit](out="events-act-send"');
    expect(topology).toContain('sendmessage(id="wsce-send", in="ws-client-emit-in-wsce-send", out="ws-client-emit-out-wsce-send")');
    expect(topology).toContain('sendmessage(id="wsl-send", in="ws-listen-in-wsl-send", out="ws-listen-out-wsl-send")');
    expect(topology).toContain('newMessage(id="wse-msg", in="ws-emit-in-wse-msg", out="ws-emit-out-wse-msg")');
    expect(topology).toContain('newMessage(id="wscl-msg", in="ws-client-listen-in-wscl-msg", out="ws-client-listen-out-wscl-msg")');

    const backendCtx = sliceBackendContext(nodes, []);
    expect(backendCtx).toContain("actions=[act-send:sendMessage]");

    const capturedPrompts: string[] = [];
    const stubLlm = z.custom<SupportedChatModel>().parse({
      bindTools: (boundTools: StructuredToolInterface[]) => {
        const toolName = boundTools[0]?.name ?? "";
        return {
          invoke: async (msgs: Array<{ content?: unknown }>) => {
            capturedPrompts.push(String(msgs[1]?.content ?? ""));
            return new AIMessage({
              content: "",
              tool_calls: [
                {
                  id: "call_gen",
                  name: toolName,
                  args: {
                    sourceNodeId: "page-chat",
                    targetNodeId: "ws-1",
                    sourceHandle: "events-act-send",
                    targetHandle: "ws-client-emit-in-wsce-send",
                  },
                },
              ],
            });
          },
        };
      },
      invoke: vi.fn(async () => new AIMessage({ content: "{}" })),
    });

    const connectGen = getActionBodyGenerator("connect_graph_nodes");
    expect(connectGen).toBeDefined();
    const expandedConnect = await connectGen!.generateFromRaw(
      { intent: "connect the send message action to sendmessage client emit" },
      {
        toolName: "connect_graph_nodes",
        state: {
          messages: [new HumanMessage("connect the send message action to sendmessage client emit")],
          projectId: "",
          convexUrl: "",
          token: "",
          viewportCenter: { x: 0, y: 0 },
          canvasStateContext: "",
          canvasSnapshot: null,
          canvasRevision: undefined,
          webPageSliceCache: {},
          requirements: DEFAULT_REQUIREMENTS,
          implementationPlan: DEFAULT_PLAN,
          phase: 1,
          priorPhasesContext: "",
          intent: "EDIT_SYSTEM",
          planDecision: "not_applicable",
          directCanvasEdit: true,
          directEditDomains: [],
      directEditPlan: [],
          referencedEntities: [],
          activeBuilder: "canvasAgent",
          specialistQueue: [],
          activeSpecialistTask: null,
          architectAction: "idle",
          architectDispatchCount: 0,
          completedSpecialistSteps: [],
          verifyRetries: 0,
          lastVerifyToolCallCount: 0,
          toolCallCount: 0,
          verificationResult: {
            passed: true,
            missingItems: [],
            canRetry: false,
            auditWarnings: [],
            summary: "",
          },
        },
        snapshot: {
          rawNodes: [],
          rawEdges: [],
          endpoints: [],
          events: [],
          identityProviders: [],
          testCases: [],
        },
        nodes,
        edges: [],
        endpoints: [],
        events: [],
        llm: stubLlm,
      },
    );

    expect(capturedPrompts[0]).toContain("events-act-send");
    expect(capturedPrompts[0]).toContain("ws-client-emit-in-wsce-send");
    expect(expandedConnect).toMatchObject({
      sourceNodeId: "page-chat",
      targetNodeId: "ws-1",
      sourceHandle: "events-act-send",
      targetHandle: "ws-client-emit-in-wsce-send",
    });

    const addActionGen = getActionBodyGenerator("add_web_page_action");
    expect(addActionGen).toBeDefined();
    const wsActionLlm = z.custom<SupportedChatModel>().parse({
      bindTools: (boundTools: StructuredToolInterface[]) => {
        const toolName = boundTools[0]?.name ?? "";
        return {
          invoke: async () =>
            new AIMessage({
              content: "",
              tool_calls: [
                {
                  id: "call_act",
                  name: toolName,
                  args: {
                    webPageNodeId: "page-chat",
                    sectionId: "sec-main",
                    actionName: "sendMessage",
                    event: "submit",
                    websocketNodeId: "ws-1",
                    websocketEmitterName: "sendmessage",
                  },
                },
              ],
            }),
        };
      },
      invoke: vi.fn(async () => new AIMessage({ content: "{}" })),
    });
    const expandedAction = await addActionGen!.generateFromRaw(
      { webPageNodeId: "page-chat", intent: "trigger sendmessage client emit" },
      {
        toolName: "add_web_page_action",
        state: {
          messages: [new HumanMessage("trigger sendmessage client emit")],
          projectId: "",
          convexUrl: "",
          token: "",
          viewportCenter: { x: 0, y: 0 },
          canvasStateContext: "",
          canvasSnapshot: null,
          canvasRevision: undefined,
          webPageSliceCache: {},
          requirements: DEFAULT_REQUIREMENTS,
          implementationPlan: DEFAULT_PLAN,
          phase: 1,
          priorPhasesContext: "",
          intent: "EDIT_SYSTEM",
          planDecision: "not_applicable",
          directCanvasEdit: true,
          directEditDomains: [],
      directEditPlan: [],
          referencedEntities: [],
          activeBuilder: "canvasAgent",
          specialistQueue: [],
          activeSpecialistTask: null,
          architectAction: "idle",
          architectDispatchCount: 0,
          completedSpecialistSteps: [],
          verifyRetries: 0,
          lastVerifyToolCallCount: 0,
          toolCallCount: 0,
          verificationResult: {
            passed: true,
            missingItems: [],
            canRetry: false,
            auditWarnings: [],
            summary: "",
          },
        },
        snapshot: {
          rawNodes: [],
          rawEdges: [],
          endpoints: [],
          events: [],
          identityProviders: [],
          testCases: [],
        },
        nodes,
        edges: [],
        endpoints: [],
        events: [],
        llm: wsActionLlm,
      },
    );
    expect(expandedAction).toMatchObject({
      webPageNodeId: "page-chat",
      websocketNodeId: "ws-1",
      websocketEmitterId: "wsce-send",
      websocketEmitterName: "sendmessage",
    });
  });

  it("resolves exact handles, connection rules, and edge tool for explicit WebPage action -> WebSocket client emit connection prompts", async () => {
    const promptText =
      "connect the  @/home:Sections:Main-Section:Actions:sendMessage action to @WebSocket send message client emit";
    expect(isDirectNodeConnectionRequest(promptText)).toBe(true);
    expect(
      isDirectNodeConnectionRequest(
        "connect @/home:Sections:Main:Actions:createOrder to @Orders:POST /orders",
      ),
    ).toBe(true);
    expect(isDirectNodeConnectionRequest("add a sendMessage action on /home")).toBe(false);

    const resolution = buildDirectConnectionResolution({
      userText: promptText,
      referencedEntities: [
        {
          kind: "subItem",
          subKind: "sectionAction",
          id: "act_send",
          name: "sendMessage",
          path: "/home > Sections > Main-Section > Actions > sendMessage",
          parentNodeId: "page_home",
          parentNodeName: "/home",
          parentNodeType: "webPage",
          ancestorIds: ["sec_main"],
        },
        {
          kind: "node",
          id: "ws_1",
          name: "WebSocket",
          nodeType: "websocket",
        },
      ],
      snapshot: {
        rawNodes: [
          {
            nodeId: "page_home",
            type: "webPage",
            position: { x: 0, y: 0 },
            data: {
              label: "/home",
              route: "/home",
              sections: [
                {
                  id: "sec_main",
                  name: "Main-Section",
                  actions: [
                    { id: "act_send", name: "sendMessage", event: "click", actionSteps: [] },
                  ],
                },
              ],
            },
          },
          {
            nodeId: "ws_1",
            type: "websocket",
            position: { x: 400, y: 0 },
            data: {
              label: "WebSocket",
              clientEmitters: [
                { id: "wsce_ping", name: "ping" },
                { id: "wsce_send_msg", name: "send message" },
              ],
              clientListeners: [{ id: "wscl_msg", name: "newMessage" }],
            },
          },
        ],
        rawEdges: [],
        endpoints: [],
        events: [],
        identityProviders: [],
        testCases: [],
      },
    });

    expect(resolution.isDirectConnection).toBe(true);
    expect(resolution.resolvedAllEndpoints).toBe(true);
    expect(resolution.validatedPairs.length).toBeGreaterThan(0);
    expect(resolution.validatedPairs[0]).toMatchObject({
      recommendedEdgeTool: "connect_websocket_edge",
      source: {
        nodeId: "page_home",
        handleId: "events-act_send",
      },
      target: {
        nodeId: "ws_1",
        handleId: "ws-client-emit-in-wsce_send_msg",
      },
    });
    expect(resolution.directive).toContain("events-act_send");
    expect(resolution.directive).toContain("ws-client-emit-in-wsce_send_msg");
    expect(resolution.directive).toContain("connect_websocket_edge");
    expect(resolution.directive).toContain("Do NOT call `patch_node_data` or `inspect_canvas_graph`");

    // Also verify connect_websocket_edge action generator triggers semantic expansion when handles are omitted
    const wsEdgeGen = getActionBodyGenerator("connect_websocket_edge");
    expect(wsEdgeGen).toBeDefined();
    expect(
      wsEdgeGen!.hasRequiredStructure({
        sourceNodeId: "page_home",
        targetNodeId: "ws_1",
      }),
    ).toBe(false);
    expect(
      wsEdgeGen!.hasRequiredStructure({
        sourceNodeId: "page_home",
        targetNodeId: "ws_1",
        sourceHandle: "events-act_send",
        targetHandle: "ws-client-emit-in-wsce_send_msg",
      }),
    ).toBe(true);
  });

  it("routes explicit @mention connect commands in Normal Mode (even with approved mini-design) directly to canvasAgent instead of architectOrchestrator", async () => {
    const stubLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () =>
        new AIMessage(
          JSON.stringify({ route: "DIRECT_CANVAS_EDIT", targetDomains: ["edgeWiring"] }),
        ),
    });
    const { intentIdentifier } = createIntentIdentifierNode(stubLlm);
    const connectPrompt =
      "connect the  @/:Sections:Main-Section:Actions:sendMessage action to @WebSocket:Client-Emitters:sendMessage ";

    const state: typeof GraphAnnotation.State = {
      messages: [new HumanMessage(connectPrompt)],
      projectId: "proj_1",
      convexUrl: "",
      token: "",
      viewportCenter: { x: 0, y: 0 },
      canvasStateContext:
        '### EXISTING CANVAS NODES (2)\n- **/** [id: `page_root`, type: `webPage`]\n- **WebSocket** [id: `ws_1`, type: `websocket`]',
      canvasSnapshot: null,
      canvasRevision: undefined,
      webPageSliceCache: {},
      requirements: DEFAULT_REQUIREMENTS,
      implementationPlan: { content: "Prior mini-design", status: "approved" },
      phase: 1,
      priorPhasesContext: "",
      intent: "EDIT_SYSTEM",
      planDecision: "not_applicable",
      directCanvasEdit: false,
      directEditDomains: [],
      directEditPlan: [],
      referencedEntities: [],
      activeBuilder: "canvasAgent",
      specialistQueue: [],
      activeSpecialistTask: null,
      architectAction: "idle",
      architectDispatchCount: 0,
      completedSpecialistSteps: [],
      verifyRetries: 0,
      lastVerifyToolCallCount: 0,
      toolCallCount: 0,
      verificationResult: {
        passed: false,
        missingItems: [],
        canRetry: false,
        auditWarnings: [],
        summary: "",
      },
    };

    const intentRes = await intentIdentifier(state, {});
    expect(intentRes.directCanvasEdit).toBe(true);
    expect(routeAfterIntent({ ...state, ...intentRes })).toBe("canvasAgent");

    const resolved = buildDirectConnectionResolution({
      userText: connectPrompt,
      referencedEntities: [
        {
          kind: "subItem",
          subKind: "sectionAction",
          id: "act_send",
          name: "sendMessage",
          path: "/ > Sections > Main-Section > Actions > sendMessage",
          parentNodeId: "page_root",
          parentNodeName: "/",
          parentNodeType: "webPage",
          ancestorIds: ["sec_main"],
        },
        {
          kind: "subItem",
          subKind: "section",
          id: "wsce_send",
          name: "sendMessage",
          path: "WebSocket > Client Emitters > sendMessage",
          parentNodeId: "ws_1",
          parentNodeName: "WebSocket",
          parentNodeType: "websocket",
        },
      ],
      snapshot: {
        rawNodes: [
          {
            nodeId: "page_root",
            type: "webPage",
            position: { x: 0, y: 0 },
            data: {
              label: "/",
              route: "/",
              sections: [
                {
                  id: "sec_main",
                  name: "Main-Section",
                  actions: [{ id: "act_send", name: "sendMessage", event: "click", actionSteps: [] }],
                },
              ],
            },
          },
          {
            nodeId: "ws_1",
            type: "websocket",
            position: { x: 400, y: 0 },
            data: {
              label: "WebSocket",
              clientEmitters: [{ id: "wsce_send", name: "sendMessage" }],
              emitters: [{ id: "wse_other", name: "sendMessage" }],
            },
          },
        ],
        rawEdges: [],
        endpoints: [],
        events: [],
        identityProviders: [],
        testCases: [],
      },
    });

    expect(resolved.resolvedAllEndpoints).toBe(true);
    expect(resolved.validatedPairs[0]).toMatchObject({
      recommendedEdgeTool: "connect_websocket_edge",
      source: { nodeId: "page_root", handleId: "events-act_send" },
      target: { nodeId: "ws_1", handleId: "ws-client-emit-in-wsce_send" },
    });
  });

  it("routes WebSocket sub-item rename requests directly to canvasAgent with upsert_websocket (never patch_node_data) and preserves IDs", async () => {
    let boundToolNames: string[] = [];
    let capturedSystemPrompt = "";
    const stubLlm = z.custom<SupportedChatModel>().parse({
      invoke: async () =>
        new AIMessage(
          JSON.stringify({ route: "DIRECT_CANVAS_EDIT", targetDomains: ["websocket"] }),
        ),
      bindTools: (boundTools: StructuredToolInterface[]) => {
        boundToolNames = boundTools.map((t) => t.name);
        return {
          invoke: async (msgs: Array<{ content?: unknown }>) => {
            capturedSystemPrompt = String(msgs?.[0]?.content ?? "");
            return new AIMessage({
              content: "",
              tool_calls: [
                {
                  id: "call_ws_rename",
                  name: "upsert_websocket",
                  args: {
                    nodeId: "ws_1",
                    label: "WebSocket",
                    listeners: [
                      {
                        id: "wsl_send",
                        previousName: "sendMessage",
                        name: "handle sendMessage",
                      },
                    ],
                  },
                },
              ],
            });
          },
        };
      },
    });

    const { intentIdentifier } = createIntentIdentifierNode(stubLlm);
    const { canvasAgent } = createCanvasBuilderNodes(stubLlm);

    const renamePrompt = "on the \n@WebSocket:Server-Consumers:sendMessage\n rename it to handle sendMessage";
    const wsRefs = [
      {
        kind: "subItem" as const,
        subKind: "section" as const,
        id: "wsl_send",
        name: "sendMessage",
        path: "WebSocket > Server Consumers > sendMessage",
        parentNodeId: "ws_1",
        parentNodeName: "WebSocket",
        parentNodeType: "websocket",
      },
    ];

    const state: typeof GraphAnnotation.State = {
      messages: [new HumanMessage(renamePrompt)],
      projectId: "",
      convexUrl: "",
      token: "",
      viewportCenter: { x: 0, y: 0 },
      canvasStateContext:
        '### EXISTING CANVAS NODES (1)\n- **WebSocket** [id: `ws_1`, type: `websocket`]\n  serverListeners: sendMessage(id="wsl_send")',
      canvasSnapshot: null,
      canvasRevision: undefined,
      webPageSliceCache: {},
      requirements: DEFAULT_REQUIREMENTS,
      implementationPlan: { content: "", status: "none" },
      phase: 1,
      priorPhasesContext: "",
      intent: "EDIT_SYSTEM",
      planDecision: "not_applicable",
      directCanvasEdit: false,
      directEditDomains: [],
      directEditPlan: [],
      referencedEntities: wsRefs,
      activeBuilder: "canvasAgent",
      specialistQueue: [],
      activeSpecialistTask: null,
      architectAction: "idle",
      architectDispatchCount: 0,
      completedSpecialistSteps: [],
      verifyRetries: 0,
      lastVerifyToolCallCount: 0,
      toolCallCount: 0,
      verificationResult: {
        passed: false,
        missingItems: [],
        canRetry: false,
        auditWarnings: [],
        summary: "",
      },
    };

    const intentRes = await intentIdentifier(state, {});
    expect(intentRes.directCanvasEdit).toBe(true);
    expect(routeAfterIntent({ ...state, ...intentRes })).toBe("canvasAgent");

    await canvasAgent({ ...state, ...intentRes }, {});
    expect(boundToolNames).toContain("upsert_websocket");
    expect(boundToolNames).not.toContain("patch_node_data");
    expect(boundToolNames).not.toContain("inspect_canvas_graph");
    expect(capturedSystemPrompt).toContain("TARGETED WEBSOCKET ITEM UPDATE");
    expect(capturedSystemPrompt).toContain('listeners: [{ id: "wsl_send", previousName: "sendMessage"');
  });

  it("normalizes event aliases (eventName, event, eventNames, label, title, channel, topic) into name and requires name on emitters/listeners", () => {
    const parsed = upsertWebSocketTool.schema.parse({
      label: "Chat Socket",
      emitters: [
        { eventName: "message.new" },
        { event: "room.joined" },
        { eventNames: ["typing.update"] },
      ],
      listeners: [
        { event: "chat.send" },
        { label: "chat.join" },
        { channel: "presence.ping" },
      ],
      clientEmitters: [{ title: "message.send" }],
      clientListeners: [{ topic: "message.received" }],
    });

    expect(parsed.emitters?.map((e) => e.name)).toEqual([
      "message.new",
      "room.joined",
      "typing.update",
    ]);
    expect(parsed.listeners?.map((l) => l.name)).toEqual([
      "chat.send",
      "chat.join",
      "presence.ping",
    ]);
    expect(parsed.clientEmitters?.[0]?.name).toBe("message.send");
    expect(parsed.clientListeners?.[0]?.name).toBe("message.received");

    const invalid = (upsertWebSocketTool.schema as z.ZodTypeAny).safeParse({
      label: "Chat Socket",
      emitters: [{ action: "emit" }],
      listeners: [{ listenerMode: "on" }],
    });
    expect(invalid.success).toBe(false);
    if (!invalid.success) {
      const messages = invalid.error.issues.map((i) => i.message);
      expect(messages).toContain("Emitter requires name or eventName");
      expect(messages).toContain("Listener requires name or eventName");
    }
  });

  it("resolves target websocketNodeId, emitter ID, functionRef, and payload bindings across multiple WebSocketNodes and preserves them through Convex sanitization", () => {
    const nodes: NodeLike[] = [
      {
        id: "svc-1",
        type: "service",
        position: { x: 0, y: 0 },
        data: { label: "Chat API" },
      },
      {
        id: "ws-notifications",
        type: "websocket",
        position: { x: 100, y: 0 },
        data: {
          label: "Notifications WS",
          emitters: [{ id: "wse-notif", name: "notification.new" }],
        },
      },
      {
        id: "ws-chat",
        type: "websocket",
        position: { x: 200, y: 0 },
        data: {
          label: "Chat WS",
          emitters: [
            {
              id: "wse-chat-msg",
              name: "chat.message",
              payloadSchema: {
                fields: [
                  { name: "roomId", type: "string", required: true },
                  { name: "content", type: "string", required: true },
                ],
              },
            },
          ],
        },
      },
    ];

    const normalized = normalizePipelineStepItem({
      name: "Broadcast chat message",
      type: "websocket_emit",
      websocketEmitterId: "chat.message",
      clientDeliveryEventName: "chat.message",
    });

    const enriched = enrichEndpointPipelineSteps(
      {
        type: "POST",
        name: "/rooms/:roomId/messages",
        pathParams: [{ name: "roomId", type: "string", required: true }],
        requestBody: {
          fields: [{ name: "content", type: "string", required: true }],
        },
        pipelineSteps: [normalized as { id?: string; name: string; type: string }],
      },
      nodes,
      { serviceNode: nodes[0] },
    );

    const step = enriched.pipelineSteps?.[0] as Record<string, unknown> | undefined;
    expect(step).toMatchObject({
      type: "websocket_emit",
      websocketNodeId: "ws-chat",
      websocketResourceId: "wse-chat-msg",
      clientDeliveryEventName: "chat.message",
      functionRef: {
        name: "emitChatMessage",
        importPath: "../lib/wsEmitters",
      },
    });
    expect(step?.inputBindings).toEqual(
      expect.arrayContaining([
        { argName: "roomId", source: { kind: "req_params", field: "roomId" } },
        { argName: "content", source: { kind: "req_body", field: "content" } },
      ]),
    );

    const sanitized = sanitizeEndpointDataForConvex({
      id: "ep-chat-1",
      name: "/rooms/:roomId/messages",
      type: "POST",
      pipelineSteps: enriched.pipelineSteps,
    });
    const savedStep = (sanitized.pipelineSteps as Array<Record<string, unknown>>)[0]!;
    expect(savedStep.websocketNodeId).toBe("ws-chat");
    expect(savedStep.websocketResourceId).toBe("wse-chat-msg");
  });

  it("flags WebPage with websocketEnabled=true and unwired WebSocketNode client sections in auditCanvasInvariants and surfaces websocketEnabled in get_webpage_realtime", async () => {
    const rawNodes: FetchedCanvasNode[] = [
      {
        nodeId: "page-conv",
        type: "webPage",
        position: { x: 0, y: 0 },
        data: {
          label: "/conversation",
          route: "/conversation",
          websocketEnabled: true,
          websocketListeners: [],
          sections: [
            {
              id: "sec-main",
              name: "Main Content",
              actions: [
                {
                  id: "act-send",
                  name: "handleSendMessageSubmit",
                  event: "submit",
                  actionSteps: [],
                },
              ],
            },
          ],
        },
      },
      {
        nodeId: "ws-slack",
        type: "websocket",
        position: { x: 400, y: 0 },
        data: {
          label: "Slack Realtime Socket",
          clientConfig: { enabled: true },
          clientEmitters: [{ id: "wsce-join", name: "channel.join", rooms: ["channelId"] }],
          listeners: [{ id: "wsl-join", name: "channel.join", sourceEmitterId: "wsce-join" }],
          emitters: [{ id: "wse-msg", name: "message.new", rooms: ["channelId"] }],
          clientListeners: [{ id: "wscl-msg", name: "message.new", sourceEmitterId: "wse-msg" }],
        },
      },
    ];

    const warnings = auditCanvasInvariants({
      rawNodes,
      rawEdges: [],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    });
    expect(
      warnings.some((w) =>
        w.includes('WebPage "page-conv" has `websocketEnabled: true` but no `websocketListeners[]`'),
      ),
    ).toBe(true);
    expect(
      warnings.some((w) =>
        w.includes('WebSocketNode "ws-slack" defines client emitters/listeners'),
      ),
    ).toBe(true);

    const nodes: NodeLike[] = rawNodes.map((n) => ({
      id: n.nodeId,
      type: n.type,
      position: n.position,
      data: n.data,
    }));
    const realtimeText = await fetchAndFormatWebPageSlice({
      convex: null,
      projectId: "proj-1",
      node: nodes[0]!,
      slice: "realtime",
      allNodes: nodes,
      endpoints: [],
      filter: { includeAll: true },
    });
    expect(realtimeText).toContain("websocketEnabled: true (no websocketListeners[] mapped)");
  });
});
