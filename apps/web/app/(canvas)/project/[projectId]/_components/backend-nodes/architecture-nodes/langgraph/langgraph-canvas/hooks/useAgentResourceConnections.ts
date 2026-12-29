import { useMemo, useCallback } from "react";
import type {
  LangGraphCanvasNode,
  LangGraphCanvasEdge,
  LangGraphLLMNode,
  LangGraphLLMRefNode,
  ToolNode,
  LangGraphToolRefNode,
  MiddlewareNode,
  LangGraphMiddlewareRefNode,
  MemoryNode,
  LangGraphMemoryRefNode,
} from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_LLM,
  LANGGRAPH_CANVAS_NODE_LLM_REF,
  LANGGRAPH_CANVAS_NODE_TOOL,
  LANGGRAPH_CANVAS_NODE_TOOL_REF,
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
  LANGGRAPH_CANVAS_NODE_MEMORY,
  LANGGRAPH_CANVAS_NODE_MEMORY_REF,
  LANGGRAPH_CANVAS_NODE_STEP,
  LANGGRAPH_CANVAS_NODE_NODE,
  LANGGRAPH_CANVAS_NODE_AGENT,
  HANDLE_LLM_IN,
  HANDLE_LLM_OUT,
  HANDLE_TOOL_IN,
  HANDLE_TOOL_OUT,
  HANDLE_MIDDLEWARE_IN,
  HANDLE_MIDDLEWARE_OUT,
  HANDLE_MEMORY_IN,
  HANDLE_MEMORY_OUT,
  DEFAULT_LLM_PROVIDER,
  DEFAULT_LLM_MODEL,
  getToolRefIds,
  getMiddlewareRefIds,
} from "../constants";
import { computeToolRefLabel } from "./utils/toolRefHelpers";
import { computeMiddlewareRefLabel } from "./utils/middlewareRefHelpers";

interface UseAgentResourceConnectionsProps {
  nodes: LangGraphCanvasNode[];
  edges?: LangGraphCanvasEdge[];
  setEdges: React.Dispatch<React.SetStateAction<LangGraphCanvasEdge[]>>;
  setNodes?: React.Dispatch<React.SetStateAction<LangGraphCanvasNode[]>>;
}

