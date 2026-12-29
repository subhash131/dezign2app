import React, { useMemo } from "react";
import { useReactFlow, useStore } from "@xyflow/react";
import { Bot, Trash2 } from "lucide-react";
import type { LangGraphCanvasNode, LangGraphCanvasEdge } from "@workspace/canvas";
import { cn } from "@workspace/ui/lib/utils";
import {
  HANDLE_MIDDLEWARE_IN,
  LANGGRAPH_CANVAS_NODE_AGENT,
  LANGGRAPH_CANVAS_NODE_NODE,
  LANGGRAPH_CANVAS_NODE_STEP,
} from "../../constants";
import { isAgentToolTargetNode } from "../../hooks/utils/toolRefHelpers";
import {
  RefSelectorCombobox,
  type RefSelectorComboboxOption,
} from "./RefSelectorCombobox";

interface TargetAgentSelectorProps {
  refNodeId: string;
  sourceHandle: string;
  targetHandle: string;
  edgeStroke: string;
  accent: "emerald" | "purple";
}

function getAgentDisplayName(node: LangGraphCanvasNode): string {
  const data = node.data as { name?: string; label?: string } | undefined;
  return String(data?.name || data?.label || node.id);
}

/**
 * Shared Target Agent selector rendered inside `ToolRef` and `MiddlewareRef` nodes.
 * Manages outgoing reference->agent edges without needing to manually drag wires.
 */
