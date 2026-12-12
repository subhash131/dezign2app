"use client";

import React, { useMemo } from "react";
import {
  BackendNode,
  BackendEdge,
  AnyMessagingResource,
  Endpoint,
  StepBinding,
} from "@workspace/canvas/types";
import {
  PUSH_TO_CLIENT_PROTOCOL_OPTIONS,
  isClientDeliveryProtocol,
} from "@workspace/canvas/constants";
import { ArrowRightLeft } from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { ensureWsPackageInService } from "@/lib/stores/backendCanvas/packageTypesSync";
import { parseSchemaJson } from "@/lib/compiler/utils";
import { PipelineStepDraft, AvailableSource, ExpectedArg } from "./types";
import {
  ensurePageRefConnection,
  cleanupPageRefConnection,
  ensureServerPushConnection,
  cleanupServerPushConnection,
} from "./utils";
import { syncDerivedConnectionsForStep } from "./pushToClientUtils";
import { PushToClientPayloadMapping } from "./PushToClientPayloadMapping";
import {
  PushToClientTargetSelector,
  PushToClientEventRoomMappings,
  PushToClientSseSection,
  PushToClientWebSocketSection,
  PushToClientWebRtcSection,
  PushToClientApiPushSection,
} from "./push-to-client";

// Re-export utilities and subcomponents for backward compatibility
export * from "./pushToClientUtils";
export * from "./WebRtcCapabilitiesEditor";
export * from "./PushToClientPayloadMapping";
export * from "./push-to-client";
export { PROTOCOL_OPTIONS, CLIENT_DELIVERY_PROTOCOL_OPTIONS } from "@workspace/canvas/constants";
export type { WebRtcCapabilities, WebRtcMediaMode } from "@workspace/canvas/types";

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface PushToClientStepSectionProps {
  step: PipelineStepDraft;
  allNodes: BackendNode[];
  allEdges: BackendEdge[];
  serviceNodeId?: string;
  endpoint?: Endpoint;
  consumedEvent?: AnyMessagingResource;
  expectedArgs?: ExpectedArg[];
  availableSources?: AvailableSource[];
  onChange: (updated: PipelineStepDraft) => void;
  onAutoMapArguments?: () => void;
  children?: React.ReactNode;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function extractSchemaFields(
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

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export const PushToClientStepSection: React.FC<PushToClientStepSectionProps> = ({
  step,
  allNodes,
  allEdges,
  serviceNodeId,
  endpoint,
  consumedEvent,
  availableSources = [],
  onChange,
  children,
}) => {
  const fallbackNodes = useBackendCanvasStore((s) => (allNodes.length ? null : s.nodes));
  const fallbackEdges = useBackendCanvasStore((s) => (allEdges.length ? null : s.edges));
  const nodes = allNodes.length ? allNodes : (fallbackNodes || []);
  const edges = allEdges.length ? allEdges : (fallbackEdges || []);

  const protocol = step.clientDeliveryProtocol || "SSE";

  const update = (patch: Partial<PipelineStepDraft>) => {
    const updated = { ...step, ...patch };
    onChange(updated);

    const targetPageChanged =
      patch.clientDeliveryTargetPageId !== undefined &&
      patch.clientDeliveryTargetPageId !== step.clientDeliveryTargetPageId;
    const targetServerChanged =
      (patch.clientDeliveryTargetServerId !== undefined &&
        patch.clientDeliveryTargetServerId !== step.clientDeliveryTargetServerId) ||
      (patch.clientDeliveryTargetEndpointId !== undefined &&
        patch.clientDeliveryTargetEndpointId !== step.clientDeliveryTargetEndpointId);
    const protocolChanged =
      patch.clientDeliveryProtocol !== undefined &&
      patch.clientDeliveryProtocol !== step.clientDeliveryProtocol;
    const capabilitiesChanged =
      patch.clientDeliveryEnableMic !== undefined ||
      patch.clientDeliveryEnableSpeaker !== undefined ||
      patch.clientDeliveryEnableCamera !== undefined ||
      patch.clientDeliveryEnableScreenShare !== undefined ||
      patch.clientDeliveryEnableRemoteVideo !== undefined ||
      patch.clientDeliveryEnableDataChannel !== undefined ||
      patch.clientDeliveryMediaMode !== undefined ||
      patch.clientDeliveryEventName !== undefined ||
      patch.clientDeliveryRoom !== undefined ||
      patch.clientDeliveryIceServer !== undefined ||
      patch.clientDeliveryPathParamBindings !== undefined ||
      patch.clientDeliveryQueryParamBindings !== undefined ||
      patch.clientDeliverySocketIo !== undefined ||
      patch.clientDeliveryTargetMappings !== undefined;

    const effectiveProtocol = updated.clientDeliveryProtocol || "SSE";
    const tgtId = updated.clientDeliveryTargetPageId;
    const tgtServerId = updated.clientDeliveryTargetServerId;
    const hasMappings =
      (updated.clientDeliveryTargetMappings?.length ?? 0) > 0 ||
      (step.clientDeliveryTargetMappings?.length ?? 0) > 0;

    if (
      step.clientDeliveryPageRefNodeId &&
      !updated.clientDeliveryPageRefNodeId &&
      serviceNodeId
    ) {
      cleanupPageRefConnection({
        pageRefNodeId: step.clientDeliveryPageRefNodeId,
        serviceNodeId,
        endpointId: endpoint?.id,
        consumedEventId: consumedEvent?.id,
        remainingSteps: [],
      });
    }

    if (
      step.clientDeliveryTargetServerId &&
      step.clientDeliveryTargetServerId !== tgtServerId &&
      serviceNodeId
    ) {
      cleanupServerPushConnection({
        targetServerId: step.clientDeliveryTargetServerId,
        serviceNodeId,
        endpointId: endpoint?.id,
        consumedEventId: consumedEvent?.id,
        remainingSteps: [],
      });
    }

    if (tgtServerId && serviceNodeId && (targetServerChanged || protocolChanged)) {
      ensureServerPushConnection({
        targetServerId: tgtServerId,
        targetEndpointId: updated.clientDeliveryTargetEndpointId,
        serviceNodeId,
        endpointId: endpoint?.id,
        consumedEventId: consumedEvent?.id,
        stepId: updated.id,
      });
    }

    if (effectiveProtocol === "API_PUSH" && (protocolChanged || targetServerChanged)) {
      const store = useBackendCanvasStore.getState();
      syncDerivedConnectionsForStep(store, updated, serviceNodeId);
    } else if (
      effectiveProtocol !== "API_PUSH" &&
      (tgtId || tgtServerId || step.clientDeliveryTargetPageId || hasMappings) &&
      (targetPageChanged || targetServerChanged || protocolChanged || capabilitiesChanged)
    ) {
      const store = useBackendCanvasStore.getState();
      const sourceItemName = endpoint
        ? endpoint.name || "Endpoint"
        : consumedEvent
        ? consumedEvent.name
        : undefined;
      const sourceItemId = endpoint ? endpoint.id : consumedEvent ? consumedEvent.id : undefined;
      const sourceItemType = endpoint ? "endpoint" : consumedEvent ? "event" : undefined;

      syncDerivedConnectionsForStep(
        store,
        updated,
        serviceNodeId,
        sourceItemName,
        sourceItemId,
        sourceItemType,
      );

      if (tgtId && !tgtServerId && serviceNodeId && (targetPageChanged || protocolChanged)) {
        const conn = ensurePageRefConnection({
          targetPageId: tgtId,
          pageRefNodeId: updated.clientDeliveryPageRefNodeId || step.clientDeliveryPageRefNodeId,
          serviceNodeId,
          endpointId: endpoint?.id,
          consumedEventId: consumedEvent?.id,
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
    const eventFields = extractSchemaFields(consumedEvent?.payloadSchema);
    if (eventFields.length > 0) return eventFields;
    return extractSchemaFields(endpoint?.requestBody);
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

  const protocolOptions =
    protocol === "WEBSOCKET"
      ? [
          ...PUSH_TO_CLIENT_PROTOCOL_OPTIONS,
          { value: "WEBSOCKET" as const, label: "WebSocket (Legacy)" },
        ]
      : PUSH_TO_CLIENT_PROTOCOL_OPTIONS;

  const handleConvertLegacyWebSocket = () => {
    const store = useBackendCanvasStore.getState();
    const existingWsNode =
      nodes.find(
        (n) =>
          n.type === "websocket" &&
          (!serviceNodeId || n.data?.hostServiceNodeId === serviceNodeId),
      ) || nodes.find((n) => n.type === "websocket");

    let targetWsNodeId = step.websocketNodeId || existingWsNode?.id;
    const legacyServer = step.clientDeliverySocketIo?.server;
    if (!targetWsNodeId) {
      targetWsNodeId = `ws-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const serviceNode = serviceNodeId
        ? nodes.find((n) => n.id === serviceNodeId)
        : undefined;
      const basePos = serviceNode?.position || { x: 250, y: 200 };
      store.addNode({
        id: targetWsNodeId,
        type: "websocket",
        position: { x: basePos.x + 380, y: basePos.y },
        data: {
          label: "WebSocket",
          engine: step.clientDeliverySocketIo ? "socket.io" : "ws",
          attachMode: serviceNodeId ? "attach" : "standalone",
          hostServiceNodeId: serviceNodeId,
          serverConfig: legacyServer || { enabled: false },
          emitters: [],
          listeners: [],
        },
      });
    } else if (legacyServer && existingWsNode && !existingWsNode.data?.serverConfig) {
      store.updateNode(existingWsNode.id, {
        data: {
          ...existingWsNode.data,
          serverConfig: legacyServer,
        },
      });
    }

    const cleanedSio = step.clientDeliverySocketIo
      ? {
          ...step.clientDeliverySocketIo,
          server: undefined,
          client: undefined,
        }
      : { scope: "io" as const, action: "emit" as const };

    onChange({
      ...step,
      type: "websocket",
      websocketNodeId: targetWsNodeId,
      clientDeliveryProtocol: "WEBSOCKET",
      clientDeliverySocketIo: cleanedSio,
    });
  };

  return (
    <div className="flex flex-col gap-3 pt-1">
      {protocol === "WEBSOCKET" && (
        <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-xs">
          <span className="text-[11px] text-cyan-700 dark:text-cyan-300">
            WebSocket now has a dedicated <strong>WebSocket</strong> step
            linked to a shared <code className="font-mono">WebSocketNode</code>.
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleConvertLegacyWebSocket}
            className="h-6 px-2 text-[10px] gap-1 shrink-0 border-cyan-500/40"
          >
            <ArrowRightLeft className="w-3 h-3" />
            Convert Step
          </Button>
        </div>
      )}
      {/* Protocol */}
      <div className="flex flex-col gap-1">
        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
          Delivery Protocol
        </span>
        <Select
          value={protocol}
          onValueChange={(val) => {
            if (!isClientDeliveryProtocol(val)) return;
            if (val === "WEBSOCKET" && serviceNodeId) {
              ensureWsPackageInService({ serviceNodeId });
            }
            if (val !== "WEBRTC") {
              update({
                clientDeliveryProtocol: val,
                clientDeliveryMediaMode: undefined,
                clientDeliveryEnableDataChannel: undefined,
                clientDeliveryEnableMic: undefined,
                clientDeliveryEnableSpeaker: undefined,
                clientDeliveryEnableCamera: undefined,
                clientDeliveryEnableScreenShare: undefined,
                clientDeliveryEnableRemoteVideo: undefined,
                clientDeliveryIceServer: undefined,
                ...(val === "WEBSOCKET"
                  ? {
                      clientDeliverySocketIo: step.clientDeliverySocketIo ?? {
                        scope: "io",
                        action: "emit",
                      },
                    }
                  : { clientDeliverySocketIo: undefined }),
              });
            } else {
              update({
                clientDeliveryProtocol: val,
                clientDeliverySocketIo: undefined,
              });
            }
          }}
        >
          <SelectTrigger className="h-7 text-xs bg-background nodrag">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {protocolOptions
              .filter((opt) => Boolean(opt && opt.value && opt.value.trim()))
              .map((opt) => (
                <SelectItem key={opt.value} value={opt.value} className="text-xs">
                  {opt.label}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
      </div>

      {/* Target Client (WebApp / WebPage / Layout) — only for browser protocols */}
      {protocol !== "API_PUSH" && (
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
      )}

      {/* Protocol-specific configuration */}
      {protocol === "SSE" && (
        <PushToClientSseSection
          step={step}
          availableSources={availableSources}
          serviceNodeId={serviceNodeId}
          onUpdate={update}
        />
      )}

      {protocol === "WEBSOCKET" && (
        <PushToClientWebSocketSection
          step={step}
          nodes={nodes}
          edges={edges}
          availableSources={availableSources}
          serviceNodeId={serviceNodeId}
          onUpdate={update}
        />
      )}

      {protocol === "WEBRTC" && (
        <PushToClientWebRtcSection
          step={step}
          availableSources={availableSources}
          serviceNodeId={serviceNodeId}
          onUpdate={update}
        />
      )}

      {protocol === "API_PUSH" && (
        <PushToClientApiPushSection
          step={step}
          nodes={nodes}
          serviceNodeId={serviceNodeId}
          onUpdate={update}
        />
      )}

      {/* Per-Event & Room Client Mappings */}
      {protocol !== "API_PUSH" && (
        <PushToClientEventRoomMappings
          step={step}
          nodes={nodes}
          edges={edges}
          serviceNodeId={serviceNodeId}
          onUpdate={update}
        />
      )}

      {/* Client Delivery Payload Mapping Guidance */}
      <PushToClientPayloadMapping
        protocol={protocol}
        incomingSchemaFields={incomingSchemaFields}
        onForwardWholePayload={handleForwardWholePayload}
        onMapAllSchemaFields={handleMapAllSchemaFields}
      />

      {/* Payload / Data Input Binding (inherited from prior steps like Transformer, DB, etc.) */}
      {children}
    </div>
  );
};
