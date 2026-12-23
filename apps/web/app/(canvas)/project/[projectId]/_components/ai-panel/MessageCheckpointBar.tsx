"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronRight, RotateCcw, RotateCw } from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { Spinner } from "@workspace/ui/components/spinner";
import type { BaseAiCheckpoint } from "./types";

interface MessageCheckpointBarProps {
  checkpoint: BaseAiCheckpoint;
  isLatestActive: boolean;
  isNextRedo?: boolean;
  isReverting: boolean;
  isRedoing?: boolean;
  isDisabled: boolean;
  onRevert: () => void;
  onRedo?: () => void;
  scopeLabel?: "canvas" | "studio";
}

export function MessageCheckpointBar({
  checkpoint,
  isLatestActive,
  isNextRedo = false,
  isReverting,
  isRedoing = false,
  isDisabled,
  onRevert,
  onRedo,
  scopeLabel = "canvas",
}: MessageCheckpointBarProps) {
  const [showDiff, setShowDiff] = useState(false);
  const s = checkpoint.changeSummary;
  const stats: Array<{ label: string; className: string }> = [];
  if (s.nodesAdded > 0) {
    stats.push({
      label: `+${s.nodesAdded} ${s.nodesAdded === 1 ? "node" : "nodes"}`,
      className: "text-emerald-600 dark:text-emerald-400",
    });
  }
  if (s.nodesModified > 0) {
    stats.push({
      label: `~${s.nodesModified} modified`,
      className: "text-amber-600 dark:text-amber-400",
    });
  }
  if (s.nodesDeleted > 0) {
    stats.push({
      label: `-${s.nodesDeleted} deleted`,
      className: "text-rose-600 dark:text-rose-400",
    });
  }
  if (s.edgesAdded > 0) {
    stats.push({
      label: `+${s.edgesAdded} ${s.edgesAdded === 1 ? "edge" : "edges"}`,
      className: "text-sky-600 dark:text-sky-400",
    });
  }
  if (s.edgesDeleted > 0) {
    stats.push({
      label: `-${s.edgesDeleted} ${s.edgesDeleted === 1 ? "edge" : "edges"}`,
      className: "text-rose-500 dark:text-rose-400",
    });
  }
  if (s.endpointsChanged > 0) {
    stats.push({
      label: `~${s.endpointsChanged} ${s.endpointsChanged === 1 ? "endpoint" : "endpoints"}`,
      className: "text-blue-600 dark:text-blue-400",
    });
  }
  if (s.eventsChanged > 0) {
    stats.push({
      label: `~${s.eventsChanged} ${s.eventsChanged === 1 ? "event" : "events"}`,
      className: "text-orange-600 dark:text-orange-400",
    });
  }
  if (s.identityProvidersChanged > 0) {
    stats.push({
      label: `~${s.identityProvidersChanged} auth`,
      className: "text-emerald-600 dark:text-emerald-400",
    });
  }
  if (s.testCasesChanged > 0) {
    stats.push({
      label: `~${s.testCasesChanged} ${s.testCasesChanged === 1 ? "test" : "tests"}`,
      className: "text-violet-600 dark:text-violet-400",
    });
  }
  if ((s.studioChanged ?? 0) > 0) {
    stats.push({
      label: `~${s.studioChanged} studio`,
      className: "text-fuchsia-600 dark:text-fuchsia-400",
    });
  }

  const changedPreview = checkpoint.changedNodes.slice(0, 3);
  const extraCount = Math.max(0, checkpoint.changedNodes.length - changedPreview.length);
  const isReverted = checkpoint.revertedAt !== undefined;
  const changeDetails = (checkpoint.changeDetails ?? [])
    .map((detail) => ({
      ...detail,
      entries: detail.entries.filter((entry) => entry.path !== "position"),
    }))
    .filter((detail) => detail.entries.length > 0);
  const hasDiffContent =
    changeDetails.length > 0 || checkpoint.changedNodes.length > 0;

  return (
    <div className="rounded-lg border border-sidebar-border/70 bg-sidebar-accent/25 overflow-hidden text-[10px]">
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          {stats.map((st, i) => (
            <span key={i} className={`font-mono font-medium ${st.className}`}>
              {st.label}
            </span>
          ))}
          {changedPreview.length > 0 && (
            <span
              className="text-muted-foreground truncate max-w-[190px]"
              title={checkpoint.changedNodes
                .map((n) => `${n.label} (${n.action})`)
                .join(", ")}
            >
              · {changedPreview.map((n) => n.label).join(", ")}
              {extraCount > 0 ? ` +${extraCount}` : ""}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {hasDiffContent && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setShowDiff((prev) => !prev)}
              className="h-5 px-1.5 text-[10px] text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent gap-0.5 rounded-md"
              title={`Inspect previous vs now ${scopeLabel} changes`}
            >
              {showDiff ? (
                <ChevronDown className="w-2.5 h-2.5" />
              ) : (
                <ChevronRight className="w-2.5 h-2.5" />
              )}
              <span>{showDiff ? "Hide diff" : "View diff"}</span>
            </Button>
          )}
          {isReverted ? (
            checkpoint.canRedo && onRedo ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isDisabled || isRedoing}
                onClick={onRedo}
                title={
                  isNextRedo
                    ? `Redo the ${scopeLabel} changes made by this message`
                    : `Redo ${scopeLabel} through this message (also re-applies earlier undone AI changes)`
                }
                className="h-5 px-2 text-[10px] border-sidebar-border/80 bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground gap-1 rounded-md shrink-0"
              >
                {isRedoing ? (
                  <Spinner className="size-2.5" />
                ) : (
                  <RotateCw className="w-2.5 h-2.5" />
                )}
                <span>Redo</span>
              </Button>
            ) : (
              <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground/80 font-medium shrink-0">
                <RotateCcw className="w-2.5 h-2.5" />
                Reverted
              </span>
            )
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isDisabled || isReverting}
              onClick={onRevert}
              title={
                isLatestActive
                  ? `Undo the ${scopeLabel} changes made by this message`
                  : `Revert ${scopeLabel} to the state right before this message (also rolls back newer AI changes)`
              }
              className="h-5 px-2 text-[10px] border-sidebar-border/80 bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground gap-1 rounded-md shrink-0"
            >
              {isReverting ? (
                <Spinner className="size-2.5" />
              ) : (
                <RotateCcw className="w-2.5 h-2.5" />
              )}
              <span>{isLatestActive ? "Undo changes" : "Revert"}</span>
            </Button>
          )}
        </div>
      </div>

      {showDiff && hasDiffContent && (
        <div className="border-t border-sidebar-border/60 bg-background/70 dark:bg-sidebar/80 px-2.5 py-2 space-y-2 max-h-64 overflow-y-auto">
          {changeDetails.length > 0 ? (
            changeDetails.map((detail, dIdx) => {
              const badgeColor =
                detail.action === "added"
                  ? "text-emerald-600 dark:text-emerald-400 border-emerald-500/30 bg-emerald-500/10"
                  : detail.action === "deleted"
                    ? "text-rose-600 dark:text-rose-400 border-rose-500/30 bg-rose-500/10"
                    : "text-amber-600 dark:text-amber-400 border-amber-500/30 bg-amber-500/10";
              return (
                <div
                  key={`${detail.kind}-${detail.targetId}-${dIdx}`}
                  className="space-y-1 pb-1.5 border-b border-sidebar-border/40 last:border-b-0 last:pb-0"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`px-1 py-0.2 rounded border text-[9px] font-mono uppercase shrink-0 ${badgeColor}`}
                    >
                      {detail.action}
                    </span>
                    <span className="font-medium text-sidebar-foreground truncate">
                      {detail.label}
                    </span>
                    <span className="text-[9px] text-muted-foreground font-mono shrink-0">
                      ({detail.subType || detail.kind})
                    </span>
                  </div>
                  <div className="pl-1 space-y-1 font-mono text-[10px]">
                    {detail.entries.map((entry, eIdx) => (
                      <div key={eIdx} className="space-y-0.5">
                        {entry.path !== "node" &&
                          entry.path !== "edge" &&
                          entry.path !== "endpoint" &&
                          entry.path !== "studioNode" &&
                          entry.path !== "studioDoc" && (
                            <div className="text-[9px] text-muted-foreground break-all">
                              {entry.path}
                            </div>
                          )}
                        {entry.previous !== undefined && (
                          <div className="rounded px-1.5 py-0.5 bg-rose-500/10 text-rose-700 dark:text-rose-300 break-all whitespace-pre-wrap">
                            - prev: {entry.previous}
                          </div>
                        )}
                        {entry.now !== undefined && (
                          <div className="rounded px-1.5 py-0.5 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 break-all whitespace-pre-wrap">
                            + now: {entry.now}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })
          ) : (
            <div className="space-y-1">
              {checkpoint.changedNodes.map((n, i) => (
                <div key={`${n.nodeId}-${i}`} className="flex items-center gap-1.5 font-mono">
                  <span className="text-muted-foreground uppercase text-[9px]">
                    {n.action}
                  </span>
                  <span className="text-sidebar-foreground">{n.label}</span>
                  <span className="text-muted-foreground text-[9px]">({n.type})</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
