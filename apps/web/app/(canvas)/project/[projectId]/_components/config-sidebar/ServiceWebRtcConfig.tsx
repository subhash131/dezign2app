"use client";

import React, { useMemo } from "react";
import { Trash2, Video } from "lucide-react";
import { ServiceWebRtcListener } from "@workspace/canvas/types";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Textarea } from "@workspace/ui/components/textarea";
import { SchemaEditor } from "../backend-nodes/architecture-nodes/Editors";
import {
  deleteServiceWebRtcListener,
  resolveServiceWebRtcListeners,
} from "../backend-nodes/architecture-nodes/nodes/compute/serviceWebRtcUtils";
import { PipelineStepEditor } from "./PipelineStepEditor";
import { PipelineStepDraft } from "./pipeline-step-editor/types";

export interface ServiceWebRtcConfigProps {
  id: string;
  nodeId: string;
}

export const ServiceWebRtcConfig: React.FC<ServiceWebRtcConfigProps> = ({
  id,
  nodeId,
}) => {
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const edges = useBackendCanvasStore((s) => s.edges);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const setActiveConfigItem = useBackendCanvasStore((s) => s.setActiveConfigItem);

  const serviceNode = nodes.find((n) => n.id === nodeId);
  const storedListeners: ServiceWebRtcListener[] =
    serviceNode?.data?.webRtcListeners || [];

  const allListeners = useMemo(
    () =>
      resolveServiceWebRtcListeners({
        nodeId,
        storedListeners,
        nodes,
        edges,
      }),
    [nodeId, storedListeners, nodes, edges],
  );

  const listener = allListeners.find((l) => l.id === id);

  if (!serviceNode || !listener) {
    return (
      <div className="p-4 text-xs text-muted-foreground">
        Service WebRTC listener not found.
      </div>
    );
  }

  const updateListener = (patch: Partial<ServiceWebRtcListener>) => {
    const existsInStored = storedListeners.some((l) => l.id === listener.id);
    const nextStored = existsInStored
      ? storedListeners.map((l) =>
          l.id === listener.id ? { ...l, ...patch } : l,
        )
      : [...storedListeners, { ...listener, ...patch }];

    updateNode(nodeId, {
      data: {
        ...serviceNode.data,
        webRtcListeners: nextStored,
      },
    });
  };

  const handleDelete = () => {
    deleteServiceWebRtcListener({
      nodeId,
      listener,
      fallbackListeners: storedListeners,
    });
    setActiveConfigItem(null);
  };

  return (
    <div className="space-y-5 pb-10">
      <div className="flex items-start justify-between gap-2 pb-3 border-b border-border/60">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-2 rounded-lg bg-teal-500/10 border border-teal-500/20 text-teal-500">
            <Video className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold font-mono truncate">
              {listener.name || "webrtc_listener"}
            </h3>
            <div className="flex items-center gap-1.5 mt-0.5">
              <Badge variant="outline" className="text-[10px] font-mono">
                {listener.listenerMode || "message"}
              </Badge>
              <span className="text-[11px] text-muted-foreground">
                on {serviceNode.data?.label || "Service"}
              </span>
            </div>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={handleDelete}
          className="h-7 w-7 text-muted-foreground hover:text-destructive shrink-0"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </Button>
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">Event / Channel Name</Label>
        <Input
          value={listener.name || ""}
          onChange={(e) => updateListener({ name: e.target.value })}
          placeholder="e.g. room.join or data.message"
          className="text-xs font-mono"
        />
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">Description</Label>
        <Textarea
          value={listener.description || ""}
          onChange={(e) =>
            updateListener({ description: e.target.value || undefined })
          }
          placeholder="Optional listener description..."
          rows={2}
          className="text-xs"
        />
      </div>

      <SchemaEditor
        title="Payload Schema"
        schema={listener.payloadSchema}
        onChange={(payloadSchema) => updateListener({ payloadSchema })}
      />

      <div className="space-y-2 pt-2 border-t border-border/60">
        <Label className="text-xs font-semibold">Pipeline Steps</Label>
        <PipelineStepEditor
          steps={(listener.pipelineSteps || []) as PipelineStepDraft[]}
          allNodes={nodes}
          allEdges={edges}
          serviceNodeId={nodeId}
          canvasTargetNodeId={nodeId}
          onChange={(pipelineSteps) =>
            updateListener({
              pipelineSteps: pipelineSteps as ServiceWebRtcListener["pipelineSteps"],
            })
          }
        />
      </div>
    </div>
  );
};
