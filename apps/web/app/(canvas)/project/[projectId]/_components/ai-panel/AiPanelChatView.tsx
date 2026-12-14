"use client";

import React, { useRef, useEffect, useState, useMemo, useCallback } from "react";
import {
  Send,
  Sparkles,
  Square,
  CheckCircle2,
  Copy,
  Check,
  LayoutGrid,
  ClipboardList,
  Compass,
  Hammer,
  ArrowRight,
  Pencil,
  ShieldCheck,
  Brain,
  ChevronDown,
  ChevronRight,
  LocateFixed,
  RotateCcw,
} from "lucide-react";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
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
import {
  AiChatCheckpoint,
  AiWorkflowTab,
  Message,
  PersistedPlanStatus,
  ProjectPlanData,
  ProjectRequirementsData,
} from "./types";
import {
  AUTH_PROVIDER_OPTIONS,
  buildDiscoveryDraftFromRequirements,
  buildDiscoveryTemplate,
  CONFIRMED_DESIGN_SPEC_MARKER,
  CONFIRMED_DISCOVERY_MARKER,
  CONFIRMED_STAGE_APPROVAL_MARKER,
  DESIGN_SPEC_CARD_MARKER,
  extractAuthRedirectsBlock,
  extractPagesBlock,
  extractScaleLine,
  formatCanvasNodeMentions,
  hasNodeAddingTools,
  isConfirmedDesignSpecPrompt,
  isConfirmedDiscoveryPrompt,
  isConfirmedStageApprovalPrompt,
  isDesignSpecPrompt,
  isDiscoveryPrompt,
  isStageApprovalPrompt,
  parseAssistantMessageSegments,
  parseDiscoveryTemplateState,
  shouldShowPlanActionChips,
  splitDiscoveryContent,
  splitStageApprovalContent,
  stripDesignSpecMarkers,
  stripDiscoveryMarkers,
  STAGE_APPROVAL_NOTES_MARKER,
} from "./aiMessageUtils";
import { SCALE_TIER_CHIPS, SCALE_WORKLOAD_CHIPS } from "./requirementsUtils";
import { DesignSpecCard } from "./DesignSpecCard";
import { StageApprovalCard } from "./StageApprovalCard";
import { ToolActivityGroup } from "./ToolActivityGroup";
import {
  AiModelSelector,
  AiPlanModeToggle,
  AiThinkingToggle,
} from "./AiModelSelector";
import { useAiModelStore } from "@/lib/stores/aiModelStore";
import { NodeMentionPopover } from "./NodeMentionPopover";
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
  messages: Message[];
  setMessages?: React.Dispatch<React.SetStateAction<Message[]>>;
  input: string;
  setInput: (value: string) => void;
  isLoading: boolean;
  isSavingSpecs?: boolean;
  streamingStatus: string;
  nodeCount?: number;
  edgeCount?: number;
  requirements?: ProjectRequirementsData;
  plan?: ProjectPlanData;
  checkpointsByMessageId?: Record<string, AiChatCheckpoint>;
  latestActiveCheckpointId?: Id<"project_ai_checkpoints">;
  revertingCheckpointId?: string | null;
  onRevertCheckpoint?: (checkpointId: Id<"project_ai_checkpoints">) => void;
  onSavePlan?: (input: {
    content: string;
    status: PersistedPlanStatus;
    ensureRequirementsConfirmed?: boolean;
  }) => Promise<boolean>;
  onUpdateMessage?: (args: {
    messageId: Id<"project_chat_messages">;
    content: string;
  }) => Promise<null | void>;
  onSelectWorkflowTab?: (tab: AiWorkflowTab) => void;
  onAutoLayout?: () => void;
  onSubmit: (
    e?: React.FormEvent | React.KeyboardEvent,
    promptOverride?: string,
    submitOptions?: { forcePlanMode?: boolean },
  ) => void;
  onStop: () => void;
}

