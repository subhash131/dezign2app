"use client";

import React from "react";
import {
  Terminal as TerminalIcon,
  ChevronUp,
  RefreshCw,
  FolderSync,
  AlertTriangle,
} from "lucide-react";
import { usePathname } from "next/navigation";
import type { AutoSyncStatus } from "../hooks/useAutoDiskSync";
import type { HardSyncPendingReason } from "@/lib/stores/diskSyncStore";

interface TerminalDockButtonProps {
  isOpen: boolean;
  onToggleOpen: () => void;
  sessionCount: number;
  hasRunningSession: boolean;
  outputDir?: string;
  inElectron?: boolean;
  syncStatus?: AutoSyncStatus;
  lastSyncedAt?: Date | null;
  hardSyncPending?: boolean;
  hardSyncReason?: HardSyncPendingReason;
  onForceSync?: () => void;
}

export function TerminalDockButton({
  isOpen,
  onToggleOpen,
  sessionCount,
  hasRunningSession,
  outputDir,
  inElectron = false,
  syncStatus = "idle",
  lastSyncedAt,
  hardSyncPending = false,
  hardSyncReason,
  onForceSync,
}: TerminalDockButtonProps) {
  const pathname = usePathname();
  const isCompiler = pathname?.includes("/compiler");

  if (isOpen || isCompiler) return null;

  const formattedSyncTime = lastSyncedAt
    ? lastSyncedAt.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : null;

  return (
    <div className="h-8 bg-sidebar/95 backdrop-blur-md border-t border-sidebar-border w-full px-4 flex items-center justify-between text-xs font-mono text-sidebar-foreground select-none shadow-md z-30 shrink-0 pointer-events-auto">
      <div
        onClick={onToggleOpen}
        className="flex items-center gap-2 cursor-pointer hover:opacity-90 transition-opacity"
      >
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-sidebar-accent/80 hover:bg-sidebar-accent border border-sidebar-border text-sidebar-foreground transition-colors shadow-sm">
          <TerminalIcon
            className={`w-3.5 h-3.5 ${
              hasRunningSession ? "text-emerald-400" : "text-sky-400"
            }`}
          />
          <span className="font-semibold text-xs">Terminal</span>
          {sessionCount > 0 && (
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-sidebar text-sidebar-foreground border border-sidebar-border font-mono">
              {sessionCount}
            </span>
          )}
          {hasRunningSession && (
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 text-muted-foreground text-xs">
        {inElectron && outputDir && onForceSync && (
          <button
            type="button"
            onClick={onForceSync}
            disabled={syncStatus === "syncing"}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
              hardSyncPending && syncStatus !== "syncing"
                ? "bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/50 text-amber-500 dark:text-amber-300"
                : "bg-sidebar-accent/70 hover:bg-sidebar-accent border-sidebar-border text-sidebar-foreground"
            }`}
            title={
              syncStatus === "syncing"
                ? "Hard syncing all pages to disk..."
                : hardSyncPending
                  ? `${hardSyncReason === "mcp" ? "Updated via MCP" : hardSyncReason === "ai" ? "Updated via AI Architect" : "Project updated"} — click to Hard Sync all pages to disk.`
                  : syncStatus === "synced"
                    ? `Scoped auto-save active (last synced ${formattedSyncTime || "just now"}). Click to Hard Sync all pages.`
                    : syncStatus === "error"
                      ? "Sync error occurred. Click to Hard Sync."
                      : "Click to Hard Sync all pages to disk."
            }
          >
            {syncStatus === "syncing" ? (
              <>
                <RefreshCw className="w-3 h-3 text-sky-400 animate-spin" />
                <span>Syncing...</span>
              </>
            ) : hardSyncPending ? (
              <>
                <span
                  data-testid="hard-sync-pending-indicator"
                  className="w-2 h-2 rounded-full bg-amber-400 animate-pulse shrink-0"
                />
                <FolderSync className="w-3 h-3 text-amber-400" />
                <span>Hard Sync</span>
              </>
            ) : syncStatus === "error" ? (
              <>
                <AlertTriangle className="w-3 h-3 text-amber-400" />
                <span>Hard Sync</span>
              </>
            ) : (
              <>
                <FolderSync
                  className={`w-3 h-3 ${
                    syncStatus === "synced" ? "text-emerald-400" : "text-muted-foreground"
                  }`}
                />
                <span>Hard Sync</span>
              </>
            )}
          </button>
        )}

        {outputDir && (
          <span className="truncate max-w-[260px] text-muted-foreground/70 hidden sm:inline font-mono text-[11px]">
            {outputDir}
          </span>
        )}
        <button
          type="button"
          onClick={onToggleOpen}
          title="Toggle Terminal (Ctrl+J)"
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-md hover:bg-sidebar-accent text-muted-foreground hover:text-sidebar-foreground transition-colors"
        >
          <ChevronUp className="w-3.5 h-3.5" />
          <span>Toggle Terminal</span>
          <kbd className="hidden sm:inline-flex items-center px-1 py-0.2 text-[10px] font-mono rounded bg-sidebar border border-sidebar-border text-muted-foreground/80">
            Ctrl+J
          </kbd>
        </button>
      </div>
    </div>
  );
}
