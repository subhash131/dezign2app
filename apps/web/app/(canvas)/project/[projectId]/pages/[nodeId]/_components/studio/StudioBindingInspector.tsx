"use client";

import React from "react";
import {
  ComponentPropMappings,
  PageSection,
  PrimitivePropDescriptor,
  RealtimeConnection,
  SectionTypeMismatch,
  StudioBindingSource,
  StudioCollectionOption,
  StudioComponentNode,
  StudioEventBinding,
  StudioFrameNode,
  StudioNode,
  StudioRepeatConfig,
  StudioTableColumnConfig,
  UIEventItem,
  createStudioSlotFrame,
  findEnclosingRepeatConfigs,
  findEnclosingSectionId,
  getPrimitiveBindingSchema,
  resolveNodeBinding,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { useShallow } from "zustand/react/shallow";
import { AdditionalPropsMappingSection } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/web-page-state-config/prop-mappings/AdditionalPropsMappingSection";
import type { StateStoreInfo } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/web-page-state-config/prop-mappings/types";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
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
import { Badge } from "@workspace/ui/components/badge";
import { AlertCircle, Box, Database, Plus, Settings2, Trash2, Wand2 } from "lucide-react";
import { toast } from "sonner";
import type { AppRouterTreeEntry } from "./studioLayoutUtils";
import type {
  StudioCatalogDataOption,
  StudioDataAndFunctionCatalog,
} from "./studioCatalog";
import { StudioSidebarInspector } from "./StudioSidebarInspector";
import { StudioIconPicker } from "./StudioIconPicker";
import { buildFakeDataPatchForNode } from "./studioFakeData";

const NONE_VALUE = "__none__";

type BindingMode = StudioBindingSource["kind"];

interface StateOptionItem {
  id?: string;
  name: string;
  label: string;
  group?: string;
  storeName?: string;
  sourceType: "local" | "store";
  alreadySubscribed?: boolean;
  catalogOption?: StudioCatalogDataOption;
}

interface StudioBindingFieldProps {
  descriptor: PrimitivePropDescriptor;
  value: StudioBindingSource | undefined;
  stateOptions: StateOptionItem[];
  catalog?: StudioDataAndFunctionCatalog;
  enclosingRepeats: StudioRepeatConfig[];
  appRouterEntries: AppRouterTreeEntry[];
  nodeId: string;
  onEnsureStateSubscribed?: (opt: StudioCatalogDataOption) => void;
  onChange: (next: StudioBindingSource | undefined) => void;
}

function StudioBindingField({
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

  const modes: Array<{ id: BindingMode; label: string }> = [
    { id: "static", label: "Val" },
    ...(isEnum ? [] : [{ id: "state" as const, label: "State" }]),
    ...(enclosingRepeats.length > 0 && !isEnum ? [{ id: "loopItem" as const, label: "Loop" }] : []),
    ...(!isEnum ? [{ id: "route" as const, label: "Route" }, { id: "expression" as const, label: "Expr" }] : []),
  ];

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
            <Input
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
              <Input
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
            <Input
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
          <Input
            value={value.fieldPath || ""}
            onChange={(e) =>
              onChange({
                ...value,
                fieldPath: e.target.value || undefined,
              })
            }
            placeholder="Optional nested path (e.g. user.email)"
            className="h-6 text-[10px] font-mono"
          />
        </div>
      )}

      {mode === "loopItem" && value?.kind === "loopItem" && (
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
          <Input
            value={value.fieldPath || ""}
            onChange={(e) =>
              onChange({ ...value, fieldPath: e.target.value || undefined })
            }
            placeholder="field (e.g. title)"
            className="h-7 text-xs font-mono"
          />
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
            <Input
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
        <Input
          value={value.expr}
          onChange={(e) => onChange({ kind: "expression", expr: e.target.value })}
          placeholder="e.g. count > 0"
          className="h-7 text-xs font-mono"
        />
      )}
    </div>
  );
}

interface StudioBindingInspectorProps {
  selectedNode: StudioComponentNode;
  studioRoot?: StudioFrameNode;
  sections: PageSection[];
  appRouterEntries: AppRouterTreeEntry[];
  catalog?: StudioDataAndFunctionCatalog;
  realtimeConnections?: RealtimeConnection[];
  typeMismatches?: SectionTypeMismatch[];
  onEnsureStateSubscribed?: (opt: StudioCatalogDataOption) => void;
  onCreateSectionAction?: (name: string, event: string) => UIEventItem | null;
  onEditActionFlow?: (actionId: string) => void;
  onOpenDataAndActions?: (subTab: "data" | "actions") => void;
  onUpdateNode: (nodeId: string, patch: Partial<StudioNode>) => void;
  onSelectNode?: (nodeId: string) => void;
}

