import { describe, it, expect } from "vitest";
import { renderPipelineStep } from "../generators/routeGenerator/pipelineRenderer";
import { collectPipelineImports } from "../generators/routeGenerator/pipeline/importCollector";
import { generateConsumers } from "../generators/consumerGenerator";
import { generateLibFiles } from "../generators/configGenerator";
import { PipelineStep } from "@workspace/canvas/types";

describe("compilePushToClientStep", () => {
  it("renders SSE delivery with whole payload binding", () => {
    const step: PipelineStep = {
      id: "step-push-1",
      name: "pushNotification",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "SSE",
      clientDeliveryEventName: "message.sent.notification",
      inputBindings: [
        {
          argName: "payload",
          source: { kind: "req_body", field: "" },
        },
      ],
    };

    const lines = renderPipelineStep(step, {
      bodyVar: "payload",
      priorOutputs: new Map(),
    });

    const code = lines.join("\n");
    expect(code).toContain("sseBroadcast(\"message.sent.notification\", payload);");
  });

  it("renders SSE delivery with individual field bindings", () => {
    const step: PipelineStep = {
      id: "step-push-1",
      name: "pushNotification",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "SSE",
      clientDeliveryEventName: "message.sent.notification",
      inputBindings: [
        {
          argName: "message",
          source: { kind: "req_body", field: "message" },
        },
        {
          argName: "sender",
          source: { kind: "req_body", field: "sender" },
        },
        {
          argName: "conversation_id",
          source: { kind: "req_body", field: "conversation_id" },
        },
      ],
    };

    const lines = renderPipelineStep(step, {
      bodyVar: "payload",
      priorOutputs: new Map(),
    });

    const code = lines.join("\n");
    expect(code).toContain("sseBroadcast(\"message.sent.notification\", {");
    expect(code).toContain("message: payload.message");
    expect(code).toContain("sender: payload.sender");
    expect(code).toContain("conversation_id: payload.conversation_id");
  });

  it("renders WebSocket delivery with room", () => {
    const step: PipelineStep = {
      id: "step-push-ws",
      name: "wsBroadcast",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "WEBSOCKET",
      clientDeliveryEventName: "chat.message",
      clientDeliveryRoom: "room:123",
      inputBindings: [
        {
          argName: "payload",
          source: { kind: "req_body", field: "" },
        },
      ],
    };

    const lines = renderPipelineStep(step, {
      bodyVar: "payload",
      priorOutputs: new Map(),
    });

    const code = lines.join("\n");
    expect(code).toContain("wsBroadcast(\"chat.message\", payload, \"room:123\");");
  });

  it("collects sseBroadcast and wsBroadcast imports from ../lib", () => {
    const sseStep: PipelineStep = {
      id: "step-sse",
      name: "sseDelivery",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "SSE",
      clientDeliveryEventName: "notification",
    };

    const wsStep: PipelineStep = {
      id: "step-ws",
      name: "wsDelivery",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "WEBSOCKET",
      clientDeliveryEventName: "chat",
    };

    const webrtcStep: PipelineStep = {
      id: "step-webrtc",
      name: "webrtcDelivery",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "WEBRTC",
      clientDeliveryEventName: "video.stream",
    };

    const imports = collectPipelineImports([sseStep, wsStep, webrtcStep]);
    const libImports = imports.get("../lib");

    expect(libImports).toBeDefined();
    expect(libImports?.has("sseBroadcast")).toBe(true);
    expect(libImports?.has("wsBroadcast")).toBe(true);
    expect(libImports?.has("webrtcBroadcast")).toBe(true);
  });

  it("renders WebRTC delivery with room", () => {
    const step: PipelineStep = {
      id: "step-push-webrtc",
      name: "webrtcDelivery",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "WEBRTC",
      clientDeliveryEventName: "stream.frame",
      clientDeliveryRoom: "room:webrtc",
      inputBindings: [
        {
          argName: "payload",
          source: { kind: "req_body", field: "" },
        },
      ],
    };

    const lines = renderPipelineStep(step, {
      bodyVar: "payload",
      priorOutputs: new Map(),
    });

    const code = lines.join("\n");
    expect(code).toContain('webrtcBroadcast("stream.frame", payload, "room:webrtc");');
  });

  it("generates consumer with sseBroadcast import from ../lib when push_to_client step is configured", () => {
    const consumerEvent = {
      id: "ev-message-sent",
      name: "messageSent",
      nodeId: "node-notif",
      variant: "consume" as const,
      pipelineSteps: [
        {
          id: "step-push-notif",
          name: "pushNotification",
          type: "push_to_client" as const,
          enabled: true,
          clientDeliveryProtocol: "SSE" as const,
          clientDeliveryEventName: "message.sent.notification",
          inputBindings: [
            {
              argName: "payload",
              source: { kind: "req_body" as const, field: "" },
            },
          ],
        },
      ],
    };

    const files = generateConsumers("NotificationService", [consumerEvent]);
    const consumerFile = files.find((f) => f.filename === "src/consumer/messageSent.ts");

    expect(consumerFile).toBeDefined();
    expect(consumerFile?.content).toContain('import { sseBroadcast } from "../lib";');
    expect(consumerFile?.content).toContain('sseBroadcast("message.sent.notification", payload);');
  });

  it("generates separated realtime files (sse.ts, websocket.ts) and re-exports them in src/lib/realtime.ts and index.ts", () => {
    const files = generateLibFiles(true);
    const sseFile = files.find((f) => f.filename === "src/lib/sse.ts");
    const wsFile = files.find((f) => f.filename === "src/lib/websocket.ts");
    const realtimeFile = files.find((f) => f.filename === "src/lib/realtime.ts");
    const indexFile = files.find((f) => f.filename === "src/lib/index.ts");

    expect(sseFile).toBeDefined();
    expect(sseFile?.content).toContain("export function sseBroadcast(");
    expect(sseFile?.content).toContain("export function handleSseConnection(");

    expect(wsFile).toBeDefined();
    expect(wsFile?.content).toContain("export function wsBroadcast(");
    expect(wsFile?.content).toContain("export function webrtcBroadcast(");

    expect(realtimeFile).toBeDefined();
    expect(realtimeFile?.content).toContain('export * from "./sse";');
    expect(realtimeFile?.content).toContain('export * from "./websocket";');

    expect(indexFile).toBeDefined();
    expect(indexFile?.content).toContain('export * from "./realtime";');
  });

  it("renders WebSocket delivery with dynamic eventName and room accessors or templates", () => {
    const step: PipelineStep = {
      id: "step-push-ws-dynamic",
      name: "wsBroadcastDynamic",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "WEBSOCKET",
      clientDeliveryEventName: "body.eventType",
      clientDeliveryRoom: "room:${params.roomId}",
      inputBindings: [
        {
          argName: "payload",
          source: { kind: "req_body", field: "" },
        },
      ],
    };

    const lines = renderPipelineStep(step, {
      bodyVar: "payload",
      priorOutputs: new Map(),
    });

    const code = lines.join("\n");
    expect(code).toContain("wsBroadcast(payload.eventType, payload, `room:${req.params.roomId}`);");
    expect(code).toContain("const deliveryResult = { delivered: true, event: payload.eventType };");
  });

  it("renders WebSocket delivery with Socket.IO v4 options (namespace, rooms, except, flags, ack)", () => {
    const step: PipelineStep = {
      id: "step-push-socketio",
      name: "wsSocketIo",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "WEBSOCKET",
      clientDeliverySocketIo: {
        scope: "io",
        action: "emitWithAck",
        eventName: "order.updated",
        namespace: "/orders",
        roomMethod: "in",
        rooms: ["room:${params.roomId}", "admins"],
        exceptRooms: ["muted"],
        localOnly: true,
        volatile: true,
        compress: false,
        timeoutMs: 5000,
        ack: {
          enabled: true,
          mode: "emitWithAck",
          resultVariable: "ackRes",
        },
      },
      inputBindings: [
        {
          argName: "payload",
          source: { kind: "req_body", field: "" },
        },
      ],
    };

    const lines = renderPipelineStep(step, {
      bodyVar: "payload",
      priorOutputs: new Map(),
    });

    const code = lines.join("\n");
    expect(code).toContain('wsBroadcast("order.updated", payload, `room:${req.params.roomId}`');
    expect(code).toContain('action: "emitWithAck"');
    expect(code).toContain('namespace: "/orders"');
    expect(code).toContain('exceptRooms: ["muted"]');
    expect(code).toContain("volatile: true");
    expect(code).toContain("compress: false");
    expect(code).toContain("timeoutMs: 5000");
  });

  it("renders WebSocket delivery with multiple events and 0 rooms", () => {
    const step: PipelineStep = {
      id: "step-push-multi-events",
      name: "wsMultiEvents",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "WEBSOCKET",
      clientDeliverySocketIo: {
        scope: "io",
        action: "emit",
        eventNames: ["order.created", "audit.logged"],
        rooms: [],
      },
      inputBindings: [
        {
          argName: "payload",
          source: { kind: "req_body", field: "" },
        },
      ],
    };

    const lines = renderPipelineStep(step, {
      bodyVar: "payload",
      priorOutputs: new Map(),
    });

    const code = lines.join("\n");
    expect(code).toContain('wsBroadcast("order.created", payload, undefined');
    expect(code).toContain('wsBroadcast("audit.logged", payload, undefined');
  });

  it("renders per-event payloads when clientDeliverySocketIo.eventPayloads is configured", () => {
    const step: PipelineStep = {
      id: "step-push-per-event-payload",
      name: "wsPerEventPayloads",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "WEBSOCKET",
      clientDeliverySocketIo: {
        scope: "io",
        action: "emit",
        eventNames: ["order.created", "audit.logged", "fallback.event"],
        eventPayloads: {
          "order.created": [
            {
              argName: "payload",
              source: { kind: "step_output", stepId: "step-order", field: "order" },
            },
          ],
          "audit.logged": [
            {
              argName: "actorId",
              source: { kind: "auth", field: "userId" },
            },
            {
              argName: "action",
              source: { kind: "inline", value: "created" },
            },
          ],
        },
      },
      inputBindings: [
        {
          argName: "payload",
          source: { kind: "req_body", field: "" },
        },
      ],
    };

    const lines = renderPipelineStep(step, {
      bodyVar: "payload",
      priorOutputs: new Map([["step-order", "orderResult"]]),
    });

    const code = lines.join("\n");
    expect(code).toContain('wsBroadcast("order.created", orderResult.order, undefined');
    expect(code).toContain('wsBroadcast("audit.logged", {\n    actorId: auth?.userId,\n    action: "created",\n  }, undefined');
    expect(code).toContain('wsBroadcast("fallback.event", payload, undefined');
  });

  it("renders per-room payloads when clientDeliverySocketIo.roomPayloads is configured", () => {
    const step: PipelineStep = {
      id: "step-push-per-room-payload",
      name: "wsPerRoomPayloads",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "WEBSOCKET",
      clientDeliverySocketIo: {
        scope: "io",
        action: "emit",
        eventNames: ["order.updated"],
        rooms: ["room:admins", "room:customers"],
        roomPayloads: {
          "room:admins": [
            { argName: "adminNote", source: { kind: "inline", value: "internal" } },
            { argName: "total", source: { kind: "req_body", field: "total" } },
          ],
        },
      },
      inputBindings: [
        {
          argName: "payload",
          source: { kind: "req_body", field: "" },
        },
      ],
    };

    const lines = renderPipelineStep(step, {
      bodyVar: "payload",
      priorOutputs: new Map(),
    });

    const code = lines.join("\n");
    expect(code).toContain(
      'wsBroadcast("order.updated", {\n    adminNote: "internal",\n    total: payload.total,\n  }, "room:admins", { scope: "io", action: "emit", rooms: ["room:admins"] });',
    );
    expect(code).toContain(
      'wsBroadcast("order.updated", payload, "room:customers", { scope: "io", action: "emit", rooms: ["room:customers"] });',
    );
  });

  it("renders WebSocket delivery with bulk array mapping for events and rooms", () => {
    const step: PipelineStep = {
      id: "step-push-bulk-sio",
      name: "wsBulk",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "WEBSOCKET",
      clientDeliverySocketIo: {
        scope: "io",
        action: "emit",
        eventNamesSource: "body.events",
        roomsSource: "body.roomIds",
      },
      inputBindings: [
        {
          argName: "payload",
          source: { kind: "req_body", field: "" },
        },
      ],
    };

    const lines = renderPipelineStep(step, {
      bodyVar: "payload",
      priorOutputs: new Map(),
    });

    const code = lines.join("\n");
    expect(code).toContain("const _wsEvents = payload.events;");
    expect(code).toContain("for (const _wsEv of (Array.isArray(_wsEvents) ? _wsEvents : _wsEvents != null ? [String(_wsEvents)] : []))");
    expect(code).toContain("rooms: Array.isArray(payload.roomIds) ? payload.roomIds : payload.roomIds != null ? [String(payload.roomIds)] : []");
  });

  it("normalizes both string and string[] input.* bindings in rooms", () => {
    const step: PipelineStep = {
      id: "step-push-input-room",
      name: "wsInputRoom",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "WEBSOCKET",
      clientDeliverySocketIo: {
        scope: "io",
        action: "emit",
        eventName: "chat.message",
        rooms: ["input.room_id", "input.roomIds"],
      },
      inputBindings: [
        {
          argName: "room_id",
          source: { kind: "req_body", field: "room_id" },
        },
        {
          argName: "roomIds",
          source: { kind: "req_body", field: "roomIds" },
        },
      ],
    };

    const lines = renderPipelineStep(step, {
      bodyVar: "payload",
      priorOutputs: new Map(),
    });

    const code = lines.join("\n");
    expect(code).toContain(
      "rooms: [...(Array.isArray(payload.room_id) ? payload.room_id : payload.room_id != null ? [String(payload.room_id)] : []), ...(Array.isArray(payload.roomIds) ? payload.roomIds : payload.roomIds != null ? [String(payload.roomIds)] : [])]",
    );
  });

  it("normalizes both string and string[] input.* bindings in eventNames", () => {
    const step: PipelineStep = {
      id: "step-push-input-event",
      name: "wsInputEvent",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "WEBSOCKET",
      clientDeliverySocketIo: {
        scope: "io",
        action: "emit",
        eventNames: ["input.event_name", "input.events"],
      },
      inputBindings: [
        {
          argName: "event_name",
          source: { kind: "req_body", field: "event_name" },
        },
        {
          argName: "events",
          source: { kind: "req_body", field: "events" },
        },
      ],
    };

    const lines = renderPipelineStep(step, {
      bodyVar: "payload",
      priorOutputs: new Map(),
    });

    const code = lines.join("\n");
    expect(code).toContain("const _wsEvents_0 = payload.event_name;");
    expect(code).toContain(
      "for (const _wsEv of (Array.isArray(_wsEvents_0) ? _wsEvents_0 : _wsEvents_0 != null ? [String(_wsEvents_0)] : []))",
    );
    expect(code).toContain("const _wsEvents_1 = payload.events;");
    expect(code).toContain(
      "for (const _wsEv of (Array.isArray(_wsEvents_1) ? _wsEvents_1 : _wsEvents_1 != null ? [String(_wsEvents_1)] : []))",
    );
  });

  it("renders WebSocket delivery when eventNames, rooms, and exceptRooms contain string[] accessors", () => {
    const step: PipelineStep = {
      id: "step-push-mixed-arrays",
      name: "wsMixedArrays",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "WEBSOCKET",
      clientDeliverySocketIo: {
        scope: "io",
        action: "emit",
        eventNames: ["order.created", "body.events"],
        rooms: ["global", "body.roomIds"],
        exceptRooms: ["body.mutedRooms"],
      },
      inputBindings: [
        {
          argName: "payload",
          source: { kind: "req_body", field: "" },
        },
      ],
    };

    const lines = renderPipelineStep(step, {
      bodyVar: "payload",
      priorOutputs: new Map(),
    });

    const code = lines.join("\n");
    expect(code).toContain('wsBroadcast("order.created", payload, "global"');
    expect(code).toContain("const _wsEvents_1 = payload.events;");
    expect(code).toContain("rooms: [\"global\", ...(Array.isArray(payload.roomIds) ? payload.roomIds : payload.roomIds != null ? [String(payload.roomIds)] : [])]");
    expect(code).toContain("exceptRooms: [...(Array.isArray(payload.mutedRooms) ? payload.mutedRooms : payload.mutedRooms != null ? [String(payload.mutedRooms)] : [])]");
  });

  it("renders per-event delivery flags and acknowledgements when eventDeliveryOptions is configured", () => {
    const step: PipelineStep = {
      id: "step-push-per-event-flags",
      name: "wsPerEventFlags",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "WEBSOCKET",
      clientDeliverySocketIo: {
        scope: "io",
        action: "emit",
        eventNames: ["cursor.move", "order.created"],
        eventDeliveryOptions: {
          "cursor.move": {
            volatile: true,
            compress: false,
          },
          "order.created": {
            localOnly: true,
            timeoutMs: 5000,
            ack: {
              enabled: true,
              mode: "emitWithAck",
              resultVariable: "orderAck",
            },
          },
        },
      },
      inputBindings: [
        {
          argName: "payload",
          source: { kind: "req_body", field: "" },
        },
      ],
    };

    const lines = renderPipelineStep(step, {
      bodyVar: "payload",
      priorOutputs: new Map(),
    });

    const code = lines.join("\n");
    expect(code).toContain(
      'wsBroadcast("cursor.move", payload, undefined, { scope: "io", action: "emit", volatile: true, compress: false });',
    );
    expect(code).toContain(
      'wsBroadcast("order.created", payload, undefined, { scope: "io", action: "emitWithAck", localOnly: true, timeoutMs: 5000, ack: {"enabled":true,"mode":"emitWithAck","resultVariable":"orderAck"} });',
    );
  });

  it("renders per-room delivery flags and acknowledgements overriding event/step defaults", () => {
    const step: PipelineStep = {
      id: "step-push-per-room-flags",
      name: "wsPerRoomFlags",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "WEBSOCKET",
      clientDeliverySocketIo: {
        scope: "io",
        action: "emit",
        eventNames: ["order.updated"],
        eventDeliveryOptions: {
          "order.updated": {
            volatile: true,
          },
        },
        rooms: ["room:admins", "room:viewers"],
        roomDeliveryOptions: {
          "room:admins": {
            volatile: false,
            timeoutMs: 5000,
            ack: {
              enabled: true,
              mode: "emitWithAck",
              resultVariable: "adminAck",
            },
          },
          "room:viewers": {
            compress: false,
          },
        },
      },
      inputBindings: [
        {
          argName: "payload",
          source: { kind: "req_body", field: "" },
        },
      ],
    };

    const lines = renderPipelineStep(step, {
      bodyVar: "payload",
      priorOutputs: new Map(),
    });

    const code = lines.join("\n");
    expect(code).toContain(
      'wsBroadcast("order.updated", payload, "room:admins", { scope: "io", action: "emitWithAck", rooms: ["room:admins"], timeoutMs: 5000, ack: {"enabled":true,"mode":"emitWithAck","resultVariable":"adminAck"} });',
    );
    expect(code).toContain(
      'wsBroadcast("order.updated", payload, "room:viewers", { scope: "io", action: "emit", rooms: ["room:viewers"], volatile: true, compress: false });',
    );
  });

  it("renders API_PUSH webhook delivery targeting a canvas server node and endpoint", () => {
    const step: PipelineStep = {
      id: "step-push-server-webhook",
      name: "pushToBillingServer",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "API_PUSH",
      clientDeliveryTargetType: "server",
      clientDeliveryTargetServerId: "svc-billing",
      clientDeliveryTargetEndpointId: "ep-webhook",
      clientDeliveryWebhookMethod: "POST",
      inputBindings: [
        {
          argName: "payload",
          source: { kind: "req_body", field: "" },
        },
      ],
    };

    const lines = renderPipelineStep(step, {
      bodyVar: "payload",
      priorOutputs: new Map(),
      allNodes: [
        {
          id: "svc-billing",
          type: "service",
          position: { x: 0, y: 0 },
          data: {
            label: "Billing Service",
            port: "4002",
            endpoints: [
              {
                id: "ep-webhook",
                name: "Order Webhook",
                type: "POST",
                path: "/webhooks/orders",
              },
            ],
          },
        } as any,
      ],
    });

    const code = lines.join("\n");
    expect(code).toContain("// --- Push to Client via Outbound Webhook (Target Server: Billing Service) ---");
    expect(code).toContain('await fetch("http://localhost:4002/webhooks/orders", {');
    expect(code).toContain('method: "POST",');
  });

  it("renders SSE delivery with server target comment when targeting a worker server", () => {
    const step: PipelineStep = {
      id: "step-push-worker-sse",
      name: "pushToWorker",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "SSE",
      clientDeliveryTargetType: "server",
      clientDeliveryTargetServerId: "worker-indexer",
      clientDeliveryEventName: "index.requested",
      inputBindings: [
        {
          argName: "payload",
          source: { kind: "req_body", field: "" },
        },
      ],
    };

    const lines = renderPipelineStep(step, {
      bodyVar: "payload",
      priorOutputs: new Map(),
      allNodes: [
        {
          id: "worker-indexer",
          type: "worker",
          position: { x: 0, y: 0 },
          data: { label: "Search Indexer Worker" },
        } as any,
      ],
    });

    const code = lines.join("\n");
    expect(code).toContain("// --- Push to Client via Server-Sent Events (SSE) (Target Server: Search Indexer Worker) ---");
    expect(code).toContain('sseBroadcast("index.requested", payload);');
  });

  it("renders per-event exceptRooms when configured in eventDeliveryOptions", () => {
    const step: PipelineStep = {
      id: "step-ws-per-event-except",
      name: "pushWsPerEventExcept",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "WEBSOCKET",
      clientDeliverySocketIo: {
        scope: "io",
        action: "emit",
        eventNames: ["order.created", "audit.logged"],
        eventDeliveryOptions: {
          "order.created": { exceptRooms: ["muted"] },
          "audit.logged": { exceptRooms: ["guests", "bots"] },
        },
      },
      inputBindings: [
        {
          argName: "payload",
          source: { kind: "req_body", field: "" },
        },
      ],
    };

    const lines = renderPipelineStep(step, {
      bodyVar: "payload",
      priorOutputs: new Map(),
    });
    const code = lines.join("\n");
    expect(code).toContain(
      'wsBroadcast("order.created", payload, undefined, { scope: "io", action: "emit", exceptRooms: ["muted"] });',
    );
    expect(code).toContain(
      'wsBroadcast("audit.logged", payload, undefined, { scope: "io", action: "emit", exceptRooms: ["guests", "bots"] });',
    );
  });

  it("renders per-room exceptRooms with room -> event -> step override precedence", () => {
    const step: PipelineStep = {
      id: "step-ws-per-room-except",
      name: "pushWsPerRoomExcept",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "WEBSOCKET",
      clientDeliverySocketIo: {
        scope: "io",
        action: "emit",
        eventNames: ["order.updated"],
        rooms: ["room:admins", "room:viewers"],
        exceptRooms: ["muted"],
        roomDeliveryOptions: {
          "room:admins": { exceptRooms: ["suspended"] },
          "room:viewers": { exceptRooms: [] },
        },
      },
      inputBindings: [
        {
          argName: "payload",
          source: { kind: "req_body", field: "" },
        },
      ],
    };

    const lines = renderPipelineStep(step, {
      bodyVar: "payload",
      priorOutputs: new Map(),
    });
    const code = lines.join("\n");
    expect(code).toContain(
      'wsBroadcast("order.updated", payload, "room:admins", { scope: "io", action: "emit", rooms: ["room:admins"], exceptRooms: ["suspended"] });',
    );
    expect(code).toContain(
      'wsBroadcast("order.updated", payload, "room:viewers", { scope: "io", action: "emit", rooms: ["room:viewers"] });',
    );
  });

  it("renders per-event and per-room namespace overrides with room -> event -> step precedence", () => {
    const step: PipelineStep = {
      id: "step-ws-per-ns",
      name: "pushWsPerNamespace",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "WEBSOCKET",
      clientDeliverySocketIo: {
        scope: "io",
        action: "emit",
        namespace: "/default",
        eventNames: ["order.created", "audit.logged"],
        rooms: ["room:public", "room:ops"],
        eventDeliveryOptions: {
          "audit.logged": { namespace: "/audit" },
        },
        roomDeliveryOptions: {
          "room:ops": { namespace: "/admin" },
        },
      },
      inputBindings: [
        {
          argName: "payload",
          source: { kind: "req_body", field: "" },
        },
      ],
    };

    const lines = renderPipelineStep(step, {
      bodyVar: "payload",
      priorOutputs: new Map(),
    });
    const code = lines.join("\n");
    expect(code).toContain(
      'wsBroadcast("order.created", payload, "room:public", { scope: "io", action: "emit", namespace: "/default", rooms: ["room:public"] });',
    );
    expect(code).toContain(
      'wsBroadcast("order.created", payload, "room:ops", { scope: "io", action: "emit", namespace: "/admin", rooms: ["room:ops"] });',
    );
    expect(code).toContain(
      'wsBroadcast("audit.logged", payload, "room:public", { scope: "io", action: "emit", namespace: "/audit", rooms: ["room:public"] });',
    );
    expect(code).toContain(
      'wsBroadcast("audit.logged", payload, "room:ops", { scope: "io", action: "emit", namespace: "/admin", rooms: ["room:ops"] });',
    );
  });
});
