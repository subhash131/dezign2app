import {
  Endpoint,
  BackendNode,
  WebSocketListenerItem,
} from "@workspace/canvas/types";
import { ConnectedTransformer } from "@/types/canvas";
import { PipelineStepDraft } from "./types";
import {
  cleanupRedisCacheConnection,
  ensureRedisCacheConnection,
  cleanupDatabaseRefConnection,
  ensureDatabaseRefConnection,
  updateDatabaseRefConnection,
  cleanupPageRefConnection,
  ensurePageRefConnection,
  cleanupServerPushConnection,
  ensureServerPushConnection,
  cleanupStorageOperationRefConnection,
  ensureStorageOperationRefConnection,
  cleanupLangGraphConnection,
  ensureLangGraphConnection,
  cleanupTransformerConnection,
  ensureTransformerConnection,
  cleanupServiceCallConnection,
  ensureServiceCallConnection,
  cleanupEmailTemplateConnection,
  ensureEmailTemplateConnection,
  cleanupPaymentsConnection,
  ensurePaymentsConnection,
  resolvePaymentsStepSourceHandle,
  cleanupWebSocketEmitConnection,
  ensureWebSocketEmitConnection,
  cleanupWebRtcEmitConnection,
  ensureWebRtcEmitConnection,
} from "./utils";
import { removeDerivedConnection } from "./pushToClientUtils";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";

export interface HandleStepUpdateCanvasEffectsParams {
  prevStep: PipelineStepDraft;
  updatedStep: PipelineStepDraft;
  remainingSteps: PipelineStepDraft[];
  serviceNodeId?: string;
  canvasTargetNodeId?: string;
  canvasTargetHandle?: string;
  canvasSourceHandle?: string;
  endpointId?: string;
  consumedEventId?: string;
  allNodes: BackendNode[];
  isNested: boolean;
}

