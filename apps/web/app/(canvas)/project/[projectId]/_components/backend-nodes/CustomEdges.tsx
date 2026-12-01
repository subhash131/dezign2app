import { ForeignKeyEdge } from "./ForeignKeyEdge";
import { EdgeProps, getBezierPath, BaseEdge, EdgeLabelRenderer } from "@xyflow/react";
import { BackendEdge } from "@/types/canvas";

import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { useSimulationStore } from "@/lib/stores/simulationStore";
import { useShallow } from "zustand/react/shallow";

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
    </defs>
  </svg>
);

// 3. Database Reference Edge (Dashed, visible only when source DB node is selected)
export const DatabaseRefEdge = (props: EdgeProps<BackendEdge>) => {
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
};

// 1. HTTP/API Connection Edge (Blue/Teal)
export const HTTPConnectionEdge = (props: EdgeProps<BackendEdge>) => {
  const targetType = useBackendCanvasStore((s) => s.nodes.find((n) => n.id === props.target)?.type);
  const sourceType = useBackendCanvasStore((s) => s.nodes.find((n) => n.id === props.source)?.type);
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

  const isStateSubscription = Boolean(
    props.data?.isStateSubscription ||
      sourceType === "state_store" ||
      props.sourceHandle?.startsWith("store-field-out-") ||
      props.targetHandle?.startsWith("section-state-in-"),
  );

  const edgeColor = isStateSubscription ? "#06b6d4" : "#0ea5e9";
  const markerId = isStateSubscription ? "arrow-cyan" : "arrow-blue";
  const flowColor = isStateSubscription ? "#cffafe" : "#e0f2fe";
  const glowColor = isStateSubscription ? "rgba(6, 182, 212, 0.2)" : "rgba(14, 165, 233, 0.15)";

  const isInactive = simulation.hasRun && !simulation.isVisited;

  return (
    <g className={isInactive ? "pointer-events-none" : undefined} style={{ pointerEvents: isInactive ? "none" : undefined }}>
      <EdgeStyles />
      <EdgeMarkers />

      {/* Background/Base path */}
      <BaseEdge
        path={edgePath}
        interactionWidth={isInactive ? 0 : undefined}
        style={{
          ...style,
          strokeWidth: 3,
          stroke: glowColor,
          opacity: isInactive ? 0.05 : 1,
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
          strokeWidth: 1.5,
          stroke: edgeColor,
          opacity: isInactive ? 0.08 : 1,
          pointerEvents: isInactive ? "none" : undefined,
          filter: simulation.isCurrent
            ? `drop-shadow(0 0 5px ${edgeColor})`
            : undefined,
        }}
      />

      {/* Animated Flow dots */}
      {(!simulation.hasRun || simulation.isVisited) && (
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

      {/* Edge label badge (never shown for state subscriptions, email edges, or payments edges) */}
      {props.data?.label &&
        !isStateSubscription &&
        !props.sourceHandle?.startsWith("email-") &&
        !props.targetHandle?.startsWith("email-") &&
        !props.data?.emailTemplateId &&
        !props.data?.emailWebhookHandlerId &&
        !props.data?.emailWebhookEvent &&
        !props.sourceHandle?.startsWith("payments-out-") &&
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
              props.sourceHandle?.startsWith("events-")
                ? "w-4 h-4 rounded-full flex items-center justify-center bg-indigo-600 text-white border border-white/80 dark:border-indigo-300 text-[9px] font-bold shadow-md ring-2 ring-indigo-500/30 select-none cursor-default"
                : "px-1.5 py-0.5 rounded-full text-[9px] font-mono font-semibold bg-background/95 border border-blue-500/40 text-blue-500 shadow-xs"
            }
          >
            {props.data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </g>
  );
};

// 2. Messaging Edge (Purple/Lavender)
export const MessagingEdge = (props: EdgeProps<BackendEdge>) => {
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

      {/* Base shadow path */}
      <BaseEdge
        path={edgePath}
        interactionWidth={isInactive ? 0 : undefined}
        style={{
          ...style,
          strokeWidth: 3.5,
          stroke: "rgba(168, 85, 247, 0.12)",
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
          strokeWidth: 1.5,
          stroke: "#a855f7", // purple-500
          opacity: isInactive ? 0.08 : 1,
          pointerEvents: isInactive ? "none" : undefined,
          filter: simulation.isCurrent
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
};

// 4. Identity Connection Edge (Emerald/Teal Dashed)
export const IdentityConnectionEdge = (props: EdgeProps<BackendEdge>) => {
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
};

// 5. Transformer Reference Edge (Invisible reference edge between master transformer and transformer_ref nodes)
export const TransformerReferenceEdge = (props: EdgeProps<BackendEdge>) => {
  const isEdgeSelected = props.selected;
  const isNodeSelected = useBackendCanvasStore((s) => {
    const isSourceSelected = Boolean(s.nodes.find((n) => n.id === props.source)?.selected);
    const isTargetSelected = Boolean(s.nodes.find((n) => n.id === props.target)?.selected);
    const act = s.activeConfigItem;
    const isConfigActive =
      act?.nodeId === props.source ||
      act?.id === props.source ||
      act?.nodeId === props.target ||
      act?.id === props.target;
    const isUpstreamActive = Boolean(
      act &&
        s.edges.some(
          (e) =>
            e.target === props.source &&
            (e.source === act.nodeId || e.source === act.id),
        ),
    );
    return isSourceSelected || isTargetSelected || isConfigActive || isUpstreamActive;
  });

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
};

// 5b. Storage Reference Edge (Invisible reference edge between bucket on StorageNode and StorageOperationRefNode header)
export const StorageReferenceEdge = (props: EdgeProps<BackendEdge>) => {
  const isEdgeSelected = props.selected;
  const isNodeSelected = useBackendCanvasStore((s) => {
    const isSourceSelected = Boolean(s.nodes.find((n) => n.id === props.source)?.selected);
    const isTargetSelected = Boolean(s.nodes.find((n) => n.id === props.target)?.selected);
    const act = s.activeConfigItem;
    const isConfigActive =
      act?.nodeId === props.source ||
      act?.id === props.source ||
      act?.nodeId === props.target ||
      act?.id === props.target;
    const isUpstreamActive = Boolean(
      act &&
        s.edges.some(
          (e) =>
            e.target === props.source &&
            (e.source === act.nodeId || e.source === act.id),
        ),
    );
    return isSourceSelected || isTargetSelected || isConfigActive || isUpstreamActive;
  });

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
};

export type TypeReferenceEdgeProps = EdgeProps<BackendEdge>;

// 5. Type Reference Edge (Indigo dashed, conditionally visible when either connected node is selected, or always visible if extending a type)
export const TypeReferenceEdge = (props: TypeReferenceEdgeProps) => {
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
      <svg style={{ position: "absolute", top: 0, left: 0, width: 0, height: 0 }}>
        <defs>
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
        </defs>
      </svg>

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
};


// 5c. Page Reference Edge (Invisible reference edge between PageRef/LayoutRef node and target WebPage realtime connection)
export const PageReferenceEdge = (props: EdgeProps<BackendEdge>) => {
  const isEdgeSelected = props.selected;
  const isNodeSelected = useBackendCanvasStore((s) => {
    const isSourceSelected = Boolean(s.nodes.find((n) => n.id === props.source)?.selected);
    const isTargetSelected = Boolean(s.nodes.find((n) => n.id === props.target)?.selected);
    const act = s.activeConfigItem;
    const isConfigActive =
      act?.nodeId === props.source ||
      act?.id === props.source ||
      act?.nodeId === props.target ||
      act?.id === props.target;
    const isUpstreamActive = Boolean(
      act &&
        s.edges.some(
          (e) =>
            e.target === props.source &&
            (e.source === act.nodeId || e.source === act.id),
        ),
    );
    return isSourceSelected || isTargetSelected || isConfigActive || isUpstreamActive;
  });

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
};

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
