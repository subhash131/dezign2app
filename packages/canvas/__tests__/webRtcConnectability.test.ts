import { describe, expect, it } from "vitest";
import {
  classifyHandle,
  isSsePipelineStep,
  isWebhookPushPipelineStep,
  isWebRtcPipelineStep,
  isWebSocketPipelineStep,
} from "../utils";
import { isValidConnection } from "../validators";
import {
  getWebRtcClientEmitInHandle,
  getWebRtcClientEmitOutHandle,
  getWebRtcClientListenInHandle,
  getWebRtcClientListenOutHandle,
  getWebRtcEmitInHandle,
  getWebRtcEmitOutHandle,
  getWebRtcListenInHandle,
  getWebRtcListenOutHandle,
  getWebPageWebRtcListenerInHandle,
} from "../handles";
import { webRtcNodeDataSchema } from "../schemas";
import { isStepInputUnconfigured } from "../pipelineStepValidation";
import { resolveConnectionSideEffects } from "../effects/connectionEffects";
import type { BackendNode } from "../types";

describe("WebRtcNode 4-section handles, connectability, and realtime step validation", () => {
  it("classifies server and client WebRTC emitter/consumer handles accurately", () => {
    expect(classifyHandle("webrtc", getWebRtcEmitInHandle("e1"), "target")).toBe(
      "webrtc-emit-in",
    );
    expect(classifyHandle("webrtc", getWebRtcEmitOutHandle("e1"), "source")).toBe(
      "webrtc-emit-out",
    );
    expect(classifyHandle("webrtc", getWebRtcListenInHandle("l1"), "target")).toBe(
      "webrtc-listen-in",
    );
    expect(classifyHandle("webrtc", getWebRtcListenOutHandle("l1"), "source")).toBe(
      "webrtc-listen-out",
    );
    expect(
      classifyHandle("webrtc", getWebRtcClientEmitInHandle("ce1"), "target"),
    ).toBe("webrtc-client-emit-in");
    expect(
      classifyHandle("webrtc", getWebRtcClientEmitOutHandle("ce1"), "source"),
    ).toBe("webrtc-client-emit-out");
    expect(
      classifyHandle("webrtc", getWebRtcClientListenInHandle("cl1"), "target"),
    ).toBe("webrtc-client-listen-in");
    expect(
      classifyHandle("webrtc", getWebRtcClientListenOutHandle("cl1"), "source"),
    ).toBe("webrtc-client-listen-out");
  });

  it("validates endpoint/webpage/webrtc/service handle connections", () => {
    expect(
      isValidConnection("service", "endpoint-out-ep1", "webrtc", getWebRtcEmitInHandle("e1")).valid,
    ).toBe(true);
    expect(
      isValidConnection("webrtc", getWebRtcEmitOutHandle("e1"), "webrtc", getWebRtcClientListenInHandle("cl1")).valid,
    ).toBe(true);
    expect(
      isValidConnection("webrtc", getWebRtcClientEmitOutHandle("ce1"), "webrtc", getWebRtcListenInHandle("l1")).valid,
    ).toBe(true);
    expect(
      isValidConnection("webrtc", getWebRtcListenOutHandle("l1"), "service", "webrtc-listen-in-rtcl-rtc1-l1").valid,
    ).toBe(true);
    expect(
      isValidConnection("webPage", "events-act1", "webrtc", getWebRtcClientEmitInHandle("ce1")).valid,
    ).toBe(true);
    expect(
      isValidConnection("webrtc", getWebRtcClientListenOutHandle("cl1"), "webPage", getWebPageWebRtcListenerInHandle("wpl1")).valid,
    ).toBe(true);
  });

  it("validates WebRtcNode schema and applies WebPage connection effects", () => {
    const parsed = webRtcNodeDataSchema.safeParse({
      label: "MediaHub",
      topology: "sfu",
      signalingTransport: "websocket",
      attachMode: "attach",
      hostServiceNodeId: "svc-1",
      rtcServerConfig: {
        enabled: true,
        signalingTransport: "websocket",
        path: "/webrtc-signal",
        iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
      },
      rtcEmitters: [{ id: "rtce-1", name: "offer", channelKind: "signaling" }],
      rtcClientEmitters: [{ id: "rtcce-1", name: "peer:chat", channelKind: "data_channel" }],
    });
    expect(parsed.success).toBe(true);

    const nodes = [
      {
        id: "page-1",
        type: "webPage",
        position: { x: 0, y: 0 },
        fractionalIndex: "a0",
        data: {
          label: "/call",
          sections: [
            {
              id: "sec-1",
              name: "Controls",
              actions: [{ id: "act-1", name: "sendChat", event: "click", actionSteps: [] }],
            },
          ],
        },
      },
      {
        id: "rtc-1",
        type: "webrtc",
        position: { x: 300, y: 0 },
        fractionalIndex: "a1",
        data: parsed.success
          ? { ...parsed.data, label: parsed.data.label || "MediaHub" }
          : { label: "MediaHub" },
      },
    ];

    const effectRes = resolveConnectionSideEffects({
      nodes,
      edges: [],
      sourceNode: nodes[0]!,
      targetNode: nodes[1]!,
      sourceHandle: "events-act-1",
      targetHandle: getWebRtcClientEmitInHandle("rtcce-1"),
    });
    const updatedPage = effectRes.nodePatches.find((u) => u.nodeId === "page-1")?.dataPatch as Record<string, unknown>;
    expect(updatedPage?.webrtcEnabled).toBe(true);
    const updatedSections = updatedPage?.sections as Array<{ actions: Array<{ actionSteps: Array<{ type: string; webrtcNodeId?: string; webrtcEmitterId?: string }> }> }>;
    expect(updatedSections?.[0]?.actions?.[0]?.actionSteps?.[0]).toEqual(
      expect.objectContaining({
        type: "webrtc_emit",
        webrtcNodeId: "rtc-1",
        webrtcEmitterId: "rtcce-1",
      }),
    );
  });

  it("identifies split realtime step types and validates sse/webhook_push/webrtc_emit", () => {
    expect(isSsePipelineStep({ type: "sse" })).toBe(true);
    expect(isWebSocketPipelineStep({ type: "websocket_emit" })).toBe(true);
    expect(isWebRtcPipelineStep({ type: "webrtc_emit" })).toBe(true);
    expect(isWebhookPushPipelineStep({ type: "webhook_push" })).toBe(true);

    expect(isStepInputUnconfigured({ id: "1", type: "sse", name: "SSE" })).toBe(true);
    expect(
      isStepInputUnconfigured({
        id: "1",
        type: "sse",
        name: "SSE",
        clientDeliveryTargetPageId: "page-1",
        clientDeliveryEventName: "msg",
        inputBindings: [{ argName: "payload", source: { kind: "inline", value: "ok" } }],
      }),
    ).toBe(false);
    expect(isStepInputUnconfigured({ id: "2", type: "webhook_push", name: "WH" })).toBe(true);
    expect(
      isStepInputUnconfigured({
        id: "2",
        type: "webhook_push",
        name: "WH",
        clientDeliveryWebhookUrl: "https://example.com",
        inputBindings: [{ argName: "payload", source: { kind: "inline", value: "ok" } }],
      }),
    ).toBe(false);
    expect(isStepInputUnconfigured({ id: "3", type: "webrtc_emit", name: "RTC" })).toBe(true);
    expect(
      isStepInputUnconfigured({
        id: "3",
        type: "webrtc_emit",
        name: "RTC",
        webrtcNodeId: "rtc-1",
        webrtcResourceId: "rtce-1",
      }),
    ).toBe(false);
  });
});
