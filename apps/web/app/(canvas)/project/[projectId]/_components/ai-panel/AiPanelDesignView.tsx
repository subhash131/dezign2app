"use client";

import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  Check,
  ChevronRight,
  Compass,
  Edit3,
  Eye,
  Hammer,
  LayoutGrid,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@workspace/ui/components/collapsible";
import { Input } from "@workspace/ui/components/input";
import { Textarea } from "@workspace/ui/components/textarea";
import { DesignSectionContent, MarkdownContent } from "./DesignSectionContent";
import {
  enforceCanonicalSystemSchemaInMarkdown,
  ensureCanonicalLangGraphSchemaInMarkdown,
  mergeSchemaBodyAfterEditing,
  parseDesignDoc,
  schemaSectionHasLockedSystemTables,
  serializeDesignDoc,
  splitSchemaBodyForEditing,
  type SplitSchemaBodyResult,
} from "./designDocUtils";
import { DesignCategoryIcon } from "./DesignSpecCard";
import { AiModelSelector, AiThinkingToggle } from "./AiModelSelector";
import {
  PersistedPlanStatus,
  ProjectPlanData,
  ProjectRequirementsData,
} from "./types";

interface AiPanelDesignViewProps {
  requirements: ProjectRequirementsData;
  plan: ProjectPlanData;
  hasPendingDesignInChat?: boolean;
  activePhase?: number;
  isSaving: boolean;
  isLoadingChat: boolean;
  onSavePlan: (input: {
    content: string;
    status: PersistedPlanStatus;
    ensureRequirementsConfirmed?: boolean;
  }) => Promise<boolean>;
  onClearPlan?: () => Promise<boolean>;
  onGoToRequirements: () => void;
  onGoToChat?: () => void;
  onTriggerChatAction: (prompt: string) => void;
  onRequestRevision: () => void;
  onAutoLayout?: () => void;
}

