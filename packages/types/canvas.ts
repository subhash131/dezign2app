export interface NodeLike {
  id: string;
  type?: string;
  position?: { x: number; y: number };
  data?: Record<string, unknown>;
}

export interface EdgeLike {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  type?: string;
  label?: string;
  data?: Record<string, unknown>;
}

export interface EndpointLikeRecord {
  id: string;
  nodeId: string;
  name: string;
  type: string;
  [key: string]: unknown;
}

export interface EventLikeRecord {
  id: string;
  nodeId: string;
  variant?: "publish" | "consume";
  name: string;
  brokerNodeId?: string;
  messagingResourceId?: string;
  [key: string]: unknown;
}
