"use client";

import React, { useMemo, useState, useEffect, useRef } from "react";
import {
  AtSign,
  Box,
  FlaskConical,
  KeyRound,
  Radio,
  Route,
  Search,
  X,
} from "lucide-react";
import type {
  CanvasContextReference,
  CanvasContextRefKind,
} from "@workspace/types";
import {
  deduplicateCanvasContextReferences,
  getCanvasContextReferenceKey,
} from "@workspace/types";
import type { BackendNode, SimulationTestCase } from "@/types/canvas";
import type {
  EndpointWithNode,
  EventWithNode,
  IdentityProviderWithNode,
} from "@/lib/stores/backendCanvasStore";
import { Button } from "@workspace/ui/components/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover";

export interface BuildCanvasContextOptionsInput {
  nodes: readonly BackendNode[];
  endpoints: readonly EndpointWithNode[];
  events: readonly EventWithNode[];
  identityProviders?: readonly IdentityProviderWithNode[];
  testCases: readonly SimulationTestCase[];
}

function getNodeDisplayLabel(node: BackendNode): string {
  const data = node.data as unknown as Record<string, unknown> | undefined;
  const candidates = [
    data?.label,
    data?.name,
    data?.tableName,
    data?.route,
    node.id,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim().length > 0) {
      return c.trim();
    }
  }
  return node.id;
}

export function buildCanvasContextOptions({
  nodes,
  endpoints,
  events,
  identityProviders = [],
  testCases,
}: BuildCanvasContextOptionsInput): CanvasContextReference[] {
  const nodeNameById = new Map<string, string>();
  const options: CanvasContextReference[] = [];

  for (const node of nodes) {
    if (!node?.id) continue;
    const label = getNodeDisplayLabel(node);
    nodeNameById.set(node.id, label);
    options.push({
      kind: "node",
      id: node.id,
      name: label,
      nodeType: String(node.type || "node"),
    });
  }

  for (const ep of endpoints) {
    if (!ep?.id || !ep?.nodeId) continue;
    const method = (ep.type || "GET").toUpperCase();
    const routeName = ep.name || "/";
    options.push({
      kind: "endpoint",
      id: ep.id,
      name: `${method} ${routeName}`,
      parentNodeId: ep.nodeId,
      parentNodeName: nodeNameById.get(ep.nodeId) || ep.nodeId,
      method,
    });
  }

  for (const ev of events) {
    if (!ev?.id || !ev?.nodeId) continue;
    options.push({
      kind: "event",
      id: ev.id,
      name: ev.name || ev.id,
      parentNodeId: ev.nodeId,
      parentNodeName: nodeNameById.get(ev.nodeId) || ev.nodeId,
      variant: ev.variant,
    });
  }

  for (const prov of identityProviders) {
    if (!prov?.id || !prov?.nodeId) continue;
    options.push({
      kind: "identityProvider",
      id: prov.id,
      name: prov.name || prov.provider || prov.id,
      parentNodeId: prov.nodeId,
      parentNodeName: nodeNameById.get(prov.nodeId) || prov.nodeId,
    });
  }

  for (const tc of testCases) {
    if (!tc?.id) continue;
    options.push({
      kind: "testCase",
      id: tc.id,
      name: tc.name || tc.id,
      ...(tc.targetNodeId ? { targetNodeId: tc.targetNodeId } : {}),
    });
  }

  return deduplicateCanvasContextReferences(options);
}

export function filterCanvasContextOptions(
  options: readonly CanvasContextReference[],
  query: string,
): CanvasContextReference[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...options];
  return options.filter((item) => {
    if (item.name.toLowerCase().includes(q)) return true;
    if (item.id.toLowerCase().includes(q)) return true;
    switch (item.kind) {
      case "node":
        return item.nodeType.toLowerCase().includes(q);
      case "endpoint":
      case "event":
      case "identityProvider":
        return item.parentNodeName.toLowerCase().includes(q);
      case "testCase":
        return (item.targetNodeId ?? "").toLowerCase().includes(q);
    }
  });
}

export interface MentionTriggerMatch {
  startIndex: number;
  endIndex: number;
  query: string;
}