function MessageCheckpointBar({
  checkpoint,
  isLatestActive,
  isReverting,
  isDisabled,
  onRevert,
}: {
  checkpoint: AiChatCheckpoint;
  isLatestActive: boolean;
  isReverting: boolean;
  isDisabled: boolean;
  onRevert: () => void;
}) {
  const [showDiff, setShowDiff] = useState(false);
  const s = checkpoint.changeSummary;
  const stats: Array<{ label: string; className: string }> = [];
  if (s.nodesAdded > 0) {
    stats.push({
      label: `+${s.nodesAdded} ${s.nodesAdded === 1 ? "node" : "nodes"}`,
      className: "text-emerald-600 dark:text-emerald-400",
    });
  }
  if (s.nodesModified > 0) {
    stats.push({
      label: `~${s.nodesModified} modified`,
      className: "text-amber-600 dark:text-amber-400",
    });
  }
  if (s.nodesDeleted > 0) {
    stats.push({
      label: `-${s.nodesDeleted} deleted`,
      className: "text-rose-600 dark:text-rose-400",
    });
  }
  if (s.edgesAdded > 0) {
    stats.push({
      label: `+${s.edgesAdded} ${s.edgesAdded === 1 ? "edge" : "edges"}`,
      className: "text-sky-600 dark:text-sky-400",
    });
  }
  if (s.edgesDeleted > 0) {
    stats.push({
      label: `-${s.edgesDeleted} ${s.edgesDeleted === 1 ? "edge" : "edges"}`,
      className: "text-rose-500 dark:text-rose-400",
    });
  }
  if (s.endpointsChanged > 0) {
    stats.push({
      label: `~${s.endpointsChanged} ${s.endpointsChanged === 1 ? "endpoint" : "endpoints"}`,
      className: "text-blue-600 dark:text-blue-400",
    });
  }
  if (s.eventsChanged > 0) {
    stats.push({
      label: `~${s.eventsChanged} ${s.eventsChanged === 1 ? "event" : "events"}`,
      className: "text-orange-600 dark:text-orange-400",
    });
  }
  if (s.identityProvidersChanged > 0) {
    stats.push({
      label: `~${s.identityProvidersChanged} auth`,
      className: "text-emerald-600 dark:text-emerald-400",
    });
  }
  if (s.testCasesChanged > 0) {
    stats.push({
      label: `~${s.testCasesChanged} ${s.testCasesChanged === 1 ? "test" : "tests"}`,
      className: "text-violet-600 dark:text-violet-400",
    });
  }

  const changedPreview = checkpoint.changedNodes.slice(0, 3);
  const extraCount = Math.max(0, checkpoint.changedNodes.length - changedPreview.length);
  const isReverted = checkpoint.revertedAt !== undefined;
  const changeDetails = (checkpoint.changeDetails ?? [])
    .map((detail) => ({
      ...detail,
      entries: detail.entries.filter((entry) => entry.path !== "position"),
    }))
    .filter((detail) => detail.entries.length > 0);
  const hasDiffContent =
    changeDetails.length > 0 || checkpoint.changedNodes.length > 0;

  return (
    <div className="rounded-lg border border-sidebar-border/70 bg-sidebar-accent/25 overflow-hidden text-[10px]">
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          {stats.map((st, i) => (
            <span key={i} className={`font-mono font-medium ${st.className}`}>
              {st.label}
            </span>
          ))}
          {changedPreview.length > 0 && (
            <span
              className="text-muted-foreground truncate max-w-[190px]"
              title={checkpoint.changedNodes
                .map((n) => `${n.label} (${n.action})`)
                .join(", ")}
            >
              · {changedPreview.map((n) => n.label).join(", ")}
              {extraCount > 0 ? ` +${extraCount}` : ""}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {hasDiffContent && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setShowDiff((prev) => !prev)}
              className="h-5 px-1.5 text-[10px] text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent gap-0.5 rounded-md"
              title="Inspect previous vs now canvas changes"
            >
              {showDiff ? (
                <ChevronDown className="w-2.5 h-2.5" />
              ) : (
                <ChevronRight className="w-2.5 h-2.5" />
              )}
              <span>{showDiff ? "Hide diff" : "View diff"}</span>
            </Button>
          )}
          {isReverted ? (
            <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground/80 font-medium shrink-0">
              <RotateCcw className="w-2.5 h-2.5" />
              Reverted
            </span>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isDisabled || isReverting}
              onClick={onRevert}
              title={
                isLatestActive
                  ? "Undo the canvas changes made by this message"
                  : "Revert canvas to the state right before this message (also rolls back newer AI changes)"
              }
              className="h-5 px-2 text-[10px] border-sidebar-border/80 bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground gap-1 rounded-md shrink-0"
            >
              {isReverting ? (
                <Spinner className="size-2.5" />
              ) : (
                <RotateCcw className="w-2.5 h-2.5" />
              )}
              <span>{isLatestActive ? "Undo changes" : "Revert"}</span>
            </Button>
          )}
        </div>
      </div>

      {showDiff && hasDiffContent && (
        <div className="border-t border-sidebar-border/60 bg-background/70 dark:bg-sidebar/80 px-2.5 py-2 space-y-2 max-h-64 overflow-y-auto">
          {changeDetails.length > 0 ? (
            changeDetails.map((detail, dIdx) => {
              const badgeColor =
                detail.action === "added"
                  ? "text-emerald-600 dark:text-emerald-400 border-emerald-500/30 bg-emerald-500/10"
                  : detail.action === "deleted"
                    ? "text-rose-600 dark:text-rose-400 border-rose-500/30 bg-rose-500/10"
                    : "text-amber-600 dark:text-amber-400 border-amber-500/30 bg-amber-500/10";
              return (
                <div
                  key={`${detail.kind}-${detail.targetId}-${dIdx}`}
                  className="space-y-1 pb-1.5 border-b border-sidebar-border/40 last:border-b-0 last:pb-0"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`px-1 py-0.2 rounded border text-[9px] font-mono uppercase shrink-0 ${badgeColor}`}
                    >
                      {detail.action}
                    </span>
                    <span className="font-medium text-sidebar-foreground truncate">
                      {detail.label}
                    </span>
                    <span className="text-[9px] text-muted-foreground font-mono shrink-0">
                      ({detail.subType || detail.kind})
                    </span>
                  </div>
                  <div className="pl-1 space-y-1 font-mono text-[10px]">
                    {detail.entries.map((entry, eIdx) => (
                      <div key={eIdx} className="space-y-0.5">
                        {entry.path !== "node" &&
                          entry.path !== "edge" &&
                          entry.path !== "endpoint" && (
                            <div className="text-[9px] text-muted-foreground break-all">
                              {entry.path}
                            </div>
                          )}
                        {entry.previous !== undefined && (
                          <div className="rounded px-1.5 py-0.5 bg-rose-500/10 text-rose-700 dark:text-rose-300 break-all whitespace-pre-wrap">
                            - prev: {entry.previous}
                          </div>
                        )}
                        {entry.now !== undefined && (
                          <div className="rounded px-1.5 py-0.5 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 break-all whitespace-pre-wrap">
                            + now: {entry.now}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })
          ) : (
            <div className="space-y-1">
              {checkpoint.changedNodes.map((n, i) => (
                <div key={`${n.nodeId}-${i}`} className="flex items-center gap-1.5 font-mono">
                  <span className="text-muted-foreground uppercase text-[9px]">
                    {n.action}
                  </span>
                  <span className="text-sidebar-foreground">{n.label}</span>
                  <span className="text-muted-foreground text-[9px]">({n.type})</span>
                </div>
              ))}
            </div>
          )}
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

function AssistantReasoningBlock({
  reasoning,
  isActivelyThinking,
}: {
  reasoning: string;
  isActivelyThinking: boolean;
}) {
  const [manualOpen, setManualOpen] = useState<boolean | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const isOpen = manualOpen ?? isActivelyThinking;

  useEffect(() => {
    if (isOpen && isActivelyThinking && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [reasoning, isOpen, isActivelyThinking]);

  return (
    <div className="rounded-lg border border-sidebar-border/80 bg-sidebar-accent/35 overflow-hidden">
      <button
        type="button"
        onClick={() => setManualOpen((prev) => !(prev ?? isActivelyThinking))}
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
          className="px-2.5 pb-2 pt-1 max-h-44 overflow-y-auto border-t border-sidebar-border/50 text-[11px] leading-relaxed text-muted-foreground/90 whitespace-pre-wrap break-words font-mono"
        >
          {reasoning}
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

function DiscoveryInputCard({
  promptMarkdown,
  suggestedDraft,
  initialDraft,
  isConfirmed,
  isEditable,
  isDisabled,
  onConfirm,
  onUseDefaults,
}: {
  promptMarkdown: string;
  suggestedDraft?: string;
  initialDraft?: string;
  isConfirmed: boolean;
  isEditable: boolean;
  isDisabled: boolean;
  onConfirm: (finalText: string) => Promise<void> | void;
  onUseDefaults: (defaultText: string) => Promise<void> | void;
}) {
  const effectiveInitialDraft = initialDraft?.trim() || suggestedDraft?.trim();
  const initialState = parseDiscoveryTemplateState(effectiveInitialDraft);
  const [posture, setPosture] = useState<"public" | "protected">(initialState.posture);
  const [protectionMode, setProtectionMode] = useState<"middleware" | "server-guard">(
    initialState.protectionMode,
  );
  const [scaleTier, setScaleTier] = useState<string>(initialState.scaleTier);
  const [scaleTraits, setScaleTraits] = useState<string[]>(initialState.scaleTraits);
  const [providers, setProviders] = useState<string[]>(initialState.providers);
  const [globalRbac, setGlobalRbac] = useState(initialState.globalRbac);
  const [orgEnabled, setOrgEnabled] = useState(initialState.orgEnabled);
  const [isEditingConfirmed, setIsEditingConfirmed] = useState(!isConfirmed);
  const hasEditedDraftRef = useRef(false);
  const draftTextareaRef = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState<string>(
    () =>
      effectiveInitialDraft ||
      buildDiscoveryTemplate({
        posture: initialState.posture,
        protectionMode: initialState.protectionMode,
        scaleTier: initialState.scaleTier,
        scaleTraits: initialState.scaleTraits,
        providers: initialState.providers,
        globalRbac: initialState.globalRbac,
        orgEnabled: initialState.orgEnabled,
      }),
  );

  useEffect(() => {
    setIsEditingConfirmed(!isConfirmed);
    if (initialDraft?.trim()) {
      hasEditedDraftRef.current = false;
      const parsed = parseDiscoveryTemplateState(initialDraft);
      setPosture(parsed.posture);
      setProtectionMode(parsed.protectionMode);
      setScaleTier(parsed.scaleTier);
      setScaleTraits(parsed.scaleTraits);
      setProviders(parsed.providers);
      setGlobalRbac(parsed.globalRbac);
      setOrgEnabled(parsed.orgEnabled);
      setDraft(initialDraft.trim());
    }
  }, [isConfirmed, initialDraft]);

  useEffect(() => {
    if (
      !isConfirmed &&
      !initialDraft?.trim() &&
      suggestedDraft?.trim() &&
      !hasEditedDraftRef.current
    ) {
      const parsed = parseDiscoveryTemplateState(suggestedDraft);
      setPosture(parsed.posture);
      setProtectionMode(parsed.protectionMode);
      setScaleTier(parsed.scaleTier);
      setScaleTraits(parsed.scaleTraits);
      setProviders(parsed.providers);
      setGlobalRbac(parsed.globalRbac);
      setOrgEnabled(parsed.orgEnabled);
      setDraft(suggestedDraft.trim());
    }
  }, [isConfirmed, initialDraft, suggestedDraft]);

  useEffect(() => {
    const el = draftTextareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(el.scrollHeight + 4, 150)}px`;
  }, [draft, isEditingConfirmed, posture]);

  const applyToggleUpdate = (next: {
    posture?: "public" | "protected";
    protectionMode?: "middleware" | "server-guard";
    scaleTier?: string;
    scaleTraits?: string[];
    providers?: string[];
    globalRbac?: boolean;
    orgEnabled?: boolean;
  }) => {
    hasEditedDraftRef.current = true;
    const scaleChanged =
      next.scaleTier !== undefined || next.scaleTraits !== undefined;
    const merged = {
      posture: next.posture ?? posture,
      protectionMode: next.protectionMode ?? protectionMode,
      scaleTier: next.scaleTier ?? scaleTier,
      scaleTraits: next.scaleTraits ?? scaleTraits,
      providers: next.providers ?? providers,
      globalRbac: next.globalRbac ?? globalRbac,
      orgEnabled: next.orgEnabled ?? orgEnabled,
    };
    setPosture(merged.posture);
    setProtectionMode(merged.protectionMode);
    setScaleTier(merged.scaleTier);
    setScaleTraits(merged.scaleTraits);
    setProviders(merged.providers);
    setGlobalRbac(merged.globalRbac);
    setOrgEnabled(merged.orgEnabled);
    setDraft((prev) =>
      buildDiscoveryTemplate({
        ...merged,
        existingScaleLine: scaleChanged ? undefined : extractScaleLine(prev),
        existingPagesBlock:
          merged.posture === posture ? extractPagesBlock(prev) : undefined,
        existingAuthRedirects:
          merged.posture === posture ? extractAuthRedirectsBlock(prev) : undefined,
      }),
    );
  };

  if (isConfirmed && !isEditingConfirmed) {
    return (
      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.04] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>Confirmed Design Input</span>
          </div>
          {isEditable && !isDisabled && (
            <button
              type="button"
              onClick={() => setIsEditingConfirmed(true)}
              className="text-[10px] text-muted-foreground hover:text-sidebar-foreground underline-offset-2 hover:underline"
            >
              Edit
            </button>
          )}
        </div>
        <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-sidebar-foreground/90 bg-sidebar/60 border border-sidebar-border/70 rounded-lg p-2.5">
          {draft}
        </pre>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-primary/35 bg-primary/[0.04] p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sidebar-foreground">
          <ShieldCheck className="w-3.5 h-3.5 text-primary shrink-0" />
          <span>Design &amp; Security Input</span>
        </div>
        <Badge
          variant="outline"
          className="text-[10px] px-1.5 py-0 h-4 border-primary/30 bg-primary/10 text-primary font-normal"
        >
          Action Needed
        </Badge>
      </div>

      {promptMarkdown && (
        <div className="prose prose-xs dark:prose-invert max-w-none text-sidebar-foreground/90 prose-p:leading-relaxed prose-code:text-[11px] prose-code:bg-sidebar-accent prose-code:px-1 prose-code:py-0.5 prose-code:rounded">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{promptMarkdown}</ReactMarkdown>
        </div>
      )}

      {/* Quick Posture & BetterAuth Controls */}
      <div className="space-y-2 rounded-lg border border-sidebar-border/80 bg-sidebar/70 p-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-medium text-muted-foreground mr-1">
            Posture:
          </span>
          <button
            type="button"
            disabled={isDisabled}
            onClick={() => applyToggleUpdate({ posture: "public" })}
            className={`px-2 py-0.5 rounded-md text-[10px] border transition-colors ${posture === "public"
              ? "border-primary bg-primary text-primary-foreground font-medium"
              : "border-sidebar-border bg-sidebar text-muted-foreground hover:text-sidebar-foreground"
              }`}
          >
            Public / Unsecured
          </button>
          <button
            type="button"
            disabled={isDisabled}
            onClick={() => applyToggleUpdate({ posture: "protected" })}
            className={`px-2 py-0.5 rounded-md text-[10px] border transition-colors ${posture === "protected"
              ? "border-primary bg-primary text-primary-foreground font-medium"
              : "border-sidebar-border bg-sidebar text-muted-foreground hover:text-sidebar-foreground"
              }`}
          >
            Protected / Hybrid
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-medium text-muted-foreground mr-1">
            Project Scale:
          </span>
          {SCALE_TIER_CHIPS.map((tier) => {
            const active = scaleTier === tier;
            return (
              <button
                key={tier}
                type="button"
                disabled={isDisabled}
                onClick={() => applyToggleUpdate({ scaleTier: tier })}
                className={`px-1.5 py-0.5 rounded text-[10px] border transition-colors ${active
                  ? "border-primary bg-primary text-primary-foreground font-medium"
                  : "border-sidebar-border bg-sidebar text-muted-foreground hover:text-sidebar-foreground"
                  }`}
              >
                {tier}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-medium text-muted-foreground mr-1">
            Workload:
          </span>
          {SCALE_WORKLOAD_CHIPS.map((trait) => {
            const active = scaleTraits.includes(trait);
            return (
              <button
                key={trait}
                type="button"
                disabled={isDisabled}
                onClick={() => {
                  const nextTraits = active
                    ? scaleTraits.filter((t) => t !== trait)
                    : [...scaleTraits, trait];
                  applyToggleUpdate({ scaleTraits: nextTraits });
                }}
                className={`px-1.5 py-0.5 rounded text-[10px] border transition-colors ${active
                  ? "border-sky-500/50 bg-sky-500/15 text-sky-600 dark:text-sky-400 font-medium"
                  : "border-sidebar-border bg-sidebar text-muted-foreground hover:text-sidebar-foreground"
                  }`}
              >
                {trait}
              </button>
            );
          })}
        </div>

        {posture === "protected" && (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-medium text-muted-foreground mr-1">
                BetterAuth v1.6:
              </span>
              {AUTH_PROVIDER_OPTIONS.map((opt) => {
                const active = providers.includes(opt.label);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => {
                      const nextProviders = active
                        ? providers.filter((p) => p !== opt.label)
                        : [...providers, opt.label];
                      applyToggleUpdate({ providers: nextProviders });
                    }}
                    className={`px-1.5 py-0.5 rounded text-[10px] border transition-colors ${active
                      ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-medium"
                      : "border-sidebar-border bg-sidebar text-muted-foreground hover:text-sidebar-foreground"
                      }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-medium text-muted-foreground mr-1">
                Access &amp; Guard:
              </span>
              <button
                type="button"
                disabled={isDisabled}
                onClick={() => applyToggleUpdate({ globalRbac: !globalRbac })}
                className={`px-1.5 py-0.5 rounded text-[10px] border transition-colors ${globalRbac
                  ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-medium"
                  : "border-sidebar-border bg-sidebar text-muted-foreground hover:text-sidebar-foreground"
                  }`}
              >
                Global RBAC
              </button>
              <button
                type="button"
                disabled={isDisabled}
                onClick={() => applyToggleUpdate({ orgEnabled: !orgEnabled })}
                className={`px-1.5 py-0.5 rounded text-[10px] border transition-colors ${orgEnabled
                  ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-medium"
                  : "border-sidebar-border bg-sidebar text-muted-foreground hover:text-sidebar-foreground"
                  }`}
              >
                Organizations
              </button>
              <button
                type="button"
                disabled={isDisabled}
                onClick={() =>
                  applyToggleUpdate({
                    protectionMode:
                      protectionMode === "middleware" ? "server-guard" : "middleware",
                  })
                }
                className="px-1.5 py-0.5 rounded text-[10px] border border-sidebar-border bg-sidebar text-muted-foreground hover:text-sidebar-foreground"
                title="Toggle zone protection mode"
              >
                Guard: {protectionMode}
              </button>
            </div>
          </>
        )}
      </div>

      {/* Inline Editable Requirements Space */}
      <div className="space-y-1">
        <label className="inline-flex items-center gap-1.5 text-[10px] font-medium text-muted-foreground">
          <span>Edit scale, routes, page functionalities &amp; security specs directly:</span>
          <Pencil className="size-4 shrink-0" />
        </label>
        <textarea
          ref={draftTextareaRef}
          value={draft}
          onChange={(e) => {
            hasEditedDraftRef.current = true;
            setDraft(e.target.value);
          }}
          disabled={isDisabled}
          rows={8}
          className="w-full min-h-[150px] overflow-hidden rounded-lg border border-sidebar-border/90 bg-background/80 dark:bg-sidebar/90 px-2.5 py-2 font-mono text-[11px] leading-relaxed text-sidebar-foreground focus:outline-none focus:ring-2 focus:ring-ring/30 resize-y"
          placeholder="Set project Scale, list each page's functionality under private/public, and configure Auth Redirects..."
        />
      </div>

      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        <Button
          type="button"
          size="sm"
          disabled={isDisabled || !draft.trim()}
          className="h-6 text-[11px] px-2.5 rounded-md"
          onClick={async () => {
            setIsEditingConfirmed(false);
            await onConfirm(draft.trim());
          }}
        >
          Confirm &amp; Generate Design
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isDisabled}
          className="h-6 text-[11px] px-2 border-sidebar-border/80 bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground rounded-md"
          onClick={async () => {
            const defaultDraft =
              suggestedDraft?.trim() ||
              buildDiscoveryTemplate({
                posture: "protected",
                protectionMode: "middleware",
                scaleTier: SCALE_TIER_CHIPS[0],
                scaleTraits: [],
                providers: ["Email/Password"],
                globalRbac: false,
                orgEnabled: false,
              });
            const parsedDefaults = parseDiscoveryTemplateState(defaultDraft);
            setPosture(parsedDefaults.posture);
            setProtectionMode(parsedDefaults.protectionMode);
            setScaleTier(parsedDefaults.scaleTier);
            setScaleTraits(parsedDefaults.scaleTraits);
            setProviders(parsedDefaults.providers);
            setGlobalRbac(parsedDefaults.globalRbac);
            setOrgEnabled(parsedDefaults.orgEnabled);
            setDraft(defaultDraft);
            setIsEditingConfirmed(false);
            await onUseDefaults(defaultDraft);
          }}
        >
          Use Defaults
        </Button>
      </div>
    </div>
  );
}

export function AiPanelChatView({
  messages,
  setMessages,
  input,
  setInput,
  isLoading,
  isSavingSpecs = false,
  streamingStatus,
  nodeCount = 0,
  edgeCount = 0,
  requirements,
  plan,
  checkpointsByMessageId,
  latestActiveCheckpointId,
  revertingCheckpointId,
  onRevertCheckpoint,
  onSavePlan,
  onUpdateMessage,
  onSelectWorkflowTab,
  onAutoLayout,
  onSubmit,
  onStop,
}: AiPanelChatViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const canvasNodes = useBackendCanvasStore((s) => s.nodes);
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
    if (isLoading) return null;
    return parseActiveMentionQuery(input, cursorIndex);
  }, [input, cursorIndex, isLoading]);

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

  const handleApproveStage = async (
    explicitPlanContent?: string,
    editedNotes?: string,
  ): Promise<boolean> => {
    const nextStatus: PersistedPlanStatus =
      planStatus === "schema_built"
        ? "schema_approved"
        : planStatus === "nodes_built"
          ? "nodes_approved"
          : "approved";
    const basePrompt =
      planStatus === "schema_built"
        ? "Approve Schema and build Stage 2 GraphView nodes"
        : planStatus === "nodes_built"
          ? "Approve Nodes and complete Stage 3 wiring"
          : "Approve design and execute Stage 1: build SchemaView databases, entity tables, Redis structures, and shared Types nodes.";
    const prompt = editedNotes?.trim()
      ? `${basePrompt}\n\n${editedNotes.trim()}`
      : basePrompt;

    const isStageAdvance =
      planStatus === "schema_built" || planStatus === "nodes_built";
    const cleanExplicit =
      !isStageAdvance && explicitPlanContent
        ? stripDesignSpecMarkers(explicitPlanContent)
        : "";
    const contentToPersist =
      cleanExplicit || plan?.content?.trim() || "";
    if (onSavePlan && contentToPersist) {
      const ok = await onSavePlan({
        content: contentToPersist,
        status: nextStatus,
        ensureRequirementsConfirmed: true,
      });
      if (!ok) return false;
    }

    onSubmit(undefined, prompt, { forcePlanMode: true });
    return true;
  };

  const planModeEnabled = useAiModelStore((s) => s.planModeEnabled);
  const composerPlaceholder = isLoading
    ? "AI Architect is working..."
    : !planModeEnabled
      ? "Give a direct command (e.g., Add a Postgres table, /users API, or wire auth)..."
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
        {messages.length === 0 && !isLoading && !planModeEnabled && (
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
                  Tell me what to add, edit, wire, or explain on your canvas. Toggle{" "}
                  <span className="font-medium text-sidebar-foreground">Plan</span>{" "}
                  below anytime to use the guided Specs &amp; Design workflow.
                </p>
              </CardContent>
            </Card>
          </div>
        )}

        {messages.length === 0 && !isLoading && planModeEnabled && (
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
              className={`ring-0 rounded-xl py-2.5 gap-1.5 border transition-colors ${!isReqConfirmed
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
              className={`ring-0 rounded-xl py-2.5 gap-1.5 border transition-colors ${isReqConfirmed && (planStatus === "none" || planStatus === "proposed")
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
                          { forcePlanMode: true },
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
              className={`ring-0 rounded-xl py-2.5 gap-1.5 border transition-colors ${planStatus === "approved" ||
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
          const hasExplicitDiscoveryMarker =
            msg.role === "assistant" &&
            msg.content.includes("<!-- DISCOVERY_CARD -->");
          const isDiscovery =
            planModeEnabled &&
            msg.role === "assistant" &&
            !msg.isStreaming &&
            (hasExplicitDiscoveryMarker ||
              (!isReqConfirmed && isDiscoveryPrompt(msg.content)));
          const isConfirmedDiscovery =
            msg.role === "assistant" &&
            !msg.isStreaming &&
            isConfirmedDiscoveryPrompt(msg.content);
          const discoveryContent = isDiscovery
            ? splitDiscoveryContent(msg.content)
            : null;
          const isDesignSpec =
            planModeEnabled &&
            msg.role === "assistant" &&
            !msg.isStreaming &&
            isDesignSpecPrompt(msg.content);
          const isConfirmedDesignSpec =
            msg.role === "assistant" &&
            !msg.isStreaming &&
            isConfirmedDesignSpecPrompt(msg.content);
          const segments =
            msg.role === "assistant"
              ? parseAssistantMessageSegments(msg.content)
              : [];
          const hasTools = segments.some((s) => s.kind === "tools");
          const hasNodeAdditions = hasNodeAddingTools(segments);
          const isStageApproval =
            planModeEnabled &&
            msg.role === "assistant" &&
            !msg.isStreaming &&
            isStageApprovalPrompt({
              content: msg.content,
              planStatus,
              isReqConfirmed,
              hasTools,
              isLast,
            });
          const isConfirmedStageApproval =
            msg.role === "assistant" &&
            !msg.isStreaming &&
            isConfirmedStageApprovalPrompt(msg.content);
          const showPlanChips =
            planModeEnabled &&
            msg.role === "assistant" &&
            isLast &&
            !isLoading &&
            !isStageApproval &&
            !isConfirmedStageApproval &&
            shouldShowPlanActionChips({
              content: msg.content,
              planStatus,
              isReqConfirmed,
              hasTools,
            });
          const showLayoutChip =
            msg.role === "assistant" &&
            isLast &&
            !isLoading &&
            !isStageApproval &&
            !isConfirmedStageApproval &&
            hasNodeAdditions &&
            Boolean(onAutoLayout);

          const approveLabel =
            planStatus === "schema_built"
              ? "Approve Schema & Build Nodes"
              : planStatus === "nodes_built"
                ? "Approve Nodes & Wire Canvas"
                : "Approve Design & Build";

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
                ) : isDiscovery || isConfirmedDiscovery ? (
                  <DiscoveryInputCard
                    promptMarkdown={discoveryContent?.promptMarkdown ?? ""}
                    suggestedDraft={
                      discoveryContent?.suggestedDraft ??
                      (!isConfirmedDiscovery && requirements
                        ? buildDiscoveryDraftFromRequirements(requirements)
                        : undefined)
                    }
                    initialDraft={
                      isConfirmedDiscovery
                        ? stripDiscoveryMarkers(msg.content)
                        : undefined
                    }
                    isConfirmed={isConfirmedDiscovery}
                    isEditable={isLast}
                    isDisabled={isLoading}
                    onConfirm={async (finalText) => {
                      const nextContent = `${CONFIRMED_DISCOVERY_MARKER}\n${finalText}`;
                      setMessages?.((prev) =>
                        prev.map((m, mIdx) =>
                          mIdx === idx ? { ...m, content: nextContent } : m,
                        ),
                      );
                      if (msg.id && onUpdateMessage) {
                        await onUpdateMessage({
                          messageId: msg.id,
                          content: nextContent,
                        }).catch(console.error);
                      }
                      onSubmit(undefined, `Confirmed Design Input:\n${finalText}`, {
                        forcePlanMode: true,
                      });
                    }}
                    onUseDefaults={async (defaultText) => {
                      const nextContent = `${CONFIRMED_DISCOVERY_MARKER}\n${defaultText}`;
                      setMessages?.((prev) =>
                        prev.map((m, mIdx) =>
                          mIdx === idx ? { ...m, content: nextContent } : m,
                        ),
                      );
                      if (msg.id && onUpdateMessage) {
                        await onUpdateMessage({
                          messageId: msg.id,
                          content: nextContent,
                        }).catch(console.error);
                      }
                      onSubmit(undefined, `Confirmed Design Input:\n${defaultText}`, {
                        forcePlanMode: true,
                      });
                    }}
                  />
                ) : isDesignSpec || isConfirmedDesignSpec ? (
                  <DesignSpecCard
                    initialMarkdown={stripDesignSpecMarkers(msg.content)}
                    livePlanContent={plan?.content}
                    planStatus={planStatus}
                    isConfirmed={isConfirmedDesignSpec}
                    isEditable={isLast || planStatus === "proposed" || planStatus === "none"}
                    isDisabled={isLoading}
                    isSaving={isSavingSpecs}
                    onOpenDesignTab={
                      isConfirmedDesignSpec && onSelectWorkflowTab
                        ? () => onSelectWorkflowTab("design")
                        : undefined
                    }
                    onSaveDraft={async (nextMarkdown) => {
                      const clean = stripDesignSpecMarkers(nextMarkdown);
                      if (!clean) return false;
                      const marker = isConfirmedDesignSpec
                        ? CONFIRMED_DESIGN_SPEC_MARKER
                        : DESIGN_SPEC_CARD_MARKER;
                      const nextContent = `${marker}\n${clean}`;
                      setMessages?.((prev) =>
                        prev.map((m, mIdx) =>
                          mIdx === idx ? { ...m, content: nextContent } : m,
                        ),
                      );
                      if (msg.id && onUpdateMessage) {
                        await onUpdateMessage({
                          messageId: msg.id,
                          content: nextContent,
                        }).catch(console.error);
                      }
                      if (
                        onSavePlan &&
                        planStatus !== "none" &&
                        planStatus !== "proposed"
                      ) {
                        return onSavePlan({
                          content: clean,
                          status: planStatus,
                          ensureRequirementsConfirmed: true,
                        });
                      }
                      return true;
                    }}
                    onApproveAndBuild={async (finalMarkdown) => {
                      const clean = stripDesignSpecMarkers(finalMarkdown);
                      if (!clean) return false;
                      if (onSavePlan) {
                        const ok = await onSavePlan({
                          content: clean,
                          status: "approved",
                          ensureRequirementsConfirmed: true,
                        });
                        if (!ok) return false;
                      }
                      const nextContent = `${CONFIRMED_DESIGN_SPEC_MARKER}\n${clean}`;
                      setMessages?.((prev) =>
                        prev.map((m, mIdx) =>
                          mIdx === idx ? { ...m, content: nextContent } : m,
                        ),
                      );
                      if (msg.id && onUpdateMessage) {
                        await onUpdateMessage({
                          messageId: msg.id,
                          content: nextContent,
                        }).catch(console.error);
                      }
                      onSubmit(
                        undefined,
                        "Approve design and execute Stage 1: build SchemaView databases, entity tables, Redis structures, and shared Types nodes.",
                        { forcePlanMode: true },
                      );
                      return true;
                    }}
                    onReviseWithAi={async (currentMarkdown) => {
                      const clean = stripDesignSpecMarkers(currentMarkdown);
                      const initialClean = stripDesignSpecMarkers(msg.content);
                      if (clean && clean !== initialClean) {
                        const nextContent = `${DESIGN_SPEC_CARD_MARKER}\n${clean}`;
                        setMessages?.((prev) =>
                          prev.map((m, mIdx) =>
                            mIdx === idx ? { ...m, content: nextContent } : m,
                          ),
                        );
                        if (msg.id && onUpdateMessage) {
                          await onUpdateMessage({
                            messageId: msg.id,
                            content: nextContent,
                          }).catch(console.error);
                        }
                        if (
                          onSavePlan &&
                          planStatus !== "none" &&
                          planStatus !== "proposed"
                        ) {
                          await onSavePlan({
                            content: clean,
                            status: planStatus,
                            ensureRequirementsConfirmed: true,
                          });
                        }
                      }
                      setInput("Revise: ");
                      textareaRef.current?.focus();
                    }}
                  />
                ) : isStageApproval || isConfirmedStageApproval ? (
                  (() => {
                    const { summaryContent, notes } = splitStageApprovalContent(
                      msg.content,
                    );
                    return (
                      <StageApprovalCard
                        summaryContent={summaryContent}
                        initialNotes={notes || undefined}
                        planStatus={planStatus}
                        isConfirmed={isConfirmedStageApproval}
                        isEditable={isLast}
                        isDisabled={isLoading}
                        isSaving={isSavingSpecs}
                        onAutoLayout={onAutoLayout}
                        onOpenDesignTab={
                          onSelectWorkflowTab
                            ? () => onSelectWorkflowTab("design")
                            : undefined
                        }
                        onApprove={async (editedNotes) => {
                          const ok = await handleApproveStage(
                            undefined,
                            editedNotes,
                          );
                          if (!ok) return false;
                          const nextContent = `${CONFIRMED_STAGE_APPROVAL_MARKER}\n${summaryContent}\n${STAGE_APPROVAL_NOTES_MARKER}\n${editedNotes}`;
                          setMessages?.((prev) =>
                            prev.map((m, mIdx) =>
                              mIdx === idx ? { ...m, content: nextContent } : m,
                            ),
                          );
                          if (msg.id && onUpdateMessage) {
                            await onUpdateMessage({
                              messageId: msg.id,
                              content: nextContent,
                            }).catch(console.error);
                          }
                          return true;
                        }}
                        onReviseStage={async (editedNotes) => {
                          onSubmit(
                            undefined,
                            `Revise current stage:\n${editedNotes}`,
                            { forcePlanMode: true },
                          );
                        }}
                      />
                    );
                  })()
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
                      isReverting={revertingCheckpointId === checkpoint._id}
                      isDisabled={isLoading || Boolean(revertingCheckpointId)}
                      onRevert={() => onRevertCheckpoint(checkpoint._id)}
                    />
                  );
                })()}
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
        <form className="relative" onSubmit={(e) => onSubmit(e)}>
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
              <div className="flex items-center gap-1.5 min-w-0">
                <AiModelSelector disabled={isLoading} side="top" align="start" />
                <AiThinkingToggle disabled={isLoading} />
                <AiPlanModeToggle disabled={isLoading} />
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
