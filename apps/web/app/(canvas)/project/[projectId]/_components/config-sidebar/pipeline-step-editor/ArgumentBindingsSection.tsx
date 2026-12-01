"use client";

import React, { useState } from "react";
import { Plus, Trash, Edit2, List, AlertTriangle, Sparkles } from "lucide-react";
import { BufferedInput } from "./BufferedInput";
import { Label } from "@workspace/ui/components/label";
import { cn } from "@workspace/ui/lib/utils";
import { StepCombobox, StepComboboxOption } from "./StepCombobox";
import { BindingSourceEditor } from "./BindingSourceEditor";
import { StepBinding, ExpectedArg, AvailableSource } from "./types";
import { isPathMatch } from "./utils";
import { isBindingSourceConfigured } from "@/lib/utils/pipelineValidation";

export type ExpectedArgInput = {
  name?: string | null;
  type?: string | null;
  required?: boolean | null;
  description?: string | null;
  enumValues?: readonly string[] | null;
  placeholder?: string | null;
};

export interface ArgumentBindingsSectionProps {
  bindings: StepBinding[];
  expectedArgs?: Array<ExpectedArgInput | null | undefined>;
  availableSources: AvailableSource[];
  serviceNodeId?: string;
  strictExpectedArgs?: boolean;
  onAddBinding: () => void;
  onUpdateBinding: (index: number, updated: StepBinding) => void;
  onRemoveBinding: (index: number) => void;
  onAutoMapArguments: () => void;
}

function getBindingSourceValidationError(
  binding: StepBinding,
  availableSources: AvailableSource[],
): string | null {
  const src = binding.source;
  if (!src || src.kind === "inline") return null;

  if (src.kind === "step_output") {
    if (!src.stepId?.trim()) return null;
    const stepSource = availableSources.find(
      (s) => s.kind === "step_output" && s.stepId === src.stepId,
    );
    if (!stepSource) {
      return "Referenced prior step no longer exists";
    }
    const field = (src.field || "").trim();
    if (field && stepSource.paths.length > 0) {
      const target = field.toLowerCase();
      const matched = stepSource.paths.some((p) => {
        const pLower = p.path.toLowerCase();
        const typeLower = (p.type || "").toLowerCase();
        const isContainer =
          typeLower === "object" ||
          typeLower === "json" ||
          typeLower === "jsonb" ||
          typeLower === "record" ||
          typeLower === "any";
        return pLower === target || (isContainer && target.startsWith(`${pLower}.`));
      });
      if (!matched) {
        return `Field "${field}" not found in ${stepSource.label}`;
      }
    }
    return null;
  }

  const field = "field" in src ? (src.field || "").trim() : "";
  if (!field) return null;

  if (
    src.kind === "req_params" ||
    src.kind === "req_query" ||
    src.kind === "req_headers" ||
    src.kind === "req_body"
  ) {
    const activeSource = availableSources.find(
      (s) => s.id === src.kind || s.kind === src.kind,
    );
    if (!activeSource) return null;
    if (activeSource.paths.length === 0) {
      return `"${field}" does not exist (${activeSource.label} has no fields)`;
    }
    const target = field.toLowerCase();
    const matched = activeSource.paths.some((p) => {
      const pLower = p.path.toLowerCase();
      const typeLower = (p.type || "").toLowerCase();
      const isContainer =
        typeLower === "object" ||
        typeLower === "json" ||
        typeLower === "jsonb" ||
        typeLower === "record" ||
        typeLower === "any";
      return pLower === target || (isContainer && target.startsWith(`${pLower}.`));
    });
    if (!matched) {
      return `"${field}" not found in ${activeSource.label}`;
    }
  }

  return null;
}

