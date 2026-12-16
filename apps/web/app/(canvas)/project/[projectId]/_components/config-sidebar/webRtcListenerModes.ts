import { WebRtcEmitterItem, WebRtcListenerItem } from "@workspace/canvas/types";

export type WebRtcListenerMode = NonNullable<WebRtcListenerItem["listenerMode"]>;

export type WebRtcListenerGroupId =
  | "data_channel"
  | "media_tracks"
  | "peer_connection"
  | "signaling_rooms";

export const WEBRTC_LISTENER_GROUP_LABELS: Record<WebRtcListenerGroupId, string> = {
  data_channel: "DataChannel Events (RTCDataChannel)",
  media_tracks: "Media Tracks (RTCPeerConnection)",
  peer_connection: "Peer Connection Lifecycle",
  signaling_rooms: "Signaling & Room Events",
};

export interface WebRtcListenerModeMeta {
  value: WebRtcListenerMode;
  label: string;
  group: WebRtcListenerGroupId;
  description: string;
  builtInEvent?: string;
  needsEventName: boolean;
}

const SERVER_RTC_MODES: WebRtcListenerModeMeta[] = [
  {
    value: "message",
    label: "onDataMessage(event)",
    group: "data_channel",
    description: "Handle an inbound DataChannel message relayed through signaling or SFU.",
    needsEventName: true,
  },
  {
    value: "offer",
    label: "signaling: offer",
    group: "signaling_rooms",
    builtInEvent: "offer",
    description: "Handle incoming SDP offer from an initiating peer.",
    needsEventName: false,
  },
  {
    value: "answer",
    label: "signaling: answer",
    group: "signaling_rooms",
    builtInEvent: "answer",
    description: "Handle incoming SDP answer from a responding peer.",
    needsEventName: false,
  },
  {
    value: "icecandidate",
    label: "signaling: ice-candidate",
    group: "signaling_rooms",
    builtInEvent: "ice-candidate",
    description: "Handle ICE candidate trickle payload from a peer.",
    needsEventName: false,
  },
  {
    value: "room_join",
    label: "room: join",
    group: "signaling_rooms",
    builtInEvent: "room-join",
    description: "Triggered when a peer joins a WebRTC signaling room.",
    needsEventName: false,
  },
  {
    value: "room_leave",
    label: "room: leave",
    group: "signaling_rooms",
    builtInEvent: "room-leave",
    description: "Triggered when a peer leaves a WebRTC signaling room.",
    needsEventName: false,
  },
  {
    value: "peer_joined",
    label: "peer: joined",
    group: "peer_connection",
    builtInEvent: "peer-joined",
    description: "Triggered when a peer registers with the signaling server.",
    needsEventName: false,
  },
  {
    value: "peer_left",
    label: "peer: left",
    group: "peer_connection",
    builtInEvent: "peer-left",
    description: "Triggered when a peer disconnects from the signaling server.",
    needsEventName: false,
  },
];

