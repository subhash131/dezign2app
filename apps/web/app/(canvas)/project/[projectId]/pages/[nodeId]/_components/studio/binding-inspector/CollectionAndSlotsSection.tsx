"use client";

import React from "react";
import {
  STUDIO_TABLE_CELL_KIND_OPTIONS,
  createStudioSlotFrame,
  type StudioCollectionOption,
  type StudioComponentNode,
  type StudioTableColumnConfig,
} from "@workspace/canvas";
import { Button } from "@workspace/ui/components/button";
import { LocalInput } from "@/app/(canvas)/project/[projectId]/_components/backend-nodes/architecture-nodes/common/LocalInput";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { Badge } from "@workspace/ui/components/badge";
import { Box, Plus, Trash2 } from "lucide-react";
import { StudioBindingField } from "./StudioBindingField";
import type { CollectionAndSlotsSectionProps } from "./types";

export function CollectionAndSlotsSection({
  selectedNode,
  schema,
  stateOptions,
  catalog,
  enclosingRepeats,
  appRouterEntries,
  onEnsureStateSubscribed,
  onUpdateNode,
  onSelectNode,
}: CollectionAndSlotsSectionProps) {
  const collection = selectedNode.collectionConfig || {};
  const optionsList: StudioCollectionOption[] = collection.options || [];
  const columnsList: StudioTableColumnConfig[] = collection.columns || [];
  const expandableItems = selectedNode.expandableConfig?.items || [];

  const updateCollection = (
    patch: Partial<NonNullable<StudioComponentNode["collectionConfig"]>>,
  ) => {
    onUpdateNode(selectedNode.id, {
      collectionConfig: { ...collection, ...patch },
    });
  };

  return (
    <>
      {/* Collection Options Builder (Select, RadioGroup, Combobox, ToggleGroup, ButtonGroup, Breadcrumb, DropdownMenu) */}
      {schema.supportsOptions &&
        !(selectedNode.componentType === "radio-group" && selectedNode.slots?.content) &&
        !(selectedNode.componentType === "combobox" && selectedNode.slots?.content) && (
          <div className="space-y-2 pt-2 border-t border-border/50">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Items / Options
              </span>
              <div className="flex items-center rounded border border-border/70 bg-background p-0.5 gap-0.5">
                {(["static", "dynamic"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => updateCollection({ optionsMode: m })}
                    className={`px-1.5 py-0.5 rounded text-[9px] font-medium capitalize cursor-pointer ${
                      (collection.optionsMode || "static") === m
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            {(collection.optionsMode || "static") === "static" ? (
              <div className="space-y-1.5">
                {optionsList.map((opt, idx) => (
                  <div key={opt.id} className="grid grid-cols-[1fr_1fr_24px] gap-1 items-center">
                    <LocalInput
                      value={opt.label}
                      onChange={(e) => {
                        const next = [...optionsList];
                        next[idx] = { ...opt, label: e.target.value };
                        updateCollection({ options: next });
                      }}
                      placeholder="Label"
                      className="h-6 text-[11px]"
                    />
                    <LocalInput
                      value={opt.value}
                      onChange={(e) => {
                        const next = [...optionsList];
                        next[idx] = { ...opt, value: e.target.value, href: e.target.value };
                        updateCollection({ options: next });
                      }}
                      placeholder={selectedNode.componentType === "breadcrumb" ? "/path" : "value"}
                      className="h-6 text-[11px] font-mono"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateCollection({
                          options: optionsList.filter((o) => o.id !== opt.id),
                        })
                      }
                      className="h-6 w-6 flex items-center justify-center rounded hover:bg-destructive/15 text-muted-foreground hover:text-destructive cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full h-6 text-[11px] gap-1"
                  onClick={() =>
                    updateCollection({
                      options: [
                        ...optionsList,
                        {
                          id: `opt-${Date.now()}`,
                          label: `Option ${optionsList.length + 1}`,
                          value: `option-${optionsList.length + 1}`,
                        },
                      ],
                    })
                  }
                >
                  <Plus className="w-3 h-3" />
                  Add Option
                </Button>
              </div>
            ) : (
              <div className="space-y-1.5">
                <StudioBindingField
                  descriptor={{
                    key: "itemsBinding",
                    label: "Options Array Source",
                    kind: "array",
                    category: "input",
                  }}
                  value={collection.itemsBinding}
                  stateOptions={stateOptions}
                  catalog={catalog}
                  enclosingRepeats={enclosingRepeats}
                  appRouterEntries={appRouterEntries}
                  nodeId={selectedNode.id}
                  onEnsureStateSubscribed={onEnsureStateSubscribed}
                  onChange={(next) => updateCollection({ itemsBinding: next })}
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <LocalInput
                    value={collection.labelField || ""}
                    onChange={(e) => updateCollection({ labelField: e.target.value })}
                    placeholder="labelField (name)"
                    className="h-6 text-[10px] font-mono"
                  />
                  <LocalInput
                    value={collection.valueField || ""}
                    onChange={(e) => updateCollection({ valueField: e.target.value })}
                    placeholder="valueField (id)"
                    className="h-6 text-[10px] font-mono"
                  />
                </div>
              </div>
            )}
          </div>
        )}

      {/* Table Columns Builder */}
      {schema.supportsTableColumns && (
        <div className="space-y-2 pt-2 border-t border-border/50">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            Table Columns
          </div>
          <div className="space-y-1.5">
            {columnsList.map((col, idx) => (
              <div
                key={col.id}
                className="rounded border border-border/60 p-1.5 space-y-1 bg-background/40"
              >
                <div className="grid grid-cols-[1fr_1fr_24px] gap-1 items-center">
                  <LocalInput
                    value={col.header}
                    onChange={(e) => {
                      const next = [...columnsList];
                      next[idx] = { ...col, header: e.target.value };
                      updateCollection({ columns: next });
                    }}
                    placeholder="Header"
                    className="h-6 text-[11px]"
                  />
                  <LocalInput
                    value={col.accessorPath}
                    onChange={(e) => {
                      const next = [...columnsList];
                      next[idx] = { ...col, accessorPath: e.target.value };
                      updateCollection({ columns: next });
                    }}
                    placeholder="row.field"
                    className="h-6 text-[11px] font-mono"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateCollection({
                        columns: columnsList.filter((c) => c.id !== col.id),
                      })
                    }
                    className="h-6 w-6 flex items-center justify-center rounded hover:bg-destructive/15 text-muted-foreground hover:text-destructive cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
                <Select
                  value={col.cellKind}
                  onValueChange={(v) => {
                    const next = [...columnsList];
                    next[idx] = { ...col, cellKind: v as StudioTableColumnConfig["cellKind"] };
                    updateCollection({ columns: next });
                  }}
                >
                  <SelectTrigger className="h-6 text-[10px] bg-background">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STUDIO_TABLE_CELL_KIND_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value} className="text-xs">
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full h-6 text-[11px] gap-1"
              onClick={() =>
                updateCollection({
                  columns: [
                    ...columnsList,
                    {
                      id: `col-${Date.now()}`,
                      header: `Column ${columnsList.length + 1}`,
                      accessorPath: `field${columnsList.length + 1}`,
                      cellKind: "text",
                    },
                  ],
                })
              }
            >
              <Plus className="w-3 h-3" />
              Add Column
            </Button>
          </div>
        </div>
      )}

      {/* Tabs / Accordion Items Manager (synced with slots for legacy Tabs / Accordion) */}
      {schema.supportsExpandableItems &&
        !(selectedNode.componentType === "tabs" && selectedNode.slots?.list) &&
        !(selectedNode.componentType === "accordion" && selectedNode.slots?.content) && (
          <div className="space-y-2 pt-2 border-t border-border/50">
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              {selectedNode.componentType === "tabs" ? "Tab Panels" : "Accordion Sections"}
            </div>
            <div className="space-y-1.5">
              {expandableItems.map((item, idx) => (
                <div key={item.id} className="grid grid-cols-[1fr_24px] gap-1 items-center">
                  <LocalInput
                    value={item.label}
                    onChange={(e) => {
                      const nextItems = [...expandableItems];
                      nextItems[idx] = { ...item, label: e.target.value };
                      onUpdateNode(selectedNode.id, {
                        expandableConfig: {
                          ...(selectedNode.expandableConfig || {}),
                          items: nextItems,
                        },
                      });
                    }}
                    className="h-6 text-[11px]"
                  />
                  <button
                    type="button"
                    disabled={expandableItems.length <= 1}
                    onClick={() => {
                      const nextItems = expandableItems.filter((x) => x.id !== item.id);
                      const nextSlots = { ...(selectedNode.slots || {}) };
                      delete nextSlots[item.id];
                      onUpdateNode(selectedNode.id, {
                        expandableConfig: {
                          ...(selectedNode.expandableConfig || {}),
                          items: nextItems,
                        },
                        slots: nextSlots,
                      });
                    }}
                    className="h-6 w-6 flex items-center justify-center rounded hover:bg-destructive/15 text-muted-foreground hover:text-destructive disabled:opacity-40 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full h-6 text-[11px] gap-1"
                onClick={() => {
                  const prefix = selectedNode.componentType === "tabs" ? "tab" : "acc";
                  const newId = `${prefix}-${Date.now().toString(36)}`;
                  const nextLabel =
                    selectedNode.componentType === "tabs"
                      ? `Tab ${expandableItems.length + 1}`
                      : `Section ${expandableItems.length + 1}`;
                  const nextSlots = {
                    ...(selectedNode.slots || {}),
                    [newId]: createStudioSlotFrame(`${selectedNode.id}-slot-${newId}`, nextLabel),
                  };
                  onUpdateNode(selectedNode.id, {
                    expandableConfig: {
                      ...(selectedNode.expandableConfig || {}),
                      items: [
                        ...expandableItems,
                        { id: newId, label: nextLabel, content: "", elements: [] },
                      ],
                    },
                    slots: nextSlots,
                  });
                }}
              >
                <Plus className="w-3 h-3" />
                Add {selectedNode.componentType === "tabs" ? "Tab" : "Section"}
              </Button>
            </div>
          </div>
        )}

      {/* Nested Child Slots Navigation */}
      {((selectedNode.slots && Object.keys(selectedNode.slots).length > 0) ||
        (schema?.slots && schema.slots.length > 0)) &&
        onSelectNode && (
          <div className="space-y-1.5 pt-2 border-t border-border/50">
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Component Slots
            </div>
            <div className="grid grid-cols-1 gap-1">
              {Object.entries(selectedNode.slots || {}).map(([slotKey, slotFrame]) => (
                <div key={slotKey} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onSelectNode(slotFrame.id)}
                    className="flex-1 min-w-0 px-2 py-1 rounded border border-border/60 bg-background/60 hover:bg-accent/60 text-left text-[11px] flex items-center justify-between cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <Box className="w-3 h-3 text-violet-400 shrink-0" />
                      <span className="truncate">{slotFrame.label || slotKey}</span>
                    </span>
                    <Badge variant="outline" className="text-[9px] px-1 py-0 font-mono">
                      {slotFrame.children.length}
                    </Badge>
                  </button>
                  <button
                    type="button"
                    title={`Remove ${slotFrame.label || slotKey} section`}
                    onClick={() => {
                      const nextSlots = { ...(selectedNode.slots || {}) };
                      delete nextSlots[slotKey];
                      onUpdateNode(selectedNode.id, { slots: nextSlots });
                    }}
                    className="p-1 rounded border border-border/60 bg-background/60 hover:bg-destructive/15 hover:text-destructive text-muted-foreground cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
              {(schema?.slots || [])
                .filter((slotSpec) => !selectedNode.slots?.[slotSpec.key])
                .map((slotSpec) => (
                  <button
                    key={slotSpec.key}
                    type="button"
                    onClick={() => {
                      const newSlot = createStudioSlotFrame(
                        `${selectedNode.id}-slot-${slotSpec.key}-${Date.now().toString(36)}`,
                        slotSpec.label,
                        {
                          display:
                            slotSpec.key === "footer" || slotSpec.key === "actions"
                              ? "stack-h"
                              : "stack-v",
                          gap:
                            slotSpec.key === "footer" || slotSpec.key === "actions" ? 8 : 4,
                        },
                      );
                      onUpdateNode(selectedNode.id, {
                        slots: {
                          ...(selectedNode.slots || {}),
                          [slotSpec.key]: newSlot,
                        },
                      });
                      onSelectNode(newSlot.id);
                    }}
                    className="w-full px-2 py-1 rounded border border-dashed border-border/70 bg-background/40 hover:bg-accent/50 text-left text-[11px] flex items-center gap-1.5 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <Plus className="w-3 h-3 shrink-0" />
                    <span className="truncate">Add {slotSpec.label}</span>
                  </button>
                ))}
            </div>
          </div>
        )}
    </>
  );
}