/**
 * Detects an active `@query` mention right before the textarea cursor.
 */
export function findMentionTriggerAtCursor(
  text: string,
  cursorPos: number,
): MentionTriggerMatch | null {
  if (cursorPos < 0 || cursorPos > text.length) return null;
  const before = text.slice(0, cursorPos);
  const match = before.match(/(?:^|[\s(])@([^\s@]*)$/);
  if (!match) return null;
  const query = match[1] ?? "";
  const startIndex = cursorPos - query.length - 1;
  return {
    startIndex,
    endIndex: cursorPos,
    query,
  };
}

const KIND_META: Record<
  CanvasContextRefKind,
  { label: string; groupLabel: string; badgeClass: string }
> = {
  node: {
    label: "Node",
    groupLabel: "Canvas Nodes",
    badgeClass:
      "border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-300",
  },
  endpoint: {
    label: "Endpoint",
    groupLabel: "Endpoints",
    badgeClass:
      "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
  },
  testCase: {
    label: "Test Case",
    groupLabel: "Test Cases",
    badgeClass:
      "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300",
  },
  event: {
    label: "Event",
    groupLabel: "Events",
    badgeClass:
      "border-purple-500/30 bg-purple-500/10 text-purple-600 dark:text-purple-300",
  },
  identityProvider: {
    label: "Provider",
    groupLabel: "Identity Providers",
    badgeClass:
      "border-indigo-500/30 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300",
  },
};

function ReferenceKindIcon({ kind }: { kind: CanvasContextRefKind }) {
  switch (kind) {
    case "node":
      return <Box className="w-3 h-3 shrink-0" />;
    case "endpoint":
      return <Route className="w-3 h-3 shrink-0" />;
    case "testCase":
      return <FlaskConical className="w-3 h-3 shrink-0" />;
    case "event":
      return <Radio className="w-3 h-3 shrink-0" />;
    case "identityProvider":
      return <KeyRound className="w-3 h-3 shrink-0" />;
  }
}

export function getReferenceSubtitle(ref: CanvasContextReference): string {
  switch (ref.kind) {
    case "node":
      return ref.nodeType;
    case "endpoint":
      return ref.parentNodeName;
    case "event":
      return `${ref.variant === "consume" ? "consume" : "publish"} · ${ref.parentNodeName}`;
    case "identityProvider":
      return ref.parentNodeName;
    case "testCase":
      return ref.targetNodeId ? "Test Case" : "Project Test";
  }
}

export function CanvasContextReferenceBadges({
  references,
  onRemove,
  compact = false,
}: {
  references: readonly CanvasContextReference[];
  onRemove?: (ref: CanvasContextReference) => void;
  compact?: boolean;
}) {
  if (!references || references.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1">
      {references.map((ref) => {
        const key = getCanvasContextReferenceKey(ref);
        const meta = KIND_META[ref.kind];
        const subtitle = getReferenceSubtitle(ref);
        return (
          <span
            key={key}
            title={`${meta.label}: ${ref.name} (${ref.id})`}
            className={`inline-flex items-center gap-1 rounded-md border font-medium max-w-full ${
              compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[11px]"
            } ${meta.badgeClass}`}
          >
            <ReferenceKindIcon kind={ref.kind} />
            <span className="truncate max-w-[160px]">{ref.name}</span>
            {subtitle && (
              <span className="opacity-70 text-[9px] truncate max-w-[90px]">
                {subtitle}
              </span>
            )}
            {onRemove && (
              <button
                type="button"
                onClick={() => onRemove(ref)}
                className="ml-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 p-0.5 cursor-pointer"
                aria-label={`Remove ${ref.name}`}
              >
                <X className="w-2.5 h-2.5" />
              </button>
            )}
          </span>
        );
      })}
    </div>
  );
}

interface CanvasContextOptionListProps {
  options: readonly CanvasContextReference[];
  selectedKeys: ReadonlySet<string>;
  onSelect: (ref: CanvasContextReference) => void;
  activeIndex?: number;
}

function CanvasContextOptionList({
  options,
  selectedKeys,
  onSelect,
  activeIndex = -1,
}: CanvasContextOptionListProps) {
  if (options.length === 0) {
    return (
      <div className="px-3 py-4 text-center text-[11px] text-muted-foreground">
        No matching nodes, endpoints, events, or test cases.
      </div>
    );
  }

  const orderedKinds: CanvasContextRefKind[] = [
    "node",
    "endpoint",
    "testCase",
    "event",
    "identityProvider",
  ];
  let flatIdx = -1;

  return (
    <div className="max-h-56 overflow-y-auto p-1 space-y-1.5">
      {orderedKinds.map((kind) => {
        const groupItems = options.filter((o) => o.kind === kind);
        if (groupItems.length === 0) return null;
        return (
          <div key={kind}>
            <div className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/75">
              {KIND_META[kind].groupLabel}
            </div>
            <div className="space-y-0.5">
              {groupItems.map((item) => {
                flatIdx += 1;
                const key = getCanvasContextReferenceKey(item);
                const isSelected = selectedKeys.has(key);
                const isHighlighted = flatIdx === activeIndex;
                const subtitle = getReferenceSubtitle(item);
                return (
                  <button
                    key={key}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onSelect(item);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-left text-xs transition-colors cursor-pointer ${
                      isHighlighted
                        ? "bg-accent text-accent-foreground"
                        : "hover:bg-accent/70 text-foreground"
                    } ${isSelected ? "opacity-65" : ""}`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <ReferenceKindIcon kind={item.kind} />
                      <span className="truncate font-medium">{item.name}</span>
                    </span>
                    <span className="text-[10px] text-muted-foreground shrink-0 truncate max-w-[110px]">
                      {isSelected ? "Added" : subtitle}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function CanvasContextInlineMentionMenu({
  open,
  options,
  selectedReferences,
  activeIndex,
  onSelect,
}: {
  open: boolean;
  options: readonly CanvasContextReference[];
  selectedReferences: readonly CanvasContextReference[];
  activeIndex: number;
  onSelect: (ref: CanvasContextReference) => void;
}) {
  const selectedKeys = useMemo(
    () => new Set(selectedReferences.map(getCanvasContextReferenceKey)),
    [selectedReferences],
  );

  if (!open) return null;

  return (
    <div className="mb-1.5 rounded-xl border border-sidebar-border bg-popover text-popover-foreground shadow-lg overflow-hidden">
      <div className="px-2.5 py-1.5 border-b border-sidebar-border/60 flex items-center justify-between text-[10px] text-muted-foreground">
        <span className="font-medium">Reference Canvas Entity (ID + Name)</span>
        <span>↑↓ navigate · Enter select · Esc close</span>
      </div>
      <CanvasContextOptionList
        options={options}
        selectedKeys={selectedKeys}
        onSelect={onSelect}
        activeIndex={activeIndex}
      />
    </div>
  );
}

export function CanvasContextPickerButton({
  options,
  selectedReferences,
  onSelect,
  disabled,
}: {
  options: readonly CanvasContextReference[];
  selectedReferences: readonly CanvasContextReference[];
  onSelect: (ref: CanvasContextReference) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(
    () => filterCanvasContextOptions(options, query),
    [options, query],
  );
  const selectedKeys = useMemo(
    () => new Set(selectedReferences.map(getCanvasContextReferenceKey)),
    [selectedReferences],
  );

  useEffect(() => {
    if (open) {
      setQuery("");
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={disabled || options.length === 0}
          title="Reference specific node, endpoint, event, or test case (@)"
          className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-foreground gap-1 rounded-md shrink-0"
        >
          <AtSign className="w-3 h-3" />
          <span className="hidden sm:inline">Context</span>
          {selectedReferences.length > 0 && (
            <span className="px-1 rounded bg-primary/15 text-primary text-[10px] font-semibold tabular-nums">
              {selectedReferences.length}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-72 p-0">
        <div className="p-2 border-b border-border/60 flex items-center gap-1.5">
          <Search className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search nodes, endpoints, tests..."
            className="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground"
          />
        </div>
        <CanvasContextOptionList
          options={filtered}
          selectedKeys={selectedKeys}
          onSelect={(ref) => {
            onSelect(ref);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
