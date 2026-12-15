"use client";

import React, { useState } from "react";
import { ShieldAlert } from "lucide-react";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import type { BackendNode, Endpoint, UIEventItem } from "@workspace/canvas";
import type { AvailablePath, FrontendActionStepDraft } from "./types";
import type { ComboboxOption } from "./ActionFlowCombobox";
import { SubActionStepList } from "./SubActionStepList";

export interface TryCatchStepProps {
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

export const TryCatchStep: React.FC<TryCatchStepProps> = ({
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
  const [activeTab, setActiveTab] = useState<"try" | "catch">("try");
  const tryCount = draft.trySteps?.length ?? 0;
  const catchCount = draft.catchSteps?.length ?? 0;
  const catchErrorVar = draft.catchErrorVariable || "caughtError";

  return (
    <div className="flex flex-col gap-3 pt-1 text-xs">
      <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-accent/15 border border-border/60">
        <span className="text-[10px] font-bold uppercase tracking-wider text-rose-500 dark:text-rose-400 flex items-center gap-1">
          <ShieldAlert size={11} />
          Try / Catch
        </span>
        <div className="flex items-center gap-1.5">
          <Label className="text-[10px] text-muted-foreground">Error Var:</Label>
          <Input
            value={catchErrorVar}
            onChange={(e) =>
              onChange({ ...draft, catchErrorVariable: e.target.value })
            }
            placeholder="caughtError"
            className="h-6 w-[120px] text-[10px] font-mono bg-background"
          />
        </div>
      </div>

      {/* TRY / CATCH Branch Tabs */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-1 border-b border-border/40 pb-1">
          <button
            type="button"
            className={`px-3 py-1 text-xs font-semibold rounded-t-md transition-colors flex items-center gap-1.5 ${
              activeTab === "try"
                ? "bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border-b-2 border-indigo-500"
                : "text-muted-foreground/70 hover:text-foreground hover:bg-accent/30"
            }`}
            onClick={() => setActiveTab("try")}
          >
            <span>TRY Block</span>
            {tryCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-indigo-500/25 text-indigo-700 dark:text-indigo-200">
                {tryCount}
              </span>
            )}
          </button>

          <button
            type="button"
            className={`px-3 py-1 text-xs font-semibold rounded-t-md transition-colors flex items-center gap-1.5 ${
              activeTab === "catch"
                ? "bg-rose-500/15 text-rose-600 dark:text-rose-300 border-b-2 border-rose-500"
                : "text-muted-foreground/70 hover:text-foreground hover:bg-accent/30"
            }`}
            onClick={() => setActiveTab("catch")}
          >
            <span>CATCH Block</span>
            {catchCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-rose-500/25 text-rose-700 dark:text-rose-200">
                {catchCount}
              </span>
            )}
          </button>
        </div>

        {activeTab === "try" ? (
          <SubActionStepList
            title="TRY Block"
            badgeLabel="try"
            variantColor="indigo"
            steps={draft.trySteps || []}
            onChange={(trySteps) => onChange({ ...draft, trySteps })}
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
            emptyDescription="No steps in the TRY block yet. Add actions that may throw errors."
          />
        ) : (
          <SubActionStepList
            title={`CATCH Block (${catchErrorVar})`}
            badgeLabel="catch"
            variantColor="rose"
            parentOutputVariable={catchErrorVar}
            steps={draft.catchSteps || []}
            onChange={(catchSteps) => onChange({ ...draft, catchSteps })}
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
            emptyDescription="No steps in the CATCH block yet. Add error notifications or fallback actions."
          />
        )}
      </div>
    </div>
  );
};