export function StudioBindingInspector({
  selectedNode,
  studioRoot,
  sections,
  appRouterEntries,
  catalog,
  realtimeConnections = [],
  typeMismatches = [],
  onEnsureStateSubscribed,
  onCreateSectionAction,
  onEditActionFlow,
  onOpenDataAndActions,
  onUpdateNode,
  onSelectNode,
}: StudioBindingInspectorProps) {
  const schema = getPrimitiveBindingSchema(selectedNode.componentType);
  const enclosingSectionId = React.useMemo(() => {
    if (studioRoot) {
      const matched = findEnclosingSectionId(studioRoot, selectedNode.id);
      if (matched) return matched;
      const hasAnySectionFrames = studioRoot.children.some(
        (c) => c.nodeType === "frame" && Boolean(c.sectionId),
      );
      if (!hasAnySectionFrames && sections.length === 1) {
        return sections[0]!.id;
      }
      return null;
    }
    return sections.length === 1 ? sections[0]!.id : null;
  }, [studioRoot, selectedNode.id, sections]);

  const scopedSections = React.useMemo(
    () =>
      enclosingSectionId
        ? sections.filter((s) => s.id === enclosingSectionId)
        : [],
    [enclosingSectionId, sections],
  );

  const allStates = scopedSections.flatMap((s) => s.states || []);
  const allStateObjects = scopedSections.flatMap((s) => s.stateObjects || []);
  const allLocalHooks = scopedSections.flatMap((s) =>
    (s.localHooks || []).map((h) => ({ hook: h, sectionName: s.name || "Section" })),
  );
  const allHookRefs = scopedSections.flatMap((s) =>
    (s.hookRefs || []).map((r) => ({ ref: r, sectionName: s.name || "Section" })),
  );
  const allActions = scopedSections.flatMap((s) => s.actions || []);

  const canvasStoreNodes = useBackendCanvasStore(
    useShallow((s) => s.nodes.filter((n) => n.type === "state_store")),
  );
  const canvasHookNodes = useBackendCanvasStore(
    useShallow((s) => s.nodes.filter((n) => n.type === "hook")),
  );

  const stateStores: StateStoreInfo[] = React.useMemo(() => {
    const list: StateStoreInfo[] = [];
    canvasStoreNodes.forEach((n) => {
      const sName = n.data?.storeName || n.data?.label || "Store";
      list.push({
        id: n.id,
        name: sName,
        scope: n.data?.scope,
        sourceKind: "store",
        fields: (n.data?.fields || []).map(
          (f: { id: string; name: string; type?: string }) => ({
            id: f.id,
            name: f.name,
            type: f.type,
          }),
        ),
      });
    });

    scopedSections.forEach((sec) => {
      const localStates = Array.isArray(sec.states) ? sec.states : [];
      if (localStates.length > 0) {
        list.push({
          id: `local:states:${sec.id}`,
          name: `${sec.name || "Section"} Local State`,
          scope: "section",
          sourceKind: "store",
          fields: localStates.map((st) => ({
            id: st.id,
            name: st.name,
            type: st.type,
          })),
        });
      }

      const localHooks = Array.isArray(sec.localHooks) ? sec.localHooks : [];
      if (localHooks.length > 0) {
        list.push({
          id: `local:section:${sec.id}`,
          name: `${sec.name || "Section"} Hooks`,
          scope: "section",
          sourceKind: "hook",
          fields: localHooks.map((h) => ({
            id: h.id,
            name: h.name,
            type: h.valueType || h.hookType,
          })),
        });
      }
    });

    canvasHookNodes.forEach((hn) => {
      const reactHooks = Array.isArray(hn.data?.reactHooks) ? hn.data.reactHooks : [];
      if (reactHooks.length === 0) return;
      list.push({
        id: hn.id,
        name: hn.data?.label || "Hooks",
        scope: hn.data?.scope === "app" ? "app" : "zone",
        sourceKind: "hook",
        fields: reactHooks.map(
          (h: { id: string; name: string; valueType?: string; hookType?: string }) => ({
            id: h.id,
            name: h.name,
            type: h.valueType || h.hookType,
          }),
        ),
      });
    });

    return list;
  }, [canvasStoreNodes, canvasHookNodes, scopedSections]);

  const stateOptions: StateOptionItem[] = catalog
    ? catalog.dataOptions.map((opt) => ({
        id: opt.id,
        name: opt.stateName,
        label: opt.label,
        group: opt.group,
        storeName: opt.storeName,
        sourceType: opt.sourceType,
        alreadySubscribed: opt.alreadySubscribed,
        catalogOption: opt,
      }))
    : Array.from(
        new Map<string, StateOptionItem>([
          ...allStates
            .filter((st) => st.name.trim() !== "")
            .map((st) => [
              st.name,
              { name: st.name, label: `${st.name} (local)`, sourceType: "local" as const },
            ] as const),
          ...allLocalHooks
            .filter(({ hook }) => hook.name.trim() !== "")
            .map(({ hook, sectionName }) => [
              hook.name,
              {
                name: hook.name,
                label: `${hook.name} (section hook · ${sectionName})`,
                sourceType: "local" as const,
              },
            ] as const),
          ...allHookRefs
            .filter(({ ref }) => Boolean(ref.hookName?.trim()))
            .map(({ ref }) => {
              const name = ref.hookName!.trim();
              const scopeLabel = ref.hookScope ? `${ref.hookScope} hook` : "hook";
              return [
                name,
                {
                  name,
                  label: `${name} (${scopeLabel})`,
                  sourceType: "local" as const,
                },
              ] as const;
            }),
          ...allStateObjects
            .filter((st) => st.name.trim() !== "")
            .map((st) => {
              const isHook = st.sourceType === "hook" || Boolean(st.hookId);
              const sourceLabel = isHook
                ? `${st.hookScope ? `${st.hookScope} hook` : "hook"}${st.hookName ? ` · ${st.hookName}` : ""}`
                : st.storeName || "store";
              return [
                st.name,
                {
                  name: st.name,
                  label: `${st.name} (${sourceLabel})`,
                  storeName: isHook ? undefined : st.storeName,
                  sourceType: !isHook && st.storeName ? ("store" as const) : ("local" as const),
                },
              ] as const;
            }),
        ]).values(),
      );

  const nodeTypeMismatches = typeMismatches.filter(
    (m) =>
      m.itemId === selectedNode.id ||
      (!m.itemId && m.itemName === (selectedNode.name || selectedNode.componentType)),
  );

  const enclosingRepeats = studioRoot
    ? findEnclosingRepeatConfigs(studioRoot, selectedNode.id)
    : [];

  const updatePropBinding = (
    desc: PrimitivePropDescriptor,
    next: StudioBindingSource | undefined,
  ) => {
    const nextBindings = { ...(selectedNode.bindings || {}) };
    if (next) nextBindings[desc.key] = next;
    else delete nextBindings[desc.key];

    const patch: Partial<StudioComponentNode> = {
      bindings: nextBindings,
    };

    // Keep legacy flat & propMappings fields in sync for full backward compatibility
    if (desc.key === "label") {
      if (next?.kind === "static") {
        const val = String(next.value ?? "");
        patch.label = val;
        patch.name = val || selectedNode.name;
        patch.propMappings = {
          ...(selectedNode.propMappings || {}),
          labelBinding: val,
          labelMode: "inline",
          labelStoreId: undefined,
          labelStoreName: undefined,
        };
      } else if (next?.kind === "state") {
        patch.propMappings = {
          ...(selectedNode.propMappings || {}),
          labelBinding: next.stateName,
          labelMode: "store_var",
          labelStoreName: next.storeName,
        };
      } else if (next?.kind === "expression") {
        patch.propMappings = {
          ...(selectedNode.propMappings || {}),
          labelBinding: next.expr,
          labelMode: "expression",
          labelStoreId: undefined,
          labelStoreName: undefined,
        };
      } else if (!next) {
        patch.propMappings = {
          ...(selectedNode.propMappings || {}),
          labelBinding: undefined,
          labelMode: undefined,
          labelStoreId: undefined,
          labelStoreName: undefined,
        };
      }
    } else if (desc.key === "href" && next?.kind === "static") {
      patch.href = String(next.value ?? "");
    } else if (desc.key === "src" && next?.kind === "static") {
      patch.src = String(next.value ?? "");
    } else if (desc.key === "alt" && next?.kind === "static") {
      patch.alt = String(next.value ?? "");
    } else if (desc.key === "placeholder" && next?.kind === "static") {
      patch.placeholder = String(next.value ?? "");
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        placeholder: String(next.value ?? ""),
      };
    } else if (desc.key === "inputType" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        inputType: String(next.value ?? "text") as NonNullable<StudioComponentNode["propMappings"]>["inputType"],
      };
    } else if (desc.key === "buttonSize" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        buttonSize: String(next.value ?? "default") as NonNullable<StudioComponentNode["propMappings"]>["buttonSize"],
      };
    } else if (desc.key === "cardSize" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        cardSize: String(next.value ?? "default") as NonNullable<StudioComponentNode["propMappings"]>["cardSize"],
      };
    } else if (desc.key === "hasLabel" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        hasLabel: Boolean(next.value),
      };
    } else if (desc.key === "defaultValue" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        defaultValue:
          typeof next.value === "number" ? next.value : String(next.value ?? ""),
      };
    } else if (desc.key === "orientation" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        orientation: next.value === "vertical" ? "vertical" : "horizontal",
      };
    } else if (desc.key === "switchSize" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        switchSize: next.value === "sm" ? "sm" : "default",
      };
    } else if (desc.key === "selectSize" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        selectSize: next.value === "sm" ? "sm" : "default",
      };
    } else if (desc.key === "invalid" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        invalid: Boolean(next.value),
      };
    } else if (desc.key === "defaultChecked" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        defaultChecked: Boolean(next.value),
      };
    } else if (desc.key === "selectionMode" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        selectionMode: next.value === "multiple" ? "multiple" : "single",
      };
    } else if (desc.key === "collapsible" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        collapsible: Boolean(next.value),
      };
    } else if (desc.key === "alignItemWithTrigger" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        alignItemWithTrigger: Boolean(next.value),
      };
    } else if (desc.key === "multiple" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        multiple: Boolean(next.value),
      };
    } else if (desc.key === "autoHighlight" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        autoHighlight: Boolean(next.value),
      };
    } else if (desc.key === "showClear" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        showClear: Boolean(next.value),
      };
    } else if (desc.key === "addonAlign" && next?.kind === "static") {
      const val = String(next.value ?? "inline-start");
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        addonAlign:
          val === "inline-end" || val === "block-start" || val === "block-end"
            ? val
            : "inline-start",
      };
    } else if (desc.key === "inputGroupButtonSize" && next?.kind === "static") {
      const val = String(next.value ?? "xs");
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        inputGroupButtonSize:
          val === "icon-xs" || val === "sm" || val === "icon-sm" ? val : "xs",
      };
    } else if (desc.key === "icon" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        icon: String(next.value ?? ""),
      };
    } else if (desc.key === "iconPosition" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        iconPosition: next.value === "right" ? "right" : "left",
      };
    } else if (desc.key === "variant" && next?.kind === "static") {
      const nextVar = String(next.value ?? "default");
      patch.variant = nextVar;
      if (selectedNode.propMappings?.extraProps?.variant) {
        patch.propMappings = {
          ...(selectedNode.propMappings || {}),
          extraProps: {
            ...(selectedNode.propMappings.extraProps || {}),
            variant: { mode: "inline", value: nextVar, valueType: "string" },
          },
        };
      }
    } else if (desc.key === "maxLength" && next?.kind === "static") {
      const n = Number(next.value);
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        maxLength: Number.isFinite(n) ? n : 6,
      };
    } else if (desc.key === "otpPattern" && next?.kind === "static") {
      const val = String(next.value ?? "default");
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        otpPattern:
          val === "digits" || val === "digits_and_chars" ? val : "default",
      };
    } else if (desc.key === "slotIndex" && next?.kind === "static") {
      const n = Number(next.value);
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        slotIndex: Number.isFinite(n) ? n : 0,
      };
    } else if (desc.key === "itemSize" && next?.kind === "static") {
      const val = String(next.value ?? "default");
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        itemSize: val === "sm" || val === "xs" ? val : "default",
      };
    } else if (desc.key === "attachmentState" && next?.kind === "static") {
      const val = String(next.value ?? "done");
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        attachmentState:
          val === "idle" ||
          val === "uploading" ||
          val === "processing" ||
          val === "error"
            ? val
            : "done",
      };
    } else if (desc.key === "attachmentSize" && next?.kind === "static") {
      const val = String(next.value ?? "default");
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        attachmentSize: val === "sm" || val === "xs" ? val : "default",
      };
    } else if (desc.key === "calendarMode" && next?.kind === "static") {
      const val = String(next.value ?? "single");
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        calendarMode: val === "range" || val === "multiple" ? val : "single",
      };
    } else if (desc.key === "captionLayout" && next?.kind === "static") {
      const val = String(next.value ?? "label");
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        captionLayout:
          val === "dropdown" || val === "dropdown-months" || val === "dropdown-years"
            ? val
            : "label",
      };
    } else if (desc.key === "showWeekNumber" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        showWeekNumber: Boolean(next.value),
      };
    } else if (desc.key === "showOutsideDays" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        showOutsideDays: Boolean(next.value),
      };
    } else if (desc.key === "buttonVariant" && next?.kind === "static") {
      const val = String(next.value ?? "ghost");
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        buttonVariant:
          val === "outline" || val === "default" || val === "secondary" ? val : "ghost",
      };
    } else if (desc.key === "inset" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        inset: Boolean(next.value),
      };
    } else if (desc.key === "shortcut" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        shortcut: String(next.value ?? ""),
      };
    } else if (desc.key === "required" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        required: Boolean(next.value),
      };
    } else if (desc.key === "shortcuts" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        shortcuts: Boolean(next.value),
      };
    } else if (desc.key === "tableCaption" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        tableCaption: String(next.value ?? ""),
      };
    } else if (desc.key === "tableFooterLabel" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        tableFooterLabel: String(next.value ?? ""),
      };
    } else if (desc.key === "tableFooterValue" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        tableFooterValue: String(next.value ?? ""),
      };
    } else if (desc.key === "selectedModel" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        selectedModel: String(next.value ?? "gpt-5"),
      };
    } else if (desc.key === "reasoningEffort" && next?.kind === "static") {
      const val = String(next.value ?? "medium");
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        reasoningEffort: val === "low" || val === "high" ? val : "medium",
      };
    } else if (desc.key === "chatTitle" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        chatTitle: String(next.value ?? ""),
      };
    } else if (desc.key === "chatEmptyTitle" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        chatEmptyTitle: String(next.value ?? ""),
      };
    } else if (desc.key === "chatEmptyDescription" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        chatEmptyDescription: String(next.value ?? ""),
      };
    } else if (desc.key === "chatShowAvatars" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        chatShowAvatars: Boolean(next.value),
      };
    } else if (desc.key === "chatAutoScroll" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        chatAutoScroll: Boolean(next.value),
      };
    } else if (desc.key === "chatShowScrollButton" && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        chatShowScrollButton: Boolean(next.value),
      };
    } else if (desc.key === "value" && !desc.twoWay && next?.kind === "static") {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        value: String(next.value ?? ""),
      };
    } else if (desc.twoWay || desc.key === "rows" || desc.key === "messages") {
      if (next?.kind === "state") {
        patch.valueStateName = next.stateName || undefined;
        patch.valueStoreName = next.storeName;
        patch.valueSourceType = next.sourceType || "local";
      } else {
        patch.valueStateName = undefined;
        patch.valueStoreName = undefined;
      }
    } else if (desc.key === "disabled") {
      patch.disabledStateName = next?.kind === "state" ? next.stateName : undefined;
      patch.disabledStoreName = next?.kind === "state" ? next.storeName : undefined;
      const curExtra = { ...(selectedNode.propMappings?.extraProps || {}) };
      if (next?.kind === "state" && next.stateName) {
        curExtra.disabled = {
          mode: "store_var",
          value: next.stateName,
          storeName: next.storeName,
          valueType: "boolean",
        };
      } else if (next?.kind === "expression" && next.expr) {
        curExtra.disabled = {
          mode: "expression",
          value: next.expr,
          valueType: "boolean",
        };
      } else if (next?.kind === "static" && next.value) {
        curExtra.disabled = {
          mode: "inline",
          value: "true",
          valueType: "boolean",
        };
      } else {
        delete curExtra.disabled;
      }
      if (next?.kind === "static") {
        patch.propMappings = {
          ...(selectedNode.propMappings || {}),
          disabled: Boolean(next.value),
          extraProps: curExtra,
        };
      } else {
        patch.propMappings = {
          ...(selectedNode.propMappings || {}),
          disabled: undefined,
          extraProps: curExtra,
        };
      }
    } else if (desc.key === "loading") {
      patch.loadingStateName = next?.kind === "state" ? next.stateName : undefined;
      patch.loadingStoreName = next?.kind === "state" ? next.storeName : undefined;
      const curExtra = { ...(selectedNode.propMappings?.extraProps || {}) };
      if (next?.kind === "state" && next.stateName) {
        curExtra.loading = {
          mode: "store_var",
          value: next.stateName,
          storeName: next.storeName,
          valueType: "boolean",
        };
      } else if (next?.kind === "expression" && next.expr) {
        curExtra.loading = {
          mode: "expression",
          value: next.expr,
          valueType: "boolean",
        };
      } else if (next?.kind === "static" && next.value) {
        curExtra.loading = {
          mode: "inline",
          value: "true",
          valueType: "boolean",
        };
      } else {
        delete curExtra.loading;
      }
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        extraProps: curExtra,
      };
    }

    onUpdateNode(selectedNode.id, patch);
  };

  const handleUpdateExtraProps = (changes: Partial<ComponentPropMappings>) => {
    const updatedProps: ComponentPropMappings = {
      ...(selectedNode.propMappings || {}),
      ...changes,
    };
    const nextBindings = { ...(selectedNode.bindings || {}) };
    const patch: Partial<StudioComponentNode> = {
      propMappings: updatedProps,
      bindings: nextBindings,
    };

    if ("extraProps" in changes) {
      const extra = changes.extraProps || {};
      const disProp = extra.disabled;
      if (disProp) {
        if (disProp.mode === "store_var" && disProp.value) {
          const isDisHook = stateStores.some(
            (s) => s.sourceKind === "hook" && (s.id === disProp.storeId || s.name === disProp.storeName),
          );
          patch.disabledStateName = disProp.value;
          patch.disabledStoreName = isDisHook ? undefined : disProp.storeName;
          updatedProps.disabledMode = "state_binding";
          updatedProps.disabledBinding = disProp.value;
          updatedProps.disabledStoreId = disProp.storeId;
          updatedProps.disabledStoreName = disProp.storeName;
          updatedProps.disabledInverted = Boolean(disProp.inverted);
          updatedProps.disabled = false;
          nextBindings.disabled = {
            kind: "state",
            stateName: disProp.value,
            ...(patch.disabledStoreName ? { storeName: patch.disabledStoreName } : {}),
            sourceType: patch.disabledStoreName ? "store" : "local",
          };
        } else if (disProp.mode === "expression") {
          patch.disabledStateName = undefined;
          patch.disabledStoreName = undefined;
          updatedProps.disabledMode = "expression";
          updatedProps.disabledExpression = disProp.value;
          updatedProps.disabledBinding = undefined;
          updatedProps.disabledStoreId = undefined;
          updatedProps.disabledStoreName = undefined;
          updatedProps.disabledInverted = false;
          updatedProps.disabled = false;
          nextBindings.disabled = { kind: "expression", expr: disProp.value };
        } else {
          patch.disabledStateName = undefined;
          patch.disabledStoreName = undefined;
          updatedProps.disabledMode = "static";
          updatedProps.disabled = disProp.value === "true";
          updatedProps.disabledBinding = undefined;
          updatedProps.disabledExpression = undefined;
          updatedProps.disabledStoreId = undefined;
          updatedProps.disabledStoreName = undefined;
          updatedProps.disabledInverted = false;
          nextBindings.disabled = { kind: "static", value: disProp.value === "true" };
        }
      } else {
        patch.disabledStateName = undefined;
        patch.disabledStoreName = undefined;
        updatedProps.disabled = false;
        updatedProps.disabledMode = undefined;
        updatedProps.disabledBinding = undefined;
        updatedProps.disabledExpression = undefined;
        updatedProps.disabledStoreId = undefined;
        updatedProps.disabledStoreName = undefined;
        updatedProps.disabledInverted = false;
        delete nextBindings.disabled;
      }

      const loadProp = extra.loading;
      if (loadProp && loadProp.mode === "store_var" && loadProp.value) {
        const isLoadHook = stateStores.some(
          (s) => s.sourceKind === "hook" && (s.id === loadProp.storeId || s.name === loadProp.storeName),
        );
        patch.loadingStateName = loadProp.value;
        patch.loadingStoreName = isLoadHook ? undefined : loadProp.storeName;
        nextBindings.loading = {
          kind: "state",
          stateName: loadProp.value,
          ...(patch.loadingStoreName ? { storeName: patch.loadingStoreName } : {}),
          sourceType: patch.loadingStoreName ? "store" : "local",
        };
      } else if (loadProp && loadProp.mode === "expression") {
        patch.loadingStateName = undefined;
        patch.loadingStoreName = undefined;
        nextBindings.loading = { kind: "expression", expr: loadProp.value };
      } else if (loadProp && loadProp.mode === "inline") {
        patch.loadingStateName = undefined;
        patch.loadingStoreName = undefined;
        nextBindings.loading = { kind: "static", value: loadProp.value !== "false" };
      } else {
        patch.loadingStateName = undefined;
        patch.loadingStoreName = undefined;
        delete nextBindings.loading;
      }

      const variantProp = extra.variant;
      if (variantProp && variantProp.mode === "inline" && variantProp.value) {
        patch.variant = variantProp.value;
      }
    }

    onUpdateNode(selectedNode.id, patch);
  };

  const contentProps = schema.props.filter((p) => p.category === "content");
  const inputProps = schema.props.filter((p) => p.category === "input");
  const guardProps = schema.props.filter((p) => p.category === "guard");

  const collection = selectedNode.collectionConfig || {};
  const optionsList: StudioCollectionOption[] = collection.options || [];
  const columnsList: StudioTableColumnConfig[] = collection.columns || [];

  const updateCollection = (patch: Partial<NonNullable<StudioComponentNode["collectionConfig"]>>) => {
    onUpdateNode(selectedNode.id, {
      collectionConfig: { ...collection, ...patch },
    });
  };

  const expandableItems = selectedNode.expandableConfig?.items || [];

  const updateEventBinding = (
    eventName: string,
    next: StudioEventBinding | undefined,
  ) => {
    const nextEvents = { ...(selectedNode.eventBindings || {}) };
    if (next) nextEvents[eventName] = next;
    else delete nextEvents[eventName];

    const patch: Partial<StudioComponentNode> = { eventBindings: nextEvents };
    if (eventName === "click" || eventName === "submit" || eventName === "change") {
      if (next?.targetKind === "action") {
        patch.actionId = next.actionId;
        patch.actionName = next.actionName;
        patch.triggerEvent = eventName;
      } else if (!next) {
        patch.actionId = undefined;
        patch.actionName = undefined;
      }
    }
    onUpdateNode(selectedNode.id, patch);
  };

  if (selectedNode.componentType === "sidebar") {
    return (
      <div className="space-y-4">
        <StudioSidebarInspector
          selectedNode={selectedNode}
          appRouterEntries={appRouterEntries}
          onUpdateNode={onUpdateNode}
          onSelectNode={onSelectNode}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {nodeTypeMismatches.length > 0 && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-[10px] text-destructive space-y-1">
          {nodeTypeMismatches.map((m, idx) => (
            <div key={`${m.kind}-${idx}`} className="flex items-start gap-1.5">
              <AlertCircle className="w-3 h-3 shrink-0 mt-0.5" />
              <span>{m.message}</span>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-background/50 px-2 py-1.5">
        <span className="text-[10px] font-medium text-muted-foreground">
          Sample Preview Data
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            onUpdateNode(selectedNode.id, buildFakeDataPatchForNode(selectedNode));
            toast.success(`Populated sample data for ${selectedNode.label || selectedNode.name}`);
          }}
          className="h-6 px-2 text-[10px] gap-1"
        >
          <Wand2 className="w-3 h-3 text-primary" />
          Populate Fake Data
        </Button>
      </div>

      {onOpenDataAndActions && (
        <div className="flex items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={() => onOpenDataAndActions("data")}
            className="flex-1 h-6 px-2 rounded border border-border/60 bg-background/50 hover:bg-accent text-[10px] font-medium flex items-center justify-center gap-1 text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
          >
            <Database className="w-3 h-3 text-cyan-500" />
            <span>Manage State &amp; Stores</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenDataAndActions("actions")}
            className="flex-1 h-6 px-2 rounded border border-border/60 bg-background/50 hover:bg-accent text-[10px] font-medium flex items-center justify-center gap-1 text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
          >
            <Settings2 className="w-3 h-3 text-amber-500" />
            <span>Manage Actions</span>
          </button>
        </div>
      )}

      {/* 1. Content & Props */}
      {contentProps.length > 0 && (
        <div className="space-y-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            Content &amp; Props
          </div>
          {contentProps.map((desc) => (
            <StudioBindingField
              key={desc.key}
              descriptor={desc}
              value={resolveNodeBinding(selectedNode, desc.key)}
              stateOptions={stateOptions}
              catalog={catalog}
              enclosingRepeats={enclosingRepeats}
              appRouterEntries={appRouterEntries}
              nodeId={selectedNode.id}
              onEnsureStateSubscribed={onEnsureStateSubscribed}
              onChange={(next) => updatePropBinding(desc, next)}
            />
          ))}
        </div>
      )}

      {/* 2. Controlled Inputs & Data Value */}
      {inputProps.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-border/50">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            Input &amp; Value Mapping
          </div>
          {inputProps.map((desc) => (
            <StudioBindingField
              key={desc.key}
              descriptor={desc}
              value={resolveNodeBinding(selectedNode, desc.key)}
              stateOptions={stateOptions}
              catalog={catalog}
              enclosingRepeats={enclosingRepeats}
              appRouterEntries={appRouterEntries}
              nodeId={selectedNode.id}
              onEnsureStateSubscribed={onEnsureStateSubscribed}
              onChange={(next) => updatePropBinding(desc, next)}
            />
          ))}

          {(selectedNode.componentType === "input" ||
            selectedNode.componentType === "input-group") && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="space-y-1">
                <Label className="text-[10px] text-muted-foreground">Debounce (ms)</Label>
                <Input
                  type="number"
                  min={0}
                  step={50}
                  value={selectedNode.propMappings?.debounceMs ?? 0}
                  onChange={(e) =>
                    onUpdateNode(selectedNode.id, {
                      propMappings: {
                        ...(selectedNode.propMappings || {}),
                        debounceUpdate: Number(e.target.value) > 0,
                        debounceMs: Math.max(0, Number(e.target.value) || 0),
                      },
                    })
                  }
                  className="h-6 text-[10px] font-mono"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] text-muted-foreground">Commit Enter</Label>
                <div className="h-6 flex items-center">
                  <Switch
                    checked={Boolean(selectedNode.propMappings?.commitOnEnter)}
                    onCheckedChange={(v) =>
                      onUpdateNode(selectedNode.id, {
                        propMappings: {
                          ...(selectedNode.propMappings || {}),
                          commitOnEnter: v,
                        },
                      })
                    }
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. Collection Options Builder (Select, RadioGroup, Combobox, ToggleGroup, ButtonGroup, Breadcrumb, DropdownMenu) */}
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
                  <Input
                    value={opt.label}
                    onChange={(e) => {
                      const next = [...optionsList];
                      next[idx] = { ...opt, label: e.target.value };
                      updateCollection({ options: next });
                    }}
                    placeholder="Label"
                    className="h-6 text-[11px]"
                  />
                  <Input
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
                <Input
                  value={collection.labelField || ""}
                  onChange={(e) => updateCollection({ labelField: e.target.value })}
                  placeholder="labelField (name)"
                  className="h-6 text-[10px] font-mono"
                />
                <Input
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

      {/* 4. Table Columns Builder */}
      {schema.supportsTableColumns && (
        <div className="space-y-2 pt-2 border-t border-border/50">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            Table Columns
          </div>
          <div className="space-y-1.5">
            {columnsList.map((col, idx) => (
              <div key={col.id} className="rounded border border-border/60 p-1.5 space-y-1 bg-background/40">
                <div className="grid grid-cols-[1fr_1fr_24px] gap-1 items-center">
                  <Input
                    value={col.header}
                    onChange={(e) => {
                      const next = [...columnsList];
                      next[idx] = { ...col, header: e.target.value };
                      updateCollection({ columns: next });
                    }}
                    placeholder="Header"
                    className="h-6 text-[11px]"
                  />
                  <Input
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
                    <SelectItem value="text" className="text-xs">Text Cell</SelectItem>
                    <SelectItem value="badge" className="text-xs">Badge Pill</SelectItem>
                    <SelectItem value="avatar" className="text-xs">Avatar</SelectItem>
                    <SelectItem value="link" className="text-xs">Link</SelectItem>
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

      {/* 5. Tabs / Accordion Items Manager (synced with slots for legacy Tabs / Accordion) */}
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
                <Input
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
                    items: [...expandableItems, { id: newId, label: nextLabel, content: "", elements: [] }],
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

      {/* 6. Nested Child Slots Navigation */}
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
                          display: slotSpec.key === "footer" || slotSpec.key === "actions" ? "stack-h" : "stack-v",
                          gap: slotSpec.key === "footer" || slotSpec.key === "actions" ? 8 : 4,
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

      {/* 7. Guard Bindings */}
      {guardProps.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-border/50">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            Guards &amp; Validation
          </div>
          {guardProps.map((desc) => (
            <StudioBindingField
              key={desc.key}
              descriptor={desc}
              value={resolveNodeBinding(selectedNode, desc.key)}
              stateOptions={stateOptions}
              catalog={catalog}
              enclosingRepeats={enclosingRepeats}
              appRouterEntries={appRouterEntries}
              nodeId={selectedNode.id}
              onEnsureStateSubscribed={onEnsureStateSubscribed}
              onChange={(next) => updatePropBinding(desc, next)}
            />
          ))}
        </div>
      )}

      {/* 7.5 Additional Props & Attributes (+ Add Prop: className, data-*, aria-*, custom) */}
      <AdditionalPropsMappingSection
        componentType={selectedNode.componentType}
        propMappings={selectedNode.propMappings || {}}
        stateStores={stateStores}
        onUpdatePropMapping={handleUpdateExtraProps}
      />

      {/* 8. Events & Functions (Actions, Setters, Navigation, Overlays) */}
      {(schema.events.length > 0 || selectedNode.componentType === "chat") && (
        <div className="space-y-2 pt-2 border-t border-border/50">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Events &amp; Functions
            </span>
            {onCreateSectionAction && (
              <button
                type="button"
                onClick={() => {
                  const defaultName = `on${(selectedNode.label || selectedNode.name || "Element").replace(/[^a-zA-Z0-9]/g, "")}`;
                  const targetEvent =
                    schema.events[0]?.event ||
                    (selectedNode.componentType === "chat" ? "submit" : "click");
                  const created = onCreateSectionAction(defaultName, targetEvent);
                  if (created) {
                    if (selectedNode.componentType === "chat") {
                      onUpdateNode(selectedNode.id, {
                        actionId: created.id,
                        actionName: created.name,
                        propMappings: {
                          ...(selectedNode.propMappings || {}),
                          chatOnSendActionId: created.id,
                          chatOnSendActionName: created.name,
                        },
                      });
                    } else {
                      updateEventBinding(targetEvent, {
                        event: targetEvent,
                        targetKind: "action",
                        actionId: created.id,
                        actionName: created.name,
                      });
                    }
                    toast.success(`Created action "${created.name}"`);
                    onEditActionFlow?.(created.id);
                  }
                }}
                className="text-[10px] text-primary hover:underline flex items-center gap-0.5 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                New Action
              </button>
            )}
          </div>

          {selectedNode.componentType === "chat" && (
            <div className="space-y-2 rounded-md border border-cyan-500/30 bg-cyan-500/5 p-2">
              <div className="text-[10px] font-semibold text-cyan-600 dark:text-cyan-400">
                Chat Action &amp; Stream Slots
              </div>

              {/* Fetch History Action */}
              <div className="space-y-1">
                <Label className="text-[10px] text-muted-foreground">
                  Mount / Fetch History Action
                </Label>
                <div className="flex items-center gap-1">
                  <Select
                    value={selectedNode.propMappings?.chatOnFetchActionId || NONE_VALUE}
                    onValueChange={(val) => {
                      const act = allActions.find((a) => a.id === val);
                      onUpdateNode(selectedNode.id, {
                        propMappings: {
                          ...(selectedNode.propMappings || {}),
                          chatOnFetchActionId: val === NONE_VALUE ? undefined : val,
                          chatOnFetchActionName: act?.name,
                        },
                      });
                    }}
                  >
                    <SelectTrigger className="h-7 text-xs bg-background flex-1">
                      <SelectValue placeholder="None" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE_VALUE} className="text-xs">
                        None
                      </SelectItem>
                      {allActions
                        .filter((a) => a.id.trim() !== "")
                        .map((a) => (
                          <SelectItem key={a.id} value={a.id} className="text-xs">
                            {a.name || a.event || a.id}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  {selectedNode.propMappings?.chatOnFetchActionId && onEditActionFlow && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 px-2 text-[10px] shrink-0"
                      onClick={() =>
                        onEditActionFlow(selectedNode.propMappings!.chatOnFetchActionId!)
                      }
                      title="Edit Fetch History action flow"
                    >
                      <Settings2 className="w-3 h-3" />
                    </Button>
                  )}
                </div>
              </div>

              {/* Send Message Action */}
              <div className="space-y-1">
                <Label className="text-[10px] text-muted-foreground">
                  Send Message Action
                </Label>
                <div className="flex items-center gap-1">
                  <Select
                    value={
                      selectedNode.propMappings?.chatOnSendActionId ||
                      selectedNode.actionId ||
                      NONE_VALUE
                    }
                    onValueChange={(val) => {
                      const act = allActions.find((a) => a.id === val);
                      onUpdateNode(selectedNode.id, {
                        actionId: val === NONE_VALUE ? undefined : val,
                        actionName: act?.name,
                        propMappings: {
                          ...(selectedNode.propMappings || {}),
                          chatOnSendActionId: val === NONE_VALUE ? undefined : val,
                          chatOnSendActionName: act?.name,
                        },
                      });
                    }}
                  >
                    <SelectTrigger className="h-7 text-xs bg-background flex-1">
                      <SelectValue placeholder="None" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE_VALUE} className="text-xs">
                        None
                      </SelectItem>
                      {allActions
                        .filter((a) => a.id.trim() !== "")
                        .map((a) => (
                          <SelectItem key={a.id} value={a.id} className="text-xs">
                            {a.name || a.event || a.id}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  {(selectedNode.propMappings?.chatOnSendActionId || selectedNode.actionId) &&
                    onEditActionFlow && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-[10px] shrink-0"
                        onClick={() =>
                          onEditActionFlow(
                            (selectedNode.propMappings?.chatOnSendActionId ||
                              selectedNode.actionId)!,
                          )
                        }
                        title="Edit Send Message action flow"
                      >
                        <Settings2 className="w-3 h-3" />
                      </Button>
                    )}
                </div>
              </div>

              {/* Realtime Stream Connection */}
              <div className="space-y-1">
                <Label className="text-[10px] text-muted-foreground">
                  Realtime Stream (SSE / WebSocket)
                </Label>
                <Select
                  value={selectedNode.propMappings?.chatStreamConnectionId || NONE_VALUE}
                  onValueChange={(val) => {
                    const conn = realtimeConnections.find((c) => c.id === val);
                    onUpdateNode(selectedNode.id, {
                      propMappings: {
                        ...(selectedNode.propMappings || {}),
                        chatStreamConnectionId: val === NONE_VALUE ? undefined : val,
                        chatStreamProtocol: conn?.protocol === "WEBSOCKET" ? "WEBSOCKET" : "SSE",
                        chatStreamEventName: conn?.eventName,
                      },
                    });
                  }}
                >
                  <SelectTrigger className="h-7 text-xs bg-background">
                    <SelectValue placeholder="None" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE_VALUE} className="text-xs">
                      None
                    </SelectItem>
                    {realtimeConnections.map((c) => (
                      <SelectItem key={c.id} value={c.id} className="text-xs font-mono">
                        {c.protocol}: {c.eventName || c.id}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
          {schema.events.map((ev) => {
            const existing = selectedNode.eventBindings?.[ev.event];
            const activeTargetKind: StudioEventBinding["targetKind"] =
              existing?.targetKind ||
              ((ev.event === "click" || ev.event === "submit" || ev.event === "change") &&
              selectedNode.actionId
                ? "action"
                : "action");

            const currentActionId =
              existing?.targetKind === "action"
                ? existing.actionId
                : ev.event === "click" || ev.event === "submit" || ev.event === "change"
                  ? selectedNode.actionId
                  : undefined;

            const isConfigured = Boolean(
              (activeTargetKind === "action" && currentActionId) ||
                (activeTargetKind === "setter" && existing?.setterStateName) ||
                (activeTargetKind === "navigate" && existing?.navigateTo) ||
                (activeTargetKind === "overlay" && existing?.overlayNodeId),
            );

            return (
              <div
                key={ev.event}
                className="space-y-1.5 rounded-md border border-border/50 bg-background/40 p-2"
              >
                <div className="flex items-center justify-between gap-1">
                  <Label className="text-[11px] font-medium">{ev.label}</Label>
                  <div className="flex items-center rounded border border-border/70 bg-background p-0.5 gap-0.5">
                    {(
                      [
                        { id: "action", label: "Action" },
                        { id: "setter", label: "Set" },
                        { id: "navigate", label: "Nav" },
                        ...(catalog && catalog.overlays.length > 0
                          ? [{ id: "overlay" as const, label: "Modal" }]
                          : []),
                      ] as const
                    ).map((k) => (
                      <button
                        key={k.id}
                        type="button"
                        onClick={() => {
                          if (k.id === "action") {
                            updateEventBinding(ev.event, {
                              event: ev.event,
                              targetKind: "action",
                              actionId: currentActionId,
                              actionName:
                                allActions.find((a) => a.id === currentActionId)?.name,
                            });
                          } else if (k.id === "setter") {
                            const firstSetter = catalog?.setters[0];
                            updateEventBinding(ev.event, {
                              event: ev.event,
                              targetKind: "setter",
                              setterStateName: firstSetter?.stateName || "",
                              setterStoreName: firstSetter?.storeName,
                            });
                          } else if (k.id === "navigate") {
                            const firstPage = (catalog?.pages || appRouterEntries.filter((e) => e.kind === "page"))[0];
                            updateEventBinding(ev.event, {
                              event: ev.event,
                              targetKind: "navigate",
                              navigateTo: firstPage?.routeUrl || "/",
                            });
                          } else if (k.id === "overlay") {
                            const firstOverlay = catalog?.overlays[0];
                            updateEventBinding(ev.event, {
                              event: ev.event,
                              targetKind: "overlay",
                              overlayNodeId: firstOverlay?.id,
                            });
                          }
                        }}
                        className={`px-1.5 py-0.5 rounded text-[9px] font-medium cursor-pointer transition-colors ${
                          (isConfigured || existing) && activeTargetKind === k.id
                            ? "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {k.label}
                      </button>
                    ))}
                  </div>
                </div>

                {activeTargetKind === "action" && (
                  <div className="flex items-center gap-1">
                    <Select
                      value={currentActionId || NONE_VALUE}
                      onValueChange={(nextVal) => {
                        if (nextVal === NONE_VALUE) {
                          updateEventBinding(ev.event, undefined);
                          return;
                        }
                        const act = allActions.find((a) => a.id === nextVal);
                        if (act) {
                          updateEventBinding(ev.event, {
                            event: ev.event,
                            targetKind: "action",
                            actionId: act.id,
                            actionName: act.name,
                          });
                        }
                      }}
                    >
                      <SelectTrigger className="h-7 text-xs bg-background flex-1">
                        <SelectValue placeholder="None" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE_VALUE} className="text-xs">
                          None
                        </SelectItem>
                        {allActions
                          .filter((a) => a.id.trim() !== "")
                          .map((a) => (
                            <SelectItem key={a.id} value={a.id} className="text-xs">
                              {a.name || a.event || a.id}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                    {currentActionId && onEditActionFlow && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-[10px] gap-1 shrink-0"
                        onClick={() => onEditActionFlow(currentActionId)}
                        title="Edit action steps, endpoints & store updates"
                      >
                        <Settings2 className="w-3 h-3" />
                        <span>Flow</span>
                      </Button>
                    )}
                  </div>
                )}

                {activeTargetKind === "setter" && (
                  <Select
                    value={
                      existing?.setterStateName
                        ? `${existing.setterStoreName || "local"}:${existing.setterStateName}`
                        : NONE_VALUE
                    }
                    onValueChange={(val) => {
                      if (val === NONE_VALUE) {
                        updateEventBinding(ev.event, undefined);
                        return;
                      }
                      const matched = catalog?.setters.find((s) => s.id === val);
                      if (matched) {
                        const dataOpt = catalog?.dataOptions.find(
                          (d) =>
                            d.stateName === matched.stateName &&
                            d.storeName === matched.storeName,
                        );
                        if (dataOpt && !dataOpt.alreadySubscribed) {
                          onEnsureStateSubscribed?.(dataOpt);
                        }
                        updateEventBinding(ev.event, {
                          event: ev.event,
                          targetKind: "setter",
                          setterStateName: matched.stateName,
                          setterStoreName: matched.storeName,
                        });
                      }
                    }}
                  >
                    <SelectTrigger className="h-7 text-xs bg-background font-mono">
                      <SelectValue placeholder="Select state setter..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE_VALUE} className="text-xs">
                        None
                      </SelectItem>
                      {(catalog?.setters || []).map((s) => (
                        <SelectItem key={s.id} value={s.id} className="text-xs font-mono">
                          {s.label}()
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}

                {activeTargetKind === "navigate" && (
                  <Select
                    value={existing?.navigateTo || NONE_VALUE}
                    onValueChange={(val) => {
                      if (val === NONE_VALUE) {
                        updateEventBinding(ev.event, undefined);
                        return;
                      }
                      updateEventBinding(ev.event, {
                        event: ev.event,
                        targetKind: "navigate",
                        navigateTo: val,
                      });
                    }}
                  >
                    <SelectTrigger className="h-7 text-xs bg-background font-mono">
                      <SelectValue placeholder="Select target page..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE_VALUE} className="text-xs">
                        None
                      </SelectItem>
                      {(catalog?.pages || appRouterEntries.filter((e) => e.kind === "page")).map(
                        (p) => (
                          <SelectItem
                            key={p.node.id}
                            value={p.routeUrl}
                            className="text-xs font-mono"
                          >
                            {p.routeUrl}
                          </SelectItem>
                        ),
                      )}
                    </SelectContent>
                  </Select>
                )}

                {activeTargetKind === "overlay" && (
                  <Select
                    value={existing?.overlayNodeId || NONE_VALUE}
                    onValueChange={(val) => {
                      if (val === NONE_VALUE) {
                        updateEventBinding(ev.event, undefined);
                        return;
                      }
                      updateEventBinding(ev.event, {
                        event: ev.event,
                        targetKind: "overlay",
                        overlayNodeId: val,
                      });
                    }}
                  >
                    <SelectTrigger className="h-7 text-xs bg-background">
                      <SelectValue placeholder="Select overlay..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE_VALUE} className="text-xs">
                        None
                      </SelectItem>
                      {(catalog?.overlays || []).map((ov) => (
                        <SelectItem key={ov.id} value={ov.id} className="text-xs">
                          {ov.label} ({ov.componentType})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
