"use client";

import React from "react";
import { CheckCircle2, Circle, Loader2, XCircle } from "lucide-react";
import type { DirectEditPlanStep } from "@workspace/types";

export function PlanStepsCard({
  steps,
  isStreaming,
}: {
  steps: readonly DirectEditPlanStep[];
  isStreaming?: boolean;
}) {
  if (!Array.isArray(steps) || steps.length === 0) return null;

  return (
    <div className="rounded-xl border border-sidebar-border/80 bg-sidebar-accent/35 px-3 py-2.5 space-y-1.5">
      {steps.map((step, idx) => {
        const isDone = step.status === "done";
        const isFailed = step.status === "failed";
        const isInProgress = step.status === "in_progress" && Boolean(isStreaming);

        return (
          <div
            key={step.id || idx}
            className="flex items-start gap-2 text-xs leading-snug"
          >
            <span className="mt-0.5 shrink-0">
              {isDone ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400/85" />
              ) : isFailed ? (
                <XCircle className="w-3.5 h-3.5 text-destructive" />
              ) : isInProgress ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
              ) : (
                <Circle className="w-3.5 h-3.5 text-muted-foreground/45" />
              )}
            </span>
            <span
              className={
                isDone
                  ? "text-muted-foreground"
                  : isFailed
                    ? "text-destructive"
                    : isInProgress
                      ? "text-sidebar-foreground font-medium"
                      : "text-muted-foreground/85"
              }
            >
              {step.title}
            </span>
          </div>
        );
      })}
    </div>
  );
}
