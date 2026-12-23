"use client";

import React, { useMemo } from "react";
import { Anchor, ExternalLink, Plus, Trash2 } from "lucide-react";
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
  getHookCatalogEntry,
  type BackendNode,
  type Endpoint,
  type HookItem,
  type HookScope,
  type UIEventItem,
  type WebAppZone,
} from "@workspace/canvas";
import { cn } from "@workspace/ui/lib/utils";
import type {
  AvailablePath,
  FrontendActionStepDraft,
  FrontendFieldSource,
  FrontendTransformBinding,
} from "./types";
import type { ComboboxOption } from "./ActionFlowCombobox";
import { FrontendFieldSourceInput } from "./FrontendFieldSourceInput";

const LOCAL_SECTION_HOOK_PREFIX = "local:section:";
const LOCAL_PAGE_HOOK_PREFIX = "local:page:";

type HookSourceKind = "app" | "zone" | "section" | "page";

interface HookSourceOption {
  id: string;
  label: string;
  scope: HookSourceKind;
  scopeLabel: string;
  hooks: HookItem[];
  node?: BackendNode;
  sectionId?: string;
  pageNodeId?: string;
}

function getHookNodeScope(node: BackendNode): HookScope {
  if (node.data?.scope === "app") return "app";
  return "zone";
}

function getHookScopeBadgeClass(scope?: string): string {
  if (scope === "app") {
    return "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400";
  }
  if (scope === "section") {
    return "border-violet-500/40 bg-violet-500/10 text-violet-600 dark:text-violet-400";
  }
  if (scope === "page") {
    return "border-cyan-500/40 bg-cyan-500/10 text-cyan-600 dark:text-cyan-400";
  }
  return "border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-400";
}

function getHookScopeLabel(node: BackendNode, allNodes: BackendNode[]): string {
  const scope = getHookNodeScope(node);
  if (scope === "app") return "APP";
  const webApp = allNodes.find(
    (n) => n.id === node.data?.targetWebAppId && n.type === "webApp",
  );
  const zones: WebAppZone[] = webApp?.data?.zones ?? [];
  const zone = zones.find((z) => z.id === node.data?.zoneId);
  return zone ? `ZONE: ${zone.name.toUpperCase()}` : "ZONE";
}

function getDefaultSetterName(hook: HookItem): string {
  if (hook.setterName?.trim()) return hook.setterName.trim();
  const base = (hook.name || "state").trim();
  return `set${base.charAt(0).toUpperCase()}${base.slice(1)}`;
}

function getDefaultCallMode(hook: HookItem): "setter" | "dispatch" | "call" {
  if (hook.hookType === "useState") return "setter";
  if (hook.hookType === "useReducer") return "dispatch";
  return "call";
}

function getLiteralPlaceholderForType(valueType?: string): string {
  const t = (valueType || "").trim();
  const lower = t.toLowerCase();
  if (!t) return "Static value...";
  if (t.endsWith("[]") || lower === "array" || lower.startsWith("array<")) {
    return "e.g. [] or JSON array";
  }
  if (lower === "boolean") return "true or false";
  if (lower === "number") return "e.g. 0";
  if (lower === "object" || lower.startsWith("record<")) {
    return "e.g. {} or JSON object";
  }
  return `Value (${t})...`;
}

function getLiteralTypeWarning(
  source: FrontendFieldSource | undefined,
  valueType?: string,
): string | null {
  if (!source || source.kind !== "literal" || !valueType) return null;
  const raw = (source.value ?? "").trim();
  if (!raw) return null;
  const t = valueType.trim();
  const lower = t.toLowerCase();

  if (lower === "number" && Number.isNaN(Number(raw))) {
    return `Expected a number for "${t}".`;
  }
  if (lower === "boolean" && raw !== "true" && raw !== "false") {
    return `Expected "true" or "false" for "${t}".`;
  }
  if (t.endsWith("[]") || lower === "array" || lower.startsWith("array<")) {
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return `Expected a JSON array for "${t}".`;
      }
    } catch {
      return `Expected a valid JSON array for "${t}".`;
    }
  }
  if (lower === "object" || lower.startsWith("record<")) {
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return `Expected a JSON object for "${t}".`;
      }
    } catch {
      return `Expected a valid JSON object for "${t}".`;
    }
  }
  return null;
}

