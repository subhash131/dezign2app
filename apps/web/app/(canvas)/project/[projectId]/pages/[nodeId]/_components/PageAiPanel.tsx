"use client";

import React, { useState, useRef, useEffect, useMemo } from "react";
import { Resizable } from "re-resizable";
import {
  Sparkles,
  Trash,
  ArrowLeft,
  AlertTriangle,
  Send,
  Loader2,
  RefreshCw,
  Unlock,
  Square,
  History,
  Plus,
  MessageSquare,
  Search,
  Clock,
  Layers,
  X,
  RotateCcw,
  RotateCw,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Button } from "@workspace/ui/components/button";
import { Badge } from "@workspace/ui/components/badge";
import { Card, CardContent } from "@workspace/ui/components/card";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupTextarea,
} from "@workspace/ui/components/input-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/tooltip";
import { useSidebarStore } from "@/lib/stores/sidebarStore";
import { useQuery } from "convex/react";
import { api } from "@workspace/backend/_generated/api";
import { Id } from "@workspace/backend/_generated/dataModel";
import { formatDistanceToNow } from "date-fns";
import type { StudioBreakpoint, StudioFrameNode } from "@workspace/canvas";
import dynamic from "next/dynamic";
import {
  AgentTraceCard,
  AiModelSelector,
  AiThinkingToggle,
  AssistantReasoningBlock,
  AssistantThinkingIndicator,
  CopyMessageButton,
  MessageCheckpointBar,
  PlanStepsCard,
  ToolActivityGroup,
  parseAssistantMessageSegments,
} from "../../../_components/ai-panel";
const MermaidDiagram = dynamic(
  () => import("../../../_components/ai-panel/MermaidDiagram").then((m) => m.MermaidDiagram),
  { ssr: false },
);
import type { StudioAiCheckpoint } from "../../../_components/ai-panel/types";
import { StudioComponentMentionPopover } from "./studio/StudioComponentMentionPopover";
import {
  applyStudioMentionSelection,
  filterStudioMentionItems,
  flattenStudioMentionItems,
  parseActiveMentionQuery,
  type StudioMentionItem,
} from "./studio/studioMentionUtils";

export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  reasoning?: string;
  plan?: string;
  isStreaming?: boolean;
  timestamp: Date;
}

interface PageAiPanelProps {
  isOpen: boolean;
  onToggle: () => void;
  messages: Message[];
  prompt: string;
  setPrompt: (prompt: string) => void;
  streaming: boolean;
  streamingContent: string;
  streamingStatus?: string;
  streamingMessage?: Message | null;
  isAiEditing: boolean;
  outputDir: string;
  pageName: string;
  activeFilePath?: string;
  onSend: () => void;
  onStop?: () => void;
  onReset?: () => void;
  onUnlock?: () => void;
  onClearHistory?: () => void;
  hasCustomCode?: boolean;
  viewMode?: "design" | "code" | "preview" | "split";
  projectId?: string;
  nodeId?: string;
  activeConversationId?: string | null;
  onSelectConversation?: (conversationId: string) => void;
  onNewConversation?: () => void;
  onDeleteConversation?: (conversationId: string) => void;
  onApplyCodeToEditor?: (code: string) => void;
  studioRoot?: StudioFrameNode | null;
  studioViewport?: StudioBreakpoint;
  onHoverStudioNode?: (nodeId: string | null) => void;
  onSelectStudioNode?: (nodeId: string) => void;
  checkpointsByMessageId?: Record<string, StudioAiCheckpoint>;
  latestActiveCheckpoint?: StudioAiCheckpoint;
  nextRedoCheckpoint?: StudioAiCheckpoint;
  revertingCheckpointId?: string | null;
  redoingCheckpointId?: string | null;
  onRevertCheckpoint?: (checkpointId: Id<"studio_ai_checkpoints">) => void;
  onRedoCheckpoint?: (checkpointId: Id<"studio_ai_checkpoints">) => void;
}

