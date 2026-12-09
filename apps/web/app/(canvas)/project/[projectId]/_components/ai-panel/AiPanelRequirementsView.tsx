"use client";

import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import {
  CheckCircle2,
  Plus,
  Trash2,
  Sparkles,
  Loader2,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  FileCode2,
  Gauge,
  Building2,
  Cable,
  Webhook,
} from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { Checkbox } from "@workspace/ui/components/checkbox";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover";
import { toast } from "sonner";
import type { BackendEdge, BackendNode } from "@/types/canvas";
import { authClient } from "@/lib/auth-client";
import { draftRequirementsWithRouting } from "@/lib/ai/engineRouting";
import { useAiModelStore } from "@/lib/stores/aiModelStore";
import { AiModelSelector, AiThinkingToggle } from "./AiModelSelector";
import { serializeBackendCanvasForAI } from "./serializeCanvasForAI";
import {
  ProjectPhaseSummary,
  ProjectRequirementsData,
  ProjectRequirementsStatus,
  SerializedNodeData,
} from "./types";
import {
  ACCESS_MODEL_CHIPS,
  BETTER_AUTH_PROVIDER_CHIPS,
  defaultPageNameFromRoute,
  extractPageSpecsFromCanvasNodes,
  isStructuredSecurityNfrItem,
  normalizeAccessLevels,
  normalizeRouteInput,
  PAGE_ACCESS_OPTIONS,
  PageAccessLevel,
  PageRequirementSpec,
  parseRequirementsModel,
  parseSecuritySpecState,
  SCALE_TIER_CHIPS,
  SCALE_WORKLOAD_CHIPS,
  serializeRequirementsModel,
  setSecurityPostureInNfr,
  setZoneGuardInNfr,
  toggleBetterAuthProviderInNfr,
  togglePageAccessLevel,
  toggleScaleTierInNfr,
  ExternalClientSpec,
  WebhookConsumerSpec,
} from "./requirementsUtils";

interface AiPanelRequirementsViewProps {
  projectId?: string;
  requirements: ProjectRequirementsData;
  activePhase?: number;
  priorPhases?: ProjectPhaseSummary[];
  nodes?: readonly BackendNode[];
  edges?: readonly BackendEdge[];
  isSaving: boolean;
  isLoadingChat: boolean;
  onSaveRequirements: (input: {
    functional: string[];
    nonFunctional: string[];
    assumptions: string[];
    status: ProjectRequirementsStatus;
  }) => Promise<boolean>;
  onAskAiForRequirements?: (goalText: string) => void;
  onConfirmAndGenerateDesign?: (confirmedSummary: string) => void;
}

function getPrimaryAccessStyle(levels: readonly PageAccessLevel[]): string {
  const normalized = normalizeAccessLevels(levels);
  if (normalized.includes("payment-gated")) return accessBadgeStyle("payment-gated");
  if (normalized.includes("org-gated")) return accessBadgeStyle("org-gated");
  if (normalized.includes("role-gated")) return accessBadgeStyle("role-gated");
  if (normalized.includes("private")) return accessBadgeStyle("private");
  return accessBadgeStyle("public");
}

function formatAccessTriggerSummary(
  levels: readonly PageAccessLevel[],
  compactLabels: boolean,
): string {
  const normalized = normalizeAccessLevels(levels);
  if (normalized.length === 1) {
    const only = normalized[0]!;
    if (compactLabels) return only;
    return PAGE_ACCESS_OPTIONS.find((o) => o.value === only)?.label ?? only;
  }
  const primary = normalized[0]!;
  return `${primary} +${normalized.length - 1}`;
}

