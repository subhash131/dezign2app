"use client";

import React from "react";
import {
  formatVisibilityRuleBadge,
  type PageSection,
  type RealtimeConnection,
  type SectionTypeMismatch,
  type StackTier,
  type StudioFrameNode,
  type StudioNode,
  type UIEventItem,
  type VisibilityRule,
} from "@workspace/canvas";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Badge } from "@workspace/ui/components/badge";
import { Switch } from "@workspace/ui/components/switch";
import { Button } from "@workspace/ui/components/button";
import { Database, Repeat, Settings2, Sparkles } from "lucide-react";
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
import { StudioBindingInspector } from "../StudioBindingInspector";
import { InspectorSelect } from "./InspectorSelect";

interface InspectorDataTabProps {
  selectedNode: StudioNode;
  studioRoot?: StudioFrameNode;
  isRootNode?: boolean;
  sections: PageSection[];
  appRouterEntries: AppRouterTreeEntry[];
  catalog?: StudioDataAndFunctionCatalog;
  realtimeConnections?: RealtimeConnection[];
  typeMismatches?: SectionTypeMismatch[];
  previewStateValues?: Record<string, unknown>;
  onChangePreviewStateValue?: (stateName: string, value: unknown) => void;
  onEnsureStateSubscribed?: (opt: StudioCatalogDataOption) => void;
  onCreateSectionAction?: (name: string, event: string) => UIEventItem | null;
  onEditActionFlow?: (actionId: string) => void;
  onOpenDataAndActions?: (subTab: "data" | "actions") => void;
  onOpenGenerateFromEndpoint?: () => void;
  onUpdateNode: (nodeId: string, patch: Partial<StudioNode>) => void;
  onSelectNode?: (nodeId: string, options?: { toggle?: boolean }) => void;
}

const CUSTOM_VAR_VALUE = "__custom__";

