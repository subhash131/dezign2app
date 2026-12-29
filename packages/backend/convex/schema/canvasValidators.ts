import { v, type GenericValidator } from "convex/values";
import { zodToConvex } from "convex-helpers/server/zod";
import {
  authDataSchema,
  browserStorageNodeDataSchema,
  databaseDataSchema,
  dbRefDataSchema,
  emailDataSchema,
  entityDataSchema,
  entitySyncWarningSchema,
  externalDataSchema,
  hookNodeDataSchema,
  identityProviderDataSchema,
  kafkaDataSchema,
  langgraphStepDataSchema,
  llmDataSchema,
  loadBalancerDataSchema,
  mcpServerDataSchema,
  pageRefDataSchema,
  paymentsDataSchema,
  redisCacheDataSchema,
  redisPubSubDataSchema,
  redisStreamsDataSchema,
  searchIndexDataSchema,
  simpleDataSchema,
  sqsDataSchema,
  stateStoreNodeDataSchema,
  storageDataSchema,
  storageOperationFunctionSchema,
  storageOperationRefDataSchema,
  transformerNodeDataSchema,
  transformerPackageImportSchema,
  transformerRefDataSchema,
  typesNodeDataSchema,
  vectorDbRefDataSchema,
  webAppDataSchema,
  webhookDataSchema,
  workerDataSchema,
} from "@workspace/canvas/schemas";
import {
  envVarConvexValidator,
  nodeDependencyItemConvexValidator,
} from "./validators/shared";
import {
  safeApiGatewayDataSchema,
  safeServerlessDataSchema,
  safeServiceDataSchema,
  safeWebSocketNodeDataSchema,
  safeWebRtcNodeDataSchema,
} from "./validators/pipelineAndServices";
import {
  browserStorageConvexDataValidator,
  browserStorageKeyConvexValidator,
  stateStoreConvexDataValidator,
  webPageConvexDataValidator,
  hookItemConvexValidator,
} from "./validators/frontend";
import { langgraphConvexDataValidator } from "./validators/langgraph";

export * from "./validators/shared";
export * from "./validators/pipelineAndServices";
export * from "./validators/frontend";
export * from "./validators/langgraph";

export const backendDbRefDataValidator = zodToConvex(dbRefDataSchema);
export const backendDatabaseDataValidator = zodToConvex(databaseDataSchema);
export const backendEntityDataValidator = zodToConvex(entityDataSchema);
export const backendSimpleDataValidator = zodToConvex(simpleDataSchema);
export const backendGroupDataValidator = zodToConvex(simpleDataSchema);
export const backendTypesNodeDataValidator = zodToConvex(typesNodeDataSchema);
export const backendStorageOperationRefDataValidator = zodToConvex(
  storageOperationRefDataSchema,
);
export const backendStorageBucketRefDataValidator =
  backendStorageOperationRefDataValidator;

const storageOperationFunctionConvexValidator = zodToConvex(
  storageOperationFunctionSchema,
);
const entitySyncWarningConvexValidator = zodToConvex(entitySyncWarningSchema);
const transformerPackageImportConvexValidator = zodToConvex(
  transformerPackageImportSchema,
);

const serviceConvexValidator = zodToConvex(safeServiceDataSchema);
const pageRefConvexValidator = zodToConvex(pageRefDataSchema);
const webAppConvexValidator = zodToConvex(webAppDataSchema);
const externalConvexValidator = zodToConvex(externalDataSchema);
const kafkaConvexValidator = zodToConvex(kafkaDataSchema);
const sqsConvexValidator = zodToConvex(sqsDataSchema);
const redisPubSubConvexValidator = zodToConvex(redisPubSubDataSchema);
const redisStreamsConvexValidator = zodToConvex(redisStreamsDataSchema);
const redisCacheConvexValidator = zodToConvex(redisCacheDataSchema);
const storageConvexValidator = zodToConvex(storageDataSchema);
const workerConvexValidator = zodToConvex(workerDataSchema);
const serverlessConvexValidator = zodToConvex(safeServerlessDataSchema);
const searchIndexConvexValidator = zodToConvex(searchIndexDataSchema);
const apiGatewayConvexValidator = zodToConvex(safeApiGatewayDataSchema);
const loadBalancerConvexValidator = zodToConvex(loadBalancerDataSchema);
const webhookConvexValidator = zodToConvex(webhookDataSchema);
const llmConvexValidator = zodToConvex(llmDataSchema);
const mcpServerConvexValidator = zodToConvex(mcpServerDataSchema);
const vectorDbRefConvexValidator = zodToConvex(vectorDbRefDataSchema);
const identityProviderConvexValidator = zodToConvex(identityProviderDataSchema);
const authConvexValidator = zodToConvex(authDataSchema);
const paymentsConvexValidator = zodToConvex(paymentsDataSchema);
const emailConvexValidator = zodToConvex(emailDataSchema);
const webSocketConvexValidator = zodToConvex(safeWebSocketNodeDataSchema);
const webRtcConvexValidator = zodToConvex(safeWebRtcNodeDataSchema);
const langgraphStepConvexValidator = zodToConvex(langgraphStepDataSchema);
const transformerConvexValidator = zodToConvex(transformerNodeDataSchema);
const transformerRefConvexValidator = zodToConvex(transformerRefDataSchema);
const baseHookNodeConvexValidator = zodToConvex(
  hookNodeDataSchema.omit({ reactHooks: true }),
);
const hookConvexValidator = v.object({
  ...baseHookNodeConvexValidator.fields,
  reactHooks: v.optional(v.array(hookItemConvexValidator)),
});
const stateStoreZodConvexValidator = zodToConvex(stateStoreNodeDataSchema);
const browserStorageZodConvexValidator = zodToConvex(browserStorageNodeDataSchema);

