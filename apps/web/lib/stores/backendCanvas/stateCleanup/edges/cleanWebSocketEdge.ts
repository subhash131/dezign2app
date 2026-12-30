import { BackendEdge, PipelineStep } from "@workspace/canvas/types";
import { EdgeCleanupContext } from "../types";
import {
  extractInvokerTarget,
  pruneInvokerPipelineSteps,
} from "./invokerStepCleanup";

function parseWsTargetEmitterId(handle: string | null | undefined): string | null {
  if (!handle) return null;
  const emitMatch = handle.match(/^ws-(?:client-)?emit-(?:in|out)-(.+)$/);
  return emitMatch?.[1] ?? null;
}

function getEdgeEmitterId(edgeData: BackendEdge["data"]): string | null {
  const val = (edgeData as Record<string, unknown> | undefined)?.websocketEmitterId;
  return typeof val === "string" ? val : null;
}

/**
 * Handles edge cleanup between WebSocket nodes (`ws-emit-in-<id>` / `ws-node-in`)
 * and invoking Service / Serverless / Worker endpoints or consumed events,
 * removing matching `websocket_emit` and `websocket` pipeline steps when no remaining edge wires them.
 */
export function cleanWebSocketEdge(
  edge: BackendEdge,
  ctx: EdgeCleanupContext,
): void {
  const srcNode = ctx.currentState.nodes.find((n) => n.id === edge.source);
  const tgtNode = ctx.currentState.nodes.find((n) => n.id === edge.target);

  const isSourceWs = srcNode?.type === "websocket";
  const isTargetWs = tgtNode?.type === "websocket";
  if (!isSourceWs && !isTargetWs) return;

  const wsNode = isSourceWs ? srcNode! : tgtNode!;
  const invokerNode = isSourceWs ? tgtNode : srcNode;
  if (!invokerNode) return;

  const isServiceInvoker =
    invokerNode.type === "service" ||
    invokerNode.type === "serverless" ||
    invokerNode.type === "worker" ||
    invokerNode.type === "api_gateway";
  if (!isServiceInvoker) return;

  const wsHandle = isSourceWs ? edge.sourceHandle : edge.targetHandle;
  const invokerHandle = isSourceWs ? edge.targetHandle : edge.sourceHandle;

  // Listener and outbound handles wire incoming messages or subscriptions, not emit steps.
  if (
    wsHandle?.startsWith("ws-listen-") ||
    wsHandle?.startsWith("ws-client-listen-") ||
    wsHandle?.startsWith("ws-emit-out-") ||
    wsHandle?.startsWith("ws-client-emit-out-")
  ) {
    return;
  }

  const emitterId =
    parseWsTargetEmitterId(wsHandle) ||
    getEdgeEmitterId(edge.data);

  const { epId, evId } = extractInvokerTarget(
    invokerNode.id,
    invokerHandle,
    ctx,
  );
  if (!epId && !evId) return;

  const hasOtherEdge = ctx.nextEdges.some((e) => {
    if (!e) return false;
    const otherIsSrcWs = e.source === wsNode.id && e.target === invokerNode.id;
    const otherIsTgtWs = e.target === wsNode.id && e.source === invokerNode.id;
    if (!otherIsSrcWs && !otherIsTgtWs) return false;

    const otherWsHandle = otherIsSrcWs ? e.sourceHandle : e.targetHandle;
    if (
      otherWsHandle?.startsWith("ws-listen-") ||
      otherWsHandle?.startsWith("ws-client-listen-") ||
      otherWsHandle?.startsWith("ws-emit-out-") ||
      otherWsHandle?.startsWith("ws-client-emit-out-")
    ) {
      return false;
    }

    const otherEmitterId =
      parseWsTargetEmitterId(otherWsHandle) ||
      getEdgeEmitterId(e.data);

    if (emitterId && otherEmitterId !== emitterId) {
      return false;
    }

    const otherInvokerHandle = otherIsSrcWs ? e.targetHandle : e.sourceHandle;
    const target = extractInvokerTarget(invokerNode.id, otherInvokerHandle, ctx);
    if (epId) return target.epId === epId;
    if (evId) return target.evId === evId;
    return false;
  });

  if (hasOtherEdge) return;

  const shouldRemoveStep = (step: PipelineStep) =>
    step.type === "websocket_emit" &&
    (step.websocketNodeId === wsNode.id || step.databaseId === wsNode.id) &&
    (!emitterId || step.websocketResourceId === emitterId);

  pruneInvokerPipelineSteps(epId, evId, ctx, shouldRemoveStep);
}
