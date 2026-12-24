"use client";

import React, { useEffect, useState } from "react";
import {
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  Wrench,
  XCircle,
} from "lucide-react";
import type { AgentTraceStatus, AgentTraceStep } from "@workspace/types";
import { Badge } from "@workspace/ui/components/badge";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@workspace/ui/components/trace";

function formatDurationMs(startedAt?: number, finishedAt?: number): string | null {
  if (typeof startedAt !== "number" || typeof finishedAt !== "number") return null;
  const elapsed = Math.max(0, finishedAt - startedAt);
  if (elapsed < 1000) return `${elapsed}ms`;
  return `${(elapsed / 1000).toFixed(1)}s`;
}

function StatusIcon({
  status,
  isSubagent,
}: {
  status: AgentTraceStatus;
  isSubagent?: boolean;
}) {
  if (status === "running") {
    return <Loader2 className="size-3.5 animate-spin text-primary" />;
  }
  if (status === "error") {
    return <XCircle className="size-3.5 text-destructive" />;
  }
  if (isSubagent) {
    return <CheckCircle2 className="size-3.5 text-emerald-500" />;
  }
  return <CheckCircle2 className="size-3.5 text-emerald-500/85" />;
}

function SubagentTraceRow({
  step,
  isStreaming,
}: {
  step: AgentTraceStep;
  isStreaming?: boolean;
}) {
  const effectiveStatus: AgentTraceStatus =
    !isStreaming && step.status === "running" ? "done" : step.status;
  const tools = step.tools ?? [];
  const hasExpandableDetails = Boolean(
    step.isSubagent || step.detail || tools.length > 0,
  );
  const [open, setOpen] = useState(
    effectiveStatus === "running" || effectiveStatus === "error",
  );

  useEffect(() => {
    if (effectiveStatus === "running" || effectiveStatus === "error") {
      setOpen(true);
    } else if (!isStreaming && effectiveStatus === "done") {
      setOpen(false);
    }
  }, [effectiveStatus, isStreaming]);

  const duration = formatDurationMs(step.startedAt, step.finishedAt);

  if (!hasExpandableDetails) {
    return (
      <TraceLine status={effectiveStatus} className="text-xs py-0.5">
        <TraceIcon>
          <StatusIcon status={effectiveStatus} />
        </TraceIcon>
        <TraceTitle className="text-xs">{step.label}</TraceTitle>
        {(step.summary || duration) && (
          <TraceDescription className="text-[10px] truncate max-w-[180px]">
            {step.summary || duration}
          </TraceDescription>
        )}
      </TraceLine>
    );
  }

  const toolCountLabel =
    tools.length > 0
      ? `${tools.length} ${tools.length === 1 ? "tool" : "tools"}`
      : null;
  const metaLabel = [toolCountLabel, duration].filter(Boolean).join(" · ");

  return (
    <TraceCollapsible open={open} onOpenChange={setOpen}>
      <TraceCollapsibleTrigger className="py-0.5 px-1 -mx-1 rounded-md hover:bg-sidebar-accent/50">
        <TraceLine status={effectiveStatus} className="text-xs">
          <TraceIcon>
            <StatusIcon status={effectiveStatus} isSubagent={step.isSubagent} />
          </TraceIcon>
          <TraceTitle className="text-xs flex items-center gap-1.5">
            <span>{step.label}</span>
            {step.isSubagent && (
              <Badge
                variant="outline"
                className="h-4 px-1 text-[9px] font-normal gap-0.5 border-sidebar-border/80 text-muted-foreground"
              >
                <Bot className="size-2.5" />
                Subagent
              </Badge>
            )}
          </TraceTitle>
          {metaLabel && (
            <TraceDescription className="text-[10px]">
              {metaLabel}
            </TraceDescription>
          )}
        </TraceLine>
      </TraceCollapsibleTrigger>

      <TraceCollapsibleContent className="flex flex-col gap-1.5 pt-1 pb-1.5">
        {step.detail && (
          <p className="text-[11px] text-muted-foreground/90 leading-snug">
            {step.detail}
          </p>
        )}

        {tools.length > 0 && (
          <Trace className="gap-1">
            {tools.map((tool, tIdx) => {
              const toolStatus: AgentTraceStatus =
                (!isStreaming || effectiveStatus !== "running") &&
                tool.status === "running"
                  ? "done"
                  : tool.status;
              return (
                <div key={tool.id || `${tool.name}-${tIdx}`} className="space-y-0.5">
                  <TraceLine status={toolStatus} className="text-[11px]">
                    <TraceIcon>
                      {toolStatus === "running" ? (
                        <Loader2 className="size-3 animate-spin text-primary" />
                      ) : toolStatus === "error" ? (
                        <XCircle className="size-3 text-destructive" />
                      ) : (
                        <Wrench className="size-3 text-muted-foreground/80" />
                      )}
                    </TraceIcon>
                    <TraceTitle className="text-[11px] font-normal">
                      {tool.summary || tool.name}
                    </TraceTitle>
                  </TraceLine>
                  {toolStatus === "error" && tool.error && (
                    <p className="pl-6 text-[10px] text-destructive/85 leading-snug break-words">
                      {tool.error}
                    </p>
                  )}
                </div>
              );
            })}
          </Trace>
        )}

        {step.summary && (
          <p className="text-[11px] text-sidebar-foreground/80 leading-snug">
            {step.summary}
          </p>
        )}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

export function AgentTraceCard({
  steps,
  isStreaming,
}: {
  steps: readonly AgentTraceStep[];
  isStreaming?: boolean;
}) {
  if (!Array.isArray(steps) || steps.length === 0) return null;

  const runningStep = isStreaming
    ? [...steps].reverse().find((s) => s.status === "running")
    : undefined;
  const subagentCount = steps.filter((s) => s.isSubagent).length;
  const errorCount = steps.filter((s) => s.status === "error").length;

  const [outerOpen, setOuterOpen] = useState(Boolean(isStreaming) || errorCount > 0);

  useEffect(() => {
    if (isStreaming || errorCount > 0) {
      setOuterOpen(true);
    }
  }, [isStreaming, errorCount]);

  const headerText = runningStep
    ? `${runningStep.label}...`
    : subagentCount > 0
      ? `Ran ${subagentCount} ${subagentCount === 1 ? "subagent" : "subagents"} (${steps.length} steps)`
      : `Agent trace (${steps.length} ${steps.length === 1 ? "step" : "steps"})`;

  return (
    <div
      className={`rounded-xl border overflow-hidden ${
        errorCount > 0 && !isStreaming
          ? "border-destructive/40 bg-destructive/5"
          : "border-sidebar-border/80 bg-sidebar-accent/25"
      }`}
    >
      <button
        type="button"
        onClick={() => setOuterOpen((prev) => !prev)}
        className="w-full px-3 py-2 flex items-center justify-between gap-2 text-[11px] text-sidebar-foreground hover:bg-sidebar-accent/50 transition-colors select-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          {isStreaming ? (
            <Loader2 className="size-3.5 animate-spin text-primary shrink-0" />
          ) : errorCount > 0 ? (
            <XCircle className="size-3.5 text-destructive shrink-0" />
          ) : (
            <CheckCircle2 className="size-3.5 text-emerald-500 shrink-0" />
          )}
          <span className="font-medium truncate">{headerText}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0 text-muted-foreground">
          {subagentCount > 0 && !isStreaming && (
            <span className="text-[10px] tabular-nums">{subagentCount} subagents</span>
          )}
          {outerOpen ? (
            <ChevronDown className="size-3.5" />
          ) : (
            <ChevronRight className="size-3.5" />
          )}
        </div>
      </button>

      {outerOpen && (
        <div className="border-t border-sidebar-border/60 px-3 py-2 bg-sidebar/40">
          <Trace className="gap-1">
            {steps.map((step) => (
              <SubagentTraceRow
                key={step.id}
                step={step}
                isStreaming={isStreaming}
              />
            ))}
          </Trace>
        </div>
      )}
    </div>
  );
}
