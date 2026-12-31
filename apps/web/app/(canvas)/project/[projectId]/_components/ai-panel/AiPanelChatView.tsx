"use client";

import React, { useRef, useEffect, useState, useMemo, useCallback } from "react";
import {
  AlertCircle,
  Send,
  Sparkles,
  Square,
  Copy,
  Check,
  LayoutGrid,
  Brain,
  ChevronDown,
  ChevronRight,
  LocateFixed,
  Play,
  Clock,
  X,
} from "lucide-react";
import {
  useBackendCanvasStore,
  getCombinedCanvasNodes,
} from "@/lib/stores/backendCanvasStore";
import { useSimulationStore } from "@/lib/stores/simulationStore";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Card, CardContent } from "@workspace/ui/components/card";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupTextarea,
} from "@workspace/ui/components/input-group";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { Spinner } from "@workspace/ui/components/spinner";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Id } from "@workspace/backend/_generated/dataModel";
import type { CanvasContextReference } from "@workspace/types";
import {
  AiChatCheckpoint,
  Message,
  QueuedAiMessage,
} from "./types";
import {
  formatCanvasNodeMentions,
  hasNodeAddingTools,
  parseAssistantMessageSegments,
} from "./aiMessageUtils";
import { isAssistantErrorMessage } from "./chatSessionState";
import dynamic from "next/dynamic";
import { ToolActivityGroup } from "./ToolActivityGroup";
import { PlanStepsCard } from "./PlanStepsCard";
import { AgentTraceCard } from "./AgentTraceCard";
const MermaidDiagram = dynamic(
  () => import("./MermaidDiagram").then((m) => m.MermaidDiagram),
  { ssr: false },
);
import {
  AiModelSelector,
  AiThinkingToggle,
} from "./AiModelSelector";
import { NodeMentionPopover } from "./NodeMentionPopover";
import { MessageCheckpointBar } from "./MessageCheckpointBar";
import {
  applyMentionSelection,
  buildMentionNodeTree,
  finalizeMentionAtCurrentPath,
  findMentionsInText,
  parseActiveMentionQuery,
  resolveMentionMenuState,
  type MentionNodeItem,
  type MentionPartItem,
} from "./nodeMentionUtils";

interface AiPanelChatViewProps {
  sessionKey?: string;
  messages: Message[];
  queuedMessages?: QueuedAiMessage[];
  onRemoveQueuedMessage?: (id: string) => void;
  onClearQueuedMessages?: () => void;
  onRunQueuedMessages?: () => void;
  input: string;
  setInput: (value: string) => void;
  isLoading: boolean;
  streamingStatus: string;
  nodeCount?: number;
  edgeCount?: number;
  checkpointsByMessageId?: Record<string, AiChatCheckpoint>;
  latestActiveCheckpointId?: Id<"project_ai_checkpoints">;
  nextRedoCheckpointId?: Id<"project_ai_checkpoints">;
  revertingCheckpointId?: string | null;
  redoingCheckpointId?: string | null;
  onRevertCheckpoint?: (checkpointId: Id<"project_ai_checkpoints">) => void;
  onRedoCheckpoint?: (checkpointId: Id<"project_ai_checkpoints">) => void;
  onAutoLayout?: () => void;
  onSubmit: (
    e?: React.FormEvent | React.KeyboardEvent,
    promptOverride?: string,
    submitOptions?: { references?: CanvasContextReference[] },
  ) => void;
  onContinue?: () => void;
  onStop: () => void;
}

