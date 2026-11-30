import { getDefaultNodeEnvVars } from "../constants/envVars";
import { generateCanvasId, toFolderName, toTableName, toVarName } from "../naming";
import type { CustomTypeField, CustomTypeItem } from "../types/custom-types";
import type { NodeLike } from "./types";
import { allocateNextPort } from "./ports";

// ─── Cluster 2: Service, Transformer & Types ──────────────────────────────────

export function buildServiceData(input: {
  label: string;
  description?: string;
  techStack?: "express" | "fastapi" | "nextjs" | "go";
  techVersion?: "4.x" | "0.110.x" | "16.x" | "1.23";
  port?: string | number;
  grpcPort?: string;
  interServiceProtocol?: "http" | "grpc";
  cors?: boolean;
  corsOrigins?: string;
  enableWebSocket?: boolean;
  enableSse?: boolean;
  existingNodes?: readonly NodeLike[];
}) {
  const techStack = input.techStack || "express";
  const defaultVersionMap = {
    express: "4.x",
    fastapi: "0.110.x",
    nextjs: "16.x",
    go: "1.23",
  } as const;
  const port = allocateNextPort(input.existingNodes ?? [], "service", input.port);

  return {
    label: input.label || "Service",
    serviceFolder: toFolderName(input.label || "service"),
    ...(input.description ? { description: input.description } : {}),
    techStack,
    techVersion: input.techVersion || defaultVersionMap[techStack],
    port,
    ...(input.grpcPort ? { grpcPort: input.grpcPort } : {}),
    interServiceProtocol: input.interServiceProtocol || ("http" as const),
    cors: input.cors ?? true,
    ...(input.corsOrigins ? { corsOrigins: input.corsOrigins } : {}),
    ...(input.enableWebSocket !== undefined ? { enableWebSocket: input.enableWebSocket } : {}),
    ...(input.enableSse !== undefined ? { enableSse: input.enableSse } : {}),
    envVars: getDefaultNodeEnvVars("service", {
      port,
      grpcPort: input.grpcPort,
      interServiceProtocol: input.interServiceProtocol,
    }),
  };
}

export function buildDefaultHealthEndpoint(nodeId: string, existingEndpointId?: string) {
  const endpointId = existingEndpointId || generateCanvasId("ep");
  const data = {
    id: endpointId,
    name: "/health",
    type: "GET",
    summary: "Health check endpoint",
    headers: [],
    pathParams: [],
    queryParams: [],
    requestBody: { id: generateCanvasId("req"), fields: [] },
    responseBody: {
      id: generateCanvasId("res"),
      fields: [
        { id: generateCanvasId("f"), name: "status", type: "string", required: true },
        { id: generateCanvasId("f"), name: "uptime", type: "number", required: true },
      ],
    },
    pipelineSteps: [
      {
        id: generateCanvasId("step"),
        name: "Health OK",
        type: "return_response" as const,
        enabled: true,
        statusCode: 200,
      },
    ],
  };
  return {
    ...data,
    nodeId,
    data,
  };
}

export function buildTransformerData(input: {
  label?: string;
  functionName: string;
  description?: string;
  scope?: "global" | "local";
  targetServiceId?: string;
  targetWebPageId?: string;
  targetActionIds?: string[];
  targetEndpointIds?: string[];
  inputSchema?: Array<{ id?: string; name: string; type: string; required?: boolean; isArray?: boolean; description?: string }>;
  returnSchema?: Array<{ id?: string; name: string; type: string; required?: boolean; isArray?: boolean; description?: string }>;
  logicMode?: "natural_language" | "code";
  prompt?: string;
  code?: string;
  isAsync?: boolean;
}) {
  return {
    label: input.label || input.functionName,
    functionName: input.functionName,
    ...(input.description ? { description: input.description } : {}),
    scope: input.scope || ("global" as const),
    ...(input.targetServiceId ? { targetServiceId: input.targetServiceId } : {}),
    ...(input.targetWebPageId ? { targetWebPageId: input.targetWebPageId } : {}),
    ...(input.targetActionIds ? { targetActionIds: input.targetActionIds } : {}),
    ...(input.targetEndpointIds ? { targetEndpointIds: input.targetEndpointIds } : {}),
    inputSchema: (input.inputSchema || []).map((f) => ({
      id: f.id || generateCanvasId("tparam"),
      name: f.name,
      type: f.type,
      required: f.required ?? true,
      ...(f.isArray !== undefined ? { isArray: f.isArray } : {}),
      ...(f.description ? { description: f.description } : {}),
    })),
    returnSchema: (input.returnSchema || []).map((f) => ({
      id: f.id || generateCanvasId("tret"),
      name: f.name,
      type: f.type,
      required: f.required ?? true,
      ...(f.isArray !== undefined ? { isArray: f.isArray } : {}),
      ...(f.description ? { description: f.description } : {}),
    })),
    logicMode: input.logicMode || (input.code ? "code" : "natural_language"),
    ...(input.prompt ? { prompt: input.prompt } : {}),
    ...(input.code ? { code: input.code } : {}),
    isAsync: input.isAsync ?? false,
  };
}