export interface HookCallStepProps {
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

export const HookCallStep: React.FC<HookCallStepProps> = ({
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
  const edges = useBackendCanvasStore((s) => s.edges);
  const setActiveConfigItem = useBackendCanvasStore((s) => s.setActiveConfigItem);

  const currentPageNode = useMemo(
    () => (webPageNodeId ? allNodes.find((n) => n.id === webPageNodeId) : undefined),
    [allNodes, webPageNodeId],
  );

  // Build unified hook source list:
  // 1. Section-local hooks (from the section owning this action, or all sections if no actionId)
  // 2. Page-local hooks (from page.data.localHooks)
  // 3. Accessible App/Zone HookNodes (strict scope filtering matching Render State)
  const hookSources: HookSourceOption[] = useMemo(() => {
    const sources: HookSourceOption[] = [];

    if (currentPageNode && currentPageNode.type === "webPage") {
      const sections = Array.isArray(currentPageNode.data?.sections)
        ? currentPageNode.data.sections
        : [];
      const owningSections = actionId
        ? sections.filter((s) => (s.actions || []).some((a) => a.id === actionId))
        : sections;
      const targetSections = owningSections.length > 0 ? owningSections : sections;

      targetSections.forEach((sec) => {
        const localHooks: HookItem[] = Array.isArray(sec.localHooks)
          ? sec.localHooks
          : [];
        if (localHooks.length === 0) return;
        sources.push({
          id: `${LOCAL_SECTION_HOOK_PREFIX}${sec.id}`,
          label:
            targetSections.length === 1
              ? `${sec.name || "Section"} Hooks`
              : `${sec.name || "Section"} (Local)`,
          scope: "section",
          scopeLabel: "SECTION",
          hooks: localHooks,
          sectionId: sec.id,
          pageNodeId: currentPageNode.id,
        });
      });

      const pageLocalHooks: HookItem[] = Array.isArray(currentPageNode.data?.localHooks)
        ? currentPageNode.data.localHooks
        : [];
      if (pageLocalHooks.length > 0) {
        sources.push({
          id: `${LOCAL_PAGE_HOOK_PREFIX}${currentPageNode.id}`,
          label: "Page Hooks (Local)",
          scope: "page",
          scopeLabel: "PAGE",
          hooks: pageLocalHooks,
          pageNodeId: currentPageNode.id,
        });
      }
    }

    const incomingWebAppEdge = webPageNodeId
      ? edges.find((e) => {
          const isSource = e.source === webPageNodeId;
          const isTarget = e.target === webPageNodeId;
          if (!isSource && !isTarget) return false;
          const otherId = isSource ? e.target : e.source;
          const otherNode = allNodes.find((n) => n.id === otherId);
          return otherNode?.type === "webApp";
        })
      : undefined;

    const connectedWebAppId = incomingWebAppEdge
      ? incomingWebAppEdge.source === webPageNodeId
        ? incomingWebAppEdge.target
        : incomingWebAppEdge.source
      : null;

    const connectedWebAppNode = connectedWebAppId
      ? allNodes.find((n) => n.id === connectedWebAppId && n.type === "webApp")
      : null;

    const connectedZoneHandle =
      connectedWebAppNode && incomingWebAppEdge
        ? incomingWebAppEdge.source === connectedWebAppNode.id
          ? incomingWebAppEdge.sourceHandle
          : incomingWebAppEdge.targetHandle
        : null;

    const connectedZoneId =
      connectedWebAppNode?.data?.zones?.find(
        (z: WebAppZone) => z.handleId === connectedZoneHandle,
      )?.id ??
      (connectedZoneHandle === "public-in"
        ? "zone-public"
        : connectedZoneHandle === "private-in"
          ? "zone-private"
          : currentPageNode?.data?.zoneId ?? null);

    const sharedNodes = allNodes
      .filter((n) => {
        if (n.type !== "hook") return false;
        if (!webPageNodeId) return true;
        const scope = getHookNodeScope(n);
        const matchesWebApp =
          !n.data?.targetWebAppId ||
          !connectedWebAppId ||
          n.data.targetWebAppId === connectedWebAppId;
        if (scope === "app") return matchesWebApp;
        if (!matchesWebApp) return false;
        if (!n.data?.zoneId) return false;
        return Boolean(connectedZoneId && n.data.zoneId === connectedZoneId);
      })
      .sort((a, b) => {
        const pri = (n: BackendNode) => (getHookNodeScope(n) === "zone" ? 2 : 1);
        const diff = pri(b) - pri(a);
        if (diff !== 0) return diff;
        return String(a.data?.label || "").localeCompare(
          String(b.data?.label || ""),
        );
      });

    sharedNodes.forEach((hn) => {
      const scope = getHookNodeScope(hn);
      sources.push({
        id: hn.id,
        label: hn.data?.label || (scope === "app" ? "App Hooks" : "Zone Hooks"),
        scope,
        scopeLabel: getHookScopeLabel(hn, allNodes),
        hooks: Array.isArray(hn.data?.reactHooks) ? hn.data.reactHooks : [],
        node: hn,
      });
    });

    return sources;
  }, [allNodes, edges, webPageNodeId, actionId, currentPageNode]);

  const selectedHookSource = useMemo(
    () => hookSources.find((s) => s.id === draft.hookNodeId),
    [hookSources, draft.hookNodeId],
  );

  const hookItems: HookItem[] = useMemo(
    () => selectedHookSource?.hooks ?? [],
    [selectedHookSource],
  );

  const selectedHook = useMemo(
    () => hookItems.find((h) => h.id === draft.hookId),
    [hookItems, draft.hookId],
  );

  const isLocalSource =
    selectedHookSource?.scope === "section" ||
    selectedHookSource?.scope === "page";

  // For useState / useReducer hooks, always enforce the canonical invocation mode
  // and read the configured setterName straight from the hook definition.
  const isUseState = selectedHook?.hookType === "useState";
  const isUseReducer = selectedHook?.hookType === "useReducer";
  const resolvedSetterName = selectedHook
    ? getDefaultSetterName(selectedHook)
    : draft.hookSetterName || "setValue";
  const callMode: "setter" | "dispatch" | "call" = selectedHook
    ? getDefaultCallMode(selectedHook)
    : draft.hookCallMode || "call";
  const literalTypeWarning =
    callMode === "setter"
      ? getLiteralTypeWarning(draft.hookValueSource, selectedHook?.valueType)
      : null;

  const handleSelectHookSource = (sourceId: string) => {
    const source = hookSources.find((s) => s.id === sourceId);
    if (!source) return;
    const first = source.hooks[0];
    if (first) {
      handleSelectHookItem(source, first);
      return;
    }
    onChange({
      ...draft,
      hookNodeId: source.id,
      hookId: undefined,
      hookName: undefined,
      hookScope:
        source.scope === "app" || source.scope === "zone"
          ? source.scope
          : undefined,
      hookType: undefined,
      hookCallMode: "call",
      hookSetterName: undefined,
      hookActionName: undefined,
      hookBindings: [],
    });
  };

  const handleSelectHookItem = (source: HookSourceOption, hook: HookItem) => {
    const mode = getDefaultCallMode(hook);
    const bindings: FrontendTransformBinding[] =
      mode === "call" && Array.isArray(hook.inputParams)
        ? hook.inputParams.map((p) => ({
            argName: p.name,
            source: { kind: "literal", value: p.defaultValue ?? "" },
          }))
        : [];
    const firstAction =
      mode === "dispatch" && Array.isArray(hook.actions) && hook.actions.length > 0
        ? hook.actions[0]?.name
        : undefined;

    onChange({
      ...draft,
      hookNodeId: source.id,
      hookId: hook.id,
      hookName: hook.name,
      hookScope:
        source.scope === "app" || source.scope === "zone"
          ? source.scope
          : undefined,
      hookType: hook.hookType,
      hookCallMode: mode,
      hookSetterName: mode === "setter" ? getDefaultSetterName(hook) : undefined,
      hookActionName: firstAction,
      hookValueSource:
        mode === "setter" || mode === "dispatch"
          ? draft.hookValueSource ?? { kind: "literal", value: "" }
          : undefined,
      hookBindings: bindings,
    });
  };

  const updateBinding = (index: number, source: FrontendFieldSource) => {
    const next = [...(draft.hookBindings || [])];
    const current = next[index];
    if (!current) return;
    next[index] = { ...current, source };
    onChange({ ...draft, hookBindings: next });
  };

  const addCustomBinding = () => {
    const next: FrontendTransformBinding[] = [
      ...(draft.hookBindings || []),
      {
        argName: `arg${(draft.hookBindings?.length || 0) + 1}`,
        source: { kind: "literal", value: "" },
      },
    ];
    onChange({ ...draft, hookBindings: next });
  };

  const removeBinding = (index: number) => {
    const next = (draft.hookBindings || []).filter((_, i) => i !== index);
    onChange({ ...draft, hookBindings: next });
  };

  return (
    <div className="space-y-3">
      {/* Hook Source Picker */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label className="text-[11px] font-medium flex items-center gap-1.5">
            <Anchor size={11} className="text-sky-500" />
            Hook Source
          </Label>
          {selectedHookSource && (
            <button
              type="button"
              onClick={() => {
                if (selectedHookSource.scope === "section" && selectedHookSource.sectionId && selectedHookSource.pageNodeId) {
                  setActiveConfigItem({
                    id: selectedHookSource.sectionId,
                    nodeId: selectedHookSource.pageNodeId,
                    type: "pageSection",
                    initialTab: "hooks",
                  });
                } else if (selectedHookSource.scope === "page" && selectedHookSource.pageNodeId) {
                  setActiveConfigItem({
                    id: selectedHookSource.pageNodeId,
                    nodeId: selectedHookSource.pageNodeId,
                    type: "webPage",
                  });
                } else if (selectedHookSource.node) {
                  setActiveConfigItem({
                    id: selectedHookSource.node.id,
                    nodeId: selectedHookSource.node.id,
                    type: "hook",
                  });
                }
              }}
              className="flex items-center gap-1 text-[10px] text-sky-500 hover:underline cursor-pointer"
            >
              <span>
                {selectedHookSource.scope === "section"
                  ? "Open Section Hooks"
                  : selectedHookSource.scope === "page"
                    ? "Open Page Hooks"
                    : "Open Hook Node"}
              </span>
              <ExternalLink size={10} />
            </button>
          )}
        </div>

        {hookSources.length === 0 ? (
          <div className="p-2.5 rounded-md border border-dashed border-border/60 bg-muted/20 text-[11px] text-muted-foreground">
            No accessible hooks for this page. Add a local hook in the section&apos;s Hooks tab, page config, or connect an App/Zone Hook node.
          </div>
        ) : (
          <Select
            value={draft.hookNodeId || ""}
            onValueChange={handleSelectHookSource}
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue placeholder="Select a hook source..." />
            </SelectTrigger>
            <SelectContent>
              {hookSources.map((src) => (
                <SelectItem key={src.id} value={src.id} className="text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        "px-1.5 py-0 rounded text-[9px] font-mono uppercase border",
                        getHookScopeBadgeClass(src.scope),
                      )}
                    >
                      {src.scopeLabel}
                    </span>
                    <span>{src.label}</span>
                    <span className="text-[10px] font-mono text-muted-foreground">
                      ({src.hooks.length})
                    </span>
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {/* Hook Item Picker */}
      {selectedHookSource && (
        <div className="space-y-1.5">
          <Label className="text-[11px] font-medium">Hook / Function</Label>
          {hookItems.length === 0 ? (
            <div className="p-2 rounded-md border border-dashed border-border/60 bg-muted/20 text-[11px] text-muted-foreground">
              No hooks defined here yet.
            </div>
          ) : (
            <Select
              value={draft.hookId || ""}
              onValueChange={(hookId) => {
                const hook = hookItems.find((h) => h.id === hookId);
                if (hook) handleSelectHookItem(selectedHookSource, hook);
              }}
            >
              <SelectTrigger className="h-8 text-xs font-mono">
                <SelectValue placeholder="Select a hook..." />
              </SelectTrigger>
              <SelectContent>
                {hookItems.map((h) => {
                  const entry = getHookCatalogEntry(h.hookType);
                  return (
                    <SelectItem key={h.id} value={h.id} className="text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-mono">{h.name}</span>
                        <Badge
                          variant="secondary"
                          className="h-4 px-1 text-[9px] font-mono font-normal"
                        >
                          {entry.type === "custom" ? "custom" : entry.label}
                        </Badge>
                        {h.valueType && (
                          <span className="text-[10px] font-mono text-muted-foreground">
                            {h.valueType}
                          </span>
                        )}
                      </div>
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          )}
        </div>
      )}

      {/* Call Mode + Config */}
      {selectedHook && (
        <>
          {isUseState ? (
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <Label className="text-[10px] text-muted-foreground">
                  {isLocalSource ? "Setter (local useState)" : "Setter (from Hook Node)"}
                </Label>
                {selectedHook.valueType && (
                  <Badge
                    variant="outline"
                    className="h-4 px-1.5 text-[9px] font-mono font-normal border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                  >
                    {selectedHook.valueType}
                  </Badge>
                )}
              </div>
              <div
                className="h-7 px-2.5 rounded-md border border-border/60 bg-muted/30 flex items-center justify-between text-xs font-mono text-foreground"
                title={
                  isLocalSource
                    ? "Configured in the local Hooks tab — edit it there to rename this setter"
                    : "Configured on the Hook Node — edit the Hook Node to rename this setter"
                }
              >
                <span>{resolvedSetterName}(…)</span>
                <span className="text-[9px] font-sans text-muted-foreground">
                  State Setter
                </span>
              </div>
            </div>
          ) : isUseReducer ? (
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">
                Reducer Action Type
              </Label>
              {Array.isArray(selectedHook.actions) &&
              selectedHook.actions.length > 0 ? (
                <Select
                  value={draft.hookActionName || ""}
                  onValueChange={(val) =>
                    onChange({ ...draft, hookActionName: val, hookCallMode: "dispatch" })
                  }
                >
                  <SelectTrigger className="h-7 text-xs font-mono">
                    <SelectValue placeholder="Select action..." />
                  </SelectTrigger>
                  <SelectContent>
                    {selectedHook.actions.map((act) => (
                      <SelectItem
                        key={act.id}
                        value={act.name}
                        className="text-xs font-mono"
                      >
                        {act.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  value={draft.hookActionName || ""}
                  onChange={(e) =>
                    onChange({
                      ...draft,
                      hookActionName: e.target.value,
                      hookCallMode: "dispatch",
                    })
                  }
                  placeholder="RESET"
                  className="h-7 text-xs font-mono"
                />
              )}
            </div>
          ) : (
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">
                Output Variable (optional)
              </Label>
              <Input
                value={draft.outputVariable || ""}
                onChange={(e) =>
                  onChange({ ...draft, outputVariable: e.target.value })
                }
                placeholder="hookResult"
                className="h-7 text-xs font-mono"
              />
            </div>
          )}

          {/* Setter / Dispatch Value */}
          {(callMode === "setter" || callMode === "dispatch") && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-[10px] text-muted-foreground">
                  {callMode === "setter" ? "New Value" : "Payload (optional)"}
                </Label>
                {callMode === "setter" && selectedHook.valueType && (
                  <span className="text-[9px] font-mono text-muted-foreground">
                    Expected: {selectedHook.valueType}
                  </span>
                )}
              </div>
              <FrontendFieldSourceInput
                source={draft.hookValueSource ?? { kind: "literal", value: "" }}
                onChange={(src) =>
                  onChange({
                    ...draft,
                    hookCallMode: callMode,
                    ...(isUseState ? { hookSetterName: resolvedSetterName } : {}),
                    hookValueSource: src,
                  })
                }
                allSteps={allSteps}
                stepIndex={stepIndex}
                allNodes={allNodes}
                endpoints={endpoints}
                webPageNodeId={webPageNodeId}
                actionId={actionId}
                incomingPaths={incomingPaths}
                isItemScoped={isItemScoped}
                itemKeyField={itemKeyField}
                itemSourceStateName={itemSourceStateName}
                itemPropSuggestions={itemPropSuggestions}
                literalPlaceholder={
                  callMode === "setter"
                    ? getLiteralPlaceholderForType(selectedHook.valueType)
                    : "Static value..."
                }
              />
              {literalTypeWarning && (
                <p className="text-[10px] text-amber-500">
                  {literalTypeWarning}
                </p>
              )}
              {stepIndex === 0 && (
                <p className="text-[10px] text-muted-foreground/80">
                  Add a step above this one (e.g. Request, Transformer, or Variable) to bind its output here.
                </p>
              )}
            </div>
          )}

          {/* Function Call Arguments */}
          {callMode === "call" && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-[10px] text-muted-foreground">
                  Arguments
                </Label>
                <button
                  type="button"
                  onClick={addCustomBinding}
                  className="flex items-center gap-1 text-[10px] text-sky-500 hover:underline cursor-pointer"
                >
                  <Plus size={10} />
                  Add Arg
                </button>
              </div>
              {(draft.hookBindings || []).length === 0 ? (
                <div className="text-[10px] text-muted-foreground italic">
                  No arguments configured (calls {selectedHook.name}()).
                </div>
              ) : (
                <div className="space-y-2">
                  {(draft.hookBindings || []).map((b, idx) => {
                    const matchedParamType = selectedHook.inputParams?.find(
                      (p) => p.name === b.argName,
                    )?.type;
                    return (
                    <div
                      key={`${b.argName}-${idx}`}
                      className="p-2 rounded-md border border-border/50 bg-muted/15 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Input
                            value={b.argName}
                            onChange={(e) => {
                              const next = [...(draft.hookBindings || [])];
                              next[idx] = { ...b, argName: e.target.value };
                              onChange({ ...draft, hookBindings: next });
                            }}
                            className="h-6 text-[11px] font-mono w-32"
                          />
                          {matchedParamType && (
                            <span className="text-[9px] font-mono text-muted-foreground">
                              {matchedParamType}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeBinding(idx)}
                          className="p-0.5 text-muted-foreground hover:text-destructive cursor-pointer"
                          title="Remove argument"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                      <FrontendFieldSourceInput
                        source={b.source ?? { kind: "literal", value: "" }}
                        onChange={(src) => updateBinding(idx, src)}
                        allSteps={allSteps}
                        stepIndex={stepIndex}
                        allNodes={allNodes}
                        endpoints={endpoints}
                        webPageNodeId={webPageNodeId}
                        actionId={actionId}
                        incomingPaths={incomingPaths}
                        isItemScoped={isItemScoped}
                        itemKeyField={itemKeyField}
                        itemSourceStateName={itemSourceStateName}
                        itemPropSuggestions={itemPropSuggestions}
                      />
                    </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