export function AssistantThinkingIndicator({ status }: { status: string }) {
  return (
    <div className="space-y-2 py-0.5" data-testid="assistant-thinking-indicator">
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

export function AssistantReasoningBlock({
  reasoning,
  isActivelyThinking,
}: {
  reasoning: string;
  isActivelyThinking: boolean;
}) {
  const [isOpen, setIsOpen] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);
  const shouldAutoScrollRef = useRef(true);

  useEffect(() => {
    if (isOpen && shouldAutoScrollRef.current && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [reasoning, isOpen]);

  const handleToggle = () => {
    setIsOpen((prev) => {
      const next = !prev;
      if (next) {
        shouldAutoScrollRef.current = true;
      }
      return next;
    });
  };

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldAutoScrollRef.current = distanceFromBottom <= 16;
  };

  return (
    <div className="rounded-lg border border-sidebar-border/80 bg-sidebar-accent/35 overflow-hidden">
      <button
        type="button"
        onClick={handleToggle}
        className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-left text-[11px] text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent/50 transition-colors"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {isActivelyThinking ? (
            <Spinner className="size-3 text-primary shrink-0" />
          ) : (
            <Brain className="w-3 h-3 text-primary/80 shrink-0" />
          )}
          <span className="font-medium truncate">
            {isActivelyThinking ? "Thinking..." : "Thought process"}
          </span>
        </div>
        {isOpen ? (
          <ChevronDown className="w-3 h-3 shrink-0 opacity-70" />
        ) : (
          <ChevronRight className="w-3 h-3 shrink-0 opacity-70" />
        )}
      </button>
      {isOpen && (
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="px-2.5 pb-2 pt-1 max-h-44 overflow-y-auto border-t border-sidebar-border/50 text-[11px] leading-relaxed text-muted-foreground/90 whitespace-pre-wrap break-words font-mono"
        >
          {reasoning}
        </div>
      )}
    </div>
  );
}

