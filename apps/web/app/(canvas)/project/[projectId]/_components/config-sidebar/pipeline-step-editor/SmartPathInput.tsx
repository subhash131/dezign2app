"use client";

import React, { useState, useMemo, useEffect } from "react";
import {
  Combobox,
  ComboboxInput,
  ComboboxContent,
  ComboboxList,
  ComboboxItem,
  ComboboxEmpty,
} from "@workspace/ui/components/combobox";
import { cn } from "@workspace/ui/lib/utils";
import { AvailablePath } from "./types";

export interface SmartPathInputProps {
  value: string;
  onChange: (value: string) => void;
  suggestedPaths: AvailablePath[];
  placeholder?: string;
  sourceKindLabel?: string;
  rootVariableName?: string;
  disabled?: boolean;
  className?: string;
}

function getPathMatchRank(path: AvailablePath, query: string): number {
  const pathLower = path.path.toLowerCase();
  if (pathLower === query) return 0;
  if (pathLower.startsWith(query)) return 1;
  if (pathLower.includes(query)) return 2;
  if (path.type && path.type.toLowerCase().includes(query)) return 3;
  return 4;
}

export const SmartPathInput: React.FC<SmartPathInputProps> = ({
  value,
  onChange,
  suggestedPaths,
  placeholder,
  sourceKindLabel,
  rootVariableName,
  disabled = false,
  className,
}) => {
  const [inputValue, setInputValue] = useState<string>(value || "");

  useEffect(() => {
    if (value !== inputValue) {
      setInputValue(value || "");
    }
  }, [value, inputValue]);

  const displayPlaceholder =
    placeholder ||
    (rootVariableName ? `(whole ${rootVariableName})` : "path.to.field");

  const wholeItemValue = `(whole ${rootVariableName || "object"})`;

  const { matchedPaths, remainingPaths, orderedPaths } = useMemo(() => {
    const namedPaths = suggestedPaths.filter((p) => Boolean(p?.path));
    const q = inputValue.trim().toLowerCase();
    if (!q) {
      return {
        matchedPaths: [] as AvailablePath[],
        remainingPaths: namedPaths,
        orderedPaths: namedPaths,
      };
    }

    const buckets: AvailablePath[][] = [[], [], [], []];
    const remaining: AvailablePath[] = [];

    for (const p of namedPaths) {
      const rank = getPathMatchRank(p, q);
      if (rank < 4) {
        buckets[rank]!.push(p);
      } else {
        remaining.push(p);
      }
    }

    const matched = buckets.flat();
    return {
      matchedPaths: matched,
      remainingPaths: remaining,
      orderedPaths: [...matched, ...remaining],
    };
  }, [suggestedPaths, inputValue]);

  const hasOptions = orderedPaths.length > 0 || Boolean(rootVariableName);

  const items = useMemo(() => {
    if (!hasOptions) return [];
    const set = new Set<string>();
    orderedPaths.forEach((p) => {
      if (p.path) set.add(p.path);
    });
    set.add(wholeItemValue);
    return Array.from(set);
  }, [hasOptions, orderedPaths, wholeItemValue]);

  const handleCommit = (raw: string) => {
    const normalized = raw === wholeItemValue ? "" : raw;
    if (value !== normalized) onChange(normalized);
    setInputValue(normalized);
  };

  const renderPathItem = (p: AvailablePath) => (
    <ComboboxItem
      key={p.path}
      value={p.path}
      className="py-1 pl-2 pr-6 text-xs font-mono cursor-pointer rounded-md hover:bg-accent flex items-center justify-between transition-colors"
    >
      <span className="truncate">{p.path}</span>
      {p.type && (
        <span className="text-[9px] text-muted-foreground/60 px-1 py-0.2 rounded bg-muted/40 font-sans shrink-0 ml-1">
          {p.type}
        </span>
      )}
    </ComboboxItem>
  );

  return (
    <div className="relative flex-1 min-w-0 nodrag" onClick={(e) => e.stopPropagation()}>
      <Combobox
        items={items}
        filter={null}
        value={value || null}
        onValueChange={(selected) => {
          if (typeof selected === "string" && selected !== value) {
            handleCommit(selected);
          }
        }}
        inputValue={inputValue}
        onInputValueChange={(text) => {
          const normalized = text === wholeItemValue ? "" : text;
          setInputValue(normalized);
          if (normalized !== value) {
            onChange(normalized);
          }
        }}
      >
        <ComboboxInput
          disabled={disabled}
          placeholder={displayPlaceholder}
          className={cn(
            "h-7 w-full bg-background/70 border-border/60 text-xs font-mono nodrag",
            className,
          )}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              handleCommit(inputValue);
            }
          }}
          onBlur={() => {
            handleCommit(inputValue);
          }}
        />
        <ComboboxContent
          className="w-[var(--anchor-width)] min-w-[220px] max-h-56 p-0 shadow-2xl border border-border/80 bg-popover text-popover-foreground rounded-lg z-[100] overflow-hidden"
          align="start"
          sideOffset={4}
        >
          <div className="px-2 py-1 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider border-b border-border/40 bg-muted/20">
            <span>{sourceKindLabel ? `Fields in ${sourceKindLabel}` : "Suggested Fields"}</span>
          </div>

          {!hasOptions ? (
            <ComboboxEmpty className="py-2.5 px-3 text-xs text-muted-foreground text-center">
              No matching fields
            </ComboboxEmpty>
          ) : (
            <ComboboxList className="p-1 max-h-48 overflow-y-auto">
              {matchedPaths.map(renderPathItem)}

              {matchedPaths.length > 0 && remainingPaths.length > 0 && (
                <div className="border-t border-border/40 my-1" />
              )}

              {remainingPaths.map(renderPathItem)}

              {orderedPaths.length > 0 && (
                <div className="border-t border-border/40 my-1" />
              )}

              <ComboboxItem
                value={wholeItemValue}
                className="py-1 pl-2 pr-6 text-xs font-mono cursor-pointer rounded-md hover:bg-accent flex items-center justify-between transition-colors"
              >
                <span className="italic text-[11px] text-foreground/80">
                  {wholeItemValue}
                </span>
                <span className="text-[9px] text-muted-foreground/60 px-1 py-0.2 rounded bg-muted/40 font-sans shrink-0 ml-1">
                  object
                </span>
              </ComboboxItem>
            </ComboboxList>
          )}
        </ComboboxContent>
      </Combobox>
    </div>
  );
};
