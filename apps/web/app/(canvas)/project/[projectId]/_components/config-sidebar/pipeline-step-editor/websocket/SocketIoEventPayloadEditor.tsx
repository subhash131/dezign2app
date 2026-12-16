"use client";

import React from "react";
import { Plus, Trash2 } from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";
import { Button } from "@workspace/ui/components/button";
import { BufferedInput } from "../BufferedInput";
import { BindingSourceEditor } from "../BindingSourceEditor";
import { AvailableSource, StepBinding, StepSource } from "../types";
import { ProtocolBindingRow } from "../realtime/ProtocolBindingField";

function inferInlineType(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "number") return "number";
  if (typeof value === "boolean") return "boolean";
  if (typeof value !== "string") return "any";

  const trimmed = value.trim();
  if (!trimmed) return "any";
  if (trimmed === "true" || trimmed === "false") return "boolean";
  if (trimmed === "null") return "null";
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return "number";

  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return "object";
      }
    } catch {
      // Not valid JSON object; treat as string/template
    }
  }

  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return "array";
      }
    } catch {
      // Not valid JSON array; treat as string/template
    }
  }

  return "string";
}

/**
 * Infers a concise type label for a single StepSource from availableSources or inline literals.
 */
export function inferBindingSourceType(
  source: StepSource | undefined,
  availableSources: AvailableSource[],
): string {
  if (!source) return "any";

  if (source.kind === "inline") {
    return inferInlineType(source.value);
  }

  if (source.kind === "env") {
    return source.field?.trim() ? "string" : "object";
  }

  if (source.kind === "step_output") {
    const matchedSource = availableSources.find(
      (s) =>
        s.kind === "step_output" &&
        (s.stepId === source.stepId || s.id === `step:${source.stepId}`),
    );
    const field = source.field?.trim();
    if (field) {
      const matchedPath = matchedSource?.paths?.find((p) => p.path === field);
      return matchedPath?.type || "any";
    }
    return matchedSource?.paths && matchedSource.paths.length > 0 ? "object" : "any";
  }

  const matchedSource = availableSources.find((s) => s.kind === source.kind);
  const field = "field" in source ? source.field?.trim() : "";
  if (field) {
    const matchedPath = matchedSource?.paths?.find((p) => p.path === field);
    if (matchedPath?.type) return matchedPath.type;
    if (
      source.kind === "req_params" ||
      source.kind === "req_headers" ||
      source.kind === "event_headers" ||
      source.kind === "ws_event_meta"
    ) {
      return "string";
    }
    return "any";
  }

  if (matchedSource?.paths && matchedSource.paths.length > 0) {
    return "object";
  }
  if (
    source.kind === "req_params" ||
    source.kind === "req_headers" ||
    source.kind === "event_headers" ||
    source.kind === "ws_event_meta"
  ) {
    return "object";
  }
  return "any";
}

export function inferPayloadTypeLabel(
  bindings: StepBinding[],
  availableSources: AvailableSource[],
): string {
  if (bindings.length === 0) return "any";
  if (
    bindings.length === 1 &&
    (bindings[0]?.argName === "payload" || bindings[0]?.argName === "_spread")
  ) {
    return inferBindingSourceType(bindings[0]?.source, availableSources);
  }
  return "object";
}

function defaultNewFieldSource(availableSources: AvailableSource[]): StepSource {
  const firstNonInline = availableSources.find((s) => s.kind !== "inline");
  if (firstNonInline) {
    if (firstNonInline.kind === "step_output") {
      return {
        kind: "step_output",
        stepId: firstNonInline.stepId || firstNonInline.id.replace(/^step:/, ""),
        field: "",
      };
    }
    return { kind: firstNonInline.kind, field: "" } as StepSource;
  }
  return { kind: "inline", value: "" };
}

export interface SocketIoEventPayloadEditorProps {
  bindings: StepBinding[];
  availableSources: AvailableSource[];
  serviceNodeId?: string;
  variant?: "primary" | "sky";
  placeholder?: string;
  onChange: (nextBindings: StepBinding[]) => void;
}

