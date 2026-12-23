"use client";

import React, { useMemo } from "react";
import { Braces, ExternalLink, Plus, Sparkles, Video } from "lucide-react";
import { Label } from "@workspace/ui/components/label";
import { Input } from "@workspace/ui/components/input";
import { Badge } from "@workspace/ui/components/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import {
  DEFAULT_WEBRTC_DATA_CHANNEL_LABEL,
  DEFAULT_WEBRTC_STUN_SERVER,
  getWebRtcEmitterFunctionName,
  type BackendNode,
  type Endpoint,
  type UIEventItem,
  type WebRtcEmitterItem,
} from "@workspace/canvas";
import { parseSchemaJson } from "@/lib/compiler/utils";
import { toast } from "sonner";
import type {
  AvailablePath,
  FrontendActionStepDraft,
  FrontendFieldSource,
  FrontendTransformBinding,
} from "./types";
import {
  ensureActionWebRtcConnection,
  ensureWebPageWebRtcEnabled,
} from "./actionStepCanvasSync";
import { type ComboboxOption } from "./ActionFlowCombobox";
import { FrontendFieldSourceInput } from "./FrontendFieldSourceInput";
import {
  autoMatchFieldSource,
  extractPageMappingContext,
} from "./fieldSourceUtils";

interface RtcEmitterFieldDraft {
  name: string;
  type: string;
  required: boolean;
}