export function buildTransformerRefData(input: {
  label?: string;
  transformerRef: string;
  targetServiceId?: string;
  targetWebPageId?: string;
  targetEndpointIds?: string[];
  targetActionIds?: string[];
  targetEventIds?: string[];
}) {
  return {
    label: input.label || "Transformer (Ref)",
    transformerRef: input.transformerRef,
    ...(input.targetServiceId ? { targetServiceId: input.targetServiceId } : {}),
    ...(input.targetWebPageId ? { targetWebPageId: input.targetWebPageId } : {}),
    ...(input.targetEndpointIds ? { targetEndpointIds: input.targetEndpointIds } : {}),
    ...(input.targetEndpointIds?.[0] ? { targetEndpointId: input.targetEndpointIds[0] } : {}),
    ...(input.targetActionIds ? { targetActionIds: input.targetActionIds } : {}),
    ...(input.targetActionIds?.[0] ? { targetActionId: input.targetActionIds[0] } : {}),
    ...(input.targetEventIds ? { targetEventIds: input.targetEventIds } : {}),
    ...(input.targetEventIds?.[0] ? { targetEventId: input.targetEventIds[0] } : {}),
  };
}

export function buildTypesNodeData(input: {
  label: string;
  description?: string;
  scope?: "global" | "local";
  targetServiceId?: string;
  targetWebAppId?: string;
  definitionMode?: "visual" | "raw";
  rawTypeScript?: string;
  types?: Array<{
    id?: string;
    name: string;
    kind?: CustomTypeItem["kind"];
    fields?: Array<{
      id?: string;
      name: string;
      type: string;
      required?: boolean;
      isArray?: boolean;
      description?: string;
    }>;
    rawDefinition?: string;
    enumValues?: string[];
    description?: string;
  }>;
}) {
  const types: CustomTypeItem[] = (input.types || []).map((t) => ({
    id: t.id || generateCanvasId("type"),
    name: t.name,
    kind: t.kind || "interface",
    fields: (t.fields || []).map(
      (f): CustomTypeField => ({
        id: f.id || generateCanvasId("tf"),
        name: f.name,
        type: f.type,
        required: f.required ?? true,
        isArray: f.isArray ?? false,
        description: f.description,
      }),
    ),
    rawDefinition: t.rawDefinition,
    enumValues: t.enumValues,
    description: t.description,
  }));

  return {
    label: input.label || "Types",
    ...(input.description ? { description: input.description } : {}),
    scope: input.scope || ("global" as const),
    ...(input.targetServiceId ? { targetServiceId: input.targetServiceId } : {}),
    ...(input.targetWebAppId ? { targetWebAppId: input.targetWebAppId } : {}),
    definitionMode: input.definitionMode || ("visual" as const),
    ...(input.rawTypeScript ? { rawTypeScript: input.rawTypeScript } : {}),
    types,
  };
}

export function createNavItemCustomType(): CustomTypeItem {
  return {
    id: "type-builtin-nav-item",
    name: "NavItem",
    kind: "interface",
    description: "Sidebar & navigation link descriptor",
    fields: [
      { id: "nav-f-id", name: "id", type: "string", required: true },
      { id: "nav-f-label", name: "label", type: "string", required: true },
      { id: "nav-f-href", name: "href", type: "string", required: true },
      { id: "nav-f-icon", name: "icon", type: "string", required: false },
      { id: "nav-f-badge", name: "badge", type: "string", required: false },
    ],
  };
}

