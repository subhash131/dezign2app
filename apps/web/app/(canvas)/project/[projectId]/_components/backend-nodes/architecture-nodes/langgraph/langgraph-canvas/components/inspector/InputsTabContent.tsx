import React, { useEffect, useMemo, useState } from "react";
import {
  Plus,
  Trash,
  Sparkles,
  Globe,
  Sliders,
  ArrowRight,
  RefreshCw,
  Key,
  Lock,
  Zap,
} from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { LocalInput } from "../../../../common";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import {
  type LangGraphInputChannel,
  type LangGraphStateChannel,
  type LangGraphCustomReducer,
  type StartNodeConnectedCaller,
  type StartNodeSuggestedParam,
  type CustomTypeItem,
  resolveInputTransition,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import {
  resolveChannelReducerInfo,
  isValuelessAction,
  collectLangGraphAvailableTypes,
} from "./state-inspector/constants";
import { cn } from "@workspace/ui/lib/utils";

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

interface InputsTabContentProps {
  inputChannels: LangGraphInputChannel[];
  setInputChannels: React.Dispatch<React.SetStateAction<LangGraphInputChannel[]>>;
  suggestedParams?: StartNodeSuggestedParam[];
  connectedCallers?: StartNodeConnectedCaller[];
  stateChannels?: LangGraphStateChannel[];
  customReducers?: LangGraphCustomReducer[];
  availableTransformers?: Array<{ id: string; name: string }>;
  onRefreshInputs?: () => void;
}

const TYPE_COLORS: Record<LangGraphInputChannel["type"], string> = {
  string: "bg-emerald-500/10 text-emerald-400 border-emerald-400/30",
  messages: "bg-primary/10 text-primary border-primary/30",
  number: "bg-blue-500/10 text-blue-400 border-blue-400/30",
  boolean: "bg-rose-500/10 text-rose-400 border-rose-400/30",
  object: "bg-purple-500/10 text-purple-400 border-purple-400/30",
  array: "bg-orange-500/10 text-orange-400 border-orange-400/30",
};

function resolveRoleDisplay(
  input: LangGraphInputChannel,
  suggestion: StartNodeSuggestedParam | undefined,
  targetChannel: LangGraphStateChannel | undefined,
): { label: string; badgeClass: string } | null {
  const desc = input.description || "";
  const role =
    suggestion?.messageRole ||
    (desc.includes("(SystemMessage)")
      ? "system"
      : desc.includes("(AIMessage)")
        ? "ai"
        : desc.includes("(HumanMessage)")
          ? "human"
          : desc.startsWith("Bulk messages array")
            ? "bulk"
            : undefined);

  if (role === "system") {
    return {
      label: "SystemMessage",
      badgeClass: "bg-purple-500/10 text-purple-400 border-purple-500/30",
    };
  }
  if (role === "ai") {
    return {
      label: "AIMessage",
      badgeClass: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
    };
  }
  if (role === "bulk") {
    return {
      label: "Messages[]",
      badgeClass: "bg-sky-500/10 text-sky-400 border-sky-500/30",
    };
  }

  const resolved = resolveInputTransition(input, targetChannel);
  if (resolved === "as_human_message") {
    return {
      label: "HumanMessage",
      badgeClass: "bg-sky-500/10 text-sky-400 border-sky-500/30",
    };
  }
  if (resolved === "transformer") {
    return {
      label: input.transformerRef ? `⚡ ${input.transformerRef}` : "⚡ Transformer",
      badgeClass: "bg-purple-500/10 text-purple-400 border-purple-500/30",
    };
  }
  return null;
}

// Read-only incoming API field row -> select state variable
function ReadonlyIncomingFieldRow({
  input,
  idx,
  suggestion,
  stateChannels = [],
  customReducers = [],
  availableCustomTypes = [],
  onChange,
}: {
  input: LangGraphInputChannel;
  idx: number;
  suggestion?: StartNodeSuggestedParam;
  stateChannels?: LangGraphStateChannel[];
  customReducers?: LangGraphCustomReducer[];
  availableCustomTypes?: CustomTypeItem[];
  onChange: (idx: number, changes: Partial<LangGraphInputChannel>) => void;
}) {
  const validStateChannels = stateChannels.filter((sc) => Boolean(sc.key?.trim()));
  const targetChannel = validStateChannels.find(
    (sc) => sc.key === input.stateChannelKey,
  );
  const reducerInfo = resolveChannelReducerInfo(
    targetChannel,
    customReducers,
    availableCustomTypes,
  );
  const selectedAction = input.reducerAction || "default";
  const roleDisplay = resolveRoleDisplay(input, suggestion, targetChannel);
  const fieldName = suggestion?.sourceAccessor || input.key || "unnamed";

  return (
    <div className="flex flex-col gap-2 p-2.5 rounded-xl border bg-card/50 text-xs">
      <div className="flex items-center gap-2">
        {/* Uneditable Incoming Field */}
        <div
          className="flex items-center gap-1.5 min-w-0 flex-1 bg-muted/40 border border-border/50 rounded-lg px-2.5 py-1.5"
          title={`Incoming field from API (${fieldName}) — configured in Pipeline Step Editor`}
        >
          <Lock className="w-3 h-3 text-muted-foreground/60 shrink-0" />
          <span
            className={cn(
              "text-[8px] font-mono font-bold px-1 py-0.5 rounded border shrink-0 uppercase",
              TYPE_COLORS[input.type],
            )}
          >
            {input.type.slice(0, 3)}
          </span>
          <span className="font-mono font-semibold text-foreground truncate select-text">
            {fieldName}
            {input.required && <span className="text-rose-400 ml-0.5">*</span>}
          </span>
          {roleDisplay && (
            <span
              className={cn(
                "text-[8.5px] font-mono px-1.5 py-0.2 rounded border shrink-0 ml-auto",
                roleDisplay.badgeClass,
              )}
            >
              {roleDisplay.label}
            </span>
          )}
        </div>

        <ArrowRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />

        {/* Select State Variable */}
        <Select
          value={input.stateChannelKey || "__none__"}
          onValueChange={(v) =>
            onChange(idx, {
              stateChannelKey: v === "__none__" ? undefined : v,
              reducerAction: undefined,
            })
          }
        >
          <SelectTrigger
            className={cn(
              "h-8 w-[170px] text-xs font-mono font-semibold shrink-0",
              input.stateChannelKey === "configurable.thread_id"
                ? "bg-amber-500/10 border-amber-500/30 text-amber-300"
                : "bg-blue-500/10 border-blue-500/25 text-blue-300",
            )}
          >
            <SelectValue placeholder="Select state..." />
          </SelectTrigger>
          <SelectContent className="font-mono text-xs">
            <SelectItem value="__none__" className="text-xs text-muted-foreground">
              — unmapped —
            </SelectItem>
            <SelectItem
              value="configurable.thread_id"
              className="text-xs font-mono text-amber-300"
            >
              configurable.thread_id
            </SelectItem>
            {validStateChannels.map((sc) => (
              <SelectItem key={sc.key} value={sc.key} className="text-xs font-mono">
                state.{sc.key}
                <span className="ml-1 text-[9px] text-muted-foreground opacity-70">
                  ({sc.type})
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {reducerInfo && (
        <div className="flex items-center justify-between gap-2 pl-2 pt-1.5 border-t border-border/30">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[10px] text-muted-foreground shrink-0">
              Reducer:
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded border truncate",
                reducerInfo.isCustom
                  ? "border-violet-500/35 bg-violet-500/10 text-violet-300"
                  : "border-emerald-500/30 bg-emerald-500/5 text-emerald-300",
              )}
            >
              <Zap className="w-2.5 h-2.5 shrink-0" />
              {reducerInfo.reducerName}
            </span>
          </div>

          <Select
            value={selectedAction}
            onValueChange={(v) =>
              onChange(idx, {
                reducerAction: v === "default" ? undefined : v,
              })
            }
          >
            <SelectTrigger
              className={cn(
                "h-7 w-[170px] text-[11px] font-mono shrink-0",
                selectedAction !== "default"
                  ? isValuelessAction(selectedAction)
                    ? "bg-amber-500/10 border-amber-500/30 text-amber-300 font-semibold"
                    : "bg-violet-500/10 border-violet-500/30 text-violet-300 font-semibold"
                  : "bg-background border-border/70 text-muted-foreground",
              )}
            >
              <SelectValue placeholder="Select action..." />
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

// Editable custom variable row (for standalone / non-API inputs)
function CustomChannelRow({
  input,
  idx,
  stateChannels = [],
  customReducers = [],
  availableCustomTypes = [],
  onChange,
  onDelete,
}: {
  input: LangGraphInputChannel;
  idx: number;
  stateChannels?: LangGraphStateChannel[];
  customReducers?: LangGraphCustomReducer[];
  availableCustomTypes?: CustomTypeItem[];
  onChange: (idx: number, changes: Partial<LangGraphInputChannel>) => void;
  onDelete: (idx: number) => void;
}) {
  const validStateChannels = stateChannels.filter((sc) => Boolean(sc.key?.trim()));
  const targetChannel = validStateChannels.find(
    (sc) => sc.key === input.stateChannelKey,
  );
  const reducerInfo = resolveChannelReducerInfo(
    targetChannel,
    customReducers,
    availableCustomTypes,
  );
  const selectedAction = input.reducerAction || "default";

  return (
    <div className="flex flex-col gap-2 p-2.5 rounded-xl border bg-card/50 text-xs">
      <div className="flex items-center gap-2">
        <LocalInput
          className="h-7 text-xs font-mono font-medium bg-background flex-1 min-w-0"
          value={input.key}
          onChange={(e) => onChange(idx, { key: e.target.value })}
          placeholder="field_key"
        />
        <Select
          value={input.type}
          onValueChange={(v) => {
            if (isInputChannelType(v)) {
              onChange(idx, { type: v });
            }
          }}
        >
          <SelectTrigger className="h-7 text-xs w-24 bg-background font-mono shrink-0">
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
        <ArrowRight className="w-3 h-3 text-muted-foreground shrink-0" />
        <Select
          value={input.stateChannelKey || "__none__"}
          onValueChange={(v) =>
            onChange(idx, {
              stateChannelKey: v === "__none__" ? undefined : v,
              reducerAction: undefined,
            })
          }
        >
          <SelectTrigger
            className={cn(
              "h-7 w-[140px] text-xs font-mono shrink-0",
              input.stateChannelKey === "configurable.thread_id"
                ? "bg-amber-500/10 border-amber-500/30 text-amber-300"
                : "bg-blue-500/10 border-blue-500/25 text-blue-300",
            )}
          >
            <SelectValue placeholder="Select state..." />
          </SelectTrigger>
          <SelectContent className="font-mono text-xs">
            <SelectItem value="__none__" className="text-xs text-muted-foreground">
              — unmapped —
            </SelectItem>
            <SelectItem
              value="configurable.thread_id"
              className="text-xs font-mono text-amber-300"
            >
              configurable.thread_id
            </SelectItem>
            {validStateChannels.map((sc) => (
              <SelectItem key={sc.key} value={sc.key} className="text-xs font-mono">
                state.{sc.key}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10 shrink-0"
          onClick={() => onDelete(idx)}
          title="Delete custom variable"
        >
          <Trash className="w-3.5 h-3.5" />
        </Button>
      </div>

      {reducerInfo && (
        <div className="flex items-center justify-between gap-2 pl-2 pt-1.5 border-t border-border/30">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[10px] text-muted-foreground shrink-0">
              Reducer:
            </span>
            <span
              className={cn(
                "inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded border truncate",
                reducerInfo.isCustom
                  ? "border-violet-500/35 bg-violet-500/10 text-violet-300"
                  : "border-emerald-500/30 bg-emerald-500/5 text-emerald-300",
              )}
            >
              <Zap className="w-2.5 h-2.5 shrink-0" />
              {reducerInfo.reducerName}
            </span>
          </div>

          <Select
            value={selectedAction}
            onValueChange={(v) =>
              onChange(idx, {
                reducerAction: v === "default" ? undefined : v,
              })
            }
          >
            <SelectTrigger
              className={cn(
                "h-7 w-[170px] text-[11px] font-mono shrink-0",
                selectedAction !== "default"
                  ? isValuelessAction(selectedAction)
                    ? "bg-amber-500/10 border-amber-500/30 text-amber-300 font-semibold"
                    : "bg-violet-500/10 border-violet-500/30 text-violet-300 font-semibold"
                  : "bg-background border-border/70 text-muted-foreground",
              )}
            >
              <SelectValue placeholder="Select action..." />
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

export function InputsTabContent({
  inputChannels,
  setInputChannels,
  suggestedParams = [],
  connectedCallers = [],
  stateChannels = [],
  customReducers = [],
  onRefreshInputs,
}: InputsTabContentProps) {
  const backendNodes = useBackendCanvasStore((s) => s.nodes);
  const availableCustomTypes = useMemo(
    () => collectLangGraphAvailableTypes([], backendNodes),
    [backendNodes],
  );
  const [selectedCallerId, setSelectedCallerId] = useState<string>(
    () => connectedCallers[0]?.id || "__all__",
  );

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

  const activeSuggestedParams = useMemo(() => {
    if (!selectedCallerId || selectedCallerId === "__all__") {
      return suggestedParams;
    }
    return suggestedParams.filter((s) => {
      if (s.callerIds && s.callerIds.length > 0) {
        return s.callerIds.includes(selectedCallerId);
      }
      if (s.callerId) {
        return s.callerId === selectedCallerId;
      }
      return true;
    });
  }, [suggestedParams, selectedCallerId]);

  const pendingSuggestions = activeSuggestedParams.filter(
    (s) => !inputChannels.some((c) => c.key === s.key),
  );

  const hasCallerContract =
    connectedCallers.length > 0 || suggestedParams.length > 0;
  const mappedKeySet = hasCallerContract
    ? new Set(activeSuggestedParams.map((s) => s.key))
    : null;

  const requestVars = inputChannels.filter((c) => {
    if (c.source === "custom") return false;
    if (mappedKeySet) return mappedKeySet.has(c.key);
    return true;
  });
  const customVars = inputChannels.filter((c) => c.source === "custom");

  const suggestionByKey = new Map<string, StartNodeSuggestedParam>();
  for (const s of activeSuggestedParams) {
    if (!suggestionByKey.has(s.key)) suggestionByKey.set(s.key, s);
  }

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

  const globalIdx = (ch: LangGraphInputChannel) =>
    inputChannels.findIndex((c) => (c.id && ch.id ? c.id === ch.id : c === ch));

  const handleChange = (idx: number, changes: Partial<LangGraphInputChannel>) => {
    setInputChannels((prev) =>
      prev.map((c, i) => (i === idx ? { ...c, ...changes } : c)),
    );
  };

  const handleDelete = (idx: number) => {
    setInputChannels((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleAddCustom = () => {
    setInputChannels((prev) => [
      ...prev,
      {
        id: `input_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        key: `var_${prev.length + 1}`,
        type: "string",
        required: false,
        description: "",
        source: "custom",
      },
    ]);
  };

  const handleAddSuggested = (s: StartNodeSuggestedParam) => {
    setInputChannels((prev) => [
      ...prev,
      {
        id: `input_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        key: s.key,
        type: s.type,
        required: s.required ?? true,
        description: s.description || "",
        source: "request",
        ...(s.targetStateChannel ? { stateChannelKey: s.targetStateChannel } : {}),
        ...(s.transitionHint ? { transition: s.transitionHint } : {}),
      },
    ]);
  };

  const handleImportAll = () => {
    const toAdd = pendingSuggestions.map((s) => ({
      id: `input_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      key: s.key,
      type: s.type,
      required: s.required ?? true,
      description: s.description || "",
      source: "request" as const,
      ...(s.targetStateChannel ? { stateChannelKey: s.targetStateChannel } : {}),
      ...(s.transitionHint ? { transition: s.transitionHint } : {}),
    }));
    setInputChannels((prev) => [...prev, ...toAdd]);
  };

  return (
    <div className="flex flex-col gap-4 p-4 overflow-y-auto hide-scrollbar">
      {/* ── Select API (URL) ── */}
      {connectedCallers.length > 0 && (
        <div className="flex flex-col gap-2 p-3 rounded-xl border border-sky-500/25 bg-sky-500/5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-sky-400 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5" />
              Select API Endpoint
            </span>
            {onRefreshInputs && (
              <Button
                size="sm"
                variant="outline"
                className="h-6 text-[10px] border-sky-500/30 text-sky-400 hover:bg-sky-500/10 px-2 gap-1"
                onClick={onRefreshInputs}
                title="Re-sync configured fields from connected endpoints"
              >
                <RefreshCw className="w-2.5 h-2.5" />
                <span>Sync</span>
              </Button>
            )}
          </div>
          <Select
            value={selectedCallerId}
            onValueChange={(val) => setSelectedCallerId(val)}
          >
            <SelectTrigger className="h-8 text-xs font-mono bg-background border-border/70">
              <SelectValue placeholder="Select API endpoint..." />
            </SelectTrigger>
            <SelectContent className="font-mono text-xs">
              {connectedCallers.length > 1 && (
                <SelectItem value="__all__" className="text-xs font-mono">
                  All APIs ({connectedCallers.length})
                </SelectItem>
              )}
              {connectedCallers.map((caller) => (
                <SelectItem
                  key={caller.id}
                  value={caller.id}
                  className="text-xs font-mono"
                >
                  {(caller.method || "POST").toUpperCase()} {caller.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* ── Section 1: Incoming Field (Uneditable) → Select State Variable ── */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between pb-1.5 border-b border-border/50">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <span>Incoming Field</span>
            <ArrowRight className="w-3 h-3" />
            <span className="text-blue-400">State Variable</span>
          </span>
          {connectedCallers.length === 0 && onRefreshInputs && (
            <Button
              size="sm"
              variant="outline"
              className="h-6 text-[10px] border-sky-500/30 text-sky-400 hover:bg-sky-500/10 px-2 gap-1"
              onClick={onRefreshInputs}
            >
              <RefreshCw className="w-2.5 h-2.5" />
              <span>Sync</span>
            </Button>
          )}
        </div>

        {/* Thread ID read-only mapping */}
        {threadBindings.map((tb) => (
          <div
            key={tb.source}
            className="flex items-center gap-2 p-2.5 rounded-xl border border-amber-500/25 bg-amber-500/5 text-xs font-mono"
          >
            <div className="flex items-center gap-1.5 min-w-0 flex-1 bg-background/60 border border-amber-500/20 rounded-lg px-2.5 py-1.5">
              <Key className="w-3 h-3 text-amber-400 shrink-0" />
              <span className="truncate text-foreground font-semibold">
                {tb.source}
              </span>
            </div>
            <ArrowRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            <div className="w-[170px] px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 font-semibold truncate shrink-0">
              configurable.thread_id
            </div>
          </div>
        ))}

        {pendingSuggestions.length > 0 && (
          <div className="flex flex-col gap-1 rounded-xl border border-sky-500/20 bg-sky-500/5 p-3">
            <div className="flex items-center justify-between mb-1">
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-3 h-3 text-amber-400" />
                <span className="text-[10px] font-semibold text-amber-400">
                  Available from endpoint
                </span>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="h-5 text-[9px] border-sky-500/30 text-sky-400 hover:bg-sky-500/10 px-2"
                onClick={handleImportAll}
              >
                Import All
              </Button>
            </div>
            {pendingSuggestions.map((s, i) => (
              <div
                key={i}
                className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-sky-500/10 cursor-pointer transition-colors group"
                onClick={() => handleAddSuggested(s)}
              >
                <span
                  className={cn(
                    "text-[8px] font-mono font-bold px-1 py-0.5 rounded border shrink-0 uppercase",
                    TYPE_COLORS[s.type],
                  )}
                >
                  {s.type}
                </span>
                <span className="flex-1 text-xs font-mono">
                  {s.sourceAccessor || s.key}
                  {s.required && <span className="text-rose-400 ml-0.5">*</span>}
                </span>
                {s.targetStateChannel && (
                  <span className="text-[10px] font-mono text-blue-400">
                    → state.{s.targetStateChannel}
                  </span>
                )}
                <Plus className="w-3 h-3 text-sky-400 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
              </div>
            ))}
          </div>
        )}

        {requestVars.map((ch) =>
          hasCallerContract ? (
            <ReadonlyIncomingFieldRow
              key={ch.id || `req_${globalIdx(ch)}`}
              input={ch}
              idx={globalIdx(ch)}
              suggestion={suggestionByKey.get(ch.key)}
              stateChannels={stateChannels}
              customReducers={customReducers}
              availableCustomTypes={availableCustomTypes}
              onChange={handleChange}
            />
          ) : (
            <CustomChannelRow
              key={ch.id || `req_${globalIdx(ch)}`}
              input={ch}
              idx={globalIdx(ch)}
              stateChannels={stateChannels}
              customReducers={customReducers}
              availableCustomTypes={availableCustomTypes}
              onChange={handleChange}
              onDelete={handleDelete}
            />
          ),
        )}

        {requestVars.length === 0 &&
          pendingSuggestions.length === 0 &&
          threadBindings.length === 0 && (
            <div className="flex flex-col items-center gap-2 py-3 px-2 border border-dashed border-sky-500/20 rounded-xl text-center">
              <p className="text-xs text-muted-foreground">
                Connect a ServiceNode endpoint to import request params.
              </p>
              {onRefreshInputs && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-6 text-[10px] border-sky-500/30 text-sky-400 hover:bg-sky-500/10 px-2.5 gap-1.5"
                  onClick={onRefreshInputs}
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Check Configured Fields</span>
                </Button>
              )}
            </div>
          )}
      </div>

      {/* ── Section 2: Custom Variables ── */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between pb-1">
          <div className="flex items-center gap-2">
            <Sliders className="w-3.5 h-3.5" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              Custom Variables
            </span>
            <span className="text-[9px] text-muted-foreground font-mono">
              ({customVars.length})
            </span>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="h-6 text-[10px] border-violet-500/30 text-violet-400 hover:bg-violet-500/10 px-2 gap-1"
            onClick={handleAddCustom}
          >
            <Plus className="w-3 h-3" /> Add
          </Button>
        </div>

        {customVars.map((ch) => (
          <CustomChannelRow
            key={ch.id || `custom_${globalIdx(ch)}`}
            input={ch}
            idx={globalIdx(ch)}
            stateChannels={stateChannels}
            customReducers={customReducers}
            availableCustomTypes={availableCustomTypes}
            onChange={handleChange}
            onDelete={handleDelete}
          />
        ))}

        {customVars.length === 0 && (
          <p className="text-xs text-muted-foreground italic text-center py-2">
            Optional standalone inputs not tied to an API endpoint.
          </p>
        )}
      </div>
    </div>
  );
}