function PageAccessMultiSelect({
  value,
  onChange,
  compactLabels = false,
  className = "",
}: {
  value: PageAccessLevel[];
  onChange: (next: PageAccessLevel[]) => void;
  compactLabels?: boolean;
  className?: string;
}) {
  const normalized = normalizeAccessLevels(value);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`h-6 px-1.5 text-[10px] rounded border shrink-0 bg-sidebar hover:bg-sidebar-accent/70 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sidebar-ring cursor-pointer inline-flex items-center gap-1 font-medium ${getPrimaryAccessStyle(
            normalized,
          )} ${className}`}
          title={`Gates: ${normalized.join(" + ")}`}
        >
          <span className="truncate max-w-[104px]">
            {formatAccessTriggerSummary(normalized, compactLabels)}
          </span>
          <ChevronDown className="w-2.5 h-2.5 opacity-75 shrink-0" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-52 p-1.5 bg-sidebar border-sidebar-border text-sidebar-foreground gap-0.5"
      >
        <div className="px-1.5 py-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
          Page Access Gates
        </div>
        {PAGE_ACCESS_OPTIONS.map((opt) => {
          const checked = normalized.includes(opt.value);
          return (
            <React.Fragment key={opt.value}>
              <label
                className="w-full flex items-center gap-2 rounded px-1.5 py-1.5 text-left text-[11px] hover:bg-sidebar-accent transition-colors cursor-pointer"
              >
                <Checkbox
                  checked={checked}
                  onCheckedChange={() =>
                    onChange(togglePageAccessLevel(normalized, opt.value))
                  }
                  className="size-3.5 after:inset-0"
                />
                <span
                  className={`flex-1 truncate select-none ${checked ? "font-medium text-sidebar-foreground" : "text-muted-foreground"
                    }`}
                >
                  {opt.label}
                </span>
              </label>
              {opt.value === "public" && (
                <div className="my-1 border-t border-sidebar-border/70" />
              )}
            </React.Fragment>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}

function PageTargetsGroup({
  access,
  roleTargets,
  orgRoleTargets,
  planTargets,
  onChangeRoleTargets,
  onChangeOrgRoleTargets,
  onChangePlanTargets,
}: {
  access: readonly PageAccessLevel[];
  roleTargets: string[];
  orgRoleTargets: string[];
  planTargets: string[];
  onChangeRoleTargets: (next: string[], immediate?: boolean) => void;
  onChangeOrgRoleTargets: (next: string[], immediate?: boolean) => void;
  onChangePlanTargets: (next: string[], immediate?: boolean) => void;
}) {
  return (
    <>
      {access.includes("role-gated") && (
        <AccessTargetEditor
          access="role-gated"
          targets={roleTargets}
          onChange={onChangeRoleTargets}
        />
      )}
      {access.includes("org-gated") && (
        <AccessTargetEditor
          access="org-gated"
          targets={orgRoleTargets}
          onChange={onChangeOrgRoleTargets}
        />
      )}
      {access.includes("payment-gated") && (
        <AccessTargetEditor
          access="payment-gated"
          targets={planTargets}
          onChange={onChangePlanTargets}
        />
      )}
    </>
  );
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
  access: "role-gated" | "org-gated" | "payment-gated";
  targets: string[];
  onChange: (next: string[], immediate?: boolean) => void;
}) {
  const meta = getAccessTargetMeta(access);
  const valueStr = targets.join(", ");

  const togglePreset = (preset: string) => {
    const exists = targets.some((t) => t.toLowerCase() === preset.toLowerCase());
    if (exists) {
      onChange(
        targets.filter((t) => t.toLowerCase() !== preset.toLowerCase()),
        true,
      );
    } else {
      onChange([...targets, preset], true);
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
              false,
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
  page: Pick<
    PageRequirementSpec,
    "access" | "roleTargets" | "orgRoleTargets" | "planTargets"
  >,
): string {
  const levels = normalizeAccessLevels(page.access);
  if (levels.length === 1 && levels[0] === "public") {
    return "Visitors should be able to:";
  }

  const qualifiers: string[] = [];
  if (levels.includes("private")) qualifiers.push("signed-in");
  if (levels.includes("role-gated")) {
    qualifiers.push(
      page.roleTargets.length > 0
        ? `role (${page.roleTargets.join(", ")})`
        : "allowed roles",
    );
  }
  if (levels.includes("org-gated")) {
    qualifiers.push(
      page.orgRoleTargets.length > 0
        ? `org (${page.orgRoleTargets.join(", ")})`
        : "org members",
    );
  }
  if (levels.includes("payment-gated")) {
    qualifiers.push(
      page.planTargets.length > 0
        ? `plan (${page.planTargets.join(", ")})`
        : "paid plan",
    );
  }

  return qualifiers.length === 1 && qualifiers[0] === "signed-in"
    ? "Signed-in users should be able to:"
    : `Users (${qualifiers.join(" + ")}) should be able to:`;
}

function PageSpecCard({
  page,
  onUpdate,
  onRemove,
}: {
  page: PageRequirementSpec;
  onUpdate: (next: PageRequirementSpec, immediate?: boolean) => void;
  onRemove: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const [featureDraft, setFeatureDraft] = useState("");

  const handleAddFeature = () => {
    const trimmed = featureDraft.trim();
    if (!trimmed) return;
    onUpdate(
      {
        ...page,
        features: [...page.features, trimmed],
      },
      true,
    );
    setFeatureDraft("");
  };

  const handleAccessChange = (nextAccess: PageAccessLevel[]) => {
    onUpdate(
      {
        ...page,
        access: nextAccess,
        roleTargets: nextAccess.includes("role-gated") ? page.roleTargets : [],
        orgRoleTargets: nextAccess.includes("org-gated") ? page.orgRoleTargets : [],
        planTargets: nextAccess.includes("payment-gated") ? page.planTargets : [],
      },
      true,
    );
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
          onChange={(e) => onUpdate({ ...page, name: e.target.value }, false)}
          className="flex-1 min-w-0 bg-transparent text-[11px] font-medium text-sidebar-foreground focus:outline-none truncate"
          placeholder="Page title"
        />

        <PageAccessMultiSelect
          value={page.access}
          onChange={handleAccessChange}
          compactLabels
        />

        <button
          type="button"
          onClick={onRemove}
          className="text-muted-foreground hover:text-destructive p-0.5 shrink-0"
          title="Remove page"
        >
          <Trash2 className="w-3 h-3" />
        </button>
      </div>

      {/* Role / Org / Plan Target Specifiers for active gates */}
      {expanded && (
        <PageTargetsGroup
          access={page.access}
          roleTargets={page.roleTargets}
          orgRoleTargets={page.orgRoleTargets}
          planTargets={page.planTargets}
          onChangeRoleTargets={(next, immediate) =>
            onUpdate({ ...page, roleTargets: next }, immediate)
          }
          onChangeOrgRoleTargets={(next, immediate) =>
            onUpdate({ ...page, orgRoleTargets: next }, immediate)
          }
          onChangePlanTargets={(next, immediate) =>
            onUpdate({ ...page, planTargets: next }, immediate)
          }
        />
      )}

      {/* Page Functionalities */}
      {expanded && (
        <div className="p-2 space-y-1.5 border-t border-sidebar-border/70">
          <div className="text-[10px] font-medium text-muted-foreground px-0.5">
            {getActorShouldBeAbleLabel(page)}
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
                  onUpdate({ ...page, features: nextFeatures }, false);
                }}
                className="flex-1 min-w-0 bg-transparent text-[11px] text-sidebar-foreground focus:outline-none"
              />
              <button
                type="button"
                onClick={() =>
                  onUpdate(
                    {
                      ...page,
                      features: page.features.filter((_, i) => i !== idx),
                    },
                    true,
                  )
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

// ─── External Client Card ────────────────────────────────────────────────────

function ExternalClientCard({
  client,
  onUpdate,
  onRemove,
}: {
  client: ExternalClientSpec;
  onUpdate: (next: ExternalClientSpec, immediate?: boolean) => void;
  onRemove: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const [capDraft, setCapDraft] = useState("");

  const handleAddCapability = () => {
    const trimmed = capDraft.trim();
    if (!trimmed) return;
    onUpdate({ ...client, capabilities: [...client.capabilities, trimmed] }, true);
    setCapDraft("");
  };

  return (
    <div className="rounded-lg border border-sidebar-border bg-sidebar-accent/35 overflow-hidden">
      <div className="px-2.5 py-2 flex items-center justify-between gap-1.5 bg-sidebar-accent/55">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="text-muted-foreground hover:text-sidebar-foreground shrink-0"
        >
          {expanded ? (
            <ChevronDown className="w-3.5 h-3.5" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5" />
          )}
        </button>

        <input
          type="text"
          value={client.name}
          onChange={(e) => onUpdate({ ...client, name: e.target.value }, false)}
          className="flex-1 min-w-0 bg-transparent text-[11px] font-medium text-sidebar-foreground focus:outline-none truncate"
          placeholder="Client name"
        />

        <button
          type="button"
          onClick={onRemove}
          className="text-muted-foreground hover:text-destructive p-0.5 shrink-0"
          title="Remove client"
        >
          <Trash2 className="w-3 h-3" />
        </button>
      </div>

      {expanded && (
        <div className="p-2 space-y-1.5 border-t border-sidebar-border/70">
          <div className="text-[10px] font-medium text-muted-foreground px-0.5">
            Capabilities
          </div>
          {client.capabilities.map((cap, idx) => (
            <div
              key={`${client.id}-c-${idx}`}
              className="group flex items-center gap-1.5 rounded bg-sidebar/70 border border-sidebar-border/60 px-2 py-1 text-[11px]"
            >
              <span className="text-muted-foreground shrink-0">•</span>
              <input
                type="text"
                value={cap}
                onChange={(e) => {
                  const next = [...client.capabilities];
                  next[idx] = e.target.value;
                  onUpdate({ ...client, capabilities: next }, false);
                }}
                className="flex-1 min-w-0 bg-transparent text-[11px] text-sidebar-foreground focus:outline-none"
              />
              <button
                type="button"
                onClick={() =>
                  onUpdate(
                    { ...client, capabilities: client.capabilities.filter((_, i) => i !== idx) },
                    true,
                  )
                }
                className="opacity-40 group-hover:opacity-100 text-muted-foreground hover:text-destructive p-0.5 shrink-0"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}

          <div className="flex items-center gap-1.5 pt-0.5">
            <input
              type="text"
              value={capDraft}
              onChange={(e) => setCapDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddCapability();
                }
              }}
              placeholder="e.g. authenticate with API key, run batch export..."
              className="flex-1 min-w-0 text-[11px] bg-sidebar border border-sidebar-border/80 rounded px-2 py-1 text-sidebar-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-sidebar-ring"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!capDraft.trim()}
              onClick={handleAddCapability}
              className="h-6 px-2 border-sidebar-border bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground shrink-0"
            >
              <Plus className="w-3 h-3" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Webhook Consumer Card ───────────────────────────────────────────────────

function WebhookConsumerCard({
  webhook,
  onUpdate,
  onRemove,
}: {
  webhook: WebhookConsumerSpec;
  onUpdate: (next: WebhookConsumerSpec, immediate?: boolean) => void;
  onRemove: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const [eventDraft, setEventDraft] = useState("");

  const handleAddEvent = () => {
    const trimmed = eventDraft.trim();
    if (!trimmed) return;
    const newEvents = trimmed
      .split(",")
      .map((e) => e.trim())
      .filter(Boolean);
    const merged = [...webhook.events];
    for (const ev of newEvents) {
      if (!merged.includes(ev)) merged.push(ev);
    }
    onUpdate({ ...webhook, events: merged }, true);
    setEventDraft("");
  };

  return (
    <div className="rounded-lg border border-sidebar-border bg-sidebar-accent/35 overflow-hidden">
      <div className="px-2.5 py-2 flex items-center justify-between gap-1.5 bg-sidebar-accent/55">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="text-muted-foreground hover:text-sidebar-foreground shrink-0"
        >
          {expanded ? (
            <ChevronDown className="w-3.5 h-3.5" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5" />
          )}
        </button>

        <input
          type="text"
          value={webhook.name}
          onChange={(e) => onUpdate({ ...webhook, name: e.target.value }, false)}
          className="flex-1 min-w-0 bg-transparent text-[11px] font-medium text-sidebar-foreground focus:outline-none truncate"
          placeholder="e.g. Payment Events"
        />

        <button
          type="button"
          onClick={onRemove}
          className="text-muted-foreground hover:text-destructive p-0.5 shrink-0"
          title="Remove webhook"
        >
          <Trash2 className="w-3 h-3" />
        </button>
      </div>

      {expanded && (
        <div className="p-2 space-y-1.5 border-t border-sidebar-border/70">
          <div className="text-[10px] font-medium text-muted-foreground px-0.5">
            Events handled
          </div>
          <div className="flex flex-wrap gap-1">
            {webhook.events.map((ev, idx) => (
              <span
                key={`${webhook.id}-e-${idx}`}
                className="group flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full border border-sidebar-border bg-sidebar text-sidebar-foreground"
              >
                {ev}
                <button
                  type="button"
                  onClick={() =>
                    onUpdate(
                      { ...webhook, events: webhook.events.filter((_, i) => i !== idx) },
                      true,
                    )
                  }
                  className="opacity-40 group-hover:opacity-100 hover:text-destructive"
                >
                  ×
                </button>
              </span>
            ))}
          </div>

          <div className="flex items-center gap-1.5 pt-0.5">
            <input
              type="text"
              value={eventDraft}
              onChange={(e) => setEventDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddEvent();
                }
              }}
              placeholder="e.g. payment.succeeded, subscription.cancelled"
              className="flex-1 min-w-0 text-[11px] bg-sidebar border border-sidebar-border/80 rounded px-2 py-1 text-sidebar-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-sidebar-ring"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!eventDraft.trim()}
              onClick={handleAddEvent}
              className="h-6 px-2 border-sidebar-border bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground shrink-0"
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
  onChange: (next: string[], immediate?: boolean) => void;
}) {
  const [draft, setDraft] = useState("");

  const handleAdd = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    onChange([...items, trimmed], true);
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
              onChange(next, false);
            }}
            className="flex-1 min-w-0 bg-transparent text-[11px] text-sidebar-foreground focus:outline-none"
          />
          <button
            type="button"
            onClick={() => onChange(items.filter((_, i) => i !== idx), true)}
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
  projectId,
  requirements,
  activePhase = 1,
  priorPhases = [],
  nodes = [],
  edges = [],
  isSaving,
  isLoadingChat,
  onSaveRequirements,
}: AiPanelRequirementsViewProps) {
  const initialModel = useMemo(
    () => parseRequirementsModel(requirements),
    [requirements],
  );

  const [pages, setPages] = useState<PageRequirementSpec[]>(initialModel.pages);
  const [clients, setClients] = useState<ExternalClientSpec[]>(initialModel.clients);
  const [webhooks, setWebhooks] = useState<WebhookConsumerSpec[]>(initialModel.webhooks);
  const [nonFunctional, setNonFunctional] = useState<string[]>(
    initialModel.nonFunctional,
  );
  const [showPriorPhases, setShowPriorPhases] = useState(false);

  const [goalBrief, setGoalBrief] = useState("");
  const [isDraftingWithAi, setIsDraftingWithAi] = useState(false);
  const [newRoute, setNewRoute] = useState("");
  const [newPageName, setNewPageName] = useState("");
  const [newPageAccess, setNewPageAccess] = useState<PageAccessLevel[]>(["public"]);
  const [newPageRoleTargets, setNewPageRoleTargets] = useState<string[]>([]);
  const [newPageOrgRoleTargets, setNewPageOrgRoleTargets] = useState<string[]>([]);
  const [newPagePlanTargets, setNewPagePlanTargets] = useState<string[]>([]);
  const [newClientName, setNewClientName] = useState("");
  const [newWebhookName, setNewWebhookName] = useState("");

  const serverKey = useMemo(
    () =>
      JSON.stringify({
        phase: activePhase,
        functional: requirements.functional,
        nonFunctional: requirements.nonFunctional,
      }),
    [activePhase, requirements.functional, requirements.nonFunctional],
  );

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingFlushRef = useRef<(() => void) | null>(null);
  const lastPhaseRef = useRef<number>(activePhase);
  const lastSyncedServerKeyRef = useRef<string>(serverKey);
  const lastSubmittedKeyRef = useRef<string | null>(null);

  const persistDraftNow = useCallback(
    (
      nextPages: PageRequirementSpec[],
      nextClients: ExternalClientSpec[],
      nextWebhooks: WebhookConsumerSpec[],
      nextNonFunctional: string[],
      overrideStatus?: ProjectRequirementsStatus,
    ) => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      pendingFlushRef.current = null;

      const serialized = serializeRequirementsModel(
        { pages: nextPages, clients: nextClients, webhooks: nextWebhooks, nonFunctional: nextNonFunctional },
        requirements.assumptions,
      );
      const nextKey = JSON.stringify({
        phase: activePhase,
        functional: serialized.functional,
        nonFunctional: serialized.nonFunctional,
      });
      const isEmpty =
        serialized.functional.length === 0 &&
        serialized.nonFunctional.length === 0;
      const targetStatus: ProjectRequirementsStatus = isEmpty
        ? "pending"
        : (overrideStatus ?? requirements.status);

      if (
        nextKey === lastSyncedServerKeyRef.current &&
        targetStatus === requirements.status
      ) {
        return;
      }

      lastSubmittedKeyRef.current = nextKey;
      void onSaveRequirements({
        ...serialized,
        status: targetStatus,
      });
    },
    [activePhase, onSaveRequirements, requirements.assumptions, requirements.status],
  );

  const scheduleDebouncedSave = useCallback(
    (
      nextPages: PageRequirementSpec[],
      nextClients: ExternalClientSpec[],
      nextWebhooks: WebhookConsumerSpec[],
      nextNonFunctional: string[],
    ) => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      const flush = () => persistDraftNow(nextPages, nextClients, nextWebhooks, nextNonFunctional);
      pendingFlushRef.current = flush;
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        flush();
      }, 400);
    },
    [persistDraftNow],
  );

  const applyDraftUpdate = useCallback(
    (
      nextPages: PageRequirementSpec[],
      nextClients: ExternalClientSpec[],
      nextWebhooks: WebhookConsumerSpec[],
      nextNonFunctional: string[],
      immediate = false,
    ) => {
      setPages(nextPages);
      setClients(nextClients);
      setWebhooks(nextWebhooks);
      setNonFunctional(nextNonFunctional);
      if (immediate) {
        persistDraftNow(nextPages, nextClients, nextWebhooks, nextNonFunctional);
      } else {
        scheduleDebouncedSave(nextPages, nextClients, nextWebhooks, nextNonFunctional);
      }
    },
    [persistDraftNow, scheduleDebouncedSave],
  );

  useEffect(() => {
    const parsed = parseRequirementsModel(requirements);

    if (lastPhaseRef.current !== activePhase) {
      lastPhaseRef.current = activePhase;
      lastSyncedServerKeyRef.current = serverKey;
      lastSubmittedKeyRef.current = null;
      setPages(parsed.pages);
      setClients(parsed.clients);
      setWebhooks(parsed.webhooks);
      setNonFunctional(parsed.nonFunctional);
      return;
    }

    if (serverKey === lastSyncedServerKeyRef.current) return;

    if (serverKey === lastSubmittedKeyRef.current) {
      lastSyncedServerKeyRef.current = serverKey;
      return;
    }

    const currentDraft = serializeRequirementsModel(
      { pages, clients, webhooks, nonFunctional },
      requirements.assumptions,
    );
    const currentDraftKey = JSON.stringify({
      phase: activePhase,
      functional: currentDraft.functional,
      nonFunctional: currentDraft.nonFunctional,
    });

    if (currentDraftKey === lastSyncedServerKeyRef.current) {
      setPages(parsed.pages);
      setClients(parsed.clients);
      setWebhooks(parsed.webhooks);
      setNonFunctional(parsed.nonFunctional);
    }
    lastSyncedServerKeyRef.current = serverKey;
  }, [
    activePhase,
    clients,
    nonFunctional,
    pages,
    requirements,
    serverKey,
    webhooks,
  ]);

  // Flush pending debounced edits on phase switch or tab unmount so changes never vanish
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      pendingFlushRef.current?.();
      pendingFlushRef.current = null;
    };
  }, [activePhase]);

  useEffect(() => {
    setGoalBrief("");
    setNewRoute("");
    setNewPageName("");
    setNewPageAccess(["public"]);
    setNewPageRoleTargets([]);
    setNewPageOrgRoleTargets([]);
    setNewPagePlanTargets([]);
    setNewClientName("");
    setNewWebhookName("");
    setShowPriorPhases(false);
  }, [activePhase]);

  const canvasPages = useMemo(
    () => extractPageSpecsFromCanvasNodes(nodes, edges),
    [nodes, edges],
  );

  const serializedDraft = useMemo(
    () =>
      serializeRequirementsModel(
        { pages, clients, webhooks, nonFunctional },
        requirements.assumptions,
      ),
    [pages, clients, webhooks, nonFunctional, requirements.assumptions],
  );

  const hasAnySpec =
    serializedDraft.functional.length > 0 ||
    serializedDraft.nonFunctional.length > 0 ||
    requirements.assumptions.length > 0;

  const withAccessChipsForPolicies = (
    currentNfr: string[],
    levels: readonly PageAccessLevel[],
  ): string[] => {
    let next = currentNfr;
    const hasNonPublic = levels.some((lvl) => lvl !== "public");
    if (
      hasNonPublic &&
      next.some((item) => /^(?:security:\s*)?public\s*\/\s*unsecured$/i.test(item.trim()))
    ) {
      next = setSecurityPostureInNfr(next, "protected");
    }
    for (const access of levels) {
      const chip =
        access === "org-gated"
          ? "Organizations / Multi-Tenant"
          : access === "role-gated"
            ? "Role-Based Access (RBAC)"
            : access === "payment-gated"
              ? "Paid Subscriptions"
              : null;
      if (chip && !next.some((item) => item.toLowerCase() === chip.toLowerCase())) {
        next = [...next, chip];
      }
    }
    return next;
  };

  const handleAddPage = () => {
    const trimmedRoute = newRoute.trim();
    if (!trimmedRoute) return;
    const normalizedRoute = normalizeRouteInput(trimmedRoute);
    if (pages.some((p) => p.route === normalizedRoute)) return;

    const derivedName = newPageName.trim() || defaultPageNameFromRoute(normalizedRoute);

    const nextPage: PageRequirementSpec = {
      id: `req-page-${Date.now()}`,
      route: normalizedRoute,
      name: derivedName.charAt(0).toUpperCase() + derivedName.slice(1),
      access: newPageAccess,
      roleTargets: newPageAccess.includes("role-gated") ? [...newPageRoleTargets] : [],
      orgRoleTargets: newPageAccess.includes("org-gated")
        ? [...newPageOrgRoleTargets]
        : [],
      planTargets: newPageAccess.includes("payment-gated")
        ? [...newPagePlanTargets]
        : [],
      features: [],
    };

    const nextPages = [nextPage, ...pages];
    const nextNfr = withAccessChipsForPolicies(nonFunctional, newPageAccess);
    applyDraftUpdate(nextPages, clients, webhooks, nextNfr, true);

    setNewRoute("");
    setNewPageName("");
    setNewPageRoleTargets([]);
    setNewPageOrgRoleTargets([]);
    setNewPagePlanTargets([]);
  };

  const handleSyncFromCanvas = () => {
    if (canvasPages.length === 0) return;
    const existingByRoute = new Map(pages.map((p) => [p.route, p]));
    let changed = false;
    let nextNfr = nonFunctional;

    for (const cp of canvasPages) {
      nextNfr = withAccessChipsForPolicies(nextNfr, cp.access);
      const existing = existingByRoute.get(cp.route);
      if (!existing) {
        existingByRoute.set(cp.route, cp);
        changed = true;
      } else {
        const mergedFeatures = [...existing.features];
        for (const f of cp.features) {
          if (!mergedFeatures.includes(f)) mergedFeatures.push(f);
        }
        const accessChanged =
          JSON.stringify(existing.access) !== JSON.stringify(cp.access);
        const targetsChanged =
          JSON.stringify(existing.roleTargets) !== JSON.stringify(cp.roleTargets) ||
          JSON.stringify(existing.orgRoleTargets) !== JSON.stringify(cp.orgRoleTargets) ||
          JSON.stringify(existing.planTargets) !== JSON.stringify(cp.planTargets);
        const featuresChanged = mergedFeatures.length !== existing.features.length;
        if (
          accessChanged ||
          targetsChanged ||
          featuresChanged ||
          (existing.name === existing.route && cp.name !== cp.route)
        ) {
          existingByRoute.set(cp.route, {
            ...existing,
            name: existing.name === existing.route ? cp.name : existing.name,
            access: cp.access,
            roleTargets: cp.roleTargets,
            orgRoleTargets: cp.orgRoleTargets,
            planTargets: cp.planTargets,
            features: mergedFeatures,
          });
          changed = true;
        }
      }
    }

    if (!changed && nextNfr === nonFunctional) return;
    applyDraftUpdate(Array.from(existingByRoute.values()), clients, webhooks, nextNfr, true);
  };

  const hasProtectedPages = useMemo(
    () =>
      pages.some((p) => !(p.access.length === 1 && p.access[0] === "public")),
    [pages],
  );

  const securityState = useMemo(
    () => parseSecuritySpecState(nonFunctional, hasProtectedPages),
    [nonFunctional, hasProtectedPages],
  );

  const structuredSecurityItems = useMemo(
    () => nonFunctional.filter((item) => isStructuredSecurityNfrItem(item)),
    [nonFunctional],
  );

  const scaleNfrItems = useMemo(
    () => nonFunctional.filter((item) => !isStructuredSecurityNfrItem(item)),
    [nonFunctional],
  );

  const handleAddClient = () => {
    const trimmed = newClientName.trim();
    if (!trimmed) return;
    const nextClient: ExternalClientSpec = {
      id: `req-client-${Date.now()}`,
      clientType: "other",
      name: trimmed,
      capabilities: [],
    };
    const nextClients = [nextClient, ...clients];
    applyDraftUpdate(pages, nextClients, webhooks, nonFunctional, true);
    setNewClientName("");
  };

  const handleAddWebhook = () => {
    const trimmed = newWebhookName.trim();
    if (!trimmed) return;
    const nextWebhook: WebhookConsumerSpec = {
      id: `req-webhook-${Date.now()}`,
      platform: "custom",
      name: trimmed,
      events: [],
    };
    const nextWebhooks = [nextWebhook, ...webhooks];
    applyDraftUpdate(pages, clients, nextWebhooks, nonFunctional, true);
    setNewWebhookName("");
  };

  const handleScaleItemsChange = (nextScaleItems: string[], immediate = false) => {
    const filteredScale = nextScaleItems.filter((item) => {
      const trimmed = item.trim();
      return !trimmed || !isStructuredSecurityNfrItem(trimmed);
    });
    applyDraftUpdate(
      pages,
      clients,
      webhooks,
      [...structuredSecurityItems, ...filteredScale],
      immediate,
    );
  };

  const toggleNfrChip = (chip: string) => {
    const exists = nonFunctional.some(
      (item) => item.toLowerCase() === chip.toLowerCase(),
    );
    const nextNfr = exists
      ? nonFunctional.filter((item) => item.toLowerCase() !== chip.toLowerCase())
      : [...nonFunctional, chip];
    applyDraftUpdate(pages, clients, webhooks, nextNfr, true);
  };

  const handleDraftOrEditWithAi = async () => {
    const instruction = goalBrief.trim();
    if (!instruction || isDraftingWithAi || isLoadingChat) return;

    setIsDraftingWithAi(true);
    try {
      const currentSerialized = serializeRequirementsModel(
        { pages, clients, webhooks, nonFunctional },
        requirements.assumptions,
      );

      let token: string | undefined;
      try {
        const tokenRes = await authClient.convex.token({
          fetchOptions: { throw: false },
        });
        token = tokenRes?.data?.token || undefined;
      } catch {
        // Server route falls back to cookie-based auth
      }

      const modelState = useAiModelStore.getState();
      const llmConfig = modelState.getActiveLlmConfig();
      const activeSelection = modelState.activeSelection;
      const activeConnection =
        activeSelection.mode === "connection"
          ? modelState.connections.find(
              (c) => c._id === activeSelection.connectionId,
            )
          : undefined;

      const priorPhasesContext =
        activePhase > 1 && priorPhases.length > 0
          ? priorPhases
              .map(
                (p) =>
                  `Phase ${p.phase}${p.phaseLabel ? ` (${p.phaseLabel})` : ""}: ${
                    [...p.functional, ...p.nonFunctional].join("; ") ||
                    "baseline built"
                  }`,
              )
              .join("\n")
          : undefined;

      const canvasStateContext =
        nodes.length > 0
          ? serializeBackendCanvasForAI(
              [...nodes] as unknown as Array<{
                id: string;
                type: string;
                data?: SerializedNodeData;
              }>,
              [...edges] as unknown as Parameters<typeof serializeBackendCanvasForAI>[1],
            )
          : undefined;

      const drafted = await draftRequirementsWithRouting({
        projectId,
        phase: activePhase,
        instruction,
        existing: currentSerialized,
        priorPhasesContext,
        canvasStateContext,
        targetBaseUrl: activeConnection?.baseURL,
        llmConfig,
        token,
      });

      const parsed = parseRequirementsModel(drafted);
      const nextSerialized = serializeRequirementsModel(
        parsed,
        drafted.assumptions,
      );
      const isEmpty =
        nextSerialized.functional.length === 0 &&
        nextSerialized.nonFunctional.length === 0;
      const targetStatus: ProjectRequirementsStatus = isEmpty
        ? "pending"
        : requirements.status;

      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      pendingFlushRef.current = null;

      setPages(parsed.pages);
      setClients(parsed.clients);
      setWebhooks(parsed.webhooks);
      setNonFunctional(parsed.nonFunctional);

      const nextKey = JSON.stringify({
        phase: activePhase,
        functional: nextSerialized.functional,
        nonFunctional: nextSerialized.nonFunctional,
      });
      lastSubmittedKeyRef.current = nextKey;

      const saved = await onSaveRequirements({
        ...nextSerialized,
        status: targetStatus,
      });
      if (saved) {
        setGoalBrief("");
        toast.success(
          hasAnySpec
            ? `Updated ${parsed.pages.length} ${parsed.pages.length === 1 ? "page" : "pages"} in specs`
            : `Drafted ${parsed.pages.length} ${parsed.pages.length === 1 ? "page" : "pages"} in specs`,
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to update specs with AI";
      toast.error(msg);
    } finally {
      setIsDraftingWithAi(false);
    }
  };

  const handleErase = async () => {
    if (!hasAnySpec || isSaving || isLoadingChat || isDraftingWithAi) return;
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    pendingFlushRef.current = null;
    lastSubmittedKeyRef.current = JSON.stringify({
      phase: activePhase,
      functional: [],
      nonFunctional: [],
    });

    setPages([]);
    setClients([]);
    setWebhooks([]);
    setNonFunctional([]);
    setGoalBrief("");
    setNewRoute("");
    setNewPageName("");
    setNewPageAccess(["public"]);
    setNewPageRoleTargets([]);
    setNewPageOrgRoleTargets([]);
    setNewPagePlanTargets([]);
    setNewClientName("");
    setNewWebhookName("");

    const ok = await onSaveRequirements({
      functional: [],
      nonFunctional: [],
      assumptions: [],
      status: "pending",
    });
    if (ok) {
      toast.success("Cleared requirements");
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
              {isSaving && (
                <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                  <Loader2 className="w-2.5 h-2.5 animate-spin" />
                  Saving
                </span>
              )}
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

        {/* Section 1: Security, Auth & Access (pinned at TOP before Pages) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sidebar-foreground">
              <Building2 className="w-3.5 h-3.5 text-violet-400 shrink-0" />
              <span>Security, Auth &amp; Access</span>
            </div>
            <span className="text-[10px] text-muted-foreground">
              {securityState.posture === "public" ? "Public" : "Protected"}
            </span>
          </div>

          <div className="space-y-2 rounded-lg border border-sidebar-border/80 bg-sidebar-accent/30 p-2">
            {/* Posture */}
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[10px] font-medium text-muted-foreground mr-1">
                Posture:
              </span>
              {(["public", "protected"] as const).map((mode) => {
                const active = securityState.posture === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() =>
                      applyDraftUpdate(
                        pages,
                        clients,
                        webhooks,
                        setSecurityPostureInNfr(nonFunctional, mode),
                        true,
                      )
                    }
                    className={`text-[10px] px-2 py-0.5 rounded-md border transition-colors ${active
                      ? "border-primary bg-primary text-primary-foreground font-medium"
                      : "border-sidebar-border/80 bg-sidebar text-muted-foreground hover:text-sidebar-foreground"
                      }`}
                  >
                    {mode === "public" ? "Public / Unsecured" : "Protected / Hybrid"}
                  </button>
                );
              })}
            </div>

            {securityState.posture === "protected" && (
              <>
                {/* BetterAuth v1.6 Providers */}
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-[10px] font-medium text-muted-foreground mr-1">
                    BetterAuth v1.6:
                  </span>
                  {BETTER_AUTH_PROVIDER_CHIPS.map((provider) => {
                    const active = securityState.providers.includes(provider.label);
                    return (
                      <button
                        key={provider.value}
                        type="button"
                        onClick={() =>
                          applyDraftUpdate(
                            pages,
                            clients,
                            webhooks,
                            toggleBetterAuthProviderInNfr(nonFunctional, provider.label),
                            true,
                          )
                        }
                        className={`text-[10px] px-1.5 py-0.5 rounded border transition-colors ${active
                          ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-medium"
                          : "border-sidebar-border/80 bg-sidebar text-muted-foreground hover:text-sidebar-foreground"
                          }`}
                      >
                        {provider.label}
                      </button>
                    );
                  })}
                </div>

                {/* Access & Guard */}
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-[10px] font-medium text-muted-foreground mr-1">
                    Access &amp; Guard:
                  </span>
                  {ACCESS_MODEL_CHIPS.map((chip) => {
                    const active = nonFunctional.some(
                      (item) => item.toLowerCase() === chip.toLowerCase(),
                    );
                    const shortLabel =
                      chip === "Role-Based Access (RBAC)"
                        ? "Global RBAC"
                        : chip === "Organizations / Multi-Tenant"
                          ? "Organizations"
                          : chip;
                    return (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => toggleNfrChip(chip)}
                        className={`text-[10px] px-1.5 py-0.5 rounded border transition-colors ${active
                          ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-medium"
                          : "border-sidebar-border/80 bg-sidebar text-muted-foreground hover:text-sidebar-foreground"
                          }`}
                      >
                        {shortLabel}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() =>
                      applyDraftUpdate(
                        pages,
                        clients,
                        webhooks,
                        setZoneGuardInNfr(
                          nonFunctional,
                          securityState.guardMode === "middleware"
                            ? "server-guard"
                            : "middleware",
                        ),
                        true,
                      )
                    }
                    className="text-[10px] px-1.5 py-0.5 rounded border border-sidebar-border/80 bg-sidebar text-muted-foreground hover:text-sidebar-foreground"
                    title="Toggle zone protection mode (middleware vs server-guard)"
                  >
                    Guard: {securityState.guardMode}
                  </button>
                </div>
              </>
            )}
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
                onChange={(e) => setNewRoute(e.target.value.replace(/\s+/g, "-"))}
                onBlur={() => {
                  if (newRoute.trim()) {
                    setNewRoute(normalizeRouteInput(newRoute));
                  }
                }}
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
              <PageAccessMultiSelect
                value={newPageAccess}
                onChange={(val) => {
                  setNewPageAccess(val);
                  if (!val.includes("role-gated")) setNewPageRoleTargets([]);
                  if (!val.includes("org-gated")) setNewPageOrgRoleTargets([]);
                  if (!val.includes("payment-gated")) setNewPagePlanTargets([]);
                }}
                className="h-[26px]"
              />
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

            <PageTargetsGroup
              access={newPageAccess}
              roleTargets={newPageRoleTargets}
              orgRoleTargets={newPageOrgRoleTargets}
              planTargets={newPagePlanTargets}
              onChangeRoleTargets={(next) => setNewPageRoleTargets(next)}
              onChangeOrgRoleTargets={(next) => setNewPageOrgRoleTargets(next)}
              onChangePlanTargets={(next) => setNewPagePlanTargets(next)}
            />
          </div>

          {/* Newly Added & Existing Pages Listed BELOW */}
          {pages.length > 0 && (
            <div className="space-y-2">
              {pages.map((page, idx) => (
                <PageSpecCard
                  key={page.id}
                  page={page}
                  onUpdate={(nextPage, immediate) => {
                    const nextPages = pages.map((p, i) =>
                      i === idx ? nextPage : p,
                    );
                    const nextNfr = withAccessChipsForPolicies(
                      nonFunctional,
                      nextPage.access,
                    );
                    applyDraftUpdate(nextPages, clients, webhooks, nextNfr, immediate);
                  }}
                  onRemove={() => {
                    const nextPages = pages.filter((_, i) => i !== idx);
                    applyDraftUpdate(nextPages, clients, webhooks, nonFunctional, true);
                  }}
                />
              ))}
            </div>
          )}
        </div>

        {/* Section 3: Other Clients — External Clients & Webhook Consumers */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sidebar-foreground">
              <Cable className="w-3.5 h-3.5 text-orange-400 shrink-0" />
              <span>Other Clients</span>
            </div>
            <span className="text-[10px] text-muted-foreground tabular-nums">
              {clients.length + webhooks.length}
            </span>
          </div>

          {/* Add External Client */}
          <div className="rounded-lg border border-sidebar-border bg-sidebar-accent/35 p-2">
            <div className="text-[10px] font-medium text-muted-foreground mb-1.5 flex items-center gap-1">
              <Cable className="w-3 h-3" /> External Client
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={newClientName}
                onChange={(e) => setNewClientName(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleAddClient(); } }}
                placeholder="e.g. Admin CLI, Public SDK"
                className="flex-1 min-w-0 text-[11px] bg-sidebar border border-sidebar-border rounded px-2 py-1 text-sidebar-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-sidebar-ring"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!newClientName.trim()}
                onClick={handleAddClient}
                className="h-6 px-2 text-[10px] border-sidebar-border bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground shrink-0 gap-1"
              >
                <Plus className="w-3 h-3" /> Add
              </Button>
            </div>
          </div>

          {/* Add Webhook Consumer */}
          <div className="rounded-lg border border-sidebar-border bg-sidebar-accent/35 p-2">
            <div className="text-[10px] font-medium text-muted-foreground mb-1.5 flex items-center gap-1">
              <Webhook className="w-3 h-3" /> Webhook Consumer
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={newWebhookName}
                onChange={(e) => setNewWebhookName(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleAddWebhook(); } }}
                placeholder="e.g. Payment Events"
                className="flex-1 min-w-0 text-[11px] bg-sidebar border border-sidebar-border rounded px-2 py-1 text-sidebar-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-sidebar-ring"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!newWebhookName.trim()}
                onClick={handleAddWebhook}
                className="h-6 px-2 text-[10px] border-sidebar-border bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground shrink-0 gap-1"
              >
                <Plus className="w-3 h-3" /> Add
              </Button>
            </div>
          </div>

          {/* Client Cards */}
          {clients.length > 0 && (
            <div className="space-y-2">
              {clients.map((client, idx) => (
                <ExternalClientCard
                  key={client.id}
                  client={client}
                  onUpdate={(next, immediate) => {
                    const next_ = clients.map((c, i) => i === idx ? next : c);
                    applyDraftUpdate(pages, next_, webhooks, nonFunctional, immediate);
                  }}
                  onRemove={() => {
                    const next_ = clients.filter((_, i) => i !== idx);
                    applyDraftUpdate(pages, next_, webhooks, nonFunctional, true);
                  }}
                />
              ))}
            </div>
          )}

          {/* Webhook Cards */}
          {webhooks.length > 0 && (
            <div className="space-y-2">
              {webhooks.map((wh, idx) => (
                <WebhookConsumerCard
                  key={wh.id}
                  webhook={wh}
                  onUpdate={(next, immediate) => {
                    const next_ = webhooks.map((w, i) => i === idx ? next : w);
                    applyDraftUpdate(pages, clients, next_, nonFunctional, immediate);
                  }}
                  onRemove={() => {
                    const next_ = webhooks.filter((_, i) => i !== idx);
                    applyDraftUpdate(pages, clients, next_, nonFunctional, true);
                  }}
                />
              ))}
            </div>
          )}
        </div>

        {/* Section 4: Non-Functional & Scale Requirements */}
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
            {SCALE_TIER_CHIPS.map((chip) => {
              const active = nonFunctional.some(
                (item) => item.toLowerCase() === chip.toLowerCase(),
              );
              return (
                <button
                  key={chip}
                  type="button"
                  onClick={() =>
                    applyDraftUpdate(
                      pages,
                      clients,
                      webhooks,
                      toggleScaleTierInNfr(nonFunctional, chip),
                      true,
                    )
                  }
                  className={`text-[10px] px-2 py-0.5 rounded-full border transition-colors ${active
                    ? "border-primary/60 bg-primary/15 text-sidebar-foreground"
                    : "border-sidebar-border/80 bg-sidebar-accent/35 text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent"
                    }`}
                >
                  {active ? `✓ ${chip}` : `+ ${chip}`}
                </button>
              );
            })}
            {SCALE_WORKLOAD_CHIPS.map((chip) => {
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

      {/* Footer Actions (AI Draft / Edit Bar + Generate Design) */}
      <div className="p-2.5 border-t border-sidebar-border bg-sidebar shrink-0 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-medium text-muted-foreground">
            Model
          </span>
          <div className="flex items-center gap-1.5 min-w-0">
            <AiThinkingToggle compact disabled={isLoadingChat || isDraftingWithAi} />
            <AiModelSelector
              compact
              disabled={isLoadingChat || isDraftingWithAi}
              side="top"
              align="end"
            />
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={goalBrief}
            onChange={(e) => setGoalBrief(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                goalBrief.trim() &&
                !isLoadingChat &&
                !isDraftingWithAi
              ) {
                e.preventDefault();
                void handleDraftOrEditWithAi();
              }
            }}
            placeholder={
              hasAnySpec
                ? "Edit specs with AI (e.g. add /pricing, Google auth)..."
                : "Describe your app idea to auto-draft with AI..."
            }
            disabled={isLoadingChat || isDraftingWithAi}
            className="flex-1 min-w-0 text-[11px] bg-sidebar-accent/60 border border-sidebar-border rounded-md px-2.5 py-1.5 text-sidebar-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-sidebar-ring"
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!goalBrief.trim() || isLoadingChat || isDraftingWithAi}
            onClick={() => void handleDraftOrEditWithAi()}
            className="h-7 px-2.5 text-[11px] border-sidebar-border bg-sidebar hover:bg-sidebar-accent text-sidebar-foreground gap-1 shrink-0"
            title={
              hasAnySpec
                ? "Edit specifications in-place with AI"
                : "Auto-draft specifications in-place with AI"
            }
          >
            {isDraftingWithAi ? (
              <Loader2 className="w-3 h-3 animate-spin text-primary" />
            ) : (
              <Sparkles className="w-3 h-3 text-primary" />
            )}
            {isDraftingWithAi
              ? hasAnySpec
                ? "Editing"
                : "Drafting"
              : hasAnySpec
                ? "Edit with AI"
                : "Draft"}
          </Button>
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!hasAnySpec || isSaving || isLoadingChat || isDraftingWithAi}
          onClick={handleErase}
          className="w-full h-7 text-[11px] border-destructive/40 bg-destructive/10 hover:bg-destructive/20 text-destructive gap-1.5"
          title="Erase all requirements in this phase"
        >
          {isSaving ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <Trash2 className="w-3 h-3" />
          )}
          Erase
        </Button>
      </div>
    </div>
  );
}
