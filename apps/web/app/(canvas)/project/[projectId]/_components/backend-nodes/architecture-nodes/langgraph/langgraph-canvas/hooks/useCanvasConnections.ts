import { useCallback } from "react";
import {
  Connection,
  NodeChange,
  EdgeChange,
  applyNodeChanges,
  applyEdgeChanges,
  addEdge,
} from "@xyflow/react";
import {
  type LangGraphCanvasNode,
  type LangGraphCanvasEdge,
  type StepNode,
  type CanvasNode,
  type LangGraphRouterBranch,
  type LangGraphLLMNode,
  type LangGraphLLMRefNode,
  type LangGraphMiddlewareRefNode,
  type LangGraphToolRefNode,
  type MiddlewareNode,
  type OutputNode,
} from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_STEP,
  LANGGRAPH_CANVAS_NODE_NODE,
  LANGGRAPH_CANVAS_NODE_AGENT,
  LANGGRAPH_CANVAS_NODE_LLM,
  LANGGRAPH_CANVAS_NODE_LLM_REF,
  LANGGRAPH_CANVAS_NODE_TOOL,
  LANGGRAPH_CANVAS_NODE_TOOL_REF,
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
  LANGGRAPH_CANVAS_NODE_MEMORY,
  LANGGRAPH_CANVAS_NODE_MEMORY_REF,
  LANGGRAPH_CANVAS_NODE_STATE_REDUCER_REF,
  LANGGRAPH_CANVAS_NODE_OUTPUT,
  LANGGRAPH_CANVAS_NODE_TRANSFORMER,
  LANGGRAPH_CANVAS_NODE_TRANSFORMER_REF,
  LANGGRAPH_CANVAS_NODE_TYPES,
  LANGGRAPH_CANVAS_NODE_TYPES_REF,
  HANDLE_LLM_IN,
  HANDLE_LLM_OUT,
  HANDLE_TOOL_IN,
  HANDLE_TOOL_OUT,
  HANDLE_MIDDLEWARE_IN,
  HANDLE_MIDDLEWARE_OUT,
  HANDLE_MEMORY_IN,
  HANDLE_MEMORY_OUT,
  HANDLE_STATE_IN,
  HANDLE_STATE_OUT,
  HANDLE_TRANSFORMER_IN,
  HANDLE_TRANSFORMER_OUT,
  HANDLE_TYPES_IN,
  HANDLE_TYPES_OUT,
  DEFAULT_LLM_PROVIDER,
  DEFAULT_LLM_MODEL,
  getToolRefIds,
  getMiddlewareRefIds,
} from "../constants";
import {
  computeToolRefLabel,
  isAgentToolTargetNode,
} from "./utils/toolRefHelpers";
import {
  computeMiddlewareRefLabel,
  isAgentMiddlewareTargetNode,
} from "./utils/middlewareRefHelpers";

function isOutputNode(node: LangGraphCanvasNode): node is OutputNode {
  return node.type === LANGGRAPH_CANVAS_NODE_OUTPUT;
}

function isToolRefNode(node: LangGraphCanvasNode): node is LangGraphToolRefNode {
  return node.type === LANGGRAPH_CANVAS_NODE_TOOL_REF;
}

function isMiddlewareRefNode(
  node: LangGraphCanvasNode,
): node is LangGraphMiddlewareRefNode {
  return node.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF;
}

function isMiddlewareNode(node: LangGraphCanvasNode): node is MiddlewareNode {
  return node.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE;
}

function isLLMNode(
  node?: LangGraphCanvasNode | null,
): node is LangGraphLLMNode {
  return node?.type === LANGGRAPH_CANVAS_NODE_LLM;
}

function isAgentOrStepNode(
  node?: LangGraphCanvasNode | null,
): node is CanvasNode | StepNode {
  return (
    node?.type === LANGGRAPH_CANVAS_NODE_NODE ||
    node?.type === LANGGRAPH_CANVAS_NODE_AGENT ||
    node?.type === LANGGRAPH_CANVAS_NODE_STEP
  );
}

interface UseCanvasConnectionsProps {
  nodes: LangGraphCanvasNode[];
  edges?: LangGraphCanvasEdge[];
  setNodes: React.Dispatch<React.SetStateAction<LangGraphCanvasNode[]>>;
  setEdges: React.Dispatch<React.SetStateAction<LangGraphCanvasEdge[]>>;
}

