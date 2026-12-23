"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { StudioBreakpoint } from "@workspace/canvas";
import {
  DEFAULT_DEVICE_PRESET_BY_VIEWPORT,
  DeviceScrollMode,
  DeviceZoomMode,
  getDevicePresetById,
} from "../DevicePreviewFrame";

interface UseStudioPreviewStateParams {
  projectId: string;
  initialDarkMode?: boolean;
}

export function useStudioPreviewState({
  projectId,
  initialDarkMode,
}: UseStudioPreviewStateParams) {
  const [viewport, setViewport] = useState<StudioBreakpoint>("desktop");
  const [devicePreview, setDevicePreview] = useState(false);
  const [devicePresetByViewport, setDevicePresetByViewport] = useState<
    Record<StudioBreakpoint, string>
  >(DEFAULT_DEVICE_PRESET_BY_VIEWPORT);
  const [deviceLandscape, setDeviceLandscape] = useState(false);
  const [scrollMode, setScrollMode] = useState<DeviceScrollMode>("scrollable");
  const [showScrollbar, setShowScrollbar] = useState(true);
  const [deviceZoom, setDeviceZoom] = useState<DeviceZoomMode>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = sessionStorage.getItem(`studio_device_zoom_${projectId}`);
        if (saved === "fit") return "fit";
        if (saved === "1" || saved === "0.75" || saved === "0.5") {
          return Number(saved) as DeviceZoomMode;
        }
      } catch {
        // Ignore storage errors
      }
    }
    return "fit";
  });
  const [stageZoom, setStageZoom] = useState<number>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = sessionStorage.getItem(`studio_stage_zoom_${projectId}`);
        if (saved !== null) {
          const parsed = Number(saved);
          if (Number.isFinite(parsed) && parsed >= 0.4 && parsed <= 1.5) {
            return parsed;
          }
        }
      } catch {
        // Ignore storage errors
      }
    }
    return 1;
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      sessionStorage.setItem(`studio_device_zoom_${projectId}`, String(deviceZoom));
    } catch {
      // Ignore storage errors
    }
  }, [projectId, deviceZoom]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      sessionStorage.setItem(`studio_stage_zoom_${projectId}`, String(stageZoom));
    } catch {
      // Ignore storage errors
    }
  }, [projectId, stageZoom]);

  const [darkPreview, setDarkPreview] = useState(() => initialDarkMode ?? true);
  const hasManualDarkPreviewRef = useRef(false);
  const [motionReplayKey, setMotionReplayKey] = useState(0);
  const [previewStateValues, setPreviewStateValues] = useState<Record<string, unknown>>({});

  const activeDevicePreset = useMemo(
    () => getDevicePresetById(devicePresetByViewport[viewport]),
    [devicePresetByViewport, viewport],
  );

  return {
    viewport,
    setViewport,
    devicePreview,
    setDevicePreview,
    devicePresetByViewport,
    setDevicePresetByViewport,
    activeDevicePreset,
    deviceLandscape,
    setDeviceLandscape,
    scrollMode,
    setScrollMode,
    showScrollbar,
    setShowScrollbar,
    deviceZoom,
    setDeviceZoom,
    stageZoom,
    setStageZoom,
    darkPreview,
    setDarkPreview,
    hasManualDarkPreviewRef,
    motionReplayKey,
    setMotionReplayKey,
    previewStateValues,
    setPreviewStateValues,
  };
}
