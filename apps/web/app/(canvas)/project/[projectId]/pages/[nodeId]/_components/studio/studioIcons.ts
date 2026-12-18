"use client";

import React from "react";
import { DynamicIcon, dynamicIconImports, iconNames, type IconName } from "lucide-react/dynamic";
import type { LucideIcon, LucideProps } from "lucide-react";

/** All ~1,500+ Lucide icon names in kebab-case from `lucide-react/dynamic`. */
export const ALL_LUCIDE_ICON_KEBAB_NAMES: readonly string[] = iconNames;

/** Converts a PascalCase / camelCase / snake_case icon name to kebab-case for `lucide-react/dynamic`. */
export function toKebabIconName(iconName?: string): string | undefined {
  const raw = iconName?.trim();
  if (!raw) return undefined;
  const kebab = raw
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Za-z])(\d+)/g, "$1-$2")
    .replace(/[_\s]+/g, "-")
    .toLowerCase();
  return kebab || undefined;
}

/**
 * Normalizes a Lucide icon name (PascalCase, kebab-case, or snake_case)
 * to its canonical PascalCase export name.
 */
export function normalizeLucideIconName(iconName?: string): string | undefined {
  const raw = iconName?.trim();
  if (!raw) return undefined;

  const pascal = raw
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");

  return /^[A-Za-z][A-Za-z0-9]*$/.test(pascal) ? pascal : undefined;
}

/**
 * Renders any Lucide icon by name via `lucide-react/dynamic`.
 */
export function StudioLucideIcon({
  name,
  fallbackIcon,
  ...props
}: Omit<LucideProps, "ref"> & {
  name?: string;
  fallbackIcon?: LucideIcon;
}) {
  const trimmed = name?.trim();
  if (!trimmed) {
    return fallbackIcon ? React.createElement(fallbackIcon, props) : null;
  }

  const kebab = toKebabIconName(trimmed);
  if (kebab && kebab in dynamicIconImports) {
    return React.createElement(DynamicIcon, {
      name: kebab as IconName,
      fallback: fallbackIcon ? () => React.createElement(fallbackIcon, props) : undefined,
      ...props,
    });
  }

  return fallbackIcon ? React.createElement(fallbackIcon, props) : null;
}
