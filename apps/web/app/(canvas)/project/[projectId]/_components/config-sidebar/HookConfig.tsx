"use client";

import React, { useMemo, useState } from "react";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { Alert, AlertDescription, AlertTitle } from "@workspace/ui/components/alert";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { Separator } from "@workspace/ui/components/separator";
import { Tabs, TabsList, TabsTrigger } from "@workspace/ui/components/tabs";
import { Textarea } from "@workspace/ui/components/textarea";
import { Checkbox } from "@workspace/ui/components/checkbox";
import {
  AlertCircle,
  Anchor,
  Code2,
  ExternalLink,
  Info,
  Layers,
  Plus,
  Sparkles,
  Trash,
  Trash2,
} from "lucide-react";
import type {
  AnyHookScope,
  CustomTypeItem,
  FrontendActionStepDraft,
  HookImportItem,
  HookItem,
  HookReducerAction,
  HookScope,
  HookType,
  Parameter,
  UIEventItem,
  WebAppZone,
} from "@workspace/canvas/types";
import { ActionFlowEditor } from "./web-page-event-config";
import {
  DEFAULT_ZONES,
  REACT_HOOK_CATALOG,
  REACT_HOOK_CATEGORY_LABELS,
  REACT_HOOK_CATEGORY_ORDER,
  canUseHookInScope,
  generateCanvasId,
  getAllowedHookTypesForScope,
  getDefaultShareModeForHook,
  getHookCatalogEntry,
  getHookInHandle,
  getHookOutHandle,
  isAmbiguousSharedHook,
  isHookType,
  resolveEffectiveShareMode,
} from "@workspace/canvas";
import { cn } from "@workspace/ui/lib/utils";
import { toast } from "sonner";
import { TypeCombobox } from "./TypeCombobox";

export interface HookTypeSelectProps {
  value: HookType;
  onChange: (value: HookType) => void;
  scope?: AnyHookScope;
  className?: string;
}

/**
 * Grouped Hook Type dropdown filtered strictly by `getAllowedHookTypesForScope(scope)`.
 * `bodyOnly` hooks (e.g. `useDebugValue`) are never offered standalone.
 */
