"use client";

import React from "react";
import {
  ComponentBindingType,
  SectionTypeMismatch,
  StudioBreakpoint,
} from "@workspace/canvas";
import { Button } from "@workspace/ui/components/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover";
import {
  AlertCircle,
  Box,
  Columns,
  Laptop,
  MonitorSmartphone,
  Moon,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Redo2,
  Rows,
  Save,
  Smartphone,
  Square,
  Sun,
  Tablet,
  Trash2,
  Type,
  Undo2,
} from "lucide-react";
import { STUDIO_GENERATED_DIR } from "./constants";

const VIEWPORT_OPTIONS = [
  { id: "desktop", icon: Laptop, label: "Desktop" },
  { id: "tablet", icon: Tablet, label: "Tablet" },
  { id: "mobile", icon: Smartphone, label: "Mobile" },
] as const;

const QUICK_INSERT_TOOLS: ReadonlyArray<{
  type: ComponentBindingType;
  icon: typeof Box;
  title: string;
}> = [
  { type: "frame", icon: Box, title: "Insert Frame" },
  { type: "div", icon: Square, title: "Insert Div" },
  { type: "stack-h", icon: Columns, title: "Insert Horizontal Stack" },
  { type: "stack-v", icon: Rows, title: "Insert Vertical Stack" },
  { type: "text", icon: Type, title: "Insert Text" },
];

export interface StudioWorkspaceToolbarProps {
  leftSidebarCollapsed: boolean;
  onToggleLeftSidebar: () => void;
  rightSidebarCollapsed: boolean;
  onToggleRightSidebar: () => void;
  rightSidebarMode: "inspector" | "logic" | "theme";
  onToggleThemeSidebar: () => void;
  hasWebAppNode: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  viewport: StudioBreakpoint;
  onViewportChange: (viewport: StudioBreakpoint) => void;
  onQuickInsert: (componentType: ComponentBindingType) => void;
  devicePreview: boolean;
  onToggleDevicePreview: () => void;
  darkPreview: boolean;
  onToggleDarkPreview: () => void;
  onReplayMotion: () => void;
  isSyncing: boolean;
  isRemoving: boolean;
  typeMismatches?: SectionTypeMismatch[];
  onSelectMismatch?: (mismatch: SectionTypeMismatch) => void;
  onRemoveGeneratedFiles: () => void;
  onCompileAndSyncToDisk: () => void;
}

