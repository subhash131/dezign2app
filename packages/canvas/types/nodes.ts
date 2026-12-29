import type {
  ServiceTechStack,
  ServiceTechVersion,
  WebClientTechStack,
  WebClientTechVersion,
  DatabaseEngine,
  DatabaseEngineVersion,
} from "../techStack";
import type { MessagingNodeData, AnyMessagingResource } from "./messaging";
import type {
  CanvasLangGraphNodeData,
  CanvasLangGraphStepNodeData,
  CanvasAINodeData,
  LangGraphMemoryDefinition,
  LangGraphMiddlewareDefinition,
} from "./langgraph";
import type { CanvasDatabaseNodeData, CanvasEntityNodeData } from "./database";
import type {
  CanvasServiceNodeData,
  CanvasTransformerNodeData,
  CanvasTransformerRefNodeData,
} from "./services";
import type { WebSocketNodeData } from "../schemas/nodes/websocket";
import type { WebRtcNodeData } from "../schemas/nodes/webrtc";
import type {
  CanvasWebAppNodeData,
  CanvasWebPageNodeData,
  CanvasPaymentsNodeData,
  CanvasEmailNodeData,
  CanvasPageRefNodeData,
  CanvasHookNodeData,
  HookScope,
  CanvasStateStoreNodeData,
  CanvasBrowserStorageNodeData,
} from "./web-app";
import type {
  CanvasWorkerNodeData,
  CanvasServerlessNodeData,
  CanvasInfrastructureNodeData,
  CanvasIdentityProviderNodeData,
  CanvasAuthNodeData,
} from "./infrastructure";
import type { Parameter } from "./simulation";
import type { JsonValue, JsonObject } from "./realtime";
import type { CustomTypeItem, CanvasTypesNodeData } from "./custom-types";
export type BackendNodeType =
  | "service"
  | "database"
  | "queue"
  | "pubsub"
  | "eventstream"
  | "kafka"
  | "redis-streams"
  | "sqs"
  | "redis-pubsub"
  | "redis-cache"
  | "entity"
  | "webPage"
  | "external"
  | "group"
  | "db_ref"
  | "storage"
  | "storage_operation_ref"
  | "storage_ref"
  | "bucket_ref"
  | "storage_bucket_ref"
  | "StorageBucketRefNode"
  | "StorageOperationRefNode"
  // Redis Dedicated Schema View Nodes
  | "redis_instance"
  | "redis_schema"
  // New node types
  | "worker"
  | "serverless"
  | "search_index"
  | "api_gateway"
  | "load_balancer"
  | "webhook"
  | "websocket"
  | "webrtc"
  | "llm"
  | "mcp_server"
  | "vector_db_ref"
  | "identity_provider"
  | "auth"
  | "webApp"
  | "webAppGroup"
  | "payments"
  | "email"
  | "langgraph"
  | "langgraph_step"
  | "page_ref"
  | "transformer"
  | "transformer_ref"
  | "hook"
  | "types"
  | "state_store"
  | "browser_storage";

