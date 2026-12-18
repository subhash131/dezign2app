import React from "react";
import {
  BarChart2,
  Bell,
  BookOpen,
  Bot,
  Box,
  Calendar,
  Compass,
  CreditCard,
  Database,
  FileText,
  Folder,
  Frame,
  Globe,
  Home,
  Inbox,
  Key,
  Layers,
  LayoutDashboard,
  Map,
  MessageSquare,
  PieChart,
  Search,
  Settings,
  Shield,
  Sparkles,
  Terminal,
  Users,
  Zap,
  type LucideIcon,
} from "lucide-react";

export const STUDIO_SIDEBAR_ICON_MAP: Record<string, LucideIcon> = {
  LayoutDashboard,
  Home,
  Folder,
  FileText,
  Users,
  Settings,
  BarChart2,
  MessageSquare,
  Inbox,
  Calendar,
  Search,
  Sparkles,
  Shield,
  Terminal,
  Database,
  CreditCard,
  Bell,
  Layers,
  Box,
  Key,
  Globe,
  Zap,
  Compass,
  BookOpen,
  Bot,
  PieChart,
  Map,
  Frame,
};

export const STUDIO_SIDEBAR_ICON_NAMES = Object.keys(STUDIO_SIDEBAR_ICON_MAP);

export function resolveSidebarLucideIcon(
  iconName?: string,
  fallbackIndex: number = 0,
): LucideIcon {
  if (iconName && STUDIO_SIDEBAR_ICON_MAP[iconName]) {
    return STUDIO_SIDEBAR_ICON_MAP[iconName]!;
  }
  const defaults: LucideIcon[] = [
    LayoutDashboard,
    Folder,
    BarChart2,
    Users,
    Settings,
    FileText,
  ];
  return defaults[fallbackIndex % defaults.length]!;
}
