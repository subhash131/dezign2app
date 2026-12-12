"use client";

import React, { useMemo, useState } from "react";
import {
  AnyMessagingResource,
  BackendEdge,
  BackendNode,
  Endpoint,
  ServiceWebSocketListener,
  WebSocketEmitterItem,
} from "@workspace/canvas/types";
import { ExternalLink, Plus, Radio, Server } from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { ensureWsPackageInService } from "@/lib/stores/backendCanvas/packageTypesSync";
import { AvailableSource, PipelineStepDraft } from "./types";
import { syncDerivedConnectionsForStep } from "./pushToClientUtils";
import {
  ensurePageRefConnection,
  cleanupPageRefConnection,
  ensureServerPushConnection,
  cleanupServerPushConnection,
} from "./utils";
import {
  PushToClientEventRoomMappings,
  PushToClientTargetSelector,
  PushToClientWebSocketSection,
} from "./push-to-client";
import { getActionMeta } from "./push-to-client/websocket";

export interface WebSocketStepSectionProps {
  step: PipelineStepDraft;
  allNodes: BackendNode[];
  allEdges: BackendEdge[];
  serviceNodeId?: string;
  endpoint?: Endpoint;
  consumedEvent?: AnyMessagingResource;
  webSocketListener?: ServiceWebSocketListener;
  availableSources?: AvailableSource[];
  onChange: (updated: PipelineStepDraft) => void;
  children?: React.ReactNode;
}

const TARGET_OPTIONAL_ACTIONS = new Set([
  "join",
  "leave",
  "socketsJoin",
  "socketsLeave",
  "fetchSockets",
  "disconnect",
  "disconnectSockets",
  "serverSideEmit",
]);

