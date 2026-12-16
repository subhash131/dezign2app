import { z } from "zod";
import {
  WEBRTC_ATTACH_MODES,
  WEBRTC_CHANNEL_KINDS,
  WEBRTC_SIGNALING_TRANSPORTS,
  WEBRTC_TOPOLOGIES,
} from "../../constants";
import {
  clientDeliveryTargetMappingSchema,
  pipelineStepInputSchema,
  pipelineStepSchema,
  schemaModelInputSchema,
  schemaModelSchema,
  webRtcListenerModeEnum,
} from "../shared";
export { webRtcListenerModeEnum } from "../shared";
export type { WebRtcListenerMode } from "../shared";
import { baseNodeDataSchema } from "./base";

export const webRtcTopologyEnum = z.enum(WEBRTC_TOPOLOGIES);
export type WebRtcTopology = z.infer<typeof webRtcTopologyEnum>;

export const webRtcSignalingTransportEnum = z.enum(WEBRTC_SIGNALING_TRANSPORTS);
export type WebRtcSignalingTransport = z.infer<typeof webRtcSignalingTransportEnum>;

export const webRtcAttachModeEnum = z.enum(WEBRTC_ATTACH_MODES);
export type WebRtcAttachMode = z.infer<typeof webRtcAttachModeEnum>;

export const webRtcChannelKindEnum = z.enum(WEBRTC_CHANNEL_KINDS);
export type WebRtcChannelKind = z.infer<typeof webRtcChannelKindEnum>;

export const webRtcIceServerSchema = z.object({
  urls: z.string(),
  username: z.string().optional(),
  credential: z.string().optional(),
});
export type WebRtcIceServer = z.infer<typeof webRtcIceServerSchema>;

export const webRtcServerConfigSchema = z.object({
  enabled: z.boolean().optional(),
  attachMode: z.enum(["attach", "standalone", "closeOnShutdown"]).optional(),
  signalingTransport: webRtcSignalingTransportEnum.optional(),
  corsOrigin: z.string().optional(),
  path: z.string().optional(),
  iceServers: z.array(webRtcIceServerSchema).optional(),
  iceTransportPolicy: z.enum(["all", "relay"]).optional(),
  bundlePolicy: z.enum(["balanced", "max-bundle", "max-compat"]).optional(),
  rtcpMuxPolicy: z.enum(["require", "negotiate"]).optional(),
  trickleIce: z.boolean().optional(),
  maxPeersPerRoom: z.number().optional(),
  rooms: z.array(z.string()).optional(),
  auth: z
    .object({
      mode: z.enum(["none", "bearer", "query", "cookie"]).optional(),
      tokenHeader: z.string().optional(),
    })
    .optional(),
  reconnection: z
    .object({
      enabled: z.boolean().optional(),
      maxAttempts: z.number().optional(),
      backoffMs: z.number().optional(),
      maxBackoffMs: z.number().optional(),
    })
    .optional(),
  heartbeat: z
    .object({
      enabled: z.boolean().optional(),
      intervalMs: z.number().optional(),
      timeoutMs: z.number().optional(),
    })
    .optional(),
  connectionTimeoutMs: z.number().optional(),
  builtInEvents: z
    .array(
      z.enum([
        "offer",
        "answer",
        "ice-candidate",
        "room-join",
        "room-leave",
        "peer-disconnect",
      ]),
    )
    .optional(),
});
export type WebRtcNodeServerConfig = z.infer<typeof webRtcServerConfigSchema>;

