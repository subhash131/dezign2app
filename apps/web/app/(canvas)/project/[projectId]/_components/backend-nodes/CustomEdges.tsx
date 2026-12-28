import React from "react";
import { ForeignKeyEdge } from "./ForeignKeyEdge";
import { EdgeProps, getBezierPath, BaseEdge, EdgeLabelRenderer } from "@xyflow/react";
import { BackendEdge } from "@/types/canvas";

import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { useSimulationStore } from "@/lib/stores/simulationStore";
import { useShallow } from "zustand/react/shallow";

function useIsReferenceEdgeActive(source: string, target: string): boolean {
  return useBackendCanvasStore((s) => {
    let isSourceSelected = false;
    let isTargetSelected = false;
    for (const n of s.nodes) {
      if (n.id === source) isSourceSelected = Boolean(n.selected);
      if (n.id === target) isTargetSelected = Boolean(n.selected);
      if (isSourceSelected || isTargetSelected) return true;
    }
    const act = s.activeConfigItem;
    if (!act) return false;
    if (act.nodeId === source || act.id === source || act.nodeId === target || act.id === target) {
      return true;
    }
    return s.edges.some(
      (e) => e.target === source && (e.source === act.nodeId || e.source === act.id),
    );
  });
}

function useSimulationEdgeState(edgeId: string) {
  return useSimulationStore(
    useShallow((s) => {
      if (s.status === "idle") {
        return { hasRun: false, isVisited: false, isCurrent: false };
      }
      const hasRun = true;
      const visitedTrace = s.trace.slice(0, s.activeIndex + 1);
      const isVisited =
        s.activeEdgeIds.includes(edgeId) ||
        visitedTrace.some((t) => t.edgeId === edgeId);
      const isCurrent = s.currentEdgeId === edgeId;
      return { hasRun, isVisited, isCurrent };
    }),
  );
}

// Inline styles for animations
const EdgeStyles = () => (
  <style>{`
    @keyframes flow-dash-forward {
      from {
        stroke-dashoffset: 16;
      }
      to {
        stroke-dashoffset: 0;
      }
    }
    .edge-flow-animated {
      stroke-dasharray: 6, 6;
      animation: flow-dash-forward 0.8s linear infinite;
    }
    .edge-flow-animated-fast {
      stroke-dasharray: 4, 4;
      animation: flow-dash-forward 0.5s linear infinite;
    }
  `}</style>
);

// Standard markers for edges
const EdgeMarkers = () => (
  <svg style={{ position: "absolute", top: 0, left: 0, width: 0, height: 0 }}>
    <defs>
      <marker
        id="arrow-blue"
        viewBox="0 0 10 10"
        refX="6"
        refY="5"
        markerWidth="6"
        markerHeight="6"
        orient="auto-start-reverse"
      >
        <path d="M 0 0 L 10 5 L 0 10 z" fill="#0ea5e9" />
      </marker>
      <marker
        id="arrow-purple"
        viewBox="0 0 10 10"
        refX="6"
        refY="5"
        markerWidth="6"
        markerHeight="6"
        orient="auto-start-reverse"
      >
        <path d="M 0 0 L 10 5 L 0 10 z" fill="#a855f7" />
      </marker>
      <marker
        id="arrow-amber"
        viewBox="0 0 10 10"
        refX="6"
        refY="5"
        markerWidth="6"
        markerHeight="6"
        orient="auto-start-reverse"
      >
        <path d="M 0 0 L 10 5 L 0 10 z" fill="#f59e0b" />
      </marker>
      <marker
        id="arrow-cyan"
        viewBox="0 0 10 10"
        refX="6"
        refY="5"
        markerWidth="6"
        markerHeight="6"
        orient="auto-start-reverse"
      >
        <path d="M 0 0 L 10 5 L 0 10 z" fill="#06b6d4" />
      </marker>
      <marker
        id="arrow-orange"
        viewBox="0 0 10 10"
        refX="6"
        refY="5"
        markerWidth="6"
        markerHeight="6"
        orient="auto-start-reverse"
      >
        <path d="M 0 0 L 10 5 L 0 10 z" fill="#f97316" />
      </marker>
      <marker
        id="arrow-indigo"
        viewBox="0 0 10 10"
        refX="6"
        refY="5"
        markerWidth="6"
        markerHeight="6"
        orient="auto-start-reverse"
      >
        <path d="M 0 0 L 10 5 L 0 10 z" fill="#6366f1" />
      </marker>
      <marker
        id="arrow-langgraph"
        viewBox="0 0 10 10"
        refX="6"
        refY="5"
        markerWidth="6"
        markerHeight="6"
        orient="auto-start-reverse"
      >
        <path d="M 0 0 L 10 5 L 0 10 z" fill="#006ddd" />
      </marker>
    </defs>
  </svg>
);

