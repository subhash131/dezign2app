"use client";

import { useMemo } from "react";
import {
  AnyMessagingResource,
  BackendEdge,
  BackendNode,
  Endpoint,
  ServiceWebSocketListener,
} from "@workspace/canvas/types";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { parseSchemaJson } from "@/lib/compiler/utils";
import { PipelineStepDraft, StepBinding } from "../types";
import {
  cleanupPageRefConnection,
  cleanupServerPushConnection,
  ensurePageRefConnection,
  ensureServerPushConnection,
} from "../utils";
import { syncDerivedConnectionsForStep } from "../pushToClientUtils";

export function extractRealtimeSchemaFields(
  schema?: { fields?: Array<{ name?: string; type?: string }>; rawJson?: string },
) {
  if (!schema) return [];
  if (Array.isArray(schema.fields) && schema.fields.length > 0) {
    return schema.fields
      .filter((f) => f && f.name && f.name.trim())
      .map((f) => ({
        name: f.name!.trim(),
        type: f.type || "string",
      }));
  }
  if (schema.rawJson) {
    const parsed = parseSchemaJson(schema.rawJson);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return Object.entries(parsed).map(([k, v]) => ({
        name: k,
        type: typeof v === "object" && v !== null ? "object" : typeof v,
      }));
    }
  }
  return [];
}

export interface UseRealtimeStepDeliveryParams {
  step: PipelineStepDraft;
  allNodes: BackendNode[];
  allEdges: BackendEdge[];
  serviceNodeId?: string;
  canvasTargetNodeId?: string;
  canvasSourceHandle?: string;
  endpoint?: Endpoint;
  consumedEvent?: AnyMessagingResource;
  webSocketListener?: ServiceWebSocketListener;
  protocol: "SSE" | "API_PUSH";
  onChange: (updated: PipelineStepDraft) => void;
}

/**
 * Shared delivery state & canvas connection sync hook for `sse` and `webhook_push` steps.
 */
