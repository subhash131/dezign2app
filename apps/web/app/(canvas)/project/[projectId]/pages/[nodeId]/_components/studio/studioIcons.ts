"use client";

import React from "react";
import { DynamicIcon, dynamicIconImports, iconNames, type IconName } from "lucide-react/dynamic";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BarChart2,
  Bell,
  BookOpen,
  Bot,
  Box,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Compass,
  Copy,
  CreditCard,
  Database,
  Download,
  Edit,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Filter,
  Folder,
  Frame,
  Globe,
  Heart,
  Home,
  Inbox,
  Info,
  Key,
  Layers,
  LayoutDashboard,
  Link,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Map,
  Menu,
  MessageSquare,
  Minus,
  MoreHorizontal,
  MoreVertical,
  Pause,
  PieChart,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  Share2,
  Shield,
  ShoppingCart,
  Sparkles,
  Star,
  Terminal,
  Trash2,
  Upload,
  User,
  Users,
  X,
  XCircle,
  Zap,
  type LucideIcon,
  type LucideProps,
} from "lucide-react";

export const STUDIO_ICON_MAP: Record<string, LucideIcon> = {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BarChart2,
  Bell,
  BookOpen,
  Bot,
  Box,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Compass,
  Copy,
  CreditCard,
  Database,
  Download,
  Edit,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Filter,
  Folder,
  Frame,
  Globe,
  Heart,
  Home,
  Inbox,
  Info,
  Key,
  Layers,
  LayoutDashboard,
  Link,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Map,
  Menu,
  MessageSquare,
  Minus,
  MoreHorizontal,
  MoreVertical,
  Pause,
  PieChart,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  Share2,
  Shield,
  ShoppingCart,
  Sparkles,
  Star,
  Terminal,
  Trash2,
  Upload,
  User,
  Users,
  X,
  XCircle,
  Zap,
};

export const STUDIO_ICON_NAMES = Object.keys(STUDIO_ICON_MAP);

/** All ~1,500+ Lucide icon names in kebab-case from `lucide-react/dynamic`. */
export const ALL_LUCIDE_ICON_KEBAB_NAMES: readonly string[] = iconNames;

const LOWERCASE_ICON_NAME_MAP: Record<string, string> = Object.fromEntries(
  STUDIO_ICON_NAMES.map((name) => [name.toLowerCase(), name]),
);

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
  if (STUDIO_ICON_MAP[raw]) return raw;

  const pascal = raw
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");

  if (STUDIO_ICON_MAP[pascal]) return pascal;
  const matched = LOWERCASE_ICON_NAME_MAP[pascal.toLowerCase()];
  if (matched) return matched;

  return /^[A-Za-z][A-Za-z0-9]*$/.test(pascal) ? pascal : undefined;
}

/**
 * Resolves an icon name to a static LucideIcon component from STUDIO_ICON_MAP when available.
 */
export function resolveStudioLucideIcon(
  iconName?: string,
  fallback?: LucideIcon,
): LucideIcon | undefined {
  const canonical = normalizeLucideIconName(iconName);
  if (!canonical) return fallback;
  return STUDIO_ICON_MAP[canonical] ?? fallback;
}

/**
 * Renders any Lucide icon by name: uses the static STUDIO_ICON_MAP for instant rendering
 * when available, and falls back to `lucide-react/dynamic` for all 1,500+ Lucide icons.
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

  const canonical = normalizeLucideIconName(trimmed);
  if (canonical && STUDIO_ICON_MAP[canonical]) {
    const StaticIcon = STUDIO_ICON_MAP[canonical]!;
    return React.createElement(StaticIcon, props);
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
