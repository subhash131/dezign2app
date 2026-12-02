"use client";

import React, { useMemo } from "react";
import { Box } from "lucide-react";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Badge } from "@workspace/ui/components/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import type { BackendNode, Endpoint } from "@workspace/canvas";
import type {
  AvailablePath,
  FrontendActionStepDraft,
  FrontendFieldSource,
} from "./types";
import { ActionFlowCombobox, type ComboboxOption } from "./ActionFlowCombobox";
import { ResponseFieldPicker } from "./ResponseFieldPicker";
import {
  createDefaultFieldSourceForKind,
  extractPageMappingContext,
  normalizeFieldSourceForUi,
  type PageMappingContext,
} from "./fieldSourceUtils";

export interface FrontendFieldSourceInputProps {
  source: FrontendFieldSource;
  onChange: (next: FrontendFieldSource) => void;
  allNodes?: BackendNode[];
  allSteps?: FrontendActionStepDraft[];
  stepIndex?: number;
  endpoints?: (Endpoint & { nodeId: string })[];
  webPageNodeId?: string;
  incomingPaths?: AvailablePath[];
  isItemScoped?: boolean;
  itemKeyField?: string;
  itemSourceStateName?: string;
  itemPropSuggestions?: ComboboxOption[];
  userInputSuggestions?: ComboboxOption[];
  allowedKinds?: FrontendFieldSource["kind"][];
  defaultFieldName?: string;
  literalPlaceholder?: string;
  userInputPlaceholder?: string;
  compact?: boolean;
  showArrayAccessor?: boolean;
  mappingContext?: PageMappingContext;
}

const DEFAULT_KINDS: FrontendFieldSource["kind"][] = [
  "realtime_payload",
  "item_prop",
  "state_var",
  "literal",
  "prev_response",
  "route_param",
  "query_param",
  "session_storage",
  "local_storage",
  "cookie",
];

export const FrontendFieldSourceInput: React.FC<
  FrontendFieldSourceInputProps
