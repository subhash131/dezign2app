import { describe, expect, it } from "vitest";
import { resolveHandleLabel } from "../../graph/engine/formatters";
import { enrichEndpointPipelineSteps, enrichWebSocketListenerPipelineSteps } from "../tools/pipelineStepConfig";
import { normalizePipelineStepItem } from "../tools/pipeline-steps/inputNormalization";
import { sliceBackendContext, sliceFrontendContext } from "../tools/action-generators/canvasSlice";
import type { GraphNode } from "@workspace/canvas";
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
});
