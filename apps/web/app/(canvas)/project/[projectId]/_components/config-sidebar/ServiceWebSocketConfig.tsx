"use client";

import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  ExternalLink,
  Radio,
  Sparkles,
  Trash2,
} from "lucide-react";
import { resolveServerProtocolUrl } from "@workspace/canvas";
import { ServiceWebSocketListener } from "@workspace/canvas/types";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Label } from "@workspace/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { cn } from "@workspace/ui/lib/utils";
import {
  deleteServiceWebSocketListener,
  MergedServerWsListener,
  resolveServiceWebSocketListeners,
  syncServiceWsListenerEdge,
} from "../backend-nodes/architecture-nodes/nodes/compute/serviceWebSocketUtils";

export interface ServiceWebSocketConfigProps {
  id: string;
  nodeId: string;
}

export const ServiceWebSocketConfig: React.FC<ServiceWebSocketConfigProps> = ({
  id,
  nodeId,
}) => {
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const edges = useBackendCanvasStore((s) => s.edges);
  const endpoints = useBackendCanvasStore((s) => s.endpoints);
  const events = useBackendCanvasStore((s) => s.events);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const setActiveConfigItem = useBackendCanvasStore((s) => s.setActiveConfigItem);

  const serviceNode = nodes.find((n) => n.id === nodeId);
  const data = serviceNode?.data;
  const serviceLabel = data?.label || "Service";
  const storedListeners: ServiceWebSocketListener[] = data?.webSocketListeners || [];

  const [pendingWsNodeId, setPendingWsNodeId] = useState<string>("");

  const resolvedListeners = useMemo(
    () =>
      resolveServiceWebSocketListeners({
        nodeId,
        storedListeners,
        nodes,
        edges,
        events,
        endpoints,
      }),
    [nodeId, storedListeners, nodes, edges, events, endpoints],
  );

  const listener: MergedServerWsListener | undefined = useMemo(
    () => resolvedListeners.find((l) => l.id === id),
    [resolvedListeners, id],
  );

  const wsNodes = useMemo(
    () => nodes.filter((n) => n.type === "websocket"),
    [nodes],
  );

  const resolvedSourceNode = useMemo(
    () =>
      listener?.sourceServiceNodeId
        ? nodes.find((n) => n.id === listener.sourceServiceNodeId)
        : undefined,
    [nodes, listener?.sourceServiceNodeId],
  );

  const resolvedWsUrl = useMemo(() => {
    if (listener?.sourceUrl?.trim()) return listener.sourceUrl.trim();
    if (resolvedSourceNode) {
      return resolveServerProtocolUrl(resolvedSourceNode, "WEBSOCKET", {
        namespace: listener?.namespace,
      });
    }
    return undefined;
  }, [listener?.sourceUrl, listener?.namespace, resolvedSourceNode]);

  if (!serviceNode || !listener) {
    return (
      <div className="p-4 text-xs text-muted-foreground">
        WebSocket listener not found on this service.
      </div>
    );
  }

  const isPushDerived = listener.derivedSource === "realtime_step";
  const effectiveWsNodeId =
    listener.websocketNodeId ||
    pendingWsNodeId ||
    (wsNodes.length === 1 ? wsNodes[0]!.id : "");
  const selectedWsNode = wsNodes.find((n) => n.id === effectiveWsNodeId);
  const linkedWsNode = listener.websocketNodeId
    ? wsNodes.find((n) => n.id === listener.websocketNodeId)
    : undefined;

  const wsServerListeners = selectedWsNode?.data?.listeners || [];
  const linkedClientListener =
    linkedWsNode && listener.websocketListenerId
      ? linkedWsNode.data?.clientListeners?.find(
          (item) => item.id === listener.websocketListenerId,
        )
      : undefined;
  const linkedWsListener =
    (linkedWsNode && listener.websocketListenerId
      ? linkedWsNode.data?.listeners?.find(
          (item) => item.id === listener.websocketListenerId,
        )
      : undefined) || linkedClientListener;

  const selectableListeners =
    linkedClientListener &&
    selectedWsNode?.id === linkedWsNode?.id &&
    !wsServerListeners.some((l) => l.id === linkedClientListener.id)
      ? [...wsServerListeners, linkedClientListener]
      : wsServerListeners;

  const hasSource = Boolean(
    isPushDerived ||
      linkedWsListener ||
      listener.websocketNodeId ||
      listener.sourceServiceNodeId ||
      listener.sourceUrl?.trim(),
  );

  const upsertListener = (patch: Partial<ServiceWebSocketListener>) => {
    const {
      isDerived: _isDerived,
      derivedSource: _derivedSource,
      ...baseListener
    } = listener;
    const nextMerged: ServiceWebSocketListener = {
      ...baseListener,
      ...patch,
    };
    const exists = storedListeners.some((l) => l.id === listener.id);
    const nextList = exists
      ? storedListeners.map((l) => (l.id === listener.id ? nextMerged : l))
      : [...storedListeners, nextMerged];

    updateNode(nodeId, {
      data: {
        ...serviceNode.data,
        webSocketListeners: nextList,
      },
    });
  };

  const handleSelectWsNode = (val: string) => {
    if (val === "__none__") {
      setPendingWsNodeId("");
      upsertListener({
        websocketNodeId: undefined,
        websocketListenerId: undefined,
      });
      syncServiceWsListenerEdge({
        serviceNodeId: nodeId,
        serviceListenerId: listener.id,
      });
      return;
    }
    const targetWs = wsNodes.find((n) => n.id === val);
    if (!targetWs) return;
    setPendingWsNodeId(targetWs.id);
    upsertListener({
      websocketNodeId: targetWs.id,
      websocketListenerId: undefined,
      sourceServiceNodeId: targetWs.data?.hostServiceNodeId,
      sourceServiceLabel: targetWs.data?.label || "WebSocket",
      engine: targetWs.data?.engine === "ws" ? "ws" : "socket.io",
    });
    syncServiceWsListenerEdge({
      serviceNodeId: nodeId,
      serviceListenerId: listener.id,
    });
  };

  const handleSelectPredefinedListener = (wsListenerId: string) => {
    if (!selectedWsNode) return;
    const wsListener = selectableListeners.find((l) => l.id === wsListenerId);
    if (!wsListener) return;

    const isClient =
      !selectedWsNode.data?.listeners?.some((l) => l.id === wsListener.id) &&
      Boolean(
        selectedWsNode.data?.clientListeners?.some(
          (l) => l.id === wsListener.id,
        ),
      );

    upsertListener({
      websocketNodeId: selectedWsNode.id,
      websocketListenerId: wsListener.id,
      sourceServiceNodeId: selectedWsNode.data?.hostServiceNodeId,
      sourceServiceLabel: selectedWsNode.data?.label || "WebSocket",
      name: wsListener.eventName?.trim() || wsListener.name || "message",
      description: wsListener.description,
      engine: selectedWsNode.data?.engine === "ws" ? "ws" : "socket.io",
      listenerMode:
        (wsListener.listenerMode as ServiceWebSocketListener["listenerMode"]) ||
        "on",
      namespace: wsListener.namespace,
      rooms: wsListener.rooms,
      ackEnabled: wsListener.ackEnabled,
      payloadSchema: wsListener.payloadSchema,
      ackSchema: wsListener.ackSchema,
      pipelineSteps: wsListener.pipelineSteps,
    });
    syncServiceWsListenerEdge({
      serviceNodeId: nodeId,
      serviceListenerId: listener.id,
      websocketNodeId: selectedWsNode.id,
      websocketListenerId: wsListener.id,
      isClientListener: isClient,
    });
  };

  const handleDelete = () => {
    deleteServiceWebSocketListener({
      nodeId,
      listener,
      fallbackListeners: storedListeners,
    });

    setActiveConfigItem({
      type: "service",
      id: nodeId,
      nodeId,
    });
  };

  const roomsList = listener.rooms || [];
  const payloadFieldCount = listener.payloadSchema?.fields?.length || 0;
  const stepList = listener.pipelineSteps || [];

  return (
    <div className="flex flex-col gap-5 pb-12">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 pb-4 border-b border-border/50">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={cn(
              "p-2.5 rounded-xl border shrink-0",
              hasSource
                ? "bg-cyan-500/10 text-cyan-500 border-cyan-500/20"
                : "bg-amber-500/10 text-amber-500 border-amber-500/25",
            )}
          >
            {hasSource ? <Radio size={18} /> : <AlertCircle size={18} />}
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-foreground flex items-center gap-2 flex-wrap">
              <span className="font-mono truncate">
                {listener.name || "Import WebSocket Listener"}
              </span>
              {listener.name && (
                <Badge variant="outline" className="text-[10px] font-mono uppercase">
                  {listener.engine === "ws" ? "WS" : "SOCKET.IO"}
                </Badge>
              )}
              {listener.name && listener.listenerMode && (
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-secondary text-muted-foreground">
                  {listener.listenerMode}
                </span>
              )}
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Imported WebSocket Listener on{" "}
              <span className="font-mono text-foreground font-medium">
                {serviceLabel}
              </span>
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 text-xs px-2 text-muted-foreground hover:text-destructive hover:bg-destructive/10 gap-1.5 shrink-0"
          onClick={handleDelete}
          title="Delete WebSocket listener"
        >
          <Trash2 size={13} />
          <span>Delete</span>
        </Button>
      </div>

      {isPushDerived ? (
        <div className="p-3.5 rounded-xl bg-cyan-500/5 border border-cyan-500/20 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs text-cyan-600 dark:text-cyan-400 font-medium">
              <Sparkles size={14} className="shrink-0" />
              <span>Upstream Server Push Listener</span>
            </div>
            {listener.sourceServiceNodeId && listener.sourceItemId && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 text-[11px] px-2 text-cyan-600 dark:text-cyan-400 hover:bg-cyan-500/10 gap-1 font-semibold"
                onClick={() =>
                  setActiveConfigItem({
                    type: listener.sourceItemType === "endpoint" ? "endpoint" : "event",
                    id: listener.sourceItemId!,
                    nodeId: listener.sourceServiceNodeId!,
                  })
                }
              >
                <ExternalLink size={11} /> Edit Emitter Step
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Receiving{" "}
            <code className="font-mono text-foreground">{listener.name}</code>{" "}
            emitted by{" "}
            <strong className="text-foreground">
              {listener.sourceServiceLabel || "Upstream Service"}
            </strong>
            {listener.sourceItemName ? (
              <>
                {" "}
                in <code className="font-mono">{listener.sourceItemName}</code>
              </>
            ) : null}
            .
          </p>
          {resolvedWsUrl && (
            <div className="text-[11px] font-mono text-cyan-500 bg-background/60 px-2 py-1 rounded border border-border/50 truncate">
              {resolvedWsUrl}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Import Predefined Listener from WebSocketNode */}
          <div className="p-3.5 rounded-xl border border-border/60 bg-card/60 flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Radio className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
              <span className="text-xs font-semibold text-foreground">
                Import Predefined Listener
              </span>
            </div>

            {wsNodes.length === 0 ? (
              <p className="text-xs text-muted-foreground leading-relaxed">
                No WebSocket nodes exist on the canvas yet. Add a{" "}
                <strong className="text-foreground">WebSocket</strong> node and
                configure its server listeners first.
              </p>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-1">
                  <Label className="text-[11px] text-muted-foreground">
                    WebSocket Node
                  </Label>
                  <Select
                    value={effectiveWsNodeId || "__none__"}
                    onValueChange={handleSelectWsNode}
                  >
                    <SelectTrigger className="h-8 text-xs font-mono bg-background">
                      <SelectValue placeholder="Select a WebSocket node..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__" className="text-xs">
                        Select WebSocket node...
                      </SelectItem>
                      {wsNodes.map((ws) => (
                        <SelectItem
                          key={ws.id}
                          value={ws.id}
                          className="text-xs font-mono"
                        >
                          {ws.data?.label || "WebSocket"} (
                          {ws.data?.engine === "ws" ? "WS" : "SOCKET.IO"})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {selectedWsNode && (
                  <div className="flex flex-col gap-1">
                    <Label className="text-[11px] text-muted-foreground">
                      Predefined Server Listener
                    </Label>
                    {selectableListeners.length === 0 ? (
                      <div className="p-2.5 rounded-lg border border-dashed border-border/60 bg-muted/20 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-muted-foreground">
                          No server listeners configured on{" "}
                          <strong className="text-foreground">
                            {selectedWsNode.data?.label || "WebSocket"}
                          </strong>
                          .
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-6 text-[11px] px-2 shrink-0 gap-1"
                          onClick={() =>
                            setActiveConfigItem({
                              type: "websocket",
                              id: selectedWsNode.id,
                              nodeId: selectedWsNode.id,
                              initialTab: "contracts",
                            })
                          }
                        >
                          <ExternalLink size={10} /> Open WebSocket
                        </Button>
                      </div>
                    ) : (
                      <Select
                        value={
                          linkedWsNode?.id === selectedWsNode.id &&
                          listener.websocketListenerId
                            ? listener.websocketListenerId
                            : "__none__"
                        }
                        onValueChange={(val) => {
                          if (val !== "__none__") {
                            handleSelectPredefinedListener(val);
                          }
                        }}
                      >
                        <SelectTrigger className="h-8 text-xs font-mono bg-background">
                          <SelectValue placeholder="Select predefined listener..." />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__" className="text-xs">
                            Select predefined listener...
                          </SelectItem>
                          {selectableListeners.map((item) => {
                            const eventLabel =
                              item.eventName?.trim() || item.name || "message";
                            const mode = item.listenerMode || "on";
                            const stepCount = item.pipelineSteps?.length || 0;
                            return (
                              <SelectItem
                                key={item.id}
                                value={item.id}
                                className="text-xs font-mono"
                              >
                                [{mode}] {eventLabel}
                                {stepCount > 0
                                  ? ` (${stepCount} ${stepCount === 1 ? "step" : "steps"})`
                                  : ""}
                              </SelectItem>
                            );
                          })}
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Read-only Summary of Imported WebSocketNode Listener */}
          {linkedWsNode && linkedWsListener && (
            <div className="p-3.5 rounded-xl bg-cyan-500/5 border border-cyan-500/20 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-600 dark:text-cyan-400">
                  <Radio size={13} />
                  <span>
                    Linked to {linkedWsNode.data?.label || "WebSocket"}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 text-[11px] px-2 text-cyan-600 dark:text-cyan-400 hover:bg-cyan-500/10 gap-1 font-semibold"
                  onClick={() =>
                    setActiveConfigItem({
                      type: "webSocketEvent",
                      id: linkedWsListener.id,
                      nodeId: linkedWsNode.id,
                      sectionId: linkedClientListener ? "clientListener" : "listener",
                    })
                  }
                >
                  <ExternalLink size={11} /> Edit on WebSocket Node
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                <span className="px-2 py-0.5 rounded bg-background/80 border border-border/50 text-foreground">
                  {listener.listenerMode || "on"}(&quot;
                  {listener.name || "message"}&quot;)
                </span>
                {listener.namespace && listener.namespace !== "/" && (
                  <span className="px-2 py-0.5 rounded bg-background/80 border border-border/50 text-muted-foreground">
                    ns: {listener.namespace}
                  </span>
                )}
                {roomsList.map((room) => (
                  <span
                    key={room}
                    className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-400 border border-sky-500/30"
                  >
                    @{room}
                  </span>
                ))}
                {payloadFieldCount > 0 && (
                  <span className="px-2 py-0.5 rounded bg-background/80 border border-border/50 text-muted-foreground">
                    {payloadFieldCount} payload{" "}
                    {payloadFieldCount === 1 ? "field" : "fields"}
                  </span>
                )}
                {listener.ackEnabled && (
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
                    ack
                  </span>
                )}
                {stepList.length > 0 && (
                  <span className="px-2 py-0.5 rounded bg-primary/15 text-primary border border-primary/30">
                    {stepList.length} {stepList.length === 1 ? "step" : "steps"}
                  </span>
                )}
              </div>

              {listener.description && (
                <p className="text-xs text-muted-foreground">
                  {listener.description}
                </p>
              )}

              <p className="text-[11px] text-muted-foreground/80">
                All listener logic, schemas, and pipeline steps are maintained
                on the WebSocket node.
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
};
