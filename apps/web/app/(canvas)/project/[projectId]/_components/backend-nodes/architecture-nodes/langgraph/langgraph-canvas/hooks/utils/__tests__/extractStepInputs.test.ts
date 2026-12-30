import { describe, it, expect } from "vitest";
import type {
  BackendNode,
  EndpointWithNode,
  EventWithNode,
} from "@workspace/canvas";
import { extractConfiguredStepInputs } from "../extractStepInputs";

describe("extractConfiguredStepInputs", () => {
  it("extracts messages config (single turn + systemPrompt + aiMessage), bindings, and threadIdSource from endpoints", () => {
    const serviceNode: BackendNode = {
      id: "srv-1",
      type: "service",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "Chat Service" },
    };

    const endpoints: EndpointWithNode[] = [
      {
        id: "ep-chat",
        nodeId: "srv-1",
        name: "/api/chat",
        type: "POST",
        requestBody: {
          id: "req-1",
          fields: [
            { id: "f1", name: "prompt", key: "prompt", type: "string", required: true },
            { id: "f2", name: "systemPrompt", key: "systemPrompt", type: "string", required: false },
            { id: "f3", name: "extraUnused", key: "extraUnused", type: "string", required: false },
          ],
        },
        pipelineSteps: [
          {
            id: "step-lg",
            name: "Support Agent",
            type: "langgraph_invoke",
            langGraphTargetNodeId: "lg-1",
            langGraphThreadIdSource: "body.thread_id",
            langGraphMessagesConfig: {
              mode: "single",
              userMessageSource: "body.prompt",
              systemMessageSource: "body.systemPrompt",
              aiMessageSource: "body.aiDraft",
            },
            langGraphStateMapping: {
              messages: "body.prompt",
              tone: "headers.x-tone",
            },
            inputBindings: [
              { argName: "userId", source: { kind: "auth", field: "id" } },
              { argName: "chatId", source: { kind: "req_params", field: "id" } },
            ],
          },
        ],
      },
      {
        id: "ep-history",
        nodeId: "srv-1",
        name: "/api/chat/:threadId/history",
        type: "GET",
        pipelineSteps: [
          {
            id: "step-hist",
            name: "Support Agent History",
            type: "langgraph_invoke",
            langGraphAction: "history",
            langGraphTargetNodeId: "lg-1",
            langGraphThreadIdSource: "params.threadId",
          },
        ],
      },
    ];

    const result = extractConfiguredStepInputs({
      nodeId: "lg-1",
      nodeLabel: "Support Agent",
      allEdges: [],
      allEndpoints: endpoints,
      allEvents: [],
      allNodes: [serviceNode],
    });

    // History endpoint must NOT be treated as an invoke input caller
    expect(result.connectedCallers).toEqual([
      {
        id: "ep-chat",
        kind: "endpoint",
        label: "/api/chat",
        method: "POST",
        sourceNodeLabel: "Chat Service",
        threadIdSource: "body.thread_id",
        messagesMode: "single",
      },
    ]);

    const keys = result.suggestedParams.map((p) => p.key);
    expect(keys).toContain("prompt");
    expect(keys).toContain("systemPrompt");
    expect(keys).toContain("aiDraft");
    expect(keys).toContain("id");
    expect(keys).toContain("chatId"); // collision disambiguated via fallback argName
    expect(keys).toContain("x-tone");
    expect(keys).not.toContain("extraUnused");
    expect(keys).not.toContain("thread_id");

    const promptParam = result.suggestedParams.find((p) => p.key === "prompt");
    expect(promptParam).toEqual(
      expect.objectContaining({
        targetStateChannel: "messages",
        sourceAccessor: "body.prompt",
        transitionHint: "as_human_message",
        messageRole: "human",
      }),
    );

    const sysParam = result.suggestedParams.find((p) => p.key === "systemPrompt");
    expect(sysParam).toEqual(
      expect.objectContaining({
        targetStateChannel: "messages",
        sourceAccessor: "body.systemPrompt",
        messageRole: "system",
      }),
    );

    const toneParam = result.suggestedParams.find((p) => p.key === "x-tone");
    expect(toneParam).toEqual(
      expect.objectContaining({
        targetStateChannel: "tone",
        sourceAccessor: "headers.x-tone",
      }),
    );
  });

  it("extracts inputs from bulk messages mode, nested condition steps, consumed events, and websocket listeners", () => {
    const wsNode: BackendNode = {
      id: "ws-1",
      type: "websocket",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "Chat Socket",
        listeners: [
          {
            id: "ws-l1",
            name: "chat:send",
            eventName: "chat:send",
            payloadSchema: {
              id: "ws-schema-1",
              fields: [
                { id: "w1", name: "messages", key: "messages", type: "array", required: true },
              ],
            },
            pipelineSteps: [
              {
                id: "step-ws-lg",
                name: "Support Agent",
                type: "langgraph_invoke",
                langGraphTargetNodeId: "lg-1",
                langGraphThreadIdSource: "ws.socketId",
                langGraphMessagesConfig: {
                  mode: "bulk",
                  bulkMessagesSource: "body.messages",
                },
              },
            ],
          },
        ],
      },
    };

    const events: EventWithNode[] = [
      {
        id: "ev-1",
        nodeId: "srv-1",
        name: "ticket.created",
        variant: "consume",
        pipelineSteps: [
          {
            id: "cond-1",
            name: "If urgent",
            type: "condition",
            thenSteps: [
              {
                id: "step-ev-lg",
                name: "Support Agent",
                type: "langgraph_invoke",
                langGraphTargetNodeId: "lg-1",
                inputBindings: [
                  { argName: "ticketSummary", source: { kind: "req_body", field: "summary" } },
                ],
              },
            ],
          },
        ],
      },
    ];

    const result = extractConfiguredStepInputs({
      nodeId: "lg-1",
      nodeLabel: "Support Agent",
      allEdges: [],
      allEndpoints: [],
      allEvents: events,
      allNodes: [wsNode],
    });

    expect(result.connectedCallers).toHaveLength(2);
    expect(result.connectedCallers.map((c) => c.method)).toEqual(["EVENT", "WS"]);

    const summaryParam = result.suggestedParams.find((p) => p.key === "summary");
    expect(summaryParam?.targetStateChannel).toBe("ticketSummary");

    const bulkParam = result.suggestedParams.find((p) => p.key === "messages");
    expect(bulkParam).toEqual(
      expect.objectContaining({
        type: "messages",
        targetStateChannel: "messages",
        transitionHint: "direct",
      }),
    );
  });

  it("ignores disabled steps", () => {
    const endpoints: EndpointWithNode[] = [
      {
        id: "ep-1",
        nodeId: "srv-1",
        name: "/api/disabled",
        type: "POST",
        pipelineSteps: [
          {
            id: "step-off",
            name: "Disabled Step",
            type: "langgraph_invoke",
            enabled: false,
            langGraphTargetNodeId: "lg-1",
            langGraphStateMapping: { messages: "body.secretField" },
          },
        ],
      },
    ];

    const result = extractConfiguredStepInputs({
      nodeId: "lg-1",
      allEdges: [],
      allEndpoints: endpoints,
    });

    expect(result.connectedCallers).toHaveLength(0);
    expect(result.suggestedParams).toHaveLength(0);
  });
});
