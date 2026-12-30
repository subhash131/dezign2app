import { inspectCanvasGraphTool, patchNodeDataTool, removeGraphElementTool } from "./nodes";
import {
  CANVAS_QUERY_TOOLS,
  getNodeDetailsTool,
  queryCanvasNodesTool,
  traverseCanvasGraphTool,
  WEBPAGE_SLICE_QUERY_TOOLS,
} from "./canvasQuery";
import {
  ALL_EDGE_TOOLS,
  connectActionFlowEdgeTool,
  connectDatabaseEdgeTool,
  connectEmailEdgeTool,
  connectForeignKeyEdgeTool,
  connectGraphNodesTool,
  connectHookEdgeTool,
  connectIdentityEdgeTool,
  connectLangGraphEdgeTool,
  connectMessagingEdgeTool,
  connectPaymentsEdgeTool,
  connectServiceCallEdgeTool,
  connectStateStoreEdgeTool,
  connectStorageEdgeTool,
  connectTypeReferenceEdgeTool,
  connectWebPageToZoneTool,
  connectWebRtcEdgeTool,
  connectWebSocketEdgeTool,
  deleteEdgeTool,
} from "./edges";
import {
  addWebPageActionTool,
  configureAuthTool,
  configureWebPageRealtimeAndCleanupTool,
  designWebAppAndPagesTool,
  inspectStudioComponentsTool,
  inspectStudioTreeTool,
  manageWebAppZoneTool,
  mutateStudioNodeTool,
  removeWebPageActionTool,
  removeWebPageComponentTool,
  removeWebPageHookTool,
  renameWebPageActionTool,
  upsertAuthNodeTool,
  upsertEmailNodeTool,
  upsertPageRefTool,
  upsertPaymentsNodeTool,
  upsertStudioThemeAndComponentsTool,
  upsertStudioTreeTool,
  upsertWebAppTool,
  upsertWebPageActionTool,
  upsertWebPageComponentTool,
  upsertWebPageHookTool,
  upsertWebPageSectionTool,
  upsertWebPageStateTool,
  upsertWebPageTool,
} from "./gatewayAndAuth";
import {
  upsertBrowserStorageTool,
  upsertCustomHookTool,
  upsertStateStoreTool,
} from "./frontendState";
import {
  upsertEndpointPipelineStepsTool,
  upsertServiceEndpointTool,
  upsertServiceTool,
  upsertTypesNodeTool,
} from "./services";
import {
  configureTransformerPackagesTool,
  runTransformerTestsTool,
  searchNpmPackagesTool,
  updateTransformerFunctionTool,
  upsertTransformerTool,
} from "./transformer";
import {
  upsertDatabaseAndEntityTool,
  upsertDbRefTool,
  upsertEntityDbOperationTool,
  upsertRedisCacheRefTool,
  upsertRedisInstanceAndSchemaTool,
  upsertStorageAndOpRefTool,
  upsertVectorDbRefTool,
} from "./databases";
import { upsertExternalApiTool, upsertKafkaAndEventsTool } from "./brokers";
import { upsertServiceWebSocketListenerTool, upsertWebSocketTool } from "./websocket";
import { upsertServiceWebRtcListenerTool, upsertWebRtcTool } from "./webrtc";
import { upsertLangGraphAgentTool, upsertLangGraphStudioGraphTool } from "./langgraph";
import { upsertLangGraphToolPipelineStepsTool } from "./langgraphToolSteps";
import { upsertLangGraphInvokeStepTool } from "./langgraphInvokeStep";

export * from "./shared";
export * from "./nodes";
export * from "./canvasQuery";
export * from "./nodeSchemaContext";
export * from "./edges";
export * from "./gatewayAndAuth";
export * from "./frontendState";
export * from "./services";
export * from "./transformer";
export * from "./databases";
export * from "./brokers";
export * from "./websocket";
export * from "./webrtc";
export * from "./langgraph";
export * from "./langgraphToolSteps";
export * from "./langgraphInvokeStep";
export * from "./action-generators";

export const SCHEMA_FOUNDATION_TOOLS = [
  inspectCanvasGraphTool,
  upsertDatabaseAndEntityTool,
  upsertEntityDbOperationTool,
  upsertRedisInstanceAndSchemaTool,
  upsertTypesNodeTool,
];