export function StudioWorkspaceToolbar({
  leftSidebarCollapsed,
  onToggleLeftSidebar,
  rightSidebarCollapsed,
  onToggleRightSidebar,
  rightSidebarMode,
  onToggleThemeSidebar,
  hasWebAppNode,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  viewport,
  onViewportChange,
  onQuickInsert,
  devicePreview,
  onToggleDevicePreview,
  darkPreview,
  onToggleDarkPreview,
  onReplayMotion,
  isSyncing,
  isRemoving,
  typeMismatches = [],
  onSelectMismatch,
  onRemoveGeneratedFiles,
  onCompileAndSyncToDisk,
}: StudioWorkspaceToolbarProps) {
  return (
    <div className="h-10 px-3 border-b border-sidebar-border bg-sidebar/70 flex items-center justify-between gap-2 shrink-0 select-none">
      <div className="flex items-center gap-1.5">
        {typeMismatches.length > 0 && (
          <Popover>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                title={typeMismatches.map((m) => m.message).join("\n")}
                className="h-7 px-2 text-[11px] gap-1 text-destructive hover:text-destructive bg-destructive/10 hover:bg-destructive/15 border-destructive/35"
              >
                <AlertCircle className="w-3.5 h-3.5 animate-pulse" />
                <span>
                  {typeMismatches.length} {typeMismatches.length === 1 ? "Error" : "Errors"}
                </span>
              </Button>
            </PopoverTrigger>
            <PopoverContent side="bottom" align="end" className="w-80 p-1.5">
              <div className="px-2 py-1 text-[10px] font-semibold text-muted-foreground border-b border-border/60 mb-1">
                Validation Issues ({typeMismatches.length})
              </div>
              <div className="max-h-60 overflow-y-auto space-y-0.5">
                {typeMismatches.map((m, idx) => (
                  <button
                    key={`${m.sectionId}-${m.kind}-${m.itemId ?? idx}`}
                    type="button"
                    onClick={() => onSelectMismatch?.(m)}
                    className="w-full text-left px-2 py-1.5 rounded hover:bg-destructive/10 text-[11px] flex items-start gap-1.5 transition-colors cursor-pointer"
                  >
                    <AlertCircle className="w-3 h-3 shrink-0 text-destructive mt-0.5" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[9px] font-mono uppercase text-muted-foreground">
                        {m.sectionName || "Studio"} · {m.kind}
                      </span>
                      <span className="block text-destructive leading-snug break-words">
                        {m.message}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </PopoverContent>
          </Popover>
        )}
        <Button
          type="button"
          variant={leftSidebarCollapsed ? "ghost" : "secondary"}
          size="sm"
          className="h-7 w-7 p-0 shrink-0"
          onClick={onToggleLeftSidebar}
          aria-label={leftSidebarCollapsed ? "Expand left sidebar" : "Collapse left sidebar"}
          aria-expanded={!leftSidebarCollapsed}
          title={leftSidebarCollapsed ? "Expand left sidebar" : "Collapse left sidebar"}
        >
          {leftSidebarCollapsed ? (
            <PanelLeftOpen className="w-3.5 h-3.5" />
          ) : (
            <PanelLeftClose className="w-3.5 h-3.5" />
          )}
        </Button>

        {/* Undo / Redo */}
        <div className="flex items-center bg-background/70 border border-border rounded-md p-0.5 gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 w-6 p-0 shrink-0"
            disabled={!canUndo}
            onClick={onUndo}
            aria-label="Undo"
            title="Undo (Ctrl/Cmd+Z)"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 w-6 p-0 shrink-0"
            disabled={!canRedo}
            onClick={onRedo}
            aria-label="Redo"
            title="Redo (Ctrl/Cmd+Shift+Z)"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </Button>
        </div>

        {/* Viewport Switcher */}
        <div className="flex items-center bg-background/70 border border-border rounded-md p-0.5">
          {VIEWPORT_OPTIONS.map((vp) => {
            const Icon = vp.icon;
            return (
              <button
                key={vp.id}
                type="button"
                onClick={() => onViewportChange(vp.id)}
                className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                  viewport === vp.id
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon className="w-3 h-3" />
                <span className="hidden sm:inline">{vp.label}</span>
              </button>
            );
          })}
        </div>

        {/* Framer Quick-Insert Tools (Frame, Div, Stack H, Stack V, Text) */}
        <div className="hidden md:flex items-center bg-background/70 border border-border rounded-md p-0.5 gap-0.5">
          {QUICK_INSERT_TOOLS.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.type}
                type="button"
                onClick={() => onQuickInsert(tool.type)}
                title={tool.title}
                className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer transition-colors"
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            );
          })}
        </div>

        {/* Device Preview Mode Toggle */}
        <Button
          type="button"
          variant={devicePreview ? "default" : "outline"}
          size="sm"
          className="h-7 px-2.5 text-[11px] gap-1.5"
          onClick={onToggleDevicePreview}
          title="Preview inside device & browser frame with viewport clipping"
        >
          <MonitorSmartphone className="w-3.5 h-3.5" />
          <span>Device Preview</span>
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-[11px] gap-1"
          onClick={onToggleDarkPreview}
        >
          {darkPreview ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
          <span>{darkPreview ? "Dark" : "Light"}</span>
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-[11px] gap-1"
          onClick={onReplayMotion}
          title="Replay Framer Motion entrance animations"
        >
          <Play className="w-3 h-3" />
          <span>Motion</span>
        </Button>

        {hasWebAppNode && (
          <Button
            type="button"
            variant={
              rightSidebarMode === "theme" && !rightSidebarCollapsed
                ? "secondary"
                : "ghost"
            }
            size="sm"
            className="h-7 px-2 text-[11px] gap-1"
            onClick={onToggleThemeSidebar}
            title="Open App Theme Config Sidebar"
          >
            <Palette className="w-3.5 h-3.5" />
            <span>Theme</span>
          </Button>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        {typeMismatches.length > 0 && (
          <Popover>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                title={typeMismatches.map((m) => m.message).join("\n")}
                className="h-7 px-2 text-[11px] gap-1 text-destructive hover:text-destructive bg-destructive/10 hover:bg-destructive/15 border-destructive/35"
              >
                <AlertCircle className="w-3.5 h-3.5 animate-pulse" />
                <span>
                  {typeMismatches.length} {typeMismatches.length === 1 ? "Error" : "Errors"}
                </span>
              </Button>
            </PopoverTrigger>
            <PopoverContent side="bottom" align="end" className="w-80 p-1.5">
              <div className="px-2 py-1 text-[10px] font-semibold text-muted-foreground border-b border-border/60 mb-1">
                Validation Issues ({typeMismatches.length})
              </div>
              <div className="max-h-60 overflow-y-auto space-y-0.5">
                {typeMismatches.map((m, idx) => (
                  <button
                    key={`${m.sectionId}-${m.kind}-${m.itemId ?? idx}`}
                    type="button"
                    onClick={() => onSelectMismatch?.(m)}
                    className="w-full text-left px-2 py-1.5 rounded hover:bg-destructive/10 text-[11px] flex items-start gap-1.5 transition-colors cursor-pointer"
                  >
                    <AlertCircle className="w-3 h-3 shrink-0 text-destructive mt-0.5" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[9px] font-mono uppercase text-muted-foreground">
                        {m.sectionName || "Studio"} · {m.kind}
                      </span>
                      <span className="block text-destructive leading-snug break-words">
                        {m.message}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </PopoverContent>
          </Popover>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isSyncing || isRemoving}
          onClick={onRemoveGeneratedFiles}
          title={`Remove generated Studio files from ${STUDIO_GENERATED_DIR}/`}
          className="h-7 px-2.5 text-[11px] gap-1.5 text-destructive hover:text-destructive hover:bg-destructive/10 border-destructive/30"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>{isRemoving ? "Removing..." : "Remove Generated Files"}</span>
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={isSyncing || isRemoving}
          onClick={onCompileAndSyncToDisk}
          title="Generate Studio code & UI files into apps/ and packages/ui/"
          className="h-7 px-3 text-[11px] gap-1.5"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{isSyncing ? "Compiling..." : "Generate Code & UI Files"}</span>
        </Button>
        <Button
          type="button"
          variant={rightSidebarCollapsed ? "ghost" : "secondary"}
          size="sm"
          className="h-7 w-7 p-0 shrink-0"
          onClick={onToggleRightSidebar}
          aria-label={rightSidebarCollapsed ? "Expand right sidebar" : "Collapse right sidebar"}
          aria-expanded={!rightSidebarCollapsed}
          title={rightSidebarCollapsed ? "Expand right sidebar" : "Collapse right sidebar"}
        >
          {rightSidebarCollapsed ? (
            <PanelRightOpen className="w-3.5 h-3.5" />
          ) : (
            <PanelRightClose className="w-3.5 h-3.5" />
          )}
        </Button>
      </div>
    </div>
  );
}
