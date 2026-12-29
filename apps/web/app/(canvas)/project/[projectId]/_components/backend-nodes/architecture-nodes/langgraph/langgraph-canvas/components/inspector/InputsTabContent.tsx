import React from "react";
import { Plus, Trash, Sparkles, Globe, Sliders, ArrowRight, RefreshCw, Key } from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { LocalInput } from "../../../../common";
import { Label } from "@workspace/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { Switch } from "@workspace/ui/components/switch";
import {
  type LangGraphInputChannel,
  type LangGraphStateChannel,
  type StartNodeConnectedCaller,
  type StartNodeSuggestedParam,
  isLangGraphInputTransition,
  resolveInputTransition,
} from "@workspace/canvas";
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
  availableTransformers?: Array<{ id: string; name: string }>;
  onRefreshInputs?: () => void;
}

const TYPE_COLORS: Record<LangGraphInputChannel["type"], string> = {
  string:   "bg-emerald-500/10 text-emerald-400 border-emerald-400/30",
  messages: "bg-primary/10 text-primary border-primary/30",
  number:   "bg-blue-500/10 text-blue-400 border-blue-400/30",
  boolean:  "bg-rose-500/10 text-rose-400 border-rose-400/30",
  object:   "bg-purple-500/10 text-purple-400 border-purple-400/30",
  array:    "bg-orange-500/10 text-orange-400 border-orange-400/30",
};

