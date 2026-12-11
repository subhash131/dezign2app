"use client";

import React, { useMemo } from "react";
import { Globe, LayoutTemplate, Plus, Sparkles, Trash2, Workflow } from "lucide-react";
import { BackendEdge, BackendNode, ClientDeliveryTargetMapping } from "@workspace/canvas/types";
import { Button } from "@workspace/ui/components/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { LocalInput } from "../../../backend-nodes/graph-nodes/common/LocalInput";
import { PipelineStepDraft } from "../types";
import { ensureLayoutNodeForTarget, resolvePageRefTargets } from "../reference-connections/pageRefLayoutUtils";

export interface PushToClientEventRoomMappingsProps {
  step: PipelineStepDraft;
  nodes: BackendNode[];
  edges: BackendEdge[];
  onUpdate: (patch: Partial<PipelineStepDraft>) => void;
}

/**
 * Per-event and per-room target WebPage/Layout & transformer mapping editor.
 * Allows each (event, room) pair to route to its own client page/layout and
 * sync as a dedicated RealtimeConnection (onEvent handler) on the target WebPageNode.
 */
export const PushToClientEventRoomMappings: React.FC<PushToClientEventRoomMappingsProps> = ({
  step,
  nodes,
  edges,
  onUpdate,
}) => {
  const mappings = step.clientDeliveryTargetMappings ?? [];

  const { pages: targetPages, layouts: targetLayouts } = useMemo(
    () => resolvePageRefTargets(nodes, edges),
    [nodes, edges],
  );

  const transformerNodes = useMemo(
    () => nodes.filter((n) => n.type === "transformer" && Boolean(n.id)),
    [nodes],
  );

  const definedEvents = useMemo(() => {
    const wsEvents = step.clientDeliverySocketIo?.eventNames;
    if (wsEvents && wsEvents.length > 0) {
      return wsEvents.filter((e) => e.trim().length > 0);
    }
    const single = step.clientDeliverySocketIo?.eventName || step.clientDeliveryEventName;
    return single && single.trim().length > 0 ? [single.trim()] : [];
  }, [step.clientDeliverySocketIo, step.clientDeliveryEventName]);

  const definedRooms = useMemo(() => {
    const wsRooms = step.clientDeliverySocketIo?.rooms;
    if (wsRooms && wsRooms.length > 0) {
      return wsRooms.filter((r) => r.trim().length > 0);
    }
    const single = step.clientDeliveryRoom;
    return single && single.trim().length > 0 ? [single.trim()] : [];
  }, [step.clientDeliverySocketIo, step.clientDeliveryRoom]);

  const updateMappings = (next: ClientDeliveryTargetMapping[]) => {
    onUpdate({
      clientDeliveryTargetMappings: next.length > 0 ? next : undefined,
    });
  };

  const handleAddMapping = () => {
    const next: ClientDeliveryTargetMapping = {
      id: `map-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      eventName: definedEvents[0] || "",
      room: definedRooms[0] || "",
      targetPageId: step.clientDeliveryTargetPageId || undefined,
    };
    updateMappings([...mappings, next]);
  };

  const handleSyncFromEventsAndRooms = () => {
    const events = definedEvents.length > 0 ? definedEvents : [""];
    const rooms = definedRooms.length > 0 ? definedRooms : [""];
    const existingByKey = new Map<string, ClientDeliveryTargetMapping>();
    for (const m of mappings) {
      existingByKey.set(`${m.eventName || ""}::${m.room || ""}`, m);
    }

    const next: ClientDeliveryTargetMapping[] = [];
    for (const ev of events) {
      for (const rm of rooms) {
        const key = `${ev}::${rm}`;
        const existing = existingByKey.get(key);
        next.push(
          existing ?? {
            id: `map-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            eventName: ev || undefined,
            room: rm || undefined,
            targetPageId: step.clientDeliveryTargetPageId || undefined,
          },
        );
      }
    }
    updateMappings(next);
  };

  const handleUpdateRow = (id: string, patch: Partial<ClientDeliveryTargetMapping>) => {
    updateMappings(mappings.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  };

  const handleRemoveRow = (id: string) => {
    updateMappings(mappings.filter((m) => m.id !== id));
  };

  const hasMultipleEventsOrRooms = definedEvents.length > 1 || definedRooms.length > 1;

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border/50 bg-background/40 p-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-col">
          <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
            Event &amp; Room Client Mappings
          </span>
          <span className="text-[9.5px] text-muted-foreground">
            Route each event/room to a client page &amp; optional transformer handler.
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {hasMultipleEventsOrRooms && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleSyncFromEventsAndRooms}
              className="h-6 text-[10px] px-2 gap-1 nodrag"
              title="Generate mapping rows from all configured events & rooms"
            >
              <Sparkles className="w-3 h-3 text-indigo-400" />
              Populate
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleAddMapping}
            className="h-6 text-[10px] px-2 gap-1 nodrag"
          >
            <Plus className="w-3 h-3" />
            Add
          </Button>
        </div>
      </div>

      {mappings.length === 0 ? (
        <div className="text-[10px] text-muted-foreground/80 italic px-1 py-0.5">
          Using step default target page for all events and rooms.
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {mappings.map((m) => (
            <div
              key={m.id}
              className="flex flex-col gap-1.5 rounded-md border border-border/50 bg-background/70 p-1.5"
            >
              <div className="grid grid-cols-[1fr_1fr_auto] gap-1.5 items-center">
                <LocalInput
                  className="h-6 text-[11px] bg-background font-mono"
                  placeholder="Event (e.g. order.updated)"
                  value={m.eventName || ""}
                  onBlur={(e) =>
                    handleUpdateRow(m.id, { eventName: e.target.value.trim() || undefined })
                  }
                />
                <LocalInput
                  className="h-6 text-[11px] bg-background font-mono"
                  placeholder="Room (optional)"
                  value={m.room || ""}
                  onBlur={(e) =>
                    handleUpdateRow(m.id, { room: e.target.value.trim() || undefined })
                  }
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => handleRemoveRow(m.id)}
                  className="h-6 w-6 text-muted-foreground hover:text-destructive"
                  title="Remove mapping"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                <Select
                  value={m.targetPageId || "__default__"}
                  onValueChange={(val) => {
                    if (val === "__default__") {
                      handleUpdateRow(m.id, { targetPageId: undefined });
                      return;
                    }
                    const resolvedId = ensureLayoutNodeForTarget(val, nodes, edges);
                    handleUpdateRow(m.id, { targetPageId: resolvedId });
                  }}
                >
                  <SelectTrigger className="h-6 text-[11px] bg-background nodrag">
                    <SelectValue placeholder="Step Default Target" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__default__" className="text-xs">
                      Step Default Target
                    </SelectItem>
                    {targetPages.length > 0 && (
                      <SelectGroup>
                        <SelectLabel className="text-[9px] uppercase tracking-wider font-bold text-muted-foreground flex items-center gap-1 px-2 py-1">
                          <Globe size={10} className="text-indigo-400" />
                          <span>Pages</span>
                        </SelectLabel>
                        {targetPages.map((p) => (
                          <SelectItem key={p.id} value={p.id} className="text-xs">
                            {p.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    )}
                    {targetLayouts.length > 0 && (
                      <>
                        {targetPages.length > 0 && <SelectSeparator className="my-1" />}
                        <SelectGroup>
                          <SelectLabel className="text-[9px] uppercase tracking-wider font-bold text-purple-400 flex items-center gap-1 px-2 py-1">
                            <LayoutTemplate size={10} />
                            <span>Layouts</span>
                          </SelectLabel>
                          {targetLayouts.map((l) => (
                            <SelectItem key={l.id} value={l.id} className="text-xs">
                              {l.label}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </>
                    )}
                  </SelectContent>
                </Select>

                {transformerNodes.length > 0 && (
                  <Select
                    value={m.transformerId || "__none__"}
                    onValueChange={(val) =>
                      handleUpdateRow(m.id, {
                        transformerId: val === "__none__" ? undefined : val,
                      })
                    }
                  >
                    <SelectTrigger className="h-6 text-[11px] bg-background nodrag">
                      <div className="flex items-center gap-1 truncate">
                        <Workflow className="w-3 h-3 text-amber-400 shrink-0" />
                        <SelectValue placeholder="No transformer" />
                      </div>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__" className="text-xs">
                        No transformer
                      </SelectItem>
                      {transformerNodes.map((t) => (
                        <SelectItem key={t.id} value={t.id} className="text-xs">
                          {t.data?.label || t.id}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
