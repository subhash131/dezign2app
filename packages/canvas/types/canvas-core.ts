import type { Endpoint, IdentityProvider } from "../schemas";
import type { AnyMessagingResource } from "./messaging";
import type { BackendNode } from "./nodes";
import type { BackendEdge } from "./edges";

export type HandleKind =
  // --- Entity (schema view) ---
  | "entity-column-source"
  | "entity-column-target"
  | "entity-top-target"
  | "entity-bottom-source"

  // --- Service endpoints ---
  | "endpoint-in"
  | "endpoint-out"

  // --- WebClient events ---
  | "event-source"
  | "pageload-in"
  | "sse-in"
  | "websocket-in"
  | "webrtc-in"

  // --- Service messaging ---
  | "published-event-out"
  | "consumed-event-in"
  | "consumed-event-out"

  // --- Messaging resource definitions ---
  | "resource-def-in"
  | "resource-def-out"

  // --- Database (Table Reference) ---
  | "database-target"
  | "database-source"

  // --- External API actions ---
  | "action-target"

  // --- Worker Tasks ---
  | "task-in"
  | "task-out"

  // --- Search Indexes ---
  | "index-in"
  | "index-out"

  // --- LangGraph / LLM Nodes ---
  | "llm-in"
  | "llm-out"
  | "step-in"
  | "step-out"

  // --- LangGraph Agent (main canvas) ---
  | "langgraph-in"
  | "langgraph-out"

  // --- Auth, Payments, Email & WebApp handles ---
  | "auth-out"
  | "auth-in"
  | "injects-plugin-out"
  | "payments-plugin-in"
  | "payments-out"
  | "payments-webhook-out"
  | "email-plugin-in"
  | "email-in"
  | "email-out"
  | "email-received-out"
  | "page-out"
  | "page-in"
  | "page-section-in"
  | "page-ref-in"
  | "page-ref-out"
  | "rtc-in"
  | "rtc-out"
  | "transformer-out"
  | "transformer-in"
  | "hook-out"
  | "hook-in"
  | "section-hook-in"
  | "component-out"
  | "component-in"
  | "slot-in"
  | "slot-out"
  | "type-out"
  | "type-in"
  | "store-out"
  | "store-in"

  // --- WebSocket Node handles ---
  | "ws-node-in"
  | "ws-emit-in"
  | "ws-emit-out"
  | "ws-listen-in"
  | "ws-listen-out"
  | "ws-client-emit-in"
  | "ws-client-emit-out"
  | "ws-client-listen-in"
  | "ws-client-listen-out"

  // --- WebRTC Node handles ---
  | "webrtc-node-in"
  | "webrtc-emit-in"
  | "webrtc-emit-out"
  | "webrtc-listen-in"
  | "webrtc-listen-out"
  | "webrtc-client-emit-in"
  | "webrtc-client-emit-out"
  | "webrtc-client-listen-in"
  | "webrtc-client-listen-out"

  // --- Fallback ---
  | "unknown";

export type RejectionCode =
  | "UNKNOWN_SOURCE_KIND"
  | "UNKNOWN_TARGET_KIND"
  | "INVALID_KIND_PAIR"
  | "SELF_CONNECTION"
  | "DUPLICATE_EDGE"
  | "SOURCE_NODE_NOT_FOUND"
  | "TARGET_NODE_NOT_FOUND";

export type ValidationResult =
  | {
      valid: true;
      edgeType: string;
      rulesVersion: number;
      resourceKind?: string;
    }
  | {
      valid: false;
      code: RejectionCode;
      message: string;
      suggestion?: string;
      rulesVersion: number;
    };

export type BackendCanvasView = "architecture" | "sequence" | "schema";

export type ArchitectureMetadata = {
  createdAt?: number;
  updatedAt?: number;
  createdByAI?: boolean;
};

export type JSONPrimitive = string | number | boolean | null;
export type JSONValue = JSONPrimitive | JSONObject | JSONArray;
export interface JSONObject {
  [key: string]: JSONValue;
}
export interface JSONArray extends Array<JSONValue> {}

// --- Canvas Configuration & Store State Types ---

export type ConfigItemType =
  | "service"
  | "external"
  | "endpoint"
  | "event"
  | "task"
  | "searchIndex"
  | "authRule"
  | "identityProvider"
  | "auth"
  | "webApp"
  | "webPage"
  | "webPageUnmountCleanup"
  | "pageSection"
  | "pageEvent"
  | "pageState"
  | "sectionComponent"
  | "eventTesting"
  | "langgraphRoute"
  | "payments"
  | "paymentsProduct"
  | "paymentsDiscount"
  | "paymentsWebhook"
  | "email"
  | "emailTemplate"
  | "emailWebhook"
  | "zone"
  | "entityFunctions"
  | "database"
  | "testUsers"
  | "redisSchema"
  | "transformer"
  | "transformer_ref"
  | "hook"
  | "db_ref"
  | "redis_cache"
  | "vector_db_ref"
  | "realtimeConnection"
  | "webPageWebSocketListener"
  | "webPageWebRtcListener"
  | "serviceWebSocket"
  | "serviceWebRtc"
  | "websocket"
  | "webSocketEvent"
  | "webrtc"
  | "webRtcEvent"
  | "state_store"
  | "browser_storage"
  | "storage"
  | "storage_ref"
  | "storage_operation_ref"
  | "bucket_ref"
  | "storage_bucket_ref"
  | "StorageBucketRefNode"
  | "StorageOperationRefNode"
  | "types";

export interface ActiveConfigItem {
  type: ConfigItemType;
  id: string;
  nodeId: string;
  sectionId?: string;
  selectedTypeId?: string;
  edgeId?: string;
  sourceId?: string;
  targetNodeId?: string;
  endpointId?: string;
  initialTab?: "trigger" | "test-cases" | "sse" | "ws" | "webrtc" | "polling" | "state" | (string & {});
  selectedStoreId?: string;
  selectedHookId?: string;
  selectedElementId?: string;
}

export type EndpointWithNode = Endpoint & { nodeId: string };
export type EventWithNode = AnyMessagingResource & {
  nodeId: string;
  variant: "publish" | "consume";
};
export type IdentityProviderWithNode = IdentityProvider & { nodeId: string };

export type PendingEndpointRemoval = { nodeId: string; endpointId: string };
export type PendingEventRemoval = { nodeId: string; eventId: string };
export type PendingIdentityProviderRemoval = { nodeId: string; providerId: string };

export interface CanvasSnapshotState {
  nodes: BackendNode[];
  edges: BackendEdge[];
  endpoints: EndpointWithNode[];
  events: EventWithNode[];
  identityProviders: IdentityProviderWithNode[];
}