export const WebSocketStepSection: React.FC<WebSocketStepSectionProps> = ({
  step,
  allNodes,
  allEdges,
  serviceNodeId,
  endpoint,
  consumedEvent,
  webSocketListener,
  availableSources = [],
  onChange,
  children,
}) => {
  const storeNodes = useBackendCanvasStore((s) => (allNodes.length ? null : s.nodes));
  const storeEdges = useBackendCanvasStore((s) => (allEdges.length ? null : s.edges));
  const addNode = useBackendCanvasStore((s) => s.addNode);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const setActiveConfigItem = useBackendCanvasStore((s) => s.setActiveConfigItem);

  const [showNewEmitterForm, setShowNewEmitterForm] = useState(false);
  const [newEmitterName, setNewEmitterName] = useState("");

  const nodes = allNodes.length ? allNodes : storeNodes || [];
  const edges = allEdges.length ? allEdges : storeEdges || [];

  const wsNodes = useMemo(
    () => nodes.filter((n) => n.type === "websocket"),
    [nodes],
  );
  const preferredWsNodeId = step.websocketNodeId || webSocketListener?.websocketNodeId;
  const selectedWsNode = useMemo(
    () =>
      preferredWsNodeId
        ? wsNodes.find((n) => n.id === preferredWsNodeId)
        : wsNodes[0],
    [wsNodes, preferredWsNodeId],
  );
  const isWebSocketEventHandler = Boolean(
    webSocketListener?.websocketNodeId && selectedWsNode,
  );
  const emitters: WebSocketEmitterItem[] = selectedWsNode?.data?.emitters || [];
  const selectedEmitter = useMemo(
    () =>
      step.websocketResourceId
        ? emitters.find((e) => e.id === step.websocketResourceId)
        : undefined,
    [emitters, step.websocketResourceId],
  );

  const hostService = useMemo(() => {
    const hostId = selectedWsNode?.data?.hostServiceNodeId;
    return hostId ? nodes.find((n) => n.id === hostId && n.type === "service") : undefined;
  }, [nodes, selectedWsNode?.data?.hostServiceNodeId]);

  const currentAction = step.clientDeliverySocketIo?.action || "emit";
  const showTargetSelector =
    !TARGET_OPTIONAL_ACTIONS.has(currentAction) ||
    Boolean(
      step.clientDeliveryTargetPageId ||
        step.clientDeliveryTargetServerId ||
        step.clientDeliveryPageRefNodeId,
    );

  const update = (patch: Partial<PipelineStepDraft>) => {
    const updated: PipelineStepDraft = {
      ...step,
      ...patch,
      clientDeliveryProtocol: "WEBSOCKET",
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
    const socketChanged =
      patch.clientDeliveryEventName !== undefined ||
      patch.clientDeliveryRoom !== undefined ||
      patch.clientDeliveryPathParamBindings !== undefined ||
      patch.clientDeliveryQueryParamBindings !== undefined ||
      patch.clientDeliverySocketIo !== undefined ||
      patch.clientDeliveryTargetMappings !== undefined ||
      patch.websocketNodeId !== undefined ||
      patch.websocketResourceId !== undefined;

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

    if (tgtServerId && serviceNodeId && targetServerChanged) {
      ensureServerPushConnection({
        targetServerId: tgtServerId,
        targetEndpointId: updated.clientDeliveryTargetEndpointId,
        serviceNodeId,
        endpointId: endpoint?.id,
        consumedEventId: consumedEvent?.id,
        stepId: updated.id,
      });
    }

    if (
      (tgtId || tgtServerId || step.clientDeliveryTargetPageId || hasMappings) &&
      (targetPageChanged || targetServerChanged || socketChanged)
    ) {
      const store = useBackendCanvasStore.getState();
      const sourceItemName = endpoint
        ? endpoint.name || "Endpoint"
        : consumedEvent
          ? consumedEvent.name
          : undefined;
      const sourceItemId = endpoint
        ? endpoint.id
        : consumedEvent
          ? consumedEvent.id
          : undefined;
      const sourceItemType = endpoint
        ? "endpoint"
        : consumedEvent
          ? "event"
          : undefined;

      syncDerivedConnectionsForStep(
        store,
        updated,
        serviceNodeId,
        sourceItemName,
        sourceItemId,
        sourceItemType,
      );

      if (tgtId && !tgtServerId && serviceNodeId && targetPageChanged) {
        const conn = ensurePageRefConnection({
          targetPageId: tgtId,
          pageRefNodeId:
            updated.clientDeliveryPageRefNodeId || step.clientDeliveryPageRefNodeId,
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

  const handleCreateWebSocketNode = () => {
    const newId = `ws-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const serviceNode = serviceNodeId
      ? nodes.find((n) => n.id === serviceNodeId)
      : undefined;
    const basePos = serviceNode?.position || { x: 250, y: 200 };
    addNode({
      id: newId,
      type: "websocket",
      position: { x: basePos.x + 380, y: basePos.y },
      data: {
        label: "WebSocket",
        engine: "ws",
        attachMode: serviceNodeId ? "attach" : "standalone",
        hostServiceNodeId: serviceNodeId,
        serverConfig: {
          enabled: false,
        },
        emitters: [],
        listeners: [],
      },
    });
    if (serviceNodeId) {
      ensureWsPackageInService({ serviceNodeId, engine: "ws" });
    }
    update({ websocketNodeId: newId, websocketResourceId: undefined });
  };

  const handleCreateServerEmitter = () => {
    const trimmed = newEmitterName.trim();
    if (!trimmed || !selectedWsNode) return;
    const newEmitterId = `wse-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newEmitter: WebSocketEmitterItem = {
      id: newEmitterId,
      name: trimmed,
      action: "emit",
      eventNames: [trimmed],
      socketIo: {
        scope: "io",
        action: "emit",
        eventName: trimmed,
        eventNames: [trimmed],
      },
    };
    const existingEmitters: WebSocketEmitterItem[] =
      selectedWsNode.data?.emitters || [];
    updateNode(selectedWsNode.id, {
      data: {
        ...selectedWsNode.data,
        emitters: [...existingEmitters, newEmitter],
      },
    });
    if (serviceNodeId) {
      ensureWsPackageInService({
        serviceNodeId,
        engine: selectedWsNode.data?.engine === "socket.io" ? "socket.io" : "ws",
      });
    }
    update({
      websocketNodeId: selectedWsNode.id,
      websocketResourceId: newEmitter.id,
      clientDeliveryEventName: trimmed,
      clientDeliverySocketIo: {
        ...(step.clientDeliverySocketIo || {}),
        scope: "io",
        action: "emit",
        eventName: trimmed,
        eventNames: [trimmed],
      },
    });
    setNewEmitterName("");
    setShowNewEmitterForm(false);
  };

  const handleSelectEmitter = (emitterId: string) => {
    if (emitterId === "__custom__") {
      update({ websocketResourceId: undefined });
      return;
    }
    const em = emitters.find((e) => e.id === emitterId);
    if (!em) return;
    const emitterEvents =
      em.eventNames && em.eventNames.length > 0
        ? em.eventNames
        : em.name?.trim()
          ? [em.name.trim()]
          : [];
    const evName =
      emitterEvents.find((e) => e.trim().length > 0)?.trim() || undefined;
    const rooms = em.rooms?.filter((r) => r.trim().length > 0);
    const exceptRooms = em.exceptRooms?.filter((r) => r.trim().length > 0);
    const fields = em.payloadSchema?.fields || [];
    const nextBindings =
      step.inputBindings && step.inputBindings.length > 0
        ? step.inputBindings
        : fields
            .filter((f) => Boolean(f.name?.trim()))
            .map((f) => ({
              argName: f.name.trim(),
              source: { kind: "req_body" as const, field: f.name.trim() },
            }));

    update({
      websocketResourceId: em.id,
      clientDeliveryEventName: evName,
      clientDeliveryRoom: rooms?.[0],
      inputBindings: nextBindings,
      ...(em.targetMappings &&
      em.targetMappings.length > 0 &&
      (!step.clientDeliveryTargetMappings ||
        step.clientDeliveryTargetMappings.length === 0)
        ? { clientDeliveryTargetMappings: em.targetMappings }
        : {}),
      clientDeliverySocketIo: {
        ...(step.clientDeliverySocketIo || {}),
        ...(em.socketIo || {}),
        scope:
          em.socketIo?.scope || step.clientDeliverySocketIo?.scope || "io",
        action:
          em.action ||
          em.socketIo?.action ||
          step.clientDeliverySocketIo?.action ||
          "emit",
        ...(emitterEvents.length > 0
          ? { eventName: evName, eventNames: emitterEvents }
          : {}),
        ...(em.namespace ? { namespace: em.namespace } : {}),
        ...(rooms && rooms.length > 0 ? { rooms } : {}),
        ...(exceptRooms && exceptRooms.length > 0 ? { exceptRooms } : {}),
        ...(em.deliveryOptions || {}),
      },
    });
  };

  const wsEngine = selectedWsNode?.data?.engine === "socket.io" ? "socket.io" : "ws";
  const wsPath =
    selectedWsNode?.data?.serverConfig?.path ||
    (wsEngine === "ws" ? "/ws" : "/socket.io");

  return (
    <div className="flex flex-col gap-3 pt-1">
      {/* Shared WebSocketNode Instance & Emitter Selector */}
      <div className="flex flex-col gap-2 p-2.5 rounded-lg border border-cyan-500/30 bg-cyan-500/5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold text-cyan-600 dark:text-cyan-400 uppercase tracking-wider flex items-center gap-1.5">
            <Radio className="w-3 h-3" />
            WebSocket Instance (Shared)
          </span>
          <div className="flex items-center gap-1">
            {selectedWsNode && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  setActiveConfigItem({
                    type: "websocket",
                    id: selectedWsNode.id,
                    nodeId: selectedWsNode.id,
                  })
                }
                className="h-5 px-1.5 text-[10px] text-cyan-600 dark:text-cyan-400 hover:bg-cyan-500/10 gap-1"
              >
                <ExternalLink className="w-2.5 h-2.5" />
                Configure Node
              </Button>
            )}
            {isWebSocketEventHandler ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowNewEmitterForm((prev) => !prev)}
                className="h-5 px-1.5 text-[10px] gap-1"
                title="Create a new Socket.IO server emitter"
              >
                <Plus className="w-2.5 h-2.5" />
                New Server Emitter
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCreateWebSocketNode}
                className="h-5 px-1.5 text-[10px] gap-1"
                title="Create a new shared WebSocket node on canvas"
              >
                <Plus className="w-2.5 h-2.5" />
                New Node
              </Button>
            )}
          </div>
        </div>

        {isWebSocketEventHandler && showNewEmitterForm && (
          <div className="flex items-center gap-1.5 p-2 rounded-md border border-cyan-500/30 bg-background/80">
            <Input
              value={newEmitterName}
              onChange={(e) => setNewEmitterName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleCreateServerEmitter();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setShowNewEmitterForm(false);
                  setNewEmitterName("");
                }
              }}
              placeholder="New Socket.IO server emitter name (e.g. message.sent)"
              className="h-7 text-xs flex-1 nodrag"
              autoFocus
            />
            <Button
              type="button"
              size="sm"
              onClick={handleCreateServerEmitter}
              disabled={!newEmitterName.trim()}
              className="h-7 px-2 text-[10px]"
            >
              Create
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setShowNewEmitterForm(false);
                setNewEmitterName("");
              }}
              className="h-7 px-2 text-[10px]"
            >
              Cancel
            </Button>
          </div>
        )}

        {wsNodes.length === 0 ? (
          <div className="text-[10.5px] text-muted-foreground flex items-center justify-between gap-2">
            <span>
              No <code className="font-mono">WebSocketNode</code> on canvas yet.
              Create one so all endpoints share a single socket initialization.
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <span className="text-[9.5px] text-muted-foreground">
                WebSocket Node
              </span>
              <Select
                value={selectedWsNode?.id || "__none__"}
                onValueChange={(val) => {
                  const nextId = val === "__none__" ? undefined : val;
                  const chosen = wsNodes.find((n) => n.id === nextId);
                  if (serviceNodeId && chosen) {
                    ensureWsPackageInService({
                      serviceNodeId,
                      engine: chosen.data?.engine === "socket.io" ? "socket.io" : "ws",
                    });
                  }
                  update({
                    websocketNodeId: nextId,
                    websocketResourceId: undefined,
                  });
                }}
              >
                <SelectTrigger className="h-7 text-xs bg-background nodrag">
                  <SelectValue placeholder="Select WebSocket node..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__" className="text-xs">
                    Unassigned
                  </SelectItem>
                  {wsNodes.map((ws) => (
                    <SelectItem key={ws.id} value={ws.id} className="text-xs">
                      {ws.data?.label || "WebSocket"} (
                      {ws.data?.serverConfig?.path ||
                        (ws.data?.engine === "socket.io" ? "/socket.io" : "/ws")}
                      )
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-[9.5px] text-muted-foreground">
                Defined Emitter Contract
              </span>
              <Select
                value={selectedEmitter?.id || "__custom__"}
                onValueChange={handleSelectEmitter}
                disabled={!selectedWsNode}
              >
                <SelectTrigger className="h-7 text-xs bg-background nodrag">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__custom__" className="text-xs">
                    Custom / Socket Operation
                  </SelectItem>
                  {emitters.map((em) => (
                    <SelectItem
                      key={em.id}
                      value={em.id}
                      className="text-xs font-mono"
                    >
                      {em.name || "message"} ({em.action || "emit"})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        )}

        {selectedWsNode && (
          <div className="flex items-center justify-between text-[10px] text-muted-foreground pt-0.5">
            <span className="flex items-center gap-1 truncate">
              <Server className="w-3 h-3 text-cyan-500 shrink-0" />
              {selectedWsNode.data?.attachMode === "standalone" ? (
                <span>
                  Standalone gateway on port{" "}
                  <code className="font-mono text-foreground">
                    :{selectedWsNode.data?.port || "8085"}
                  </code>
                </span>
              ) : hostService ? (
                <span>
                  Initialized once on{" "}
                  <strong className="text-foreground">
                    {hostService.data?.label || "Service"}
                  </strong>
                </span>
              ) : (
                <span>Attached mode (select host service on WebSocketNode)</span>
              )}
            </span>
            <span className="font-mono text-[9.5px] shrink-0">
              {wsEngine} @ {wsPath}
            </span>
          </div>
        )}
      </div>

      {/* Target Client / Server Selector (shown for delivery operations or if already targeted) */}
      {showTargetSelector && (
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

      {/* Per-step Socket.IO / WebSocket Operation Controls (no server init!) */}
      <PushToClientWebSocketSection
        step={step}
        nodes={nodes}
        edges={edges}
        availableSources={availableSources}
        serviceNodeId={serviceNodeId}
        onUpdate={update}
      />

      {/* Per-Event & Room Client Mappings */}
      {getActionMeta(currentAction).needsEventName && (
        <PushToClientEventRoomMappings
          step={step}
          nodes={nodes}
          edges={edges}
          serviceNodeId={serviceNodeId}
          onUpdate={update}
        />
      )}

      {/* Payload / Data Input Bindings */}
      {children}
    </div>
  );
};
