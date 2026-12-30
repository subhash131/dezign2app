import React, { useMemo, useState } from "react";
import {
  GitBranch,
  Variable,
  Code2,
  Plus,
  Trash,
  CornerDownRight,
} from "lucide-react";
import { LocalInput } from "../../../../common";
import { Label } from "@workspace/ui/components/label";
import { Button } from "@workspace/ui/components/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import type { LangGraphStateChannel } from "@/types/canvas";
import type {
  StepNodeData,
  LangGraphRouterBranch,
  LangGraphRouterBranchOperator,
  LangGraphCanvasNode,
  LangGraphCanvasEdge,
} from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_NODE,
  LANGGRAPH_CANVAS_NODE_AGENT,
  LANGGRAPH_CANVAS_NODE_STEP,
  LANGGRAPH_CANVAS_NODE_AGENT_REF,
  LANGGRAPH_CANVAS_NODE_NODE_REF,
  LANGGRAPH_CANVAS_NODE_PORT,
  LANGGRAPH_CANVAS_NODE_END,
  NODE_ID_END,
} from "../../constants";

export interface RouterTargetOption {
  id: string;
  label: string;
  kind: string;
  isEnd: boolean;
}

const ROUTER_TARGET_NODE_TYPES = new Set<string>([
  LANGGRAPH_CANVAS_NODE_NODE,
  LANGGRAPH_CANVAS_NODE_AGENT,
  LANGGRAPH_CANVAS_NODE_STEP,
  LANGGRAPH_CANVAS_NODE_AGENT_REF,
  LANGGRAPH_CANVAS_NODE_NODE_REF,
  LANGGRAPH_CANVAS_NODE_PORT,
  LANGGRAPH_CANVAS_NODE_END,
]);

/**
 * Returns sorted candidate target nodes on the canvas for a router branch,
 * excluding the router node itself and placing terminal `END` last.
 */
export function getRouterTargetOptions(
  nodes: readonly LangGraphCanvasNode[] = [],
  currentRouterId?: string | null,
): RouterTargetOption[] {
  const options: RouterTargetOption[] = [];

  for (const node of nodes) {
    if (!node.type || !ROUTER_TARGET_NODE_TYPES.has(node.type)) continue;
    if (currentRouterId && node.id === currentRouterId) continue;

    const isEnd = node.type === LANGGRAPH_CANVAS_NODE_END;
    const data = node.data as
      | { name?: string; label?: string; stepType?: string; subType?: string }
      | undefined;

    const label = isEnd
      ? "END"
      : String(data?.name || data?.label || node.id);

    const kind = isEnd
      ? "Terminal"
      : node.type === LANGGRAPH_CANVAS_NODE_AGENT_REF ||
          node.type === LANGGRAPH_CANVAS_NODE_NODE_REF
        ? "Agent Ref"
        : node.type === LANGGRAPH_CANVAS_NODE_PORT
          ? "Port"
          : node.type === LANGGRAPH_CANVAS_NODE_STEP
            ? data?.stepType || "Step"
            : data?.subType || "Agent";

    options.push({ id: node.id, label, kind, isEnd });
  }

  return options.sort((a, b) => {
    if (a.isEnd !== b.isEnd) return a.isEnd ? 1 : -1;
    return a.label.localeCompare(b.label, undefined, {
      numeric: true,
      sensitivity: "base",
    });
  });
}

/**
 * Resolves the active target canvas node ID for a router branch from either
 * a live canvas edge (`sourceHandle === branch.id`) or `branch.targetId`.
 */
export function resolveRouterBranchTargetValue(
  branch: Pick<LangGraphRouterBranch, "id" | "targetId">,
  edges: readonly LangGraphCanvasEdge[] = [],
  nodes: readonly LangGraphCanvasNode[] = [],
  currentRouterId?: string | null,
): string {
  const connectedEdge = currentRouterId
    ? edges.find(
        (e) => e.source === currentRouterId && e.sourceHandle === branch.id,
      )
    : undefined;
  const rawTarget = connectedEdge?.target || branch.targetId || "";
  if (!rawTarget) return "";

  if (
    rawTarget === NODE_ID_END ||
    rawTarget === "__end__" ||
    rawTarget.toLowerCase() === "end"
  ) {
    const endNode = nodes.find((n) => n.type === LANGGRAPH_CANVAS_NODE_END);
    return endNode?.id || NODE_ID_END;
  }
  return rawTarget;
}

