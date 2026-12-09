"use client";

import React, { useState } from "react";
import {
  Sparkles,
  Trash,
  History,
  Plus,
  ArrowLeft,
  X,
  Layers,
  ChevronDown,
  Check,
  Loader2,
  Pencil,
  RotateCcw,
} from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { Badge } from "@workspace/ui/components/badge";
import { Input } from "@workspace/ui/components/input";
import { Separator } from "@workspace/ui/components/separator";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/tooltip";
import { AiChatCheckpoint, ProjectPhaseSummary } from "./types";

interface AiPanelHeaderProps {
  showHistory: boolean;
  chatsCount?: number;
  hasMessages: boolean;
  isLoading: boolean;
  nodeCount?: number;
  canvasView?: string;
  activePhase?: number;
  phases?: ProjectPhaseSummary[];
  isCreatingPhase?: boolean;
  latestActiveCheckpoint?: AiChatCheckpoint;
  revertingCheckpointId?: string | null;
  onUndoLatestAiChange?: () => void;
  onSelectPhase?: (phase: number) => void;
  onCreatePhase?: (phaseLabel?: string) => void;
  onRenamePhase?: (phase: number, phaseLabel: string) => void;
  onBackToChat: () => void;
  onOpenHistory: () => void;
  onNewChat: () => void;
  onClearHistory?: () => void;
  onClose: () => void;
}

function getPhaseStatusBadge(phase: ProjectPhaseSummary): string {
  if (phase.planStatus === "edges_built") return "Built";
  if (phase.planStatus === "nodes_built" || phase.planStatus === "nodes_approved") {
    return "Nodes";
  }
  if (phase.planStatus === "schema_built" || phase.planStatus === "schema_approved") {
    return "Schema";
  }
  if (phase.planStatus === "approved") return "Design ready";
  if (phase.planStatus === "proposed") return "Design draft";
  if (phase.reqStatus === "confirmed") return "Specs ready";
  if (phase.functional.length > 0 || phase.nonFunctional.length > 0) return "Specs draft";
  return "Empty";
}