export function createChatMessageCustomType(): CustomTypeItem {
  return {
    id: "type-builtin-chat-message",
    name: "ChatMessage",
    kind: "interface",
    description: "Structured AI chat message payload",
    fields: [
      { id: "chat-f-id", name: "id", type: "string", required: true },
      { id: "chat-f-role", name: "role", type: "'user' | 'assistant' | 'system'", required: true },
      { id: "chat-f-content", name: "content", type: "string", required: true },
      { id: "chat-f-ts", name: "createdAt", type: "string", required: false },
    ],
  };
}

// ─── Cluster 3: SchemaView + GraphView Data/Cache/Storage/Vector Refs ──────────

export function buildDatabaseData(input: {
  label: string;
  description?: string;
  dbEngine?: "sqlite" | "postgres" | "mysql" | "mongodb" | "pinecone" | "qdrant" | "convex" | "redis";
  dbType?: "relational" | "document" | "vector" | "key-value" | "redis" | "nosql";
  provider?: string;
  connectionStringEnv?: string;
}) {
  const dbEngine = input.dbEngine || "postgres";
  const dbType =
    input.dbType ||
    (dbEngine === "redis"
      ? "redis"
      : dbEngine === "pinecone" || dbEngine === "qdrant"
        ? "vector"
        : dbEngine === "mongodb"
          ? "document"
          : "relational");

  const versionMap: Record<string, string> = {
    sqlite: "3.x",
    postgres: "16.x",
    mysql: "8.x",
    mongodb: "7.x",
    pinecone: "v2",
    qdrant: "1.x",
    convex: "1.x",
    redis: "7.x",
  };

  const envName = input.connectionStringEnv || (dbEngine === "redis" ? "REDIS_URL" : dbEngine === "mongodb" ? "MONGODB_URI" : "DATABASE_URL");

  return {
    label: input.label || "Primary Database",
    ...(input.description ? { description: input.description } : {}),
    dbEngine,
    dbEngineVersion: (versionMap[dbEngine] || "16.x") as "16.x",
    dbType,
    ...(input.provider ? { provider: input.provider } : {}),
    dbConnectionType: "env_var" as const,
    connectionStringEnv: envName,
    envVars: getDefaultNodeEnvVars("database", {
      dbEngine,
      provider: input.provider,
      connectionStringEnv: envName,
    }),
  };
}

export function buildEntityData(input: {
  label: string;
  tableName?: string;
  description?: string;
  databaseId?: string;
  dbType?: "relational" | "vector" | "redis" | "key-value" | "document";
  columns?: Array<{
    name: string;
    type: string;
    isPrimaryKey?: boolean;
    isForeignKey?: boolean;
    isNotNull?: boolean;
    isUnique?: boolean;
    defaultValue?: string;
    description?: string;
    references?: { table: string; column: string };
  }>;
  indexes?: Array<{ name: string; columns: string; isUnique?: boolean }>;
  embeddingModel?: string;
  dimensions?: number;
  metric?: "Cosine" | "Dot Product" | "Euclidean";
  redisDataStructure?: "hash" | "string" | "json" | "set" | "list" | "zset" | "geo" | "stream";
  keyTemplate?: string;
}) {
  const columns =
    input.columns && input.columns.length > 0
      ? input.columns.map((c) => ({
          name: c.name,
          type: c.type,
          ...(c.isPrimaryKey !== undefined ? { isPrimaryKey: c.isPrimaryKey } : {}),
          ...(c.isForeignKey !== undefined ? { isForeignKey: c.isForeignKey } : {}),
          ...(c.isNotNull !== undefined ? { isNotNull: c.isNotNull } : {}),
          ...(c.isUnique !== undefined ? { isUnique: c.isUnique } : {}),
          ...(c.defaultValue !== undefined ? { defaultValue: c.defaultValue } : {}),
          ...(c.description ? { description: c.description } : {}),
          ...(c.references ? { references: c.references } : {}),
        }))
      : [
          { name: "id", type: "uuid", isPrimaryKey: true, isNotNull: true },
          { name: "created_at", type: "timestamp", isNotNull: true },
        ];

  return {
    label: input.label,
    tableName: input.tableName || toTableName(input.label),
    ...(input.description ? { description: input.description } : {}),
    ...(input.databaseId ? { databaseId: input.databaseId } : {}),
    dbType: input.dbType || ("relational" as const),
    columns,
    ...(input.indexes ? { indexes: input.indexes } : {}),
    ...(input.embeddingModel ? { embeddingModel: input.embeddingModel } : {}),
    ...(input.dimensions !== undefined ? { dimensions: input.dimensions } : {}),
    ...(input.metric ? { metric: input.metric } : {}),
    ...(input.redisDataStructure ? { redisDataStructure: input.redisDataStructure } : {}),
    ...(input.keyTemplate ? { keyTemplate: input.keyTemplate } : {}),
  };
}