// Single channel editor row in the inspector
function ChannelEditor({
  input,
  idx,
  suggestion,
  stateChannels = [],
  availableTransformers = [],
  onChange,
  onDelete,
}: {
  input: LangGraphInputChannel;
  idx: number;
  suggestion?: StartNodeSuggestedParam;
  stateChannels?: LangGraphStateChannel[];
  availableTransformers?: Array<{ id: string; name: string }>;
  onChange: (idx: number, changes: Partial<LangGraphInputChannel>) => void;
  onDelete: (idx: number) => void;
}) {
  const targetChannel = stateChannels.find((sc) => sc.key === input.stateChannelKey);
  const inferredTransition = resolveInputTransition(
    { ...input, transition: undefined },
    targetChannel,
  );
  const inferredLabel =
    inferredTransition === "as_human_message"
      ? "HumanMessage"
      : inferredTransition === "append_to_list"
        ? "Append to List"
        : inferredTransition === "parse_json"
          ? "Parse JSON"
          : inferredTransition === "merge_object"
            ? "Merge Object"
            : "Direct Pass-through";

  return (
    <div className="flex flex-col gap-2.5 p-3.5 rounded-xl border bg-card/50 shadow-sm text-xs">
      {suggestion?.sourceAccessor && (
        <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-sky-400 bg-sky-500/10 border border-sky-500/20 rounded-md px-2 py-1">
          <span className="truncate">Source: {suggestion.sourceAccessor}</span>
          {suggestion.callerLabel && (
            <span className="text-[9px] text-muted-foreground shrink-0">
              {suggestion.callerLabel}
            </span>
          )}
        </div>
      )}
      {/* Key + type + delete */}
      <div className="flex items-center gap-2">
        <LocalInput
          className="h-7 text-xs font-mono font-medium bg-background flex-1"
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
          <SelectTrigger className="h-7 text-xs w-28 bg-background font-mono">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {INPUT_CHANNEL_TYPES.map((t) => (
              <SelectItem key={t} value={t} className="text-xs font-mono">{t}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10 shrink-0"
          onClick={() => onDelete(idx)}
        >
          <Trash className="w-3.5 h-3.5" />
        </Button>
      </div>

      {/* Description + required */}
      <div className="flex items-center gap-2">
        <LocalInput
          className="h-7 text-xs bg-background/50 flex-1"
          value={input.description || ""}
          onChange={(e) => onChange(idx, { description: e.target.value })}
          placeholder="Description (optional)"
        />
        <div className="flex items-center gap-1.5 shrink-0">
          <Label className="text-xs text-muted-foreground">Req</Label>
          <Switch
            checked={input.required ?? false}
            onCheckedChange={(c) => onChange(idx, { required: c })}
          />
        </div>
      </div>

      {/* State channel mapping */}
      <div className="flex flex-col gap-2 pt-1 border-t border-border/40">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 shrink-0 text-muted-foreground">
            <ArrowRight className="w-3 h-3" />
            <span className="text-[10px]">Maps to state</span>
          </div>
          <Select
            value={input.stateChannelKey || "__none__"}
            onValueChange={(v) => onChange(idx, { stateChannelKey: v === "__none__" ? undefined : v })}
          >
            <SelectTrigger className="h-7 flex-1 text-xs bg-background font-mono">
              <SelectValue placeholder="— no mapping —" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__" className="text-xs text-muted-foreground">— no mapping —</SelectItem>
              {stateChannels
                .filter((sc) => Boolean(sc.key?.trim()))
                .map((sc) => (
                  <SelectItem key={sc.key} value={sc.key} className="text-xs font-mono">
                    {sc.key}
                    <span className="ml-1 text-[9px] text-muted-foreground opacity-70">({sc.type})</span>
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>

        {/* Transition selection if stateChannelKey is configured */}
        {input.stateChannelKey && (
          <div className="flex items-center gap-2 pl-4">
            <span className="text-[10px] text-muted-foreground shrink-0">Transition:</span>
            <Select
              value={input.transition || "__auto__"}
              onValueChange={(v) => {
                if (v === "__auto__") {
                  onChange(idx, { transition: undefined });
                } else if (isLangGraphInputTransition(v)) {
                  onChange(idx, { transition: v });
                }
              }}
            >
              <SelectTrigger className="h-6 flex-1 text-[11px] bg-background/80 font-mono">
                <SelectValue placeholder="Auto (inferred)" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__auto__" className="text-xs font-mono">
                  auto ({inferredLabel})
                </SelectItem>
                <SelectItem value="as_human_message" className="text-xs font-mono">
                  <div className="flex items-center justify-between gap-3 w-full">
                    <span>HumanMessage (User Query)</span>
                    <span className="text-[10px] text-muted-foreground opacity-60 font-normal">[new HumanMessage]</span>
                  </div>
                </SelectItem>
                <SelectItem value="append_to_list" className="text-xs font-mono">
                  <div className="flex items-center justify-between gap-3 w-full">
                    <span>Append to List</span>
                    <span className="text-[10px] text-muted-foreground opacity-60 font-normal">[item] concat</span>
                  </div>
                </SelectItem>
                <SelectItem value="merge_object" className="text-xs font-mono">
                  <div className="flex items-center justify-between gap-3 w-full">
                    <span>Merge Object (Dict)</span>
                    <span className="text-[10px] text-muted-foreground opacity-60 font-normal">&#123;...obj&#125;</span>
                  </div>
                </SelectItem>
                <SelectItem value="direct" className="text-xs font-mono">
                  <div className="flex items-center justify-between gap-3 w-full">
                    <span>Direct Pass-through</span>
                    <span className="text-[10px] text-muted-foreground opacity-60 font-normal">as-is</span>
                  </div>
                </SelectItem>
                <SelectItem value="parse_json" className="text-xs font-mono">
                  <div className="flex items-center justify-between gap-3 w-full">
                    <span>Parse JSON String</span>
                    <span className="text-[10px] text-muted-foreground opacity-60 font-normal">JSON.parse</span>
                  </div>
                </SelectItem>
                <SelectItem value="transformer" className="text-xs font-mono text-purple-400 font-semibold">
                  <div className="flex items-center justify-between gap-3 w-full">
                    <span>⚡ Transformer Node...</span>
                    <span className="text-[10px] text-purple-400/70 font-normal">await fn(x)</span>
                  </div>
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}

        {/* Transformer picker if transformer mode is selected */}
        {input.stateChannelKey && (input.transition === "transformer" || input.transformerRef) && (
          <div className="flex items-center gap-2 pl-4">
            <span className="text-[10px] text-purple-400 font-medium shrink-0">Transformer:</span>
            <Select
              value={input.transformerRef || "__none__"}
              onValueChange={(v) => onChange(idx, {
                transformerRef: v === "__none__" ? undefined : v,
                transition: "transformer"
              })}
            >
              <SelectTrigger className="h-6 flex-1 text-[11px] bg-background/80 font-mono text-purple-400">
                <SelectValue placeholder="— select transformer —" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__" className="text-xs text-muted-foreground">— select —</SelectItem>
                {availableTransformers.map((t) => (
                  <SelectItem key={t.id} value={t.name || t.id} className="text-xs font-mono">
                    {t.name || t.id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>
    </div>
  );
}

export function InputsTabContent({
  inputChannels,
  setInputChannels,
  suggestedParams = [],
  connectedCallers = [],
  stateChannels = [],
  availableTransformers = [],
  onRefreshInputs,
}: InputsTabContentProps) {
  const pendingSuggestions = suggestedParams.filter(
    (s) => !inputChannels.some((c) => c.key === s.key),
  );

  // When pipeline callers exist (or suggestedParams has entries), restrict request vars to mapped step inputs.
  // When standalone (no callers), preserve existing request channels (e.g. default "message" channel).
  const hasCallerContract =
    connectedCallers.length > 0 || suggestedParams.length > 0;
  const mappedKeySet = hasCallerContract
    ? new Set(suggestedParams.map((s) => s.key))
    : null;

  const requestVars = inputChannels.filter((c) => {
    if (c.source === "custom") return false;
    if (mappedKeySet) return mappedKeySet.has(c.key);
    return true;
  });
  const customVars = inputChannels.filter((c) => c.source === "custom");

  const suggestionByKey = new Map<string, StartNodeSuggestedParam>();
  for (const s of suggestedParams) {
    if (!suggestionByKey.has(s.key)) suggestionByKey.set(s.key, s);
  }

  const globalIdx = (ch: LangGraphInputChannel) =>
    inputChannels.findIndex((c) => (c.id && ch.id ? c.id === ch.id : c === ch));

  const handleChange = (idx: number, changes: Partial<LangGraphInputChannel>) => {
    setInputChannels((prev) => prev.map((c, i) => (i === idx ? { ...c, ...changes } : c)));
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

      {/* ── Connected Pipeline Callers ── */}
      {connectedCallers.length > 0 && (
        <div className="flex flex-col gap-2 p-3 rounded-xl border border-sky-500/25 bg-sky-500/5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-sky-400">
              Invoked By Pipeline Steps ({connectedCallers.length})
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {connectedCallers.map((caller) => (
              <div
                key={`${caller.kind}:${caller.id}`}
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-background/80 border border-border/60 text-[10px] font-mono"
              >
                <span className="font-bold text-sky-400">{caller.method || "POST"}</span>
                <span className="text-foreground">{caller.label}</span>
                {caller.threadIdSource && (
                  <span className="inline-flex items-center gap-1 text-[9px] text-amber-400 border-l border-border/50 pl-1.5">
                    <Key className="w-2.5 h-2.5" />
                    thread_id ← {caller.threadIdSource}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Section 1: Incoming Request Variables ── */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between pb-2 border-b border-sky-500/20">
          <div className="flex items-center gap-2">
            <Globe className="w-3.5 h-3.5 text-sky-400" />
            <span className="text-xs font-semibold text-sky-400 uppercase tracking-wider">
              Incoming Request
            </span>
            <span className="text-[9px] text-muted-foreground font-mono">({requestVars.length})</span>
          </div>
          {onRefreshInputs && (
            <Button
              size="sm"
              variant="outline"
              className="h-6 text-[10px] border-sky-500/30 text-sky-400 hover:bg-sky-500/10 px-2 gap-1"
              onClick={onRefreshInputs}
              title="Check and sync configured input fields from connected endpoint"
            >
              <RefreshCw className="w-2.5 h-2.5" />
              <span>Sync</span>
            </Button>
          )}
        </div>

        {/* Suggested from endpoint */}
        {pendingSuggestions.length > 0 && (
          <div className="flex flex-col gap-1 rounded-xl border border-sky-500/20 bg-sky-500/5 p-3">
            <div className="flex items-center justify-between mb-1">
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-3 h-3 text-amber-400" />
                <span className="text-[10px] font-semibold text-amber-400">Available from endpoint</span>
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
                <span className={cn(
                  "text-[8px] font-mono font-bold px-1 py-0.5 rounded border shrink-0 uppercase",
                  TYPE_COLORS[s.type],
                )}>{s.type}</span>
                <span className="flex-1 text-xs font-mono">
                  {s.key}{s.required && <span className="text-rose-400 ml-0.5">*</span>}
                </span>
                {s.description && (
                  <span className="text-[9px] text-muted-foreground truncate max-w-[80px]">{s.description}</span>
                )}
                <Plus className="w-3 h-3 text-sky-400 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
              </div>
            ))}
          </div>
        )}

        {requestVars.map((ch) => (
          <ChannelEditor
            key={ch.id || `req_${globalIdx(ch)}`}
            input={ch}
            idx={globalIdx(ch)}
            suggestion={suggestionByKey.get(ch.key)}
            stateChannels={stateChannels}
            availableTransformers={availableTransformers}
            onChange={handleChange}
            onDelete={handleDelete}
          />
        ))}

        {requestVars.length === 0 && pendingSuggestions.length === 0 && (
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
        <div className="flex items-center justify-between pb-2">
          <div className="flex items-center gap-2">
            <Sliders className="w-3.5 h-3.5" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              Custom Variables
            </span>
            <span className="text-[9px] text-muted-foreground font-mono">({customVars.length})</span>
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
          <ChannelEditor
            key={ch.id || `custom_${globalIdx(ch)}`}
            input={ch}
            idx={globalIdx(ch)}
            stateChannels={stateChannels}
            availableTransformers={availableTransformers}
            onChange={handleChange}
            onDelete={handleDelete}
          />
        ))}

        {customVars.length === 0 && (
          <p className="text-xs text-muted-foreground italic text-center py-2">
            Add custom variables like <code className="font-mono not-italic">userId</code>, <code className="font-mono not-italic">sessionId</code> etc.
          </p>
        )}
      </div>

      {/* ── State mapping hint ── */}
      {stateChannels.length > 0 && (
        <div className="flex items-start gap-2 p-3 rounded-lg bg-primary/5 border border-primary/10 text-xs text-muted-foreground">
          <ArrowRight className="w-3.5 h-3.5 text-primary/50 mt-0.5 shrink-0" />
          <div>
            <p className="font-medium text-foreground/70 mb-0.5">Input to State Ingestion</p>
            <p>Each incoming request parameter can map to a state channel. Use Transitions or custom Transformer nodes to adapt shapes before invocation updates are folded by channel reducers.</p>
          </div>
        </div>
      )}
    </div>
  );
}