export function useCanvasConnections({
  nodes,
  edges,
  setNodes,
  setEdges,
}: UseCanvasConnectionsProps) {
  const onNodesChange = useCallback(
    (changes: NodeChange<LangGraphCanvasNode>[]) => {
      // LangGraph canvas handles intentional node deletion directly via handleDeleteSelected / handleDeleteStep.
      // onNodesChange should never remove nodes while typing or from uncontrolled ReactFlow key events.
      const effectiveChanges = changes.filter((c) => c.type !== "remove");

      if (effectiveChanges.length === 0) return;

      setNodes((nds) => applyNodeChanges<LangGraphCanvasNode>(effectiveChanges, nds));
    },
    [setNodes],
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      // Prevent accidental edge deletion when user is typing in an input/textarea/inspector
      const activeEl = typeof document !== "undefined" ? document.activeElement : null;
      const isTyping =
        activeEl instanceof HTMLElement &&
        (activeEl.tagName === "INPUT" ||
          activeEl.tagName === "TEXTAREA" ||
          activeEl.tagName === "SELECT" ||
          activeEl.isContentEditable ||
          Boolean(
            activeEl.closest(
              "input, textarea, select, [contenteditable='true'], [role='textbox'], [role='combobox'], [data-inspector], .inspector-sidebar, .nodrag, .nowheel, .nopan, .nokey"
            )
          ));

      const effectiveChanges = isTyping
        ? changes.filter((c) => c.type !== "remove")
        : changes;

      const removedEdgeIds = new Set(
        effectiveChanges.filter((c) => c.type === "remove").map((c) => c.id),
      );

      if (removedEdgeIds.size > 0) {
        setEdges((eds) => {
          const removedEdges = eds.filter((e) => removedEdgeIds.has(e.id));
          const removedLlmTargets = removedEdges
            .filter((e) => e.targetHandle === HANDLE_LLM_IN)
            .map((e) => e.target);

          if (removedLlmTargets.length > 0) {
            setNodes((nds) =>
              nds.map((n) => {
                if (removedLlmTargets.includes(n.id)) {
                  const hasRemaining = eds.some(
                    (e) =>
                      !removedEdgeIds.has(e.id) &&
                      e.target === n.id &&
                      e.targetHandle === HANDLE_LLM_IN,
                  );
                  if (!hasRemaining) {
                    if (
                      n.type === LANGGRAPH_CANVAS_NODE_NODE ||
                      n.type === LANGGRAPH_CANVAS_NODE_AGENT
                    ) {
                      return {
                        ...n,
                        data: {
                          ...n.data,
                          llmConfig: {
                            ...(n.data.llmConfig || {}),
                            enabled: false,
                          },
                          modelConfig: undefined,
                        },
                      };
                    }
                    if (n.type === LANGGRAPH_CANVAS_NODE_STEP) {
                      return {
                        ...n,
                        data: {
                          ...n.data,
                          llmConfig: {
                            ...(n.data.llmConfig || {}),
                            enabled: false,
                          },
                          modelConfig: undefined,
                        },
                      };
                    }
                  }
                }
                return n;
              }),
            );
          }

          const removedMwTargets = removedEdges
            .filter((e) => e.targetHandle === HANDLE_MIDDLEWARE_IN)
            .map((e) => e.target);

          if (removedMwTargets.length > 0) {
            setNodes((nds) =>
              nds.map((n) => {
                if (removedMwTargets.includes(n.id)) {
                  const hasRemaining = eds.some(
                    (e) =>
                      !removedEdgeIds.has(e.id) &&
                      e.target === n.id &&
                      e.targetHandle === HANDLE_MIDDLEWARE_IN,
                  );
                  if (!hasRemaining) {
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
                            enabled: false,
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
                            enabled: false,
                          },
                        },
                      };
                    }
                  }
                }
                return n;
              }),
            );
          }

          // Clear sourceStepId on Output nodes when their incoming step edge is removed
          const removedOutputEdges = removedEdges.filter((e) => {
            const targetNode = nodes.find((n) => n.id === e.target);
            return targetNode ? isOutputNode(targetNode) : false;
          });
          if (removedOutputEdges.length > 0) {
            const removedOutputTargetIds = new Set(removedOutputEdges.map((e) => e.target));
            setNodes((nds) =>
              nds.map((n) => {
                if (removedOutputTargetIds.has(n.id) && isOutputNode(n)) {
                  const hasRemaining = eds.some(
                    (e) => !removedEdgeIds.has(e.id) && e.target === n.id,
                  );
                  if (!hasRemaining) {
                    const updatedNode: OutputNode = {
                      ...n,
                      type: LANGGRAPH_CANVAS_NODE_OUTPUT,
                      data: {
                        ...n.data,
                        sourceStepId: undefined,
                      },
                    };
                    return updatedNode;
                  }
                }
                return n;
              }),
            );
          }

          // Clean up ToolRef toolRefs when a langgraph-reference edge to a ToolRef is removed
          const removedToolRefEdges = removedEdges.filter((e) => {
            if (e.type !== "langgraph-reference") return false;
            const targetNode = nodes.find((n) => n.id === e.target);
            return targetNode?.type === LANGGRAPH_CANVAS_NODE_TOOL_REF;
          });
          if (removedToolRefEdges.length > 0) {
            setNodes((nds) =>
              nds.map((n) => {
                if (n.type !== LANGGRAPH_CANVAS_NODE_TOOL_REF) return n;
                const matching = removedToolRefEdges.filter(
                  (e) => e.target === n.id,
                );
                if (matching.length === 0) return n;
                const removedSources = new Set(matching.map((e) => e.source));
                const nextIds = getToolRefIds(n.data).filter(
                  (tid) => !removedSources.has(tid),
                );
                return {
                  ...n,
                  data: {
                    ...n.data,
                    toolRefs: nextIds,
                    toolRef: nextIds[0],
                    label: computeToolRefLabel(n.data.label, nextIds, nds),
                  },
                };
              }),
            );
          }

          // Clean up MiddlewareRef middlewareRefs when a langgraph-reference edge to a MiddlewareRef is removed
          const removedMwRefEdges = removedEdges.filter((e) => {
            if (e.type !== "langgraph-reference") return false;
            const targetNode = nodes.find((n) => n.id === e.target);
            return targetNode?.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF;
          });
          if (removedMwRefEdges.length > 0) {
            setNodes((nds) =>
              nds.map((n) => {
                if (n.type !== LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF) return n;
                const matching = removedMwRefEdges.filter(
                  (e) => e.target === n.id,
                );
                if (matching.length === 0) return n;
                const removedSources = new Set(matching.map((e) => e.source));
                const nextIds = getMiddlewareRefIds(n.data).filter(
                  (mid) => !removedSources.has(mid),
                );
                return {
                  ...n,
                  data: {
                    ...n.data,
                    middlewareRefs: nextIds,
                    middlewareRef: nextIds[0],
                    label: computeMiddlewareRefLabel(
                      n.data.label,
                      nextIds,
                      nds,
                    ),
                  },
                };
              }),
            );
          }

          return applyEdgeChanges(changes, eds);
        });
        return;
      }

      setEdges((eds) => applyEdgeChanges(changes, eds));
    },
    [setEdges, setNodes],
  );

  const isValidConnection = useCallback(
    (connection: Connection): boolean => {
      if (!connection.source || !connection.target) return false;
      if (connection.source === connection.target) return false;

      const sourceNode = nodes.find((n) => n.id === connection.source);
      const targetNode = nodes.find((n) => n.id === connection.target);

      const isAgentOrStepNode = (n?: LangGraphCanvasNode) =>
        n?.type === LANGGRAPH_CANVAS_NODE_NODE ||
        n?.type === LANGGRAPH_CANVAS_NODE_AGENT ||
        n?.type === LANGGRAPH_CANVAS_NODE_STEP;

      const isDirectMasterLLMAndAgent =
        (sourceNode?.type === LANGGRAPH_CANVAS_NODE_LLM &&
          isAgentOrStepNode(targetNode)) ||
        (isAgentOrStepNode(sourceNode) &&
          targetNode?.type === LANGGRAPH_CANVAS_NODE_LLM);

      if (isDirectMasterLLMAndAgent) {
        return true;
      }

      const isLLMSource =
        connection.sourceHandle === HANDLE_LLM_OUT ||
        sourceNode?.type === LANGGRAPH_CANVAS_NODE_LLM ||
        sourceNode?.type === LANGGRAPH_CANVAS_NODE_LLM_REF ||
        connection.source?.startsWith("llm_") ||
        connection.source?.startsWith("llm_ref_");
      const isLLMTarget = connection.targetHandle === HANDLE_LLM_IN;

      const isToolRefSource =
        sourceNode?.type === LANGGRAPH_CANVAS_NODE_TOOL_REF ||
        Boolean(connection.source?.startsWith("tool_ref_"));
      const isMasterToolSource =
        sourceNode?.type === LANGGRAPH_CANVAS_NODE_TOOL ||
        (!isToolRefSource &&
          Boolean(connection.source?.startsWith("tool_")) &&
          sourceNode?.type !== LANGGRAPH_CANVAS_NODE_TOOL_REF);
      const isToolSource =
        connection.sourceHandle === HANDLE_TOOL_OUT ||
        isMasterToolSource ||
        isToolRefSource;
      const isToolTarget = connection.targetHandle === HANDLE_TOOL_IN;

      const isMiddlewareRefSource =
        sourceNode?.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF ||
        Boolean(connection.source?.startsWith("mw_ref_"));
      const isMasterMiddlewareSource =
        sourceNode?.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE ||
        (!isMiddlewareRefSource &&
          Boolean(connection.source?.startsWith("mw_")) &&
          sourceNode?.type !== LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF);
      const isMiddlewareSource =
        connection.sourceHandle === HANDLE_MIDDLEWARE_OUT ||
        isMasterMiddlewareSource ||
        isMiddlewareRefSource;
      const isMiddlewareTarget =
        connection.targetHandle === HANDLE_MIDDLEWARE_IN;

      const isMemorySource =
        connection.sourceHandle === HANDLE_MEMORY_OUT ||
        sourceNode?.type === LANGGRAPH_CANVAS_NODE_MEMORY ||
        sourceNode?.type === LANGGRAPH_CANVAS_NODE_MEMORY_REF ||
        connection.source?.startsWith("mem_") ||
        connection.source?.startsWith("mem_ref_") ||
        connection.source?.startsWith("db_");
      const isMemoryTarget = connection.targetHandle === HANDLE_MEMORY_IN;

      if (isLLMSource && !isLLMTarget) return false;
      if (isLLMTarget && !isLLMSource) return false;

      const isAgentOrStepTarget = isAgentOrStepNode(targetNode);

      // Strict Tool Rule 1: Master ToolNode ALWAYS connects ONLY to ToolRefNode
      if (isMasterToolSource) {
        if (
          targetNode?.type !== LANGGRAPH_CANVAS_NODE_TOOL_REF ||
          connection.targetHandle !== HANDLE_TOOL_IN
        ) {
          return false;
        }
        if (
          connection.source &&
          getToolRefIds(targetNode.data).includes(connection.source)
        ) {
          return false;
        }
        return true;
      }

      // Strict Tool Rule 2: ToolRefNode ALWAYS connects ONLY to Agent nodes (LangGraphCanvasNode)
      if (isToolRefSource) {
        if (
          !isAgentToolTargetNode(targetNode) ||
          connection.targetHandle !== HANDLE_TOOL_IN
        ) {
          return false;
        }

        if (edges) {
          const alreadySameEdge = edges.some(
            (e) =>
              e.source === connection.source &&
              e.target === connection.target &&
              e.targetHandle === HANDLE_TOOL_IN,
          );
          if (alreadySameEdge) return false;

          const sourceToolIds =
            sourceNode && isToolRefNode(sourceNode)
              ? getToolRefIds(sourceNode.data)
              : [];

          if (sourceToolIds.length > 0) {
            const attachedToolIds = new Set<string>();
            for (const e of edges) {
              if (e.target !== connection.target || e.targetHandle !== HANDLE_TOOL_IN) continue;
              const existingNode = nodes.find((n) => n.id === e.source);
              if (existingNode && isToolRefNode(existingNode)) {
                getToolRefIds(existingNode.data).forEach((tid) => attachedToolIds.add(tid));
              } else if (existingNode) {
                attachedToolIds.add(existingNode.id);
              }
            }
            if (sourceToolIds.every((tid) => attachedToolIds.has(tid))) {
              return false;
            }
          }
        }
        return true;
      }

      // Block non-ToolNode / non-ToolRefNode connections to any tool_in handle
      if (isAgentOrStepTarget && connection.targetHandle === HANDLE_TOOL_IN) {
        return false;
      }
      if (
        targetNode?.type === LANGGRAPH_CANVAS_NODE_TOOL_REF &&
        connection.targetHandle === HANDLE_TOOL_IN
      ) {
        return false;
      }

      // Strict Middleware Rule 1: Master MiddlewareNode ALWAYS connects ONLY to MiddlewareRefNode
      if (isMasterMiddlewareSource) {
        if (
          targetNode?.type !== LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF ||
          connection.targetHandle !== HANDLE_MIDDLEWARE_IN
        ) {
          return false;
        }
        if (
          connection.source &&
          getMiddlewareRefIds(targetNode.data).includes(connection.source)
        ) {
          return false;
        }
        return true;
      }

      // Strict Middleware Rule 2: MiddlewareRefNode ALWAYS connects ONLY to Agent nodes (LangGraphCanvasNode)
      if (isMiddlewareRefSource) {
        if (
          !isAgentMiddlewareTargetNode(targetNode) ||
          connection.targetHandle !== HANDLE_MIDDLEWARE_IN
        ) {
          return false;
        }

        if (edges) {
          const alreadySameEdge = edges.some(
            (e) =>
              e.source === connection.source &&
              e.target === connection.target &&
              e.targetHandle === HANDLE_MIDDLEWARE_IN,
          );
          if (alreadySameEdge) return false;

          const sourceMwIds =
            sourceNode && isMiddlewareRefNode(sourceNode)
              ? getMiddlewareRefIds(sourceNode.data)
              : [];

          if (sourceMwIds.length > 0) {
            const attachedMwIds = new Set<string>();
            for (const e of edges) {
              if (
                e.target !== connection.target ||
                e.targetHandle !== HANDLE_MIDDLEWARE_IN
              ) {
                continue;
              }
              const existingNode = nodes.find((n) => n.id === e.source);
              if (existingNode && isMiddlewareRefNode(existingNode)) {
                getMiddlewareRefIds(existingNode.data).forEach((mid) =>
                  attachedMwIds.add(mid),
                );
              } else if (existingNode) {
                attachedMwIds.add(existingNode.id);
              }
            }
            if (sourceMwIds.every((mid) => attachedMwIds.has(mid))) {
              return false;
            }
          }
        }
        return true;
      }

      // Block non-MiddlewareNode / non-MiddlewareRefNode connections to any middleware_in handle
      if (isAgentOrStepTarget && connection.targetHandle === HANDLE_MIDDLEWARE_IN) {
        return false;
      }
      if (
        targetNode?.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF &&
        connection.targetHandle === HANDLE_MIDDLEWARE_IN
      ) {
        return false;
      }

      if (isToolSource && !isToolTarget) return false;
      if (isToolTarget && !isToolSource) return false;

      if (isMiddlewareSource && !isMiddlewareTarget) return false;
      if (isMiddlewareTarget && !isMiddlewareSource) return false;

      if (isMemorySource && !isMemoryTarget) return false;
      if (isMemoryTarget && !isMemorySource) return false;

      const isStateReducerSource =
        connection.sourceHandle === HANDLE_STATE_OUT ||
        sourceNode?.type === LANGGRAPH_CANVAS_NODE_STATE_REDUCER_REF ||
        connection.source?.startsWith("state_ref_") ||
        connection.source?.startsWith("reducer_ref_");
      const isStateReducerTarget = connection.targetHandle === HANDLE_STATE_IN;

      if (isStateReducerSource && !isStateReducerTarget) return false;
      if (isStateReducerTarget && !isStateReducerSource) return false;

      const isTransformerSource =
        connection.sourceHandle === HANDLE_TRANSFORMER_OUT ||
        sourceNode?.type === LANGGRAPH_CANVAS_NODE_TRANSFORMER ||
        sourceNode?.type === LANGGRAPH_CANVAS_NODE_TRANSFORMER_REF ||
        connection.source?.startsWith("transformer_") ||
        connection.source?.startsWith("transformer_ref_");
      const isTransformerTarget =
        connection.targetHandle === HANDLE_TRANSFORMER_IN;

      if (isTransformerSource && !isTransformerTarget) return false;
      if (isTransformerTarget && !isTransformerSource) return false;

      return true;
    },
    [nodes, edges],
  );

  const onConnect = useCallback(
    (params: Connection) =>
      setEdges((eds) => {
        if (!isValidConnection(params)) return eds;

        const srcNode = nodes.find((n) => n.id === params.source);
        const targetNode = nodes.find((n) => n.id === params.target);

        // When a direct edge is drawn between Master LLM and Agent (in either direction),
        // automatically insert/connect an LLM ref node instead of connecting directly.
        const isDirectMasterLLMAndAgent =
          (isLLMNode(srcNode) && isAgentOrStepNode(targetNode)) ||
          (isAgentOrStepNode(srcNode) && isLLMNode(targetNode));

        if (isDirectMasterLLMAndAgent) {
          const isSrcLLM = isLLMNode(srcNode) && isAgentOrStepNode(targetNode);
          const masterLLMNode = isSrcLLM ? srcNode : targetNode;
          const agentNode = isSrcLLM ? targetNode : srcNode;

          if (!isLLMNode(masterLLMNode) || !isAgentOrStepNode(agentNode)) {
            return eds;
          }

          // Find previously bound LLM edge targeting this agent
          const prevLlmEdge = eds.find(
            (e) =>
              e.target === agentNode.id && e.targetHandle === HANDLE_LLM_IN,
          );
          const prevLlmSourceId = prevLlmEdge?.source;
          const prevSourceNode = prevLlmSourceId
            ? nodes.find((n) => n.id === prevLlmSourceId)
            : null;

          const masterLabel =
            masterLLMNode.data.label || masterLLMNode.data.model || "LLM";
          const resolvedProvider =
            masterLLMNode.data.provider || DEFAULT_LLM_PROVIDER;
          const resolvedModel = masterLLMNode.data.model || DEFAULT_LLM_MODEL;
          const resolvedTemp = masterLLMNode.data.temperature;

          let actualRefId: string;

          if (prevSourceNode?.type === LANGGRAPH_CANVAS_NODE_LLM_REF) {
            // Update existing LLM Ref node to point to this master
            actualRefId = prevSourceNode.id;
            setNodes((nds) =>
              nds.map((n) => {
                if (
                  n.id === actualRefId &&
                  n.type === LANGGRAPH_CANVAS_NODE_LLM_REF
                ) {
                  return {
                    ...n,
                    data: {
                      ...n.data,
                      llmRef: masterLLMNode.id,
                      label: `${masterLabel} (Ref)`,
                    },
                  };
                }
                if (n.id === agentNode.id) {
                  if (n.type === LANGGRAPH_CANVAS_NODE_STEP) {
                    return {
                      ...n,
                      data: {
                        ...n.data,
                        llmConfig: {
                          ...(n.data.llmConfig || {}),
                          enabled: true,
                          provider: resolvedProvider,
                          model: resolvedModel,
                          temperature: resolvedTemp,
                        },
                        modelConfig: {
                          provider: resolvedProvider,
                          model: resolvedModel,
                          temperature: resolvedTemp,
                        },
                      },
                    };
                  }
                  if (
                    n.type === LANGGRAPH_CANVAS_NODE_AGENT ||
                    n.type === LANGGRAPH_CANVAS_NODE_NODE
                  ) {
                    return {
                      ...n,
                      data: {
                        ...n.data,
                        llmConfig: {
                          ...(n.data.llmConfig || {}),
                          enabled: true,
                          provider: resolvedProvider,
                          model: resolvedModel,
                          temperature: resolvedTemp,
                        },
                        modelConfig: {
                          provider: resolvedProvider,
                          model: resolvedModel,
                          temperature: resolvedTemp,
                        },
                      },
                    };
                  }
                }
                return n;
              }),
            );
          } else {
            // Create a new LLM Ref node for this agent
            actualRefId = `llm_ref_${Date.now().toString(36).slice(-4)}_${Math.random().toString(36).slice(2, 6)}`;
            const baseX = agentNode.position
              ? agentNode.position.x - 320
              : 200;
            const baseY = agentNode.position ? agentNode.position.y : 200;

            const newLLMRefNode: LangGraphLLMRefNode = {
              id: actualRefId,
              type: LANGGRAPH_CANVAS_NODE_LLM_REF,
              position: { x: baseX, y: baseY },
              data: {
                label: `${masterLabel} (Ref)`,
                refId: actualRefId,
                llmRef: masterLLMNode.id,
                onDeleteLLMRef: () => {
                  setNodes((all) => all.filter((n) => n.id !== actualRefId));
                  setEdges((allEds) =>
                    allEds.filter(
                      (e) =>
                        e.source !== actualRefId && e.target !== actualRefId,
                    ),
                  );
                },
              },
            };

            setNodes((nds) => {
              const filtered =
                prevLlmSourceId && prevLlmSourceId.startsWith("llm_ref")
                  ? nds.filter((n) => n.id !== prevLlmSourceId)
                  : nds;

              const updatedNodes: LangGraphCanvasNode[] = filtered.map((n) => {
                if (n.id === agentNode.id) {
                  if (n.type === LANGGRAPH_CANVAS_NODE_STEP) {
                    return {
                      ...n,
                      data: {
                        ...n.data,
                        llmConfig: {
                          ...(n.data.llmConfig || {}),
                          enabled: true,
                          provider: resolvedProvider,
                          model: resolvedModel,
                          temperature: resolvedTemp,
                        },
                        modelConfig: {
                          provider: resolvedProvider,
                          model: resolvedModel,
                          temperature: resolvedTemp,
                        },
                      },
                    };
                  }
                  if (
                    n.type === LANGGRAPH_CANVAS_NODE_AGENT ||
                    n.type === LANGGRAPH_CANVAS_NODE_NODE
                  ) {
                    return {
                      ...n,
                      data: {
                        ...n.data,
                        llmConfig: {
                          ...(n.data.llmConfig || {}),
                          enabled: true,
                          provider: resolvedProvider,
                          model: resolvedModel,
                          temperature: resolvedTemp,
                        },
                        modelConfig: {
                          provider: resolvedProvider,
                          model: resolvedModel,
                          temperature: resolvedTemp,
                        },
                      },
                    };
                  }
                }
                return n;
              });

              return [...updatedNodes, newLLMRefNode];
            });
          }

          // Filter out existing LLM edge targeting this agent (and any direct edge)
          const filteredEds = eds.filter(
            (e) =>
              !(e.target === agentNode.id && e.targetHandle === HANDLE_LLM_IN) &&
              !(
                (e.source === masterLLMNode.id && e.target === agentNode.id) ||
                (e.source === agentNode.id && e.target === masterLLMNode.id)
              ),
          );

          const newEdge: LangGraphCanvasEdge = {
            id: `xy-edge__${actualRefId}${HANDLE_LLM_OUT}-${agentNode.id}${HANDLE_LLM_IN}`,
            source: actualRefId,
            sourceHandle: HANDLE_LLM_OUT,
            target: agentNode.id,
            targetHandle: HANDLE_LLM_IN,
            animated: true,
            style: { stroke: "#38bdf8", strokeWidth: 2, strokeDasharray: "4 4" },
          };

          return [...filteredEds, newEdge];
        }

        const isLLM =
          params.sourceHandle === HANDLE_LLM_OUT ||
          params.targetHandle === HANDLE_LLM_IN ||
          Boolean(params.source?.startsWith("llm_"));
        const isTool =
          params.sourceHandle === HANDLE_TOOL_OUT ||
          params.targetHandle === HANDLE_TOOL_IN ||
          Boolean(params.source?.startsWith("tool_"));
        const isMiddleware =
          params.sourceHandle === HANDLE_MIDDLEWARE_OUT ||
          params.targetHandle === HANDLE_MIDDLEWARE_IN ||
          Boolean(params.source?.startsWith("mw_"));

        if (isTool) {
          const srcNode = nodes.find((n) => n.id === params.source);
          if (targetNode?.type !== LANGGRAPH_CANVAS_NODE_TOOL_REF) {
            const alreadySameEdge = eds.some(
              (e) =>
                e.source === params.source &&
                e.target === params.target &&
                e.targetHandle === HANDLE_TOOL_IN,
            );
            if (alreadySameEdge) return eds;

            const srcToolIds =
              srcNode && isToolRefNode(srcNode)
                ? getToolRefIds(srcNode.data)
                : [];
            if (srcToolIds.length > 0) {
              const attachedToolIds = new Set<string>();
              for (const e of eds) {
                if (e.target !== params.target || e.targetHandle !== HANDLE_TOOL_IN) continue;
                const existingNode = nodes.find((n) => n.id === e.source);
                if (existingNode && isToolRefNode(existingNode)) {
                  getToolRefIds(existingNode.data).forEach((tid) => attachedToolIds.add(tid));
                } else if (existingNode) {
                  attachedToolIds.add(existingNode.id);
                }
              }
              if (srcToolIds.every((tid) => attachedToolIds.has(tid))) {
                return eds;
              }
            }
          }
        }

        if (isMiddleware) {
          const srcNode = nodes.find((n) => n.id === params.source);
          if (targetNode?.type !== LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF) {
            const alreadySameEdge = eds.some(
              (e) =>
                e.source === params.source &&
                e.target === params.target &&
                e.targetHandle === HANDLE_MIDDLEWARE_IN,
            );
            if (alreadySameEdge) return eds;

            const srcMwIds =
              srcNode && isMiddlewareRefNode(srcNode)
                ? getMiddlewareRefIds(srcNode.data)
                : [];
            if (srcMwIds.length > 0) {
              const attachedMwIds = new Set<string>();
              for (const e of eds) {
                if (
                  e.target !== params.target ||
                  e.targetHandle !== HANDLE_MIDDLEWARE_IN
                ) {
                  continue;
                }
                const existingNode = nodes.find((n) => n.id === e.source);
                if (existingNode && isMiddlewareRefNode(existingNode)) {
                  getMiddlewareRefIds(existingNode.data).forEach((mid) =>
                    attachedMwIds.add(mid),
                  );
                } else if (existingNode) {
                  attachedMwIds.add(existingNode.id);
                }
              }
              if (srcMwIds.every((mid) => attachedMwIds.has(mid))) {
                return eds;
              }
            }
          }
        }
        const isMemory =
          params.sourceHandle === HANDLE_MEMORY_OUT ||
          params.targetHandle === HANDLE_MEMORY_IN ||
          Boolean(
            params.source?.startsWith("mem_") ||
            params.source?.startsWith("db_"),
          );
        const isStateReducer =
          params.sourceHandle === HANDLE_STATE_OUT ||
          params.targetHandle === HANDLE_STATE_IN ||
          Boolean(
            params.source?.startsWith("state_ref_") ||
            params.source?.startsWith("reducer_ref_"),
          );
        const isTransformer =
          params.sourceHandle === HANDLE_TRANSFORMER_OUT ||
          params.targetHandle === HANDLE_TRANSFORMER_IN ||
          Boolean(
            params.source?.startsWith("transformer_") ||
            params.source?.startsWith("transformer_ref_"),
          );
        const isTypes =
          params.sourceHandle === HANDLE_TYPES_OUT ||
          params.targetHandle === HANDLE_TYPES_IN ||
          Boolean(
            params.source?.startsWith("types_") ||
            params.source?.startsWith("types_ref_"),
          );

        const sourceNode = nodes.find(
          (n): n is StepNode =>
            n.id === params.source && n.type === LANGGRAPH_CANVAS_NODE_STEP,
        );
        const routerBranch = sourceNode?.data?.routerConfig?.branches?.find(
          (b: LangGraphRouterBranch) => b.id === params.sourceHandle,
        );

        const sourceHandle = isLLM
          ? HANDLE_LLM_OUT
          : isTool
            ? HANDLE_TOOL_OUT
            : isMiddleware
              ? HANDLE_MIDDLEWARE_OUT
              : isMemory
                ? HANDLE_MEMORY_OUT
                : isStateReducer
                  ? HANDLE_STATE_OUT
                  : isTransformer
                    ? HANDLE_TRANSFORMER_OUT
                    : isTypes
                      ? HANDLE_TYPES_OUT
                      : params.sourceHandle;
        const targetHandle = isLLM
          ? HANDLE_LLM_IN
          : isTool
            ? HANDLE_TOOL_IN
            : isMiddleware
              ? HANDLE_MIDDLEWARE_IN
              : isMemory
                ? HANDLE_MEMORY_IN
                : isStateReducer
                  ? HANDLE_STATE_IN
                  : isTransformer
                    ? HANDLE_TRANSFORMER_IN
                    : isTypes
                      ? HANDLE_TYPES_IN
                      : params.targetHandle;

        const fieldStr = routerBranch?.field
          ? routerBranch.field.startsWith("state.")
            ? routerBranch.field
            : `state.${routerBranch.field}`
          : "state";
        const label = routerBranch
          ? routerBranch.label ||
            (routerBranch.isDefault
              ? "Default"
              : `${fieldStr} ${routerBranch.operator} '${routerBranch.value ?? ""}'`)
          : undefined;

        const style = isLLM
          ? { stroke: "#38bdf8", strokeWidth: 2, strokeDasharray: "4 4" }
          : isTool
            ? { stroke: "#10b981", strokeWidth: 2, strokeDasharray: "4 4" }
            : isMiddleware
              ? { stroke: "#a855f7", strokeWidth: 2, strokeDasharray: "4 4" }
              : isTransformer
                ? { stroke: "#a855f7", strokeWidth: 2, strokeDasharray: "4 4" }
                : isTypes
                  ? { stroke: "#06b6d4", strokeWidth: 2, strokeDasharray: "4 4" }
                  : isMemory
                    ? { stroke: "#f59e0b", strokeWidth: 2, strokeDasharray: "4 4" }
                    : isStateReducer
                      ? { stroke: "#f59e0b", strokeWidth: 2, strokeDasharray: "4 4" }
                      : routerBranch
                        ? { stroke: "#38bdf8", strokeWidth: 2 }
                        : { stroke: "#a1a1aa", strokeWidth: 2 };

        const labelStyle = routerBranch
          ? { fill: "#bae6fd", fontSize: 10, fontWeight: "bold" }
          : undefined;

        const labelBgStyle = routerBranch
          ? { fill: "#0c4a6e", rx: 4, ry: 4 }
          : undefined;

        // Auto-enable LLM execution on target node (tight coupling)
        if (isLLM) {
          let resolvedProvider: string | undefined;
          let resolvedModel: string | undefined;
          let resolvedTemp: number | undefined;

          if (srcNode?.type === LANGGRAPH_CANVAS_NODE_LLM) {
            resolvedProvider = srcNode.data.provider;
            resolvedModel = srcNode.data.model;
            resolvedTemp = srcNode.data.temperature;
          } else if (srcNode?.type === LANGGRAPH_CANVAS_NODE_LLM_REF) {
            const masterId = srcNode.data.llmRef;
            const master = nodes.find((n) => n.id === masterId);
            if (master?.type === LANGGRAPH_CANVAS_NODE_LLM) {
              resolvedProvider = master.data.provider;
              resolvedModel = master.data.model;
              resolvedTemp = master.data.temperature;
            }
          }

          setNodes((nds) =>
            nds.map((n) => {
              if (n.id === params.target) {
                if (
                  n.type === LANGGRAPH_CANVAS_NODE_LLM_REF &&
                  srcNode?.type === LANGGRAPH_CANVAS_NODE_LLM
                ) {
                  const masterLabel = srcNode.data.label || "LLM";
                  return {
                    ...n,
                    data: {
                      ...n.data,
                      llmRef: srcNode.id,
                      label: `${masterLabel} (Ref)`,
                    },
                  };
                }

                if (
                  n.type === LANGGRAPH_CANVAS_NODE_NODE ||
                  n.type === LANGGRAPH_CANVAS_NODE_AGENT
                ) {
                  return {
                    ...n,
                    data: {
                      ...n.data,
                      llmConfig: {
                        ...(n.data.llmConfig || {}),
                        enabled: true,
                        provider:
                          resolvedProvider ||
                          n.data.llmConfig?.provider ||
                          DEFAULT_LLM_PROVIDER,
                        model:
                          resolvedModel ||
                          n.data.llmConfig?.model ||
                          DEFAULT_LLM_MODEL,
                        temperature:
                          resolvedTemp ?? n.data.llmConfig?.temperature,
                      },
                      modelConfig: {
                        provider: resolvedProvider || DEFAULT_LLM_PROVIDER,
                        model: resolvedModel || DEFAULT_LLM_MODEL,
                        temperature: resolvedTemp,
                      },
                    },
                  };
                }
                if (n.type === LANGGRAPH_CANVAS_NODE_STEP) {
                  return {
                    ...n,
                    data: {
                      ...n.data,
                      llmConfig: {
                        ...(n.data.llmConfig || {}),
                        enabled: true,
                        provider:
                          resolvedProvider ||
                          n.data.llmConfig?.provider ||
                          DEFAULT_LLM_PROVIDER,
                        model:
                          resolvedModel ||
                          n.data.llmConfig?.model ||
                          DEFAULT_LLM_MODEL,
                        temperature:
                          resolvedTemp ?? n.data.llmConfig?.temperature,
                      },
                      modelConfig: {
                        provider: resolvedProvider || DEFAULT_LLM_PROVIDER,
                        model: resolvedModel || DEFAULT_LLM_MODEL,
                        temperature: resolvedTemp,
                      },
                    },
                  };
                }
              }
              return n;
            }),
          );
        }

        if (isTool) {
          if (
            srcNode?.type === LANGGRAPH_CANVAS_NODE_TOOL &&
            targetNode?.type === LANGGRAPH_CANVAS_NODE_TOOL_REF
          ) {
            setNodes((nds) =>
              nds.map((n) => {
                if (
                  n.id === params.target &&
                  n.type === LANGGRAPH_CANVAS_NODE_TOOL_REF
                ) {
                  const currentIds = getToolRefIds(n.data);
                  if (currentIds.includes(srcNode.id)) return n;
                  const nextIds = [...currentIds, srcNode.id];
                  const nextLabel = computeToolRefLabel(
                    n.data.label,
                    nextIds,
                    nds,
                  );
                  return {
                    ...n,
                    data: {
                      ...n.data,
                      toolRefs: nextIds,
                      toolRef: nextIds[0],
                      label: nextLabel,
                    },
                  };
                }
                return n;
              }),
            );
          }
        }

        if (isMiddleware) {
          if (
            srcNode?.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE &&
            targetNode?.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF
          ) {
            setNodes((nds) =>
              nds.map((n) => {
                if (
                  n.id === params.target &&
                  n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF
                ) {
                  const currentIds = getMiddlewareRefIds(n.data);
                  if (currentIds.includes(srcNode.id)) return n;
                  const nextIds = [...currentIds, srcNode.id];
                  const nextLabel = computeMiddlewareRefLabel(
                    n.data.label,
                    nextIds,
                    nds,
                  );
                  return {
                    ...n,
                    data: {
                      ...n.data,
                      middlewareRefs: nextIds,
                      middlewareRef: nextIds[0],
                      label: nextLabel,
                    },
                  };
                }
                return n;
              }),
            );
          }

          setNodes((nds) =>
            nds.map((n) => {
              if (n.id === params.target) {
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
                        enabled: true,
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
                        enabled: true,
                      },
                    },
                  };
                }
              }
              return n;
            }),
          );
        }

        if (isTypes) {
          if (srcNode?.type === LANGGRAPH_CANVAS_NODE_TYPES) {
            setNodes((nds) =>
              nds.map((n) => {
                if (
                  n.id === params.target &&
                  n.type === LANGGRAPH_CANVAS_NODE_TYPES_REF
                ) {
                  const masterLabel = srcNode.data.label || "Custom Types";
                  return {
                    ...n,
                    data: {
                      ...n.data,
                      typesRef: srcNode.id,
                      label: `${masterLabel} (Ref)`,
                    },
                  };
                }
                return n;
              }),
            );
          }
        }

        // Auto-set sourceStepId when a step/agent/node connects to an Output node
        if (targetNode && isOutputNode(targetNode)) {
          const isFlowSource =
            srcNode?.type === LANGGRAPH_CANVAS_NODE_STEP ||
            srcNode?.type === LANGGRAPH_CANVAS_NODE_NODE ||
            srcNode?.type === LANGGRAPH_CANVAS_NODE_AGENT;
          if (isFlowSource && params.source) {
            const flowSourceId: string = params.source;
            setNodes((nds) =>
              nds.map((n) => {
                if (n.id === params.target && isOutputNode(n)) {
                  const updatedNode: OutputNode = {
                    ...n,
                    type: LANGGRAPH_CANVAS_NODE_OUTPUT,
                    data: {
                      ...n.data,
                      sourceStepId: flowSourceId,
                    },
                  };
                  return updatedNode;
                }
                return n;
              }),
            );
          }
        }
        if (
          (isLLM && targetNode?.type === LANGGRAPH_CANVAS_NODE_LLM_REF) ||
          (isTool && targetNode?.type === LANGGRAPH_CANVAS_NODE_TOOL_REF) ||
          (isMiddleware && targetNode?.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF) ||
          (isTypes && targetNode?.type === LANGGRAPH_CANVAS_NODE_TYPES_REF)
        ) {
          // Reference edge is automatically managed by the Ref node's effect
          return eds;
        }

        const filteredEds = isLLM
          ? eds.filter(
              (e) =>
                !(e.target === params.target && e.targetHandle === HANDLE_LLM_IN),
            )
          : eds;

        return addEdge(
          {
            ...params,
            source: params.source,
            sourceHandle,
            targetHandle,
            animated: true,
            ...(label ? { label, labelStyle, labelBgStyle } : {}),
            style,
          },
          filteredEds,
        );
      }),
    [nodes, isValidConnection, setEdges, setNodes],
  );

  return {
    onNodesChange,
    onEdgesChange,
    isValidConnection,
    onConnect,
  };
}
