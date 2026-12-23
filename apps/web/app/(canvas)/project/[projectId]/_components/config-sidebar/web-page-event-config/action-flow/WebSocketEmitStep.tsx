"use client";

import React, { useMemo } from "react";
import { Radio, Plus, ExternalLink, Sparkles, Trash2, Braces } from "lucide-react";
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
  getWebSocketEmitterFunctionName,
  type BackendNode,
  type Endpoint,
  type UIEventItem,
  type WebSocketEmitterItem,
} from "@workspace/canvas";
import { parseSchemaJson } from "@/lib/compiler/utils";
import { toast } from "sonner";
import type {
  FrontendActionStepDraft,
  FrontendFieldSource,
  FrontendTransformBinding,
  AvailablePath,
} from "./types";
import {
  ensureActionWebSocketConnection,
  ensureWebPageWebSocketEnabled,
} from "./actionStepCanvasSync";
import { type ComboboxOption } from "./ActionFlowCombobox";
import { FrontendFieldSourceInput } from "./FrontendFieldSourceInput";
import {
  autoMatchFieldSource,
  extractPageMappingContext,
} from "./fieldSourceUtils";
import { EmitterLinkedListenersSection } from "../../EmitterLinkedListenersSection";

interface EmitterFieldDraft {
  name: string;
  type: string;
  required: boolean;
}

