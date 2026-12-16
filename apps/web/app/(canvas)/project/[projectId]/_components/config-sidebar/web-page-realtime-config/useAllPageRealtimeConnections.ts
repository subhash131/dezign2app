import { useMemo } from "react";
import {
  BackendNode,
  BackendEdge,
  RealtimeConnection,
  ClientDeliveryProtocol,
  PipelineStep,
  PipelineStepDraft,
} from "@workspace/canvas/types";
import { EventWithNode, EndpointWithNode } from "@/lib/stores/backendCanvasStore";

export interface MergedPageRealtimeConnection extends RealtimeConnection {
  isDerived?: boolean;
}

export function derivePageRealtimeConnections({
  nodeId,
  nodes,
  edges,
  events,
  endpoints,
  dedupeEmbeddedServiceItems = false,
}: {
  nodeId: string;
  nodes: BackendNode[];
  edges: BackendEdge[];
  events: EventWithNode[];
  endpoints: EndpointWithNode[];
  dedupeEmbeddedServiceItems?: boolean;
}): MergedPageRealtimeConnection[] {
  const derived: MergedPageRealtimeConnection[] = [];
  const nodeById = new Map<string, BackendNode>();
  for (const n of nodes) nodeById.set(n.id, n);

  const edgesBySource = new Map<string, BackendEdge[]>();
  for (const e of edges) {
    let list = edgesBySource.get(e.source);
    if (!list) {
      list = [];
      edgesBySource.set(e.source, list);
    }
    list.push(e);
  }

  const endpointIdSet = dedupeEmbeddedServiceItems ? new Set(endpoints.map((e) => e.id)) : null;
  const eventIdSet = dedupeEmbeddedServiceItems ? new Set(events.map((e) => e.id)) : null;

  const isStepTargetingNode = (
    step: PipelineStep | PipelineStepDraft,
    sourceItemId: string,
    sourceNodeId: string,
  ): boolean => {
    if (step.clientDeliveryTargetServerId) {
      if (step.clientDeliveryTargetServerId === nodeId) return true;
    }

    if (step.clientDeliveryTargetPageId) {
      if (step.clientDeliveryTargetPageId === nodeId) return true;
    }

    if (
      Array.isArray(step.clientDeliveryTargetMappings) &&
      step.clientDeliveryTargetMappings.some(
        (m) => m.targetPageId === nodeId || m.targetServerId === nodeId,
      )
    ) {
      return true;
    }

    if (step.clientDeliveryPageRefNodeId) {
      const pr = nodeById.get(step.clientDeliveryPageRefNodeId);
      if (pr && pr.type === "page_ref") {
        return pr.data?.targetPageId === nodeId || pr.data?.pageRefId === nodeId;
      }
    }

    const outEdges = edgesBySource.get(sourceNodeId);
    if (!outEdges) return false;
    return outEdges.some((e) => {
      const matchesHandle =
        !e.sourceHandle ||
        e.sourceHandle.includes(sourceItemId) ||
        e.sourceHandle === `endpoint-out-${sourceItemId}` ||
        e.sourceHandle === `consumedEvents-out-${sourceItemId}` ||
        e.sourceHandle === `ws-out-${step.id}`;
      if (!matchesHandle) return false;
      if (e.target === nodeId && (e.sourceHandle === `ws-out-${step.id}` || e.data?.isPushToClient)) {
        return true;
      }
      const targetNode = nodeById.get(e.target);
      return Boolean(
        targetNode &&
          targetNode.type === "page_ref" &&
          (targetNode.data?.targetPageId === nodeId || targetNode.data?.pageRefId === nodeId),
      );
    });
  };

  const checkSteps = (
    steps: (PipelineStep | PipelineStepDraft)[] | undefined,
    sourceNodeId: string,
    sourceItemName: string,
    sourceItemId: string,
    sourceItemType: "endpoint" | "event",
  ) => {
    if (!steps) return;
    steps.forEach((step, idx) => {
      const isRealtimeStep =
        (step.type === "sse" ||
          step.type === "websocket_emit" ||
          step.type === "webrtc_emit" ||
          step.type === "webhook_push") &&
        isStepTargetingNode(step, sourceItemId, sourceNodeId);

      const isLangGraphStreaming =
        step.type === "langgraph_invoke" &&
        Boolean(step.langGraphStreamingEnabled) &&
        (step.langGraphStreamingProtocol === "sse" ||
          step.langGraphStreamingProtocol === "websocket" ||
          !step.langGraphStreamingProtocol) &&
        isStepTargetingNode(step, sourceItemId, sourceNodeId);

      if (isRealtimeStep || isLangGraphStreaming) {
        const sourceNode = nodeById.get(sourceNodeId);
        const proto: ClientDeliveryProtocol = isLangGraphStreaming
          ? step.langGraphStreamingProtocol === "websocket"
            ? "WEBSOCKET"
            : "SSE"
          : step.type === "sse"
            ? "SSE"
            : step.type === "websocket_emit"
              ? "WEBSOCKET"
              : step.type === "webrtc_emit"
                ? "WEBRTC"
                : step.type === "webhook_push"
                  ? "API_PUSH"
                  : (step.clientDeliveryProtocol ?? "SSE");

        const wsCfg = proto === "WEBSOCKET" ? step.clientDeliverySocketIo : undefined;
        const eventName =
          wsCfg?.eventName ||
          step.clientDeliveryEventName ||
          (isLangGraphStreaming
            ? (proto === "WEBSOCKET" ? "agent_stream" : (sourceItemName || step.name || "message"))
            : (sourceItemName || "message"));

        const room =
          wsCfg?.rooms?.[0] ||
          step.clientDeliveryRoom ||
          (isLangGraphStreaming ? step.langGraphStreamingRoom : undefined);

        const stepName =
          step.name ||
          (isLangGraphStreaming ? "LangGraph Agent" : "Push to Client");

        derived.push({
          id: step.id,
          protocol: proto,
          eventName,
          room,
          description: sourceItemName || step.name,
          sourceServiceNodeId: sourceNodeId,
          sourceServiceLabel: sourceNode?.data?.label || sourceNode?.type || "Service",
          sourceEventId: sourceItemId,
          sourceItemName,
          sourceItemType,
          sourceStepName: stepName,
          sourceStepType: step.type,
          sourceStepIndex: idx + 1,
          isDerived: true,
          isLangGraph: isLangGraphStreaming,
        });
      }
      if (step.thenSteps) checkSteps(step.thenSteps, sourceNodeId, sourceItemName, sourceItemId, sourceItemType);
      if (step.elseSteps) checkSteps(step.elseSteps, sourceNodeId, sourceItemName, sourceItemId, sourceItemType);
      if (step.trySteps) checkSteps(step.trySteps, sourceNodeId, sourceItemName, sourceItemId, sourceItemType);
      if (step.catchSteps) checkSteps(step.catchSteps, sourceNodeId, sourceItemName, sourceItemId, sourceItemType);
      if (step.loopBody) checkSteps(step.loopBody, sourceNodeId, sourceItemName, sourceItemId, sourceItemType);
      if (step.switchCases) {
        step.switchCases.forEach((c) => checkSteps(c.steps, sourceNodeId, sourceItemName, sourceItemId, sourceItemType));
      }
      if (step.switchDefault) checkSteps(step.switchDefault, sourceNodeId, sourceItemName, sourceItemId, sourceItemType);
      if (step.parallelBranches) {
        step.parallelBranches.forEach((b) => checkSteps(b.steps, sourceNodeId, sourceItemName, sourceItemId, sourceItemType));
      }
    });
  };

  events.forEach((ev) => {
    if (ev.pipelineSteps && ev.nodeId) {
      checkSteps(ev.pipelineSteps, ev.nodeId, ev.name || "Event", ev.id, "event");
    }
  });

  endpoints.forEach((ep) => {
    if (ep.pipelineSteps && ep.nodeId) {
      checkSteps(ep.pipelineSteps, ep.nodeId, ep.name || "Endpoint", ep.id, "endpoint");
    }
  });

  nodes.forEach((n) => {
    if (n.type === "service" && Array.isArray(n.data?.endpoints)) {
      n.data.endpoints.forEach((ep: { pipelineSteps?: PipelineStep[]; name?: string; id: string }) => {
        if ((!endpointIdSet || !endpointIdSet.has(ep.id)) && ep.pipelineSteps) {
          checkSteps(ep.pipelineSteps, n.id, ep.name || "Endpoint", ep.id, "endpoint");
        }
      });
    }
    if (n.type === "service" && Array.isArray(n.data?.consumedEvents)) {
      n.data.consumedEvents.forEach((ev: { pipelineSteps?: PipelineStep[]; name?: string; id: string }) => {
        if ((!eventIdSet || !eventIdSet.has(ev.id)) && ev.pipelineSteps) {
          checkSteps(ev.pipelineSteps, n.id, ev.name || "Event", ev.id, "event");
        }
      });
    }
  });

  return derived;
}

