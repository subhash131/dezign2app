"use client";

import React, { useMemo, useCallback } from "react";
import { Trash2 } from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";
import { Button } from "@workspace/ui/components/button";
import { AvailableSource, StepBinding, StepSource } from "../types";
import { BindingSourceEditor } from "../BindingSourceEditor";
import { stepSourceToAccessor, accessorToStepSource } from "../langgraph-invoke/utils";
import { sanitizeEventName } from "../pushToClientUtils";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function accessorOrInlineToStepSource(
  value: string | undefined,
  availableSources: AvailableSource[],
): StepSource {
  const trimmed = (value || "").trim();
  if (!trimmed) {
    return { kind: "inline", value: "" };
  }
  if (trimmed.startsWith("inline:")) {
    return { kind: "inline", value: trimmed.slice(7).trim() };
  }
  const hasEventSource = availableSources.some(
    (s) => s.rootVariableName === "event" || s.id === "event",
  );
  if (
    trimmed === "body" ||
    trimmed.startsWith("body.") ||
    (hasEventSource && (trimmed === "event" || trimmed.startsWith("event."))) ||
    trimmed === "params" ||
    trimmed.startsWith("params.") ||
    trimmed === "query" ||
    trimmed.startsWith("query.") ||
    trimmed === "headers" ||
    trimmed.startsWith("headers.") ||
    trimmed === "auth" ||
    trimmed.startsWith("auth.") ||
    trimmed === "env" ||
    trimmed === "process.env" ||
    trimmed.startsWith("env.") ||
    trimmed.startsWith("process.env.")
  ) {
    return accessorToStepSource(trimmed, availableSources);
  }
  const matchesStepOutput = availableSources.some(
    (src) =>
      src.kind === "step_output" &&
      src.stepId &&
      ((src.variableName &&
        (trimmed === src.variableName || trimmed.startsWith(`${src.variableName}.`))) ||
        trimmed === src.stepId ||
        trimmed.startsWith(`${src.stepId}.`)),
  );
  if (matchesStepOutput) {
    return accessorToStepSource(trimmed, availableSources);
  }
  return { kind: "inline", value: trimmed };
}

// ---------------------------------------------------------------------------
// Generic Protocol Binding Field
// ---------------------------------------------------------------------------

export interface ProtocolBindingRowProps {
  tag: string;
  valueTypeLabel?: string;
  binding: StepBinding;
  availableSources: AvailableSource[];
  serviceNodeId?: string;
  placeholder: string;
  hasValue: boolean;
  resetTitle: string;
  variant?: "primary" | "sky";
  onChange: (updated: StepBinding) => void;
  onReset: () => void;
}

export const ProtocolBindingRow: React.FC<ProtocolBindingRowProps> = ({
  tag,
  valueTypeLabel = "string",
  binding,
  availableSources,
  serviceNodeId,
  placeholder,
  hasValue,
  resetTitle,
  variant = "primary",
  onChange,
  onReset,
}) => {
  const isSky = variant === "sky";

  return (
    <div
      className={cn(
        "grid grid-cols-[140px_auto_1fr_auto] gap-2 items-center text-xs bg-background/60 p-1.5 rounded-lg border",
        isSky ? "border-sky-500/20" : "border-border/40",
      )}
    >
      <div className="flex items-center gap-1.5 min-w-0">
        <span
          className={cn(
            "font-mono font-bold text-[11px] truncate px-1.5 py-0.5 rounded border",
            isSky
              ? "text-sky-400 bg-sky-500/10 border-sky-500/20"
              : "text-primary bg-primary/10 border-primary/20",
          )}
        >
          {tag}
        </span>
        <span className="text-[9px] text-muted-foreground font-mono shrink-0">{valueTypeLabel}</span>
      </div>
      <span className="text-[10px] text-muted-foreground/50 px-0.5 select-none">←</span>
      <div className="min-w-0">
        <BindingSourceEditor
          binding={binding}
          availableSources={availableSources}
          serviceNodeId={serviceNodeId}
          placeholder={placeholder}
          onChange={onChange}
        />
      </div>
      <div className="flex justify-end">
        {hasValue ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onReset}
            className="h-6 w-6 text-muted-foreground hover:text-destructive"
            title={resetTitle}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </Button>
        ) : (
          <div className="w-6" />
        )}
      </div>
    </div>
  );
};