export function InspectorDataTab({
  selectedNode,
  studioRoot,
  isRootNode = false,
  sections,
  appRouterEntries,
  catalog,
  realtimeConnections = [],
  typeMismatches = [],
  previewStateValues,
  onChangePreviewStateValue,
  onEnsureStateSubscribed,
  onCreateSectionAction,
  onEditActionFlow,
  onOpenDataAndActions,
  onOpenGenerateFromEndpoint,
  onUpdateNode,
  onSelectNode,
}: InspectorDataTabProps) {
  const vis: VisibilityRule = selectedNode.visibilityRule || { mode: "always" };
  const visBadge = formatVisibilityRuleBadge(vis);
  const dataOptions = catalog?.dataOptions || [];

  const matchedDataOpt = vis.stateName
    ? dataOptions.find(
        (d) =>
          d.stateName === vis.stateName &&
          (!vis.storeName || d.storeName === vis.storeName),
      )
    : undefined;

  const updateVisibility = (patch: Partial<VisibilityRule>) => {
    onUpdateNode(selectedNode.id, {
      visibilityRule: {
        ...vis,
        ...patch,
      },
    });
  };

  return (
    <div className="space-y-3">
      {selectedNode.nodeType === "children-slot" && (
        <div className="space-y-2">
          <Label className="text-[11px] font-semibold">
            Next.js {"{children}"} Outlet
          </Label>
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">
              Suspense Fallback Text (optional)
            </Label>
            <Input
              value={selectedNode.suspenseFallback || ""}
              onChange={(e) =>
                onUpdateNode(selectedNode.id, {
                  suspenseFallback: e.target.value || undefined,
                })
              }
              placeholder="e.g. Loading page..."
              className="h-7 text-xs"
            />
          </div>
        </div>
      )}

      {selectedNode.nodeType === "component" ? (
        <StudioBindingInspector
          selectedNode={selectedNode}
          studioRoot={studioRoot}
          sections={sections}
          appRouterEntries={appRouterEntries}
          catalog={catalog}
          realtimeConnections={realtimeConnections}
          typeMismatches={typeMismatches}
          onEnsureStateSubscribed={onEnsureStateSubscribed}
          onCreateSectionAction={onCreateSectionAction}
          onEditActionFlow={onEditActionFlow}
          onOpenDataAndActions={onOpenDataAndActions}
          onUpdateNode={onUpdateNode}
          onSelectNode={onSelectNode}
        />
      ) : (
        (onOpenDataAndActions || onOpenGenerateFromEndpoint) && (
          <div className="space-y-1.5 rounded-md border border-border/60 bg-background/40 p-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Page Data &amp; Actions
            </div>
            <div className="flex flex-wrap gap-1.5">
              {onOpenDataAndActions && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-6 px-2 text-[10px] gap-1 flex-1"
                    onClick={() => onOpenDataAndActions("data")}
                  >
                    <Database className="w-3 h-3 text-cyan-500" />
                    <span>State &amp; Stores</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-6 px-2 text-[10px] gap-1 flex-1"
                    onClick={() => onOpenDataAndActions("actions")}
                  >
                    <Settings2 className="w-3 h-3 text-amber-500" />
                    <span>Actions</span>
                  </Button>
                </>
              )}
              {onOpenGenerateFromEndpoint && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-6 px-2 text-[10px] gap-1 w-full border-indigo-500/30 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/20"
                  onClick={onOpenGenerateFromEndpoint}
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Generate Form from Endpoint</span>
                </Button>
              )}
            </div>
          </div>
        )
      )}

      {/* Array Repeat (.map) for non-root containers & elements */}
      {!isRootNode && selectedNode.nodeType !== "children-slot" && (
        <div className="space-y-2 pt-2 border-t border-border/50">
          <div className="flex items-center justify-between gap-2">
            <Label className="text-[11px] font-semibold flex items-center gap-1.5">
              <Repeat className="w-3 h-3 text-emerald-500" />
              <span>Repeat (.map)</span>
            </Label>
            <Switch
              checked={Boolean(selectedNode.repeat?.enabled)}
              onCheckedChange={(checked) =>
                onUpdateNode(selectedNode.id, {
                  repeat: checked
                    ? {
                        enabled: true,
                        arrayStateName:
                          selectedNode.repeat?.arrayStateName ||
                          dataOptions[0]?.stateName ||
                          "items",
                        itemAlias: selectedNode.repeat?.itemAlias || "item",
                      }
                    : undefined,
                })
              }
            />
          </div>

          {selectedNode.repeat?.enabled && (
            <div className="space-y-1.5">
              {dataOptions.length > 0 && (
                <Select
                  value={
                    dataOptions.find(
                      (d) => d.stateName === selectedNode.repeat?.arrayStateName,
                    )?.id || CUSTOM_VAR_VALUE
                  }
                  onValueChange={(key) => {
                    if (key === CUSTOM_VAR_VALUE) return;
                    const opt = dataOptions.find((d) => d.id === key);
                    if (!opt) return;
                    if (!opt.alreadySubscribed) {
                      onEnsureStateSubscribed?.(opt);
                    }
                    onUpdateNode(selectedNode.id, {
                      repeat: {
                        ...selectedNode.repeat!,
                        arrayStateName: opt.stateName,
                      },
                    });
                  }}
                >
                  <SelectTrigger className="h-7 text-xs bg-background">
                    <SelectValue placeholder="Pick array state, store, or hook..." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={CUSTOM_VAR_VALUE} className="text-xs text-muted-foreground">
                      Custom array variable...
                    </SelectItem>
                    {(() => {
                      const groups = new Map<string, StudioCatalogDataOption[]>();
                      for (const opt of dataOptions) {
                        const arr = groups.get(opt.group) || [];
                        arr.push(opt);
                        groups.set(opt.group, arr);
                      }
                      return Array.from(groups.entries()).map(([grpName, items]) => (
                        <SelectGroup key={grpName}>
                          <SelectLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {grpName}
                          </SelectLabel>
                          {items.map((opt) => (
                            <SelectItem key={opt.id} value={opt.id} className="text-xs">
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      ));
                    })()}
                  </SelectContent>
                </Select>
              )}

              <div className="grid grid-cols-2 gap-1.5">
                <Input
                  value={selectedNode.repeat.arrayStateName || ""}
                  onChange={(e) =>
                    onUpdateNode(selectedNode.id, {
                      repeat: {
                        ...selectedNode.repeat!,
                        arrayStateName: e.target.value,
                      },
                    })
                  }
                  placeholder="items"
                  aria-label="Repeat array state name"
                  className="h-7 text-xs font-mono"
                />
                <Input
                  value={selectedNode.repeat.itemAlias || "item"}
                  onChange={(e) =>
                    onUpdateNode(selectedNode.id, {
                      repeat: {
                        ...selectedNode.repeat!,
                        itemAlias: e.target.value,
                      },
                    })
                  }
                  placeholder="item"
                  aria-label="Repeat item alias"
                  className="h-7 text-xs font-mono"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Conditional Rendering */}
      <div className="space-y-2 pt-2 border-t border-border/50">
        <div className="flex items-center justify-between gap-1">
          <Label className="text-[11px] font-semibold">Conditional Rendering</Label>
          {visBadge && (
            <Badge
              variant="outline"
              className="text-[9px] font-mono px-1.5 py-0 border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-400 truncate max-w-[130px]"
            >
              {visBadge}
            </Badge>
          )}
        </div>
        <InspectorSelect
          value={vis.mode}
          onValueChange={(val) =>
            updateVisibility({
              mode: val as VisibilityRule["mode"],
            })
          }
          options={[
            { value: "always", label: "Always Visible" },
            { value: "state_truthy", label: "When State is Truthy" },
            { value: "state_falsy", label: "When State is Falsy" },
            { value: "equals", label: "When State Equals" },
            { value: "not_equals", label: "When State Not Equals" },
            { value: "expression", label: "Custom Expression" },
          ]}
        />

        {(vis.mode === "state_truthy" ||
          vis.mode === "state_falsy" ||
          vis.mode === "equals" ||
          vis.mode === "not_equals") && (
          <div className="space-y-1.5">
            {dataOptions.length > 0 && (
              <Select
                value={matchedDataOpt?.id || CUSTOM_VAR_VALUE}
                onValueChange={(key) => {
                  if (key === CUSTOM_VAR_VALUE) return;
                  const opt = dataOptions.find((d) => d.id === key);
                  if (!opt) return;
                  if (!opt.alreadySubscribed) {
                    onEnsureStateSubscribed?.(opt);
                  }
                  updateVisibility({
                    stateName: opt.stateName,
                    storeName: opt.storeName,
                  });
                }}
              >
                <SelectTrigger className="h-7 text-xs bg-background">
                  <SelectValue placeholder="Pick state, store, or hook..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={CUSTOM_VAR_VALUE} className="text-xs text-muted-foreground">
                    Custom variable name...
                  </SelectItem>
                  {(() => {
                    const groups = new Map<string, StudioCatalogDataOption[]>();
                    for (const opt of dataOptions) {
                      const arr = groups.get(opt.group) || [];
                      arr.push(opt);
                      groups.set(opt.group, arr);
                    }
                    return Array.from(groups.entries()).map(([grpName, items]) => (
                      <SelectGroup key={grpName}>
                        <SelectLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                          {grpName}
                        </SelectLabel>
                        {items.map((opt) => (
                          <SelectItem key={opt.id} value={opt.id} className="text-xs">
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    ));
                  })()}
                </SelectContent>
              </Select>
            )}

            <Input
              value={vis.stateName || ""}
              onChange={(e) =>
                updateVisibility({
                  stateName: e.target.value,
                  storeName: matchedDataOpt?.stateName === e.target.value ? vis.storeName : undefined,
                })
              }
              placeholder="State variable name"
              className="h-7 text-xs font-mono"
            />

            {vis.stateName && onChangePreviewStateValue && (
              <div className="flex items-center justify-between gap-2 rounded border border-border/50 bg-background/40 px-2 py-1">
                <span className="text-[10px] text-muted-foreground truncate">
                  Preview <code className="font-mono">{vis.stateName}</code>:
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  {vis.mode === "state_truthy" || vis.mode === "state_falsy" ? (
                    <button
                      type="button"
                      onClick={() => {
                        const cur = previewStateValues?.[vis.stateName!];
                        onChangePreviewStateValue(vis.stateName!, cur === undefined ? false : !Boolean(cur));
                      }}
                      className="px-1.5 py-0.5 rounded text-[9px] font-mono border border-border/70 bg-background hover:bg-muted cursor-pointer"
                    >
                      {previewStateValues && vis.stateName in previewStateValues
                        ? String(Boolean(previewStateValues[vis.stateName]))
                        : "auto"}
                    </button>
                  ) : (
                    <Input
                      value={
                        previewStateValues && vis.stateName in previewStateValues
                          ? String(previewStateValues[vis.stateName] ?? "")
                          : ""
                      }
                      onChange={(e) =>
                        onChangePreviewStateValue(
                          vis.stateName!,
                          e.target.value === "" ? undefined : e.target.value,
                        )
                      }
                      placeholder="mock val"
                      className="h-5 w-20 text-[10px] font-mono px-1"
                    />
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {(vis.mode === "equals" || vis.mode === "not_equals") && (
          <Input
            value={vis.compareValue || ""}
            onChange={(e) => updateVisibility({ compareValue: e.target.value })}
            placeholder="Expected value (e.g. admin or true)"
            className="h-7 text-xs"
          />
        )}

        {vis.mode === "expression" && (
          <div className="space-y-1.5">
            <Input
              value={vis.expression || ""}
              onChange={(e) => updateVisibility({ expression: e.target.value })}
              placeholder="e.g. count > 0"
              className="h-7 text-xs font-mono"
            />
            {catalog && catalog.routeParams.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {catalog.routeParams.map((rp) => {
                  const snippet =
                    rp.source === "query"
                      ? `routeSearchParams?.get("${rp.key}")`
                      : `routeParams?.${rp.key}`;
                  return (
                    <button
                      key={`${rp.source}:${rp.key}`}
                      type="button"
                      onClick={() => updateVisibility({ expression: snippet })}
                      className="px-1.5 py-0.5 rounded text-[9px] font-mono border border-border/60 bg-background/60 text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      {rp.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Z-Tier */}
      <div className="space-y-1 pt-2 border-t border-border/50">
        <Label className="text-[11px]">Stack Tier</Label>
        <InspectorSelect
          value={selectedNode.stackTier || "flow"}
          onValueChange={(val) =>
            onUpdateNode(selectedNode.id, {
              stackTier: val as StackTier,
            })
          }
          options={[
            { value: "flow", label: "Flow (z-0)" },
            { value: "elevated", label: "Elevated (z-10)" },
            { value: "sticky", label: "Sticky (z-30)" },
            { value: "overlay", label: "Overlay (z-50)" },
          ]}
        />
      </div>
    </div>
  );
}
