"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { isElectron, getElectronAPI } from "@/lib/electron";
import { CompiledFile } from "@/lib/compiler";

export type AutoSyncStatus = "idle" | "syncing" | "synced" | "error";

interface UseAutoDiskSyncProps {
  projectId: string;
  outputDir: string;
  files: CompiledFile[];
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

export function useAutoDiskSync({
  projectId,
  outputDir,
  files,
  enabled = true,
}: UseAutoDiskSyncProps) {
  const inElectron = isElectron();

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

  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isSyncingRef = useRef<boolean>(false);
  const pendingFilesRef = useRef<CompiledFile[] | null>(null);
  const lastSyncHashRef = useRef<string>("");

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

  // Core sync executor with atomic lock and clean stale support
  const executeSync = useCallback(
    async (targetFiles: CompiledFile[], cleanStale: boolean = true, isForce: boolean = false) => {
      if (!inElectron || !outputDir || targetFiles.length === 0) return;
      const api = getElectronAPI();
      if (!api?.fs?.writeProject) return;

      if (isSyncingRef.current) {
        pendingFilesRef.current = targetFiles;
        return;
      }

      isSyncingRef.current = true;
      setSyncStatus("syncing");
      setSyncError(null);

      try {
        // Protect frontend page files from being overwritten during automatic background compilation sync
        // if they have been edited externally in another editor on disk (skipped when force re-syncing).
        let safeTargetFiles: CompiledFile[] = targetFiles;
        if (!isForce && api.fs.readFile) {
          const readFile = api.fs.readFile;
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

        const result = await api.fs.writeProject(outputDir, safeTargetFiles, { cleanStale });
        if (result?.success) {
          setSyncStatus("synced");
          setLastSyncedAt(new Date());
          setLastWrittenCount(result.writtenCount ?? 0);
        } else {
          setSyncStatus("error");
          setSyncError("File sync failed");
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setSyncStatus("error");
        setSyncError(msg);
      } finally {
        isSyncingRef.current = false;
        // If files changed while sync was underway, execute trailing sync
        if (pendingFilesRef.current) {
          const next = pendingFilesRef.current;
          pendingFilesRef.current = null;
          executeSync(next, cleanStale);
        }
      }
    },
    [inElectron, outputDir],
  );

  // Manual immediate sync trigger
  const forceSyncNow = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    lastSyncHashRef.current = hashCompiledFiles(files, outputDir);
    return executeSync(files, true, true);
  }, [executeSync, files, outputDir]);

  // Reactive debounced auto-sync whenever compiled file contents or outputDir change
  useEffect(() => {
    if (!inElectron || !autoSyncEnabled || !outputDir || files.length === 0) {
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
      executeSync(files, true);
    }, 600);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [inElectron, autoSyncEnabled, outputDir, files, executeSync]);

  return {
    syncStatus,
    lastSyncedAt,
    syncError,
    lastWrittenCount,
    autoSyncEnabled,
    setAutoSyncEnabled: toggleAutoSync,
    forceSyncNow,
  };
}
