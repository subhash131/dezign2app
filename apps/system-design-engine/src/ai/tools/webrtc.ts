import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  clientDeliveryTargetMappingSchema,
  generateCanvasId,
  getWebRtcClientEmitOutHandle,
  getWebRtcClientListenInHandle,
  getWebRtcClientListenOutHandle,
  getWebRtcEmitInHandle,
  getWebRtcEmitOutHandle,
  getWebRtcListenInHandle,
  getWebRtcListenOutHandle,
  pipelineStepSchema,
  schemaModelSchema,
  serviceWebRtcListenerSchema,
  WEBRTC_ATTACH_MODES,
  WEBRTC_CHANNEL_KINDS,
  WEBRTC_DEFAULT_PATHS,
  WEBRTC_HANDLE_PREFIXES,
  WEBRTC_LISTENER_MODES,
  WEBRTC_SECTION_METADATA,
  WEBRTC_SIGNALING_TRANSPORTS,
  WEBRTC_TOPOLOGIES,
  webRtcClientConfigSchema,
  webRtcNodeDataSchema,
  webRtcServerConfigSchema,
} from "@workspace/canvas";
import type {
  PipelineStep,
  PipelineStepDraft,
  ServiceWebRtcListener,
  WebRtcEmitterItem,
  WebRtcListenerItem,
} from "@workspace/canvas/types";
import type { ParamFieldLike, PipelineStepLike } from "@workspace/types";
import { computeNextTierPosition } from "../layout/tierLayout";
import { convexPatchNodeData, convexUpsertNode, fetchCanvasElements } from "../utils";
import { normalizeAndEnrichListenerSteps, wireListenerPipelineStepEdges } from "./websocket";
import { normalizePipelineStepItem, pipelineStepToolSchema } from "./pipeline-steps/inputNormalization";
import {
  applyConnectionWithEffects,
  deepMergePlainObjects,
  mergeNamedItemsByIdOrName,
  resolveToolContext,
  snapshotToCanvasRecords,
} from "./shared";
import {
  safeParseAuthoritativeNodeData,
  stripAndParseAuthoritativeNodeData,
} from "./convexSchemaAdapter";

const payloadFieldSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  type: z.string().optional(),
  required: z.boolean().optional(),
  description: z.string().optional(),
});

const schemaModelInput = z.object({
  id: z.string().optional(),
  fields: z.array(payloadFieldSchema).optional(),
  rawJson: z.string().optional(),
  mode: z.enum(["field_builder", "raw_json"]).optional(),
});

const iceServerInputSchema = z.object({
  urls: z.string(),
  username: z.string().optional(),
  credential: z.string().optional(),
});

const mediaCapabilitiesInputSchema = z
  .object({
    enableDataChannel: z.boolean().optional(),
    enableMic: z.boolean().optional(),
    enableSpeaker: z.boolean().optional(),
    enableCamera: z.boolean().optional(),
    enableScreenShare: z.boolean().optional(),
    enableRemoteVideo: z.boolean().optional(),
  })
  .passthrough();

function normalizeRtcListenerModeValue(
  rawMode?: string,
): (typeof WEBRTC_LISTENER_MODES)[number] {
  if (!rawMode) return "message";
  const trimmed = rawMode.trim();
  const exact = WEBRTC_LISTENER_MODES.find((m) => m === trimmed);
  if (exact) return exact;
  const lower = trimmed.toLowerCase();
  return WEBRTC_LISTENER_MODES.find((m) => m.toLowerCase() === lower) || "message";
}

