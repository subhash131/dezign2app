"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  Hammer,
  LayoutGrid,
  Loader2,
  Pencil,
  RotateCcw,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Textarea } from "@workspace/ui/components/textarea";
import { parseAssistantMessageSegments } from "./aiMessageUtils";
import { ToolActivityGroup } from "./ToolActivityGroup";
import { ProjectPlanStatus } from "./types";

function buildDefaultStageDirective(planStatus: ProjectPlanStatus): string {
  if (planStatus === "schema_built") {
    return [
      "Proceed to Stage 2 (GraphView Nodes):",
      "- Build Auth, WebApp, WebPages, State Stores, Services & Refs per the Design Spec.",
      "- Adjustments / notes for Stage 2: none",
    ].join("\n");
  }
  if (planStatus === "nodes_built") {
    return [
      "Proceed to Stage 3 (Wiring & Verification):",
      "- Connect all WebApp zones, WebPage actions, Service endpoints, DB/Redis refs & Auth edges.",
      "- Adjustments / notes for Stage 3: none",
    ].join("\n");
  }
  return [
    "Approve current stage and proceed:",
    "- Adjustments / notes: none",
  ].join("\n");
}

export interface StageApprovalCardProps {
  summaryContent: string;
  initialNotes?: string;
  planStatus: ProjectPlanStatus;
  isConfirmed: boolean;
  isEditable: boolean;
  isDisabled: boolean;
  isSaving?: boolean;
  onApprove: (editedNotes: string) => Promise<boolean | void> | void;
  onReviseStage: (editedNotes: string) => Promise<void> | void;
  onAutoLayout?: () => void;
  onOpenDesignTab?: () => void;
}

