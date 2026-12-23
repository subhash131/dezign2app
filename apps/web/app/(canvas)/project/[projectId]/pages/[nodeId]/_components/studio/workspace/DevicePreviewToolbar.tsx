"use client";

import React from "react";
import { StudioBreakpoint } from "@workspace/canvas";
import { Button } from "@workspace/ui/components/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { ArrowUpDown, Eye, EyeOff, Lock, RotateCw } from "lucide-react";
import {
  StudioDevicePreset,
  DeviceScrollMode,
  DeviceZoomMode,
  STUDIO_DEVICE_PRESETS,
  getDevicePresetById,
} from "../DevicePreviewFrame";

const DEVICE_ZOOM_OPTIONS: ReadonlyArray<{ value: DeviceZoomMode; label: string }> = [
  { value: "fit", label: "Fit" },
  { value: 0.5, label: "50%" },
  { value: 0.75, label: "75%" },
  { value: 1, label: "100%" },
];

export interface DevicePreviewToolbarProps {
  activeDevicePreset: StudioDevicePreset;
  deviceLandscape: boolean;
  onSelectDevicePreset: (preset: StudioDevicePreset) => void;
  onToggleDeviceLandscape: () => void;
  scrollMode: DeviceScrollMode;
  onScrollModeChange: (mode: DeviceScrollMode) => void;
  showScrollbar: boolean;
  onToggleShowScrollbar: () => void;
  deviceZoom: DeviceZoomMode;
  onDeviceZoomChange: (zoom: DeviceZoomMode) => void;
}

export function DevicePreviewToolbar({
  activeDevicePreset,
  deviceLandscape,
  onSelectDevicePreset,
  onToggleDeviceLandscape,
  scrollMode,
  onScrollModeChange,
  showScrollbar,
  onToggleShowScrollbar,
  deviceZoom,
  onDeviceZoomChange,
}: DevicePreviewToolbarProps) {
  return (
    <div className="px-3 py-1.5 border-b border-sidebar-border bg-muted/35 flex flex-wrap items-center justify-between gap-2 shrink-0 select-none">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={activeDevicePreset.id}
          onValueChange={(nextId) => {
            onSelectDevicePreset(getDevicePresetById(nextId));
          }}
        >
          <SelectTrigger size="sm" className="h-7 text-[11px] min-w-[175px] bg-background/80">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(["desktop", "tablet", "mobile"] as const).map((vpGroup: StudioBreakpoint) => (
              <SelectGroup key={vpGroup}>
                <SelectLabel className="text-[10px] uppercase tracking-wider">
                  {vpGroup}
                </SelectLabel>
                {STUDIO_DEVICE_PRESETS.filter((p) => p.viewport === vpGroup).map((p) => (
                  <SelectItem key={p.id} value={p.id} className="text-xs">
                    {p.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>

        {activeDevicePreset.rotatable && (
          <Button
            type="button"
            variant={deviceLandscape ? "secondary" : "ghost"}
            size="sm"
            className="h-7 px-2 text-[11px] gap-1"
            onClick={onToggleDeviceLandscape}
            title="Rotate device orientation (Portrait / Landscape)"
          >
            <RotateCw className="w-3 h-3" />
            <span>{deviceLandscape ? "Landscape" : "Portrait"}</span>
          </Button>
        )}

        <div className="h-4 w-px bg-border" />

        <div className="flex items-center bg-background/70 border border-border rounded-md p-0.5">
          <button
            type="button"
            onClick={() => onScrollModeChange("scrollable")}
            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer transition-colors ${
              scrollMode === "scrollable"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <ArrowUpDown className="w-3 h-3" />
            <span>Scrollable</span>
          </button>
          <button
            type="button"
            onClick={() => onScrollModeChange("fixed")}
            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer transition-colors ${
              scrollMode === "fixed"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Lock className="w-3 h-3" />
            <span>Fold Only</span>
          </button>
        </div>

        {scrollMode === "scrollable" && (
          <Button
            type="button"
            variant={showScrollbar ? "secondary" : "ghost"}
            size="sm"
            className="h-7 px-2 text-[11px] gap-1"
            onClick={onToggleShowScrollbar}
          >
            {showScrollbar ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
            <span>Scrollbar</span>
          </Button>
        )}
      </div>

      <div className="flex items-center gap-1 bg-background/70 border border-border rounded-md p-0.5">
        {DEVICE_ZOOM_OPTIONS.map((z) => (
          <button
            key={String(z.value)}
            type="button"
            onClick={() => onDeviceZoomChange(z.value)}
            className={`px-2 py-0.5 rounded text-[11px] font-mono cursor-pointer transition-colors ${
              deviceZoom === z.value
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {z.label}
          </button>
        ))}
      </div>
    </div>
  );
}
