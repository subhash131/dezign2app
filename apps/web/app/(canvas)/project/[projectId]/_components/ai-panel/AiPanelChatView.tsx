"use client";

import React, { useRef, useEffect, useState } from "react";
import {
  Send,
  Loader2,
  Square,
  Sparkles,
  Bot,
  Database,
  Server,
  Globe,
  ShieldCheck,
  Boxes,
  GitBranch,
  Workflow,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  Copy,
  Check,
  LayoutGrid,
  ClipboardList,
  Compass,
  Hammer,
  ArrowRight,
} from "lucide-react";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Card, CardContent } from "@workspace/ui/components/card";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupTextarea,
} from "@workspace/ui/components/input-group";
import { Kbd } from "@workspace/ui/components/kbd";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { Spinner } from "@workspace/ui/components/spinner";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  AiWorkflowTab,
  Message,
  PersistedPlanStatus,
  ProjectPlanData,
  ProjectRequirementsData,
} from "./types";
import {
  isPlanApprovalPrompt,
  parseAssistantMessageSegments,
  ToolActivityItem,
  ToolCategory,
} from "./aiMessageUtils";

interface AiPanelChatViewProps {
  messages: Message[];
  input: string;
  setInput: (value: string) => void;
  isLoading: boolean;
  streamingStatus: string;
  nodeCount?: number;
  edgeCount?: number;
  requirements?: ProjectRequirementsData;
  plan?: ProjectPlanData;
  onSavePlan?: (input: {
    content: string;
    status: PersistedPlanStatus;
    ensureRequirementsConfirmed?: boolean;
  }) => Promise<boolean>;
  onSelectWorkflowTab?: (tab: AiWorkflowTab) => void;
  onAutoLayout?: () => void;
  onSubmit: (e?: React.FormEvent | React.KeyboardEvent, promptOverride?: string) => void;
  onStop: () => void;
}

