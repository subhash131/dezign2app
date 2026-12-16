"use client";

import React from "react";
import { AvailableSource, PipelineStepDraft } from "../types";
import { EventNameBindingField } from "./ProtocolBindingField";

export interface PushToClientSseSectionProps {
  step: PipelineStepDraft;
  availableSources: AvailableSource[];
  serviceNodeId?: string;
  onUpdate: (patch: Partial<PipelineStepDraft>) => void;
}

/**
 * SSE (Server-Sent Events) delivery configuration section.
 */
export const PushToClientSseSection: React.FC<PushToClientSseSectionProps> = ({
  step,
  availableSources,
  serviceNodeId,
  onUpdate,
}) => {
  return (
    <EventNameBindingField
      value={step.clientDeliveryEventName}
      availableSources={availableSources}
      serviceNodeId={serviceNodeId}
      placeholder="e.g. order.updated (or leave empty for default)"
      hint="Browser listens via eventSource.addEventListener('name'). If empty, uses standard onmessage."
      onChange={(nextValue) => onUpdate({ clientDeliveryEventName: nextValue })}
    />
  );
};
