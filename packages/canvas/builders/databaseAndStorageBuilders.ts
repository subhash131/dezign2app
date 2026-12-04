import { getDefaultNodeEnvVars } from "../constants/envVars";
import { generateCanvasId, toTableName } from "../naming";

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
  systemBadge?: string;
  readOnly?: boolean;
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
    ...(input.systemBadge ? { systemBadge: input.systemBadge } : {}),
    ...(input.readOnly !== undefined ? { readOnly: input.readOnly } : {}),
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
