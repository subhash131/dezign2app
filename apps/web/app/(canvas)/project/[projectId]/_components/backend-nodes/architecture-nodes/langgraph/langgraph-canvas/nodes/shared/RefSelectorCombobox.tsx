import React, { useState } from "react";
import { cn } from "@workspace/ui/lib/utils";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@workspace/ui/components/combobox";

export interface RefSelectorComboboxOption {
  value: string;
  label: string;
  hint?: string;
}

interface RefSelectorComboboxProps {
  options: RefSelectorComboboxOption[];
  onSelect: (option: RefSelectorComboboxOption) => void;
  placeholder: string;
  emptyMessage: string;
  icon: React.ElementType;
  iconClassName?: string;
  inputClassName?: string;
  ariaLabel?: string;
}

/**
 * Searchable single-pick combobox isolated from ReactFlow drag/wheel/pan events.
 * Always displays `options` (clearing the filter query after selection or menu close).
 */
export const RefSelectorCombobox: React.FC<RefSelectorComboboxProps> = ({
  options,
  onSelect,
  placeholder,
  emptyMessage,
  icon: Icon,
  iconClassName,
  inputClassName,
  ariaLabel,
}) => {
  const [searchQuery, setSearchQuery] = useState("");

  return (
    <div
      className="flex-1 min-w-[120px] nodrag nowheel nopan"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <Combobox<RefSelectorComboboxOption>
        items={options}
        value={null}
        openOnInputClick
        inputValue={searchQuery}
        onInputValueChange={(nextInputValue, details) => {
          if (details?.reason === "item-press") {
            setSearchQuery("");
            return;
          }
          setSearchQuery(nextInputValue);
        }}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setSearchQuery("");
          }
        }}
        isItemEqualToValue={(item, val) =>
          Boolean(val && item.value === val.value)
        }
        itemToStringLabel={(item) => item?.label ?? ""}
        itemToStringValue={(item) => item?.value ?? ""}
        onValueChange={(selected) => {
          if (!selected) return;
          onSelect(selected);
          setSearchQuery("");
        }}
      >
        <ComboboxInput
          aria-label={ariaLabel}
          placeholder={placeholder}
          className={cn(
            "h-6 w-full bg-background/80 hover:bg-background border-border/60 font-medium text-foreground nodrag [&_input]:text-[11px] [&_input]:font-mono [&_input]:px-1.5",
            inputClassName,
          )}
        />
        <ComboboxContent
          className="nodrag nowheel nopan w-[240px] p-0 shadow-2xl border border-border/80 bg-popover text-popover-foreground rounded-lg z-50 overflow-hidden"
          align="start"
          sideOffset={4}
        >
          <ComboboxEmpty className="py-2 px-3 text-center text-xs text-muted-foreground">
            {emptyMessage}
          </ComboboxEmpty>
          <ComboboxList className="max-h-56 overflow-y-auto p-1">
            {(item: RefSelectorComboboxOption) => (
              <ComboboxItem
                key={item.value}
                value={item}
                className="cursor-pointer pr-7"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Icon className={cn("w-3 h-3 shrink-0", iconClassName)} />
                  <span className="font-semibold text-foreground truncate">
                    {item.label}
                  </span>
                  {item.hint && (
                    <span className="text-[9px] text-muted-foreground font-mono shrink-0">
                      ({item.hint})
                    </span>
                  )}
                </div>
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </div>
  );
};