export function buildDbRefData(input: {
  label?: string;
  tableRef: string;
  databaseId?: string;
  targetServiceId?: string;
  endpointId?: string;
  consumedEventId?: string;
  stepId?: string;
  description?: string;
}) {
  return {
    label: input.label || "Table Ref",
    ...(input.description ? { description: input.description } : {}),
    tableRef: input.tableRef,
    ...(input.databaseId ? { databaseId: input.databaseId } : {}),
    ...(input.targetServiceId ? { targetServiceId: input.targetServiceId } : {}),
    ...(input.endpointId ? { endpointId: input.endpointId } : {}),
    ...(input.consumedEventId ? { consumedEventId: input.consumedEventId } : {}),
    ...(input.stepId ? { stepId: input.stepId } : {}),
  };
}

export function buildRedisCacheData(input: {
  label?: string;
  schemaRef: string;
  databaseId?: string;
  description?: string;
  stepId?: string;
  endpointId?: string;
  consumedEventId?: string;
}) {
  return {
    label: input.label || "Redis Cache",
    ...(input.description ? { description: input.description } : {}),
    schemaRef: input.schemaRef,
    ...(input.databaseId ? { databaseId: input.databaseId } : {}),
    ...(input.stepId ? { stepId: input.stepId } : {}),
    ...(input.endpointId ? { endpointId: input.endpointId } : {}),
    ...(input.consumedEventId ? { consumedEventId: input.consumedEventId } : {}),
    envVars: getDefaultNodeEnvVars("redis-cache"),
  };
}

export function buildVectorDbRefData(input: {
  label?: string;
  collectionRef: string;
  dbRef?: string;
  description?: string;
}) {
  return {
    label: input.label || "Vector DB Ref",
    ...(input.description ? { description: input.description } : {}),
    collectionRef: input.collectionRef,
    ...(input.dbRef ? { dbRef: input.dbRef } : {}),
  };
}

export function buildStorageData(input: {
  label: string;
  description?: string;
  storageProvider?: string;
  defaultRegion?: string;
  endpointUrl?: string;
  cdnUrl?: string;
  publicAccess?: boolean;
  buckets?: Array<{ id?: string; name: string; public?: boolean; description?: string }>;
}) {
  const storageProvider = input.storageProvider || "s3";
  return {
    label: input.label || "Object Storage",
    ...(input.description ? { description: input.description } : {}),
    storageProvider,
    defaultRegion: input.defaultRegion || "us-east-1",
    ...(input.endpointUrl ? { endpointUrl: input.endpointUrl } : {}),
    ...(input.cdnUrl ? { cdnUrl: input.cdnUrl } : {}),
    ...(input.publicAccess !== undefined ? { publicAccess: input.publicAccess } : {}),
    buckets: (input.buckets && input.buckets.length > 0
      ? input.buckets
      : [{ id: generateCanvasId("bucket"), name: "uploads" }]
    ).map((b) => ({
      id: b.id || generateCanvasId("bucket"),
      name: b.name,
      ...(b.description ? { description: b.description } : {}),
      accessPolicy: b.public ? "public-read" : "private",
      enablePresignedUrls: true,
    })),
    envVars: getDefaultNodeEnvVars("storage", {
      defaultRegion: input.defaultRegion || "us-east-1",
    }),
  };
}