export function AiPanelHeader({
  showHistory,
  chatsCount,
  hasMessages,
  isLoading,
  nodeCount = 0,
  canvasView = "graph",
  activePhase = 1,
  phases = [],
  isCreatingPhase = false,
  latestActiveCheckpoint,
  revertingCheckpointId,
  onUndoLatestAiChange,
  onSelectPhase,
  onCreatePhase,
  onRenamePhase,
  onBackToChat,
  onOpenHistory,
  onNewChat,
  onClearHistory,
  onClose,
}: AiPanelHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [editingPhase, setEditingPhase] = useState<number | null>(null);
  const [editingLabel, setEditingLabel] = useState("");
  const [newPhaseName, setNewPhaseName] = useState("");

  const viewLabel = canvasView === "schema" ? "Schema" : "Graph";
  const nextPhaseNumber =
    (phases.length > 0 ? Math.max(...phases.map((p) => p.phase)) : activePhase) + 1;
  const activePhaseSummary = phases.find((p) => p.phase === activePhase);
  const activePhaseDisplayLabel = activePhaseSummary?.phaseLabel;

  const commitRename = () => {
    if (editingPhase === null || !onRenamePhase) return;
    onRenamePhase(editingPhase, editingLabel);
    setEditingPhase(null);
    setEditingLabel("");
  };

  const handleCreateNamedPhase = () => {
    if (!onCreatePhase || isLoading || isCreatingPhase) return;
    onCreatePhase(newPhaseName.trim() || undefined);
    setNewPhaseName("");
    setMenuOpen(false);
  };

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
            {onSelectPhase && (
              <>
                <DropdownMenu
                  open={menuOpen}
                  onOpenChange={(open) => {
                    setMenuOpen(open);
                    if (!open) {
                      setEditingPhase(null);
                      setEditingLabel("");
                    }
                  }}
                >
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={isCreatingPhase}
                          className="h-7 px-2 text-[11px] font-medium border-sidebar-border/80 bg-background/40 hover:bg-sidebar-accent text-sidebar-foreground gap-1.5 max-w-[144px] rounded-md"
                        >
                          {isCreatingPhase ? (
                            <Loader2 className="w-3 h-3 animate-spin text-primary shrink-0" />
                          ) : (
                            <Layers className="w-3 h-3 text-primary shrink-0" />
                          )}
                          <span className="truncate">
                            Phase {activePhase}
                            {activePhaseDisplayLabel ? ` · ${activePhaseDisplayLabel}` : ""}
                          </span>
                          <ChevronDown className="w-3 h-3 text-muted-foreground shrink-0" />
                        </Button>
                      </DropdownMenuTrigger>
                    </TooltipTrigger>
                    <TooltipContent>Switch, rename, or create product phases</TooltipContent>
                  </Tooltip>
                  <DropdownMenuContent
                    align="end"
                    className="w-72 bg-popover border-border text-popover-foreground p-1.5"
                  >
                  <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium px-1.5 py-1">
                    Product Phases
                  </DropdownMenuLabel>
                  <div className="space-y-0.5">
                    {phases.map((p) => {
                      const isSelected = p.phase === activePhase;
                      const isEditingRow = editingPhase === p.phase;
                      const statusText = getPhaseStatusBadge(p);
                      const fallbackSuffix = p.phase === 1 && !p.phaseLabel ? "MVP" : "";
                      const effectiveLabel = p.phaseLabel || fallbackSuffix;

                      if (isEditingRow) {
                        return (
                          <div
                            key={p.phase}
                            className="flex items-center gap-1 px-1.5 py-1 rounded bg-sidebar-accent/70 border border-sidebar-border"
                            onPointerDown={(e) => e.stopPropagation()}
                          >
                            <span className="text-[10px] font-semibold text-primary shrink-0">
                              P{p.phase}
                            </span>
                            <Input
                              type="text"
                              autoFocus
                              value={editingLabel}
                              onChange={(e) => setEditingLabel(e.target.value)}
                              onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  commitRename();
                                } else if (e.key === "Escape") {
                                  e.preventDefault();
                                  setEditingPhase(null);
                                  setEditingLabel("");
                                }
                              }}
                              placeholder="Phase name (e.g. Teams & Billing)"
                              className="h-6 flex-1 min-w-0 text-[11px] px-1.5 py-0.5"
                            />
                            <button
                              type="button"
                              onClick={commitRename}
                              className="p-0.5 text-emerald-400 hover:bg-sidebar rounded shrink-0"
                              title="Save phase name"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPhase(null);
                                setEditingLabel("");
                              }}
                              className="p-0.5 text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar rounded shrink-0"
                              title="Cancel"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={p.phase}
                          className={`group flex items-center justify-between gap-1.5 rounded px-1.5 py-1 text-xs transition-colors ${
                            isSelected
                              ? "bg-sidebar-accent text-sidebar-foreground"
                              : "hover:bg-sidebar-accent/60 text-sidebar-foreground"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onSelectPhase(p.phase);
                              setMenuOpen(false);
                            }}
                            className="flex items-center gap-1.5 min-w-0 flex-1 text-left"
                          >
                            <Check
                              className={`w-3 h-3 shrink-0 ${
                                isSelected ? "text-primary opacity-100" : "opacity-0"
                              }`}
                            />
                            <span className="truncate font-medium">
                              Phase {p.phase}
                              {effectiveLabel ? ` · ${effectiveLabel}` : ""}
                            </span>
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            {onRenamePhase && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingPhase(p.phase);
                                  setEditingLabel(p.phaseLabel ?? "");
                                }}
                                className="opacity-50 group-hover:opacity-100 p-0.5 text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar rounded"
                                title="Rename phase"
                              >
                                <Pencil className="w-2.5 h-2.5" />
                              </button>
                            )}
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded border ${
                                p.planStatus === "edges_built"
                                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                                  : "border-sidebar-border bg-sidebar/70 text-muted-foreground"
                              }`}
                            >
                              {statusText}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {onCreatePhase && (
                    <>
                      <DropdownMenuSeparator className="bg-sidebar-border my-1.5" />
                      <div
                        className="px-1 pt-0.5 space-y-1.5"
                        onPointerDown={(e) => e.stopPropagation()}
                      >
                        <div className="text-[10px] font-medium text-muted-foreground px-0.5">
                          Start Phase {nextPhaseNumber}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Input
                            type="text"
                            value={newPhaseName}
                            onChange={(e) => setNewPhaseName(e.target.value)}
                            onKeyDown={(e) => {
                              e.stopPropagation();
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleCreateNamedPhase();
                              }
                            }}
                            disabled={isLoading || isCreatingPhase}
                            placeholder={`Phase ${nextPhaseNumber} name (optional)`}
                            className="h-7 flex-1 min-w-0 text-[11px] px-2"
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isLoading || isCreatingPhase}
                            onClick={handleCreateNamedPhase}
                            className="h-7 px-2 text-[11px] border-border bg-background hover:bg-primary hover:text-primary-foreground hover:border-primary text-primary font-medium gap-1 shrink-0"
                          >
                            <Plus className="w-3 h-3" />
                            Add
                          </Button>
                        </div>
                      </div>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
              <Separator orientation="vertical" className="h-4 mx-1 bg-sidebar-border/70" />
              </>
            )}

            {latestActiveCheckpoint && onUndoLatestAiChange && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isLoading || Boolean(revertingCheckpointId)}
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
