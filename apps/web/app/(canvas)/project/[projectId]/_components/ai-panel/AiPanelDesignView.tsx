"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  CheckCircle2,
  ChevronRight,
  Circle,
  Compass,
  Database,
  Edit3,
  Eye,
  Globe,
  Hammer,
  KeyRound,
  LayoutGrid,
  Loader2,
  Server,
  Sparkles,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@workspace/ui/components/collapsible";
import { Textarea } from "@workspace/ui/components/textarea";
import { isBetterAuthTableName } from "@workspace/canvas";
import type { BackendEdge, BackendNode, EndpointWithNode } from "@/types/canvas";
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
  nodes?: readonly BackendNode[];
  edges?: readonly BackendEdge[];
  endpoints?: readonly EndpointWithNode[];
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
  nodes = [],
  edges = [],
  endpoints = [],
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

  const entityNodes = nodes.filter((n) => n.type === "entity");
  const schemaGroupNodes = nodes.filter((n) => n.type === "group");
  const groupNameById = new Map<string, string>(
    schemaGroupNodes.map((g) => [g.id, g.data?.label?.trim() || "Untitled Group"]),
  );

  const resolveEntityDisplayGroup = (ent: BackendNode): string => {
    const byId = ent.data?.groupId ? groupNameById.get(ent.data.groupId) : undefined;
    if (byId) return byId;

    const explicitGroup = ent.data?.group?.trim();
    if (explicitGroup) return explicitGroup;

    const legacyParentId = ent.parentId || ent.data?.parentId;
    const byParent = legacyParentId ? groupNameById.get(legacyParentId) : undefined;
    if (byParent) return byParent;

    const tblName = ent.data?.tableName || ent.data?.label || "";
    const badge = (ent.data?.systemBadge || "").toLowerCase();
    if (
      badge.includes("auth") ||
      isBetterAuthTableName(tblName)
    ) {
      return "Authentication (BetterAuth)";
    }

    return "Application Tables";
  };

  const groupedEntityBuckets = Array.from(
    entityNodes.reduce((acc, ent) => {
      const groupTitle = resolveEntityDisplayGroup(ent);
      const list = acc.get(groupTitle) ?? [];
      list.push(ent);
      acc.set(groupTitle, list);
      return acc;
    }, new Map<string, BackendNode[]>()),
  );

  const webPageNodes = nodes.filter((n) => n.type === "webPage" && !n.data?.isLayout);
  const serviceNodes = nodes.filter((n) => n.type === "service");
  const hasStructuredCanvas =
    entityNodes.length > 0 || webPageNodes.length > 0 || serviceNodes.length > 0;

  const endpointById = new Map<string, EndpointWithNode>(
    endpoints.map((ep) => [ep.id, ep]),
  );

  const getPageHitEndpoints = (page: BackendNode): string[] => {
    const hits = new Set<string>();
    const sections = page.data?.sections || [];
    for (const sec of sections) {
      for (const act of sec.actions || []) {
        for (const step of act.actionSteps || []) {
          if (step.type === "api_call") {
            const ep = step.endpointId ? endpointById.get(step.endpointId) : undefined;
            if (ep) {
              hits.add(`${ep.type || "GET"} ${ep.name}`);
            } else if (step.name || step.description) {
              hits.add(step.name || step.description || "API Call");
            }
          }
        }
      }
    }
    for (const edge of edges) {
      if (edge.source === page.id && edge.targetHandle?.startsWith("endpoint-in-")) {
        const epId = edge.targetHandle.replace("endpoint-in-", "");
        const ep = endpointById.get(epId);
        if (ep) hits.add(`${ep.type || "GET"} ${ep.name}`);
      }
    }
    return Array.from(hits);
  };

  const formatEndpointPseudoCode = (ep: EndpointWithNode): string[] => {
    if (ep.businessLogic?.trim()) {
      return ep.businessLogic
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
    }
    if (ep.pipelineSteps && ep.pipelineSteps.length > 0) {
      return ep.pipelineSteps.map(
        (step, i) => `${i + 1}. [${step.type}] ${step.name || step.type}`,
      );
    }
    if (ep.summary?.trim()) {
      return [ep.summary.trim()];
    }
    return [];
  };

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

        {/* Live Structured Architecture Overview (DB + FKs + Indexes, WebPages + Endpoints, Services + Pseudo Code) */}
        {!isEditing && hasStructuredCanvas && (
          <div className="space-y-2.5">
            {entityNodes.length > 0 && (
              <Collapsible
                className="rounded-lg border border-sidebar-border/80 bg-sidebar-accent/30 overflow-hidden"
              >
                <CollapsibleTrigger className="w-full p-2.5 flex items-center justify-between gap-2 hover:bg-sidebar-accent/50 transition-colors group cursor-pointer">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sidebar-foreground">
                    <ChevronRight className="w-3.5 h-3.5 text-muted-foreground transition-transform group-data-[state=open]:rotate-90 shrink-0" />
                    <Database className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>DB Schema, FK Mapping &amp; Indexes</span>
                  </div>
                  <Badge variant="secondary" className="text-[10px] tabular-nums">
                    {entityNodes.length} {entityNodes.length === 1 ? "table" : "tables"}
                  </Badge>
                </CollapsibleTrigger>
                <CollapsibleContent className="px-2.5 pb-2.5 space-y-2">
                  {groupedEntityBuckets.map(([groupName, groupEntities]) => {
                    const renderEntityCard = (ent: BackendNode) => {
                      const cols = ent.data?.columns || [];
                      const idxs = ent.data?.indexes || [];
                      const fkCount = cols.filter(
                        (c) => c.isForeignKey || c.references?.table,
                      ).length;
                      return (
                        <Collapsible
                          key={ent.id}
                          className="rounded border border-sidebar-border/60 bg-sidebar/70 overflow-hidden"
                        >
                          <CollapsibleTrigger className="w-full px-2 py-1.5 flex items-center justify-between gap-2 hover:bg-sidebar-accent/40 transition-colors group cursor-pointer">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <ChevronRight className="w-3 h-3 text-muted-foreground transition-transform group-data-[state=open]:rotate-90 shrink-0" />
                              <span className="font-mono text-[11px] font-semibold text-sidebar-foreground truncate">
                                {ent.data?.tableName || ent.data?.label || ent.id}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {fkCount > 0 && (
                                <Badge
                                  variant="outline"
                                  className="h-4 px-1.5 text-[9px] font-mono bg-sky-500/10 text-sky-300 border-sky-500/25"
                                >
                                  {fkCount} FK
                                </Badge>
                              )}
                              <span className="text-[10px] text-muted-foreground tabular-nums">
                                {cols.length} cols · {idxs.length} idx
                              </span>
                            </div>
                          </CollapsibleTrigger>
                          <CollapsibleContent className="px-2 pb-2 pt-1 space-y-1.5 border-t border-sidebar-border/40">
                            {cols.length > 0 && (
                              <div className="rounded border border-sidebar-border/40 bg-sidebar-accent/35 divide-y divide-sidebar-border/30">
                                {cols.map((col, idx) => {
                                  const isPk = Boolean(col.isPrimaryKey);
                                  const isFk = Boolean(
                                    col.isForeignKey || col.references?.table,
                                  );
                                  return (
                                    <div
                                      key={`${ent.id}-col-${idx}`}
                                      className="px-2 py-1 flex items-center justify-between gap-2 text-[10px] font-mono"
                                    >
                                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                        <span className="text-sidebar-foreground truncate">
                                          {col.name}
                                        </span>
                                        {isPk && (
                                          <Badge
                                            variant="outline"
                                            className="h-4 px-1 text-[9px] bg-amber-500/15 text-amber-300 border-amber-500/30"
                                          >
                                            PK
                                          </Badge>
                                        )}
                                        {isFk && (
                                          <Badge
                                            variant="outline"
                                            className="h-4 px-1 text-[9px] bg-sky-500/15 text-sky-300 border-sky-500/30"
                                          >
                                            <KeyRound className="w-2.5 h-2.5" />
                                            FK
                                            {col.references?.table
                                              ? ` → ${col.references.table}.${col.references.column || "id"}`
                                              : ""}
                                          </Badge>
                                        )}
                                        {col.isUnique && !isPk && (
                                          <Badge
                                            variant="outline"
                                            className="h-4 px-1 text-[9px] bg-violet-500/15 text-violet-300 border-violet-500/30"
                                          >
                                            UQ
                                          </Badge>
                                        )}
                                        {col.isNotNull && !isPk && (
                                          <Badge
                                            variant="outline"
                                            className="h-4 px-1 text-[9px] text-muted-foreground border-sidebar-border/60"
                                          >
                                            NN
                                          </Badge>
                                        )}
                                      </div>
                                      <span className="text-muted-foreground shrink-0">
                                        {col.type}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                            {idxs.length > 0 && (
                              <div className="text-[10px] text-muted-foreground font-mono break-words">
                                Indexes:{" "}
                                {idxs
                                  .map(
                                    (i) =>
                                      `${i.isUnique ? "UNIQUE " : ""}${i.name}(${i.columns})`,
                                  )
                                  .join(", ")}
                              </div>
                            )}
                          </CollapsibleContent>
                        </Collapsible>
                      );
                    };

                    return (
                      <Collapsible
                        key={groupName}
                        className="rounded-md border border-sidebar-border/70 bg-sidebar/40 overflow-hidden"
                      >
                        <CollapsibleTrigger className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 hover:bg-sidebar-accent/45 transition-colors group cursor-pointer">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <ChevronRight className="w-3 h-3 text-muted-foreground transition-transform group-data-[state=open]:rotate-90 shrink-0" />
                            <span className="text-[11px] font-medium text-sidebar-foreground truncate">
                              {groupName}
                            </span>
                          </div>
                          <Badge
                            variant="outline"
                            className="h-4 px-1.5 text-[9px] tabular-nums border-sidebar-border/80 text-muted-foreground"
                          >
                            {groupEntities.length}{" "}
                            {groupEntities.length === 1 ? "table" : "tables"}
                          </Badge>
                        </CollapsibleTrigger>
                        <CollapsibleContent className="px-2 pb-2 pt-1 space-y-1.5 border-t border-sidebar-border/40">
                          {groupEntities.map(renderEntityCard)}
                        </CollapsibleContent>
                      </Collapsible>
                    );
                  })}
                </CollapsibleContent>
              </Collapsible>
            )}

            {webPageNodes.length > 0 && (
              <Collapsible
                className="rounded-lg border border-sidebar-border/80 bg-sidebar-accent/30 overflow-hidden"
              >
                <CollapsibleTrigger className="w-full p-2.5 flex items-center justify-between gap-2 hover:bg-sidebar-accent/50 transition-colors group cursor-pointer">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sidebar-foreground">
                    <ChevronRight className="w-3.5 h-3.5 text-muted-foreground transition-transform group-data-[state=open]:rotate-90 shrink-0" />
                    <Globe className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>Web Pages &amp; Endpoints Hit</span>
                  </div>
                  <Badge variant="secondary" className="text-[10px] tabular-nums">
                    {webPageNodes.length}{" "}
                    {webPageNodes.length === 1 ? "page" : "pages"}
                  </Badge>
                </CollapsibleTrigger>
                <CollapsibleContent className="px-2.5 pb-2.5 space-y-1.5">
                  {webPageNodes.map((page) => {
                    const hits = getPageHitEndpoints(page);
                    return (
                      <Collapsible
                        key={page.id}
                        className="rounded border border-sidebar-border/60 bg-sidebar/70 overflow-hidden"
                      >
                        <CollapsibleTrigger className="w-full px-2 py-1.5 flex items-center justify-between gap-2 hover:bg-sidebar-accent/40 transition-colors group cursor-pointer">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <ChevronRight className="w-3 h-3 text-muted-foreground transition-transform group-data-[state=open]:rotate-90 shrink-0" />
                            <span className="text-[11px] font-medium text-sidebar-foreground truncate">
                              {page.data?.label || page.data?.route || page.id}
                            </span>
                          </div>
                          <span className="font-mono text-[10px] text-muted-foreground shrink-0">
                            {page.data?.route || "/"}
                          </span>
                        </CollapsibleTrigger>
                        <CollapsibleContent className="px-2 pb-2 pt-1 border-t border-sidebar-border/40">
                          {hits.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {hits.map((h) => (
                                <Badge
                                  key={h}
                                  variant="outline"
                                  className="text-[10px] font-mono bg-emerald-500/10 text-emerald-300 border-emerald-500/20"
                                >
                                  → {h}
                                </Badge>
                              ))}
                            </div>
                          ) : (
                            <div className="text-[10px] text-muted-foreground">
                              No API calls wired yet
                            </div>
                          )}
                        </CollapsibleContent>
                      </Collapsible>
                    );
                  })}
                </CollapsibleContent>
              </Collapsible>
            )}

            {serviceNodes.length > 0 && (
              <Collapsible
                className="rounded-lg border border-sidebar-border/80 bg-sidebar-accent/30 overflow-hidden"
              >
                <CollapsibleTrigger className="w-full p-2.5 flex items-center justify-between gap-2 hover:bg-sidebar-accent/50 transition-colors group cursor-pointer">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sidebar-foreground">
                    <ChevronRight className="w-3.5 h-3.5 text-muted-foreground transition-transform group-data-[state=open]:rotate-90 shrink-0" />
                    <Server className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                    <span>Servers &amp; Endpoints (Pseudo Code)</span>
                  </div>
                  <Badge variant="secondary" className="text-[10px] tabular-nums">
                    {serviceNodes.length}{" "}
                    {serviceNodes.length === 1 ? "service" : "services"}
                  </Badge>
                </CollapsibleTrigger>
                <CollapsibleContent className="px-2.5 pb-2.5 space-y-1.5">
                  {serviceNodes.map((svc) => {
                    const svcEndpoints = endpoints.filter(
                      (e) => e.nodeId === svc.id,
                    );
                    return (
                      <Collapsible
                        key={svc.id}
                        className="rounded border border-sidebar-border/60 bg-sidebar/70 overflow-hidden"
                      >
                        <CollapsibleTrigger className="w-full px-2 py-1.5 flex items-center justify-between gap-2 hover:bg-sidebar-accent/40 transition-colors group cursor-pointer">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <ChevronRight className="w-3 h-3 text-muted-foreground transition-transform group-data-[state=open]:rotate-90 shrink-0" />
                            <span className="text-[11px] font-semibold text-sidebar-foreground truncate">
                              {svc.data?.label || svc.id}
                            </span>
                          </div>
                          <span className="font-mono text-[10px] text-muted-foreground shrink-0">
                            {svc.data?.techStack || "express"} · :{svc.data?.port || "8080"} ({svcEndpoints.length})
                          </span>
                        </CollapsibleTrigger>
                        <CollapsibleContent className="px-2 pb-2 pt-1 space-y-1.5 border-t border-sidebar-border/40">
                          {svcEndpoints.length > 0 ? (
                            svcEndpoints.map((ep) => {
                              const pseudoLines = formatEndpointPseudoCode(ep);
                              return (
                                <Collapsible
                                  key={ep.id}
                                  className="rounded bg-sidebar-accent/50 border border-sidebar-border/40 overflow-hidden"
                                >
                                  <CollapsibleTrigger className="w-full px-2 py-1 flex items-center gap-1.5 font-mono text-[10px] font-semibold text-sidebar-foreground hover:bg-sidebar-accent/80 transition-colors group cursor-pointer text-left">
                                    <ChevronRight className="w-3 h-3 text-muted-foreground transition-transform group-data-[state=open]:rotate-90 shrink-0" />
                                    <Badge
                                      variant="secondary"
                                      className="h-4 px-1 text-[9px] text-primary"
                                    >
                                      {ep.type || "GET"}
                                    </Badge>
                                    <span className="truncate">{ep.name}</span>
                                  </CollapsibleTrigger>
                                  {pseudoLines.length > 0 && (
                                    <CollapsibleContent className="px-2 pb-1.5 pt-1 border-t border-sidebar-border/30">
                                      <pre className="text-[10px] text-muted-foreground font-mono whitespace-pre-wrap leading-snug">
                                        {pseudoLines.join("\n")}
                                      </pre>
                                    </CollapsibleContent>
                                  )}
                                </Collapsible>
                              );
                            })
                          ) : (
                            <div className="text-[10px] text-muted-foreground">
                              No endpoints defined yet
                            </div>
                          )}
                        </CollapsibleContent>
                      </Collapsible>
                    );
                  })}
                </CollapsibleContent>
              </Collapsible>
            )}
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
          hasStructuredCanvas ? (
            <Collapsible className="rounded-lg border border-sidebar-border/80 bg-sidebar-accent/25 overflow-hidden">
              <CollapsibleTrigger className="w-full px-2.5 py-1.5 flex items-center justify-between text-[11px] font-medium text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent/40 transition-colors group cursor-pointer">
                <span>Architecture Notes (Markdown Blueprint)</span>
                <ChevronRight className="w-3.5 h-3.5 transition-transform group-data-[state=open]:rotate-90 shrink-0" />
              </CollapsibleTrigger>
              <CollapsibleContent className="border-t border-sidebar-border/60 p-3 prose prose-xs dark:prose-invert max-w-none prose-p:leading-relaxed prose-headings:text-xs prose-headings:font-semibold">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                  {draftContent}
                </ReactMarkdown>
              </CollapsibleContent>
            </Collapsible>
          ) : (
            <div className="rounded-lg border border-sidebar-border/80 bg-sidebar-accent/35 p-3 prose prose-xs dark:prose-invert max-w-none prose-p:leading-relaxed prose-headings:text-xs prose-headings:font-semibold">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {draftContent}
              </ReactMarkdown>
            </div>
          )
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