export interface ProtocolBindingFieldProps {
  title: string;
  optionalLabel?: string;
  tag: string;
  binding: StepBinding;
  availableSources: AvailableSource[];
  serviceNodeId?: string;
  placeholder: string;
  hint?: string;
  hasValue: boolean;
  resetTitle: string;
  variant?: "primary" | "sky";
  onChange: (updated: StepBinding) => void;
  onReset: () => void;
}

export const ProtocolBindingField: React.FC<ProtocolBindingFieldProps> = ({
  title,
  optionalLabel = "Optional",
  tag,
  binding,
  availableSources,
  serviceNodeId,
  placeholder,
  hint,
  hasValue,
  resetTitle,
  variant = "primary",
  onChange,
  onReset,
}) => {
  return (
    <div className="flex flex-col gap-2 p-2.5 rounded-lg bg-background/50 border border-border/40">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
          {title}
        </span>
        <span className="text-[9px] text-muted-foreground/60">{optionalLabel}</span>
      </div>
      <ProtocolBindingRow
        tag={tag}
        binding={binding}
        availableSources={availableSources}
        serviceNodeId={serviceNodeId}
        placeholder={placeholder}
        hasValue={hasValue}
        resetTitle={resetTitle}
        variant={variant}
        onChange={onChange}
        onReset={onReset}
      />
      {hint && <span className="text-[9px] text-muted-foreground/70">{hint}</span>}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Specialized Event Name & Room Binding Fields
// ---------------------------------------------------------------------------

export interface EventNameBindingFieldProps {
  value: string | undefined;
  availableSources: AvailableSource[];
  serviceNodeId?: string;
  title?: string;
  tag?: string;
  placeholder: string;
  hint: string;
  onChange: (nextValue: string | undefined) => void;
}

export const EventNameBindingField: React.FC<EventNameBindingFieldProps> = ({
  value,
  availableSources,
  serviceNodeId,
  title = "Event / Message Name",
  tag = "event",
  placeholder,
  hint,
  onChange,
}) => {
  const binding: StepBinding = useMemo(
    () => ({
      argName: "event",
      source: accessorOrInlineToStepSource(value, availableSources),
    }),
    [value, availableSources],
  );

  const handleChange = useCallback(
    (updated: StepBinding) => {
      if (updated.source.kind === "inline") {
        const raw = String(updated.source.value ?? "");
        const nextVal = !raw
          ? undefined
          : raw.includes("${")
            ? raw
            : sanitizeEventName(raw);
        onChange(nextVal || undefined);
      } else {
        const accessor = stepSourceToAccessor(updated.source, availableSources);
        onChange(accessor || undefined);
      }
    },
    [availableSources, onChange],
  );

  const handleReset = useCallback(() => {
    onChange(undefined);
  }, [onChange]);

  return (
    <ProtocolBindingField
      title={title}
      optionalLabel='Optional (defaults to "message")'
      tag={tag}
      binding={binding}
      availableSources={availableSources}
      serviceNodeId={serviceNodeId}
      placeholder={placeholder}
      hint={hint}
      hasValue={Boolean(value)}
      resetTitle="Reset event name to default"
      variant="primary"
      onChange={handleChange}
      onReset={handleReset}
    />
  );
};

export interface RoomBindingFieldProps {
  value: string | undefined;
  availableSources: AvailableSource[];
  serviceNodeId?: string;
  title: string;
  placeholder: string;
  onChange: (nextValue: string | undefined) => void;
}

export const RoomBindingField: React.FC<RoomBindingFieldProps> = ({
  value,
  availableSources,
  serviceNodeId,
  title,
  placeholder,
  onChange,
}) => {
  const binding: StepBinding = useMemo(
    () => ({
      argName: "room",
      source: accessorOrInlineToStepSource(value, availableSources),
    }),
    [value, availableSources],
  );

  const handleChange = useCallback(
    (updated: StepBinding) => {
      if (updated.source.kind === "inline") {
        const raw = String(updated.source.value ?? "");
        onChange(raw || undefined);
      } else {
        const accessor = stepSourceToAccessor(updated.source, availableSources);
        onChange(accessor || undefined);
      }
    },
    [availableSources, onChange],
  );

  const handleReset = useCallback(() => {
    onChange(undefined);
  }, [onChange]);

  return (
    <ProtocolBindingField
      title={title}
      optionalLabel="Optional"
      tag="room"
      binding={binding}
      availableSources={availableSources}
      serviceNodeId={serviceNodeId}
      placeholder={placeholder}
      hasValue={Boolean(value)}
      resetTitle="Reset room / channel"
      variant="sky"
      onChange={handleChange}
      onReset={handleReset}
    />
  );
};
