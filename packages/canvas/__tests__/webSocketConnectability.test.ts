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
        "page-in",
      ).valid,
    ).toBe(true);
    expect(
      isValidConnection(
        "websocket",
        "ws-client-listen-out-cl1",
        "service",
        "rtc-in-1",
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
});
