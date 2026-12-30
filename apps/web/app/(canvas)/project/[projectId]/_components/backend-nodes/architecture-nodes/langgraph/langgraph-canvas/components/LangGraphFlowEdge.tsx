import React from "react";
import {
  BaseEdge,
  Position,
  getBezierPath,
  useReactFlow,
  type EdgeProps,
} from "@xyflow/react";

const BACK_EDGE_THRESHOLD_PX = 24;
const LOOP_CLEARANCE_Y_PX = 56;
const LOOP_LANE_GAP_PX = 32;
const LOOP_OFFSET_X_PX = 40;
const LOOP_CORNER_RADIUS_PX = 24;
const DEFAULT_NODE_WIDTH_PX = 280;
const DEFAULT_NODE_HEIGHT_PX = 180;
const SPAN_PADDING_X_PX = 48;

export interface BackEdgePathInput {
  sourceX: number;
  sourceY: number;
  targetX: number;
  targetY: number;
  loopY: number;
  offsetX?: number;
  radius?: number;
}

export interface BackEdgePathResult {
  path: string;
  labelX: number;
  labelY: number;
}

/**
 * Returns true when an edge represents a horizontal control-flow self-loop or flows
 * backward (right-to-left) across the canvas layout. Vertical resource-wiring edges
 * (e.g., Tool Ref / LLM Ref connecting Bottom -> Top) are excluded.
 */
export function isBackLoopEdge(
  source: string,
  target: string,
  sourceX: number,
  targetX: number,
  sourcePosition: string = Position.Right,
  targetPosition: string = Position.Left,
): boolean {
  if (sourcePosition !== Position.Right || targetPosition !== Position.Left) {
    return false;
  }
  return source === target || sourceX > targetX + BACK_EDGE_THRESHOLD_PX;
}

/**
 * Builds a smooth rounded U-turn SVG path underneath intermediate nodes for a backward edge
 * or self-loop, returning both the SVG path string and bottom-midpoint label coordinates.
 */
export function buildBackEdgePath({
  sourceX,
  sourceY,
  targetX,
  targetY,
  loopY,
  offsetX = LOOP_OFFSET_X_PX,
  radius = LOOP_CORNER_RADIUS_PX,
}: BackEdgePathInput): BackEdgePathResult {
  const rightX = Math.max(sourceX, targetX) + offsetX;
  const leftX = Math.min(sourceX, targetX) - offsetX;
  const safeLoopY = Math.max(loopY, Math.max(sourceY, targetY) + LOOP_CLEARANCE_Y_PX);

  const halfSpanX = Math.max(0, (rightX - leftX) / 2);
  const halfDropRight = Math.max(0, (safeLoopY - sourceY) / 2);
  const halfDropLeft = Math.max(0, (safeLoopY - targetY) / 2);

  const rExit = Math.max(0, Math.min(radius, offsetX / 2, halfDropRight));
  const rBottomRight = Math.max(0, Math.min(radius, halfDropRight, halfSpanX));
  const rBottomLeft = Math.max(0, Math.min(radius, halfDropLeft, halfSpanX));
  const rEntry = Math.max(0, Math.min(radius, offsetX / 2, halfDropLeft));

  const path = [
    `M ${sourceX} ${sourceY}`,
    `L ${rightX - rExit} ${sourceY}`,
    `Q ${rightX} ${sourceY} ${rightX} ${sourceY + rExit}`,
    `L ${rightX} ${safeLoopY - rBottomRight}`,
    `Q ${rightX} ${safeLoopY} ${rightX - rBottomRight} ${safeLoopY}`,
    `L ${leftX + rBottomLeft} ${safeLoopY}`,
    `Q ${leftX} ${safeLoopY} ${leftX} ${safeLoopY - rBottomLeft}`,
    `L ${leftX} ${targetY + rEntry}`,
    `Q ${leftX} ${targetY} ${leftX + rEntry} ${targetY}`,
    `L ${targetX} ${targetY}`,
  ].join(" ");

  return {
    path,
    labelX: (sourceX + targetX) / 2,
    labelY: safeLoopY,
  };
}

export type LangGraphFlowEdgeProps = EdgeProps & {
  interactionWidth?: number;
  label?: React.ReactNode;
  labelStyle?: React.CSSProperties;
  labelShowBg?: boolean;
  labelBgStyle?: React.CSSProperties;
  labelBgPadding?: [number, number];
  labelBgBorderRadius?: number;
};

interface MeasuredNodeLike {
  id: string;
  hidden?: boolean;
  position: { x: number; y: number };
  width?: number;
  height?: number;
  measured?: { width?: number; height?: number };
}

/**
 * Custom flow edge for LangGraph Studio.
 * Forward edges use React Flow's standard bezier path; backward/self-loop edges
 * route cleanly underneath any intermediate nodes in staggered lanes.
 */
export const LangGraphFlowEdge: React.FC<LangGraphFlowEdgeProps> = React.memo((props) => {
  const {
    id,
    source,
    target,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    style,
    markerEnd,
    interactionWidth,
    label,
    labelStyle,
    labelShowBg,
    labelBgStyle,
    labelBgPadding,
    labelBgBorderRadius,
    data,
  } = props;

  const { getNodes } = useReactFlow();
  const isBackEdge = isBackLoopEdge(
    source,
    target,
    sourceX,
    targetX,
    sourcePosition,
    targetPosition,
  );

  let edgePath: string;
  let labelX: number;
  let labelY: number;

  if (isBackEdge) {
    const minSpanX = Math.min(sourceX, targetX) - SPAN_PADDING_X_PX;
    const maxSpanX = Math.max(sourceX, targetX) + SPAN_PADDING_X_PX;

    let maxBottom = Math.max(sourceY, targetY);
    for (const rawNode of getNodes()) {
      const node = rawNode as unknown as MeasuredNodeLike;
      if (node.hidden) continue;
      const nx = node.position.x;
      const nw = node.measured?.width ?? node.width ?? DEFAULT_NODE_WIDTH_PX;
      const nh = node.measured?.height ?? node.height ?? DEFAULT_NODE_HEIGHT_PX;
      if (nx + nw >= minSpanX && nx <= maxSpanX) {
        maxBottom = Math.max(maxBottom, node.position.y + nh);
      }
    }

    const rawLane = (data as Record<string, unknown> | undefined)?.loopLaneIndex;
    const laneIndex = typeof rawLane === "number" && rawLane >= 0 ? rawLane : 0;
    const loopY = maxBottom + LOOP_CLEARANCE_Y_PX + laneIndex * LOOP_LANE_GAP_PX;

    const back = buildBackEdgePath({
      sourceX,
      sourceY,
      targetX,
      targetY,
      loopY,
    });
    edgePath = back.path;
    labelX = back.labelX;
    labelY = back.labelY;
  } else {
    [edgePath, labelX, labelY] = getBezierPath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX,
      targetY,
      targetPosition,
    });
  }

  return (
    <BaseEdge
      id={id}
      path={edgePath}
      labelX={labelX}
      labelY={labelY}
      label={label}
      labelStyle={labelStyle}
      labelShowBg={labelShowBg}
      labelBgStyle={labelBgStyle}
      labelBgPadding={labelBgPadding}
      labelBgBorderRadius={labelBgBorderRadius}
      markerEnd={markerEnd}
      interactionWidth={interactionWidth}
      style={style}
    />
  );
});

LangGraphFlowEdge.displayName = "LangGraphFlowEdge";