/**
 * Formats the display label used on a router branch's outgoing canvas edge.
 */
export function formatRouterBranchEdgeLabel(
  branch: Pick<
    LangGraphRouterBranch,
    "label" | "isDefault" | "field" | "operator" | "value"
  >,
): string {
  const fieldStr = branch.field
    ? branch.field.startsWith("state.")
      ? branch.field
      : `state.${branch.field}`
    : "state";
  return (
    branch.label ||
    (branch.isDefault
      ? "Default"
      : `${fieldStr} ${branch.operator} '${branch.value ?? ""}'`)
  );
}

interface RouterNodeInspectorProps {
  selectedStepData: StepNodeData;
  onUpdateStep: (changes: Partial<StepNodeData>) => void;
  stateChannels?: LangGraphStateChannel[];
  selectedNodeId?: string | null;
  nodes?: LangGraphCanvasNode[];
  edges?: LangGraphCanvasEdge[];
  onSyncRouterBranchEdge?: (
    branchId: string,
    targetCanvasNodeId: string | null | undefined,
    edgeLabel?: string,
  ) => void;
}

export function RouterNodeInspector({
  selectedStepData,
  onUpdateStep,
  stateChannels,
  selectedNodeId,
  nodes = [],
  edges = [],
  onSyncRouterBranchEdge,
}: RouterNodeInspectorProps) {
  const [showCustomInput, setShowCustomInput] = useState(false);
  const routerConfig = selectedStepData.routerConfig;
  const branches = routerConfig?.branches || [];
  const activeBranchIdx = Math.max(
    0,
    branches.findIndex((b) => b.id === selectedStepData.activeBranchId),
  );
  const activeBranch = branches[activeBranchIdx];

  const availableChannels =
    stateChannels && stateChannels.length > 0
      ? stateChannels
      : selectedStepData.availableStateChannels || [];

  const targetOptions = useMemo(
    () => getRouterTargetOptions(nodes, selectedNodeId),
    [nodes, selectedNodeId],
  );

  const updateBranches = (
    nextBranches: LangGraphRouterBranch[],
    extra?: Partial<StepNodeData>,
  ) => {
    onUpdateStep({
      routerConfig: {
        ...routerConfig,
        branches: nextBranches,
      },
      ...extra,
    });
  };

  const handleAddRoute = () => {
    const newBranchId = `b_${Date.now()}`;
    const newBranch: LangGraphRouterBranch = {
      id: newBranchId,
      label: `Route ${branches.length + 1}`,
      field: availableChannels[0]?.key || "messages",
      operator: "eq" as const,
      value: "",
      isDefault: false,
    };
    updateBranches([...branches, newBranch], { activeBranchId: newBranchId });
  };

  const handleDeleteRoute = (branchId: string) => {
    const updated = branches.filter((b) => b.id !== branchId);
    const nextActive = updated[0]?.id;
    updateBranches(updated, { activeBranchId: nextActive });
    onSyncRouterBranchEdge?.(branchId, null);
  };

  if (!activeBranch) {
    return (
      <div className="flex flex-col gap-3 p-4 rounded-xl border bg-card/50 text-xs text-muted-foreground text-center">
        <span>No route defined for this router node.</span>
        <Button
          size="sm"
          variant="outline"
          className="h-7 text-xs gap-1 border-sky-500/40 text-sky-400 hover:bg-sky-500/10 mx-auto"
          onClick={handleAddRoute}
        >
          <Plus className="w-3.5 h-3.5" /> Add First Route
        </Button>
      </div>
    );
  }

  const isMatchedChannel = availableChannels.some(
    (c) => c.key === activeBranch.field,
  );
  const currentSelectValue = isMatchedChannel ? activeBranch.field : "custom";

  const currentTargetValue = resolveRouterBranchTargetValue(
    activeBranch,
    edges,
    nodes,
    selectedNodeId,
  );

  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card/50 p-4 shadow-sm backdrop-blur-sm">
      <div className="flex items-center justify-between border-b border-border/50 pb-2.5">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
          <GitBranch className="w-3.5 h-3.5 text-sky-400" /> Route Config
        </span>
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            className="h-6 text-[10px] gap-1 border-sky-500/40 text-sky-400 hover:bg-sky-500/10 px-2"
            onClick={handleAddRoute}
          >
            <Plus className="w-3 h-3" /> Add Route
          </Button>
          {branches.length > 1 && (
            <Select
              value={activeBranch.id}
              onValueChange={(val) => onUpdateStep({ activeBranchId: val })}
            >
              <SelectTrigger className="h-6 text-xs bg-background border border-border/60 w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {branches.map((b, idx) => (
                  <SelectItem key={b.id || idx} value={b.id}>
                    {b.label || (b.isDefault ? "Default" : `Route ${idx + 1}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {branches.length > 0 && (
            <Button
              size="icon"
              variant="ghost"
              className="h-6 w-6 text-muted-foreground hover:text-destructive"
              onClick={() => handleDeleteRoute(activeBranch.id)}
              title="Delete current route"
            >
              <Trash className="w-3.5 h-3.5" />
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-3 text-xs">
        <div className="flex flex-col gap-1.5">
          <Label className="text-xs font-medium">Route Label</Label>
          <LocalInput
            className="h-8 text-xs bg-background/50"
            placeholder="Route Label (e.g. If success)"
            value={activeBranch.label || ""}
            onChange={(e) => {
              const updatedBranch: LangGraphRouterBranch = {
                ...activeBranch,
                label: e.target.value,
              };
              const updated = [...branches];
              updated[activeBranchIdx] = updatedBranch;
              updateBranches(updated);
              onSyncRouterBranchEdge?.(
                activeBranch.id,
                undefined,
                formatRouterBranchEdgeLabel(updatedBranch),
              );
            }}
          />
        </div>

        <div className="flex flex-col gap-3 pt-3 border-t border-border/50">
          {/* Global State Variable Selection */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-medium flex items-center gap-1.5 text-foreground">
                <Variable className="w-3.5 h-3.5 text-sky-400" /> Global State
                Variable
              </Label>
              <button
                type="button"
                className="text-[10px] text-sky-400 hover:underline flex items-center gap-1 font-mono"
                onClick={() => setShowCustomInput(!showCustomInput)}
              >
                <Code2 className="w-3 h-3" />
                {showCustomInput ? "Use Dropdown" : "Custom Path"}
              </button>
            </div>

            {!showCustomInput && availableChannels.length > 0 ? (
              <Select
                value={currentSelectValue}
                onValueChange={(val) => {
                  if (val === "custom") {
                    setShowCustomInput(true);
                    return;
                  }
                  const updated = [...branches];
                  updated[activeBranchIdx] = { ...activeBranch, field: val };
                  updateBranches(updated);
                }}
              >
                <SelectTrigger className="h-8 text-xs bg-background/50 font-mono">
                  <SelectValue placeholder="Select State Variable..." />
                </SelectTrigger>
                <SelectContent>
                  {availableChannels
                    .filter((ch) => Boolean(ch.key?.trim()))
                    .map((ch) => (
                      <SelectItem key={ch.key} value={ch.key}>
                        <span className="font-mono text-sky-400 font-semibold">
                          state.{ch.key}
                        </span>
                        <span className="text-[10px] text-muted-foreground ml-2">
                          ({ch.customTypeName || ch.type})
                        </span>
                      </SelectItem>
                    ))}
                  <SelectItem value="custom">
                    <span className="italic text-muted-foreground">
                      Custom Property / Expression...
                    </span>
                  </SelectItem>
                </SelectContent>
              </Select>
            ) : null}

            {(showCustomInput || availableChannels.length === 0) && (
              <LocalInput
                className="h-8 text-xs bg-background/50 font-mono"
                placeholder="e.g. intent, messages, or messages[-1].content"
                value={activeBranch.field || ""}
                onChange={(e) => {
                  const updated = [...branches];
                  updated[activeBranchIdx] = {
                    ...activeBranch,
                    field: e.target.value,
                  };
                  updateBranches(updated);
                }}
              />
            )}
            <span className="text-[10px] text-muted-foreground font-mono">
              Comparing left side:{" "}
              <code className="text-sky-400">
                state.{activeBranch.field || "variable"}
              </code>
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label className="text-xs">Comparison Operator</Label>
            <Select
              value={activeBranch.operator}
              onValueChange={(v: string) => {
                const updated = [...branches];
                updated[activeBranchIdx] = {
                  ...activeBranch,
                  operator: v as LangGraphRouterBranchOperator,
                };
                updateBranches(updated);
              }}
            >
              <SelectTrigger className="h-8 text-xs bg-background/50 font-mono">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="eq">== (equal)</SelectItem>
                <SelectItem value="neq">!= (not equal)</SelectItem>
                <SelectItem value="gt">&gt; (greater than)</SelectItem>
                <SelectItem value="gte">
                  &gt;= (greater than or equal)
                </SelectItem>
                <SelectItem value="lt">&lt; (less than)</SelectItem>
                <SelectItem value="lte">&lt;= (less than or equal)</SelectItem>
                <SelectItem value="contains">contains</SelectItem>
                <SelectItem value="is_not_null">is not null</SelectItem>
                <SelectItem value="has_tool_calls">has tool calls</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label className="text-xs">Target Value</Label>
            <LocalInput
              className="h-8 text-xs bg-background/50 font-mono"
              placeholder="e.g. success, support, true, 100"
              value={activeBranch.value || ""}
              onChange={(e) => {
                const updated = [...branches];
                updated[activeBranchIdx] = {
                  ...activeBranch,
                  value: e.target.value,
                };
                updateBranches(updated);
              }}
            />
          </div>

          {/* Target Node Selection */}
          <div className="flex flex-col gap-1.5 pt-3 border-t border-border/50">
            <Label className="text-xs font-medium flex items-center gap-1.5 text-foreground">
              <CornerDownRight className="w-3.5 h-3.5 text-sky-400" />
              {activeBranch.isDefault
                ? "Default Route Target"
                : "Target Node (If Condition Is True)"}
            </Label>
            <Select
              value={currentTargetValue || "__none__"}
              onValueChange={(val) => {
                const updated = [...branches];
                if (val === "__none__") {
                  const nextBranch: LangGraphRouterBranch = {
                    ...activeBranch,
                    targetId: undefined,
                  };
                  updated[activeBranchIdx] = nextBranch;
                  updateBranches(updated);
                  onSyncRouterBranchEdge?.(activeBranch.id, null);
                  return;
                }

                const matchedOption = targetOptions.find((o) => o.id === val);
                const branchTargetId = matchedOption?.isEnd ? NODE_ID_END : val;
                const nextBranch: LangGraphRouterBranch = {
                  ...activeBranch,
                  targetId: branchTargetId,
                };
                updated[activeBranchIdx] = nextBranch;
                updateBranches(updated);
                onSyncRouterBranchEdge?.(
                  activeBranch.id,
                  val,
                  formatRouterBranchEdgeLabel(nextBranch),
                );
              }}
            >
              <SelectTrigger className="h-8 text-xs bg-background/50">
                <SelectValue placeholder="Select target node..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">
                  <span className="text-muted-foreground italic">
                    Not connected
                  </span>
                </SelectItem>
                {targetOptions.map((opt) => (
                  <SelectItem key={opt.id} value={opt.id}>
                    <span className="font-medium">{opt.label}</span>
                    <span className="text-[10px] text-muted-foreground ml-2">
                      ({opt.kind})
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>
    </div>
  );
}
