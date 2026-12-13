import { z } from "zod";
import {
  clientDeliveryTargetMappingSchema,
  pipelineStepSchema,
  pipelineStepInputSchema,
  schemaModelSchema,
  schemaModelInputSchema,
  socketIoActionEnum,
  socketIoEventDeliveryOptionsSchema,
  socketIoMiddlewareSchema,
  socketIoServerListenerSchema,
  socketIoClientListenerSchema,
  socketIoStepConfigSchema,
} from "../shared";
import { baseNodeDataSchema } from "./base";

export const webSocketEngineEnum = z.enum(["socket.io", "ws"]);
export type WebSocketEngine = z.infer<typeof webSocketEngineEnum>;

export const webSocketAttachModeEnum = z.enum(["attach", "standalone"]);
export type WebSocketAttachMode = z.infer<typeof webSocketAttachModeEnum>;

export const webSocketServerConfigSchema = z.object({
  enabled: z.boolean().optional(),
  adapter: z.enum(["memory", "redis", "custom"]).optional(),
  adapterConfig: z.string().optional(),
  attachMode: z.enum(["attach", "standalone", "closeOnShutdown"]).optional(),
  corsOrigin: z.string().optional(),
  path: z.string().optional(),
  pingIntervalMs: z.number().optional(),
  pingTimeoutMs: z.number().optional(),
  connectionStateRecovery: z.boolean().optional(),
  middlewares: z.array(socketIoMiddlewareSchema).optional(),
  listeners: z.array(socketIoServerListenerSchema).optional(),
  builtInEvents: z
    .array(z.enum(["connection", "disconnect", "disconnecting", "error"]))
    .optional(),
  exposedProps: z
    .array(z.enum(["id", "rooms", "handshake", "data", "connected", "recovered"]))
    .optional(),
  namespaces: z.array(z.string()).optional(),
});
export type WebSocketNodeServerConfig = z.infer<typeof webSocketServerConfigSchema>;

export const webSocketClientConfigSchema = z.object({
  enabled: z.boolean().optional(),
  urlOverride: z.string().optional(),
  autoConnect: z.boolean().optional(),
  lifecycleAction: z
    .enum(["auto", "connect", "open", "disconnect", "close"])
    .optional(),
  authBindings: z.record(z.string()).optional(),
  queryBindings: z.record(z.string()).optional(),
  listeners: z.array(socketIoClientListenerSchema).optional(),
  events: z.array(z.enum(["connect", "disconnect", "connect_error"])).optional(),
  managerEvents: z
    .array(
      z.enum([
        "reconnect",
        "reconnect_attempt",
        "reconnect_error",
        "reconnect_failed",
        "ping",
        "error",
      ]),
    )
    .optional(),
  exposedProps: z.array(z.enum(["id", "connected", "active", "io"])).optional(),
  flags: z
    .object({
      volatile: z.boolean().optional(),
      compress: z.boolean().optional(),
      timeoutMs: z.union([z.number(), z.string()]).optional(),
    })
    .optional(),
});
export type WebSocketNodeClientConfig = z.infer<typeof webSocketClientConfigSchema>;

export const webSocketEmitterItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  eventNames: z.array(z.string()).optional(),
  description: z.string().optional(),
  namespace: z.string().optional(),
  rooms: z.array(z.string()).optional(),
  exceptRooms: z.array(z.string()).optional(),
  action: socketIoActionEnum.optional(),
  deliveryOptions: socketIoEventDeliveryOptionsSchema.optional(),
  socketIo: socketIoStepConfigSchema.optional(),
  targetMappings: z.array(clientDeliveryTargetMappingSchema).optional(),
  payloadSchema: schemaModelSchema.optional(),
  ackSchema: schemaModelSchema.optional(),
});
export type WebSocketEmitterItem = z.infer<typeof webSocketEmitterItemSchema>;

export const webSocketEmitterItemInputSchema = webSocketEmitterItemSchema
  .omit({ payloadSchema: true, ackSchema: true })
  .extend({
    id: z.string().optional(),
    payloadSchema: schemaModelInputSchema.optional(),
    ackSchema: schemaModelInputSchema.optional(),
  })
  .passthrough();

export const webSocketListenerModeEnum = z.enum([
  // Socket listener methods
  "on",
  "once",
  "off",
  "removeAllListeners",
  "onAny",
  "prependAny",
  "offAny",
  // Socket built-in lifecycle events
  "connect",
  "disconnect",
  "connect_error",
  // Socket.IO Manager (socket.io) listener methods
  "ioOn",
  "ioOnce",
  "ioOff",
  "ioRemoveAllListeners",
  // Socket.IO Manager (socket.io) built-in events
  "open",
  "error",
  "close",
  "ping",
  "packet",
  "reconnect",
  "reconnect_attempt",
  "reconnect_error",
  "reconnect_failed",
]);

export const webSocketListenerItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  eventName: z.string().optional(),
  description: z.string().optional(),
  sourceEmitterId: z.string().optional(),
  listenerMode: webSocketListenerModeEnum.optional(),
  namespace: z.string().optional(),
  rooms: z.array(z.string()).optional(),
  defaultRoomsEnabled: z.boolean().optional(),
  ackEnabled: z.boolean().optional(),
  payloadSchema: schemaModelSchema.optional(),
  ackSchema: schemaModelSchema.optional(),
  pipelineSteps: z.array(pipelineStepSchema).optional(),
});
export type WebSocketListenerItem = z.infer<typeof webSocketListenerItemSchema>;

export const webSocketListenerItemInputSchema = webSocketListenerItemSchema
  .omit({ pipelineSteps: true, payloadSchema: true, ackSchema: true })
  .extend({
    id: z.string().optional(),
    payloadSchema: schemaModelInputSchema.optional(),
    ackSchema: schemaModelInputSchema.optional(),
    pipelineSteps: z.array(pipelineStepInputSchema).optional(),
  })
  .passthrough();

export const webSocketNodeDataSchema = baseNodeDataSchema
  .extend({
    description: z.string().optional(),
    engine: webSocketEngineEnum.optional(),
    attachMode: webSocketAttachModeEnum.optional(),
    hostServiceNodeId: z.string().optional(),
    port: z.union([z.string(), z.number()]).optional(),
    serverConfig: webSocketServerConfigSchema.optional(),
    clientConfig: webSocketClientConfigSchema.optional(),
    emitters: z.array(webSocketEmitterItemSchema).optional(),
    listeners: z.array(webSocketListenerItemSchema).optional(),
    clientEmitters: z.array(webSocketEmitterItemSchema).optional(),
    clientListeners: z.array(webSocketListenerItemSchema).optional(),
  })
  .strict();
export type WebSocketNodeData = z.infer<typeof webSocketNodeDataSchema>;

export const webSocketNodeDataInputSchema = baseNodeDataSchema
  .extend({
    description: z.string().optional(),
    engine: webSocketEngineEnum.optional(),
    attachMode: webSocketAttachModeEnum.optional(),
    hostServiceNodeId: z.string().optional(),
    port: z.union([z.string(), z.number()]).optional(),
    serverConfig: webSocketServerConfigSchema.optional(),
    clientConfig: webSocketClientConfigSchema.optional(),
    emitters: z.array(webSocketEmitterItemInputSchema).optional(),
    listeners: z.array(webSocketListenerItemInputSchema).optional(),
    clientEmitters: z.array(webSocketEmitterItemInputSchema).optional(),
    clientListeners: z.array(webSocketListenerItemInputSchema).optional(),
  })
  .passthrough();
