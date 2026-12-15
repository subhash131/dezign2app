"use client";

import React, { useMemo, useState } from "react";
import { Layers, Plus, Trash2 } from "lucide-react";
import { Input } from "@workspace/ui/components/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import type { BackendNode, Endpoint, UIEventItem } from "@workspace/canvas";
import type {
  AvailablePath,
  FrontendActionStepDraft,
  FrontendParallelBranch,
} from "./types";
import type { ComboboxOption } from "./ActionFlowCombobox";
import { SubActionStepList } from "./SubActionStepList";

export interface ParallelStepProps {
  draft: FrontendActionStepDraft;
  allSteps?: FrontendActionStepDraft[];
  stepIndex?: number;
  allNodes?: BackendNode[];
  serviceNodes?: BackendNode[];
  endpoints?: (Endpoint & { nodeId: string })[];
  webPageNodeId?: string;
  actionId?: string;
  actionItem?: UIEventItem;
  isProtected?: boolean;
  incomingPaths?: AvailablePath[];
  isItemScoped?: boolean;
  itemKeyField?: string;
  itemSourceStateName?: string;
  itemPropSuggestions?: ComboboxOption[];
  onChange: (updated: FrontendActionStepDraft) => void;
}

export const ParallelStep: React.FC<ParallelStepProps> = ({
  draft,
  allNodes = [],
  serviceNodes = [],
  endpoints = [],
  webPageNodeId,
  actionId,
  actionItem,
  isProtected,
  incomingPaths,
  isItemScoped,
  itemKeyField,
  itemSourceStateName,
  itemPropSuggestions,
  onChange,
}) => {
  const branches = useMemo(
    () => draft.parallelBranches || [],
    [draft.parallelBranches],
  );
  const [activeTab, setActiveTab] = useState<number>(0);
  const failureMode = draft.failureMode || "all";

  const addBranch = () => {
    const nextBranch: FrontendParallelBranch = {
      id: `branch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: `Branch ${branches.length + 1}`,
      steps: [],
    };
    const nextBranches = [...branches, nextBranch];
    onChange({ ...draft, parallelBranches: nextBranches });
    setActiveTab(nextBranches.length - 1);
  };

  const updateBranch = (idx: number, updated: FrontendParallelBranch) => {
    const nextBranches = branches.map((b, i) => (i === idx ? updated : b));
    onChange({ ...draft, parallelBranches: nextBranches });
  };

  const removeBranch = (idx: number) => {
    const nextBranches = branches.filter((_, i) => i !== idx);
    onChange({ ...draft, parallelBranches: nextBranches });
    setActiveTab((prev) => Math.max(0, Math.min(prev, nextBranches.length - 1)));
  };

  const safeTab = Math.min(activeTab, Math.max(0, branches.length - 1));
  const currentBranch = branches[safeTab];

  return (
    <div className="flex flex-col gap-3 pt-1 text-xs">
      {/* Failure Mode Configuration */}
      <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-sky-500/10 border border-sky-500/20">
        <div className="flex flex-col">
          <span className="text-[10px] font-bold uppercase tracking-wider text-sky-500 dark:text-sky-400 flex items-center gap-1">
            <Layers size={11} />
            Parallel Strategy
          </span>
          <span className="text-[10px] text-muted-foreground">
            {failureMode === "all"
              ? "Promise.all — fails fast if any branch rejects"
              : "Promise.allSettled — runs all branches independently"}
          </span>
        </div>

        <Select
          value={failureMode}
          onValueChange={(v) =>
            onChange({ ...draft, failureMode: v as "all" | "allSettled" })
          }
        >
          <SelectTrigger className="h-6 w-[130px] text-[10px] bg-background">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all" className="text-xs">
              Promise.all
            </SelectItem>
            <SelectItem value="allSettled" className="text-xs">
              Promise.allSettled
            </SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Branch Tabs */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center flex-wrap gap-1 border-b border-border/40 pb-1">
          {branches.map((branch, idx) => (
            <div key={branch.id} className="flex items-center">
              <button
                type="button"
                className={`px-2.5 py-1 text-xs font-semibold rounded-t-md transition-colors flex items-center gap-1.5 ${
                  safeTab === idx
                    ? "bg-sky-500/15 text-sky-600 dark:text-sky-300 border-b-2 border-sky-500"
                    : "text-muted-foreground/70 hover:text-foreground hover:bg-accent/30"
                }`}
                onClick={() => setActiveTab(idx)}
              >
                <span>{branch.label || `Branch ${idx + 1}`}</span>
                {branch.steps.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-sky-500/25 text-sky-700 dark:text-sky-200">
                    {branch.steps.length}
                  </span>
                )}
              </button>
              {branches.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeBranch(idx)}
                  className="p-0.5 text-muted-foreground/60 hover:text-destructive transition-colors"
                  title="Remove branch"
                >
                  <Trash2 size={11} />
                </button>
              )}
            </div>
          ))}

          <button
            type="button"
            onClick={addBranch}
            className="flex items-center gap-1 px-2 py-1 text-[10px] font-medium rounded border border-dashed border-border/60 text-muted-foreground hover:text-foreground hover:bg-accent/30 transition-colors"
          >
            <Plus size={10} />
            <span>Add Branch</span>
          </button>
        </div>

        {currentBranch && (
          <div className="space-y-2">
            <Input
              value={currentBranch.label}
              onChange={(e) =>
                updateBranch(safeTab, { ...currentBranch, label: e.target.value })
              }
              placeholder="Branch label"
              className="h-6 text-[11px] bg-background"
            />

            <SubActionStepList
              title={currentBranch.label || `Branch ${safeTab + 1}`}
              badgeLabel="parallel"
              variantColor="indigo"
              steps={currentBranch.steps}
              onChange={(steps) =>
                updateBranch(safeTab, { ...currentBranch, steps })
              }
              allNodes={allNodes}
              serviceNodes={serviceNodes}
              endpoints={endpoints}
              webPageNodeId={webPageNodeId}
              actionId={actionId}
              actionItem={actionItem}
              isProtected={isProtected}
              incomingPaths={incomingPaths}
              isItemScoped={isItemScoped}
              itemKeyField={itemKeyField}
              itemSourceStateName={itemSourceStateName}
              itemPropSuggestions={itemPropSuggestions}
              emptyDescription="No steps in this parallel branch yet."
            />
          </div>
        )}
      </div>
    </div>
  );
};
