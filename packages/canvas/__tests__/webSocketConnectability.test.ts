import { describe, expect, it } from "vitest";
import { classifyHandle } from "../utils";
import { isValidConnection } from "../validators";
import {
  getWsClientEmitInHandle,
  getWsClientEmitOutHandle,
  getWsClientListenInHandle,
  getWsClientListenOutHandle,
  getWsEmitInHandle,
  getWsEmitOutHandle,
  getWsListenInHandle,
  getWsListenOutHandle,
} from "../handles";

describe("WebSocketNode 4-section handle classification and connectability", () => {
  it("classifies server and client emitter/consumer handles accurately", () => {
    expect(classifyHandle("websocket", getWsEmitInHandle("e1"), "target")).toBe(
      "ws-emit-in",
    );
    expect(classifyHandle("websocket", getWsEmitOutHandle("e1"), "source")).toBe(
      "ws-emit-out",
    );
    expect(
      classifyHandle("websocket", getWsListenInHandle("l1"), "target"),
    ).toBe("ws-listen-in");
    expect(
      classifyHandle("websocket", getWsListenOutHandle("l1"), "source"),
    ).toBe("ws-listen-out");
    expect(
      classifyHandle("websocket", getWsClientEmitInHandle("ce1"), "target"),
    ).toBe("ws-client-emit-in");
    expect(
      classifyHandle("websocket", getWsClientEmitOutHandle("ce1"), "source"),
    ).toBe("ws-client-emit-out");
    expect(
      classifyHandle("websocket", getWsClientListenInHandle("cl1"), "target"),
    ).toBe("ws-client-listen-in");
    expect(
      classifyHandle("websocket", getWsClientListenOutHandle("cl1"), "source"),
    ).toBe("ws-client-listen-out");
  });

  it("validates server emitter -> client consumer and client emitter -> server consumer mappings", () => {
    const srvToCli = isValidConnection(
      "websocket",
      "ws-emit-out-e1",
      "websocket",
      "ws-client-listen-in-cl1",
    );
    expect(srvToCli.valid).toBe(true);

    const cliToSrv = isValidConnection(
      "websocket",
      "ws-client-emit-out-ce1",
      "websocket",
      "ws-listen-in-l1",
    );
    expect(cliToSrv.valid).toBe(true);
  });

  it("validates client consumer outputs to WebPage, Service, and Store targets", () => {
    expect(
      isValidConnection(
        "websocket",
        "ws-client-listen-out-cl1",
        "webPage",
        "rtc-in-1",
      ).valid,
    ).toBe(true);
    expect(
      isValidConnection(
        "websocket",
        "ws-client-listen-out-cl1",
        "webPage",
        "ws-client-listen-in-wscl-1",
      ).valid,
    ).toBe(true);
    expect(
      isValidConnection(
        "websocket",
        "ws-client-listen-out-cl1",
        "webPage",
        "page-in",
      ).valid,
    ).toBe(true);
    expect(
      isValidConnection(
        "websocket",
        "ws-client-listen-out-cl1",
        "service",
        "ws-listen-in-wsl-1",
      ).valid,
    ).toBe(true);
    expect(
      isValidConnection(
        "websocket",
        "ws-listen-out-l1",
        "service",
        "ws-listen-in-wsl-1",
      ).valid,
    ).toBe(true);
    expect(
      isValidConnection(
        "webPage",
        "ws-client-listen-out-wscl-1",
        "websocket",
        "ws-client-listen-in-cl1",
      ).valid,
    ).toBe(true);
    expect(
      isValidConnection(
        "websocket",
        "ws-client-listen-out-cl1",
        "state_store",
        "store-in",
      ).valid,
    ).toBe(true);
  });

  it("validates PipelineStepEditor hanging nodes and operations to/from server and client listeners", () => {
    const listenerTargets = [
      "ws-listen-in-l1",
      "ws-client-listen-in-cl1",
    ] as const;
    const incomingSources: Array<[Parameters<typeof isValidConnection>[0], string]> = [
      ["db_ref", "func-out-createUser"],
      ["redis-cache", "database-source"],
      ["storage_operation_ref", "func-out-uploadObject"],
      ["transformer", "transformer-out"],
      ["transformer_ref", "transformer-out"],
      ["langgraph", "langgraph-out"],
      ["email", "email-out-template-t1"],
      ["payments", "payments-out-product-p1"],
    ];

    for (const targetHandle of listenerTargets) {
      for (const [sourceType, sourceHandle] of incomingSources) {
        const res = isValidConnection(
          sourceType,
          sourceHandle,
          "websocket",
          targetHandle,
        );
        expect(res.valid).toBe(true);
      }
    }

    const listenerSources = [
      "ws-listen-out-l1",
      "ws-client-listen-out-cl1",
    ] as const;
    const outgoingTargets: Array<[Parameters<typeof isValidConnection>[2], string]> = [
      ["page_ref", "page-ref-in"],
      ["webPage", "page-in"],
      ["service", "endpoint-in-ep1"],
      ["websocket", "ws-emit-in-em1"],
      ["websocket", "ws-node-in"],
    ];

    for (const sourceHandle of listenerSources) {
      for (const [targetType, targetHandle] of outgoingTargets) {
        const res = isValidConnection(
          "websocket",
          sourceHandle,
          targetType,
          targetHandle,
        );
        expect(res.valid).toBe(true);
      }
    }
  });

  it("classifies Service left-side output handles and validates them to WebSocket server emitters", () => {
    expect(classifyHandle("service", "endpoint-left-out-ep1", "source")).toBe(
      "endpoint-out",
    );
    expect(classifyHandle("service", "ws-out-step1", "source")).toBe(
      "endpoint-out",
    );
    expect(
      isValidConnection("service", "endpoint-left-out-ep1", "websocket", "ws-emit-in-em1").valid,
    ).toBe(true);
    expect(
      isValidConnection("service", "ws-out-step1", "websocket", "ws-emit-in-em1").valid,
    ).toBe(true);
    expect(
      isValidConnection("service", "endpoint-left-out-ep1", "websocket", "ws-node-in").valid,
    ).toBe(true);
  });
});
