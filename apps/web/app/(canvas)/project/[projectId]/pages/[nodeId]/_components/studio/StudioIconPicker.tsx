"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@workspace/ui/components/input";
import { cn } from "@workspace/ui/lib/utils";
import {
  ALL_LUCIDE_ICON_KEBAB_NAMES,
  StudioLucideIcon,
  normalizeLucideIconName,
  toKebabIconName,
} from "./studioIcons";

const MAX_SEARCH_RESULTS = 60;
const MAX_RECENT_ICONS = 12;
const RECENT_ICONS_STORAGE_KEY = "studio-recent-icons";
const DEFAULT_QUICK_ICONS = ["Sparkles", "Plus", "Search", "Settings", "Check"];

function readRecentIcons(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_ICONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      .slice(0, MAX_RECENT_ICONS);
  } catch {
    return [];
  }
}

function recordRecentIcon(iconName: string): string[] {
  const canonical = normalizeLucideIconName(iconName);
  if (!canonical || typeof window === "undefined") return readRecentIcons();
  const next = [canonical, ...readRecentIcons().filter((n) => n !== canonical)].slice(
    0,
    MAX_RECENT_ICONS,
  );
  try {
    window.localStorage.setItem(RECENT_ICONS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota / private mode errors
  }
  return next;
}

interface StudioIconPickerProps {
  value: string;
  placeholder?: string;
  onChange: (nextIconName: string) => void;
}

/**
 * Searchable Lucide icon picker with recently-used tracking and live previews across all Lucide icons.
 */
export function StudioIconPicker({
  value,
  placeholder = "Search all 1,500+ icons...",
  onChange,
}: StudioIconPickerProps) {
  const [query, setQuery] = useState("");
  const [recentIcons, setRecentIcons] = useState<string[]>([]);

  useEffect(() => {
    setRecentIcons(readRecentIcons());
  }, []);

  const canonicalValue = normalizeLucideIconName(value) ?? value.trim();
  const kebabValue = toKebabIconName(canonicalValue);

  const { visibleNames, totalMatches, isShowingRecents } = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      const quickList = recentIcons.length > 0 ? recentIcons : DEFAULT_QUICK_ICONS;
      return {
        visibleNames: quickList,
        totalMatches: quickList.length,
        isShowingRecents: recentIcons.length > 0,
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
      isShowingRecents: false,
    };
  }, [query, recentIcons]);

  const handleSelect = (name: string) => {
    if (name) {
      setRecentIcons(recordRecentIcon(name));
    }
    onChange(name);
  };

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
        {!query.trim() && (
          <div className="px-1 pb-1 text-[9px] font-medium uppercase tracking-wider text-muted-foreground">
            {isShowingRecents ? "Recent" : "Quick Picks"}
          </div>
        )}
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
                    onClick={() => handleSelect(name)}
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