export const FRONTEND_AND_AUTH_TOOLS = [
  designWebAppAndPagesTool,
  configureAuthTool,
  upsertAuthNodeTool,
  upsertPaymentsNodeTool,
  upsertEmailNodeTool,
  upsertWebAppTool,
  manageWebAppZoneTool,
  upsertWebPageTool,
  upsertWebPageActionTool,
  upsertWebPageComponentTool,
  upsertWebPageHookTool,
  upsertWebPageStateTool,
  configureWebPageRealtimeAndCleanupTool,
  addWebPageActionTool,
  removeWebPageActionTool,
  removeWebPageComponentTool,
  removeWebPageHookTool,
  renameWebPageActionTool,
  upsertWebPageSectionTool,
  upsertPageRefTool,
  inspectStudioComponentsTool,
  inspectStudioTreeTool,
  upsertStudioTreeTool,
  mutateStudioNodeTool,
  upsertStudioThemeAndComponentsTool,
  upsertTypesNodeTool,
  upsertStateStoreTool,
  upsertBrowserStorageTool,
  upsertCustomHookTool,
];

export const CLIENT_STATE_TYPES_TOOLS = [
  inspectCanvasGraphTool,
  upsertTypesNodeTool,
  upsertStateStoreTool,
  upsertBrowserStorageTool,
  upsertCustomHookTool,
];

export const FRONTEND_SECTIONS_TOOLS = [
  inspectCanvasGraphTool,
  addWebPageActionTool,
  upsertWebPageActionTool,
  upsertWebPageStateTool,
  upsertWebPageComponentTool,
  upsertWebPageHookTool,
  removeWebPageActionTool,
  removeWebPageComponentTool,
  removeWebPageHookTool,
  renameWebPageActionTool,
  upsertWebPageSectionTool,
  upsertPageRefTool,
  inspectStudioComponentsTool,
  inspectStudioTreeTool,
  upsertStudioTreeTool,
  mutateStudioNodeTool,
  upsertStudioThemeAndComponentsTool,
  upsertStateStoreTool,
  upsertCustomHookTool,
  connectHookEdgeTool,
  upsertTypesNodeTool,
];

export const BACKEND_AND_INFRA_TOOLS = [
  upsertServiceTool,
  upsertServiceEndpointTool,
  upsertEndpointPipelineStepsTool,
  upsertLangGraphInvokeStepTool,
  upsertTransformerTool,
  configureTransformerPackagesTool,
  updateTransformerFunctionTool,
  searchNpmPackagesTool,
  runTransformerTestsTool,
  upsertDbRefTool,
  upsertEntityDbOperationTool,
  upsertRedisCacheRefTool,
  upsertVectorDbRefTool,
  upsertStorageAndOpRefTool,
  upsertKafkaAndEventsTool,
  upsertWebSocketTool,
  upsertServiceWebSocketListenerTool,
  upsertWebRtcTool,
  upsertServiceWebRtcListenerTool,
  upsertExternalApiTool,
  upsertLangGraphAgentTool,
  upsertLangGraphStudioGraphTool,
  upsertLangGraphToolPipelineStepsTool,
];

export const UNIVERSAL_WIRING_AND_EDIT_TOOLS = [
  inspectCanvasGraphTool,
  ...ALL_EDGE_TOOLS,
  patchNodeDataTool,
  removeGraphElementTool,
];

/**
 * Complete toolset across SchemaView, Cluster 1 (`webApp`, `webPage`, `auth`, allies),
 * and Clusters 2-5 (`service`, `transformer`, `types`, `db_ref`, `redis-cache`,
 * `storage`, `storage_operation_ref`, `vector_db_ref`, `kafka`, `external`, `langgraph`).
 */