const rtcEmitterInputSchema = z
  .object({
    id: z.string().optional(),
    previousName: z.string().optional(),
    name: z
      .string()
      .optional()
      .describe("Event / signal / channel name (e.g. 'offer', 'chat.data', 'cursor.move')."),
    eventName: z.string().optional(),
    eventNames: z.array(z.string()).optional(),
    channelKind: z.enum(WEBRTC_CHANNEL_KINDS).optional(),
    dataChannelLabel: z.string().optional(),
    ordered: z.boolean().optional(),
    maxRetransmits: z.number().optional(),
    maxPacketLifeTime: z.number().optional(),
    rooms: z.array(z.string()).optional(),
    exceptRooms: z.array(z.string()).optional(),
    description: z.string().optional(),
    mediaCapabilities: mediaCapabilitiesInputSchema.optional(),
    targetMappings: z.array(clientDeliveryTargetMappingSchema).optional(),
    payloadFields: z.array(payloadFieldSchema).optional(),
    payloadSchema: schemaModelInput.optional(),
    ackFields: z.array(payloadFieldSchema).optional(),
    ackSchema: schemaModelInput.optional(),
  })
  .superRefine((val, ctx) => {
    const resolved = (val.name || val.eventName || "").trim();
    if (!resolved) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["name"],
        message: "WebRTC emitter requires name",
      });
    }
  })
  .transform((val) => ({
    ...val,
    name: (val.name || val.eventName || "signal").trim(),
  }));

const rtcListenerInputSchema = z
  .object({
    id: z.string().optional(),
    previousName: z.string().optional(),
    name: z
      .string()
      .optional()
      .describe("Event / data channel / media event to listen for (e.g. 'offer', 'answer', 'datachannel', 'track')."),
    eventName: z.string().optional(),
    description: z.string().optional(),
    sourceEmitterId: z.string().optional(),
    listenerMode: z.string().optional(),
    channelKind: z.enum(WEBRTC_CHANNEL_KINDS).optional(),
    dataChannelLabel: z.string().optional(),
    rooms: z.array(z.string()).optional(),
    defaultRoomsEnabled: z.boolean().optional(),
    payloadFields: z.array(payloadFieldSchema).optional(),
    payloadSchema: schemaModelInput.optional(),
    ackFields: z.array(payloadFieldSchema).optional(),
    ackSchema: schemaModelInput.optional(),
    pipelineSteps: z.array(pipelineStepToolSchema).optional(),
  })
  .superRefine((val, ctx) => {
    const resolved = (val.name || val.eventName || "").trim();
    if (!resolved) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["name"],
        message: "WebRTC listener requires name",
      });
    }
  })
  .transform((val) => ({
    ...val,
    name: (val.name || val.eventName || "signal").trim(),
    listenerMode:
      val.listenerMode !== undefined
        ? normalizeRtcListenerModeValue(val.listenerMode)
        : undefined,
  }));

const rtcServerConfigInputSchema = z
  .object({
    enabled: z.boolean().optional(),
    attachMode: z.enum(["attach", "standalone", "closeOnShutdown"]).optional(),
    signalingTransport: z.enum(WEBRTC_SIGNALING_TRANSPORTS).optional(),
    corsOrigin: z.string().optional(),
    path: z.string().optional(),
    iceServers: z.array(iceServerInputSchema).optional(),
    iceTransportPolicy: z.enum(["all", "relay"]).optional(),
    bundlePolicy: z.enum(["balanced", "max-bundle", "max-compat"]).optional(),
    rtcpMuxPolicy: z.enum(["require", "negotiate"]).optional(),
    trickleIce: z.boolean().optional(),
    maxPeersPerRoom: z.number().optional(),
    rooms: z.array(z.string()).optional(),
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
  })
  .passthrough();

const rtcClientConfigInputSchema = z
  .object({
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
    iceCandidatePoolSize: z.number().optional(),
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
  })
  .passthrough();

type RtcPayloadSchema = z.infer<typeof schemaModelSchema>;

function toPipelineStepLikeList(
  steps?: ReadonlyArray<{ type: string; name?: string }>,
): PipelineStepLike[] | undefined {
  if (!steps) return undefined;
  return steps.map((step) => ({
    ...Object.fromEntries(Object.entries(step)),
    name: step.name || step.type,
    type: step.type,
  }));
}

