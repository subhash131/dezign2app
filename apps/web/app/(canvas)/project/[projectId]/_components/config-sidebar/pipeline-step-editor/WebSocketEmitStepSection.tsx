"use client";

import React, { useMemo, useState } from "react";
import {
  AnyMessagingResource,
  BackendNode,
  Endpoint,
  ServiceWebSocketListener,
  WebSocketEmitterItem,
} from "@workspace/canvas/types";
import { getWebSocketEmitterFunctionName } from "@workspace/canvas";
import { Braces, ExternalLink, Plus, Radio, Server } from "lucide-react";
import { Badge } from "@workspace/ui/components/badge";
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
import { parseSchemaJson } from "@/lib/compiler/utils";
import { PipelineStepDraft, StepBinding } from "./types";
import { EmitterLinkedListenersSection } from "../EmitterLinkedListenersSection";
import {
  cleanupWebSocketEmitConnection,
  ensureWebSocketEmitConnection,
} from "./reference-connections/webSocketEmitConnection";

export interface WebSocketEmitStepSectionProps {
  step: PipelineStepDraft;
  allNodes: BackendNode[];
  allSteps?: PipelineStepDraft[];
  serviceNodeId?: string;
  canvasTargetNodeId?: string;
  canvasSourceHandle?: string;
  endpoint?: Endpoint;
  consumedEvent?: AnyMessagingResource;
  webSocketListener?: ServiceWebSocketListener;
  onChange: (updated: PipelineStepDraft) => void;
  children?: React.ReactNode;
}

function extractEmitterFields(em?: WebSocketEmitterItem) {
  if (!em?.payloadSchema) return [];
  if (Array.isArray(em.payloadSchema.fields) && em.payloadSchema.fields.length > 0) {
    return em.payloadSchema.fields
      .filter((f) => Boolean(f?.name?.trim()))
      .map((f) => ({
        name: f.name.trim(),
        type: f.type || "string",
        required: f.required !== false,
      }));
  }
  if (em.payloadSchema.rawJson) {
    const parsed = parseSchemaJson(em.payloadSchema.rawJson);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return Object.entries(parsed).map(([k, v]) => ({
        name: k,
        type: Array.isArray(v) ? "array" : typeof v === "object" && v !== null ? "object" : typeof v,
        required: true,
      }));
    }
  }
  return [];
}