export function StageApprovalCard({
  summaryContent,
  initialNotes,
  planStatus,
  isConfirmed,
  isEditable,
  isDisabled,
  isSaving = false,
  onApprove,
  onReviseStage,
  onAutoLayout,
  onOpenDesignTab,
}: StageApprovalCardProps) {
  const defaultDirective = useMemo(
    () => buildDefaultStageDirective(planStatus),
    [planStatus],
  );
  const [notes, setNotes] = useState<string>(
    () => initialNotes?.trim() || defaultDirective,
  );
  const [isEditingConfirmed, setIsEditingConfirmed] = useState(!isConfirmed);
  const [showSummary, setShowSummary] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setIsEditingConfirmed(!isConfirmed);
    if (initialNotes?.trim()) {
      setNotes(initialNotes.trim());
    }
  }, [isConfirmed, initialNotes]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(Math.max(el.scrollHeight + 4, 88), 220)}px`;
  }, [notes, isEditingConfirmed]);

  const segments = useMemo(
    () => parseAssistantMessageSegments(summaryContent),
    [summaryContent],
  );
  const hasTools = segments.some((s) => s.kind === "tools");

  const stageTitle =
    planStatus === "schema_built"
      ? "Stage 1 Complete · Approve Schema"
      : planStatus === "nodes_built"
        ? "Stage 2 Complete · Approve Nodes"
        : "Stage Review & Approval";

  const approveButtonLabel =
    planStatus === "schema_built"
      ? "Approve Schema & Build Nodes"
      : planStatus === "nodes_built"
        ? "Approve Nodes & Wire Canvas"
        : "Approve & Proceed";

  if (isConfirmed && !isEditingConfirmed) {
    return (
      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.04] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 min-w-0">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Approved Stage Transition</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onAutoLayout && hasTools && (
              <button
                type="button"
                onClick={onAutoLayout}
                className="inline-flex items-center gap-1 text-[10px] text-muted-foreground hover:text-sidebar-foreground underline-offset-2 hover:underline"
              >
                <LayoutGrid className="w-2.5 h-2.5" />
                Auto-Layout
              </button>
            )}
            {isEditable && !isDisabled && (
              <button
                type="button"
                onClick={() => setIsEditingConfirmed(true)}
                className="text-[10px] text-muted-foreground hover:text-sidebar-foreground underline-offset-2 hover:underline"
              >
                Edit
              </button>
            )}
          </div>
        </div>

        <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-sidebar-foreground/90 bg-sidebar/60 border border-sidebar-border/70 rounded-lg p-2">
          {notes}
        </pre>

        {segments.length > 0 && (
          <>
            <button
              type="button"
              onClick={() => setShowSummary((prev) => !prev)}
              className="text-[10px] text-muted-foreground hover:text-sidebar-foreground inline-flex items-center gap-1"
            >
              <ChevronRight
                className={`w-3 h-3 transition-transform ${showSummary ? "rotate-90" : ""}`}
              />
              <span>{showSummary ? "Hide stage report" : "Show stage report"}</span>
            </button>
            {showSummary && (
              <div className="space-y-1.5 pt-0.5">
                {segments.map((seg, sIdx) =>
                  seg.kind === "tools" ? (
                    <ToolActivityGroup key={`tools-${sIdx}`} items={seg.items} />
                  ) : (
                    <div
                      key={`text-${sIdx}`}
                      className="prose prose-xs dark:prose-invert max-w-none text-sidebar-foreground/90 prose-p:leading-relaxed prose-code:text-[11px] prose-code:bg-sidebar-accent prose-code:px-1 prose-code:py-0.5 prose-code:rounded"
                    >
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>
                        {seg.content}
                      </ReactMarkdown>
                    </div>
                  ),
                )}
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-primary/35 bg-primary/[0.04] p-3 space-y-2.5">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sidebar-foreground min-w-0">
          <Hammer className="w-3.5 h-3.5 text-primary shrink-0" />
          <span className="truncate">{stageTitle}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Badge
            variant="outline"
            className="text-[10px] px-1.5 py-0 h-4 border-primary/30 bg-primary/10 text-primary font-normal"
          >
            Review &amp; Approve
          </Badge>
          {onOpenDesignTab && (
            <button
              type="button"
              onClick={onOpenDesignTab}
              className="h-5 px-1.5 rounded text-[10px] text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent inline-flex items-center gap-0.5 transition-colors"
              title="Open 2. Design tab"
            >
              <ArrowUpRight className="w-2.5 h-2.5" />
            </button>
          )}
        </div>
      </div>

      {/* Stage Output & Tool Activity */}
      {segments.length > 0 && (
        <div className="space-y-1.5 rounded-lg border border-sidebar-border/70 bg-sidebar/60 p-2.5">
          {segments.map((seg, sIdx) =>
            seg.kind === "tools" ? (
              <ToolActivityGroup key={`tools-${sIdx}`} items={seg.items} />
            ) : (
              <div
                key={`text-${sIdx}`}
                className="prose prose-xs dark:prose-invert max-w-none text-sidebar-foreground/95 prose-p:leading-relaxed prose-code:text-[11px] prose-code:bg-sidebar-accent prose-code:px-1 prose-code:py-0.5 prose-code:rounded prose-ul:my-1 prose-li:my-0.5"
              >
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                  {seg.content}
                </ReactMarkdown>
              </div>
            ),
          )}
        </div>
      )}

      {/* Editable Approval Directives / Stage Adjustments */}
      <div className="space-y-1">
        <label className="inline-flex items-center gap-1.5 text-[10px] font-medium text-muted-foreground">
          <span>Edit approval directives, next-stage tweaks, or revision notes:</span>
          <Pencil className="size-3.5 shrink-0" />
        </label>
        <Textarea
          ref={textareaRef}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          disabled={isDisabled}
          rows={3}
          className="w-full min-h-[88px] rounded-lg border border-sidebar-border/90 bg-background/80 dark:bg-sidebar/90 px-2.5 py-2 font-mono text-[11px] leading-relaxed text-sidebar-foreground focus:outline-none focus:ring-2 focus:ring-ring/30 resize-y"
          placeholder="Add any adjustments before approving, or describe changes to revise this stage..."
        />
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        <Button
          type="button"
          size="sm"
          disabled={isDisabled || isSaving || !notes.trim()}
          className="h-6 text-[11px] px-2.5 rounded-md gap-1"
          onClick={async () => {
            setIsEditingConfirmed(false);
            await onApprove(notes.trim());
          }}
        >
          {isSaving ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <Hammer className="w-3 h-3" />
          )}
          <span>{approveButtonLabel}</span>
        </Button>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isDisabled || isSaving || !notes.trim()}
          className="h-6 text-[11px] px-2 border-sidebar-border/80 bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground rounded-md gap-1"
          onClick={async () => {
            await onReviseStage(notes.trim());
          }}
        >
          <RotateCcw className="w-3 h-3" />
          <span>Revise This Stage</span>
        </Button>

        {hasTools && onAutoLayout && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isDisabled}
            className="h-6 text-[11px] px-2 border-sidebar-border/80 bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground rounded-md gap-1"
            onClick={onAutoLayout}
          >
            <LayoutGrid className="w-3 h-3" />
            <span>Auto-Layout</span>
          </Button>
        )}

        {isConfirmed && isEditingConfirmed && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={isDisabled}
            className="h-6 text-[11px] px-2 text-muted-foreground hover:text-sidebar-foreground rounded-md"
            onClick={() => {
              setNotes(initialNotes?.trim() || defaultDirective);
              setIsEditingConfirmed(false);
            }}
          >
            Cancel
          </Button>
        )}
      </div>
    </div>
  );
}