/**
 * Authoritative per-node-type Convex validators shared with `system-design-engine`
 * so Convex schema/validator updates apply automatically without duplicate definitions.
 */
export const convexNodeDataValidators: Record<string, GenericValidator> = {
  queue: backendSimpleDataValidator,
  pubsub: backendSimpleDataValidator,
  eventstream: backendSimpleDataValidator,
  group: backendGroupDataValidator,
  kafka: kafkaConvexValidator,
  sqs: sqsConvexValidator,
  "redis-pubsub": redisPubSubConvexValidator,
  "redis-streams": redisStreamsConvexValidator,
  "redis-cache": redisCacheConvexValidator,
  redis_instance: backendDatabaseDataValidator,
  redis_schema: backendEntityDataValidator,
  entity: backendEntityDataValidator,
  database: backendDatabaseDataValidator,
  service: serviceConvexValidator,
  db_ref: backendDbRefDataValidator,
  webApp: webAppConvexValidator,
  webPage: webPageConvexDataValidator,
  page_ref: pageRefConvexValidator,
  types: backendTypesNodeDataValidator,
  external: externalConvexValidator,
  storage: storageConvexValidator,
  storage_operation_ref: backendStorageOperationRefDataValidator,
  storage_ref: backendStorageOperationRefDataValidator,
  bucket_ref: backendStorageOperationRefDataValidator,
  storage_bucket_ref: backendStorageOperationRefDataValidator,
  StorageBucketRefNode: backendStorageOperationRefDataValidator,
  StorageOperationRefNode: backendStorageOperationRefDataValidator,
  worker: workerConvexValidator,
  serverless: serverlessConvexValidator,
  search_index: searchIndexConvexValidator,
  api_gateway: apiGatewayConvexValidator,
  load_balancer: loadBalancerConvexValidator,
  webhook: webhookConvexValidator,
  websocket: webSocketConvexValidator,
  webrtc: webRtcConvexValidator,
  llm: llmConvexValidator,
  mcp_server: mcpServerConvexValidator,
  vector_db_ref: vectorDbRefConvexValidator,
  identity_provider: identityProviderConvexValidator,
  auth: authConvexValidator,
  payments: paymentsConvexValidator,
  email: emailConvexValidator,
  langgraph: langgraphConvexDataValidator,
  langgraph_step: langgraphStepConvexValidator,
  transformer: transformerConvexValidator,
  transformer_ref: transformerRefConvexValidator,
  hook: hookConvexValidator,
  state_store: stateStoreConvexDataValidator,
  browser_storage: browserStorageConvexDataValidator,
};

const schemaNodeFallbackValidator = v.object({
  label: v.string(),
  color: v.optional(v.string()),
  parentId: v.optional(v.string()),
  groupId: v.optional(v.string()),
  group: v.optional(v.string()),
  badge: v.optional(v.string()),
  description: v.optional(v.string()),
  position: v.optional(v.object({ x: v.number(), y: v.number() })),
  style: v.optional(
    v.record(
      v.string(),
      v.union(v.string(), v.number(), v.boolean(), v.null()),
    ),
  ),
  width: v.optional(v.number()),
  height: v.optional(v.number()),
  isReadOnly: v.optional(v.boolean()),
  readOnly: v.optional(v.boolean()),
  systemBadge: v.optional(v.string()),
  envVars: v.optional(v.array(envVarConvexValidator)),
});

export const schemaNodeDataValidator = v.union(
  backendEntityDataValidator,
  backendDatabaseDataValidator,
  backendGroupDataValidator,
  schemaNodeFallbackValidator,
);

