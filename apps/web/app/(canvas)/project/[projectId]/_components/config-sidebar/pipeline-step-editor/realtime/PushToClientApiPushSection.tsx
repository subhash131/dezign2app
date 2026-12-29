"use client";

import React, { useMemo } from "react";
import { Server } from "lucide-react";
import {
  CLIENT_DELIVERY_WEBHOOK_METHODS,
  isClientDeliveryWebhookMethod,
  resolveServerTargets,
  resolveServerWebhookUrl,
} from "@workspace/canvas";
import { BackendNode } from "@workspace/canvas/types";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { LocalInput } from "../../../backend-nodes/architecture-nodes/common/LocalInput";
import { PipelineStepDraft } from "../types";
import { StepCombobox, StepComboboxOption } from "../StepCombobox";

export interface PushToClientApiPushSectionProps {
  step: PipelineStepDraft;
  nodes?: BackendNode[];
  serviceNodeId?: string;
  onUpdate: (patch: Partial<PipelineStepDraft>) => void;
}

/**
 * API_PUSH (Webhook) delivery configuration section.
 * Supports either a canvas Server node (+ optional endpoint) or a custom Webhook URL.
 */
export const PushToClientApiPushSection: React.FC<PushToClientApiPushSectionProps> = ({
  step,
  nodes = [],
  serviceNodeId,
  onUpdate,
}) => {
  const serverTargets = useMemo(
    () => resolveServerTargets(nodes, serviceNodeId),
    [nodes, serviceNodeId],
  );
  const selectedServerId = step.clientDeliveryTargetServerId || "";
  const selectedServer = useMemo(
    () => serverTargets.find((s) => s.id === selectedServerId),
    [serverTargets, selectedServerId],
  );
  const selectedServerNode = useMemo(
    () => (selectedServerId ? nodes.find((n) => n.id === selectedServerId) : undefined),
    [nodes, selectedServerId],
  );
  const resolvedUrl = useMemo(
    () =>
      selectedServerNode
        ? resolveServerWebhookUrl(selectedServerNode, step.clientDeliveryTargetEndpointId)
        : undefined,
    [selectedServerNode, step.clientDeliveryTargetEndpointId],
  );

  const serverOptions = useMemo<StepComboboxOption[]>(() => {
    const opts: StepComboboxOption[] = [
      {
        value: "__custom__",
        label: "Custom Webhook URL",
        keywords: "custom url external webhook",
      },
    ];
    serverTargets.forEach((s) => {
      opts.push({
        value: s.id,
        label: s.label,
        group: "Servers",
        icon: <Server size={11} className="text-emerald-400" />,
        badge: (
          <span className="text-[9px] px-1 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-mono shrink-0">
            {s.typeLabel}
          </span>
        ),
        keywords: `server ${s.typeLabel} ${s.nodeType} ${s.baseUrl || ""} ${s.port || ""}`,
      });
    });
    return opts;
  }, [serverTargets]);

  const endpointOptions = useMemo<StepComboboxOption[]>(() => {
    if (!selectedServer) return [];
    return [
      {
        value: "__server_default__",
        label: "Default Webhook Endpoint (/webhook)",
        keywords: "default webhook",
      },
      ...selectedServer.endpoints.map((ep) => ({
        value: ep.id,
        label: ep.label,
        description: ep.path && ep.path !== ep.label ? ep.path : undefined,
        badge: ep.method ? (
          <span className="text-[9px] px-1 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-mono shrink-0">
            {ep.method}
          </span>
        ) : undefined,
        keywords: `${ep.method || ""} ${ep.path || ""} ${ep.label}`,
      })),
    ];
  }, [selectedServer]);

  return (
    <>
      {serverTargets.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
            <Server size={11} className="text-emerald-400" />
            Target Server (Optional)
          </span>
          <StepCombobox
            value={selectedServer ? selectedServer.id : "__custom__"}
            options={serverOptions}
            placeholder="Search servers or choose Custom URL…"
            emptyText="No matching servers"
            className="font-sans bg-background"
            onValueChange={(val) => {
              if (val === "__custom__") {
                onUpdate({
                  clientDeliveryTargetType: undefined,
                  clientDeliveryTargetServerId: undefined,
                  clientDeliveryTargetEndpointId: undefined,
                });
                return;
              }
              const targetNode = nodes.find((n) => n.id === val);
              const nextUrl = targetNode ? resolveServerWebhookUrl(targetNode) : undefined;
              onUpdate({
                clientDeliveryTargetType: "server",
                clientDeliveryTargetServerId: val,
                clientDeliveryTargetEndpointId: undefined,
                clientDeliveryTargetWebAppId: undefined,
                clientDeliveryTargetPageId: undefined,
                clientDeliveryPageRefNodeId: undefined,
                ...(nextUrl && !step.clientDeliveryWebhookUrl?.trim()
                  ? { clientDeliveryWebhookUrl: nextUrl }
                  : {}),
              });
            }}
          />
        </div>
      )}

      {selectedServer && selectedServer.endpoints.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
            Target Server Endpoint
          </span>
          <StepCombobox
            value={step.clientDeliveryTargetEndpointId || "__server_default__"}
            options={endpointOptions}
            placeholder="Search server endpoints…"
            emptyText="No matching endpoints"
            className="font-sans bg-background"
            onValueChange={(val) => {
              const epId = val === "__server_default__" ? undefined : val;
              const nextUrl = selectedServerNode
                ? resolveServerWebhookUrl(selectedServerNode, epId)
                : undefined;
              const ep = selectedServer.endpoints.find((e) => e.id === epId);
              const nextMethod =
                ep?.method && isClientDeliveryWebhookMethod(ep.method) ? ep.method : undefined;
              onUpdate({
                clientDeliveryTargetEndpointId: epId,
                ...(nextUrl ? { clientDeliveryWebhookUrl: nextUrl } : {}),
                ...(nextMethod ? { clientDeliveryWebhookMethod: nextMethod } : {}),
              });
            }}
          />
        </div>
      )}

      <div className="flex flex-col gap-1">
        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
          Webhook URL
        </span>
        <LocalInput
          className="h-7 text-xs bg-background font-mono"
          placeholder={resolvedUrl || "https://example.com/webhook"}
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
