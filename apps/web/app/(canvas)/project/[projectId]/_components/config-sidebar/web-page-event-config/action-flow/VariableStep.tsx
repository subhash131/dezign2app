"use client";

import React, { useMemo } from "react";
import { Variable, ArrowRight } from "lucide-react";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import type { BackendNode, Endpoint, UIEventItem } from "@workspace/canvas";
import type { AvailablePath, FrontendActionStepDraft, FrontendFieldSource } from "./types";
import { ActionFlowCombobox, type ComboboxOption } from "./ActionFlowCombobox";
import { FrontendFieldSourceInput } from "./FrontendFieldSourceInput";
import { TypeCombobox } from "../../TypeCombobox";

export interface VariableStepProps {
  draft: FrontendActionStepDraft;
  allSteps?: FrontendActionStepDraft[];
  stepIndex?: number;
  allNodes?: BackendNode[];
  endpoints?: (Endpoint & { nodeId: string })[];
  webPageNodeId?: string;
  actionId?: string;
  actionItem?: UIEventItem;
  incomingPaths?: AvailablePath[];
  isItemScoped?: boolean;
  itemKeyField?: string;
  itemSourceStateName?: string;
  itemPropSuggestions?: ComboboxOption[];
  onChange: (updated: FrontendActionStepDraft) => void;
}

