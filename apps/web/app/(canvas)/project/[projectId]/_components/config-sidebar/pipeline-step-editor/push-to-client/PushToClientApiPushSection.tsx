"use client";

import React from "react";
import {
  CLIENT_DELIVERY_WEBHOOK_METHODS,
  isClientDeliveryWebhookMethod,
} from "@workspace/canvas/constants";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { LocalInput } from "../../../backend-nodes/graph-nodes/common/LocalInput";
import { PipelineStepDraft } from "../types";

export interface PushToClientApiPushSectionProps {
  step: PipelineStepDraft;
  onUpdate: (patch: Partial<PipelineStepDraft>) => void;
}

/**
 * API_PUSH (Webhook) delivery configuration section.
 */
export const PushToClientApiPushSection: React.FC<PushToClientApiPushSectionProps> = ({
  step,
  onUpdate,
}) => {
  return (
    <>
      <div className="flex flex-col gap-1">
        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
          Webhook URL
        </span>
        <LocalInput
          className="h-7 text-xs bg-background font-mono"
          placeholder="https://example.com/webhook"
          value={step.clientDeliveryWebhookUrl || ""}
          onBlur={(e) => onUpdate({ clientDeliveryWebhookUrl: e.target.value })}
        />
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
          HTTP Method
        </span>
        <Select
          value={step.clientDeliveryWebhookMethod || "POST"}
          onValueChange={(val) => {
            if (isClientDeliveryWebhookMethod(val)) {
              onUpdate({ clientDeliveryWebhookMethod: val });
            }
          }}
        >
          <SelectTrigger className="h-7 text-xs bg-background nodrag">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CLIENT_DELIVERY_WEBHOOK_METHODS.map((method) => (
              <SelectItem key={method} value={method} className="text-xs">
                {method}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </>
  );
};