export const webRtcClientConfigSchema = z.object({
  enabled: z.boolean().optional(),
  urlOverride: z.string().optional(),
  autoConnect: z.boolean().optional(),
  peerRole: z.enum(["peer", "initiator", "responder"]).optional(),
  mediaMode: z.enum(["data", "audio", "video", "audio-video"]).optional(),
  enableDataChannel: z.boolean().optional(),
  enableMic: z.boolean().optional(),
  enableSpeaker: z.boolean().optional(),
  enableCamera: z.boolean().optional(),
  enableScreenShare: z.boolean().optional(),
  enableRemoteVideo: z.boolean().optional(),
  dataChannelLabel: z.string().optional(),
  dataChannelDefaults: z
    .object({
      protocol: z.string().optional(),
      negotiated: z.boolean().optional(),
      id: z.number().optional(),
      binaryType: z.enum(["blob", "arraybuffer"]).optional(),
    })
    .optional(),
  iceCandidatePoolSize: z.number().optional(),
  peerIdMode: z.enum(["auto", "auth-user", "custom"]).optional(),
  peerIdPrefix: z.string().optional(),
  peerIdentity: z.string().optional(),
  certificates: z
    .array(
      z.object({
        algorithm: z.enum(["ECDSA", "RSA"]),
        expiresMs: z.number().optional(),
      }),
    )
    .optional(),
  audioDeviceId: z.string().optional(),
  videoDeviceId: z.string().optional(),
  audioConstraints: z
    .object({
      echoCancellation: z.boolean().optional(),
      noiseSuppression: z.boolean().optional(),
      autoGainControl: z.boolean().optional(),
    })
    .optional(),
  videoConstraints: z
    .object({
      width: z.number().optional(),
      height: z.number().optional(),
      frameRate: z.number().optional(),
      aspectRatio: z.number().optional(),
      facingMode: z.enum(["user", "environment"]).optional(),
    })
    .optional(),
  screenShareConstraints: z
    .object({
      audio: z.boolean().optional(),
      cursor: z.enum(["always", "motion", "never"]).optional(),
      frameRate: z.number().optional(),
      surfaceSwitching: z.enum(["include", "exclude"]).optional(),
    })
    .optional(),
  trackHandling: z
    .object({
      autoAttachRemote: z.boolean().optional(),
      replaceTrackOnSwitch: z.boolean().optional(),
      stopTracksOnUnmount: z.boolean().optional(),
    })
    .optional(),
  permissions: z
    .object({
      promptOnMount: z.boolean().optional(),
      fallbackToDataOnly: z.boolean().optional(),
    })
    .optional(),
  rtpConfig: z
    .object({
      transceiverDirection: z
        .enum(["sendrecv", "sendonly", "recvonly", "inactive"])
        .optional(),
      preferredAudioCodecs: z.array(z.string()).optional(),
      preferredVideoCodecs: z.array(z.string()).optional(),
      degradationPreference: z
        .enum(["maintain-framerate", "maintain-resolution", "balanced"])
        .optional(),
      maxBitrateKbps: z.number().optional(),
      maxFramerate: z.number().optional(),
      scaleResolutionDownBy: z.number().optional(),
      simulcast: z
        .object({
          enabled: z.boolean().optional(),
          layers: z
            .array(
              z.object({
                rid: z.string(),
                scaleResolutionDownBy: z.number(),
                maxBitrateKbps: z.number(),
              }),
            )
            .optional(),
        })
        .optional(),
      rtcpFeedback: z.array(z.string()).optional(),
    })
    .optional(),
  diagnostics: z
    .object({
      statsEnabled: z.boolean().optional(),
      statsIntervalMs: z.number().optional(),
      metrics: z
        .array(z.enum(["rtt", "packetLoss", "jitter", "bitrate"]))
        .optional(),
      logLevel: z.enum(["debug", "info", "warn", "error"]).optional(),
    })
    .optional(),
  recovery: z
    .object({
      iceRestartOnFail: z.boolean().optional(),
      reconnectOnDisconnect: z.boolean().optional(),
    })
    .optional(),
  encryption: z
    .object({
      dtlsRole: z.enum(["auto", "client", "server"]).optional(),
      srtpRequired: z.boolean().optional(),
    })
    .optional(),
  events: z
    .array(
      z.enum([
        "datachannel",
        "track",
        "icecandidate",
        "connectionstatechange",
        "iceconnectionstatechange",
        "negotiationneeded",
      ]),
    )
    .optional(),
});
export type WebRtcNodeClientConfig = z.infer<typeof webRtcClientConfigSchema>;

export const webRtcMediaCapabilitiesSchema = z.object({
  enableDataChannel: z.boolean().optional(),
  enableMic: z.boolean().optional(),
  enableSpeaker: z.boolean().optional(),
  enableCamera: z.boolean().optional(),
  enableScreenShare: z.boolean().optional(),
  enableRemoteVideo: z.boolean().optional(),
});

