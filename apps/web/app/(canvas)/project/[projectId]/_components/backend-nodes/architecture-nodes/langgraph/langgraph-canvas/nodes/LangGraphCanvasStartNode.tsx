import React, { useState, useCallback, useRef, useEffect, useMemo } from "react";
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
  Shuffle,
  Key,
  Layers,
  AlertTriangle,
} from "lucide-react";
import {
  type StartNode,
  type LangGraphInputChannel,
  type LangGraphStateChannel,
  type StartNodeSuggestedParam,
  resolveInputTransition,
  isLangGraphInputTransition,
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
} from "@workspace/canvas";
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

function getTransitionMeta(
  transition: ReturnType<typeof resolveInputTransition>,
  transformerRef?: string,
): { shortLabel: string; className: string } {
  switch (transition) {
    case "as_human_message":
      return {
        shortLabel: "HumanMsg",
        className:
          "text-sky-600 dark:text-sky-400 bg-sky-500/10 border-sky-500/30",
      };
    case "append_to_list":
      return {
        shortLabel: "+ list",
        className:
          "text-orange-600 dark:text-orange-400 bg-orange-500/10 border-orange-500/30",
      };
    case "merge_object":
      return {
        shortLabel: "merge",
        className:
          "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/30",
      };
    case "parse_json":
      return {
        shortLabel: "json",
        className:
          "text-violet-600 dark:text-violet-400 bg-violet-500/10 border-violet-500/30",
      };
    case "transformer":
      return {
        shortLabel: transformerRef ? `⚡ ${transformerRef}` : "⚡ txfm",
        className:
          "text-purple-600 dark:text-purple-400 bg-purple-500/10 border-purple-500/30",
      };
    case "direct":
    default:
      return {
        shortLabel: "",
        className: "",
      };
  }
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

// ─── Unified Input → State Visual Flow Row ────────────────────────────────────
interface InputFlowRowProps {
  ch: LangGraphInputChannel;
  idx: number;
  suggestion?: StartNodeSuggestedParam;
  stateChannels: LangGraphStateChannel[];
  availableTransformers: Array<{ id: string; name: string }>;
  onUpdate: (idx: number, changes: Partial<LangGraphInputChannel>) => void;
  onDelete: (idx: number) => void;
}

function InputFlowRow({
  ch,
  idx,
  suggestion,
  stateChannels,
  availableTransformers,
  onUpdate,
  onDelete,
}: InputFlowRowProps) {
  const [isEditing, setIsEditing] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);

  const typeColor = TYPE_COLORS[ch.type] || TYPE_COLORS.string;
  const validStateChannels = stateChannels.filter((sc) => Boolean(sc.key?.trim()));
  const validStateKeySet = new Set(validStateChannels.map((sc) => sc.key));
  const targetKeys = getStateTargetsForInput(ch);
  const primaryTargetKey = targetKeys[0];
  const primaryTargetChannel = stateChannels.find(
    (sc) => sc.key === primaryTargetKey,
  );
  const resolvedTransition = resolveInputTransition(ch, primaryTargetChannel);
  const inferredTransition = resolveInputTransition(
    { ...ch, transition: undefined },
    primaryTargetChannel,
  );
  const transitionMeta = getTransitionMeta(resolvedTransition, ch.transformerRef);

  const inferredLabel =
    inferredTransition === "as_human_message"
      ? "HumanMessage"
      : inferredTransition === "append_to_list"
        ? "Append to List"
        : inferredTransition === "parse_json"
          ? "Parse JSON"
          : inferredTransition === "merge_object"
            ? "Merge Object"
            : "Direct";

  const stop = (e: React.MouseEvent) => e.stopPropagation();

  useEffect(() => {
    if (!isEditing) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (e.target instanceof Node && rowRef.current?.contains(e.target)) {
        return;
      }
      if (
        e.target instanceof HTMLElement &&
        e.target.closest(
          "[role='listbox'], [data-radix-popper-content-wrapper], [data-radix-focus-guard], [data-radix-select-viewport]",
        )
      ) {
        return;
      }
      setIsEditing(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isEditing]);

  if (isEditing) {
    return (
      <div
        ref={rowRef}
        className="flex flex-col gap-1.5 px-2.5 py-2 bg-secondary/40 border-b border-border/50 nodrag nokey nowheel nopan"
        onClick={stop}
        onKeyDown={(e) => {
          if (e.key === "Backspace" || e.key === "Delete") {
            e.stopPropagation();
            e.nativeEvent?.stopImmediatePropagation?.();
          }
        }}
      >
        <div className="flex items-center gap-1">
          <LocalInput
            className="h-6 text-[10px] font-mono bg-background flex-1 nodrag nokey nowheel nopan"
            value={ch.key}
            autoFocus
            onChange={(e) => onUpdate(idx, { key: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Backspace" || e.key === "Delete") {
                e.stopPropagation();
                e.nativeEvent?.stopImmediatePropagation?.();
              }
              if (e.key === "Enter" || e.key === "Escape") {
                setIsEditing(false);
              }
            }}
            placeholder="field_key"
          />
          <Select
            value={ch.type}
            onValueChange={(v) => {
              if (isInputChannelType(v)) {
                onUpdate(idx, { type: v });
              }
            }}
          >
            <SelectTrigger className="h-6 w-[74px] text-[9px] font-mono bg-background nodrag">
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
            className="h-6 w-6 text-muted-foreground hover:text-emerald-500 shrink-0 nodrag"
            onClick={(e) => {
              stop(e);
              setIsEditing(false);
            }}
            title="Done"
          >
            <Check className="w-3 h-3 text-emerald-500" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 text-muted-foreground hover:text-destructive shrink-0 nodrag"
            onClick={(e) => {
              stop(e);
              onDelete(idx);
              setIsEditing(false);
            }}
            title="Delete input"
          >
            <Trash2 className="w-3 h-3" />
          </Button>
        </div>

        {/* Target State Channel */}
        <div className="flex items-center gap-1.5 pl-0.5">
          <ArrowRight className="w-2.5 h-2.5 text-blue-500 shrink-0" />
          <span className="text-[8.5px] text-muted-foreground shrink-0">
            feeds state
          </span>
          <Select
            value={primaryTargetKey || "__none__"}
            onValueChange={(v) =>
              onUpdate(idx, { stateChannelKey: v === "__none__" ? undefined : v })
            }
          >
            <SelectTrigger className="h-5 flex-1 text-[9px] font-mono bg-background nodrag">
              <SelectValue placeholder="unmapped" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__" className="text-xs text-muted-foreground">
                — unmapped —
              </SelectItem>
              {validStateChannels.map((sc) => (
                <SelectItem
                  key={sc.key}
                  value={sc.key}
                  className="text-xs font-mono"
                >
                  {sc.key}
                  <span className="ml-1 text-[8px] text-muted-foreground">
                    ({sc.type})
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Transition Mode */}
        {primaryTargetKey && (
          <div className="flex items-center gap-1.5 pl-0.5">
            <Shuffle className="w-2.5 h-2.5 text-purple-500 shrink-0" />
            <span className="text-[8.5px] text-muted-foreground shrink-0">
              transform
            </span>
            <Select
              value={ch.transition || "__auto__"}
              onValueChange={(v) =>
                onUpdate(idx, {
                  transition: isLangGraphInputTransition(v) ? v : undefined,
                })
              }
            >
              <SelectTrigger className="h-5 flex-1 text-[9px] font-mono bg-background nodrag">
                <SelectValue placeholder="auto" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__auto__" className="text-xs font-mono">
                  auto ({inferredLabel})
                </SelectItem>
                <SelectItem
                  value="as_human_message"
                  className="text-xs font-mono"
                >
                  HumanMessage (User Query)
                </SelectItem>
                <SelectItem value="append_to_list" className="text-xs font-mono">
                  Append to List
                </SelectItem>
                <SelectItem value="merge_object" className="text-xs font-mono">
                  Merge Object (Dict)
                </SelectItem>
                <SelectItem value="direct" className="text-xs font-mono">
                  Direct Pass-through
                </SelectItem>
                <SelectItem value="parse_json" className="text-xs font-mono">
                  Parse JSON String
                </SelectItem>
                <SelectItem
                  value="transformer"
                  className="text-xs font-mono text-purple-500 font-semibold"
                >
                  ⚡ Transformer Node...
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}

        {/* Transformer node selector */}
        {primaryTargetKey &&
          (ch.transition === "transformer" || ch.transformerRef) && (
            <div className="flex items-center gap-1.5 pl-0.5">
              <span className="text-[8.5px] text-purple-500 font-semibold shrink-0">
                transformer
              </span>
              <Select
                value={ch.transformerRef || "__none__"}
                onValueChange={(v) =>
                  onUpdate(idx, {
                    transformerRef: v === "__none__" ? undefined : v,
                    transition: "transformer",
                  })
                }
              >
                <SelectTrigger className="h-5 flex-1 text-[9px] font-mono bg-background nodrag text-purple-500">
                  <SelectValue placeholder="select transformer" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem
                    value="__none__"
                    className="text-xs text-muted-foreground"
                  >
                    — select —
                  </SelectItem>
                  {availableTransformers.map((t) => (
                    <SelectItem
                      key={t.id}
                      value={t.name || t.id}
                      className="text-xs font-mono"
                    >
                      {t.name || t.id}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
      </div>
    );
  }

  const originText = suggestion?.sourceAccessor
    ? suggestion.sourceAccessor
    : ch.source === "custom"
      ? "custom"
      : ch.description || "request";

  return (
    <div
      className="flex items-center gap-1.5 px-2.5 py-1.5 border-b border-border/25 last:border-b-0 hover:bg-secondary/25 transition-colors cursor-pointer group/row nodrag"
      onClick={(e) => {
        stop(e);
        setIsEditing(true);
      }}
      title={
        suggestion?.callerLabel
          ? `${originText} from ${suggestion.callerLabel} (click to edit)`
          : "Click to edit mapping"
      }
    >
      {/* Left: Input Source Pill */}
      <div className="flex items-center gap-1.5 min-w-0 flex-1">
        <span
          className={cn(
            "text-[7px] font-mono font-bold px-1 py-0.5 rounded border shrink-0 uppercase leading-none",
            typeColor,
          )}
        >
          {ch.type.slice(0, 3)}
        </span>
        <div className="flex flex-col min-w-0 flex-1">
          <div className="flex items-center gap-1 min-w-0">
            <span className="text-[10px] font-mono font-medium text-foreground truncate">
              {ch.key || (
                <span className="text-muted-foreground italic">unnamed</span>
              )}
              {ch.required && (
                <span className="text-rose-500 ml-0.5 text-[8px]">*</span>
              )}
            </span>
          </div>
          <span
            className={cn(
              "text-[8px] font-mono truncate leading-tight",
              ch.source === "custom"
                ? "text-violet-600/80 dark:text-violet-400/80"
                : "text-muted-foreground/75",
            )}
          >
            {originText}
          </span>
        </div>
      </div>

      {/* Center: Transition + Flow Arrow */}
      <div className="flex items-center gap-1 shrink-0">
        {transitionMeta.shortLabel && targetKeys.length > 0 && (
          <span
            className={cn(
              "text-[7px] font-mono px-1 py-0.2 rounded border font-medium leading-tight",
              transitionMeta.className,
            )}
          >
            {transitionMeta.shortLabel}
          </span>
        )}
        <ArrowRight className="w-2.5 h-2.5 text-muted-foreground/70 shrink-0" />
      </div>

      {/* Right: Target State Channel Pill(s) */}
      <div className="flex items-center gap-1 shrink-0 flex-wrap justify-end max-w-[125px]">
        {targetKeys.length > 0 ? (
          targetKeys.map((tKey) => {
            const existsInState = validStateKeySet.has(tKey);
            return (
              <span
                key={tKey}
                className={cn(
                  "text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded border truncate max-w-[110px] flex items-center gap-0.5",
                  existsInState
                    ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/25"
                    : "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30",
                )}
                title={
                  existsInState
                    ? `Feeds state.${tKey}`
                    : `State channel "${tKey}" is not defined in Global Graph State`
                }
              >
                {!existsInState && (
                  <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                )}
                <span className="truncate">{tKey}</span>
              </span>
            );
          })
        ) : (
          <span className="text-[8px] font-mono text-muted-foreground/60 italic px-1.5 py-0.5 rounded border border-dashed border-border/50">
            unmapped
          </span>
        )}
      </div>

      {/* Delete on hover */}
      <Button
        variant="ghost"
        size="icon"
        className="h-4 w-4 text-muted-foreground hover:text-destructive opacity-0 group-hover/row:opacity-100 transition-opacity shrink-0 nodrag"
        onMouseDown={(e) => {
          stop(e);
          onDelete(idx);
        }}
        title="Delete input"
      >
        <Trash2 className="w-2.5 h-2.5" />
      </Button>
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
  const suggestedParams = data.suggestedParams;
  const connectedCallers = data.connectedCallers || [];
  const availableTransformers = data.availableTransformers ?? [];
  const [collapsed, setCollapsed] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const onAddInputChannel = data.onAddInputChannel;
  const onAddSuggestedChannel = data.onAddSuggestedChannel;
  const onUpdateInputChannel = data.onUpdateInputChannel;
  const onDeleteInputChannel = data.onDeleteInputChannel;
  const onOpenInputsTab = data.onOpenInputsTab;
  const onOpenTestingTab = data.onOpenTestingTab;
  const onAutoMapStateChannels = data.onAutoMapStateChannels;
  const onOpenStateTab = data.onOpenStateTab;
  const onRefreshInputs = data.onRefreshInputs;

  const stop = (e: React.MouseEvent) => e.stopPropagation();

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

  // Only restrict request channels to suggestedParams when there is an active caller contract
  // (connected PipelineStepEditor callers or non-empty suggestedParams). Standalone graphs keep their defaults.
  const hasCallerContract =
    connectedCallers.length > 0 ||
    (Array.isArray(suggestedParams) && suggestedParams.length > 0);
  const mappedKeySet = useMemo(
    () =>
      hasCallerContract
        ? new Set((suggestedParams || []).map((s) => s.key))
        : null,
    [hasCallerContract, suggestedParams],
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
    for (const s of suggestedParams || []) {
      if (!map.has(s.key)) map.set(s.key, s);
    }
    return map;
  }, [suggestedParams]);

  const pendingSuggestions = useMemo(
    () =>
      (suggestedParams || []).filter(
        (s) => !allChannels.some((c) => c.key === s.key),
      ),
    [suggestedParams, allChannels],
  );

  const threadBindings = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ source: string; callerLabel: string }> = [];
    for (const c of connectedCallers) {
      if (c.threadIdSource?.trim() && !seen.has(c.threadIdSource.trim())) {
        seen.add(c.threadIdSource.trim());
        list.push({
          source: c.threadIdSource.trim(),
          callerLabel: c.label,
        });
      }
    }
    return list;
  }, [connectedCallers]);

  const unmappedStateChannels = useMemo(
    () =>
      validStateChannels.filter(
        (sc) => !visibleChannels.some((ch) => doesInputFeedState(ch, sc.key)),
      ),
    [validStateChannels, visibleChannels],
  );

  const mappedStateCount = validStateChannels.length - unmappedStateChannels.length;

  const hasAutoMappable = useMemo(() => {
    const validKeys = new Set(validStateChannels.map((s) => s.key));
    return visibleChannels.some(
      (ch) =>
        !ch.stateChannelKey &&
        (validKeys.has(ch.key) ||
          (ch.type === "messages" && validKeys.has("messages"))),
    );
  }, [visibleChannels, validStateChannels]);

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

  const handleAutoMap = useCallback(() => {
    if (onAutoMapStateChannels) {
      onAutoMapStateChannels();
      return;
    }
    const validKeys = new Set(validStateChannels.map((s) => s.key));
    allChannels.forEach((ch, idx) => {
      if (ch.stateChannelKey && validKeys.has(ch.stateChannelKey)) return;
      const sug = suggestedParams?.find((s) => s.key === ch.key);
      const targetState =
        sug?.targetStateChannel ||
        (validKeys.has(ch.key)
          ? ch.key
          : ch.type === "messages" && validKeys.has("messages")
            ? "messages"
            : undefined);

      if (targetState) {
        onUpdateInputChannel?.(idx, { stateChannelKey: targetState });
      }
    });
  }, [
    allChannels,
    onAutoMapStateChannels,
    onUpdateInputChannel,
    validStateChannels,
    suggestedParams,
  ]);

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
    <StudioNodeCard
      accent="primary"
      selected={selected}
      className="w-[348px]"
    >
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
                ? `${connectedCallers.length} ${connectedCallers.length === 1 ? "caller" : "callers"}`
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
          {/* ── 1. Pipeline Step Callers & Thread Config ── */}
          {connectedCallers.length > 0 ? (
            <div className="px-2.5 py-2 bg-sky-500/5 border-b border-border/40 flex flex-col gap-1.5 nodrag">
              <span className="text-[8.5px] font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400">
                Invoked By Pipeline Steps
              </span>
              <div className="flex flex-wrap gap-1">
                {connectedCallers.map((caller) => {
                  const methodKey = (caller.method || "POST").toUpperCase();
                  const badgeClass =
                    CALLER_BADGE_COLORS[methodKey] || CALLER_BADGE_COLORS.POST;
                  return (
                    <div
                      key={`${caller.kind}:${caller.id}`}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-background/80 border border-border/60 text-[9px] font-mono max-w-full"
                      title={
                        caller.sourceNodeLabel
                          ? `${caller.sourceNodeLabel} · ${methodKey} ${caller.label}`
                          : `${methodKey} ${caller.label}`
                      }
                    >
                      <span
                        className={cn(
                          "text-[7.5px] font-bold px-1 rounded border leading-tight shrink-0",
                          badgeClass,
                        )}
                      >
                        {methodKey}
                      </span>
                      <span className="truncate text-foreground font-medium">
                        {caller.label}
                      </span>
                    </div>
                  );
                })}
              </div>

              {threadBindings.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                  {threadBindings.map((tb) => (
                    <div
                      key={tb.source}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/25 text-[8.5px] font-mono text-amber-700 dark:text-amber-300"
                      title={`Session thread ID from ${tb.callerLabel} → configurable.thread_id`}
                    >
                      <Key className="w-2.5 h-2.5 shrink-0 text-amber-500" />
                      <span className="font-semibold">thread_id</span>
                      <span className="opacity-60">←</span>
                      <span>{tb.source}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="px-2.5 py-1.5 bg-secondary/20 border-b border-border/40 flex items-center justify-between gap-2 nodrag">
              <span className="text-[9px] text-muted-foreground">
                {visibleChannels.length === 0 && pendingSuggestions.length === 0
                  ? "No endpoint connected"
                  : "Standalone entry · no pipeline caller"}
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

          {/* ── 2. Visual Input → State Flow ── */}
          <div className="flex flex-col">
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-secondary/30 border-b border-border/30">
              <Layers className="w-2.5 h-2.5 text-primary shrink-0" />
              <span className="text-[9px] font-bold uppercase tracking-wider text-foreground/80 flex-1">
                Input → State Flow
              </span>
              <span className="text-[8.5px] font-mono text-muted-foreground">
                {visibleChannels.length}
              </span>
              {hasAutoMappable && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-4 px-1 text-[8px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-500/15 gap-0.5 nodrag"
                  onClick={(e) => {
                    stop(e);
                    handleAutoMap();
                  }}
                  title="Auto-map matching input and state variables"
                >
                  <Sparkles className="w-2.5 h-2.5 text-amber-500" />
                  <span>Auto</span>
                </Button>
              )}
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

            <div className="max-h-[240px] overflow-y-auto">
              {visibleChannels.length === 0 && pendingSuggestions.length === 0 && (
                <div className="px-3 py-3 text-[9.5px] text-muted-foreground text-center flex flex-col items-center gap-1.5">
                  <span>
                    {connectedCallers.length > 0
                      ? "Connected step has no mapped inputs yet."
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
                <InputFlowRow
                  key={ch.id || `in_${globalIdx(ch)}`}
                  ch={ch}
                  idx={globalIdx(ch)}
                  suggestion={suggestionByKey.get(ch.key)}
                  stateChannels={stateChannels}
                  availableTransformers={availableTransformers}
                  onUpdate={onUpdateInputChannel ?? (() => {})}
                  onDelete={onDeleteInputChannel ?? (() => {})}
                />
              ))}

              {/* Pending suggestions from PipelineStepEditor not yet imported */}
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
                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="text-[10px] font-mono text-foreground/85 truncate">
                        {s.key}
                        {s.required && (
                          <span className="text-rose-500 ml-0.5">*</span>
                        )}
                      </span>
                      {s.sourceAccessor && (
                        <span className="text-[8px] font-mono text-muted-foreground truncate">
                          {s.sourceAccessor}
                        </span>
                      )}
                    </div>
                    {s.targetStateChannel && (
                      <>
                        <ArrowRight className="w-2.5 h-2.5 text-muted-foreground/60 shrink-0" />
                        <span className="text-[8.5px] font-mono px-1.5 py-0.5 rounded border border-dashed border-blue-500/35 text-blue-600/80 dark:text-blue-400/80 truncate max-w-[90px]">
                          {s.targetStateChannel}
                        </span>
                      </>
                    )}
                    <Plus className="w-3 h-3 text-sky-600 dark:text-sky-400 opacity-70 group-hover/sug:opacity-100 transition-opacity shrink-0" />
                  </div>
                );
              })}
            </div>
          </div>

          {/* ── 3. Unmapped State Channels (Compact Footer, Zero Duplication) ── */}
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
                  Unmapped State (uses default)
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
                    <span>{sc.key}</span>
                    <span className="text-[7.5px] opacity-60">
                      ({sc.type.slice(0, 3)})
                    </span>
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
