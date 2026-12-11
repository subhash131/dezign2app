"use client";

import React from "react";
import { Plus, Trash2 } from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";
import { Button } from "@workspace/ui/components/button";
import { BufferedInput } from "../../BufferedInput";
import { BindingSourceEditor } from "../../BindingSourceEditor";
import { AvailableSource, StepBinding } from "../../types";
import { ProtocolBindingRow } from "../ProtocolBindingField";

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

  const handleAddField = () => {
    if (bindings.length === 0) {
      onChange([{ argName: "", source: { kind: "req_body", field: "" } }]);
      return;
    }
    onChange([...bindings, { argName: "", source: { kind: "req_body", field: "" } }]);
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
          {!isSingleWholeMode && ` (${bindings.length} fields)`}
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
          valueTypeLabel="any"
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
