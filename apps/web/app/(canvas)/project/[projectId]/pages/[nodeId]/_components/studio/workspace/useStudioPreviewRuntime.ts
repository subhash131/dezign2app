"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  findEnclosingSectionId,
  type HookItem,
  type PageSection,
  type StudioComponentNode,
  type StudioFrameNode,
  type UIEventItem,
} from "@workspace/canvas";
import type { BackendNode, Endpoint } from "@/types/canvas";
import type { StudioPreviewRuntimeContextValue } from "../bricks/brickRendererTypes";
import {
  applyPreviewStateUpdate,
  buildInitialPreviewState,
  executePreviewActionItem,
  getPreviewStateValue,
} from "./studioPreviewExecutor";

export interface UseStudioPreviewRuntimeParams {
  activeTargetNode: BackendNode;
  studioRoot: StudioFrameNode;
  sections: PageSection[];
  allNodes: BackendNode[];
  endpoints: (Endpoint & { nodeId: string })[];
  devicePreview: boolean;
  previewStateValues: Record<string, unknown>;
  setPreviewStateValues: React.Dispatch<React.SetStateAction<Record<string, unknown>>>;
  onNavigateRoute?: (href: string) => void;
}

export function useStudioPreviewRuntime({
  activeTargetNode,
  studioRoot,
  sections,
  allNodes,
  endpoints,
  devicePreview,
  previewStateValues,
  setPreviewStateValues,
  onNavigateRoute,
}: UseStudioPreviewRuntimeParams): StudioPreviewRuntimeContextValue {
  const [openOverlays, setOpenOverlays] = useState<Record<string, boolean>>({});

  const storeNodes = useMemo(
    () => allNodes.filter((n) => n.type === "state_store"),
    [allNodes],
  );

  const initialDefaults = useMemo(
    () =>
      buildInitialPreviewState({
        sections,
        pageNode: activeTargetNode,
        storeNodes,
      }),
    [sections, activeTargetNode, storeNodes],
  );

  const stateRef = useRef(previewStateValues);
  stateRef.current = previewStateValues;

  const prevTargetIdRef = useRef(activeTargetNode.id);
  const prevDevicePreviewRef = useRef(devicePreview);

  // Seed defaults on page switch, entering devicePreview, or when new fields are added
  useEffect(() => {
    const targetChanged = prevTargetIdRef.current !== activeTargetNode.id;
    const enteredDevicePreview = !prevDevicePreviewRef.current && devicePreview;
    prevTargetIdRef.current = activeTargetNode.id;
    prevDevicePreviewRef.current = devicePreview;

    if (targetChanged || enteredDevicePreview) {
      setOpenOverlays({});
      setPreviewStateValues(initialDefaults);
      return;
    }

    setPreviewStateValues((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const [k, v] of Object.entries(initialDefaults)) {
        if (!(k in next)) {
          next[k] = v;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [activeTargetNode.id, devicePreview, initialDefaults, setPreviewStateValues]);

  const getStateValue = useCallback(
    (stateName: string, storeName?: string) =>
      getPreviewStateValue(stateRef.current, stateName, storeName),
    [],
  );

  const setStateValue = useCallback(
    (
      stateName: string,
      valueOrUpdater: unknown | ((cur: unknown) => unknown),
      storeName?: string,
    ) => {
      setPreviewStateValues((prev) => {
        const next = applyPreviewStateUpdate(prev, stateName, valueOrUpdater, storeName);
        stateRef.current = next;
        return next;
      });
    },
    [setPreviewStateValues],
  );

  const setOverlayOpen = useCallback((overlayNodeId: string, open: boolean) => {
    setOpenOverlays((prev) =>
      prev[overlayNodeId] === open ? prev : { ...prev, [overlayNodeId]: open },
    );
  }, []);

  const debounceTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const lastThrottleAtRef = useRef<Record<string, number>>({});

  useEffect(() => {
    const timers = debounceTimersRef.current;
    return () => {
      Object.values(timers).forEach(clearTimeout);
    };
  }, []);

  const runActionItem = useCallback(
    (
      action: UIEventItem,
      sectionId?: string,
      eventPayload?: {
        value?: unknown;
        checked?: boolean;
        row?: unknown;
        extra?: Record<string, unknown>;
      },
    ) => {
      const exec = () => {
        void executePreviewActionItem({
          action,
          sectionId,
          studioRoot,
          sections,
          allNodes,
          endpoints,
          initialDefaults,
          getStateSnapshot: () => stateRef.current,
          setStateValue,
          eventPayload,
          onNavigateRoute,
        });
      };

      const timing = action.timingConfig;
      const effectDebounce =
        action.event === "effect" ? (action.effectConfig?.debounceMs ?? 0) : 0;
      const delayMs = timing?.delayMs ?? effectDebounce;
      if (timing?.mode === "debounce" || (!timing && effectDebounce > 0)) {
        const existing = debounceTimersRef.current[action.id];
        if (existing) clearTimeout(existing);
        debounceTimersRef.current[action.id] = setTimeout(exec, Math.max(0, delayMs));
        return;
      }
      if (timing?.mode === "throttle" && delayMs > 0) {
        const now = Date.now();
        const last = lastThrottleAtRef.current[action.id] ?? 0;
        if (now - last < Math.max(0, delayMs)) return;
        lastThrottleAtRef.current[action.id] = now;
      }
      exec();
    },
    [
      studioRoot,
      sections,
      allNodes,
      endpoints,
      initialDefaults,
      setStateValue,
      onNavigateRoute,
    ],
  );

  const findActionForNode = useCallback(
    (
      nodeId: string,
      actionId?: string,
      actionName?: string,
    ): { action: UIEventItem; sectionId?: string } | null => {
      const secId = findEnclosingSectionId(studioRoot, nodeId);
      const orderedSections = secId
        ? [
            ...sections.filter((s) => s.id === secId),
            ...sections.filter((s) => s.id !== secId),
          ]
        : sections;

      for (const sec of orderedSections) {
        for (const act of sec.actions || []) {
          if ((actionId && act.id === actionId) || (actionName && act.name === actionName)) {
            return { action: act, sectionId: sec.id };
          }
        }
      }

      const pageEvents: UIEventItem[] = Array.isArray(activeTargetNode.data?.events)
        ? (activeTargetNode.data.events as UIEventItem[])
        : [];
      for (const act of pageEvents) {
        if ((actionId && act.id === actionId) || (actionName && act.name === actionName)) {
          return { action: act, sectionId: secId ?? undefined };
        }
      }
      return null;
    },
    [studioRoot, sections, activeTargetNode.data?.events],
  );

  const triggerNodeEvent = useCallback(
    (
      node: StudioComponentNode | StudioFrameNode,
      eventName: string,
      eventPayload?: {
        value?: unknown;
        checked?: boolean;
        row?: unknown;
        extra?: Record<string, unknown>;
      },
    ) => {
      if (!devicePreview) return;

      const explicit = node.eventBindings?.[eventName];
      if (explicit) {
        if (explicit.targetKind === "setter" && explicit.setterStateName) {
          setStateValue(
            explicit.setterStateName,
            (cur: unknown) =>
              eventPayload?.value !== undefined
                ? eventPayload.value
                : typeof cur === "boolean"
                  ? !cur
                  : cur,
            explicit.setterStoreName,
          );
          return;
        }
        if (explicit.targetKind === "navigate" && explicit.navigateTo) {
          onNavigateRoute?.(explicit.navigateTo);
          return;
        }
        if (explicit.targetKind === "overlay" && explicit.overlayNodeId) {
          setOverlayOpen(explicit.overlayNodeId, true);
          return;
        }
        if (explicit.targetKind === "action" && (explicit.actionId || explicit.actionName)) {
          const found = findActionForNode(node.id, explicit.actionId, explicit.actionName);
          if (found) {
            runActionItem(found.action, found.sectionId, eventPayload);
          }
          return;
        }
      }

      // Legacy actionId fallback when triggerEvent matches eventName
      if (node.nodeType === "component" && (node.actionId || node.actionName)) {
        const expectedEv = node.triggerEvent || "click";
        if (expectedEv === eventName) {
          const found = findActionForNode(node.id, node.actionId, node.actionName);
          if (found) {
            runActionItem(found.action, found.sectionId, eventPayload);
          }
        }
      }
    },
    [
      devicePreview,
      findActionForNode,
      onNavigateRoute,
      runActionItem,
      setOverlayOpen,
      setStateValue,
    ],
  );

  const runActionItemRef = useRef(runActionItem);
  runActionItemRef.current = runActionItem;

  const sectionsRef = useRef(sections);
  sectionsRef.current = sections;

  const activeTargetNodeRef = useRef(activeTargetNode);
  activeTargetNodeRef.current = activeTargetNode;

  // Run mount / pageLoad / useEffect / interval / unmount lifecycle effects in Device Preview
  const prevWatchedSnapshotRef = useRef<Record<string, unknown> | null>(null);

  useEffect(() => {
    if (!devicePreview) {
      prevWatchedSnapshotRef.current = null;
      return;
    }

    const curSections = sectionsRef.current;
    const curTarget = activeTargetNodeRef.current;
    const pageEvents: UIEventItem[] = Array.isArray(curTarget.data?.events)
      ? (curTarget.data.events as UIEventItem[])
      : [];

    // 1. Mount & pageLoad actions
    for (const sec of curSections) {
      for (const act of sec.actions || []) {
        if (
          (act.event === "onMount" || act.event === "mount" || act.event === "pageLoad") &&
          act.mountConfig?.strategy !== "ssr"
        ) {
          runActionItemRef.current(act, sec.id);
        }
      }
      for (const h of sec.localHooks || []) {
        if (
          h.hookType === "useEffect" &&
          (h.effectTrigger === "mount" || !h.effectTrigger) &&
          Array.isArray(h.actionSteps) &&
          h.actionSteps.length > 0
        ) {
          runActionItemRef.current(
            { id: h.id, name: h.name, event: "mount", actionSteps: h.actionSteps },
            sec.id,
          );
        }
      }
    }

    for (const act of pageEvents) {
      if (
        (act.event === "onMount" || act.event === "mount" || act.event === "pageLoad") &&
        act.mountConfig?.strategy !== "ssr"
      ) {
        runActionItemRef.current(act);
      }
    }

    const pageLocalHooks: HookItem[] = Array.isArray(curTarget.data?.localHooks)
      ? (curTarget.data.localHooks as HookItem[])
      : [];
    for (const h of pageLocalHooks) {
      if (
        h.hookType === "useEffect" &&
        (h.effectTrigger === "mount" || !h.effectTrigger) &&
        Array.isArray(h.actionSteps) &&
        h.actionSteps.length > 0
      ) {
        runActionItemRef.current({
          id: h.id,
          name: h.name,
          event: "mount",
          actionSteps: h.actionSteps,
        });
      }
    }

    // 2. Interval actions
    const intervalTimers: ReturnType<typeof setInterval>[] = [];
    const registerInterval = (act: UIEventItem, secId?: string) => {
      if (act.event !== "interval") return;
      const ms = Math.max(250, act.intervalConfig?.intervalMs ?? 5000);
      intervalTimers.push(setInterval(() => runActionItemRef.current(act, secId), ms));
    };
    curSections.forEach((sec) =>
      (sec.actions || []).forEach((act) => registerInterval(act, sec.id)),
    );
    pageEvents.forEach((act) => registerInterval(act));

    // 3. Unmount cleanup
    return () => {
      intervalTimers.forEach(clearInterval);
      sectionsRef.current.forEach((sec) =>
        (sec.actions || []).forEach((act) => {
          if (act.event === "unmount") runActionItemRef.current(act, sec.id);
        }),
      );
      const latestPageEvents: UIEventItem[] = Array.isArray(
        activeTargetNodeRef.current.data?.events,
      )
        ? (activeTargetNodeRef.current.data.events as UIEventItem[])
        : [];
      latestPageEvents.forEach((act) => {
        if (act.event === "unmount") runActionItemRef.current(act);
      });
    };
  }, [devicePreview, activeTargetNode.id]);

  // Dependency-triggered effect actions & useEffect hooks in Device Preview
  useEffect(() => {
    if (!devicePreview) return;
    const prevSnap = prevWatchedSnapshotRef.current;
    prevWatchedSnapshotRef.current = previewStateValues;
    if (!prevSnap) return;

    const didAnyDepChange = (deps?: string[]) =>
      Boolean(
        deps &&
          deps.some((d) => prevSnap[d] !== previewStateValues[d]),
      );

    for (const sec of sectionsRef.current) {
      for (const act of sec.actions || []) {
        if (act.event === "effect" && didAnyDepChange(act.effectConfig?.dependencies)) {
          runActionItemRef.current(act, sec.id);
        }
      }
      for (const h of sec.localHooks || []) {
        if (
          h.hookType === "useEffect" &&
          h.effectTrigger === "deps" &&
          didAnyDepChange(h.deps) &&
          Array.isArray(h.actionSteps) &&
          h.actionSteps.length > 0
        ) {
          runActionItemRef.current(
            { id: h.id, name: h.name, event: "effect", actionSteps: h.actionSteps },
            sec.id,
          );
        }
      }
    }
  }, [devicePreview, previewStateValues]);

  return useMemo<StudioPreviewRuntimeContextValue>(
    () => ({
      devicePreview,
      stateValues: previewStateValues,
      getStateValue,
      setStateValue,
      openOverlays,
      setOverlayOpen,
      triggerNodeEvent,
      onNavigateRoute,
    }),
    [
      devicePreview,
      previewStateValues,
      getStateValue,
      setStateValue,
      openOverlays,
      setOverlayOpen,
      triggerNodeEvent,
      onNavigateRoute,
    ],
  );
}
