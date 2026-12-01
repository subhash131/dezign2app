import { BackendEdge } from "@/types/canvas";
import { EdgeCleanupContext } from "../types";

/**
 * Handles edge cleanup between WebApp nodes and Auth nodes,
 * clearing authNodeId if disconnected.
 */
export function cleanAuthEdge(
  edge: BackendEdge,
  ctx: EdgeCleanupContext,
): void {
  const srcNode = ctx.currentState.nodes.find((n) => n.id === edge.source);
  const tgtNode = ctx.currentState.nodes.find((n) => n.id === edge.target);
  const webAppNode =
    srcNode?.type === "webApp"
      ? srcNode
      : tgtNode?.type === "webApp"
        ? tgtNode
        : null;
  const authNode =
    srcNode?.type === "auth"
      ? srcNode
      : tgtNode?.type === "auth"
        ? tgtNode
        : null;

  const emailNode =
    srcNode?.type === "email"
      ? srcNode
      : tgtNode?.type === "email"
        ? tgtNode
        : null;

  if (emailNode && authNode && authNode.data?.emailPlugin) {
    const stillConnected = ctx.nextEdges.some(
      (e) =>
        e &&
        ((e.source === emailNode.id && e.target === authNode.id) ||
          (e.target === emailNode.id && e.source === authNode.id)),
    );
    if (!stillConnected) {
      ctx.nodesChanged = true;
      const updatedNode = {
        ...authNode,
        data: { ...authNode.data, emailPlugin: undefined },
      };
      ctx.nextNodes = ctx.nextNodes.map((n) =>
        n.id === authNode.id ? updatedNode : n,
      );
      ctx.pendingNodeUpserts.push(updatedNode);
    }
  }

  const paymentsNode =
    srcNode?.type === "payments"
      ? srcNode
      : tgtNode?.type === "payments"
        ? tgtNode
        : null;

  if (paymentsNode && authNode && authNode.data?.paymentsPlugin) {
    const stillConnected = ctx.nextEdges.some(
      (e) =>
        e &&
        ((e.source === paymentsNode.id && e.target === authNode.id) ||
          (e.target === paymentsNode.id && e.source === authNode.id)),
    );
    if (!stillConnected) {
      ctx.nodesChanged = true;
      const updatedNode = {
        ...authNode,
        data: { ...authNode.data, paymentsPlugin: undefined },
      };
      ctx.nextNodes = ctx.nextNodes.map((n) =>
        n.id === authNode.id ? updatedNode : n,
      );
      ctx.pendingNodeUpserts.push(updatedNode);
    }
  }

  if (webAppNode && paymentsNode && webAppNode.data?.paymentsNodeId === paymentsNode.id) {
    const stillConnected = ctx.nextEdges.some(
      (e) =>
        e &&
        ((e.source === webAppNode.id && e.target === paymentsNode.id) ||
          (e.target === webAppNode.id && e.source === paymentsNode.id)),
    );
    if (!stillConnected) {
      ctx.nodesChanged = true;
      const updatedNode = {
        ...webAppNode,
        data: { ...webAppNode.data, paymentsNodeId: undefined },
      };
      ctx.nextNodes = ctx.nextNodes.map((n) =>
        n.id === webAppNode.id ? updatedNode : n,
      );
      ctx.pendingNodeUpserts.push(updatedNode);
    }
  }

  if (webAppNode && emailNode && webAppNode.data?.emailNodeId === emailNode.id) {
    const stillConnected = ctx.nextEdges.some(
      (e) =>
        e &&
        ((e.source === webAppNode.id && e.target === emailNode.id) ||
          (e.target === webAppNode.id && e.source === emailNode.id)),
    );
    if (!stillConnected) {
      ctx.nodesChanged = true;
      const updatedNode = {
        ...webAppNode,
        data: { ...webAppNode.data, emailNodeId: undefined },
      };
      ctx.nextNodes = ctx.nextNodes.map((n) =>
        n.id === webAppNode.id ? updatedNode : n,
      );
      ctx.pendingNodeUpserts.push(updatedNode);
    }
  }

  if (webAppNode && authNode && webAppNode.data?.authNodeId === authNode.id) {
    const stillConnected = ctx.nextEdges.some(
      (e) =>
        e &&
        ((e.source === webAppNode.id && e.target === authNode.id) ||
          (e.target === webAppNode.id && e.source === authNode.id)),
    );
    if (!stillConnected) {
      ctx.nodesChanged = true;
      const updatedNode = {
        ...webAppNode,
        data: { ...webAppNode.data, authNodeId: undefined },
      };
      ctx.nextNodes = ctx.nextNodes.map((n) =>
        n.id === webAppNode.id ? updatedNode : n,
      );
      ctx.pendingNodeUpserts.push(updatedNode);
    }
  }
}
