import React from "react";
import { Sliders, Database, ArrowRight, Info, Sparkles, AlertCircle } from "lucide-react";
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
import type { BackendNode, UIEventItem, Endpoint } from "@workspace/canvas";
import type {
  EventTargetRef,
  FrontendActionStepDraft,
  FrontendFieldSource,
  AvailablePath,
} from "./types";
import {
  EVENT_TARGET_REF_OPTIONS,
  getEventTargetPropSuggestions,
  getDefaultEventTargetProp,
  formatEventTargetExpr,
} from "./eventTargetProps";
import { ResponseFieldPicker } from "./ResponseFieldPicker";
import { FrontendFieldSourceInput } from "./FrontendFieldSourceInput";
import { StepCombobox } from "../../pipeline-step-editor/StepCombobox";
import { ActionFlowCombobox, type ComboboxOption } from "./ActionFlowCombobox";
import {
  buildStateVarSource,
  extractPageMappingContext,
  normalizeFieldSourceForUi,
} from "./fieldSourceUtils";
import {
  getActionsForReducer,
  isValuelessAction,
  getActionMetadata,
  getChannelReducerName,
  type ReducerActionMeta,
} from "../../../backend-nodes/architecture-nodes/langgraph/langgraph-canvas/components/inspector/state-inspector/constants";
import {
  ensureActionStateStoreConnection,
  cleanupActionStepEdge,
} from "./actionStepCanvasSync";

export interface StateMutationStepProps {
  draft: FrontendActionStepDraft;
  allSteps: FrontendActionStepDraft[];
  stepIndex: number;
  allNodes: BackendNode[];
  endpoints?: (Endpoint & { nodeId: string })[];
  webPageNodeId?: string;
  actionId?: string;
  actionItem?: UIEventItem;
  incomingPaths?: AvailablePath[];
  eventType?: string;
  defaultTargetRef?: EventTargetRef;
  onChange: (updated: FrontendActionStepDraft) => void;
}

