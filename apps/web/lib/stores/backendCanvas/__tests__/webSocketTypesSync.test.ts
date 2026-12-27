import { describe, expect, it } from "vitest";
import { BackendNode, BackendEdge } from "@/types/canvas";
import {
  buildWebSocketTypesNodeAndEdge,
  convertWebSocketToCustomTypes,
  isNodeDerivedFromWebSocket,
} from "../node/webSocketTypesSync";

describe("webSocketTypesSync", () => {
  const wsNode: BackendNode = {
    id: "ws-1",
    type: "websocket",
    position: { x: 400, y: 120 },
    fractionalIndex: "a1",
    data: {
      label: "SlackRealtime",
      emitters: [
        {
          id: "em-1",
          name: "message.new",
          payloadSchema: {
            id: "ps-1",
            fields: [
              { id: "f1", name: "id", type: "string", required: true },
              { id: "f2", name: "channelId", type: "string", required: true },
              { id: "f3", name: "metadata", type: "object", required: false },
            ],
          },
        },
      ],
      clientEmitters: [
        {
          id: "cem-1",
          name: "typing.start",
          payloadSchema: {
            id: "ps-2",
            fields: [
              { id: "f4", name: "channelId", type: "string", required: true },
            ],
          },
        },
      ],
      listeners: [
        {
          id: "ls-1",
          name: "channel.join",
          payloadSchema: {
            id: "ps-3",
            fields: [
              { id: "f5", name: "channelId", type: "string", required: true },
            ],
          },
        },
      ],
    },
  };

  it("generates concrete type aliases without any or unknown", () => {
    const types = convertWebSocketToCustomTypes(wsNode);
    expect(types.map((t) => t.name)).toEqual([
      "EmitMessageNewPayload",
      "EmitTypingStartPayload",
      "ChannelJoinEventPayload",
    ]);

    for (const t of types) {
      expect(t.kind).toBe("type");
      for (const f of t.fields || []) {
        expect(f.type).not.toBe("any");
        expect(f.type).not.toBe("unknown");
      }
    }

    const msgType = types.find((t) => t.name === "EmitMessageNewPayload");
    expect(msgType?.fields).toEqual([
      { id: "f1", name: "id", type: "string", required: true, isArray: false },
      { id: "f2", name: "channelId", type: "string", required: true, isArray: false },
      {
        id: "f3",
        name: "metadata",
        type: "Record<string, string | number | boolean>",
        required: false,
        isArray: false,
      },
    ]);
  });

  it("builds and updates companion TypesNode and type-reference edge", () => {
    const initial = buildWebSocketTypesNodeAndEdge(wsNode, [wsNode], []);
    expect(initial.isExistingNode).toBe(false);
    expect(initial.typesNode.type).toBe("types");
    expect(isNodeDerivedFromWebSocket(initial.typesNode, "ws-1")).toBe(true);
    expect(initial.typesEdge).toMatchObject({
      source: initial.typesNode.id,
      sourceHandle: "types-out",
      target: "ws-1",
      targetHandle: "types-in",
      type: "type-reference",
    });

    const updatedWs: BackendNode = {
      ...wsNode,
      data: {
        ...wsNode.data,
        label: "SlackRealtimeV2",
      },
    };
    const updated = buildWebSocketTypesNodeAndEdge(
      updatedWs,
      [updatedWs, initial.typesNode],
      [initial.typesEdge],
    );
    expect(updated.isExistingNode).toBe(true);
    expect(updated.typesNode.data?.label).toBe("SlackRealtimeV2 Types");
  });
});
