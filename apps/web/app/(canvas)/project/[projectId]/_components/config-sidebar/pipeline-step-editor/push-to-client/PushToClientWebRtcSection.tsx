"use client";

import React from "react";
import { AvailableSource, PipelineStepDraft } from "../types";
import { WebRtcCapabilitiesEditor } from "../WebRtcCapabilitiesEditor";
import { EventNameBindingField, RoomBindingField } from "./ProtocolBindingField";

export interface PushToClientWebRtcSectionProps {
  step: PipelineStepDraft;
  availableSources: AvailableSource[];
  serviceNodeId?: string;
  onUpdate: (patch: Partial<PipelineStepDraft>) => void;
}

/**
 * WebRTC delivery configuration section (data channel label, signaling room, media capabilities).
 */
export const PushToClientWebRtcSection: React.FC<PushToClientWebRtcSectionProps> = ({
  step,
  availableSources,
  serviceNodeId,
  onUpdate,
}) => {
  return (
    <>
      <EventNameBindingField
        value={step.clientDeliveryEventName}
        availableSources={availableSources}
        serviceNodeId={serviceNodeId}
        title="Data Channel Label"
        tag="channel"
        placeholder="e.g. data-channel"
        hint="WebRTC data channel identifier label."
        onChange={(nextValue) => onUpdate({ clientDeliveryEventName: nextValue })}
      />
      <RoomBindingField
        value={step.clientDeliveryRoom}
        availableSources={availableSources}
        serviceNodeId={serviceNodeId}
        title="Signaling Room / Peer Channel"
        placeholder="e.g. room:conference or lobby"
        onChange={(nextValue) => onUpdate({ clientDeliveryRoom: nextValue })}
      />
      <WebRtcCapabilitiesEditor step={step} onCommit={onUpdate} />
    </>
  );
};