// 3. Database Reference Edge (Dashed, visible only when source DB node is selected)
export const DatabaseRefEdge = React.memo((props: EdgeProps<BackendEdge>) => {
  const {
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    style,
    source,
  } = props;

  const { isDbSelected, dbColor } = useBackendCanvasStore(
    useShallow((s) => {
      const src = s.nodes.find((n) => n.id === source);
      return {
        isDbSelected: Boolean(src?.selected),
        dbColor: src?.data?.color || "#f59e0b",
      };
    }),
  );
  const simulation = useSimulationEdgeState(props.id);

  const isInactive = simulation.hasRun && !simulation.isVisited;

  // Requirement: Show edges ONLY when the database node is selected
  if (!isDbSelected) {
    return null;
  }

  const markerId = `arrow-db-${dbColor.replace("#", "")}`;

  const [edgePath] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  return (
    <g className={isInactive ? "pointer-events-none" : undefined} style={{ pointerEvents: isInactive ? "none" : undefined }}>
      <EdgeStyles />
      <svg style={{ position: "absolute", top: 0, left: 0, width: 0, height: 0 }}>
        <defs>
          <marker
            id={markerId}
            viewBox="0 0 10 10"
            refX="6"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" fill={dbColor} />
          </marker>
        </defs>
      </svg>

      {/* Base path / glow */}
      <BaseEdge
        path={edgePath}
        interactionWidth={isInactive ? 0 : undefined}
        style={{
          ...style,
          strokeWidth: 3,
          stroke: `${dbColor}20`,
          opacity: isInactive ? 0.05 : 1,
          pointerEvents: isInactive ? "none" : undefined,
        }}
      />

      {/* Main dashed edge */}
      <BaseEdge
        path={edgePath}
        markerEnd={`url(#${markerId})`}
        interactionWidth={isInactive ? 0 : undefined}
        style={{
          ...style,
          strokeWidth: 1.5,
          stroke: dbColor,
          strokeDasharray: "4, 4",
          opacity: isInactive ? 0.08 : 1,
          pointerEvents: isInactive ? "none" : undefined,
          filter: simulation.isCurrent
            ? `drop-shadow(0 0 5px ${dbColor})`
            : undefined,
        }}
      />
    </g>
  );
});

const DB_REF_EDGE_COLOR = "#f97316";
const WEBPAGE_ACTION_EDGE_COLOR = "#6366f1"; // indigo-500 (matches left action handle)
const LANGGRAPH_EDGE_COLOR = "#006ddd"; // matches LangGraphNode GRAPH STATE SCHEMA banner
const WEBPAGE_ACTION_TARGET_HANDLE_RE =
  /^(?:event-in-|pageload-in-|mount-in-|onmount-in-|unmount-in-|interval-in-|effect-in-|action-in-)/;

