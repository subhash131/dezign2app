"use client";

import React, { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { Label } from "@workspace/ui/components/label";
import { Button } from "@workspace/ui/components/button";
import { Badge } from "@workspace/ui/components/badge";
import {
  Layers,
  Plus,
  Trash2,
  AlertCircle,
  Type,
  GitMerge,
  ChevronDown,
  ArrowLeft,
  Code2,
  RotateCcw,
  Sparkles,
  Braces,
  Play,
  Expand,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog";
import {
  GlobalStoreField,
  GlobalStoreAction,
  JsonValue,
  CustomTypeItem,
  NodeDependencyItem,
  StateRenderComponent,
  StoreActionType,
} from "@workspace/canvas/types";
import { isTypesNode } from "@workspace/canvas";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { TypeCombobox } from "../TypeCombobox";
import { LocalInput } from "../../backend-nodes/architecture-nodes/shared";
import { cn } from "@workspace/ui/lib/utils";
import { ReducerCodeEditor } from "../../shared/business-logic-block/components/ReducerCodeEditor";
import { ReducerInputFieldsSection } from "../../shared/business-logic-block/components/ReducerInputFieldsSection";
import { ReducerTypeImportsSection } from "../../shared/business-logic-block/components/ReducerTypeImportsSection";
import { TransformerPackageImportsSection } from "../transformer-config/TransformerPackageImportsSection";
import {
  getSuggestedReducerCodeForChannelType,
  getSuggestedReducerPayloadSchemaForType,
  extractActionsFromReducerCode,
  extractActionGroupsFromReducerCode,
  generateSchemaAwareReducerCode,
  generateSchemaAwareArrayReducerCode,
  isReducerCodeCompatibleWithType,
  REDUCER_CODE_PRESETS,
  getAvailableCustomTypes,
  resolveCustomType,
  extractFieldsFromCustomType,
} from "../../backend-nodes/architecture-nodes/langgraph/langgraph-canvas/components/inspector/state-inspector/constants";
import { getSupportedActionsForType } from "../../backend-nodes/architecture-nodes/nodes/frontend/StateStoreNode";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";

export const STRING_REDUCER_PRESETS = {
  standard: REDUCER_CODE_PRESETS.string,
  replace: `(prev, next) => {
  const hasObjNext = typeof next === "object" && next !== null && !Array.isArray(next);
  const payloadObj =
    hasObjNext && "payload" in next && typeof next.payload === "object" && next.payload !== null && !Array.isArray(next.payload)
      ? next.payload
      : (hasObjNext ? next : undefined);
  const raw =
    payloadObj && "value" in payloadObj && payloadObj.value !== undefined
      ? payloadObj.value
      : (hasObjNext && "payload" in next ? undefined : next);
  return raw !== undefined && raw !== null ? String(raw) : (prev ?? "");
}`,
};

export const BOOLEAN_REDUCER_PRESETS = {
  standard: REDUCER_CODE_PRESETS.boolean,
  replace: `(prev, next) => {
  const hasObjNext = typeof next === "object" && next !== null && !Array.isArray(next);
  const payloadObj =
    hasObjNext && "payload" in next && typeof next.payload === "object" && next.payload !== null && !Array.isArray(next.payload)
      ? next.payload
      : (hasObjNext ? next : undefined);
  const raw =
    payloadObj && "value" in payloadObj && payloadObj.value !== undefined
      ? payloadObj.value
      : (hasObjNext && "payload" in next ? undefined : next);
  if (typeof raw === "boolean") return raw;
  if (raw === "true") return true;
  if (raw === "false") return false;
  return Boolean(raw);
}`,
};

export const NUMBER_REDUCER_PRESETS = {
  standard: REDUCER_CODE_PRESETS.number,
  sum: `(prev, next) => {
  const current = typeof prev === "number" && !Number.isNaN(prev) ? prev : 0;
  const hasObjNext = typeof next === "object" && next !== null && !Array.isArray(next);
  const action = hasObjNext && "action" in next ? next.action : undefined;
  const payloadObj =
    hasObjNext && "payload" in next && typeof next.payload === "object" && next.payload !== null && !Array.isArray(next.payload)
      ? next.payload
      : (hasObjNext ? next : undefined);
  const raw =
    payloadObj && "value" in payloadObj && payloadObj.value !== undefined
      ? payloadObj.value
      : (hasObjNext && "payload" in next ? undefined : next);
  const num = Number(raw);
  const isValid = !Number.isNaN(num) && raw !== undefined && raw !== null;

  if (!action || action === "" || action === "default" || action === "add") {
    return current + (isValid ? num : 0);
  }
  if (action === "replace" || action === "set") {
    return isValid ? num : current;
  }
  if (action === "reset" || action === "clear") {
    return 0;
  }
  return current;
}`,
  replace: `(prev, next) => {
  const hasObjNext = typeof next === "object" && next !== null && !Array.isArray(next);
  const payloadObj =
    hasObjNext && "payload" in next && typeof next.payload === "object" && next.payload !== null && !Array.isArray(next.payload)
      ? next.payload
      : (hasObjNext ? next : undefined);
  const raw =
    payloadObj && "value" in payloadObj && payloadObj.value !== undefined
      ? payloadObj.value
      : (hasObjNext && "payload" in next ? undefined : next);
  const num = Number(raw);
  return !Number.isNaN(num) && raw !== undefined && raw !== null ? num : (prev ?? 0);
}`,
};

export const ARRAY_REDUCER_PRESETS = {
  standard: REDUCER_CODE_PRESETS.array,
  appendOnly: `(prev, next) => {
  const prevArr = Array.isArray(prev) ? prev : [];
  const hasObjNext = typeof next === "object" && next !== null && !Array.isArray(next);
  const payloadObj =
    hasObjNext && "payload" in next && typeof next.payload === "object" && next.payload !== null && !Array.isArray(next.payload)
      ? next.payload
      : (hasObjNext ? next : undefined);
  const incoming = hasObjNext
    ? (payloadObj && "value" in payloadObj && payloadObj.value !== undefined
        ? payloadObj.value
        : ("value" in next && next.value !== undefined ? next.value : undefined))
    : next;
  const items = Array.isArray(incoming) ? incoming : (incoming != null ? [incoming] : []);
  return items.length === 0 ? prevArr : [...prevArr, ...items];
}`,
  replace: `(prev, next) => {
  const prevArr = Array.isArray(prev) ? prev : [];
  const hasObjNext = typeof next === "object" && next !== null && !Array.isArray(next);
  const payloadObj =
    hasObjNext && "payload" in next && typeof next.payload === "object" && next.payload !== null && !Array.isArray(next.payload)
      ? next.payload
      : (hasObjNext ? next : undefined);
  const raw = hasObjNext
    ? (payloadObj && "value" in payloadObj && payloadObj.value !== undefined
        ? payloadObj.value
        : ("value" in next && next.value !== undefined ? next.value : undefined))
    : next;
  const nextArr = Array.isArray(raw) ? raw : (raw != null ? [raw] : []);
  return nextArr.length === prevArr.length && nextArr.every((it, i) => Object.is(it, prevArr[i])) ? prevArr : nextArr;
}`,
};

export interface StoreFieldsSectionProps {
  nodeId?: string;
  fields: GlobalStoreField[];
  actions?: GlobalStoreAction[];
  customDependencies?: NodeDependencyItem[];
  selectedFieldId?: string | null;
  onClearSelectedField?: () => void;
  onAddField: () => void;
  onUpdateField: (fieldId: string, patch: Partial<GlobalStoreField>) => void;
  onRemoveField: (fieldId: string) => void;
  onSelectFieldAction?: (fieldId: string, actionType: StoreActionType | "none", actionId?: string) => void;
  onOpenTestForField?: (field: GlobalStoreField) => void;
  onOpenPackagesTab?: () => void;
}

interface StoreVariableCardProps {
  nodeId?: string;
  field: GlobalStoreField;
  index: number;
  isDuplicate?: boolean;
  isSelected?: boolean;
  availableCustomTypes: CustomTypeItem[];
  customDependencies?: NodeDependencyItem[];
  allNodes?: ReturnType<typeof useBackendCanvasStore.getState>["nodes"];
  onUpdateField: (fieldId: string, patch: Partial<GlobalStoreField>) => void;
  onRemoveField: (fieldId: string) => void;
  onOpenTestForField?: (field: GlobalStoreField) => void;
  onOpenPackagesTab?: () => void;
}

const StoreVariableCard = React.memo(function StoreVariableCard({
  nodeId,
  field,
  index,
  isDuplicate = false,
  isSelected = false,
  availableCustomTypes,
  customDependencies = [],
  allNodes,
  onUpdateField,
  onRemoveField,
  onOpenTestForField,
  onOpenPackagesTab,
}: StoreVariableCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [isExpanded, setIsExpanded] = useState<boolean>(true);
  const [isDialogOpen, setIsDialogOpen] = useState<boolean>(false);

  useEffect(() => {
    if (isSelected && cardRef.current) {
      cardRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [isSelected]);

  const isArray = Boolean(field.isArray || field.type?.endsWith("[]"));
  const baseType = (field.type || "string").replace(/\[\]$/, "").trim();
  const matchedCustomType = useMemo(
    () =>
      resolveCustomType({
        availableTypes: availableCustomTypes,
        typeName: baseType,
        typeId: field.customTypeId,
      }),
    [availableCustomTypes, baseType, field.customTypeId],
  );

  const reducerName = field.reducer || `${field.name || "state"}_reducer`;

  // Compute recommended code dynamically for this field type, schema & array status
  const recommendedCode = useMemo(() => {
    return getSuggestedReducerCodeForChannelType(field.type, matchedCustomType, isArray);
  }, [field.type, matchedCustomType, isArray]);

  const currentCode = field.customReducerCode || recommendedCode;

  // Auto-migrate legacy, empty, or type-mismatched reducer code to the dynamically generated template
  const prevTypeRef = useRef(field.type);
  const prevIsArrayRef = useRef(isArray);

  useEffect(() => {
    const typeChanged =
      prevTypeRef.current !== field.type || prevIsArrayRef.current !== isArray;
    prevTypeRef.current = field.type;
    prevIsArrayRef.current = isArray;

    const raw = field.customReducerCode;
    const isLegacyOrEmpty = !raw || !raw.trim() || !raw.includes("action");
    const isTypeMismatch = Boolean(
      raw && !isReducerCodeCompatibleWithType(raw, field.type, isArray),
    );
    const isGenericOnTypedSchema = Boolean(
      matchedCustomType &&
        !isArray &&
        (!raw ||
          raw === REDUCER_CODE_PRESETS.object ||
          !raw.includes("Initial shape guaranteed by type schema")),
    );
    const isSchemaMismatch = Boolean(
      matchedCustomType &&
        !isArray &&
        raw &&
        raw.includes("Initial shape guaranteed by type schema") &&
        extractFieldsFromCustomType(matchedCustomType).some((f) => !raw.includes(`${f.name}:`)),
    );
    const isArrayWithObjectReducer = Boolean(
      isArray &&
        raw &&
        raw.includes("Initial shape guaranteed by type schema"),
    );
    const hasLegacySetterMutate = Boolean(
      raw &&
        (raw.includes('action === "setter"') ||
          raw.includes('action === "mutate"')),
    );

    if (typeChanged || isLegacyOrEmpty || isTypeMismatch || isArrayWithObjectReducer || isGenericOnTypedSchema || isSchemaMismatch || hasLegacySetterMutate) {
      const suggested = getSuggestedReducerCodeForChannelType(
        field.type,
        matchedCustomType,
        isArray,
      );
      const standardActions = getSupportedActionsForType(field.type, isArray, field.name, matchedCustomType);
      const payloadSchema = getSuggestedReducerPayloadSchemaForType(
        field.type,
        matchedCustomType,
        isArray,
        field.name,
        suggested,
      );
      onUpdateField(field.id, {
        customReducerCode: suggested,
        actions: standardActions,
        ...(typeChanged || field.reducerActions === undefined
          ? { reducerActions: payloadSchema.reducerActions }
          : {}),
        ...(typeChanged || field.reducerInputFields === undefined
          ? { reducerInputFields: payloadSchema.reducerInputFields }
          : {}),
        defaultValue: isArray && (field.defaultValue === "" || field.defaultValue === null || field.defaultValue === undefined) ? [] : field.defaultValue,
        customTypeId: matchedCustomType?.id || field.customTypeId,
      });
    }
  }, [field.id, field.name, field.type, isArray, field.customReducerCode, matchedCustomType, onUpdateField]);

  // Auto-detect action types from reducer code + type defaults
  const detectedActions = useMemo(() => {
    const fromCode = extractActionsFromReducerCode(currentCode);
    if (fromCode.length > 0) return fromCode;
    return getSupportedActionsForType(field.type, isArray, field.name, matchedCustomType);
  }, [currentCode, field.type, isArray, field.name, matchedCustomType]);

  // Grouped action names for UI badge display (joins OR branches with ' | ')
  const detectedActionGroups = useMemo(() => {
    const groups = extractActionGroupsFromReducerCode(currentCode);
    if (groups.length > 0) {
      return groups.map((g) => (g.length > 1 ? g.join(" | ") : g[0]));
    }
    return getSupportedActionsForType(field.type, isArray, field.name, matchedCustomType);
  }, [currentCode, field.type, isArray, field.name, matchedCustomType]);

  const handleNameChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const nextName = e.target.value;
      const patch: Partial<GlobalStoreField> = { name: nextName };
      if (!field.reducer || field.reducer === `${field.name}_reducer` || field.reducer.endsWith("_reducer")) {
        patch.reducer = `${nextName.trim() || "state"}_reducer`;
      }
      onUpdateField(field.id, patch);
    },
    [field.id, field.name, field.reducer, onUpdateField],
  );

  const handleTypeChange = useCallback(
    (selectedBase: string) => {
      const cleanBase = selectedBase.replace(/\[\]$/, "").trim();
      const targetIsArray = isArray || cleanBase === "array";
      const newType = targetIsArray ? (cleanBase === "array" ? "array" : `${cleanBase}[]`) : cleanBase;
      const customMatch = resolveCustomType({
        availableTypes: availableCustomTypes,
        typeName: cleanBase,
      });
      const newActions = getSupportedActionsForType(newType, targetIsArray, field.name, customMatch);
      const newSuggestedCode = getSuggestedReducerCodeForChannelType(
        newType,
        customMatch,
        targetIsArray,
      );
      const payloadSchema = getSuggestedReducerPayloadSchemaForType(
        newType,
        customMatch,
        targetIsArray,
        field.name,
        newSuggestedCode,
      );

      const patch: Partial<GlobalStoreField> = {
        type: newType,
        isArray: targetIsArray,
        actions: newActions,
        reducerActions: payloadSchema.reducerActions,
        reducerInputFields: payloadSchema.reducerInputFields,
        customReducerCode: newSuggestedCode,
        customTypeId: customMatch?.id,
        customTypeGroupId: undefined,
      };

      if (customMatch && !targetIsArray && (field.defaultValue === "" || field.defaultValue === undefined)) {
        patch.defaultValue = null;
      } else if (targetIsArray && (field.defaultValue === "" || field.defaultValue === undefined || field.defaultValue === null)) {
        patch.defaultValue = [];
      }

      onUpdateField(field.id, patch);
    },
    [field.id, field.name, field.defaultValue, field.customTypeId, isArray, availableCustomTypes, onUpdateField],
  );

  const handleToggleArray = useCallback(() => {
    if (isArray) {
      const newType = baseType === "array" ? "string" : baseType;
      const customMatch = resolveCustomType({
        availableTypes: availableCustomTypes,
        typeName: newType,
        typeId: field.customTypeId,
      });
      const newActions = getSupportedActionsForType(newType, false, field.name, customMatch);
      const newSuggestedCode = getSuggestedReducerCodeForChannelType(newType, customMatch, false);
      const payloadSchema = getSuggestedReducerPayloadSchemaForType(
        newType,
        customMatch,
        false,
        field.name,
        newSuggestedCode,
      );
      onUpdateField(field.id, {
        type: newType,
        isArray: false,
        defaultValue: customMatch ? null : "",
        actions: newActions,
        reducerActions: payloadSchema.reducerActions,
        reducerInputFields: payloadSchema.reducerInputFields,
        customReducerCode: newSuggestedCode,
        customTypeId: customMatch?.id || field.customTypeId,
      });
    } else {
      const newType = baseType === "array" ? "array" : `${baseType}[]`;
      const customMatch = resolveCustomType({
        availableTypes: availableCustomTypes,
        typeName: baseType,
        typeId: field.customTypeId,
      });
      const newActions = getSupportedActionsForType(newType, true, field.name, customMatch);
      const newSuggestedCode = getSuggestedReducerCodeForChannelType(newType, customMatch, true);
      const payloadSchema = getSuggestedReducerPayloadSchemaForType(
        newType,
        customMatch,
        true,
        field.name,
        newSuggestedCode,
      );
      onUpdateField(field.id, {
        type: newType,
        isArray: true,
        defaultValue: [],
        actions: newActions,
        reducerActions: payloadSchema.reducerActions,
        reducerInputFields: payloadSchema.reducerInputFields,
        customReducerCode: newSuggestedCode,
        customTypeId: customMatch?.id || field.customTypeId,
      });
    }
  }, [field.id, field.customTypeId, isArray, baseType, availableCustomTypes, onUpdateField]);

  const defaultString = useMemo(() => {
    if (field.defaultValue === undefined || field.defaultValue === null) {
      return "";
    }
    if (typeof field.defaultValue === "object") {
      try {
        return JSON.stringify(field.defaultValue);
      } catch {
        return String(field.defaultValue);
      }
    }
    return String(field.defaultValue);
  }, [field.defaultValue]);

  const initialPlaceholder = useMemo(() => {
    if (isArray) return "[]";
    switch (baseType) {
      case "number":
        return "0";
      case "boolean":
        return "false";
      case "array":
        return "[]";
      case "object":
        return matchedCustomType ? `{/* ${matchedCustomType.name} */}` : "{}";
      case "string":
      default:
        return "e.g., <blank>, draft, user_123";
    }
  }, [isArray, baseType, matchedCustomType]);

  const handleDefaultChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const raw = e.target.value;
      if (baseType === "string" && !isArray) {
        let parsedStr = raw;
        if (
          (raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2) ||
          (raw.startsWith("'") && raw.endsWith("'") && raw.length >= 2)
        ) {
          parsedStr = raw.slice(1, -1);
        }
        if (raw.trim() === "" || parsedStr.trim() === "" || parsedStr === '""' || parsedStr === "''") {
          onUpdateField(field.id, { defaultValue: "" });
          return;
        }
        onUpdateField(field.id, { defaultValue: parsedStr });
        return;
      }

      let val: JsonValue | undefined = raw;
      if (raw === "") {
        val = undefined;
      } else if (isArray || baseType === "object" || matchedCustomType) {
        try {
          val = JSON.parse(raw);
        } catch {
          val = raw;
        }
      } else if (baseType === "number") {
        if (raw.trim() === "" || raw === "-") {
          val = undefined;
        } else {
          const num = Number(raw);
          val = isNaN(num) ? raw : num;
        }
      } else if (baseType === "boolean") {
        const lower = raw.trim().toLowerCase();
        if (lower === "true") val = true;
        else if (lower === "false") val = false;
        else val = raw;
      }
      onUpdateField(field.id, { defaultValue: val });
    },
    [field.id, isArray, baseType, matchedCustomType, onUpdateField],
  );

  const handleApplyPreset = useCallback(
    (code: string) => {
      const extracted = extractActionsFromReducerCode(code);
      const standard = getSupportedActionsForType(field.type, isArray, field.name, matchedCustomType);
      const mergedActions = Array.from(new Set([...standard, ...extracted]));
      const payloadSchema = getSuggestedReducerPayloadSchemaForType(
        field.type,
        matchedCustomType,
        isArray,
        field.name,
        code,
      );
      onUpdateField(field.id, {
        customReducerCode: code,
        actions: mergedActions,
        reducerActions: payloadSchema.reducerActions,
        reducerInputFields: payloadSchema.reducerInputFields,
      });
    },
    [field.id, field.name, field.type, isArray, matchedCustomType, onUpdateField],
  );

  const handleCodeChange = useCallback(
    (newCode: string) => {
      const extracted = extractActionsFromReducerCode(newCode);
      const standard = getSupportedActionsForType(field.type, isArray, field.name, matchedCustomType);
      const mergedActions = Array.from(new Set([...standard, ...extracted]));
      onUpdateField(field.id, {
        customReducerCode: newCode,
        actions: mergedActions,
      });
    },
    [field.id, field.name, field.type, isArray, matchedCustomType, onUpdateField],
  );

  const handleResetToSuggested = useCallback(() => {
    const payloadSchema = getSuggestedReducerPayloadSchemaForType(
      field.type,
      matchedCustomType,
      isArray,
      field.name,
      recommendedCode,
    );
    onUpdateField(field.id, {
      customReducerCode: recommendedCode,
      actions: getSupportedActionsForType(field.type, isArray, field.name, matchedCustomType),
      reducerActions: payloadSchema.reducerActions,
      reducerInputFields: payloadSchema.reducerInputFields,
    });
  }, [field.id, field.name, field.type, isArray, matchedCustomType, recommendedCode, onUpdateField]);

  return (
    <div
      ref={cardRef}
      className={cn(
        "rounded-xl border bg-card/70 shadow-xs overflow-hidden transition-all text-xs backdrop-blur-sm",
        isDuplicate
          ? "border-destructive/60 bg-destructive/5"
          : isSelected
            ? "border-border ring-1 ring-border"
            : "border-border/70",
      )}
    >
      {/* ── State Var Header: Index, Key & Fast Actions (LangGraph StateChannelItem style) ── */}
      <div className="flex items-center justify-between p-3 pb-2 gap-2 bg-muted/20 border-b border-border/40">
        <div className="flex flex-col gap-1 flex-1 min-w-0">
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-muted-foreground font-mono font-medium">
              State Variable #{index + 1}
            </span>
            <div className="flex items-center gap-1.5">
              <Badge
                variant="secondary"
                className="text-[9px] px-1.5 py-0 h-4 border border-border/60 bg-secondary/60 text-foreground font-mono font-semibold flex items-center gap-1"
                title={`1 Reducer: ${reducerName} (${detectedActionGroups.length} actions)`}
              >
                <GitMerge size={9} />
                <span>{reducerName}</span>
              </Badge>
              <Badge
                variant="secondary"
                className="text-[8.5px] px-1.5 py-0 h-4 font-mono text-muted-foreground"
              >
                {detectedActionGroups.length} actions
              </Badge>
            </div>
          </div>
          <LocalInput
            value={field.name}
            onChange={handleNameChange}
            placeholder="e.g. cartItems, user_query, counter"
            debounceMs={150}
            className={cn(
              "h-7 text-xs font-mono font-medium bg-background",
              isDuplicate && "border-destructive text-destructive focus-visible:ring-destructive",
            )}
          />
        </div>

        <div className="self-end pb-0.5 flex items-center gap-1 shrink-0">
          {onOpenTestForField && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground hover:text-emerald-400 hover:bg-emerald-500/10 shrink-0 cursor-pointer"
              onClick={() => onOpenTestForField(field)}
              title={`Test ${field.name} in Live Test Area`}
            >
              <Play className="w-3.5 h-3.5 fill-current" />
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => onRemoveField(field.id)}
            className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10 shrink-0 cursor-pointer"
            title="Delete state variable"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>

      {isDuplicate && (
        <div className="flex items-center gap-1.5 px-3 py-1 bg-destructive/15 text-destructive text-[10px] font-medium font-sans border-b border-destructive/20">
          <AlertCircle size={11} className="shrink-0" />
          <span>Duplicate variable name &quot;{field.name}&quot;. Variable names must be unique.</span>
        </div>
      )}

      {/* ── Variable Properties Row: Type, Array, Optional, Initial Value, UI Component ── */}
      <div className="p-3 space-y-2.5 bg-background/40">
        <div className="flex items-start gap-2 flex-wrap sm:flex-nowrap">
          <div className="flex items-start gap-1 flex-1 min-w-[130px]">
            <Label className="text-[10px] text-muted-foreground font-mono shrink-0 pt-1.5">
              Type
            </Label>
            <TypeCombobox
              value={baseType}
              onValueChange={handleTypeChange}
              allNodes={allNodes}
              includeDatabaseTables
              wrapperClassName="flex-1"
              className="w-full h-7 text-[11px] bg-background/60 border border-border/50"
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              title={isArray ? "Array type active (click to make single)" : "Single value (click to make array [])"}
              className={cn(
                "h-7 px-2 font-mono text-xs font-bold shrink-0 rounded-md transition-all cursor-pointer mt-0",
                isArray
                  ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 shadow-xs hover:bg-cyan-500/30"
                  : "bg-secondary/60 text-muted-foreground hover:bg-secondary hover:text-foreground border border-border/40",
              )}
              onClick={handleToggleArray}
            >
              []
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              title={field.required === false ? "Optional (?) active" : "Required — click to make optional (?)"}
              className={cn(
                "h-7 px-2 font-mono text-xs font-bold shrink-0 rounded-md transition-all cursor-pointer",
                field.required === false
                  ? "bg-amber-500/20 text-amber-500 border border-amber-500/40 shadow-xs"
                  : "bg-secondary/60 text-muted-foreground hover:bg-secondary hover:text-foreground border border-border/40",
              )}
              onClick={() => onUpdateField(field.id, { required: field.required === false ? true : false })}
            >
              ?
            </Button>
          </div>

          {/* Initial Value */}
          <div className="flex items-center gap-1.5 flex-1 min-w-[130px]">
            <Label className="text-[10px] text-muted-foreground font-mono shrink-0">
              Initial
            </Label>
            <LocalInput
              value={defaultString}
              onChange={handleDefaultChange}
              debounceMs={150}
              placeholder={initialPlaceholder}
              className="h-7 text-xs font-mono bg-background flex-1"
            />
          </div>
        </div>

        {/* UI Render Binding Component Selector */}
        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-border/30 text-[11px]">
          <span className="text-[10px] text-muted-foreground font-mono flex items-center gap-1">
            <Type size={11} className="text-muted-foreground" />
            <span>UI Render Binding:</span>
          </span>
          <Select
            value={field.suggestedComponent || (baseType === "boolean" ? "switch" : baseType === "number" || baseType === "string" ? "input" : "badge")}
            onValueChange={(val: string) => {
              if (
                val === "input" ||
                val === "badge" ||
                val === "button" ||
                val === "switch" ||
                val === "card" ||
                val === "progress"
              ) {
                onUpdateField(field.id, { suggestedComponent: val });
              }
            }}
          >
            <SelectTrigger className="h-6 text-[10px] font-mono bg-background/60 w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="input" className="text-xs">Input (Two-way sync)</SelectItem>
              <SelectItem value="badge" className="text-xs">Badge (Display tag)</SelectItem>
              <SelectItem value="button" className="text-xs">Button (Clickable state)</SelectItem>
              <SelectItem value="switch" className="text-xs">Switch (Toggle boolean)</SelectItem>
              <SelectItem value="card" className="text-xs">Card (Metric card)</SelectItem>
              <SelectItem value="progress" className="text-xs">Progress (Progress bar)</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* ── Collapsible 1 Reducer Function & Action Dispatchers (ChannelReducerConfig style) ── */}
        <div className="flex flex-col gap-2 pt-2 border-t border-border/40">
          <div className="flex items-center justify-between w-full">
            <button
              type="button"
              onClick={() => setIsExpanded((prev) => !prev)}
              className="flex items-center gap-1.5 text-left transition-colors cursor-pointer group py-0.5"
            >
              <Code2 className="w-3.5 h-3.5 text-muted-foreground group-hover:text-foreground transition-colors" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-foreground group-hover:text-primary transition-colors font-mono">
                Reducer Function
              </span>
              <Badge
                variant="outline"
                className="text-[8px] h-3.5 px-1 py-0 uppercase font-mono text-muted-foreground border-border/60"
              >
                (prev, next) =&gt; newState
              </Badge>
            </button>

            <div className="flex items-center gap-2">
              {onOpenTestForField && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-5 text-[9px] px-1.5 text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/10 border-emerald-500/30 gap-1 font-medium cursor-pointer"
                  onClick={() => onOpenTestForField(field)}
                  title="Test reducer in the Live Test Area"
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
            <div className="animate-in fade-in-50 slide-in-from-top-1 duration-150 pt-1 space-y-2">
              {/* Presets Action Pills (Like LangGraph ChannelReducerConfig) */}
              <div className="flex flex-col gap-1.5 p-2 rounded-lg bg-secondary/15 border border-border/60">
                <div className="flex items-center justify-between text-[10px] text-muted-foreground font-mono">
                  <span className="flex items-center gap-1">
                    <Sparkles size={11} className="text-muted-foreground" />
                    <span>Action Presets for {field.type}:</span>
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setIsDialogOpen(true)}
                      className="h-5 px-1.5 text-[9px] text-muted-foreground hover:text-foreground cursor-pointer gap-1"
                      title="Open in full modal editor"
                    >
                      <Expand size={9} />
                      <span>Modal</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-5 px-1.5 text-[9px] text-muted-foreground hover:text-foreground cursor-pointer"
                      onClick={handleResetToSuggested}
                      title="Reset to recommended template"
                    >
                      <RotateCcw size={9} className="mr-1" />
                      <span>Reset</span>
                    </Button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 items-center">
                  {baseType === "string" && !isArray && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleApplyPreset(STRING_REDUCER_PRESETS.standard)}
                        className="text-[8.5px] px-2 py-0.5 rounded bg-secondary/60 hover:bg-secondary text-foreground font-mono transition-colors cursor-pointer border border-border/70 font-semibold"
                        title="Supports actions: set, append, prepend, reset"
                      >
                        ⚡ Actions (set/append/prepend/reset)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyPreset(STRING_REDUCER_PRESETS.replace)}
                        className="text-[8.5px] px-2 py-0.5 rounded bg-secondary/35 hover:bg-secondary/60 text-muted-foreground hover:text-foreground font-mono transition-colors cursor-pointer border border-border/50"
                        title="Simple last-value-wins replacement"
                      >
                        ⚡ Replace Only
                      </button>
                    </>
                  )}

                  {baseType === "number" && !isArray && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleApplyPreset(NUMBER_REDUCER_PRESETS.standard)}
                        className="text-[8.5px] px-2 py-0.5 rounded bg-secondary/60 hover:bg-secondary text-foreground font-mono transition-colors cursor-pointer border border-border/70 font-semibold"
                        title="Supports actions: set, increment, decrement, reset"
                      >
                        ⚡ Actions (inc/dec/set/reset)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyPreset(NUMBER_REDUCER_PRESETS.sum)}
                        className="text-[8.5px] px-2 py-0.5 rounded bg-secondary/35 hover:bg-secondary/60 text-muted-foreground hover:text-foreground font-mono transition-colors cursor-pointer border border-border/50"
                        title="Sum incoming values"
                      >
                        ⚡ Sum (delta)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyPreset(NUMBER_REDUCER_PRESETS.replace)}
                        className="text-[8.5px] px-2 py-0.5 rounded bg-secondary/35 hover:bg-secondary/60 text-muted-foreground hover:text-foreground font-mono transition-colors cursor-pointer border border-border/50"
                        title="Direct replacement"
                      >
                        ⚡ Replace Only
                      </button>
                    </>
                  )}

                  {baseType === "boolean" && !isArray && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleApplyPreset(BOOLEAN_REDUCER_PRESETS.standard)}
                        className="text-[8.5px] px-2 py-0.5 rounded bg-secondary/60 hover:bg-secondary text-foreground font-mono transition-colors cursor-pointer border border-border/70 font-semibold"
                        title="Supports actions: set, toggle, reset"
                      >
                        ⚡ Actions (set/toggle/reset)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyPreset(BOOLEAN_REDUCER_PRESETS.replace)}
                        className="text-[8.5px] px-2 py-0.5 rounded bg-secondary/35 hover:bg-secondary/60 text-muted-foreground hover:text-foreground font-mono transition-colors cursor-pointer border border-border/50"
                      >
                        ⚡ Replace Only
                      </button>
                    </>
                  )}

                  {isArray && (
                    <>
                      {matchedCustomType ? (
                        <button
                          type="button"
                          onClick={() => handleApplyPreset(generateSchemaAwareArrayReducerCode(matchedCustomType))}
                          className="text-[8.5px] px-2 py-0.5 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 font-mono transition-colors cursor-pointer border border-cyan-500/40 font-semibold flex items-center gap-1"
                          title={`Type-safe array reducer generated from ${matchedCustomType.name} schema`}
                        >
                          <Braces size={9} />
                          <span>⚡ Type-Safe Array ({matchedCustomType.name}[])</span>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => handleApplyPreset(ARRAY_REDUCER_PRESETS.standard)}
                        className="text-[8.5px] px-2 py-0.5 rounded bg-secondary/60 hover:bg-secondary text-foreground font-mono transition-colors cursor-pointer border border-border/70 font-semibold"
                        title="Supports actions: set, append, pop, remove, reset"
                      >
                        ⚡ Actions (set/append/pop/remove/reset)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyPreset(ARRAY_REDUCER_PRESETS.appendOnly)}
                        className="text-[8.5px] px-2 py-0.5 rounded bg-secondary/35 hover:bg-secondary/60 text-muted-foreground hover:text-foreground font-mono transition-colors cursor-pointer border border-border/50"
                        title="Append incoming items"
                      >
                        ⚡ Append Only
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyPreset(ARRAY_REDUCER_PRESETS.replace)}
                        className="text-[8.5px] px-2 py-0.5 rounded bg-secondary/35 hover:bg-secondary/60 text-muted-foreground hover:text-foreground font-mono transition-colors cursor-pointer border border-border/50"
                      >
                        ⚡ Replace Only
                      </button>
                    </>
                  )}

                  {!isArray && (baseType === "object" || matchedCustomType) && (
                    <>
                      {matchedCustomType ? (
                        <button
                          type="button"
                          onClick={() => handleApplyPreset(generateSchemaAwareReducerCode(matchedCustomType))}
                          className="text-[8.5px] px-2 py-0.5 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 font-mono transition-colors cursor-pointer border border-cyan-500/40 font-semibold flex items-center gap-1"
                          title={`Type-safe reducer generated from ${matchedCustomType.name} schema`}
                        >
                          <Braces size={9} />
                          <span>⚡ Type-Safe ({matchedCustomType.name})</span>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => handleApplyPreset(REDUCER_CODE_PRESETS.object)}
                        className="text-[8.5px] px-2 py-0.5 rounded bg-secondary/60 hover:bg-secondary text-foreground font-mono transition-colors cursor-pointer border border-border/70 font-semibold"
                        title="Generic dictionary merge with reset and replace support"
                      >
                        ⚡ Generic Merge ({baseType})
                      </button>
                    </>
                  )}
                </div>

                {/* Dispatches to {N} Actions Badges */}
                <div className="pt-1.5 border-t border-border/40 space-y-1">
                  <div className="text-[9.5px] text-muted-foreground font-mono flex items-center justify-between">
                    <span>Dispatches to {detectedActionGroups.length} actions:</span>
                    <span className="text-[8.5px] text-muted-foreground font-semibold">1 Reducer Architecture</span>
                  </div>
                  <div className="flex items-center gap-1 flex-wrap">
                    {detectedActionGroups.map((act) => (
                      <Badge
                        key={act}
                        variant="outline"
                        className="text-[9px] px-1.5 py-0.5 h-4.5 border-border/60 bg-secondary/40 text-foreground font-mono font-medium"
                      >
                        {act}
                      </Badge>
                    ))}
                  </div>
                </div>
              </div>

              {/* Package & Type Imports */}
              <TransformerPackageImportsSection
                currentNodeId={nodeId || "state_store"}
                customDependencies={customDependencies}
                packageImports={field.packageImports || []}
                onChangePackageImports={(imports) =>
                  onUpdateField(field.id, { packageImports: imports })
                }
                onNavigateToPackagesTab={onOpenPackagesTab}
                onInsertCodeSnippet={(snippet) => {
                  const next = currentCode ? `${snippet}\n${currentCode}` : snippet;
                  handleCodeChange(next);
                }}
              />

              <ReducerTypeImportsSection
                availableCustomTypes={availableCustomTypes}
                typeImports={field.typeImports || []}
                onChangeTypeImports={(imports) =>
                  onUpdateField(field.id, { typeImports: imports })
                }
              />

              {/* Next / Action Input Schema (Next.action + Next.payload) */}
              <ReducerInputFieldsSection
                variableType={isArray ? `${baseType === "array" ? "unknown" : baseType || "string"}[]` : baseType || "string"}
                actions={field.reducerActions ?? extractActionsFromReducerCode(currentCode)}
                onActionsChange={(nextActions) =>
                  onUpdateField(field.id, { reducerActions: nextActions })
                }
                fields={field.reducerInputFields || []}
                onChange={(nextFields) =>
                  onUpdateField(field.id, { reducerInputFields: nextFields })
                }
                allNodes={allNodes}
              />

              {/* Framed TypeScript Reducer Code Editor (matches ChannelReducerConfig & TransformerConfig) */}
              <ReducerCodeEditor
                modelKey={`state-field-${field.id || field.name}`}
                reducerName={`${field.name || "field"}Reducer`}
                channelKey={field.name || "field"}
                channelType={field.type || "string"}
                customTypeName={matchedCustomType?.name}
                isArray={isArray}
                code={currentCode}
                onChange={handleCodeChange}
                packageImports={field.packageImports}
                typeImports={field.typeImports}
                availableCustomTypes={availableCustomTypes}
                reducerActions={field.reducerActions}
                reducerInputFields={field.reducerInputFields}
                placeholder="return next;"
              />

              {/* Fullscreen / Modal Reducer Editor Dialog */}
              <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
                <DialogContent className="max-w-[70vw] sm:max-w-5xl lg:max-w-[70vw] w-[94vw] h-[86vh] flex flex-col p-0 gap-0 overflow-hidden font-sans border-border/80 bg-background/95 backdrop-blur-xl shadow-2xl">
                  <DialogHeader className="p-4 pb-3 border-b border-border/50 bg-muted/20 flex flex-row items-center justify-between shrink-0">
                    <div>
                      <DialogTitle className="text-base font-bold font-mono flex items-center gap-2 text-foreground">
                        <Code2 className="w-4 h-4 text-muted-foreground" />
                        <span>Reducer Function: {reducerName}</span>
                        <Badge
                          variant="outline"
                          className="text-[10px] font-mono text-foreground border-border/60 bg-secondary/40"
                        >
                          {field.type}
                        </Badge>
                      </DialogTitle>
                      <DialogDescription className="text-xs text-muted-foreground mt-0.5 font-mono">
                        Target State Variable: <span className="text-foreground font-semibold font-mono">{field.name}</span> • Dispatches to {detectedActionGroups.length} actions
                      </DialogDescription>
                    </div>
                  </DialogHeader>

                  <div className="flex-1 p-4 flex flex-col gap-3 min-h-0 bg-background/50 overflow-y-auto">
                    {/* Action Presets in Dialog */}
                    <div className="flex items-center justify-between p-2 rounded-lg bg-secondary/15 border border-border/60 text-xs shrink-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] text-muted-foreground font-mono flex items-center gap-1">
                          <Sparkles size={12} className="text-muted-foreground" />
                          <span>Presets for {field.type}:</span>
                        </span>
                        {baseType === "string" && !isArray && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleApplyPreset(STRING_REDUCER_PRESETS.standard)}
                              className="text-[9px] px-2 py-0.5 rounded bg-secondary/60 hover:bg-secondary text-foreground font-mono transition-colors cursor-pointer border border-border/70 font-semibold"
                            >
                              ⚡ Actions (set/append/prepend/reset)
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApplyPreset(STRING_REDUCER_PRESETS.replace)}
                              className="text-[9px] px-2 py-0.5 rounded bg-secondary/35 hover:bg-secondary/60 text-muted-foreground hover:text-foreground font-mono transition-colors cursor-pointer border border-border/50"
                            >
                              ⚡ Replace Only
                            </button>
                          </div>
                        )}
                        {baseType === "number" && !isArray && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleApplyPreset(NUMBER_REDUCER_PRESETS.standard)}
                              className="text-[9px] px-2 py-0.5 rounded bg-secondary/60 hover:bg-secondary text-foreground font-mono transition-colors cursor-pointer border border-border/70 font-semibold"
                            >
                              ⚡ Actions (inc/dec/set/reset)
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApplyPreset(NUMBER_REDUCER_PRESETS.sum)}
                              className="text-[9px] px-2 py-0.5 rounded bg-secondary/35 hover:bg-secondary/60 text-muted-foreground hover:text-foreground font-mono transition-colors cursor-pointer border border-border/50"
                            >
                              ⚡ Sum (delta)
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApplyPreset(NUMBER_REDUCER_PRESETS.replace)}
                              className="text-[9px] px-2 py-0.5 rounded bg-secondary/35 hover:bg-secondary/60 text-muted-foreground hover:text-foreground font-mono transition-colors cursor-pointer border border-border/50"
                            >
                              ⚡ Replace Only
                            </button>
                          </div>
                        )}
                        {baseType === "boolean" && !isArray && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleApplyPreset(BOOLEAN_REDUCER_PRESETS.standard)}
                              className="text-[9px] px-2 py-0.5 rounded bg-secondary/60 hover:bg-secondary text-foreground font-mono transition-colors cursor-pointer border border-border/70 font-semibold"
                            >
                              ⚡ Actions (set/toggle/reset)
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApplyPreset(BOOLEAN_REDUCER_PRESETS.replace)}
                              className="text-[9px] px-2 py-0.5 rounded bg-secondary/35 hover:bg-secondary/60 text-muted-foreground hover:text-foreground font-mono transition-colors cursor-pointer border border-border/50"
                            >
                              ⚡ Replace Only
                            </button>
                          </div>
                        )}
                        {isArray && (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {matchedCustomType ? (
                              <button
                                type="button"
                                onClick={() => handleApplyPreset(generateSchemaAwareArrayReducerCode(matchedCustomType))}
                                className="text-[9px] px-2 py-0.5 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 font-mono transition-colors cursor-pointer border border-cyan-500/40 font-semibold flex items-center gap-1"
                                title={`Type-safe array reducer generated from ${matchedCustomType.name} schema`}
                              >
                                <Braces size={9} />
                                <span>⚡ Type-Safe Array ({matchedCustomType.name}[])</span>
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => handleApplyPreset(ARRAY_REDUCER_PRESETS.standard)}
                              className="text-[9px] px-2 py-0.5 rounded bg-secondary/60 hover:bg-secondary text-foreground font-mono transition-colors cursor-pointer border border-border/70 font-semibold"
                            >
                              ⚡ Actions (set/append/pop/remove/reset)
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApplyPreset(ARRAY_REDUCER_PRESETS.appendOnly)}
                              className="text-[9px] px-2 py-0.5 rounded bg-secondary/35 hover:bg-secondary/60 text-muted-foreground hover:text-foreground font-mono transition-colors cursor-pointer border border-border/50"
                            >
                              ⚡ Append Only
                            </button>
                          </div>
                        )}
                        {!isArray && (baseType === "object" || matchedCustomType) && (
                          <div className="flex items-center gap-1.5">
                            {matchedCustomType ? (
                              <button
                                type="button"
                                onClick={() => handleApplyPreset(generateSchemaAwareReducerCode(matchedCustomType))}
                                className="text-[9px] px-2 py-0.5 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 font-mono transition-colors cursor-pointer border border-cyan-500/40 font-semibold flex items-center gap-1"
                              >
                                <Braces size={9} />
                                <span>⚡ Type-Safe ({matchedCustomType.name})</span>
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => handleApplyPreset(REDUCER_CODE_PRESETS.object)}
                              className="text-[9px] px-2 py-0.5 rounded bg-secondary/60 hover:bg-secondary text-foreground font-mono transition-colors cursor-pointer border border-border/70 font-semibold"
                            >
                              ⚡ Generic Merge
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 px-2 text-[10px] text-muted-foreground hover:text-foreground cursor-pointer"
                          onClick={handleResetToSuggested}
                        >
                          <RotateCcw size={10} className="mr-1" />
                          <span>Reset</span>
                        </Button>
                      </div>
                    </div>

                    <ReducerCodeEditor
                      modelKey={`state-field-dialog-${field.id || field.name}`}
                      reducerName={`${field.name || "field"}Reducer`}
                      channelKey={field.name || "field"}
                      channelType={field.type || "string"}
                      customTypeName={matchedCustomType?.name}
                      isArray={isArray}
                      code={currentCode}
                      onChange={handleCodeChange}
                      packageImports={field.packageImports}
                      typeImports={field.typeImports}
                      availableCustomTypes={availableCustomTypes}
                      reducerActions={field.reducerActions}
                      reducerInputFields={field.reducerInputFields}
                      placeholder="return next;"
                    />

                    {/* Dialog Footer Actions Info */}
                    <div className="flex items-center justify-between text-xs pt-1 border-t border-border/40 font-mono shrink-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-muted-foreground text-[10px]">Detected Actions ({detectedActionGroups.length}):</span>
                        {detectedActionGroups.map((act) => (
                          <Badge
                            key={act}
                            variant="outline"
                            className="text-[9.5px] px-1.5 py-0.5 border-border/60 bg-secondary/40 text-foreground"
                          >
                            {act}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  </div>

                  <DialogFooter className="p-3 border-t border-border/50 bg-muted/20 flex items-center justify-end shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      className="h-8 px-4 text-xs font-medium bg-primary hover:bg-primary/90 text-primary-foreground cursor-pointer"
                      onClick={() => setIsDialogOpen(false)}
                    >
                      Done
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </div>
          )}
        </div>
      </div>
    </div>
  );
});

export const StoreFieldsSection: React.FC<StoreFieldsSectionProps> = ({
  nodeId,
  fields,
  actions = [],
  customDependencies = [],
  selectedFieldId,
  onClearSelectedField,
  onAddField,
  onUpdateField,
  onRemoveField,
  onOpenTestForField,
  onOpenPackagesTab,
}) => {
  const allNodes = useBackendCanvasStore((s) => s.nodes);

  const focusedFieldIndex = useMemo(
    () => (selectedFieldId ? fields.findIndex((f) => f.id === selectedFieldId) : -1),
    [fields, selectedFieldId],
  );
  const focusedField = focusedFieldIndex >= 0 ? fields[focusedFieldIndex] : undefined;

  const availableCustomTypes = useMemo(() => {
    return getAvailableCustomTypes(allNodes);
  }, [allNodes]);

  const duplicateFieldNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of fields) {
      const key = f.name?.trim().toLowerCase();
      if (key) {
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    }
    const duplicates = new Set<string>();
    for (const [key, count] of counts.entries()) {
      if (count > 1) duplicates.add(key);
    }
    return duplicates;
  }, [fields]);

  if (focusedField) {
    const key = focusedField.name?.trim().toLowerCase();
    const isDuplicate = Boolean(key && duplicateFieldNames.has(key));
    return (
      <div className="flex flex-col gap-2.5">
        {onClearSelectedField && (
          <div className="flex items-center justify-between">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClearSelectedField}
              className="h-6 px-2 text-[11px] gap-1 text-muted-foreground hover:text-foreground cursor-pointer font-mono"
            >
              <ArrowLeft size={12} />
              <span>All Variables ({fields.length})</span>
            </Button>
          </div>
        )}
        <StoreVariableCard
          key={focusedField.id}
          nodeId={nodeId}
          field={focusedField}
          index={focusedFieldIndex}
          isDuplicate={isDuplicate}
          availableCustomTypes={availableCustomTypes}
          customDependencies={customDependencies}
          allNodes={allNodes}
          onUpdateField={onUpdateField}
          onRemoveField={(fieldId) => {
            onRemoveField(fieldId);
            onClearSelectedField?.();
          }}
          onOpenTestForField={onOpenTestForField}
          onOpenPackagesTab={onOpenPackagesTab}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2.5 pt-2 border-t border-border/40">
      <div className="flex items-center justify-between">
        <Label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5 font-mono">
          <Layers size={13} className="text-indigo-400" />
          <span>State Variables &amp; Reducers ({fields.length})</span>
        </Label>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onAddField}
          className="h-6 text-[10px] px-2 gap-1 text-indigo-400 hover:text-indigo-300 hover:bg-indigo-500/10 border-indigo-500/30 cursor-pointer font-mono font-bold"
        >
          <Plus size={11} />
          <span>Add Variable</span>
        </Button>
      </div>

      {duplicateFieldNames.size > 0 && (
        <div className="flex items-start gap-2 p-2 rounded-lg bg-destructive/15 border border-destructive/30 text-destructive text-xs">
          <AlertCircle size={14} className="shrink-0 mt-0.5" />
          <div className="flex flex-col gap-0.5">
            <span className="font-semibold text-[11px]">Duplicate Variable Names Detected</span>
            <span className="text-[10px] text-destructive/90">
              Variable names must be unique within this store. Please rename duplicate variables.
            </span>
          </div>
        </div>
      )}

      {fields.length === 0 ? (
        <div className="p-4 text-center text-[11px] text-muted-foreground bg-muted/20 rounded-xl border border-dashed border-border/60 flex flex-col items-center gap-2">
          <span>No state variables defined yet.</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onAddField}
            className="h-7 text-xs font-mono text-indigo-400 border-indigo-500/30 hover:bg-indigo-500/10 cursor-pointer"
          >
            <Plus size={12} className="mr-1" />
            <span>Add State Variable</span>
          </Button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {fields.map((f, idx) => {
            const key = f.name?.trim().toLowerCase();
            const isDuplicate = Boolean(key && duplicateFieldNames.has(key));
            return (
              <StoreVariableCard
                key={f.id}
                nodeId={nodeId}
                field={f}
                index={idx}
                isDuplicate={isDuplicate}
                isSelected={selectedFieldId === f.id}
                availableCustomTypes={availableCustomTypes}
                customDependencies={customDependencies}
                allNodes={allNodes}
                onUpdateField={onUpdateField}
                onRemoveField={onRemoveField}
                onOpenTestForField={onOpenTestForField}
                onOpenPackagesTab={onOpenPackagesTab}
              />
            );
          })}
        </div>
      )}
    </div>
  );
};
