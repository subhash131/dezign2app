import { getFunctionName } from "convex/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WEBRTC_HANDLE_PREFIXES } from "@workspace/canvas";
import type { NodeLike } from "@workspace/types";
import { normalizePipelineStepItem } from "../tools/pipeline-steps/inputNormalization";
import { enrichEndpointPipelineSteps } from "../tools/pipelineStepConfig";
import { upsertWebRtcTool, upsertServiceWebRtcListenerTool } from "../tools/webrtc";
import { connectWebRtcEdgeTool } from "../tools/edges/webrtc";

interface MockRecord {
  [key: string]: string | number | boolean | object | undefined;
}

const mockStore = {
  nodes: new Map<string, MockRecord>(),
  edges: new Map<string, MockRecord>(),
};

vi.mock("convex/browser", () => {
  class MockConvexHttpClient {
    setAuth() {}
    async query(ref: Parameters<typeof getFunctionName>[0]) {
      const name = getFunctionName(ref);
      if (name === "canvas:getBackendElements") {
        return {
          nodes: Array.from(mockStore.nodes.values()),
          edges: Array.from(mockStore.edges.values()),
          endpoints: [],
          events: [],
          identityProviders: [],
          testCases: [],
        };
      }
      throw new Error(`Unexpected query in mock: ${name}`);
    }
    async mutation(
      ref: Parameters<typeof getFunctionName>[0],
      args: MockRecord,
    ) {
      const name = getFunctionName(ref);
      switch (name) {
        case "canvas:upsertBackendNode": {
          mockStore.nodes.set(String(args.nodeId), {
            nodeId: args.nodeId,
            type: args.type,
            position: args.position,
            data: args.data,
          });
          return null;
        }
        case "canvas:patchNodeData": {
          const existing = mockStore.nodes.get(String(args.nodeId));
          if (existing) {
            const prevData =
              existing.data && typeof existing.data === "object"
                ? existing.data
                : {};
            const patchData =
              args.patch && typeof args.patch === "object" ? args.patch : {};
            existing.data = { ...prevData, ...patchData };
          }
          return null;
        }
        case "canvas:upsertBackendEdge": {
          mockStore.edges.set(String(args.edgeId), {
            edgeId: args.edgeId,
            source: args.source,
            target: args.target,
            type: args.type,
            sourceHandle: args.sourceHandle,
            targetHandle: args.targetHandle,
            data: args.data,
          });
          return null;
        }
        default:
          return null;
      }
    }
  }
  return { ConvexHttpClient: MockConvexHttpClient };
});

