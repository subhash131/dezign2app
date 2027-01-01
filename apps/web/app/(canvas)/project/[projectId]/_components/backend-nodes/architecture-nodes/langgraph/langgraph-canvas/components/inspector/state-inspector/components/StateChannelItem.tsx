import React, { useState, useMemo, useCallback, useEffect } from "react";
import { useReactFlow } from "@xyflow/react";
import { Trash2, Lock, Play, ChevronDown, GitMerge, Code2, Braces } from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { Label } from "@workspace/ui/components/label";
import { Badge } from "@workspace/ui/components/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { LocalInput } from "../../../../../../common";
import {
  BUILT_IN_REDUCERS,
  getSuggestedReducerCodeForChannelType,
  getSuggestedReducerPayloadSchemaForType,
  getChannelReducerName,
  collectLangGraphAvailableTypes,
  resolveChannelTypeSchema,
} from "../constants";
import {
  isLangGraphChannelType,
  DEFAULT_LANGGRAPH_MESSAGE_PACKAGE_IMPORTS,
  type LangGraphCanvasNode,
  type NodeDependencyItem,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { ChannelReducerConfig } from "./ChannelReducerConfig";
import type { LangGraphStateChannel, LangGraphCustomReducer } from "@/types/canvas";

export interface StateChannelItemProps {
  graphNodeId?: string;
  channel: LangGraphStateChannel;
  index: number;
  focusNonce?: number;
  customReducers: LangGraphCustomReducer[];
  customDependencies?: NodeDependencyItem[];
  onUpdateField: (
    index: number,
    changes: Partial<LangGraphStateChannel>,
  ) => void;
  onDeleteField: (index: number) => void;
  onTestChannel?: (channelKey: string, reducerName: string) => void;
  onOpenPackagesTab?: () => void;
  onAddCustomReducer?: (reducer: LangGraphCustomReducer) => void;
  onUpdateCustomReducer?: (
    idOrName: string,
    changes: Partial<LangGraphCustomReducer>,
  ) => void;
  onDeleteCustomReducer?: (idOrName: string) => void;
}

export function StateChannelItem({
  graphNodeId,
  channel: ch,
  index: idx,
  focusNonce,
  customReducers,
  customDependencies,
  onUpdateField,
  onDeleteField,
  onTestChannel,
  onOpenPackagesTab,
  onAddCustomReducer,
  onUpdateCustomReducer,
  onDeleteCustomReducer,
}: StateChannelItemProps) {
  const isCustom = !BUILT_IN_REDUCERS.some((r) => r.name === ch.reducer);
  const isBuiltin = ch.key === "messages";
  const matchedCustom = customReducers.find(
    (r) => r.name === ch.reducer || r.id === ch.reducer || r.targetField === ch.key,
  );

  // Collapsible state for this variable's Reducers section (defaults to expanded)
  const [isExpanded, setIsExpanded] = useState<boolean>(true);

  useEffect(() => {
    if (focusNonce !== undefined && focusNonce > 0) {
      setIsExpanded(true);
    }
  }, [focusNonce]);

  const { getNodes } = useReactFlow<LangGraphCanvasNode>();
  const allNodes = getNodes();
  const backendNodes = useBackendCanvasStore((s) => s.nodes);
  const availableCustomTypes = useMemo(
    () => collectLangGraphAvailableTypes(allNodes, backendNodes),
    [allNodes, backendNodes],
  );
  const activeChannelSchema = useMemo(
    () => resolveChannelTypeSchema(ch, availableCustomTypes),
    [ch, availableCustomTypes],
  );

  const initialValueString = useMemo(() => {
    if (isBuiltin || ch.key === "messages" || ch.type === "messages") {
      return "[]";
    }
    if (ch.defaultValue === undefined || ch.defaultValue === null) {
      return "";
    }
    if (typeof ch.defaultValue === "object") {
      try {
        return JSON.stringify(ch.defaultValue);
      } catch {
        return String(ch.defaultValue);
      }
    }
    return String(ch.defaultValue);
  }, [ch.defaultValue, ch.key, ch.type, isBuiltin]);

  const handleInitialValueChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const raw = e.target.value;
      if (ch.type === "string") {
        // Plain text - no quotes required. Strip wrapping quotes if user typed them.
        let parsedStr = raw;
        if (
          (raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2) ||
          (raw.startsWith("'") && raw.endsWith("'") && raw.length >= 2)
        ) {
          parsedStr = raw.slice(1, -1);
        }
        // If blank or "" or '', keep it empty string ""
        if (raw.trim() === "" || parsedStr.trim() === "" || parsedStr === '""' || parsedStr === "''") {
          onUpdateField(idx, { defaultValue: "" });
          return;
        }
        onUpdateField(idx, { defaultValue: parsedStr });
        return;
      }

      let parsed: LangGraphStateChannel["defaultValue"] = raw;
      if (raw === "") {
        onUpdateField(idx, { defaultValue: undefined });
        return;
      } else if (ch.type === "number") {
        if (raw.trim() === "-" || raw.trim() === "") {
          parsed = undefined;
        } else {
          const num = Number(raw);
          parsed = isNaN(num) ? raw : num;
        }
      } else if (ch.type === "boolean") {
        const lower = raw.trim().toLowerCase();
        if (lower === "true") parsed = true;
        else if (lower === "false") parsed = false;
        else parsed = raw;
      } else if (ch.type === "array" || ch.type === "object" || ch.customTypeId) {
        try {
          const jsonVal: unknown = JSON.parse(raw);
          if (
            typeof jsonVal === "string" ||
            typeof jsonVal === "number" ||
            typeof jsonVal === "boolean"
          ) {
            parsed = jsonVal;
          } else if (
            Array.isArray(jsonVal) &&
            jsonVal.every((item): item is string => typeof item === "string")
          ) {
            parsed = jsonVal;
          } else if (jsonVal && typeof jsonVal === "object" && !Array.isArray(jsonVal)) {
            const entries = Object.entries(jsonVal);
            if (
              entries.every(
                ([, val]) =>
                  typeof val === "string" ||
                  typeof val === "number" ||
                  typeof val === "boolean",
              )
            ) {
              const primitiveMap: Record<string, string | number | boolean> = {};
              for (const [key, val] of entries) {
                if (
                  typeof val === "string" ||
                  typeof val === "number" ||
                  typeof val === "boolean"
                ) {
                  primitiveMap[key] = val;
                }
              }
              parsed = primitiveMap;
            } else {
              parsed = raw;
            }
          } else {
            parsed = raw;
          }
        } catch {
          parsed = raw;
        }
      }

      onUpdateField(idx, { defaultValue: parsed });
    },
    [idx, ch.type, ch.customTypeId, onUpdateField],
  );

  const initialPlaceholder = useMemo(() => {
    if (isBuiltin || ch.key === "messages" || ch.type === "messages") return "[]";
    switch (ch.type) {
      case "number":
        return "0";
      case "boolean":
        return "false";
      case "array":
        return "[]";
      case "object":
        return ch.customTypeName ? `{/* ${ch.customTypeName} */}` : "{}";
      case "string":
      default:
        return "e.g., <blank>, hello, draft, pending";
    }
  }, [ch.key, ch.type, ch.customTypeName, isBuiltin]);

  return (
    <div
      className={`flex flex-col gap-3 p-3.5 rounded-xl border border-border/70 bg-card/70 shadow-xs backdrop-blur-sm text-xs transition-all ${
        isBuiltin ? "border-blue-500/30 bg-blue-500/[0.03]" : ""
      }`}
    >
      {/* ── State Var Header: Key & Actions ── */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-col gap-1 flex-1">
          <div className="flex items-center justify-between">
            <Label className="text-[10px] text-muted-foreground font-mono">
              State Variable #{idx + 1}
            </Label>
            {isBuiltin && (
              <div className="flex items-center gap-1 text-[9px] text-blue-400 font-mono">
                <Lock className="w-2.5 h-2.5" />
                <span>Built-in Chat State</span>
              </div>
            )}
          </div>
          <LocalInput
            className={`h-7 text-xs font-mono font-medium bg-background ${
              isBuiltin ? "cursor-not-allowed opacity-80" : ""
            }`}
            placeholder="e.g. messages, user_query, count"
            autoFocus={!ch.key && !isBuiltin}
            disabled={isBuiltin}
            value={ch.key}
            onChange={(e) => {
              if (!isBuiltin) {
                onUpdateField(idx, { key: e.target.value });
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
                e.target.blur();
              }
            }}
          />
        </div>

        <div className="self-end pb-0.5 flex items-center gap-0.5">
          {onTestChannel && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground hover:text-emerald-400 hover:bg-emerald-500/10 shrink-0 cursor-pointer"
              onClick={() => onTestChannel(ch.key, ch.reducer)}
              title={`Test ${ch.key} in testing tab`}
            >
              <Play className="w-3.5 h-3.5 fill-current" />
            </Button>
          )}
          {!isBuiltin && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10 shrink-0 cursor-pointer"
              onClick={() => onDeleteField(idx)}
              title="Delete state variable"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          )}
        </div>
      </div>

      {/* ── State Var Type, Initial Value & Summary ── */}
      <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 pt-2 border-t border-border/40">
        <div className="flex items-center gap-1.5 flex-1 min-w-[130px]">
          <Label className="text-[10px] text-muted-foreground font-mono shrink-0">
            Type
          </Label>
          <Select
            value={ch.customTypeId ? `custom:${ch.customTypeId}` : ch.type}
            disabled={isBuiltin}
            onValueChange={(v) => {
              if (v.startsWith("custom:")) {
                const typeId = v.replace("custom:", "");
                const targetType = availableCustomTypes.find((t) => t.id === typeId);
                const suggestedCode = getSuggestedReducerCodeForChannelType("object", targetType);
                const payloadSchema = getSuggestedReducerPayloadSchemaForType(
                  "object",
                  targetType,
                  false,
                  ch.key,
                  suggestedCode,
                );
                const reducerName = `${ch.key || targetType?.name || "state"}_reducer`;
                onUpdateField(idx, {
                  type: "object",
                  reducer: reducerName,
                  customReducerCode: suggestedCode,
                  reducerActions: payloadSchema.reducerActions,
                  reducerInputFields: payloadSchema.reducerInputFields,
                  customTypeId: typeId,
                  customTypeName: targetType?.name,
                  customTypeSchema: targetType,
                });
                if (matchedCustom && onUpdateCustomReducer) {
                  onUpdateCustomReducer(matchedCustom.id, {
                    name: reducerName,
                    code: suggestedCode,
                    targetField: ch.key,
                  });
                }
                return;
              }

              if (isLangGraphChannelType(v)) {
                const suggestedCode = getSuggestedReducerCodeForChannelType(v);
                const payloadSchema = getSuggestedReducerPayloadSchemaForType(
                  v,
                  undefined,
                  undefined,
                  ch.key,
                  suggestedCode,
                );
                const reducerName = `${ch.key || v}_reducer`;
                const hasMessageImports = ch.packageImports?.some(
                  (p) => p.packageName === "@langchain/core/messages",
                );
                onUpdateField(idx, {
                  type: v,
                  reducer: reducerName,
                  customReducerCode: suggestedCode,
                  reducerActions: payloadSchema.reducerActions,
                  reducerInputFields: payloadSchema.reducerInputFields,
                  customTypeId: undefined,
                  customTypeName: undefined,
                  customTypeSchema: undefined,
                  ...(v === "messages" && !hasMessageImports
                    ? {
                        packageImports: [
                          ...(ch.packageImports || []),
                          ...DEFAULT_LANGGRAPH_MESSAGE_PACKAGE_IMPORTS,
                        ],
                      }
                    : {}),
                });
                if (matchedCustom && onUpdateCustomReducer) {
                  onUpdateCustomReducer(matchedCustom.id, {
                    name: reducerName,
                    code: suggestedCode,
                    targetField: ch.key,
                  });
                }
              }
            }}
          >
            <SelectTrigger
              className={`h-7 text-xs bg-background font-mono flex-1 ${
                isBuiltin ? "cursor-not-allowed opacity-80" : ""
              }`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="messages">messages</SelectItem>
              <SelectItem value="string">string</SelectItem>
              <SelectItem value="number">number</SelectItem>
              <SelectItem value="boolean">boolean</SelectItem>
              <SelectItem value="array">array</SelectItem>
              <SelectItem value="object">object (generic)</SelectItem>
              {availableCustomTypes.length > 0 && (
                <>
                  <div className="px-2 py-1 text-[10px] uppercase font-bold text-cyan-400 bg-cyan-500/10 rounded-sm my-1 flex items-center gap-1 font-mono">
                    <Braces className="w-3 h-3" /> Custom Types
                  </div>
                  {availableCustomTypes.map((t) => (
                    <SelectItem
                      key={t.id}
                      value={`custom:${t.id}`}
                      className="text-xs font-mono text-cyan-300"
                    >
                      {t.name} ({t.kind})
                    </SelectItem>
                  ))}
                </>
              )}
            </SelectContent>
          </Select>
          {(ch.customTypeName || activeChannelSchema?.name) && (
            <Badge
              variant="secondary"
              className="text-[9px] h-5 px-1.5 font-mono bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 shrink-0"
              title={
                activeChannelSchema?.packageSource
                  ? `From ${activeChannelSchema.packageSource}`
                  : undefined
              }
            >
              {ch.customTypeName || activeChannelSchema?.name}
              {ch.type === "messages" ? "[]" : ""}
            </Badge>
          )}
        </div>

        {/* Initial Value LocalInput */}
        <div className="flex items-center gap-1.5 flex-1 min-w-[130px]">
          <Label className="text-[10px] text-muted-foreground font-mono shrink-0">
            Initial
          </Label>
          <LocalInput
            className={`h-7 text-xs font-mono bg-background flex-1 ${
              isBuiltin ? "cursor-not-allowed opacity-75" : ""
            }`}
            placeholder={initialPlaceholder}
            disabled={isBuiltin}
            value={initialValueString}
            onChange={handleInitialValueChange}
            debounceMs={150}
            title={
              isBuiltin
                ? "Built-in chat state defaults to empty messages []"
                : "Initial default value for this channel"
            }
          />
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[10px] text-muted-foreground font-mono">Reducer:</span>
          <Badge
            variant="secondary"
            className="text-[9px] h-5 px-1.5 font-mono bg-secondary/60 text-foreground border border-border/60"
          >
            {getChannelReducerName(ch.key)}
          </Badge>
        </div>
      </div>

      {/* ── Collapsible Reducer Function ── */}
      <div className="flex flex-col gap-2 pt-2 border-t border-border/40">
        <div className="flex items-center justify-between w-full">
          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            className="flex items-center gap-1.5 text-left transition-colors cursor-pointer group py-0.5"
          >
            <Code2 className="w-3.5 h-3.5 text-muted-foreground group-hover:text-foreground transition-colors" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-foreground group-hover:text-primary transition-colors">
              Reducer Function
            </span>
            <Badge
              variant="outline"
              className="text-[8px] h-3.5 px-1 py-0 uppercase font-mono text-muted-foreground border-border/60"
            >
              (prev, next) =&gt; merged
            </Badge>
          </button>

          <div className="flex items-center gap-2">
            {onTestChannel && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 text-[10px] text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/10 border-emerald-500/30 gap-1 font-medium cursor-pointer"
                onClick={() =>
                  onTestChannel(ch.key, ch.reducer || `${ch.key || "var"}_reducer`)
                }
                title="Test reducer in the testing playground"
              >
                <Play className="w-2.5 h-2.5 fill-current" />
                <span>Test Reducer</span>
              </Button>
            )}

            <button
              type="button"
              onClick={() => setIsExpanded((prev) => !prev)}
              className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors cursor-pointer py-0.5"
            >
              <span>{isExpanded ? "Collapse" : "Expand"}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                  isExpanded ? "rotate-180" : ""
                }`}
              />
            </button>
          </div>
        </div>

        {isExpanded && (
          <div className="animate-in fade-in-50 slide-in-from-top-1 duration-150 pt-1">
            <ChannelReducerConfig
              graphNodeId={graphNodeId}
              channel={
                activeChannelSchema
                  ? {
                      ...ch,
                      customTypeSchema: activeChannelSchema,
                    }
                  : ch
              }
              index={idx}
              customReducers={customReducers}
              customDependencies={customDependencies}
              availableCustomTypes={availableCustomTypes}
              onUpdateField={onUpdateField}
              onTestChannel={onTestChannel}
              onOpenPackagesTab={onOpenPackagesTab}
              onAddCustomReducer={onAddCustomReducer}
              onUpdateCustomReducer={onUpdateCustomReducer}
              onDeleteCustomReducer={onDeleteCustomReducer}
            />
          </div>
        )}
      </div>
    </div>
  );
}
