import { BackendEdge, PipelineStep } from "@workspace/canvas/types";
import { EdgeCleanupContext } from "../types";
import {
  extractInvokerTarget,
  pruneInvokerPipelineSteps,
} from "./invokerStepCleanup";

function parseRtcTargetEmitterId(handle: string | null | undefined): string | null {
  if (!handle) return null;
  const emitMatch = handle.match(/^webrtc-(?:client-)?emit-(?:in|out)-(.+)$/);
  return emitMatch?.[1] ?? null;
}

function getEdgeRtcEmitterId(edgeData: BackendEdge["data"]): string | null {
  const val = edgeData?.webrtcEmitterId;
  return typeof val === "string" ? val : null;
}

/**
 * Handles edge cleanup between WebRtcNodes (`webrtc-emit-in-<id>` / `webrtc-node-in`)
 * and invoking Service / Serverless / Worker endpoints or consumed events,
 * removing matching `webrtc_emit` pipeline steps when no remaining edge wires them.
 */
export function cleanWebRtcEdge(
  edge: BackendEdge,
  ctx: EdgeCleanupContext,
): void {
  const srcNode = ctx.currentState.nodes.find((n) => n.id === edge.source);
  const tgtNode = ctx.currentState.nodes.find((n) => n.id === edge.target);

  const isSourceRtc = srcNode?.type === "webrtc";
  const isTargetRtc = tgtNode?.type === "webrtc";
  if (!isSourceRtc && !isTargetRtc) return;

  const rtcNode = isSourceRtc ? srcNode! : tgtNode!;
  const invokerNode = isSourceRtc ? tgtNode : srcNode;
  if (!invokerNode) return;

  const isServiceInvoker =
    invokerNode.type === "service" ||
    invokerNode.type === "serverless" ||
    invokerNode.type === "worker";
  if (!isServiceInvoker) return;

  const rtcHandle = isSourceRtc ? edge.sourceHandle : edge.targetHandle;
  const invokerHandle = isSourceRtc ? edge.targetHandle : edge.sourceHandle;

  if (
    rtcHandle?.startsWith("webrtc-listen-") ||
    rtcHandle?.startsWith("webrtc-client-listen-") ||
    rtcHandle?.startsWith("webrtc-emit-out-") ||
    rtcHandle?.startsWith("webrtc-client-emit-out-")
  ) {
    return;
  }

  const emitterId =
    parseRtcTargetEmitterId(rtcHandle) ||
    getEdgeRtcEmitterId(edge.data);

  const { epId, evId } = extractInvokerTarget(
    invokerNode.id,
    invokerHandle,
    ctx,
  );
  if (!epId && !evId) return;

  const hasOtherEdge = ctx.nextEdges.some((e) => {
    if (!e) return false;
    const otherIsSrcRtc = e.source === rtcNode.id && e.target === invokerNode.id;
    const otherIsTgtRtc = e.target === rtcNode.id && e.source === invokerNode.id;
    if (!otherIsSrcRtc && !otherIsTgtRtc) return false;

    const otherRtcHandle = otherIsSrcRtc ? e.sourceHandle : e.targetHandle;
    if (
      otherRtcHandle?.startsWith("webrtc-listen-") ||
      otherRtcHandle?.startsWith("webrtc-client-listen-") ||
      otherRtcHandle?.startsWith("webrtc-emit-out-") ||
      otherRtcHandle?.startsWith("webrtc-client-emit-out-")
    ) {
      return false;
    }

    const otherEmitterId =
      parseRtcTargetEmitterId(otherRtcHandle) ||
      getEdgeRtcEmitterId(e.data);

    if (emitterId && otherEmitterId !== emitterId) {
      return false;
    }

    const otherInvokerHandle = otherIsSrcRtc ? e.targetHandle : e.sourceHandle;
    const target = extractInvokerTarget(invokerNode.id, otherInvokerHandle, ctx);
    if (epId) return target.epId === epId;
    if (evId) return target.evId === evId;
    return false;
  });

  if (hasOtherEdge) return;

  const shouldRemoveStep = (step: PipelineStep) =>
    step.type === "webrtc_emit" &&
    (step.webrtcNodeId === rtcNode.id || step.databaseId === rtcNode.id) &&
    (!emitterId || step.webrtcResourceId === emitterId);

  pruneInvokerPipelineSteps(epId, evId, ctx, shouldRemoveStep);
}