export function handleStepUpdateCanvasEffects({
  prevStep,
  updatedStep,
  remainingSteps,
  serviceNodeId,
  canvasTargetNodeId,
  canvasTargetHandle,
  canvasSourceHandle,
  endpointId,
  consumedEventId,
  allNodes,
  isNested,
}: HandleStepUpdateCanvasEffectsParams): void {
  const attachNodeId = canvasTargetNodeId || serviceNodeId;
  if (prevStep.type === "redis_operation" && updatedStep.type !== "redis_operation") {
    if (!isNested) {
      cleanupRedisCacheConnection({
        tableNodeId: prevStep.tableNodeId,
        databaseId: prevStep.databaseId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        targetHandle: canvasTargetHandle,
        remainingSteps,
      });
    }
  } else if (
    prevStep.type === "redis_operation" &&
    updatedStep.type === "redis_operation" &&
    prevStep.tableNodeId &&
    prevStep.tableNodeId !== updatedStep.tableNodeId
  ) {
    if (!isNested) {
      cleanupRedisCacheConnection({
        tableNodeId: prevStep.tableNodeId,
        databaseId: prevStep.databaseId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        targetHandle: canvasTargetHandle,
        remainingSteps,
      });
    }
    if (updatedStep.tableNodeId) {
      ensureRedisCacheConnection({
        schemaId: updatedStep.tableNodeId,
        instanceId: updatedStep.databaseId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        targetHandle: canvasTargetHandle,
      });
    }
  }

  if (prevStep.type === "db_operation" && updatedStep.type !== "db_operation") {
    if (!isNested) {
      cleanupDatabaseRefConnection({
        stepId: prevStep.id,
        dbRefNodeId: prevStep.dbRefNodeId,
        tableNodeId: prevStep.tableNodeId,
        databaseId: prevStep.databaseId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        targetHandle: canvasTargetHandle,
        functionName: prevStep.functionRef?.name || prevStep.operationId,
        remainingSteps,
      });
    }
  } else if (
    prevStep.type === "db_operation" &&
    updatedStep.type === "db_operation" &&
    (prevStep.tableNodeId !== updatedStep.tableNodeId ||
      prevStep.databaseId !== updatedStep.databaseId ||
      prevStep.functionRef?.name !== updatedStep.functionRef?.name ||
      prevStep.operationId !== updatedStep.operationId)
  ) {
    if (!isNested) {
      const res = updateDatabaseRefConnection({
        stepId: updatedStep.id,
        dbRefNodeId: updatedStep.dbRefNodeId || prevStep.dbRefNodeId,
        prevTableNodeId: prevStep.tableNodeId,
        prevDatabaseId: prevStep.databaseId,
        prevFunctionName: prevStep.functionRef?.name || prevStep.operationId,
        newTableNodeId: updatedStep.tableNodeId,
        newDatabaseId: updatedStep.databaseId,
        newFunctionName: updatedStep.functionRef?.name || updatedStep.operationId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        targetHandle: canvasTargetHandle,
        remainingSteps,
      });
      if (res?.dbRefNodeId) {
        updatedStep.dbRefNodeId = res.dbRefNodeId;
      }
    }
  }

  const isRealtimeDeliveryStep = (t?: string) =>
    t === "sse" || t === "webhook_push";

  if (
    isRealtimeDeliveryStep(prevStep.type) &&
    !isRealtimeDeliveryStep(updatedStep.type)
  ) {
    if (!isNested) {
      cleanupPageRefConnection({
        pageRefNodeId: prevStep.clientDeliveryPageRefNodeId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        sourceHandle: canvasSourceHandle,
        remainingSteps,
      });
      if (prevStep.clientDeliveryTargetPageId) {
        const store = useBackendCanvasStore.getState();
        removeDerivedConnection(store, prevStep.clientDeliveryTargetPageId, prevStep.id);
      }
      if (prevStep.clientDeliveryTargetServerId) {
        cleanupServerPushConnection({
          targetServerId: prevStep.clientDeliveryTargetServerId,
          serviceNodeId: attachNodeId,
          endpointId,
          consumedEventId,
          sourceHandle: canvasSourceHandle,
          remainingSteps,
        });
      }
    }
  } else if (!isRealtimeDeliveryStep(prevStep.type) && isRealtimeDeliveryStep(updatedStep.type)) {
    const allWebPageNodes = allNodes.filter((n) => n.type === "webPage");
    const targetPageId = updatedStep.clientDeliveryTargetPageId || allWebPageNodes[0]?.id;
    if (updatedStep.clientDeliveryTargetServerId) {
      ensureServerPushConnection({
        targetServerId: updatedStep.clientDeliveryTargetServerId,
        targetEndpointId: updatedStep.clientDeliveryTargetEndpointId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        sourceHandle: canvasSourceHandle,
        stepId: updatedStep.id,
      });
    } else if (
      targetPageId &&
      updatedStep.type !== "webhook_push" &&
      updatedStep.clientDeliveryProtocol !== "API_PUSH"
    ) {
      const connectionResult = ensurePageRefConnection({
        targetPageId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        sourceHandle: canvasSourceHandle,
        stepId: updatedStep.id,
      });
      if (connectionResult) {
        updatedStep.clientDeliveryPageRefNodeId = connectionResult.pageRefNodeId;
        if (!updatedStep.clientDeliveryTargetPageId && connectionResult.targetPageId) {
          updatedStep.clientDeliveryTargetPageId = connectionResult.targetPageId;
        }
      }
    }
  }

  if (prevStep.type === "storage_operation" && updatedStep.type !== "storage_operation") {
    if (!isNested) {
      cleanupStorageOperationRefConnection({
        storageNodeId: prevStep.storageNodeId || prevStep.brokerNodeId,
        bucketId: prevStep.bucketId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        targetHandle: canvasTargetHandle,
        functionName: prevStep.functionRef?.name || prevStep.operationId,
        remainingSteps,
      });
    }
  } else if (
    (prevStep.type === "storage_operation" && updatedStep.type === "storage_operation") ||
    (prevStep.type !== "storage_operation" && updatedStep.type === "storage_operation")
  ) {
    if (
      !isNested &&
      prevStep.type === "storage_operation" &&
      (prevStep.storageNodeId !== updatedStep.storageNodeId ||
        prevStep.bucketId !== updatedStep.bucketId ||
        prevStep.functionRef?.name !== updatedStep.functionRef?.name ||
        prevStep.operationId !== updatedStep.operationId)
    ) {
      cleanupStorageOperationRefConnection({
        storageNodeId: prevStep.storageNodeId || prevStep.brokerNodeId,
        bucketId: prevStep.bucketId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        targetHandle: canvasTargetHandle,
        functionName: prevStep.functionRef?.name || prevStep.operationId,
        remainingSteps,
      });
    }

    if (updatedStep.type === "storage_operation") {
      ensureStorageOperationRefConnection({
        storageNodeId: updatedStep.storageNodeId || updatedStep.brokerNodeId,
        bucketId: updatedStep.bucketId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        targetHandle: canvasTargetHandle,
        functionName: updatedStep.functionRef?.name || updatedStep.operationId,
      });
    }
  }

  if (prevStep.type === "transform" && updatedStep.type !== "transform") {
    if (!isNested) {
      cleanupTransformerConnection({
        transformerNodeId: prevStep.transformerNodeId,
        functionName: prevStep.functionRef?.name,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        targetHandle: canvasTargetHandle,
        remainingSteps,
      });
    }
  } else if (
    (prevStep.type === "transform" && updatedStep.type === "transform") ||
    (prevStep.type !== "transform" && updatedStep.type === "transform")
  ) {
    if (
      !isNested &&
      prevStep.type === "transform" &&
      (prevStep.transformerNodeId !== updatedStep.transformerNodeId ||
        prevStep.functionRef?.name !== updatedStep.functionRef?.name)
    ) {
      cleanupTransformerConnection({
        transformerNodeId: prevStep.transformerNodeId,
        functionName: prevStep.functionRef?.name,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        targetHandle: canvasTargetHandle,
        remainingSteps,
      });
    }

    if (updatedStep.type === "transform" && (updatedStep.transformerNodeId || updatedStep.functionRef?.name)) {
      ensureTransformerConnection({
        transformerNodeId: updatedStep.transformerNodeId,
        functionName: updatedStep.functionRef?.name,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        targetHandle: canvasTargetHandle,
        allNodes,
      });
    }
  }

  if (prevStep.type === "langgraph_invoke" && updatedStep.type !== "langgraph_invoke") {
    if (!isNested) {
      cleanupLangGraphConnection({
        langGraphNodeId: prevStep.langGraphTargetNodeId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        targetHandle: canvasTargetHandle,
        remainingSteps,
      });
      if (prevStep.clientDeliveryPageRefNodeId || prevStep.clientDeliveryTargetPageId) {
        cleanupPageRefConnection({
          pageRefNodeId: prevStep.clientDeliveryPageRefNodeId,
          serviceNodeId: attachNodeId,
          endpointId,
          consumedEventId,
          sourceHandle: canvasSourceHandle,
          remainingSteps,
        });
        if (prevStep.clientDeliveryTargetPageId) {
          const store = useBackendCanvasStore.getState();
          removeDerivedConnection(store, prevStep.clientDeliveryTargetPageId, prevStep.id);
        }
      }
    }
  } else if (
    (prevStep.type === "langgraph_invoke" && updatedStep.type === "langgraph_invoke") ||
    (prevStep.type !== "langgraph_invoke" && updatedStep.type === "langgraph_invoke")
  ) {
    if (
      !isNested &&
      prevStep.type === "langgraph_invoke" &&
      prevStep.langGraphTargetNodeId !== updatedStep.langGraphTargetNodeId
    ) {
      cleanupLangGraphConnection({
        langGraphNodeId: prevStep.langGraphTargetNodeId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        targetHandle: canvasTargetHandle,
        remainingSteps,
      });
    }

    if (updatedStep.type === "langgraph_invoke") {
      ensureLangGraphConnection({
        langGraphNodeId: updatedStep.langGraphTargetNodeId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        targetHandle: canvasTargetHandle,
      });
    }
  }

  if (prevStep.type === "service_call" && updatedStep.type !== "service_call") {
    if (!isNested) {
      cleanupServiceCallConnection({
        serviceNodeId: attachNodeId,
        endpointId,
        sourceHandle: canvasSourceHandle,
        targetServiceId: prevStep.databaseId || prevStep.externalNodeId,
        targetEndpointId: prevStep.tableNodeId || prevStep.externalEndpointId,
        remainingSteps,
      });
    }
  } else if (
    (prevStep.type === "service_call" && updatedStep.type === "service_call") ||
    (prevStep.type !== "service_call" && updatedStep.type === "service_call")
  ) {
    if (
      !isNested &&
      prevStep.type === "service_call" &&
      (prevStep.databaseId !== updatedStep.databaseId ||
        prevStep.tableNodeId !== updatedStep.tableNodeId)
    ) {
      cleanupServiceCallConnection({
        serviceNodeId: attachNodeId,
        endpointId,
        sourceHandle: canvasSourceHandle,
        targetServiceId: prevStep.databaseId || prevStep.externalNodeId,
        targetEndpointId: prevStep.tableNodeId || prevStep.externalEndpointId,
        remainingSteps,
      });
    }

    if (
      updatedStep.type === "service_call" &&
      (updatedStep.databaseId || updatedStep.externalNodeId) &&
      (updatedStep.tableNodeId || updatedStep.externalEndpointId)
    ) {
      ensureServiceCallConnection({
        serviceNodeId: attachNodeId,
        endpointId,
        sourceHandle: canvasSourceHandle,
        targetServiceId: updatedStep.databaseId || updatedStep.externalNodeId,
        targetEndpointId: updatedStep.tableNodeId || updatedStep.externalEndpointId,
      });
    }
  }

  if (prevStep.type === "email_send" && updatedStep.type !== "email_send") {
    if (!isNested) {
      cleanupEmailTemplateConnection({
        emailNodeId: prevStep.emailNodeId || prevStep.databaseId,
        emailTemplateId: prevStep.emailTemplateId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        targetHandle: canvasTargetHandle,
        remainingSteps,
      });
    }
  } else if (
    (prevStep.type === "email_send" && updatedStep.type === "email_send") ||
    (prevStep.type !== "email_send" && updatedStep.type === "email_send")
  ) {
    const prevEmailId = prevStep.emailNodeId || prevStep.databaseId;
    const nextEmailId = updatedStep.emailNodeId || updatedStep.databaseId;
    if (
      !isNested &&
      prevStep.type === "email_send" &&
      (prevEmailId !== nextEmailId ||
        prevStep.emailTemplateId !== updatedStep.emailTemplateId)
    ) {
      cleanupEmailTemplateConnection({
        emailNodeId: prevEmailId,
        emailTemplateId: prevStep.emailTemplateId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        targetHandle: canvasTargetHandle,
        remainingSteps,
      });
    }
    if (updatedStep.type === "email_send" && nextEmailId && !isNested) {
      ensureEmailTemplateConnection({
        emailNodeId: nextEmailId,
        emailTemplateId: updatedStep.emailTemplateId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        targetHandle: canvasTargetHandle,
      });
    }
  }

  if (prevStep.type === "payments_operation" && updatedStep.type !== "payments_operation") {
    if (!isNested) {
      cleanupPaymentsConnection({
        paymentsNodeId: prevStep.paymentsNodeId || prevStep.databaseId,
        paymentsProductId: prevStep.paymentsProductId,
        paymentsDiscountId: prevStep.paymentsDiscountId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        targetHandle: canvasTargetHandle,
        remainingSteps,
      });
    }
  } else if (
    (prevStep.type === "payments_operation" && updatedStep.type === "payments_operation") ||
    (prevStep.type !== "payments_operation" && updatedStep.type === "payments_operation")
  ) {
    const prevPaymentsId = prevStep.paymentsNodeId || prevStep.databaseId;
    const nextPaymentsId = updatedStep.paymentsNodeId || updatedStep.databaseId;
    const prevPaymentsNode = allNodes.find((n) => n.id === prevPaymentsId && n.type === "payments");
    const nextPaymentsNode = allNodes.find((n) => n.id === nextPaymentsId && n.type === "payments");
    const prevSourceHandle = resolvePaymentsStepSourceHandle(
      prevPaymentsNode,
      prevStep.paymentsProductId,
      prevStep.paymentsDiscountId,
    );
    const nextSourceHandle = resolvePaymentsStepSourceHandle(
      nextPaymentsNode,
      updatedStep.paymentsProductId,
      updatedStep.paymentsDiscountId,
    );
    if (
      !isNested &&
      prevStep.type === "payments_operation" &&
      (prevPaymentsId !== nextPaymentsId || prevSourceHandle !== nextSourceHandle)
    ) {
      cleanupPaymentsConnection({
        paymentsNodeId: prevPaymentsId,
        paymentsProductId: prevStep.paymentsProductId,
        paymentsDiscountId: prevStep.paymentsDiscountId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        targetHandle: canvasTargetHandle,
        remainingSteps,
      });
    }
    if (updatedStep.type === "payments_operation" && nextPaymentsId) {
      ensurePaymentsConnection({
        paymentsNodeId: nextPaymentsId,
        paymentsProductId: updatedStep.paymentsProductId,
        paymentsDiscountId: updatedStep.paymentsDiscountId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        targetHandle: canvasTargetHandle,
      });
    }
  }

  if (prevStep.type === "websocket_emit" && updatedStep.type !== "websocket_emit") {
    if (!isNested) {
      cleanupWebSocketEmitConnection({
        websocketNodeId: prevStep.websocketNodeId,
        emitterId: prevStep.websocketResourceId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        stepId: prevStep.id,
        sourceHandle: canvasSourceHandle,
        remainingSteps,
      });
    }
  } else if (
    (prevStep.type === "websocket_emit" && updatedStep.type === "websocket_emit") ||
    (prevStep.type !== "websocket_emit" && updatedStep.type === "websocket_emit")
  ) {
    if (
      !isNested &&
      prevStep.type === "websocket_emit" &&
      (prevStep.websocketNodeId !== updatedStep.websocketNodeId ||
        prevStep.websocketResourceId !== updatedStep.websocketResourceId)
    ) {
      cleanupWebSocketEmitConnection({
        websocketNodeId: prevStep.websocketNodeId,
        emitterId: prevStep.websocketResourceId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        stepId: prevStep.id,
        sourceHandle: canvasSourceHandle,
        remainingSteps,
      });
    }
    if (updatedStep.type === "websocket_emit" && updatedStep.websocketNodeId && !isNested) {
      ensureWebSocketEmitConnection({
        websocketNodeId: updatedStep.websocketNodeId,
        emitterId: updatedStep.websocketResourceId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        stepId: updatedStep.id,
        sourceHandle: canvasSourceHandle,
      });
    }
  }

  if (prevStep.type === "webrtc_emit" && updatedStep.type !== "webrtc_emit") {
    if (!isNested) {
      cleanupWebRtcEmitConnection({
        webrtcNodeId: prevStep.webrtcNodeId,
        emitterId: prevStep.webrtcResourceId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        sourceHandle: canvasSourceHandle,
        remainingSteps,
      });
    }
  } else if (
    (prevStep.type === "webrtc_emit" && updatedStep.type === "webrtc_emit") ||
    (prevStep.type !== "webrtc_emit" && updatedStep.type === "webrtc_emit")
  ) {
    if (
      !isNested &&
      prevStep.type === "webrtc_emit" &&
      (prevStep.webrtcNodeId !== updatedStep.webrtcNodeId ||
        prevStep.webrtcResourceId !== updatedStep.webrtcResourceId)
    ) {
      cleanupWebRtcEmitConnection({
        webrtcNodeId: prevStep.webrtcNodeId,
        emitterId: prevStep.webrtcResourceId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        sourceHandle: canvasSourceHandle,
        remainingSteps,
      });
    }
    if (updatedStep.type === "webrtc_emit" && updatedStep.webrtcNodeId && !isNested) {
      ensureWebRtcEmitConnection({
        webrtcNodeId: updatedStep.webrtcNodeId,
        emitterId: updatedStep.webrtcResourceId,
        serviceNodeId: attachNodeId,
        endpointId,
        consumedEventId,
        sourceHandle: canvasSourceHandle,
      });
    }
  }
}

