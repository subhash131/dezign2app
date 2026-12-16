import { z } from "zod";
import { simpleDataSchema, dbRefDataSchema, storageOperationRefDataSchema } from "./base";
import { entityDataSchema } from "./entity";
import {
  kafkaDataSchema,
  sqsDataSchema,
  redisPubSubDataSchema,
  redisStreamsDataSchema,
  redisCacheDataSchema,
} from "./messaging";
import { storageDataSchema } from "./storage";
import {
  externalDataSchema,
  webPageDataSchema,
  webAppDataSchema,
  pageRefDataSchema,
  serviceDataSchema,
  workerDataSchema,
  serverlessDataSchema,
} from "./services";
import { typesNodeDataSchema } from "./typesNode/index";
import { webSocketNodeDataSchema } from "./websocket";
import { webRtcNodeDataSchema } from "./webrtc";
import {
  identityProviderDataSchema,
  apiGatewayDataSchema,
  loadBalancerDataSchema,
  webhookDataSchema,
  paymentsDataSchema,
  emailDataSchema,
} from "./gateway";
import { authDataSchema } from "./auth";
import {
  llmDataSchema,
  mcpServerDataSchema,
  vectorDbRefDataSchema,
  searchIndexDataSchema,
} from "./ai";
import { databaseDataSchema } from "./database";
import { langgraphDataSchema, langgraphStepDataSchema } from "./langgraph";
import {
  transformerNodeDataSchema,
  transformerRefDataSchema,
} from "./transformer";
import {
  hookNodeDataSchema,
  hookRefDataSchema,
  stateStoreNodeDataSchema,
  browserStorageNodeDataSchema,
} from "./frontend";

export const nodeDataSchemas: Record<string, z.ZodSchema> = {
  queue: simpleDataSchema,
  pubsub: simpleDataSchema,
  eventstream: simpleDataSchema,
  kafka: kafkaDataSchema,
  sqs: sqsDataSchema,
  "redis-pubsub": redisPubSubDataSchema,
  "redis-streams": redisStreamsDataSchema,
  "redis-cache": redisCacheDataSchema,
  redis_instance: databaseDataSchema,
  redis_schema: entityDataSchema,
  entity: entityDataSchema,
  database: databaseDataSchema,
  service: serviceDataSchema,
  db_ref: dbRefDataSchema,
  webApp: webAppDataSchema,
  webPage: webPageDataSchema,
  page_ref: pageRefDataSchema,
  types: typesNodeDataSchema,
  external: externalDataSchema,
  group: simpleDataSchema,
  storage: storageDataSchema,
  storage_operation_ref: storageOperationRefDataSchema,
  storage_ref: storageOperationRefDataSchema,
  bucket_ref: storageOperationRefDataSchema,
  storage_bucket_ref: storageOperationRefDataSchema,
  StorageBucketRefNode: storageOperationRefDataSchema,
  StorageOperationRefNode: storageOperationRefDataSchema,
  // New nodes
  worker: workerDataSchema,
  serverless: serverlessDataSchema,
  search_index: searchIndexDataSchema,
  api_gateway: apiGatewayDataSchema,
  load_balancer: loadBalancerDataSchema,
  webhook: webhookDataSchema,
  websocket: webSocketNodeDataSchema,
  webrtc: webRtcNodeDataSchema,
  llm: llmDataSchema,
  mcp_server: mcpServerDataSchema,
  vector_db_ref: vectorDbRefDataSchema,
  identity_provider: identityProviderDataSchema,
  auth: authDataSchema,
  payments: paymentsDataSchema,
  email: emailDataSchema,
  langgraph: langgraphDataSchema,
  langgraph_step: langgraphStepDataSchema,
  transformer: transformerNodeDataSchema,
  transformer_ref: transformerRefDataSchema,
  hook: hookNodeDataSchema,
  hook_ref: hookRefDataSchema,
  state_store: stateStoreNodeDataSchema,
  browser_storage: browserStorageNodeDataSchema,
};
