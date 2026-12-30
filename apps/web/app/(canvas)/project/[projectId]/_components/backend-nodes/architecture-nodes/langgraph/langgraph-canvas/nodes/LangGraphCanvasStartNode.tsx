import React, { useState, useCallback, useEffect, useMemo } from "react";
import { NodeProps, Handle, Position } from "@xyflow/react";
import {
  Zap,
  Plus,
  Trash2,
  ChevronDown,
  Sparkles,
  ArrowRight,
  Play,
  Check,
  CheckCircle2,
  RefreshCw,
  Key,
  Layers,
  Globe,
} from "lucide-react";
import {
  type StartNode,
  type LangGraphInputChannel,
  type LangGraphStateChannel,
  type LangGraphCustomReducer,
  type StartNodeSuggestedParam,
  type CustomTypeItem,
  resolveInputTransition,
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { Button } from "@workspace/ui/components/button";
import { LocalInput } from "../../../common";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { cn } from "@workspace/ui/lib/utils";
import {
  StudioNodeCard,
  StudioNodeHeader,
  useStudioInspector,
} from "./shared/StudioNodePrimitives";
import {
  resolveChannelReducerInfo,
  isValuelessAction,
  collectLangGraphAvailableTypes,
} from "../components/inspector/state-inspector/constants";

type InputChannelType = LangGraphInputChannel["type"];

const INPUT_CHANNEL_TYPES: readonly InputChannelType[] = [
  "string",
  "messages",
  "number",
  "boolean",
  "object",
  "array",
];

function isInputChannelType(val: string): val is InputChannelType {
  return (
    val === "string" ||
    val === "messages" ||
    val === "number" ||
    val === "boolean" ||
    val === "object" ||
    val === "array"
  );
}

const TYPE_COLORS: Record<InputChannelType, string> = {
  string:
    "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/30",
  messages: "text-primary bg-primary/10 border-primary/30",
  number:
    "text-blue-600 dark:text-blue-400 bg-blue-500/10 border-blue-500/30",
  boolean:
    "text-rose-600 dark:text-rose-400 bg-rose-500/10 border-rose-500/30",
  object:
    "text-purple-600 dark:text-purple-400 bg-purple-500/10 border-purple-500/30",
  array:
    "text-orange-600 dark:text-orange-400 bg-orange-500/10 border-orange-500/30",
};

const CALLER_BADGE_COLORS: Record<string, string> = {
  GET: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30",
  POST: "bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30",
  PUT: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30",
  PATCH: "bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/30",
  DELETE: "bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30",
  EVENT: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30",
  WS: "bg-violet-500/15 text-violet-600 dark:text-violet-400 border-violet-500/30",
};

function resolveMessageRole(
  ch: LangGraphInputChannel,
  suggestion?: StartNodeSuggestedParam,
): "human" | "system" | "ai" | "bulk" | undefined {
  if (suggestion?.messageRole) return suggestion.messageRole;
  const desc = ch.description || "";
  if (desc.includes("(SystemMessage)")) return "system";
  if (desc.includes("(AIMessage)")) return "ai";
  if (desc.includes("(HumanMessage)")) return "human";
  if (desc.startsWith("Bulk messages array")) return "bulk";
  return undefined;
}

function getRoleHint(
  ch: LangGraphInputChannel,
  transition: ReturnType<typeof resolveInputTransition>,
  suggestion?: StartNodeSuggestedParam,
): { label: string; className: string } | null {
  const msgRole = resolveMessageRole(ch, suggestion);
  if (msgRole === "system") {
    return {
      label: "SystemMsg",
      className:
        "text-purple-600 dark:text-purple-400 bg-purple-500/10 border-purple-500/30",
    };
  }
  if (msgRole === "ai") {
    return {
      label: "AIMsg",
      className:
        "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/30",
    };
  }
  if (msgRole === "bulk") {
    return {
      label: "Messages[]",
      className:
        "text-sky-600 dark:text-sky-400 bg-sky-500/10 border-sky-500/30",
    };
  }
  if (transition === "as_human_message") {
    return {
      label: "HumanMsg",
      className:
        "text-sky-600 dark:text-sky-400 bg-sky-500/10 border-sky-500/30",
    };
  }
  if (transition === "transformer") {
    return {
      label: ch.transformerRef ? `⚡ ${ch.transformerRef}` : "⚡ txfm",
      className:
        "text-purple-600 dark:text-purple-400 bg-purple-500/10 border-purple-500/30",
    };
  }
  return null;
}

function getStateTargetsForInput(ch: LangGraphInputChannel): string[] {
  if (!ch.stateChannelKey) return [];
  return ch.stateChannelKey
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function doesInputFeedState(
  ch: LangGraphInputChannel,
  stateKey: string,
): boolean {
  const targets = getStateTargetsForInput(ch);
  if (targets.length > 0) {
    return targets.includes(stateKey);
  }
  return ch.key === stateKey;
}

// ─── Read-only Incoming Field → Select State Row ──────────────────────────────
interface MappingRowProps {
  ch: LangGraphInputChannel;
  idx: number;
  suggestion?: StartNodeSuggestedParam;
  stateChannels: LangGraphStateChannel[];
  customReducers: LangGraphCustomReducer[];
  availableCustomTypes: CustomTypeItem[];
  onUpdate: (idx: number, changes: Partial<LangGraphInputChannel>) => void;
  onDelete: (idx: number) => void;
}

function IncomingMappingRow({
  ch,
  idx,
  suggestion,
  stateChannels,
  customReducers,
  availableCustomTypes,
  onUpdate,
  onDelete,
}: MappingRowProps) {
  const [isEditingCustom, setIsEditingCustom] = useState(false);
  const typeColor = TYPE_COLORS[ch.type] || TYPE_COLORS.string;
  const validStateChannels = stateChannels.filter((sc) => Boolean(sc.key?.trim()));
  const targetKeys = getStateTargetsForInput(ch);
  const primaryTargetKey = targetKeys[0];
  const primaryTargetChannel = stateChannels.find(
    (sc) => sc.key === primaryTargetKey,
  );
  const reducerInfo = resolveChannelReducerInfo(
    primaryTargetChannel,
    customReducers,
    availableCustomTypes,
  );
  const selectedReducerAction = ch.reducerAction || "default";
  const resolvedTransition = resolveInputTransition(ch, primaryTargetChannel);
  const roleHint = getRoleHint(ch, resolvedTransition, suggestion);
  const isCustom = ch.source === "custom";
  const fieldLabel = suggestion?.sourceAccessor || ch.key || "unnamed";

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  if (isCustom && isEditingCustom) {
    return (
      <div
        className="flex items-center gap-1 px-2.5 py-1.5 bg-secondary/40 border-b border-border/40 nodrag nokey nowheel nopan"
        onClick={stop}
        onPointerDown={stop}
        onKeyDown={(e) => {
          if (e.key === "Backspace" || e.key === "Delete") {
            e.stopPropagation();
            e.nativeEvent?.stopImmediatePropagation?.();
          }
          if (e.key === "Enter" || e.key === "Escape") {
            setIsEditingCustom(false);
          }
        }}
      >
        <LocalInput
          className="h-6 text-[10px] font-mono bg-background flex-1 nodrag nokey"
          value={ch.key}
          autoFocus
          onChange={(e) => onUpdate(idx, { key: e.target.value })}
          placeholder="custom_var"
        />
        <Select
          value={ch.type}
          onValueChange={(v) => {
            if (isInputChannelType(v)) onUpdate(idx, { type: v });
          }}
        >
          <SelectTrigger className="h-6 w-[68px] text-[9px] font-mono bg-background nodrag">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {INPUT_CHANNEL_TYPES.map((t) => (
              <SelectItem key={t} value={t} className="text-xs font-mono">
                {t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6 text-emerald-500 shrink-0 nodrag"
          onClick={(e) => {
            stop(e);
            setIsEditingCustom(false);
          }}
          title="Done"
        >
          <Check className="w-3 h-3" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6 text-muted-foreground hover:text-destructive shrink-0 nodrag"
          onClick={(e) => {
            stop(e);
            onDelete(idx);
          }}
          title="Delete custom input"
        >
          <Trash2 className="w-3 h-3" />
        </Button>
      </div>
    );
  }

  return (
    <div
      className="flex flex-col gap-1 px-2.5 py-1.5 border-b border-border/25 last:border-b-0 hover:bg-secondary/20 transition-colors group/row nodrag"
      onPointerDown={stop}
    >
      <div className="flex items-center gap-1.5">
        {/* Left: Uneditable Incoming Field Name */}
        <div
          className={cn(
            "flex items-center gap-1.5 min-w-0 flex-1",
            isCustom && "cursor-pointer",
          )}
          onClick={
            isCustom
              ? (e) => {
                  stop(e);
                  setIsEditingCustom(true);
                }
              : undefined
          }
          title={
            isCustom
              ? "Custom variable (click to rename)"
              : `Incoming field: ${fieldLabel} (configured in Pipeline Step Editor)`
          }
        >
          <span
            className={cn(
              "text-[7px] font-mono font-bold px-1 py-0.5 rounded border shrink-0 uppercase leading-none",
              typeColor,
            )}
          >
            {ch.type.slice(0, 3)}
          </span>
          <span className="text-[10px] font-mono font-medium text-foreground truncate select-text">
            {fieldLabel}
            {ch.required && (
              <span className="text-rose-500 ml-0.5 text-[8px]">*</span>
            )}
          </span>
          {roleHint && (
            <span
              className={cn(
                "text-[7px] font-mono px-1 py-0.2 rounded border shrink-0 leading-tight",
                roleHint.className,
              )}
            >
              {roleHint.label}
            </span>
          )}
        </div>

        <ArrowRight className="w-2.5 h-2.5 text-muted-foreground/70 shrink-0" />

        {/* Right: Select State Variable */}
        <div
          className="w-[128px] shrink-0 nodrag"
          onClick={stop}
          onPointerDown={stop}
        >
          {targetKeys.length > 1 ? (
            <div
              className="h-6 px-2 rounded border border-blue-500/25 bg-blue-500/10 text-blue-600 dark:text-blue-400 text-[9px] font-mono font-semibold flex items-center truncate"
              title={targetKeys.map((k) => `state.${k}`).join(", ")}
            >
              {targetKeys.map((k) => `state.${k}`).join(", ")}
            </div>
          ) : (
            <Select
              value={primaryTargetKey || "__none__"}
              onValueChange={(v) =>
                onUpdate(idx, {
                  stateChannelKey: v === "__none__" ? undefined : v,
                  reducerAction: undefined,
                })
              }
            >
              <SelectTrigger
                className={cn(
                  "h-6 text-[9.5px] font-mono font-semibold px-2 nodrag",
                  primaryTargetKey === "configurable.thread_id"
                    ? "bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300"
                    : "bg-blue-500/10 border-blue-500/25 text-blue-600 dark:text-blue-400",
                )}
              >
                <SelectValue placeholder="select state" />
              </SelectTrigger>
              <SelectContent className="font-mono text-xs">
                <SelectItem
                  value="__none__"
                  className="text-xs text-muted-foreground"
                >
                  — unmapped —
                </SelectItem>
                <SelectItem
                  value="configurable.thread_id"
                  className="text-xs font-mono text-amber-600 dark:text-amber-300"
                >
                  configurable.thread_id
                </SelectItem>
                {validStateChannels.map((sc) => (
                  <SelectItem
                    key={sc.key}
                    value={sc.key}
                    className="text-xs font-mono"
                  >
                    state.{sc.key}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>

        {isCustom && (
          <Button
            variant="ghost"
            size="icon"
            className="h-4 w-4 text-muted-foreground hover:text-destructive opacity-0 group-hover/row:opacity-100 transition-opacity shrink-0 nodrag"
            onMouseDown={(e) => {
              stop(e);
              onDelete(idx);
            }}
            title="Delete custom input"
          >
            <Trash2 className="w-2.5 h-2.5" />
          </Button>
        )}
      </div>

      {/* Sub-row: Target State Reducer & Action */}
      {reducerInfo && (
        <div
          className="flex items-center justify-between gap-1.5 pl-4 text-[9px] font-mono nodrag"
          onClick={stop}
          onPointerDown={stop}
        >
          <span
            className={cn(
              "inline-flex items-center gap-1 px-1.5 py-0.5 rounded border truncate max-w-[155px]",
              reducerInfo.isCustom
                ? "border-violet-500/30 bg-violet-500/10 text-violet-600 dark:text-violet-400"
                : "border-emerald-500/25 bg-emerald-500/5 text-emerald-600 dark:text-emerald-400",
            )}
            title={`Reducer configured on state.${primaryTargetKey}: ${reducerInfo.reducerName}`}
          >
            <Zap className="w-2 h-2 shrink-0" />
            <span className="truncate">{reducerInfo.reducerName}</span>
          </span>

          <Select
            value={selectedReducerAction}
            onValueChange={(v) =>
              onUpdate(idx, {
                reducerAction: v === "default" ? undefined : v,
              })
            }
          >
            <SelectTrigger
              className={cn(
                "h-5 w-[128px] text-[9px] font-mono px-1.5 shrink-0 nodrag",
                selectedReducerAction !== "default"
                  ? isValuelessAction(selectedReducerAction)
                    ? "bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400 font-semibold"
                    : "bg-violet-500/10 border-violet-500/30 text-violet-600 dark:text-violet-400 font-semibold"
                  : "bg-secondary/50 border-border/50 text-muted-foreground",
              )}
              title="Select reducer action to dispatch on invoke"
            >
              <SelectValue placeholder="action" />
            </SelectTrigger>
            <SelectContent className="font-mono text-xs">
              {reducerInfo.actions.map((act) => (
                <SelectItem
                  key={act.action}
                  value={act.action}
                  className="text-xs font-mono"
                >
                  ⚡ {act.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────
export const LangGraphCanvasStartNode = ({
  id,
  data,
  selected,
}: NodeProps<StartNode>) => {
  const openInspector = useStudioInspector();
  const allChannels = data.inputChannels || [];
  const stateChannels = data.stateChannels || [];
  const customReducers = data.customReducers || [];
  const backendNodes = useBackendCanvasStore((s) => s.nodes);
  const availableCustomTypes = useMemo(
    () => collectLangGraphAvailableTypes([], backendNodes),
    [backendNodes],
  );
  const suggestedParams = data.suggestedParams;
  const connectedCallers = data.connectedCallers || [];
  const [collapsed, setCollapsed] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [selectedCallerId, setSelectedCallerId] = useState<string>(
    () => connectedCallers[0]?.id || "__all__",
  );

  // Keep selectedCallerId valid when callers are added/removed
  useEffect(() => {
    if (connectedCallers.length === 0) {
      setSelectedCallerId("__all__");
      return;
    }
    if (
      selectedCallerId !== "__all__" &&
      !connectedCallers.some((c) => c.id === selectedCallerId)
    ) {
      setSelectedCallerId(connectedCallers[0]!.id);
    } else if (selectedCallerId === "__all__" && connectedCallers.length === 1) {
      setSelectedCallerId(connectedCallers[0]!.id);
    }
  }, [connectedCallers, selectedCallerId]);

  const onAddInputChannel = data.onAddInputChannel;
  const onAddSuggestedChannel = data.onAddSuggestedChannel;
  const onUpdateInputChannel = data.onUpdateInputChannel;
  const onDeleteInputChannel = data.onDeleteInputChannel;
  const onOpenInputsTab = data.onOpenInputsTab;
  const onOpenTestingTab = data.onOpenTestingTab;
  const onOpenStateTab = data.onOpenStateTab;
  const onRefreshInputs = data.onRefreshInputs;

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  const handleRefresh = useCallback(
    async (e: React.MouseEvent) => {
      e.stopPropagation();
      if (!onRefreshInputs) return;
      setIsRefreshing(true);
      try {
        await onRefreshInputs();
      } finally {
        setTimeout(() => setIsRefreshing(false), 450);
      }
    },
    [onRefreshInputs],
  );

  const validStateChannels = useMemo(
    () => stateChannels.filter((sc) => Boolean(sc.key?.trim())),
    [stateChannels],
  );

  const hasCallerContract =
    connectedCallers.length > 0 ||
    (Array.isArray(suggestedParams) && suggestedParams.length > 0);

  // Filter suggestedParams by the selected API endpoint
  const activeSuggestedParams = useMemo(() => {
    const list = suggestedParams || [];
    if (!selectedCallerId || selectedCallerId === "__all__") {
      return list;
    }
    return list.filter((s) => {
      if (s.callerIds && s.callerIds.length > 0) {
        return s.callerIds.includes(selectedCallerId);
      }
      if (s.callerId) {
        return s.callerId === selectedCallerId;
      }
      return true;
    });
  }, [suggestedParams, selectedCallerId]);

  const mappedKeySet = useMemo(
    () =>
      hasCallerContract
        ? new Set(activeSuggestedParams.map((s) => s.key))
        : null,
    [hasCallerContract, activeSuggestedParams],
  );

  const requestVars = useMemo(
    () =>
      allChannels.filter((c) => {
        if (c.source === "custom") return false;
        if (mappedKeySet) return mappedKeySet.has(c.key);
        return true;
      }),
    [allChannels, mappedKeySet],
  );

  const customVars = useMemo(
    () => allChannels.filter((c) => c.source === "custom"),
    [allChannels],
  );

  const visibleChannels = useMemo(
    () => [...requestVars, ...customVars],
    [requestVars, customVars],
  );

  const suggestionByKey = useMemo(() => {
    const map = new Map<string, StartNodeSuggestedParam>();
    for (const s of activeSuggestedParams) {
      if (!map.has(s.key)) map.set(s.key, s);
    }
    return map;
  }, [activeSuggestedParams]);

  const pendingSuggestions = useMemo(
    () =>
      activeSuggestedParams.filter(
        (s) => !allChannels.some((c) => c.key === s.key),
      ),
    [activeSuggestedParams, allChannels],
  );

  const activeCallers = useMemo(() => {
    if (!selectedCallerId || selectedCallerId === "__all__") {
      return connectedCallers;
    }
    return connectedCallers.filter((c) => c.id === selectedCallerId);
  }, [connectedCallers, selectedCallerId]);

  const threadBindings = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ source: string; callerLabel: string }> = [];
    for (const c of activeCallers) {
      if (c.threadIdSource?.trim() && !seen.has(c.threadIdSource.trim())) {
        seen.add(c.threadIdSource.trim());
        list.push({
          source: c.threadIdSource.trim(),
          callerLabel: c.label,
        });
      }
    }
    return list;
  }, [activeCallers]);

  const unmappedStateChannels = useMemo(
    () =>
      validStateChannels.filter(
        (sc) => !visibleChannels.some((ch) => doesInputFeedState(ch, sc.key)),
      ),
    [validStateChannels, visibleChannels],
  );

  const mappedStateCount = validStateChannels.length - unmappedStateChannels.length;

  const globalIdx = (ch: LangGraphInputChannel) =>
    allChannels.findIndex((c) => (c.id && ch.id ? c.id === ch.id : c === ch));

  const handleAddCustom = useCallback(
    (e: React.MouseEvent) => {
      stop(e);
      onAddInputChannel?.();
    },
    [onAddInputChannel],
  );

  const handleAddSuggested = useCallback(
    (e: React.MouseEvent, s: StartNodeSuggestedParam) => {
      stop(e);
      const targetState =
        s.targetStateChannel ||
        (validStateChannels.some((sc) => sc.key === s.key)
          ? s.key
          : s.type === "messages" &&
              validStateChannels.some((sc) => sc.key === "messages")
            ? "messages"
            : undefined);

      onAddSuggestedChannel?.({
        id: `input_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        key: s.key,
        type: s.type,
        required: s.required ?? true,
        description: s.description || "",
        source: "request",
        ...(targetState ? { stateChannelKey: targetState } : {}),
        ...(s.transitionHint ? { transition: s.transitionHint } : {}),
      });
    },
    [onAddSuggestedChannel, validStateChannels],
  );

  const handleAddInputForState = useCallback(
    (sc: LangGraphStateChannel) => {
      onAddSuggestedChannel?.({
        id: `input_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        key: sc.key,
        type: sc.type === "messages" ? "string" : sc.type,
        required: false,
        description: `Initial value for ${sc.key} state`,
        source: "custom",
        stateChannelKey: sc.key,
      });
    },
    [onAddSuggestedChannel],
  );

  return (
    <StudioNodeCard accent="primary" selected={selected} className="w-[376px]">
      <StudioNodeHeader
        accent="primary"
        icon={Zap}
        eyebrow="Graph Entry"
        label="START"
        headerClassName={cn(
          "cursor-pointer select-none",
          collapsed && "rounded-[10px] border-b-0",
        )}
        onHeaderClick={() => setCollapsed((v) => !v)}
        badges={
          <>
            <span
              className={cn(
                "text-[8px] font-mono px-1.5 py-0.2 rounded font-semibold border",
                connectedCallers.length > 0
                  ? "bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30"
                  : "bg-secondary/70 text-muted-foreground border-border/50",
              )}
            >
              {connectedCallers.length > 0
                ? `${connectedCallers.length} ${connectedCallers.length === 1 ? "API" : "APIs"}`
                : "standalone"}
            </span>
            <span
              className={cn(
                "text-[8px] font-mono px-1.5 py-0.2 rounded font-semibold border",
                validStateChannels.length > 0 &&
                  mappedStateCount === validStateChannels.length
                  ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                  : "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/25",
              )}
            >
              {mappedStateCount}/{validStateChannels.length} state
            </span>
          </>
        }
        onConfigure={() => {
          if (onOpenInputsTab) {
            onOpenInputsTab();
          } else {
            openInspector(id, "inputs");
          }
        }}
        configureTitle="Configure Entry Inputs"
        rightElement={
          <div className="flex items-center gap-1 shrink-0 nodrag">
            <Button
              size="sm"
              variant="outline"
              className="h-6 text-[10px] px-2 py-0 font-semibold gap-1 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10 hover:text-emerald-700 dark:hover:text-emerald-300 nodrag shrink-0"
              onClick={(e) => {
                stop(e);
                if (onOpenTestingTab) {
                  onOpenTestingTab();
                } else {
                  openInspector(id, "testing");
                }
              }}
              title="Open in-browser testing playground"
            >
              <Play className="w-2.5 h-2.5 fill-current" />
              <span>Test</span>
            </Button>
            {onRefreshInputs && (
              <button
                type="button"
                className="p-1 rounded-md text-muted-foreground/70 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-sky-500/10 transition-all cursor-pointer shrink-0 nodrag"
                onClick={handleRefresh}
                title="Check & sync configured input fields from connected endpoint"
              >
                <RefreshCw
                  className={cn("w-3.5 h-3.5", isRefreshing && "animate-spin")}
                />
              </button>
            )}
            <button
              type="button"
              className="p-1 rounded-md text-muted-foreground/70 hover:text-foreground hover:bg-black/10 dark:hover:bg-white/10 transition-all cursor-pointer shrink-0 nodrag"
              onClick={(e) => {
                stop(e);
                setCollapsed((v) => !v);
              }}
              title={collapsed ? "Expand" : "Collapse"}
            >
              <ChevronDown
                className={cn(
                  "w-3.5 h-3.5 transition-transform duration-200",
                  collapsed && "rotate-180",
                )}
              />
            </button>
          </div>
        }
      />

      {!collapsed && (
        <div className="flex flex-col">
          {/* ── 1. Select API (URL) ── */}
          {connectedCallers.length > 0 ? (
            <div
              className="px-2.5 py-2 bg-sky-500/5 border-b border-border/40 flex items-center gap-2 nodrag"
              onClick={stop}
              onPointerDown={stop}
            >
              <span className="text-[8.5px] font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400 shrink-0 flex items-center gap-1">
                <Globe className="w-2.5 h-2.5" />
                API
              </span>
              <Select
                value={selectedCallerId}
                onValueChange={(val) => setSelectedCallerId(val)}
              >
                <SelectTrigger className="h-6 flex-1 text-[10px] font-mono bg-background/90 border-border/70 px-2 nodrag">
                  <SelectValue placeholder="Select API endpoint..." />
                </SelectTrigger>
                <SelectContent className="font-mono text-xs">
                  {connectedCallers.length > 1 && (
                    <SelectItem value="__all__" className="text-xs font-mono">
                      All APIs ({connectedCallers.length})
                    </SelectItem>
                  )}
                  {connectedCallers.map((caller) => {
                    const methodKey = (caller.method || "POST").toUpperCase();
                    const badgeClass =
                      CALLER_BADGE_COLORS[methodKey] ||
                      CALLER_BADGE_COLORS.POST;
                    return (
                      <SelectItem
                        key={caller.id}
                        value={caller.id}
                        className="text-xs font-mono"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className={cn(
                              "text-[8px] font-bold px-1 rounded border leading-tight",
                              badgeClass,
                            )}
                          >
                            {methodKey}
                          </span>
                          <span>{caller.label}</span>
                        </span>
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
          ) : (
            <div className="px-2.5 py-1.5 bg-secondary/20 border-b border-border/40 flex items-center justify-between gap-2 nodrag">
              <span className="text-[9px] text-muted-foreground">
                {visibleChannels.length === 0 && pendingSuggestions.length === 0
                  ? "No endpoint connected"
                  : "Standalone entry · no API connected"}
              </span>
              {onRefreshInputs &&
                visibleChannels.length === 0 &&
                pendingSuggestions.length === 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-5 text-[8.5px] px-1.5 py-0 font-medium gap-1 text-sky-600 dark:text-sky-400 border-sky-500/30 hover:bg-sky-500/10 nodrag shrink-0"
                    onClick={handleRefresh}
                    title="Sync configured inputs from endpoint"
                  >
                    <RefreshCw
                      className={cn(
                        "w-2.5 h-2.5",
                        isRefreshing && "animate-spin",
                      )}
                    />
                    <span>Check / Sync Inputs</span>
                  </Button>
                )}
            </div>
          )}

          {/* ── 2. Incoming Field → State Variable ── */}
          <div className="flex flex-col">
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-secondary/30 border-b border-border/30">
              <Layers className="w-2.5 h-2.5 text-primary shrink-0" />
              <span className="text-[8.5px] font-bold uppercase tracking-wider text-muted-foreground flex-1 flex items-center gap-1">
                <span>Incoming Field</span>
                <ArrowRight className="w-2.5 h-2.5 opacity-60" />
                <span className="text-blue-600 dark:text-blue-400">
                  State Variable
                </span>
              </span>
              {onAddInputChannel && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-4 px-1.5 text-[8px] font-semibold text-violet-600 dark:text-violet-400 hover:bg-violet-500/15 gap-0.5 nodrag"
                  onClick={handleAddCustom}
                  title="Add custom input variable"
                >
                  <Plus className="w-2.5 h-2.5" />
                  <span>Custom</span>
                </Button>
              )}
            </div>

            <div className="max-h-[260px] overflow-y-auto">
              {/* Session thread_id row */}
              {threadBindings.map((tb) => (
                <div
                  key={tb.source}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 border-b border-amber-500/20 bg-amber-500/5 text-[9.5px] font-mono nodrag"
                  title={`Session memory key from ${tb.callerLabel}: ${tb.source} → configurable.thread_id`}
                >
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <Key className="w-2.5 h-2.5 shrink-0 text-amber-500" />
                    <span className="truncate text-foreground font-medium">
                      {tb.source}
                    </span>
                  </div>
                  <ArrowRight className="w-2.5 h-2.5 text-muted-foreground/70 shrink-0" />
                  <span className="w-[128px] text-[9px] font-semibold px-2 py-0.5 rounded border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 truncate shrink-0">
                    configurable.thread_id
                  </span>
                </div>
              ))}

              {visibleChannels.length === 0 &&
                pendingSuggestions.length === 0 &&
                threadBindings.length === 0 && (
                  <div className="px-3 py-3 text-[9.5px] text-muted-foreground text-center flex flex-col items-center gap-1.5">
                    <span>
                      {connectedCallers.length > 0
                        ? "No incoming fields mapped for this API yet."
                        : "No graph inputs configured."}
                    </span>
                    {onAddInputChannel && (
                      <button
                        type="button"
                        onClick={handleAddCustom}
                        className="inline-flex items-center gap-1 text-[9px] font-medium text-violet-600 dark:text-violet-400 hover:underline cursor-pointer"
                      >
                        <Plus className="w-2.5 h-2.5" /> Add custom input
                      </button>
                    )}
                  </div>
                )}

              {visibleChannels.map((ch) => (
                <IncomingMappingRow
                  key={ch.id || `in_${globalIdx(ch)}`}
                  ch={ch}
                  idx={globalIdx(ch)}
                  suggestion={suggestionByKey.get(ch.key)}
                  stateChannels={stateChannels}
                  customReducers={customReducers}
                  availableCustomTypes={availableCustomTypes}
                  onUpdate={onUpdateInputChannel ?? (() => {})}
                  onDelete={onDeleteInputChannel ?? (() => {})}
                />
              ))}

              {/* Pending suggestions */}
              {pendingSuggestions.map((s, i) => {
                const typeColor = TYPE_COLORS[s.type] || TYPE_COLORS.string;
                return (
                  <div
                    key={`sug_${s.key}_${i}`}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 border-b border-amber-500/15 bg-amber-500/5 hover:bg-amber-500/10 cursor-pointer group/sug nodrag"
                    onClick={(e) => handleAddSuggested(e, s)}
                    title={`Import "${s.key}" from endpoint`}
                  >
                    <Sparkles className="w-2.5 h-2.5 text-amber-500 shrink-0" />
                    <span
                      className={cn(
                        "text-[7px] font-mono font-bold px-1 py-0.5 rounded border shrink-0 uppercase opacity-75 leading-none",
                        typeColor,
                      )}
                    >
                      {s.type.slice(0, 3)}
                    </span>
                    <span className="flex-1 text-[10px] font-mono text-foreground/85 truncate">
                      {s.sourceAccessor || s.key}
                      {s.required && (
                        <span className="text-rose-500 ml-0.5">*</span>
                      )}
                    </span>
                    {s.targetStateChannel && (
                      <>
                        <ArrowRight className="w-2.5 h-2.5 text-muted-foreground/60 shrink-0" />
                        <span className="text-[8.5px] font-mono px-1.5 py-0.5 rounded border border-dashed border-blue-500/35 text-blue-600/80 dark:text-blue-400/80 truncate max-w-[100px]">
                          state.{s.targetStateChannel}
                        </span>
                      </>
                    )}
                    <Plus className="w-3 h-3 text-sky-600 dark:text-sky-400 opacity-70 group-hover/sug:opacity-100 transition-opacity shrink-0" />
                  </div>
                );
              })}
            </div>
          </div>

          {/* ── 3. Unmapped State Footer ── */}
          {validStateChannels.length === 0 ? (
            <div
              className="px-3 py-2 border-t border-border/40 text-[9px] text-muted-foreground italic text-center cursor-pointer hover:bg-secondary/20 rounded-b-[10px]"
              onClick={() => onOpenStateTab?.()}
              title="Configure state variables in Global Graph State"
            >
              No state variables defined. Click to open State Schema.
            </div>
          ) : unmappedStateChannels.length > 0 ? (
            <div className="px-2.5 py-2 border-t border-border/40 bg-secondary/20 rounded-b-[10px] flex flex-col gap-1.5 nodrag">
              <div className="flex items-center justify-between">
                <span className="text-[8.5px] font-semibold text-muted-foreground uppercase tracking-wider">
                  Unmapped state (uses default)
                </span>
                <span className="text-[8px] font-mono text-muted-foreground">
                  {unmappedStateChannels.length}
                </span>
              </div>
              <div className="flex flex-wrap gap-1">
                {unmappedStateChannels.map((sc) => (
                  <button
                    key={sc.key}
                    type="button"
                    onClick={(e) => {
                      stop(e);
                      handleAddInputForState(sc);
                    }}
                    className="inline-flex items-center gap-1 text-[8.5px] font-mono px-1.5 py-0.5 rounded-md border border-dashed border-border/70 bg-background/60 hover:border-primary/50 hover:bg-primary/5 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                    title={`Create & map an input variable for "${sc.key}" (${sc.type})`}
                  >
                    <Plus className="w-2.5 h-2.5 text-primary shrink-0" />
                    <span>state.{sc.key}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : visibleChannels.some((c) => Boolean(c.stateChannelKey)) ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 border-t border-border/40 bg-emerald-500/5 rounded-b-[10px]">
              <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
              <span className="text-[8.5px] text-emerald-700 dark:text-emerald-400 font-medium">
                All {validStateChannels.length} state{" "}
                {validStateChannels.length === 1 ? "channel" : "channels"} fed on
                invoke
              </span>
            </div>
          ) : null}
        </div>
      )}

      <Handle
        type="source"
        position={Position.Right}
        id="out"
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
          "!bg-primary !border-2 !border-background hover:!scale-125 transition-transform",
        )}
      />
    </StudioNodeCard>
  );
};
