"use client";

import React, { useState, useEffect, useMemo } from "react";
import {
  CheckCircle2,
  Plus,
  Trash2,
  Sparkles,
  ArrowRight,
  Save,
  Loader2,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  FileCode2,
  Gauge,
  Building2,
} from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import type { BackendNode } from "@/types/canvas";
import {
  ProjectPhaseSummary,
  ProjectRequirementsData,
  ProjectRequirementsStatus,
} from "./types";
import {
  ACCESS_MODEL_CHIPS,
  accessLevelNeedsTargets,
  extractPageSpecsFromCanvasNodes,
  PAGE_ACCESS_OPTIONS,
  PageAccessLevel,
  PageRequirementSpec,
  parseRequirementsModel,
  SCALE_NFR_CHIPS,
  serializeRequirementsModel,
} from "./requirementsUtils";

interface AiPanelRequirementsViewProps {
  requirements: ProjectRequirementsData;
  activePhase?: number;
  priorPhases?: ProjectPhaseSummary[];
  nodes?: readonly BackendNode[];
  isSaving: boolean;
  isLoadingChat: boolean;
  onSaveRequirements: (input: {
    functional: string[];
    nonFunctional: string[];
    assumptions: string[];
    status: ProjectRequirementsStatus;
  }) => Promise<boolean>;
  onAskAiForRequirements: (goalText: string) => void;
  onConfirmAndGenerateDesign: (confirmedSummary: string) => void;
}

function accessBadgeStyle(access: PageAccessLevel): string {
  switch (access) {
    case "private":
      return "border-amber-500/40 bg-amber-500/10 text-amber-400";
    case "role-gated":
      return "border-violet-500/40 bg-violet-500/10 text-violet-400";
    case "org-gated":
      return "border-sky-500/40 bg-sky-500/10 text-sky-400";
    case "payment-gated":
      return "border-pink-500/40 bg-pink-500/10 text-pink-400";
    default:
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-400";
  }
}

function getAccessTargetMeta(access: PageAccessLevel): {
  label: string;
  placeholder: string;
  presets: string[];
} {
  if (access === "org-gated") {
    return {
      label: "Org Roles",
      placeholder: "Org roles (e.g. owner, admin, member)",
      presets: ["owner", "admin", "member"],
    };
  }
  if (access === "payment-gated") {
    return {
      label: "Required Plans",
      placeholder: "Plans (e.g. pro, enterprise)",
      presets: ["pro", "enterprise"],
    };
  }
  return {
    label: "Allowed Roles",
    placeholder: "Roles (e.g. admin, manager, support)",
    presets: ["admin", "manager", "member"],
  };
}

