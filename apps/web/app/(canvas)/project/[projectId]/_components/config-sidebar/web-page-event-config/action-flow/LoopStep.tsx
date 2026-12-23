"use client";

import React from "react";
import { Repeat } from "lucide-react";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import type { BackendNode, Endpoint, UIEventItem } from "@workspace/canvas";
import type { AvailablePath, FrontendActionStepDraft } from "./types";
import type { ComboboxOption } from "./ActionFlowCombobox";
import { FrontendFieldSourceInput } from "./FrontendFieldSourceInput";
import { SubActionStepList } from "./SubActionStepList";

export interface LoopStepProps {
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

export const LoopStep: React.FC<LoopStepProps> = ({
  draft,
  allSteps = [],
  stepIndex = 0,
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
  const loopKind = draft.loopKind || "for_each";
  const iterVar = draft.iteratorVariable || (loopKind === "for" ? "i" : "item");
  const maxIterations = draft.loopMaxIterations ?? 100;
  const forStart = draft.loopForStart ?? 0;
  const forEnd = draft.loopForEnd ?? 10;
  const forStep = draft.loopForStep ?? 1;

  return (
    <div className="flex flex-col gap-3 pt-1 text-xs">
      {/* Loop Configuration */}
      <div className="flex flex-col gap-2.5 p-2.5 rounded-lg bg-accent/15 border border-border/60">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-violet-500 dark:text-violet-400 flex items-center gap-1">
            <Repeat size={11} />
            Loop Configuration
          </span>
          <Select
            value={loopKind}
            onValueChange={(v) =>
              onChange({
                ...draft,
                loopKind: v as "for_each" | "while" | "for",
                iteratorVariable:
                  v === "for"
                    ? draft.iteratorVariable || "i"
                    : draft.iteratorVariable || "item",
              })
            }
          >
            <SelectTrigger className="h-6 w-[140px] text-[10px] bg-background">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="for_each" className="text-xs">
                For Each (Array)
              </SelectItem>
              <SelectItem value="for" className="text-xs">
                For Range (Counter)
              </SelectItem>
              <SelectItem value="while" className="text-xs">
                While (Condition)
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        {loopKind === "for_each" && (
          <div className="space-y-2">
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">
                Collection / Array Source
              </Label>
              <FrontendFieldSourceInput
                source={draft.loopSource || { kind: "state_var", stateKey: "" }}
                onChange={(loopSource) => onChange({ ...draft, loopSource })}
                allNodes={allNodes}
                allSteps={allSteps}
                stepIndex={stepIndex}
                endpoints={endpoints}
                webPageNodeId={webPageNodeId}
                actionId={actionId}
                incomingPaths={incomingPaths}
                isItemScoped={isItemScoped}
                itemKeyField={itemKeyField}
                itemSourceStateName={itemSourceStateName}
                itemPropSuggestions={itemPropSuggestions}
              />
            </div>

            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">
                Item Variable Name
              </Label>
              <Input
                value={iterVar}
                onChange={(e) =>
                  onChange({ ...draft, iteratorVariable: e.target.value })
                }
                placeholder="item"
                className="h-7 text-xs font-mono bg-background"
              />
            </div>
          </div>
        )}

        {loopKind === "for" && (
          <div className="grid grid-cols-4 gap-2">
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">Var</Label>
              <Input
                value={iterVar}
                onChange={(e) =>
                  onChange({ ...draft, iteratorVariable: e.target.value })
                }
                className="h-7 text-xs font-mono bg-background"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">Start</Label>
              <Input
                type="number"
                value={forStart}
                onChange={(e) =>
                  onChange({ ...draft, loopForStart: Number(e.target.value) || 0 })
                }
                className="h-7 text-xs font-mono bg-background"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">End (&lt;)</Label>
              <Input
                type="number"
                value={forEnd}
                onChange={(e) =>
                  onChange({ ...draft, loopForEnd: Number(e.target.value) || 0 })
                }
                className="h-7 text-xs font-mono bg-background"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">Step</Label>
              <Input
                type="number"
                value={forStep}
                onChange={(e) =>
                  onChange({ ...draft, loopForStep: Number(e.target.value) || 1 })
                }
                className="h-7 text-xs font-mono bg-background"
              />
            </div>
          </div>
        )}

        {loopKind === "while" && (
          <div className="grid grid-cols-12 gap-2">
            <div className="col-span-8 space-y-1">
              <Label className="text-[10px] text-muted-foreground">
                While Condition
              </Label>
              <Input
                value={draft.loopConditionExpr || ""}
                onChange={(e) =>
                  onChange({ ...draft, loopConditionExpr: e.target.value })
                }
                placeholder="e.g. hasMore === true"
                className="h-7 text-xs font-mono bg-background"
              />
            </div>
            <div className="col-span-4 space-y-1">
              <Label className="text-[10px] text-muted-foreground">
                Max Iters
              </Label>
              <Input
                type="number"
                value={maxIterations}
                onChange={(e) =>
                  onChange({
                    ...draft,
                    loopMaxIterations: Math.max(1, Number(e.target.value) || 100),
                  })
                }
                className="h-7 text-xs font-mono bg-background"
              />
            </div>
          </div>
        )}
      </div>

      {/* Loop Body Steps */}
      <SubActionStepList
        title={`Loop Body (${iterVar})`}
        badgeLabel="loop"
        variantColor="indigo"
        steps={draft.loopSteps || []}
        onChange={(loopSteps) => onChange({ ...draft, loopSteps })}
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
        emptyDescription="No steps inside this loop yet. Add actions to run on each iteration."
      />
    </div>
  );
};
