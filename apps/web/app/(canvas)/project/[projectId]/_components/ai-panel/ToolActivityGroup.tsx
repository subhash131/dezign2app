"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Boxes,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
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
  const [expandedBodyIndexes, setExpandedBodyIndexes] = useState<Set<number>>(
    () => new Set(),
  );
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  useEffect(() => {
    setExpanded(Boolean(isStreaming) || hasFailures);
  }, [isStreaming, hasFailures]);

  const toggleItemBody = (idx: number) => {
    setExpandedBodyIndexes((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const handleCopyBody = (idx: number, payload: unknown) => {
    const text =
      typeof payload === "string"
        ? payload
        : JSON.stringify(payload, null, 2);
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedIndex(idx);
      setTimeout(() => setCopiedIndex((cur) => (cur === idx ? null : cur)), 1500);
    });
  };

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
        <div
          className={`border-t border-sidebar-border/60 px-2.5 py-1.5 space-y-1.5 overflow-y-auto bg-sidebar/40 ${
            expandedBodyIndexes.size > 0 ? "max-h-80" : "max-h-44"
          }`}
        >
          {items.map((item, idx) => {
            const isItemError =
              item.status === "error" || (!isStreaming && item.status === "running");
            const isItemRunning = Boolean(isStreaming && item.status === "running");
            const itemErrorText =
              item.error ||
              (!isStreaming && item.status === "running"
                ? "Tool execution did not complete"
                : undefined);
            const hasArgs =
              Boolean(item.args) && Object.keys(item.args ?? {}).length > 0;
            const hasOutput = item.output !== undefined;
            const hasBody = hasArgs || hasOutput;
            const isBodyOpen = expandedBodyIndexes.has(idx);
            const copyPayload = hasArgs ? item.args : item.output;

            return (
              <div key={`${item.name}-${idx}`} className="space-y-1">
                <div className="flex items-center justify-between gap-1.5 text-[11px] text-muted-foreground leading-tight">
                  <div className="flex items-center gap-1.5 min-w-0">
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
                  {hasBody && (
                    <button
                      type="button"
                      onClick={() => toggleItemBody(idx)}
                      title={isBodyOpen ? "Hide tool body" : "Show upsert / tool body"}
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-sidebar-border/70 bg-sidebar hover:bg-sidebar-accent text-[10px] font-mono text-muted-foreground hover:text-sidebar-foreground shrink-0 transition-colors"
                    >
                      <Code2 className="w-2.5 h-2.5" />
                      <span>{isBodyOpen ? "Hide" : "Body"}</span>
                    </button>
                  )}
                </div>
                {isItemError && itemErrorText && (
                  <div className="pl-4.5 text-[10px] text-destructive/85 leading-snug break-words">
                    {itemErrorText}
                  </div>
                )}
                {hasBody && isBodyOpen && (
                  <div className="ml-4 rounded-md border border-sidebar-border/80 bg-background/80 dark:bg-sidebar/90 p-2 space-y-1.5 text-[10px] font-mono">
                    {hasArgs && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                          <span className="font-sans font-medium uppercase tracking-wider text-[9px]">
                            {item.name} · Upsert Body
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyBody(idx, copyPayload)}
                            className="inline-flex items-center gap-1 text-[9px] font-sans hover:text-sidebar-foreground transition-colors"
                            title="Copy tool JSON body"
                          >
                            {copiedIndex === idx ? (
                              <>
                                <Check className="w-2.5 h-2.5 text-emerald-500" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-2.5 h-2.5" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                        <pre className="whitespace-pre-wrap break-all text-[10px] leading-relaxed text-sidebar-foreground/90 max-h-40 overflow-y-auto">
                          {JSON.stringify(item.args, null, 2)}
                        </pre>
                      </div>
                    )}
                    {hasOutput && (
                      <div className="space-y-0.5 pt-1 border-t border-sidebar-border/50">
                        <div className="font-sans font-medium uppercase tracking-wider text-[9px] text-muted-foreground">
                          Result
                        </div>
                        <pre className="whitespace-pre-wrap break-all text-[10px] leading-relaxed text-muted-foreground max-h-28 overflow-y-auto">
                          {typeof item.output === "string"
                            ? item.output
                            : JSON.stringify(item.output, null, 2)}
                        </pre>
                      </div>
                    )}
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
