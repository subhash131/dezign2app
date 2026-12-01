import React, { useState } from "react";
import { Check, X } from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { cn } from "@workspace/ui/lib/utils";

export interface WebhookMultiSelectPickerProps {
  availableEvents: string[];
  initialSelected?: string[];
  confirmLabel: string;
  onConfirm: (events: string[]) => void;
  onCancel: () => void;
}

/**
 * Inline multi-select picker for choosing unassigned webhook event subscriptions
 * when creating or editing a webhook handler group on a node.
 */
export const WebhookMultiSelectPicker = ({
  availableEvents,
  initialSelected = [],
  confirmLabel,
  onConfirm,
  onCancel,
}: WebhookMultiSelectPickerProps) => {
  const [selected, setSelected] = useState<string[]>(initialSelected);

  const toggleEvent = (evt: string) => {
    setSelected((prev) =>
      prev.includes(evt) ? prev.filter((item) => item !== evt) : [...prev, evt],
    );
  };

  return (
    <div
      className="px-3 py-2 border-b bg-background/80 flex flex-col gap-2 nodrag"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-medium text-muted-foreground">
          Select webhooks ({availableEvents.length} available)
        </span>
        <button
          type="button"
          onClick={onCancel}
          className="text-muted-foreground hover:text-foreground cursor-pointer"
          title="Cancel"
        >
          <X size={12} />
        </button>
      </div>

      {availableEvents.length === 0 ? (
        <div className="text-[10.5px] text-muted-foreground italic py-1">
          All webhook events are already assigned.
        </div>
      ) : (
        <div className="flex flex-wrap gap-1">
          {availableEvents.map((evt) => {
            const isChecked = selected.includes(evt);
            return (
              <button
                key={evt}
                type="button"
                onClick={() => toggleEvent(evt)}
                className={cn(
                  "inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono border transition-colors cursor-pointer",
                  isChecked
                    ? "bg-amber-500/20 text-amber-600 dark:text-amber-300 border-amber-500/40"
                    : "bg-muted/30 text-muted-foreground border-border/50 hover:bg-muted/60 hover:text-foreground",
                )}
              >
                <span
                  className={cn(
                    "w-2.5 h-2.5 rounded-[2px] border flex items-center justify-center",
                    isChecked
                      ? "bg-amber-500 border-amber-500 text-white"
                      : "border-muted-foreground/50",
                  )}
                >
                  {isChecked && <Check size={8} strokeWidth={3} />}
                </span>
                {evt}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex items-center justify-end gap-1.5 pt-0.5">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-6 px-2 text-[10.5px]"
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={selected.length === 0}
          className="h-6 px-2.5 text-[10.5px]"
          onClick={() => onConfirm(selected)}
        >
          {confirmLabel} ({selected.length})
        </Button>
      </div>
    </div>
  );
};