function buildRtcPayloadModel(
  fieldsInput?: Array<z.infer<typeof payloadFieldSchema>>,
  schemaInput?: z.infer<typeof schemaModelInput>,
  existing?: RtcPayloadSchema,
): RtcPayloadSchema | undefined {
  const fields = fieldsInput ?? schemaInput?.fields;
  if (fields && fields.length > 0) {
    return {
      id: schemaInput?.id || existing?.id || generateCanvasId("ps"),
      ...(schemaInput?.mode ? { mode: schemaInput.mode } : {}),
      fields: fields.map((f) => ({
        id: f.id || generateCanvasId("fld"),
        name: f.name,
        type: f.type || "string",
        required: f.required ?? true,
        ...(f.description ? { description: f.description } : {}),
      })),
    };
  }
  if (schemaInput?.rawJson) {
    return {
      id: schemaInput.id || existing?.id || generateCanvasId("ps"),
      mode: schemaInput.mode || "raw_json",
      rawJson: schemaInput.rawJson,
      fields: [],
    };
  }
  return existing;
}

function normalizeListenerEntries(entries: object[]): object[] {
  return entries.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return entry;
    }
    const map = new Map(Object.entries(entry));
    const steps = map.get("pipelineSteps");
    if (Array.isArray(steps)) {
      map.set("pipelineSteps", steps.map(normalizePipelineStepItem));
    }
    return Object.fromEntries(map);
  });
}

const upsertWebRtcBaseSchema = z.object({
  nodeId: z.string().optional(),
  label: z.string(),
  description: z.string().optional(),
  topology: z.enum(WEBRTC_TOPOLOGIES).optional(),
  signalingTransport: z.enum(WEBRTC_SIGNALING_TRANSPORTS).optional(),
  attachMode: z.enum(WEBRTC_ATTACH_MODES).optional(),
  hostServiceNodeId: z.string().optional(),
  standalonePort: z.union([z.number(), z.string()]).optional(),
  port: z.union([z.number(), z.string()]).optional(),
  path: z.string().optional(),
  corsOrigin: z.string().optional(),
  rtcServerConfig: rtcServerConfigInputSchema.optional(),
  rtcClientConfig: rtcClientConfigInputSchema.optional(),
  rtcEmitters: z.array(rtcEmitterInputSchema).optional(),
  rtcListeners: z.array(rtcListenerInputSchema).optional(),
  rtcClientEmitters: z.array(rtcEmitterInputSchema).optional(),
  rtcClientListeners: z.array(rtcListenerInputSchema).optional(),
});

const upsertWebRtcSchema = z.preprocess((raw) => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const map = new Map(Object.entries(raw));
  const rtcListeners = map.get("rtcListeners");
  if (Array.isArray(rtcListeners)) {
    map.set("rtcListeners", normalizeListenerEntries(rtcListeners));
  }
  const rtcClientListeners = map.get("rtcClientListeners");
  if (Array.isArray(rtcClientListeners)) {
    map.set("rtcClientListeners", normalizeListenerEntries(rtcClientListeners));
  }
  return Object.fromEntries(map);
}, upsertWebRtcBaseSchema);

/**
 * Create or update a dedicated reusable WebRtcNode (`webrtc`) with full
 * `rtcServerConfig`, `rtcClientConfig`, and all 4 signal/channel sections.
 */
