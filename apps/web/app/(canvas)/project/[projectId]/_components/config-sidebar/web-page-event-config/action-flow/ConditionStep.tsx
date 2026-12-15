import React, { useMemo, useState } from "react";
import { GitBranch } from "lucide-react";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import type { BackendNode, Endpoint, UIEventItem } from "@workspace/canvas";
import type { AvailablePath, FrontendActionStepDraft } from "./types";
import { ActionFlowCombobox, type ComboboxOption } from "./ActionFlowCombobox";
import { extractPageMappingContext } from "./fieldSourceUtils";
import { SubActionStepList } from "./SubActionStepList";

export interface ConditionStepProps {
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

const CONDITION_PRESETS = [
  "isFormValid === true",
  "currentUser != null",
  "selectedFile != null",
  "fileSize <= 5000000",
  "status === 'success'",
];

export const ConditionStep: React.FC<ConditionStepProps> = ({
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
  itemPropSuggestions = [],
  onChange,
}) => {
  const [activeTab, setActiveTab] = useState<"then" | "else">("then");
  const expr = draft.conditionExpr || "";

  const thenCount = draft.thenSteps?.length ?? 0;
  const elseCount = draft.elseSteps?.length ?? 0;

  const mappingCtx = useMemo(
    () => extractPageMappingContext(allNodes, webPageNodeId),
    [allNodes, webPageNodeId],
  );

  const variableOptions = useMemo<ComboboxOption[]>(() => {
    const opts: ComboboxOption[] = [];
    const seen = new Set<string>();
    const pushOpt = (opt: ComboboxOption) => {
      if (!opt.value || seen.has(opt.value)) return;
      seen.add(opt.value);
      opts.push(opt);
    };

    for (const s of allSteps.slice(0, stepIndex)) {
      if (s.outputVariable) {
        pushOpt({
          value: s.outputVariable,
          label: `${s.outputVariable} (step output)`,
          description: s.name || s.type,
        });
      }
    }

    for (const st of mappingCtx.allStateVarOptions) {
      pushOpt(st);
    }

    for (const prop of itemPropSuggestions) {
      pushOpt({
        ...prop,
        value: prop.value.startsWith("item.") ? prop.value : `item.${prop.value}`,
      });
    }

    for (const p of incomingPaths || []) {
      pushOpt({
        value: p.path,
        label: p.path,
        type: p.type,
        description: p.description,
      });
    }

    return opts;
  }, [allSteps, stepIndex, mappingCtx.allStateVarOptions, itemPropSuggestions, incomingPaths]);

  const handleInsertVariable = (varName: string) => {
    if (!varName) return;
    const trimmed = expr.trim();
    const nextExpr = trimmed ? `${trimmed} && ${varName}` : varName;
    onChange({ ...draft, conditionExpr: nextExpr });
  };

  return (
    <div className="flex flex-col gap-3 pt-1 text-xs">
      {/* Condition Expression (IF) */}
      <div className="flex flex-col gap-2 p-2.5 rounded-lg bg-accent/15 border border-border/60">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-500 dark:text-amber-400 flex items-center gap-1">
            <GitBranch size={11} />
            Condition (IF)
          </span>
          <span className="text-[10px] text-muted-foreground">
            Runs client-side
          </span>
        </div>

        <div className="space-y-1">
          <Label className="text-[10px] text-muted-foreground">
            Condition Expression
          </Label>
          <Input
            value={expr}
            onChange={(e) => onChange({ ...draft, conditionExpr: e.target.value })}
            placeholder="e.g. isFormValid === true || selectedFile != null"
            className="h-7 text-xs bg-background font-mono"
          />
        </div>

        {variableOptions.length > 0 && (
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">
              Insert Variable / Step Output
            </Label>
            <ActionFlowCombobox
              value=""
              onChange={handleInsertVariable}
              options={variableOptions}
              placeholder="Pick state var, item prop, or step output..."
            />
          </div>
        )}

        <div className="space-y-1">
          <span className="text-[10px] text-muted-foreground">Quick Presets:</span>
          <div className="flex flex-wrap gap-1">
            {CONDITION_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => onChange({ ...draft, conditionExpr: preset })}
                className="text-[10px] px-1.5 py-0.5 rounded border border-border/60 bg-muted/30 hover:bg-muted font-mono text-muted-foreground hover:text-foreground transition-colors"
              >
                {preset}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* THEN / ELSE Branch Tabs */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-1 border-b border-border/40 pb-1">
          <button
            type="button"
            className={`px-3 py-1 text-xs font-semibold rounded-t-md transition-colors flex items-center gap-1.5 ${
              activeTab === "then"
                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-b-2 border-emerald-500"
                : "text-muted-foreground/70 hover:text-foreground hover:bg-accent/30"
            }`}
            onClick={() => setActiveTab("then")}
          >
            <span>THEN (If True)</span>
            {thenCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-emerald-500/25 text-emerald-700 dark:text-emerald-200">
                {thenCount}
              </span>
            )}
          </button>

          <button
            type="button"
            className={`px-3 py-1 text-xs font-semibold rounded-t-md transition-colors flex items-center gap-1.5 ${
              activeTab === "else"
                ? "bg-rose-500/15 text-rose-600 dark:text-rose-300 border-b-2 border-rose-500"
                : "text-muted-foreground/70 hover:text-foreground hover:bg-accent/30"
            }`}
            onClick={() => setActiveTab("else")}
          >
            <span>ELSE (If False)</span>
            {elseCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-rose-500/25 text-rose-700 dark:text-rose-200">
                {elseCount}
              </span>
            )}
          </button>
        </div>

        {/* Branch Step List */}
        {activeTab === "then" ? (
          <SubActionStepList
            title="THEN Branch (If True)"
            badgeLabel="then"
            variantColor="emerald"
            steps={draft.thenSteps || []}
            onChange={(thenSteps) => onChange({ ...draft, thenSteps })}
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
            emptyDescription="No steps in the THEN branch yet. Add actions to run when the condition is true."
          />
        ) : (
          <SubActionStepList
            title="ELSE Branch (If False)"
            badgeLabel="else"
            variantColor="rose"
            steps={draft.elseSteps || []}
            onChange={(elseSteps) => onChange({ ...draft, elseSteps })}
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
            emptyDescription="No steps in the ELSE branch yet. Add actions to run when the condition is false."
          />
        )}
      </div>
    </div>
  );
};
