import type { StudioBreakpoint, StudioFrameNode } from "@workspace/canvas";
import type { BackendEdge, BackendNode } from "@/types/canvas";

export const STUDIO_GENERATED_DIR = ".studio-generated";

export const LEFT_SIDEBAR_DEFAULT_WIDTH = 256;
export const LEFT_SIDEBAR_MIN_WIDTH = 192;
export const LEFT_SIDEBAR_MAX_WIDTH = 480;
export const RIGHT_SIDEBAR_DEFAULT_WIDTH = 288;
export const RIGHT_SIDEBAR_MIN_WIDTH = 240;
export const RIGHT_SIDEBAR_MAX_WIDTH = 520;
export const MIN_CENTER_STAGE_WIDTH = 260;
export const MAX_STUDIO_HISTORY = 100;

export interface StudioHistoryEntry {
  root: StudioFrameNode;
  selectedNodeIds: string[];
}

export interface StudioTargetHistory {
  past: StudioHistoryEntry[];
  future: StudioHistoryEntry[];
}

export interface WebpageStudioWorkspaceProps {
  projectId: string;
  projectName: string;
  pageNode: BackendNode;
  webAppNode: BackendNode | null;
  allNodes: BackendNode[];
  allEdges: BackendEdge[];
  outputDir: string;
  onFilesSynced?: () => void;
  externalStudioSyncVersion?: number;
  onActiveTargetChange?: (target: {
    nodeId: string;
    pageName: string;
    pageRoute: string;
  }) => void;
  onViewportChange?: (viewport: StudioBreakpoint) => void;
  highlightedNodeId?: string | null;
  selectedNodeIdOverride?: { nodeId: string; version: number } | null;
  onStudioTreeChange?: (info: { root: StudioFrameNode; targetNodeId: string }) => void;
}