export function buildStorageOperationRefData(input: {
  label?: string;
  storageNodeId: string;
  storageProvider?: string;
  bucketId: string;
  bucketName: string;
  operationId?: string;
  targetServiceId?: string;
  targetWebPageId?: string;
  description?: string;
}) {
  return {
    label: input.label || input.bucketName || "Bucket Ref",
    ...(input.description ? { description: input.description } : {}),
    storageNodeId: input.storageNodeId,
    storageProvider: input.storageProvider || "s3",
    bucketId: input.bucketId,
    bucketName: input.bucketName,
    ...(input.operationId ? { operationId: input.operationId } : {}),
    ...(input.targetServiceId ? { targetServiceId: input.targetServiceId } : {}),
    ...(input.targetWebPageId ? { targetWebPageId: input.targetWebPageId } : {}),
  };
}

// ─── Cluster 4: Kafka & Modern External API ───────────────────────────────────

export function buildKafkaData(input: {
  label?: string;
  description?: string;
  topics: Array<{ id?: string; name: string; description?: string; fields?: Array<{ name: string; type: string; required?: boolean }> }>;
  partitions?: number;
  replication?: number;
  delivery?: "At Most Once" | "At Least Once" | "Exactly Once";
  ordering?: string;
  retention?: string;
}) {
  return {
    label: input.label || "Kafka Broker",
    ...(input.description ? { description: input.description } : {}),
    topics: input.topics.map((t) => ({
      id: t.id || generateCanvasId("topic"),
      name: t.name,
      ...(t.description ? { description: t.description } : {}),
      ...(t.fields
        ? {
            payloadSchema: {
              id: generateCanvasId("ps"),
              fields: t.fields.map((f) => ({
                id: generateCanvasId("pf"),
                name: f.name,
                type: f.type,
                required: f.required ?? true,
              })),
            },
          }
        : {}),
    })),
    kafkaBroker: {
      partitions: input.partitions ?? 3,
      replication: input.replication ?? 1,
    },
    delivery: input.delivery || "At Least Once",
    ordering: input.ordering || "Per Partition Key",
    retention: input.retention || "7 days",
    envVars: getDefaultNodeEnvVars("kafka"),
  };
}

export function buildExternalApiData(input: {
  label: string;
  functionName?: string;
  description?: string;
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  url: string;
  authType?: "none" | "bearer" | "apiKey" | "basic" | "custom";
  apiKeyEnv?: string;
  inputVariables?: Array<{ id?: string; name: string; type?: "string" | "number" | "boolean" | "object" | "array"; required?: boolean; description?: string }>;
  headers?: Array<{ key: string; value: string }>;
  queryParams?: Array<{ key: string; value: string }>;
  bodyType?: "json" | "text" | "raw" | "none";
  bodyContent?: string;
}) {
  const fnName = input.functionName || toVarName(input.label || "callExternalApi");
  const apiEnv =
    input.apiKeyEnv ||
    (input.authType && input.authType !== "none"
      ? `${toVarName(input.label).toUpperCase()}_API_KEY`
      : undefined);

  return {
    label: input.label,
    functionName: fnName,
    ...(input.description ? { description: input.description } : {}),
    method: input.method || ("POST" as const),
    url: input.url,
    authType: input.authType || ("none" as const),
    ...(input.inputVariables
      ? {
          inputVariables: input.inputVariables.map((v) => ({
            id: v.id || generateCanvasId("ivar"),
            name: v.name,
            type: v.type || ("string" as const),
            required: v.required ?? true,
            ...(v.description ? { description: v.description } : {}),
          })),
        }
      : { inputVariables: [] }),
    ...(input.headers
      ? {
          headers: input.headers.map((h) => ({
            id: generateCanvasId("ehdr"),
            key: h.key,
            value: h.value,
            enabled: true,
          })),
        }
      : {}),
    ...(input.queryParams
      ? {
          queryParams: input.queryParams.map((q) => ({
            id: generateCanvasId("eqry"),
            key: q.key,
            value: q.value,
            enabled: true,
          })),
        }
      : {}),
    ...(input.bodyType ? { bodyType: input.bodyType } : {}),
    ...(input.bodyContent ? { bodyContent: input.bodyContent } : {}),
    ...(apiEnv
      ? {
          envVars: [
            {
              id: generateCanvasId("env"),
              name: apiEnv,
              description: `API credential for ${input.label}`,
            },
          ],
        }
      : {}),
  };
}

// ─── Cluster 5: LangGraph AI Agent ────────────────────────────────────────────