const QUICK_ACTIONS = [
  {
    label: "Modern Dark Hero",
    prompt:
      "Create a sleek dark modern hero section with glowing gradient accents, headline, CTA buttons, and feature badges.",
  },
  {
    label: "Data Table & Filters",
    prompt:
      "Build a responsive data table with status badges, search filter input, sorting controls, and pagination.",
  },
  {
    label: "Card Grid & Stats",
    prompt:
      "Add a grid of interactive metric cards with growth badges, trend icons, and smooth hover elevation.",
  },
  {
    label: "Form with Validation",
    prompt:
      "Create an interactive input form with clean validation states, error messages, and a submit button with loading state.",
  },
  {
    label: "Navbar & Footer",
    prompt:
      "Add a modern sticky navbar with logo and navigation links, plus a clean footer with social links and copyright.",
  },
  {
    label: "Fix Styling / Alignment",
    prompt:
      "Review and refine the Tailwind layout, spacing, typography, and responsive breakpoints for a polished look.",
  },
];

function AssistantMarkdownBody({ content }: { content: string }) {
  return (
    <div className="prose prose-xs dark:prose-invert max-w-none text-sidebar-foreground/95 prose-p:leading-relaxed prose-code:text-[11px] prose-code:bg-sidebar-accent prose-code:px-1 prose-code:py-0.5 prose-code:rounded prose-pre:bg-sidebar-accent/70 prose-pre:border prose-pre:border-sidebar-border prose-headings:text-xs prose-headings:font-semibold prose-headings:mt-2 prose-headings:mb-1">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children, ...props }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary underline underline-offset-2 hover:opacity-80"
              {...props}
            >
              {children}
            </a>
          ),
          ol: ({ ...props }) => (
            <ol className="list-decimal ml-4 space-y-1 my-1" {...props} />
          ),
          ul: ({ ...props }) => (
            <ul className="list-disc ml-4 space-y-1 my-1" {...props} />
          ),
          li: ({ ...props }) => <li className="pl-0.5" {...props} />,
          p: ({ ...props }) => <p className="mb-1.5 last:mb-0" {...props} />,
          pre: ({ children, ...props }) => {
            const child = React.Children.toArray(children)[0];
            if (
              React.isValidElement<{
                className?: string;
                children?: React.ReactNode;
              }>(child) &&
              typeof child.props.className === "string" &&
              child.props.className.includes("language-mermaid")
            ) {
              const rawChart = Array.isArray(child.props.children)
                ? child.props.children.join("")
                : String(child.props.children ?? "");
              return <MermaidDiagram chart={rawChart} />;
            }
            return <pre {...props}>{children}</pre>;
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

export function PageAiPanel({
  isOpen,
  onToggle,
  messages,
  prompt,
  setPrompt,
  streaming,
  streamingContent,
  streamingStatus = "",
  streamingMessage = null,
  isAiEditing,
  outputDir,
  pageName,
  onSend,
  onStop,
  onReset,
  onUnlock,
  onClearHistory,
  hasCustomCode,
  viewMode,
  projectId,
  nodeId,
  activeConversationId,
  onSelectConversation,
  onNewConversation,
  onDeleteConversation,
  studioRoot = null,
  studioViewport = "desktop",
  onHoverStudioNode,
  onSelectStudioNode,
  checkpointsByMessageId,
  latestActiveCheckpoint,
  nextRedoCheckpoint,
  revertingCheckpointId,
  redoingCheckpointId,
  onRevertCheckpoint,
  onRedoCheckpoint,
}: PageAiPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const aiPanelWidth = useSidebarStore((s) => s.aiPanelWidth);
  const setAiPanelWidth = useSidebarStore((s) => s.setAiPanelWidth);
  const [isResizing, setIsResizing] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [historyScope, setHistoryScope] = useState<"page" | "all">("page");
  const [deletingConvId, setDeletingConvId] = useState<string | null>(null);
  const [cursorIndex, setCursorIndex] = useState(0);
  const [mentionActiveIndex, setMentionActiveIndex] = useState(0);
  const [dismissedMentionKey, setDismissedMentionKey] = useState<string | null>(null);

  const isLoading = streaming || isAiEditing;
  const isDesignMode = viewMode === "design";
  const agentTitle = isDesignMode ? "Studio Architect" : "AI Code Agent";

  const displayMessages = useMemo<Message[]>(() => {
    if (streaming && streamingMessage) {
      return [...messages, streamingMessage];
    }
    return messages;
  }, [messages, streaming, streamingMessage]);

  const studioMentionItems = useMemo(() => {
    if (!isDesignMode || !studioRoot) return [];
    return flattenStudioMentionItems(studioRoot, studioViewport);
  }, [isDesignMode, studioRoot, studioViewport]);

  const activeMentionQuery = useMemo(() => {
    if (!isOpen || showHistory || !isDesignMode || !studioRoot || isLoading) {
      return null;
    }
    const parsed = parseActiveMentionQuery(prompt, cursorIndex);
    if (!parsed) return null;
    if (parsed.segments.length > 1) return null;
    const key = `${parsed.startIndex}:${parsed.rawToken}`;
    if (dismissedMentionKey === key) return null;
    return { parsed, key };
  }, [
    isOpen,
    showHistory,
    isDesignMode,
    studioRoot,
    isLoading,
    prompt,
    cursorIndex,
    dismissedMentionKey,
  ]);

  const filteredMentionItems = useMemo(() => {
    if (!activeMentionQuery) return [];
    return filterStudioMentionItems(
      studioMentionItems,
      activeMentionQuery.parsed.rawToken,
    );
  }, [activeMentionQuery, studioMentionItems]);

  const safeMentionIndex =
    filteredMentionItems.length > 0
      ? Math.min(mentionActiveIndex, filteredMentionItems.length - 1)
      : 0;

  useEffect(() => {
    setMentionActiveIndex(0);
  }, [activeMentionQuery?.key]);

  useEffect(() => {
    if (!onHoverStudioNode) return;
    if (!activeMentionQuery || filteredMentionItems.length === 0) {
      onHoverStudioNode(null);
      return;
    }
    const activeItem = filteredMentionItems[safeMentionIndex];
    onHoverStudioNode(activeItem?.nodeId ?? null);
  }, [activeMentionQuery, filteredMentionItems, safeMentionIndex, onHoverStudioNode]);

  useEffect(() => {
    return () => {
      onHoverStudioNode?.(null);
    };
  }, [onHoverStudioNode]);

  useEffect(() => {
    if (!showHistory && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [displayMessages, streamingContent, streamingStatus, showHistory]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [prompt]);

  const handleSelectStudioMention = (item: StudioMentionItem) => {
    if (!activeMentionQuery) return;
    const { nextText, nextCursorIndex } = applyStudioMentionSelection({
      text: prompt,
      parsed: activeMentionQuery.parsed,
      item,
    });
    setPrompt(nextText);
    setCursorIndex(nextCursorIndex);
    setDismissedMentionKey(null);
    setMentionActiveIndex(0);
    onHoverStudioNode?.(null);
    onSelectStudioNode?.(item.nodeId);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCursorIndex, nextCursorIndex);
      }
    });
  };

  const pageConversations = useQuery(
    api.ai.conversations.listNodeConversations,
    projectId && nodeId
      ? {
          projectId: projectId as Id<"projects">,
          nodeId,
          type: "ui_design",
        }
      : "skip",
  );

  const allProjectConversations = useQuery(
    api.ai.conversations.listConversationsByProject,
    projectId
      ? {
          projectId: projectId as Id<"projects">,
          type: "ui_design",
        }
      : "skip",
  );

  const activeConvList =
    historyScope === "page" ? pageConversations : allProjectConversations;

  const filteredConversations = useMemo(() => {
    if (!activeConvList) return [];
    if (!searchQuery.trim()) return activeConvList;
    const q = searchQuery.toLowerCase();
    return activeConvList.filter((c) => c.title?.toLowerCase().includes(q));
  }, [activeConvList, searchQuery]);

  const handleDeleteConv = async (e: React.MouseEvent, convId: string) => {
    e.stopPropagation();
    if (deletingConvId) return;
    setDeletingConvId(convId);
    try {
      if (onDeleteConversation) {
        await onDeleteConversation(convId);
      }
    } finally {
      setDeletingConvId(null);
    }
  };

  const handleSelectConv = (convId: string) => {
    onSelectConversation?.(convId);
    setShowHistory(false);
  };

  const handleCreateNewConv = () => {
    onNewConversation?.();
    setShowHistory(false);
  };

  const lastMessage = displayMessages[displayMessages.length - 1];
  const hasStreamingAssistantPlaceholder = Boolean(
    lastMessage?.role === "assistant" && lastMessage?.isStreaming,
  );

  return (
    <Resizable
      size={{ width: isOpen ? aiPanelWidth : 0, height: "100%" }}
      minWidth={isOpen ? 300 : 0}
      maxWidth={800}
      enable={{ left: isOpen }}
      onResizeStart={() => setIsResizing(true)}
      onResizeStop={(e, direction, ref, d) => {
        setIsResizing(false);
        setAiPanelWidth(aiPanelWidth + d.width);
      }}
      handleClasses={{
        left: "w-1.5 bg-sidebar-border hover:bg-muted-foreground/40 cursor-col-resize transition-colors z-30 hover:w-2",
      }}
      className={`h-full pointer-events-auto shrink-0 flex flex-col bg-sidebar border-l border-sidebar-border shadow-lg z-20 font-sans overflow-hidden ${
        isResizing ? "" : "transition-[width,opacity] duration-200 ease-in-out"
      } ${isOpen ? "opacity-100" : "opacity-0 pointer-events-none border-l-0"}`}
    >
      {/* Top Header (matches AiPanelHeader) */}
      <div className="h-11 px-3 border-b border-sidebar-border/80 flex items-center justify-between gap-2 shrink-0 bg-sidebar/95 backdrop-blur-xs select-none">
        {showHistory ? (
          <>
            <div className="flex items-center gap-2 min-w-0">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent rounded-md"
                    onClick={() => setShowHistory(false)}
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Back to Chat</TooltipContent>
              </Tooltip>
              <div className="flex items-center gap-1.5 min-w-0">
                <History className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                <span className="text-xs font-semibold tracking-tight text-sidebar-foreground truncate">
                  Conversations
                </span>
                {activeConvList && (
                  <Badge
                    variant="secondary"
                    className="text-[10px] px-1.5 py-0 h-4 bg-sidebar-accent text-muted-foreground border border-sidebar-border/70 tabular-nums"
                  >
                    {activeConvList.length}
                  </Badge>
                )}
              </div>
            </div>
            <div className="flex items-center gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-[11px] border-sidebar-border/80 bg-background/40 text-sidebar-foreground hover:bg-sidebar-accent px-2 gap-1 rounded-md"
                    onClick={handleCreateNewConv}
                  >
                    <Plus className="w-3 h-3" />
                    <span>New</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Start new conversation</TooltipContent>
              </Tooltip>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent rounded-md"
                onClick={onToggle}
                title="Collapse AI Panel"
              >
                <X className="w-3.5 h-3.5" />
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2 min-w-0">
              <div className="relative flex size-6 items-center justify-center rounded-md bg-primary/10 border border-primary/20 shrink-0">
                <Sparkles className="w-3.5 h-3.5 text-primary" />
                {isLoading && (
                  <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-primary animate-ping" />
                )}
              </div>
              <span className="text-xs font-semibold tracking-tight text-sidebar-foreground truncate">
                {agentTitle}
              </span>
              <Badge
                variant="secondary"
                className="text-[10px] px-1.5 py-0 h-5 bg-sidebar-accent/70 text-muted-foreground border border-sidebar-border/70 shrink-0 font-medium gap-1.5 flex items-center rounded-md"
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isLoading ? "bg-primary animate-pulse" : "bg-emerald-500"
                  }`}
                />
                {isDesignMode ? "Studio" : "Live Sync"}
              </Badge>
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              {latestActiveCheckpoint && onRevertCheckpoint && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={
                        isLoading ||
                        Boolean(revertingCheckpointId) ||
                        Boolean(redoingCheckpointId)
                      }
                      className="h-7 px-2 text-[11px] border-sidebar-border/80 bg-background/40 text-sidebar-foreground hover:bg-sidebar-accent gap-1 rounded-md"
                      onClick={() => onRevertCheckpoint(latestActiveCheckpoint._id)}
                    >
                      {revertingCheckpointId === latestActiveCheckpoint._id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <RotateCcw className="w-3 h-3" />
                      )}
                      <span>Undo</span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Undo last AI Studio changes</TooltipContent>
                </Tooltip>
              )}

              {nextRedoCheckpoint && onRedoCheckpoint && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={
                        isLoading ||
                        Boolean(revertingCheckpointId) ||
                        Boolean(redoingCheckpointId)
                      }
                      className="h-7 px-2 text-[11px] border-sidebar-border/80 bg-background/40 text-sidebar-foreground hover:bg-sidebar-accent gap-1 rounded-md"
                      onClick={() => onRedoCheckpoint(nextRedoCheckpoint._id)}
                    >
                      {redoingCheckpointId === nextRedoCheckpoint._id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <RotateCw className="w-3 h-3" />
                      )}
                      <span>Redo</span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Redo undone AI Studio changes</TooltipContent>
                </Tooltip>
              )}

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent rounded-md"
                    onClick={() => setShowHistory(true)}
                  >
                    <History className="w-3.5 h-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Conversation History</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent rounded-md"
                    onClick={handleCreateNewConv}
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>New Conversation</TooltipContent>
              </Tooltip>

              {messages.length > 0 && onClearHistory && !isLoading && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-md"
                      onClick={onClearHistory}
                    >
                      <Trash className="w-3.5 h-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Clear current messages</TooltipContent>
                </Tooltip>
              )}

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent rounded-md"
                    onClick={onToggle}
                  >
                    <X className="w-3.5 h-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Collapse AI Panel</TooltipContent>
              </Tooltip>
            </div>
          </>
        )}
      </div>

      {/* Body */}
      {showHistory ? (
        <div className="flex-1 flex flex-col min-h-0 bg-sidebar">
          <div className="p-2.5 border-b border-sidebar-border space-y-2 bg-sidebar">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search conversations..."
                className="w-full text-xs bg-sidebar-accent border border-sidebar-border rounded-md pl-8 pr-3 py-1.5 text-sidebar-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-sidebar-ring"
              />
            </div>

            <div className="flex items-center gap-1 p-0.5 rounded-md bg-sidebar-accent border border-sidebar-border text-[11px]">
              <button
                type="button"
                onClick={() => setHistoryScope("page")}
                className={`flex-1 py-1 px-2 rounded font-medium text-center transition-colors ${
                  historyScope === "page"
                    ? "bg-sidebar text-sidebar-foreground shadow-sm"
                    : "text-muted-foreground hover:text-sidebar-foreground"
                }`}
              >
                This Page
              </button>
              <button
                type="button"
                onClick={() => setHistoryScope("all")}
                className={`flex-1 py-1 px-2 rounded font-medium text-center transition-colors ${
                  historyScope === "all"
                    ? "bg-sidebar text-sidebar-foreground shadow-sm"
                    : "text-muted-foreground hover:text-sidebar-foreground"
                }`}
              >
                All Project Pages
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
            {activeConvList === undefined ? (
              <div className="flex flex-col items-center justify-center h-48 text-muted-foreground gap-2">
                <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
                <span className="text-xs">Loading conversations...</span>
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-52 text-center p-4 text-muted-foreground gap-2.5">
                <div className="w-10 h-10 rounded-full bg-sidebar-accent border border-sidebar-border flex items-center justify-center text-muted-foreground">
                  <History className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs font-medium text-sidebar-foreground">
                    No conversations found
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {searchQuery
                      ? "Try matching different keywords"
                      : "Start a conversation to design and generate your page"}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs border-sidebar-border bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground mt-1"
                  onClick={handleCreateNewConv}
                >
                  <Plus className="w-3.5 h-3.5 mr-1" /> Start New Conversation
                </Button>
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const isActive = conv._id === activeConversationId;
                const isDeleting = deletingConvId === conv._id;

                return (
                  <div
                    key={conv._id}
                    onClick={() => handleSelectConv(conv._id)}
                    className={`group relative flex flex-col gap-1.5 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                      isActive
                        ? "bg-sidebar-accent border-sidebar-border text-sidebar-foreground shadow-sm"
                        : "bg-sidebar hover:bg-sidebar-accent/50 border-sidebar-border/70 hover:border-sidebar-border text-muted-foreground hover:text-sidebar-foreground"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <MessageSquare className="w-3.5 h-3.5 shrink-0 text-primary" />
                        <span
                          className={`text-xs truncate ${
                            isActive
                              ? "text-sidebar-foreground font-semibold"
                              : "text-sidebar-foreground"
                          }`}
                        >
                          {conv.title || "Untitled Conversation"}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {isActive && (
                          <Badge
                            variant="outline"
                            className="text-[9px] px-1.5 py-0 h-4 bg-sidebar text-sidebar-foreground border-sidebar-border font-normal"
                          >
                            Current
                          </Badge>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={isDeleting}
                          onClick={(e) => handleDeleteConv(e, conv._id)}
                          className="h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded"
                          title="Delete conversation"
                        >
                          {isDeleting ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Trash className="w-3 h-3" />
                          )}
                        </Button>
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-muted-foreground pl-5">
                      <div className="flex items-center gap-1">
                        <Clock className="w-3 h-3 text-muted-foreground" />
                        <span>
                          {formatDistanceToNow(
                            new Date(conv.updatedAt || conv._creationTime),
                            { addSuffix: true },
                          )}
                        </span>
                      </div>
                      {historyScope === "all" && conv.nodeId && (
                        <div className="flex items-center gap-1 text-[9px] bg-sidebar-accent px-1.5 py-0.5 rounded border border-sidebar-border text-muted-foreground">
                          <Layers className="w-2.5 h-2.5" />
                          <span className="truncate max-w-[100px]">
                            {conv.nodeId}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="p-2.5 border-t border-sidebar-border bg-sidebar shrink-0">
            <Button
              type="button"
              onClick={handleCreateNewConv}
              className="w-full h-8 text-xs bg-primary hover:bg-primary/90 text-primary-foreground font-medium flex items-center justify-center gap-1.5 shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" /> Start New Conversation
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* Messages Scroll Area (reuses AiPanelChatView components & styling) */}
          <div
            ref={scrollRef}
            className="flex-1 overflow-y-auto px-3 py-3 space-y-4 text-xs bg-sidebar select-text"
          >
            {displayMessages.length === 0 && !isLoading && (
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
                          {agentTitle}
                        </span>
                      </div>
                      <Badge
                        variant="secondary"
                        className="text-[10px] px-1.5 py-0 h-4 bg-sidebar border border-sidebar-border/80 text-muted-foreground font-normal truncate max-w-[140px]"
                      >
                        {pageName}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      {isDesignMode
                        ? "Ask a question, make a quick @mentioned edit, or request a full redesign to get clarifying questions, a roadmap, and verified Studio updates."
                        : "Edit TSX code, build responsive UI components, or fix styling. Changes update the editor and sync to disk in real time."}
                    </p>
                  </CardContent>
                </Card>

                <div className="space-y-1.5 pt-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground px-0.5">
                    Quick UI Actions
                  </span>
                  <div className="grid grid-cols-1 gap-1.5">
                    {QUICK_ACTIONS.map((action) => (
                      <button
                        key={action.label}
                        type="button"
                        onClick={() => setPrompt(action.prompt)}
                        className="w-full text-left p-2 rounded-lg border border-sidebar-border/80 bg-sidebar-accent/30 hover:bg-sidebar-accent hover:border-primary/40 text-sidebar-foreground transition-all group"
                      >
                        <div className="flex items-center justify-between text-xs font-medium">
                          <span className="group-hover:text-primary transition-colors">
                            {action.label}
                          </span>
                          <Sparkles className="w-3 h-3 text-muted-foreground group-hover:text-primary opacity-0 group-hover:opacity-100 transition-opacity" />
                        </div>
                        <p className="text-[10px] text-muted-foreground line-clamp-1 mt-0.5">
                          {action.prompt}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>

                {!isDesignMode && !outputDir && (
                  <div className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-300">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
                    <span>
                      No local folder selected. Pick your local repository folder in the terminal to enable instant file sync & HMR.
                    </span>
                  </div>
                )}
              </div>
            )}

            {displayMessages.map((msg) => {
              if (msg.role === "user") {
                return (
                  <div
                    key={msg.id}
                    className="group/msg flex flex-col items-end gap-1"
                  >
                    <div className="max-w-[88%] px-3.5 py-2 rounded-2xl rounded-br-sm text-xs leading-relaxed border border-sidebar-border/90 bg-muted/90 dark:bg-white/[0.08] text-sidebar-foreground shadow-2xs whitespace-pre-wrap break-words">
                      {msg.content}
                    </div>
                    <span className="text-[10px] text-muted-foreground/75 px-1 opacity-70 group-hover/msg:opacity-100 transition-opacity tabular-nums">
                      {msg.timestamp.toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                );
              }

              const segments = parseAssistantMessageSegments(msg.content);
              const hasTraceWithTools = segments.some(
                (seg) =>
                  seg.kind === "trace" &&
                  seg.steps.some((s) => (s.tools?.length ?? 0) > 0),
              );
              const checkpoint =
                !msg.isStreaming && onRevertCheckpoint
                  ? checkpointsByMessageId?.[msg.id]
                  : undefined;

              return (
                <div key={msg.id} className="group/msg flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="size-5 rounded-md border flex items-center justify-center shrink-0 bg-primary/10 border-primary/20">
                        <Sparkles className="w-3 h-3 text-primary" />
                      </div>
                      <span className="text-[11px] font-semibold text-sidebar-foreground">
                        {agentTitle}
                      </span>
                      {!msg.isStreaming && (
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

                  <div className="pl-7 space-y-2">
                    {Boolean(msg.reasoning?.trim()) && (
                      <AssistantReasoningBlock
                        reasoning={msg.reasoning!.trim()}
                        isActivelyThinking={Boolean(
                          msg.isStreaming && segments.length === 0,
                        )}
                      />
                    )}

                    {msg.isStreaming && segments.length === 0 ? (
                      !msg.reasoning?.trim() ? (
                        <AssistantThinkingIndicator status={streamingStatus} />
                      ) : null
                    ) : (
                      <div className="space-y-1.5">
                        {segments.map((seg, sIdx) =>
                          seg.kind === "trace" ? (
                            <AgentTraceCard
                              key={`trace-${sIdx}`}
                              steps={seg.steps}
                              isStreaming={Boolean(msg.isStreaming)}
                            />
                          ) : seg.kind === "plan" ? (
                            <PlanStepsCard
                              key={`plan-${sIdx}`}
                              steps={seg.steps}
                              isStreaming={Boolean(msg.isStreaming)}
                            />
                          ) : seg.kind === "tools" ? (
                            hasTraceWithTools ? null : (
                              <ToolActivityGroup
                                key={`tools-${sIdx}`}
                                items={seg.items}
                                isStreaming={Boolean(
                                  msg.isStreaming &&
                                    sIdx === segments.length - 1,
                                )}
                              />
                            )
                          ) : (
                            <AssistantMarkdownBody
                              key={`text-${sIdx}`}
                              content={seg.content}
                            />
                          ),
                        )}
                        {msg.isStreaming && streamingContent && (
                          <pre className="font-mono text-[10px] text-sidebar-foreground bg-sidebar-accent/40 p-2 rounded-md border border-sidebar-border whitespace-pre-wrap line-clamp-8 overflow-hidden">
                            {streamingContent.slice(-400)}
                          </pre>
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

                    {checkpoint && onRevertCheckpoint && (
                      <MessageCheckpointBar
                        checkpoint={checkpoint}
                        isLatestActive={
                          checkpoint._id === latestActiveCheckpoint?._id
                        }
                        isNextRedo={checkpoint._id === nextRedoCheckpoint?._id}
                        isReverting={revertingCheckpointId === checkpoint._id}
                        isRedoing={redoingCheckpointId === checkpoint._id}
                        isDisabled={
                          isLoading ||
                          Boolean(revertingCheckpointId) ||
                          Boolean(redoingCheckpointId)
                        }
                        scopeLabel="studio"
                        onRevert={() => onRevertCheckpoint(checkpoint._id)}
                        onRedo={
                          onRedoCheckpoint
                            ? () => onRedoCheckpoint(checkpoint._id)
                            : undefined
                        }
                      />
                    )}
                  </div>
                </div>
              );
            })}

            {isLoading && !hasStreamingAssistantPlaceholder && (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  <div className="size-5 rounded-md bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                    <Sparkles className="w-3 h-3 text-primary" />
                  </div>
                  <span className="text-[11px] font-semibold text-sidebar-foreground">
                    {agentTitle}
                  </span>
                </div>
                <div className="pl-7 space-y-2">
                  <AssistantThinkingIndicator status={streamingStatus} />
                  {streamingContent && (
                    <pre className="font-mono text-[10px] text-sidebar-foreground bg-sidebar-accent/40 p-2 rounded-md border border-sidebar-border whitespace-pre-wrap line-clamp-8 overflow-hidden">
                      {streamingContent.slice(-400)}
                    </pre>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Unified Input Composer (reuses AiPanelChatView composer) */}
          <div className="p-2.5 border-t border-sidebar-border/80 bg-sidebar shrink-0">
            <form
              className="relative"
              onSubmit={(e) => {
                e.preventDefault();
                if (!isLoading && prompt.trim()) {
                  onHoverStudioNode?.(null);
                  onSend();
                }
              }}
            >
              {activeMentionQuery && (
                <StudioComponentMentionPopover
                  items={filteredMentionItems}
                  filterQuery={activeMentionQuery.parsed.rawToken}
                  activeIndex={safeMentionIndex}
                  onHoverIndex={setMentionActiveIndex}
                  onHoverNode={onHoverStudioNode}
                  onSelectItem={handleSelectStudioMention}
                />
              )}
              <InputGroup className="h-auto rounded-xl border-sidebar-border/90 bg-background/50 dark:bg-sidebar-accent/35 shadow-sm focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20">
                <InputGroupTextarea
                  ref={textareaRef}
                  value={prompt}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    const nextCursor = e.target.selectionStart ?? nextVal.length;
                    setDismissedMentionKey(null);
                    setCursorIndex(nextCursor);
                    setPrompt(nextVal);
                  }}
                  onClick={(e) => {
                    setCursorIndex(e.currentTarget.selectionStart ?? prompt.length);
                  }}
                  onKeyUp={(e) => {
                    if (
                      e.key === "ArrowDown" ||
                      e.key === "ArrowUp" ||
                      e.key === "Enter" ||
                      e.key === "Tab" ||
                      e.key === "Escape"
                    ) {
                      return;
                    }
                    setCursorIndex(e.currentTarget.selectionStart ?? prompt.length);
                  }}
                  onKeyDown={(e) => {
                    if (activeMentionQuery) {
                      const count = filteredMentionItems.length;
                      if (e.key === "ArrowDown" && count > 0) {
                        e.preventDefault();
                        setMentionActiveIndex((prev) => (prev + 1) % count);
                        return;
                      }
                      if (e.key === "ArrowUp" && count > 0) {
                        e.preventDefault();
                        setMentionActiveIndex((prev) => (prev - 1 + count) % count);
                        return;
                      }
                      if ((e.key === "Enter" || e.key === "Tab") && count > 0) {
                        e.preventDefault();
                        const chosen = filteredMentionItems[safeMentionIndex];
                        if (chosen) handleSelectStudioMention(chosen);
                        return;
                      }
                      if (e.key === "Escape") {
                        e.preventDefault();
                        setDismissedMentionKey(activeMentionQuery.key);
                        onHoverStudioNode?.(null);
                        return;
                      }
                    }
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      if (!isLoading && prompt.trim()) {
                        onHoverStudioNode?.(null);
                        onSend();
                      }
                    }
                  }}
                  disabled={isLoading}
                  placeholder={
                    isLoading
                      ? `${agentTitle} is working...`
                      : isDesignMode
                        ? `Describe changes for ${pageName}... Type @ to mention a component`
                        : `Describe code changes for ${pageName}... (Enter to send)`
                  }
                  rows={2}
                  className="w-full text-xs px-3 pt-2.5 pb-1.5 text-sidebar-foreground placeholder:text-muted-foreground/80 min-h-[52px] max-h-[160px]"
                />
                <InputGroupAddon
                  align="block-end"
                  className="px-2.5 pb-2 pt-1.5 justify-between gap-2 border-t border-sidebar-border/40"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <AiModelSelector disabled={isLoading} side="top" align="start" />
                    <AiThinkingToggle disabled={isLoading} />
                    {hasCustomCode && onReset && !isLoading && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 text-[10px] text-destructive hover:text-destructive hover:bg-destructive/10 px-1.5"
                        onClick={onReset}
                        title="Reset to compiler-generated version"
                      >
                        <RefreshCw className="w-3 h-3 mr-0.5" /> Reset
                      </Button>
                    )}
                    {isAiEditing && onUnlock && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-6 text-[10px] text-sidebar-foreground border-sidebar-border hover:bg-sidebar-accent px-1.5"
                        onClick={onUnlock}
                        title="Force unlock this node if generation is stuck"
                      >
                        <Unlock className="w-3 h-3 mr-0.5" /> Unlock
                      </Button>
                    )}
                  </div>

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
                      disabled={!prompt.trim()}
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
      )}
    </Resizable>
  );
}
