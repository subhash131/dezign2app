"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useConvex, useQuery } from "convex/react";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import { isElectron, getElectronAPI } from "@/lib/electron";
import { compileMonorepo, CompiledFile } from "@/lib/compiler";
import {
  buildStudioDocsMap,
  mergeStudioDocumentsIntoNodes,
  type StudioDocumentRecord,
  type StudioNodeRowLike,
} from "@/lib/compiler/mergeStudioIntoNodes";
import {
  mergeLangGraphBundlesIntoNodes,
  type LangGraphBundleRecord,
} from "@/lib/compiler/mergeLangGraphIntoNodes";
import { useSimulationStore } from "@/lib/stores/simulationStore";
import { useDiskSyncStore } from "@/lib/stores/diskSyncStore";
import { useTestUsersStore } from "../../test-users/useTestUsersStore";
import { hydrateBackendElementsResult } from "../utils/hydrateProjectElements";
import { toast } from "sonner";

export type AutoSyncStatus = "idle" | "syncing" | "synced" | "error";

interface UseAutoDiskSyncProps {
  projectId: string;
  projectName?: string;
  outputDir: string;
  /** Scoped files for passive auto-save (written with cleanStale: false). */
  files: CompiledFile[];
  /** Whether the active route has finished hydrating its store slice. */
  ready?: boolean;
  enabled?: boolean;
}

function hashCompiledFiles(files: CompiledFile[], outputDir: string): string {
  // Fast FNV-1a 32-bit hash over outputDir + filenames + contents
  let h = 2166136261;
  const mix = (str: string) => {
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
  };
  mix(outputDir);
  mix("|");
  for (let i = 0; i < files.length; i++) {
    const f = files[i]!;
    mix(f.filename);
    mix(":");
    mix(f.content);
    mix("\0");
  }
  return `${files.length}_${(h >>> 0).toString(36)}`;
}

function formatMonorepoProjectName(rawName: string): string {
  const raw = (rawName || "Dezign2App").trim();
  return raw.toLowerCase().endsWith("monorepo") ? raw : `${raw} Monorepo`;
}

