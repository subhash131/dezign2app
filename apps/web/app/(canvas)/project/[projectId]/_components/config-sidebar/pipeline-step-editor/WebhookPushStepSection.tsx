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
import { PushToClientApiPushSection } from "./realtime";
import { useRealtimeStepDelivery } from "./realtime/useRealtimeStepDelivery";

export interface WebhookPushStepSectionProps {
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
 * Dedicated pipeline step section for Outbound Webhook pushes (`type: "webhook_push"`).
 */
export const WebhookPushStepSection: React.FC<WebhookPushStepSectionProps> = ({
  step,
  allNodes,
  allEdges,
  serviceNodeId,
  canvasTargetNodeId,
  canvasSourceHandle,
  endpoint,
  consumedEvent,
  webSocketListener,
  onChange,
  children,
}) => {
  const {
    nodes,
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
    protocol: "API_PUSH",
    onChange,
  });

  return (
    <div className="flex flex-col gap-3 pt-1">
      <PushToClientApiPushSection
        step={step}
        nodes={nodes}
        serviceNodeId={serviceNodeId}
        onUpdate={update}
      />

      <PushToClientPayloadMapping
        protocol="API_PUSH"
        incomingSchemaFields={incomingSchemaFields}
        onForwardWholePayload={handleForwardWholePayload}
        onMapAllSchemaFields={handleMapAllSchemaFields}
      />

      {children}
    </div>
  );
};
