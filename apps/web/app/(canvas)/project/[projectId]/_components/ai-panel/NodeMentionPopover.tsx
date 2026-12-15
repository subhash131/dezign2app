"use client";

import React, { useEffect, useRef } from "react";
import {
  ArrowLeft,
  Box,
  ChevronRight,
  Cpu,
  CreditCard,
  Database,
  FileCode2,
  Globe,
  HardDrive,
  Layers,
  Layout,
  Lock,
  Mail,
  MessageSquare,
  Plug,
  Server,
  Settings2,
  Sparkles,
  Table2,
  Webhook,
  Workflow,
} from "lucide-react";
import type {
  MentionNodeItem,
  MentionPartItem,
  ResolvedMentionMenuState,
} from "./nodeMentionUtils";

interface NodeMentionPopoverProps {
  menuState: ResolvedMentionMenuState;
  activeIndex: number;
  onHoverIndex: (index: number) => void;
  onSelectNode: (node: MentionNodeItem) => void;
  onSelectPart: (part: MentionPartItem) => void;
  onUseCurrentPath: () => void;
  onNavigateBack: () => void;
}

function getNodeTypeIcon(nodeType: string) {
  switch (nodeType) {
    case "service":
      return <Server className="w-3.5 h-3.5 text-sky-500 shrink-0" />;
    case "webApp":
    case "webAppGroup":
      return <Layout className="w-3.5 h-3.5 text-indigo-500 shrink-0" />;
    case "webPage":
    case "page_ref":
      return <Globe className="w-3.5 h-3.5 text-blue-500 shrink-0" />;
    case "database":
    case "redis_instance":
      return <Database className="w-3.5 h-3.5 text-emerald-500 shrink-0" />;
    case "entity":
    case "db_ref":
    case "redis_schema":
    case "redis-cache":
    case "vector_db_ref":
      return <Table2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />;
    case "auth":
    case "identity_provider":
      return <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />;
    case "payments":
      return <CreditCard className="w-3.5 h-3.5 text-violet-500 shrink-0" />;
    case "email":
      return <Mail className="w-3.5 h-3.5 text-rose-500 shrink-0" />;
    case "storage":
    case "storage_operation_ref":
    case "storage_ref":
    case "bucket_ref":
    case "storage_bucket_ref":
    case "StorageBucketRefNode":
    case "StorageOperationRefNode":
      return <HardDrive className="w-3.5 h-3.5 text-cyan-500 shrink-0" />;
    case "kafka":
    case "sqs":
    case "pubsub":
    case "eventstream":
    case "queue":
    case "redis-streams":
    case "redis-pubsub":
    case "websocket":
      return <MessageSquare className="w-3.5 h-3.5 text-orange-500 shrink-0" />;
    case "langgraph":
    case "langgraph_step":
      return <Workflow className="w-3.5 h-3.5 text-fuchsia-500 shrink-0" />;
    case "types":
    case "transformer":
    case "transformer_ref":
    case "hook":
    case "hook_ref":
    case "state_store":
    case "browser_storage":
      return <FileCode2 className="w-3.5 h-3.5 text-teal-500 shrink-0" />;
    case "external":
    case "webhook":
      return <Webhook className="w-3.5 h-3.5 text-pink-500 shrink-0" />;
    case "llm":
    case "mcp_server":
      return <Sparkles className="w-3.5 h-3.5 text-purple-500 shrink-0" />;
    case "worker":
    case "serverless":
      return <Cpu className="w-3.5 h-3.5 text-slate-400 shrink-0" />;
    case "api_gateway":
    case "load_balancer":
      return <Plug className="w-3.5 h-3.5 text-amber-400 shrink-0" />;
    default:
      return <Box className="w-3.5 h-3.5 text-muted-foreground shrink-0" />;
  }
}

function getPartKindIcon(kind: string) {
  if (kind === "section") {
    return <Layers className="w-3.5 h-3.5 text-primary/80 shrink-0" />;
  }
  if (kind === "config") {
    return <Settings2 className="w-3.5 h-3.5 text-muted-foreground shrink-0" />;
  }
  return <Box className="w-3 h-3 text-muted-foreground shrink-0" />;
}