export const StateMutationStep: React.FC<StateMutationStepProps> = ({
  draft,
  allSteps,
  stepIndex,
  allNodes,
  endpoints = [],
  webPageNodeId,
  actionId,
  actionItem,
  incomingPaths,
  eventType,
  defaultTargetRef = "currentTarget",
  onChange,
}) => {
  const effectiveEventType = eventType || actionItem?.event || "click";
  const stateStores = allNodes.filter((n) => n.type === "state_store");
  const priorSteps = allSteps.slice(0, stepIndex);

  const mappingCtx = React.useMemo(
    () => extractPageMappingContext(allNodes, webPageNodeId, [], { actionId }),
    [allNodes, webPageNodeId, actionId],
  );
  const {
    routeParamSuggestions,
    queryParamSuggestions,
    sectionStateVars,
    allStateVarOptions,
    formInputSuggestions,
  } = mappingCtx;

  const selectedTargetStore = React.useMemo(() => {
    return stateStores.find((s) => s.id === draft.stateStoreNodeId);
  }, [stateStores, draft.stateStoreNodeId]);

  const selectedField = React.useMemo(() => {
    if (!selectedTargetStore) return undefined;
    const fields = selectedTargetStore.data?.fields || [];
    const byId = draft.stateTargetFieldId
      ? fields.find((f) => f.id === draft.stateTargetFieldId)
      : undefined;
    if (byId) return byId;
    const byName = draft.stateKey
      ? fields.find((f) => f.name === draft.stateKey)
      : undefined;
    if (byName) return byName;
    return !draft.stateTargetFieldId && !draft.stateKey ? fields[0] : undefined;
  }, [selectedTargetStore, draft.stateTargetFieldId, draft.stateKey]);

  const targetStoreFieldOptions = React.useMemo(() => {
    if (!selectedTargetStore) return [];
    return (selectedTargetStore.data?.fields || []).map((f) => {
      const baseType = f.type || "string";
      const displayType = f.isArray && !baseType.endsWith("[]") ? `${baseType}[]` : baseType;
      return {
        value: f.name,
        label: `${f.name} (${displayType})`,
        type: baseType,
      };
    });
  }, [selectedTargetStore]);

  const targetKind = draft.stateTargetKind || "local";
  const stateKey = draft.stateKey || "";
  const rawConfiguredAction = (draft.stateActionName || draft.stateUpdateType || "").trim();
  const currentAction = rawConfiguredAction || (targetKind === "store" ? "" : "set");
  const isValueless = isValuelessAction(currentAction);

  const availableFieldActions: ReducerActionMeta[] = React.useMemo(() => {
    if (targetKind !== "store" || !selectedField) {
      return [
        { action: "set", label: "set", description: "Direct assignment", requiresValue: true },
        { action: "toggle", label: "toggle", description: "Inverts boolean", requiresValue: false },
        { action: "increment", label: "increment", description: "Adds to number", requiresValue: true },
        { action: "decrement", label: "decrement", description: "Subtracts from number", requiresValue: true },
        { action: "reset", label: "reset", description: "Resets to initial/default", requiresValue: false },
      ];
    }

    const hasCustomCode = Boolean(
      typeof selectedField.customReducerCode === "string" &&
        selectedField.customReducerCode.trim(),
    );
    const hasExplicitReducerActions =
      Array.isArray(selectedField.reducerActions) &&
      selectedField.reducerActions.length > 0;

    let actions: ReducerActionMeta[];
    if (!hasCustomCode && hasExplicitReducerActions) {
      actions = [
        getActionMetadata("default", selectedField.type),
        ...selectedField.reducerActions!.map((actName) =>
          getActionMetadata(actName, selectedField.type),
        ),
      ];
    } else {
      actions = getActionsForReducer(
        selectedField.type,
        selectedField.reducer,
        selectedField.customReducerCode,
      );

      const explicitFieldActions = [
        ...(Array.isArray(selectedField.actions) ? selectedField.actions : []),
        ...(Array.isArray(selectedField.reducerActions) ? selectedField.reducerActions : []),
      ];
      if (explicitFieldActions.length > 0) {
        explicitFieldActions.forEach((actName) => {
          if (
            !actions.some(
              (a) =>
                a.action.toLowerCase() === actName.toLowerCase() ||
                a.aliases?.some((al) => al.toLowerCase() === actName.toLowerCase()),
            )
          ) {
            actions.push(getActionMetadata(actName, selectedField.type));
          }
        });
      }
    }

    const storeActions = Array.isArray(selectedTargetStore?.data?.actions)
      ? selectedTargetStore.data.actions
      : [];
    const fieldNameKey = (selectedField.name || "").trim().toLowerCase();
    for (const sa of storeActions) {
      const saName = (sa?.name || "").trim();
      if (!saName) continue;
      const matchesField =
        (selectedField.id && sa.targetFieldId === selectedField.id) ||
        (fieldNameKey && (sa.targetFieldName || "").trim().toLowerCase() === fieldNameKey);
      if (!matchesField) continue;
      const alreadyExists = actions.some(
        (a) =>
          a.action.toLowerCase() === saName.toLowerCase() ||
          a.aliases?.some((al) => al.toLowerCase() === saName.toLowerCase()),
      );
      if (!alreadyExists) {
        const meta = getActionMetadata(saName, selectedField.type);
        actions.push({
          ...meta,
          description: sa.description?.trim() || meta.description,
        });
      }
    }

    return actions.length > 0
      ? actions
      : [
          { action: "set", label: "set", description: "Direct assignment", requiresValue: true },
          { action: "reset", label: "reset", description: "Resets value", requiresValue: false },
        ];
  }, [targetKind, selectedField, selectedTargetStore]);

  const matchedActionOption = React.useMemo(() => {
    if (!currentAction) return undefined;
    const lower = currentAction.toLowerCase();
    return availableFieldActions.find(
      (act) =>
        act.action.toLowerCase() === lower ||
        act.aliases?.some((al) => al.toLowerCase() === lower),
    );
  }, [availableFieldActions, currentAction]);

  const isStoreMissing = targetKind === "store" && !selectedTargetStore;
  const isFieldMissing = targetKind === "store" && Boolean(selectedTargetStore) && !selectedField;
  const isActionMissing = targetKind === "store" && !currentAction;
  const isActionInvalid = Boolean(currentAction) && !matchedActionOption;
  const hasActionError = isActionMissing || isActionInvalid;

  const handleScopeChange = (val: "local" | "store") => {
    if (val === "local") {
      if (draft.edgeId) {
        cleanupActionStepEdge(draft.edgeId);
      }
      onChange({
        ...draft,
        stateTargetKind: "local",
        stateStoreNodeId: undefined,
        stateTargetFieldId: undefined,
        statePayloadBindings: undefined,
        edgeId: undefined,
        stateActionName: "set",
        stateUpdateType: "set",
      });
    } else {
      const firstStore = stateStores[0];
      const firstField = firstStore?.data?.fields?.[0];
      let edgeId = draft.edgeId;
      if (webPageNodeId && actionId && firstStore) {
        edgeId = ensureActionStateStoreConnection({
          webPageNodeId,
          actionId,
          stateStoreNodeId: firstStore.id,
          targetFieldId: firstField?.id,
          stepOrder: stepIndex + 1,
          previousEdgeId: draft.edgeId,
        });
      }
      onChange({
        ...draft,
        stateTargetKind: "store",
        stateStoreNodeId: firstStore?.id,
        stateTargetFieldId: firstField?.id,
        stateKey: firstField?.name || draft.stateKey,
        stateActionName: "set",
        stateUpdateType: "set",
        stateReducerName: firstField?.reducer || getChannelReducerName(firstField?.name),
        edgeId,
      });
    }
  };

  const handleStoreSelect = (val: string) => {
    const storeObj = stateStores.find((s) => s.id === val);
    const firstField = storeObj?.data?.fields?.[0];
    const targetFieldId = firstField?.id;
    let edgeId = draft.edgeId;

    if (webPageNodeId && actionId) {
      edgeId = ensureActionStateStoreConnection({
        webPageNodeId,
        actionId,
        stateStoreNodeId: val,
        targetFieldId,
        stepOrder: stepIndex + 1,
        previousEdgeId: draft.edgeId,
      });
    }

    const firstFieldActions = firstField
      ? [
          ...getActionsForReducer(firstField.type, firstField.reducer, firstField.customReducerCode),
          ...(Array.isArray(firstField.reducerActions)
            ? firstField.reducerActions.map((a) => getActionMetadata(a, firstField.type))
            : []),
        ]
      : [];
    const defaultAction = firstFieldActions[0]?.action || "set";

    onChange({
      ...draft,
      stateStoreNodeId: val,
      stateTargetFieldId: targetFieldId,
      stateKey: firstField?.name || draft.stateKey,
      stateActionName: defaultAction,
      stateUpdateType: defaultAction,
      stateReducerName: firstField?.reducer || getChannelReducerName(firstField?.name),
      statePayloadBindings: undefined,
      edgeId,
    });
  };

  const handleFieldSelect = (fieldName: string) => {
    const fieldObj = selectedTargetStore?.data?.fields?.find((f) => f.name === fieldName);
    const targetFieldId = fieldObj?.id;
    let edgeId = draft.edgeId;

    if (webPageNodeId && actionId && draft.stateStoreNodeId) {
      edgeId = ensureActionStateStoreConnection({
        webPageNodeId,
        actionId,
        stateStoreNodeId: draft.stateStoreNodeId,
        targetFieldId,
        stepOrder: stepIndex + 1,
        previousEdgeId: draft.edgeId,
      });
    }

    const fieldActions = fieldObj
      ? [
          ...getActionsForReducer(fieldObj.type, fieldObj.reducer, fieldObj.customReducerCode),
          ...(Array.isArray(fieldObj.reducerActions)
            ? fieldObj.reducerActions.map((a) => getActionMetadata(a, fieldObj.type))
            : []),
        ]
      : [];
    const defaultAction = fieldActions.some((a) => a.action === draft.stateActionName)
      ? draft.stateActionName
      : (fieldActions[0]?.action || "set");

    onChange({
      ...draft,
      stateKey: fieldName,
      stateTargetFieldId: targetFieldId,
      stateActionName: defaultAction,
      stateUpdateType: defaultAction,
      stateReducerName: fieldObj?.reducer || getChannelReducerName(fieldObj?.name),
      statePayloadBindings: undefined,
      edgeId,
    });
  };

  const handleActionSelect = (newAction: string) => {
    onChange({
      ...draft,
      stateActionName: newAction,
      stateUpdateType: newAction,
    });
  };

  const rawValueSource = draft.stateValueSource || {
    kind: "literal",
    value: "",
  };
  const valueSource =
    normalizeFieldSourceForUi(rawValueSource) || rawValueSource;

  const reducerInputFields =
    targetKind === "store" && Array.isArray(selectedField?.reducerInputFields)
      ? selectedField.reducerInputFields.filter((f) => Boolean(f?.name?.trim()))
      : [];
  const hasReducerPayloadSchema = reducerInputFields.length > 0;
  const payloadBindings = Array.isArray(draft.statePayloadBindings)
    ? draft.statePayloadBindings
    : [];

  const getPayloadBindingSource = (fieldName: string): FrontendFieldSource => {
    const existing = payloadBindings.find(
      (b) => b.argName?.trim().toLowerCase() === fieldName.trim().toLowerCase(),
    );
    if (existing?.source) {
      return normalizeFieldSourceForUi(existing.source) || existing.source;
    }
    if (reducerInputFields.length === 1 && draft.stateValueSource) {
      return valueSource;
    }
    return { kind: "literal", value: "" };
  };

  const handlePayloadBindingChange = (
    fieldName: string,
    nextSource: FrontendFieldSource,
  ) => {
    const nextBindings = reducerInputFields.map((pf) => {
      if (pf.name.trim().toLowerCase() === fieldName.trim().toLowerCase()) {
        return {
          argName: pf.name,
          source: nextSource,
        };
      }
      const kept = payloadBindings.find(
        (b) => b.argName?.trim().toLowerCase() === pf.name.trim().toLowerCase(),
      );
      return (
        kept || {
          argName: pf.name,
          source: getPayloadBindingSource(pf.name),
        }
      );
    });
    onChange({
      ...draft,
      statePayloadBindings: nextBindings,
      ...(reducerInputFields.length === 1 ? { stateValueSource: nextSource } : {}),
    });
  };

  return (
    <div className="space-y-3 pt-1 text-xs">
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label className="text-[10px] text-muted-foreground">
            Target State Scope
          </Label>
          <Select
            value={targetKind}
            onValueChange={handleScopeChange}
          >
            <SelectTrigger className="h-7 text-xs bg-background">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="local">Component / Page State</SelectItem>
              <SelectItem value="store">State Store Node</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {targetKind === "store" ? (
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">
              Select State Store
            </Label>
            <Select
              value={draft.stateStoreNodeId || ""}
              onValueChange={handleStoreSelect}
            >
              <SelectTrigger className="h-7 text-xs bg-background">
                <SelectValue placeholder="Choose store node" />
              </SelectTrigger>
              <SelectContent>
                {stateStores.map((st) => (
                  <SelectItem key={st.id} value={st.id}>
                    ⚡ {st.data?.label || st.data?.storeName || st.id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : (
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">
              Local State Key / Property Name
            </Label>
            <ActionFlowCombobox
              value={stateKey}
              onChange={(val) =>
                onChange({ ...draft, stateKey: val })
              }
              placeholder="e.g. currentUser, selectedItem, isSubmitting"
              headerLabel="Section useState Variables"
              options={sectionStateVars
                .filter((v) => !v.storeId && !v.storeName)
                .map((v) => ({
                  value: v.name,
                  label: `${v.name} (${v.type || "state"})`,
                  type: v.type || "string",
                }))}
            />
          </div>
        )}
      </div>

      {targetKind === "store" && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label className="text-[10px] text-muted-foreground">
              Target Field in Store to Mutate
            </Label>
            {selectedField && (
              <div className="flex items-center gap-1.5 text-[10px] font-mono">
                <Badge variant="outline" className="text-[9px] h-4 px-1 font-normal">
                  {selectedField.type || "string"}
                  {selectedField.isArray && !String(selectedField.type || "").endsWith("[]") ? "[]" : ""}
                </Badge>
                <Badge variant="secondary" className="text-[9px] h-4 px-1.5 font-normal text-purple-400 bg-purple-500/10 border border-purple-500/20">
                  {selectedField.reducer || (selectedField.customReducerCode ? "custom" : "replace")}
                </Badge>
              </div>
            )}
          </div>
          <ActionFlowCombobox
            value={stateKey}
            onChange={handleFieldSelect}
            placeholder="e.g. searchResults, items, count"
            headerLabel="Fields in Selected Store"
            options={targetStoreFieldOptions}
          />
          {isStoreMissing && (
            <div className="flex items-center gap-1 text-[10px] text-destructive">
              <AlertCircle className="w-3 h-3 shrink-0" />
              <span>No target State Store selected or store no longer exists.</span>
            </div>
          )}
          {isFieldMissing && (
            <div className="flex items-center gap-1 text-[10px] text-destructive">
              <AlertCircle className="w-3 h-3 shrink-0" />
              <span>Target field &ldquo;{stateKey || "unknown"}&rdquo; was not found in this store.</span>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label className="text-[10px] text-muted-foreground">
            {targetKind === "store" ? "Reducer Action to Dispatch" : "Operation Type"}
          </Label>
          <Select
            value={matchedActionOption?.action ?? ""}
            onValueChange={handleActionSelect}
          >
            <SelectTrigger
              aria-invalid={hasActionError}
              className={`h-7 text-xs bg-background font-mono ${
                hasActionError
                  ? "border-destructive text-destructive ring-1 ring-destructive/25 focus:ring-destructive"
                  : ""
              }`}
            >
              <SelectValue
                placeholder={
                  isActionInvalid
                    ? `Invalid: ${currentAction}`
                    : "Select action..."
                }
              />
            </SelectTrigger>
            <SelectContent>
              {availableFieldActions.map((act) => (
                <SelectItem key={act.action} value={act.action} className="text-xs font-mono">
                  <div className="flex items-center gap-1.5">
                    {act.action !== "set" && act.action !== "default" && (
                      <span className="text-amber-500 text-[10px]">⚡</span>
                    )}
                    <span className="font-medium">{act.label}</span>
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {hasActionError && (
            <div className="flex items-start gap-1 text-[10px] text-destructive leading-tight">
              <AlertCircle className="w-3 h-3 shrink-0 mt-0.5" />
              <span>
                {isActionMissing
                  ? "Missing action mapping. Select a valid reducer action."
                  : `Unsupported action "${currentAction}" for "${selectedField?.name || stateKey || "state"}". Select a valid action.`}
              </span>
            </div>
          )}
        </div>

        {!isValueless && !hasReducerPayloadSchema && (
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">
              Value Source
            </Label>
            <Select
              value={valueSource.kind}
              onValueChange={(
                val:
                  | "literal"
                  | "state_var"
                  | "prev_response"
                  | "route_param"
                  | "query_param"
                  | "session_storage"
                  | "local_storage"
                  | "cookie"
                  | "event_target"
                  | "realtime_payload",
              ) => {
                let nextSource: FrontendFieldSource;
                if (val === "literal") {
                  nextSource = { kind: "literal", value: "" };
                } else if (val === "realtime_payload") {
                  nextSource = {
                    kind: "realtime_payload",
                    fieldPath: incomingPaths?.[0]?.path || "",
                  };
                } else if (val === "state_var") {
                  nextSource = { kind: "state_var", sourceType: "local", stateKey: "" };
                } else if (val === "route_param") {
                  nextSource = {
                    kind: "route_param",
                    paramName: routeParamSuggestions[0]?.value || "",
                  };
                } else if (val === "query_param") {
                  nextSource = {
                    kind: "query_param",
                    paramName: queryParamSuggestions[0]?.value || "",
                  };
                } else if (val === "prev_response") {
                  nextSource = {
                    kind: "prev_response",
                    stepId: priorSteps[0]?.id || "",
                    fieldPath: "",
                  };
                } else if (val === "session_storage") {
                  nextSource = { kind: "session_storage", key: "" };
                } else if (val === "local_storage") {
                  nextSource = { kind: "local_storage", key: "" };
                } else if (val === "event_target") {
                  const ref = defaultTargetRef || "currentTarget";
                  nextSource = {
                    kind: "event_target",
                    targetRef: ref,
                    propPath: getDefaultEventTargetProp(effectiveEventType, ref),
                  };
                } else {
                  nextSource = { kind: "cookie", cookieName: "" };
                }
                onChange({ ...draft, stateValueSource: nextSource });
              }}
            >
              <SelectTrigger className="h-7 text-xs bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {incomingPaths && incomingPaths.length > 0 && (
                  <SelectItem value="realtime_payload" className="text-purple-400 font-medium">
                    ⚡ Incoming Stream Data
                  </SelectItem>
                )}
                <SelectItem value="event_target" className="text-violet-400 font-medium">
                  Current Element (e.currentTarget)
                </SelectItem>
                <SelectItem value="literal">Static Literal</SelectItem>
                <SelectItem value="route_param">Page Route Param</SelectItem>
                <SelectItem value="query_param">Page Query Param</SelectItem>
                <SelectItem value="session_storage">Session Storage</SelectItem>
                <SelectItem value="local_storage">Local Storage</SelectItem>
                <SelectItem value="cookie">Browser Cookie</SelectItem>
                <SelectItem value="state_var">State Variable</SelectItem>
                {priorSteps.length > 0 && (
                  <SelectItem value="prev_response">Prior Step Response</SelectItem>
                )}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {isValueless ? (
        <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-secondary/40 border border-border text-muted-foreground text-[11px] font-mono">
          <Info className="w-3.5 h-3.5 text-muted-foreground/70 shrink-0" />
          <span>No value required for &ldquo;{currentAction}&rdquo; (dispatches action without payload)</span>
        </div>
      ) : hasReducerPayloadSchema ? (
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between">
            <Label className="text-[10px] text-muted-foreground">
              Reducer Payload Mapping (next.payload)
            </Label>
            <span className="text-[9.5px] font-mono text-purple-400">
              {reducerInputFields.length} field{reducerInputFields.length === 1 ? "" : "s"}
            </span>
          </div>
          <div className="space-y-2 rounded-md border border-border/60 bg-secondary/15 p-2">
            {reducerInputFields.map((pf) => (
              <div key={pf.name} className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[11px] font-semibold text-foreground">
                      {pf.name}
                    </span>
                    {pf.required && (
                      <span className="text-red-400 text-[10px] font-bold" title="Required payload field">
                        *
                      </span>
                    )}
                  </div>
                  <Badge variant="outline" className="text-[9px] h-4 px-1 font-mono font-normal">
                    {pf.type || "string"}
                  </Badge>
                </div>
                <FrontendFieldSourceInput
                  source={getPayloadBindingSource(pf.name)}
                  onChange={(nextSrc) => handlePayloadBindingChange(pf.name, nextSrc)}
                  allNodes={allNodes}
                  allSteps={allSteps}
                  stepIndex={stepIndex}
                  endpoints={endpoints}
                  webPageNodeId={webPageNodeId}
                  actionId={actionId}
                  incomingPaths={incomingPaths}
                  eventType={effectiveEventType}
                  defaultTargetRef={defaultTargetRef}
                  mappingContext={mappingCtx}
                  compact
                />
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="pt-1">
          {valueSource.kind === "event_target" && (() => {
            const ref: EventTargetRef = valueSource.targetRef || defaultTargetRef || "currentTarget";
            const propPath = valueSource.propPath || "";
            return (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-[10px] text-muted-foreground">
                    Current Element Property
                  </Label>
                  <code className="text-[9.5px] font-mono text-violet-400">
                    {formatEventTargetExpr(ref, propPath || getDefaultEventTargetProp(effectiveEventType, ref))}
                  </code>
                </div>
                <div className="grid grid-cols-[140px_1fr] gap-1.5">
                  <Select
                    value={ref}
                    onValueChange={(nextRef: EventTargetRef) =>
                      onChange({
                        ...draft,
                        stateValueSource: {
                          kind: "event_target",
                          targetRef: nextRef,
                          propPath: propPath || getDefaultEventTargetProp(effectiveEventType, nextRef),
                        },
                      })
                    }
                  >
                    <SelectTrigger className="h-7 text-xs bg-background font-mono">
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
                      onChange({
                        ...draft,
                        stateValueSource: { kind: "event_target", targetRef: ref, propPath: val },
                      })
                    }
                    placeholder={getDefaultEventTargetProp(effectiveEventType, ref)}
                    headerLabel={`${ref === "event" ? "Event (e)" : `Element (e.${ref})`} Properties`}
                    options={getEventTargetPropSuggestions(effectiveEventType, ref)}
                  />
                </div>
              </div>
            );
          })()}

          {valueSource.kind === "literal" && (
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">
                Value to Assign
              </Label>
              <Input
                value={valueSource.value}
                onChange={(e) =>
                  onChange({
                    ...draft,
                    stateValueSource: { kind: "literal", value: e.target.value },
                  })
                }
                placeholder="String, number, or JSON value"
                className="h-7 text-xs bg-background"
              />
            </div>
          )}

          {valueSource.kind === "route_param" && (
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">
                Route Parameter Name (e.g. id from /c/[id])
              </Label>
              <ActionFlowCombobox
                value={valueSource.paramName || ""}
                onChange={(name) =>
                  onChange({
                    ...draft,
                    stateValueSource: { kind: "route_param", paramName: name },
                  })
                }
                placeholder="e.g. id, slug"
                headerLabel="Page Route Params"
                options={routeParamSuggestions}
              />
            </div>
          )}

          {valueSource.kind === "query_param" && (
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">
                Query Parameter Name (e.g. limit from ?limit=10)
              </Label>
              <ActionFlowCombobox
                value={valueSource.paramName || ""}
                onChange={(name) =>
                  onChange({
                    ...draft,
                    stateValueSource: { kind: "query_param", paramName: name },
                  })
                }
                placeholder="e.g. limit, offset"
                headerLabel="Page Query Params"
                options={queryParamSuggestions}
              />
            </div>
          )}

          {valueSource.kind === "state_var" && (
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">
                Source State Key
              </Label>
              <ActionFlowCombobox
                value={valueSource.stateKey || ""}
                onChange={(val) =>
                  onChange({
                    ...draft,
                    stateValueSource: buildStateVarSource(val, mappingCtx),
                  })
                }
                placeholder="e.g. otherState"
                headerLabel="Available State Variables"
                options={allStateVarOptions}
              />
            </div>
          )}

          {valueSource.kind === "prev_response" && (() => {
            if (valueSource.kind !== "prev_response") return null;
            const selectedPriorStep = priorSteps.find(
              (s) => s.id === (valueSource.stepId || priorSteps[0]?.id),
            );
            const priorEndpoint = selectedPriorStep?.endpointId
              ? endpoints.find((ep) => ep.id === selectedPriorStep.endpointId)
              : undefined;

            return (
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">
                    From Step
                  </Label>
                  <StepCombobox
                    value={valueSource.stepId}
                    onValueChange={(val) =>
                      onChange({
                        ...draft,
                        stateValueSource: {
                          kind: "prev_response",
                          stepId: val,
                          fieldPath: valueSource.fieldPath || "",
                        },
                      })
                    }
                    options={priorSteps.map((pStep, pIdx) => ({
                      value: pStep.id,
                      label: `Step ${pIdx + 1}: ${pStep.name || pStep.type}`,
                      group: "Pipeline Steps",
                      keywords: `${pStep.type} ${pStep.outputVariable || ""}`,
                    }))}
                    placeholder="Select step"
                    className="h-7 text-xs bg-background"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">
                    Response Property
                  </Label>
                  <ResponseFieldPicker
                    value={valueSource.fieldPath}
                    onChange={(val) =>
                      onChange({
                        ...draft,
                        stateValueSource: {
                          kind: "prev_response",
                          stepId: valueSource.stepId || priorSteps[0]?.id || "",
                          fieldPath: val,
                        },
                      })
                    }
                    step={selectedPriorStep}
                    allNodes={allNodes}
                    endpoints={endpoints}
                    endpoint={priorEndpoint}
                    placeholder="e.g. data.user or token"
                  />
                </div>
              </div>
            );
          })()}

          {valueSource.kind === "session_storage" && (
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">
                Session Storage Key (sessionStorage.getItem)
              </Label>
              <Input
                value={valueSource.key}
                onChange={(e) =>
                  onChange({
                    ...draft,
                    stateValueSource: { kind: "session_storage", key: e.target.value },
                  })
                }
                placeholder="e.g. authToken, session_id"
                className="h-7 text-xs bg-background"
              />
            </div>
          )}

          {valueSource.kind === "local_storage" && (
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">
                Local Storage Key (localStorage.getItem)
              </Label>
              <Input
                value={valueSource.key}
                onChange={(e) =>
                  onChange({
                    ...draft,
                    stateValueSource: { kind: "local_storage", key: e.target.value },
                  })
                }
                placeholder="e.g. theme, token, user_prefs"
                className="h-7 text-xs bg-background"
              />
            </div>
          )}

          {valueSource.kind === "cookie" && (
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">
                Cookie Name
              </Label>
              <Input
                value={valueSource.cookieName}
                onChange={(e) =>
                  onChange({
                    ...draft,
                    stateValueSource: { kind: "cookie", cookieName: e.target.value },
                  })
                }
                placeholder="e.g. session_token, csrftoken"
                className="h-7 text-xs bg-background"
              />
            </div>
          )}

          {valueSource.kind === "realtime_payload" && (
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <Label className="text-[10px] text-muted-foreground">
                  Stream Payload Field / Property
                </Label>
                <span className="text-[9px] text-purple-400 font-mono">
                  stream.{valueSource.fieldPath || "(entire payload)"}
                </span>
              </div>
              <ActionFlowCombobox
                value={valueSource.fieldPath || ""}
                onChange={(path) =>
                  onChange({
                    ...draft,
                    stateValueSource: {
                      kind: "realtime_payload",
                      fieldPath: path,
                    },
                  })
                }
                placeholder="e.g. data.message, id, status (or leave empty for full payload)"
                headerLabel="Detected Incoming Stream Fields"
                options={[
                  { value: "", label: "(Full Payload: incomingData)", type: "object" },
                  ...(incomingPaths || []).map((p) => ({
                    value: p.path,
                    label: p.path,
                    type: p.type || "string",
                  })),
                ]}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
