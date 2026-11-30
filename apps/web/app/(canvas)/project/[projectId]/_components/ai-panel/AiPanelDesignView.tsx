"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  CheckCircle2,
  Circle,
  Compass,
  Database,
  Edit3,
  Eye,
  Hammer,
  LayoutGrid,
  Loader2,
  Sparkles,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Button } from "@workspace/ui/components/button";
import { Textarea } from "@workspace/ui/components/textarea";
import {
  PersistedPlanStatus,
  ProjectPlanData,
  ProjectRequirementsData,
} from "./types";
import { DESIGN_STACK_CHIPS } from "./requirementsUtils";

interface AiPanelDesignViewProps {
  requirements: ProjectRequirementsData;
  plan: ProjectPlanData;
  activePhase?: number;
  isSaving: boolean;
  isLoadingChat: boolean;
  onSavePlan: (input: {
    content: string;
    status: PersistedPlanStatus;
    ensureRequirementsConfirmed?: boolean;
  }) => Promise<boolean>;
  onGoToRequirements: () => void;
  onTriggerChatAction: (prompt: string) => void;
  onRequestRevision: () => void;
  onAutoLayout?: () => void;
}

export function AiPanelDesignView({
  requirements,
  plan,
  activePhase = 1,
  isSaving,
  isLoadingChat,
  onSavePlan,
  onGoToRequirements,
  onTriggerChatAction,
  onRequestRevision,
  onAutoLayout,
}: AiPanelDesignViewProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draftContent, setDraftContent] = useState(plan.content);
  const [selectedStack, setSelectedStack] = useState<string[]>([]);
  const [designNotes, setDesignNotes] = useState("");

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingFlushRef = useRef<(() => void) | null>(null);
  const lastPhaseRef = useRef<number>(activePhase);
  const lastSubmittedRef = useRef<string | null>(null);
  const lastSyncedRef = useRef<string>(plan.content);

  const persistPlanContent = useCallback(
    (contentValue: string) => {
      const trimmed = contentValue.trim();
      if (!trimmed || contentValue === lastSyncedRef.current) return;
      lastSubmittedRef.current = contentValue;
      void onSavePlan({
        content: trimmed,
        status: plan.status === "none" ? "proposed" : plan.status,
        ensureRequirementsConfirmed: true,
      });
    },
    [onSavePlan, plan.status],
  );

  useEffect(() => {
    if (lastPhaseRef.current !== activePhase) {
      lastPhaseRef.current = activePhase;
      lastSubmittedRef.current = null;
      lastSyncedRef.current = plan.content;
      setDraftContent(plan.content);
      return;
    }

    if (plan.content === lastSyncedRef.current) return;
    if (plan.content === lastSubmittedRef.current) {
      lastSyncedRef.current = plan.content;
      return;
    }

    lastSyncedRef.current = plan.content;
    setDraftContent(plan.content);
  }, [plan.content, activePhase]);

  useEffect(() => {
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      pendingFlushRef.current?.();
      pendingFlushRef.current = null;
    };
  }, [activePhase]);

  useEffect(() => {
    setIsEditing(false);
    setSelectedStack([]);
    setDesignNotes("");
  }, [activePhase]);

  const handleDraftContentChange = (nextContent: string) => {
    setDraftContent(nextContent);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const flush = () => {
      pendingFlushRef.current = null;
      persistPlanContent(nextContent);
    };
    pendingFlushRef.current = flush;
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      flush();
    }, 450);
  };

  const hasPlan = draftContent.trim().length > 0;
  const hasConfirmedReq = requirements.status === "confirmed";

  const schemaDone =
    plan.status === "schema_built" ||
    plan.status === "schema_approved" ||
    plan.status === "nodes_built" ||
    plan.status === "nodes_approved" ||
    plan.status === "edges_built";
  const nodesDone =
    plan.status === "nodes_built" ||
    plan.status === "nodes_approved" ||
    plan.status === "edges_built";
  const wiringDone = plan.status === "edges_built";

  const toggleStackChip = (chip: string) => {
    setSelectedStack((prev) =>
      prev.includes(chip) ? prev.filter((c) => c !== chip) : [...prev, chip],
    );
  };

  const buildStackDirective = () => {
    const parts: string[] = [];
    if (selectedStack.length > 0) {
      parts.push(`Preferred DB & Infra Stack: ${selectedStack.join(", ")}.`);
    }
    if (designNotes.trim()) {
      parts.push(`Architecture Notes: ${designNotes.trim()}.`);
    }
    return parts.length > 0 ? `\n${parts.join(" ")}` : "";
  };

  const getPrimaryAction = (): {
    label: string;
    disabled: boolean;
    onClick: () => void;
  } | null => {
    if (!hasPlan && !hasConfirmedReq && selectedStack.length === 0 && !designNotes.trim()) {
      return {
        label:
          activePhase > 1
            ? `Define Phase ${activePhase} Specs First`
            : "Define Page & Scale Specs First",
        disabled: false,
        onClick: onGoToRequirements,
      };
    }
    if (!hasPlan) {
      return {
        label:
          activePhase > 1
            ? `Generate Phase ${activePhase} Design Delta`
            : "Generate System Design (DB + APIs + UI)",
        disabled: isLoadingChat,
        onClick: () =>
          onTriggerChatAction(
            activePhase > 1
              ? `Propose the incremental Phase ${activePhase} architecture design plan (updating/extending Databases & Schemas, Auth & Billing, WebApp/WebPages/State, Services, Caching, Storage, Brokers, and AI Agents on top of earlier phases and the live canvas).${buildStackDirective()}`
              : `Propose the complete architecture design plan (Databases & Schemas, Auth & Billing, WebApp/WebPages/State, Backend Services/Pipelines, Caching, Storage, Brokers, and AI Agents) based on our specs.${buildStackDirective()}`,
          ),
      };
    }
    if (plan.status === "none" || plan.status === "proposed") {
      return {
        label: "Approve Design & Build Stage 1 (Schema)",
        disabled: isSaving || isLoadingChat,
        onClick: async () => {
          const ok = await onSavePlan({
            content: draftContent.trim(),
            status: "approved",
            ensureRequirementsConfirmed: true,
          });
          if (ok) {
            onTriggerChatAction(
              "Approve design and execute Stage 1: build SchemaView databases, entity tables, Redis structures, and shared Types nodes.",
            );
          }
        },
      };
    }
    if (plan.status === "approved") {
      return {
        label: "Run Stage 1: Build Schema",
        disabled: isLoadingChat,
        onClick: () =>
          onTriggerChatAction(
            "Execute Stage 1: build SchemaView databases, entities, Redis schemas, and shared Types nodes according to the approved design plan.",
          ),
      };
    }
    if (plan.status === "schema_built") {
      return {
        label: "Approve Schema & Build Stage 2 (Nodes)",
        disabled: isSaving || isLoadingChat,
        onClick: async () => {
          const ok = await onSavePlan({
            content: draftContent.trim(),
            status: "schema_approved",
            ensureRequirementsConfirmed: true,
          });
          if (ok) {
            onTriggerChatAction(
              "Approve SchemaView foundations and proceed to Stage 2: build all GraphView nodes and sub-configs (WebApp, WebPages, sections, actions, Auth, Payments, StateStores, Services, Refs, Kafka, LangGraph).",
            );
          }
        },
      };
    }
    if (plan.status === "schema_approved") {
      return {
        label: "Run Stage 2: Build GraphView Nodes",
        disabled: isLoadingChat,
        onClick: () =>
          onTriggerChatAction(
            "Execute Stage 2: build all GraphView nodes and sub-configs for the approved design plan.",
          ),
      };
    }
    if (plan.status === "nodes_built") {
      return {
        label: "Approve Nodes & Run Stage 3 (Wiring)",
        disabled: isSaving || isLoadingChat,
        onClick: async () => {
          const ok = await onSavePlan({
            content: draftContent.trim(),
            status: "nodes_approved",
            ensureRequirementsConfirmed: true,
          });
          if (ok) {
            onTriggerChatAction(
              "Approve GraphView nodes and proceed to Stage 3: connect all edges with modern handles, populate pipelineSteps & actionSteps, and verify zero invariants are violated.",
            );
          }
        },
      };
    }
    if (plan.status === "nodes_approved") {
      return {
        label: "Run Stage 3: Wire & Verify Canvas",
        disabled: isLoadingChat,
        onClick: () =>
          onTriggerChatAction(
            "Execute Stage 3: wire all remaining edges across GraphView and verify invariants.",
          ),
      };
    }
    return null;
  };

  const primaryAction = getPrimaryAction();

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-sidebar">
      <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs select-text">
        {/* Step 2 Header */}
        <div className="rounded-lg border border-sidebar-border bg-sidebar-accent/40 p-2.5 flex items-center justify-between gap-2">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-1.5 text-sidebar-foreground font-semibold text-xs">
              <Compass className="w-3.5 h-3.5 text-primary shrink-0" />
              <span>
                {activePhase > 1
                  ? `Step 2 · Phase ${activePhase}${requirements.phaseLabel ? ` · ${requirements.phaseLabel}` : " Design"}`
                  : requirements.phaseLabel
                    ? `Step 2 · ${requirements.phaseLabel} Design`
                    : "Step 2 · System & DB Architecture"}
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {activePhase > 1
                ? `Incremental DB, service & UI architecture updates on top of earlier phases.`
                : "Choose databases, services, caching & infra topology before staged build."}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {isSaving && (
              <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                <Loader2 className="w-2.5 h-2.5 animate-spin" />
                Saving
              </span>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                if (isEditing && pendingFlushRef.current) {
                  if (debounceRef.current) {
                    clearTimeout(debounceRef.current);
                    debounceRef.current = null;
                  }
                  pendingFlushRef.current();
                }
                setIsEditing((prev) => !prev);
              }}
              className="h-6 px-2 text-[10px] text-muted-foreground hover:text-sidebar-foreground gap-1 shrink-0"
            >
              {isEditing ? (
                <>
                  <Eye className="w-3 h-3" /> Preview
                </>
              ) : (
                <>
                  <Edit3 className="w-3 h-3" /> Edit
                </>
              )}
            </Button>
          </div>
        </div>

        {/* DB, Auth & Infra Stack Preferences (lives in Design, not Specs) */}
        <div className="rounded-lg border border-sidebar-border/80 bg-sidebar-accent/25 p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sidebar-foreground">
              <Database className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>DB &amp; Infrastructure Stack</span>
            </div>
            <span className="text-[10px] text-muted-foreground">
              {selectedStack.length > 0 ? `${selectedStack.length} selected` : "Auto from scale"}
            </span>
          </div>

          <div className="flex flex-wrap gap-1">
            {DESIGN_STACK_CHIPS.map((chip) => {
              const active = selectedStack.includes(chip);
              return (
                <button
                  key={chip}
                  type="button"
                  onClick={() => toggleStackChip(chip)}
                  className={`text-[10px] px-2 py-0.5 rounded-full border transition-colors ${
                    active
                      ? "border-primary/60 bg-primary/15 text-sidebar-foreground"
                      : "border-sidebar-border/80 bg-sidebar-accent/35 text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent"
                  }`}
                >
                  {active ? `✓ ${chip}` : `+ ${chip}`}
                </button>
              );
            })}
          </div>

          <input
            type="text"
            value={designNotes}
            onChange={(e) => setDesignNotes(e.target.value)}
            placeholder="Optional DB / server notes (e.g. separate Orders microservice, S3 presigned uploads)..."
            className="w-full text-[11px] bg-sidebar border border-sidebar-border/80 rounded px-2 py-1 text-sidebar-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-sidebar-ring"
          />

          {hasPlan && (selectedStack.length > 0 || designNotes.trim()) && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isLoadingChat}
              onClick={() =>
                onTriggerChatAction(
                  `Revise the system architecture design to incorporate these stack choices.${buildStackDirective()}`,
                )
              }
              className="w-full h-6 text-[10px] border-sidebar-border bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground gap-1"
            >
              <Sparkles className="w-3 h-3 text-primary" />
              Update Design with Stack Choices
            </Button>
          )}
        </div>

        {/* Implementation Stage Progress */}
        {hasPlan && (
          <div className="rounded-lg border border-sidebar-border/80 bg-sidebar-accent/25 p-2.5 space-y-1.5">
            <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Implementation Roadmap
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-[10px]">
              <div className="flex items-center gap-1 text-sidebar-foreground">
                {schemaDone ? (
                  <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                ) : (
                  <Circle className="w-3 h-3 text-muted-foreground shrink-0" />
                )}
                <span className="truncate">1. Schema &amp; DB</span>
              </div>
              <div className="flex items-center gap-1 text-sidebar-foreground">
                {nodesDone ? (
                  <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                ) : (
                  <Circle className="w-3 h-3 text-muted-foreground shrink-0" />
                )}
                <span className="truncate">2. Nodes</span>
              </div>
              <div className="flex items-center gap-1 text-sidebar-foreground">
                {wiringDone ? (
                  <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                ) : (
                  <Circle className="w-3 h-3 text-muted-foreground shrink-0" />
                )}
                <span className="truncate">3. Wiring</span>
              </div>
            </div>
          </div>
        )}

        {/* Design Blueprint Content */}
        {isEditing ? (
          <Textarea
            value={draftContent}
            onChange={(e) => handleDraftContentChange(e.target.value)}
            placeholder="Write or paste your system design blueprint (Databases & entities, Services & endpoints, Auth, WebApp/WebPages, StateStores, Kafka, LangGraph)..."
            rows={12}
            className="w-full text-xs bg-sidebar-accent/50 border border-sidebar-border rounded-lg p-2.5 resize-y text-sidebar-foreground placeholder:text-muted-foreground min-h-[200px]"
          />
        ) : hasPlan ? (
          <div className="rounded-lg border border-sidebar-border/80 bg-sidebar-accent/35 p-3 prose prose-xs dark:prose-invert max-w-none prose-p:leading-relaxed prose-headings:text-xs prose-headings:font-semibold">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>
              {draftContent}
            </ReactMarkdown>
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-sidebar-border p-4 text-center space-y-2 text-muted-foreground">
            <Sparkles className="w-5 h-5 mx-auto text-primary/80" />
            <p className="text-xs font-medium text-sidebar-foreground">
              No architecture design yet
            </p>
            <p className="text-[11px] leading-relaxed">
              {hasConfirmedReq
                ? "Specs are confirmed. Optionally select DB/Infra stack chips above, then generate the architecture blueprint."
                : "Start in 1. Specs with page functionalities & scale targets, then generate the DB + Services + Frontend design here."}
            </p>
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div className="p-2.5 border-t border-sidebar-border bg-sidebar shrink-0 flex flex-col gap-1.5">
        <div className="flex items-center gap-1.5">
          {primaryAction && (
            <Button
              type="button"
              size="sm"
              disabled={primaryAction.disabled}
              onClick={primaryAction.onClick}
              className="flex-1 h-7 text-[11px] bg-primary hover:bg-primary/90 text-primary-foreground gap-1.5"
            >
              <Hammer className="w-3 h-3" />
              <span className="truncate">{primaryAction.label}</span>
            </Button>
          )}

          {wiringDone && onAutoLayout && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onAutoLayout}
              className="flex-1 h-7 text-[11px] border-sidebar-border bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground gap-1.5"
            >
              <LayoutGrid className="w-3 h-3" />
              Auto-Layout Finished Canvas
            </Button>
          )}
        </div>

        {plan.status === "proposed" && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={isLoadingChat}
            onClick={onRequestRevision}
            className="h-6 text-[10px] text-muted-foreground hover:text-sidebar-foreground"
          >
            Request Revisions in Chat
          </Button>
        )}
      </div>
    </div>
  );
}