export function buildLangGraphData(input: {
  label: string;
  description?: string;
  recursionLimit?: number;
  stepTimeoutMs?: number;
  provider?: string;
  model?: string;
  systemPrompt?: string;
  checkpointer?: string;
  checkpointerNodeId?: string;
  stateChannels?: Array<{
    key: string;
    type: "messages" | "string" | "number" | "boolean" | "array" | "object";
    reducer: string;
    defaultValue?: unknown;
  }>;
  inputChannels?: Array<{
    key: string;
    type?: "string" | "messages" | "json" | "number" | "boolean" | "object" | "array";
    required?: boolean;
    stateChannelKey?: string;
  }>;
  outputChannels?: Array<{
    id?: string;
    name: string;
    type?: "sse" | "websocket" | "event" | "webhook" | "rest";
    targetStateChannel?: string;
  }>;
}) {
  const stepId = generateCanvasId("lgstep");
  const customLlmId = generateCanvasId("lgllm");
  const provider = input.provider || "groq";
  const model = input.model || (provider === "openai" ? "gpt-4o-mini" : "llama-3.3-70b-versatile");

  const stateChannels =
    input.stateChannels && input.stateChannels.length > 0
      ? input.stateChannels
      : [
          { key: "messages", type: "messages" as const, reducer: "add_messages", defaultValue: [] },
          { key: "summary", type: "string" as const, reducer: "replace", defaultValue: "" },
          { key: "intent", type: "string" as const, reducer: "replace", defaultValue: "" },
        ];

  const dataForEnv = {
    customLlmNodes: [
      {
        id: customLlmId,
        label: `${provider.toUpperCase()} Model`,
        provider,
        model,
      },
    ],
    memoryConfig: {
      enabled: true,
      checkpointer: input.checkpointer || "memory",
      checkpointerNodeId: input.checkpointerNodeId,
    },
  };

  return {
    label: input.label || "AI Agent Graph",
    ...(input.description ? { description: input.description } : {}),
    version: 2,
    recursionLimit: input.recursionLimit ?? 25,
    stepTimeoutMs: input.stepTimeoutMs ?? 30000,
    stateChannels,
    inputChannels: (input.inputChannels || [
      { key: "message", type: "string" as const, required: true, stateChannelKey: "messages" },
    ]).map((ch) => ({
      key: ch.key,
      type: ch.type || ("string" as const),
      required: ch.required ?? true,
      stateChannelKey: ch.stateChannelKey,
    })),
    outputChannels: (input.outputChannels || []).map((ch) => ({
      id: ch.id || generateCanvasId("lgout"),
      name: ch.name,
      type: ch.type || ("sse" as const),
      ...(ch.targetStateChannel ? { targetStateChannel: ch.targetStateChannel } : {}),
    })),
    outputPorts: [
      { id: "tool_call", label: "Tool Output Port" },
      { id: "human_gate", label: "Human Approval Port" },
      { id: "completed", label: "Completed Output Port" },
      { id: "error", label: "Error Output Port" },
    ],
    customLlmNodes: dataForEnv.customLlmNodes,
    graphSteps: [
      {
        id: stepId,
        name: "Agent Reasoning",
        type: "llm_call" as const,
        modelConfig: {
          provider,
          model,
          temperature: 0.2,
          maxTokens: 4000,
          systemPrompt:
            input.systemPrompt ||
            `You are ${input.label || "a helpful AI assistant"}. Respond clearly and concisely.`,
          customLlmNodeId: customLlmId,
        },
        tools: [],
      },
    ],
    graphEdges: [
      {
        id: generateCanvasId("lgedge"),
        source: "START",
        targets: [{ id: stepId, kind: "step" as const }],
        isDefault: true,
      },
      {
        id: generateCanvasId("lgedge"),
        source: stepId,
        targets: [{ id: "END", kind: "end" as const }],
        isDefault: true,
      },
    ],
    memoryConfig: {
      checkpointer: input.checkpointer || "memory",
      ...(input.checkpointerNodeId ? { checkpointerNodeId: input.checkpointerNodeId } : {}),
      threadScope: "session" as const,
      autoSummarize: true,
      maxWindowMessages: 12,
    },
    envVars: getDefaultNodeEnvVars("langgraph", dataForEnv),
  };
}