// 1. HTTP/API Connection Edge (Blue/Teal, Orange for db_ref nodes, Violet for WebPage actions)
export const HTTPConnectionEdge = React.memo(
  (
    props: EdgeProps<BackendEdge> & {
      sourceHandle?: string | null;
      targetHandle?: string | null;
    },
  ) => {
  const sourceHandle = props.sourceHandle ?? props.sourceHandleId;
  const targetHandle = props.targetHandle ?? props.targetHandleId;

  const {
    sourceType,
    targetType,
    isDbRefEdge,
    isThisDbRefSelected,
    hasOtherDbRefSelected,
    isConnectedNodeSelected,
    hasMultipleActionEdges,
  } = useBackendCanvasStore(
    useShallow((s) => {
      const src = s.nodes.find((n) => n.id === props.source);
      const tgt = s.nodes.find((n) => n.id === props.target);
      const sType = src?.type;
      const tType = tgt?.type;
      const activeId = s.activeConfigItem?.nodeId || s.activeConfigItem?.id;
      const isNodeSelected =
        Boolean(src?.selected) ||
        Boolean(tgt?.selected) ||
        activeId === props.source ||
        activeId === props.target;
      const multipleActionEdges =
        sType === "webPage" && Boolean(sourceHandle?.startsWith("events-"))
          ? s.edges.some(
              (e) =>
                e.id !== props.id &&
                e.source === props.source &&
                e.sourceHandle === sourceHandle,
            )
          : false;
      const isDbRef = sType === "db_ref" || tType === "db_ref";
      if (!isDbRef) {
        return {
          sourceType: sType,
          targetType: tType,
          isDbRefEdge: false,
          isThisDbRefSelected: false,
          hasOtherDbRefSelected: false,
          isConnectedNodeSelected: isNodeSelected,
          hasMultipleActionEdges: multipleActionEdges,
        };
      }
      const dbRefId = sType === "db_ref" ? props.source : props.target;
      const dbRefNode = sType === "db_ref" ? src : tgt;
      const isThisSelected = Boolean(dbRefNode?.selected) || activeId === dbRefId;
      const anyDbRefSelected =
        s.activeConfigItem?.type === "db_ref" ||
        s.nodes.some((n) => n.type === "db_ref" && Boolean(n.selected));
      return {
        sourceType: sType,
        targetType: tType,
        isDbRefEdge: true,
        isThisDbRefSelected: isThisSelected,
        hasOtherDbRefSelected: anyDbRefSelected && !isThisSelected,
        isConnectedNodeSelected: isNodeSelected,
        hasMultipleActionEdges: multipleActionEdges,
      };
    }),
  );
  const [isHovered, setIsHovered] = React.useState(false);
  const simulation = useSimulationEdgeState(props.id);

  if (targetType === "database") {
    return <DatabaseRefEdge {...props} />;
  }

  if (
    sourceType === "types" ||
    targetType === "types" ||
    props.data?.isTypeReference ||
    props.data?.isExtensionEdge
  ) {
    return <TypeReferenceEdge {...props} />;
  }

  const {
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    style,
  } = props;

  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const isWebPageActionEdge =
    !isDbRefEdge &&
    Boolean(
      (sourceType === "webPage" && sourceHandle?.startsWith("events-")) ||
        (targetType === "webPage" &&
          targetHandle &&
          WEBPAGE_ACTION_TARGET_HANDLE_RE.test(targetHandle) &&
          sourceType !== "state_store" &&
          sourceType !== "websocket"),
    );

  const isLangGraphEdge =
    !isDbRefEdge &&
    !isWebPageActionEdge &&
    (sourceType === "langgraph" || targetType === "langgraph");

  const isStateSubscription =
    !isDbRefEdge &&
    !isWebPageActionEdge &&
    !isLangGraphEdge &&
    Boolean(
      props.data?.isStateSubscription ||
        sourceType === "state_store" ||
        sourceType === "websocket" ||
        targetType === "websocket" ||
        sourceHandle?.startsWith("store-field-out-") ||
        sourceHandle?.startsWith("ws-") ||
        targetHandle?.startsWith("component-in:") ||
        targetHandle?.startsWith("section-state-in-") ||
        targetHandle?.startsWith("websocket-in-"),
    );

  const isEdgeHighlighted = isDbRefEdge
    ? Boolean(props.selected) || isHovered || isThisDbRefSelected
    : Boolean(props.selected) || isHovered || isConnectedNodeSelected;
  const isDbRefDimmed =
    isDbRefEdge && hasOtherDbRefSelected && !props.selected && !isHovered;
  const hasVividSolidStroke =
    isDbRefEdge || isWebPageActionEdge || isLangGraphEdge;

  const edgeColor = isDbRefEdge
    ? DB_REF_EDGE_COLOR
    : isWebPageActionEdge
      ? WEBPAGE_ACTION_EDGE_COLOR
      : isLangGraphEdge
        ? LANGGRAPH_EDGE_COLOR
        : isStateSubscription
          ? "#06b6d4"
          : "#0ea5e9";
  const markerId = isDbRefEdge
    ? "arrow-orange"
    : isWebPageActionEdge
      ? "arrow-indigo"
      : isLangGraphEdge
        ? "arrow-langgraph"
        : isStateSubscription
          ? "arrow-cyan"
          : "arrow-blue";
  const flowColor = isDbRefEdge
    ? "#ffedd5"
    : isWebPageActionEdge
      ? "#e0e7ff"
      : isLangGraphEdge
        ? "#dbeafe"
        : isStateSubscription
          ? "#cffafe"
          : "#e0f2fe";
  const glowColor = isDbRefEdge
    ? isEdgeHighlighted
      ? "rgba(249, 115, 22, 0.35)"
      : "rgba(249, 115, 22, 0.18)"
    : isWebPageActionEdge
      ? isEdgeHighlighted
        ? "rgba(99, 102, 241, 0.35)"
        : "rgba(99, 102, 241, 0.18)"
      : isLangGraphEdge
        ? isEdgeHighlighted
          ? "rgba(0, 109, 221, 0.4)"
          : "rgba(0, 109, 221, 0.2)"
        : isStateSubscription
          ? isEdgeHighlighted
            ? "rgba(6, 182, 212, 0.35)"
            : "rgba(6, 182, 212, 0.2)"
          : isEdgeHighlighted
            ? "rgba(14, 165, 233, 0.3)"
            : "rgba(14, 165, 233, 0.15)";

  const isInactive = simulation.hasRun && !simulation.isVisited;

  return (
    <g
      className={isInactive ? "pointer-events-none" : undefined}
      style={{ pointerEvents: isInactive ? "none" : undefined }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <EdgeStyles />
      <EdgeMarkers />

      {/* Background/Base path */}
      <BaseEdge
        path={edgePath}
        interactionWidth={isInactive ? 0 : undefined}
        style={{
          ...style,
          strokeWidth: isEdgeHighlighted ? 5 : 3,
          stroke: glowColor,
          opacity: isInactive ? 0.05 : isDbRefDimmed ? 0.18 : 1,
          pointerEvents: isInactive ? "none" : undefined,
        }}
      />

      {/* Main coloured edge */}
      <BaseEdge
        path={edgePath}
        markerEnd={`url(#${markerId})`}
        interactionWidth={isInactive ? 0 : undefined}
        style={{
          ...style,
          strokeWidth: isEdgeHighlighted ? 2.25 : hasVividSolidStroke ? 1.75 : 1.5,
          stroke: edgeColor,
          opacity: isInactive ? 0.08 : isDbRefDimmed ? 0.24 : 1,
          pointerEvents: isInactive ? "none" : undefined,
          filter:
            simulation.isCurrent || isEdgeHighlighted
              ? `drop-shadow(0 0 5px ${edgeColor})`
              : undefined,
        }}
      />

      {/* Animated Flow dots (vivid edges only render flow dots during active simulation step so edge color stays crisp) */}
      {((!hasVividSolidStroke && (!simulation.hasRun || simulation.isVisited)) ||
        (hasVividSolidStroke && simulation.isCurrent)) && (
        <path
          d={edgePath}
          fill="none"
          className={
            simulation.isCurrent ? "edge-flow-animated-fast" : undefined
          }
          style={{
            strokeWidth: 1.5,
            stroke: flowColor,
            pointerEvents: "none",
            opacity: simulation.hasRun && !simulation.isCurrent ? 0.35 : 1,
          }}
        />
      )}

      {/* Edge label badge (never shown for state subscriptions, email edges, payments edges, or single-step WebPage actions) */}
      {props.data?.label &&
        !isStateSubscription &&
        (!sourceHandle?.startsWith("events-") || hasMultipleActionEdges) &&
        !sourceHandle?.startsWith("email-") &&
        !targetHandle?.startsWith("email-") &&
        !props.data?.emailTemplateId &&
        !props.data?.emailWebhookHandlerId &&
        !props.data?.emailWebhookEvent &&
        !sourceHandle?.startsWith("payments-out-") &&
        !props.data?.paymentsProductId &&
        !props.data?.paymentsDiscountId &&
        !props.data?.paymentsWebhookHandlerId &&
        !props.data?.paymentsWebhookEvent && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: isInactive ? "none" : "all",
              opacity: isInactive ? 0.1 : 1,
            }}
            className={
              sourceHandle?.startsWith("events-")
                ? "w-4 h-4 rounded-full flex items-center justify-center bg-indigo-600 text-white border border-white/80 dark:border-indigo-300 text-[9px] font-bold shadow-md ring-2 ring-indigo-500/30 select-none cursor-default"
                : isLangGraphEdge
                  ? "px-1.5 py-0.5 rounded-full text-[9px] font-mono font-semibold bg-background/95 border border-[#006ddd]/40 text-[#006ddd] shadow-xs"
                  : "px-1.5 py-0.5 rounded-full text-[9px] font-mono font-semibold bg-background/95 border border-blue-500/40 text-blue-500 shadow-xs"
            }
          >
            {props.data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </g>
  );
});

// 2. Messaging Edge (Purple/Lavender)
export const MessagingEdge = React.memo((props: EdgeProps<BackendEdge>) => {
  const {
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    style,
  } = props;
  const isConnectedNodeSelected = useBackendCanvasStore((s) => {
    const activeId = s.activeConfigItem?.nodeId || s.activeConfigItem?.id;
    if (activeId === props.source || activeId === props.target) return true;
    return s.nodes.some(
      (n) => (n.id === props.source || n.id === props.target) && Boolean(n.selected),
    );
  });
  const [isHovered, setIsHovered] = React.useState(false);
  const simulation = useSimulationEdgeState(props.id);
  const isInactive = simulation.hasRun && !simulation.isVisited;
  const isHighlighted = Boolean(props.selected) || isHovered || isConnectedNodeSelected;

  const [edgePath] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  return (
    <g
      className={isInactive ? "pointer-events-none" : undefined}
      style={{ pointerEvents: isInactive ? "none" : undefined }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <EdgeStyles />
      <EdgeMarkers />

      {/* Base shadow path */}
      <BaseEdge
        path={edgePath}
        interactionWidth={isInactive ? 0 : undefined}
        style={{
          ...style,
          strokeWidth: isHighlighted ? 5 : 3.5,
          stroke: isHighlighted ? "rgba(168, 85, 247, 0.3)" : "rgba(168, 85, 247, 0.12)",
          opacity: isInactive ? 0.05 : 1,
          pointerEvents: isInactive ? "none" : undefined,
        }}
      />

      {/* Main purple edge */}
      <BaseEdge
        path={edgePath}
        markerEnd="url(#arrow-purple)"
        interactionWidth={isInactive ? 0 : undefined}
        style={{
          ...style,
          strokeWidth: isHighlighted ? 2.25 : 1.5,
          stroke: "#a855f7", // purple-500
          opacity: isInactive ? 0.08 : 1,
          pointerEvents: isInactive ? "none" : undefined,
          filter:
            simulation.isCurrent || isHighlighted
              ? "drop-shadow(0 0 5px #a855f7)"
              : undefined,
        }}
      />

      {/* Animated messaging pulses */}
      {(!simulation.hasRun || simulation.isVisited) && (
        <path
          d={edgePath}
          fill="none"
          className={simulation.isCurrent ? "edge-flow-animated" : undefined}
          style={{
            strokeWidth: 1.5,
            stroke: "#f3e8ff", // purple-100 overlay
            pointerEvents: "none",
            opacity: simulation.hasRun && !simulation.isCurrent ? 0.35 : 1,
          }}
        />
      )}
    </g>
  );
});

// 4. Identity Connection Edge (Emerald/Teal Dashed)
export const IdentityConnectionEdge = React.memo((props: EdgeProps<BackendEdge>) => {
  const {
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    style,
  } = props;
  const simulation = useSimulationEdgeState(props.id);
  const isInactive = simulation.hasRun && !simulation.isVisited;

  const [edgePath] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  return (
    <g className={isInactive ? "pointer-events-none" : undefined} style={{ pointerEvents: isInactive ? "none" : undefined }}>
      <EdgeStyles />
      <EdgeMarkers />

      {/* Base path */}
      <BaseEdge
        path={edgePath}
        interactionWidth={isInactive ? 0 : undefined}
        style={{
          ...style,
          strokeWidth: 3,
          stroke: "rgba(16, 185, 129, 0.1)",
          opacity: isInactive ? 0.05 : 1,
          pointerEvents: isInactive ? "none" : undefined,
        }}
      />

      {/* Main dashed edge */}
      <BaseEdge
        path={edgePath}
        interactionWidth={isInactive ? 0 : undefined}
        style={{
          ...style,
          strokeWidth: 1.5,
          stroke: "#10b981", // emerald-500
          strokeDasharray: "4, 4",
          opacity: isInactive ? 0.08 : 1,
          pointerEvents: isInactive ? "none" : undefined,
          filter: simulation.isCurrent
            ? "drop-shadow(0 0 5px #10b981)"
            : undefined,
        }}
      />
    </g>
  );
});

// 5. Transformer Reference Edge (Invisible reference edge between master transformer and transformer_ref nodes)
export const TransformerReferenceEdge = React.memo((props: EdgeProps<BackendEdge>) => {
  const isEdgeSelected = props.selected;
  const isNodeSelected = useIsReferenceEdgeActive(props.source, props.target);

  const isVisible = isEdgeSelected || isNodeSelected;

  const {
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    style,
  } = props;

  const [edgePath] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetPosition,
    targetX,
    targetY,
  });

  if (!isVisible) {
    return null;
  }

  return (
    <g className="pointer-events-none" style={{ pointerEvents: "none" }}>
      <EdgeStyles />
      <EdgeMarkers />

      {/* Subtle purple background glow */}
      <BaseEdge
        path={edgePath}
        interactionWidth={0}
        style={{
          ...style,
          strokeWidth: 4,
          stroke: "rgba(168, 85, 247, 0.25)",
          filter: "drop-shadow(0 0 6px rgba(168, 85, 247, 0.6))",
          pointerEvents: "none",
        }}
      />

      {/* Main purple dashed reference line */}
      <BaseEdge
        path={edgePath}
        markerEnd="url(#arrow-purple)"
        interactionWidth={0}
        style={{
          ...style,
          strokeWidth: 1.5,
          stroke: "#a855f7", // purple-500
          strokeDasharray: "4, 4",
          pointerEvents: "none",
        }}
      />
    </g>
  );
});