/** Core fields present on every canvas node. */
export interface BaseNodeData {
  label: string;
  description?: string;
  color?: string;
  isWebClient?: boolean;
  parentId?: string;
  groupId?: string;
  group?: string;
  badge?: string;
  /** Nested position inside a group node. */
  position?: { x: number; y: number };
  /** Position override used in the graph-view layout. */
  graphPosition?: { x: number; y: number };
  // Tech stack & DB engine selection (shared by Service and Database nodes)
  techStack?: ServiceTechStack | WebClientTechStack;
  techVersion?: ServiceTechVersion | WebClientTechVersion;
  dbEngine?: DatabaseEngine;
  dbEngineVersion?: DatabaseEngineVersion;
  // Client & connection properties
  targetServerId?: string;
  targetRouteId?: string;
  pageSlug?: string;
  path?: string;
  route?: string;
  // Shared visual / misc
  authentication?: string;
  tags?: string[];
  systemBadge?: string;
  readOnly?: boolean;
  // Transformer node properties
  functionName?: string;
  scope?: "global" | "local";
  targetServiceId?: string;
  targetTransformerId?: string;
  serviceNodeId?: string;
  targetEndpointId?: string;
  targetEndpointIds?: string[];
  targetEventId?: string;
  targetEventIds?: string[];
  transformerRef?: string;
  inputSchema?: Parameter[];
  inputSchemaMode?: "field_builder" | "raw_json";
  inputSchemaRawJson?: string;
  logicMode?: "natural_language" | "code";
  prompt?: string;
  code?: string;
  returnSchema?: Parameter[];
  returnSchemaMode?: "field_builder" | "raw_json";
  returnSchemaRawJson?: string;
  isAsync?: boolean;
  /**
   * Page Visual Editor — AI-edited TSX source for this WebClient page.
   * When present, the compiler emits this directly instead of regenerating.
   * Stored in Convex so it syncs to all collaborators in real-time.
   */
  pageSourceCode?: string;
  /**
   * True while the AI agent is actively streaming a page edit.
   * Blocks concurrent prompts. Cleared automatically when the AI finishes.
   */
  aiEditing?: boolean;
  // Custom Types node properties
  definitionMode?: "visual" | "raw";
  rawTypeScript?: string;
  types?: CustomTypeItem[];
  stackOrder?: number;
}

export interface ExternalInputVariable {
  id: string;
  name: string;
  type: "string" | "number" | "boolean" | "object" | "array";
  required?: boolean;
  defaultValue?: string;
  description?: string;
}

export interface ExternalQueryParam extends Parameter {
  enabled?: boolean;
}

export interface ExternalHeader extends Parameter {
  enabled?: boolean;
}

export type ExternalDataPayload = JsonValue;

export interface ExternalTestResult {
  status?: number;
  statusText?: string;
  timeMs?: number;
  headers?: Record<string, string>;
  data?: ExternalDataPayload;
  error?: string;
  testedAt?: string;
  requestDetails?: {
    method?: string;
    url?: string;
    headers?: Record<string, string>;
    body?: ExternalDataPayload;
  };
}

export interface CanvasExternalNodeData extends Partial<BaseNodeData> {
  functionName?: string;
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  url?: string;
  baseUrl?: string;
  endpointPath?: string;
  inputVariables?: ExternalInputVariable[];
  queryParams?: ExternalQueryParam[];
  headers?: ExternalHeader[];
  bodyType?: "json" | "text" | "raw" | "none";
  bodyContent?: string;
  responseSchema?: JsonObject;
  errorResponseSchema?: JsonObject;
  lastTestResult?: ExternalTestResult;
  authType?: "none" | "bearer" | "apiKey" | "basic" | "custom";
  authHeader?: string;
  authQueryParam?: string;
  apiKey?: string;
  apiSecret?: string;
  docsUrl?: string;
  timeout?: string | number;
  rateLimit?: string;
  defaultHeaders?: Array<{
    id?: string;
    name: string;
    type: string;
    required?: boolean;
    description?: string;
    defaultValue?: string;
    key?: string;
    value?: string;
  }>;
  envVars?: Array<{
    id: string;
    name: string;
    description?: string;
  }>;
}

export type {
  StorageOperationKind,
  StorageOperationParam,
  StorageOperationBadge,
  StorageOperationFunction,
  CanvasStorageOperationRefNodeData,
  CanvasStorageBucketRefNodeData,
} from "./storage";
import type {
  StorageOperationFunction,
  CanvasStorageOperationRefNodeData,
  CanvasStorageBucketRefNodeData,
} from "./storage";

export interface CanvasStorageNodeData {
  storageProvider?: string;
  storageProviderOther?: string;
  defaultRegion?: string;
  endpointUrl?: string;
  cdnUrl?: string;
  accessPolicy?: string;
  publicAccess?: boolean;
  versioning?: boolean;
  encryption?: string;
  corsEnabled?: boolean;
  accessKeyIdEnv?: string;
  secretAccessKeyEnv?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  sessionTokenEnv?: string;
  roleArn?: string;
  forcePathStyle?: boolean;
  kmsKeyId?: string;
  buckets?: AnyMessagingResource[];
  storageOperations?: StorageOperationFunction[];
  storageNodeId?: string;
  bucketId?: string;
  bucketName?: string;
  /** Env vars declared on this Storage node — merged into any consuming app's .env at compile time. */
  envVars?: Array<{ id: string; name: string; description?: string }>;
}

