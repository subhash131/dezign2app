import type {
  BackendEdge,
  BackendNode,
  EndpointLike,
  WebRtcEmitterItem,
  WebRtcListenerItem,
} from "@workspace/canvas/types";
import {
  getWebRtcClientListenerModeMeta,
  getWebRtcServerListenerModeMeta,
} from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/webRtcListenerModes";
import {
  getEndpointPipelineValidationIssues,
  isEndpointPipelineUnconfigured,
} from "./endpointValidation";

export interface WebRtcListenerValidationOptions {
  nodeId: string;
  role: "server" | "client";
  allNodes?: BackendNode[];
  allEdges?: BackendEdge[];
  counterpartyEmitters?: WebRtcEmitterItem[];
}

export interface WebRtcEmitterValidationOptions {
  role: "server" | "client";
}

function pushUnique(issues: string[], seen: Set<string>, msg: string) {
  if (!seen.has(msg)) {
    seen.add(msg);
    issues.push(msg);
  }
}

/**
 * Returns human-readable validation issues for a WebRtcNode listener item.
 */
export function getWebRtcListenerValidationIssues(
  listener: WebRtcListenerItem,
  options: WebRtcListenerValidationOptions,
): string[] {
  const {
    nodeId,
    role,
    allNodes = [],
    allEdges = [],
    counterpartyEmitters = [],
  } = options;

  const issues: string[] = [];
  const seen = new Set<string>();

  const modeMeta =
    role === "server"
      ? getWebRtcServerListenerModeMeta(listener.listenerMode)
      : getWebRtcClientListenerModeMeta(listener.listenerMode);

  if (modeMeta.needsEventName && !modeMeta.builtInEvent) {
    const resolvedEventName = (listener.eventName ?? listener.name ?? "").trim();
    if (!resolvedEventName) {
      pushUnique(issues, seen, "WebRTC listener event/channel name is required.");
    }
  }

  if (listener.sourceEmitterId) {
    const hasSource = counterpartyEmitters.some(
      (em) => em.id === listener.sourceEmitterId,
    );
    if (!hasSource) {
      pushUnique(
        issues,
        seen,
        "Referenced source WebRTC channel no longer exists on this node.",
      );
    }
  }

  const consumerLike = {
    ...listener,
    variant: "consume",
  } as unknown as EndpointLike;

  const pipelineIssues = getEndpointPipelineValidationIssues(
    consumerLike,
    nodeId,
    allNodes,
    allEdges,
  );
  for (const issue of pipelineIssues) {
    pushUnique(issues, seen, issue);
  }

  if (
    pipelineIssues.length === 0 &&
    isEndpointPipelineUnconfigured(consumerLike, nodeId, allNodes, allEdges)
  ) {
    pushUnique(
      issues,
      seen,
      "Listener pipeline has unconfigured steps or connections.",
    );
  }

  return issues;
}

/**
 * Returns human-readable validation issues for a WebRtcNode emitter/channel item.
 */
export function getWebRtcEmitterValidationIssues(
  emitter: WebRtcEmitterItem,
  _options: WebRtcEmitterValidationOptions,
): string[] {
  const issues: string[] = [];
  const seen = new Set<string>();

  if (!emitter.name?.trim()) {
    pushUnique(issues, seen, "Channel or event name is required.");
  }

  if (
    emitter.maxRetransmits !== undefined &&
    emitter.maxPacketLifeTime !== undefined
  ) {
    pushUnique(
      issues,
      seen,
      "RTCDataChannel cannot set both maxRetransmits and maxPacketLifeTime.",
    );
  }

  if (
    emitter.negotiated &&
    (emitter.channelId === undefined ||
      emitter.channelId < 0 ||
      emitter.channelId > 65534)
  ) {
    pushUnique(
      issues,
      seen,
      "Negotiated RTCDataChannel requires a channelId between 0 and 65534.",
    );
  }

  return issues;
}