// 5b. Storage Reference Edge (Invisible reference edge between bucket on StorageNode and StorageOperationRefNode header)
export const StorageReferenceEdge = React.memo((props: EdgeProps<BackendEdge>) => {
  const isEdgeSelected = props.selected;
  const isNodeSelected = useIsReferenceEdgeActive(props.source, props.target);

  const isVisible = isEdgeSelected || isNodeSelected;

  const {
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    style,
  } = props;

  const [edgePath] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetPosition,
    targetX,
    targetY,
  });

  if (!isVisible) {
    return null;
  }

  return (
    <g className="pointer-events-none" style={{ pointerEvents: "none" }}>
      <EdgeStyles />
      <EdgeMarkers />

      {/* Subtle amber background glow */}
      <BaseEdge
        path={edgePath}
        interactionWidth={0}
        style={{
          ...style,
          strokeWidth: 4,
          stroke: "#f59e0b25",
          filter: "drop-shadow(0 0 6px #f59e0b80)",
          pointerEvents: "none",
        }}
      />

      {/* Main dashed edge */}
      <BaseEdge
        path={edgePath}
        interactionWidth={0}
        style={{
          ...style,
          strokeWidth: 1.5,
          stroke: "#f59e0b", // amber-500
          strokeDasharray: "4, 4",
          pointerEvents: "none",
        }}
      />
    </g>
  );
});

