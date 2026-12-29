"use client";

import React from "react";
import { ArrowUpRight, Plus } from "lucide-react";
import {
  WebSocketEmitterItem,
  WebSocketListenerItem,
} from "@workspace/canvas/types";
import { Button } from "@workspace/ui/components/button";
import { Label } from "@workspace/ui/components/label";
import type { BackendNode } from "@/types/canvas";
import type { ActiveConfigItem } from "@/lib/stores/backendCanvas/types";
import { generateId } from "../backend-nodes/architecture-nodes/common";
import { syncServiceWsListenerEdge } from "../backend-nodes/architecture-nodes/nodes/compute/serviceWebSocketUtils";
import {
  ClientListenerMode,
  buildSourceEmitterListenerPatch,
  getClientListenerModeMeta,
  getServerListenerModeMeta,
} from "./webSocketListenerModes";

const LIFECYCLE_EMITTER_ACTIONS = new Set([
  "io",
  "manager",
  "managerSocket",
  "managerOpen",
  "open",
  "connect",
  "disconnect",
  "close",
  "disconnectSockets",
]);

const EVENT_EMITTER_ACTIONS = new Set([
  "emit",
  "emitWithAck",
  "send",
  "broadcast",
  "serverSideEmit",
  "join",
  "leave",
  "socketsJoin",
  "socketsLeave",
]);

export interface EmitterLinkedListenersSectionProps {
  emitter: WebSocketEmitterItem;
  emitterRole: "server" | "client";
  action: string;
  eventsList?: string[];
  nodeId: string;
  data: NonNullable<BackendNode["data"]>;
  updateNode: (id: string, patch: Partial<BackendNode>) => void;
  setActiveConfigItem: (item: ActiveConfigItem | null) => void;
}

function resolveEmitterEventsList(emitter: WebSocketEmitterItem): string[] {
  if (emitter.eventNames !== undefined) return emitter.eventNames;
  if (emitter.socketIo?.eventNames !== undefined) return emitter.socketIo.eventNames;
  return emitter.socketIo?.eventName ? [emitter.socketIo.eventName] : [];
}

export const EmitterLinkedListenersSection: React.FC<
  EmitterLinkedListenersSectionProps
