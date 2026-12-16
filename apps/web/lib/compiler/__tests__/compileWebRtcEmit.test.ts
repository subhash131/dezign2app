import { describe, expect, it } from "vitest";
import { compileServiceNode } from "../compileServiceNode";
import { compileWebPageNodes } from "../compileWebPageNode";
import { BackendEdge, BackendNode } from "@/types/canvas";
import { Endpoint } from "@workspace/canvas/types";

describe("sse, webhook_push, and webrtc_emit compilation", () => {
  const rtcNode: BackendNode = {
    id: "rtc-hub-1",
    type: "webrtc",
    position: { x: 400, y: 120 },
    fractionalIndex: "a1",
    data: {
      label: "VideoCallHub",
      topology: "sfu",
      signalingTransport: "websocket",
      attachMode: "attach",
      hostServiceNodeId: "svc-call",
      rtcServerConfig: {
        enabled: true,
        attachMode: "attach",
        signalingTransport: "websocket",
        path: "/webrtc-signal",
        iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
      },
      rtcEmitters: [
        {
          id: "rtce-offer",
          name: "offer",
          channelKind: "signaling",
          rooms: ["call-room"],
          payloadSchema: {
            id: "ps-rtc-srv",
            fields: [
              { id: "f1", name: "sdp", type: "string", required: true },
              { id: "f2", name: "roomId", type: "string", required: true },
            ],
          },
        },
      ],
      rtcClientEmitters: [
        {
          id: "rtcce-chat",
          name: "peer:chat",
          channelKind: "data_channel",
          dataChannelLabel: "chat",
          ordered: true,
          payloadSchema: {
            id: "ps-rtc-cli",
            fields: [{ id: "cf1", name: "text", type: "string", required: true }],
          },
        },
      ],
      rtcClientConfig: {
        enabled: true,
        autoConnect: true,
        peerRole: "peer",
        mediaMode: "audio-video",
        enableDataChannel: true,
        enableMic: true,
        enableSpeaker: true,
        enableCamera: true,
        enableRemoteVideo: true,
      },
    },
  };

  const serviceNode: BackendNode = {
    id: "svc-call",
    type: "service",
    position: { x: 100, y: 120 },
    fractionalIndex: "a0",
    data: {
      label: "CallService",
      techStack: "express",
      port: "8085",
      cors: true,
    },
  };

  const endpoints: (Endpoint & { nodeId: string })[] = [
    {
      id: "ep-offer",
      nodeId: "svc-call",
      type: "POST",
      name: "/call/offer",
      pipelineSteps: [
        {
          id: "st-rtc",
          name: "offer",
          type: "webrtc_emit",
          enabled: true,
          webrtcNodeId: "rtc-hub-1",
          webrtcResourceId: "rtce-offer",
          inputBindings: [
            { argName: "sdp", source: { kind: "req_body", field: "sdp" } },
            { argName: "roomId", source: { kind: "req_body", field: "roomId" } },
          ],
          outputVariable: "rtcOut",
        },
        {
          id: "st-sse",
          name: "Notify Stream",
          type: "sse",
          enabled: true,
          clientDeliveryEventName: "call.started",
          inputBindings: [{ argName: "roomId", source: { kind: "req_body", field: "roomId" } }],
          outputVariable: "sseOut",
        },
        {
          id: "st-wh",
          name: "Audit Webhook",
          type: "webhook_push",
          enabled: true,
          clientDeliveryWebhookUrl: "https://hooks.example.com/audit",
          clientDeliveryWebhookMethod: "POST",
          inputBindings: [{ argName: "roomId", source: { kind: "req_body", field: "roomId" } }],
          outputVariable: "whOut",
        },
      ],
    },
  ];

  it("compiles webrtc_emit, sse, and webhook_push Service pipeline steps", () => {
    const compiled = compileServiceNode(
      serviceNode,
      endpoints,
      [],
      [serviceNode, rtcNode],
      [],
    );
    const rtcFile = compiled.files.find((f) => f.filename === "src/lib/rtcEmitters.ts");
    const realtimeBarrel = compiled.files.find((f) => f.filename === "src/lib/realtime.ts");
    const routeFile = compiled.files.find((f) => f.filename.includes("routes/"));

    expect(rtcFile).toBeDefined();
    expect(rtcFile?.content).toContain("export async function emitRtcOffer");
    expect(rtcFile?.content).toContain('webrtcBroadcast("offer"');
    expect(realtimeBarrel?.content).toContain('export * from "./rtcEmitters";');
    expect(routeFile?.content).toContain("sseBroadcast");
    expect(routeFile?.content).toContain("https://hooks.example.com/audit");
    expect(routeFile?.content).toContain("await emitRtcOffer(");
  });

  it("compiles WebPage webrtc_emit action step into lib/rtc-emitters.ts and action handler", () => {
    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "WebApp",
        appName: "Video App",
        zones: [{ id: "public", name: "Public", accessType: "public", handleId: "public-in" }],
      },
    };
    const webPageNode: BackendNode = {
      id: "page-call",
      type: "webPage",
      position: { x: 0, y: 200 },
      fractionalIndex: "a2",
      data: {
        label: "/call",
        route: "/call",
        zoneId: "public",
        webrtcEnabled: true,
        sections: [
          {
            id: "sec-main",
            name: "Main",
            actions: [
              {
                id: "act-send-rtc",
                name: "sendRtcChat",
                event: "click",
                actionSteps: [
                  {
                    id: "astep-rtc-1",
                    order: 1,
                    type: "webrtc_emit",
                    name: "Send Peer Chat",
                    webrtcNodeId: "rtc-hub-1",
                    webrtcEmitterId: "rtcce-chat",
                    webrtcEmitterName: "peer:chat",
                    webrtcBindings: [
                      { argName: "text", source: { kind: "literal", value: "hello peer" } },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    };
    const edgeToZone: BackendEdge = {
      id: "edge-zone",
      type: "connection",
      source: "webapp-1",
      sourceHandle: "public-in",
      target: "page-call",
      targetHandle: "page-in",
      fractionalIndex: "a0",
    };

    const result = compileWebPageNodes(
      [webPageNode],
      endpoints,
      [],
      [webAppNode, webPageNode, rtcNode, serviceNode],
      [edgeToZone],
      "Video App",
    );
    const rtcClientFile = result.files.find((f) => f.filename === "lib/rtc-emitters.ts");
    const actionFile = result.files.find(
      (f) => f.filename.includes("SendRtcChat") || f.content.includes("emitRtcPeerChat"),
    );

    expect(rtcClientFile).toBeDefined();
    expect(rtcClientFile?.content).toContain("createRtcPeerConnection");
    expect(rtcClientFile?.content).toContain("export async function emitRtcPeerChat");
    expect(actionFile).toBeDefined();
    expect(actionFile?.content).toContain('@/lib/rtc-emitters');
  });
});