export const WebSocketEmitStepSection: React.FC<WebSocketEmitStepSectionProps> = ({
  step,
  allNodes,
  allSteps = [],
  serviceNodeId,
  canvasTargetNodeId,
  canvasSourceHandle,
  endpoint,
  consumedEvent,
  webSocketListener,
  onChange,
  children,
}) => {
  const storeNodes = useBackendCanvasStore((s) => (allNodes.length ? null : s.nodes));
  const addNode = useBackendCanvasStore((s) => s.addNode);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const setActiveConfigItem = useBackendCanvasStore((s) => s.setActiveConfigItem);

  const [showNewEmitterForm, setShowNewEmitterForm] = useState(false);
  const [newEmitterName, setNewEmitterName] = useState("");

  const nodes = allNodes.length ? allNodes : storeNodes || [];
  const attachNodeId = canvasTargetNodeId || serviceNodeId;
  const effectiveConsumedEventId = consumedEvent?.id || webSocketListener?.id;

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

  const emitterFields = useMemo(
    () => extractEmitterFields(selectedEmitter),
    [selectedEmitter],
  );

  const handleSelectWsNode = (val: string) => {
    const nextNodeId = val === "__none__" ? undefined : val;
    const chosen = wsNodes.find((n) => n.id === nextNodeId);
    const firstEmitter = chosen?.data?.emitters?.[0];

    if (step.websocketNodeId && attachNodeId && step.websocketNodeId !== webSocketListener?.websocketNodeId) {
      cleanupWebSocketEmitConnection({
        websocketNodeId: step.websocketNodeId,
        emitterId: step.websocketResourceId,
        serviceNodeId: attachNodeId,
        endpointId: endpoint?.id,
        consumedEventId: effectiveConsumedEventId,
        stepId: step.id,
        sourceHandle: canvasSourceHandle,
        remainingSteps: allSteps.filter((s) => s.id !== step.id),
      });
    }

    if (serviceNodeId && chosen) {
      ensureWsPackageInService({
        serviceNodeId,
        engine: chosen.data?.engine === "socket.io" ? "socket.io" : "ws",
      });
    }

    if (nextNodeId && attachNodeId && nextNodeId !== webSocketListener?.websocketNodeId) {
      ensureWebSocketEmitConnection({
        websocketNodeId: nextNodeId,
        emitterId: firstEmitter?.id,
        serviceNodeId: attachNodeId,
        endpointId: endpoint?.id,
        consumedEventId: effectiveConsumedEventId,
        stepId: step.id,
        sourceHandle: canvasSourceHandle,
      });
    }

    if (firstEmitter) {
      applyEmitterSelection(nextNodeId!, firstEmitter);
    } else {
      onChange({
        ...step,
        websocketNodeId: nextNodeId,
        websocketResourceId: undefined,
        functionRef: undefined,
      });
    }
  };

  const applyEmitterSelection = (wsNodeId: string, em: WebSocketEmitterItem) => {
    const fnName = getWebSocketEmitterFunctionName(em.name, "server");
    const fields = extractEmitterFields(em);
    const defaultSourceKind = consumedEvent ? "req_body" : "req_body";
    const existingBindings = step.inputBindings || [];
    const nextBindings: StepBinding[] = fields.map((f) => {
      const existing = existingBindings.find(
        (b) => b.argName.trim().toLowerCase() === f.name.toLowerCase(),
      );
      if (existing) return existing;
      return {
        argName: f.name,
        source: { kind: defaultSourceKind, field: f.name },
      };
    });

    if (
      attachNodeId &&
      step.websocketNodeId !== webSocketListener?.websocketNodeId &&
      ((step.websocketNodeId && step.websocketNodeId !== wsNodeId) ||
        (step.websocketResourceId && step.websocketResourceId !== em.id))
    ) {
      cleanupWebSocketEmitConnection({
        websocketNodeId: step.websocketNodeId,
        emitterId: step.websocketResourceId,
        serviceNodeId: attachNodeId,
        endpointId: endpoint?.id,
        consumedEventId: effectiveConsumedEventId,
        stepId: step.id,
        sourceHandle: canvasSourceHandle,
        remainingSteps: allSteps.filter((s) => s.id !== step.id),
      });
    }

    if (attachNodeId && wsNodeId !== webSocketListener?.websocketNodeId) {
      ensureWebSocketEmitConnection({
        websocketNodeId: wsNodeId,
        emitterId: em.id,
        serviceNodeId: attachNodeId,
        endpointId: endpoint?.id,
        consumedEventId: effectiveConsumedEventId,
        stepId: step.id,
        sourceHandle: canvasSourceHandle,
      });
    }

    onChange({
      ...step,
      name: em.name ? `Emit ${em.name}` : step.name,
      websocketNodeId: wsNodeId,
      websocketResourceId: em.id,
      functionRef: {
        name: fnName,
        importPath: "../lib/wsEmitters",
        inputSchema: fields.map((f) => ({
          name: f.name,
          type: f.type,
          required: f.required,
        })),
        returnSchema: em.ackSchema?.fields?.map((f) => ({
          name: f.name,
          type: f.type,
          required: f.required,
        })),
      },
      inputBindings: nextBindings,
    });
  };

  const handleSelectEmitter = (emitterId: string) => {
    if (!selectedWsNode) return;
    if (emitterId === "__create_emitter__") {
      setShowNewEmitterForm(true);
      return;
    }
    if (emitterId === "__none__") {
      if (step.websocketNodeId && step.websocketResourceId && attachNodeId) {
        cleanupWebSocketEmitConnection({
          websocketNodeId: step.websocketNodeId,
          emitterId: step.websocketResourceId,
          serviceNodeId: attachNodeId,
          endpointId: endpoint?.id,
          consumedEventId: effectiveConsumedEventId,
          stepId: step.id,
          sourceHandle: canvasSourceHandle,
          remainingSteps: allSteps.filter((s) => s.id !== step.id),
        });
      }
      onChange({
        ...step,
        websocketResourceId: undefined,
        functionRef: undefined,
      });
      return;
    }
    const em = emitters.find((e) => e.id === emitterId);
    if (!em) return;
    applyEmitterSelection(selectedWsNode.id, em);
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
        engine: "socket.io",
        attachMode: serviceNodeId ? "attach" : "standalone",
        hostServiceNodeId: serviceNodeId,
        serverConfig: { enabled: false },
        emitters: [],
        clientEmitters: [],
        listeners: [],
      },
    });
    if (serviceNodeId) {
      ensureWsPackageInService({ serviceNodeId, engine: "socket.io" });
    }
    if (attachNodeId) {
      ensureWebSocketEmitConnection({
        websocketNodeId: newId,
        serviceNodeId: attachNodeId,
        endpointId: endpoint?.id,
        consumedEventId: effectiveConsumedEventId,
        stepId: step.id,
        sourceHandle: canvasSourceHandle,
      });
    }
    onChange({
      ...step,
      websocketNodeId: newId,
      websocketResourceId: undefined,
      functionRef: undefined,
    });
    setActiveConfigItem({ type: "websocket", id: newId, nodeId: newId, sectionId: "contracts" });
  };

  const handleCreateServerEmitter = () => {
    const trimmed = newEmitterName.trim();
    if (!trimmed || !selectedWsNode) return;
    const newEmitter: WebSocketEmitterItem = {
      id: `wse-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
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
    updateNode(selectedWsNode.id, {
      data: {
        ...selectedWsNode.data,
        emitters: [...emitters, newEmitter],
      },
    });
    if (serviceNodeId) {
      ensureWsPackageInService({
        serviceNodeId,
        engine: selectedWsNode.data?.engine === "socket.io" ? "socket.io" : "ws",
      });
    }
    applyEmitterSelection(selectedWsNode.id, newEmitter);
    setNewEmitterName("");
    setShowNewEmitterForm(false);
  };

  const wsEngine = selectedWsNode?.data?.engine === "socket.io" ? "socket.io" : "ws";
  const wsPath =
    selectedWsNode?.data?.serverConfig?.path ||
    (wsEngine === "ws" ? "/ws" : "/socket.io");

  const fnName = selectedEmitter
    ? getWebSocketEmitterFunctionName(selectedEmitter.name, "server")
    : undefined;
  const signaturePreview = fnName
    ? `${fnName}(${
        emitterFields.length > 0
          ? `{ ${emitterFields.map((f) => `${f.name}${f.required ? "" : "?"}: ${f.type}`).join(", ")} }`
          : ""
      })`
    : undefined;

  return (
    <div className="flex flex-col gap-3 pt-1">
      <div className="flex flex-col gap-2.5 p-2.5 rounded-lg border border-cyan-500/30 bg-cyan-500/5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold text-cyan-600 dark:text-cyan-400 uppercase tracking-wider flex items-center gap-1.5">
            <Radio className="w-3 h-3" />
            WebSocket Server Emitter
          </span>
          <div className="flex items-center gap-1">
            {selectedWsNode && selectedEmitter && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  setActiveConfigItem({
                    type: "webSocketEvent",
                    id: selectedEmitter.id,
                    nodeId: selectedWsNode.id,
                    sectionId: "emitter",
                  })
                }
                className="h-5 px-1.5 text-[10px] text-cyan-600 dark:text-cyan-400 hover:bg-cyan-500/10 gap-1"
              >
                <ExternalLink className="w-2.5 h-2.5" />
                Configure Emitter
              </Button>
            )}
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
                    sectionId: "contracts",
                  })
                }
                className="h-5 px-1.5 text-[10px] text-muted-foreground hover:text-foreground gap-1"
              >
                <ExternalLink className="w-2.5 h-2.5" />
                Open Node
              </Button>
            )}
            {!isWebSocketEventHandler && (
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

        {wsNodes.length === 0 ? (
          <div className="text-[10.5px] text-muted-foreground">
            No <code className="font-mono">WebSocketNode</code> on canvas yet. Click{" "}
            <strong>New Node</strong> to create one and define reusable emitters.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <span className="text-[9.5px] text-muted-foreground">
                WebSocket Node
              </span>
              <Select
                value={selectedWsNode?.id || "__none__"}
                onValueChange={handleSelectWsNode}
              >
                <SelectTrigger className="h-7 text-xs bg-background nodrag">
                  <SelectValue placeholder="Select WebSocket node..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__" className="text-xs">
                    Select node...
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
                Server Emitter Function
              </span>
              <Select
                value={selectedEmitter?.id || "__none__"}
                onValueChange={handleSelectEmitter}
                disabled={!selectedWsNode}
              >
                <SelectTrigger className="h-7 text-xs bg-background nodrag font-mono">
                  <SelectValue placeholder="Select configured emitter..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__" className="text-xs">
                    Select emitter...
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
                  {selectedWsNode && (
                    <SelectItem
                      value="__create_emitter__"
                      className="text-xs font-medium text-cyan-600 dark:text-cyan-400"
                    >
                      + Create new emitter...
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>
              {selectedWsNode && !showNewEmitterForm && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowNewEmitterForm(true)}
                  className="h-5 px-1.5 text-[10px] text-cyan-600 dark:text-cyan-400 hover:bg-cyan-500/10 gap-1 self-start"
                  title="Create a new Socket.IO server emitter"
                >
                  <Plus className="w-2.5 h-2.5" />
                  Create New Emitter
                </Button>
              )}
            </div>
          </div>
        )}

        {selectedWsNode && showNewEmitterForm && (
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

        {selectedWsNode && emitters.length === 0 && (
          <div className="text-[10.5px] text-amber-500 flex items-center justify-between gap-2">
            <span>
              No server emitters defined on <strong>{selectedWsNode.data?.label || "WebSocket"}</strong> yet.
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-6 px-2 text-[10px]"
              onClick={() =>
                setActiveConfigItem({
                  type: "websocket",
                  id: selectedWsNode.id,
                  nodeId: selectedWsNode.id,
                  sectionId: "contracts",
                })
              }
            >
              Define Emitters
            </Button>
          </div>
        )}

        {selectedEmitter && signaturePreview && (
          <div className="flex flex-col gap-1.5 pt-1 border-t border-cyan-500/20">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 text-[10.5px] font-mono text-cyan-600 dark:text-cyan-400 truncate">
                <Braces className="w-3 h-3 shrink-0" />
                <span className="truncate">{signaturePreview}</span>
              </div>
              <div className="flex items-center gap-1">
                <Badge variant="outline" className="text-[9px] px-1.5 py-0 font-mono uppercase">
                  {selectedEmitter.action || "emit"}
                </Badge>
                {selectedEmitter.rooms && selectedEmitter.rooms.length > 0 && (
                  <Badge variant="secondary" className="text-[9px] px-1.5 py-0 font-mono">
                    @{selectedEmitter.rooms[0]}
                  </Badge>
                )}
              </div>
            </div>
            <div className="flex items-center justify-between text-[10px] text-muted-foreground">
              <span className="flex items-center gap-1 truncate">
                <Server className="w-3 h-3 text-cyan-500 shrink-0" />
                {selectedWsNode?.data?.attachMode === "standalone"
                  ? `Standalone :${selectedWsNode.data?.port || "8085"}`
                  : hostService
                    ? `Hosted on ${hostService.data?.label || "Service"}`
                    : "Attached WebSocket server"}
              </span>
              <span className="font-mono text-[9.5px] shrink-0">
                {wsEngine} @ {wsPath}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Mapped Input Fields */}
      {children}

      {selectedWsNode?.data && selectedEmitter && (
        <EmitterLinkedListenersSection
          emitter={selectedEmitter}
          emitterRole="server"
          action={selectedEmitter.action || selectedEmitter.socketIo?.action || "emit"}
          nodeId={selectedWsNode.id}
          data={selectedWsNode.data}
          updateNode={updateNode}
          setActiveConfigItem={setActiveConfigItem}
        />
      )}
    </div>
  );
};