export function NodeMentionPopover({
  menuState,
  activeIndex,
  onHoverIndex,
  onSelectNode,
  onSelectPart,
  onUseCurrentPath,
  onNavigateBack,
}: NodeMentionPopoverProps) {
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = listRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>(
      `[data-mention-idx="${activeIndex}"]`,
    );
    if (activeEl && typeof activeEl.scrollIntoView === "function") {
      activeEl.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex, menuState.level, menuState.items.length]);

  if (menuState.level === "unresolved") {
    return null;
  }

  return (
    <div
      role="listbox"
      aria-label="Mention canvas node"
      className="absolute bottom-full left-0 right-0 mb-1.5 z-50 rounded-xl border border-sidebar-border bg-popover text-popover-foreground shadow-lg overflow-hidden"
    >
      {/* Header / Breadcrumb Bar */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-sidebar-border/70 bg-sidebar-accent/40 text-[11px]">
        {menuState.level === "node" ? (
          <>
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-semibold text-sidebar-foreground">
                Canvas Nodes
              </span>
              <span className="px-1.5 py-0 rounded bg-sidebar border border-sidebar-border/70 text-[10px] text-muted-foreground tabular-nums">
                {menuState.items.length}
              </span>
            </div>
            <span className="text-[10px] text-muted-foreground hidden sm:inline shrink-0">
              ↑↓ navigate · Enter select
            </span>
          </>
        ) : (
          <>
            <div className="flex items-center gap-1 min-w-0 overflow-hidden">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={onNavigateBack}
                className="p-0.5 rounded hover:bg-sidebar-accent text-muted-foreground hover:text-sidebar-foreground shrink-0"
                title="Back to previous level"
                aria-label="Back to previous level"
              >
                <ArrowLeft className="w-3 h-3" />
              </button>
              <div className="flex items-center gap-1 min-w-0 truncate text-[10px] text-muted-foreground">
                {menuState.breadcrumbs.map((bc, idx) => (
                  <React.Fragment key={`${bc.slug}-${idx}`}>
                    {idx > 0 && <span className="opacity-50">:</span>}
                    <span
                      className={
                        idx === menuState.breadcrumbs.length - 1
                          ? "font-semibold text-sidebar-foreground truncate"
                          : "truncate"
                      }
                    >
                      {idx === 0 ? `@${bc.label}` : bc.label}
                    </span>
                  </React.Fragment>
                ))}
              </div>
            </div>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={onUseCurrentPath}
              className="px-1.5 py-0.5 rounded-md bg-primary/10 hover:bg-primary/20 border border-primary/25 text-primary text-[10px] font-medium shrink-0 transition-colors"
              title={`Insert ${menuState.currentPath}`}
            >
              Use {menuState.breadcrumbs.length === 1 ? "node" : "section"}
            </button>
          </>
        )}
      </div>

      {/* Options List */}
      <div ref={listRef} className="max-h-56 overflow-y-auto p-1 space-y-0.5">
        {menuState.level === "node" ? (
          menuState.items.length === 0 ? (
            <div className="px-2.5 py-3 text-center text-[11px] text-muted-foreground">
              {menuState.filterQuery
                ? `No canvas nodes match "@${menuState.filterQuery}"`
                : "No nodes on canvas yet"}
            </div>
          ) : (
            menuState.items.map((node, idx) => {
              const isActive = idx === activeIndex;
              return (
                <button
                  key={node.nodeId}
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  data-mention-idx={idx}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => onHoverIndex(idx)}
                  onClick={() => onSelectNode(node)}
                  className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left text-xs transition-colors ${
                    isActive
                      ? "bg-sidebar-accent text-sidebar-foreground"
                      : "text-sidebar-foreground/90 hover:bg-sidebar-accent/60"
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {getNodeTypeIcon(node.nodeType)}
                    <div className="flex flex-col min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-medium truncate">{node.label}</span>
                        <span className="px-1 py-0 rounded bg-sidebar/80 border border-sidebar-border/70 text-[9px] text-muted-foreground shrink-0">
                          {node.typeLabel}
                        </span>
                        {node.zoneName && (
                          <span className="px-1 py-0 rounded bg-indigo-500/10 border border-indigo-500/25 text-[9px] text-indigo-400 shrink-0 truncate max-w-[140px]">
                            {node.zoneName}
                          </span>
                        )}
                      </div>
                      {node.detail && (
                        <span className="text-[10px] text-muted-foreground truncate">
                          {node.detail}
                        </span>
                      )}
                    </div>
                  </div>
                  {node.children.length > 0 && (
                    <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/70 shrink-0" />
                  )}
                </button>
              );
            })
          )
        ) : menuState.items.length === 0 ? (
          <div className="px-2.5 py-3 text-center text-[11px] text-muted-foreground">
            {menuState.filterQuery
              ? `No matching parts for "${menuState.filterQuery}" — press Space to keep ${menuState.currentPath}`
              : "No subsections available — press Space to use this target"}
          </div>
        ) : (
          menuState.items.map((part, idx) => {
            const isActive = idx === activeIndex;
            const hasChildren = Boolean(part.children && part.children.length > 0);
            return (
              <button
                key={part.id}
                type="button"
                role="option"
                aria-selected={isActive}
                data-mention-idx={idx}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => onHoverIndex(idx)}
                onClick={() => onSelectPart(part)}
                className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left text-xs transition-colors ${
                  isActive
                    ? "bg-sidebar-accent text-sidebar-foreground"
                    : "text-sidebar-foreground/90 hover:bg-sidebar-accent/60"
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {getPartKindIcon(part.kind)}
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-medium truncate">{part.label}</span>
                    {part.detail && (
                      <span className="text-[10px] text-muted-foreground truncate">
                        · {part.detail}
                      </span>
                    )}
                  </div>
                </div>
                {hasChildren && (
                  <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/70 shrink-0" />
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