export function AiPanelDesignView({
  requirements,
  plan,
  hasPendingDesignInChat = false,
  activePhase = 1,
  isSaving,
  isLoadingChat,
  onSavePlan,
  onClearPlan,
  onGoToRequirements,
  onGoToChat,
  onTriggerChatAction,
  onRequestRevision,
  onAutoLayout,
}: AiPanelDesignViewProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [confirmClearPlan, setConfirmClearPlan] = useState(false);
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [sectionDraftTitle, setSectionDraftTitle] = useState("");
  const [sectionDraftBody, setSectionDraftBody] = useState("");
  const [editingSchemaSplit, setEditingSchemaSplit] =
    useState<SplitSchemaBodyResult | null>(null);
  const [isAddingSection, setIsAddingSection] = useState(false);
  const [newSectionTitle, setNewSectionTitle] = useState("");
  const [newSectionBody, setNewSectionBody] = useState("");
  const [hasPendingSave, setHasPendingSave] = useState(false);
  const [draftContent, setDraftContent] = useState(plan.content);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingFlushRef = useRef<(() => void) | null>(null);
  const lastPhaseRef = useRef<number>(activePhase);
  const lastSubmittedRef = useRef<string | null>(null);
  const lastSyncedRef = useRef<string>(plan.content);

  const reqLangGraphContext = useMemo(
    () =>
      [
        ...requirements.functional,
        ...requirements.nonFunctional,
        ...requirements.assumptions,
      ].join("\n"),
    [requirements.assumptions, requirements.functional, requirements.nonFunctional],
  );

  const persistPlanContent = useCallback(
    (contentValue: string) => {
      const trimmed = contentValue.trim();
      setHasPendingSave(false);
      if (!trimmed || trimmed === lastSyncedRef.current.trim()) return;
      const {
        markdown: protectedMarkdown,
        restoredAuthTables,
        restoredLangGraphTables,
      } = enforceCanonicalSystemSchemaInMarkdown(
        trimmed,
        lastSyncedRef.current,
        reqLangGraphContext,
      );
      if (restoredAuthTables.length > 0) {
        toast.warning(
          `Auth node schema (${restoredAuthTables.join(", ")}) is fixed by BetterAuth and cannot be edited.`,
        );
      }
      if (restoredLangGraphTables.length > 0) {
        toast.warning(
          `LangGraph checkpointer schema (${restoredLangGraphTables.join(", ")}) is fixed and cannot be edited.`,
        );
      }
      if (protectedMarkdown !== trimmed) {
        setDraftContent(protectedMarkdown);
      }
      lastSubmittedRef.current = protectedMarkdown;
      void onSavePlan({
        content: protectedMarkdown,
        status: plan.status === "none" ? "proposed" : plan.status,
        ensureRequirementsConfirmed: true,
      });
    },
    [onSavePlan, plan.status, reqLangGraphContext],
  );

  useEffect(() => {
    if (lastPhaseRef.current !== activePhase) {
      lastPhaseRef.current = activePhase;
      lastSubmittedRef.current = null;
      lastSyncedRef.current = plan.content;
      setHasPendingSave(false);
      setDraftContent(plan.content);
      return;
    }

    if (plan.content === lastSyncedRef.current) return;
    if (plan.content.trim() === lastSubmittedRef.current) {
      lastSyncedRef.current = plan.content;
      setHasPendingSave(false);
      return;
    }

    lastSyncedRef.current = plan.content;
    setHasPendingSave(false);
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
      setHasPendingSave(false);
    };
  }, [activePhase]);

  useEffect(() => {
    setIsEditing(false);
    setConfirmClearPlan(false);
    setEditingSectionId(null);
    setIsAddingSection(false);
    setHasPendingSave(false);
  }, [activePhase]);

  const flushPendingSave = () => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    const flush = pendingFlushRef.current;
    pendingFlushRef.current = null;
    setHasPendingSave(false);
    flush?.();
  };

  const handleDraftContentChange = (nextContent: string) => {
    setDraftContent(nextContent);
    const trimmed = nextContent.trim();
    const isDirty = Boolean(trimmed && trimmed !== lastSyncedRef.current.trim());
    setHasPendingSave(isDirty);

    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    if (!isDirty) {
      pendingFlushRef.current = null;
      setHasPendingSave(false);
      return;
    }

    const flush = () => {
      pendingFlushRef.current = null;
      setHasPendingSave(false);
      persistPlanContent(nextContent);
    };
    pendingFlushRef.current = flush;
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      flush();
    }, 1500);
  };

  const applyDocUpdate = async (nextMarkdown: string) => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    pendingFlushRef.current = null;
    setHasPendingSave(false);

    const trimmed = nextMarkdown.trim();
    if (!trimmed) {
      if (onClearPlan) {
        const cleared = await onClearPlan();
        if (cleared) {
          lastSyncedRef.current = "";
          lastSubmittedRef.current = null;
          setDraftContent("");
        }
      }
      return;
    }

    const {
      markdown: protectedMarkdown,
      restoredAuthTables,
      restoredLangGraphTables,
    } = enforceCanonicalSystemSchemaInMarkdown(
      trimmed,
      lastSyncedRef.current,
      reqLangGraphContext,
    );
    if (restoredAuthTables.length > 0) {
      toast.warning(
        `Auth node schema (${restoredAuthTables.join(", ")}) is fixed by BetterAuth and cannot be edited.`,
      );
    }
    if (restoredLangGraphTables.length > 0) {
      toast.warning(
        `LangGraph checkpointer schema (${restoredLangGraphTables.join(", ")}) is fixed and cannot be edited.`,
      );
    }

    lastSubmittedRef.current = protectedMarkdown;
    lastSyncedRef.current = protectedMarkdown;
    setDraftContent(protectedMarkdown);
    await onSavePlan({
      content: protectedMarkdown,
      status: plan.status === "none" ? "proposed" : plan.status,
      ensureRequirementsConfirmed: true,
    });
  };

  const isDesignApproved =
    plan.status !== "none" && plan.status !== "proposed";
  const isAwaitingChatApproval =
    plan.status === "proposed" ||
    (plan.status === "none" && hasPendingDesignInChat);
  const effectiveDraftContent = useMemo(() => {
    if (!isDesignApproved || !draftContent.trim()) return "";
    return ensureCanonicalLangGraphSchemaInMarkdown(
      draftContent,
      reqLangGraphContext,
    ).markdown;
  }, [draftContent, isDesignApproved, reqLangGraphContext]);
  const parsedDoc = useMemo(
    () => parseDesignDoc(effectiveDraftContent),
    [effectiveDraftContent],
  );
  const hasPlan = isDesignApproved && effectiveDraftContent.trim().length > 0;
  const hasConfirmedReq = requirements.status === "confirmed";
  const wiringDone = plan.status === "edges_built";

  const handleSaveSectionEdit = async (sectionId: string) => {
    const cleanTitle = sectionDraftTitle.trim();
    const targetSec = parsedDoc.sections.find((s) => s.id === sectionId);
    const mergedBody =
      targetSec?.category === "schema" && editingSchemaSplit
        ? mergeSchemaBodyAfterEditing(sectionDraftBody, editingSchemaSplit)
        : sectionDraftBody.trim();
    if (!cleanTitle && !mergedBody) {
      setEditingSectionId(null);
      setEditingSchemaSplit(null);
      return;
    }
    const nextSections = parsedDoc.sections.map((sec) =>
      sec.id === sectionId
        ? {
          ...sec,
          title: cleanTitle || sec.title,
          body: mergedBody,
        }
        : sec,
    );
    const nextMarkdown = serializeDesignDoc({
      ...parsedDoc,
      sections: nextSections,
    });
    setEditingSectionId(null);
    setEditingSchemaSplit(null);
    await applyDocUpdate(nextMarkdown);
  };

  const handleDeleteSection = async (sectionId: string) => {
    const targetSec = parsedDoc.sections.find((s) => s.id === sectionId);
    if (
      targetSec?.category === "schema" &&
      schemaSectionHasLockedSystemTables(targetSec.body)
    ) {
      toast.warning(
        "SchemaView contains fixed BetterAuth or LangGraph checkpointer tables and cannot be deleted.",
      );
      return;
    }
    const nextSections = parsedDoc.sections.filter((sec) => sec.id !== sectionId);
    const nextMarkdown = serializeDesignDoc({
      ...parsedDoc,
      sections: nextSections,
    });
    if (editingSectionId === sectionId) {
      setEditingSectionId(null);
      setEditingSchemaSplit(null);
    }
    await applyDocUpdate(nextMarkdown);
  };

  const handleAddSection = async () => {
    const cleanTitle = newSectionTitle.trim();
    const cleanBody = newSectionBody.trim();
    if (!cleanTitle && !cleanBody) {
      setIsAddingSection(false);
      return;
    }
    const nextMarkdown = serializeDesignDoc({
      ...parsedDoc,
      sections: [
        ...parsedDoc.sections,
        {
          id: `design-sec-${Date.now()}`,
          title: cleanTitle || "Architecture Notes",
          category: "general",
          body: cleanBody,
          itemCount: cleanBody ? cleanBody.split("\n").length : 0,
        },
      ],
    });
    setIsAddingSection(false);
    setNewSectionTitle("");
    setNewSectionBody("");
    await applyDocUpdate(nextMarkdown);
  };

  const getPrimaryAction = (): {
    label: string;
    disabled: boolean;
    onClick: () => void;
  } | null => {
    if (isAwaitingChatApproval) {
      return onGoToChat
        ? {
          label: "Review & Approve Design in Chat",
          disabled: false,
          onClick: onGoToChat,
        }
        : null;
    }
    if (!hasPlan && !hasConfirmedReq) {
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
              ? `Propose the incremental Phase ${activePhase} architecture design plan (updating/extending Databases & Schemas, Auth & Billing, WebApp/WebPages/State, Services, Caching, Storage, Brokers, and AI Agents on top of earlier phases and the live canvas).`
              : `Propose the complete architecture design plan (Databases & Schemas, Auth & Billing, WebApp/WebPages/State, Backend Services/Pipelines, Caching, Storage, Brokers, and AI Agents) based on our specs.`,
          ),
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
            content: effectiveDraftContent.trim() || draftContent.trim(),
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
            content: effectiveDraftContent.trim() || draftContent.trim(),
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
                ? "Architecture planning doc for this phase (DB, services, auth & UI notes for AI reference)."
                : "Architecture planning doc (DB, services, auth & UI notes for AI to track implementation)."}
            </p>
          </div>
          {!isAwaitingChatApproval && (
            <div className="flex items-center gap-1.5 shrink-0">
              {isSaving ? (
                <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                  <Loader2 className="w-2.5 h-2.5 animate-spin" />
                  Saving
                </span>
              ) : hasPendingSave ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={flushPendingSave}
                  className="h-6 px-2 text-[10px] border-primary/40 bg-primary/10 text-primary hover:bg-primary/20 gap-1 shrink-0"
                  title="Save changes now (auto-saves 1.5s after typing)"
                >
                  <Check className="w-3 h-3" />
                  Save
                </Button>
              ) : null}
              {hasPlan && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    if (isEditing) {
                      flushPendingSave();
                    }
                    setConfirmClearPlan(false);
                    setEditingSectionId(null);
                    setIsEditing((prev) => !prev);
                  }}
                  className="h-6 px-2 text-[10px] text-muted-foreground hover:text-sidebar-foreground gap-1 shrink-0"
                  title={isEditing ? "Switch to visual sections view" : "Edit raw Markdown"}
                >
                  {isEditing ? (
                    <>
                      <Eye className="w-3 h-3" /> Preview
                    </>
                  ) : (
                    <>
                      <Edit3 className="w-3 h-3" /> Raw MD
                    </>
                  )}
                </Button>
              )}
              {onClearPlan &&
                hasPlan &&
                (confirmClearPlan ? (
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={isSaving || isLoadingChat}
                      onClick={async () => {
                        const ok = await onClearPlan();
                        if (ok) {
                          lastSyncedRef.current = "";
                          lastSubmittedRef.current = null;
                          setDraftContent("");
                          setIsEditing(false);
                          setConfirmClearPlan(false);
                        }
                      }}
                      className="h-6 px-2 text-[10px] gap-1"
                    >
                      <Trash2 className="w-3 h-3" />
                      Confirm
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setConfirmClearPlan(false)}
                      className="h-6 w-6 p-0 text-muted-foreground hover:text-sidebar-foreground"
                      title="Cancel"
                    >
                      <X className="w-3 h-3" />
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={isSaving || isLoadingChat}
                    onClick={() => setConfirmClearPlan(true)}
                    className="h-6 px-2 text-[10px] text-muted-foreground hover:text-destructive gap-1 shrink-0"
                    title="Delete architecture design doc"
                  >
                    <Trash2 className="w-3 h-3" />
                    Delete
                  </Button>
                ))}
            </div>
          )}
        </div>

        {/* Design Blueprint Content */}
        {isAwaitingChatApproval ? (
          <div className="rounded-lg border border-dashed border-primary/35 bg-primary/[0.03] p-4 text-center space-y-2 text-muted-foreground">
            <Compass className="w-5 h-5 mx-auto text-primary/80" />
            <p className="text-xs font-medium text-sidebar-foreground">
              Design proposal awaiting approval
            </p>
            <p className="text-[11px] leading-relaxed">
              Review, edit, and approve the Design Specification card in{" "}
              <span className="font-medium text-sidebar-foreground">3. AI Assitant</span>{" "}
              chat. Once approved, the finalized design will appear here.
            </p>
          </div>
        ) : isEditing ? (
          <Textarea
            value={draftContent}
            onChange={(e) => handleDraftContentChange(e.target.value)}
            placeholder="Write or paste your system design doc (Databases & entities, Services & endpoints, Auth, WebApp/WebPages, StateStores, Kafka, LangGraph)..."
            rows={14}
            className="w-full text-xs bg-sidebar-accent/50 border border-sidebar-border rounded-lg p-2.5 resize-y text-sidebar-foreground placeholder:text-muted-foreground min-h-[240px]"
          />
        ) : hasPlan ? (
          <div className="space-y-2">
            {(parsedDoc.title || parsedDoc.intro) && (
              <div className="rounded-lg border border-sidebar-border/80 bg-sidebar-accent/25 px-3 py-2 space-y-1">
                {parsedDoc.title && (
                  <div className="text-[11px] font-semibold text-sidebar-foreground">
                    {parsedDoc.title}
                  </div>
                )}
                {parsedDoc.intro && (
                  <MarkdownContent content={parsedDoc.intro} className="text-muted-foreground" />
                )}
              </div>
            )}

            {parsedDoc.sections.map((sec, idx) => {
              const isEditingThis = editingSectionId === sec.id;
              const hasLockedSystem =
                sec.category === "schema" &&
                schemaSectionHasLockedSystemTables(sec.body);
              return (
                <Collapsible
                  key={sec.id}
                  defaultOpen={idx < 3}
                  open={isEditingThis ? true : undefined}
                  className="rounded-lg border border-sidebar-border/80 bg-sidebar-accent/30 overflow-hidden"
                >
                  <div className="flex items-center justify-between gap-1 hover:bg-sidebar-accent/50 transition-colors">
                    <CollapsibleTrigger className="flex-1 min-w-0 px-2.5 py-2 flex items-center justify-between gap-2 group cursor-pointer text-left">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <ChevronRight className="w-3.5 h-3.5 text-muted-foreground transition-transform group-data-[state=open]:rotate-90 shrink-0" />
                        <DesignCategoryIcon category={sec.category} />
                        <span className="text-[11px] font-semibold text-sidebar-foreground truncate">
                          {sec.title}
                        </span>
                      </div>
                      {sec.itemCount > 0 && (
                        <Badge
                          variant="secondary"
                          className="text-[10px] tabular-nums shrink-0"
                        >
                          {sec.itemCount} {sec.itemCount === 1 ? "item" : "items"}
                        </Badge>
                      )}
                    </CollapsibleTrigger>
                    <div className="flex items-center gap-0.5 pr-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={isSaving || isLoadingChat}
                        onClick={() => {
                          if (isEditingThis) {
                            setEditingSectionId(null);
                            setEditingSchemaSplit(null);
                          } else {
                            setEditingSectionId(sec.id);
                            setSectionDraftTitle(sec.title);
                            if (sec.category === "schema") {
                              const split = splitSchemaBodyForEditing(sec.body);
                              setEditingSchemaSplit(split);
                              setSectionDraftBody(split.editableBody);
                            } else {
                              setEditingSchemaSplit(null);
                              setSectionDraftBody(sec.body);
                            }
                          }
                        }}
                        className={`p-1 rounded transition-colors cursor-pointer ${isEditingThis
                            ? "text-primary bg-primary/10"
                            : "text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar"
                          }`}
                        title={`Edit "${sec.title}"`}
                        aria-label={`Edit ${sec.title}`}
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      {!hasLockedSystem && (
                        <button
                          type="button"
                          disabled={isSaving || isLoadingChat}
                          onClick={() => void handleDeleteSection(sec.id)}
                          className="p-1 rounded text-muted-foreground hover:text-destructive hover:bg-sidebar transition-colors cursor-pointer"
                          title={`Delete "${sec.title}"`}
                          aria-label={`Delete ${sec.title}`}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                  <CollapsibleContent className="border-t border-sidebar-border/60 bg-sidebar/40 px-3 py-2">
                    {isEditingThis ? (
                      <div className="space-y-2">
                        <Input
                          type="text"
                          value={sectionDraftTitle}
                          onChange={(e) => setSectionDraftTitle(e.target.value)}
                          placeholder="Section heading"
                          className="h-7 text-[11px] font-semibold px-2"
                        />
                        <Textarea
                          value={sectionDraftBody}
                          onChange={(e) => setSectionDraftBody(e.target.value)}
                          rows={6}
                          placeholder="- Add bullets for tables, routes, services, or endpoints..."
                          className="w-full text-[11px] font-mono bg-sidebar border border-sidebar-border rounded-md p-2 resize-y min-h-[110px]"
                        />
                        {sec.category === "schema" &&
                          editingSchemaSplit &&
                          editingSchemaSplit.lockedAuthLines.length > 0 && (
                            <div className="rounded-md border border-amber-500/35 bg-amber-500/10 p-2 space-y-1">
                              <div className="flex items-center gap-1.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                <Lock className="w-3 h-3 shrink-0" />
                                <span>
                                  Warning: Fixed Auth Schema (BetterAuth — Read-only, do not alter or execution will fail)
                                </span>
                              </div>
                              <pre className="text-[10px] font-mono text-muted-foreground whitespace-pre-wrap break-words leading-relaxed">
                                {editingSchemaSplit.lockedAuthBody}
                              </pre>
                            </div>
                          )}
                        {sec.category === "schema" &&
                          editingSchemaSplit &&
                          editingSchemaSplit.lockedLangGraphLines.length > 0 && (
                            <div className="rounded-md border border-amber-500/35 bg-amber-500/10 p-2 space-y-1">
                              <div className="flex items-center gap-1.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                <Lock className="w-3 h-3 shrink-0" />
                                <span>
                                  Warning: Fixed LangGraph Checkpointer Schema (Read-only, do not alter or execution will fail)
                                </span>
                              </div>
                              <pre className="text-[10px] font-mono text-muted-foreground whitespace-pre-wrap break-words leading-relaxed">
                                {editingSchemaSplit.lockedLangGraphBody}
                              </pre>
                            </div>
                          )}
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setEditingSectionId(null);
                              setEditingSchemaSplit(null);
                            }}
                            className="h-6 px-2 text-[10px]"
                          >
                            Cancel
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            disabled={isSaving}
                            onClick={() => void handleSaveSectionEdit(sec.id)}
                            className="h-6 px-2.5 text-[10px] gap-1"
                          >
                            <Check className="w-3 h-3" />
                            Save Section
                          </Button>
                        </div>
                      </div>
                    ) : sec.body ? (
                      <DesignSectionContent body={sec.body} category={sec.category} />
                    ) : (
                      <div className="text-[10px] text-muted-foreground italic">
                        Empty section — click edit to add details.
                      </div>
                    )}
                  </CollapsibleContent>
                </Collapsible>
              );
            })}

            {isAddingSection ? (
              <div className="rounded-lg border border-primary/40 bg-primary/[0.04] p-2.5 space-y-2">
                <Input
                  type="text"
                  value={newSectionTitle}
                  onChange={(e) => setNewSectionTitle(e.target.value)}
                  placeholder="Section heading (e.g. SchemaView, Services & APIs)..."
                  className="h-7 text-[11px] font-semibold px-2"
                />
                <Textarea
                  value={newSectionBody}
                  onChange={(e) => setNewSectionBody(e.target.value)}
                  rows={4}
                  placeholder="- Describe the architecture details in markdown..."
                  className="w-full text-[11px] font-mono bg-sidebar border border-sidebar-border rounded-md p-2 resize-y"
                />
                <div className="flex items-center justify-end gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setIsAddingSection(false);
                      setNewSectionTitle("");
                      setNewSectionBody("");
                    }}
                    className="h-6 px-2 text-[10px]"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={isSaving || (!newSectionTitle.trim() && !newSectionBody.trim())}
                    onClick={() => void handleAddSection()}
                    className="h-6 px-2.5 text-[10px] gap-1"
                  >
                    <Check className="w-3 h-3" />
                    Add Section
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setIsAddingSection(true)}
                className="w-full h-7 text-[11px] border-dashed border-sidebar-border bg-transparent hover:bg-sidebar-accent text-muted-foreground hover:text-sidebar-foreground gap-1"
              >
                <Plus className="w-3 h-3" />
                Add Design Section
              </Button>
            )}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-sidebar-border p-4 text-center space-y-2 text-muted-foreground">
            <Sparkles className="w-5 h-5 mx-auto text-primary/80" />
            <p className="text-xs font-medium text-sidebar-foreground">
              No architecture design yet
            </p>
            <p className="text-[11px] leading-relaxed">
              {hasConfirmedReq
                ? "Specs are confirmed. Generate the architecture design doc below or write/edit it directly."
                : "Start in 1. Specs with page functionalities & scale targets, then generate or write the architecture design doc here."}
            </p>
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div className="p-2.5 border-t border-sidebar-border bg-sidebar shrink-0 flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-medium text-muted-foreground">
            Model
          </span>
          <div className="flex items-center gap-1.5 min-w-0">
            <AiThinkingToggle compact disabled={isLoadingChat} />
            <AiModelSelector
              compact
              disabled={isLoadingChat}
              side="top"
              align="end"
            />
          </div>
        </div>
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
      </div>
    </div>
  );
}