const CLIENT_RTC_MODES: WebRtcListenerModeMeta[] = [
  {
    value: "message",
    label: "dc.onmessage(event)",
    group: "data_channel",
    description: "Listen for a named JSON/data event arriving on RTCDataChannel.",
    needsEventName: true,
  },
  {
    value: "datachannel",
    label: "pc.ondatachannel",
    group: "data_channel",
    builtInEvent: "datachannel",
    description: "Triggered when a remote peer opens a new RTCDataChannel.",
    needsEventName: false,
  },
  {
    value: "open",
    label: "dc.onopen",
    group: "data_channel",
    builtInEvent: "open",
    description: "Triggered when the RTCDataChannel transitions to open.",
    needsEventName: false,
  },
  {
    value: "close",
    label: "dc.onclose",
    group: "data_channel",
    builtInEvent: "close",
    description: "Triggered when the RTCDataChannel closes.",
    needsEventName: false,
  },
  {
    value: "error",
    label: "dc.onerror",
    group: "data_channel",
    builtInEvent: "error",
    description: "Triggered when an RTCDataChannel error occurs.",
    needsEventName: false,
  },
  {
    value: "track",
    label: "pc.ontrack",
    group: "media_tracks",
    builtInEvent: "track",
    description: "Triggered when remote audio/video MediaStreamTrack arrives.",
    needsEventName: false,
  },
  {
    value: "connectionstatechange",
    label: "pc.onconnectionstatechange",
    group: "peer_connection",
    builtInEvent: "connectionstatechange",
    description: "Triggered when RTCPeerConnection connectionState changes.",
    needsEventName: false,
  },
  {
    value: "iceconnectionstatechange",
    label: "pc.oniceconnectionstatechange",
    group: "peer_connection",
    builtInEvent: "iceconnectionstatechange",
    description: "Triggered when ICE connection state changes (checking/connected/failed).",
    needsEventName: false,
  },
  {
    value: "signalingstatechange",
    label: "pc.onsignalingstatechange",
    group: "peer_connection",
    builtInEvent: "signalingstatechange",
    description: "Triggered when RTCPeerConnection signalingState changes.",
    needsEventName: false,
  },
  {
    value: "negotiationneeded",
    label: "pc.onnegotiationneeded",
    group: "peer_connection",
    builtInEvent: "negotiationneeded",
    description: "Triggered when SDP renegotiation is required (e.g. adding tracks).",
    needsEventName: false,
  },
  {
    value: "peer_joined",
    label: "signaling: peer-joined",
    group: "signaling_rooms",
    builtInEvent: "peer-joined",
    description: "Triggered when a remote peer joins the same WebRTC room.",
    needsEventName: false,
  },
  {
    value: "peer_left",
    label: "signaling: peer-left",
    group: "signaling_rooms",
    builtInEvent: "peer-left",
    description: "Triggered when a remote peer leaves the WebRTC room.",
    needsEventName: false,
  },
];

export function getWebRtcServerListenerModeMeta(
  mode?: string,
): WebRtcListenerModeMeta {
  return (
    SERVER_RTC_MODES.find((m) => m.value === mode) || SERVER_RTC_MODES[0]!
  );
}

export function getWebRtcClientListenerModeMeta(
  mode?: string,
): WebRtcListenerModeMeta {
  return (
    CLIENT_RTC_MODES.find((m) => m.value === mode) || CLIENT_RTC_MODES[0]!
  );
}

export function getGroupedWebRtcListenerModes(role: "server" | "client") {
  const list = role === "server" ? SERVER_RTC_MODES : CLIENT_RTC_MODES;
  const groups = new Map<WebRtcListenerGroupId, WebRtcListenerModeMeta[]>();
  for (const item of list) {
    const arr = groups.get(item.group) || [];
    arr.push(item);
    groups.set(item.group, arr);
  }
  return Array.from(groups.entries()).map(([group, modes]) => ({
    group,
    label: WEBRTC_LISTENER_GROUP_LABELS[group],
    modes,
  }));
}

export function buildWebRtcSourceEmitterPatch(
  em: WebRtcEmitterItem,
  currentEventName?: string,
  currentName?: string,
): Partial<WebRtcListenerItem> {
  const targetEvent = em.eventNames?.[0]?.trim() || em.name?.trim();
  return {
    sourceEmitterId: em.id,
    ...(targetEvent && !currentEventName?.trim()
      ? { eventName: targetEvent }
      : {}),
    ...(targetEvent && (!currentName?.trim() || currentName === "stream")
      ? { name: targetEvent }
      : {}),
    ...(em.dataChannelLabel ? { dataChannelLabel: em.dataChannelLabel } : {}),
    ...(em.channelKind ? { channelKind: em.channelKind } : {}),
    ...(em.rooms?.length ? { rooms: em.rooms } : {}),
    ...(em.payloadSchema ? { payloadSchema: em.payloadSchema } : {}),
  };
}
