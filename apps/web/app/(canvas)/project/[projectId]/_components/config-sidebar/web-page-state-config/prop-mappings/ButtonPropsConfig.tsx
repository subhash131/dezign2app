"use client";

import React from "react";
import { MousePointerClick, X } from "lucide-react";
import { Badge } from "@workspace/ui/components/badge";
import { Label } from "@workspace/ui/components/label";
import { Switch } from "@workspace/ui/components/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { isButtonSize } from "../constants";
import { StateStoreVariablePicker } from "../StateStoreVariablePicker";
import { BasePropsConfigProps } from "./types";

export type ButtonPropsConfigProps = BasePropsConfigProps;

export const ButtonPropsConfig: React.FC<ButtonPropsConfigProps> = React.memo(({
  propMappings,
  onUpdatePropMapping,
  stateStores = [],
  displayLabel,
  effectiveStoreName,
  effectiveStoreId,
  boundValueStateName,
}) => {
  const currentValueBinding = propMappings.valueBinding ?? boundValueStateName ?? "";
  const isValueBound = Boolean(currentValueBinding.trim());
  const valueStoreName = isValueBound ? (propMappings.valueStoreName ?? effectiveStoreName) : undefined;
  const valueStoreId = isValueBound ? (propMappings.valueStoreId ?? effectiveStoreId) : undefined;

  return (
    <div className="flex flex-col gap-3.5 p-3.5 rounded-xl bg-muted/20 border border-border/50">
      {/* Header pill / store indicator */}
      <div className="flex items-center justify-between pb-2 border-b border-border/40 text-[11px]">
        <div className="flex items-center gap-1.5 font-medium text-foreground">
          <MousePointerClick size={13} className="text-primary" />
          <span>Button Configuration</span>
        </div>
        {isValueBound && valueStoreName ? (
          <Badge variant="secondary" className="text-[9px] font-mono px-1.5 py-0 bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
            Bound to {valueStoreName.endsWith("Store") ? valueStoreName : `${valueStoreName}Store`}
          </Badge>
        ) : isValueBound ? (
          <Badge variant="secondary" className="text-[9px] font-mono px-1.5 py-0 bg-cyan-500/10 text-cyan-500 border border-cyan-500/20">
            val: {currentValueBinding}
          </Badge>
        ) : (
          <Badge variant="outline" className="text-[9px] font-mono px-1.5 py-0 text-muted-foreground">
            Action Trigger
          </Badge>
        )}
      </div>

      {/* 1. Button Label / Text Mapping */}
      <StateStoreVariablePicker
        label="Button Label / Name"
        propName="label"
        valueBinding={propMappings.labelBinding ?? displayLabel}
        storeName={propMappings.labelStoreName}
        storeId={propMappings.labelStoreId}
        mode={propMappings.labelMode}
        stateStores={stateStores}
        placeholder={displayLabel || "Button"}
        description="Static label text, dynamic StateStore/Hook variable, or expression shown inside the button."
        onChange={(res) => {
          onUpdatePropMapping({
            labelBinding: res.valueBinding,
            labelStoreName: res.storeName,
            labelStoreId: res.storeId,
            labelMode: res.mode,
          });
        }}
      />

      {/* 2. Optional State Value Binding (val:) */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <Label className="text-[11px] font-medium text-foreground flex items-center gap-1">
            <span>State Value Binding</span>
            <code className="font-mono text-[10px] text-cyan-500 font-medium">val</code>
          </Label>
          {isValueBound && (
            <button
              type="button"
              onClick={() => {
                onUpdatePropMapping({
                  valueBinding: "",
                  valueStoreName: undefined,
                  valueStoreId: undefined,
                  valueMode: undefined,
                });
              }}
              className="inline-flex items-center gap-1 text-[10px] text-muted-foreground hover:text-destructive px-1.5 py-0.5 rounded hover:bg-destructive/10 transition-colors cursor-pointer"
              title="Clear bound state variable"
            >
              <X size={10} />
              <span>Unbind</span>
            </button>
          )}
        </div>
        <StateStoreVariablePicker
          valueBinding={currentValueBinding}
          storeName={valueStoreName}
          storeId={valueStoreId}
          mode={isValueBound ? propMappings.valueMode : "inline"}
          stateStores={stateStores}
          placeholder="None (optional state value)"
          description="Optional StateStore or Hook variable linked to this button (leave empty for action-only buttons)."
          onChange={(res) => {
            onUpdatePropMapping({
              valueBinding: res.valueBinding,
              valueStoreName: res.storeName,
              valueStoreId: res.storeId,
              valueMode: res.mode,
            });
          }}
        />
      </div>

      {/* 3. Button Size & Disabled */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-border/30">
        <div className="flex flex-col gap-1.5">
          <Label className="text-[11px] font-medium text-foreground">
            Button Size (<code className="font-mono text-[10px] text-cyan-500">size</code>)
          </Label>
          <Select
            value={propMappings.buttonSize || "sm"}
            onValueChange={(val) => {
              if (isButtonSize(val)) {
                onUpdatePropMapping({ buttonSize: val });
              }
            }}
          >
            <SelectTrigger className="h-8 text-xs bg-background">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="sm">Small (sm)</SelectItem>
              <SelectItem value="default">Default</SelectItem>
              <SelectItem value="lg">Large (lg)</SelectItem>
              <SelectItem value="icon">Icon only</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center justify-between p-2 rounded-lg bg-background/80 border border-border/40 mt-auto">
          <div className="flex flex-col">
            <Label className="text-[11px] font-medium cursor-pointer">
              Disabled (<code className="font-mono text-[9px]">disabled</code>)
            </Label>
            <span className="text-[9px] text-muted-foreground">Prevent clicks</span>
          </div>
          <Switch
            checked={Boolean(propMappings.disabled)}
            onCheckedChange={(checked) => onUpdatePropMapping({ disabled: checked })}
          />
        </div>
      </div>
    </div>
  );
});
ButtonPropsConfig.displayName = "ButtonPropsConfig";