> = ({
  source,
  onChange,
  allNodes = [],
  allSteps = [],
  stepIndex = 0,
  endpoints = [],
  webPageNodeId,
  incomingPaths = [],
  isItemScoped = false,
  itemKeyField,
  itemSourceStateName,
  itemPropSuggestions = [],
  userInputSuggestions = [],
  allowedKinds,
  defaultFieldName,
  literalPlaceholder = "Static value...",
  userInputPlaceholder = "e.g. email, name, query",
  compact = false,
  showArrayAccessor = true,
  mappingContext,
}) => {
  const priorSteps = useMemo(
    () => allSteps.slice(0, stepIndex),
    [allSteps, stepIndex],
  );

  const ctx = useMemo(
    () =>
      mappingContext ||
      extractPageMappingContext(allNodes, webPageNodeId, userInputSuggestions),
    [mappingContext, allNodes, webPageNodeId, userInputSuggestions],
  );

  const incomingFieldOptions = useMemo((): ComboboxOption[] => {
    return (incomingPaths || []).map((ip) => ({
      value: ip.path,
      label: `${ip.path}${ip.type ? ` (${ip.type})` : ""}`,
      type: ip.type || "string",
    }));
  }, [incomingPaths]);

  const effectiveSource = useMemo(
    () => normalizeFieldSourceForUi(source) || source,
    [source],
  );

  const effectiveKinds = useMemo(() => {
    const base = (allowedKinds || DEFAULT_KINDS).filter((k) => k !== "user_input");
    return base.filter((kind) => {
      if (kind === effectiveSource.kind) return true;
      if (kind === "realtime_payload") {
        return incomingPaths.length > 0;
      }
      if (kind === "prev_response") {
        return priorSteps.length > 0;
      }
      return true;
    });
  }, [allowedKinds, effectiveSource.kind, incomingPaths.length, priorSteps.length]);

  const inputHeightClass = compact ? "h-6 text-[11px]" : "h-7 text-xs";

  const handleKindChange = (val: FrontendFieldSource["kind"]) => {
    const next = createDefaultFieldSourceForKind(val, ctx, {
      priorSteps,
      incomingPaths,
      itemKeyField,
      defaultFieldName,
    });
    onChange(next);
  };

  const isMultiRowDetail =
    effectiveSource.kind === "state_var" ||
    effectiveSource.kind === "prev_response" ||
    (effectiveSource.kind === "item_prop" && !compact);

  return (
    <div className="space-y-1.5">
      <div
        className={
          isMultiRowDetail
            ? "space-y-1.5"
            : "grid grid-cols-[minmax(125px,0.85fr)_1.2fr] gap-1.5 items-center"
        }
      >
        {/* Source Type Selector */}
        <Select
          value={effectiveSource.kind}
          onValueChange={(val) =>
            handleKindChange(val as FrontendFieldSource["kind"])
          }
        >
          <SelectTrigger className={`${inputHeightClass} bg-background w-full`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {effectiveKinds.map((kind) => {
              if (kind === "realtime_payload") {
                return (
                  <SelectItem
                    key={kind}
                    value={kind}
                    className="text-violet-600 dark:text-violet-400 font-medium"
                  >
                    Incoming Stream Data
                  </SelectItem>
                );
              }
              if (kind === "item_prop") {
                return (
                  <SelectItem
                    key={kind}
                    value={kind}
                    className="text-violet-500 font-medium"
                  >
                    Current Item {!isItemScoped && "(Array Item)"}
                  </SelectItem>
                );
              }
              if (kind === "auth_token") {
                return (
                  <SelectItem
                    key={kind}
                    value={kind}
                    className="text-amber-500 font-medium"
                  >
                    Auth Session Token
                  </SelectItem>
                );
              }
              if (kind === "state_var") {
                return (
                  <SelectItem key={kind} value={kind}>
                    State Variable
                  </SelectItem>
                );
              }
              if (kind === "literal") {
                return (
                  <SelectItem key={kind} value={kind}>
                    Static Literal
                  </SelectItem>
                );
              }
              if (kind === "prev_response") {
                return (
                  <SelectItem key={kind} value={kind}>
                    Prior Step Result
                  </SelectItem>
                );
              }
              if (kind === "route_param") {
                return (
                  <SelectItem key={kind} value={kind}>
                    Route Param
                  </SelectItem>
                );
              }
              if (kind === "query_param") {
                return (
                  <SelectItem key={kind} value={kind}>
                    Query Param
                  </SelectItem>
                );
              }
              if (kind === "session_storage") {
                return (
                  <SelectItem key={kind} value={kind}>
                    Session Storage
                  </SelectItem>
                );
              }
              if (kind === "local_storage") {
                return (
                  <SelectItem key={kind} value={kind}>
                    Local Storage
                  </SelectItem>
                );
              }
              if (kind === "cookie") {
                return (
                  <SelectItem key={kind} value={kind}>
                    Browser Cookie
                  </SelectItem>
                );
              }
              return null;
            })}
          </SelectContent>
        </Select>

        {/* Single-line source value editors */}
        {effectiveSource.kind === "literal" && (
          <Input
            value={effectiveSource.value ?? ""}
            onChange={(e) =>
              onChange({ kind: "literal", value: e.target.value })
            }
            placeholder={literalPlaceholder}
            className={`${inputHeightClass} font-mono bg-background`}
          />
        )}

        {effectiveSource.kind === "route_param" && (
          <ActionFlowCombobox
            value={effectiveSource.paramName || ""}
            onChange={(paramName) =>
              onChange({ kind: "route_param", paramName })
            }
            placeholder="e.g. id, orgId, slug"
            headerLabel="Page Route Params"
            options={ctx.routeParamSuggestions}
            className={compact ? "h-6 text-[11px]" : undefined}
          />
        )}

        {effectiveSource.kind === "query_param" && (
          <ActionFlowCombobox
            value={effectiveSource.paramName || ""}
            onChange={(paramName) =>
              onChange({ kind: "query_param", paramName })
            }
            placeholder="e.g. token, email, redirect"
            headerLabel="Page Query Params"
            options={ctx.queryParamSuggestions}
            className={compact ? "h-6 text-[11px]" : undefined}
          />
        )}

        {effectiveSource.kind === "session_storage" && (
          <ActionFlowCombobox
            value={effectiveSource.key || ""}
            onChange={(key) => onChange({ kind: "session_storage", key })}
            placeholder="sessionStorage key..."
            headerLabel="Session Storage Keys"
            options={ctx.storageKeySuggestions.session}
            className={compact ? "h-6 text-[11px]" : undefined}
          />
        )}

        {effectiveSource.kind === "local_storage" && (
          <ActionFlowCombobox
            value={effectiveSource.key || ""}
            onChange={(key) => onChange({ kind: "local_storage", key })}
            placeholder="localStorage key..."
            headerLabel="Local Storage Keys"
            options={ctx.storageKeySuggestions.local}
            className={compact ? "h-6 text-[11px]" : undefined}
          />
        )}

        {effectiveSource.kind === "cookie" && (
          <Input
            value={effectiveSource.cookieName || ""}
            onChange={(e) =>
              onChange({ kind: "cookie", cookieName: e.target.value })
            }
            placeholder="e.g. session_token"
            className={`${inputHeightClass} font-mono bg-background`}
          />
        )}

        {effectiveSource.kind === "realtime_payload" && (
          <ActionFlowCombobox
            value={effectiveSource.fieldPath || ""}
            onChange={(fieldPath) =>
              onChange({ kind: "realtime_payload", fieldPath })
            }
            placeholder="Select or type payload field..."
            headerLabel="Incoming Stream Payload Fields"
            options={[
              {
                value: "",
                label: "(Full Payload: incomingData)",
                type: "object",
              },
              ...incomingFieldOptions,
            ]}
            className={compact ? "h-6 text-[11px]" : undefined}
          />
        )}

        {effectiveSource.kind === "item_prop" && compact && (
          <ActionFlowCombobox
            value={effectiveSource.propPath || effectiveSource.fieldPath || ""}
            onChange={(val) =>
              onChange({ kind: "item_prop", propPath: val, fieldPath: val })
            }
            placeholder={itemKeyField || "id"}
            headerLabel="Item Properties"
            options={itemPropSuggestions}
            className="h-6 text-[11px]"
          />
        )}

        {effectiveSource.kind === "auth_token" && (
          <Select
            value={effectiveSource.tokenType || "session"}
            onValueChange={(val: "session" | "cookie" | "local_storage") =>
              onChange({ kind: "auth_token", tokenType: val })
            }
          >
            <SelectTrigger className={`${inputHeightClass} bg-background`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="session">Auto Active Session</SelectItem>
              <SelectItem value="cookie">
                Cookie (better-auth.session_token)
              </SelectItem>
              <SelectItem value="local_storage">
                Local Storage (auth_token)
              </SelectItem>
            </SelectContent>
          </Select>
        )}
      </div>

      {/* Multi-line source details */}
      {effectiveSource.kind === "item_prop" && !compact && (
        <div className="p-2 rounded border border-violet-500/25 bg-violet-500/5 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10.5px] font-medium text-violet-400 flex items-center gap-1">
              <Box size={11} />
              Current Item Property
            </span>
            <Badge
              variant="outline"
              className="text-[9px] px-1.5 py-0 h-4 font-mono text-violet-400 border-violet-500/30 bg-violet-500/10"
            >
              {itemSourceStateName ? `${itemSourceStateName}[]` : "item context"}
            </Badge>
          </div>
          <ActionFlowCombobox
            value={effectiveSource.propPath || effectiveSource.fieldPath || ""}
            onChange={(val) =>
              onChange({ kind: "item_prop", propPath: val, fieldPath: val })
            }
            placeholder={itemKeyField || "id"}
            headerLabel="Suggested Item Properties"
            options={itemPropSuggestions}
          />
        </div>
      )}

      {effectiveSource.kind === "prev_response" &&
        (() => {
          const selStep = priorSteps.find((ps) => ps.id === effectiveSource.stepId);
          const selEndpoint = selStep?.endpointId
            ? endpoints.find((ep) => ep.id === selStep.endpointId)
            : undefined;
          return (
            <div className="grid grid-cols-2 gap-1.5 items-center">
              <Select
                value={effectiveSource.stepId || ""}
                onValueChange={(sid) =>
                  onChange({
                    kind: "prev_response",
                    stepId: sid,
                    fieldPath: effectiveSource.fieldPath || "",
                  })
                }
              >
                <SelectTrigger className={`${inputHeightClass} bg-background`}>
                  <SelectValue placeholder="Source step..." />
                </SelectTrigger>
                <SelectContent>
                  {priorSteps.map((ps, pi) => (
                    <SelectItem key={ps.id} value={ps.id} className="text-xs">
                      Step {pi + 1}: {ps.name || ps.type}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <ResponseFieldPicker
                value={effectiveSource.fieldPath || ""}
                onChange={(val) =>
                  onChange({
                    kind: "prev_response",
                    stepId: effectiveSource.stepId || priorSteps[0]?.id || "",
                    fieldPath: val,
                  })
                }
                step={selStep}
                allNodes={allNodes}
                endpoints={endpoints}
                endpoint={selEndpoint}
                placeholder="e.g. data.id, email"
                className={compact ? "h-6 text-[11px]" : undefined}
              />
            </div>
          );
        })()}

      {effectiveSource.kind === "state_var" &&
        (() => {
          const selectedStore = ctx.stateStores.find(
            (s) =>
              s.id === effectiveSource.storeNodeId ||
              (effectiveSource.storeName &&
                (s.data?.label === effectiveSource.storeName ||
                  s.data?.storeName === effectiveSource.storeName)),
          );
          const isLocal =
            effectiveSource.sourceType === "local" ||
            (!selectedStore &&
              !effectiveSource.storeName &&
              (ctx.sectionStateVars.some((v) => v.name === effectiveSource.stateKey) ||
                ctx.stateStores.length === 0 ||
                source.kind === "user_input"));

          const activeStore =
            !isLocal && selectedStore
              ? selectedStore
              : !isLocal
              ? ctx.stateStores[0]
              : undefined;

          const fieldOptions: ComboboxOption[] = activeStore
            ? (activeStore.data?.fields || []).map((f) => ({
                value: f.name,
                label: `${f.name} (${f.type || "string"})`,
                type: f.type || "string",
              }))
            : ctx.sectionStateVars.map((v) => ({
                value: v.name,
                label: `${v.name} (${v.type || "state"})`,
                type: v.type || "string",
              }));

          const selectedFieldType = (() => {
            const key = effectiveSource.stateKey;
            if (!key) return "";
            if (activeStore) {
              return (
                (activeStore.data?.fields || []).find((f) => f.name === key)
                  ?.type || ""
              );
            }
            return (
              ctx.sectionStateVars.find((v) => v.name === key)?.type || ""
            );
          })();

          const isArrayField =
            showArrayAccessor &&
            (selectedFieldType.includes("[]") ||
              selectedFieldType.startsWith("Array<") ||
              selectedFieldType.startsWith("List<"));

          return (
            <div className="space-y-1.5">
              <div className="grid grid-cols-2 gap-1.5">
                <Select
                  value={isLocal ? "__local__" : activeStore?.id || "__local__"}
                  onValueChange={(val) => {
                    if (val === "__local__") {
                      const firstLocal =
                        ctx.sectionStateVars[0]?.name || effectiveSource.stateKey || "";
                      onChange({
                        kind: "state_var",
                        sourceType: "local",
                        stateKey: firstLocal,
                      });
                    } else {
                      const st = ctx.stateStores.find((s) => s.id === val);
                      const storeName =
                        st?.data?.label || st?.data?.storeName || "Store";
                      const firstField =
                        st?.data?.fields?.[0]?.name || effectiveSource.stateKey || "";
                      onChange({
                        kind: "state_var",
                        sourceType: "store",
                        storeNodeId: st?.id,
                        storeName,
                        stateKey: firstField,
                      });
                    }
                  }}
                >
                  <SelectTrigger className={`${inputHeightClass} bg-background`}>
                    <SelectValue placeholder="Choose store..." />
                  </SelectTrigger>
                  <SelectContent>
                    {ctx.stateStores.map((st) => (
                      <SelectItem key={st.id} value={st.id}>
                        ⚡ {st.data?.label || st.data?.storeName || "Store"}
                      </SelectItem>
                    ))}
                    <SelectItem value="__local__">
                      📄 Page / Section State
                    </SelectItem>
                  </SelectContent>
                </Select>

                <ActionFlowCombobox
                  value={effectiveSource.stateKey || ""}
                  onChange={(key) => {
                    if (isLocal) {
                      onChange({
                        kind: "state_var",
                        sourceType: "local",
                        stateKey: key,
                      });
                    } else {
                      const storeName =
                        activeStore?.data?.label ||
                        activeStore?.data?.storeName ||
                        effectiveSource.storeName;
                      onChange({
                        kind: "state_var",
                        sourceType: "store",
                        storeNodeId: activeStore?.id || effectiveSource.storeNodeId,
                        storeName,
                        stateKey: key,
                      });
                    }
                  }}
                  placeholder={userInputPlaceholder || "State variable..."}
                  headerLabel={
                    isLocal
                      ? "Page / Section State Variables"
                      : "Zustand Store Fields"
                  }
                  options={
                    fieldOptions.length > 0
                      ? fieldOptions
                      : ctx.allStateVarOptions
                  }
                  className={compact ? "h-6 text-[11px]" : undefined}
                />
              </div>

              {isArrayField && (
                <div className="p-2 rounded border border-blue-500/25 bg-blue-500/5 space-y-1">
                  <Label className="text-[9.5px] text-blue-400">
                    Array Accessor Expression ({selectedFieldType})
                  </Label>
                  <Input
                    value={effectiveSource.fieldPath ?? ""}
                    onChange={(e) =>
                      onChange({
                        ...effectiveSource,
                        fieldPath: e.target.value,
                      })
                    }
                    placeholder={`e.g. ${effectiveSource.stateKey}[${effectiveSource.stateKey}.length - 1]?.id`}
                    className="h-6 text-[11px] bg-background font-mono"
                    spellCheck={false}
                  />
                </div>
              )}
            </div>
          );
        })()}
    </div>
  );
};