export function useAllPageRealtimeConnections({
  nodeId,
  pageNode,
  nodes,
  edges,
  events,
  endpoints,
}: {
  nodeId: string;
  pageNode?: BackendNode;
  nodes: BackendNode[];
  edges: BackendEdge[];
  events: EventWithNode[];
  endpoints: EndpointWithNode[];
}): MergedPageRealtimeConnection[] {
  return useMemo(() => {
    const derived = derivePageRealtimeConnections({ nodeId, nodes, edges, events, endpoints });

    const manualConnections: RealtimeConnection[] = pageNode?.data?.realtimeConnections || [];
    const connectionsMap = new Map<string, RealtimeConnection>();
    manualConnections.forEach((c) => connectionsMap.set(c.id, c));

    const derivedIds = new Set(derived.map((d) => d.id));

    const derivedWithBindings: MergedPageRealtimeConnection[] = derived.map((d) => {
      const match = connectionsMap.get(d.id);
      return {
        ...d,
        storeActionBinding: match?.storeActionBinding || d.storeActionBinding,
        storeActionBindings: match?.storeActionBindings || d.storeActionBindings,
        actionSteps: match?.actionSteps || d.actionSteps,
        subscriptionBindings: match?.subscriptionBindings || d.subscriptionBindings,
      };
    });

    const manualOnly: MergedPageRealtimeConnection[] = manualConnections
      .filter((c) => !derivedIds.has(c.id))
      .map((c) => {
        const linkedWsNode = c.websocketNodeId
          ? nodes.find((n) => n.id === c.websocketNodeId && n.type === "websocket")
          : undefined;
        return {
          ...c,
          isDerived: Boolean(linkedWsNode),
          ...(linkedWsNode
            ? {
                sourceServiceLabel:
                  c.sourceServiceLabel || linkedWsNode.data?.label || "WebSocket",
              }
            : {}),
        };
      });

    return [...derivedWithBindings, ...manualOnly];
  }, [nodeId, pageNode, nodes, edges, events, endpoints]);
}
