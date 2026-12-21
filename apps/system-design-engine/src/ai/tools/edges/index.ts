import type { StructuredToolInterface } from "@langchain/core/tools";
import { actionFlowEdgeEntry, connectActionFlowEdgeTool } from "./actionFlow";
import { connectDatabaseEdgeTool, databaseEdgeEntry } from "./database";
import { connectEmailEdgeTool, emailEdgeEntry } from "./email";
import { connectGraphNodesTool, deleteEdgeTool } from "./fallback";
import { connectForeignKeyEdgeTool, foreignKeyEdgeEntry } from "./foreignKey";
import { connectHookEdgeTool, hookReferenceEdgeEntry } from "./hookReference";
import { connectIdentityEdgeTool, identityEdgeEntry } from "./identity";
import { connectLangGraphEdgeTool, langGraphEdgeEntry } from "./langgraph";
import { connectMessagingEdgeTool, messagingEdgeEntry } from "./messaging";
import { connectPaymentsEdgeTool, paymentsEdgeEntry } from "./payments";
import type { EdgeToolMetadata, RegisteredEdgeTool } from "./registry";
import { connectServiceCallEdgeTool, serviceCallEdgeEntry } from "./serviceCall";
import { connectStateStoreEdgeTool, stateStoreEdgeEntry } from "./stateStore";
import { connectStorageEdgeTool, storageEdgeEntry } from "./storage";
import { connectTypeReferenceEdgeTool, typeReferenceEdgeEntry } from "./typeReference";
import { connectWebPageToZoneTool, webAppZoneEdgeEntry } from "./webAppZone";
import { connectWebRtcEdgeTool, webrtcEdgeEntry } from "./webrtc";
import { connectWebSocketEdgeTool, websocketEdgeEntry } from "./websocket";

export * from "./registry";
export {
  connectWebPageToZoneTool,
  connectForeignKeyEdgeTool,
  connectDatabaseEdgeTool,
  connectIdentityEdgeTool,
  connectMessagingEdgeTool,
  connectLangGraphEdgeTool,
  connectWebSocketEdgeTool,
  connectWebRtcEdgeTool,
  connectStateStoreEdgeTool,
  connectHookEdgeTool,
  connectTypeReferenceEdgeTool,
  connectStorageEdgeTool,
  connectPaymentsEdgeTool,
  connectEmailEdgeTool,
  connectActionFlowEdgeTool,
  connectServiceCallEdgeTool,
  connectGraphNodesTool,
  deleteEdgeTool,
};

/**
 * Central extensible registry of all schema-typed edge tools.
 * To introduce a new edge kind, define its spec with `defineEdgeTool(...)` in a new file
 * under `src/ai/tools/edges/` and add the entry to `EDGE_TOOL_ENTRIES` below.
 */
export const EDGE_TOOL_ENTRIES: readonly RegisteredEdgeTool[] = [
  webAppZoneEdgeEntry,
  foreignKeyEdgeEntry,
  databaseEdgeEntry,
  identityEdgeEntry,
  messagingEdgeEntry,
  langGraphEdgeEntry,
  websocketEdgeEntry,
  webrtcEdgeEntry,
  stateStoreEdgeEntry,
  hookReferenceEdgeEntry,
  typeReferenceEdgeEntry,
  storageEdgeEntry,
  paymentsEdgeEntry,
  emailEdgeEntry,
  actionFlowEdgeEntry,
  serviceCallEdgeEntry,
];

export const EDGE_TOOL_REGISTRY: ReadonlyMap<string, EdgeToolMetadata> = new Map(
  EDGE_TOOL_ENTRIES.map((entry) => [entry.metadata.name, entry.metadata]),
);

export const TYPED_EDGE_TOOLS: StructuredToolInterface[] = EDGE_TOOL_ENTRIES.map(
  (entry) => entry.tool,
);

export const ALL_EDGE_TOOLS: StructuredToolInterface[] = [
  ...TYPED_EDGE_TOOLS,
  connectGraphNodesTool,
  deleteEdgeTool,
];

export function getEdgeToolMetadata(name: string): EdgeToolMetadata | undefined {
  return EDGE_TOOL_REGISTRY.get(name);
}

export function formatEdgeToolLog(
  toolName: string,
  args: Record<string, unknown>,
): string | undefined {
  const meta = EDGE_TOOL_REGISTRY.get(toolName);
  return meta?.formatLog?.(args);
}