function AccessTargetEditor({
  access,
  targets,
  onChange,
}: {
  access: PageAccessLevel;
  targets: string[];
  onChange: (next: string[]) => void;
}) {
  if (!accessLevelNeedsTargets(access)) return null;
  const meta = getAccessTargetMeta(access);
  const valueStr = targets.join(", ");

  const togglePreset = (preset: string) => {
    const exists = targets.some((t) => t.toLowerCase() === preset.toLowerCase());
    if (exists) {
      onChange(targets.filter((t) => t.toLowerCase() !== preset.toLowerCase()));
    } else {
      onChange([...targets, preset]);
    }
  };

  return (
    <div className="px-2.5 py-1.5 bg-sidebar/60 border-t border-sidebar-border/70 space-y-1.5">
      <div className="flex items-center gap-1.5">
        <span className="text-[10px] font-medium text-muted-foreground shrink-0">
          {meta.label}:
        </span>
        <input
          type="text"
          value={valueStr}
          onChange={(e) =>
            onChange(
              e.target.value
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
            )
          }
          placeholder={meta.placeholder}
          className="flex-1 min-w-0 text-[11px] bg-sidebar border border-sidebar-border/80 rounded px-2 py-0.5 text-sidebar-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-sidebar-ring"
        />
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {meta.presets.map((preset) => {
          const active = targets.some(
            (t) => t.toLowerCase() === preset.toLowerCase(),
          );
          return (
            <button
              key={preset}
              type="button"
              onClick={() => togglePreset(preset)}
              className={`text-[9px] px-1.5 py-0.5 rounded border transition-colors ${active
                ? "border-primary/60 bg-primary/15 text-sidebar-foreground"
                : "border-sidebar-border/70 bg-sidebar text-muted-foreground hover:text-sidebar-foreground"
                }`}
            >
              {active ? `✓ ${preset}` : `+ ${preset}`}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function getActorShouldBeAbleLabel(
  access: PageAccessLevel,
  targets: string[],
): string {
  switch (access) {
    case "private":
      return "Signed-in users should be able to:";
    case "role-gated":
      return targets.length > 0
        ? `Users with role (${targets.join(", ")}) should be able to:`
        : "Allowed roles should be able to:";
    case "org-gated":
      return targets.length > 0
        ? `Org members (${targets.join(", ")}) should be able to:`
        : "Organization members should be able to:";
    case "payment-gated":
      return targets.length > 0
        ? `Subscribers (${targets.join(", ")}) should be able to:`
        : "Paid subscribers should be able to:";
    default:
      return "Visitors should be able to:";
  }
}

function PageSpecCard({
  page,
  onUpdate,
  onRemove,
}: {
  page: PageRequirementSpec;
  onUpdate: (next: PageRequirementSpec) => void;
  onRemove: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const [featureDraft, setFeatureDraft] = useState("");

  const handleAddFeature = () => {
    const trimmed = featureDraft.trim();
    if (!trimmed) return;
    onUpdate({
      ...page,
      features: [...page.features, trimmed],
    });
    setFeatureDraft("");
  };

  const handleAccessChange = (nextAccess: PageAccessLevel) => {
    onUpdate({
      ...page,
      access: nextAccess,
      accessTargets: accessLevelNeedsTargets(nextAccess) ? page.accessTargets : [],
    });
  };

  return (
    <div className="rounded-lg border border-sidebar-border bg-sidebar-accent/35 overflow-hidden">
      {/* Page Header */}
      <div className="px-2.5 py-2 flex items-center justify-between gap-1.5 bg-sidebar-accent/55">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="text-muted-foreground hover:text-sidebar-foreground shrink-0"
          title={expanded ? "Collapse page" : "Expand page"}
        >
          {expanded ? (
            <ChevronDown className="w-3.5 h-3.5" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5" />
          )}
        </button>

        <code className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-sidebar border border-sidebar-border text-primary shrink-0">
          {page.route}
        </code>

        <input
          type="text"
          value={page.name}
          onChange={(e) => onUpdate({ ...page, name: e.target.value })}
          className="flex-1 min-w-0 bg-transparent text-[11px] font-medium text-sidebar-foreground focus:outline-none truncate"
          placeholder="Page title"
        />

        <select
          value={page.access}
          onChange={(e) => {
            const val = e.target.value;
            if (
              val === "public" ||
              val === "private" ||
              val === "role-gated" ||
              val === "org-gated" ||
              val === "payment-gated"
            ) {
              handleAccessChange(val);
            }
          }}
          className={`text-[10px] px-1.5 py-0.5 rounded border shrink-0 bg-sidebar focus:outline-none cursor-pointer ${accessBadgeStyle(
            page.access,
          )}`}
          title="Page access policy"
        >
          {PAGE_ACCESS_OPTIONS.map((opt) => (
            <option
              key={opt.value}
              value={opt.value}
              className="bg-sidebar text-sidebar-foreground"
            >
              {opt.value}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={onRemove}
          className="text-muted-foreground hover:text-destructive p-0.5 shrink-0"
          title="Remove page"
        >
          <Trash2 className="w-3 h-3" />
        </button>
      </div>

      {/* Role / Org / Plan Target Specifier when gated */}
      {expanded && (
        <AccessTargetEditor
          access={page.access}
          targets={page.accessTargets}
          onChange={(nextTargets) =>
            onUpdate({ ...page, accessTargets: nextTargets })
          }
        />
      )}

      {/* Page Functionalities */}
      {expanded && (
        <div className="p-2 space-y-1.5 border-t border-sidebar-border/70">
          <div className="text-[10px] font-medium text-muted-foreground px-0.5">
            {getActorShouldBeAbleLabel(page.access, page.accessTargets)}
          </div>
          {page.features.map((feat, idx) => (
            <div
              key={`${page.id}-f-${idx}`}
              className="group flex items-center gap-1.5 rounded bg-sidebar/70 border border-sidebar-border/60 px-2 py-1 text-[11px]"
            >
              <span className="text-muted-foreground shrink-0">•</span>
              <input
                type="text"
                value={feat}
                onChange={(e) => {
                  const nextFeatures = [...page.features];
                  nextFeatures[idx] = e.target.value;
                  onUpdate({ ...page, features: nextFeatures });
                }}
                className="flex-1 min-w-0 bg-transparent text-[11px] text-sidebar-foreground focus:outline-none"
              />
              <button
                type="button"
                onClick={() =>
                  onUpdate({
                    ...page,
                    features: page.features.filter((_, i) => i !== idx),
                  })
                }
                className="opacity-40 group-hover:opacity-100 text-muted-foreground hover:text-destructive p-0.5 shrink-0"
                title="Remove capability"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}

          <div className="flex items-center gap-1.5 pt-0.5">
            <input
              type="text"
              value={featureDraft}
              onChange={(e) => setFeatureDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddFeature();
                }
              }}
              placeholder="Should be able to... (e.g. view orders, filter by status, export CSV)"
              className="flex-1 min-w-0 text-[11px] bg-sidebar border border-sidebar-border/80 rounded px-2 py-1 text-sidebar-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-sidebar-ring"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!featureDraft.trim()}
              onClick={handleAddFeature}
              className="h-6 px-2 border-sidebar-border bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground shrink-0"
              title="Add user capability to page"
            >
              <Plus className="w-3 h-3" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function ScaleListEditor({
  placeholder,
  items,
  onChange,
}: {
  placeholder: string;
  items: string[];
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  const handleAdd = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    onChange([...items, trimmed]);
    setDraft("");
  };

  return (
    <div className="space-y-1.5">
      {items.map((item, idx) => (
        <div
          key={`nfr-${idx}`}
          className="group flex items-center gap-1.5 rounded-md border border-sidebar-border/80 bg-sidebar-accent/40 px-2 py-1 text-[11px]"
        >
          <span className="text-muted-foreground shrink-0">•</span>
          <input
            type="text"
            value={item}
            onChange={(e) => {
              const next = [...items];
              next[idx] = e.target.value;
              onChange(next);
            }}
            className="flex-1 min-w-0 bg-transparent text-[11px] text-sidebar-foreground focus:outline-none"
          />
          <button
            type="button"
            onClick={() => onChange(items.filter((_, i) => i !== idx))}
            className="opacity-40 group-hover:opacity-100 text-muted-foreground hover:text-destructive shrink-0 p-0.5"
            title="Remove item"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      ))}

      <div className="flex items-center gap-1.5">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleAdd();
            }
          }}
          placeholder={placeholder}
          className="flex-1 min-w-0 text-[11px] bg-sidebar-accent/60 border border-sidebar-border rounded-md px-2.5 py-1.5 text-sidebar-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-sidebar-ring"
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!draft.trim()}
          onClick={handleAdd}
          className="h-7 px-2 border-sidebar-border bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
        </Button>
      </div>
    </div>
  );
}

export function AiPanelRequirementsView({
  requirements,
  activePhase = 1,
  priorPhases = [],
  nodes = [],
  isSaving,
  isLoadingChat,
  onSaveRequirements,
  onAskAiForRequirements,
  onConfirmAndGenerateDesign,
}: AiPanelRequirementsViewProps) {
  const initialModel = useMemo(
    () => parseRequirementsModel(requirements),
    [requirements],
  );

  const [pages, setPages] = useState<PageRequirementSpec[]>(initialModel.pages);
  const [nonFunctional, setNonFunctional] = useState<string[]>(
    initialModel.nonFunctional,
  );
  const [showPriorPhases, setShowPriorPhases] = useState(false);

  const [goalBrief, setGoalBrief] = useState("");
  const [newRoute, setNewRoute] = useState("");
  const [newPageName, setNewPageName] = useState("");
  const [newPageAccess, setNewPageAccess] = useState<PageAccessLevel>("public");
  const [newPageTargets, setNewPageTargets] = useState<string[]>([]);

  useEffect(() => {
    const parsed = parseRequirementsModel(requirements);
    setPages(parsed.pages);
    setNonFunctional(parsed.nonFunctional);
  }, [requirements]);

  useEffect(() => {
    setGoalBrief("");
    setNewRoute("");
    setNewPageName("");
    setNewPageAccess("public");
    setNewPageTargets([]);
    setShowPriorPhases(false);
  }, [activePhase]);

  const canvasPages = useMemo(() => extractPageSpecsFromCanvasNodes(nodes), [nodes]);

  const serializedDraft = useMemo(
    () =>
      serializeRequirementsModel(
        { pages, nonFunctional },
        requirements.assumptions,
      ),
    [pages, nonFunctional, requirements.assumptions],
  );

  const hasChanges =
    JSON.stringify(serializedDraft.functional) !==
    JSON.stringify(requirements.functional) ||
    JSON.stringify(serializedDraft.nonFunctional) !==
    JSON.stringify(requirements.nonFunctional);

  const hasAnySpec =
    serializedDraft.functional.length > 0 ||
    serializedDraft.nonFunctional.length > 0;

  const handleAddPage = () => {
    const trimmedRoute = newRoute.trim();
    if (!trimmedRoute) return;
    const normalizedRoute =
      trimmedRoute === "/"
        ? "/"
        : trimmedRoute.startsWith("/")
          ? trimmedRoute
          : `/${trimmedRoute}`;
    if (pages.some((p) => p.route === normalizedRoute)) return;

    const derivedName =
      newPageName.trim() ||
      (normalizedRoute === "/"
        ? "Landing"
        : normalizedRoute
          .split("/")
          .filter(Boolean)
          .pop()
          ?.replace(/^\[(.+)\]$/, "$1")
          .replace(/[-_]/g, " ") || "Page");

    const nextPage: PageRequirementSpec = {
      id: `req-page-${Date.now()}`,
      route: normalizedRoute,
      name: derivedName.charAt(0).toUpperCase() + derivedName.slice(1),
      access: newPageAccess,
      accessTargets: accessLevelNeedsTargets(newPageAccess)
        ? [...newPageTargets]
        : [],
      features: [],
    };

    // Prepend newest page right below the Add Page input
    setPages((prev) => [nextPage, ...prev]);

    // Auto-enable matching App Access chip cleanly if user creates an org/role/paid page
    if (newPageAccess === "org-gated") {
      ensureChipEnabled("Organizations / Multi-Tenant");
    } else if (newPageAccess === "role-gated") {
      ensureChipEnabled("Role-Based Access (RBAC)");
    } else if (newPageAccess === "payment-gated") {
      ensureChipEnabled("Paid Subscriptions");
    }

    setNewRoute("");
    setNewPageName("");
    setNewPageTargets([]);
  };

  const ensureChipEnabled = (chip: string) => {
    setNonFunctional((prev) =>
      prev.some((item) => item.toLowerCase() === chip.toLowerCase())
        ? prev
        : [...prev, chip],
    );
  };

  const handleSyncFromCanvas = () => {
    if (canvasPages.length === 0) return;
    setPages((prev) => {
      const existingByRoute = new Map(prev.map((p) => [p.route, p]));
      for (const cp of canvasPages) {
        if (!existingByRoute.has(cp.route)) {
          existingByRoute.set(cp.route, cp);
        }
      }
      return Array.from(existingByRoute.values());
    });
  };

  const accessChipKeys = useMemo(
    () => new Set(ACCESS_MODEL_CHIPS.map((chip) => chip.toLowerCase())),
    [],
  );

  const accessScopeItems = useMemo(
    () =>
      nonFunctional.filter((item) => accessChipKeys.has(item.toLowerCase())),
    [nonFunctional, accessChipKeys],
  );

  const scaleNfrItems = useMemo(
    () =>
      nonFunctional.filter((item) => !accessChipKeys.has(item.toLowerCase())),
    [nonFunctional, accessChipKeys],
  );

  const handleScaleItemsChange = (nextScaleItems: string[]) => {
    const activeAccessKeys = new Set(
      accessScopeItems.map((item) => item.toLowerCase()),
    );
    const filteredScale = nextScaleItems.filter((item) => {
      const key = item.trim().toLowerCase();
      return !key || !activeAccessKeys.has(key);
    });
    setNonFunctional([...accessScopeItems, ...filteredScale]);
  };

  const toggleNfrChip = (chip: string) => {
    const exists = nonFunctional.some(
      (item) => item.toLowerCase() === chip.toLowerCase(),
    );
    if (exists) {
      setNonFunctional((prev) =>
        prev.filter((item) => item.toLowerCase() !== chip.toLowerCase()),
      );
    } else {
      setNonFunctional((prev) => [...prev, chip]);
    }
  };

  const handleConfirm = async () => {
    if (!hasAnySpec) return;
    const ok = await onSaveRequirements({
      ...serializedDraft,
      status: "confirmed",
    });
    if (ok) {
      const priorSummaryLines =
        activePhase > 1 && priorPhases.length > 0
          ? priorPhases
              .map(
                (p) =>
                  `Phase ${p.phase}${p.phaseLabel ? ` (${p.phaseLabel})` : ""}: ${
                    [...p.functional, ...p.nonFunctional].join("; ") || "baseline built"
                  }`,
              )
              .join("\n- ")
          : "";
      const promptLines = [
        activePhase > 1
          ? `Phase ${activePhase} requirements are confirmed. Propose the incremental system architecture design updates in 2. Design on top of the existing canvas & prior phases (add/update Databases & Schemas, Auth/Organizations & Billing, WebPages/Sections, Services, Caching, Storage, Brokers, AI Agents).`
          : "Requirements are confirmed. Propose the complete system architecture design in 2. Design (Databases & Schemas, Auth/Organizations & Billing, WebApp & WebPages, Backend Services, Caching, Storage, Brokers, AI Agents) scaled to the Non-Functional scale targets.",
        priorSummaryLines ? `Earlier Phases Baseline:\n- ${priorSummaryLines}` : "",
        serializedDraft.functional.length > 0
          ? `Phase ${activePhase} Page Functionalities:\n- ${serializedDraft.functional.join("\n- ")}`
          : "",
        serializedDraft.nonFunctional.length > 0
          ? `Phase ${activePhase} Scale & Access Model Requirements:\n- ${serializedDraft.nonFunctional.join("\n- ")}`
          : "",
      ].filter(Boolean);
      onConfirmAndGenerateDesign(promptLines.join("\n\n"));
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-sidebar">
      <div className="flex-1 overflow-y-auto p-3 space-y-4 text-xs select-text">
        {/* Compact Status Strip */}
        <div className="space-y-0.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              {requirements.status === "confirmed" && (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              )}
              <span className="text-xs font-semibold text-sidebar-foreground truncate">
                {activePhase > 1
                  ? `Step 1 · Phase ${activePhase}${requirements.phaseLabel ? ` · ${requirements.phaseLabel}` : " Specs"}`
                  : requirements.phaseLabel
                    ? `Step 1 · ${requirements.phaseLabel} Specs`
                    : "Step 1 · App Specifications"}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {canvasPages.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleSyncFromCanvas}
                  className="h-6 px-2 text-[10px] border-sidebar-border bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground gap-1"
                  title="Import routes & UI capabilities from existing WebPage nodes"
                >
                  <RefreshCw className="w-2.5 h-2.5" />
                  Sync Canvas ({canvasPages.length})
                </Button>
              )}
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded border ${requirements.status === "confirmed"
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                  : "border-sidebar-border bg-sidebar-accent/60 text-muted-foreground"
                  }`}
              >
                {requirements.status === "confirmed" ? "Confirmed" : "Draft"}
              </span>
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {activePhase > 1
              ? `Add new or updated capabilities & scale for Phase ${activePhase} (builds on earlier phases).`
              : "Define what your app should do, who can access it, and target scale."}
          </p>
        </div>

        {/* Collapsible Inherited Baseline for Phase 2+ */}
        {activePhase > 1 && priorPhases.length > 0 && (
          <div className="rounded-lg border border-sidebar-border/80 bg-sidebar-accent/25 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowPriorPhases((prev) => !prev)}
              className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground hover:text-sidebar-foreground transition-colors"
            >
              <span className="flex items-center gap-1.5 truncate">
                {showPriorPhases ? (
                  <ChevronDown className="w-3 h-3 shrink-0" />
                ) : (
                  <ChevronRight className="w-3 h-3 shrink-0" />
                )}
                <span>
                  Inherited from Phase 1
                  {priorPhases.length > 1 ? `–${priorPhases[priorPhases.length - 1]!.phase}` : ""}
                </span>
              </span>
              <span className="text-[10px] shrink-0">
                {priorPhases.reduce((acc, p) => acc + p.functional.length, 0)} specs
              </span>
            </button>
            {showPriorPhases && (
              <div className="px-2.5 pb-2 pt-1 border-t border-sidebar-border/60 space-y-1.5 text-[10px] text-muted-foreground">
                {priorPhases.map((p) => (
                  <div key={p.phase} className="space-y-0.5">
                    <div className="font-semibold text-sidebar-foreground/85">
                      Phase {p.phase}
                      {p.phase === 1 && !p.phaseLabel ? " · MVP" : ""}
                      {p.phaseLabel ? ` · ${p.phaseLabel}` : ""}
                    </div>
                    {p.functional.map((item, i) => (
                      <div key={i} className="pl-2 truncate">
                        • {item}
                      </div>
                    ))}
                    {p.nonFunctional.length > 0 && (
                      <div className="pl-2 text-muted-foreground/80">
                        Access/Scale: {p.nonFunctional.join(", ")}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Section 1: Accounts, Orgs & Access (pinned at TOP before Pages) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sidebar-foreground">
              <Building2 className="w-3.5 h-3.5 text-violet-400 shrink-0" />
              <span>Accounts, Orgs &amp; Access</span>
            </div>
            <span className="text-[10px] text-muted-foreground tabular-nums">
              {accessScopeItems.length}
            </span>
          </div>

          <div className="flex flex-wrap gap-1">
            {ACCESS_MODEL_CHIPS.map((chip) => {
              const active = nonFunctional.some(
                (item) => item.toLowerCase() === chip.toLowerCase(),
              );
              return (
                <button
                  key={chip}
                  type="button"
                  onClick={() => toggleNfrChip(chip)}
                  className={`text-[10px] px-2 py-0.5 rounded-full border transition-colors ${active
                    ? "border-primary/60 bg-primary/15 text-sidebar-foreground"
                    : "border-sidebar-border/80 bg-sidebar-accent/35 text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent"
                    }`}
                >
                  {active ? `✓ ${chip}` : `+ ${chip}`}
                </button>
              );
            })}
          </div>
        </div>

        {/* Section 2: Pages & Screen Functionality (Add input on TOP, new pages BELOW) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sidebar-foreground">
              <FileCode2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span>Pages &amp; Functionality</span>
            </div>
            <span className="text-[10px] text-muted-foreground tabular-nums">
              {pages.length} {pages.length === 1 ? "page" : "pages"}
            </span>
          </div>

          {/* Add Page Bar (pinned at TOP) */}
          <div className="rounded-lg border border-sidebar-border bg-sidebar-accent/35 overflow-hidden">
            <div className="p-2 flex items-center gap-1.5">
              <input
                type="text"
                value={newRoute}
                onChange={(e) => setNewRoute(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddPage();
                  }
                }}
                placeholder="/route (e.g. /admin)"
                className="w-[34%] min-w-0 font-mono text-[11px] bg-sidebar border border-sidebar-border rounded px-2 py-1 text-sidebar-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-sidebar-ring"
              />
              <input
                type="text"
                value={newPageName}
                onChange={(e) => setNewPageName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddPage();
                  }
                }}
                placeholder="Page name"
                className="flex-1 min-w-0 text-[11px] bg-sidebar border border-sidebar-border rounded px-2 py-1 text-sidebar-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-sidebar-ring"
              />
              <select
                value={newPageAccess}
                onChange={(e) => {
                  const val = e.target.value;
                  if (
                    val === "public" ||
                    val === "private" ||
                    val === "role-gated" ||
                    val === "org-gated" ||
                    val === "payment-gated"
                  ) {
                    setNewPageAccess(val);
                    if (!accessLevelNeedsTargets(val)) {
                      setNewPageTargets([]);
                    }
                  }
                }}
                className={`text-[10px] px-1.5 py-1 rounded border shrink-0 bg-sidebar focus:outline-none cursor-pointer ${accessBadgeStyle(
                  newPageAccess,
                )}`}
                title="Select page access policy"
              >
                {PAGE_ACCESS_OPTIONS.map((opt) => (
                  <option
                    key={opt.value}
                    value={opt.value}
                    className="bg-sidebar text-sidebar-foreground"
                  >
                    {opt.label}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!newRoute.trim()}
                onClick={handleAddPage}
                className="h-6 px-2 text-[10px] border-sidebar-border bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground shrink-0 gap-1"
              >
                <Plus className="w-3 h-3" /> Page
              </Button>
            </div>

            <AccessTargetEditor
              access={newPageAccess}
              targets={newPageTargets}
              onChange={setNewPageTargets}
            />
          </div>

          {/* Newly Added & Existing Pages Listed BELOW */}
          {pages.length > 0 && (
            <div className="space-y-2">
              {pages.map((page, idx) => (
                <PageSpecCard
                  key={page.id}
                  page={page}
                  onUpdate={(nextPage) =>
                    setPages((prev) =>
                      prev.map((p, i) => (i === idx ? nextPage : p)),
                    )
                  }
                  onRemove={() =>
                    setPages((prev) => prev.filter((_, i) => i !== idx))
                  }
                />
              ))}
            </div>
          )}
        </div>

        {/* Section 3: Non-Functional & Scale Requirements */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sidebar-foreground">
              <Gauge className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Non-Functional &amp; Scale</span>
            </div>
            <span className="text-[10px] text-muted-foreground tabular-nums">
              {scaleNfrItems.length}
            </span>
          </div>

          <div className="flex flex-wrap gap-1">
            {SCALE_NFR_CHIPS.map((chip) => {
              const active = nonFunctional.some(
                (item) => item.toLowerCase() === chip.toLowerCase(),
              );
              return (
                <button
                  key={chip}
                  type="button"
                  onClick={() => toggleNfrChip(chip)}
                  className={`text-[10px] px-2 py-0.5 rounded-full border transition-colors ${active
                    ? "border-primary/60 bg-primary/15 text-sidebar-foreground"
                    : "border-sidebar-border/80 bg-sidebar-accent/35 text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent"
                    }`}
                >
                  {active ? `✓ ${chip}` : `+ ${chip}`}
                </button>
              );
            })}
          </div>

          <ScaleListEditor
            placeholder="e.g. Peak 500 concurrent users, org team invitations, GDPR..."
            items={scaleNfrItems}
            onChange={handleScaleItemsChange}
          />
        </div>
      </div>

      {/* Footer Actions (AI Draft Bar + Generate Design) */}
      <div className="p-2.5 border-t border-sidebar-border bg-sidebar shrink-0 space-y-2">
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={goalBrief}
            onChange={(e) => setGoalBrief(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && goalBrief.trim() && !isLoadingChat) {
                e.preventDefault();
                onAskAiForRequirements(goalBrief.trim());
                setGoalBrief("");
              }
            }}
            placeholder="Describe your app idea to auto-draft with AI..."
            disabled={isLoadingChat}
            className="flex-1 min-w-0 text-[11px] bg-sidebar-accent/60 border border-sidebar-border rounded-md px-2.5 py-1.5 text-sidebar-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-sidebar-ring"
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!goalBrief.trim() || isLoadingChat}
            onClick={() => {
              onAskAiForRequirements(goalBrief.trim());
              setGoalBrief("");
            }}
            className="h-7 px-2.5 text-[11px] border-sidebar-border bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground gap-1 shrink-0"
            title="Start AI Requirements Q&A"
          >
            <Sparkles className="w-3 h-3 text-primary" />
            Draft
          </Button>
        </div>

        <div className="flex items-center gap-2">
          {hasChanges && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isSaving}
              onClick={() =>
                onSaveRequirements({
                  ...serializedDraft,
                  status: requirements.status,
                })
              }
              className="h-7 px-2.5 text-[11px] border-sidebar-border bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground gap-1"
            >
              {isSaving ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Save className="w-3 h-3" />
              )}
              Save
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            disabled={!hasAnySpec || isSaving || isLoadingChat}
            onClick={handleConfirm}
            className="flex-1 h-7 text-[11px] bg-primary hover:bg-primary/90 text-primary-foreground gap-1.5"
          >
            {isSaving ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <ArrowRight className="w-3 h-3" />
            )}
            Confirm &amp; Generate Design
          </Button>
        </div>
      </div>
    </div>
  );
}