export type TypeReferenceEdgeProps = EdgeProps<BackendEdge>;

// 5. Type Reference Edge (Indigo dashed, conditionally visible when either connected node is selected, or always visible if extending a type)
export const TypeReferenceEdge = React.memo((props: TypeReferenceEdgeProps) => {
  const {
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    style,
    source,
    target,
    data,
    selected,
  } = props;

  const isSourceSelected = useBackendCanvasStore((s) => Boolean(s.nodes.find((n) => n.id === source)?.selected));
  const isTargetSelected = useBackendCanvasStore((s) => Boolean(s.nodes.find((n) => n.id === target)?.selected));

  const isExtensionEdge = Boolean(data?.isExtensionEdge);
  const isNodeSelected = Boolean(isSourceSelected || isTargetSelected || selected);

  // Hidden when unselected, unless it is a visual extension edge
  if (!isExtensionEdge && !isNodeSelected) {
    return null;
  }

  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const edgeColor = isExtensionEdge ? "#8b5cf6" : "#6366f1"; // purple-500 for extends, indigo-500 for package types
  const markerId = isExtensionEdge ? "arrow-purple" : "arrow-indigo";

  return (
    <g className={!isExtensionEdge ? "pointer-events-none" : undefined} style={{ pointerEvents: !isExtensionEdge ? "none" : undefined }}>
      <EdgeStyles />
      <EdgeMarkers />

      {/* Glow path */}
      <BaseEdge
        path={edgePath}
        interactionWidth={isExtensionEdge ? undefined : 0}
        style={{
          ...style,
          strokeWidth: 4,
          stroke: `${edgeColor}25`,
          filter: `drop-shadow(0 0 6px ${edgeColor}80)`,
          pointerEvents: !isExtensionEdge ? "none" : undefined,
        }}
      />

      {/* Main dashed edge */}
      <BaseEdge
        path={edgePath}
        markerEnd={`url(#${markerId})`}
        interactionWidth={isExtensionEdge ? undefined : 0}
        style={{
          ...style,
          strokeWidth: 1.5,
          stroke: edgeColor,
          strokeDasharray: "4, 4",
          pointerEvents: !isExtensionEdge ? "none" : undefined,
        }}
      />

      {/* Pill label only if extending a type */}
      {isExtensionEdge && data?.label && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: "all",
            }}
            className="px-1.5 py-0.5 rounded-full text-[9px] font-mono font-semibold bg-background/95 border border-purple-500/50 text-purple-400 shadow-xs ring-1 ring-purple-500/20"
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </g>
  );
});