export const upsertWebRtcTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId && n.type === "webrtc")
      : nodes.find(
          (n) =>
            n.type === "webrtc" &&
            String(n.data?.label || "").toLowerCase() === input.label.toLowerCase(),
        );
    const parsedExisting = existing?.data
      ? safeParseAuthoritativeNodeData(
          "webrtc",
          existing.data,
          webRtcNodeDataSchema.partial(),
        )
      : undefined;
    const existingData = parsedExisting?.success ? parsedExisting.data : undefined;
    const rtcNodeId = existing?.id || generateCanvasId("webrtc");

    const topology = input.topology || existingData?.topology || "mesh";
    const signalingTransport =
      input.signalingTransport ||
      input.rtcServerConfig?.signalingTransport ||
      existingData?.signalingTransport ||
      "websocket";
    const attachMode =
      input.attachMode || existingData?.attachMode || "attach";

    const hostServiceNodeId =
      attachMode === "attach"
        ? input.hostServiceNodeId ??
          existingData?.hostServiceNodeId ??
          nodes.find((n) => n.type === "service")?.id
        : undefined;
    const hostService = hostServiceNodeId
      ? nodes.find((n) => n.id === hostServiceNodeId && n.type === "service")
      : undefined;

    const existingEmitters: WebRtcEmitterItem[] =
      existingData?.[WEBRTC_SECTION_METADATA.emitter.dataKey] || [];
    const existingClientEmitters: WebRtcEmitterItem[] =
      existingData?.[WEBRTC_SECTION_METADATA.clientEmitter.dataKey] || [];
    const existingListeners: WebRtcListenerItem[] =
      existingData?.[WEBRTC_SECTION_METADATA.listener.dataKey] || [];
    const existingClientListeners: WebRtcListenerItem[] =
      existingData?.[WEBRTC_SECTION_METADATA.clientListener.dataKey] || [];

    const mapEmitter = (
      em: z.output<typeof rtcEmitterInputSchema>,
      isClient: boolean,
      prevList: WebRtcEmitterItem[],
    ): WebRtcEmitterItem => {
      const eventName = em.name;
      const prevNameLower = em.previousName?.trim().toLowerCase();
      const prev = prevList.find(
        (p) =>
          (em.id && p.id === em.id) ||
          (prevNameLower && p.name.toLowerCase() === prevNameLower) ||
          p.name.toLowerCase() === eventName.toLowerCase(),
      );
      const id =
        em.id || prev?.id || generateCanvasId(isClient ? "rtcce" : "rtce");
      const payloadSchema = buildRtcPayloadModel(
        em.payloadFields,
        em.payloadSchema,
        prev?.payloadSchema,
      );
      const ackSchema = buildRtcPayloadModel(
        em.ackFields,
        em.ackSchema,
        prev?.ackSchema,
      );
      return {
        ...(prev || {}),
        id,
        name: eventName,
        ...(em.eventNames ? { eventNames: em.eventNames } : {}),
        ...(em.description !== undefined ? { description: em.description } : {}),
        channelKind: em.channelKind || prev?.channelKind || "data_channel",
        ...(em.dataChannelLabel ? { dataChannelLabel: em.dataChannelLabel } : {}),
        ...(em.ordered !== undefined ? { ordered: em.ordered } : {}),
        ...(em.maxRetransmits !== undefined ? { maxRetransmits: em.maxRetransmits } : {}),
        ...(em.maxPacketLifeTime !== undefined
          ? { maxPacketLifeTime: em.maxPacketLifeTime }
          : {}),
        ...(em.rooms ? { rooms: em.rooms } : {}),
        ...(em.exceptRooms ? { exceptRooms: em.exceptRooms } : {}),
        ...(em.mediaCapabilities ? { mediaCapabilities: em.mediaCapabilities } : {}),
        ...(em.targetMappings ? { targetMappings: em.targetMappings } : {}),
        ...(payloadSchema ? { payloadSchema } : {}),
        ...(ackSchema ? { ackSchema } : {}),
      };
    };

    const mapListener = (
      ls: z.output<typeof rtcListenerInputSchema>,
      isClient: boolean,
      prevList: WebRtcListenerItem[],
    ): WebRtcListenerItem => {
      const eventName = ls.name;
      const prevNameLower = ls.previousName?.trim().toLowerCase();
      const prev = prevList.find(
        (p) =>
          (ls.id && p.id === ls.id) ||
          (prevNameLower && p.name.toLowerCase() === prevNameLower) ||
          p.name.toLowerCase() === eventName.toLowerCase(),
      );
      const id =
        ls.id || prev?.id || generateCanvasId(isClient ? "rtccl" : "rtcl");
      const payloadSchema = buildRtcPayloadModel(
        ls.payloadFields,
        ls.payloadSchema,
        prev?.payloadSchema,
      );
      const ackSchema = buildRtcPayloadModel(
        ls.ackFields,
        ls.ackSchema,
        prev?.ackSchema,
      );
      const payloadFields: ParamFieldLike[] = payloadSchema?.fields || [];
      const enrichedRawSteps = normalizeAndEnrichListenerSteps(
        toPipelineStepLikeList(ls.pipelineSteps),
        nodes,
        payloadFields,
        toPipelineStepLikeList(prev?.pipelineSteps),
        isClient ? undefined : hostService,
      );
      const parsedEnrichedSteps = enrichedRawSteps
        ? z.array(pipelineStepSchema).safeParse(enrichedRawSteps)
        : undefined;
      const enrichedSteps = parsedEnrichedSteps?.success
        ? parsedEnrichedSteps.data
        : undefined;
      return {
        ...(prev || {}),
        id,
        name: eventName,
        ...(ls.description !== undefined ? { description: ls.description } : {}),
        ...(ls.sourceEmitterId ? { sourceEmitterId: ls.sourceEmitterId } : {}),
        listenerMode: ls.listenerMode || prev?.listenerMode || "message",
        channelKind: ls.channelKind || prev?.channelKind || "data_channel",
        ...(ls.dataChannelLabel ? { dataChannelLabel: ls.dataChannelLabel } : {}),
        ...(ls.rooms ? { rooms: ls.rooms } : {}),
        ...(ls.defaultRoomsEnabled !== undefined
          ? { defaultRoomsEnabled: ls.defaultRoomsEnabled }
          : {}),
        ...(payloadSchema ? { payloadSchema } : {}),
        ...(ackSchema ? { ackSchema } : {}),
        ...(enrichedSteps ? { pipelineSteps: enrichedSteps } : {}),
      };
    };

    const incomingEmitters = (input.rtcEmitters || []).map((em) =>
      mapEmitter(em, false, existingEmitters),
    );
    const incomingClientEmitters = (input.rtcClientEmitters || []).map((em) =>
      mapEmitter(em, true, existingClientEmitters),
    );
    const incomingListeners = (input.rtcListeners || []).map((ls) =>
      mapListener(ls, false, existingListeners),
    );
    const incomingClientListeners = (input.rtcClientListeners || []).map((ls) =>
      mapListener(ls, true, existingClientListeners),
    );

    const rtcEmitters =
      incomingEmitters.length > 0
        ? mergeNamedItemsByIdOrName(existingEmitters, incomingEmitters)
        : existingEmitters;
    const rtcClientEmitters =
      incomingClientEmitters.length > 0
        ? mergeNamedItemsByIdOrName(existingClientEmitters, incomingClientEmitters)
        : existingClientEmitters;
    const rtcListeners =
      incomingListeners.length > 0
        ? mergeNamedItemsByIdOrName(existingListeners, incomingListeners)
        : existingListeners;
    const rtcClientListeners =
      incomingClientListeners.length > 0
        ? mergeNamedItemsByIdOrName(existingClientListeners, incomingClientListeners)
        : existingClientListeners;

    const existingServerCfg = existingData?.rtcServerConfig || {};
    const existingClientCfg = existingData?.rtcClientConfig || {};

    const rawServerCfg = {
      ...deepMergePlainObjects(
        existingServerCfg as Record<string, unknown>,
        input.rtcServerConfig as Record<string, unknown> | undefined,
      ),
      enabled: input.rtcServerConfig?.enabled ?? existingServerCfg.enabled ?? true,
      attachMode: input.rtcServerConfig?.attachMode || attachMode,
      signalingTransport,
      path:
        input.rtcServerConfig?.path ||
        input.path ||
        existingServerCfg.path ||
        WEBRTC_DEFAULT_PATHS[signalingTransport],
      corsOrigin:
        input.rtcServerConfig?.corsOrigin ||
        input.corsOrigin ||
        existingServerCfg.corsOrigin ||
        "*",
      iceServers:
        input.rtcServerConfig?.iceServers ||
        existingServerCfg.iceServers || [
          { urls: "stun:stun.l.google.com:19302" },
        ],
    };
    const parsedServerCfg = webRtcServerConfigSchema.strip().safeParse(rawServerCfg);
    const rtcServerConfig = parsedServerCfg.success
      ? parsedServerCfg.data
      : { enabled: true, attachMode, signalingTransport };

    const rawClientCfg = {
      ...deepMergePlainObjects(
        existingClientCfg as Record<string, unknown>,
        input.rtcClientConfig as Record<string, unknown> | undefined,
      ),
      enabled: input.rtcClientConfig?.enabled ?? existingClientCfg.enabled ?? true,
      autoConnect:
        input.rtcClientConfig?.autoConnect ?? existingClientCfg.autoConnect ?? true,
    };
    const parsedClientCfg = webRtcClientConfigSchema.strip().safeParse(rawClientCfg);
    const rtcClientConfig = parsedClientCfg.success
      ? parsedClientCfg.data
      : { enabled: true, autoConnect: true };

    const rawRtcData = {
      ...(existing?.data || {}),
      label: input.label,
      ...(input.description ?? existing?.data?.description
        ? { description: input.description ?? existing?.data?.description }
        : {}),
      topology,
      signalingTransport,
      attachMode,
      ...(hostServiceNodeId ? { hostServiceNodeId } : {}),
      ...(attachMode === "standalone"
        ? {
            port: String(
              input.standalonePort ?? input.port ?? existing?.data?.port ?? "8090",
            ),
          }
        : existing?.data?.port
          ? { port: existing.data.port }
          : {}),
      rtcServerConfig,
      rtcClientConfig,
      rtcEmitters,
      rtcListeners,
      rtcClientEmitters,
      rtcClientListeners,
    };

    const validatedRtcData = stripAndParseAuthoritativeNodeData(
      "webrtc",
      rawRtcData,
      webRtcNodeDataSchema,
    );
    if (!validatedRtcData.success) {
      const issueMsg = validatedRtcData.error.issues
        .map((iss) => `${iss.path.join(".") || "data"}: ${iss.message}`)
        .join("; ");
      return JSON.stringify({
        ok: false,
        error: `Invalid WebRtcNode data: ${issueMsg}`,
      });
    }
    const rtcData = validatedRtcData.data;

    const position = existing?.position || computeNextTierPosition(nodes, "webrtc");
    await convexUpsertNode(convex, projectId, rtcNodeId, "webrtc", position, rtcData);

    // 1. Wire WebRtcNode server listeners -> host ServiceNode
    if (attachMode === "attach" && hostServiceNodeId) {
      for (const ls of rtcListeners) {
        await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: rtcNodeId,
          targetNodeId: hostServiceNodeId,
          sourceHandle: getWebRtcListenOutHandle(ls.id),
          targetHandle: `${WEBRTC_HANDLE_PREFIXES.SERVICE_WEBRTC_LISTENER_IN}${rtcNodeId}-${ls.id}`,
        });
      }
    }

    // 2. Auto-wire internal server emitter <-> client listener & client emitter <-> server listener mappings
    for (const cl of rtcClientListeners) {
      const matchedEmitter =
        (cl.sourceEmitterId
          ? rtcEmitters.find((e) => e.id === cl.sourceEmitterId)
          : undefined) ||
        rtcEmitters.find(
          (e) => e.name.toLowerCase() === cl.name.toLowerCase(),
        );
      if (matchedEmitter) {
        await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: rtcNodeId,
          targetNodeId: rtcNodeId,
          sourceHandle: getWebRtcEmitOutHandle(matchedEmitter.id),
          targetHandle: getWebRtcClientListenInHandle(cl.id),
        });
      }
      if (cl.pipelineSteps && cl.pipelineSteps.length > 0) {
        const stepLikes = toPipelineStepLikeList(cl.pipelineSteps);
        if (stepLikes) {
          await wireListenerPipelineStepEdges({
            convex,
            projectId,
            sourceNodeId: rtcNodeId,
            listenerInHandle: getWebRtcClientListenInHandle(cl.id),
            listenerOutHandle: getWebRtcClientListenOutHandle(cl.id),
            steps: stepLikes,
            nodes,
          });
        }
      }
    }

    for (const ls of rtcListeners) {
      const matchedClientEmitter =
        (ls.sourceEmitterId
          ? rtcClientEmitters.find((e) => e.id === ls.sourceEmitterId)
          : undefined) ||
        rtcClientEmitters.find(
          (e) => e.name.toLowerCase() === ls.name.toLowerCase(),
        );
      if (matchedClientEmitter) {
        await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: rtcNodeId,
          targetNodeId: rtcNodeId,
          sourceHandle: getWebRtcClientEmitOutHandle(matchedClientEmitter.id),
          targetHandle: getWebRtcListenInHandle(ls.id),
        });
      }
      if (ls.pipelineSteps && ls.pipelineSteps.length > 0) {
        const stepLikes = toPipelineStepLikeList(ls.pipelineSteps);
        if (stepLikes) {
          await wireListenerPipelineStepEdges({
            convex,
            projectId,
            sourceNodeId: rtcNodeId,
            listenerInHandle: getWebRtcListenInHandle(ls.id),
            listenerOutHandle: getWebRtcListenOutHandle(ls.id),
            steps: stepLikes,
            nodes,
          });
        }
      }
    }

    return JSON.stringify({
      ok: true,
      webrtcNodeId: rtcNodeId,
      label: input.label,
      topology,
      signalingTransport,
      attachMode,
      hostServiceNodeId: rtcData.hostServiceNodeId,
      rtcEmitters: rtcEmitters.map((e) => ({ id: e.id, name: e.name })),
      rtcListeners: rtcListeners.map((l) => ({
        id: l.id,
        name: l.name,
        stepCount: l.pipelineSteps?.length || 0,
      })),
      rtcClientEmitters: rtcClientEmitters.map((e) => ({ id: e.id, name: e.name })),
      rtcClientListeners: rtcClientListeners.map((l) => ({
        id: l.id,
        name: l.name,
        stepCount: l.pipelineSteps?.length || 0,
      })),
    });
  },
  {
    name: "upsert_webrtc",
    description:
      "Create or update a dedicated reusable WebRtcNode (`type: \"webrtc\"`) owning WebRTC topology (`mesh`, `sfu`), signaling transport (`websocket`, `http-sse`), ICE/STUN/TURN `rtcServerConfig`, peer/media `rtcClientConfig`, and all 4 signal/channel sections: `rtcEmitters[]`, `rtcListeners[]` (with `pipelineSteps[]`), `rtcClientEmitters[]`, and `rtcClientListeners[]`.",
    schema: upsertWebRtcSchema,
  },
);

