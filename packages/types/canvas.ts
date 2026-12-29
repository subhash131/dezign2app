import type { PipelineStepLike } from "./pipeline-steps";

export type WebSocketSectionId =
  | "emitter"
  | "listener"
  | "clientEmitter"
  | "clientListener";

export type WebSocketSectionDataKey =
  | "emitters"
  | "listeners"
  | "clientEmitters"
  | "clientListeners";

export interface WebSocketSectionItemLike<TStep = PipelineStepLike> {
  id: string;
  name?: string;
  action?: string;
  listenerMode?: string;
  rooms?: string[];
  pipelineSteps?: TStep[];
}

export interface WebSocketSectionDescriptor<
  TItem extends WebSocketSectionItemLike<unknown> = WebSocketSectionItemLike,
> {
  sectionId: WebSocketSectionId;
  dataKey: WebSocketSectionDataKey;
  title: string;
  idPrefix: string;
  inHandlePrefix: string;
  outHandlePrefix: string;
  placeholder: string;
  emptyText: string;
  addTitle: string;
  rowKindLabel: "emitter" | "consumer";
  inHandleTitle: (name: string) => string;
  outHandleTitle: (name: string) => string;
  _itemType?: TItem;
}

export type WebRtcSectionId =
  | "emitter"
  | "listener"
  | "clientEmitter"
  | "clientListener";

export type WebRtcSectionDataKey =
  | "rtcEmitters"
  | "rtcListeners"
  | "rtcClientEmitters"
  | "rtcClientListeners";

export interface WebRtcSectionItemLike<TStep = PipelineStepLike> {
  id: string;
  name?: string;
  channelKind?: string;
  listenerMode?: string;
  rooms?: string[];
  dataChannelLabel?: string;
  pipelineSteps?: TStep[];
}

export interface WebRtcSectionDescriptor<
  TItem extends WebRtcSectionItemLike<unknown> = WebRtcSectionItemLike,
> {
  sectionId: WebRtcSectionId;
  dataKey: WebRtcSectionDataKey;
  title: string;
  idPrefix: string;
  inHandlePrefix: string;
  outHandlePrefix: string;
  placeholder: string;
  emptyText: string;
  addTitle: string;
  rowKindLabel: "emitter" | "consumer";
  inHandleTitle: (name: string) => string;
  outHandleTitle: (name: string) => string;
  _itemType?: TItem;
}

export interface NodeLike<TData = Record<string, unknown>> {
  id: string;
  type?: string;
  position?: { x: number; y: number };
  data?: TData;
}

export interface EdgeLike {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  type?: string;
  label?: string;
  data?: Record<string, unknown>;
}

export interface EndpointLikeRecord {
  id: string;
  nodeId: string;
  name: string;
  type: string;
  [key: string]: unknown;
}

export interface EventLikeRecord {
  id: string;
  nodeId: string;
  variant?: "publish" | "consume";
  name: string;
  brokerNodeId?: string;
  messagingResourceId?: string;
  [key: string]: unknown;
}
