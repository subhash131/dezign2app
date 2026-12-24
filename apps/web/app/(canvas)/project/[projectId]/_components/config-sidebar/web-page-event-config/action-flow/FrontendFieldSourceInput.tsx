"use client";

import React, { useMemo } from "react";
import { Crosshair } from "lucide-react";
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
  EventTargetRef,
  FrontendActionStepDraft,
  FrontendFieldSource,
} from "./types";
import {
  EVENT_TARGET_REF_OPTIONS,
  getEventTargetPropSuggestions,
  getDefaultEventTargetProp,
  formatEventTargetExpr,
} from "./eventTargetProps";
import { ActionFlowCombobox, type ComboboxOption } from "./ActionFlowCombobox";
import { ResponseFieldPicker } from "./ResponseFieldPicker";
import {
  StepCombobox,
  type StepComboboxOption,
} from "../../pipeline-step-editor/StepCombobox";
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
  actionId?: string;
  incomingPaths?: AvailablePath[];
  eventType?: string;
  defaultTargetRef?: EventTargetRef;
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
  "event_target",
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
  actionId,
  incomingPaths = [],
  eventType = "click",
  defaultTargetRef = "currentTarget",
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
      extractPageMappingContext(allNodes, webPageNodeId, userInputSuggestions, {
        actionId,
      }),
    [mappingContext, allNodes, webPageNodeId, userInputSuggestions, actionId],
  );

  const incomingFieldOptions = useMemo((): ComboboxOption[] => {
    return (incomingPaths || []).map((ip) => ({
      value: ip.path,
      label: `${ip.path}${ip.type ? ` (${ip.type})` : ""}`,
      type: ip.type || "string",
    }));
  }, [incomingPaths]);

  const effectiveSource = useMemo(
    () => normalizeFieldSourceForUi(source, ctx) || source,
    [source, ctx],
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

  const handleSourceSelect = (selectedId: string) => {
    if (selectedId.startsWith("step:")) {
      const stepId = selectedId.slice("step:".length);
      onChange({
        kind: "prev_response",
        stepId,
        fieldPath:
          effectiveSource.kind === "prev_response"
            ? effectiveSource.fieldPath || ""
            : "",
      });
      return;
    }
    const next = createDefaultFieldSourceForKind(
      selectedId as FrontendFieldSource["kind"],
      ctx,
      {
        priorSteps,
        incomingPaths,
        eventType,
        defaultTargetRef,
        defaultFieldName,
      },
    );
    onChange(next);
  };

  const sourceOptions = useMemo<StepComboboxOption[]>(() => {
    const opts: StepComboboxOption[] = [];

    if (effectiveKinds.includes("prev_response")) {
      priorSteps.forEach((ps, pi) => {
        opts.push({
          value: `step:${ps.id}`,
          label: `Step ${pi + 1}: ${ps.name || ps.type}`,
          group: "Pipeline Steps",
          keywords: `prev_response prior step ${ps.type} ${ps.outputVariable || ""}`,
        });
      });
    }

    const kindLabels: Partial<Record<FrontendFieldSource["kind"], string>> = {
      realtime_payload: "Incoming Stream Data",
      event_target: "This Element / Event (e)",
      auth_token: "Auth Session Token",
      state_var: "State Variable",
      literal: "Static Literal",
      route_param: "Route Param",
      query_param: "Query Param",
      session_storage: "Session Storage",
      local_storage: "Local Storage",
      cookie: "Browser Cookie",
    };

    for (const kind of effectiveKinds) {
      if (kind === "prev_response") continue;
      const label = kindLabels[kind];
      if (!label) continue;
      opts.push({
        value: kind,
        label,
        group: "Page / Context",
        keywords:
          kind === "event_target"
            ? "this element event target currentTarget e.target e.currentTarget e.key value checked dataset files formData"
            : kind,
      });
    }

    return opts;
  }, [effectiveKinds, priorSteps]);

  const currentSourceOptionId = useMemo(() => {
    if (effectiveSource.kind === "prev_response") {
      const targetStepId = effectiveSource.stepId || priorSteps[0]?.id || "";
      return targetStepId ? `step:${targetStepId}` : "prev_response";
    }
    return effectiveSource.kind;
  }, [effectiveSource, priorSteps]);

  const isMultiRowDetail =
    effectiveSource.kind === "state_var" ||
    (effectiveSource.kind === "event_target" && !compact);

  const activePrevStep =
    effectiveSource.kind === "prev_response"
      ? priorSteps.find(
          (ps) => ps.id === (effectiveSource.stepId || priorSteps[0]?.id),
        )
      : undefined;
  const activePrevEndpoint = activePrevStep?.endpointId
    ? endpoints.find((ep) => ep.id === activePrevStep.endpointId)
    : undefined;

  return (
    <div className="space-y-1.5">
      <div
        className={
          isMultiRowDetail
            ? "space-y-1.5"
            : "flex gap-1.5 items-center w-full"
        }
      >
        {/* Source Type Selector — unified grouped searchable shadcn Combobox */}
        {isMultiRowDetail && (
          <Label className="text-[9.5px] font-medium text-muted-foreground/80">
            Value Source
          </Label>
        )}
        <StepCombobox
          value={currentSourceOptionId}
          onValueChange={handleSourceSelect}
          options={sourceOptions}
          placeholder="Source..."
          wrapperClassName={
            isMultiRowDetail ? "w-full min-w-0" : "w-[180px] shrink-0"
          }
          className={`${inputHeightClass} bg-background/60 border-border/60`}
          contentClassName="w-[240px]"
        />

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

        {effectiveSource.kind === "event_target" && compact && (() => {
          const ref: EventTargetRef = effectiveSource.targetRef || defaultTargetRef;
          return (
            <ActionFlowCombobox
              value={effectiveSource.propPath || ""}
              onChange={(propPath) =>
                onChange({ kind: "event_target", targetRef: ref, propPath })
              }
              placeholder={getDefaultEventTargetProp(eventType, ref)}
              headerLabel={`${ref === "event" ? "Event (e)" : `Element (e.${ref})`} Props`}
              options={getEventTargetPropSuggestions(eventType, ref)}
              className="h-6 text-[11px]"
            />
          );
        })()}

        {effectiveSource.kind === "prev_response" && (
          <ResponseFieldPicker
            value={effectiveSource.fieldPath || ""}
            onChange={(val) =>
              onChange({
                kind: "prev_response",
                stepId: effectiveSource.stepId || priorSteps[0]?.id || "",
                fieldPath: val,
              })
            }
            step={activePrevStep}
            allNodes={allNodes}
            endpoints={endpoints}
            endpoint={activePrevEndpoint}
            placeholder="e.g. data.id, email"
            className={compact ? "h-6 text-[11px]" : undefined}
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
      {effectiveSource.kind === "event_target" && !compact && (() => {
        const ref: EventTargetRef = effectiveSource.targetRef || defaultTargetRef;
        const propPath = effectiveSource.propPath || "";
        const suggestions = getEventTargetPropSuggestions(eventType, ref);
        return (
          <div className="p-2 rounded border border-violet-500/25 bg-violet-500/5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-medium text-violet-400 flex items-center gap-1">
                <Crosshair size={11} />
                This Element / Event
              </span>
              <Badge
                variant="outline"
                className="text-[9px] px-1.5 py-0 h-4 font-mono text-violet-400 border-violet-500/30 bg-violet-500/10"
              >
                {formatEventTargetExpr(ref, propPath || getDefaultEventTargetProp(eventType, ref))}
              </Badge>
            </div>
            <div className="grid grid-cols-[150px_1fr] gap-1.5">
              <Select
                value={ref}
                onValueChange={(nextRef: EventTargetRef) =>
                  onChange({
                    kind: "event_target",
                    targetRef: nextRef,
                    propPath: propPath || getDefaultEventTargetProp(eventType, nextRef),
                  })
                }
              >
                <SelectTrigger className={`${inputHeightClass} bg-background font-mono`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EVENT_TARGET_REF_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value} className="text-xs font-mono">
                      {opt.shortLabel}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <ActionFlowCombobox
                value={propPath}
                onChange={(val) =>
                  onChange({ kind: "event_target", targetRef: ref, propPath: val })
                }
                placeholder={getDefaultEventTargetProp(eventType, ref)}
                headerLabel={`${ref === "event" ? "Event (e)" : `Element (e.${ref})`} Properties`}
                options={suggestions}
              />
            </div>
          </div>
        );
      })()}

      {effectiveSource.kind === "state_var" &&
        (() => {
          const localSectionVars = ctx.sectionStateVars.filter(
            (v) => !v.storeId && !v.storeName,
          );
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
              (localSectionVars.some((v) => v.name === effectiveSource.stateKey) ||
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
            : localSectionVars.map((v) => ({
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
              localSectionVars.find((v) => v.name === key)?.type || ""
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
                <div className="space-y-0.5 min-w-0">
                  {!compact && (
                    <Label className="text-[9.5px] text-muted-foreground/80">
                      Store / Scope
                    </Label>
                  )}
                  <Select
                  value={isLocal ? "__local__" : activeStore?.id || "__local__"}
                  onValueChange={(val) => {
                    if (val === "__local__") {
                      const lowerDefault = defaultFieldName?.toLowerCase();
                      const matchedDefault = lowerDefault
                        ? localSectionVars.find(
                            (v) => v.name.toLowerCase() === lowerDefault,
                          )?.name ||
                          (lowerDefault === "name"
                            ? localSectionVars.find((v) =>
                                ["displayname", "fullname", "username"].includes(
                                  v.name.toLowerCase(),
                                ),
                              )?.name
                            : undefined)
                        : undefined;
                      const firstLocal =
                        matchedDefault ||
                        localSectionVars[0]?.name ||
                        effectiveSource.stateKey ||
                        "";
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
                      📄 Section useState
                    </SelectItem>
                  </SelectContent>
                </Select>
                </div>

                <div className="space-y-0.5 min-w-0">
                  {!compact && (
                    <Label className="text-[9.5px] text-muted-foreground/80">
                      Variable
                    </Label>
                  )}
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
                      ? "Section useState Variables"
                      : "Zustand Store Fields"
                  }
                  options={
                    isLocal || activeStore
                      ? fieldOptions
                      : ctx.allStateVarOptions
                  }
                  className={compact ? "h-6 text-[11px]" : undefined}
                />
                </div>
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