export function useRealtimeStepDelivery({
  step,
  allNodes,
  allEdges,
  serviceNodeId,
  canvasTargetNodeId,
  canvasSourceHandle,
  endpoint,
  consumedEvent,
  webSocketListener,
  protocol,
  onChange,
}: UseRealtimeStepDeliveryParams) {
  const fallbackNodes = useBackendCanvasStore((s) => (allNodes.length ? null : s.nodes));
  const fallbackEdges = useBackendCanvasStore((s) => (allEdges.length ? null : s.edges));
  const nodes = allNodes.length ? allNodes : fallbackNodes || [];
  const edges = allEdges.length ? allEdges : fallbackEdges || [];
  const attachNodeId = canvasTargetNodeId || serviceNodeId;
  const effectiveConsumedEventId = consumedEvent?.id || webSocketListener?.id;

  const update = (patch: Partial<PipelineStepDraft>) => {
    const updated: PipelineStepDraft = {
      ...step,
      clientDeliveryProtocol: protocol,
      ...patch,
    };
    onChange(updated);

    const targetPageChanged =
      patch.clientDeliveryTargetPageId !== undefined &&
      patch.clientDeliveryTargetPageId !== step.clientDeliveryTargetPageId;
    const targetServerChanged =
      (patch.clientDeliveryTargetServerId !== undefined &&
        patch.clientDeliveryTargetServerId !== step.clientDeliveryTargetServerId) ||
      (patch.clientDeliveryTargetEndpointId !== undefined &&
        patch.clientDeliveryTargetEndpointId !== step.clientDeliveryTargetEndpointId);
    const deliveryDetailsChanged =
      patch.clientDeliveryEventName !== undefined ||
      patch.clientDeliveryRoom !== undefined ||
      patch.clientDeliveryPathParamBindings !== undefined ||
      patch.clientDeliveryQueryParamBindings !== undefined ||
      patch.clientDeliveryTargetMappings !== undefined;

    const tgtId = updated.clientDeliveryTargetPageId;
    const tgtServerId = updated.clientDeliveryTargetServerId;
    const hasMappings =
      (updated.clientDeliveryTargetMappings?.length ?? 0) > 0 ||
      (step.clientDeliveryTargetMappings?.length ?? 0) > 0;

    if (
      step.clientDeliveryPageRefNodeId &&
      !updated.clientDeliveryPageRefNodeId &&
      attachNodeId
    ) {
      cleanupPageRefConnection({
        pageRefNodeId: step.clientDeliveryPageRefNodeId,
        serviceNodeId: attachNodeId,
        endpointId: endpoint?.id,
        consumedEventId: effectiveConsumedEventId,
        sourceHandle: canvasSourceHandle,
        remainingSteps: [],
      });
    }

    if (
      step.clientDeliveryTargetServerId &&
      step.clientDeliveryTargetServerId !== tgtServerId &&
      attachNodeId
    ) {
      cleanupServerPushConnection({
        targetServerId: step.clientDeliveryTargetServerId,
        serviceNodeId: attachNodeId,
        endpointId: endpoint?.id,
        consumedEventId: effectiveConsumedEventId,
        sourceHandle: canvasSourceHandle,
        remainingSteps: [],
      });
    }

    if (tgtServerId && attachNodeId && targetServerChanged) {
      ensureServerPushConnection({
        targetServerId: tgtServerId,
        targetEndpointId: updated.clientDeliveryTargetEndpointId,
        serviceNodeId: attachNodeId,
        endpointId: endpoint?.id,
        consumedEventId: effectiveConsumedEventId,
        sourceHandle: canvasSourceHandle,
        stepId: updated.id,
      });
    }

    if (protocol === "API_PUSH" && targetServerChanged) {
      const store = useBackendCanvasStore.getState();
      syncDerivedConnectionsForStep(store, updated, serviceNodeId || attachNodeId);
    } else if (
      protocol !== "API_PUSH" &&
      (tgtId || tgtServerId || step.clientDeliveryTargetPageId || hasMappings) &&
      (targetPageChanged || targetServerChanged || deliveryDetailsChanged)
    ) {
      const store = useBackendCanvasStore.getState();
      const sourceItemName = endpoint
        ? endpoint.name || "Endpoint"
        : consumedEvent
          ? consumedEvent.name
          : webSocketListener
            ? webSocketListener.name
            : undefined;
      const sourceItemId = endpoint
        ? endpoint.id
        : consumedEvent
          ? consumedEvent.id
          : webSocketListener
            ? webSocketListener.id
            : undefined;
      const sourceItemType = endpoint
        ? "endpoint"
        : consumedEvent || webSocketListener
          ? "event"
          : undefined;

      syncDerivedConnectionsForStep(
        store,
        updated,
        serviceNodeId || attachNodeId,
        sourceItemName,
        sourceItemId,
        sourceItemType,
      );

      if (tgtId && !tgtServerId && attachNodeId && targetPageChanged) {
        const conn = ensurePageRefConnection({
          targetPageId: tgtId,
          pageRefNodeId: updated.clientDeliveryPageRefNodeId || step.clientDeliveryPageRefNodeId,
          serviceNodeId: attachNodeId,
          endpointId: endpoint?.id,
          consumedEventId: effectiveConsumedEventId,
          sourceHandle: canvasSourceHandle,
          stepId: step.id,
        });
        if (conn?.pageRefNodeId && updated.clientDeliveryPageRefNodeId !== conn.pageRefNodeId) {
          updated.clientDeliveryPageRefNodeId = conn.pageRefNodeId;
          onChange(updated);
        }
      }
    }
  };

  const incomingSchemaFields = useMemo(() => {
    const eventFields = extractRealtimeSchemaFields(consumedEvent?.payloadSchema);
    if (eventFields.length > 0) return eventFields;
    return extractRealtimeSchemaFields(endpoint?.requestBody);
  }, [consumedEvent, endpoint]);

  const handleForwardWholePayload = () => {
    update({
      inputBindings: [
        {
          argName: "payload",
          source: { kind: "req_body", field: "" },
        },
      ],
    });
  };

  const handleMapAllSchemaFields = () => {
    if (incomingSchemaFields.length === 0) return;
    const seen = new Set<string>();
    const bindings: StepBinding[] = incomingSchemaFields
      .filter((f) => {
        const lower = f.name.toLowerCase();
        if (seen.has(lower)) return false;
        seen.add(lower);
        return true;
      })
      .map((f) => ({
        argName: f.name,
        source: { kind: "req_body", field: f.name },
      }));
    update({ inputBindings: bindings });
  };

  return {
    nodes,
    edges,
    update,
    incomingSchemaFields,
    handleForwardWholePayload,
    handleMapAllSchemaFields,
  };
}
