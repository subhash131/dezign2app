import { useMemo } from "react";
import {
  BackendNode,
  BackendEdge,
  EndpointWithNode,
  EventWithNode,
  KafkaTopic,
} from "@/types/canvas";
import { PipelineStepDraft } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/pipeline-step-editor/types";
import {
  useBackendCanvasStore,
  getCombinedCanvasNodes,
} from "@/lib/stores/backendCanvasStore";
import { collectNestedSteps, isStepInputUnconfigured } from "./stepValidation";
import { isEndpointPipelineUnconfigured } from "./endpointValidation";
import { hydrateEntityDbOperationsForSteps } from "./hydrateDbOperations";
import { toVarName } from "@/lib/compiler/utils";

/**
 * Checks if a specific canvas node has a pipeline error (either as a host node
 * with unconfigured endpoints/consumers, or as a target node with unmapped required inputs).
 */
export function isNodePipelineUnconfigured(
  nodeId: string,
  allNodes: BackendNode[] = [],
  allEdges: BackendEdge[] = [],
  allEndpoints: EndpointWithNode[] = [],
  allEvents: EventWithNode[] = [],
): boolean {
  const targetNode = allNodes.find((n) => n.id === nodeId);
  if (!targetNode) return false;

  // 1. Host Compute / Gateway Nodes (Service, Serverless, API Gateway)
  if (
    targetNode.type === "service" ||
    targetNode.type === "serverless" ||
    targetNode.type === "api_gateway"
  ) {
    const nodeEndpoints = allEndpoints.filter((e) => e.nodeId === nodeId);
    const hasUnconfiguredEndpoint = nodeEndpoints.some((ep) =>
      isEndpointPipelineUnconfigured(ep, nodeId, allNodes, allEdges),
    );
    if (hasUnconfiguredEndpoint) return true;

    const nodeEvents = allEvents.filter(
      (ev) => ev.nodeId === nodeId && ev.variant === "consume",
    );
    const hasUnconfiguredEvent = nodeEvents.some((ev) =>
      isEndpointPipelineUnconfigured(ev, nodeId, allNodes, allEdges),
    );
    if (hasUnconfiguredEvent) return true;

    return false;
  }

  // 2. Resource / Target Nodes referenced by pipeline steps
  const allSteps: PipelineStepDraft[] = [];
  for (const ep of allEndpoints) {
    const epSteps = ep.pipelineSteps;
    if (epSteps) {
      for (const step of epSteps) {
        allSteps.push(step, ...collectNestedSteps(step));
      }
    }
  }
  for (const ev of allEvents) {
    const evSteps = ev.pipelineSteps;
    if (evSteps) {
      for (const step of evSteps) {
        allSteps.push(step, ...collectNestedSteps(step));
      }
    }
  }

  // A) Kafka Broker Node
  if (
    targetNode.type === "kafka" ||
    targetNode.type === "eventstream" ||
    (targetNode.type === "queue" &&
      targetNode.data?.implementation?.toLowerCase() === "kafka")
  ) {
    const topics: KafkaTopic[] = targetNode.data?.topics || [];
    const topicIds = new Set(topics.map((t) => t.id).filter(Boolean));

    const relevantKafkaSteps = allSteps.filter(
      (s) =>
        s.enabled !== false &&
        s.type === "kafka_publish" &&
        (s.brokerNodeId === nodeId ||
          (s.messagingResourceId && topicIds.has(s.messagingResourceId)) ||
          (s.operationId && topicIds.has(s.operationId)) ||
          (s.functionRef?.name &&
            topics.some(
              (t) =>
                s.functionRef?.name?.toLowerCase() ===
                  `publish${t.name?.toLowerCase()}` ||
                (s.functionRef?.name?.toLowerCase() === "publishkafkaevent" &&
                  s.brokerNodeId === nodeId),
            ))),
    );

    if (
      relevantKafkaSteps.some((step) => isStepInputUnconfigured(step, allNodes))
    ) {
      return true;
    }
  }

  // B) Redis Cache Node
  if (targetNode.type === "redis-cache") {
    const schemaRef = targetNode.data?.schemaRef;
    const dbId = targetNode.data?.databaseId;

    const relevantRedisSteps = allSteps.filter(
      (s) =>
        s.enabled !== false &&
        s.type === "redis_operation" &&
        (s.tableNodeId === nodeId ||
          s.tableNodeId === schemaRef ||
          s.databaseId === nodeId ||
          s.databaseId === dbId),
    );

    if (
      relevantRedisSteps.some((step) => isStepInputUnconfigured(step, allNodes))
    ) {
      return true;
    }
  }

  // C) Database Table Reference Node
  if (targetNode.type === "db_ref") {
    const tableRef = targetNode.data?.tableRef || targetNode.id;

    const relevantDbSteps = allSteps.filter(
      (s) =>
        s.enabled !== false &&
        s.type === "db_operation" &&
        (s.tableNodeId === nodeId ||
          s.tableNodeId === tableRef ||
          s.databaseId === nodeId),
    );

    const validationNodes = hydrateEntityDbOperationsForSteps(
      allNodes,
      relevantDbSteps,
    );

    if (
      relevantDbSteps.some((step) =>
        isStepInputUnconfigured(step, validationNodes),
      )
    ) {
      return true;
    }
  }

  // C2) Storage Operation Reference Node
  if (
    targetNode.type === "storage_operation_ref" ||
    targetNode.type === "storage_ref" ||
    targetNode.type === "bucket_ref"
  ) {
    const storageNodeId = targetNode.data?.storageNodeId || targetNode.id;
    const bucketId = targetNode.data?.bucketId || targetNode.data?.bucketName;

    const relevantStorageSteps = allSteps.filter(
      (s) =>
        s.enabled !== false &&
        s.type === "storage_operation" &&
        (s.storageNodeId === nodeId ||
          s.storageNodeId === storageNodeId ||
          s.brokerNodeId === storageNodeId) &&
        (!bucketId || s.bucketId === bucketId),
    );

    if (
      relevantStorageSteps.some((step) => isStepInputUnconfigured(step, allNodes))
    ) {
      return true;
    }
  }

  // D) Transformer Node or Transformer Ref Node
  if (
    targetNode.type === "transformer" ||
    targetNode.type === "transformer_ref"
  ) {
    let effectiveInputSchema = targetNode.data?.inputSchema;
    if (targetNode.type === "transformer_ref" && targetNode.data?.transformerRef) {
      const master = allNodes.find(
        (m) =>
          m.type === "transformer" &&
          (m.id === targetNode.data?.transformerRef ||
            m.data?.functionName === targetNode.data?.transformerRef ||
            m.data?.label === targetNode.data?.transformerRef ||
            (targetNode.data?.transformerRef && (
              toVarName(m.data?.functionName || "") === toVarName(targetNode.data.transformerRef) ||
              toVarName(m.data?.label || "") === toVarName(targetNode.data.transformerRef)
            ))),
      );
      if (master) {
        effectiveInputSchema = master.data?.inputSchema;
      }
    }

    const hasConfiguredInputFields =
      Array.isArray(effectiveInputSchema) &&
      effectiveInputSchema.some(
        (f) => Boolean(f && f.name && f.name.trim().length > 0 && f.required !== false),
      );

    // If the transformer has no required input fields configured, it takes func() with no args
    if (!hasConfiguredInputFields) {
      return false;
    }

    const fnName =
      targetNode.data?.functionName || targetNode.data?.label || "";
    const masterRef = targetNode.data?.transformerRef;

    const relevantTransformSteps = allSteps.filter(
      (s) =>
        s.enabled !== false &&
        s.type === "transform" &&
        (s.transformerNodeId === nodeId ||
          (fnName && (s.functionRef?.name === fnName || toVarName(s.functionRef?.name || "") === toVarName(fnName))) ||
          (masterRef && (s.functionRef?.name === masterRef || toVarName(s.functionRef?.name || "") === toVarName(masterRef))) ||
          (targetNode.data?.label &&
            (s.functionRef?.name === targetNode.data.label || toVarName(s.functionRef?.name || "") === toVarName(targetNode.data.label)))),
    );

    if (
      relevantTransformSteps.some((step) =>
        isStepInputUnconfigured(step, allNodes),
      )
    ) {
      return true;
    }
  }

  // E) Page Ref Node (for sse steps)
  if (targetNode.type === "page_ref") {
    const targetPageId = targetNode.data?.targetPageId;

    const relevantPushSteps = allSteps.filter(
      (s) =>
        s.enabled !== false &&
        s.type === "sse" &&
        (s.clientDeliveryPageRefNodeId === nodeId ||
          s.clientDeliveryTargetPageId === nodeId ||
          (targetPageId && s.clientDeliveryTargetPageId === targetPageId)),
    );

    if (
      relevantPushSteps.some((step) => isStepInputUnconfigured(step, allNodes))
    ) {
      return true;
    }
  }

  // H) WebSocket Node (for websocket_emit steps referencing this WebSocket node)
  if (targetNode.type === "websocket") {
    const relevantWsSteps = allSteps.filter(
      (s) =>
        s.enabled !== false &&
        s.type === "websocket_emit" &&
        s.websocketNodeId === nodeId,
    );

    if (
      relevantWsSteps.some((step) => isStepInputUnconfigured(step, allNodes))
    ) {
      return true;
    }
  }

  // I) WebRTC Node (for webrtc_emit steps referencing this WebRTC node)
  if (targetNode.type === "webrtc") {
    const relevantRtcSteps = allSteps.filter(
      (s) =>
        s.enabled !== false &&
        s.type === "webrtc_emit" &&
        s.webrtcNodeId === nodeId,
    );

    if (
      relevantRtcSteps.some((step) => isStepInputUnconfigured(step, allNodes))
    ) {
      return true;
    }
  }

  // F) External Service Node
  if (targetNode.type === "external") {
    const relevantExtSteps = allSteps.filter(
      (s) =>
        s.enabled !== false &&
        s.type === "external_call" &&
        (s.externalNodeId === nodeId || s.databaseId === nodeId),
    );

    if (
      relevantExtSteps.some((step) => isStepInputUnconfigured(step, allNodes))
    ) {
      return true;
    }
  }

  // G) LangGraph Agent Node
  if (targetNode.type === "langgraph") {
    const relevantLgSteps = allSteps.filter(
      (s) =>
        s.enabled !== false &&
        s.type === "langgraph_invoke" &&
        s.langGraphTargetNodeId === nodeId,
    );

    if (
      relevantLgSteps.some((step) => isStepInputUnconfigured(step, allNodes))
    ) {
      return true;
    }
  }

  return false;
}

/**
 * React hook to check if a specific node has a pipeline error.
 */
export function useNodePipelineError(nodeId: string): boolean {
  const allNodes = useBackendCanvasStore(getCombinedCanvasNodes);
  const allEdges = useBackendCanvasStore((s) => s.edges);
  const allEndpoints = useBackendCanvasStore((s) => s.endpoints);
  const allEvents = useBackendCanvasStore((s) => s.events);

  return useMemo(
    () =>
      isNodePipelineUnconfigured(
        nodeId,
        allNodes,
        allEdges,
        allEndpoints,
        allEvents,
      ),
    [nodeId, allNodes, allEdges, allEndpoints, allEvents],
  );
}
