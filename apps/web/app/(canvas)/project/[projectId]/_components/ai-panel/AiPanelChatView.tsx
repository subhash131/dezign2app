"use client";

import React, { useRef, useEffect, useState } from "react";
import {
  Send,
  Loader2,
  Square,
  Sparkles,
  Layers,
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
  Wand2,
} from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { Textarea } from "@workspace/ui/components/textarea";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Message } from "./types";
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
  onAutoLayout?: () => void;
  onSubmit: (e?: React.FormEvent | React.KeyboardEvent, promptOverride?: string) => void;
  onStop: () => void;
}

interface StarterCard {
  badge: string;
  title: string;
  prompt: string;
  icon: "layers" | "bot" | "server" | "database";
}

const BLANK_CANVAS_STARTERS: StarterCard[] = [
  {
    badge: "Full-Stack SaaS",
    title: "Next.js WebApp + BetterAuth + Creem",
    prompt:
      "Design a SaaS app with Next.js WebApp (public & private zones with layout), BetterAuth Google/Email login, Creem billing plans, Zustand store, Orders API service, and PostgreSQL schema",
    icon: "layers",
  },
  {
    badge: "AI Workflow",
    title: "LangGraph Agent + SSE Chat Page",
    prompt:
      "Build a LangGraph AI assistant wired to a streaming SSE service endpoint, Vector DB collection, Redis session cache, and a live Chat WebPage",
    icon: "bot",
  },
  {
    badge: "CRUD & UI",
    title: "Protected Dashboard + StateStore",
    prompt:
      "Create a protected /dashboard WebPage with Orders table & sidebar sections, bound Zustand state store, REST endpoints, and PostgreSQL db_ref",
    icon: "server",
  },
  {
    badge: "Events & Storage",
    title: "Kafka Pipeline + S3 Bucket Refs",
    prompt:
      "Build an event-driven order pipeline with an Orders Service publishing to Kafka, notification consumer service, Redis cache, and S3 upload storage refs",
    icon: "database",
  },
];

const EXISTING_CANVAS_STARTERS: StarterCard[] = [
  {
    badge: "Frontend UI",
    title: "Add a WebPage with Sections & Actions",
    prompt:
      "Add a new protected WebPage with a data table section, Zustand StateStore binding, and action wired to our backend service",
    icon: "layers",
  },
  {
    badge: "Auth & Billing",
    title: "Wire BetterAuth & Creem Payments",
    prompt:
      "Add BetterAuth (Email + Google) with PostgreSQL auth tables and Creem subscription plans wired into our WebApp",
    icon: "server",
  },
  {
    badge: "AI Feature",
    title: "Connect a LangGraph Agent",
    prompt:
      "Add a LangGraph AI agent with structured state channels wired into a streaming service endpoint",
    icon: "bot",
  },
  {
    badge: "Data & Cache",
    title: "Add Redis Cache or Kafka Events",
    prompt:
      "Add a Redis cache ref and Kafka async event topic for our primary service endpoints",
    icon: "database",
  },
];

const CAPABILITY_PILLS = [
  "WebApp & Zones",
  "WebPage & Actions",
  "BetterAuth & Creem",
  "Zustand Stores",
  "Services & Pipeline",
  "DB / Redis / S3",
  "Kafka & LangGraph",
];

function StarterIcon({ icon }: { icon: StarterCard["icon"] }) {
  switch (icon) {
    case "layers":
      return <Layers className="w-3.5 h-3.5 text-primary shrink-0" />;
    case "bot":
      return <Bot className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
    case "server":
      return <Server className="w-3.5 h-3.5 text-sky-400 shrink-0" />;
    case "database":
      return <Database className="w-3.5 h-3.5 text-amber-400 shrink-0" />;
  }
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
    if (!isStreaming) {
      setExpanded(false);
    } else {
      setExpanded(true);
    }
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
        <>
          <Copy className="w-3 h-3" />
        </>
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

  const starters = nodeCount > 0 ? EXISTING_CANVAS_STARTERS : BLANK_CANVAS_STARTERS;

  return (
    <>
      {/* Messages Scroll Area */}
      <div
        className="flex-1 overflow-y-auto p-3 space-y-3 text-xs bg-sidebar select-text"
        ref={scrollRef}
      >
        {messages.length === 0 && !isLoading && (
          <div className="flex flex-col gap-3.5 py-1">
            {/* Compact Hero */}
            <div className="rounded-xl border border-sidebar-border bg-sidebar-accent/40 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-sidebar-foreground font-semibold text-xs">
                  <Wand2 className="w-3.5 h-3.5 text-primary" />
                  <span>Full-Stack Canvas Architect</span>
                </div>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-sidebar border border-sidebar-border text-muted-foreground">
                  {nodeCount > 0
                    ? `${nodeCount} nodes · ${edgeCount} edges`
                    : "Blank canvas"}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                Generate or update Next.js WebApps, WebPage sections &amp; actions,
                BetterAuth, Zustand stores, backend services, databases, Kafka,
                and LangGraph agents with valid edge wiring.
              </p>
            </div>

            {/* Structured Starter Prompts */}
            <div className="space-y-1.5">
              <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground px-0.5">
                {nodeCount > 0 ? "Extend your canvas" : "Start from an architecture"}
              </div>
              {starters.map((card) => (
                <button
                  key={card.title}
                  type="button"
                  onClick={() => {
                    setInput(card.prompt);
                    onSubmit(undefined, card.prompt);
                  }}
                  className="w-full text-left p-2.5 rounded-lg border border-sidebar-border/80 bg-sidebar-accent/35 hover:bg-sidebar-accent hover:border-sidebar-border transition-colors group"
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <StarterIcon icon={card.icon} />
                      <span className="text-[11px] font-medium text-sidebar-foreground truncate">
                        {card.title}
                      </span>
                    </div>
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-sidebar border border-sidebar-border/70 text-muted-foreground shrink-0">
                      {card.badge}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-snug line-clamp-2 pl-5">
                    {card.prompt}
                  </p>
                </button>
              ))}
            </div>

            {/* Supported Stack Chips */}
            <div className="flex flex-wrap gap-1 pt-0.5">
              {CAPABILITY_PILLS.map((pill) => (
                <span
                  key={pill}
                  className="text-[10px] px-2 py-0.5 rounded-full border border-sidebar-border/70 bg-sidebar-accent/30 text-muted-foreground"
                >
                  {pill}
                </span>
              ))}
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
            isPlanApprovalPrompt(msg.content);
          const showLayoutChip =
            msg.role === "assistant" &&
            isLast &&
            !isLoading &&
            hasTools &&
            Boolean(onAutoLayout);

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
                        onClick={() => onSubmit(undefined, "Approve and proceed")}
                      >
                        Approve &amp; Proceed
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-6 text-[11px] px-2 border-sidebar-border bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground"
                        onClick={() => {
                          setInput("Revise the plan: ");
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
              {streamingStatus || "AI is designing your architecture..."}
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
            placeholder="Describe WebPages, Auth, Stores, Services, DBs, or changes..."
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