function ToolCategoryIcon({ category }: { category: ToolCategory }) {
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

function ToolActivityGroup({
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

function AssistantThinkingIndicator({ status }: { status: string }) {
  return (
    <div className="space-y-2 py-0.5">
      <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
        <Spinner className="size-3.5 text-primary shrink-0" />
        <span className="text-sidebar-foreground/90 font-medium">
          {status || "Analyzing architecture..."}
        </span>
      </div>
      <div className="space-y-1.5 pt-0.5">
        <Skeleton className="h-2.5 w-4/5 bg-sidebar-accent/80" />
        <Skeleton className="h-2.5 w-3/5 bg-sidebar-accent/55" />
      </div>
    </div>
  );
}

function CopyMessageButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="opacity-0 group-hover/msg:opacity-100 focus:opacity-100 transition-opacity inline-flex items-center gap-1 text-[10px] text-muted-foreground hover:text-sidebar-foreground px-1 py-0.5 rounded"
      title="Copy message"
    >
      {copied ? (
        <>
          <Check className="w-3 h-3 text-emerald-500" />
          <span>Copied</span>
        </>
      ) : (
        <Copy className="w-3 h-3" />
      )}
    </button>
  );
}

export function AiPanelChatView({
  messages,
  input,
  setInput,
  isLoading,
  streamingStatus,
  nodeCount = 0,
  edgeCount = 0,
  requirements,
  plan,
  onSavePlan,
  onSelectWorkflowTab,
  onAutoLayout,
  onSubmit,
  onStop,
}: AiPanelChatViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, streamingStatus]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  const isReqConfirmed = requirements?.status === "confirmed";
  const planStatus = plan?.status ?? "none";
  const lastMessage = messages[messages.length - 1];
  const hasStreamingAssistantPlaceholder = Boolean(
    lastMessage?.role === "assistant" && lastMessage?.isStreaming,
  );

  const handleApproveStage = async (fallbackPlanContent?: string) => {
    const nextStatus: PersistedPlanStatus =
      planStatus === "schema_built"
        ? "schema_approved"
        : planStatus === "nodes_built"
          ? "nodes_approved"
          : "approved";
    const prompt =
      planStatus === "schema_built"
        ? "Approve Schema and build Stage 2 GraphView nodes"
        : planStatus === "nodes_built"
          ? "Approve Nodes and complete Stage 3 wiring"
          : "Approve design and execute Stage 1: build SchemaView databases, entity tables, Redis structures, and shared Types nodes.";

    const contentToPersist =
      plan?.content?.trim() || fallbackPlanContent?.trim() || "";
    if (onSavePlan && contentToPersist) {
      const ok = await onSavePlan({
        content: contentToPersist,
        status: nextStatus,
        ensureRequirementsConfirmed: true,
      });
      if (!ok) return;
    }

    onSubmit(undefined, prompt);
  };

  const composerPlaceholder = isLoading
    ? "AI Architect is working..."
    : !isReqConfirmed
      ? "Describe what you want to build (features, users, scale)..."
      : planStatus === "none"
        ? "Ask AI to propose a Design Plan or refine requirements..."
        : planStatus === "proposed"
          ? "Request design changes, or approve Stage 1 (Schema)..."
          : planStatus === "schema_built" || planStatus === "nodes_built"
            ? "Approve to advance to the next build stage, or ask for adjustments..."
            : "Ask AI to add or update WebPages, Auth, Stores, Services, DBs, or wiring...";

  return (
    <>
      {/* Messages Scroll Area */}
      <div
        className="flex-1 overflow-y-auto px-3 py-3 space-y-4 text-xs bg-sidebar select-text"
        ref={scrollRef}
      >
        {messages.length === 0 && !isLoading && (
          <div className="flex flex-col gap-2.5 py-0.5">
            <Card
              size="sm"
              className="bg-sidebar-accent/35 border border-sidebar-border/80 ring-0 rounded-xl py-3 gap-1.5"
            >
              <CardContent className="px-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
                    <span className="text-xs font-semibold text-sidebar-foreground">
                      Structured Build Workflow
                    </span>
                  </div>
                  {nodeCount > 0 && (
                    <Badge
                      variant="secondary"
                      className="text-[10px] px-1.5 py-0 h-4 bg-sidebar border border-sidebar-border/80 text-muted-foreground tabular-nums font-normal"
                    >
                      {nodeCount} nodes · {edgeCount} edges
                    </Badge>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  Start with project requirements, review the architecture design
                  blueprint, then build the canvas in verified stages.
                </p>
              </CardContent>
            </Card>

            {/* Phase 1: Requirements */}
            <Card
              size="sm"
              className={`ring-0 rounded-xl py-2.5 gap-1.5 border transition-colors ${
                !isReqConfirmed
                  ? "border-primary/35 bg-primary/[0.04]"
                  : "border-sidebar-border/80 bg-sidebar-accent/20"
              }`}
            >
              <CardContent className="px-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sidebar-foreground">
                    {isReqConfirmed ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    ) : (
                      <ClipboardList className="w-3.5 h-3.5 text-primary shrink-0" />
                    )}
                    <span>1. Requirements</span>
                  </div>
                  <Badge
                    variant="outline"
                    className="text-[10px] px-1.5 py-0 h-4 border-sidebar-border/70 bg-sidebar/60 text-muted-foreground font-normal"
                  >
                    {isReqConfirmed
                      ? `${requirements?.functional.length ?? 0} functional`
                      : "Pending"}
                  </Badge>
                </div>
                <p className="text-[11px] text-muted-foreground leading-snug">
                  {isReqConfirmed
                    ? "Scope & constraints are confirmed and saved to project specs."
                    : "Describe your product goal below for AI-guided Q&A, or enter requirements directly."}
                </p>
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {onSelectWorkflowTab && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onSelectWorkflowTab("requirements")}
                      className="h-6 text-[10px] px-2 border-sidebar-border/80 bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground gap-1 rounded-md"
                    >
                      {isReqConfirmed ? "Edit Specs" : "Define Requirements"}
                      <ArrowRight className="w-2.5 h-2.5" />
                    </Button>
                  )}
                  {!isReqConfirmed && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => textareaRef.current?.focus()}
                      className="h-6 text-[10px] px-2 text-muted-foreground hover:text-sidebar-foreground rounded-md"
                    >
                      Gather via Chat ↓
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Phase 2: Design */}
            <Card
              size="sm"
              className={`ring-0 rounded-xl py-2.5 gap-1.5 border transition-colors ${
                isReqConfirmed && (planStatus === "none" || planStatus === "proposed")
                  ? "border-primary/35 bg-primary/[0.04]"
                  : "border-sidebar-border/80 bg-sidebar-accent/20"
              }`}
            >
              <CardContent className="px-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sidebar-foreground">
                    {planStatus !== "none" && planStatus !== "proposed" ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    ) : (
                      <Compass className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    )}
                    <span>2. System Design</span>
                  </div>
                  <Badge
                    variant="outline"
                    className="text-[10px] px-1.5 py-0 h-4 border-sidebar-border/70 bg-sidebar/60 text-muted-foreground font-normal capitalize"
                  >
                    {planStatus === "none" ? "Not drafted" : planStatus.replace("_", " ")}
                  </Badge>
                </div>
                <p className="text-[11px] text-muted-foreground leading-snug">
                  Review or edit the database schema, GraphView nodes, auth/state plan,
                  and service boundaries before generation.
                </p>
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {onSelectWorkflowTab && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onSelectWorkflowTab("design")}
                      className="h-6 text-[10px] px-2 border-sidebar-border/80 bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground gap-1 rounded-md"
                    >
                      Open Design View
                      <ArrowRight className="w-2.5 h-2.5" />
                    </Button>
                  )}
                  {isReqConfirmed && planStatus === "none" && (
                    <Button
                      type="button"
                      size="sm"
                      className="h-6 text-[10px] px-2 rounded-md"
                      onClick={() =>
                        onSubmit(
                          undefined,
                          "Propose the complete architecture design plan from our confirmed requirements.",
                        )
                      }
                    >
                      Generate Design Plan
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Phase 3: Implementation */}
            <Card
              size="sm"
              className={`ring-0 rounded-xl py-2.5 gap-1.5 border transition-colors ${
                planStatus === "approved" ||
                planStatus === "schema_approved" ||
                planStatus === "nodes_approved"
                  ? "border-primary/35 bg-primary/[0.04]"
                  : "border-sidebar-border/80 bg-sidebar-accent/20"
              }`}
            >
              <CardContent className="px-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sidebar-foreground">
                    {planStatus === "edges_built" ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    ) : (
                      <Hammer className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    )}
                    <span>3. Staged Implementation</span>
                  </div>
                  <Badge
                    variant="outline"
                    className="text-[10px] px-1.5 py-0 h-4 border-sidebar-border/70 bg-sidebar/60 text-muted-foreground font-normal"
                  >
                    Schema → Nodes → Wiring
                  </Badge>
                </div>
                <p className="text-[11px] text-muted-foreground leading-snug">
                  Executes verified SchemaView foundations, GraphView nodes/sub-configs,
                  and handle-validated connections step by step.
                </p>
                {planStatus === "proposed" && (
                  <Button
                    type="button"
                    size="sm"
                    className="h-6 text-[10px] px-2 rounded-md"
                    onClick={() => void handleApproveStage()}
                  >
                    Approve Design &amp; Start Build
                  </Button>
                )}
                {(planStatus === "schema_built" || planStatus === "nodes_built") && (
                  <Button
                    type="button"
                    size="sm"
                    className="h-6 text-[10px] px-2 rounded-md"
                    onClick={() => void handleApproveStage()}
                  >
                    {planStatus === "schema_built"
                      ? "Approve Schema & Build Nodes"
                      : "Approve Nodes & Wire Canvas"}
                  </Button>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        {messages.map((msg, idx) => {
          const isLast = idx === messages.length - 1;
          const segments =
            msg.role === "assistant"
              ? parseAssistantMessageSegments(msg.content)
              : [];
          const hasTools = segments.some((s) => s.kind === "tools");
          const showPlanChips =
            msg.role === "assistant" &&
            isLast &&
            !isLoading &&
            (planStatus === "proposed" ||
              planStatus === "schema_built" ||
              planStatus === "nodes_built" ||
              isPlanApprovalPrompt(msg.content));
          const showLayoutChip =
            msg.role === "assistant" &&
            isLast &&
            !isLoading &&
            hasTools &&
            Boolean(onAutoLayout);

          const approveLabel =
            planStatus === "schema_built"
              ? "Approve Schema & Build Nodes"
              : planStatus === "nodes_built"
                ? "Approve Nodes & Wire Canvas"
                : "Approve Design & Build";

          if (msg.role === "user") {
            return (
              <div
                key={idx}
                className="group/msg flex flex-col items-end gap-1"
              >
                <div className="max-w-[88%] px-3.5 py-2 rounded-2xl rounded-br-sm text-xs leading-relaxed border border-sidebar-border/90 bg-muted/90 dark:bg-white/[0.08] text-sidebar-foreground shadow-2xs">
                  <span className="whitespace-pre-wrap break-words">{msg.content}</span>
                </div>
                {msg.timestamp && (
                  <span className="text-[10px] text-muted-foreground/75 px-1 opacity-70 group-hover/msg:opacity-100 transition-opacity tabular-nums">
                    {msg.timestamp.toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                )}
              </div>
            );
          }

          return (
            <div key={idx} className="group/msg flex flex-col gap-1.5">
              {/* Assistant turn header */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="size-5 rounded-md bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                    <Sparkles className="w-3 h-3 text-primary" />
                  </div>
                  <span className="text-[11px] font-semibold text-sidebar-foreground">
                    AI Architect
                  </span>
                  {msg.timestamp && !msg.isStreaming && (
                    <span className="text-[10px] text-muted-foreground/70 tabular-nums">
                      {msg.timestamp.toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  )}
                </div>
                {!msg.isStreaming && msg.content && (
                  <CopyMessageButton text={msg.content} />
                )}
              </div>

              {/* Assistant turn body */}
              <div className="pl-7 space-y-2">
                {msg.isStreaming && segments.length === 0 ? (
                  <AssistantThinkingIndicator status={streamingStatus} />
                ) : (
                  <div className="space-y-1.5">
                    {segments.map((seg, sIdx) =>
                      seg.kind === "tools" ? (
                        <ToolActivityGroup
                          key={`tools-${sIdx}`}
                          items={seg.items}
                          isStreaming={Boolean(msg.isStreaming && sIdx === segments.length - 1)}
                        />
                      ) : (
                        <div
                          key={`text-${sIdx}`}
                          className="prose prose-xs dark:prose-invert max-w-none text-sidebar-foreground/95 prose-p:leading-relaxed prose-code:text-[11px] prose-code:bg-sidebar-accent prose-code:px-1 prose-code:py-0.5 prose-code:rounded prose-pre:bg-sidebar-accent/70 prose-pre:border prose-pre:border-sidebar-border prose-headings:text-xs prose-headings:font-semibold prose-headings:mt-2 prose-headings:mb-1"
                        >
                          <ReactMarkdown
                            remarkPlugins={[remarkGfm]}
                            components={{
                              ol: ({ ...props }) => (
                                <ol
                                  className="list-decimal ml-4 space-y-1 my-1"
                                  {...props}
                                />
                              ),
                              ul: ({ ...props }) => (
                                <ul
                                  className="list-disc ml-4 space-y-1 my-1"
                                  {...props}
                                />
                              ),
                              li: ({ ...props }) => (
                                <li className="pl-0.5" {...props} />
                              ),
                              p: ({ ...props }) => (
                                <p className="mb-1.5 last:mb-0" {...props} />
                              ),
                            }}
                          >
                            {seg.content}
                          </ReactMarkdown>
                        </div>
                      ),
                    )}
                    {msg.isStreaming && (
                      <div className="flex items-center gap-1.5 pt-0.5 text-[11px] text-muted-foreground">
                        <span className="inline-block w-1.5 h-3.5 bg-primary/80 animate-pulse rounded-xs" />
                        {streamingStatus && (
                          <span className="truncate">{streamingStatus}</span>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {(showPlanChips || showLayoutChip) && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {showPlanChips && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          className="h-6 text-[11px] px-2.5 rounded-md"
                          onClick={() => void handleApproveStage(msg.content)}
                        >
                          {approveLabel}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-6 text-[11px] px-2 border-sidebar-border/80 bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground rounded-md"
                          onClick={() => {
                            setInput("Revise: ");
                            textareaRef.current?.focus();
                          }}
                        >
                          Revise
                        </Button>
                      </>
                    )}
                    {showLayoutChip && onAutoLayout && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-6 text-[11px] px-2 border-sidebar-border/80 bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground gap-1 rounded-md"
                        onClick={onAutoLayout}
                      >
                        <LayoutGrid className="w-3 h-3" />
                        Auto-Layout
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {/* Immediate in-feed working state if loading starts before streaming assistant item exists */}
        {isLoading && !hasStreamingAssistantPlaceholder && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <div className="size-5 rounded-md bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                <Sparkles className="w-3 h-3 text-primary" />
              </div>
              <span className="text-[11px] font-semibold text-sidebar-foreground">
                AI Architect
              </span>
            </div>
            <div className="pl-7">
              <AssistantThinkingIndicator status={streamingStatus} />
            </div>
          </div>
        )}
      </div>

      {/* Unified Input Composer */}
      <div className="p-2.5 border-t border-sidebar-border/80 bg-sidebar shrink-0">
        <form onSubmit={(e) => onSubmit(e)}>
          <InputGroup className="h-auto rounded-xl border-sidebar-border/90 bg-background/50 dark:bg-sidebar-accent/35 shadow-sm focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20">
            <InputGroupTextarea
              ref={textareaRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  onSubmit(e);
                }
              }}
              placeholder={composerPlaceholder}
              className="w-full text-xs px-3 pt-2.5 pb-1.5 text-sidebar-foreground placeholder:text-muted-foreground/80 min-h-[52px] max-h-[160px]"
              rows={2}
              disabled={isLoading}
            />
            <InputGroupAddon
              align="block-end"
              className="px-2.5 pb-2 pt-1.5 justify-between gap-2 border-t border-sidebar-border/40"
            >
              {isLoading ? (
                <div className="flex items-center gap-1.5 min-w-0 text-[11px] text-muted-foreground">
                  <Spinner className="size-3 text-primary shrink-0" />
                  <span className="truncate text-sidebar-foreground/85 font-medium">
                    {streamingStatus || "Analyzing architecture..."}
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-1 text-[10px] text-muted-foreground/80 truncate">
                  <Kbd className="h-4 min-w-4 px-1 text-[9px] bg-sidebar-accent text-muted-foreground border border-sidebar-border/60">
                    Enter
                  </Kbd>
                  <span>send</span>
                  <span className="opacity-40">·</span>
                  <Kbd className="h-4 min-w-4 px-1 text-[9px] bg-sidebar-accent text-muted-foreground border border-sidebar-border/60">
                    Shift+Enter
                  </Kbd>
                  <span className="truncate">newline</span>
                </div>
              )}

              {isLoading ? (
                <Button
                  type="button"
                  onClick={onStop}
                  size="sm"
                  variant="destructive"
                  className="h-7 px-2.5 text-[11px] font-medium flex items-center gap-1.5 shadow-xs rounded-lg shrink-0"
                  title="Stop generation"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  Stop
                </Button>
              ) : (
                <Button
                  type="submit"
                  disabled={!input.trim()}
                  size="sm"
                  className="h-7 px-2.5 text-[11px] font-medium flex items-center gap-1.5 shadow-xs rounded-lg shrink-0"
                >
                  <Send className="w-3 h-3" />
                  Send
                </Button>
              )}
            </InputGroupAddon>
          </InputGroup>
        </form>
      </div>
    </>
  );
}
