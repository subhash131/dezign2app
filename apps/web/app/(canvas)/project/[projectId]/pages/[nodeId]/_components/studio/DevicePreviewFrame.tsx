"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpToLine,
  Battery,
  ChevronDown,
  ChevronUp,
  Globe,
  Lock,
  Plus,
  RotateCw,
  Wifi,
} from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";
import { PortalContainerProvider } from "@workspace/ui/components/portal-container";
import type { StudioViewport } from "./StudioCanvasBoard";
import { StudioOverlayPortalContext } from "./bricks/brickRendererTypes";

export type DeviceScrollMode = "scrollable" | "fixed";
export type DeviceZoomMode = "fit" | 1 | 0.75 | 0.5;

export interface StudioDevicePreset {
  id: string;
  viewport: StudioViewport;
  label: string;
  width: number;
  height: number;
  rotatable: boolean;
}

export const STUDIO_DEVICE_PRESETS: StudioDevicePreset[] = [
  {
    id: "laptop-1280",
    viewport: "desktop",
    label: "Laptop · 1280×720",
    width: 1280,
    height: 720,
    rotatable: false,
  },
  {
    id: "desktop-1440",
    viewport: "desktop",
    label: "Desktop · 1440×900",
    width: 1440,
    height: 900,
    rotatable: false,
  },
  {
    id: "compact-1024",
    viewport: "desktop",
    label: "Small Desktop · 1024×640",
    width: 1024,
    height: 640,
    rotatable: false,
  },
  {
    id: "ipad-mini",
    viewport: "tablet",
    label: "iPad Mini · 768×1024",
    width: 768,
    height: 1024,
    rotatable: true,
  },
  {
    id: "ipad-air",
    viewport: "tablet",
    label: "iPad Air · 820×1180",
    width: 820,
    height: 1180,
    rotatable: true,
  },
  {
    id: "iphone-15",
    viewport: "mobile",
    label: "iPhone 15 · 390×844",
    width: 390,
    height: 844,
    rotatable: true,
  },
  {
    id: "iphone-se",
    viewport: "mobile",
    label: "iPhone SE · 375×667",
    width: 375,
    height: 667,
    rotatable: true,
  },
  {
    id: "pixel-8",
    viewport: "mobile",
    label: "Pixel 8 · 412×915",
    width: 412,
    height: 915,
    rotatable: true,
  },
];

export const DEFAULT_DEVICE_PRESET_BY_VIEWPORT: Record<StudioViewport, string> = {
  desktop: "laptop-1280",
  tablet: "ipad-mini",
  mobile: "iphone-15",
};

export function getDevicePresetById(id: string): StudioDevicePreset {
  return (
    STUDIO_DEVICE_PRESETS.find((preset) => preset.id === id) ??
    STUDIO_DEVICE_PRESETS[0]!
  );
}

interface DevicePreviewFrameProps {
  viewport: StudioViewport;
  preset: StudioDevicePreset;
  landscape: boolean;
  scrollMode: DeviceScrollMode;
  showScrollbar: boolean;
  zoom: DeviceZoomMode;
  stageSize: { width: number; height: number };
  darkPreview: boolean;
  themeStyle?: React.CSSProperties;
  pageTitle: string;
  pageUrl: string;
  onReplayMotion?: () => void;
  children: React.ReactNode;
}

