"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronRight, Plus, RotateCcw, ShieldBan } from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { AvailableSource, StepBinding } from "../types";
import { stepSourceToAccessor } from "../langgraph-invoke/utils";
import { ProtocolBindingRow, accessorOrInlineToStepSource } from "../realtime/ProtocolBindingField";

export interface SocketIoExceptRoomsEditorProps {
  /** Explicitly configured excluded rooms on this row (undefined = inheriting from parent) */
  exceptRooms?: string[];
  /** Bulk array source configured on this row */
  exceptRoomsSource?: string;
  /** Inherited excluded rooms from step/event fallback */
  inheritedExceptRooms?: string[];
  availableSources: AvailableSource[];
  serviceNodeId?: string;
  onChange: (patch: { exceptRooms?: string[]; exceptRoomsSource?: string }) => void;
}

function bindingToValue(updated: StepBinding, availableSources: AvailableSource[]): string {
  if (updated.source.kind === "inline") {
    return String(updated.source.value ?? "");
  }
  return stepSourceToAccessor(updated.source, availableSources) || "";
}

export const SocketIoExceptRoomsEditor: React.FC<SocketIoExceptRoomsEditorProps> = ({
  exceptRooms,
  exceptRoomsSource,
  inheritedExceptRooms = [],
  availableSources,
  serviceNodeId,
  onChange,
}) => {
  const isOverridden = exceptRooms !== undefined || Boolean(exceptRoomsSource?.trim());
  const rawList: string[] =
    exceptRooms !== undefined
      ? exceptRooms
      : exceptRoomsSource?.trim()
        ? [exceptRoomsSource.trim()]
        : [];
  const inheritedNonEmpty = inheritedExceptRooms.filter((r) => r.trim().length > 0);
  const [open, setOpen] = useState(rawList.length > 0);

  const handleAdd = (e: React.MouseEvent) => {
    e.stopPropagation();
    const base = exceptRooms !== undefined ? exceptRooms : inheritedNonEmpty;
    onChange({ exceptRoomsSource: undefined, exceptRooms: [...base, ""] });
    setOpen(true);
  };

  const handleUpdateAt = (idx: number, updated: StepBinding) => {
    const nextVal = bindingToValue(updated, availableSources);
    const nextList = rawList.map((item, i) => (i === idx ? nextVal : item));
    onChange({ exceptRoomsSource: undefined, exceptRooms: nextList });
  };

  const handleRemoveAt = (idx: number) => {
    const nextList = rawList.filter((_, i) => i !== idx);
    if (nextList.length === 0 && inheritedNonEmpty.length === 0) {
      onChange({ exceptRoomsSource: undefined, exceptRooms: undefined });
      return;
    }
    onChange({ exceptRoomsSource: undefined, exceptRooms: nextList });
  };

  const handleResetToInherited = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange({ exceptRoomsSource: undefined, exceptRooms: undefined });
  };

  const badgeCount = isOverridden ? rawList.length : inheritedNonEmpty.length;

  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-border/50 bg-background/50 p-1.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-1.5 text-[10px] font-semibold text-muted-foreground hover:text-foreground uppercase tracking-wider cursor-pointer min-w-0"
        >
          {open ? (
            <ChevronDown className="w-3 h-3 shrink-0" />
          ) : (
            <ChevronRight className="w-3 h-3 shrink-0" />
          )}
          <ShieldBan className="w-3 h-3 text-rose-400 shrink-0" />
          <span className="truncate">Except ({badgeCount})</span>
          {!isOverridden && inheritedNonEmpty.length > 0 && (
            <span className="text-[9px] font-normal normal-case text-muted-foreground/80">
              (inherited)
            </span>
          )}
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {isOverridden && inheritedNonEmpty.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleResetToInherited}
              className="h-5 px-1.5 text-[9.5px] text-muted-foreground hover:text-foreground gap-1"
              title="Revert to inherited except list"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              Default
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleAdd}
            className="h-5 px-1.5 text-[9.5px] gap-0.5"
            title="Add except entry for this row"
          >
            <Plus className="w-2.5 h-2.5" />
            Except
          </Button>
        </div>
      </div>

      {open && (
        <div className="flex flex-col gap-1.5 pt-1 border-t border-border/40">
          {!isOverridden ? (
            <span className="text-[9.5px] text-muted-foreground/75 italic px-1">
              {inheritedNonEmpty.length > 0
                ? `Inheriting except: ${inheritedNonEmpty.join(", ")}. Click + Except to override.`
                : "No exclusions on this row. Click + Except to exclude rooms or socket IDs."}
            </span>
          ) : rawList.length === 0 ? (
            <span className="text-[9.5px] text-muted-foreground/75 italic px-1">
              Explicitly 0 exclusions (overrides inherited except list).
            </span>
          ) : (
            rawList.map((ex, idx) => (
              <ProtocolBindingRow
                key={`row-except-${idx}`}
                tag={rawList.length > 1 ? `except #${idx + 1}` : "except"}
                valueTypeLabel="string | string[]"
                binding={{
                  argName: `row_except_${idx}`,
                  source: accessorOrInlineToStepSource(ex, availableSources),
                }}
                availableSources={availableSources}
                serviceNodeId={serviceNodeId}
                placeholder="e.g. body.excludedRooms or muted"
                hasValue={true}
                resetTitle="Remove except entry"
                variant="sky"
                onChange={(updated) => handleUpdateAt(idx, updated)}
                onReset={() => handleRemoveAt(idx)}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
};
