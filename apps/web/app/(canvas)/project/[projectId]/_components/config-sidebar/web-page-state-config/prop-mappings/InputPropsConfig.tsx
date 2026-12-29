"use client";

import React from "react";
import {
  Type,
  Tag,
  MousePointerClick,
  CheckCircle2,
  Lock,
  Ban,
  Database,
  Plus,
  Zap,
  ArrowRight,
  Timer,
  CornerDownLeft,
  XCircle,
} from "lucide-react";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Label } from "@workspace/ui/components/label";
import { Switch } from "@workspace/ui/components/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { LocalInput } from "../../../backend-nodes/architecture-nodes/shared";
import { StateStoreVariablePicker } from "../StateStoreVariablePicker";
import { isInputType } from "../constants";
import { InputPropsConfigProps } from "./types";

export const InputPropsConfig: React.FC<InputPropsConfigProps> = React.memo(({
  propMappings,
  onUpdatePropMapping,
  stateStores,
  stateName,
  stateType,
  displayLabel,
  effectiveStoreName,
  effectiveStoreId,
  availableActions = [],
  onOpenEventConfig,
  onCreateAction,
}) => {
  const capitalizedState = stateName
    ? stateName.charAt(0).toUpperCase() + stateName.slice(1)
    : "State";
  const activeBoundVar = propMappings.valueBinding || stateName;
  const capitalizedBoundVar = activeBoundVar
    ? activeBoundVar.charAt(0).toUpperCase() + activeBoundVar.slice(1)
    : capitalizedState;
  const defaultSetterName = `set${capitalizedBoundVar}`;
  const onChangeMode = propMappings.onChangeMode || (propMappings.readOnly ? "custom" : "two_way");
  const isDebounceEnabled = Boolean(propMappings.debounceUpdate);

  const isReadOnlyActive = Boolean(
    propMappings.readOnly || propMappings.readOnlyMode === "state_binding"
  );

  const selectedReadOnlyStore = React.useMemo(() => {
    if (propMappings.readOnlyStoreId) {
      return stateStores.find((s) => s.id === propMappings.readOnlyStoreId);
    }
    if (propMappings.readOnlyStoreName) {
      return stateStores.find((s) => s.name === propMappings.readOnlyStoreName);
    }
    if (propMappings.readOnlyMode === "state_binding" && propMappings.readOnlyBinding) {
      return stateStores.find((s) => s.fields.some((f) => f.name === propMappings.readOnlyBinding));
    }
    return undefined;
  }, [stateStores, propMappings.readOnlyStoreId, propMappings.readOnlyStoreName, propMappings.readOnlyMode, propMappings.readOnlyBinding]);

  const readOnlyComboboxValue =
    propMappings.readOnlyMode === "state_binding" && selectedReadOnlyStore
      ? selectedReadOnlyStore.id
      : "__always__";

  const isDisabledActive = Boolean(
    propMappings.disabled || propMappings.disabledMode === "state_binding"
  );

  const selectedDisabledStore = React.useMemo(() => {
    if (propMappings.disabledStoreId) {
      return stateStores.find((s) => s.id === propMappings.disabledStoreId);
    }
    if (propMappings.disabledStoreName) {
      return stateStores.find((s) => s.name === propMappings.disabledStoreName);
    }
    if (propMappings.disabledMode === "state_binding" && propMappings.disabledBinding) {
      return stateStores.find((s) => s.fields.some((f) => f.name === propMappings.disabledBinding));
    }
    return undefined;
  }, [stateStores, propMappings.disabledStoreId, propMappings.disabledStoreName, propMappings.disabledMode, propMappings.disabledBinding]);

  const disabledComboboxValue =
    propMappings.disabledMode === "state_binding" && selectedDisabledStore
      ? selectedDisabledStore.id
      : "__always__";

  const isLabelEnabled = propMappings.hasLabel !== false;

  return (
    <div className="flex flex-col gap-3.5 p-3.5 rounded-xl bg-muted/20 border border-border/50">
      {/* Header pill / store indicator */}
      <div className="flex items-center justify-between pb-2 border-b border-border/40 text-[11px]">
        <div className="flex items-center gap-1.5 font-medium text-foreground">
          <Type size={13} className="text-primary" />
          <span>Input Field Configuration</span>
        </div>
        {effectiveStoreName ? (
          <Badge variant="secondary" className="text-[9px] font-mono px-1.5 py-0 bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
            Bound to {effectiveStoreName.endsWith("Store") ? effectiveStoreName : `${effectiveStoreName}Store`}
          </Badge>
        ) : (
          <Badge variant="outline" className="text-[9px] font-mono px-1.5 py-0 text-muted-foreground">
            Unbound Component
          </Badge>
        )}
      </div>

      {/* 1. Value Binding */}
      <StateStoreVariablePicker
        label="Value Binding"
        propName="value"
        valueBinding={propMappings.valueBinding ?? stateName}
        storeName={effectiveStoreName}
        storeId={effectiveStoreId}
        mode={propMappings.valueMode}
        stateStores={stateStores}
        expectedType={stateType === "number" ? "number" : stateType === "boolean" ? "boolean" : "any"}
        placeholder={stateName}
        onChange={(res) => {
          onUpdatePropMapping({
            valueBinding: res.valueBinding,
            valueStoreName: res.storeName,
            valueStoreId: res.storeId,
            valueMode: res.mode,
            targetSetterName: res.suggestedSetterName || propMappings.targetSetterName,
            ...(res.varType === "number" && !propMappings.inputType ? { inputType: "number" } : {}),
          });
        }}
      />

      {/* 2. Input Field Label (with Enable/Disable switch & StateStore mapping) */}
      <div className="flex flex-col gap-2 p-2.5 rounded-xl bg-background/80 border border-border/40">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Tag size={12} className="text-primary" />
            <Label htmlFor="input-label-toggle" className="text-[11px] font-semibold text-foreground cursor-pointer flex items-center gap-1">
              <span>Input Field Label</span>
              <code className="font-mono text-[10px] text-cyan-500 font-medium">label</code>
            </Label>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[9px] text-muted-foreground font-mono">
              {isLabelEnabled ? "Enabled" : "Hidden"}
            </span>
            <Switch
              id="input-label-toggle"
              checked={isLabelEnabled}
              onCheckedChange={(checked) => {
                onUpdatePropMapping({
                  hasLabel: checked,
                  ...(checked && !propMappings.labelBinding ? { labelBinding: displayLabel } : {}),
                });
              }}
              className="scale-80 origin-right"
            />
          </div>
        </div>

        {isLabelEnabled && (
          <StateStoreVariablePicker
            label="Label Text / Mapping"
            propName="label"
            valueBinding={propMappings.labelBinding ?? displayLabel}
            storeName={propMappings.labelStoreName}
            storeId={propMappings.labelStoreId}
            mode={propMappings.labelMode}
            stateStores={stateStores}
            placeholder={displayLabel || "Input Label"}
            description="Text or dynamic StateStore variable displayed above the input field."
            onChange={(res) => {
              onUpdatePropMapping({
                labelBinding: res.valueBinding,
                labelStoreName: res.storeName,
                labelStoreId: res.storeId,
                labelMode: res.mode,
                hasLabel: true,
              });
            }}
          />
        )}
      </div>

      {/* 3. Input Type */}
      <div className="flex flex-col gap-1.5">
        <Label className="text-[11px] font-medium text-foreground flex items-center gap-1">
          <span>Input Type</span>
          <code className="font-mono text-[10px] text-cyan-500">type</code>
        </Label>
        <Select
          value={propMappings.inputType || (stateType === "number" ? "number" : "text")}
          onValueChange={(val) => {
            if (isInputType(val)) {
              onUpdatePropMapping({ inputType: val });
            }
          }}
        >
          <SelectTrigger className="h-8 text-xs bg-background font-mono">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="text">text (Standard text)</SelectItem>
            <SelectItem value="search">search (Search input)</SelectItem>
            <SelectItem value="number">number (Numeric counter)</SelectItem>
            <SelectItem value="password">password (Masked secret)</SelectItem>
            <SelectItem value="email">email (Email format)</SelectItem>
            <SelectItem value="tel">tel (Phone / mobile)</SelectItem>
            <SelectItem value="url">url (Web address URL)</SelectItem>
            <SelectItem value="date">date (Date picker)</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* 3. Placeholder Mapping */}
      <StateStoreVariablePicker
        label="Placeholder"
        propName="placeholder"
        valueBinding={propMappings.placeholder || ""}
        storeName={propMappings.placeholderStoreName}
        storeId={propMappings.placeholderStoreId}
        mode={propMappings.placeholderMode}
        stateStores={stateStores}
        placeholder={`Enter ${displayLabel}...`}
        description="Static text or dynamic variable token for input placeholder."
        onChange={(res) => {
          onUpdatePropMapping({
            placeholder: res.valueBinding,
            placeholderStoreName: res.storeName,
            placeholderStoreId: res.storeId,
            placeholderMode: res.mode,
          });
        }}
      />

      {/* 3. onChange Handling Mode */}
      <div className="flex flex-col gap-2 pt-2 border-t border-border/40">
        <div className="flex items-center justify-between">
          <Label className="text-[11px] font-medium text-foreground flex items-center gap-1.5">
            <MousePointerClick size={12} className="text-primary" />
            <span>Change Handler (<code className="font-mono text-[10px] text-cyan-500">onChange</code>)</span>
          </Label>
          <Badge variant="secondary" className="text-[9px] font-mono px-1.5 py-0 uppercase">
            {onChangeMode.replace("_", " ")}
          </Badge>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <Button
            type="button"
            variant={onChangeMode === "two_way" ? "default" : "outline"}
            size="sm"
            onClick={() => onUpdatePropMapping({ onChangeMode: "two_way", readOnly: false })}
            className="h-7 text-[10px] px-1 font-medium cursor-pointer"
          >
            Two-Way Sync
          </Button>
          <Button
            type="button"
            variant={onChangeMode === "action" ? "default" : "outline"}
            size="sm"
            onClick={() => onUpdatePropMapping({ onChangeMode: "action", readOnly: false })}
            className="h-7 text-[10px] px-1 font-medium cursor-pointer"
          >
            Trigger Action
          </Button>
          <Button
            type="button"
            variant={onChangeMode === "custom" ? "default" : "outline"}
            size="sm"
            onClick={() => onUpdatePropMapping({ onChangeMode: "custom" })}
            className="h-7 text-[10px] px-1 font-medium cursor-pointer"
          >
            Custom Code
          </Button>
        </div>

        {/* Two-Way Mode Details */}
        {onChangeMode === "two_way" && (
          <div className="p-2 rounded-lg bg-background/80 border border-border/40 text-[11px] space-y-1.5">
            <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
              <CheckCircle2 size={12} />
              <span>Direct State Mutation Wired</span>
            </div>
            <div className="text-[10px] text-muted-foreground font-mono">
              {effectiveStoreName
                ? `Calls ${effectiveStoreName.endsWith("Store") ? effectiveStoreName : `${effectiveStoreName}Store`}.${propMappings.targetSetterName || defaultSetterName}(e.target.value)`
                : `Calls ${propMappings.targetSetterName || defaultSetterName}(e.target.value)`}
            </div>
            <div className="flex items-center gap-2 pt-1">
              <span className="text-[10px] text-muted-foreground shrink-0 font-medium">
                Setter Name:
              </span>
              <LocalInput
                value={propMappings.targetSetterName || defaultSetterName}
                onChange={(e) => onUpdatePropMapping({ targetSetterName: e.target.value })}
                placeholder={defaultSetterName}
                className="h-6 text-[11px] font-mono bg-background"
              />
            </div>
          </div>
        )}

        {/* Action Trigger Mode Details */}
        {onChangeMode === "action" && (
          <div className="p-2.5 rounded-lg bg-background/80 border border-border/40 text-[11px] space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-[10px] text-muted-foreground font-medium">Select Section Action to Dispatch</Label>
              {onCreateAction && (
                <button
                  type="button"
                  onClick={() => onCreateAction(`on${capitalizedState}Change`, "change")}
                  className="text-[10px] text-primary hover:underline flex items-center gap-0.5 cursor-pointer font-medium"
                >
                  <Plus size={10} />
                  New Action
                </button>
              )}
            </div>
            {availableActions.length > 0 ? (
              <div className="space-y-2">
                <Select
                  value={propMappings.onChangeActionId || availableActions[0]?.id || ""}
                  onValueChange={(val) => onUpdatePropMapping({ onChangeActionId: val })}
                >
                  <SelectTrigger className="h-7 text-xs bg-background font-mono">
                    <SelectValue placeholder="Select target action..." />
                  </SelectTrigger>
                  <SelectContent>
                    {availableActions.map((act) => (
                      <SelectItem key={act.id} value={act.id} className="text-xs font-mono">
                        {act.name} ({act.event || "action"})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {/* Button to navigate directly to Action Flow Editor */}
                {onOpenEventConfig && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full h-7 text-[11px] flex items-center justify-between font-normal text-indigo-600 dark:text-indigo-400 border-indigo-500/30 hover:bg-indigo-500/10 cursor-pointer"
                    onClick={() => {
                      const targetId = propMappings.onChangeActionId || availableActions[0]?.id;
                      if (targetId) onOpenEventConfig(targetId);
                    }}
                  >
                    <span className="flex items-center gap-1.5">
                      <Zap size={12} className="text-amber-500" />
                      Configure Action Flow & Mappings
                    </span>
                    <ArrowRight size={12} />
                  </Button>
                )}
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="text-[10px] text-amber-500 bg-amber-500/10 p-1.5 rounded">
                  No section actions configured yet. Add an action to this page section to dispatch events.
                </div>
                {onCreateAction && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full h-7 text-[11px] flex items-center justify-center gap-1.5 border-dashed border-indigo-500/40 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/10 cursor-pointer"
                    onClick={() => onCreateAction(`on${capitalizedState}Change`, "change")}
                  >
                    <Zap size={12} className="text-amber-500" />
                    + Create & Configure Change Action
                  </Button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Custom Code Mode Details */}
        {onChangeMode === "custom" && (
          <div className="p-2 rounded-lg bg-background/80 border border-border/40 text-[11px] space-y-1.5">
            <Label className="text-[10px] text-muted-foreground">Custom onChange Expression</Label>
            <LocalInput
              value={propMappings.customOnChange || ""}
              onChange={(e) => onUpdatePropMapping({ customOnChange: e.target.value })}
              placeholder="(e) => handleCustom(e.target.value)"
              className="h-7 text-[11px] font-mono bg-background"
            />
          </div>
        )}
      </div>

      {/* 4. Debounced Updates Section (Left to right 1-liner) */}
      <div className="flex items-center gap-3 px-2.5 py-1.5 rounded-lg bg-background/90 border border-indigo-500/20">
        {/* Left: Debounce toggle */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="p-1 rounded-md bg-indigo-500/15 text-indigo-500 shrink-0">
            <Timer size={12} />
          </div>
          <Label
            htmlFor="debounce-enable-toggle"
            className="text-[11px] font-semibold text-foreground cursor-pointer whitespace-nowrap"
          >
            Debounce
          </Label>
          <Switch
            id="debounce-enable-toggle"
            checked={isDebounceEnabled}
            onCheckedChange={(checked) => onUpdatePropMapping({ debounceUpdate: checked })}
            className="scale-75 origin-left"
          />
        </div>

        {/* Inline options (Delay input, Enter, Blur in single line) */}
        {isDebounceEnabled && (
          <>
            <div className="h-4 w-px bg-border/60 shrink-0" />
            <div className="flex items-center gap-2.5 shrink-0">
              {/* Delay number input with clean ms badge */}
              <div className="flex items-center gap-1 bg-muted/40 px-2 py-0.5 rounded-md border border-border/40 shrink-0">
                <LocalInput
                  type="number"
                  min={0}
                  step={50}
                  value={propMappings.debounceMs ?? 300}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    onUpdatePropMapping({
                      debounceMs: isNaN(val) ? 300 : Math.max(0, val),
                    });
                  }}
                  placeholder="300"
                  className="h-5 w-12 text-[10px] font-mono bg-transparent border-none p-0 text-right focus-visible:ring-0 shadow-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
                <span className="text-[9px] font-mono text-muted-foreground select-none">
                  ms
                </span>
              </div>

              {/* Commit on Enter */}
              <div className="flex items-center gap-1 shrink-0" title="Commit on Enter">
                <Label
                  htmlFor="commit-on-enter-toggle"
                  className="text-[9px] font-medium cursor-pointer text-muted-foreground flex items-center gap-0.5 select-none"
                >
                  <CornerDownLeft size={9} />
                  <span>Enter</span>
                </Label>
                <Switch
                  id="commit-on-enter-toggle"
                  checked={propMappings.commitOnEnter !== false}
                  onCheckedChange={(checked) => onUpdatePropMapping({ commitOnEnter: checked })}
                  className="scale-70 origin-left"
                />
              </div>

              {/* Commit on Blur */}
              <div className="flex items-center gap-1 shrink-0" title="Commit on Blur">
                <Label
                  htmlFor="commit-on-blur-toggle"
                  className="text-[9px] font-medium cursor-pointer text-muted-foreground select-none"
                >
                  <span>Blur</span>
                </Label>
                <Switch
                  id="commit-on-blur-toggle"
                  checked={propMappings.commitOnBlur !== false}
                  onCheckedChange={(checked) => onUpdatePropMapping({ commitOnBlur: checked })}
                  className="scale-70 origin-left"
                />
              </div>
            </div>
          </>
        )}
      </div>

      {/* 5. Access & State Guards (Read-Only & Disabled) */}
      <div className="flex flex-col gap-2 p-2.5 rounded-xl bg-background/90 border border-border/40">
        {/* Header */}
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-foreground flex items-center gap-1.5">
            <Lock size={12} className="text-primary" />
            <span>State Guards & Access</span>
          </span>
          <div className="flex items-center gap-1">
            {isReadOnlyActive && (
              <Badge variant="outline" className="text-[8px] font-mono px-1 py-0 text-cyan-400 border-cyan-500/30">
                RO: {propMappings.readOnlyMode === "state_binding" ? (propMappings.readOnlyInverted ? `!${propMappings.readOnlyBinding}` : propMappings.readOnlyBinding) : "always"}
              </Badge>
            )}
            {isDisabledActive && (
              <Badge variant="outline" className="text-[8px] font-mono px-1 py-0 text-amber-400 border-amber-500/30">
                DIS: {propMappings.disabledMode === "state_binding" ? (propMappings.disabledInverted ? `!${propMappings.disabledBinding}` : propMappings.disabledBinding) : "always"}
              </Badge>
            )}
          </div>
        </div>

        {/* Read-Only Row */}
        <div className="flex flex-col gap-1.5 p-2 rounded-lg bg-muted/20 border border-border/30">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 shrink-0">
              <Lock size={11} className="text-muted-foreground" />
              <span className="text-[10px] font-medium text-foreground">Read-Only</span>
              <span className="text-[9px] text-muted-foreground font-mono">(readOnly)</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[9px] text-muted-foreground font-mono">
                {isReadOnlyActive
                  ? propMappings.readOnlyMode === "state_binding"
                    ? `${selectedReadOnlyStore?.name || "Store"}.${propMappings.readOnlyInverted ? "!" : ""}${propMappings.readOnlyBinding || "field"}`
                    : "Always"
                  : "Off"}
              </span>
              <Switch
                checked={isReadOnlyActive}
                onCheckedChange={(checked) => {
                  if (!checked) {
                    onUpdatePropMapping({
                      readOnly: false,
                      readOnlyMode: "static",
                      readOnlyBinding: undefined,
                      readOnlyStoreId: undefined,
                      readOnlyStoreName: undefined,
                      readOnlyInverted: false,
                    });
                  } else {
                    onUpdatePropMapping({
                      readOnly: true,
                      readOnlyMode: "static",
                      readOnlyBinding: undefined,
                      readOnlyStoreId: undefined,
                      readOnlyStoreName: undefined,
                      readOnlyInverted: false,
                    });
                  }
                }}
                className="scale-75 origin-right"
              />
            </div>
          </div>

          {/* Dynamic Combobox: Always + State Store Nodes List */}
          {isReadOnlyActive && (
            <div className="flex items-center gap-1.5 pt-1.5 border-t border-border/30 flex-wrap">
              <Select
                value={readOnlyComboboxValue}
                onValueChange={(val) => {
                  if (val === "__always__") {
                    onUpdatePropMapping({
                      readOnly: true,
                      readOnlyMode: "static",
                      readOnlyBinding: undefined,
                      readOnlyStoreId: undefined,
                      readOnlyStoreName: undefined,
                      readOnlyInverted: false,
                    });
                  } else {
                    const targetStore = stateStores.find((s) => s.id === val);
                    const firstField = targetStore?.fields?.[0]?.name;
                    onUpdatePropMapping({
                      readOnly: false,
                      readOnlyMode: "state_binding",
                      readOnlyStoreId: val,
                      readOnlyStoreName: targetStore?.name,
                      readOnlyBinding: firstField || "",
                    });
                  }
                }}
              >
                <SelectTrigger className="h-6 flex-1 min-w-[120px] text-[10px] bg-background">
                  <SelectValue placeholder="Always" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__always__" className="text-xs font-medium">
                    <span className="flex items-center gap-1.5">
                      <CheckCircle2 size={11} className="text-primary" />
                      <span>Always (True)</span>
                    </span>
                  </SelectItem>
                  {stateStores.length > 0 && (
                    <div className="px-2 py-1 text-[9px] font-semibold text-muted-foreground uppercase tracking-wider border-t border-border/30 mt-1 pt-1">
                      State Store Nodes
                    </div>
                  )}
                  {stateStores.map((st) => (
                    <SelectItem key={st.id} value={st.id} className="text-xs">
                      <div className="flex items-center gap-1.5">
                        <Database size={11} className="text-sky-500 shrink-0" />
                        <span className="font-semibold text-foreground">{st.name}</span>
                        {st.scope && (
                          <span className="text-[8px] uppercase px-1 py-0.2 rounded bg-muted text-muted-foreground">
                            {st.scope}
                          </span>
                        )}
                      </div>
                    </SelectItem>
                  ))}
                  {stateStores.length === 0 && (
                    <SelectItem value="__no_stores__" disabled className="text-xs text-muted-foreground italic">
                      (No State Stores on canvas)
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>

              {/* When state store node is selected: Show option to select the field! */}
              {propMappings.readOnlyMode === "state_binding" && selectedReadOnlyStore && (
                <>
                  <Select
                    value={propMappings.readOnlyBinding || ""}
                    onValueChange={(fieldName) => {
                      onUpdatePropMapping({
                        readOnlyBinding: fieldName,
                      });
                    }}
                  >
                    <SelectTrigger className="h-6 flex-1 min-w-[110px] text-[10px] bg-background font-mono truncate">
                      <SelectValue placeholder="Select field..." />
                    </SelectTrigger>
                    <SelectContent>
                      {selectedReadOnlyStore.fields.length > 0 ? (
                        selectedReadOnlyStore.fields.map((f) => (
                          <SelectItem key={f.id} value={f.name} className="text-xs font-mono">
                            ⚡ {f.name} <span className="text-[10px] text-muted-foreground font-sans">({f.type || "state"})</span>
                          </SelectItem>
                        ))
                      ) : (
                        <SelectItem value="__no_fields__" disabled className="text-xs text-muted-foreground italic">
                          (No fields in store)
                        </SelectItem>
                      )}
                    </SelectContent>
                  </Select>

                  <Button
                    type="button"
                    variant={propMappings.readOnlyInverted ? "default" : "outline"}
                    size="sm"
                    onClick={() => onUpdatePropMapping({ readOnlyInverted: !propMappings.readOnlyInverted })}
                    title="Invert condition (!NOT)"
                    className="h-6 px-1.5 font-mono text-[9px] cursor-pointer shrink-0"
                  >
                    ! NOT
                  </Button>
                </>
              )}
            </div>
          )}
        </div>

        {/* Disabled Row */}
        <div className="flex flex-col gap-1.5 p-2 rounded-lg bg-muted/20 border border-border/30">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 shrink-0">
              <Ban size={11} className="text-muted-foreground" />
              <span className="text-[10px] font-medium text-foreground">Disabled</span>
              <span className="text-[9px] text-muted-foreground font-mono">(disabled)</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[9px] text-muted-foreground font-mono">
                {isDisabledActive
                  ? propMappings.disabledMode === "state_binding"
                    ? `${selectedDisabledStore?.name || "Store"}.${propMappings.disabledInverted ? "!" : ""}${propMappings.disabledBinding || "field"}`
                    : "Always"
                  : "Off"}
              </span>
              <Switch
                checked={isDisabledActive}
                onCheckedChange={(checked) => {
                  if (!checked) {
                    onUpdatePropMapping({
                      disabled: false,
                      disabledMode: "static",
                      disabledBinding: undefined,
                      disabledStoreId: undefined,
                      disabledStoreName: undefined,
                      disabledInverted: false,
                    });
                  } else {
                    onUpdatePropMapping({
                      disabled: true,
                      disabledMode: "static",
                      disabledBinding: undefined,
                      disabledStoreId: undefined,
                      disabledStoreName: undefined,
                      disabledInverted: false,
                    });
                  }
                }}
                className="scale-75 origin-right"
              />
            </div>
          </div>

          {/* Dynamic Combobox: Always + State Store Nodes List */}
          {isDisabledActive && (
            <div className="flex items-center gap-1.5 pt-1.5 border-t border-border/30 flex-wrap">
              <Select
                value={disabledComboboxValue}
                onValueChange={(val) => {
                  if (val === "__always__") {
                    onUpdatePropMapping({
                      disabled: true,
                      disabledMode: "static",
                      disabledBinding: undefined,
                      disabledStoreId: undefined,
                      disabledStoreName: undefined,
                      disabledInverted: false,
                    });
                  } else {
                    const targetStore = stateStores.find((s) => s.id === val);
                    const firstField = targetStore?.fields?.[0]?.name;
                    onUpdatePropMapping({
                      disabled: false,
                      disabledMode: "state_binding",
                      disabledStoreId: val,
                      disabledStoreName: targetStore?.name,
                      disabledBinding: firstField || "",
                    });
                  }
                }}
              >
                <SelectTrigger className="h-6 flex-1 min-w-[120px] text-[10px] bg-background">
                  <SelectValue placeholder="Always" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__always__" className="text-xs font-medium">
                    <span className="flex items-center gap-1.5">
                      <CheckCircle2 size={11} className="text-primary" />
                      <span>Always (True)</span>
                    </span>
                  </SelectItem>
                  {stateStores.length > 0 && (
                    <div className="px-2 py-1 text-[9px] font-semibold text-muted-foreground uppercase tracking-wider border-t border-border/30 mt-1 pt-1">
                      State Store Nodes
                    </div>
                  )}
                  {stateStores.map((st) => (
                    <SelectItem key={st.id} value={st.id} className="text-xs">
                      <div className="flex items-center gap-1.5">
                        <Database size={11} className="text-sky-500 shrink-0" />
                        <span className="font-semibold text-foreground">{st.name}</span>
                        {st.scope && (
                          <span className="text-[8px] uppercase px-1 py-0.2 rounded bg-muted text-muted-foreground">
                            {st.scope}
                          </span>
                        )}
                      </div>
                    </SelectItem>
                  ))}
                  {stateStores.length === 0 && (
                    <SelectItem value="__no_stores__" disabled className="text-xs text-muted-foreground italic">
                      (No State Stores on canvas)
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>

              {/* When state store node is selected: Show option to select the field! */}
              {propMappings.disabledMode === "state_binding" && selectedDisabledStore && (
                <>
                  <Select
                    value={propMappings.disabledBinding || ""}
                    onValueChange={(fieldName) => {
                      onUpdatePropMapping({
                        disabledBinding: fieldName,
                      });
                    }}
                  >
                    <SelectTrigger className="h-6 flex-1 min-w-[110px] text-[10px] bg-background font-mono truncate">
                      <SelectValue placeholder="Select field..." />
                    </SelectTrigger>
                    <SelectContent>
                      {selectedDisabledStore.fields.length > 0 ? (
                        selectedDisabledStore.fields.map((f) => (
                          <SelectItem key={f.id} value={f.name} className="text-xs font-mono">
                            ⚡ {f.name} <span className="text-[10px] text-muted-foreground font-sans">({f.type || "state"})</span>
                          </SelectItem>
                        ))
                      ) : (
                        <SelectItem value="__no_fields__" disabled className="text-xs text-muted-foreground italic">
                          (No fields in store)
                        </SelectItem>
                      )}
                    </SelectContent>
                  </Select>

                  <Button
                    type="button"
                    variant={propMappings.disabledInverted ? "default" : "outline"}
                    size="sm"
                    onClick={() => onUpdatePropMapping({ disabledInverted: !propMappings.disabledInverted })}
                    title="Invert condition (!NOT)"
                    className="h-6 px-1.5 font-mono text-[9px] cursor-pointer shrink-0"
                  >
                    ! NOT
                  </Button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 7. Allow Clear Input Reset Toggle */}
      <div className="flex items-center justify-between p-2 rounded-lg bg-background/80 border border-border/40">
        <div className="flex flex-col">
          <Label className="text-[11px] font-medium cursor-pointer flex items-center gap-1">
            <XCircle size={10} className="text-muted-foreground" />
            <span>Allow Clear Input</span>
          </Label>
          <span className="text-[9px] text-muted-foreground">Shows quick reset (✕) icon inside text field when text is entered</span>
        </div>
        <Switch
          checked={Boolean(propMappings.clearable)}
          onCheckedChange={(checked) => onUpdatePropMapping({ clearable: checked })}
        />
      </div>
    </div>
  );
});
InputPropsConfig.displayName = "InputPropsConfig";
