"use client";

import React, { useState, useMemo, useRef, useEffect } from "react";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@workspace/ui/components/popover";
import { ChevronDown, Check } from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";

export interface ComboboxOption {
  value: string;
  label?: string;
  type?: string;
  description?: string;
  group?: string;
}

export interface ActionFlowComboboxProps {
  value: string;
  onChange: (value: string) => void;
  onSelectOption?: (option: ComboboxOption) => void;
  options: (string | ComboboxOption)[];
  placeholder?: string;
  headerLabel?: string;
  disabled?: boolean;
  className?: string;
  rootOptionLabel?: string;
}

export const ActionFlowCombobox: React.FC<ActionFlowComboboxProps> = ({
  value,
  onChange,
  onSelectOption,
  options,
  placeholder,
  headerLabel,
  disabled = false,
  className,
  rootOptionLabel,
}) => {
  const [open, setOpen] = useState(false);
  const [localValue, setLocalValue] = useState(value || "");
  const [filterQuery, setFilterQuery] = useState("");
  const isFocusedRef = useRef(false);

  useEffect(() => {
    if (!isFocusedRef.current) {
      setLocalValue(value || "");
    }
  }, [value]);

  const normalizedOptions: ComboboxOption[] = useMemo(() => {
    return options.map((opt) =>
      typeof opt === "string" ? { value: opt, label: opt } : opt,
    );
  }, [options]);

  const filteredOptions: ComboboxOption[] = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return normalizedOptions;
    return normalizedOptions.filter(
      (opt) =>
        opt.value.toLowerCase().includes(q) ||
        Boolean(opt.label && opt.label.toLowerCase().includes(q)) ||
        Boolean(opt.description && opt.description.toLowerCase().includes(q)) ||
        Boolean(opt.group && opt.group.toLowerCase().includes(q)),
    );
  }, [normalizedOptions, filterQuery]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setLocalValue(val);
    setFilterQuery(val);
    onChange(val);
    if (!disabled && !open) setOpen(true);
  };

  const handleSelect = (val: string, option?: ComboboxOption) => {
    setLocalValue(val);
    setFilterQuery("");
    if (option && onSelectOption) {
      onSelectOption(option);
    } else {
      onChange(val);
    }
    setOpen(false);
  };

  return (
    <div className="relative flex items-center w-full min-w-0">
      <Popover
        open={open}
        onOpenChange={(val) => {
          if (disabled) return;
          setOpen(val);
          if (!val) setFilterQuery("");
        }}
      >
        <PopoverTrigger asChild>
          <div className="relative flex items-center w-full">
            <input
              type="text"
              value={localValue}
              onChange={handleInputChange}
              onFocus={() => {
                isFocusedRef.current = true;
                setFilterQuery("");
                if (!disabled) setOpen(true);
              }}
              onBlur={() => {
                isFocusedRef.current = false;
                setFilterQuery("");
              }}
              placeholder={placeholder}
              disabled={disabled}
              className={cn(
                "h-7 text-xs font-mono bg-background/80 border border-border/60 rounded-md px-2.5 pr-6 w-full focus:outline-none focus:ring-1 focus:ring-ring focus:border-ring transition-colors",
                disabled && "opacity-50 cursor-not-allowed",
                className,
              )}
            />
            <button
              type="button"
              disabled={disabled}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground/60 hover:text-foreground p-0.5 rounded transition-colors disabled:opacity-40"
              onClick={(e) => {
                e.stopPropagation();
                if (!disabled) {
                  setFilterQuery("");
                  setOpen((prev) => !prev);
                }
              }}
              title="Choose from suggestions"
            >
              <ChevronDown
                size={12}
                className={cn(
                  "transition-transform duration-150",
                  open && "rotate-180",
                )}
              />
            </button>
          </div>
        </PopoverTrigger>

        <PopoverContent
          align="start"
          side="bottom"
          sideOffset={4}
          className="p-1 w-[var(--radix-popover-trigger-width)] min-w-[220px] max-h-56 overflow-y-auto z-[100] bg-popover border border-border rounded-md shadow-lg hide-scrollbar"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          {headerLabel && (
            <div className="px-2 py-1 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider border-b border-border/40 mb-1">
              <span>{headerLabel}</span>
            </div>
          )}

          {filteredOptions.length === 0 ? (
            <div className="px-2 py-2 text-center text-[11px] text-muted-foreground">
              {filterQuery.trim() ? (
                <span>
                  Keep typing or click outside to use custom{" "}
                  <code className="font-mono text-foreground">
                    {filterQuery.trim()}
                  </code>
                </span>
              ) : (
                "No suggestions available"
              )}
            </div>
          ) : (
            filteredOptions.map((opt, idx) => {
              const isSelected = localValue === opt.value;
              const prevGroup = idx > 0 ? filteredOptions[idx - 1]?.group : undefined;
              const showGroupHeader = Boolean(opt.group && opt.group !== prevGroup);
              return (
                <React.Fragment key={`${opt.group || "default"}-${opt.label || opt.value}-${idx}`}>
                  {showGroupHeader && (
                    <div className="px-2 pt-1.5 pb-0.5 text-[9px] font-semibold text-muted-foreground/80 uppercase tracking-wider">
                      {opt.group}
                    </div>
                  )}
                  <button
                    type="button"
                    title={opt.description}
                    className={cn(
                      "w-full text-left px-2 py-1 text-xs font-mono rounded hover:bg-accent text-foreground flex items-center justify-between transition-colors",
                      isSelected && "bg-accent/60 font-medium text-primary",
                    )}
                    onClick={() => handleSelect(opt.value, opt)}
                  >
                    <span className="truncate flex items-center gap-1.5 min-w-0">
                      {isSelected && (
                        <Check size={11} className="text-primary shrink-0" />
                      )}
                      <span className="truncate">{opt.label || opt.value}</span>
                    </span>
                    {opt.type && (
                      <span className="text-[9px] text-muted-foreground/60 px-1 py-0.2 rounded bg-muted/40 font-sans shrink-0 ml-1">
                        {opt.type}
                      </span>
                    )}
                  </button>
                </React.Fragment>
              );
            })
          )}

          {rootOptionLabel && (
            <>
              <div className="border-t border-border/40 my-1" />
              <button
                type="button"
                className="w-full text-left px-2 py-1.5 text-xs font-mono rounded hover:bg-accent text-foreground flex items-center justify-between transition-colors"
                onClick={() => handleSelect("")}
              >
                <span className="italic text-[11px] text-foreground/80">
                  {rootOptionLabel}
                </span>
                <span className="text-[9px] text-muted-foreground/60 px-1 py-0.2 rounded bg-muted/40 font-sans shrink-0 ml-1">
                  root
                </span>
              </button>
            </>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
};
