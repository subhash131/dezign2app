"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  Bot,
  Check,
  CheckCircle2,
  ChevronRight,
  Compass,
  Database,
  Edit3,
  Eye,
  FileText,
  Globe,
  Hammer,
  Layers,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Server,
  Sparkles,
  Trash2,
  Workflow,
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
  DesignDocCategory,
  enforceCanonicalSystemSchemaInMarkdown,
  ensureCanonicalLangGraphSchemaInMarkdown,
  mergeSchemaBodyAfterEditing,
  parseDesignDoc,
  schemaSectionHasLockedSystemTables,
  serializeDesignDoc,
  splitSchemaBodyForEditing,
  type SplitSchemaBodyResult,
} from "./designDocUtils";
import { ProjectPlanStatus } from "./types";

export function DesignCategoryIcon({ category }: { category: DesignDocCategory }) {
  switch (category) {
    case "schema":
      return <Database className="w-3.5 h-3.5 text-amber-400 shrink-0" />;
    case "frontend":
      return <Globe className="w-3.5 h-3.5 text-sky-400 shrink-0" />;
    case "backend":
      return <Server className="w-3.5 h-3.5 text-violet-400 shrink-0" />;
    case "messaging":
      return <Workflow className="w-3.5 h-3.5 text-orange-400 shrink-0" />;
    case "agent":
      return <Bot className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
    case "architecture":
      return <Layers className="w-3.5 h-3.5 text-primary shrink-0" />;
    default:
      return <FileText className="w-3.5 h-3.5 text-muted-foreground shrink-0" />;
  }
}

export interface DesignSpecCardProps {
  initialMarkdown: string;
  livePlanContent?: string;
  planStatus: ProjectPlanStatus;
  isConfirmed: boolean;
  isEditable: boolean;
  isDisabled: boolean;
  isSaving?: boolean;
  onSaveDraft: (nextMarkdown: string) => Promise<boolean | void> | void;
  onApproveAndBuild: (finalMarkdown: string) => Promise<boolean | void> | void;
  onReviseWithAi: (currentMarkdown: string) => Promise<void> | void;
  onOpenDesignTab?: () => void;
}

