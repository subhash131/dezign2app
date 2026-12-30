"use client";

import React, { useMemo, useState } from "react";
import {
  Combobox,
  ComboboxInput,
  ComboboxContent,
  ComboboxList,
  ComboboxItem,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxLabel,
  ComboboxCollection,
} from "@workspace/ui/components/combobox";
import { cn } from "@workspace/ui/lib/utils";

export interface StepComboboxOption {
  value: string;
  label: string;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  description?: string;
  group?: string;
  keywords?: string;
}

interface StepComboboxGroup {
  value: string;
  items: StepComboboxOption[];
}

export interface StepComboboxProps {
  value: string;
  onValueChange: (value: string) => void;
  options: StepComboboxOption[];
  placeholder?: string;
  disabled?: boolean;
  showClear?: boolean;
  className?: string;
  wrapperClassName?: string;
  contentClassName?: string;
  emptyText?: string;
  footerAction?: {
    label: string;
    icon?: React.ReactNode;
    onSelect: () => void;
  };
}

function getOptionMatchRank(opt: StepComboboxOption, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const labelLower = opt.label.toLowerCase();
  if (labelLower === q) return 0;
  if (labelLower.startsWith(q)) return 1;
  if (labelLower.includes(q)) return 2;
  if (
    (opt.description && opt.description.toLowerCase().includes(q)) ||
    (opt.group && opt.group.toLowerCase().includes(q)) ||
    (opt.keywords && opt.keywords.toLowerCase().includes(q))
  ) {
    return 3;
  }
  return 4;
}

export function sortStepComboboxOptions(
  options: readonly StepComboboxOption[],
  query: string,
  selectedLabel?: string | null,
): StepComboboxOption[] {
  const q = query.trim().toLowerCase();
  if (!q || (selectedLabel && selectedLabel.toLowerCase() === q)) {
    return [...options];
  }
  return [...options]
    .map((opt, idx) => ({ opt, idx, rank: getOptionMatchRank(opt, q) }))
    .sort((a, b) => a.rank - b.rank || a.idx - b.idx)
    .map((entry) => entry.opt);
}

export const StepCombobox: React.FC<StepComboboxProps> = ({
  value,
  onValueChange,
  options,
  placeholder = "Select...",
  disabled = false,
  showClear = false,
  className,
  wrapperClassName,
  contentClassName,
  emptyText = "No matching options found",
  footerAction,
}) => {
  const [searchQuery, setSearchQuery] = useState("");

  const selectedOption = useMemo(() => {
    if (!value || value === "__none__") return null;
    return options.find((opt) => opt.value === value) || { value, label: value };
  }, [options, value]);

  const orderedOptions = useMemo(
    () => sortStepComboboxOptions(options, searchQuery, selectedOption?.label),
    [options, searchQuery, selectedOption?.label],
  );

  const hasGroups = useMemo(
    () => orderedOptions.some((opt) => Boolean(opt.group)),
    [orderedOptions],
  );

  const groupedItems = useMemo<StepComboboxGroup[] | null>(() => {
    if (!hasGroups) return null;
    const groupsMap = new Map<string, StepComboboxOption[]>();
    for (const opt of orderedOptions) {
      const groupKey = opt.group || "";
      const list = groupsMap.get(groupKey);
      if (list) {
        list.push(opt);
      } else {
        groupsMap.set(groupKey, [opt]);
      }
    }
    return Array.from(groupsMap.entries()).map(([groupValue, items]) => ({
      value: groupValue,
      items,
    }));
  }, [orderedOptions, hasGroups]);

  const renderOptionItem = (opt: StepComboboxOption) => (
    <ComboboxItem
      key={opt.value}
      value={opt}
      className="py-1.5 pl-2 pr-6 text-xs font-mono cursor-pointer rounded-md hover:bg-accent flex items-center justify-between gap-2"
    >
      <div className="flex items-center gap-1.5 min-w-0 flex-1 truncate">
        {opt.icon && (
          <span className="shrink-0 text-muted-foreground">
            {opt.icon}
          </span>
        )}
        <span className="font-semibold text-foreground truncate">
          {opt.label}
        </span>
        {opt.description && (
          <span className="text-[10px] text-muted-foreground truncate font-sans">
            {opt.description}
          </span>
        )}
      </div>
      {opt.badge && <span className="shrink-0">{opt.badge}</span>}
    </ComboboxItem>
  );

  return (
    <div
      className={cn("relative nodrag", wrapperClassName || "w-full min-w-0")}
      onClick={(e) => e.stopPropagation()}
    >
      <Combobox<StepComboboxOption>
        items={groupedItems ?? orderedOptions}
        filter={null}
        value={selectedOption}
        onValueChange={(selected: StepComboboxOption | null) => {
          if (selected && typeof selected === "object" && "value" in selected) {
            setSearchQuery("");
            onValueChange(selected.value);
          }
        }}
        onInputValueChange={(nextInput, eventDetails) => {
          if (eventDetails.reason === "input-change") {
            setSearchQuery(nextInput);
          } else if (
            eventDetails.reason === "input-clear" ||
            eventDetails.reason === "item-press"
          ) {
            setSearchQuery("");
          }
        }}
        onOpenChange={(open) => {
          if (!open) {
            setSearchQuery("");
          }
        }}
        itemToStringLabel={(opt: StepComboboxOption) => (opt ? opt.label : "")}
        itemToStringValue={(opt: StepComboboxOption) => (opt ? opt.value : "")}
        isItemEqualToValue={(opt: StepComboboxOption, val: StepComboboxOption | null) =>
          Boolean(opt && val && opt.value === val.value)
        }
      >
        <ComboboxInput
          disabled={disabled}
          showClear={showClear}
          placeholder={placeholder}
          className={cn(
            "h-7 w-full bg-background/60 border-border/60 text-xs font-mono nodrag",
            className
          )}
        />
        <ComboboxContent
          className={cn(
            "w-[var(--anchor-width)] min-w-[240px] max-w-[380px] p-0 shadow-2xl border border-border/80 bg-popover text-popover-foreground rounded-lg z-50 overflow-hidden",
            contentClassName
          )}
          align="start"
          sideOffset={4}
        >
          <ComboboxEmpty className="py-2.5 px-3 text-xs text-muted-foreground text-center">
            {emptyText}
          </ComboboxEmpty>
          <ComboboxList className="p-1 max-h-56 overflow-y-auto">
            {groupedItems
              ? (group: StepComboboxGroup) => (
                  <ComboboxGroup key={group.value || "__ungrouped__"} items={group.items}>
                    {group.value && (
                      <ComboboxLabel className="text-[9px] uppercase tracking-wider font-bold text-muted-foreground px-2 py-1">
                        {group.value}
                      </ComboboxLabel>
                    )}
                    <ComboboxCollection>
                      {(opt: StepComboboxOption) => renderOptionItem(opt)}
                    </ComboboxCollection>
                  </ComboboxGroup>
                )
              : (opt: StepComboboxOption) => renderOptionItem(opt)}
          </ComboboxList>

          {footerAction && (
            <div className="border-t border-border/40 p-1 bg-muted/20">
              <button
                type="button"
                onClick={() => {
                  footerAction.onSelect();
                }}
                className="w-full text-left px-2 py-1 text-xs text-muted-foreground hover:text-foreground font-sans rounded hover:bg-accent flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                {footerAction.icon}
                <span>{footerAction.label}</span>
              </button>
            </div>
          )}
        </ComboboxContent>
      </Combobox>
    </div>
  );
};
