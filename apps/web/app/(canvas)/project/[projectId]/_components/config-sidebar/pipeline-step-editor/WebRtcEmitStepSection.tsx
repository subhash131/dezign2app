"use client";

import React, { useMemo, useState } from "react";
import {
  AnyMessagingResource,
  BackendNode,
  Endpoint,
  ServiceWebRtcListener,
  ServiceWebSocketListener,
  WebRtcEmitterItem,
} from "@workspace/canvas/types";
import {
  DEFAULT_WEBRTC_DATA_CHANNEL_LABEL,
  DEFAULT_WEBRTC_STUN_SERVER,
  getWebRtcEmitterFunctionName,
} from "@workspace/canvas";
import { Braces, ExternalLink, Plus, Server, Video } from "lucide-react";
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
import {
  cleanupWebRtcEmitConnection,
  ensureWebRtcEmitConnection,
} from "./reference-connections/webRtcEmitConnection";

export interface WebRtcEmitStepSectionProps {
  step: PipelineStepDraft;
  allNodes: BackendNode[];
  allSteps?: PipelineStepDraft[];
  serviceNodeId?: string;
  canvasTargetNodeId?: string;
  canvasSourceHandle?: string;
  endpoint?: Endpoint;
  consumedEvent?: AnyMessagingResource;
  webSocketListener?: ServiceWebSocketListener;
  webRtcListener?: ServiceWebRtcListener;
  onChange: (updated: PipelineStepDraft) => void;
  children?: React.ReactNode;
}

function extractRtcEmitterFields(em?: WebRtcEmitterItem) {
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
        type: Array.isArray(v)
          ? "array"
          : typeof v === "object" && v !== null
            ? "object"
            : typeof v,
        required: true,
      }));
    }
  }
  return [];
}

/**
 * Dedicated pipeline step section for `webrtc_emit`, linked to a shared `WebRtcNode`.
 */