// Combined Node Data Union Validator (for polymorphic canvas_architecture_nodes.data and unified upsert mutation)
export const backendNodeDataValidator = v.union(
  serviceConvexValidator,
  backendDbRefDataValidator,
  webPageConvexDataValidator,
  pageRefConvexValidator,
  webAppConvexValidator,
  externalConvexValidator,
  backendSimpleDataValidator,
  backendEntityDataValidator,
  backendDatabaseDataValidator,
  kafkaConvexValidator,
  sqsConvexValidator,
  redisPubSubConvexValidator,
  redisStreamsConvexValidator,
  redisCacheConvexValidator,
  storageConvexValidator,
  backendStorageOperationRefDataValidator,
  workerConvexValidator,
  serverlessConvexValidator,
  searchIndexConvexValidator,
  apiGatewayConvexValidator,
  loadBalancerConvexValidator,
  webhookConvexValidator,
  llmConvexValidator,
  mcpServerConvexValidator,
  vectorDbRefConvexValidator,
  identityProviderConvexValidator,
  authConvexValidator,
  paymentsConvexValidator,
  emailConvexValidator,
  webSocketConvexValidator,
  webRtcConvexValidator,
  langgraphConvexDataValidator,
  langgraphStepConvexValidator,
  transformerConvexValidator,
  transformerRefConvexValidator,
  hookConvexValidator,
  backendTypesNodeDataValidator,
  stateStoreConvexDataValidator,
  stateStoreZodConvexValidator,
  browserStorageConvexDataValidator,
  browserStorageZodConvexValidator,
  // Fallback for partial updates (label is always present on real nodes)
  v.object({
    label: v.string(),
    color: v.optional(v.string()),
    parentId: v.optional(v.string()),
    groupId: v.optional(v.string()),
    group: v.optional(v.string()),
    badge: v.optional(v.string()),
    description: v.optional(v.string()),
    targetServiceId: v.optional(v.string()),
    targetWebAppId: v.optional(v.string()),
    serviceNodeId: v.optional(v.string()),
    position: v.optional(v.object({ x: v.number(), y: v.number() })),
    style: v.optional(
      v.record(
        v.string(),
        v.union(v.string(), v.number(), v.boolean(), v.null()),
      ),
    ),
    width: v.optional(v.number()),
    height: v.optional(v.number()),
    pageSourceCode: v.optional(v.string()),
    aiEditing: v.optional(v.boolean()),
    isLayout: v.optional(v.boolean()),
    layoutSidebarInitialized: v.optional(v.boolean()),
    layoutTopbarInitialized: v.optional(v.boolean()),
    isPackageNode: v.optional(v.boolean()),
    packageName: v.optional(v.string()),
    packageVersion: v.optional(v.string()),
    isInstalled: v.optional(v.boolean()),
    installError: v.optional(v.string()),
    isReadOnly: v.optional(v.boolean()),
    readOnly: v.optional(v.boolean()),
    systemBadge: v.optional(v.string()),
    stackOrder: v.optional(v.number()),
    storageNodeId: v.optional(v.string()),
    storageProvider: v.optional(v.string()),
    bucketId: v.optional(v.string()),
    bucketName: v.optional(v.string()),
    operationId: v.optional(v.string()),
    storageOperations: v.optional(
      v.array(storageOperationFunctionConvexValidator),
    ),
    sourceEntityId: v.optional(v.string()),
    sourceEntityName: v.optional(v.string()),
    entityUpdatedAt: v.optional(v.number()),
    entitySyncWarning: v.optional(entitySyncWarningConvexValidator),
    sourceServiceId: v.optional(v.string()),
    sourceServiceName: v.optional(v.string()),
    isServiceEndpointSchemas: v.optional(v.boolean()),
    serviceUpdatedAt: v.optional(v.number()),
    targetLangGraphId: v.optional(v.string()),
    sourceLangGraphId: v.optional(v.string()),
    sourceLangGraphName: v.optional(v.string()),
    isLangGraphPackage: v.optional(v.boolean()),
    langGraphUpdatedAt: v.optional(v.number()),
    sourceWebSocketId: v.optional(v.string()),
    sourceWebSocketName: v.optional(v.string()),
    isWebSocketPackage: v.optional(v.boolean()),
    webSocketUpdatedAt: v.optional(v.number()),
    envVars: v.optional(v.array(envVarConvexValidator)),
    expandedStepStacks: v.optional(v.array(v.string())),
    importedTransformerIds: v.optional(v.array(v.string())),
    packageImports: v.optional(
      v.array(transformerPackageImportConvexValidator),
    ),
    customDependencies: v.optional(v.array(nodeDependencyItemConvexValidator)),
    storageEngine: v.optional(v.string()),
    storageName: v.optional(v.string()),
    namespace: v.optional(v.string()),
    keys: v.optional(v.array(browserStorageKeyConvexValidator)),
    targetPageIds: v.optional(v.array(v.string())),
  }),
);