function extractRtcClientEmitterFields(
  em?: WebRtcEmitterItem,
): RtcEmitterFieldDraft[] {
  if (!em?.payloadSchema) return [];
  if (
    Array.isArray(em.payloadSchema.fields) &&
    em.payloadSchema.fields.length > 0
  ) {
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

export interface WebRtcEmitStepProps {
  draft: FrontendActionStepDraft;
  allSteps: FrontendActionStepDraft[];
  stepIndex: number;
  allNodes: BackendNode[];
  endpoints?: (Endpoint & { nodeId: string })[];
  webPageNodeId?: string;
  actionId?: string;
  actionItem?: UIEventItem;
  incomingPaths?: AvailablePath[];
  isItemScoped?: boolean;
  itemKeyField?: string;
  itemSourceStateName?: string;
  itemPropSuggestions?: ComboboxOption[];
  onChange: (updated: FrontendActionStepDraft) => void;
}

export const WebRtcEmitStep: React.FC<WebRtcEmitStepProps> = ({
  draft,
  allSteps,
  stepIndex,
  allNodes,
  webPageNodeId,
  actionId,
  incomingPaths = [],
  isItemScoped = false,
  itemKeyField,
  itemSourceStateName,
  itemPropSuggestions = [],
  onChange,
}) => {
  const setActiveConfigItem = useBackendCanvasStore(
    (s) => s.setActiveConfigItem,
  );
  const priorSteps = useMemo(
    () => allSteps.slice(0, stepIndex),
    [allSteps, stepIndex],
  );

  const mappingCtx = useMemo(
    () => extractPageMappingContext(allNodes, webPageNodeId, [], { actionId }),
    [allNodes, webPageNodeId, actionId],
  );

  const rtcNodes = useMemo(
    () => allNodes.filter((n) => n.type === "webrtc"),
    [allNodes],
  );

  const selectedRtcNode = useMemo(
    () =>
      draft.webrtcNodeId
        ? rtcNodes.find((n) => n.id === draft.webrtcNodeId)
        : rtcNodes[0],
    [rtcNodes, draft.webrtcNodeId],
  );

  const clientEmitters: WebRtcEmitterItem[] = useMemo(
    () => selectedRtcNode?.data?.rtcClientEmitters || [],
    [selectedRtcNode],
  );

  const selectedEmitter = useMemo(
    () =>
      draft.webrtcEmitterId
        ? clientEmitters.find((e) => e.id === draft.webrtcEmitterId)
        : undefined,
    [clientEmitters, draft.webrtcEmitterId],
  );

  const inputSchema = useMemo(
    () => extractRtcClientEmitterFields(selectedEmitter),
    [selectedEmitter],
  );

  const applySelection = (rtcNodeId: string, em?: WebRtcEmitterItem) => {
    let effectiveEdgeId = draft.edgeId;
    if (webPageNodeId) {
      ensureWebPageWebRtcEnabled(webPageNodeId);
    }
    if (webPageNodeId && actionId) {
      effectiveEdgeId = ensureActionWebRtcConnection({
        webPageNodeId,
        actionId,
        webrtcNodeId: rtcNodeId,
        emitterId: em?.id,
        stepOrder: draft.order,
        previousEdgeId: draft.edgeId,
      });
    }

    if (!em) {
      onChange({
        ...draft,
        webrtcNodeId: rtcNodeId,
        webrtcEmitterId: undefined,
        webrtcEmitterName: undefined,
        edgeId: effectiveEdgeId,
        functionRef: undefined,
      });
      return;
    }

    const fnName = getWebRtcEmitterFunctionName(em.name, "client");
    const fields = extractRtcClientEmitterFields(em);
    const currentBindings = draft.webrtcBindings || [];
    const nextBindings: FrontendTransformBinding[] = fields.map((f) => {
      const existing = currentBindings.find(
        (b) => b.argName.trim().toLowerCase() === f.name.toLowerCase(),
      );
      if (existing) return existing;
      return {
        argName: f.name,
        source: autoMatchFieldSource(f.name, mappingCtx, {
          priorSteps,
          incomingPaths,
          itemPropSuggestions,
          fallbackKind: "literal",
        }),
      };
    });

    onChange({
      ...draft,
      name: em.name ? `RTC Emit ${em.name}` : draft.name || "WebRTC Emit",
      outputVariable: draft.outputVariable || `${fnName}Result`,
      webrtcNodeId: rtcNodeId,
      webrtcEmitterId: em.id,
      webrtcEmitterName: em.name,
      edgeId: effectiveEdgeId,
      functionRef: {
        name: fnName,
        importPath: "@/lib/rtc-emitters",
        isGlobal: false,
        inputSchema: fields.map((f) => ({
          name: f.name,
          type: f.type,
          required: f.required,
        })),
      },
      webrtcBindings: nextBindings,
    });
  };

  const handleSelectRtcNode = (nodeId: string) => {
    const node = rtcNodes.find((n) => n.id === nodeId);
    if (!node) return;
    const firstClientEmitter = node.data?.rtcClientEmitters?.[0];
    applySelection(node.id, firstClientEmitter);
  };

  const handleSelectEmitter = (emitterId: string) => {
    if (!selectedRtcNode) return;
    const em = clientEmitters.find((e) => e.id === emitterId);
    if (!em) return;
    applySelection(selectedRtcNode.id, em);
  };

  const handleCreateWebRtcNode = () => {
    const store = useBackendCanvasStore.getState();
    const wpNode = store.nodes.find((n) => n.id === webPageNodeId);
    const basePos = wpNode?.position || { x: 300, y: 300 };
    const newId = `rtc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    store.addNode({
      id: newId,
      type: "webrtc",
      position: { x: basePos.x + 380, y: basePos.y },
      data: {
        label: "WebRTC",
        topology: "mesh",
        signalingTransport: "websocket",
        attachMode: "attach",
        rtcServerConfig: {
          enabled: true,
          signalingTransport: "websocket",
          path: "/webrtc-signal",
          trickleIce: true,
          iceServers: [{ urls: DEFAULT_WEBRTC_STUN_SERVER }],
        },
        rtcClientConfig: {
          enabled: true,
          autoConnect: true,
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

    applySelection(newId, undefined);
    store.setActiveConfigItem({
      type: "webrtc",
      id: newId,
      nodeId: newId,
      sectionId: "contracts",
    });
    toast.success("Created WebRtcNode — define a Peer Client Emitter to invoke it");
  };

  const handleBindingChange = (argName: string, source: FrontendFieldSource) => {
    const list = [...(draft.webrtcBindings || [])];
    const idx = list.findIndex((b) => b.argName === argName);
    if (idx >= 0) {
      list[idx] = { argName, source };
    } else {
      list.push({ argName, source });
    }
    onChange({
      ...draft,
      webrtcBindings: list,
    });
  };

  const handleAutoMapArguments = () => {
    const currentBindings = draft.webrtcBindings || [];
    const args: RtcEmitterFieldDraft[] =
      inputSchema.length > 0
        ? inputSchema
        : currentBindings.map((b) => ({
            name: b.argName,
            type: "any",
            required: false,
          }));

    const nextBindings: FrontendTransformBinding[] = args.map((arg) => {
      const existing = currentBindings.find(
        (b) => b.argName.toLowerCase() === arg.name.toLowerCase(),
      );
      if (existing && existing.source.kind !== "literal") {
        return existing;
      }
      return {
        argName: arg.name,
        source: autoMatchFieldSource(arg.name, mappingCtx, {
          priorSteps,
          incomingPaths,
          itemPropSuggestions,
          fallbackKind: "literal",
        }),
      };
    });

    onChange({
      ...draft,
      webrtcBindings: nextBindings,
    });
  };

  const fnName = selectedEmitter
    ? getWebRtcEmitterFunctionName(selectedEmitter.name, "client")
    : draft.functionRef?.name;

  return (
    <div className="space-y-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-teal-600 dark:text-teal-400">
          <Video className="w-3.5 h-3.5" />
          <span>WebRTC Peer Emitter</span>
        </div>
        <div className="flex items-center gap-1">
          {selectedRtcNode && (
            <button
              type="button"
              onClick={() =>
                setActiveConfigItem({
                  type: "webrtc",
                  id: selectedRtcNode.id,
                  nodeId: selectedRtcNode.id,
                  sectionId: "contracts",
                })
              }
              className="text-[10px] text-muted-foreground hover:text-foreground inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded hover:bg-muted"
            >
              <ExternalLink className="w-2.5 h-2.5" />
              Open Node
            </button>
          )}
          <button
            type="button"
            onClick={handleCreateWebRtcNode}
            className="text-[10px] text-teal-600 dark:text-teal-400 hover:bg-teal-500/10 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-teal-500/30"
          >
            <Plus className="w-2.5 h-2.5" />
            New Node
          </button>
        </div>
      </div>

      {rtcNodes.length === 0 ? (
        <div className="p-2.5 rounded-md border border-dashed border-border text-[11px] text-muted-foreground">
          No <code className="font-mono">WebRtcNode</code> on canvas yet. Click{" "}
          <strong>New Node</strong> to create one.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">
              WebRTC Node
            </Label>
            <Select
              value={selectedRtcNode?.id || ""}
              onValueChange={handleSelectRtcNode}
            >
              <SelectTrigger className="h-7 text-xs">
                <SelectValue placeholder="Select WebRTC node..." />
              </SelectTrigger>
              <SelectContent>
                {rtcNodes.map((n) => (
                  <SelectItem key={n.id} value={n.id} className="text-xs">
                    {n.data?.label || "WebRTC"} (
                    {n.data?.rtcServerConfig?.path || "/webrtc-signal"})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">
              Peer Client Emitter
            </Label>
            <Select
              value={selectedEmitter?.id || ""}
              onValueChange={handleSelectEmitter}
              disabled={!selectedRtcNode}
            >
              <SelectTrigger className="h-7 text-xs font-mono">
                <SelectValue placeholder="Select client emitter..." />
              </SelectTrigger>
              <SelectContent>
                {clientEmitters.map((em) => (
                  <SelectItem
                    key={em.id}
                    value={em.id}
                    className="text-xs font-mono"
                  >
                    {em.name || "stream"} ({em.channelKind || "data_channel"})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      )}

      {fnName && (
        <div className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-teal-500/10 border border-teal-500/20 text-[10.5px] font-mono text-teal-600 dark:text-teal-400">
          <span className="inline-flex items-center gap-1 truncate">
            <Braces className="w-3 h-3 shrink-0" />
            {fnName}(...)
          </span>
          <Badge variant="outline" className="text-[9px] font-mono">
            {selectedEmitter?.dataChannelLabel ||
              selectedRtcNode?.data?.rtcClientConfig?.dataChannelLabel ||
              DEFAULT_WEBRTC_DATA_CHANNEL_LABEL}
          </Badge>
        </div>
      )}

      {inputSchema.length > 0 && (
        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between">
            <Label className="text-[10px] text-muted-foreground uppercase tracking-wider">
              Channel Payload Bindings
            </Label>
            <button
              type="button"
              onClick={handleAutoMapArguments}
              className="text-[10px] text-teal-600 dark:text-teal-400 hover:underline inline-flex items-center gap-0.5"
            >
              <Sparkles className="w-2.5 h-2.5" />
              Auto-map
            </button>
          </div>
          <div className="space-y-1.5">
            {inputSchema.map((field) => {
              const current = (draft.webrtcBindings || []).find(
                (b) => b.argName === field.name,
              );
              return (
                <div
                  key={field.name}
                  className="grid grid-cols-[110px_1fr] items-center gap-2"
                >
                  <span className="font-mono text-[11px] truncate">
                    {field.name}
                    {field.required ? "*" : ""}
                  </span>
                  <FrontendFieldSourceInput
                    source={current?.source || { kind: "literal", value: "" }}
                    onChange={(src) => handleBindingChange(field.name, src)}
                    allNodes={allNodes}
                    allSteps={priorSteps}
                    webPageNodeId={webPageNodeId}
                    actionId={actionId}
                    incomingPaths={incomingPaths}
                    isItemScoped={isItemScoped}
                    itemKeyField={itemKeyField}
                    itemSourceStateName={itemSourceStateName}
                    itemPropSuggestions={itemPropSuggestions}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="space-y-1">
        <Label className="text-[10px] text-muted-foreground">
          Output Variable
        </Label>
        <Input
          value={draft.outputVariable || ""}
          onChange={(e) =>
            onChange({ ...draft, outputVariable: e.target.value })
          }
          placeholder="rtcEmitResult"
          className="h-7 text-xs font-mono"
        />
      </div>
    </div>
  );
};
