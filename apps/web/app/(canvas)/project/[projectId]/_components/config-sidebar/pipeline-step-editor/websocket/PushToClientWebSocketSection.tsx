"use client";

import React, { useMemo, useState } from "react";
import { Check, Code2, Copy, Info, Plus, Radio } from "lucide-react";
import { resolveServerTargets } from "@workspace/canvas";
import { cn } from "@workspace/ui/lib/utils";
import { Button } from "@workspace/ui/components/button";
import { Label } from "@workspace/ui/components/label";
import { Switch } from "@workspace/ui/components/switch";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import {
  BackendEdge,
  BackendNode,
  ClientDeliveryTargetMapping,
  SocketIoAction,
  SocketIoEventDeliveryOptions,
  SocketIoScope,
  SocketIoStepConfig,
} from "@workspace/canvas/types";
import { resolveSocketIoEventDeliveryOptions } from "@workspace/canvas/utils";
import { AvailableSource, PipelineStepDraft, StepBinding } from "../types";
import { LocalInput } from "../../../backend-nodes/architecture-nodes/common/LocalInput";
import { stepSourceToAccessor } from "../langgraph-invoke/utils";
import { ensureLayoutNodeForTarget, resolvePageRefTargets } from "../reference-connections/pageRefLayoutUtils";
import { StepCombobox } from "../StepCombobox";
import { parseInlineEventInput } from "../pushToClientUtils";
import { buildTargetClientComboboxOptions } from "../realtime/targetComboboxOptions";
import { ProtocolBindingRow, accessorOrInlineToStepSource } from "../realtime/ProtocolBindingField";
import {
  DEFAULT_SOCKET_IO_CONFIG,
  SOCKET_IO_PRESETS,
  SocketIoContext,
  SocketIoConnectInitSection,
  SocketIoFlagsAndAckSection,
  SocketIoEventPayloadEditor,
  SocketIoExceptRoomsEditor,
  buildNamespaceComboboxOptions,
  formatSocketIoPreview,
  getActionMeta,
  getGroupedSocketIoFunctions,
} from "./index";

export interface PushToClientWebSocketSectionProps {
  step: PipelineStepDraft;
  nodes?: BackendNode[];
  edges?: BackendEdge[];
  availableSources: AvailableSource[];
  serviceNodeId?: string;
  onUpdate: (patch: Partial<PipelineStepDraft>) => void;
}

/**
 * Full Socket.IO v4 delivery, room, server, client, and acknowledgement configuration section.
 */