export function CopyMessageButton({ text }: { text: string }) {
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
  sessionKey,
  messages,
  queuedMessages = [],
  onRemoveQueuedMessage,
  onClearQueuedMessages,
  onRunQueuedMessages,
  input,
  setInput,
  isLoading,
  streamingStatus,
  nodeCount = 0,
  edgeCount = 0,
  checkpointsByMessageId,
  latestActiveCheckpointId,
  nextRedoCheckpointId,
  revertingCheckpointId,
  redoingCheckpointId,
  onRevertCheckpoint,
  onRedoCheckpoint,
  onAutoLayout,
  onSubmit,
  onContinue,
  onStop,
}: AiPanelChatViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const shouldAutoScrollRef = useRef(true);
  const lastScrollTopRef = useRef(0);
  const prevMessagesLengthRef = useRef(messages.length);
  const prevSessionKeyRef = useRef(sessionKey);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const canvasNodes = useBackendCanvasStore(getCombinedCanvasNodes);
  const canvasEdges = useBackendCanvasStore((s) => s.edges);
  const canvasEndpoints = useBackendCanvasStore((s) => s.endpoints);
  const canvasEvents = useBackendCanvasStore((s) => s.events);
  const simulationTestCases = useSimulationStore((s) => s.testCases);
  const focusNodeOnCanvas = useBackendCanvasStore((s) => s.focusNodeOnCanvas);

  const [cursorIndex, setCursorIndex] = useState<number>(0);
  const [dismissedMentionKey, setDismissedMentionKey] = useState<string | null>(null);
  const [mentionActiveIndex, setMentionActiveIndex] = useState<number>(0);

  const mentionNodeTree = useMemo(
    () =>
      buildMentionNodeTree(
        canvasNodes,
        canvasEndpoints,
        canvasEvents,
        simulationTestCases,
        canvasEdges,
      ),
    [canvasNodes, canvasEndpoints, canvasEvents, simulationTestCases, canvasEdges],
  );

  const activeMentionQuery = useMemo(() => {
    return parseActiveMentionQuery(input, cursorIndex);
  }, [input, cursorIndex]);

  const activeMentionKey = activeMentionQuery
    ? `${activeMentionQuery.startIndex}:${activeMentionQuery.rawToken}`
    : null;

  const mentionMenuState = useMemo(() => {
    if (
      !activeMentionQuery ||
      (dismissedMentionKey && dismissedMentionKey === activeMentionKey)
    ) {
      return null;
    }
    const resolved = resolveMentionMenuState(mentionNodeTree, activeMentionQuery);
    return resolved.level === "unresolved" ? null : resolved;
  }, [activeMentionQuery, activeMentionKey, dismissedMentionKey, mentionNodeTree]);

  useEffect(() => {
    setMentionActiveIndex(0);
  }, [mentionMenuState?.level, mentionMenuState?.currentPath, mentionMenuState?.filterQuery]);

  const applyMentionInputUpdate = useCallback(
    (nextText: string, nextCursor: number) => {
      setDismissedMentionKey(null);
      setInput(nextText);
      setCursorIndex(nextCursor);
      requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(nextCursor, nextCursor);
        }
      });
    },
    [setInput],
  );

  const handleSelectMentionNode = useCallback(
    (node: MentionNodeItem) => {
      if (!activeMentionQuery) return;
      const { nextText, nextCursorIndex } = applyMentionSelection({
        text: input,
        parsed: activeMentionQuery,
        breadcrumbs: [],
        selectedSlug: node.slug,
        hasChildren: node.children.length > 0,
      });
      applyMentionInputUpdate(nextText, nextCursorIndex);
    },
    [activeMentionQuery, input, applyMentionInputUpdate],
  );

  const handleSelectMentionPart = useCallback(
    (part: MentionPartItem) => {
      if (!activeMentionQuery || !mentionMenuState || mentionMenuState.level !== "part") {
        return;
      }
      const { nextText, nextCursorIndex } = applyMentionSelection({
        text: input,
        parsed: activeMentionQuery,
        breadcrumbs: mentionMenuState.breadcrumbs,
        selectedSlug: part.slug,
        hasChildren: Boolean(part.children && part.children.length > 0),
      });
      applyMentionInputUpdate(nextText, nextCursorIndex);
    },
    [activeMentionQuery, mentionMenuState, input, applyMentionInputUpdate],
  );

  const handleUseCurrentMentionPath = useCallback(() => {
    if (!activeMentionQuery || !mentionMenuState || mentionMenuState.level !== "part") {
      return;
    }
    const { nextText, nextCursorIndex } = finalizeMentionAtCurrentPath({
      text: input,
      parsed: activeMentionQuery,
      currentPath: mentionMenuState.currentPath,
    });
    applyMentionInputUpdate(nextText, nextCursorIndex);
  }, [activeMentionQuery, mentionMenuState, input, applyMentionInputUpdate]);

  const handleNavigateBackMention = useCallback(() => {
    if (!activeMentionQuery || activeMentionQuery.segments.length < 2) return;
    const before = input.slice(0, activeMentionQuery.startIndex);
    const after = input.slice(activeMentionQuery.endIndex);
    // Drop current filter segment + previous parent segment to step up one level
    const parentSegments = activeMentionQuery.segments.slice(0, -2);
    const nextToken =
      parentSegments.length > 0 ? `@${parentSegments.join(":")}:` : "@";
    const nextText = `${before}${nextToken}${after}`;
    const nextCursor = before.length + nextToken.length;
    applyMentionInputUpdate(nextText, nextCursor);
  }, [activeMentionQuery, input, applyMentionInputUpdate]);

  const scrollToBottom = useCallback(() => {
    shouldAutoScrollRef.current = true;
    setShowScrollToBottom(false);
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
      lastScrollTopRef.current = el.scrollTop;
    }
  }, []);

  const handleMessagesScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      if (e.target !== e.currentTarget) return;
      const el = scrollRef.current;
      if (!el) return;
      const distanceFromBottom =
        el.scrollHeight - el.scrollTop - el.clientHeight;
      const scrolledUp = el.scrollTop < lastScrollTopRef.current;
      lastScrollTopRef.current = el.scrollTop;

      if (scrolledUp && distanceFromBottom > 4) {
        shouldAutoScrollRef.current = false;
      } else {
        shouldAutoScrollRef.current = distanceFromBottom <= 16;
      }

      const hasOverflow = el.scrollHeight - el.clientHeight > 16;
      setShowScrollToBottom(!shouldAutoScrollRef.current && hasOverflow);
    },
    [],
  );

  useEffect(() => {
    const sessionChanged = prevSessionKeyRef.current !== sessionKey;
    prevSessionKeyRef.current = sessionKey;

    const prevLength = prevMessagesLengthRef.current;
    prevMessagesLengthRef.current = messages.length;
    const lastMsg = messages[messages.length - 1];
    const appendedUserMessage =
      messages.length > prevLength && lastMsg?.role === "user";

    if (sessionChanged || messages.length === 0 || appendedUserMessage) {
      shouldAutoScrollRef.current = true;
      setShowScrollToBottom(false);
    }

    const el = scrollRef.current;
    if (!el) return;

    if (shouldAutoScrollRef.current) {
      el.scrollTop = el.scrollHeight;
      lastScrollTopRef.current = el.scrollTop;
      setShowScrollToBottom(false);
    } else {
      const hasOverflow = el.scrollHeight - el.clientHeight > 16;
      const distanceFromBottom =
        el.scrollHeight - el.scrollTop - el.clientHeight;
      setShowScrollToBottom(hasOverflow && distanceFromBottom > 16);
    }
  }, [messages, streamingStatus, isLoading, sessionKey]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  const lastMessage = messages[messages.length - 1];
  const hasTrailingAssistantMessage = lastMessage?.role === "assistant";

  const composerPlaceholder = isLoading
    ? "Type a follow-up message to queue while AI Architect works..."
    : "Ask a question, request a feature, or give a direct command (e.g., Add a Postgres table, /users API, or wire auth)...";

  const handleComposerSubmit = useCallback(
    (e?: React.FormEvent | React.KeyboardEvent) => {
      if (input.trim() && !isLoading) {
        shouldAutoScrollRef.current = true;
        setShowScrollToBottom(false);
      }
      onSubmit(e);
    },
    [input, isLoading, onSubmit],
  );

  const handleContinueClick = useCallback(() => {
    if (!onContinue) return;
    shouldAutoScrollRef.current = true;
    setShowScrollToBottom(false);
    onContinue();
  }, [onContinue]);

  return (
    <>
      {/* Messages Scroll Area */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        <div
          className="flex-1 overflow-y-auto px-3 py-3 space-y-4 text-xs bg-sidebar select-text"
          ref={scrollRef}
          onScroll={handleMessagesScroll}
          data-testid="ai-panel-messages-scroll"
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
                      AI Architect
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
                  Tell me what to add, edit, wire, or explain on your canvas. Use{" "}
                  <span className="font-medium text-sidebar-foreground">@</span>{" "}
                  to target specific nodes, endpoints, or sections.
                </p>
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
          const hasTraceWithTools = segments.some(
            (seg) =>
              seg.kind === "trace" &&
              seg.steps.some((s) => (s.tools?.length ?? 0) > 0),
          );
          const hasNodeAdditions = hasNodeAddingTools(segments);
          const showLayoutChip =
            msg.role === "assistant" &&
            isLast &&
            !isLoading &&
            hasNodeAdditions &&
            Boolean(onAutoLayout);
          const isErrorMsg =
            msg.role === "assistant" &&
            !msg.isStreaming &&
            isAssistantErrorMessage(msg);
          const showContinueButton =
            isErrorMsg &&
            isLast &&
            !isLoading &&
            Boolean(onContinue);

          if (msg.role === "user") {
            const matchedMentions = findMentionsInText(msg.content, mentionNodeTree);
            let renderedContent: React.ReactNode = (
              <span className="whitespace-pre-wrap break-words">{msg.content}</span>
            );

            if (matchedMentions.length > 0) {
              const parts: React.ReactNode[] = [];
              let cursor = 0;
              matchedMentions.forEach((m, mIdx) => {
                if (m.start > cursor) {
                  parts.push(
                    <span key={`txt-${mIdx}`} className="whitespace-pre-wrap break-words">
                      {msg.content.slice(cursor, m.start)}
                    </span>,
                  );
                }
                parts.push(
                  <button
                    key={`mention-${mIdx}`}
                    type="button"
                    onClick={() => focusNodeOnCanvas(m.node.nodeId)}
                    title={`Focus ${m.node.label} on canvas`}
                    className="inline-flex items-center gap-1 px-1.5 py-0.2 mx-0.5 rounded-md border border-primary/35 bg-primary/10 text-primary hover:bg-primary/20 text-[11px] font-medium cursor-pointer transition-colors align-baseline break-all"
                  >
                    <LocateFixed className="w-2.5 h-2.5 shrink-0" />
                    <span>{m.raw}</span>
                  </button>,
                );
                cursor = m.end;
              });
              if (cursor < msg.content.length) {
                parts.push(
                  <span key="txt-tail" className="whitespace-pre-wrap break-words">
                    {msg.content.slice(cursor)}
                  </span>,
                );
              }
              renderedContent = parts;
            }

            return (
              <div
                key={idx}
                className="group/msg flex flex-col items-end gap-1"
              >
                <div className="max-w-[88%] px-3.5 py-2 rounded-2xl rounded-br-sm text-xs leading-relaxed border border-sidebar-border/90 bg-muted/90 dark:bg-white/[0.08] text-sidebar-foreground shadow-2xs">
                  {renderedContent}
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
                  <div
                    className={`size-5 rounded-md border flex items-center justify-center shrink-0 ${
                      isErrorMsg
                        ? "bg-destructive/10 border-destructive/30"
                        : "bg-primary/10 border-primary/20"
                    }`}
                  >
                    {isErrorMsg ? (
                      <AlertCircle className="w-3 h-3 text-destructive" />
                    ) : (
                      <Sparkles className="w-3 h-3 text-primary" />
                    )}
                  </div>
                  <span className="text-[11px] font-semibold text-sidebar-foreground">
                    AI Architect
                  </span>
                  {isErrorMsg && (
                    <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-medium bg-destructive/10 text-destructive border border-destructive/25">
                      Error
                    </span>
                  )}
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
                {Boolean(msg.reasoning?.trim()) && (
                  <AssistantReasoningBlock
                    reasoning={msg.reasoning!.trim()}
                    isActivelyThinking={Boolean(msg.isStreaming && segments.length === 0)}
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
                            isStreaming={Boolean(msg.isStreaming && sIdx === segments.length - 1)}
                          />
                        )
                      ) : (
                        <div
                          key={`text-${sIdx}`}
                          className={
                            isErrorMsg && sIdx === segments.length - 1
                              ? "rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive dark:text-red-300 prose prose-xs dark:prose-invert max-w-none prose-p:leading-relaxed prose-p:text-inherit prose-strong:text-inherit prose-code:text-[11px] prose-code:bg-destructive/15 prose-code:px-1 prose-code:py-0.5 prose-code:rounded"
                              : "prose prose-xs dark:prose-invert max-w-none text-sidebar-foreground/95 prose-p:leading-relaxed prose-code:text-[11px] prose-code:bg-sidebar-accent prose-code:px-1 prose-code:py-0.5 prose-code:rounded prose-pre:bg-sidebar-accent/70 prose-pre:border prose-pre:border-sidebar-border prose-headings:text-xs prose-headings:font-semibold prose-headings:mt-2 prose-headings:mb-1"
                          }
                        >
                          <ReactMarkdown
                            remarkPlugins={[remarkGfm]}
                            urlTransform={(url) =>
                              url.startsWith("node:") ? url : defaultUrlTransform(url)
                            }
                            components={{
                              a: ({ href, children, ...props }) => {
                                if (typeof href === "string" && href.startsWith("node:")) {
                                  const targetNodeId = href.slice("node:".length).trim();
                                  return (
                                    <button
                                      type="button"
                                      onClick={() => focusNodeOnCanvas(targetNodeId)}
                                      title="Locate & highlight on canvas"
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded-md border border-primary/35 bg-primary/10 text-primary hover:bg-primary/20 text-[11px] font-medium cursor-pointer transition-colors align-baseline"
                                    >
                                      <LocateFixed className="w-2.5 h-2.5 shrink-0" />
                                      <span>{children}</span>
                                    </button>
                                  );
                                }
                                return (
                                  <a
                                    href={href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-primary underline underline-offset-2 hover:opacity-80"
                                    {...props}
                                  >
                                    {children}
                                  </a>
                                );
                              },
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
                            {formatCanvasNodeMentions(seg.content, canvasNodes)}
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

                {(showContinueButton || (showLayoutChip && onAutoLayout)) && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {showContinueButton && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-6 text-[11px] px-2 border-destructive/40 bg-destructive/10 hover:bg-destructive/20 text-destructive gap-1 rounded-md"
                        onClick={handleContinueClick}
                      >
                        <Play className="w-3 h-3" />
                        Continue
                      </Button>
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

                {(() => {
                  const checkpoint =
                    !msg.isStreaming && msg.id
                      ? checkpointsByMessageId?.[msg.id]
                      : undefined;
                  if (!checkpoint || !onRevertCheckpoint) return null;
                  return (
                    <MessageCheckpointBar
                      checkpoint={checkpoint}
                      isLatestActive={checkpoint._id === latestActiveCheckpointId}
                      isNextRedo={checkpoint._id === nextRedoCheckpointId}
                      isReverting={revertingCheckpointId === checkpoint._id}
                      isRedoing={redoingCheckpointId === checkpoint._id}
                      isDisabled={
                        isLoading ||
                        Boolean(revertingCheckpointId) ||
                        Boolean(redoingCheckpointId)
                      }
                      onRevert={() => onRevertCheckpoint(checkpoint._id)}
                      onRedo={
                        onRedoCheckpoint
                          ? () => onRedoCheckpoint(checkpoint._id)
                          : undefined
                      }
                    />
                  );
                })()}
              </div>
            </div>
          );
        })}

        {/* Immediate in-feed working state if loading starts before an assistant message exists */}
        {isLoading && !hasTrailingAssistantMessage && (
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
        {showScrollToBottom && (
          <button
            type="button"
            onClick={scrollToBottom}
            aria-label="Scroll to latest messages"
            title="Scroll to latest messages"
            className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-sidebar-border bg-sidebar/95 backdrop-blur-xs shadow-md text-[11px] font-medium text-sidebar-foreground hover:bg-sidebar-accent transition-colors cursor-pointer"
          >
            <ChevronDown className="w-3 h-3" />
            <span>{isLoading ? "Latest" : "Bottom"}</span>
          </button>
        )}
      </div>

      {/* Waiting / Queued Messages Stack */}
      {queuedMessages.length > 0 && (
        <div
          className="px-2.5 pt-2 pb-1.5 border-t border-sidebar-border/80 bg-sidebar-accent/25 shrink-0 space-y-1.5"
          data-testid="ai-panel-queued-stack"
        >
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-1.5 text-[10px] font-medium text-muted-foreground">
              <Clock className="w-3 h-3 text-primary/80 shrink-0" />
              <span>Waiting queue ({queuedMessages.length})</span>
            </div>
            <div className="flex items-center gap-1">
              {!isLoading && onRunQueuedMessages && (
                <button
                  type="button"
                  onClick={onRunQueuedMessages}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium text-primary hover:bg-primary/10 transition-colors cursor-pointer"
                  title="Send next queued message"
                >
                  <Play className="w-2.5 h-2.5" />
                  <span>Send next</span>
                </button>
              )}
              {onClearQueuedMessages && (
                <button
                  type="button"
                  onClick={onClearQueuedMessages}
                  className="px-1.5 py-0.5 rounded text-[10px] text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent transition-colors cursor-pointer"
                  title="Clear waiting queue"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="max-h-28 overflow-y-auto space-y-1 pr-0.5">
            {queuedMessages.map((qMsg, qIdx) => (
              <div
                key={qMsg.id}
                className="flex items-start justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-sidebar-border/80 bg-sidebar text-[11px] text-sidebar-foreground"
              >
                <div className="flex items-start gap-1.5 min-w-0 flex-1">
                  <span className="inline-flex items-center justify-center min-w-4 h-4 px-1 rounded bg-sidebar-accent text-[10px] font-medium text-muted-foreground tabular-nums shrink-0 mt-0.5">
                    {qIdx + 1}
                  </span>
                  <span className="line-clamp-2 break-words leading-relaxed">
                    {qMsg.content}
                  </span>
                </div>
                {onRemoveQueuedMessage && (
                  <button
                    type="button"
                    onClick={() => onRemoveQueuedMessage(qMsg.id)}
                    aria-label={`Remove queued message ${qIdx + 1}`}
                    title="Remove from queue"
                    className="p-0.5 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors shrink-0 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Unified Input Composer */}
      <div className="p-2.5 border-t border-sidebar-border/80 bg-sidebar shrink-0">
        <form className="relative" onSubmit={handleComposerSubmit}>
          {mentionMenuState && (
            <NodeMentionPopover
              menuState={mentionMenuState}
              activeIndex={Math.min(
                mentionActiveIndex,
                Math.max(0, mentionMenuState.items.length - 1),
              )}
              onHoverIndex={setMentionActiveIndex}
              onSelectNode={handleSelectMentionNode}
              onSelectPart={handleSelectMentionPart}
              onUseCurrentPath={handleUseCurrentMentionPath}
              onNavigateBack={handleNavigateBackMention}
            />
          )}
          <InputGroup className="h-auto rounded-xl border-sidebar-border/90 bg-background/50 dark:bg-sidebar-accent/35 shadow-sm focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20">
            <InputGroupTextarea
              ref={textareaRef}
              value={input}
              onChange={(e) => {
                const nextValue = e.target.value;
                const nextCursor = e.target.selectionStart ?? nextValue.length;
                setDismissedMentionKey(null);
                setCursorIndex(nextCursor);
                setInput(nextValue);
              }}
              onClick={(e) => {
                setCursorIndex(e.currentTarget.selectionStart ?? input.length);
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
                setCursorIndex(e.currentTarget.selectionStart ?? input.length);
              }}
              onKeyDown={(e) => {
                if (mentionMenuState) {
                  const itemCount = mentionMenuState.items.length;
                  const safeIdx = Math.min(
                    mentionActiveIndex,
                    Math.max(0, itemCount - 1),
                  );

                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    if (itemCount > 0) {
                      setMentionActiveIndex((safeIdx + 1) % itemCount);
                    }
                    return;
                  }
                  if (e.key === "ArrowUp") {
                    e.preventDefault();
                    if (itemCount > 0) {
                      setMentionActiveIndex((safeIdx - 1 + itemCount) % itemCount);
                    }
                    return;
                  }
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setDismissedMentionKey(activeMentionKey);
                    return;
                  }
                  if (
                    e.key === " " &&
                    mentionMenuState.level === "part" &&
                    activeMentionQuery?.rawToken.endsWith(":")
                  ) {
                    e.preventDefault();
                    handleUseCurrentMentionPath();
                    return;
                  }
                  if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
                    if (itemCount > 0) {
                      e.preventDefault();
                      if (mentionMenuState.level === "node") {
                        const chosen = mentionMenuState.items[safeIdx];
                        if (chosen) handleSelectMentionNode(chosen);
                      } else {
                        const chosen = mentionMenuState.items[safeIdx];
                        if (chosen) handleSelectMentionPart(chosen);
                      }
                      return;
                    }
                    if (e.key === "Tab" && mentionMenuState.level === "part") {
                      e.preventDefault();
                      handleUseCurrentMentionPath();
                      return;
                    }
                  }
                }

                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleComposerSubmit(e);
                }
              }}
              placeholder={composerPlaceholder}
              className="w-full text-xs px-3 pt-2.5 pb-1.5 text-sidebar-foreground placeholder:text-muted-foreground/80 min-h-[52px] max-h-[160px]"
              rows={2}
            />
            <InputGroupAddon
              align="block-end"
              className="px-2.5 pb-2 pt-1.5 justify-between gap-2 border-t border-sidebar-border/40"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <AiModelSelector disabled={isLoading} side="top" align="start" />
                <AiThinkingToggle disabled={isLoading} />
              </div>

              {isLoading ? (
                <div className="flex items-center gap-1.5 shrink-0">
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
                  <Button
                    type="submit"
                    disabled={!input.trim()}
                    size="sm"
                    title="Queue message to send after current response (Enter to queue, Shift+Enter for newline)"
                    className="h-7 px-2.5 text-[11px] font-medium flex items-center gap-1.5 shadow-xs rounded-lg shrink-0"
                  >
                    <Send className="w-3 h-3" />
                    Queue
                  </Button>
                </div>
              ) : (
                <Button
                  type="submit"
                  disabled={!input.trim()}
                  size="sm"
                  title="Send message (Enter to send, Shift+Enter for newline)"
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
