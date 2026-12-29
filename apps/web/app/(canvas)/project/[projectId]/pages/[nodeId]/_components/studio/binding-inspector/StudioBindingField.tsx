"use client";

import React from "react";
import {
  NONE_VALUE,
  STUDIO_BINDING_MODES,
  type PrimitivePropDescriptor,
  type StudioBindingSource,
  type StudioRepeatConfig,
} from "@workspace/canvas";
import { LocalInput } from "@/app/(canvas)/project/[projectId]/_components/backend-nodes/architecture-nodes/common/LocalInput";
import { Label } from "@workspace/ui/components/label";
import { Switch } from "@workspace/ui/components/switch";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import type { AppRouterTreeEntry } from "../studioLayoutUtils";
import type {
  StudioCatalogDataOption,
  StudioDataAndFunctionCatalog,
} from "../studioCatalog";
import { StudioIconPicker } from "../StudioIconPicker";
import type {
  BindingMode,
  StateOptionItem,
  StudioBindingFieldProps,
} from "./types";

export type { StudioBindingFieldProps };

export function StudioBindingField({
  descriptor,
  value,
  stateOptions,
  catalog,
  enclosingRepeats,
  appRouterEntries,
  nodeId,
  onEnsureStateSubscribed,
  onChange,
}: StudioBindingFieldProps) {
  const mode: BindingMode = value?.kind || "static";
  const isEnum = descriptor.kind === "enum" && (descriptor.enumOptions?.length ?? 0) > 0;

  const switchMode = (nextMode: BindingMode) => {
    if (nextMode === mode) return;
    switch (nextMode) {
      case "static":
        onChange({
          kind: "static",
          value:
            descriptor.defaultValue !== undefined
              ? descriptor.defaultValue
              : descriptor.kind === "boolean"
                ? false
                : descriptor.kind === "number"
                  ? 0
                  : "",
        });
        break;
      case "state":
        onChange({
          kind: "state",
          stateName: stateOptions[0]?.name || "",
          storeName: stateOptions[0]?.storeName,
          sourceType: stateOptions[0]?.sourceType || "local",
        });
        break;
      case "loopItem":
        onChange({
          kind: "loopItem",
          itemAlias: enclosingRepeats[0]?.itemAlias || "item",
          fieldPath: "",
        });
        break;
      case "route":
        onChange({
          kind: "route",
          source: "param",
          key: "id",
        });
        break;
      case "expression":
        onChange({
          kind: "expression",
          expr: "",
        });
        break;
    }
  };

  const modes = STUDIO_BINDING_MODES.filter((m) => {
    if (m.id === "static") return true;
    if (isEnum) return false;
    if (m.id === "loopItem") return enclosingRepeats.length > 0;
    return true;
  });

  return (
    <div className="space-y-1.5 rounded-md border border-border/50 bg-background/40 p-2">
      <div className="flex items-center justify-between gap-1">
        <Label className="text-[11px] font-medium truncate">
          {descriptor.label}
          {descriptor.twoWay && (
            <span className="ml-1 text-[9px] font-mono text-sky-400">2-way</span>
          )}
        </Label>
        {modes.length > 1 && (
          <div className="flex items-center rounded border border-border/70 bg-background p-0.5 gap-0.5 shrink-0">
            {modes.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => switchMode(m.id)}
                className={`px-1.5 py-0.5 rounded text-[9px] font-medium cursor-pointer transition-colors ${
                  mode === m.id
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {mode === "static" && (
        <>
          {isEnum ? (
            <Select
              value={
                value?.kind === "static"
                  ? String(value.value ?? descriptor.defaultValue ?? "")
                  : String(descriptor.defaultValue ?? "")
              }
              onValueChange={(v) => onChange({ kind: "static", value: v })}
            >
              <SelectTrigger className="h-7 text-xs bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {descriptor.enumOptions!.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value} className="text-xs">
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : descriptor.kind === "boolean" ? (
            <div className="flex items-center justify-between pt-0.5">
              <span className="text-[10px] text-muted-foreground">Enabled</span>
              <Switch
                checked={
                  value?.kind === "static"
                    ? Boolean(value.value)
                    : Boolean(descriptor.defaultValue)
                }
                onCheckedChange={(checked) =>
                  onChange({ kind: "static", value: checked })
                }
              />
            </div>
          ) : descriptor.kind === "number" ? (
            <LocalInput
              type="number"
              value={
                value?.kind === "static"
                  ? String(value.value ?? descriptor.defaultValue ?? 0)
                  : String(descriptor.defaultValue ?? 0)
              }
              onChange={(e) =>
                onChange({ kind: "static", value: Number(e.target.value) || 0 })
              }
              className="h-7 text-xs font-mono"
            />
          ) : descriptor.kind === "route" ? (
            <>
              <LocalInput
                list={`binding-routes-${nodeId}-${descriptor.key}`}
                value={value?.kind === "static" ? String(value.value ?? "") : ""}
                onChange={(e) => onChange({ kind: "static", value: e.target.value })}
                placeholder={descriptor.placeholder || "/dashboard"}
                className="h-7 text-xs font-mono"
              />
              <datalist id={`binding-routes-${nodeId}-${descriptor.key}`}>
                {appRouterEntries
                  .filter((e) => e.kind === "page")
                  .map((e) => (
                    <option key={e.node.id} value={e.routeUrl}>
                      {e.label}
                    </option>
                  ))}
              </datalist>
            </>
          ) : descriptor.key === "icon" || descriptor.key === "sidebarItemIcon" ? (
            <StudioIconPicker
              value={
                value?.kind === "static"
                  ? String(value.value ?? descriptor.defaultValue ?? "")
                  : String(descriptor.defaultValue ?? "")
              }
              placeholder={descriptor.placeholder || "Search icons..."}
              onChange={(nextIcon) =>
                onChange(nextIcon ? { kind: "static", value: nextIcon } : undefined)
              }
            />
          ) : (
            <LocalInput
              value={value?.kind === "static" ? String(value.value ?? "") : ""}
              onChange={(e) => onChange({ kind: "static", value: e.target.value })}
              placeholder={descriptor.placeholder || `Enter ${descriptor.label.toLowerCase()}...`}
              className="h-7 text-xs"
            />
          )}
        </>
      )}

      {mode === "state" && value?.kind === "state" && (
        <div className="space-y-1.5">
          <Select
            value={
              value.stateName
                ? stateOptions.find(
                    (s) =>
                      s.name === value.stateName &&
                      (!value.storeName || s.storeName === value.storeName),
                  )?.id || value.stateName
                : NONE_VALUE
            }
            onValueChange={(nextKey) => {
              if (nextKey === NONE_VALUE) {
                onChange(undefined);
                return;
              }
              const matched =
                stateOptions.find((s) => s.id === nextKey) ||
                stateOptions.find((s) => s.name === nextKey);
              if (matched?.catalogOption && !matched.alreadySubscribed) {
                onEnsureStateSubscribed?.(matched.catalogOption);
              }
              onChange({
                kind: "state",
                stateName: matched?.name || nextKey,
                storeName: matched?.storeName,
                sourceType: matched?.sourceType || "local",
                fieldPath: value.fieldPath,
              });
            }}
          >
            <SelectTrigger className="h-7 text-xs bg-background">
              <SelectValue placeholder="Select state, store, or hook..." />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE_VALUE} className="text-xs">
                None
              </SelectItem>
              {(() => {
                const groups = new Map<string, StateOptionItem[]>();
                for (const st of stateOptions) {
                  const grp = st.group || "Page State";
                  const arr = groups.get(grp) || [];
                  arr.push(st);
                  groups.set(grp, arr);
                }
                return Array.from(groups.entries()).map(([grpName, items]) => (
                  <SelectGroup key={grpName}>
                    <SelectLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      {grpName}
                    </SelectLabel>
                    {items.map((st) => (
                      <SelectItem
                        key={st.id || st.name}
                        value={st.id || st.name}
                        className="text-xs"
                      >
                        {st.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ));
              })()}
            </SelectContent>
          </Select>
          <LocalInput
            value={value.fieldPath || ""}
            onChange={(e) =>
              onChange({
                ...value,
                fieldPath: e.target.value || undefined,
              })
            }
            placeholder="Optional nested path / index (e.g. user.email, 0)"
            className="h-6 text-[10px] font-mono"
          />
        </div>
      )}

      {mode === "loopItem" && value?.kind === "loopItem" && (
        <div className="space-y-1.5">
          <div className="grid grid-cols-2 gap-1.5">
            <Select
              value={value.itemAlias || enclosingRepeats[0]?.itemAlias || "item"}
              onValueChange={(alias) => onChange({ ...value, itemAlias: alias })}
            >
              <SelectTrigger className="h-7 text-xs bg-background font-mono">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {enclosingRepeats.map((r, idx) => {
                  const alias = r.itemAlias || "item";
                  return (
                    <SelectItem key={`${alias}-${idx}`} value={alias} className="text-xs font-mono">
                      {alias} ({r.arrayStateName})
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
            {value.useIndex ? (
              <div className="h-7 px-2 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 text-xs font-mono flex items-center justify-between">
                <span>{value.itemAlias || "item"}Idx</span>
                <button
                  type="button"
                  onClick={() => onChange({ ...value, useIndex: false })}
                  className="text-[10px] underline cursor-pointer"
                >
                  field
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1">
                <LocalInput
                  value={value.fieldPath || ""}
                  onChange={(e) =>
                    onChange({ ...value, fieldPath: e.target.value || undefined })
                  }
                  placeholder="field (e.g. title)"
                  className="h-7 text-xs font-mono flex-1 min-w-0"
                />
                <button
                  type="button"
                  onClick={() => onChange({ ...value, fieldPath: undefined, useIndex: true })}
                  title="Bind loop index (itemIdx)"
                  className="h-7 px-1.5 rounded border border-border/70 bg-background text-[10px] font-mono text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
                >
                  Idx
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {mode === "route" && value?.kind === "route" && (
        <div className="space-y-1.5">
          <div className="grid grid-cols-[84px_1fr] gap-1.5">
            <Select
              value={value.source}
              onValueChange={(src) =>
                onChange({ ...value, source: src as "param" | "query" })
              }
            >
              <SelectTrigger className="h-7 text-xs bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="param" className="text-xs">Param</SelectItem>
                <SelectItem value="query" className="text-xs">Query</SelectItem>
              </SelectContent>
            </Select>
            <LocalInput
              list={`route-keys-${nodeId}-${descriptor.key}`}
              value={value.key}
              onChange={(e) => onChange({ ...value, key: e.target.value })}
              placeholder="e.g. id or tab"
              className="h-7 text-xs font-mono"
            />
            <datalist id={`route-keys-${nodeId}-${descriptor.key}`}>
              {(catalog?.routeParams || [])
                .filter((rp) => rp.source === value.source)
                .map((rp) => (
                  <option key={`${rp.source}:${rp.key}`} value={rp.key}>
                    {rp.label}
                  </option>
                ))}
            </datalist>
          </div>
          {catalog && catalog.routeParams.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {catalog.routeParams.map((rp) => (
                <button
                  key={`${rp.source}:${rp.key}`}
                  type="button"
                  onClick={() =>
                    onChange({ kind: "route", source: rp.source, key: rp.key })
                  }
                  className={`px-1.5 py-0.5 rounded text-[9px] font-mono border cursor-pointer transition-colors ${
                    value.source === rp.source && value.key === rp.key
                      ? "bg-primary/15 border-primary/40 text-primary"
                      : "bg-background/60 border-border/60 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {rp.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {mode === "expression" && value?.kind === "expression" && (
        <LocalInput
          value={value.expr}
          onChange={(e) => onChange({ kind: "expression", expr: e.target.value })}
          placeholder="e.g. count > 0"
          className="h-7 text-xs font-mono"
        />
      )}
    </div>
  );
}