const upsertServiceWebRtcListenerBaseSchema = z.object({
  serviceNodeId: z.string().describe("Target ServiceNode ID"),
  listenerId: z.string().optional().describe("Existing ServiceWebRtcListener ID to update"),
  name: z.string().describe("WebRTC event or channel name (e.g. 'offer', 'room.join')"),
  description: z.string().optional(),
  signalingTransport: z.enum(WEBRTC_SIGNALING_TRANSPORTS).optional(),
  listenerMode: z
    .string()
    .optional()
    .transform((v) =>
      v !== undefined ? normalizeRtcListenerModeValue(v) : undefined,
    ),
  rooms: z.array(z.string()).optional(),
  dataChannelLabel: z.string().optional(),
  webrtcNodeId: z.string().optional().describe("Linked WebRtcNode ID"),
  webrtcListenerId: z
    .string()
    .optional()
    .describe("Linked listener ID on WebRtcNode (data.rtcListeners[] or data.rtcClientListeners[])"),
  payloadFields: z.array(payloadFieldSchema).optional(),
  pipelineSteps: z.array(pipelineStepToolSchema).optional(),
});

const upsertServiceWebRtcListenerSchema = z.preprocess((raw) => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const map = new Map(Object.entries(raw));
  const steps = map.get("pipelineSteps");
  if (Array.isArray(steps)) {
    map.set("pipelineSteps", steps.map(normalizePipelineStepItem));
  }
  return Object.fromEntries(map);
}, upsertServiceWebRtcListenerBaseSchema);

export const upsertServiceWebRtcListenerTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const serviceNode = nodes.find(
      (n) => n.id === input.serviceNodeId && n.type === "service",
    );
    if (!serviceNode) {
      return JSON.stringify({
        ok: false,
        error: `ServiceNode "${input.serviceNodeId}" not found.`,
      });
    }

    const parsedListeners = z
      .array(serviceWebRtcListenerSchema)
      .safeParse(serviceNode.data?.webRtcListeners);
    const existingList: ServiceWebRtcListener[] = parsedListeners.success
      ? parsedListeners.data
      : [];
    const existing = existingList.find(
      (l) =>
        (input.listenerId && l.id === input.listenerId) ||
        l.name.toLowerCase() === input.name.trim().toLowerCase(),
    );

    const listenerId =
      input.listenerId ||
      existing?.id ||
      (input.webrtcNodeId && input.webrtcListenerId
        ? `rtcl-${input.webrtcNodeId}-${input.webrtcListenerId}`
        : generateCanvasId("rtcl"));

    const payloadSchema = buildRtcPayloadModel(
      input.payloadFields,
      undefined,
      existing?.payloadSchema,
    );
    const payloadFields: ParamFieldLike[] = payloadSchema?.fields || [];
    const enrichedRawSteps = normalizeAndEnrichListenerSteps(
      toPipelineStepLikeList(input.pipelineSteps),
      nodes,
      payloadFields,
      toPipelineStepLikeList(existing?.pipelineSteps),
      serviceNode,
    );
    const parsedEnrichedSteps = enrichedRawSteps
      ? z.array(pipelineStepSchema).safeParse(enrichedRawSteps)
      : undefined;
    const enrichedSteps = parsedEnrichedSteps?.success
      ? parsedEnrichedSteps.data
      : undefined;

    const updatedListener = {
      ...(existing || {}),
      id: listenerId,
      name: input.name.trim(),
      ...(input.description !== undefined ? { description: input.description } : {}),
      signalingTransport:
        input.signalingTransport || existing?.signalingTransport || "websocket",
      listenerMode: input.listenerMode || existing?.listenerMode || "message",
      ...(input.rooms ? { rooms: input.rooms } : {}),
      ...(input.dataChannelLabel ? { dataChannelLabel: input.dataChannelLabel } : {}),
      ...(input.webrtcNodeId ? { webrtcNodeId: input.webrtcNodeId } : {}),
      ...(input.webrtcListenerId ? { webrtcListenerId: input.webrtcListenerId } : {}),
      ...(payloadSchema ? { payloadSchema } : {}),
      ...(enrichedSteps ? { pipelineSteps: enrichedSteps } : {}),
    };

    const nextListeners = existing
      ? existingList.map((l) => (l.id === existing.id ? updatedListener : l))
      : [...existingList, updatedListener];

    await convexPatchNodeData(convex, projectId, serviceNode.id, {
      webRtcListeners: nextListeners,
    });

    if (input.webrtcNodeId && input.webrtcListenerId) {
      await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: input.webrtcNodeId,
        targetNodeId: serviceNode.id,
        sourceHandle: getWebRtcListenOutHandle(input.webrtcListenerId),
        targetHandle: `${WEBRTC_HANDLE_PREFIXES.LISTEN_IN}${listenerId}`,
      });
    }

    if (enrichedSteps && enrichedSteps.length > 0) {
      const stepLikes = toPipelineStepLikeList(enrichedSteps);
      if (stepLikes) {
        await wireListenerPipelineStepEdges({
          convex,
          projectId,
          sourceNodeId: serviceNode.id,
          listenerInHandle: `${WEBRTC_HANDLE_PREFIXES.LISTEN_IN}${listenerId}`,
          listenerOutHandle: getWebRtcListenOutHandle(listenerId),
          steps: stepLikes,
          nodes,
        });
      }
    }

    return JSON.stringify({
      ok: true,
      serviceNodeId: serviceNode.id,
      listenerId,
      name: updatedListener.name,
      stepCount: enrichedSteps?.length || 0,
    });
  },
  {
    name: "upsert_service_webrtc_listener",
    description:
      "Create or update a server-side WebRTC signaling listener on a ServiceNode (`data.webRtcListeners[]`) with `PipelineStepEditor` `pipelineSteps[]` and optional linkage to a `WebRtcNode` listener.",
    schema: upsertServiceWebRtcListenerSchema,
  },
);