export const PushToClientWebSocketSection: React.FC<PushToClientWebSocketSectionProps> = ({
  step,
  nodes = [],
  edges = [],
  availableSources,
  serviceNodeId,
  onUpdate,
}) => {
  const [copiedPreview, setCopiedPreview] = useState(false);

  const config: SocketIoStepConfig = useMemo(
    () => ({
      ...DEFAULT_SOCKET_IO_CONFIG,
      ...(step.clientDeliverySocketIo || {}),
    }),
    [step.clientDeliverySocketIo],
  );

  const wsNode = useMemo(
    () =>
      step.websocketNodeId
        ? nodes.find((n) => n.id === step.websocketNodeId)
        : undefined,
    [nodes, step.websocketNodeId],
  );
  const namespaceOptions = useMemo(
    () =>
      buildNamespaceComboboxOptions(
        wsNode?.data?.serverConfig?.namespaces,
        config.namespace,
      ),
    [wsNode?.data?.serverConfig?.namespaces, config.namespace],
  );

  const socketIoContext: SocketIoContext =
    config.scope === "client" ? "client" : "server";

  const actionMeta = useMemo(
    () => getActionMeta(config.action, socketIoContext),
    [config.action, socketIoContext],
  );

  const groupedFunctions = useMemo(
    () => getGroupedSocketIoFunctions(socketIoContext),
    [socketIoContext],
  );

  const { pages: targetPages, layouts: targetLayouts } = useMemo(
    () => resolvePageRefTargets(nodes, edges),
    [nodes, edges],
  );
  const serverTargets = useMemo(
    () => resolveServerTargets(nodes, serviceNodeId),
    [nodes, serviceNodeId],
  );
  const rowTargetOptions = useMemo(
    () =>
      buildTargetClientComboboxOptions({
        pages: targetPages,
        layouts: targetLayouts,
        servers: serverTargets,
        includeDefaultOption: true,
      }),
    [targetPages, targetLayouts, serverTargets],
  );
  const hasTargetOptions =
    targetPages.length > 0 || targetLayouts.length > 0 || serverTargets.length > 0;
  const mappings = step.clientDeliveryTargetMappings ?? [];

  const eventsList: string[] = useMemo(() => {
    if (config.eventNames !== undefined) return config.eventNames;
    if (config.eventNamesSource?.trim()) return [config.eventNamesSource.trim()];
    if (config.eventName) return [config.eventName];
    return [];
  }, [config.eventNames, config.eventNamesSource, config.eventName]);

  const roomsList: string[] = useMemo(() => {
    if (config.rooms !== undefined) return config.rooms;
    if (config.roomsSource?.trim()) return [config.roomsSource.trim()];
    return [];
  }, [config.rooms, config.roomsSource]);

  const exceptRooms: string[] = useMemo(() => {
    if (config.exceptRooms !== undefined) return config.exceptRooms;
    if (config.exceptRoomsSource?.trim()) return [config.exceptRoomsSource.trim()];
    return [];
  }, [config.exceptRooms, config.exceptRoomsSource]);

  const updateSocketIo = (
    patch: Partial<SocketIoStepConfig>,
    nextMappings?: ClientDeliveryTargetMapping[],
  ) => {
    const next: SocketIoStepConfig = { ...config, ...patch };
    const nonEmptyEvents = (
      next.eventNames !== undefined
        ? next.eventNames
        : next.eventName
          ? [next.eventName]
          : []
    ).filter((e) => e.trim().length > 0);
    const nonEmptyRooms = (next.rooms || []).filter((r) => r.trim().length > 0);

    const cleaned: SocketIoStepConfig = {
      ...next,
      eventName: nonEmptyEvents[0],
      eventNames: next.eventNames,
      rooms: next.rooms,
    };

    onUpdate({
      clientDeliverySocketIo: cleaned,
      clientDeliveryEventName: nonEmptyEvents[0],
      clientDeliveryRoom: nonEmptyRooms[0],
      ...(nextMappings !== undefined
        ? { clientDeliveryTargetMappings: nextMappings.length > 0 ? nextMappings : undefined }
        : {}),
    });
  };

  const bindingToValue = (updated: StepBinding): string => {
    if (updated.source.kind === "inline") {
      return String(updated.source.value ?? "");
    }
    return stepSourceToAccessor(updated.source, availableSources) || "";
  };

  const findRowTargetValue = (kind: "event" | "room", value: string): string | undefined => {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    const match = mappings.find((m) =>
      kind === "event"
        ? (m.eventName || "").trim() === trimmed && !(m.room || "").trim()
        : (m.room || "").trim() === trimmed && !(m.eventName || "").trim(),
    );
    if (!match) return undefined;
    if (match.targetServerId) return `server:${match.targetServerId}`;
    return match.targetPageId;
  };

  const updateRowTargetPageId = (kind: "event" | "room", value: string, nextVal: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    const idx = mappings.findIndex((m) =>
      kind === "event"
        ? (m.eventName || "").trim() === trimmed && !(m.room || "").trim()
        : (m.room || "").trim() === trimmed && !(m.eventName || "").trim(),
    );

    if (nextVal === "__default__") {
      if (idx === -1) return;
      const existing = mappings[idx];
      const next = existing?.transformerId
        ? mappings.map((m, i) =>
          i === idx
            ? { ...m, targetPageId: undefined, targetServerId: undefined, targetEndpointId: undefined }
            : m,
        )
        : mappings.filter((_, i) => i !== idx);
      onUpdate({ clientDeliveryTargetMappings: next.length > 0 ? next : undefined });
      return;
    }

    const isServer = nextVal.startsWith("server:");
    const resolvedServerId = isServer ? nextVal.slice("server:".length) : undefined;
    const resolvedPageId = isServer ? undefined : ensureLayoutNodeForTarget(nextVal, nodes, edges);
    if (idx >= 0) {
      const next = mappings.map((m, i) =>
        i === idx
          ? {
            ...m,
            targetPageId: resolvedPageId,
            targetServerId: resolvedServerId,
            ...(isServer ? { pageRefNodeId: undefined } : { targetEndpointId: undefined }),
          }
          : m,
      );
      onUpdate({ clientDeliveryTargetMappings: next });
    } else {
      const created: ClientDeliveryTargetMapping = {
        id: `map-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        ...(kind === "event" ? { eventName: trimmed } : { room: trimmed }),
        ...(isServer ? { targetServerId: resolvedServerId } : { targetPageId: resolvedPageId }),
      };
      onUpdate({ clientDeliveryTargetMappings: [...mappings, created] });
    }
  };

  const renameRowMapping = (
    kind: "event" | "room",
    prevVal: string,
    nextVal: string,
  ): ClientDeliveryTargetMapping[] | undefined => {
    const prevTrim = prevVal.trim();
    const nextTrim = nextVal.trim();
    if (!prevTrim || prevTrim === nextTrim) return undefined;
    let changed = false;
    const updated = mappings.map((m) => {
      if (kind === "event" && (m.eventName || "").trim() === prevTrim && !(m.room || "").trim()) {
        changed = true;
        return { ...m, eventName: nextTrim || undefined };
      }
      if (kind === "room" && (m.room || "").trim() === prevTrim && !(m.eventName || "").trim()) {
        changed = true;
        return { ...m, room: nextTrim || undefined };
      }
      return m;
    });
    return changed ? updated : undefined;
  };

  const removeRowMapping = (kind: "event" | "room", val: string): ClientDeliveryTargetMapping[] | undefined => {
    const trimmed = val.trim();
    if (!trimmed) return undefined;
    const filtered = mappings.filter((m) =>
      kind === "event"
        ? !((m.eventName || "").trim() === trimmed && !(m.room || "").trim())
        : !((m.room || "").trim() === trimmed && !(m.eventName || "").trim()),
    );
    return filtered.length !== mappings.length ? filtered : undefined;
  };

  type PayloadMapKey = "eventPayloads" | "roomPayloads";

  const getRowPayloadKey = (value: string, idx: number): string => value.trim() || `__idx_${idx}`;

  const getRowPayloadBindings = (mapKey: PayloadMapKey, value: string, idx: number): StepBinding[] => {
    const key = getRowPayloadKey(value, idx);
    return config[mapKey]?.[key] ?? [];
  };

  const handleUpdateRowPayloadAt = (
    mapKey: PayloadMapKey,
    value: string,
    idx: number,
    nextBindings: StepBinding[],
  ) => {
    const key = getRowPayloadKey(value, idx);
    const current = { ...(config[mapKey] || {}) };
    if (nextBindings.length === 0) {
      delete current[key];
    } else {
      current[key] = nextBindings;
    }
    updateSocketIo({
      [mapKey]: Object.keys(current).length > 0 ? current : undefined,
    });
  };

  type DeliveryOptionsMapKey = "eventDeliveryOptions" | "roomDeliveryOptions";

  const getEventDeliveryOptions = (value: string, idx: number): SocketIoEventDeliveryOptions =>
    resolveSocketIoEventDeliveryOptions(config, getRowPayloadKey(value, idx));

  const singleEventKey =
    eventsList.length === 1 ? getRowPayloadKey(eventsList[0]!, 0) : undefined;

  const roomFallbackOptions: SocketIoEventDeliveryOptions = useMemo(() => {
    if (singleEventKey) {
      return resolveSocketIoEventDeliveryOptions(config, singleEventKey);
    }
    const base = resolveSocketIoEventDeliveryOptions(config);
    if (eventsList.length === 0) return base;
    const eventResolved = eventsList.map((ev, i) =>
      resolveSocketIoEventDeliveryOptions(config, getRowPayloadKey(ev, i)),
    );
    return {
      namespace:
        base.namespace ??
        eventResolved.find((o) => o.namespace !== undefined && o.namespace !== "")?.namespace,
      exceptRooms:
        base.exceptRooms ??
        eventResolved.find((o) => o.exceptRooms !== undefined)?.exceptRooms,
      exceptRoomsSource:
        base.exceptRoomsSource ??
        eventResolved.find((o) => o.exceptRoomsSource !== undefined && o.exceptRoomsSource !== "")
          ?.exceptRoomsSource,
      localOnly: base.localOnly || eventResolved.some((o) => Boolean(o.localOnly)),
      volatile: base.volatile || eventResolved.some((o) => Boolean(o.volatile)),
      compress:
        base.compress === false || eventResolved.some((o) => o.compress === false)
          ? false
          : undefined,
      timeoutMs:
        base.timeoutMs ??
        eventResolved.find((o) => o.timeoutMs !== undefined && o.timeoutMs !== "")?.timeoutMs,
      ack: base.ack?.enabled ? base.ack : eventResolved.find((o) => o.ack?.enabled)?.ack,
    };
  }, [config, eventsList, singleEventKey]);

  const getRoomDeliveryOptions = (value: string, idx: number): SocketIoEventDeliveryOptions =>
    resolveSocketIoEventDeliveryOptions(config, singleEventKey, getRowPayloadKey(value, idx));

  const getRawRowDeliveryOptions = (
    mapKey: DeliveryOptionsMapKey,
    value: string,
    idx: number,
  ): SocketIoEventDeliveryOptions | undefined => config[mapKey]?.[getRowPayloadKey(value, idx)];

  const handleUpdateRowDeliveryOptionsAt = (
    mapKey: DeliveryOptionsMapKey,
    value: string,
    idx: number,
    patch: Partial<SocketIoEventDeliveryOptions>,
  ) => {
    const key = getRowPayloadKey(value, idx);
    const current = { ...(config[mapKey] || {}) };
    const merged: SocketIoEventDeliveryOptions = { ...(current[key] || {}), ...patch };
    const cleaned: SocketIoEventDeliveryOptions = {};
    if (merged.namespace !== undefined && merged.namespace !== "") {
      cleaned.namespace = merged.namespace;
    }
    if (merged.exceptRooms !== undefined) cleaned.exceptRooms = merged.exceptRooms;
    if (merged.exceptRoomsSource !== undefined && merged.exceptRoomsSource !== "") {
      cleaned.exceptRoomsSource = merged.exceptRoomsSource;
    }
    if (merged.localOnly !== undefined) cleaned.localOnly = merged.localOnly;
    if (merged.volatile !== undefined) cleaned.volatile = merged.volatile;
    if (merged.compress !== undefined) cleaned.compress = merged.compress;
    if (merged.timeoutMs !== undefined) cleaned.timeoutMs = merged.timeoutMs;
    if (merged.ack !== undefined) cleaned.ack = merged.ack;

    if (Object.keys(cleaned).length === 0) {
      delete current[key];
    } else {
      current[key] = cleaned;
    }
    updateSocketIo({
      [mapKey]: Object.keys(current).length > 0 ? current : undefined,
    });
  };

  const renameRowMapEntry = <T,>(
    current: Record<string, T> | undefined,
    prevVal: string,
    nextVal: string,
    idx: number,
    nextItems: string[],
  ): Record<string, T> | undefined => {
    if (!current) return undefined;
    const prevKey = getRowPayloadKey(prevVal, idx);
    const nextKey = getRowPayloadKey(nextVal, idx);
    if (prevKey === nextKey || current[prevKey] === undefined) return current;
    const updated = { ...current, [nextKey]: current[prevKey] };
    const stillUsedByAnother =
      prevVal.trim().length > 0 &&
      nextItems.some((item, i) => i !== idx && item.trim() === prevVal.trim());
    if (!stillUsedByAnother) {
      delete updated[prevKey];
    }
    return Object.keys(updated).length > 0 ? updated : undefined;
  };

  const removeRowMapEntryAt = <T,>(
    current: Record<string, T> | undefined,
    removedVal: string,
    idx: number,
    nextItems: string[],
  ): Record<string, T> | undefined => {
    if (!current) return undefined;
    const removedKey = getRowPayloadKey(removedVal, idx);
    const updated: Record<string, T> = {};
    for (const [k, v] of Object.entries(current)) {
      if (k === removedKey) {
        const stillUsed =
          removedVal.trim().length > 0 && nextItems.some((item) => item.trim() === removedVal.trim());
        if (stillUsed) updated[k] = v;
        continue;
      }
      if (k.startsWith("__idx_")) {
        const oldIdx = Number(k.slice("__idx_".length));
        if (Number.isInteger(oldIdx) && oldIdx > idx) {
          updated[`__idx_${oldIdx - 1}`] = v;
          continue;
        }
      }
      updated[k] = v;
    }
    return Object.keys(updated).length > 0 ? updated : undefined;
  };

  const handleAddEvent = () => {
    updateSocketIo({
      eventNamesSource: undefined,
      eventNames: [...eventsList, ""],
    });
  };

  const handleUpdateEventAt = (idx: number, updated: StepBinding) => {
    const prevVal = eventsList[idx] ?? "";
    if (updated.source.kind === "inline") {
      const parsed = parseInlineEventInput(String(updated.source.value ?? ""));
      if (parsed.values.length > 1) {
        const nextEvents = [
          ...eventsList.slice(0, idx),
          ...parsed.values,
          ...eventsList.slice(idx + 1),
        ];
        updateSocketIo({
          eventNamesSource: undefined,
          eventNames: nextEvents,
        });
        return;
      }
      const nextVal = parsed.values[0] ?? "";
      const nextEvents = eventsList.map((ev, i) => (i === idx ? nextVal : ev));
      const nextMappings = renameRowMapping("event", prevVal, nextVal);
      const nextEventPayloads = renameRowMapEntry(
        config.eventPayloads,
        prevVal,
        nextVal,
        idx,
        nextEvents,
      );
      const nextEventDeliveryOptions = renameRowMapEntry(
        config.eventDeliveryOptions,
        prevVal,
        nextVal,
        idx,
        nextEvents,
      );
      updateSocketIo(
        {
          eventNamesSource: undefined,
          eventNames: nextEvents,
          ...(config.eventPayloads !== undefined ? { eventPayloads: nextEventPayloads } : {}),
          ...(config.eventDeliveryOptions !== undefined
            ? { eventDeliveryOptions: nextEventDeliveryOptions }
            : {}),
        },
        nextMappings,
      );
      return;
    }

    const nextVal = bindingToValue(updated);
    const nextEvents = eventsList.map((ev, i) => (i === idx ? nextVal : ev));
    const nextMappings = renameRowMapping("event", prevVal, nextVal);
    const nextEventPayloads = renameRowMapEntry(
      config.eventPayloads,
      prevVal,
      nextVal,
      idx,
      nextEvents,
    );
    const nextEventDeliveryOptions = renameRowMapEntry(
      config.eventDeliveryOptions,
      prevVal,
      nextVal,
      idx,
      nextEvents,
    );
    updateSocketIo(
      {
        eventNamesSource: undefined,
        eventNames: nextEvents,
        ...(config.eventPayloads !== undefined ? { eventPayloads: nextEventPayloads } : {}),
        ...(config.eventDeliveryOptions !== undefined
          ? { eventDeliveryOptions: nextEventDeliveryOptions }
          : {}),
      },
      nextMappings,
    );
  };

  const handleRemoveEventAt = (idx: number) => {
    const removedVal = eventsList[idx] ?? "";
    const nextEvents = eventsList.filter((_, i) => i !== idx);
    const nextMappings = removeRowMapping("event", removedVal);
    const nextEventPayloads = removeRowMapEntryAt(
      config.eventPayloads,
      removedVal,
      idx,
      nextEvents,
    );
    const nextEventDeliveryOptions = removeRowMapEntryAt(
      config.eventDeliveryOptions,
      removedVal,
      idx,
      nextEvents,
    );
    updateSocketIo(
      {
        eventNamesSource: undefined,
        eventNames: nextEvents,
        ...(config.eventPayloads !== undefined ? { eventPayloads: nextEventPayloads } : {}),
        ...(config.eventDeliveryOptions !== undefined
          ? { eventDeliveryOptions: nextEventDeliveryOptions }
          : {}),
      },
      nextMappings,
    );
  };

  const handleAddRoom = () => {
    updateSocketIo({
      roomsSource: undefined,
      rooms: [...roomsList, ""],
    });
  };

  const handleUpdateRoomAt = (idx: number, updated: StepBinding) => {
    const prevVal = roomsList[idx] ?? "";
    const nextVal = bindingToValue(updated);
    const nextRooms = roomsList.map((rm, i) => (i === idx ? nextVal : rm));
    const nextMappings = renameRowMapping("room", prevVal, nextVal);
    const nextRoomPayloads = renameRowMapEntry(
      config.roomPayloads,
      prevVal,
      nextVal,
      idx,
      nextRooms,
    );
    const nextRoomDeliveryOptions = renameRowMapEntry(
      config.roomDeliveryOptions,
      prevVal,
      nextVal,
      idx,
      nextRooms,
    );
    updateSocketIo(
      {
        roomsSource: undefined,
        rooms: nextRooms,
        ...(config.roomPayloads !== undefined ? { roomPayloads: nextRoomPayloads } : {}),
        ...(config.roomDeliveryOptions !== undefined
          ? { roomDeliveryOptions: nextRoomDeliveryOptions }
          : {}),
      },
      nextMappings,
    );
  };

  const handleRemoveRoomAt = (idx: number) => {
    const removedVal = roomsList[idx] ?? "";
    const nextRooms = roomsList.filter((_, i) => i !== idx);
    const nextMappings = removeRowMapping("room", removedVal);
    const nextRoomPayloads = removeRowMapEntryAt(
      config.roomPayloads,
      removedVal,
      idx,
      nextRooms,
    );
    const nextRoomDeliveryOptions = removeRowMapEntryAt(
      config.roomDeliveryOptions,
      removedVal,
      idx,
      nextRooms,
    );
    updateSocketIo(
      {
        roomsSource: undefined,
        rooms: nextRooms,
        ...(config.roomPayloads !== undefined ? { roomPayloads: nextRoomPayloads } : {}),
        ...(config.roomDeliveryOptions !== undefined
          ? { roomDeliveryOptions: nextRoomDeliveryOptions }
          : {}),
      },
      nextMappings,
    );
  };

  const renderRowNamespaceInput = (
    mapKey: DeliveryOptionsMapKey,
    value: string,
    idx: number,
    inheritedNamespace?: string,
  ) => {
    if ((config.scope || "io") !== "io") return null;
    const rawNs = getRawRowDeliveryOptions(mapKey, value, idx)?.namespace ?? "";
    const effectiveDefault = inheritedNamespace?.trim() || "/";
    return (
      <div className="flex items-center justify-between gap-2 pl-2 border-l-2 border-primary/25">
        <span className="text-[9.5px] font-semibold text-muted-foreground uppercase tracking-wider shrink-0">
          Namespace
        </span>
        <LocalInput
          value={rawNs}
          onChange={(e) =>
            handleUpdateRowDeliveryOptionsAt(mapKey, value, idx, {
              namespace: e.target.value || undefined,
            })
          }
          placeholder={`Inherited (${effectiveDefault})`}
          className="h-6 w-full max-w-[220px] min-w-0 text-[10.5px] font-mono bg-background"
        />
      </div>
    );
  };

  const renderRowTargetSelect = (
    kind: "event" | "room",
    value: string,
    alwaysShow = false,
  ) => {
    const trimmed = value.trim();
    if (!hasTargetOptions || (!trimmed && !alwaysShow)) return null;
    const selectedTargetId = trimmed ? findRowTargetValue(kind, value) : undefined;
    return (
      <div className="flex items-center justify-between gap-2 pl-2 border-l-2 border-sky-500/25">
        <span className="text-[9.5px] font-semibold text-muted-foreground uppercase tracking-wider shrink-0">
          Target
        </span>
        <StepCombobox
          value={selectedTargetId || "__default__"}
          options={rowTargetOptions}
          disabled={!trimmed}
          placeholder={
            trimmed
              ? "Search target client…"
              : kind === "event"
                ? "Enter event name first…"
                : "Enter room name first…"
          }
          emptyText="No matching targets"
          wrapperClassName="w-full max-w-[220px] min-w-0"
          className="h-6 text-[10.5px] font-sans bg-background"
          onValueChange={(val) => updateRowTargetPageId(kind, value, val)}
        />
      </div>
    );
  };

  const previewCode = useMemo(
    () => formatSocketIoPreview(config, step.outputVariable || "payload"),
    [config, step.outputVariable],
  );

  const handleCopyPreview = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(previewCode);
      setCopiedPreview(true);
      setTimeout(() => setCopiedPreview(false), 1500);
    }
  };

  return (
    <div className="flex flex-col gap-2.5">
      {/* Quick Presets Bar (Server only) */}
      {socketIoContext === "server" && (
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
              <Radio className="w-3 h-3 text-emerald-400" />
              Socket.IO v4 Presets
            </span>
          </div>
          <div className="flex flex-wrap gap-1 nodrag">
            {SOCKET_IO_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                title={preset.description}
                onClick={() => {
                  const applied = preset.apply(config);
                  updateSocketIo(applied);
                }}
                className="px-2 py-0.5 rounded-md text-[10px] font-medium border border-border/60 bg-background/60 text-muted-foreground hover:text-foreground hover:border-primary/40 hover:bg-primary/5 transition-colors cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Execution Scope & Socket.IO Action */}
      <div className="grid grid-cols-[125px_1fr] gap-10">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-1">
            <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
              Target
            </span>
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label="Explain Socket.IO targets"
                  title="When to use each target"
                  className="inline-flex items-center justify-center rounded-full text-muted-foreground/70 hover:text-foreground transition-colors cursor-pointer nodrag"
                >
                  <Info className="w-3 h-3" />
                </button>
              </PopoverTrigger>
              <PopoverContent side="right" align="start" className="w-72 p-3 gap-2 text-xs">
                <div className="font-semibold text-foreground text-[11px]">
                  When to use each Socket.IO target
                </div>
                {socketIoContext === "client" ? (
                  <div>
                    <span className="font-mono font-semibold text-foreground">client</span>
                    {" — "}Client-side <code>socket.io-client</code> instance running in the browser or remote service. Supports connection management (<code>connect</code>, <code>disconnect</code>, <code>close</code>) and client-to-server events (<code>emit</code>, <code>emitWithAck</code>, <code>send</code>).
                  </div>
                ) : (
                  <>
                    <div>
                      <span className="font-mono font-semibold text-foreground">io</span>
                      {" — "}Use outside connection handlers (HTTP endpoints, Kafka/event consumers, background jobs) to push to <strong>all clients</strong>, specific <strong>rooms</strong> (<code>io.to()</code>), or namespaces, and to manage sockets globally (<code>socketsJoin</code>, <code>fetchSockets</code>).
                    </div>
                    <div>
                      <span className="font-mono font-semibold text-foreground">socket</span>
                      {" — "}Use inside a connection handler to act on <strong>one connected client</strong>: reply to just that client, broadcast to everyone <em>except</em> it (<code>socket.broadcast</code>), or call <code>join()</code> / <code>leave()</code> / <code>disconnect()</code>.
                    </div>
                  </>
                )}
              </PopoverContent>
            </Popover>
          </div>
          {socketIoContext === "client" ? (
            <Select value="client" disabled>
              <SelectTrigger className="h-7 text-xs font-mono bg-background nodrag">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="client" className="text-xs font-mono">
                  client
                </SelectItem>
              </SelectContent>
            </Select>
          ) : (
            <Select
              value={config.scope || "io"}
              onValueChange={(val: SocketIoScope) => updateSocketIo({ scope: val })}
            >
              <SelectTrigger className="h-7 text-xs font-mono bg-background nodrag">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="io" className="text-xs font-mono">
                  io
                </SelectItem>
                <SelectItem value="socket" className="text-xs font-mono">
                  socket
                </SelectItem>
              </SelectContent>
            </Select>
          )}
        </div>

        <div className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
            {socketIoContext === "client" ? "Client Function" : "Server Function"}
          </span>
          <Select
            value={config.action || "emit"}
            onValueChange={(val: SocketIoAction) => {
              const nextMeta = getActionMeta(val, socketIoContext);
              updateSocketIo({
                action: val,
                ...(socketIoContext === "server" && nextMeta.defaultScope
                  ? { scope: nextMeta.defaultScope }
                  : {}),
                ...(val === "emitWithAck"
                  ? {
                    ack: {
                      enabled: true,
                      mode: "emitWithAck",
                      resultVariable: config.ack?.resultVariable || "ackResponse",
                      receiverCallbackExpr: config.ack?.receiverCallbackExpr,
                    },
                  }
                  : {}),
              });
            }}
          >
            <SelectTrigger className="h-7 text-xs font-mono bg-background nodrag">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {groupedFunctions.map((group) => (
                <SelectGroup key={group.category}>
                  <SelectLabel className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground px-2 py-1">
                    {group.label}
                  </SelectLabel>
                  {group.items.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value} className="text-xs font-mono">
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <span className="text-[9.5px] text-muted-foreground -mt-1">
        {actionMeta.description}
      </span>

      {/* Event Names (0, 1, or multiple string[] bindings) */}
      {actionMeta.needsEventName && (
        <div className="flex flex-col gap-2 p-2.5 rounded-lg bg-background/50 border border-border/40 nodrag">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                Events ({eventsList.length})
              </span>
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-label="Explain event mapping types"
                    title="Supports both string and string[]"
                    className="inline-flex items-center justify-center rounded-full text-muted-foreground/70 hover:text-foreground transition-colors cursor-pointer nodrag"
                  >
                    <Info className="w-3 h-3" />
                  </button>
                </PopoverTrigger>
                <PopoverContent side="right" align="start" className="w-72 p-3 gap-2 text-xs">
                  <div className="font-semibold text-foreground text-[11px]">
                    Event Mapping (string or string[])
                  </div>
                  <p className="text-muted-foreground leading-relaxed">
                    You can bind either a single{" "}
                    <code className="font-mono text-foreground">string</code>{" "}
                    (e.g. <code className="font-mono text-foreground">input.event_name</code>{" "}
                    or <code className="font-mono text-foreground">&quot;chat.message&quot;</code>)
                    or an array{" "}
                    <code className="font-mono text-foreground">string[]</code>{" "}
                    (e.g. <code className="font-mono text-foreground">input.events</code>{" "}
                    or <code className="font-mono text-foreground">body.events</code>).
                  </p>
                  <p className="text-muted-foreground leading-relaxed">
                    Both are normalized automatically at runtime, and template strings like{" "}
                    <code className="font-mono text-foreground">{"order.${input.status}"}</code>{" "}
                    are also supported.
                  </p>
                </PopoverContent>
              </Popover>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleAddEvent}
              className="h-6 px-2 text-[10px] gap-1 shrink-0"
              title="Add event"
            >
              <Plus className="w-3 h-3" />
              Event
            </Button>
          </div>

          {eventsList.length === 0 ? (
            <div
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-[10px] text-destructive"
            >
              Event name is required. Click <strong>+ Event</strong> to add one or more events.
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {eventsList.map((ev, idx) => {
                const isBlankEvent = ev.trim().length === 0;
                const arrayValidationError = ev.trim().startsWith("[")
                  ? parseInlineEventInput(ev).error
                  : undefined;
                const hasEventError = isBlankEvent || Boolean(arrayValidationError);
                return (
                <div
                  key={`event-row-${idx}`}
                  className={cn(
                    "flex flex-col gap-2 rounded-lg border bg-background/70 p-2",
                    hasEventError ? "border-destructive/60" : "border-border/50",
                  )}
                >
                  <ProtocolBindingRow
                    tag={eventsList.length > 1 ? `event #${idx + 1}` : "event"}
                    valueTypeLabel="string | string[]"
                    binding={{
                      argName: `event_${idx}`,
                      source: accessorOrInlineToStepSource(ev, availableSources),
                    }}
                    availableSources={availableSources}
                    serviceNodeId={serviceNodeId}
                    placeholder="e.g. chat.message or body.events"
                    hasValue={true}
                    resetTitle="Remove event"
                    variant="primary"
                    onChange={(updated) => handleUpdateEventAt(idx, updated)}
                    onReset={() => handleRemoveEventAt(idx)}
                  />
                  {isBlankEvent && (
                    <span role="alert" className="text-[10px] text-destructive font-medium px-1">
                      Event name cannot be blank.
                    </span>
                  )}
                  {arrayValidationError && (
                    <span role="alert" className="text-[10px] text-destructive font-medium px-1">
                      {arrayValidationError}
                    </span>
                  )}
                  <SocketIoEventPayloadEditor
                    bindings={getRowPayloadBindings("eventPayloads", ev, idx)}
                    availableSources={availableSources}
                    serviceNodeId={serviceNodeId}
                    onChange={(nextBindings) =>
                      handleUpdateRowPayloadAt("eventPayloads", ev, idx, nextBindings)
                    }
                  />
                  {renderRowNamespaceInput("eventDeliveryOptions", ev, idx, config.namespace)}
                  {renderRowTargetSelect("event", ev, true)}
                  {actionMeta.supportsExcept && (
                    <SocketIoExceptRoomsEditor
                      exceptRooms={getRawRowDeliveryOptions("eventDeliveryOptions", ev, idx)?.exceptRooms}
                      exceptRoomsSource={getRawRowDeliveryOptions("eventDeliveryOptions", ev, idx)?.exceptRoomsSource}
                      inheritedExceptRooms={exceptRooms}
                      availableSources={availableSources}
                      serviceNodeId={serviceNodeId}
                      onChange={(patch) =>
                        handleUpdateRowDeliveryOptionsAt("eventDeliveryOptions", ev, idx, patch)
                      }
                    />
                  )}
                  {(actionMeta.supportsFlags || actionMeta.supportsAck || (config.scope || "io") === "io") && (
                    <SocketIoFlagsAndAckSection
                      config={config}
                      eventOptions={getEventDeliveryOptions(ev, idx)}
                      onUpdateEventOptions={(patch) =>
                        handleUpdateRowDeliveryOptionsAt("eventDeliveryOptions", ev, idx, patch)
                      }
                    />
                  )}
                </div>
                );
              })}
            </div>
          )}
          <span className="text-[9px] text-muted-foreground/70">
            Add 0, 1, or multiple Socket.IO events — each configures an event name (or <code>string[]</code> source), payload mapping, delivery flags &amp; ack, and optional target client.
          </span>
        </div>
      )}

      {/* Namespace io.of("/ns") */}
      {config.scope === "io" && (
        <div className="flex flex-col gap-1 p-2 rounded-lg bg-background/50 border border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
              Namespace — <code>io.of(&quot;/ns&quot;)</code>
            </span>
            <span className="text-[9px] text-muted-foreground/60">Optional (defaults to &quot;/&quot;)</span>
          </div>
          {wsNode ? (
            <StepCombobox
              value={config.namespace || "/"}
              onValueChange={(val) =>
                updateSocketIo({
                  namespace: !val || val === "/" ? undefined : val,
                })
              }
              options={namespaceOptions}
              placeholder="/ (root)"
              showClear={Boolean(config.namespace && config.namespace !== "/")}
              emptyText="No namespaces configured on this WebSocket node"
            />
          ) : (
            <LocalInput
              value={config.namespace || ""}
              onChange={(e) => updateSocketIo({ namespace: e.target.value || undefined })}
              placeholder="/ (default root namespace) or /chat"
              className="h-7 text-xs font-mono bg-background/60"
            />
          )}
        </div>
      )}

      {/* Target Rooms (.to / .in) */}
      {actionMeta.supportsRooms && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-2 p-2.5 rounded-lg bg-background/50 border border-border/40 nodrag">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                    {actionMeta.value === "join" || actionMeta.value === "socketsJoin"
                      ? `Rooms to Join (${roomsList.length})`
                      : actionMeta.value === "leave" || actionMeta.value === "socketsLeave"
                        ? `Rooms to Leave (${roomsList.length})`
                        : `Target Rooms (${roomsList.length})`}
                  </span>
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        aria-label="Explain room mapping types"
                        title="Supports both string and string[]"
                        className="inline-flex items-center justify-center rounded-full text-muted-foreground/70 hover:text-foreground transition-colors cursor-pointer nodrag"
                      >
                        <Info className="w-3 h-3" />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent side="right" align="start" className="w-72 p-3 gap-2 text-xs">
                      <div className="font-semibold text-foreground text-[11px]">
                        Room Mapping (string or string[])
                      </div>
                      <p className="text-muted-foreground leading-relaxed">
                        You can bind either a single{" "}
                        <code className="font-mono text-foreground">string</code>{" "}
                        (e.g. <code className="font-mono text-foreground">input.room_id</code>{" "}
                        or <code className="font-mono text-foreground">&quot;lobby&quot;</code>)
                        or an array{" "}
                        <code className="font-mono text-foreground">string[]</code>{" "}
                        (e.g. <code className="font-mono text-foreground">input.roomIds</code>{" "}
                        or <code className="font-mono text-foreground">body.rooms</code>).
                      </p>
                      <p className="text-muted-foreground leading-relaxed">
                        Both are normalized automatically at runtime, and template strings like{" "}
                        <code className="font-mono text-foreground">{"room:${input.room_id}"}</code>{" "}
                        are also supported.
                      </p>
                    </PopoverContent>
                  </Popover>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAddRoom}
                  className="h-6 px-2 text-[10px] gap-1 shrink-0"
                  title="Add room"
                >
                  <Plus className="w-3 h-3" />
                  Room
                </Button>
              </div>

              {actionMeta.value !== "join" &&
                actionMeta.value !== "leave" &&
                actionMeta.value !== "socketsJoin" &&
                actionMeta.value !== "socketsLeave" && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] text-muted-foreground">Room Selector Method</span>
                    <div className="flex items-center gap-1 rounded border border-border/50 p-0.5 bg-background/60">
                      {(["to", "in"] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => updateSocketIo({ roomMethod: m })}
                          className={cn(
                            "px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer transition-colors",
                            (config.roomMethod || "to") === m
                              ? "bg-sky-500/20 text-sky-400 font-semibold"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          .{m}()
                        </button>
                      ))}
                    </div>
                  </div>
                )}

              {roomsList.length === 0 ? (
                <span className="text-[9.5px] text-muted-foreground/70 italic">
                  0 rooms configured (broadcasts to all clients). Click <strong>+ Room</strong> to target specific rooms.
                </span>
              ) : (
                <div className="flex flex-col gap-2">
                  {roomsList.map((rm, idx) => (
                    <div
                      key={`room-row-${idx}`}
                      className="flex flex-col gap-2 rounded-lg border border-border/50 bg-background/70 p-2"
                    >
                      <ProtocolBindingRow
                        tag={roomsList.length > 1 ? `room #${idx + 1}` : "room"}
                        valueTypeLabel="string | string[]"
                        binding={{
                          argName: `room_${idx}`,
                          source: accessorOrInlineToStepSource(rm, availableSources),
                        }}
                        availableSources={availableSources}
                        serviceNodeId={serviceNodeId}
                        placeholder="e.g. body.rooms, global, or room:${params.id}"
                        hasValue={true}
                        resetTitle="Remove room"
                        variant="sky"
                        onChange={(updated) => handleUpdateRoomAt(idx, updated)}
                        onReset={() => handleRemoveRoomAt(idx)}
                      />
                      {(actionMeta.needsEventName || actionMeta.value === "send") && (
                        <SocketIoEventPayloadEditor
                          bindings={getRowPayloadBindings("roomPayloads", rm, idx)}
                          availableSources={availableSources}
                          serviceNodeId={serviceNodeId}
                          variant="sky"
                          placeholder="Step/event default payload (or pick source / JSON)"
                          onChange={(nextBindings) =>
                            handleUpdateRowPayloadAt("roomPayloads", rm, idx, nextBindings)
                          }
                        />
                      )}
                      {renderRowNamespaceInput(
                        "roomDeliveryOptions",
                        rm,
                        idx,
                        roomFallbackOptions.namespace ?? config.namespace,
                      )}
                      {renderRowTargetSelect("room", rm, true)}
                      {actionMeta.supportsExcept && (
                        <SocketIoExceptRoomsEditor
                          exceptRooms={getRawRowDeliveryOptions("roomDeliveryOptions", rm, idx)?.exceptRooms}
                          exceptRoomsSource={getRawRowDeliveryOptions("roomDeliveryOptions", rm, idx)?.exceptRoomsSource}
                          inheritedExceptRooms={roomFallbackOptions.exceptRooms ?? exceptRooms}
                          availableSources={availableSources}
                          serviceNodeId={serviceNodeId}
                          onChange={(patch) =>
                            handleUpdateRowDeliveryOptionsAt("roomDeliveryOptions", rm, idx, patch)
                          }
                        />
                      )}
                      {(actionMeta.supportsFlags || actionMeta.supportsAck) && (
                        <SocketIoFlagsAndAckSection
                          config={config}
                          eventOptions={getRoomDeliveryOptions(rm, idx)}
                          fallbackOptions={roomFallbackOptions}
                          onUpdateEventOptions={(patch) =>
                            handleUpdateRowDeliveryOptionsAt("roomDeliveryOptions", rm, idx, patch)
                          }
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}

          </div>
        </div>
      )}

      {/* Explicit io(url, options) / Manager configuration for client initialization */}
      {socketIoContext === "client" &&
        (config.action === "io" ||
          config.action === "manager" ||
          config.action === "managerSocket") && (
        <SocketIoConnectInitSection
          config={config}
          namespaceOptions={namespaceOptions}
          nodes={nodes}
          serviceNodeId={serviceNodeId}
          onUpdateConfig={updateSocketIo}
        />
      )}

      {/* Close underlying connection flag for disconnect / disconnectSockets */}
      {actionMeta.supportsCloseFlag && (
        <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-background/50 border border-border/40">
          <div className="flex flex-col">
            <Label className="text-[11px] font-medium">Close Underlying Connection</Label>
            <span className="text-[9px] text-muted-foreground">
              Pass <code>true</code> to force-close the transport immediately
            </span>
          </div>
          <Switch
            checked={Boolean(config.closeConnection)}
            onCheckedChange={(checked) =>
              updateSocketIo({ closeConnection: checked ? true : undefined })
            }
          />
        </div>
      )}

      {/* Progressive Disclosure Accordions */}
      {config.action !== "io" &&
        config.action !== "manager" &&
        config.action !== "managerSocket" &&
        config.action !== "managerOpen" &&
        (!actionMeta.needsEventName || eventsList.length === 0) && (
        <SocketIoFlagsAndAckSection config={config} onUpdateConfig={updateSocketIo} />
      )}

      {/* Live Socket.IO v4 Call Preview */}
      <div className="flex flex-col gap-1 p-2 rounded-lg bg-muted/30 border border-border/60 nodrag">
        <div className="flex items-center justify-between">
          <span className="text-[9.5px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
            <Code2 className="w-3 h-3 text-primary" />
            Socket.IO Call Preview
          </span>
          <button
            type="button"
            onClick={handleCopyPreview}
            className="inline-flex items-center gap-1 text-[9.5px] text-muted-foreground hover:text-foreground cursor-pointer"
            title="Copy preview snippet"
          >
            {copiedPreview ? (
              <>
                <Check className="w-3 h-3 text-emerald-400" />
                Copied
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                Copy
              </>
            )}
          </button>
        </div>
        <pre className="text-[10.5px] font-mono text-foreground/90 whitespace-pre-wrap break-all leading-relaxed">
          {previewCode}
        </pre>
      </div>
    </div>
  );
};