export function useAgentResourceConnections({
  nodes,
  edges,
  setEdges,
  setNodes,
}: UseAgentResourceConnectionsProps) {
  const availableLLMNodes = useMemo(() => {
    return nodes.filter(
      (n): n is LangGraphLLMNode => n.type === LANGGRAPH_CANVAS_NODE_LLM,
    );
  }, [nodes]);

  const availableToolNodes = useMemo(() => {
    const refs = nodes.filter(
      (n): n is LangGraphToolRefNode => n.type === LANGGRAPH_CANVAS_NODE_TOOL_REF,
    );
    const masters = nodes.filter(
      (n): n is ToolNode => n.type === LANGGRAPH_CANVAS_NODE_TOOL,
    );
    return [...refs, ...masters];
  }, [nodes]);

  const availableMiddlewareNodes = useMemo(() => {
    const refs = nodes.filter(
      (n): n is LangGraphMiddlewareRefNode =>
        n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
    );
    const masters = nodes.filter(
      (n): n is MiddlewareNode => n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
    );
    return [...refs, ...masters];
  }, [nodes]);

  const availableMemoryNodes = useMemo(() => {
    const refs = nodes.filter(
      (n): n is LangGraphMemoryRefNode =>
        n.type === LANGGRAPH_CANVAS_NODE_MEMORY_REF,
    );
    const masters = nodes.filter(
      (n): n is MemoryNode => n.type === LANGGRAPH_CANVAS_NODE_MEMORY,
    );
    return [...refs, ...masters];
  }, [nodes]);

  const masterToolNodes = useMemo(() => {
    return nodes.filter(
      (n): n is ToolNode => n.type === LANGGRAPH_CANVAS_NODE_TOOL,
    );
  }, [nodes]);

  const masterMiddlewareNodes = useMemo(() => {
    return nodes.filter(
      (n): n is MiddlewareNode => n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
    );
  }, [nodes]);

  const handleSelectLLMForAgent = useCallback(
    (agentId: string, llmId: string | null) => {
      let actualSourceId = llmId;

      // Find previously bound LLM edge targeting this agent
      const prevLlmEdge = edges?.find(
        (e) => e.target === agentId && e.targetHandle === HANDLE_LLM_IN,
      );
      const prevLlmSourceId = prevLlmEdge?.source;

      if (llmId) {
        const srcNode = nodes.find((n) => n.id === llmId);
        if (srcNode?.type === LANGGRAPH_CANVAS_NODE_LLM) {
          // If the agent already has a bound LLM Ref node, update it to point to this master
          const prevSourceNode = prevLlmSourceId
            ? nodes.find((n) => n.id === prevLlmSourceId)
            : null;

          if (
            prevSourceNode?.type === LANGGRAPH_CANVAS_NODE_LLM_REF &&
            setNodes
          ) {
            actualSourceId = prevSourceNode.id;
            const masterLabel =
              srcNode.data.label || srcNode.data.model || "LLM";
            setNodes((nds) =>
              nds.map((n) =>
                n.id === prevSourceNode.id &&
                n.type === LANGGRAPH_CANVAS_NODE_LLM_REF
                  ? {
                      ...n,
                      data: {
                        ...n.data,
                        llmRef: llmId,
                        label: `${masterLabel} (Ref)`,
                      },
                    }
                  : n,
              ),
            );
          } else if (setNodes) {
            // Otherwise, create a new LLM Ref node for this agent
            const refId = `llm_ref_${Date.now().toString(36).slice(-4)}_${Math.random().toString(36).slice(2, 6)}`;
            const agentNode = nodes.find((n) => n.id === agentId);
            const baseX = agentNode ? agentNode.position.x - 320 : 200;
            const baseY = agentNode ? agentNode.position.y : 200;
            const masterLabel =
              srcNode.data.label || srcNode.data.model || "LLM";

            const newLLMRefNode: LangGraphLLMRefNode = {
              id: refId,
              type: LANGGRAPH_CANVAS_NODE_LLM_REF,
              position: { x: baseX, y: baseY },
              data: {
                label: `${masterLabel} (Ref)`,
                refId,
                llmRef: llmId,
                onDeleteLLMRef: () => {
                  setNodes((all) => all.filter((n) => n.id !== refId));
                  setEdges((allEds) =>
                    allEds.filter(
                      (e) => e.source !== refId && e.target !== refId,
                    ),
                  );
                },
              },
            };
            setNodes((nds) => [...nds, newLLMRefNode]);
            actualSourceId = refId;
          }
        }
      }

      setEdges((eds) => {
        const filtered = eds.filter(
          (e) => !(e.target === agentId && e.targetHandle === HANDLE_LLM_IN),
        );
        if (!actualSourceId) return filtered;
        const newEdge: LangGraphCanvasEdge = {
          id: `xy-edge__${actualSourceId}${HANDLE_LLM_OUT}-${agentId}${HANDLE_LLM_IN}`,
          source: actualSourceId,
          sourceHandle: HANDLE_LLM_OUT,
          target: agentId,
          targetHandle: HANDLE_LLM_IN,
          animated: true,
          style: { stroke: "#38bdf8", strokeWidth: 2, strokeDasharray: "5 5" },
        };
        return [...filtered, newEdge];
      });

      // Cleanup previously attached LLM ref if it is no longer used
      if (setNodes && (!actualSourceId || actualSourceId !== prevLlmSourceId)) {
        if (prevLlmSourceId && prevLlmSourceId.startsWith("llm_ref")) {
          const isUsedElsewhere = edges?.some(
            (e) => e.source === prevLlmSourceId && e.target !== agentId,
          );
          if (!isUsedElsewhere) {
            setNodes((nds) => nds.filter((n) => n.id !== prevLlmSourceId));
          }
        }
      }

      // Tight coupling: update target node's llmConfig and modelConfig
      if (setNodes) {
        if (!actualSourceId) {
          setNodes((nds) =>
            nds.map((n) => {
              if (n.id === agentId) {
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
              return n;
            }),
          );
        } else {
          const srcNode = nodes.find((n) => n.id === actualSourceId || n.id === llmId);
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
              if (n.id === agentId) {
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
      }
    },
    [nodes, edges, setEdges, setNodes],
  );

  const handleAddToolRefForAgent = useCallback(
    (agentId: string, masterToolId: string) => {
      if (!setNodes) return;

      // Check if masterToolId is already attached to this agent via any connected ToolRef
      const connectedToolEdges = (edges || []).filter(
        (edge) => edge.target === agentId && edge.targetHandle === HANDLE_TOOL_IN,
      );

      const isAlreadyAttached = connectedToolEdges.some((edge) => {
        const srcNode = nodes.find((n) => n.id === edge.source);
        if (!srcNode) return false;
        if (srcNode.type === LANGGRAPH_CANVAS_NODE_TOOL_REF) {
          return getToolRefIds(srcNode.data).includes(masterToolId);
        }
        return srcNode.id === masterToolId;
      });
      if (isAlreadyAttached) return;

      // Reuse an existing unshared ToolRefNode already connected to this agent
      const reusableRefNode = connectedToolEdges
        .map((edge) => nodes.find((n) => n.id === edge.source))
        .find((srcNode): srcNode is LangGraphToolRefNode => {
          if (!srcNode || srcNode.type !== LANGGRAPH_CANVAS_NODE_TOOL_REF) {
            return false;
          }
          const sharedWithOtherAgent = (edges || []).some(
            (e) =>
              e.source === srcNode.id &&
              e.targetHandle === HANDLE_TOOL_IN &&
              e.target !== agentId,
          );
          return !sharedWithOtherAgent;
        });

      if (reusableRefNode) {
        setNodes((nds) =>
          nds.map((n) => {
            if (
              n.id !== reusableRefNode.id ||
              n.type !== LANGGRAPH_CANVAS_NODE_TOOL_REF
            ) {
              return n;
            }
            const currentIds = getToolRefIds(n.data);
            if (currentIds.includes(masterToolId)) return n;
            const nextIds = [...currentIds, masterToolId];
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
        return;
      }

      const master = nodes.find((n) => n.id === masterToolId);
      const masterLabel =
        (master?.data as { name?: string; label?: string })?.name ||
        (master?.data as { label?: string })?.label ||
        "Tool";

      const refId = `tool_ref_${Date.now().toString(36).slice(-4)}_${Math.random().toString(36).slice(2, 6)}`;
      const agentNode = nodes.find((n) => n.id === agentId);
      const baseX = agentNode ? agentNode.position.x - 280 : 200;
      const baseY = agentNode ? agentNode.position.y : 200;

      setNodes((nds) => {
        const existingToolRefs = nds.filter(
          (n) => n.type === LANGGRAPH_CANVAS_NODE_TOOL_REF,
        );
        const newPos = {
          x: baseX,
          y: baseY + existingToolRefs.length * 80,
        };

        const newToolRefNode: LangGraphToolRefNode = {
          id: refId,
          type: LANGGRAPH_CANVAS_NODE_TOOL_REF,
          position: newPos,
          data: {
            label: `${masterLabel} (Ref)`,
            refId,
            toolRef: masterToolId,
            toolRefs: [masterToolId],
            onDeleteToolRef: () => {
              setNodes((all) => all.filter((n) => n.id !== refId));
              setEdges((eds) =>
                eds.filter((e) => e.source !== refId && e.target !== refId),
              );
            },
          },
        };
        return [...nds, newToolRefNode];
      });

      setEdges((eds) => {
        const exists = eds.some(
          (edge) =>
            edge.source === refId &&
            edge.target === agentId &&
            edge.targetHandle === HANDLE_TOOL_IN,
        );
        if (exists) return eds;

        const newEdge: LangGraphCanvasEdge = {
          id: `xy-edge__${refId}${HANDLE_TOOL_OUT}-${agentId}${HANDLE_TOOL_IN}`,
          source: refId,
          sourceHandle: HANDLE_TOOL_OUT,
          target: agentId,
          targetHandle: HANDLE_TOOL_IN,
          animated: true,
          style: { stroke: "#10b981", strokeWidth: 2, strokeDasharray: "5 5" },
        };
        return [...eds, newEdge];
      });
    },
    [nodes, edges, setNodes, setEdges],
  );

  const handleRemoveToolRefForAgent = useCallback(
    (toolRefId: string, masterToolId?: string) => {
      const targetRefNode = nodes.find(
        (n): n is LangGraphToolRefNode =>
          n.id === toolRefId && n.type === LANGGRAPH_CANVAS_NODE_TOOL_REF,
      );

      if (masterToolId && targetRefNode) {
        const remainingIds = getToolRefIds(targetRefNode.data).filter(
          (tid) => tid !== masterToolId,
        );
        const shouldRemoveNode = remainingIds.length === 0;

        if (setNodes) {
          setNodes((nds) => {
            let emptyAfterUpdate = false;
            const mapped = nds.map((n) => {
              if (
                n.id !== toolRefId ||
                n.type !== LANGGRAPH_CANVAS_NODE_TOOL_REF
              ) {
                return n;
              }
              const nextIds = getToolRefIds(n.data).filter(
                (tid) => tid !== masterToolId,
              );
              if (nextIds.length === 0) {
                emptyAfterUpdate = true;
              }
              return {
                ...n,
                data: {
                  ...n.data,
                  toolRefs: nextIds,
                  toolRef: nextIds[0],
                  label: computeToolRefLabel(n.data.label, nextIds, nds),
                },
              };
            });
            return emptyAfterUpdate
              ? mapped.filter((n) => n.id !== toolRefId)
              : mapped;
          });
        }

        setEdges((eds) => {
          if (shouldRemoveNode) {
            return eds.filter(
              (e) => e.source !== toolRefId && e.target !== toolRefId,
            );
          }
          return eds.filter(
            (e) =>
              !(
                e.type === "langgraph-reference" &&
                e.target === toolRefId &&
                e.source === masterToolId
              ),
          );
        });
        return;
      }

      if (setNodes) {
        setNodes((nds) => nds.filter((n) => n.id !== toolRefId));
      }
      setEdges((eds) =>
        eds.filter((e) => e.source !== toolRefId && e.target !== toolRefId),
      );
    },
    [nodes, setNodes, setEdges],
  );

  const handleToggleToolForAgent = useCallback(
    (agentId: string, toolId: string, connect: boolean) => {
      if (connect) {
        const srcNode = nodes.find((n) => n.id === toolId);
        // Strict rule: master ToolNodes never connect directly to agents; route via ToolRef
        if (srcNode?.type === LANGGRAPH_CANVAS_NODE_TOOL) {
          handleAddToolRefForAgent(agentId, toolId);
          return;
        }
        if (
          srcNode?.type !== LANGGRAPH_CANVAS_NODE_TOOL_REF &&
          !toolId.startsWith("tool_ref_")
        ) {
          return;
        }
      }

      setEdges((eds) => {
        if (!connect) {
          return eds.filter(
            (e) =>
              !(
                e.source === toolId &&
                e.target === agentId &&
                e.targetHandle === HANDLE_TOOL_IN
              ),
          );
        }
        const existing = eds.find(
          (e) =>
            e.source === toolId &&
            e.target === agentId &&
            e.targetHandle === HANDLE_TOOL_IN,
        );
        if (existing) return eds;
        const newEdge: LangGraphCanvasEdge = {
          id: `xy-edge__${toolId}${HANDLE_TOOL_OUT}-${agentId}${HANDLE_TOOL_IN}`,
          source: toolId,
          sourceHandle: HANDLE_TOOL_OUT,
          target: agentId,
          targetHandle: HANDLE_TOOL_IN,
          animated: true,
          style: { stroke: "#10b981", strokeWidth: 2, strokeDasharray: "5 5" },
        };
        return [...eds, newEdge];
      });
    },
    [nodes, setEdges, handleAddToolRefForAgent],
  );

  const handleToggleMemoryForAgent = useCallback(
    (agentId: string, memId: string, connect: boolean) => {
      setEdges((eds) => {
        if (!connect) {
          return eds.filter(
            (e) =>
              !(
                e.source === memId &&
                e.target === agentId &&
                e.targetHandle === HANDLE_MEMORY_IN
              ),
          );
        }
        const existing = eds.find(
          (e) =>
            e.source === memId &&
            e.target === agentId &&
            e.targetHandle === HANDLE_MEMORY_IN,
        );
        if (existing) return eds;
        const newEdge: LangGraphCanvasEdge = {
          id: `xy-edge__${memId}${HANDLE_MEMORY_OUT}-${agentId}${HANDLE_MEMORY_IN}`,
          source: memId,
          sourceHandle: HANDLE_MEMORY_OUT,
          target: agentId,
          targetHandle: HANDLE_MEMORY_IN,
          animated: true,
          style: { stroke: "#f59e0b", strokeWidth: 2, strokeDasharray: "5 5" },
        };
        return [...eds, newEdge];
      });
    },
    [setEdges],
  );

  const handleAddMiddlewareRefForAgent = useCallback(
    (agentId: string, masterMwId: string) => {
      if (!setNodes) return;

      // Check if masterMwId is already attached to this agent via any connected MiddlewareRef
      const connectedMwEdges = (edges || []).filter(
        (edge) =>
          edge.target === agentId &&
          edge.targetHandle === HANDLE_MIDDLEWARE_IN,
      );

      const isAlreadyAttached = connectedMwEdges.some((edge) => {
        const srcNode = nodes.find((n) => n.id === edge.source);
        if (!srcNode) return false;
        if (srcNode.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF) {
          return getMiddlewareRefIds(srcNode.data).includes(masterMwId);
        }
        return srcNode.id === masterMwId;
      });
      if (isAlreadyAttached) return;

      // Reuse an existing unshared MiddlewareRefNode already connected to this agent
      const reusableRefNode = connectedMwEdges
        .map((edge) => nodes.find((n) => n.id === edge.source))
        .find((srcNode): srcNode is LangGraphMiddlewareRefNode => {
          if (
            !srcNode ||
            srcNode.type !== LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF
          ) {
            return false;
          }
          const sharedWithOtherAgent = (edges || []).some(
            (e) =>
              e.source === srcNode.id &&
              e.targetHandle === HANDLE_MIDDLEWARE_IN &&
              e.target !== agentId,
          );
          return !sharedWithOtherAgent;
        });

      if (reusableRefNode) {
        setNodes((nds) =>
          nds.map((n) => {
            if (
              n.id !== reusableRefNode.id ||
              n.type !== LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF
            ) {
              return n;
            }
            const currentIds = getMiddlewareRefIds(n.data);
            if (currentIds.includes(masterMwId)) return n;
            const nextIds = [...currentIds, masterMwId];
            return {
              ...n,
              data: {
                ...n.data,
                middlewareRefs: nextIds,
                middlewareRef: nextIds[0],
                label: computeMiddlewareRefLabel(n.data.label, nextIds, nds),
              },
            };
          }),
        );
        return;
      }

      const master = nodes.find((n) => n.id === masterMwId);
      const masterLabel =
        (master?.data as { name?: string; label?: string })?.name ||
        (master?.data as { label?: string })?.label ||
        "Middleware";

      const refId = `mw_ref_${Date.now().toString(36).slice(-4)}_${Math.random().toString(36).slice(2, 6)}`;
      const agentNode = nodes.find((n) => n.id === agentId);
      const baseX = agentNode ? agentNode.position.x - 280 : 200;
      const baseY = agentNode ? agentNode.position.y : 200;

      setNodes((nds) => {
        const existingMwRefs = nds.filter(
          (n) => n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
        );
        const newPos = {
          x: baseX,
          y: baseY + 300 + existingMwRefs.length * 80,
        };

        const newMwRefNode: LangGraphMiddlewareRefNode = {
          id: refId,
          type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
          position: newPos,
          data: {
            label: `${masterLabel} (Ref)`,
            refId,
            middlewareRef: masterMwId,
            middlewareRefs: [masterMwId],
            onDeleteMiddlewareRef: () => {
              setNodes((all) => all.filter((n) => n.id !== refId));
              setEdges((eds) =>
                eds.filter((e) => e.source !== refId && e.target !== refId),
              );
            },
          },
        };
        return [...nds, newMwRefNode];
      });

      setEdges((eds) => {
        const exists = eds.some(
          (edge) =>
            edge.source === refId &&
            edge.target === agentId &&
            edge.targetHandle === HANDLE_MIDDLEWARE_IN,
        );
        if (exists) return eds;

        const newEdge: LangGraphCanvasEdge = {
          id: `xy-edge__${refId}${HANDLE_MIDDLEWARE_OUT}-${agentId}${HANDLE_MIDDLEWARE_IN}`,
          source: refId,
          sourceHandle: HANDLE_MIDDLEWARE_OUT,
          target: agentId,
          targetHandle: HANDLE_MIDDLEWARE_IN,
          animated: true,
          style: { stroke: "#a855f7", strokeWidth: 2, strokeDasharray: "5 5" },
        };
        return [...eds, newEdge];
      });
    },
    [nodes, edges, setNodes, setEdges],
  );

  const handleRemoveMiddlewareRefForAgent = useCallback(
    (mwRefId: string, masterMwId?: string) => {
      const targetRefNode = nodes.find(
        (n): n is LangGraphMiddlewareRefNode =>
          n.id === mwRefId && n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
      );

      if (masterMwId && targetRefNode) {
        const remainingIds = getMiddlewareRefIds(targetRefNode.data).filter(
          (mid) => mid !== masterMwId,
        );
        const shouldRemoveNode = remainingIds.length === 0;

        if (setNodes) {
          setNodes((nds) => {
            let emptyAfterUpdate = false;
            const mapped = nds.map((n) => {
              if (
                n.id !== mwRefId ||
                n.type !== LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF
              ) {
                return n;
              }
              const nextIds = getMiddlewareRefIds(n.data).filter(
                (mid) => mid !== masterMwId,
              );
              if (nextIds.length === 0) {
                emptyAfterUpdate = true;
              }
              return {
                ...n,
                data: {
                  ...n.data,
                  middlewareRefs: nextIds,
                  middlewareRef: nextIds[0],
                  label: computeMiddlewareRefLabel(n.data.label, nextIds, nds),
                },
              };
            });
            return emptyAfterUpdate
              ? mapped.filter((n) => n.id !== mwRefId)
              : mapped;
          });
        }

        setEdges((eds) => {
          if (shouldRemoveNode) {
            return eds.filter(
              (e) => e.source !== mwRefId && e.target !== mwRefId,
            );
          }
          return eds.filter(
            (e) =>
              !(
                e.type === "langgraph-reference" &&
                e.target === mwRefId &&
                e.source === masterMwId
              ),
          );
        });
        return;
      }

      if (setNodes) {
        setNodes((nds) => nds.filter((n) => n.id !== mwRefId));
      }
      setEdges((eds) =>
        eds.filter((e) => e.source !== mwRefId && e.target !== mwRefId),
      );
    },
    [nodes, setNodes, setEdges],
  );

  const handleToggleMiddlewareForAgent = useCallback(
    (agentId: string, mwId: string, connect: boolean) => {
      if (connect) {
        const srcNode = nodes.find((n) => n.id === mwId);
        // Strict rule: master MiddlewareNodes never connect directly to agents; route via MiddlewareRef
        if (srcNode?.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE) {
          handleAddMiddlewareRefForAgent(agentId, mwId);
          return;
        }
        if (
          srcNode?.type !== LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF &&
          !mwId.startsWith("mw_ref_")
        ) {
          return;
        }
      }

      setEdges((eds) => {
        if (!connect) {
          return eds.filter(
            (e) =>
              !(
                e.source === mwId &&
                e.target === agentId &&
                e.targetHandle === HANDLE_MIDDLEWARE_IN
              ),
          );
        }
        const existing = eds.find(
          (e) =>
            e.source === mwId &&
            e.target === agentId &&
            e.targetHandle === HANDLE_MIDDLEWARE_IN,
        );
        if (existing) return eds;
        const newEdge: LangGraphCanvasEdge = {
          id: `xy-edge__${mwId}${HANDLE_MIDDLEWARE_OUT}-${agentId}${HANDLE_MIDDLEWARE_IN}`,
          source: mwId,
          sourceHandle: HANDLE_MIDDLEWARE_OUT,
          target: agentId,
          targetHandle: HANDLE_MIDDLEWARE_IN,
          animated: true,
          style: { stroke: "#a855f7", strokeWidth: 2, strokeDasharray: "5 5" },
        };
        return [...eds, newEdge];
      });
    },
    [nodes, setEdges, handleAddMiddlewareRefForAgent],
  );

  const handleAddLLMRefForAgent = useCallback(
    (agentId: string, masterLLMId: string) => {
      handleSelectLLMForAgent(agentId, masterLLMId);
    },
    [handleSelectLLMForAgent],
  );

  const handleRemoveLLMRefForAgent = useCallback(
    (agentId: string) => {
      handleSelectLLMForAgent(agentId, null);
    },
    [handleSelectLLMForAgent],
  );

  return {
    availableLLMNodes,
    availableToolNodes,
    availableMiddlewareNodes,
    availableMemoryNodes,
    masterToolNodes,
    masterMiddlewareNodes,
    handleSelectLLMForAgent,
    handleAddLLMRefForAgent,
    handleRemoveLLMRefForAgent,
    handleToggleToolForAgent,
    handleToggleMiddlewareForAgent,
    handleToggleMemoryForAgent,
    handleAddToolRefForAgent,
    handleRemoveToolRefForAgent,
    handleAddMiddlewareRefForAgent,
    handleRemoveMiddlewareRefForAgent,
  };
}
