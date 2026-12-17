"use client";

import React, { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@workspace/ui/components/input";
import { cn } from "@workspace/ui/lib/utils";
import {
  ALL_LUCIDE_ICON_KEBAB_NAMES,
  STUDIO_ICON_NAMES,
  StudioLucideIcon,
  normalizeLucideIconName,
  toKebabIconName,
} from "./studioIcons";

const MAX_SEARCH_RESULTS = 60;

interface StudioIconPickerProps {
  value: string;
  placeholder?: string;
  onChange: (nextIconName: string) => void;
}

/**
 * Searchable Lucide icon picker with live visual previews across all Lucide icons.
 */
export function StudioIconPicker({
  value,
  placeholder = "Search all 1,500+ icons...",
  onChange,
}: StudioIconPickerProps) {
  const [query, setQuery] = useState("");
  const canonicalValue = normalizeLucideIconName(value) ?? value.trim();
  const kebabValue = toKebabIconName(canonicalValue);

  const { visibleNames, totalMatches } = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return {
        visibleNames: STUDIO_ICON_NAMES,
        totalMatches: ALL_LUCIDE_ICON_KEBAB_NAMES.length,
      };
    }
    const qNoSep = q.replace(/[-_\s]+/g, "");
    const matched = ALL_LUCIDE_ICON_KEBAB_NAMES.filter((kebab) => {
      if (kebab.includes(q)) return true;
      return kebab.replace(/-/g, "").includes(qNoSep);
    });
    return {
      visibleNames: matched
        .slice(0, MAX_SEARCH_RESULTS)
        .map((kebab) => normalizeLucideIconName(kebab) || kebab),
      totalMatches: matched.length,
    };
  }, [query]);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-1.5 rounded border border-border/60 bg-background px-2 py-1">
        <div className="flex items-center gap-1.5 min-w-0">
          {canonicalValue ? (
            <StudioLucideIcon name={canonicalValue} className="size-3.5 shrink-0 text-primary" />
          ) : (
            <span className="size-3.5 rounded-sm border border-dashed border-border/80 shrink-0" />
          )}
          <span className="text-[11px] font-mono truncate text-foreground/90">
            {canonicalValue || "None"}
          </span>
        </div>
        {canonicalValue && (
          <button
            type="button"
            onClick={() => onChange("")}
            title="Clear icon"
            className="text-muted-foreground hover:text-foreground p-0.5 rounded cursor-pointer"
          >
            <X className="size-3" />
          </button>
        )}
      </div>

      <div className="relative">
        <Search className="size-3 text-muted-foreground absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          className="h-7 text-xs pl-6 pr-6"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            title="Clear search"
            className="text-muted-foreground hover:text-foreground absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 cursor-pointer"
          >
            <X className="size-3" />
          </button>
        )}
      </div>

      <div className="max-h-40 overflow-y-auto rounded border border-border/50 bg-background/60 p-1">
        {visibleNames.length > 0 ? (
          <>
            <div className="grid grid-cols-6 gap-1">
              {visibleNames.map((name) => {
                const isSelected =
                  canonicalValue === name ||
                  (Boolean(kebabValue) && toKebabIconName(name) === kebabValue);
                return (
                  <button
                    key={name}
                    type="button"
                    title={name}
                    onClick={() => onChange(name)}
                    className={cn(
                      "h-7 rounded flex items-center justify-center transition-colors cursor-pointer",
                      isSelected
                        ? "bg-primary text-primary-foreground"
                        : "text-foreground/80 hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <StudioLucideIcon name={name} className="size-3.5" />
                  </button>
                );
              })}
            </div>
            {query.trim() && totalMatches > MAX_SEARCH_RESULTS && (
              <div className="pt-1 text-center text-[9px] text-muted-foreground">
                Showing {MAX_SEARCH_RESULTS} of {totalMatches} matches — refine search
              </div>
            )}
          </>
        ) : (
          <div className="py-3 text-center text-[10px] text-muted-foreground">
            No matching Lucide icons
          </div>
        )}
      </div>
    </div>
  );
}