export const VariableStep: React.FC<VariableStepProps> = ({
  draft,
  allSteps = [],
  stepIndex = 0,
  allNodes = [],
  endpoints = [],
  webPageNodeId,
  actionId,
  incomingPaths = [],
  isItemScoped = false,
  itemKeyField,
  itemSourceStateName,
  itemPropSuggestions = [],
  onChange,
}) => {
  const variableOperation = draft.variableOperation || "declare";
  const declarationKind = draft.declarationKind || "const";
  const variableOperator = draft.variableOperator || "=";
  const variableDataType = draft.variableDataType || "";
  const varName = draft.outputVariable || "myVar";
  const variablePropertyPath = draft.variablePropertyPath || "";
  const variableMutationKind =
    draft.variableMutationKind ||
    (variableOperator === "push"
      ? "array_push"
      : variablePropertyPath
        ? "property"
        : "variable");

  const priorVariableOptions = useMemo<ComboboxOption[]>(() => {
    const opts: ComboboxOption[] = [];
    const seen = new Set<string>();
    for (const s of allSteps.slice(0, stepIndex)) {
      if (s.type === "variable" && (s.variableOperation || "declare") === "declare") {
        const name = s.outputVariable?.trim();
        if (name && !seen.has(name)) {
          seen.add(name);
          opts.push({
            value: name,
            label: name,
            type: s.variableDataType || undefined,
            description: s.declarationKind === "let" ? "let" : "const",
          });
        }
      }
    }
    return opts;
  }, [allSteps, stepIndex]);

  const currentSource: FrontendFieldSource = draft.variableSource || {
    kind: "literal",
    value: "",
  };

  const previewSource = useMemo(() => {
    if (currentSource.kind === "literal") {
      return JSON.stringify(currentSource.value ?? "");
    }
    if (currentSource.kind === "state_var") {
      return currentSource.stateKey || currentSource.fieldPath || "state";
    }
    if (currentSource.kind === "prev_response") {
      return currentSource.fieldPath || "prevResult";
    }
    if (currentSource.kind === "user_input") {
      return currentSource.fieldName || "input";
    }
    if (currentSource.kind === "item_prop") {
      return `item.${currentSource.propPath || currentSource.fieldPath || "id"}`;
    }
    if (currentSource.kind === "route_param") {
      return `params.${currentSource.paramName || "id"}`;
    }
    if (currentSource.kind === "query_param") {
      return `searchParams.get("${currentSource.paramName || "q"}")`;
    }
    return "value";
  }, [currentSource]);

  const codePreview = useMemo(() => {
    if (variableOperation === "declare") {
      const typeSuffix = variableDataType ? `: ${variableDataType}` : "";
      return `${declarationKind} ${varName}${typeSuffix} = ${previewSource};`;
    }
    if (variableMutationKind === "array_push") {
      return `${varName}.push(${previewSource});`;
    }
    const target =
      variableMutationKind === "property" && variablePropertyPath
        ? `${varName}.${variablePropertyPath}`
        : varName;
    return `${target} ${variableOperator} ${previewSource};`;
  }, [
    variableOperation,
    declarationKind,
    varName,
    variableDataType,
    variableMutationKind,
    variablePropertyPath,
    variableOperator,
    previewSource,
  ]);

  return (
    <div className="space-y-3 pt-1 text-xs">
      {/* Operation Mode Toggle */}
      <div className="flex items-center justify-between gap-2">
        <Label className="text-[10px] text-muted-foreground flex items-center gap-1">
          <Variable size={11} className="text-blue-400" />
          Operation
        </Label>
        <div className="flex items-center rounded-md border border-border/60 bg-background/60 p-0.5">
          {(["declare", "mutate"] as const).map((op) => (
            <button
              key={op}
              type="button"
              onClick={() =>
                onChange({
                  ...draft,
                  variableOperation: op,
                  declarationKind: op === "mutate" ? "let" : declarationKind,
                })
              }
              className={`px-2 py-0.5 text-[10px] font-medium rounded transition-colors ${
                variableOperation === op
                  ? "bg-blue-500/20 text-blue-500 dark:text-blue-300"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {op === "declare" ? "Declare" : "Mutate"}
            </button>
          ))}
        </div>
      </div>

      {variableOperation === "declare" ? (
        <div className="grid grid-cols-12 gap-2">
          <div className="col-span-3 space-y-1">
            <Label className="text-[10px] text-muted-foreground">Kind</Label>
            <Select
              value={declarationKind}
              onValueChange={(v) =>
                onChange({ ...draft, declarationKind: v as "const" | "let" })
              }
            >
              <SelectTrigger className="h-7 text-xs font-mono bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="const" className="text-xs font-mono">
                  const
                </SelectItem>
                <SelectItem value="let" className="text-xs font-mono">
                  let
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="col-span-5 space-y-1">
            <Label className="text-[10px] text-muted-foreground">Name</Label>
            <Input
              value={varName}
              onChange={(e) => onChange({ ...draft, outputVariable: e.target.value })}
              placeholder="myVar"
              className="h-7 text-xs font-mono bg-background"
            />
          </div>

          <div className="col-span-4 space-y-1">
            <Label className="text-[10px] text-muted-foreground">Type (opt)</Label>
            <TypeCombobox
              value={variableDataType}
              onValueChange={(val) => onChange({ ...draft, variableDataType: val })}
              allNodes={allNodes}
              placeholder="auto"
              className="h-7 text-xs font-mono"
            />
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="grid grid-cols-12 gap-2">
            <div className="col-span-7 space-y-1">
              <Label className="text-[10px] text-muted-foreground">
                Target Variable
              </Label>
              {priorVariableOptions.length > 0 ? (
                <ActionFlowCombobox
                  value={varName}
                  onChange={(val) => onChange({ ...draft, outputVariable: val })}
                  options={priorVariableOptions}
                  placeholder="Select variable..."
                />
              ) : (
                <Input
                  value={varName}
                  onChange={(e) => onChange({ ...draft, outputVariable: e.target.value })}
                  placeholder="myVar"
                  className="h-7 text-xs font-mono bg-background"
                />
              )}
            </div>

            <div className="col-span-5 space-y-1">
              <Label className="text-[10px] text-muted-foreground">Operator</Label>
              <Select
                value={variableMutationKind === "array_push" ? "push" : variableOperator}
                onValueChange={(v) => {
                  if (v === "push") {
                    onChange({
                      ...draft,
                      variableMutationKind: "array_push",
                      variableOperator: "push",
                    });
                  } else {
                    onChange({
                      ...draft,
                      variableMutationKind: variablePropertyPath ? "property" : "variable",
                      variableOperator: v as "=" | "+=" | "-=",
                    });
                  }
                }}
              >
                <SelectTrigger className="h-7 text-xs font-mono bg-background">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="=" className="text-xs font-mono">
                    = (assign)
                  </SelectItem>
                  <SelectItem value="+=" className="text-xs font-mono">
                    += (add/concat)
                  </SelectItem>
                  <SelectItem value="-=" className="text-xs font-mono">
                    -= (subtract)
                  </SelectItem>
                  <SelectItem value="push" className="text-xs font-mono">
                    .push()
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {variableMutationKind !== "array_push" && (
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">
                Property Path (optional)
              </Label>
              <Input
                value={variablePropertyPath}
                onChange={(e) =>
                  onChange({
                    ...draft,
                    variablePropertyPath: e.target.value,
                    variableMutationKind: e.target.value.trim() ? "property" : "variable",
                  })
                }
                placeholder="e.g. user.name (leave blank to mutate variable itself)"
                className="h-7 text-xs font-mono bg-background"
              />
            </div>
          )}
        </div>
      )}

      {/* Value Source */}
      <div className="space-y-1">
        <Label className="text-[10px] text-muted-foreground flex items-center gap-1">
          <ArrowRight size={10} />
          {variableOperation === "declare" ? "Initial Value" : "Value"}
        </Label>
        <FrontendFieldSourceInput
          source={currentSource}
          onChange={(variableSource) => onChange({ ...draft, variableSource })}
          allNodes={allNodes}
          allSteps={allSteps}
          stepIndex={stepIndex}
          endpoints={endpoints}
          webPageNodeId={webPageNodeId}
          actionId={actionId}
          incomingPaths={incomingPaths}
          isItemScoped={isItemScoped}
          itemKeyField={itemKeyField}
          itemSourceStateName={itemSourceStateName}
          itemPropSuggestions={itemPropSuggestions}
        />
      </div>

      {/* Live Preview */}
      <div className="px-2 py-1.5 rounded bg-muted/40 border border-border/50 font-mono text-[10px] text-muted-foreground truncate">
        {codePreview}
      </div>
    </div>
  );
};