export function DesignSpecCard({
  initialMarkdown,
  livePlanContent,
  planStatus,
  isConfirmed,
  isEditable,
  isDisabled,
  isSaving = false,
  onSaveDraft,
  onApproveAndBuild,
  onReviseWithAi,
  onOpenDesignTab,
}: DesignSpecCardProps) {
  const [draft, setDraft] = useState<string>(() => initialMarkdown.trim());
  const [isEditingConfirmed, setIsEditingConfirmed] = useState(!isConfirmed);
  const [viewMode, setViewMode] = useState<"sections" | "raw">("sections");
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [sectionDraftTitle, setSectionDraftTitle] = useState("");
  const [sectionDraftBody, setSectionDraftBody] = useState("");
  const [editingSchemaSplit, setEditingSchemaSplit] =
    useState<SplitSchemaBodyResult | null>(null);
  const [isAddingSection, setIsAddingSection] = useState(false);
  const [newSectionTitle, setNewSectionTitle] = useState("");
  const [newSectionBody, setNewSectionBody] = useState("");
  const [showConfirmedFull, setShowConfirmedFull] = useState(false);
  const rawTextareaRef = useRef<HTMLTextAreaElement>(null);
  const lastInitialRef = useRef<string>(initialMarkdown.trim());
  const lastLivePlanRef = useRef<string>(livePlanContent?.trim() ?? "");

  useEffect(() => {
    setIsEditingConfirmed(!isConfirmed);
  }, [isConfirmed]);

  useEffect(() => {
    const cleanInitial = initialMarkdown.trim();
    if (cleanInitial && cleanInitial !== lastInitialRef.current) {
      lastInitialRef.current = cleanInitial;
      setDraft(cleanInitial);
    }
  }, [initialMarkdown]);

  useEffect(() => {
    const cleanLive = livePlanContent?.trim() ?? "";
    if (
      isEditable &&
      !isConfirmed &&
      !editingSectionId &&
      !isAddingSection &&
      viewMode === "sections" &&
      cleanLive &&
      cleanLive !== lastLivePlanRef.current
    ) {
      lastLivePlanRef.current = cleanLive;
      setDraft(cleanLive);
    } else if (cleanLive) {
      lastLivePlanRef.current = cleanLive;
    }
  }, [
    livePlanContent,
    isEditable,
    isConfirmed,
    editingSectionId,
    isAddingSection,
    viewMode,
  ]);

  useEffect(() => {
    if (viewMode !== "raw") return;
    const el = rawTextareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(Math.max(el.scrollHeight + 4, 180), 360)}px`;
  }, [draft, viewMode, isEditingConfirmed]);

  const effectiveDraft = useMemo(
    () => ensureCanonicalLangGraphSchemaInMarkdown(draft).markdown,
    [draft],
  );
  const parsedDoc = useMemo(() => parseDesignDoc(effectiveDraft), [effectiveDraft]);
  const isDirty = effectiveDraft.trim() !== lastInitialRef.current;
  const canStartBuild = planStatus === "none" || planStatus === "proposed";

  const persistDraftUpdate = async (nextMarkdown: string): Promise<string> => {
    const trimmed = nextMarkdown.trim();
    if (!trimmed) return "";
    const baseline = lastInitialRef.current || initialMarkdown.trim();
    const {
      markdown: protectedMarkdown,
      restoredAuthTables,
      restoredLangGraphTables,
    } = enforceCanonicalSystemSchemaInMarkdown(trimmed, baseline);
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
    setDraft(protectedMarkdown);
    lastInitialRef.current = protectedMarkdown;
    await onSaveDraft(protectedMarkdown);
    return protectedMarkdown;
  };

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
    await persistDraftUpdate(nextMarkdown);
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
    if (nextSections.length === 0) return;
    const nextMarkdown = serializeDesignDoc({
      ...parsedDoc,
      sections: nextSections,
    });
    if (editingSectionId === sectionId) {
      setEditingSectionId(null);
      setEditingSchemaSplit(null);
    }
    await persistDraftUpdate(nextMarkdown);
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
    await persistDraftUpdate(nextMarkdown);
  };

  if (isConfirmed && !isEditingConfirmed) {
    return (
      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.04] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 min-w-0">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {parsedDoc.title || "Approved Design Spec"}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenDesignTab && (
              <button
                type="button"
                onClick={onOpenDesignTab}
                className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground hover:text-sidebar-foreground underline-offset-2 hover:underline"
              >
                Design Tab
                <ArrowUpRight className="w-2.5 h-2.5" />
              </button>
            )}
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
        </div>

        <div className="flex flex-wrap gap-1">
          {parsedDoc.sections.map((sec) => (
            <Badge
              key={sec.id}
              variant="outline"
              className="text-[10px] px-1.5 py-0 h-5 border-emerald-500/25 bg-sidebar/70 text-sidebar-foreground/90 font-normal gap-1"
            >
              <DesignCategoryIcon category={sec.category} />
              <span className="truncate max-w-[140px]">{sec.title}</span>
              {sec.itemCount > 0 && (
                <span className="text-muted-foreground tabular-nums">
                  ({sec.itemCount})
                </span>
              )}
            </Badge>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowConfirmedFull((prev) => !prev)}
          className="text-[10px] text-muted-foreground hover:text-sidebar-foreground inline-flex items-center gap-1"
        >
          <ChevronRight
            className={`w-3 h-3 transition-transform ${showConfirmedFull ? "rotate-90" : ""}`}
          />
          <span>{showConfirmedFull ? "Hide full design spec" : "Preview full design spec"}</span>
        </button>

        {showConfirmedFull && (
          <div className="max-h-60 overflow-y-auto rounded-lg border border-sidebar-border/70 bg-sidebar/60 p-2.5">
            <MarkdownContent content={draft} />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-primary/35 bg-primary/[0.04] p-3 space-y-2.5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sidebar-foreground min-w-0">
          <Compass className="w-3.5 h-3.5 text-primary shrink-0" />
          <span className="truncate">
            {parsedDoc.title || "Design Specification"}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <Badge
            variant="outline"
            className="text-[10px] px-1.5 py-0 h-4 border-primary/30 bg-primary/10 text-primary font-normal"
          >
            {isConfirmed ? "Editing Spec" : "Review & Finalize"}
          </Badge>
          <button
            type="button"
            disabled={isDisabled}
            onClick={() => {
              setEditingSectionId(null);
              setIsAddingSection(false);
              setViewMode((prev) => (prev === "sections" ? "raw" : "sections"));
            }}
            className="h-5 px-1.5 rounded text-[10px] text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent inline-flex items-center gap-1 transition-colors"
            title={
              viewMode === "raw"
                ? "Switch to interactive sections"
                : "Edit raw Markdown"
            }
          >
            {viewMode === "raw" ? (
              <>
                <Eye className="w-2.5 h-2.5" /> Sections
              </>
            ) : (
              <>
                <Edit3 className="w-2.5 h-2.5" /> Raw MD
              </>
            )}
          </button>
          {onOpenDesignTab && (
            <button
              type="button"
              onClick={onOpenDesignTab}
              className="h-5 px-1.5 rounded text-[10px] text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent inline-flex items-center gap-0.5 transition-colors"
              title="Open in 2. Design tab"
            >
              <ArrowUpRight className="w-2.5 h-2.5" />
            </button>
          )}
        </div>
      </div>

      {/* Editable Content */}
      {viewMode === "raw" ? (
        <div className="space-y-1">
          <label className="inline-flex items-center gap-1.5 text-[10px] font-medium text-muted-foreground">
            <span>Edit full architecture design markdown directly:</span>
            <Pencil className="size-3.5 shrink-0" />
          </label>
          <Textarea
            ref={rawTextareaRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            disabled={isDisabled}
            rows={10}
            className="w-full min-h-[180px] rounded-lg border border-sidebar-border/90 bg-background/80 dark:bg-sidebar/90 px-2.5 py-2 font-mono text-[11px] leading-relaxed text-sidebar-foreground focus:outline-none focus:ring-2 focus:ring-ring/30 resize-y"
            placeholder="Write or refine the architecture design spec..."
          />
        </div>
      ) : (
        <div className="space-y-1.5">
          {parsedDoc.intro && (
            <div className="rounded-lg border border-sidebar-border/70 bg-sidebar/60 px-2.5 py-2">
              <MarkdownContent content={parsedDoc.intro} className="text-muted-foreground" />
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
                defaultOpen={idx < 2}
                open={isEditingThis ? true : undefined}
                className="rounded-lg border border-sidebar-border/80 bg-sidebar/70 overflow-hidden"
              >
                <div className="flex items-center justify-between gap-1 hover:bg-sidebar-accent/50 transition-colors">
                  <CollapsibleTrigger className="flex-1 min-w-0 px-2.5 py-1.5 flex items-center justify-between gap-2 group cursor-pointer text-left">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <ChevronRight className="w-3 h-3 text-muted-foreground transition-transform group-data-[state=open]:rotate-90 shrink-0" />
                      <DesignCategoryIcon category={sec.category} />
                      <span className="text-[11px] font-semibold text-sidebar-foreground truncate">
                        {sec.title}
                      </span>
                    </div>
                    {sec.itemCount > 0 && (
                      <Badge
                        variant="secondary"
                        className="text-[9px] px-1.5 py-0 h-4 tabular-nums shrink-0"
                      >
                        {sec.itemCount}
                      </Badge>
                    )}
                  </CollapsibleTrigger>
                  <div className="flex items-center gap-0.5 pr-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isDisabled || isSaving}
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
                      className={`p-1 rounded transition-colors cursor-pointer ${
                        isEditingThis
                          ? "text-primary bg-primary/10"
                          : "text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar"
                      }`}
                      title={`Edit "${sec.title}"`}
                      aria-label={`Edit ${sec.title}`}
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    {parsedDoc.sections.length > 1 && !hasLockedSystem && (
                      <button
                        type="button"
                        disabled={isDisabled || isSaving}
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
                <CollapsibleContent className="border-t border-sidebar-border/60 bg-sidebar/40 px-2.5 py-2">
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
                        rows={5}
                        placeholder="- Add bullets for tables, routes, services, or endpoints..."
                        className="w-full text-[11px] font-mono bg-sidebar border border-sidebar-border rounded-md p-2 resize-y min-h-[100px]"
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
                          disabled={isSaving || isDisabled}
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
            <div className="rounded-lg border border-primary/40 bg-sidebar/70 p-2 space-y-1.5">
              <Input
                type="text"
                value={newSectionTitle}
                onChange={(e) => setNewSectionTitle(e.target.value)}
                placeholder="Section heading (e.g. Caching, Services & APIs)..."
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
                  disabled={
                    isSaving ||
                    isDisabled ||
                    (!newSectionTitle.trim() && !newSectionBody.trim())
                  }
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
              disabled={isDisabled || isSaving}
              onClick={() => setIsAddingSection(true)}
              className="w-full h-6 text-[10px] border-dashed border-sidebar-border/80 bg-sidebar/50 hover:bg-sidebar-accent text-muted-foreground hover:text-sidebar-foreground gap-1 rounded-md"
            >
              <Plus className="w-3 h-3" />
              Add Design Section
            </Button>
          )}
        </div>
      )}

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        {!isConfirmed || canStartBuild ? (
          <>
            <Button
              type="button"
              size="sm"
              disabled={isDisabled || isSaving || !draft.trim()}
              className="h-6 text-[11px] px-2.5 rounded-md gap-1"
              onClick={async () => {
                setEditingSectionId(null);
                setEditingSchemaSplit(null);
                setIsAddingSection(false);
                setIsEditingConfirmed(false);
                const baseline = lastInitialRef.current || initialMarkdown.trim();
                const {
                  markdown: protectedMarkdown,
                  restoredAuthTables,
                  restoredLangGraphTables,
                } = enforceCanonicalSystemSchemaInMarkdown(draft.trim(), baseline);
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
                if (protectedMarkdown !== draft.trim()) {
                  setDraft(protectedMarkdown);
                }
                await onApproveAndBuild(protectedMarkdown);
              }}
            >
              {isSaving ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Hammer className="w-3 h-3" />
              )}
              <span>Approve Design &amp; Build</span>
            </Button>
            {isDirty && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isDisabled || isSaving || !draft.trim()}
                className="h-6 text-[11px] px-2 border-sidebar-border/80 bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground rounded-md gap-1"
                onClick={() => void persistDraftUpdate(draft)}
              >
                <Check className="w-3 h-3" />
                Save Draft
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isDisabled || isSaving}
              className="h-6 text-[11px] px-2 border-sidebar-border/80 bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground rounded-md gap-1"
              onClick={async () => {
                await onReviseWithAi(draft.trim());
              }}
            >
              <Sparkles className="w-3 h-3 text-primary" />
              Revise with AI
            </Button>
          </>
        ) : (
          <>
            <Button
              type="button"
              size="sm"
              disabled={isDisabled || isSaving || !draft.trim()}
              className="h-6 text-[11px] px-2.5 rounded-md gap-1"
              onClick={async () => {
                setEditingSectionId(null);
                setIsAddingSection(false);
                await persistDraftUpdate(draft);
                setIsEditingConfirmed(false);
              }}
            >
              {isSaving ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Check className="w-3 h-3" />
              )}
              Save Spec Changes
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isDisabled}
              className="h-6 text-[11px] px-2 border-sidebar-border/80 bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground rounded-md"
              onClick={() => {
                setDraft(lastInitialRef.current);
                setEditingSectionId(null);
                setIsAddingSection(false);
                setIsEditingConfirmed(false);
              }}
            >
              Cancel
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