export function DevicePreviewFrame({
  viewport,
  preset,
  landscape,
  scrollMode,
  showScrollbar,
  zoom,
  stageSize,
  darkPreview,
  themeStyle,
  pageTitle,
  pageUrl,
  onReplayMotion,
  children,
}: DevicePreviewFrameProps) {
  const viewportScrollRef = useRef<HTMLDivElement | null>(null);
  const contentMeasureRef = useRef<HTMLDivElement | null>(null);
  const [overlayPortalEl, setOverlayPortalEl] = useState<HTMLDivElement | null>(null);
  const [scrollStats, setScrollStats] = useState({
    scrollTop: 0,
    scrollHeight: 0,
    clientHeight: 0,
  });

  const isLandscape = preset.rotatable && landscape;
  const viewWidth = isLandscape ? preset.height : preset.width;
  const viewHeight = isLandscape ? preset.width : preset.height;

  // Calculate bezel + browser chrome dimensions so outer frame scales cleanly
  const bezelPaddingX = viewport === "desktop" ? 3 : viewport === "tablet" ? 14 : 12;
  const bezelPaddingTop = viewport === "desktop" ? 3 : viewport === "tablet" ? 14 : 12;
  const bezelPaddingBottom = viewport === "desktop" ? 11 : viewport === "tablet" ? 14 : 12;

  const browserChromeHeight =
    viewport === "desktop"
      ? 72 // Tab bar (34px) + Address bar (38px)
      : viewport === "tablet"
        ? 60 // Status bar (22px) + Compact browser bar (38px)
        : isLandscape
          ? 60 // Compact status (22px) + URL bar (38px)
          : 72; // Dynamic Island status bar (34px) + URL bar (38px)

  const homeIndicatorHeight = viewport === "mobile" ? 18 : 0;

  const outerWidth = viewWidth + bezelPaddingX * 2;
  const outerHeight =
    viewHeight +
    browserChromeHeight +
    homeIndicatorHeight +
    bezelPaddingTop +
    bezelPaddingBottom;

  const scale =
    zoom === "fit"
      ? stageSize.width > 0 && stageSize.height > 0
        ? Math.min(
            1,
            Math.max(
              0.25,
              Math.min(
                (stageSize.width - 48) / outerWidth,
                (stageSize.height - 96) / outerHeight,
              ),
            ),
          )
        : 1
      : zoom;

  const syncScrollMetrics = useCallback(() => {
    const el = viewportScrollRef.current;
    if (!el) return;
    setScrollStats({
      scrollTop: Math.round(el.scrollTop),
      scrollHeight: Math.round(el.scrollHeight),
      clientHeight: Math.round(el.clientHeight),
    });
  }, []);

  // Reset scroll to top when locked to fixed view, and keep metrics synced
  useEffect(() => {
    const el = viewportScrollRef.current;
    if (!el) return;
    if (scrollMode === "fixed") {
      el.scrollTop = 0;
    }
    syncScrollMetrics();
  }, [scrollMode, viewWidth, viewHeight, syncScrollMetrics]);

  // Observe content height changes (e.g. bricks added/removed/resized)
  useEffect(() => {
    const contentEl = contentMeasureRef.current;
    if (!contentEl || typeof ResizeObserver === "undefined") {
      syncScrollMetrics();
      return;
    }
    const observer = new ResizeObserver(() => {
      syncScrollMetrics();
    });
    observer.observe(contentEl);
    syncScrollMetrics();
    return () => observer.disconnect();
  }, [syncScrollMetrics, children]);

  const maxScroll = Math.max(0, scrollStats.scrollHeight - scrollStats.clientHeight);
  const overflowPx = Math.max(0, scrollStats.scrollHeight - viewHeight);

  const handleScrollBy = (deltaY: number) => {
    const el = viewportScrollRef.current;
    if (!el || scrollMode !== "scrollable") return;
    el.scrollBy({ top: deltaY, behavior: "smooth" });
  };

  const handleScrollToTop = () => {
    const el = viewportScrollRef.current;
    if (!el) return;
    el.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="flex flex-col items-center gap-3">
      {/* Scaled Device + Browser Frame */}
      <div
        className="relative shrink-0 transition-[width,height] duration-150"
        style={{
          width: Math.round(outerWidth * scale),
          height: Math.round(outerHeight * scale),
        }}
      >
        <div
          className={cn(
            "origin-top-left transition-transform duration-150 select-none relative",
            viewport === "desktop" &&
              "rounded-xl border-[3px] border-zinc-700/90 bg-zinc-900 shadow-2xl overflow-hidden",
            viewport === "tablet" &&
              "rounded-[28px] border-[3px] border-zinc-700 bg-zinc-900 shadow-2xl",
            viewport === "mobile" &&
              "rounded-[40px] border-[3px] border-zinc-700 bg-zinc-950 shadow-2xl",
          )}
          style={{
            width: outerWidth,
            height: outerHeight,
            transform: `scale(${scale})`,
            paddingLeft: bezelPaddingX,
            paddingRight: bezelPaddingX,
            paddingTop: bezelPaddingTop,
            paddingBottom: bezelPaddingBottom,
          }}
        >
          {/* Mobile Side Hardware Buttons */}
          {viewport === "mobile" && !isLandscape && (
            <>
              <div className="absolute -left-[5px] top-24 w-[3px] h-8 rounded-l bg-zinc-600" />
              <div className="absolute -left-[5px] top-36 w-[3px] h-12 rounded-l bg-zinc-600" />
              <div className="absolute -left-[5px] top-52 w-[3px] h-12 rounded-l bg-zinc-600" />
              <div className="absolute -right-[5px] top-32 w-[3px] h-16 rounded-r bg-zinc-600" />
            </>
          )}

          {/* Tablet Front Camera Dot */}
          {viewport === "tablet" && (
            <div className="absolute top-[5px] left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-zinc-600" />
          )}

          {/* Inner Screen Surface */}
          <div
            className={cn(
              "flex flex-col overflow-hidden w-full h-full",
              viewport === "desktop" && "rounded-[9px] bg-zinc-950",
              viewport === "tablet" && "rounded-[18px] border border-zinc-800 bg-zinc-950",
              viewport === "mobile" && "rounded-[30px] border border-zinc-800 bg-zinc-950",
            )}
          >
            {/* Browser & Device Chrome Outline */}
            {viewport === "desktop" ? (
              <div className="shrink-0 bg-zinc-900 border-b border-zinc-800 text-zinc-200">
                {/* Browser Tab Strip */}
                <div className="h-[34px] px-3 flex items-center justify-between bg-zinc-950/70 border-b border-zinc-800/80">
                  <div className="flex items-center gap-3 min-w-0">
                    {/* macOS Traffic Lights */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#ff5f57]" />
                      <span className="w-2.5 h-2.5 rounded-full bg-[#febc2e]" />
                      <span className="w-2.5 h-2.5 rounded-full bg-[#28c840]" />
                    </div>
                    {/* Active Browser Tab */}
                    <div className="flex items-center gap-2 px-3 py-1 rounded-t-md bg-zinc-900 border border-b-0 border-zinc-800 text-[11px] font-medium max-w-[220px]">
                      <Globe className="w-3 h-3 text-sky-400 shrink-0" />
                      <span className="truncate">{pageTitle}</span>
                    </div>
                    <Plus className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  </div>
                  <span className="text-[10px] font-mono text-zinc-500">
                    {viewWidth} × {viewHeight}
                  </span>
                </div>

                {/* Browser Navigation & Address Bar */}
                <div className="h-[38px] px-3 flex items-center gap-2 bg-zinc-900">
                  <div className="flex items-center gap-1 text-zinc-500 shrink-0">
                    <span className="p-1 rounded hover:bg-zinc-800/60">
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </span>
                    <span className="p-1 rounded hover:bg-zinc-800/60">
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                    <button
                      type="button"
                      onClick={onReplayMotion}
                      title="Reload / replay page motion"
                      className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer transition-colors"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* URL Bar */}
                  <div className="flex-1 min-w-0 h-6 px-2.5 rounded-full bg-zinc-950/90 border border-zinc-800 flex items-center gap-1.5 text-[11px] text-zinc-300 font-mono">
                    <Lock className="w-3 h-3 text-emerald-400 shrink-0" />
                    <span className="truncate">{pageUrl}</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="shrink-0 bg-zinc-900 border-b border-zinc-800 text-zinc-200">
                {/* Mobile/Tablet Status Bar */}
                <div
                  className={cn(
                    "px-5 flex items-center justify-between text-[11px] font-semibold text-zinc-200 relative",
                    viewport === "mobile" && !isLandscape ? "h-[34px]" : "h-[22px]",
                  )}
                >
                  <span>9:41</span>
                  {viewport === "mobile" && !isLandscape && (
                    <div className="absolute left-1/2 -translate-x-1/2 top-1.5 w-24 h-5 rounded-full bg-black border border-zinc-800/80 flex items-center justify-end pr-2">
                      <span className="w-2 h-2 rounded-full bg-zinc-800" />
                    </div>
                  )}
                  <div className="flex items-center gap-1.5 text-zinc-300">
                    <Wifi className="w-3 h-3" />
                    <Battery className="w-3.5 h-3.5" />
                  </div>
                </div>

                {/* Mobile/Tablet Browser Address Bar */}
                <div className="h-[38px] px-2.5 flex items-center gap-1.5 bg-zinc-900">
                  {viewport === "tablet" && (
                    <div className="flex items-center gap-0.5 text-zinc-500 shrink-0">
                      <span className="p-1">
                        <ArrowLeft className="w-3 h-3" />
                      </span>
                      <span className="p-1">
                        <ArrowRight className="w-3 h-3" />
                      </span>
                    </div>
                  )}
                  <div className="flex-1 min-w-0 h-6 px-2.5 rounded-full bg-zinc-950/90 border border-zinc-800 flex items-center gap-1.5 text-[11px] text-zinc-300 font-mono">
                    <Lock className="w-2.5 h-2.5 text-emerald-400 shrink-0" />
                    <span className="truncate">{pageUrl}</span>
                  </div>
                  <button
                    type="button"
                    onClick={onReplayMotion}
                    title="Reload / replay page motion"
                    className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer shrink-0 transition-colors"
                  >
                    <RotateCw className="w-3 h-3" />
                  </button>
                </div>
              </div>
            )}

            {/* Clipped Device Viewport (shows only what fits in view, scrollable if enabled) */}
            <div className="relative" style={{ width: viewWidth, height: viewHeight }}>
              <div
                ref={viewportScrollRef}
                data-device-viewport-clip="true"
                onScroll={syncScrollMetrics}
                className={cn(
                  "w-full h-full relative flex flex-col",
                  darkPreview
                    ? "dark bg-background text-foreground"
                    : themeStyle
                      ? "bg-background text-foreground"
                      : "bg-white text-zinc-900",
                  scrollMode === "scrollable"
                    ? showScrollbar
                      ? "overflow-y-auto overflow-x-hidden [scrollbar-width:thin]"
                      : "overflow-y-auto overflow-x-hidden [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
                    : "overflow-hidden",
                )}
                style={themeStyle}
              >
                <div
                  ref={contentMeasureRef}
                  className="w-full grow flex flex-col shrink-0"
                  style={{ minHeight: `${viewHeight}px` }}
                >
                  <PortalContainerProvider container={overlayPortalEl}>
                    <StudioOverlayPortalContext.Provider value={overlayPortalEl}>
                      {children}
                    </StudioOverlayPortalContext.Provider>
                  </PortalContainerProvider>
                </div>
              </div>

              <div
                ref={setOverlayPortalEl}
                data-testid="device-preview-overlay-portal"
                className={cn(
                  "pointer-events-none absolute inset-0 z-50 overflow-hidden",
                  darkPreview ? "dark" : undefined,
                )}
                style={themeStyle}
              />

              {/* Above-the-fold overflow hint when locked */}
              {scrollMode === "fixed" && overflowPx > 0 && (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-black/55 to-transparent flex items-end justify-center pb-1">
                  <span className="px-2 py-0.5 rounded-full bg-zinc-950/85 border border-zinc-700 text-[10px] font-mono text-zinc-200 shadow">
                    Clipped at {viewHeight}px · +{overflowPx}px below view
                  </span>
                </div>
              )}
            </div>

            {/* Mobile Home Indicator */}
            {viewport === "mobile" && (
              <div className="h-[18px] shrink-0 bg-zinc-950 flex items-center justify-center">
                <div className="w-28 h-1 rounded-full bg-zinc-600" />
              </div>
            )}
          </div>

          {/* Desktop Monitor Chin Accent */}
          {viewport === "desktop" && (
            <div className="h-[8px] bg-zinc-900 border-t border-zinc-800 flex items-center justify-center">
              <div className="w-8 h-0.5 rounded-full bg-zinc-700" />
            </div>
          )}
        </div>
      </div>

      {/* Crisp Unscaled Viewport & Scroll Controls Bar */}
      <div className="flex flex-wrap items-center justify-center gap-2 px-3 py-1.5 rounded-full border border-border bg-background/90 backdrop-blur-sm shadow-sm text-[11px] text-muted-foreground select-none">
        <span className="font-mono font-medium text-foreground">
          {viewWidth} × {viewHeight}px
        </span>
        {preset.rotatable && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted">
            {isLandscape ? "Landscape" : "Portrait"}
          </span>
        )}
        <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted font-mono">
          {Math.round(scale * 100)}%
        </span>

        <div className="h-3 w-px bg-border" />

        {scrollMode === "scrollable" ? (
          <div className="flex items-center gap-1.5">
            <span className="font-mono">
              {maxScroll > 0
                ? `Scroll: ${scrollStats.scrollTop} / ${maxScroll}px`
                : "Fits in view (no overflow)"}
            </span>
            {maxScroll > 0 && (
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => handleScrollBy(-Math.round(viewHeight * 0.8))}
                  disabled={scrollStats.scrollTop <= 0}
                  title="Scroll up"
                  className="p-1 rounded hover:bg-muted disabled:opacity-35 cursor-pointer disabled:cursor-default"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleScrollBy(Math.round(viewHeight * 0.8))}
                  disabled={scrollStats.scrollTop >= maxScroll}
                  title="Scroll down"
                  className="p-1 rounded hover:bg-muted disabled:opacity-35 cursor-pointer disabled:cursor-default"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
                {scrollStats.scrollTop > 0 && (
                  <button
                    type="button"
                    onClick={handleScrollToTop}
                    title="Scroll back to top"
                    className="flex items-center gap-0.5 px-1.5 py-0.5 rounded hover:bg-muted text-foreground cursor-pointer"
                  >
                    <ArrowUpToLine className="w-3 h-3" />
                    <span>Top</span>
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <span className="font-mono">
            Fold only (scroll locked)
            {overflowPx > 0 ? ` · +${overflowPx}px hidden` : ""}
          </span>
        )}
      </div>
    </div>
  );
}