export const TargetAgentSelector: React.FC<TargetAgentSelectorProps> = ({
  refNodeId,
  sourceHandle,
  targetHandle,
  edgeStroke,
  accent,
}) => {
  const { setEdges, setNodes } = useReactFlow<
    LangGraphCanvasNode,
    LangGraphCanvasEdge
  >();
  const allNodes = useStore((s) => s.nodes) as LangGraphCanvasNode[];
  const allEdges = useStore((s) => s.edges) as LangGraphCanvasEdge[];

  const availableAgents = useMemo(() => {
    return allNodes
      .filter((n) => isAgentToolTargetNode(n))
      .sort((a, b) =>
        getAgentDisplayName(a).localeCompare(getAgentDisplayName(b), undefined, {
          numeric: true,
          sensitivity: "base",
        }),
      );
  }, [allNodes]);

  const boundAgentIds = useMemo(() => {
    const seen = new Set<string>();
    const ids: string[] = [];
    for (const edge of allEdges) {
      if (edge.source === refNodeId && edge.targetHandle === targetHandle) {
        if (!seen.has(edge.target)) {
          seen.add(edge.target);
          ids.push(edge.target);
        }
      }
    }
    return ids;
  }, [allEdges, refNodeId, targetHandle]);

  const boundAgents = useMemo(() => {
    return boundAgentIds
      .map((aid) => availableAgents.find((a) => a.id === aid))
      .filter((a): a is LangGraphCanvasNode => Boolean(a));
  }, [availableAgents, boundAgentIds]);

  const unboundAgentOptions = useMemo<RefSelectorComboboxOption[]>(() => {
    return availableAgents
      .filter((agent) => !boundAgentIds.includes(agent.id))
      .map((agent) => ({
        value: agent.id,
        label: getAgentDisplayName(agent),
        hint:
          agent.type === LANGGRAPH_CANVAS_NODE_STEP
            ? "step"
            : String(
                (agent.data as { subType?: string } | undefined)?.subType ||
                  "agent",
              ),
      }));
  }, [availableAgents, boundAgentIds]);

  const syncAgentMiddlewareFlag = (
    nextEdges: readonly LangGraphCanvasEdge[],
    affectedAgentIds: readonly string[],
  ) => {
    if (targetHandle !== HANDLE_MIDDLEWARE_IN || affectedAgentIds.length === 0) {
      return;
    }
    const affectedSet = new Set(affectedAgentIds);
    setNodes((nds) =>
      nds.map((n) => {
        if (!affectedSet.has(n.id)) return n;
        const hasAnyMw = nextEdges.some(
          (e) => e.target === n.id && e.targetHandle === HANDLE_MIDDLEWARE_IN,
        );
        if (
          n.type === LANGGRAPH_CANVAS_NODE_NODE ||
          n.type === LANGGRAPH_CANVAS_NODE_AGENT
        ) {
          return {
            ...n,
            data: {
              ...n.data,
              middlewareConfig: {
                ...(n.data.middlewareConfig || {}),
                enabled: hasAnyMw,
              },
            },
          };
        }
        if (n.type === LANGGRAPH_CANVAS_NODE_STEP) {
          return {
            ...n,
            data: {
              ...n.data,
              middlewareConfig: {
                ...(n.data.middlewareConfig || {}),
                enabled: hasAnyMw,
              },
            },
          };
        }
        return n;
      }),
    );
  };

  const handleBindAgent = (agentId: string) => {
    if (!agentId || boundAgentIds.includes(agentId)) return;
    setEdges((eds) => {
      const exists = eds.some(
        (e) =>
          e.source === refNodeId &&
          e.target === agentId &&
          e.targetHandle === targetHandle,
      );
      if (exists) return eds;
      const newEdge: LangGraphCanvasEdge = {
        id: `xy-edge__${refNodeId}${sourceHandle}-${agentId}${targetHandle}`,
        source: refNodeId,
        sourceHandle,
        target: agentId,
        targetHandle,
        animated: true,
        style: { stroke: edgeStroke, strokeWidth: 2, strokeDasharray: "4 4" },
      };
      const nextEdges = [...eds, newEdge];
      syncAgentMiddlewareFlag(nextEdges, [agentId]);
      return nextEdges;
    });
  };

  const handleReplaceAgent = (oldAgentId: string, newAgentId: string) => {
    if (!newAgentId || oldAgentId === newAgentId || boundAgentIds.includes(newAgentId)) {
      return;
    }
    setEdges((eds) => {
      const filtered = eds.filter(
        (e) =>
          !(
            e.source === refNodeId &&
            e.target === oldAgentId &&
            e.targetHandle === targetHandle
          ),
      );
      const existsNew = filtered.some(
        (e) =>
          e.source === refNodeId &&
          e.target === newAgentId &&
          e.targetHandle === targetHandle,
      );
      const nextEdges = existsNew
        ? filtered
        : [
            ...filtered,
            {
              id: `xy-edge__${refNodeId}${sourceHandle}-${newAgentId}${targetHandle}`,
              source: refNodeId,
              sourceHandle,
              target: newAgentId,
              targetHandle,
              animated: true,
              style: {
                stroke: edgeStroke,
                strokeWidth: 2,
                strokeDasharray: "4 4",
              },
            },
          ];
      syncAgentMiddlewareFlag(nextEdges, [oldAgentId, newAgentId]);
      return nextEdges;
    });
  };

  const handleUnbindAgent = (agentId: string) => {
    setEdges((eds) => {
      const nextEdges = eds.filter(
        (e) =>
          !(
            e.source === refNodeId &&
            e.target === agentId &&
            e.targetHandle === targetHandle
          ),
      );
      syncAgentMiddlewareFlag(nextEdges, [agentId]);
      return nextEdges;
    });
  };

  const accentTextClass =
    accent === "emerald"
      ? "text-emerald-600 dark:text-emerald-400"
      : "text-purple-600 dark:text-purple-400";

  return (
    <div
      className="flex flex-col gap-1.5 pt-2 border-t border-border/50 nodrag"
      data-testid="target-agent-selector"
    >
      <div className="text-[9px] font-medium text-muted-foreground flex items-center justify-between">
        <span>Target Agent ({boundAgents.length})</span>
        <span
          className={cn(
            "font-mono text-[9px]",
            boundAgents.length > 0 ? accentTextClass : "text-muted-foreground/70",
          )}
        >
          {boundAgents.length > 0 ? `${boundAgents.length} connected` : "Unbound"}
        </span>
      </div>

      {boundAgents.length > 0 && (
        <div
          className={cn(
            "flex flex-col gap-1",
            boundAgents.length > 3 &&
              "max-h-[120px] overflow-y-auto hide-scrollbar nowheel",
          )}
        >
          {boundAgents.map((agent) => {
            const agentLabel = getAgentDisplayName(agent);
            return (
              <div
                key={agent.id}
                data-testid={`target-agent-row-${agent.id}`}
                className="flex items-center justify-between gap-1.5 px-1.5 py-1 rounded-lg bg-secondary/40 hover:bg-secondary/70 border border-border/50 transition-colors"
              >
                <Bot className={cn("w-3 h-3 shrink-0", accentTextClass)} />
                <RefSelectorCombobox
                  key={`${agent.id}:${agentLabel}`}
                  options={unboundAgentOptions}
                  onSelect={(opt) => handleReplaceAgent(agent.id, opt.value)}
                  placeholder={agentLabel}
                  emptyMessage="No other agent nodes available"
                  icon={Bot}
                  iconClassName={accentTextClass}
                  ariaLabel={`Select agent for ${agentLabel}`}
                  inputClassName="[&_input]:placeholder:text-foreground [&_input]:font-semibold"
                />
                <button
                  type="button"
                  className="p-1 rounded text-muted-foreground/60 hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer shrink-0"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleUnbindAgent(agent.id);
                  }}
                  title={`Disconnect from ${agentLabel}`}
                  aria-label={`Disconnect from ${agentLabel}`}
                >
                  <Trash2 size={11} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {availableAgents.length > 0 ? (
        (boundAgents.length === 0 || unboundAgentOptions.length > 0) && (
          <div data-testid="target-agent-add-picker">
            <RefSelectorCombobox
              options={unboundAgentOptions}
              onSelect={(opt) => handleBindAgent(opt.value)}
              placeholder={
                boundAgents.length > 0
                  ? "+ Bind another agent..."
                  : "Select Agent Node..."
              }
              emptyMessage="No agent nodes available"
              icon={Bot}
              iconClassName={accentTextClass}
              ariaLabel={
                boundAgents.length > 0
                  ? "Bind another agent node"
                  : "Select target agent node"
              }
              inputClassName="h-7 bg-background font-medium [&_input]:text-[10px] [&_input]:font-sans [&_input]:px-2"
            />
          </div>
        )
      ) : (
        <span className="text-[10px] text-muted-foreground italic">
          No Agent nodes on canvas.
        </span>
      )}
    </div>
  );
};