export function useAutoDiskSync({
  projectId,
  projectName = "Dezign2App",
  outputDir,
  files,
  ready = true,
  enabled = true,
}: UseAutoDiskSyncProps) {
  const inElectron = isElectron();
  const convex = useConvex();

  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem(`auto_sync_enabled_${projectId}`);
        if (saved !== null) {
          return saved === "true";
        }
      } catch (e) {}
    }
    return enabled;
  });

  const [syncStatus, setSyncStatus] = useState<AutoSyncStatus>("idle");
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastWrittenCount, setLastWrittenCount] = useState<number>(0);

  const pendingEntry = useDiskSyncStore(
    (s) => s.hardSyncPendingByProject[projectId],
  );
  const hardSyncPending = Boolean(pendingEntry?.pending);
  const hardSyncReason = pendingEntry?.reason;

  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isSyncingRef = useRef<boolean>(false);
  const pendingSyncRef = useRef<{
    files: CompiledFile[];
    cleanStale: boolean;
    isForce: boolean;
  } | null>(null);
  const lastSyncHashRef = useRef<string>("");
  const lastSeenRevisionRef = useRef<{ projectId: string; revision: number } | null>(
    null,
  );

  // Hydrate persisted pending-hard-sync badge when switching projects
  useEffect(() => {
    if (!projectId) return;
    useDiskSyncStore.getState().hydratePendingFromStorage(projectId);
    lastSeenRevisionRef.current = null;
  }, [projectId]);

  // Watch lightweight canvasRevision to detect out-of-band updates (e.g. MCP)
  const revisionData = useQuery(
    api.canvas.getCanvasRevision,
    projectId ? { projectId: projectId as Id<"projects"> } : "skip",
  );

  useEffect(() => {
    if (!projectId || revisionData?.revision === undefined) return;
    const rev = revisionData.revision;
    const prev = lastSeenRevisionRef.current;

    if (!prev || prev.projectId !== projectId) {
      lastSeenRevisionRef.current = { projectId, revision: rev };
      return;
    }

    if (rev > prev.revision) {
      lastSeenRevisionRef.current = { projectId, revision: rev };
      if (!useDiskSyncStore.getState().isWithinLocalMutationWindow(projectId)) {
        useDiskSyncStore.getState().markHardSyncPending(projectId, "mcp");
      }
    }
  }, [projectId, revisionData?.revision]);

  const toggleAutoSync = useCallback(
    (val: boolean) => {
      setAutoSyncEnabled(val);
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(`auto_sync_enabled_${projectId}`, String(val));
        } catch (e) {}
      }
    },
    [projectId],
  );

  // Core sync executor with atomic lock and configurable cleanStale
  const executeSync = useCallback(
    async (
      targetFiles: CompiledFile[],
      cleanStale: boolean = false,
      isForce: boolean = false,
    ): Promise<boolean> => {
      if (!inElectron || !outputDir || targetFiles.length === 0) return false;
      const electronApi = getElectronAPI();
      if (!electronApi?.fs?.writeProject) return false;

      if (isSyncingRef.current) {
        pendingSyncRef.current = { files: targetFiles, cleanStale, isForce };
        return false;
      }

      isSyncingRef.current = true;
      setSyncStatus("syncing");
      setSyncError(null);

      try {
        // Protect frontend page files from being overwritten during automatic background compilation sync
        // if they have been edited externally in another editor on disk (skipped when force re-syncing).
        let safeTargetFiles: CompiledFile[] = targetFiles;
        if (!isForce && electronApi.fs.readFile) {
          const readFile = electronApi.fs.readFile;
          const pageIndices: number[] = [];
          for (let i = 0; i < targetFiles.length; i++) {
            const filename = targetFiles[i]!.filename;
            if (
              (filename.endsWith("/page.tsx") || filename.endsWith("page.tsx")) &&
              !filename.includes("_components")
            ) {
              pageIndices.push(i);
            }
          }
          if (pageIndices.length > 0) {
            safeTargetFiles = [...targetFiles];
            const CONCURRENCY = 8;
            for (let start = 0; start < pageIndices.length; start += CONCURRENCY) {
              const batch = pageIndices.slice(start, start + CONCURRENCY);
              await Promise.all(
                batch.map(async (idx) => {
                  const file = targetFiles[idx]!;
                  try {
                    const diskCheck = await readFile(outputDir, file.filename);
                    if (
                      diskCheck?.success &&
                      typeof diskCheck.content === "string" &&
                      diskCheck.content.trim().length > 0 &&
                      diskCheck.content.trim() !== file.content.trim()
                    ) {
                      safeTargetFiles[idx] = { ...file, content: diskCheck.content };
                    }
                  } catch {}
                }),
              );
            }
          }
        }

        const result = await electronApi.fs.writeProject(
          outputDir,
          safeTargetFiles,
          { cleanStale },
        );
        if (result?.success) {
          setSyncStatus("synced");
          setLastSyncedAt(new Date());
          setLastWrittenCount(result.writtenCount ?? 0);
          return true;
        } else {
          setSyncStatus("error");
          setSyncError("File sync failed");
          return false;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setSyncStatus("error");
        setSyncError(msg);
        return false;
      } finally {
        isSyncingRef.current = false;
        // If files changed while sync was underway, execute trailing sync
        if (pendingSyncRef.current) {
          const next = pendingSyncRef.current;
          pendingSyncRef.current = null;
          void executeSync(next.files, next.cleanStale, next.isForce);
        }
      }
    },
    [inElectron, outputDir],
  );

  // On-demand Hard Sync: fetches complete view="all" + studio state from Convex,
  // compiles the entire monorepo across all pages, and syncs to disk with cleanStale: true.
  const forceSyncNow = useCallback(async () => {
    if (!inElectron || !outputDir || !projectId) return;

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    setSyncStatus("syncing");
    setSyncError(null);

    try {
      const pid = projectId as Id<"projects">;
      const [fullElements, dbStudioDocs, dbStudioNodes, lgBundlesByNodeId] =
        await Promise.all([
          convex.query(api.canvas.getBackendElements, {
            projectId: pid,
            view: "all",
          }),
          convex.query(api.canvas.getStudioDocumentsByProject, {
            projectId: pid,
          }),
          convex.query(api.canvas.getStudioNodesByProject, {
            projectId: pid,
          }),
          convex.query(api.langgraph.getLangGraphBundleByProject, {
            projectId: pid,
          }),
        ]);

      const fallbackTestCases = useSimulationStore.getState().testCases;
      const personas = useTestUsersStore.getState().personas;
      const hydrated = hydrateBackendElementsResult(
        fullElements,
        fallbackTestCases,
      );

      const docsMap = buildStudioDocsMap(
        dbStudioDocs as StudioDocumentRecord[] | undefined,
        dbStudioNodes as StudioNodeRowLike[] | undefined,
      );
      const studioMergedNodes =
        Object.keys(docsMap).length > 0
          ? mergeStudioDocumentsIntoNodes(hydrated.nodes, docsMap)
          : hydrated.nodes;
      const mergedNodes =
        lgBundlesByNodeId && Object.keys(lgBundlesByNodeId).length > 0
          ? mergeLangGraphBundlesIntoNodes(
              studioMergedNodes,
              lgBundlesByNodeId as Record<string, LangGraphBundleRecord>,
            )
          : studioMergedNodes;

      const fullCompiled = compileMonorepo(
        mergedNodes,
        hydrated.endpoints,
        hydrated.events,
        hydrated.edges,
        hydrated.testCases,
        formatMonorepoProjectName(projectName),
        personas,
      );

      lastSyncHashRef.current = hashCompiledFiles(files, outputDir);
      const ok = await executeSync(fullCompiled.files, true, true);
      if (ok) {
        useDiskSyncStore.getState().clearHardSyncPending(projectId);
        toast.success(
          `Hard sync complete (${fullCompiled.files.length} files across all pages)`,
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setSyncStatus("error");
      setSyncError(msg);
      toast.error("Hard sync failed", { description: msg });
    }
  }, [inElectron, outputDir, projectId, projectName, convex, files, executeSync]);

  // Passive scoped auto-save: writes only the active page's files with cleanStale: false
  useEffect(() => {
    if (!inElectron || !autoSyncEnabled || !ready || !outputDir || files.length === 0) {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      return;
    }

    const signature = hashCompiledFiles(files, outputDir);
    if (signature === lastSyncHashRef.current) {
      return;
    }

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      lastSyncHashRef.current = signature;
      void executeSync(files, false, false);
    }, 600);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [inElectron, autoSyncEnabled, ready, outputDir, files, executeSync]);

  return {
    syncStatus,
    lastSyncedAt,
    syncError,
    lastWrittenCount,
    autoSyncEnabled,
    setAutoSyncEnabled: toggleAutoSync,
    hardSyncPending,
    hardSyncReason,
    forceSyncNow,
  };
}