/**
 * Per-event / per-room payload mapper supporting either a single whole-payload source
 * (`payload` / `_spread`) or multi-field object construction (`{ key: source }`).
 */
export const SocketIoEventPayloadEditor: React.FC<SocketIoEventPayloadEditorProps> = ({
  bindings,
  availableSources,
  serviceNodeId,
  variant = "primary",
  placeholder = "Step default payload (or pick source / JSON)",
  onChange,
}) => {
  const isSingleWholeMode =
    bindings.length === 0 ||
    (bindings.length === 1 &&
      (bindings[0]?.argName === "payload" || bindings[0]?.argName === "_spread"));

  const inferredTypeLabel = inferPayloadTypeLabel(bindings, availableSources);

  const handleAddField = () => {
    const newField: StepBinding = {
      argName: "",
      source: defaultNewFieldSource(availableSources),
    };
    if (bindings.length === 0) {
      onChange([newField]);
      return;
    }
    if (
      isSingleWholeMode &&
      bindings.length === 1 &&
      bindings[0]?.source.kind === "inline" &&
      String(bindings[0].source.value ?? "").trim() === ""
    ) {
      onChange([newField]);
      return;
    }
    onChange([...bindings, newField]);
  };

  return (
    <div
      className={cn(
        "flex flex-col gap-1.5 pl-2 border-l-2",
        variant === "sky" ? "border-sky-500/25" : "border-primary/25",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[9.5px] font-semibold text-muted-foreground uppercase tracking-wider">
          Payload
          {!isSingleWholeMode &&
            ` (${bindings.length} ${bindings.length === 1 ? "field" : "fields"})`}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleAddField}
          className={cn(
            "h-5 px-1.5 text-[9.5px] gap-0.5",
            variant === "sky"
              ? "text-sky-400/80 hover:text-sky-400"
              : "text-primary/80 hover:text-primary",
          )}
          title="Map an individual field into this payload object"
        >
          <Plus className="w-2.5 h-2.5" />
          Field
        </Button>
      </div>

      {isSingleWholeMode ? (
        <ProtocolBindingRow
          tag="payload"
          valueTypeLabel={inferredTypeLabel}
          binding={
            bindings[0] ?? {
              argName: "payload",
              source: { kind: "inline", value: "" },
            }
          }
          availableSources={availableSources}
          serviceNodeId={serviceNodeId}
          placeholder={placeholder}
          hasValue={bindings.length > 0}
          resetTitle="Reset to default payload"
          variant={variant}
          onChange={(updated) => onChange([{ argName: "payload", source: updated.source }])}
          onReset={() => onChange([])}
        />
      ) : (
        <div className="flex flex-col gap-1.5">
          {bindings.map((binding, bi) => (
            <div
              key={`ev-payload-field-${bi}`}
              className="grid grid-cols-[120px_auto_1fr_auto] gap-1.5 items-center text-xs bg-background/60 p-1.5 rounded-lg border border-border/40"
            >
              <BufferedInput
                className="h-7 text-xs font-mono bg-background/70 border-border/60 min-w-0"
                value={binding.argName}
                placeholder="fieldName"
                onCommit={(val) => {
                  const next = bindings.map((b, i) => (i === bi ? { ...b, argName: val } : b));
                  onChange(next);
                }}
              />
              <span className="text-[10px] text-muted-foreground/50 px-0.5 select-none">←</span>
              <div className="min-w-0">
                <BindingSourceEditor
                  binding={binding}
                  availableSources={availableSources}
                  serviceNodeId={serviceNodeId}
                  placeholder="Pick source or JSON value"
                  onChange={(updated) => {
                    const next = bindings.map((b, i) => (i === bi ? updated : b));
                    onChange(next);
                  }}
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => onChange(bindings.filter((_, i) => i !== bi))}
                className="h-6 w-6 text-muted-foreground hover:text-destructive"
                title="Remove payload field"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