export const allTools = [
  inspectCanvasGraphTool,
  ...CANVAS_QUERY_TOOLS,
  ...WEBPAGE_SLICE_QUERY_TOOLS,
  upsertDatabaseAndEntityTool,
  upsertEntityDbOperationTool,
  upsertRedisInstanceAndSchemaTool,
  upsertTypesNodeTool,
  configureAuthTool,
  upsertAuthNodeTool,
  upsertPaymentsNodeTool,
  upsertEmailNodeTool,
  upsertServiceTool,
  upsertServiceEndpointTool,
  upsertEndpointPipelineStepsTool,
  upsertLangGraphInvokeStepTool,
  upsertTransformerTool,
  configureTransformerPackagesTool,
  updateTransformerFunctionTool,
  searchNpmPackagesTool,
  runTransformerTestsTool,
  upsertDbRefTool,
  upsertRedisCacheRefTool,
  upsertVectorDbRefTool,
  upsertStorageAndOpRefTool,
  upsertKafkaAndEventsTool,
  upsertWebSocketTool,
  upsertServiceWebSocketListenerTool,
  upsertWebRtcTool,
  upsertServiceWebRtcListenerTool,
  upsertExternalApiTool,
  upsertLangGraphAgentTool,
  upsertLangGraphStudioGraphTool,
  upsertLangGraphToolPipelineStepsTool,
  designWebAppAndPagesTool,
  upsertWebAppTool,
  manageWebAppZoneTool,
  upsertWebPageTool,
  upsertWebPageActionTool,
  upsertWebPageComponentTool,
  upsertWebPageHookTool,
  upsertWebPageStateTool,
  configureWebPageRealtimeAndCleanupTool,
  addWebPageActionTool,
  removeWebPageActionTool,
  removeWebPageComponentTool,
  removeWebPageHookTool,
  renameWebPageActionTool,
  upsertWebPageSectionTool,
  upsertPageRefTool,
  inspectStudioComponentsTool,
  inspectStudioTreeTool,
  upsertStudioTreeTool,
  mutateStudioNodeTool,
  upsertStudioThemeAndComponentsTool,
  upsertStateStoreTool,
  upsertBrowserStorageTool,
  upsertCustomHookTool,
  ...ALL_EDGE_TOOLS,
  patchNodeDataTool,
  removeGraphElementTool,
];

export const tools = allTools;

export function selectToolsForPlanStatus(planStatus?: string) {
  if (planStatus === "approved") {
    return [
      ...SCHEMA_FOUNDATION_TOOLS,
      connectForeignKeyEdgeTool,
      connectDatabaseEdgeTool,
      connectTypeReferenceEdgeTool,
      connectGraphNodesTool,
      deleteEdgeTool,
      patchNodeDataTool,
      removeGraphElementTool,
    ];
  }
  if (planStatus === "nodes_approved") {
    return [
      ...UNIVERSAL_WIRING_AND_EDIT_TOOLS,
      designWebAppAndPagesTool,
      removeWebPageActionTool,
      removeWebPageComponentTool,
      renameWebPageActionTool,
      upsertWebPageSectionTool,
      upsertServiceEndpointTool,
      upsertEndpointPipelineStepsTool,
      upsertLangGraphInvokeStepTool,
      configureTransformerPackagesTool,
      updateTransformerFunctionTool,
      searchNpmPackagesTool,
      runTransformerTestsTool,
      upsertStateStoreTool,
      configureAuthTool,
      upsertAuthNodeTool,
      upsertPaymentsNodeTool,
      upsertEmailNodeTool,
      upsertPageRefTool,
      upsertEntityDbOperationTool,
      upsertDbRefTool,
      upsertRedisCacheRefTool,
      upsertKafkaAndEventsTool,
      upsertWebSocketTool,
      upsertServiceWebSocketListenerTool,
      upsertLangGraphAgentTool,
      upsertLangGraphToolPipelineStepsTool,
    ];
  }
  return allTools;
}

export {
  connectActionFlowEdgeTool,
  connectDatabaseEdgeTool,
  connectEmailEdgeTool,
  connectForeignKeyEdgeTool,
  connectIdentityEdgeTool,
  connectLangGraphEdgeTool,
  connectMessagingEdgeTool,
  connectPaymentsEdgeTool,
  connectServiceCallEdgeTool,
  connectStateStoreEdgeTool,
  connectStorageEdgeTool,
  connectTypeReferenceEdgeTool,
  connectWebSocketEdgeTool,
};