export const ArgumentBindingsSection = ({
  bindings,
  expectedArgs = [],
  availableSources,
  serviceNodeId,
  strictExpectedArgs = false,
  onAddBinding,
  onUpdateBinding,
  onRemoveBinding,
  onAutoMapArguments,
}: ArgumentBindingsSectionProps) => {
  const [customModeRows, setCustomModeRows] = useState<Record<number, boolean>>({});

  const handleArgSelect = (bi: number, binding: StepBinding, val: string) => {
    if (val === "__custom__") {
      setCustomModeRows((prev) => ({ ...prev, [bi]: true }));
      return;
    }

    let updated: StepBinding = { ...binding, argName: val };

    // Smart auto-fill: if source field is currently empty, try to find a matching path in available sources
    if (binding.source.kind !== "inline" && !binding.source.field) {
      const activeSource = availableSources.find((s) => {
        if (binding.source.kind === "step_output") {
          return s.kind === "step_output" && s.stepId === binding.source.stepId;
        }
        return s.kind === binding.source.kind;
      });

      const matchInActive = activeSource?.paths.find((p) => isPathMatch(p.path, val));
      if (matchInActive) {
        updated = {
          ...updated,
          source: { ...binding.source, field: matchInActive.path },
        };
      } else {
        for (const src of availableSources) {
          const match = src.paths.find((p) => isPathMatch(p.path, val));
          if (match) {
            if (src.kind === "step_output" && src.stepId) {
              updated = {
                ...updated,
                source: { kind: "step_output", stepId: src.stepId, field: match.path },
              };
            } else if (
              src.kind === "req_body" ||
              src.kind === "req_params" ||
              src.kind === "req_query" ||
              src.kind === "req_headers" ||
              src.kind === "auth" ||
              src.kind === "env"
            ) {
              updated = {
                ...updated,
                source: { kind: src.kind, field: match.path },
              };
            }
            break;
          }
        }
      }
    }

    onUpdateBinding(bi, updated);
  };

  const duplicateArgCounts = React.useMemo(() => {
    const counts = new Map<string, number>();
    bindings.forEach((b) => {
      const key = (b.argName || "").trim().toLowerCase();
      if (key) {
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    });
    return counts;
  }, [bindings]);

  const validExpectedArgs: ExpectedArg[] = React.useMemo(() => {
    const seen = new Set<string>();
    const result: ExpectedArg[] = [];
    for (const a of expectedArgs || []) {
      if (
        typeof a === "object" &&
        a !== null &&
        typeof a.name === "string" &&
        a.name.trim().length > 0
      ) {
        const norm = a.name.trim().toLowerCase();
        if (!seen.has(norm)) {
          seen.add(norm);
          result.push({
            name: a.name.trim(),
            type: typeof a.type === "string" && a.type ? a.type : "TEXT",
            required: Boolean(a.required),
            description: a.description || undefined,
            enumValues: Array.isArray(a.enumValues) && a.enumValues.length > 0 ? a.enumValues : undefined,
            placeholder: a.placeholder || undefined,
          });
        }
      }
    }
    return result;
  }, [expectedArgs]);

  return (
    <div className="flex flex-col gap-2 pt-2 border-t border-border/30">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <Label className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider">
            Argument Bindings
          </Label>
          {bindings.length > 0 && (
            <span className="text-[9px] font-mono px-1.5 py-0.2 rounded-full bg-muted/60 text-muted-foreground">
              {bindings.length}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {expectedArgs.length > 0 && (
            <button
              type="button"
              className="flex items-center gap-1 text-[10px] text-primary/80 hover:text-primary transition-colors"
              onClick={onAutoMapArguments}
            >
              <Sparkles size={10} />
              Auto-Map
            </button>
          )}
          <button
            type="button"
            className="flex items-center gap-1 text-[10px] text-primary/80 hover:text-primary transition-colors"
            onClick={onAddBinding}
          >
            <Plus size={10} />
            Add arg
          </button>
        </div>
      </div>

      {bindings.length === 0 && (
        <div className="rounded border border-dashed border-border/40 p-2.5 text-center bg-muted/10">
          <p className="text-[10px] text-muted-foreground/60">
            No arguments bound yet.
          </p>
          {expectedArgs.length > 0 ? (
            <p
              className="text-[9px] text-primary/70 mt-0.5 cursor-pointer hover:underline"
              onClick={onAutoMapArguments}
            >
              Click here to auto-map matching fields from available sources.
            </p>
          ) : (
            <p className="text-[9px] text-muted-foreground/40 mt-0.5">
              Click &quot;+ Add arg&quot; to bind function parameters.
            </p>
          )}
        </div>
      )}

      {bindings.map((binding, bi) => {
        const hasExpectedArgs = validExpectedArgs.length > 0;
        const isCustomMode = Boolean(customModeRows[bi]);
        const matchingExpectedArg = validExpectedArgs.find(
          (a) =>
            a.name.toLowerCase() === (binding.argName || "").trim().toLowerCase() ||
            (a.name.toLowerCase() === "payload" && (binding.argName || "").trim().toLowerCase() === "message") ||
            (a.name.toLowerCase() === "message" && (binding.argName || "").trim().toLowerCase() === "payload"),
        );
        const isCustomValue = Boolean(binding.argName?.trim()) && !matchingExpectedArg;

        const isInlineSource = binding.source.kind === "inline";

        const cleanArgName = (binding.argName || "").trim().toLowerCase();
        const isDuplicateArg = cleanArgName.length > 0 && (duplicateArgCounts.get(cleanArgName) || 0) > 1;

        // Highlight row red when it maps a required arg that has no configured source,
        // references a missing/undeclared source field, or uses an invalid template arg name
        const isRequiredAndUnmapped =
          matchingExpectedArg?.required !== false &&
          !isBindingSourceConfigured(binding);
        const sourceFieldError = getBindingSourceValidationError(
          binding,
          availableSources,
        );
        const isUnexpectedStrictArg =
          strictExpectedArgs &&
          hasExpectedArgs &&
          isCustomValue &&
          !["to", "cc", "bcc", "replyto", "from"].includes(cleanArgName);
        const hasRowError =
          isDuplicateArg ||
          isRequiredAndUnmapped ||
          Boolean(sourceFieldError) ||
          isUnexpectedStrictArg;

        const getArgDisplayLabel = (name?: string) => {
          if (!name) return "";
          const lower = name.trim().toLowerCase();
          if (lower === "filename") return `${name} (file name)`;
          if (lower === "key" || lower === "objectkey") return `${name} (folder / key)`;
          if (lower === "sourcekey") return `${name} (source path)`;
          if (lower === "destkey") return `${name} (dest path)`;
          if (lower === "expiresinseconds") return `${name} (TTL seconds)`;
          if (lower === "contenttype") return `${name} (MIME type)`;
          if (lower === "acl") return `${name} (Access Control)`;
          if (lower === "metadata") return `${name} (custom headers)`;
          if (lower === "options") return `${name} (options object)`;
          return name;
        };

        const isCredentialLeak =
          binding.source.kind === "env" &&
          (binding.argName?.toLowerCase() === "key" ||
            binding.argName?.toLowerCase() === "filename" ||
            binding.argName?.toLowerCase() === "filepath" ||
            binding.argName?.toLowerCase() === "filekey" ||
            binding.argName?.toLowerCase() === "objectkey") &&
          /secret|access_key|token|credential/i.test(binding.source.field || "");

        return (
          <div
            key={bi}
            className={cn(
              "grid grid-cols-[1fr_auto_2.4fr_auto] gap-1.5 bg-background/60 p-1.5 rounded border transition-colors",
              isInlineSource ? "items-start pt-2" : "items-center",
              isDuplicateArg || hasRowError
                ? "border-destructive/60 bg-destructive/5"
                : isCredentialLeak
                ? "border-amber-500/60 bg-amber-500/5"
                : "border-border/40",
            )}
          >
            {/* Arg name (Dropdown of function input variables or custom text input) */}
            <div className="min-w-0">
              {hasExpectedArgs && !isCustomMode ? (
                (() => {
                  const argOptions: StepComboboxOption[] = validExpectedArgs.map((arg) => {
                    const isAlreadyBound = bindings.some(
                      (b, idx) =>
                        idx !== bi &&
                        b.argName.trim().toLowerCase() === arg.name.trim().toLowerCase(),
                    );
                    const displayLabel = getArgDisplayLabel(arg.name);
                    return {
                      value: arg.name,
                      label: displayLabel,
                      badge: (
                        <div className="flex items-center gap-1">
                          {isAlreadyBound && (
                            <span className="text-[8px] font-sans text-muted-foreground/60">
                              (bound)
                            </span>
                          )}
                          <span className="text-[9px] text-muted-foreground font-sans uppercase shrink-0">
                            :{arg.type}
                            {arg.required && (
                              <span className="text-amber-500 font-bold ml-0.5" title="Required">
                                *
                              </span>
                            )}
                          </span>
                        </div>
                      ),
                    };
                  });

                  if (isCustomValue && Boolean(binding.argName?.trim())) {
                    argOptions.push({
                      value: binding.argName.trim(),
                      label: getArgDisplayLabel(binding.argName),
                      badge: (
                        <span className="text-[9px] text-muted-foreground font-sans italic shrink-0">
                          (custom)
                        </span>
                      ),
                    });
                  }

                  return (
                    <div className="flex flex-col">
                      <StepCombobox
                        value={matchingExpectedArg ? matchingExpectedArg.name : (binding.argName?.trim() || "")}
                        onValueChange={(val) => handleArgSelect(bi, binding, val)}
                        options={argOptions}
                        placeholder="Select arg..."
                        className={cn(
                          "h-7 text-xs font-mono bg-background/70 border-border/60 w-full min-w-0",
                          isDuplicateArg && "border-destructive text-destructive ring-1 ring-destructive/40",
                        )}
                        footerAction={{
                          label: "Custom variable name...",
                          icon: <Edit2 size={10} />,
                          onSelect: () => handleArgSelect(bi, binding, "__custom__"),
                        }}
                      />
                      {(isDuplicateArg || isUnexpectedStrictArg) && (
                        <span className="flex items-center gap-0.5 mt-0.5 text-[9px] text-destructive font-medium">
                          <AlertTriangle size={9} />
                          {isDuplicateArg
                            ? "Duplicate argument"
                            : "Not in template inputs"}
                        </span>
                      )}
                    </div>
                  );
                })()
              ) : (
                <div className="flex flex-col">
                  <div className="flex items-center gap-1 min-w-0">
                    <BufferedInput
                      className={cn(
                        "h-7 text-xs font-mono bg-background/70 border-border/60 flex-1 min-w-0",
                        isDuplicateArg && "border-destructive text-destructive ring-1 ring-destructive/40",
                      )}
                      value={binding.argName}
                      onCommit={(val) =>
                        onUpdateBinding(bi, { ...binding, argName: val })
                      }
                      placeholder="argName"
                      autoFocus={isCustomMode}
                    />
                    {hasExpectedArgs && (
                      <button
                        type="button"
                        className="h-7 w-7 p-0 flex items-center justify-center rounded border border-border/50 bg-muted/40 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors shrink-0 cursor-pointer"
                        onClick={() =>
                          setCustomModeRows((prev) => ({ ...prev, [bi]: false }))
                        }
                        title="Switch to function variables dropdown"
                      >
                        <List size={12} />
                      </button>
                    )}
                  </div>
                  {(isDuplicateArg || isUnexpectedStrictArg) && (
                    <span className="flex items-center gap-0.5 mt-0.5 text-[9px] text-destructive font-medium">
                      <AlertTriangle size={9} />
                      {isDuplicateArg
                        ? "Duplicate argument"
                        : "Not in template inputs"}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Arrow */}
            <span className="text-[10px] text-muted-foreground/50 px-0.5 select-none">←</span>

            {/* Source & Smart Path Editor */}
            <div className="min-w-0">
              <BindingSourceEditor
                binding={binding}
                availableSources={availableSources}
                serviceNodeId={serviceNodeId}
                enumValues={matchingExpectedArg?.enumValues}
                placeholder={
                  matchingExpectedArg?.placeholder ||
                  (matchingExpectedArg?.type === "object"
                    ? 'e.g. {"userId": "${auth.userId}"}'
                    : matchingExpectedArg?.type === "string[]"
                    ? 'e.g. ["prod_123"]'
                    : undefined)
                }
                onChange={(updated) => onUpdateBinding(bi, updated)}
              />
              {(isRequiredAndUnmapped || sourceFieldError) && (
                <span className="flex items-center gap-0.5 mt-0.5 text-[9px] text-destructive font-medium">
                  <AlertTriangle size={9} />
                  {isRequiredAndUnmapped ? "Not mapped" : sourceFieldError}
                </span>
              )}
            </div>

            {/* Delete */}
            <button
              type="button"
              className="text-muted-foreground/40 hover:text-destructive transition-colors p-1 rounded hover:bg-destructive/10"
              onClick={() => {
                setCustomModeRows((prev) => {
                  const copy = { ...prev };
                  delete copy[bi];
                  return copy;
                });
                onRemoveBinding(bi);
              }}
              title="Remove argument"
            >
              <Trash size={11} />
            </button>
          </div>
        );
      })}
    </div>
  );
};