export const webRtcEmitterItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  eventNames: z.array(z.string()).optional(),
  description: z.string().optional(),
  channelKind: webRtcChannelKindEnum.optional(),
  dataChannelLabel: z.string().optional(),
  ordered: z.boolean().optional(),
  maxRetransmits: z.number().optional(),
  maxPacketLifeTime: z.number().optional(),
  protocol: z.string().optional(),
  negotiated: z.boolean().optional(),
  channelId: z.number().optional(),
  binaryType: z.enum(["blob", "arraybuffer"]).optional(),
  rooms: z.array(z.string()).optional(),
  exceptRooms: z.array(z.string()).optional(),
  mediaCapabilities: webRtcMediaCapabilitiesSchema.optional(),
  targetMappings: z.array(clientDeliveryTargetMappingSchema).optional(),
  payloadSchema: schemaModelSchema.optional(),
  ackSchema: schemaModelSchema.optional(),
});
export type WebRtcEmitterItem = z.infer<typeof webRtcEmitterItemSchema>;

export const webRtcEmitterItemInputSchema = webRtcEmitterItemSchema
  .omit({ payloadSchema: true, ackSchema: true })
  .extend({
    id: z.string().optional(),
    payloadSchema: schemaModelInputSchema.optional(),
    ackSchema: schemaModelInputSchema.optional(),
  })
  .passthrough();

export const webRtcListenerItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  eventName: z.string().optional(),
  description: z.string().optional(),
  sourceEmitterId: z.string().optional(),
  listenerMode: webRtcListenerModeEnum.optional(),
  channelKind: webRtcChannelKindEnum.optional(),
  dataChannelLabel: z.string().optional(),
  ordered: z.boolean().optional(),
  maxRetransmits: z.number().optional(),
  maxPacketLifeTime: z.number().optional(),
  protocol: z.string().optional(),
  negotiated: z.boolean().optional(),
  channelId: z.number().optional(),
  binaryType: z.enum(["blob", "arraybuffer"]).optional(),
  rooms: z.array(z.string()).optional(),
  defaultRoomsEnabled: z.boolean().optional(),
  payloadSchema: schemaModelSchema.optional(),
  ackSchema: schemaModelSchema.optional(),
  pipelineSteps: z.array(pipelineStepSchema).optional(),
});
export type WebRtcListenerItem = z.infer<typeof webRtcListenerItemSchema>;

export const webRtcListenerItemInputSchema = webRtcListenerItemSchema
  .omit({ pipelineSteps: true, payloadSchema: true, ackSchema: true })
  .extend({
    id: z.string().optional(),
    payloadSchema: schemaModelInputSchema.optional(),
    ackSchema: schemaModelInputSchema.optional(),
    pipelineSteps: z.array(pipelineStepInputSchema).optional(),
  })
  .passthrough();

export const webRtcNodeDataSchema = baseNodeDataSchema
  .extend({
    description: z.string().optional(),
    topology: webRtcTopologyEnum.optional(),
    signalingTransport: webRtcSignalingTransportEnum.optional(),
    attachMode: webRtcAttachModeEnum.optional(),
    hostServiceNodeId: z.string().optional(),
    port: z.union([z.string(), z.number()]).optional(),
    rtcServerConfig: webRtcServerConfigSchema.optional(),
    rtcClientConfig: webRtcClientConfigSchema.optional(),
    rtcEmitters: z.array(webRtcEmitterItemSchema).optional(),
    rtcListeners: z.array(webRtcListenerItemSchema).optional(),
    rtcClientEmitters: z.array(webRtcEmitterItemSchema).optional(),
    rtcClientListeners: z.array(webRtcListenerItemSchema).optional(),
  })
  .strict();
export type WebRtcNodeData = z.infer<typeof webRtcNodeDataSchema>;

export const webRtcNodeDataInputSchema = baseNodeDataSchema
  .extend({
    description: z.string().optional(),
    topology: webRtcTopologyEnum.optional(),
    signalingTransport: webRtcSignalingTransportEnum.optional(),
    attachMode: webRtcAttachModeEnum.optional(),
    hostServiceNodeId: z.string().optional(),
    port: z.union([z.string(), z.number()]).optional(),
    rtcServerConfig: webRtcServerConfigSchema.optional(),
    rtcClientConfig: webRtcClientConfigSchema.optional(),
    rtcEmitters: z.array(webRtcEmitterItemInputSchema).optional(),
    rtcListeners: z.array(webRtcListenerItemInputSchema).optional(),
    rtcClientEmitters: z.array(webRtcEmitterItemInputSchema).optional(),
    rtcClientListeners: z.array(webRtcListenerItemInputSchema).optional(),
  })
  .passthrough();