// 5c. Page Reference Edge (Invisible reference edge between PageRef/LayoutRef node and target WebPage realtime connection)
export const PageReferenceEdge = React.memo((props: EdgeProps<BackendEdge>) => {
  const isEdgeSelected = props.selected;
  const isNodeSelected = useIsReferenceEdgeActive(props.source, props.target);

  const isVisible = isEdgeSelected || isNodeSelected;

  const {
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    style,
  } = props;

  const [edgePath] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetPosition,
    targetX,
    targetY,
  });

  if (!isVisible) {
    return null;
  }

  return (
    <g className="pointer-events-none" style={{ pointerEvents: "none" }}>
      <EdgeStyles />
      <EdgeMarkers />

      {/* Subtle purple background glow */}
      <BaseEdge
        path={edgePath}
        interactionWidth={0}
        style={{
          ...style,
          strokeWidth: 4,
          stroke: "rgba(168, 85, 247, 0.25)",
          filter: "drop-shadow(0 0 6px rgba(168, 85, 247, 0.6))",
          pointerEvents: "none",
        }}
      />

      {/* Main purple dashed reference line */}
      <BaseEdge
        path={edgePath}
        markerEnd="url(#arrow-purple)"
        interactionWidth={0}
        style={{
          ...style,
          strokeWidth: 1.5,
          stroke: "#a855f7",
          strokeDasharray: "4, 4",
          pointerEvents: "none",
        }}
      />
    </g>
  );
});

export const canvasEdgeTypes = {
  "foreign-key": ForeignKeyEdge,
  connection: HTTPConnectionEdge,
  message: MessagingEdge,
  "database-connection": DatabaseRefEdge,
  "identity-connection": IdentityConnectionEdge,
  "transformer-reference": TransformerReferenceEdge,
  "storage-reference": StorageReferenceEdge,
  "type-reference": TypeReferenceEdge,
  "page-reference": PageReferenceEdge,
  reference: TransformerReferenceEdge,
};