export const HookTypeSelect: React.FC<HookTypeSelectProps> = ({
  value,
  onChange,
  scope,
  className,
}) => {
  const grouped = useMemo(() => {
    const entries = scope
      ? getAllowedHookTypesForScope(scope)
      : REACT_HOOK_CATALOG.filter((entry) => !entry.bodyOnly);
    return REACT_HOOK_CATEGORY_ORDER.map((category) => ({
      category,
      label: REACT_HOOK_CATEGORY_LABELS[category],
      items: entries.filter((entry) => entry.category === category),
    })).filter((g) => g.items.length > 0);
  }, [scope]);

  const currentEntry = getHookCatalogEntry(value);

  return (
    <Select
      value={value}
      onValueChange={(v) => {
        if (isHookType(v)) onChange(v);
      }}
    >
      <SelectTrigger className={cn("h-8 w-full text-xs font-mono", className)}>
        <SelectValue placeholder="Select React hook...">
          {currentEntry.label}
        </SelectValue>
      </SelectTrigger>
      <SelectContent className="max-h-80">
        {grouped.map((group) => (
          <SelectGroup key={group.category}>
            <SelectLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
              {group.label}
            </SelectLabel>
            {group.items.map((item) => (
              <SelectItem
                key={item.type}
                value={item.type}
                className="text-xs"
                textValue={item.label}
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="font-mono font-medium">{item.label}</span>
                  <span
                    title={item.description}
                    className="text-muted-foreground/70 hover:text-foreground shrink-0"
                  >
                    <Info className="size-3" />
                  </span>
                </div>
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
        {(scope === "app" || scope === "zone") && (
          <div className="border-t border-border/60 px-2 py-1.5 text-[10px] text-muted-foreground leading-snug">
            Component-local hooks (useState, useReducer, useRef, useMemo, useEffect, useId, etc.) live in Page / Section config.
          </div>
        )}
      </SelectContent>
    </Select>
  );
};

function splitTopLevelUnion(rawType: string): string[] {
  const parts: string[] = [];
  let depthAngle = 0;
  let depthBrace = 0;
  let depthParen = 0;
  let current = "";
  for (let i = 0; i < rawType.length; i += 1) {
    const ch = rawType[i];
    if (ch === "<") depthAngle += 1;
    else if (ch === ">") depthAngle = Math.max(0, depthAngle - 1);
    else if (ch === "{") depthBrace += 1;
    else if (ch === "}") depthBrace = Math.max(0, depthBrace - 1);
    else if (ch === "(") depthParen += 1;
    else if (ch === ")") depthParen = Math.max(0, depthParen - 1);

    if (ch === "|" && depthAngle === 0 && depthBrace === 0 && depthParen === 0) {
      if (current.trim()) parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function getDefaultInitialValueForType(
  rawType: string,
  customTypeMap?: Map<string, CustomTypeItem>,
  depth = 0,
): string {
  const type = rawType.trim() || "string";
  const unionParts = splitTopLevelUnion(type);
  if (unionParts.length > 1) {
    if (unionParts.some((p) => p.toLowerCase() === "undefined")) return "undefined";
    if (unionParts.some((p) => p.toLowerCase() === "null")) return "null";
    return getDefaultInitialValueForType(unionParts[0] || "string", customTypeMap, depth + 1);
  }

  const lower = type.toLowerCase();
  if (lower === "string") return '""';
  if (lower === "number" || lower === "bigint") return "0";
  if (lower === "boolean") return "false";
  if (lower === "null") return "null";
  if (lower === "undefined") return "undefined";
  if (lower === "array" || lower.endsWith("[]") || lower.startsWith("array<")) {
    return "[]";
  }
  if (lower === "object" || lower.startsWith("record<") || lower.startsWith("{")) {
    return "{}";
  }
  if (lower === "any" || lower === "unknown") return "undefined";

  function parseRawInterfaceFields(
    rawCode: string,
  ): Array<{ name: string; type: string }> {
    const braceStart = rawCode.indexOf("{");
    const braceEnd = rawCode.lastIndexOf("}");
    if (braceStart === -1 || braceEnd <= braceStart) return [];
    const body = rawCode.slice(braceStart + 1, braceEnd);
    const fields: Array<{ name: string; type: string }> = [];
    body
      .split(/[;\n]+/)
      .map((line) => line.trim())
      .forEach((line) => {
        if (!line || line.startsWith("//") || line.startsWith("/*")) return;
        const match = line.match(/^([a-zA-Z_$][a-zA-Z0-9_$]*)\??\s*:\s*(.+?)\s*,?$/);
        if (match && match[1] && match[2]) {
          fields.push({ name: match[1], type: match[2].trim() });
        }
      });
    return fields;
  }

  // Inspect custom type definition from canvas `types` nodes
  const customType = customTypeMap?.get(type);
  if (customType && depth < 2) {
    if (customType.kind === "enum" && customType.enumValues && customType.enumValues.length > 0) {
      return JSON.stringify(customType.enumValues[0]);
    }
    if (customType.kind === "type" && customType.typeAliasValue) {
      return getDefaultInitialValueForType(customType.typeAliasValue, customTypeMap, depth + 1);
    }
    const activeFields = (customType.fields || []).filter((f) => !f.isOmitted && f.name);
    if (activeFields.length > 0) {
      const entries = activeFields.map((field) => {
        if (field.defaultValue !== undefined && field.defaultValue.trim() !== "") {
          const defVal = field.defaultValue.trim();
          const fieldType = field.isArray ? `${field.type}[]` : field.type;
          const formatted = validateAndFormatUseStateInit(defVal, fieldType, customTypeMap).formatted;
          return `${JSON.stringify(field.name)}: ${formatted}`;
        }
        const fieldType = field.isArray ? `${field.type}[]` : field.type;
        const val = getDefaultInitialValueForType(fieldType, customTypeMap, depth + 1);
        return `${JSON.stringify(field.name)}: ${val}`;
      });
      return `{ ${entries.join(", ")} }`;
    }
    // Fallback: parse rawCode for visual-empty interfaces / object type aliases
    if (customType.rawCode) {
      const rawFields = parseRawInterfaceFields(customType.rawCode);
      if (rawFields.length > 0) {
        const entries = rawFields.map(
          (f) =>
            `${JSON.stringify(f.name)}: ${getDefaultInitialValueForType(f.type, customTypeMap, depth + 1)}`,
        );
        return `{ ${entries.join(", ")} }`;
      }
      const aliasMatch = customType.rawCode.match(/=\s*([^;]+);?$/m);
      if (customType.kind === "type" && aliasMatch && aliasMatch[1]) {
        return getDefaultInitialValueForType(aliasMatch[1].trim(), customTypeMap, depth + 1);
      }
    }
    return "{}";
  }

  return "null";
}

function validateAndFormatUseStateInit(
  rawValue: string,
  rawType: string,
  customTypeMap?: Map<string, CustomTypeItem>,
): { formatted: string; error: string | null } {
  const value = rawValue.trim();
  const type = rawType.trim() || "string";
  const lower = type.toLowerCase();

  if (!value) {
    return { formatted: "", error: null };
  }

  // Handle union types (e.g. string | undefined, CustomType | null)
  const unionParts = splitTopLevelUnion(type);
  if (unionParts.length > 1) {
    const memberResults = unionParts.map((part) =>
      validateAndFormatUseStateInit(value, part, customTypeMap),
    );
    const match = memberResults.find((r) => !r.error);
    if (match) return match;
    return {
      formatted: value,
      error: `Value does not match any member of union type ${type}.`,
    };
  }

  if (lower === "null") {
    return value === "null"
      ? { formatted: "null", error: null }
      : { formatted: value, error: `Expected "null" for type null.` };
  }

  if (lower === "undefined") {
    return value === "undefined"
      ? { formatted: "undefined", error: null }
      : { formatted: value, error: `Expected "undefined" for type undefined.` };
  }

  if (value === "null" || value === "undefined") {
    return { formatted: value, error: null };
  }

  if (lower === "string") {
    const isQuoted =
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2) ||
      (value.startsWith("`") && value.endsWith("`") && value.length >= 2);
    return {
      formatted: isQuoted ? value : JSON.stringify(value),
      error: null,
    };
  }

  if (lower === "number" || lower === "bigint") {
    const num = Number(value);
    if (!Number.isFinite(num)) {
      return {
        formatted: value,
        error: `Expected a valid ${type} literal (e.g. 0, 42, 3.14).`,
      };
    }
    return { formatted: value, error: null };
  }

  if (lower === "boolean") {
    if (value === "true" || value === "false") {
      return { formatted: value, error: null };
    }
    return {
      formatted: value,
      error: `Expected "true" or "false" for type ${type}.`,
    };
  }

  const isArrayType =
    lower === "array" || lower.endsWith("[]") || lower.startsWith("array<");
  if (isArrayType) {
    if (!value.startsWith("[")) {
      return {
        formatted: value,
        error: `Expected an array literal (e.g. []) for type ${type}.`,
      };
    }
    try {
      const parsed: object | string | number | boolean | null = JSON.parse(value);
      if (!Array.isArray(parsed)) {
        return {
          formatted: value,
          error: `Expected an array literal (e.g. []) for type ${type}.`,
        };
      }
      return { formatted: JSON.stringify(parsed), error: null };
    } catch {
      return {
        formatted: value,
        error: `Invalid JSON array syntax for type ${type} (e.g. ["a", "b"]).`,
      };
    }
  }

  // Follow custom type aliases and enums from canvas `types` nodes
  const customType = customTypeMap?.get(type);
  if (customType?.kind === "type" && customType.typeAliasValue) {
    return validateAndFormatUseStateInit(value, customType.typeAliasValue, customTypeMap);
  }
  if (customType?.kind === "enum" && customType.enumValues && customType.enumValues.length > 0) {
    const stripped = value.replace(/^['"]|['"]$/g, "");
    if (customType.enumValues.includes(stripped)) {
      return { formatted: JSON.stringify(stripped), error: null };
    }
    return {
      formatted: value,
      error: `Expected one of: ${customType.enumValues.map((v) => `"${v}"`).join(" | ")}.`,
    };
  }

  const isObjectType =
    lower === "object" ||
    lower.startsWith("record<") ||
    lower.startsWith("{") ||
    (lower !== "any" && lower !== "unknown");
  if (isObjectType) {
    if (!value.startsWith("{")) {
      return {
        formatted: value,
        error: `Expected an object literal (e.g. {}) for type ${type}.`,
      };
    }
    try {
      const parsed: object | string | number | boolean | null = JSON.parse(value);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return {
          formatted: value,
          error: `Expected an object literal (e.g. {}) for type ${type}.`,
        };
      }
      return { formatted: JSON.stringify(parsed), error: null };
    } catch {
      return {
        formatted: value,
        error: `Invalid JSON object syntax for type ${type} (e.g. {"key": "value"}).`,
      };
    }
  }

  return { formatted: value, error: null };
}

export function isEffectHookType(hookType?: HookType | string): boolean {
  return (
    hookType === "useEffect" ||
    hookType === "useLayoutEffect" ||
    hookType === "useInsertionEffect"
  );
}

/**
 * Converts a component-local effect hook into a reusable `custom` HookItem
 * suitable for promotion to a Zone or App HookNode.
 */
export function extractEffectHookToCustomHook(hook: HookItem): HookItem {
  const raw = (hook.name || "effect").trim().replace(/^use(?=[A-Z_])/, "");
  const clean = raw.replace(/[^a-zA-Z0-9_]/g, "") || "CustomEffect";
  const hookName = `use${clean.charAt(0).toUpperCase()}${clean.slice(1)}`;
  const deps = Array.isArray(hook.deps) ? hook.deps.filter(Boolean) : [];
  return {
    ...hook,
    hookType: "custom",
    name: hookName,
    shareMode: "custom-hook",
    inputParams:
      hook.inputParams && hook.inputParams.length > 0
        ? hook.inputParams
        : deps.map((dep, idx) => ({
            id: generateCanvasId(`hparam-${idx}`),
            name: dep,
            type: "unknown",
            required: true,
          })),
  };
}

export interface HookItemEditorProps {
  hook: HookItem;
  onChange: (next: HookItem) => void;
  onDelete?: () => void;
  scopeControl?: React.ReactNode;
  /** When set ("app" | "zone"), shows the Compilation Mode control driven by hook type. */
  nodeScope?: HookScope;
  /** Full container scope ("app" | "zone" | "page" | "section") used to filter HookTypeSelect. */
  editorScope?: AnyHookScope;
  /** Host WebPageNode id when editing page/section localHooks, enabling ActionFlowEditor context. */
  webPageNodeId?: string;
  /** Suggested in-scope identifiers for dependency array quick-add chips. */
  suggestedDeps?: string[];
  /** Whether the host page/zone is protected. */
  isProtected?: boolean;
}

const HOOK_SERVER_NODE_TYPES = [
  "service",
  "gateway",
  "serverless",
  "langgraph",
  "worker",
  "external",
  "auth",
  "identity_provider",
];

/**
 * Shared Shadcn Card editor for a single HookItem.
 */
export const HookItemEditor: React.FC<HookItemEditorProps> = ({
  hook,
  onChange,
  onDelete,
  scopeControl,
  nodeScope,
  editorScope,
  webPageNodeId,
  suggestedDeps = [],
  isProtected = false,
}) => {
  const effectiveScope: AnyHookScope = editorScope ?? nodeScope ?? "page";
  const storeNodes = useBackendCanvasStore((s) => s.nodes);
  const storeEndpoints = useBackendCanvasStore((s) => s.endpoints);
  const serviceNodes = useMemo(
    () =>
      storeNodes.filter(
        (n) => n.id !== webPageNodeId && HOOK_SERVER_NODE_TYPES.includes(n.type),
      ),
    [storeNodes, webPageNodeId],
  );
  const customTypeMap = useMemo(() => {
    const map = new Map<string, CustomTypeItem>();
    storeNodes.forEach((n) => {
      if (n.type === "types" && Array.isArray(n.data?.types)) {
        n.data.types.forEach((t) => {
          const key = t?.name?.trim();
          if (key && !map.has(key)) {
            map.set(key, t);
          }
        });
      }
    });
    return map;
  }, [storeNodes]);

  const entry = getHookCatalogEntry(hook.hookType);
  const inputParams: Parameter[] = hook.inputParams || [];
  const returnSchema: Parameter[] = hook.returnSchema || [];
  const actions: HookReducerAction[] = hook.actions || [];
  const depsText = (hook.deps || []).join(", ");

  const updateField = <K extends keyof HookItem>(key: K, value: HookItem[K]) => {
    onChange({ ...hook, [key]: value });
  };

  const addParam = (kind: "inputParams" | "returnSchema") => {
    const list = kind === "inputParams" ? inputParams : returnSchema;
    updateField(kind, [
      ...list,
      {
        id: generateCanvasId(kind === "inputParams" ? "hparam" : "hret"),
        name: `param${list.length + 1}`,
        type: "string",
        required: true,
      },
    ]);
  };

  const updateParam = (
    kind: "inputParams" | "returnSchema",
    paramId: string,
    patch: Partial<Parameter>,
  ) => {
    const list = kind === "inputParams" ? inputParams : returnSchema;
    updateField(
      kind,
      list.map((p) => (p.id === paramId ? { ...p, ...patch } : p)),
    );
  };

  const removeParam = (kind: "inputParams" | "returnSchema", paramId: string) => {
    const list = kind === "inputParams" ? inputParams : returnSchema;
    updateField(
      kind,
      list.filter((p) => p.id !== paramId),
    );
  };

  const addAction = () => {
    updateField("actions", [
      ...actions,
      { id: generateCanvasId("hact"), name: `ACTION_${actions.length + 1}`, payloadType: "" },
    ]);
  };

  function toCamelCaseIdentifier(raw: string, keepTrailingSpace = false): string {
    const hasTrailingSpace = keepTrailingSpace && /\s$/.test(raw);
    const camel = raw
      .replace(/^\s+/, "")
      .replace(/\s+([a-zA-Z0-9_])/g, (_, ch: string) => ch.toUpperCase())
      .replace(/[^a-zA-Z0-9_]/g, "");
    return hasTrailingSpace && camel ? `${camel} ` : camel;
  }

  function deriveSetterName(varName: string): string {
    const clean = toCamelCaseIdentifier(varName);
    if (!clean) return "";
    return `set${clean.charAt(0).toUpperCase()}${clean.slice(1)}`;
  }

  const logicMode = hook.logicMode || "natural_language";
  const isUseState = hook.hookType === "useState";
  const isEffectHook =
    hook.hookType === "useEffect" ||
    hook.hookType === "useLayoutEffect" ||
    hook.hookType === "useInsertionEffect";
  const effectTrigger: "mount" | "deps" | "render" =
    hook.effectTrigger ??
    ((hook.deps && hook.deps.length > 0) ? "deps" : "mount");
  const hookImports: HookImportItem[] = hook.imports || [];
  const syntheticEventItem: UIEventItem = useMemo(
    () => ({
      id: hook.id,
      name: hook.name || hook.hookType,
      event: "effect",
      actionSteps: hook.actionSteps || [],
    }),
    [hook.id, hook.name, hook.hookType, hook.actionSteps],
  );
  const syntheticCleanupItem: UIEventItem = useMemo(
    () => ({
      id: `${hook.id}-cleanup`,
      name: `${hook.name || hook.hookType}Cleanup`,
      event: "unmount",
      actionSteps: hook.cleanupSteps || [],
    }),
    [hook.id, hook.name, hook.hookType, hook.cleanupSteps],
  );
  const addHookImport = () => {
    updateField("imports", [
      ...hookImports,
      {
        id: generateCanvasId("himp"),
        source: "",
        specifiers: [],
        isDefault: false,
      },
    ]);
  };
  const updateHookImport = (impId: string, patch: Partial<HookImportItem>) => {
    updateField(
      "imports",
      hookImports.map((imp) => (imp.id === impId ? { ...imp, ...patch } : imp)),
    );
  };
  const removeHookImport = (impId: string) => {
    updateField(
      "imports",
      hookImports.filter((imp) => imp.id !== impId),
    );
  };
  const derivedSetter = deriveSetterName(hook.name);
  const currentSetter = hook.setterName ?? derivedSetter;
  const effectiveUseStateType = hook.valueType || "string";
  const defaultInitForCurrentType = getDefaultInitialValueForType(
    effectiveUseStateType,
    customTypeMap,
  );
  const initCheck = validateAndFormatUseStateInit(
    hook.initialValue ?? defaultInitForCurrentType,
    effectiveUseStateType,
    customTypeMap,
  );

  return (
    <Card className="shadow-none">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 px-4 py-3">
        <div className="flex items-center gap-2 min-w-0">
          <Badge variant="secondary" className="font-mono text-[10px] uppercase tracking-wide">
            {entry.shortLabel}
          </Badge>
          <span className="text-xs font-mono text-muted-foreground truncate">
            {hook.name}
          </span>
        </div>
        {onDelete && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10 shrink-0"
            onClick={onDelete}
            title="Delete Hook"
          >
            <Trash2 className="size-3.5" />
          </Button>
        )}
      </CardHeader>

      <Separator />

      <CardContent className="space-y-4 p-4">
        {/* Hook Type Selector (always first, full width) */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <Label className="text-xs">React Hook Type</Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`About ${entry.label}`}
                  title={entry.description}
                  className="size-4 rounded-full text-muted-foreground hover:text-foreground"
                >
                  <Info className="size-3" />
                </Button>
              </PopoverTrigger>
              <PopoverContent side="top" align="start" className="w-64 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold">{entry.label}</span>
                  <Badge variant="secondary" className="text-[9px] font-mono uppercase">
                    {REACT_HOOK_CATEGORY_LABELS[entry.category]}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {entry.description}
                </p>
              </PopoverContent>
            </Popover>
          </div>
          <HookTypeSelect
            value={hook.hookType}
            scope={effectiveScope}
            onChange={(nextType) => {
              const nextShareMode = nodeScope
                ? getDefaultShareModeForHook({
                    hookType: nextType,
                    targetEndpointId: hook.targetEndpointId,
                  })
                : undefined;
              const basePatch: Partial<HookItem> = {
                hookType: nextType,
                ...(nodeScope ? { shareMode: nextShareMode } : { shareMode: undefined }),
              };
              if (nextType === "useState") {
                const nextValueType = hook.valueType || "string";
                onChange({
                  ...hook,
                  ...basePatch,
                  setterName: hook.setterName || deriveSetterName(hook.name),
                  valueType: nextValueType,
                  initialValue:
                    hook.initialValue && hook.initialValue.trim()
                      ? hook.initialValue
                      : getDefaultInitialValueForType(nextValueType, customTypeMap),
                });
              } else {
                onChange({
                  ...hook,
                  ...basePatch,
                });
              }
            }}
          />
        </div>

        {/* useFormStatus caveat on page/section inline scope */}
        {hook.hookType === "useFormStatus" && !nodeScope && (
          <Alert className="py-2">
            <AlertCircle className="size-3.5" />
            <AlertDescription className="text-[11px]">
              {entry.scopeNote}
            </AlertDescription>
          </Alert>
        )}

        {/* Compilation Mode (2 states: dual-mode toggle vs locked read-only indicator) */}
        {nodeScope && canUseHookInScope(hook.hookType, nodeScope) && (
          isAmbiguousSharedHook(hook.hookType) ? (
            <div className="space-y-1.5 rounded-md border border-border/70 bg-muted/20 p-2.5">
              <Label className="text-[11px] font-medium">Compilation Mode</Label>
              <Tabs
                value={resolveEffectiveShareMode(hook, nodeScope)}
                onValueChange={(v) => {
                  if (v === "provider" || v === "custom-hook") {
                    updateField("shareMode", v);
                  }
                }}
                className="w-full"
              >
                <TabsList className="flex w-full h-8 items-center gap-1 border border-border/60">
                  <TabsTrigger value="provider" className="text-[11px] flex-1">
                    Shared Provider
                  </TabsTrigger>
                  <TabsTrigger value="custom-hook" className="text-[11px] flex-1">
                    Custom Hook
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              <p className="text-[10px] text-muted-foreground leading-snug">
                {resolveEffectiveShareMode(hook, nodeScope) === "provider"
                  ? `Wraps ${nodeScope === "app" ? "app/providers.tsx" : "zone layout.tsx"} so every page shares one instance.`
                  : "Emits a standalone hook module — each caller gets its own instance."}
              </p>
            </div>
          ) : (
            <div className="space-y-1 rounded-md border border-border/70 bg-muted/20 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-[11px] font-medium">Compilation Mode</Label>
                <Badge variant="outline" className="font-mono text-[10px] uppercase">
                  {resolveEffectiveShareMode(hook, nodeScope) === "provider"
                    ? "Shared Provider"
                    : "Custom Hook"}
                </Badge>
              </div>
              {entry.scopeNote && (
                <p className="text-[10px] text-muted-foreground leading-snug">
                  {entry.scopeNote}
                </p>
              )}
            </div>
          )
        )}

        {/* Optional Scope Control (used inside WebPage / Section local hooks) */}
        {scopeControl}

        {/* useState: Variable Name | Variable Setter / Initial Value | Type Selector / Preview */}
        {isUseState ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-xs">Variable Name</Label>
                <Input
                  value={hook.name}
                  onChange={(e) => {
                    const nextName = toCamelCaseIdentifier(e.target.value, true);
                    const prevDerived = deriveSetterName(hook.name);
                    const shouldAutoUpdate =
                      !hook.setterName || hook.setterName === prevDerived;
                    onChange({
                      ...hook,
                      name: nextName,
                      ...(shouldAutoUpdate
                        ? { setterName: deriveSetterName(nextName) }
                        : {}),
                    });
                  }}
                  onBlur={() => {
                    const cleaned = toCamelCaseIdentifier(hook.name);
                    if (cleaned !== hook.name) {
                      const prevDerived = deriveSetterName(hook.name);
                      const shouldAutoUpdate =
                        !hook.setterName || hook.setterName === prevDerived;
                      onChange({
                        ...hook,
                        name: cleaned,
                        ...(shouldAutoUpdate
                          ? { setterName: deriveSetterName(cleaned) }
                          : {}),
                      });
                    }
                  }}
                  placeholder="count"
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Variable Setter</Label>
                <Input
                  value={currentSetter}
                  onChange={(e) =>
                    updateField("setterName", toCamelCaseIdentifier(e.target.value, true))
                  }
                  onBlur={() => {
                    const cleaned = toCamelCaseIdentifier(currentSetter);
                    if (cleaned !== currentSetter) updateField("setterName", cleaned);
                  }}
                  placeholder={derivedSetter || "setCount"}
                  className="h-8 text-xs font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-xs">Variable Type</Label>
                <div className="flex items-center gap-1.5">
                  <TypeCombobox
                    value={effectiveUseStateType.replace(/\[\]$/, "") || "string"}
                    onValueChange={(nextType) => {
                      const base = nextType.replace(/\[\]$/, "").trim() || "string";
                      const isArr = effectiveUseStateType.endsWith("[]");
                      const nextFullType = isArr ? `${base}[]` : base;
                      const prevDefault = getDefaultInitialValueForType(
                        effectiveUseStateType,
                        customTypeMap,
                      );
                      const currentInit = (hook.initialValue || "").trim();
                      const shouldResetInit =
                        !currentInit ||
                        currentInit === prevDefault ||
                        currentInit === "null" ||
                        currentInit === "undefined" ||
                        Boolean(
                          validateAndFormatUseStateInit(currentInit, nextFullType, customTypeMap)
                            .error,
                        );
                      onChange({
                        ...hook,
                        valueType: nextFullType,
                        ...(shouldResetInit
                          ? {
                            initialValue: getDefaultInitialValueForType(
                              nextFullType,
                              customTypeMap,
                            ),
                          }
                          : {}),
                      });
                    }}
                    primitivePreset="typescript"
                    placeholder="Select type..."
                    wrapperClassName="flex-1 min-w-0"
                    className="h-8 w-full border border-input bg-background"
                  />
                  <Button
                    type="button"
                    variant={effectiveUseStateType.endsWith("[]") ? "secondary" : "outline"}
                    size="sm"
                    aria-pressed={effectiveUseStateType.endsWith("[]")}
                    title={
                      effectiveUseStateType.endsWith("[]")
                        ? "Array type enabled — click to switch to single value"
                        : "Click to make array type ([])"
                    }
                    className={cn(
                      "h-8 px-2.5 font-mono text-xs shrink-0",
                      effectiveUseStateType.endsWith("[]") &&
                      "border border-primary/50 text-foreground",
                    )}
                    onClick={() => {
                      const isArr = effectiveUseStateType.endsWith("[]");
                      const base = effectiveUseStateType.replace(/\[\]$/, "").trim() || "string";
                      const nextFullType = isArr ? base : `${base}[]`;
                      const prevDefault = getDefaultInitialValueForType(
                        effectiveUseStateType,
                        customTypeMap,
                      );
                      const currentInit = (hook.initialValue || "").trim();
                      const shouldResetInit =
                        !currentInit ||
                        currentInit === prevDefault ||
                        currentInit === "null" ||
                        currentInit === "undefined" ||
                        Boolean(
                          validateAndFormatUseStateInit(currentInit, nextFullType, customTypeMap)
                            .error,
                        );
                      onChange({
                        ...hook,
                        valueType: nextFullType,
                        ...(shouldResetInit
                          ? {
                            initialValue: getDefaultInitialValueForType(
                              nextFullType,
                              customTypeMap,
                            ),
                          }
                          : {}),
                      });
                    }}
                  >
                    []
                  </Button>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Initial Value</Label>
                <Input
                  value={hook.initialValue ?? defaultInitForCurrentType}
                  onChange={(e) => updateField("initialValue", e.target.value)}
                  placeholder={defaultInitForCurrentType}
                  className={cn(
                    "h-8 text-xs font-mono",
                    initCheck.error && "border-destructive focus-visible:ring-destructive",
                  )}
                />
              </div>
            </div>
            {initCheck.error && (
              <Alert variant="destructive" className="py-2">
                <AlertCircle className="size-3.5" />
                <AlertDescription className="text-[11px]">
                  {initCheck.error}
                </AlertDescription>
              </Alert>
            )}
            <div
              className={cn(
                "rounded-md border px-2.5 py-1.5 font-mono text-[11px] whitespace-pre-wrap break-words",
                initCheck.error
                  ? "border-destructive/50 bg-destructive/10 text-destructive"
                  : "border-border bg-muted/40 text-muted-foreground",
              )}
            >
              const [{hook.name.trim() || "value"}, {currentSetter.trim() || "setValue"}] = useState
              {`<${effectiveUseStateType}>`}({initCheck.formatted});
            </div>
          </div>
        ) : (
          <>
            {/* Name */}
            <div className="space-y-1.5">
              <Label className="text-xs">Name</Label>
              <Input
                value={hook.name}
                onChange={(e) => updateField("name", toCamelCaseIdentifier(e.target.value, true))}
                onBlur={() => {
                  const cleaned = toCamelCaseIdentifier(hook.name);
                  if (cleaned !== hook.name) updateField("name", cleaned);
                }}
                placeholder={hook.hookType === "custom" ? "useMyHook" : hook.hookType}
                className="h-8 text-xs font-mono"
              />
            </div>
            {/* Description */}
            <div className="space-y-1.5">
              <Label className="text-xs">Description</Label>
              <Textarea
                value={hook.description || ""}
                onChange={(e) => updateField("description", e.target.value)}
                placeholder="What does this hook manage or compute?"
                className="min-h-[60px] text-xs"
              />
            </div>

            {/* Provider Name (useContext) */}
            {entry.supportsProvider && (
              <div className="space-y-1.5">
                <Label className="text-xs">Provider Component Name</Label>
                <Input
                  value={hook.providerName || ""}
                  onChange={(e) => updateField("providerName", e.target.value)}
                  placeholder="e.g. ThemeProvider"
                  className="h-8 text-xs font-mono"
                />
              </div>
            )}

            {/* Value Type & Initial Value */}
            {entry.supportsValue && (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Value Type</Label>
                  <Input
                    value={hook.valueType || ""}
                    onChange={(e) => updateField("valueType", e.target.value)}
                    placeholder="string, boolean, User"
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Initial / Default</Label>
                  <Input
                    value={hook.initialValue || ""}
                    onChange={(e) => updateField("initialValue", e.target.value)}
                    placeholder='"" / false / null'
                    className="h-8 text-xs font-mono"
                  />
                </div>
              </div>
            )}
          </>
        )}

        {/* Dependency Array (non-effect hooks with supportsDeps, e.g. useMemo/useCallback) */}
        {entry.supportsDeps && !isEffectHook && (
          <div className="space-y-1.5">
            <Label className="text-xs">Dependencies (comma-separated)</Label>
            <Input
              value={depsText}
              onChange={(e) =>
                updateField(
                  "deps",
                  e.target.value
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                )
              }
              placeholder="userId, filters"
              className="h-8 text-xs font-mono"
            />
          </div>
        )}

        {/* Effect Trigger & Dependencies (useEffect / useLayoutEffect / useInsertionEffect) */}
        {isEffectHook && (
          <div className="space-y-3 rounded-md border border-border/70 bg-muted/20 p-2.5">
            <div className="space-y-1.5">
              <Label className="text-xs">Run Trigger</Label>
              <Tabs
                value={effectTrigger}
                onValueChange={(v) => {
                  const nextTrigger = v as "mount" | "deps" | "render";
                  onChange({
                    ...hook,
                    effectTrigger: nextTrigger,
                    ...(nextTrigger === "mount" ? { deps: [] } : {}),
                  });
                }}
              >
                <TabsList className="grid w-full grid-cols-3 h-7">
                  <TabsTrigger value="mount" className="text-[10px] h-5">
                    On Mount ([])
                  </TabsTrigger>
                  <TabsTrigger value="deps" className="text-[10px] h-5">
                    On Deps ([...])
                  </TabsTrigger>
                  <TabsTrigger value="render" className="text-[10px] h-5">
                    Every Render
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              {effectTrigger === "render" && (
                <p className="text-[10px] text-amber-500 leading-snug">
                  Runs after every render (no dependency array). Avoid setting state unconditionally to prevent infinite loops.
                </p>
              )}
            </div>

            {effectTrigger === "deps" && (
              <div className="space-y-1.5">
                <Label className="text-xs">Dependencies (comma-separated)</Label>
                <Input
                  value={depsText}
                  onChange={(e) =>
                    updateField(
                      "deps",
                      e.target.value
                        .split(",")
                        .map((s) => s.trim())
                        .filter(Boolean),
                    )
                  }
                  placeholder="userId, filters"
                  className="h-8 text-xs font-mono bg-background"
                />
                {suggestedDeps.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {suggestedDeps.map((dep) => {
                      const active = (hook.deps || []).includes(dep);
                      return (
                        <button
                          key={dep}
                          type="button"
                          onClick={() => {
                            const current = hook.deps || [];
                            const next = active
                              ? current.filter((d) => d !== dep)
                              : [...current, dep];
                            updateField("deps", next);
                          }}
                          className={cn(
                            "rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors",
                            active
                              ? "border-primary bg-primary/15 text-primary"
                              : "border-border bg-background text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {active ? "✓ " : "+ "}
                          {dep}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Reducer Actions */}
        {entry.supportsActions && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs">Actions</Label>
              <Button type="button" variant="outline" size="sm" className="h-6 text-[10px] px-2" onClick={addAction}>
                <Plus className="size-3 mr-1" /> Add
              </Button>
            </div>
            {actions.map((action) => (
              <div key={action.id} className="flex items-center gap-1.5">
                <Input
                  value={action.name}
                  onChange={(e) =>
                    updateField(
                      "actions",
                      actions.map((a) => (a.id === action.id ? { ...a, name: e.target.value } : a)),
                    )
                  }
                  placeholder="SET_FILTER"
                  className="h-7 text-xs font-mono flex-1"
                />
                <Input
                  value={action.payloadType || ""}
                  onChange={(e) =>
                    updateField(
                      "actions",
                      actions.map((a) =>
                        a.id === action.id ? { ...a, payloadType: e.target.value } : a,
                      ),
                    )
                  }
                  placeholder="payload?"
                  className="h-7 text-xs font-mono w-24"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-7 text-muted-foreground hover:text-destructive shrink-0"
                  onClick={() =>
                    updateField(
                      "actions",
                      actions.filter((a) => a.id !== action.id),
                    )
                  }
                >
                  <Trash className="size-3" />
                </Button>
              </div>
            ))}
          </div>
        )}

        {/* Input Params */}
        {entry.supportsParams && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs">Input Parameters</Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 text-[10px] px-2"
                onClick={() => addParam("inputParams")}
              >
                <Plus className="size-3 mr-1" /> Add
              </Button>
            </div>
            {inputParams.map((p) => (
              <div key={p.id} className="flex items-center gap-1.5">
                <Input
                  value={p.name}
                  onChange={(e) => updateParam("inputParams", p.id, { name: e.target.value })}
                  placeholder="name"
                  className="h-7 text-xs font-mono flex-1"
                />
                <Input
                  value={p.type}
                  onChange={(e) => updateParam("inputParams", p.id, { type: e.target.value })}
                  placeholder="type"
                  className="h-7 text-xs font-mono w-24"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-7 text-muted-foreground hover:text-destructive shrink-0"
                  onClick={() => removeParam("inputParams", p.id)}
                >
                  <Trash className="size-3" />
                </Button>
              </div>
            ))}
          </div>
        )}

        {/* Return Schema (custom hooks) */}
        {hook.hookType === "custom" && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs">Return Values</Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 text-[10px] px-2"
                onClick={() => addParam("returnSchema")}
              >
                <Plus className="size-3 mr-1" /> Add
              </Button>
            </div>
            {returnSchema.map((r) => (
              <div key={r.id} className="flex items-center gap-1.5">
                <Input
                  value={r.name}
                  onChange={(e) => updateParam("returnSchema", r.id, { name: e.target.value })}
                  placeholder="value"
                  className="h-7 text-xs font-mono flex-1"
                />
                <Input
                  value={r.type}
                  onChange={(e) => updateParam("returnSchema", r.id, { type: e.target.value })}
                  placeholder="type"
                  className="h-7 text-xs font-mono w-24"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-7 text-muted-foreground hover:text-destructive shrink-0"
                  onClick={() => removeParam("returnSchema", r.id)}
                >
                  <Trash className="size-3" />
                </Button>
              </div>
            ))}
          </div>
        )}

        {/* Explicit Module / Package Imports (useEffect & custom hooks) */}
        {(isEffectHook || hook.hookType === "custom") && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs">Imports</Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 text-[10px] px-2"
                onClick={addHookImport}
              >
                <Plus className="size-3 mr-1" /> Add Import
              </Button>
            </div>
            {hookImports.map((imp) => (
              <div key={imp.id} className="flex items-center gap-1.5">
                <Input
                  value={imp.specifiers.join(", ")}
                  onChange={(e) =>
                    updateHookImport(imp.id, {
                      specifiers: e.target.value
                        .split(",")
                        .map((s) => s.trim())
                        .filter(Boolean),
                    })
                  }
                  placeholder={imp.isDefault ? "defaultExport" : "debounce, throttle"}
                  className="h-7 text-xs font-mono flex-1"
                />
                <Input
                  value={imp.source}
                  onChange={(e) => updateHookImport(imp.id, { source: e.target.value })}
                  placeholder="lodash-es or @/lib/..."
                  className="h-7 text-xs font-mono flex-1"
                />
                <Button
                  type="button"
                  variant={imp.isDefault ? "secondary" : "outline"}
                  size="sm"
                  className="h-7 px-1.5 text-[10px] font-mono shrink-0"
                  title="Toggle default import vs named { ... } import"
                  onClick={() => updateHookImport(imp.id, { isDefault: !imp.isDefault })}
                >
                  {imp.isDefault ? "def" : "{}"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-7 text-muted-foreground hover:text-destructive shrink-0"
                  onClick={() => removeHookImport(imp.id)}
                >
                  <Trash className="size-3" />
                </Button>
              </div>
            ))}
          </div>
        )}

        {!isUseState && (
          <>
            <Separator />

            {/* Implementation Mode */}
            {isEffectHook ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label className="text-xs flex items-center gap-1.5">
                    <Layers className="size-3.5 text-primary" />
                    Pipeline Steps
                  </Label>
                  <Badge variant="secondary" className="text-[10px] font-mono">
                    {(hook.actionSteps || []).length} {(hook.actionSteps || []).length === 1 ? "step" : "steps"}
                  </Badge>
                </div>
                <div className="rounded-md border border-border/70 bg-background p-2">
                  <ActionFlowEditor
                    item={syntheticEventItem}
                    canvasSteps={[]}
                    serviceNodes={serviceNodes}
                    allNodes={storeNodes}
                    endpoints={storeEndpoints}
                    webPageNodeId={webPageNodeId}
                    actionId={hook.id}
                    isProtected={isProtected}
                    onSave={(drafts: FrontendActionStepDraft[]) =>
                      onChange({
                        ...hook,
                        logicMode: "steps",
                        actionSteps: drafts,
                      })
                    }
                    onDeleteStep={() => {}}
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label className="text-xs">Implementation</Label>
                  <Tabs
                    value={logicMode}
                    onValueChange={(v) =>
                      updateField(
                        "logicMode",
                        v === "code" ? "code" : v === "steps" ? "steps" : "natural_language",
                      )
                    }
                  >
                    <TabsList className="h-7">
                      {hook.hookType === "custom" && (
                        <TabsTrigger value="steps" className="h-5 px-2 text-[10px] gap-1">
                          <Layers className="size-3" /> Steps
                        </TabsTrigger>
                      )}
                      <TabsTrigger value="natural_language" className="h-5 px-2 text-[10px] gap-1">
                        <Sparkles className="size-3" /> Prompt
                      </TabsTrigger>
                      <TabsTrigger value="code" className="h-5 px-2 text-[10px] gap-1">
                        <Code2 className="size-3" /> Code
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>
                </div>
                {logicMode === "steps" && hook.hookType === "custom" ? (
                  <div className="rounded-md border border-border/70 bg-background p-2">
                    <ActionFlowEditor
                      item={syntheticEventItem}
                      canvasSteps={[]}
                      serviceNodes={serviceNodes}
                      allNodes={storeNodes}
                      endpoints={storeEndpoints}
                      webPageNodeId={webPageNodeId}
                      actionId={hook.id}
                      isProtected={isProtected}
                      onSave={(drafts: FrontendActionStepDraft[]) =>
                        updateField("actionSteps", drafts)
                      }
                      onDeleteStep={() => {}}
                    />
                  </div>
                ) : logicMode === "natural_language" ? (
                  <Textarea
                    value={hook.prompt || ""}
                    onChange={(e) => updateField("prompt", e.target.value)}
                    placeholder="Describe what this hook should do..."
                    className="min-h-[76px] text-xs"
                  />
                ) : (
                  <Textarea
                    value={hook.code || ""}
                    onChange={(e) => updateField("code", e.target.value)}
                    placeholder="const [value, setValue] = useState(initialValue);"
                    className="min-h-[104px] text-xs font-mono"
                  />
                )}
              </div>
            )}

            {/* Cleanup Function (useEffect / useLayoutEffect / useInsertionEffect) */}
            {isEffectHook && (
              <div className="space-y-2 rounded-md border border-border/70 bg-muted/20 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <Checkbox
                      checked={Boolean(hook.hasCleanup)}
                      onCheckedChange={(checked) =>
                        onChange({
                          ...hook,
                          hasCleanup: Boolean(checked),
                          cleanupMode: "steps",
                        })
                      }
                    />
                    <span>Cleanup function</span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      return () =&gt; &#123; ... &#125;
                    </span>
                  </label>
                </div>
                {hook.hasCleanup && (
                  <div className="rounded-md border border-border/70 bg-background p-2">
                    <ActionFlowEditor
                      item={syntheticCleanupItem}
                      canvasSteps={[]}
                      serviceNodes={serviceNodes}
                      allNodes={storeNodes}
                      endpoints={storeEndpoints}
                      webPageNodeId={webPageNodeId}
                      actionId={`${hook.id}-cleanup`}
                      isProtected={isProtected}
                      onSave={(drafts: FrontendActionStepDraft[]) =>
                        onChange({
                          ...hook,
                          cleanupMode: "steps",
                          cleanupSteps: drafts,
                        })
                      }
                      onDeleteStep={() => {}}
                    />
                  </div>
                )}
              </div>
            )}

            {/* Live Preview for Effect Hooks */}
            {isEffectHook && (
              <div className="rounded-md border border-border bg-muted/40 px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground whitespace-pre-wrap break-words">
                {`${hook.hookType}(() => {\n  // ${(hook.actionSteps || []).length} pipeline step(s)${
                  hook.hasCleanup
                    ? `\n  return () => { /* ${(hook.cleanupSteps || []).length} cleanup step(s) */ };`
                    : ""
                }\n}${
                  effectTrigger === "render"
                    ? ""
                    : effectTrigger === "mount"
                      ? ", []"
                      : `, [${(hook.deps || []).join(", ")}]`
                });`}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
};

export interface HookConfigProps {
  id: string;
  nodeId: string;
  selectedHookId?: string;
}

export const HookConfig: React.FC<HookConfigProps> = ({ id, nodeId, selectedHookId }) => {
  const targetId = nodeId || id;
  const node = useBackendCanvasStore((s) => s.nodes.find((n) => n.id === targetId));
  const allNodes = useBackendCanvasStore((s) => s.nodes);
  const edges = useBackendCanvasStore((s) => s.edges);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const deleteEdge = useBackendCanvasStore((s) => s.deleteEdge);
  const setActiveConfigItem = useBackendCanvasStore((s) => s.setActiveConfigItem);
  const focusNodeOnCanvas = useBackendCanvasStore((s) => s.focusNodeOnCanvas);

  const [scopeConflict, setScopeConflict] = useState<{
    existingNodeId: string;
    existingLabel: string;
    scopeLabel: string;
  } | null>(null);

  React.useEffect(() => {
    setScopeConflict(null);
  }, [targetId]);

  const hooks: HookItem[] = Array.isArray(node?.data?.reactHooks) ? node.data.reactHooks : [];
  const [activeHookId, setActiveHookId] = useState<string | null>(
    selectedHookId || hooks[0]?.id || null,
  );

  React.useEffect(() => {
    if (selectedHookId && hooks.some((h) => h.id === selectedHookId)) {
      setActiveHookId(selectedHookId);
    } else if (!activeHookId || !hooks.some((h) => h.id === activeHookId)) {
      setActiveHookId(hooks[0]?.id || null);
    }
  }, [selectedHookId, hooks, activeHookId]);

  if (!node) return null;

  const data = node.data;
  const scope: HookScope = data.scope === "app" ? "app" : "zone";
  const webAppNodes = allNodes.filter((n) => n.type === "webApp");
  const webAppNode =
    webAppNodes.find((n) => n.id === data.targetWebAppId) || webAppNodes[0];
  const resolvedWebAppId = data.targetWebAppId || webAppNode?.id || "";
  const getWebAppName = (app?: (typeof webAppNodes)[number]) =>
    String(app?.data?.appName || app?.data?.label || app?.id || "App");
  const getZonesForApp = (app?: (typeof webAppNodes)[number]): WebAppZone[] =>
    Array.isArray(app?.data?.zones) && app.data.zones.length > 0
      ? (app.data.zones as WebAppZone[])
      : DEFAULT_ZONES;
  const currentWebAppName = webAppNode ? getWebAppName(webAppNode) : null;

  const [draftScope, setDraftScope] = useState<HookScope>(scope);
  const [draftAppId, setDraftAppId] = useState<string>(resolvedWebAppId);
  const [draftZoneId, setDraftZoneId] = useState<string>(data.zoneId || "");

  React.useEffect(() => {
    setDraftScope(scope);
    setDraftAppId(resolvedWebAppId);
    setDraftZoneId(data.zoneId || "");
  }, [node.id, scope, resolvedWebAppId, data.zoneId]);

  const activeHook = hooks.find((h) => h.id === activeHookId) || null;

  const handleAddHook = () => {
    const newId = generateCanvasId("hook");
    const hookType: HookType = "custom";
    const newHook: HookItem = {
      id: newId,
      name: scope === "app" ? `useAppHook${hooks.length + 1}` : `useHook${hooks.length + 1}`,
      hookType,
      shareMode: getDefaultShareModeForHook({ hookType }),
    };
    updateNode(node.id, {
      data: {
        ...data,
        scope,
        reactHooks: [...hooks, newHook],
      },
    });
    setActiveHookId(newId);
  };

  const handleUpdateHook = (nextHook: HookItem) => {
    updateNode(node.id, {
      data: {
        ...data,
        reactHooks: hooks.map((h) => (h.id === nextHook.id ? nextHook : h)),
      },
    });
  };

  const handleDeleteHook = (hookId: string) => {
    const outHandle = getHookOutHandle(hookId);
    const inHandle = getHookInHandle(hookId);
    edges
      .filter(
        (e) =>
          (e.source === node.id && e.sourceHandle === outHandle) ||
          (e.target === node.id && e.targetHandle === inHandle),
      )
      .forEach((e) => deleteEdge(e.id));

    const remaining = hooks.filter((h) => h.id !== hookId);
    updateNode(node.id, {
      data: { ...data, reactHooks: remaining },
    });
    setActiveHookId(remaining[0]?.id || null);
  };

  const findScopeConflict = (
    nextScope: HookScope,
    nextAppId: string,
    nextZoneId?: string,
  ) => {
    return allNodes.find((n) => {
      if (n.type !== "hook" || n.id === node.id) return false;
      const nScope: HookScope = n.data?.scope === "app" ? "app" : "zone";
      if (nScope !== nextScope) return false;
      const nAppId = n.data?.targetWebAppId || webAppNodes[0]?.id || "";
      if (nextScope === "app") return nAppId === nextAppId;
      return nAppId === nextAppId && n.data?.zoneId === nextZoneId;
    });
  };

  const commitNodeScope = (
    nextScope: HookScope,
    nextAppId: string,
    nextZoneId?: string,
  ) => {
    const destAppNode = webAppNodes.find((n) => n.id === nextAppId);
    const destAppName = destAppNode ? getWebAppName(destAppNode) : undefined;
    const destZones = getZonesForApp(destAppNode);
    const zoneObj = destZones.find((z) => z.id === nextZoneId);

    const scopeLabel =
      nextScope === "app"
        ? destAppName
          ? `App: ${destAppName}`
          : "App scope"
        : `Zone: ${zoneObj?.name || nextZoneId || "Zone"}${destAppName ? ` (${destAppName})` : ""}`;

    const existingNode = findScopeConflict(nextScope, nextAppId, nextZoneId);
    if (existingNode) {
      setScopeConflict({
        existingNodeId: existingNode.id,
        existingLabel:
          existingNode.data?.label || (nextScope === "app" ? "App Hooks" : "Zone Hooks"),
        scopeLabel,
      });
      return;
    }

    setScopeConflict(null);

    const nextLabel =
      nextScope === "app"
        ? destAppName
          ? `${destAppName} Hooks`
          : "App Hooks"
        : `${destAppName ? `${destAppName} — ` : ""}${zoneObj?.name || "Zone"} Hooks`;

    updateNode(node.id, {
      data: {
        ...data,
        label: nextLabel,
        scope: nextScope,
        targetWebAppId: nextAppId || undefined,
        zoneId: nextScope === "zone" ? nextZoneId : undefined,
      },
    });
    toast.success(`Updated scope to ${scopeLabel}.`);
  };

  const handleSelectScopeStep = (nextScope: HookScope) => {
    setDraftScope(nextScope);
    setScopeConflict(null);
    const appId = draftAppId || resolvedWebAppId || webAppNodes[0]?.id || "";
    setDraftAppId(appId);

    if (nextScope === "app") {
      setDraftZoneId("");
      if (appId) commitNodeScope("app", appId);
    } else {
      const appZones = getZonesForApp(webAppNodes.find((n) => n.id === appId));
      const zoneId = appZones.some((z) => z.id === draftZoneId) ? draftZoneId : "";
      setDraftZoneId(zoneId);
      if (appId && zoneId) commitNodeScope("zone", appId, zoneId);
    }
  };

  const handleSelectAppStep = (nextAppId: string) => {
    setDraftAppId(nextAppId);
    setScopeConflict(null);
    if (draftScope === "app") {
      commitNodeScope("app", nextAppId);
    } else {
      setDraftZoneId("");
    }
  };

  const handleSelectZoneStep = (nextZoneId: string) => {
    setDraftZoneId(nextZoneId);
    commitNodeScope("zone", draftAppId, nextZoneId);
  };

  const handleOpenExistingNode = (existingNodeId: string) => {
    setScopeConflict(null);
    setActiveConfigItem({
      id: existingNodeId,
      nodeId: existingNodeId,
      type: "hook",
    });
    focusNodeOnCanvas(existingNodeId);
  };

  const selectedAppNode = webAppNodes.find((n) => n.id === draftAppId);
  const selectedAppZones = getZonesForApp(selectedAppNode);

  return (
    <div className="space-y-4 p-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted text-foreground">
            <Anchor className="size-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold truncate">
              {data.label || (scope === "app" ? "App Hooks" : "Zone Hooks")}
            </h3>
            <p className="text-xs text-muted-foreground truncate">
              {scope === "app"
                ? currentWebAppName
                  ? `Shared across all zones in ${currentWebAppName}`
                  : "Shared across all zones"
                : currentWebAppName
                  ? `Scoped to a zone in ${currentWebAppName}`
                  : "Scoped to pages in this zone"}
            </p>
          </div>
        </div>
        <Button type="button" size="sm" variant="outline" className="h-8 text-xs shrink-0" onClick={handleAddHook}>
          <Plus className="size-3.5 mr-1" /> Add Hook
        </Button>
      </div>

      {/* Node Scope Card — 2-scope picker (page/section hooks live in WebPage & Section config sidebars) */}
      <Card className="shadow-none">
        <CardHeader className="px-4 py-3 space-y-0.5">
          <CardTitle className="text-xs font-medium">Node Scope</CardTitle>
          <CardDescription className="text-[11px]">
            Shared hooks & providers across pages. For persisted reactive state use a{" "}
            <span className="font-medium text-foreground">State Store</span>; for single-page or
            section hooks use Page / Section config.
          </CardDescription>
        </CardHeader>
        <Separator />
        <CardContent className="space-y-3 p-4">
          {/* Step 1: Scope */}
          <div className="space-y-1.5">
            <Label className="text-xs">1. Scope</Label>
            <Tabs
              value={draftScope}
              onValueChange={(v) => {
                if (v === "app" || v === "zone") handleSelectScopeStep(v);
              }}
              className="w-full"
            >
              <TabsList className="flex w-full h-8 items-center gap-1 border border-border/60">
                <TabsTrigger value="app" className="text-xs flex-1">App</TabsTrigger>
                <TabsTrigger value="zone" className="text-xs flex-1">Zone</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          <div className={cn("grid gap-3", draftScope === "app" ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2")}>
            {/* Step 2: App */}
            <div className="space-y-1.5">
              <Label className="text-xs">2. Web App</Label>
              {webAppNodes.length > 0 ? (
                <Select value={draftAppId || undefined} onValueChange={handleSelectAppStep}>
                  <SelectTrigger className="h-8 w-full text-xs">
                    <SelectValue placeholder="Select a web app..." />
                  </SelectTrigger>
                  <SelectContent className="max-h-64">
                    {webAppNodes.map((app) => {
                      const taken =
                        draftScope === "app" && Boolean(findScopeConflict("app", app.id));
                      return (
                        <SelectItem key={app.id} value={app.id} className="text-xs">
                          {getWebAppName(app)}
                          {taken ? " (already configured)" : ""}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Add a WebApp node on the canvas to assign a scope.
                </p>
              )}
            </div>

            {/* Step 3: Zone */}
            {draftScope === "zone" && draftAppId && (
              <div className="space-y-1.5">
                <Label className="text-xs">3. Zone</Label>
                <Select value={draftZoneId || undefined} onValueChange={handleSelectZoneStep}>
                  <SelectTrigger className="h-8 w-full text-xs">
                    <SelectValue placeholder="Select a zone..." />
                  </SelectTrigger>
                  <SelectContent className="max-h-64">
                    {selectedAppZones.map((z) => {
                      const taken = Boolean(findScopeConflict("zone", draftAppId, z.id));
                      return (
                        <SelectItem key={z.id} value={z.id} className="text-xs">
                          {z.name}
                          {taken ? " (already configured)" : ""}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          {scopeConflict && (
            <Alert variant="destructive" className="py-2.5">
              <AlertCircle className="size-4" />
              <AlertTitle className="text-xs font-medium">Scope already configured</AlertTitle>
              <AlertDescription className="mt-1 space-y-2 text-xs">
                <p>
                  A hooks node already exists for{" "}
                  <span className="font-semibold">{scopeConflict.scopeLabel}</span> (
                  <span className="font-mono">{scopeConflict.existingLabel}</span>).
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs border-destructive/40 hover:bg-destructive/10"
                  onClick={() => handleOpenExistingNode(scopeConflict.existingNodeId)}
                >
                  <ExternalLink className="size-3 mr-1.5" />
                  Open {scopeConflict.existingLabel}
                </Button>
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      <Separator />

      {/* Hooks Tabs + Active Hook Editor */}
      {hooks.length > 0 ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {hooks.map((h) => {
              const isSelected = h.id === activeHookId;
              return (
                <Button
                  key={h.id}
                  type="button"
                  variant={isSelected ? "secondary" : "outline"}
                  size="sm"
                  onClick={() => setActiveHookId(h.id)}
                  className={cn(
                    "h-7 px-2.5 font-mono text-xs",
                    isSelected && "border border-primary/50",
                  )}
                >
                  {h.name}
                </Button>
              );
            })}
          </div>

          {activeHook && (
            <HookItemEditor
              hook={activeHook}
              nodeScope={scope}
              onChange={handleUpdateHook}
              onDelete={() => handleDeleteHook(activeHook.id)}
            />
          )}
        </div>
      ) : (
        <Card className="border-dashed shadow-none">
          <CardContent className="flex flex-col items-center justify-center gap-2 py-8 text-center">
            <p className="text-xs text-muted-foreground">No hooks defined yet.</p>
            <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={handleAddHook}>
              <Plus className="size-3.5 mr-1" /> Create First Hook
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
};