describe("WebRtcNode and split realtime pipeline step system-design-engine integration", () => {
  beforeEach(() => {
    mockStore.nodes.clear();
    mockStore.edges.clear();
  });

  it("normalizes sse, websocket_emit, webrtc_emit, and webhook_push step types and maps legacy aliases to canonical types", () => {
    const sseStep = normalizePipelineStepItem({
      name: "Stream Token",
      type: "sse",
      clientDeliveryEventName: "token.chunk",
    });
    expect(sseStep).toMatchObject({ type: "sse", name: "Stream Token" });

    const rtcAlias = normalizePipelineStepItem({
      name: "Relay Offer",
      type: "webrtc",
      clientDeliveryEventName: "offer",
    });
    expect(rtcAlias).toMatchObject({ type: "webrtc_emit", name: "Relay Offer" });

    const webhookAlias = normalizePipelineStepItem({
      name: "Notify Webhook",
      type: "webhook",
      clientDeliveryWebhookUrl: "https://hooks.example.com/events",
    });
    expect(webhookAlias).toMatchObject({
      type: "webhook_push",
      name: "Notify Webhook",
    });
  });

  it("enriches webrtc_emit pipeline steps with WebRtcNode emitter references", () => {
    const nodes: NodeLike[] = [
      {
        id: "svc-1",
        type: "service",
        position: { x: 0, y: 0 },
        data: { label: "Signaling API" },
      },
      {
        id: "webrtc-1",
        type: "webrtc",
        position: { x: 120, y: 0 },
        data: {
          label: "Call Mesh",
          hostServiceNodeId: "svc-1",
          rtcEmitters: [{ id: "rtce-1", name: "offer", channelKind: "signaling" }],
          rtcListeners: [{ id: "rtcl-1", name: "answer", channelKind: "signaling" }],
        },
      },
    ];

    const enriched = enrichEndpointPipelineSteps(
      {
        type: "POST",
        name: "/calls/offer",
        pipelineSteps: [
          {
            name: "Send Offer",
            type: "webrtc_emit",
            clientDeliveryEventName: "offer",
          },
        ],
      },
      nodes,
      { serviceNode: nodes[0] },
    );

    expect(enriched.pipelineSteps?.[0]).toMatchObject({
      type: "webrtc_emit",
      webrtcNodeId: "webrtc-1",
      webrtcResourceId: "rtce-1",
      clientDeliveryEventName: "offer",
    });
  });

  it("validates upsert_webrtc and upsert_service_webrtc_listener tool schemas and normalizes alias step types", () => {
    const parsedRtc = upsertWebRtcTool.schema.safeParse({
      label: "Video Room",
      topology: "sfu",
      signalingTransport: "websocket",
      attachMode: "attach",
      rtcEmitters: [{ eventName: "offer", channelKind: "signaling" }],
      rtcListeners: [
        {
          eventName: "answer",
          listenerMode: "dataChannel",
          pipelineSteps: [
            {
              name: "Relay Answer",
              type: "webrtc",
              clientDeliveryEventName: "answer",
            },
          ],
        },
      ],
      rtcClientEmitters: [
        {
          name: "chat.data",
          channelKind: "data_channel",
          mediaCapabilities: { enableMic: true, enableCamera: true },
        },
      ],
    });
    expect(parsedRtc.success).toBe(true);
    if (parsedRtc.success) {
      expect(parsedRtc.data.rtcEmitters?.[0]?.name).toBe("offer");
      expect(parsedRtc.data.rtcListeners?.[0]?.name).toBe("answer");
      expect(parsedRtc.data.rtcListeners?.[0]?.listenerMode).toBe("datachannel");
      expect(parsedRtc.data.rtcListeners?.[0]?.pipelineSteps?.[0]?.type).toBe(
        "webrtc_emit",
      );
    }

    const parsedSvcListener = upsertServiceWebRtcListenerTool.schema.safeParse({
      serviceNodeId: "svc-1",
      name: "ice.candidate",
      listenerMode: "TRACK",
      webrtcNodeId: "webrtc-1",
      webrtcListenerId: "rtcl-1",
      pipelineSteps: [
        {
          name: "Push Ice",
          type: "webrtc",
          clientDeliveryEventName: "ice.candidate",
        },
      ],
    });
    expect(parsedSvcListener.success).toBe(true);
    if (parsedSvcListener.success) {
      expect(parsedSvcListener.data.listenerMode).toBe("track");
      expect(parsedSvcListener.data.pipelineSteps?.[0]?.type).toBe("webrtc_emit");
    }
  });

  it("validates connect_webrtc_edge handles against WebRtcNode sections and rejects service-out", async () => {
    mockStore.nodes.set("svc-1", {
      nodeId: "svc-1",
      type: "service",
      position: { x: 0, y: 0 },
      data: { label: "API" },
    });
    mockStore.nodes.set("webrtc-1", {
      nodeId: "webrtc-1",
      type: "webrtc",
      position: { x: 200, y: 0 },
      data: {
        label: "Call Mesh",
        rtcEmitters: [{ id: "rtce-1", name: "offer" }],
        rtcListeners: [{ id: "rtcl-1", name: "answer" }],
        rtcClientEmitters: [{ id: "rtcce-1", name: "chat.data" }],
        rtcClientListeners: [{ id: "rtccl-1", name: "track" }],
      },
    });

    const toolConfig = {
      configurable: {
        state: {
          projectId: "proj-1",
          convexUrl: "https://mock.convex.cloud",
          convexToken: "mock-token",
        },
      },
    };

    const serviceOutRes = JSON.parse(
      await connectWebRtcEdgeTool.invoke(
        {
          sourceNodeId: "svc-1",
          targetNodeId: "webrtc-1",
          sourceHandle: "service-out",
          targetHandle: WEBRTC_HANDLE_PREFIXES.NODE_IN,
        },
        toolConfig,
      ),
    );
    expect(serviceOutRes).toMatchObject({
      ok: false,
      error: "invalid_service_out_handle",
    });

    const missingEmitterRes = JSON.parse(
      await connectWebRtcEdgeTool.invoke(
        {
          sourceNodeId: "svc-1",
          targetNodeId: "webrtc-1",
          sourceHandle: "endpoint-out-ep-1",
          targetHandle: `${WEBRTC_HANDLE_PREFIXES.EMIT_IN}missing-id`,
        },
        toolConfig,
      ),
    );
    expect(missingEmitterRes).toMatchObject({
      ok: false,
      error: "missing_webrtc_item",
    });

    const validWireRes = JSON.parse(
      await connectWebRtcEdgeTool.invoke(
        {
          sourceNodeId: "svc-1",
          targetNodeId: "webrtc-1",
          sourceHandle: "endpoint-out-ep-1",
          targetHandle: `${WEBRTC_HANDLE_PREFIXES.EMIT_IN}rtce-1`,
        },
        toolConfig,
      ),
    );
    expect(validWireRes).toMatchObject({
      ok: true,
    });
    expect(mockStore.edges.size).toBeGreaterThan(0);
  });
});
