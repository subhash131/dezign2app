import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import type {
  BackendEdge,
  BackendNode,
  Endpoint,
  PipelineStepDraft,
  WebSocketEmitterItem,
  WebSocketListenerItem,
} from "@workspace/canvas/types";
import {
  getWebSocketEmitterValidationIssues,
  getWebSocketListenerValidationIssues,
} from "../webSocketValidation";
import {
  getEndpointPipelineValidationIssues,
  isEndpointPipelineUnconfigured,
} from "../endpointValidation";
import { useCanvasStepSync } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/pipeline-step-editor/useCanvasStepSync";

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

  describe("connected WebSocket emitter validation parity", () => {
    function makeScenario(requestBodyFields: Array<{ id: string; name: string; type: string; required: boolean }>) {
      const serviceNode: BackendNode = {
        id: "svc-1",
        type: "service",
        position: { x: 0, y: 0 },
        fractionalIndex: "a0",
        data: { label: "ChatService" },
      };
      const wsNode: BackendNode = {
        id: "ws-1",
        type: "websocket",
        position: { x: 300, y: 0 },
        fractionalIndex: "a1",
        data: {
          label: "ChatWS",
          engine: "socket.io",
          emitters: [
            {
              id: "em-msg-new",
              name: "message.new",
              action: "emit",
              payloadSchema: {
                id: "ps-msg-new",
                fields: [
                  { id: "f1", name: "id", type: "string", required: true },
                  { id: "f2", name: "channelId", type: "string", required: true },
                  { id: "f3", name: "senderId", type: "string", required: true },
                  { id: "f4", name: "parentMessageId", type: "string", required: true },
                  { id: "f5", name: "content", type: "string", required: true },
                  { id: "f6", name: "createdAt", type: "string", required: true },
                ],
              },
            },
          ],
          listeners: [],
          clientEmitters: [],
          clientListeners: [],
        },
      };
      const endpoint: Endpoint = {
        id: "ep-channels",
        name: "/api/channels",
        type: "POST",
        requestBody: {
          id: "rb-ep-channels",
          fields: requestBodyFields,
        },
        pipelineSteps: [],
      };
      const edge: BackendEdge = {
        id: "edge-ep-ws",
        type: "connection",
        fractionalIndex: "a0",
        source: serviceNode.id,
        sourceHandle: `endpoint-left-out-${endpoint.id}`,
        target: wsNode.id,
        targetHandle: "ws-emit-in-em-msg-new",
      };
      return {
        serviceNode,
        wsNode,
        endpoint,
        allNodes: [serviceNode, wsNode],
        allEdges: [edge],
      };
    }

    it("reports identical errors and count before and after sidebar sync when no websocket_emit step is saved", () => {
      const { serviceNode, endpoint, allNodes, allEdges } = makeScenario([
        { id: "rb-1", name: "name", type: "string", required: true },
      ]);

      // Before sidebar sync (no websocket_emit step exists on endpoint)
      const unconfiguredBefore = isEndpointPipelineUnconfigured(
        endpoint,
        serviceNode.id,
        allNodes,
        allEdges,
      );
      const issuesBefore = getEndpointPipelineValidationIssues(
        endpoint,
        serviceNode.id,
        allNodes,
        allEdges,
      );

      // Validation must not mutate/save steps onto the endpoint
      expect(endpoint.pipelineSteps).toEqual([]);
      expect(unconfiguredBefore).toBe(true);
      expect(issuesBefore).toHaveLength(6);
      expect(issuesBefore).toEqual([
        'id: Field "id" is not declared in Request Body.',
        'channelId: Field "channelId" is not declared in Request Body.',
        'senderId: Field "senderId" is not declared in Request Body.',
        'parentMessageId: Field "parentMessageId" is not declared in Request Body.',
        'content: Field "content" is not declared in Request Body.',
        'createdAt: Field "createdAt" is not declared in Request Body.',
      ]);

      // Simulate sidebar opening and running useCanvasStepSync
      let syncedSteps: PipelineStepDraft[] = [];
      renderHook(() =>
        useCanvasStepSync({
          steps: endpoint.pipelineSteps || [],
          executableSteps: endpoint.pipelineSteps || [],
          onChange: (next) => {
            syncedSteps = next;
          },
          targetId: endpoint.id,
          serviceNodeId: serviceNode.id,
          endpoint,
          allNodes,
          allEdges,
          isConsumer: false,
        }),
      );

      expect(syncedSteps.some((s) => s.type === "websocket_emit")).toBe(true);

      const syncedEndpoint: Endpoint = {
        ...endpoint,
        pipelineSteps: syncedSteps,
      };
      const unconfiguredAfter = isEndpointPipelineUnconfigured(
        syncedEndpoint,
        serviceNode.id,
        allNodes,
        allEdges,
      );
      const issuesAfter = getEndpointPipelineValidationIssues(
        syncedEndpoint,
        serviceNode.id,
        allNodes,
        allEdges,
      );

      expect(unconfiguredAfter).toBe(unconfiguredBefore);
      expect(issuesAfter).toEqual(issuesBefore);
    });

    it("reports no errors before or after sidebar sync when all emitter fields are declared in Request Body", () => {
      const { serviceNode, endpoint, allNodes, allEdges } = makeScenario([
        { id: "rb-1", name: "id", type: "string", required: true },
        { id: "rb-2", name: "channelId", type: "string", required: true },
        { id: "rb-3", name: "senderId", type: "string", required: true },
        { id: "rb-4", name: "parentMessageId", type: "string", required: true },
        { id: "rb-5", name: "content", type: "string", required: true },
        { id: "rb-6", name: "createdAt", type: "string", required: true },
      ]);

      expect(
        isEndpointPipelineUnconfigured(endpoint, serviceNode.id, allNodes, allEdges),
      ).toBe(false);
      expect(
        getEndpointPipelineValidationIssues(endpoint, serviceNode.id, allNodes, allEdges),
      ).toEqual([]);

      let syncedSteps: PipelineStepDraft[] = [];
      renderHook(() =>
        useCanvasStepSync({
          steps: endpoint.pipelineSteps || [],
          executableSteps: endpoint.pipelineSteps || [],
          onChange: (next) => {
            syncedSteps = next;
          },
          targetId: endpoint.id,
          serviceNodeId: serviceNode.id,
          endpoint,
          allNodes,
          allEdges,
          isConsumer: false,
        }),
      );

      const syncedEndpoint: Endpoint = {
        ...endpoint,
        pipelineSteps: syncedSteps,
      };
      expect(
        isEndpointPipelineUnconfigured(syncedEndpoint, serviceNode.id, allNodes, allEdges),
      ).toBe(false);
      expect(
        getEndpointPipelineValidationIssues(syncedEndpoint, serviceNode.id, allNodes, allEdges),
      ).toEqual([]);
    });
  });
});
