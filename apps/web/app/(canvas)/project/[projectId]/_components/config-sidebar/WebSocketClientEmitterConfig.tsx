"use client";

import React, { useMemo } from "react";
import { WebSocketEmitterItem } from "@workspace/canvas/types";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { Badge } from "@workspace/ui/components/badge";
import { Label } from "@workspace/ui/components/label";
import { Textarea } from "@workspace/ui/components/textarea";
import { SchemaEditor } from "../backend-nodes/architecture-nodes/Editors";
import { PipelineStepDraft } from "./pipeline-step-editor/types";
import { PushToClientWebSocketSection } from "./pipeline-step-editor/websocket";
import {
  DedicatedWebSocketEventConfigProps,
  EmitterLinkedListenersSection,
  WebSocketEventConfigHeader,
  buildBridgedEmitterStep,
  buildEmitterPatchFromStepUpdate,
  buildInputSources,
  formatEmitterSignature,
  getConfiguredInputFields,
  hasAckEnabled,
} from "./webSocketEventConfigShared";

/**
 * Dedicated configuration sidebar for Client WebSocket Emitters (`socket.io-client`, `data.clientEmitters`).
 */
export const WebSocketClientEmitterConfig: React.FC<
  DedicatedWebSocketEventConfigProps
> = ({ id, nodeId }) => {
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const edges = useBackendCanvasStore((s) => s.edges);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const setActiveConfigItem = useBackendCanvasStore(
    (s) => s.setActiveConfigItem,
  );

  const wsNode = nodes.find((n) => n.id === nodeId);
  const data = wsNode?.data;
  const clientEmitters: WebSocketEmitterItem[] = data?.clientEmitters || [];
  const emitter = clientEmitters.find((e) => e.id === id);

  const configuredInputFields = useMemo(
    () => getConfiguredInputFields(emitter?.payloadSchema),
    [emitter?.payloadSchema],
  );

  const availableSources = useMemo(
    () => buildInputSources(configuredInputFields),
    [configuredInputFields],
  );

  const bridgedStep = useMemo<PipelineStepDraft | null>(() => {
    if (!emitter) return null;
    return buildBridgedEmitterStep(emitter, nodeId, "client");
  }, [emitter, nodeId]);

  if (!wsNode || !data || !emitter || !bridgedStep) {
    return (
      <div className="p-4 text-xs text-muted-foreground">
        Client WebSocket emitter not found on this node.
      </div>
    );
  }

  const currentSio = bridgedStep.clientDeliverySocketIo || {};
  const currentAction = currentSio.action || emitter.action || "emit";
  const eventsList =
    currentSio.eventNames !== undefined
      ? currentSio.eventNames
      : currentSio.eventName
        ? [currentSio.eventName]
        : [];

  const patchEmitter = (patch: Partial<WebSocketEmitterItem>) => {
    updateNode(nodeId, {
      data: {
        ...data,
        clientEmitters: clientEmitters.map((e) =>
          e.id === emitter.id ? { ...e, ...patch } : e,
        ),
      },
    });
  };

  const handleDelete = () => {
    updateNode(nodeId, {
      data: {
        ...data,
        clientEmitters: clientEmitters.filter((e) => e.id !== emitter.id),
      },
    });
    setActiveConfigItem({ type: "websocket", id: nodeId, nodeId });
  };

  const handleWebSocketStepUpdate = (patch: Partial<PipelineStepDraft>) => {
    patchEmitter(buildEmitterPatchFromStepUpdate(patch));
  };

  const emitterSignature = formatEmitterSignature(
    currentAction,
    eventsList,
    emitter.name,
    configuredInputFields,
  );
  const showAckSchema = hasAckEnabled(currentSio, currentAction);

  return (
    <div className="space-y-5 pb-10">
      <WebSocketEventConfigHeader
        iconClassName="bg-cyan-500/10 border-cyan-500/20 text-cyan-500"
        displayName={emitter.name || "Untitled Emitter"}
        initialName={emitter.name || ""}
        onRename={(trimmed) => {
          if (trimmed !== emitter.name) {
            patchEmitter({ name: trimmed });
          }
        }}
        badges={
          <Badge
            variant="outline"
            className="text-[10px] font-mono border-sky-500/40 text-sky-400"
          >
            CLIENT EMITTER
          </Badge>
        }
        subtitle={
          <>
            Reusable socket.io-client emitter contract on{" "}
            <strong className="text-foreground">
              {data.label || "WebSocket"}
            </strong>
          </>
        }
        signature={emitterSignature}
        onDelete={handleDelete}
      />

      <div className="space-y-2">
        <SchemaEditor
          title={`Input Fields (${configuredInputFields.length})`}
          schema={emitter.payloadSchema}
          onChange={(payloadSchema) => patchEmitter({ payloadSchema })}
        />
        <p className="text-[11px] text-muted-foreground px-1">
          Configure input fields for this emitter. Below, map events, rooms,
          exclusions, and payloads from{" "}
          <strong className="text-foreground">Configured Input Fields</strong> (
          <code className="font-mono">input.&lt;field&gt;</code>) or enter{" "}
          <strong className="text-foreground">Inline</strong> values.
        </p>
      </div>

      <PushToClientWebSocketSection
        step={bridgedStep}
        nodes={nodes}
        edges={edges}
        availableSources={availableSources}
        serviceNodeId={data.hostServiceNodeId}
        onUpdate={handleWebSocketStepUpdate}
      />

      <EmitterLinkedListenersSection
        emitter={emitter}
        emitterRole="client"
        action={currentAction}
        eventsList={eventsList}
        nodeId={nodeId}
        data={data}
        updateNode={updateNode}
        setActiveConfigItem={setActiveConfigItem}
      />

      <div className="space-y-1.5">
        <Label className="text-xs">Description</Label>
        <Textarea
          value={emitter.description || ""}
          onChange={(e) => patchEmitter({ description: e.target.value })}
          rows={2}
          className="text-xs"
          placeholder="Describe when this event is emitted..."
        />
      </div>

      {showAckSchema && (
        <SchemaEditor
          title="Expected Ack Response Schema"
          schema={emitter.ackSchema}
          onChange={(ackSchema) => patchEmitter({ ackSchema })}
        />
      )}
    </div>
  );
};
