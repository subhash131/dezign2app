"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Boxes,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  Eye,
  GitBranch,
  Globe,
  Loader2,
  Server,
  ShieldCheck,
  Sparkles,
  Workflow,
  XCircle,
} from "lucide-react";
import { ToolActivityItem, ToolCategory } from "./aiMessageUtils";

export function ToolCategoryIcon({ category }: { category: ToolCategory }) {
  switch (category) {
    case "gateway":
      return <Globe className="w-3 h-3 text-sky-400 shrink-0" />;
    case "auth":
      return <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" />;
    case "state":
      return <Boxes className="w-3 h-3 text-violet-400 shrink-0" />;
    case "service":
      return <Server className="w-3 h-3 text-blue-400 shrink-0" />;
    case "data":
      return <Database className="w-3 h-3 text-amber-400 shrink-0" />;
    case "messaging":
      return <Workflow className="w-3 h-3 text-orange-400 shrink-0" />;
    case "agent":
      return <Bot className="w-3 h-3 text-emerald-400 shrink-0" />;
    case "wire":
      return <GitBranch className="w-3 h-3 text-pink-400 shrink-0" />;
    default:
      return <Sparkles className="w-3 h-3 text-muted-foreground shrink-0" />;
  }
}

export function ToolActivityGroup({
  items,
  isStreaming,
}: {
  items: ToolActivityItem[];
  isStreaming?: boolean;
}) {
  const failedItems = items.filter(
    (item) => item.status === "error" || (!isStreaming && item.status === "running"),
  );
  const runningItems = isStreaming
    ? items.filter((item) => item.status === "running")
    : [];
  const appliedItems = items.filter(
    (item) =>
      item.status !== "error" &&
      item.status !== "running" &&
      item.category !== "inspect",
  );
  const inspectItems = items.filter(
    (item) =>
      item.status !== "error" &&
      item.status !== "running" &&
      item.category === "inspect",
  );

  const hasFailures = failedItems.length > 0;
  const [expanded, setExpanded] = useState(
    Boolean(isStreaming) || hasFailures,
  );

  useEffect(() => {
    setExpanded(Boolean(isStreaming) || hasFailures);
  }, [isStreaming, hasFailures]);

  const latest = runningItems[runningItems.length - 1] ?? items[items.length - 1];

  const renderStatusIcon = () => {
    if (isStreaming || runningItems.length > 0) {
      return <Loader2 className="w-3 h-3 animate-spin text-primary shrink-0" />;
    }
    if (failedItems.length > 0 && appliedItems.length === 0) {
      return <XCircle className="w-3 h-3 text-destructive shrink-0" />;
    }
    if (failedItems.length > 0 && appliedItems.length > 0) {
      return <AlertTriangle className="w-3 h-3 text-amber-500 shrink-0" />;
    }
    if (appliedItems.length > 0) {
      return <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />;
    }
    return <Eye className="w-3 h-3 text-muted-foreground shrink-0" />;
  };

  const getHeaderLabel = () => {
    if ((isStreaming || runningItems.length > 0) && latest) {
      return latest.category === "inspect"
        ? `Inspecting canvas (${latest.summary})...`
        : `Applying ${latest.summary}...`;
    }
    if (failedItems.length > 0 && appliedItems.length === 0) {
      return `${failedItems.length} canvas ${failedItems.length === 1 ? "change" : "changes"} failed`;
    }
    if (failedItems.length > 0 && appliedItems.length > 0) {
      return `Applied ${appliedItems.length} ${appliedItems.length === 1 ? "change" : "changes"}, ${failedItems.length} failed`;
    }
    if (appliedItems.length > 0) {
      return `Applied ${appliedItems.length} canvas ${appliedItems.length === 1 ? "change" : "changes"}`;
    }
    return `Inspected canvas (${inspectItems.length} ${inspectItems.length === 1 ? "step" : "steps"})`;
  };

  return (
    <div
      className={`my-1.5 rounded-lg border overflow-hidden ${
        !isStreaming && failedItems.length > 0 && appliedItems.length === 0
          ? "border-destructive/40 bg-destructive/5"
          : "border-sidebar-border/80 bg-sidebar/70"
      }`}
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] text-sidebar-foreground hover:bg-sidebar-accent/70 transition-colors select-none"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {renderStatusIcon()}
          <span className="font-medium truncate">{getHeaderLabel()}</span>
        </div>
        <div className="flex items-center gap-1 shrink-0 text-muted-foreground">
          <span className="text-[10px] tabular-nums">{items.length}</span>
          {expanded ? (
            <ChevronDown className="w-3 h-3" />
          ) : (
            <ChevronRight className="w-3 h-3" />
          )}
        </div>
      </button>

      {expanded && (
        <div className="border-t border-sidebar-border/60 px-2.5 py-1.5 space-y-1 max-h-44 overflow-y-auto bg-sidebar/40">
          {items.map((item, idx) => {
            const isItemError =
              item.status === "error" || (!isStreaming && item.status === "running");
            const isItemRunning = Boolean(isStreaming && item.status === "running");
            const itemErrorText =
              item.error ||
              (!isStreaming && item.status === "running"
                ? "Tool execution did not complete"
                : undefined);
            return (
              <div key={`${item.name}-${idx}`} className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground leading-tight">
                  {isItemError ? (
                    <XCircle className="w-3 h-3 text-destructive shrink-0" />
                  ) : isItemRunning ? (
                    <Loader2 className="w-3 h-3 animate-spin text-primary shrink-0" />
                  ) : (
                    <ToolCategoryIcon category={item.category} />
                  )}
                  <span
                    className={`truncate ${
                      isItemError
                        ? "text-destructive"
                        : "text-sidebar-foreground/90"
                    }`}
                  >
                    {item.summary}
                  </span>
                </div>
                {isItemError && itemErrorText && (
                  <div className="pl-4.5 text-[10px] text-destructive/85 leading-snug break-words">
                    {itemErrorText}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