function extractClientEmitterFields(em?: WebSocketEmitterItem): EmitterFieldDraft[] {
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

export interface WebSocketEmitStepProps {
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

export const WebSocketEmitStep: React.FC<WebSocketEmitStepProps> = ({
  draft,
  allSteps,
  stepIndex,
  allNodes,
  endpoints = [],
  webPageNodeId,
  actionId,
  incomingPaths = [],
  isItemScoped = false,
  itemKeyField,
  itemSourceStateName,
  itemPropSuggestions = [],
  onChange,
}) => {
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const setActiveConfigItem = useBackendCanvasStore((s) => s.setActiveConfigItem);
  const priorSteps = useMemo(() => allSteps.slice(0, stepIndex), [allSteps, stepIndex]);

  const mappingCtx = useMemo(
    () => extractPageMappingContext(allNodes, webPageNodeId, [], { actionId }),
    [allNodes, webPageNodeId, actionId],
  );

  const wsNodes = useMemo(
    () => allNodes.filter((n) => n.type === "websocket"),
    [allNodes],
  );

  const selectedWsNode = useMemo(
    () =>
      draft.websocketNodeId
        ? wsNodes.find((n) => n.id === draft.websocketNodeId)
        : wsNodes[0],
    [wsNodes, draft.websocketNodeId],
  );

  const clientEmitters: WebSocketEmitterItem[] = useMemo(
    () => selectedWsNode?.data?.clientEmitters || [],
    [selectedWsNode],
  );

  const selectedEmitter = useMemo(
    () =>
      draft.websocketEmitterId
        ? clientEmitters.find((e) => e.id === draft.websocketEmitterId)
        : undefined,
    [clientEmitters, draft.websocketEmitterId],
  );

  const inputSchema = useMemo(
    () => extractClientEmitterFields(selectedEmitter),
    [selectedEmitter],
  );

  const applySelection = (wsNodeId: string, em?: WebSocketEmitterItem) => {
    let effectiveEdgeId = draft.edgeId;
    if (webPageNodeId) {
      ensureWebPageWebSocketEnabled(webPageNodeId);
    }
    if (webPageNodeId && actionId) {
      effectiveEdgeId = ensureActionWebSocketConnection({
        webPageNodeId,
        actionId,
        websocketNodeId: wsNodeId,
        emitterId: em?.id,
        stepOrder: draft.order,
        previousEdgeId: draft.edgeId,
      });
    }

    if (!em) {
      onChange({
        ...draft,
        websocketNodeId: wsNodeId,
        websocketEmitterId: undefined,
        websocketEmitterName: undefined,
        edgeId: effectiveEdgeId,
        functionRef: undefined,
      });
      return;
    }

    const fnName = getWebSocketEmitterFunctionName(em.name, "client");
    const fields = extractClientEmitterFields(em);
    const currentBindings = draft.websocketBindings || [];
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
      name: em.name ? `Emit ${em.name}` : draft.name || "WebSocket Emit",
      outputVariable: draft.outputVariable || `${fnName}Result`,
      websocketNodeId: wsNodeId,
      websocketEmitterId: em.id,
      websocketEmitterName: em.name,
      edgeId: effectiveEdgeId,
      functionRef: {
        name: fnName,
        importPath: "@/lib/ws-emitters",
        isGlobal: false,
        inputSchema: fields.map((f) => ({
          name: f.name,
          type: f.type,
          required: f.required,
        })),
        returnSchema: em.ackSchema?.fields?.map((f) => ({
          name: f.name,
          type: f.type || "string",
          required: f.required !== false,
        })),
      },
      websocketBindings: nextBindings,
    });
  };

  const handleSelectWsNode = (nodeId: string) => {
    const node = wsNodes.find((n) => n.id === nodeId);
    if (!node) return;
    const firstClientEmitter = node.data?.clientEmitters?.[0];
    applySelection(node.id, firstClientEmitter);
  };

  const handleSelectEmitter = (emitterId: string) => {
    if (!selectedWsNode) return;
    const em = clientEmitters.find((e) => e.id === emitterId);
    if (!em) return;
    applySelection(selectedWsNode.id, em);
  };

  const handleCreateWebSocketNode = () => {
    const store = useBackendCanvasStore.getState();
    const wpNode = store.nodes.find((n) => n.id === webPageNodeId);
    const basePos = wpNode?.position || { x: 300, y: 300 };
    const newId = `ws-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    store.addNode({
      id: newId,
      type: "websocket",
      position: { x: basePos.x + 380, y: basePos.y },
      data: {
        label: "WebSocket",
        engine: "socket.io",
        attachMode: "attach",
        serverConfig: { enabled: false },
        clientConfig: { enabled: true, autoConnect: true },
        emitters: [],
        clientEmitters: [],
        listeners: [],
      },
    });

    applySelection(newId, undefined);
    store.setActiveConfigItem({
      type: "websocket",
      id: newId,
      nodeId: newId,
      sectionId: "client",
    });
    toast.success("Created WebSocketNode — define a Client Emitter to invoke it");
  };

  const handleBindingChange = (argName: string, source: FrontendFieldSource) => {
    const list = [...(draft.websocketBindings || [])];
    const idx = list.findIndex((b) => b.argName === argName);
    if (idx >= 0) {
      list[idx] = { argName, source };
    } else {
      list.push({ argName, source });
    }
    onChange({
      ...draft,
      websocketBindings: list,
    });
  };

  const handleAutoMapArguments = () => {
    const currentBindings = draft.websocketBindings || [];
    const args: EmitterFieldDraft[] =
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
      websocketBindings: nextBindings,
    });
    toast.success("Auto-mapped emitter inputs from available state and prior steps");
  };

  const handleAddCustomArg = () => {
    const current = draft.websocketBindings || [];
    const newArgName = `arg${current.length + 1}`;
    onChange({
      ...draft,
      websocketBindings: [
        ...current,
        { argName: newArgName, source: { kind: "literal", value: "" } },
      ],
    });
  };

  const handleRemoveArg = (argName: string) => {
    onChange({
      ...draft,
      websocketBindings: (draft.websocketBindings || []).filter(
        (b) => b.argName !== argName,
      ),
    });
  };

  const fnName = selectedEmitter
    ? getWebSocketEmitterFunctionName(selectedEmitter.name, "client")
    : draft.functionRef?.name || "emitMessage";
  const outputVar = draft.outputVariable || "wsEmitResult";

  const fallbackBindings: FrontendTransformBinding[] = useMemo(
    () =>
      inputSchema.map((f) => ({
        argName: f.name,
        source: { kind: "literal", value: "" } as FrontendFieldSource,
      })),
    [inputSchema],
  );

  const activeBindings =
    draft.websocketBindings && draft.websocketBindings.length > 0
      ? draft.websocketBindings
      : fallbackBindings;

  return (
    <div className="space-y-3 pt-1 text-xs">
      {/* Header & Quick Create */}
      <div className="flex items-center justify-between p-2 rounded-lg border border-sky-500/25 bg-sky-500/5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-400">
          <Radio size={13} className="shrink-0" />
          <span>WebSocket Client Emit</span>
        </div>
        <div className="flex items-center gap-1">
          {selectedWsNode && selectedEmitter && (
            <button
              type="button"
              onClick={() =>
                useBackendCanvasStore.getState().setActiveConfigItem({
                  type: "webSocketEvent",
                  id: selectedEmitter.id,
                  nodeId: selectedWsNode.id,
                  sectionId: "clientEmitter",
                })
              }
              className="flex items-center gap-1 text-[10px] text-sky-400 hover:underline px-1.5 py-0.5 cursor-pointer"
            >
              <ExternalLink size={10} />
              <span>Configure Emitter</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleCreateWebSocketNode}
            className="flex items-center gap-1 text-[10px] text-sky-300 hover:text-sky-200 bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/30 px-2 py-0.5 rounded transition-colors cursor-pointer select-none"
          >
            <Plus size={10} />
            <span>New WS Node</span>
          </button>
        </div>
      </div>

      {/* Node + Client Emitter Selectors */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label className="text-[10px] text-muted-foreground">
            WebSocket Node
          </Label>
          <Select
            value={selectedWsNode?.id || ""}
            onValueChange={handleSelectWsNode}
          >
            <SelectTrigger className="h-7 text-xs bg-background/80 border-border">
              <SelectValue placeholder="Choose WebSocket node..." />
            </SelectTrigger>
            <SelectContent>
              {wsNodes.length === 0 ? (
                <div className="p-2 text-xs text-muted-foreground text-center">
                  No WebSocket nodes on canvas yet.
                </div>
              ) : (
                wsNodes.map((ws) => (
                  <SelectItem key={ws.id} value={ws.id} className="text-xs">
                    {ws.data?.label || "WebSocket"} (
                    {ws.data?.engine === "socket.io" ? "Socket.IO" : "WS"})
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label className="text-[10px] text-muted-foreground">
            Client Emitter Function
          </Label>
          <Select
            value={selectedEmitter?.id || ""}
            onValueChange={handleSelectEmitter}
            disabled={!selectedWsNode}
          >
            <SelectTrigger className="h-7 text-xs bg-background/80 border-border font-mono">
              <SelectValue placeholder="Choose client emitter..." />
            </SelectTrigger>
            <SelectContent>
              {clientEmitters.length === 0 ? (
                <div className="p-2 text-xs text-muted-foreground text-center">
                  No client emitters defined on this node.
                </div>
              ) : (
                clientEmitters.map((em) => (
                  <SelectItem
                    key={em.id}
                    value={em.id}
                    className="text-xs font-mono"
                  >
                    {em.name || "message"} ({em.action || "emit"})
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        </div>
      </div>

      {selectedWsNode && clientEmitters.length === 0 && (
        <div className="p-2 rounded border border-amber-500/30 bg-amber-500/10 text-[10.5px] text-amber-500 flex items-center justify-between gap-2">
          <span>
            No Client Emitters defined on{" "}
            <strong>{selectedWsNode.data?.label || "WebSocket"}</strong>.
          </span>
          <button
            type="button"
            onClick={() =>
              useBackendCanvasStore.getState().setActiveConfigItem({
                type: "websocket",
                id: selectedWsNode.id,
                nodeId: selectedWsNode.id,
                sectionId: "client",
              })
            }
            className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 font-medium cursor-pointer shrink-0"
          >
            Add Client Emitter
          </button>
        </div>
      )}

      {selectedEmitter && (
        <div className="flex flex-col gap-1 p-2 rounded bg-background/60 border border-sky-500/20">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 font-mono text-[11px] text-sky-400 truncate">
              <Braces className="w-3 h-3 shrink-0" />
              <span className="truncate">
                {fnName}(
                {inputSchema.length > 0
                  ? `{ ${inputSchema.map((f) => `${f.name}${f.required ? "" : "?"}: ${f.type}`).join(", ")} }`
                  : ""}
                )
              </span>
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
          <span className="text-[9.5px] font-mono text-muted-foreground/70">
            import &#123; {fnName} &#125; from &quot;@/lib/ws-emitters&quot;
          </span>
        </div>
      )}

      {selectedWsNode?.data && selectedEmitter && (
        <EmitterLinkedListenersSection
          emitter={selectedEmitter}
          emitterRole="client"
          action={selectedEmitter.action || selectedEmitter.socketIo?.action || "emit"}
          nodeId={selectedWsNode.id}
          data={selectedWsNode.data}
          updateNode={updateNode}
          setActiveConfigItem={setActiveConfigItem}
        />
      )}

      {/* Output Variable */}
      <div className="space-y-1">
        <Label className="text-[10px] text-muted-foreground">
          Output Variable Name
        </Label>
        <Input
          value={outputVar}
          onChange={(e) =>
            onChange({
              ...draft,
              outputVariable: e.target.value,
            })
          }
          placeholder="e.g. wsEmitResult"
          className="h-7 text-xs font-mono bg-background"
        />
        <div className="text-[10px] font-mono text-muted-foreground/70 pt-0.5 truncate">
          const {outputVar} = await {fnName}(
          {activeBindings.map((b) => b.argName).join(", ")})
        </div>
      </div>

      {/* Input Field Mappings */}
      <div className="space-y-2 pt-1 border-t border-border/50">
        <div className="flex items-center justify-between">
          <Label className="text-[10px] font-medium text-muted-foreground">
            Input Fields
          </Label>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleAutoMapArguments}
              className="flex items-center gap-1 px-1.5 py-0.5 text-[9px] font-medium rounded bg-sky-500/15 text-sky-300 hover:bg-sky-500/25 border border-sky-500/30 transition-colors cursor-pointer select-none"
              title="Automatically map fields from available state and prior steps"
            >
              <Sparkles size={9} />
              <span>Auto-map</span>
            </button>
            <button
              type="button"
              onClick={handleAddCustomArg}
              className="flex items-center gap-1 px-1.5 py-0.5 text-[9px] font-medium rounded border border-border/60 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer select-none"
              title="Add a custom input field"
            >
              <Plus size={9} />
              <span>Add Field</span>
            </button>
          </div>
        </div>

        {activeBindings.length === 0 ? (
          <div className="text-[11px] text-muted-foreground/70 p-2 text-center rounded border border-dashed border-border/60">
            No input fields configured on this emitter. Click &quot;Add Field&quot; if you want to pass payload fields.
          </div>
        ) : (
          <div className="space-y-2">
            {activeBindings.map((binding) => {
              const schemaField = inputSchema.find(
                (f) => f.name === binding.argName,
              );
              return (
                <div
                  key={binding.argName}
                  className="p-2 rounded border border-border/60 bg-muted/20 space-y-2"
                >
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1.5 font-mono text-xs">
                      <span className="font-semibold text-sky-300">
                        {binding.argName}
                      </span>
                      {schemaField && (
                        <span className="text-[9px] text-muted-foreground/70 font-sans">
                          :{schemaField.type || "any"}
                          {schemaField.required && (
                            <span className="text-destructive ml-0.5">*</span>
                          )}
                        </span>
                      )}
                    </div>
                    {!schemaField?.required && (
                      <button
                        type="button"
                        onClick={() => handleRemoveArg(binding.argName)}
                        className="text-muted-foreground/40 hover:text-destructive p-0.5 rounded transition-colors"
                        title="Remove field"
                      >
                        <Trash2 size={11} />
                      </button>
                    )}
                  </div>

                  <FrontendFieldSourceInput
                    source={binding.source}
                    onChange={(nextSource) =>
                      handleBindingChange(binding.argName, nextSource)
                    }
                    allNodes={allNodes}
                    allSteps={allSteps}
                    stepIndex={stepIndex}
                    endpoints={endpoints}
                    webPageNodeId={webPageNodeId}
                    actionId={actionId}
                    incomingPaths={incomingPaths}
                    isItemScoped={isItemScoped}
                    itemKeyField={itemKeyField}
                    itemSourceStateName={itemSourceStateName}
                    itemPropSuggestions={itemPropSuggestions}
                    defaultFieldName={binding.argName}
                    literalPlaceholder="literal value..."
                    userInputPlaceholder="form field name..."
                    mappingContext={mappingCtx}
                    compact
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
