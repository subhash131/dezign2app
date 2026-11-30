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
import { Button } from "@workspace/ui/components/button";
import { Textarea } from "@workspace/ui/components/textarea";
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

  const composerPlaceholder = !isReqConfirmed
    ? "Describe what you want to build (features, users, scale) to start Requirements..."
    : planStatus === "none"
      ? "Ask AI to propose a Design Plan or type requirements updates..."
      : planStatus === "proposed"
        ? "Request design changes, or approve to begin Stage 1 (Schema)..."
        : planStatus === "schema_built" || planStatus === "nodes_built"
          ? "Approve to advance to the next build stage, or ask for adjustments..."
          : "Ask AI to add or update WebPages, Auth, Stores, Services, DBs, or wiring...";

  return (
    <>
      {/* Messages Scroll Area */}
      <div
        className="flex-1 overflow-y-auto p-3 space-y-3 text-xs bg-sidebar select-text"
        ref={scrollRef}
      >
        {messages.length === 0 && !isLoading && (
          <div className="flex flex-col gap-3 py-1">
            <div className="rounded-xl border border-sidebar-border bg-sidebar-accent/40 p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-sidebar-foreground">
                  Structured Build Workflow
                </span>
                {nodeCount > 0 && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-sidebar border border-sidebar-border text-muted-foreground tabular-nums">
                    {nodeCount} nodes · {edgeCount} edges
                  </span>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                Start with project requirements, review the architecture design blueprint,
                then build the canvas in verified stages.
              </p>
            </div>

            {/* Phase 1: Requirements */}
            <div
              className={`rounded-lg border p-2.5 space-y-1.5 transition-colors ${
                !isReqConfirmed
                  ? "border-primary/40 bg-primary/5"
                  : "border-sidebar-border/80 bg-sidebar-accent/25"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sidebar-foreground">
                  {isReqConfirmed ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  ) : (
                    <ClipboardList className="w-3.5 h-3.5 text-primary shrink-0" />
                  )}
                  <span>1. Requirements</span>
                </div>
                <span className="text-[10px] text-muted-foreground">
                  {isReqConfirmed
                    ? `${requirements?.functional.length ?? 0} functional`
                    : "Pending"}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground leading-snug">
                {isReqConfirmed
                  ? "Scope & constraints are confirmed and saved to project specs."
                  : "Describe your product goal in the box below for AI-guided Q&A, or enter requirements directly."}
              </p>
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {onSelectWorkflowTab && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onSelectWorkflowTab("requirements")}
                    className="h-6 text-[10px] px-2 border-sidebar-border bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground gap-1"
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
                    className="h-6 text-[10px] px-2 text-muted-foreground hover:text-sidebar-foreground"
                  >
                    Gather via Chat ↓
                  </Button>
                )}
              </div>
            </div>

            {/* Phase 2: Design */}
            <div
              className={`rounded-lg border p-2.5 space-y-1.5 transition-colors ${
                isReqConfirmed && (planStatus === "none" || planStatus === "proposed")
                  ? "border-primary/40 bg-primary/5"
                  : "border-sidebar-border/80 bg-sidebar-accent/25"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sidebar-foreground">
                  {planStatus !== "none" && planStatus !== "proposed" ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  ) : (
                    <Compass className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  )}
                  <span>2. System Design</span>
                </div>
                <span className="text-[10px] text-muted-foreground capitalize">
                  {planStatus === "none" ? "Not drafted" : planStatus.replace("_", " ")}
                </span>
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
                    className="h-6 text-[10px] px-2 border-sidebar-border bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground gap-1"
                  >
                    Open Design View
                    <ArrowRight className="w-2.5 h-2.5" />
                  </Button>
                )}
                {isReqConfirmed && planStatus === "none" && (
                  <Button
                    type="button"
                    size="sm"
                    className="h-6 text-[10px] px-2 bg-primary hover:bg-primary/90 text-primary-foreground"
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
            </div>

            {/* Phase 3: Implementation */}
            <div
              className={`rounded-lg border p-2.5 space-y-1.5 transition-colors ${
                planStatus === "approved" ||
                planStatus === "schema_approved" ||
                planStatus === "nodes_approved"
                  ? "border-primary/40 bg-primary/5"
                  : "border-sidebar-border/80 bg-sidebar-accent/25"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sidebar-foreground">
                  {planStatus === "edges_built" ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  ) : (
                    <Hammer className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  )}
                  <span>3. Staged Implementation</span>
                </div>
                <span className="text-[10px] text-muted-foreground">
                  Schema → Nodes → Wiring
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground leading-snug">
                Executes verified SchemaView foundations, GraphView nodes/sub-configs,
                and handle-validated connections step by step.
              </p>
              {planStatus === "proposed" && (
                <Button
                  type="button"
                  size="sm"
                  className="h-6 text-[10px] px-2 bg-primary hover:bg-primary/90 text-primary-foreground"
                  onClick={() => void handleApproveStage()}
                >
                  Approve Design &amp; Start Build
                </Button>
              )}
              {(planStatus === "schema_built" || planStatus === "nodes_built") && (
                <Button
                  type="button"
                  size="sm"
                  className="h-6 text-[10px] px-2 bg-primary hover:bg-primary/90 text-primary-foreground"
                  onClick={() => void handleApproveStage()}
                >
                  {planStatus === "schema_built"
                    ? "Approve Schema & Build Nodes"
                    : "Approve Nodes & Wire Canvas"}
                </Button>
              )}
            </div>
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

          return (
            <div
              key={idx}
              className={`group/msg flex flex-col gap-1 ${
                msg.role === "user" ? "items-end" : "items-start"
              }`}
            >
              <div
                className={`max-w-[92%] px-3 py-2 rounded-xl text-xs leading-relaxed ${
                  msg.role === "user"
                    ? "bg-primary text-primary-foreground rounded-br-none shadow-sm"
                    : "bg-sidebar-accent/70 text-sidebar-foreground border border-sidebar-border rounded-bl-none w-full"
                }`}
              >
                {msg.role === "assistant" ? (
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
                          className="prose prose-xs dark:prose-invert max-w-none prose-p:leading-relaxed prose-code:text-[11px] prose-code:bg-sidebar prose-code:px-1 prose-code:py-0.5 prose-code:rounded prose-pre:bg-sidebar prose-pre:border prose-pre:border-sidebar-border prose-headings:text-xs prose-headings:font-semibold prose-headings:mt-2 prose-headings:mb-1"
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
                    {msg.isStreaming && segments.length === 0 && (
                      <span className="text-muted-foreground text-[11px]">
                        Thinking...
                      </span>
                    )}
                    {msg.isStreaming && (
                      <span className="inline-block w-1.5 h-3.5 ml-1 bg-current animate-pulse align-middle" />
                    )}
                  </div>
                ) : (
                  <span className="whitespace-pre-wrap">{msg.content}</span>
                )}
              </div>

              {(showPlanChips || showLayoutChip) && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {showPlanChips && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        className="h-6 text-[11px] px-2.5 bg-primary hover:bg-primary/90 text-primary-foreground"
                        onClick={() => void handleApproveStage(msg.content)}
                      >
                        {approveLabel}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-6 text-[11px] px-2 border-sidebar-border bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground"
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
                      className="h-6 text-[11px] px-2 border-sidebar-border bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground gap-1"
                      onClick={onAutoLayout}
                    >
                      <LayoutGrid className="w-3 h-3" />
                      Auto-Layout
                    </Button>
                  )}
                </div>
              )}

              <div className="flex items-center gap-1.5 px-1">
                {msg.timestamp && (
                  <span className="text-[10px] text-muted-foreground">
                    {msg.timestamp.toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                )}
                {msg.role === "assistant" && !msg.isStreaming && msg.content && (
                  <CopyMessageButton text={msg.content} />
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Live Streaming Bar */}
      {isLoading && (
        <div className="px-3 py-1.5 border-t border-sidebar-border bg-sidebar-accent/60 flex items-center justify-between gap-2 text-[11px] shrink-0">
          <div className="flex items-center gap-2 text-muted-foreground min-w-0">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-primary" />
            <span className="truncate text-sidebar-foreground/90">
              {streamingStatus || "AI is working on the architecture..."}
            </span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onStop}
            className="h-5 px-2 text-[10px] text-destructive hover:text-destructive hover:bg-destructive/10 shrink-0 font-medium"
          >
            <Square className="w-2.5 h-2.5 mr-1 fill-current" /> Stop
          </Button>
        </div>
      )}

      {/* Unified Input Composer */}
      <div className="p-2.5 border-t border-sidebar-border bg-sidebar shrink-0">
        <form
          onSubmit={(e) => onSubmit(e)}
          className="rounded-xl border border-sidebar-border bg-sidebar-accent/60 focus-within:border-sidebar-ring focus-within:bg-sidebar-accent/90 transition-colors overflow-hidden"
        >
          <Textarea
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
            className="w-full text-xs bg-transparent border-0 rounded-none px-3 pt-2.5 pb-1.5 resize-none focus:outline-none focus-visible:ring-0 text-sidebar-foreground placeholder:text-muted-foreground min-h-[44px] max-h-[160px]"
            rows={2}
            disabled={isLoading}
          />
          <div className="px-2.5 pb-2 pt-1 flex items-center justify-between gap-2">
            <div className="text-[10px] text-muted-foreground truncate">
              Enter to send · Shift+Enter newline
            </div>
            {isLoading ? (
              <Button
                type="button"
                onClick={onStop}
                size="sm"
                variant="destructive"
                className="h-7 px-2.5 text-xs flex items-center gap-1.5 shadow-sm rounded-lg"
                title="Stop generation"
              >
                <Square className="w-3 h-3 fill-current" /> Stop
              </Button>
            ) : (
              <Button
                type="submit"
                disabled={!input.trim()}
                size="sm"
                className="h-7 px-2.5 text-xs bg-primary hover:bg-primary/90 text-primary-foreground flex items-center gap-1.5 rounded-lg"
              >
                <Send className="w-3 h-3" /> Send
              </Button>
            )}
          </div>
        </form>
      </div>
    </>
  );
}