/**
 * Composite data payload for every BackendNode.
 * All domain-specific fields are optional; only `BaseNodeData.label` is required.
 * Sub-type interfaces are prefixed with `Canvas` to avoid naming conflicts
 * with the Zod-inferred schema types in `@workspace/canvas/schemas`.
 */
export type BackendNodeData = Omit<BaseNodeData, "scope"> & {
  scope?: "global" | "local" | HookScope;
} &
  Partial<
    Omit<
      CanvasDatabaseNodeData &
        CanvasEntityNodeData &
        CanvasServiceNodeData &
        CanvasExternalNodeData &
        CanvasWebAppNodeData &
        CanvasWebPageNodeData &
        MessagingNodeData &
        CanvasStorageNodeData &
        CanvasStorageOperationRefNodeData &
        CanvasWorkerNodeData &
        CanvasServerlessNodeData &
        CanvasInfrastructureNodeData &
        CanvasAINodeData &
        CanvasIdentityProviderNodeData &
        CanvasAuthNodeData &
        CanvasPaymentsNodeData &
        CanvasEmailNodeData &
        CanvasLangGraphNodeData &
        CanvasLangGraphStepNodeData &
        LangGraphMemoryDefinition &
        LangGraphMiddlewareDefinition &
        CanvasPageRefNodeData &
        CanvasTransformerNodeData &
        CanvasTransformerRefNodeData &
        CanvasHookNodeData &
        CanvasTypesNodeData &
        CanvasStateStoreNodeData &
        CanvasBrowserStorageNodeData &
        WebSocketNodeData &
        WebRtcNodeData,
      "scope"
    >
  >;

export type BackendNode = {
  id: string;
  nodeId?: string;
  type: BackendNodeType;
  position: { x: number; y: number };
  data: BackendNodeData;
  fractionalIndex: string; // For Z-order
  parentId?: string;
  style?: Record<string, string | number | boolean | null | undefined>;
  width?: number;
  height?: number;
  selected?: boolean;
  dragging?: boolean;
  zIndex?: number;
  sourcePosition?: string;
  targetPosition?: string;
};

/**
 * Per-node-type data payload mapping for discriminated `TypedBackendNode` narrowing.
 */
export interface BackendNodeDataByType {
  service: BaseNodeData & CanvasServiceNodeData;
  database: BaseNodeData & CanvasDatabaseNodeData;
  redis_instance: BaseNodeData & CanvasDatabaseNodeData;
  entity: BaseNodeData & CanvasEntityNodeData;
  redis_schema: BaseNodeData & CanvasEntityNodeData;
  queue: BaseNodeData & MessagingNodeData;
  pubsub: BaseNodeData & MessagingNodeData;
  eventstream: BaseNodeData & MessagingNodeData;
  kafka: BaseNodeData & MessagingNodeData;
  "redis-streams": BaseNodeData & MessagingNodeData;
  sqs: BaseNodeData & MessagingNodeData;
  "redis-pubsub": BaseNodeData & MessagingNodeData;
  "redis-cache": BaseNodeData & CanvasEntityNodeData & MessagingNodeData;
  webPage: BaseNodeData & CanvasWebPageNodeData;
  webApp: BaseNodeData & CanvasWebAppNodeData;
  webAppGroup: BaseNodeData;
  external: BaseNodeData & CanvasExternalNodeData;
  group: BaseNodeData;
  db_ref: BaseNodeData & Partial<CanvasEntityNodeData>;
  storage: BaseNodeData & CanvasStorageNodeData;
  storage_operation_ref: BaseNodeData & CanvasStorageOperationRefNodeData;
  storage_ref: BaseNodeData & CanvasStorageOperationRefNodeData;
  bucket_ref: BaseNodeData & CanvasStorageBucketRefNodeData;
  storage_bucket_ref: BaseNodeData & CanvasStorageBucketRefNodeData;
  StorageBucketRefNode: BaseNodeData & CanvasStorageBucketRefNodeData;
  StorageOperationRefNode: BaseNodeData & CanvasStorageOperationRefNodeData;
  worker: BaseNodeData & CanvasWorkerNodeData;
  serverless: BaseNodeData & CanvasServerlessNodeData;
  search_index: BaseNodeData & CanvasInfrastructureNodeData;
  api_gateway: BaseNodeData & CanvasInfrastructureNodeData;
  load_balancer: BaseNodeData & CanvasInfrastructureNodeData;
  webhook: BaseNodeData & CanvasServiceNodeData;
  websocket: BaseNodeData & WebSocketNodeData;
  webrtc: BaseNodeData & WebRtcNodeData;
  llm: BaseNodeData & CanvasAINodeData;
  mcp_server: BaseNodeData & CanvasAINodeData;
  vector_db_ref: BaseNodeData & Partial<CanvasEntityNodeData>;
  identity_provider: BaseNodeData & CanvasIdentityProviderNodeData;
  auth: BaseNodeData & CanvasAuthNodeData;
  payments: BaseNodeData & CanvasPaymentsNodeData;
  email: BaseNodeData & CanvasEmailNodeData;
  langgraph: BaseNodeData & CanvasLangGraphNodeData;
  langgraph_step: BaseNodeData & CanvasLangGraphStepNodeData;
  page_ref: BaseNodeData & CanvasPageRefNodeData;
  transformer: BaseNodeData & CanvasTransformerNodeData;
  transformer_ref: BaseNodeData & CanvasTransformerRefNodeData;
  hook: BaseNodeData & CanvasHookNodeData;
  types: BaseNodeData & CanvasTypesNodeData;
  state_store: BaseNodeData & CanvasStateStoreNodeData;
  browser_storage: BaseNodeData & CanvasBrowserStorageNodeData;
}

