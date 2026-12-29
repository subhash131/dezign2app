"use client";

import React from "react";
import {
  Sparkles,
  Trash,
  History,
  Plus,
  ArrowLeft,
  X,
  Loader2,
  RotateCcw,
  RotateCw,
} from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { Badge } from "@workspace/ui/components/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/tooltip";
import { AiChatCheckpoint } from "./types";

interface AiPanelHeaderProps {
  showHistory: boolean;
  chatsCount?: number;
  hasMessages: boolean;
  isLoading: boolean;
  nodeCount?: number;
  canvasView?: string;
  latestActiveCheckpoint?: AiChatCheckpoint;
  nextRedoCheckpoint?: AiChatCheckpoint;
  revertingCheckpointId?: string | null;
  redoingCheckpointId?: string | null;
  onUndoLatestAiChange?: () => void;
  onRedoLatestAiChange?: () => void;
  onBackToChat: () => void;
  onOpenHistory: () => void;
  onNewChat: () => void;
  onClearHistory?: () => void;
  onClose: () => void;
}

export function AiPanelHeader({
  showHistory,
  chatsCount,
  hasMessages,
  isLoading,
  nodeCount = 0,
  canvasView = "architecture",
  latestActiveCheckpoint,
  nextRedoCheckpoint,
  revertingCheckpointId,
  redoingCheckpointId,
  onUndoLatestAiChange,
  onRedoLatestAiChange,
  onBackToChat,
  onOpenHistory,
  onNewChat,
  onClearHistory,
  onClose,
}: AiPanelHeaderProps) {
  const viewLabel = canvasView === "schema" ? "Schema" : "Architecture";

  return (
    <div className="h-11 px-3 border-b border-sidebar-border/80 flex items-center justify-between gap-2 shrink-0 bg-sidebar/95 backdrop-blur-xs select-none">
      {showHistory ? (
        /* History Header */
        <>
          <div className="flex items-center gap-2 min-w-0">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent rounded-md"
                  onClick={onBackToChat}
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
              {chatsCount !== undefined && (
                <Badge
                  variant="secondary"
                  className="text-[10px] px-1.5 py-0 h-4 bg-sidebar-accent text-muted-foreground border border-sidebar-border/70 tabular-nums"
                >
                  {chatsCount}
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
                  onClick={onNewChat}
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
              onClick={onClose}
              title="Collapse AI Panel"
            >
              <X className="w-3.5 h-3.5" />
            </Button>
          </div>
        </>
      ) : (
        /* Active Chat Header */
        <>
          <div className="flex items-center gap-2 min-w-0">
            <div className="relative flex size-6 items-center justify-center rounded-md bg-primary/10 border border-primary/20 shrink-0">
              <Sparkles className="w-3.5 h-3.5 text-primary" />
              {isLoading && (
                <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-primary animate-ping" />
              )}
            </div>
            <span className="text-xs font-semibold tracking-tight text-sidebar-foreground truncate">
              AI Architect
            </span>
            <Badge
              variant="secondary"
              className="text-[10px] px-1.5 py-0 h-5 bg-sidebar-accent/70 text-muted-foreground border border-sidebar-border/70 shrink-0 font-medium gap-1.5 flex items-center rounded-md"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isLoading
                    ? "bg-primary animate-pulse"
                    : nodeCount > 0
                      ? "bg-emerald-500"
                      : "bg-muted-foreground/50"
                }`}
              />
              {nodeCount > 0 ? `${viewLabel} · ${nodeCount}` : viewLabel}
            </Badge>
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            {latestActiveCheckpoint && onUndoLatestAiChange && (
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
                    onClick={onUndoLatestAiChange}
                  >
                    {revertingCheckpointId === latestActiveCheckpoint._id ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <RotateCcw className="w-3 h-3" />
                    )}
                    <span>Undo</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Undo last AI canvas changes</TooltipContent>
              </Tooltip>
            )}

            {nextRedoCheckpoint && onRedoLatestAiChange && (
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
                    onClick={onRedoLatestAiChange}
                  >
                    {redoingCheckpointId === nextRedoCheckpoint._id ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <RotateCw className="w-3 h-3" />
                    )}
                    <span>Redo</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Redo undone AI canvas changes</TooltipContent>
              </Tooltip>
            )}

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent rounded-md"
                  onClick={onOpenHistory}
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
                  onClick={onNewChat}
                >
                  <Plus className="w-3.5 h-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>New Conversation</TooltipContent>
            </Tooltip>

            {hasMessages && onClearHistory && !isLoading && (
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
                  onClick={onClose}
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
  );
}