> = ({
  emitter,
  emitterRole,
  action,
  eventsList,
  nodeId,
  data,
  updateNode,
  setActiveConfigItem,
}) => {
  const resolvedEventsList = eventsList ?? resolveEmitterEventsList(emitter);
  const engine = data.engine;
  const isWs = engine === "ws";
  const serverListeners: WebSocketListenerItem[] = data.listeners || [];
  const clientListeners: WebSocketListenerItem[] = data.clientListeners || [];

  const createServerListener = (item: WebSocketListenerItem) => {
    updateNode(nodeId, {
      data: {
        ...data,
        listeners: [...serverListeners, item],
      },
    });
    if (data.attachMode !== "standalone" && data.hostServiceNodeId) {
      syncServiceWsListenerEdge({
        serviceNodeId: data.hostServiceNodeId,
        serviceListenerId: `wsl-${nodeId}-${item.id}`,
        websocketNodeId: nodeId,
        websocketListenerId: item.id,
        isClientListener: false,
      });
    }
  };

  const createClientListener = (item: WebSocketListenerItem) => {
    updateNode(nodeId, {
      data: {
        ...data,
        clientListeners: [...clientListeners, item],
      },
    });
  };

  const openListener = (
    listenerId: string,
    sectionId: "listener" | "clientListener",
  ) => {
    setActiveConfigItem({
      type: "webSocketEvent",
      id: listenerId,
      nodeId,
      sectionId,
    });
  };

  if (LIFECYCLE_EMITTER_ACTIONS.has(action)) {
    const shortcuts: Array<{
      side: "client" | "server";
      mode: ClientListenerMode;
    }> =
      action === "disconnect" ||
      action === "close" ||
      action === "disconnectSockets"
        ? [
            { side: "client", mode: isWs ? "close" : "disconnect" },
            { side: "server", mode: isWs ? "close" : "disconnect" },
            ...(!isWs
              ? [{ side: "server" as const, mode: "disconnecting" as const }]
              : []),
          ]
        : action === "manager"
          ? [
              { side: "client", mode: "open" },
              { side: "client", mode: "error" },
              { side: "client", mode: "reconnect_attempt" },
              { side: "client", mode: "reconnect_failed" },
              { side: "server", mode: "connection" },
            ]
          : [
              { side: "client", mode: isWs ? "open" : "connect" },
              { side: "client", mode: isWs ? "error" : "connect_error" },
              { side: "client", mode: isWs ? "close" : "disconnect" },
              ...(!isWs
                ? [{ side: "client" as const, mode: "reconnect_attempt" as const }]
                : []),
              { side: "server", mode: "connection" },
              { side: "server", mode: isWs ? "close" : "disconnect" },
            ];

    return (
      <div className="space-y-2 rounded-lg border border-border/60 bg-muted/20 p-3">
        <div>
          <Label className="text-xs font-medium">Lifecycle Event Handlers</Label>
          <p className="text-[11px] text-muted-foreground">
            Create or open client and server listeners triggered by this{" "}
            <code className="font-mono">{action}()</code> call.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {shortcuts.map(({ side, mode }) => {
            const list = side === "client" ? clientListeners : serverListeners;
            const sectionId =
              side === "client" ? "clientListener" : "listener";
            const meta =
              side === "client"
                ? getClientListenerModeMeta(mode, engine)
                : getServerListenerModeMeta(mode, engine);
            const eventName = meta.builtInEvent || mode;
            const existing = list.find(
              (l) =>
                l.listenerMode === mode ||
                (l.eventName || "").trim() === eventName,
            );
            const prefix = side === "client" ? "Client" : "Server";

            if (existing) {
              return (
                <Button
                  key={`${side}-${mode}`}
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-7 px-2.5 text-[11px] font-mono gap-1"
                  onClick={() => openListener(existing.id, sectionId)}
                >
                  <span>
                    {prefix}: {eventName}
                  </span>
                  <ArrowUpRight className="w-3 h-3 text-muted-foreground" />
                </Button>
              );
            }

            return (
              <Button
                key={`${side}-${mode}`}
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2.5 text-[11px] font-mono gap-1"
                onClick={() => {
                  const created: WebSocketListenerItem = {
                    id: `${side === "client" ? "wscl" : "wsl"}-${generateId()}`,
                    name: `Handle ${eventName}`,
                    eventName,
                    listenerMode: mode,
                    ...(emitter.namespace ? { namespace: emitter.namespace } : {}),
                  };
                  if (side === "client") {
                    createClientListener(created);
                  } else {
                    createServerListener(created);
                  }
                  openListener(created.id, sectionId);
                }}
              >
                <Plus className="w-3 h-3" />
                <span>
                  {prefix}: {eventName}
                </span>
              </Button>
            );
          })}
        </div>
      </div>
    );
  }

  if (!EVENT_EMITTER_ACTIONS.has(action)) {
    return null;
  }

  const isRoomAction =
    action === "join" ||
    action === "leave" ||
    action === "socketsJoin" ||
    action === "socketsLeave";
  const targetSide =
    action === "serverSideEmit"
      ? "server"
      : emitterRole === "server"
        ? "client"
        : "server";
  const targetSectionId =
    targetSide === "client" ? "clientListener" : "listener";
  const targetList = targetSide === "client" ? clientListeners : serverListeners;
  const fallbackRoomEvent =
    action === "join" || action === "socketsJoin"
      ? "room.join"
      : action === "leave" || action === "socketsLeave"
        ? "room.leave"
        : undefined;
  const effectiveEvents = new Set(
    (action === "send"
      ? ["message"]
      : resolvedEventsList.length > 0
        ? resolvedEventsList
        : fallbackRoomEvent
          ? [fallbackRoomEvent]
          : []
    )
      .map((e) => e.trim())
      .filter((e) => e.length > 0),
  );
  const linkedListeners = targetList.filter(
    (l) =>
      l.sourceEmitterId === emitter.id ||
      (l.eventName ? effectiveEvents.has(l.eventName.trim()) : false),
  );

  const createLabel =
    targetSide === "client" ? "Create Client Listener" : "Create Server Listener";

  const handleCreate = () => {
    const patch = buildSourceEmitterListenerPatch(emitter);
    const eventLabel =
      patch.eventName ||
      fallbackRoomEvent ||
      (action === "send" ? "message" : "");
    const titleBase = emitter.name?.trim() || eventLabel || "Event";
    const created: WebSocketListenerItem = {
      id: `${targetSide === "client" ? "wscl" : "wsl"}-${generateId()}`,
      listenerMode: "on",
      ...patch,
      name: `Handle ${titleBase}`,
    };
    if (targetSide === "client") {
      createClientListener(created);
    } else {
      createServerListener(created);
    }
    openListener(created.id, targetSectionId);
  };

  return (
    <div className="space-y-2 rounded-lg border border-border/60 bg-muted/20 p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <Label className="text-xs font-medium">
            {targetSide === "client"
              ? "Client Event Handlers"
              : "Server Event Handlers"}
          </Label>
          <p className="text-[11px] text-muted-foreground">
            {action === "serverSideEmit"
              ? "Create or open a server listener handling this inter-server emit."
              : isRoomAction
                ? "Create or open a listener triggered by this room operation."
                : targetSide === "client"
                  ? "Create or open a client listener subscribed to this server emit."
                  : "Create or open a server listener handling this client emit."}
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={handleCreate}
          className="h-7 px-2.5 text-xs gap-1 shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          {createLabel}
        </Button>
      </div>

      {linkedListeners.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {linkedListeners.map((l) => (
            <Button
              key={l.id}
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => openListener(l.id, targetSectionId)}
              className="h-7 px-2.5 text-[11px] font-mono gap-1"
            >
              <span>{l.name || l.eventName || "Listener"}</span>
              {l.eventName && (
                <span className="text-muted-foreground">({l.eventName})</span>
              )}
              <ArrowUpRight className="w-3 h-3 text-muted-foreground" />
            </Button>
          ))}
        </div>
      )}
    </div>
  );
};