/**
 * Discriminated union variant of `BackendNode` keyed on `node.type`.
 */
export type TypedBackendNode<TType extends BackendNodeType = BackendNodeType> = {
  [K in TType]: Omit<BackendNode, "type" | "data"> & {
    type: K;
    data: BackendNodeDataByType[K];
  };
}[TType];

/**
 * Type guard narrowing a `BackendNode` (or node-like record) to a specific `BackendNodeType`.
 */
export function isBackendNodeOfType<TType extends BackendNodeType>(
  node: { type?: string } | null | undefined,
  nodeType: TType,
): node is TypedBackendNode<TType> {
  return node?.type === nodeType;
}

/**
 * Extracts typed node data when `node.type === nodeType`, otherwise returns `undefined`.
 */
export function getTypedNodeData<TType extends BackendNodeType>(
  node: { type?: string; data?: unknown } | null | undefined,
  nodeType: TType,
): BackendNodeDataByType[TType] | undefined {
  if (!node || node.type !== nodeType || !node.data || typeof node.data !== "object") {
    return undefined;
  }
  return node.data as BackendNodeDataByType[TType];
}

// BackendNodeData is defined above (composite of all node domain sub-types).
// BackendNodeItem is kept for AI tool / store compatibility.
export interface BackendNodeItem {
  nodeId: string;
  type?: string;
  data?: BackendNodeData;
}

/**
 * Describes a reusable function exported by a shared package (db, kafka, redis, etc.)
 * so service nodes can auto-import and call them in generated route handlers.
 */
export interface ReusableFunction {
  /** Human-readable function name, e.g. "findAllUsers" */
  name: string;
  /** Full import path, e.g. "@workspace/db/helpers/users" */
  importPath: string;
  /** TypeScript signature for documentation, e.g. "findAllUsers(): User[]" */
  signature: string;
  /** The entity/table/topic this function targets, e.g. "users" */
  targetName: string;
  /** CRUD operation kind or category */
  kind: "findAll" | "findById" | "create" | "update" | "upsert" | "delete" | "publish" | "consume" | "custom";
  /** Whether the return type is an array (used for safe element navigation in response mapping) */
  returnIsArray?: boolean;
}

/**
 * Represents a database operation target resolved for a generated route endpoint.
 */
export interface TargetDbOperation {
  fn: ReusableFunction;
  callExpr: string;
  operationKind: "read" | "create" | "update" | "delete";
  tableNodeId?: string;
}
