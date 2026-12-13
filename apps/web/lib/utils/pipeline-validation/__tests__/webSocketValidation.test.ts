import { describe, expect, it } from "vitest";
import type {
  BackendNode,
  WebSocketEmitterItem,
  WebSocketListenerItem,
} from "@workspace/canvas/types";
import {
  getWebSocketEmitterValidationIssues,
  getWebSocketListenerValidationIssues,
} from "../webSocketValidation";

function makeWsNode(id = "ws-1"): BackendNode {
  return {
    id,
    type: "websocket",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "ChatWS",
      engine: "socket.io",
      emitters: [],
      listeners: [],
      clientEmitters: [],
      clientListeners: [],
    },
  };
}

describe("webSocketValidation", () => {
  describe("getWebSocketListenerValidationIssues", () => {
    it("returns no issues for a valid custom listener", () => {
      const listener: WebSocketListenerItem = {
        id: "wsl-1",
        name: "typing.start",
        listenerMode: "on",
      };
      expect(
        getWebSocketListenerValidationIssues(listener, {
          nodeId: "ws-1",
          role: "server",
          engine: "socket.io",
          allNodes: [makeWsNode()],
          allEdges: [],
          counterpartyEmitters: [],
        }),
      ).toEqual([]);
    });

    it("does not require event name for built-in lifecycle modes", () => {
      const listener: WebSocketListenerItem = {
        id: "wsl-conn",
        name: "",
        listenerMode: "connection",
      };
      expect(
        getWebSocketListenerValidationIssues(listener, {
          nodeId: "ws-1",
          role: "server",
          engine: "socket.io",
          allNodes: [makeWsNode()],
          allEdges: [],
        }),
      ).toEqual([]);
    });

    it("reports missing event name for custom listener modes", () => {
      const listener: WebSocketListenerItem = {
        id: "wsl-empty",
        name: "",
        listenerMode: "on",
      };
      expect(
        getWebSocketListenerValidationIssues(listener, {
          nodeId: "ws-1",
          role: "client",
          engine: "socket.io",
          allNodes: [makeWsNode()],
          allEdges: [],
        }),
      ).toContain("Listener event name is required.");
    });

    it("reports broken sourceEmitterId references", () => {
      const listener: WebSocketListenerItem = {
        id: "wsl-broken",
        name: "chat.message",
        listenerMode: "on",
        sourceEmitterId: "missing-emitter",
      };
      expect(
        getWebSocketListenerValidationIssues(listener, {
          nodeId: "ws-1",
          role: "client",
          engine: "socket.io",
          allNodes: [makeWsNode()],
          allEdges: [],
          counterpartyEmitters: [],
        }),
      ).toContain(
        "Referenced source emitter no longer exists on this WebSocket node.",
      );
    });

    it("reports unconfigured pipeline steps on a listener", () => {
      const listener: WebSocketListenerItem = {
        id: "wsl-pipe",
        name: "chat.send",
        listenerMode: "on",
        pipelineSteps: [
          {
            id: "step-1",
            name: "Emit broadcast",
            type: "websocket_emit",
            enabled: true,
            inputBindings: [],
          },
        ],
      };
      const issues = getWebSocketListenerValidationIssues(listener, {
        nodeId: "ws-1",
        role: "server",
        engine: "socket.io",
        allNodes: [makeWsNode()],
        allEdges: [],
      });
      expect(issues).toContain("Target WebSocket node is required.");
    });
  });

  describe("getWebSocketEmitterValidationIssues", () => {
    it("returns no issues for a valid emitter with a name", () => {
      const emitter: WebSocketEmitterItem = {
        id: "wse-1",
        name: "chat.message",
        action: "emit",
      };
      expect(
        getWebSocketEmitterValidationIssues(emitter, { role: "server" }),
      ).toEqual([]);
    });

    it("reports missing event name when name and eventNames are empty", () => {
      const emitter: WebSocketEmitterItem = {
        id: "wse-empty",
        name: "",
        action: "emit",
      };
      expect(
        getWebSocketEmitterValidationIssues(emitter, { role: "server" }),
      ).toContain("Event name is required.");
    });

    it("reports blank or empty socketIo.eventNames", () => {
      const emptyEvents: WebSocketEmitterItem = {
        id: "wse-1",
        name: "chat.message",
        socketIo: {
          scope: "io",
          action: "emit",
          eventNames: [],
        },
      };
      expect(
        getWebSocketEmitterValidationIssues(emptyEvents, { role: "server" }),
      ).toContain("Event name is required.");

      const blankEvent: WebSocketEmitterItem = {
        id: "wse-2",
        name: "chat.message",
        socketIo: {
          scope: "client",
          action: "emit",
          eventNames: ["   "],
        },
      };
      expect(
        getWebSocketEmitterValidationIssues(blankEvent, { role: "client" }),
      ).toContain("Event name cannot be blank.");
    });

    it("reports unconfigured payload bindings in socketIo.eventPayloads", () => {
      const emitter: WebSocketEmitterItem = {
        id: "wse-payload",
        name: "chat.message",
        socketIo: {
          scope: "io",
          action: "emit",
          eventNames: ["chat.message"],
          eventPayloads: {
            "chat.message": [
              {
                argName: "text",
                source: { kind: "inline", value: "" },
              },
            ],
          },
        },
      };
      expect(
        getWebSocketEmitterValidationIssues(emitter, { role: "server" }),
      ).toContain('Missing source mapping for "text".');
    });

    it("does not require event name for actions without needsEventName", () => {
      const emitter: WebSocketEmitterItem = {
        id: "wse-disc",
        name: "",
        action: "disconnectSockets",
      };
      expect(
        getWebSocketEmitterValidationIssues(emitter, { role: "server" }),
      ).toEqual([]);
    });
  });
});
