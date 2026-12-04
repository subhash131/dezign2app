"use client";

import React, { useEffect, useState } from "react";
import {
  Bot,
  Boxes,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  GitBranch,
  Globe,
  Loader2,
  Server,
  ShieldCheck,
  Sparkles,
  Workflow,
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
  const [expanded, setExpanded] = useState(Boolean(isStreaming));

  useEffect(() => {
    setExpanded(Boolean(isStreaming));
  }, [isStreaming]);

  const latest = items[items.length - 1];

  return (
    <div className="my-1.5 rounded-lg border border-sidebar-border/80 bg-sidebar/70 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] text-sidebar-foreground hover:bg-sidebar-accent/70 transition-colors select-none"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {isStreaming ? (
            <Loader2 className="w-3 h-3 animate-spin text-primary shrink-0" />
          ) : (
            <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
          )}
          <span className="font-medium truncate">
            {isStreaming && latest
              ? `Applying ${latest.summary}...`
              : `Applied ${items.length} canvas ${items.length === 1 ? "change" : "changes"}`}
          </span>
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
          {items.map((item, idx) => (
            <div
              key={`${item.name}-${idx}`}
              className="flex items-center gap-1.5 text-[11px] text-muted-foreground leading-tight"
            >
              <ToolCategoryIcon category={item.category} />
              <span className="text-sidebar-foreground/90 truncate">{item.summary}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
