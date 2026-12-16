"use client";

import React from "react";
import {
  AnyMessagingResource,
  BackendEdge,
  BackendNode,
  Endpoint,
  ServiceWebSocketListener,
} from "@workspace/canvas/types";
import { AvailableSource, ExpectedArg, PipelineStepDraft } from "./types";
import { PushToClientPayloadMapping } from "./PushToClientPayloadMapping";
import {
  PushToClientEventRoomMappings,
  PushToClientSseSection,
  PushToClientTargetSelector,
} from "./realtime";
import { useRealtimeStepDelivery } from "./realtime/useRealtimeStepDelivery";

export interface SseStepSectionProps {
  step: PipelineStepDraft;
  allNodes: BackendNode[];
  allEdges: BackendEdge[];
  serviceNodeId?: string;
  canvasTargetNodeId?: string;
  canvasSourceHandle?: string;
  endpoint?: Endpoint;
  consumedEvent?: AnyMessagingResource;
  webSocketListener?: ServiceWebSocketListener;
  expectedArgs?: ExpectedArg[];
  availableSources?: AvailableSource[];
  onChange: (updated: PipelineStepDraft) => void;
  onAutoMapArguments?: () => void;
  children?: React.ReactNode;
}

/**
 * Dedicated pipeline step section for Server-Sent Events (`type: "sse"`).
 */
export const SseStepSection: React.FC<SseStepSectionProps> = ({
  step,
  allNodes,
  allEdges,
  serviceNodeId,
  canvasTargetNodeId,
  canvasSourceHandle,
  endpoint,
  consumedEvent,
  webSocketListener,
  availableSources = [],
  onChange,
  children,
}) => {
  const {
    nodes,
    edges,
    update,
    incomingSchemaFields,
    handleForwardWholePayload,
    handleMapAllSchemaFields,
  } = useRealtimeStepDelivery({
    step,
    allNodes,
    allEdges,
    serviceNodeId,
    canvasTargetNodeId,
    canvasSourceHandle,
    endpoint,
    consumedEvent,
    webSocketListener,
    protocol: "SSE",
    onChange,
  });

  return (
    <div className="flex flex-col gap-3 pt-1">
      <PushToClientTargetSelector
        step={step}
        nodes={nodes}
        edges={edges}
        serviceNodeId={serviceNodeId}
        endpoint={endpoint}
        consumedEvent={consumedEvent}
        availableSources={availableSources}
        onUpdate={update}
      />

      <PushToClientSseSection
        step={step}
        availableSources={availableSources}
        serviceNodeId={serviceNodeId}
        onUpdate={update}
      />

      <PushToClientEventRoomMappings
        step={step}
        nodes={nodes}
        edges={edges}
        serviceNodeId={serviceNodeId}
        onUpdate={update}
      />

      <PushToClientPayloadMapping
        protocol="SSE"
        incomingSchemaFields={incomingSchemaFields}
        onForwardWholePayload={handleForwardWholePayload}
        onMapAllSchemaFields={handleMapAllSchemaFields}
      />

      {children}
    </div>
  );
};