export interface HandleStepDeleteCanvasEffectsParams {
  stepToDelete: PipelineStepDraft;
  remainingSteps: PipelineStepDraft[];
  serviceNodeId?: string;
  canvasTargetNodeId?: string;
  canvasTargetHandle?: string;
  canvasSourceHandle?: string;
  targetId?: string;
  endpoint?: Endpoint;
  consumedEventId?: string;
  connectedTransformers: ConnectedTransformer[];
  isNested: boolean;
}

export function handleStepDeleteCanvasEffects({
  stepToDelete,
  remainingSteps,
  serviceNodeId,
  canvasTargetNodeId,
  canvasTargetHandle,
  canvasSourceHandle,
  targetId,
  endpoint,
  consumedEventId,
  connectedTransformers,
  isNested,
}: HandleStepDeleteCanvasEffectsParams): void {
  if (isNested) return;
  const attachNodeId = canvasTargetNodeId || serviceNodeId;

  if (stepToDelete.type === "langgraph_invoke") {
    cleanupLangGraphConnection({
      langGraphNodeId: stepToDelete.langGraphTargetNodeId,
      serviceNodeId: attachNodeId,
      endpointId: endpoint?.id,
      consumedEventId,
      targetHandle: canvasTargetHandle,
      remainingSteps,
    });
    if (stepToDelete.clientDeliveryPageRefNodeId || stepToDelete.clientDeliveryTargetPageId) {
      cleanupPageRefConnection({
        pageRefNodeId: stepToDelete.clientDeliveryPageRefNodeId,
        serviceNodeId: attachNodeId,
        endpointId: endpoint?.id,
        consumedEventId,
        sourceHandle: canvasSourceHandle,
        remainingSteps,
      });
      if (stepToDelete.clientDeliveryTargetPageId) {
        const store = useBackendCanvasStore.getState();
        removeDerivedConnection(store, stepToDelete.clientDeliveryTargetPageId, stepToDelete.id);
      }
    }
  }

  if (
    stepToDelete.type === "sse" ||
    stepToDelete.type === "webhook_push"
  ) {
    cleanupPageRefConnection({
      pageRefNodeId: stepToDelete.clientDeliveryPageRefNodeId,
      serviceNodeId: attachNodeId,
      endpointId: endpoint?.id,
      consumedEventId,
      sourceHandle: canvasSourceHandle,
      remainingSteps,
    });
    if (stepToDelete.clientDeliveryTargetPageId) {
      const store = useBackendCanvasStore.getState();
      removeDerivedConnection(store, stepToDelete.clientDeliveryTargetPageId, stepToDelete.id);
    }
    if (stepToDelete.clientDeliveryTargetServerId) {
      cleanupServerPushConnection({
        targetServerId: stepToDelete.clientDeliveryTargetServerId,
        serviceNodeId: attachNodeId,
        endpointId: endpoint?.id,
        consumedEventId,
        sourceHandle: canvasSourceHandle,
        remainingSteps,
      });
    }
  }

  if (stepToDelete.type === "redis_operation") {
    cleanupRedisCacheConnection({
      tableNodeId: stepToDelete.tableNodeId,
      databaseId: stepToDelete.databaseId,
      serviceNodeId: attachNodeId,
      endpointId: endpoint?.id,
      consumedEventId,
      targetHandle: canvasTargetHandle,
      remainingSteps,
    });
  }

  if (stepToDelete.type === "db_operation") {
    cleanupDatabaseRefConnection({
      stepId: stepToDelete.id,
      dbRefNodeId: stepToDelete.dbRefNodeId,
      tableNodeId: stepToDelete.tableNodeId,
      databaseId: stepToDelete.databaseId,
      serviceNodeId: attachNodeId,
      endpointId: endpoint?.id,
      consumedEventId,
      targetHandle: canvasTargetHandle,
      functionName: stepToDelete.functionRef?.name || stepToDelete.operationId,
      remainingSteps,
    });
  }

  if (stepToDelete.type === "storage_operation") {
    cleanupStorageOperationRefConnection({
      storageNodeId: stepToDelete.storageNodeId || stepToDelete.brokerNodeId,
      bucketId: stepToDelete.bucketId,
      serviceNodeId: attachNodeId,
      endpointId: endpoint?.id,
      consumedEventId,
      targetHandle: canvasTargetHandle,
      functionName: stepToDelete.functionRef?.name || stepToDelete.operationId,
      remainingSteps,
    });
  }

  if (stepToDelete.type === "transform") {
    cleanupTransformerConnection({
      transformerNodeId: stepToDelete.transformerNodeId,
      functionName: stepToDelete.functionRef?.name,
      serviceNodeId: attachNodeId,
      endpointId: endpoint?.id,
      consumedEventId,
      targetHandle: canvasTargetHandle,
      remainingSteps,
    });
  }

  if (stepToDelete.type === "kafka_publish") {
    const store = useBackendCanvasStore.getState();
    const brokerNodeId = stepToDelete.brokerNodeId;
    const messagingResourceId = stepToDelete.messagingResourceId;

    if (endpoint && endpoint.publishedEvents && (brokerNodeId || messagingResourceId)) {
      const remainingPubs = endpoint.publishedEvents.filter(
        (pe) =>
          (brokerNodeId && pe.brokerNodeId === brokerNodeId) ||
          (messagingResourceId && pe.messagingResourceId === messagingResourceId)
            ? false
            : true,
      );
      if (remainingPubs.length !== endpoint.publishedEvents.length) {
        store.updateEndpoint(endpoint.id, {
          publishedEvents: remainingPubs,
        });
      }
    }
  }

  if (stepToDelete.type === "langgraph_invoke") {
    const store = useBackendCanvasStore.getState();
    const targetAgentId = stepToDelete.langGraphTargetNodeId;
    if (targetAgentId) {
      const edgesToDelete = store.edges.filter((e) => {
        if (!e) return false;
        const isWithAgent =
          e.source === targetAgentId || e.target === targetAgentId;
        if (!isWithAgent) return false;
        const isWithService =
          Boolean(attachNodeId) &&
          (e.source === attachNodeId || e.target === attachNodeId);
        if (!isWithService) return false;

        const isToThisTargetHandle =
          (Boolean(canvasTargetHandle) &&
            (e.targetHandle === canvasTargetHandle || e.sourceHandle === canvasTargetHandle)) ||
          (Boolean(canvasSourceHandle) &&
            (e.targetHandle === canvasSourceHandle || e.sourceHandle === canvasSourceHandle)) ||
          (Boolean(targetId) &&
            (e.targetHandle === `endpoint-in-${targetId}` ||
              e.targetHandle === `endpoint-out-${targetId}` ||
              e.targetHandle === `consumedEvents-in-${targetId}` ||
              e.targetHandle === `consumedEvents-out-${targetId}` ||
              e.targetHandle === targetId ||
              e.sourceHandle === `endpoint-out-${targetId}` ||
              e.sourceHandle === `endpoint-in-${targetId}` ||
              e.sourceHandle === `consumedEvents-out-${targetId}` ||
              e.sourceHandle === `consumedEvents-in-${targetId}` ||
              e.sourceHandle === targetId));

        return isToThisTargetHandle;
      });

      edgesToDelete.forEach((e) => store.deleteEdge(e.id));
    }
  }

  if (stepToDelete.type === "service_call") {
    cleanupServiceCallConnection({
      serviceNodeId: attachNodeId,
      endpointId: endpoint?.id,
      sourceHandle: canvasSourceHandle,
      targetServiceId: stepToDelete.databaseId || stepToDelete.externalNodeId,
      targetEndpointId: stepToDelete.tableNodeId || stepToDelete.externalEndpointId,
      remainingSteps,
    });
  }

  if (stepToDelete.type === "email_send") {
    cleanupEmailTemplateConnection({
      emailNodeId: stepToDelete.emailNodeId || stepToDelete.databaseId,
      emailTemplateId: stepToDelete.emailTemplateId,
      serviceNodeId: attachNodeId,
      endpointId: endpoint?.id,
      consumedEventId,
      targetHandle: canvasTargetHandle,
      remainingSteps,
    });
  }

  if (stepToDelete.type === "payments_operation") {
    cleanupPaymentsConnection({
      paymentsNodeId: stepToDelete.paymentsNodeId || stepToDelete.databaseId,
      paymentsProductId: stepToDelete.paymentsProductId,
      paymentsDiscountId: stepToDelete.paymentsDiscountId,
      serviceNodeId: attachNodeId,
      endpointId: endpoint?.id,
      consumedEventId,
      targetHandle: canvasTargetHandle,
      remainingSteps,
    });
  }

  if (stepToDelete.type === "websocket_emit") {
    cleanupWebSocketEmitConnection({
      websocketNodeId: stepToDelete.websocketNodeId,
      emitterId: stepToDelete.websocketResourceId,
      serviceNodeId: attachNodeId,
      endpointId: endpoint?.id,
      consumedEventId,
      stepId: stepToDelete.id,
      sourceHandle: canvasSourceHandle,
      remainingSteps,
    });
  }

  if (stepToDelete.type === "webrtc_emit") {
    cleanupWebRtcEmitConnection({
      webrtcNodeId: stepToDelete.webrtcNodeId,
      emitterId: stepToDelete.webrtcResourceId,
      serviceNodeId: attachNodeId,
      endpointId: endpoint?.id,
      consumedEventId,
      sourceHandle: canvasSourceHandle,
      remainingSteps,
    });
  }
}