export const WebRtcEmitStepSection: React.FC<WebRtcEmitStepSectionProps> = ({
  step,
  allNodes,
  allSteps = [],
  serviceNodeId,
  canvasTargetNodeId,
  canvasSourceHandle,
  endpoint,
  consumedEvent,
  webSocketListener,
  webRtcListener,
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
  const effectiveConsumedEventId =
    consumedEvent?.id || webRtcListener?.id || webSocketListener?.id;

  const rtcNodes = useMemo(
    () => nodes.filter((n) => n.type === "webrtc"),
    [nodes],
  );

  const preferredRtcNodeId = step.webrtcNodeId || webRtcListener?.webrtcNodeId;
  const selectedRtcNode = useMemo(
    () =>
      preferredRtcNodeId
        ? rtcNodes.find((n) => n.id === preferredRtcNodeId)
        : rtcNodes[0],
    [rtcNodes, preferredRtcNodeId],
  );

  const isWebRtcEventHandler = Boolean(
    webRtcListener?.webrtcNodeId && selectedRtcNode,
  );

  const emitters: WebRtcEmitterItem[] = selectedRtcNode?.data?.rtcEmitters || [];

  const selectedEmitter = useMemo(
    () =>
      step.webrtcResourceId
        ? emitters.find((e) => e.id === step.webrtcResourceId)
        : undefined,
    [emitters, step.webrtcResourceId],
  );

  const hostService = useMemo(() => {
    const hostId = selectedRtcNode?.data?.hostServiceNodeId;
    return hostId
      ? nodes.find((n) => n.id === hostId && n.type === "service")
      : undefined;
  }, [nodes, selectedRtcNode?.data?.hostServiceNodeId]);

  const emitterFields = useMemo(
    () => extractRtcEmitterFields(selectedEmitter),
    [selectedEmitter],
  );

  const applyEmitterSelection = (rtcNodeId: string, em: WebRtcEmitterItem) => {
    const fnName = getWebRtcEmitterFunctionName(em.name, "server");
    const fields = extractRtcEmitterFields(em);
    const existingBindings = step.inputBindings || [];
    const nextBindings: StepBinding[] = fields.map((f) => {
      const existing = existingBindings.find(
        (b) => b.argName.trim().toLowerCase() === f.name.toLowerCase(),
      );
      if (existing) return existing;
      return {
        argName: f.name,
        source: { kind: "req_body", field: f.name },
      };
    });

    if (
      attachNodeId &&
      step.webrtcNodeId !== webRtcListener?.webrtcNodeId &&
      ((step.webrtcNodeId && step.webrtcNodeId !== rtcNodeId) ||
        (step.webrtcResourceId && step.webrtcResourceId !== em.id))
    ) {
      cleanupWebRtcEmitConnection({
        webrtcNodeId: step.webrtcNodeId,
        emitterId: step.webrtcResourceId,
        serviceNodeId: attachNodeId,
        endpointId: endpoint?.id,
        consumedEventId: effectiveConsumedEventId,
        sourceHandle: canvasSourceHandle,
        remainingSteps: allSteps.filter((s) => s.id !== step.id),
      });
    }

    if (attachNodeId && rtcNodeId !== webRtcListener?.webrtcNodeId) {
      ensureWebRtcEmitConnection({
        webrtcNodeId: rtcNodeId,
        emitterId: em.id,
        serviceNodeId: attachNodeId,
        endpointId: endpoint?.id,
        consumedEventId: effectiveConsumedEventId,
        sourceHandle: canvasSourceHandle,
      });
    }

    onChange({
      ...step,
      name: em.name ? `RTC Emit ${em.name}` : step.name,
      webrtcNodeId: rtcNodeId,
      webrtcResourceId: em.id,
      functionRef: {
        name: fnName,
        importPath: "../lib/rtcEmitters",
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

  const handleSelectRtcNode = (val: string) => {
    const nextNodeId = val === "__none__" ? undefined : val;
    const chosen = rtcNodes.find((n) => n.id === nextNodeId);
    const firstEmitter = chosen?.data?.rtcEmitters?.[0];

    if (
      step.webrtcNodeId &&
      attachNodeId &&
      step.webrtcNodeId !== webRtcListener?.webrtcNodeId
    ) {
      cleanupWebRtcEmitConnection({
        webrtcNodeId: step.webrtcNodeId,
        emitterId: step.webrtcResourceId,
        serviceNodeId: attachNodeId,
        endpointId: endpoint?.id,
        consumedEventId: effectiveConsumedEventId,
        sourceHandle: canvasSourceHandle,
        remainingSteps: allSteps.filter((s) => s.id !== step.id),
      });
    }

    if (
      serviceNodeId &&
      chosen &&
      chosen.data?.signalingTransport !== "http-sse"
    ) {
      ensureWsPackageInService({ serviceNodeId, engine: "ws" });
    }

    if (
      nextNodeId &&
      attachNodeId &&
      nextNodeId !== webRtcListener?.webrtcNodeId
    ) {
      ensureWebRtcEmitConnection({
        webrtcNodeId: nextNodeId,
        emitterId: firstEmitter?.id,
        serviceNodeId: attachNodeId,
        endpointId: endpoint?.id,
        consumedEventId: effectiveConsumedEventId,
        sourceHandle: canvasSourceHandle,
      });
    }

    if (firstEmitter && nextNodeId) {
      applyEmitterSelection(nextNodeId, firstEmitter);
    } else {
      onChange({
        ...step,
        webrtcNodeId: nextNodeId,
        webrtcResourceId: undefined,
        functionRef: undefined,
      });
    }
  };

  const handleSelectEmitter = (emitterId: string) => {
    if (!selectedRtcNode) return;
    if (emitterId === "__create_emitter__") {
      setShowNewEmitterForm(true);
      return;
    }
    if (emitterId === "__none__") {
      if (step.webrtcNodeId && step.webrtcResourceId && attachNodeId) {
        cleanupWebRtcEmitConnection({
          webrtcNodeId: step.webrtcNodeId,
          emitterId: step.webrtcResourceId,
          serviceNodeId: attachNodeId,
          endpointId: endpoint?.id,
          consumedEventId: effectiveConsumedEventId,
          sourceHandle: canvasSourceHandle,
          remainingSteps: allSteps.filter((s) => s.id !== step.id),
        });
      }
      onChange({
        ...step,
        webrtcResourceId: undefined,
        functionRef: undefined,
      });
      return;
    }
    const em = emitters.find((e) => e.id === emitterId);
    if (!em) return;
    applyEmitterSelection(selectedRtcNode.id, em);
  };

  const handleCreateWebRtcNode = () => {
    const newId = `rtc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const serviceNode = serviceNodeId
      ? nodes.find((n) => n.id === serviceNodeId)
      : undefined;
    const basePos = serviceNode?.position || { x: 250, y: 200 };
    addNode({
      id: newId,
      type: "webrtc",
      position: { x: basePos.x + 380, y: basePos.y },
      data: {
        label: "WebRTC",
        topology: "mesh",
        signalingTransport: "websocket",
        attachMode: serviceNodeId ? "attach" : "standalone",
        hostServiceNodeId: serviceNodeId,
        rtcServerConfig: {
          enabled: true,
          signalingTransport: "websocket",
          path: "/webrtc-signal",
          trickleIce: true,
          iceServers: [{ urls: DEFAULT_WEBRTC_STUN_SERVER }],
        },
        rtcClientConfig: {
          enabled: true,
          peerRole: "peer",
          mediaMode: "data",
          enableDataChannel: true,
          dataChannelLabel: DEFAULT_WEBRTC_DATA_CHANNEL_LABEL,
        },
        rtcEmitters: [],
        rtcListeners: [],
        rtcClientEmitters: [],
        rtcClientListeners: [],
      },
    });
    if (serviceNodeId) {
      ensureWsPackageInService({ serviceNodeId, engine: "ws" });
    }
    if (attachNodeId) {
      ensureWebRtcEmitConnection({
        webrtcNodeId: newId,
        serviceNodeId: attachNodeId,
        endpointId: endpoint?.id,
        consumedEventId: effectiveConsumedEventId,
        sourceHandle: canvasSourceHandle,
      });
    }
    onChange({
      ...step,
      webrtcNodeId: newId,
      webrtcResourceId: undefined,
      functionRef: undefined,
    });
    setActiveConfigItem({
      type: "webrtc",
      id: newId,
      nodeId: newId,
      sectionId: "contracts",
    });
  };

  const handleCreateServerEmitter = () => {
    const trimmed = newEmitterName.trim();
    if (!trimmed || !selectedRtcNode) return;
    const newEmitter: WebRtcEmitterItem = {
      id: `rtce-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: trimmed,
      channelKind: "data_channel",
      dataChannelLabel:
        selectedRtcNode.data?.rtcClientConfig?.dataChannelLabel ||
        DEFAULT_WEBRTC_DATA_CHANNEL_LABEL,
      ordered: true,
      eventNames: [trimmed],
    };
    updateNode(selectedRtcNode.id, {
      data: {
        ...selectedRtcNode.data,
        rtcEmitters: [...emitters, newEmitter],
      },
    });
    if (
      serviceNodeId &&
      selectedRtcNode.data?.signalingTransport !== "http-sse"
    ) {
      ensureWsPackageInService({ serviceNodeId, engine: "ws" });
    }
    applyEmitterSelection(selectedRtcNode.id, newEmitter);
    setNewEmitterName("");
    setShowNewEmitterForm(false);
  };

  const topology = selectedRtcNode?.data?.topology || "mesh";
  const sigPath =
    selectedRtcNode?.data?.rtcServerConfig?.path || "/webrtc-signal";
  const fnName = selectedEmitter
    ? getWebRtcEmitterFunctionName(selectedEmitter.name, "server")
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
      <div className="flex flex-col gap-2.5 p-2.5 rounded-lg border border-teal-500/30 bg-teal-500/5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold text-teal-600 dark:text-teal-400 uppercase tracking-wider flex items-center gap-1.5">
            <Video className="w-3 h-3" />
            WebRTC Server Channel Emitter
          </span>
          <div className="flex items-center gap-1">
            {selectedRtcNode && selectedEmitter && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  setActiveConfigItem({
                    type: "webRtcEvent",
                    id: selectedEmitter.id,
                    nodeId: selectedRtcNode.id,
                    sectionId: "emitter",
                  })
                }
                className="h-5 px-1.5 text-[10px] text-teal-600 dark:text-teal-400 hover:bg-teal-500/10 gap-1"
              >
                <ExternalLink className="w-2.5 h-2.5" />
                Configure Channel
              </Button>
            )}
            {selectedRtcNode && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  setActiveConfigItem({
                    type: "webrtc",
                    id: selectedRtcNode.id,
                    nodeId: selectedRtcNode.id,
                    sectionId: "contracts",
                  })
                }
                className="h-5 px-1.5 text-[10px] text-muted-foreground hover:text-foreground gap-1"
              >
                <ExternalLink className="w-2.5 h-2.5" />
                Open Node
              </Button>
            )}
            {!isWebRtcEventHandler && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCreateWebRtcNode}
                className="h-5 px-1.5 text-[10px] gap-1"
                title="Create a new shared WebRTC node on canvas"
              >
                <Plus className="w-2.5 h-2.5" />
                New Node
              </Button>
            )}
          </div>
        </div>

        {rtcNodes.length === 0 ? (
          <div className="text-[10.5px] text-muted-foreground">
            No <code className="font-mono">WebRtcNode</code> on canvas yet. Click{" "}
            <strong>New Node</strong> to create one with signaling, ICE servers, and channels.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <span className="text-[9.5px] text-muted-foreground">
                WebRTC Node
              </span>
              <Select
                value={selectedRtcNode?.id || "__none__"}
                onValueChange={handleSelectRtcNode}
              >
                <SelectTrigger className="h-7 text-xs bg-background nodrag">
                  <SelectValue placeholder="Select WebRTC node..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__" className="text-xs">
                    Select node...
                  </SelectItem>
                  {rtcNodes.map((rtc) => (
                    <SelectItem key={rtc.id} value={rtc.id} className="text-xs">
                      {rtc.data?.label || "WebRTC"} (
                      {rtc.data?.rtcServerConfig?.path || "/webrtc-signal"})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-[9.5px] text-muted-foreground">
                Channel / Emitter Function
              </span>
              <Select
                value={selectedEmitter?.id || "__none__"}
                onValueChange={handleSelectEmitter}
                disabled={!selectedRtcNode}
              >
                <SelectTrigger className="h-7 text-xs bg-background nodrag font-mono">
                  <SelectValue placeholder="Select configured channel..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__" className="text-xs">
                    Select channel...
                  </SelectItem>
                  {emitters.map((em) => (
                    <SelectItem
                      key={em.id}
                      value={em.id}
                      className="text-xs font-mono"
                    >
                      {em.name || "stream"} ({em.channelKind || "data_channel"})
                    </SelectItem>
                  ))}
                  {selectedRtcNode && (
                    <SelectItem
                      value="__create_emitter__"
                      className="text-xs font-medium text-teal-600 dark:text-teal-400"
                    >
                      + Create new channel...
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>
              {selectedRtcNode && !showNewEmitterForm && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowNewEmitterForm(true)}
                  className="h-5 px-1.5 text-[10px] text-teal-600 dark:text-teal-400 hover:bg-teal-500/10 gap-1 self-start"
                >
                  <Plus className="w-2.5 h-2.5" />
                  Create New Channel
                </Button>
              )}
            </div>
          </div>
        )}

        {selectedRtcNode && showNewEmitterForm && (
          <div className="flex items-center gap-1.5 p-2 rounded-md border border-teal-500/30 bg-background/80">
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
              placeholder="New WebRTC channel/event name (e.g. stream.frame)"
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

        {selectedRtcNode && emitters.length === 0 && (
          <div className="text-[10.5px] text-amber-500 flex items-center justify-between gap-2">
            <span>
              No server channels defined on{" "}
              <strong>{selectedRtcNode.data?.label || "WebRTC"}</strong> yet.
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-6 px-2 text-[10px]"
              onClick={() =>
                setActiveConfigItem({
                  type: "webrtc",
                  id: selectedRtcNode.id,
                  nodeId: selectedRtcNode.id,
                  sectionId: "contracts",
                })
              }
            >
              Define Channels
            </Button>
          </div>
        )}

        {selectedEmitter && signaturePreview && (
          <div className="flex flex-col gap-1.5 pt-1 border-t border-teal-500/20">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 text-[10.5px] font-mono text-teal-600 dark:text-teal-400 truncate">
                <Braces className="w-3 h-3 shrink-0" />
                <span className="truncate">{signaturePreview}</span>
              </div>
              <div className="flex items-center gap-1">
                <Badge variant="outline" className="text-[9px] px-1.5 py-0 font-mono uppercase">
                  {selectedEmitter.channelKind || "data_channel"}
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
                <Server className="w-3 h-3 text-teal-500 shrink-0" />
                {selectedRtcNode?.data?.attachMode === "standalone"
                  ? `Standalone :${selectedRtcNode.data?.port || "8086"}`
                  : hostService
                    ? `Signaling on ${hostService.data?.label || "Service"}`
                    : "Attached WebRTC signaling"}
              </span>
              <span className="font-mono text-[9.5px] shrink-0">
                {topology} @ {sigPath}
              </span>
            </div>
          </div>
        )}
      </div>

      {children}
    </div>
  );
};