export interface CleanupWebSocketListenerCanvasEffectsParams {
  wsNodeId: string;
  listener: WebSocketListenerItem;
  isClientListener: boolean;
  hostServiceNodeId?: string;
}

/**
 * Cleans up hanging reference nodes and canvas edges belonging to a deleted
 * WebSocketNode server or client listener. Call after removing the listener from
 * the WebSocketNode data so cross-listener reference checks see the updated list.
 */
export function cleanupWebSocketListenerCanvasEffects({
  wsNodeId,
  listener,
  isClientListener,
  hostServiceNodeId,
}: CleanupWebSocketListenerCanvasEffectsParams): void {
  const targetHandle = isClientListener
    ? `ws-client-listen-in-${listener.id}`
    : `ws-listen-in-${listener.id}`;
  const sourceHandle = isClientListener
    ? `ws-client-listen-out-${listener.id}`
    : `ws-listen-out-${listener.id}`;

  const steps = (listener.pipelineSteps || []) as PipelineStepDraft[];
  steps.forEach((step, idx) => {
    handleStepDeleteCanvasEffects({
      stepToDelete: step,
      remainingSteps: steps.slice(idx + 1),
      serviceNodeId: hostServiceNodeId,
      canvasTargetNodeId: wsNodeId,
      canvasTargetHandle: targetHandle,
      canvasSourceHandle: sourceHandle,
      targetId: listener.id,
      consumedEventId: listener.id,
      connectedTransformers: [],
      isNested: false,
    });
  });

  const stepOutHandles = new Set(steps.map((s) => `ws-out-${s.id}`));
  const store = useBackendCanvasStore.getState();
  store.edges
    .filter(
      (e) =>
        (e.target === wsNodeId && e.targetHandle === targetHandle) ||
        (e.source === wsNodeId &&
          (e.sourceHandle === sourceHandle ||
            (e.sourceHandle && stepOutHandles.has(e.sourceHandle)))),
    )
    .forEach((e) => store.deleteEdge(e.id));
}
