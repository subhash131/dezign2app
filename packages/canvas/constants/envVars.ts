export interface EnvVarTemplate {
  id: string;
  name: string;
  description?: string;
}

export const DEFAULT_STORAGE_ENV_VARS: EnvVarTemplate[] = [
  { id: "aws-access-key-id", name: "AWS_ACCESS_KEY_ID", description: "S3 Access Key ID" },
  { id: "aws-secret-access-key", name: "AWS_SECRET_ACCESS_KEY", description: "S3 Secret Access Key" },
  { id: "aws-region", name: "AWS_REGION", description: "S3 Region (e.g. us-east-1)" },
  { id: "s3-endpoint-url", name: "S3_ENDPOINT_URL", description: "Custom S3 endpoint URL (MinIO, R2, SeaweedFS)" },
];

export const DEFAULT_DATABASE_ENGINE_ENV_VARS: Record<string, EnvVarTemplate[]> = {
  sqlite: [
    { id: "db-url", name: "DATABASE_URL", description: "SQLite connection string (file:./local.db)" },
    { id: "db-file-path", name: "DB_FILE_PATH", description: "SQLite local file storage path" },
  ],
  postgres: [
    { id: "db-url", name: "DATABASE_URL", description: "PostgreSQL connection string (e.g. postgresql://user:pass@localhost:5432/mydb)" },
  ],
  mysql: [
    { id: "db-url", name: "DATABASE_URL", description: "MySQL connection string (e.g. mysql://user:pass@localhost:3306/mydb)" },
  ],
  mariadb: [
    { id: "db-url", name: "DATABASE_URL", description: "MariaDB connection string" },
  ],
  redis: [
    { id: "redis-url", name: "REDIS_URL", description: "Redis connection URI (e.g. redis://localhost:6379)" },
  ],
  mongodb: [
    { id: "mongodb-uri", name: "MONGODB_URI", description: "MongoDB connection string" },
  ],
};

export const DEFAULT_SERVICE_ENV_VARS: EnvVarTemplate[] = [
  { id: "srv-port", name: "PORT", description: "HTTP server listen port" },
  { id: "srv-node-env", name: "NODE_ENV", description: "Environment mode (development, production)" },
];

export const DEFAULT_WEB_APP_ENV_VARS: EnvVarTemplate[] = [
  { id: "app-port", name: "PORT", description: "Web application server port" },
  { id: "app-url", name: "NEXT_PUBLIC_APP_URL", description: "Public canonical app URL" },
];

export const DEFAULT_AUTH_ENV_VARS: EnvVarTemplate[] = [
  { id: "auth-secret", name: "BETTER_AUTH_SECRET", description: "Better Auth secret key for session signing" },
  { id: "auth-url", name: "BETTER_AUTH_URL", description: "Base URL of the authentication server" },
];

export const DEFAULT_PAYMENTS_ENV_VARS: EnvVarTemplate[] = [
  { id: "pay-api-key", name: "CREEM_API_KEY", description: "Creem Payments API key" },
  { id: "pay-webhook-secret", name: "CREEM_WEBHOOK_SECRET", description: "Creem webhook secret" },
  { id: "pay-test-mode", name: "CREEM_TEST_MODE", description: "Use Creem test sandbox API (true/false)" },
];

export const DEFAULT_EMAIL_ENV_VARS: EnvVarTemplate[] = [
  { id: "email-api-key", name: "RESEND_API_KEY", description: "Resend API key for outbound & inbound emails" },
  { id: "email-from", name: "EMAIL_FROM", description: "Default verified sender email address (e.g. Acme <onboarding@resend.dev>)" },
  { id: "email-webhook-secret", name: "RESEND_WEBHOOK_SECRET", description: "Resend Svix webhook signing secret (whsec_...)" },
  { id: "email-receiving-domain", name: "RESEND_RECEIVING_DOMAIN", description: "Resend inbound receiving domain (e.g. inbox.resend.app or custom MX domain)" },
];

export interface CustomLlmNodeConfig {
  id?: string;
  label?: string;
  provider?: string;
  model?: string;
  apiKey?: string;
  apiKeyHeader?: string;
  baseUrl?: string;
  url?: string;
}

export interface NodeServerConfig {
  port?: string | number;
  grpcPort?: string | number;
  cors?: boolean;
  corsOrigins?: string;
  rateLimit?: string;
  interServiceProtocol?: "http" | "grpc" | string;
}

export interface NodeEnvDataConfig {
  accessKeyIdEnv?: string;
  secretAccessKeyEnv?: string;
  defaultRegion?: string;
  dbEngine?: string;
  provider?: string;
  connectionString?: string;
  connectionStringEnv?: string;
  connectionStringPooled?: string;
  connectionStringPooledEnv?: string;
  dbFilePathEnv?: string;
  port?: string | number;
  grpcPort?: string | number;
  interServiceProtocol?: "http" | "grpc" | string;
  server?: NodeServerConfig;
  serverConfig?: NodeServerConfig;
  apiKeyEnv?: string;
  webhookSecretEnv?: string;
  fromEmailEnv?: string;
  receivingDomainEnv?: string;
  requiresBetterAuthSecret?: boolean;
  customLlmNodes?: CustomLlmNodeConfig[];
  memoryConfig?: {
    enabled?: boolean;
    checkpointer?: string;
    checkpointerEnvVar?: string;
    connectionString?: string;
  };
}

/**
 * Returns sensible default environment variables for a given node type and its data.
 */
export function getDefaultNodeEnvVars(
  nodeType?: string,
  nodeData?: NodeEnvDataConfig,
): EnvVarTemplate[] {
  if (!nodeType) return [];

  if (nodeType === "storage") {
    const accessKey = nodeData?.accessKeyIdEnv || "AWS_ACCESS_KEY_ID";
    const secretKey = nodeData?.secretAccessKeyEnv || "AWS_SECRET_ACCESS_KEY";
    const region = nodeData?.defaultRegion || "us-east-1";
    return [
      { id: "storage-access-key", name: accessKey, description: "S3 Access Key ID" },
      { id: "storage-secret-key", name: secretKey, description: "S3 Secret Access Key" },
      { id: "storage-region", name: "AWS_REGION", description: `S3 Region (e.g. ${region})` },
      { id: "storage-endpoint", name: "S3_ENDPOINT_URL", description: "Custom S3 endpoint URL (MinIO, R2, SeaweedFS)" },
    ];
  }

  if (nodeType === "database") {
    const engine = (nodeData?.dbEngine || "postgres").toLowerCase();
    const connEnv = nodeData?.connectionStringEnv;
    const fileEnv = nodeData?.dbFilePathEnv;

    if (engine === "sqlite") {
      return [
        { id: "db-url", name: connEnv || "DATABASE_URL", description: "SQLite connection string (file:./local.db)" },
        { id: "db-file-path", name: fileEnv || "DB_FILE_PATH", description: "SQLite local file storage path" },
      ];
    }
    if (engine === "redis") {
      return [
        { id: "redis-url", name: connEnv || "REDIS_URL", description: "Redis connection URI (e.g. redis://localhost:6379)" },
      ];
    }
    if (engine === "mongodb") {
      return [
        { id: "mongodb-uri", name: connEnv || "MONGODB_URI", description: "MongoDB connection URI" },
      ];
    }
    if (engine === "postgres" || engine === "postgresql") {
      const vars: EnvVarTemplate[] = [
        { id: "db-url", name: connEnv || "DATABASE_URL", description: "PostgreSQL connection string (direct)" },
      ];
      const isCloudProvider =
        nodeData?.provider === "neon" ||
        nodeData?.provider === "supabase" ||
        Boolean(nodeData?.connectionStringPooled) ||
        Boolean(nodeData?.connectionStringPooledEnv);

      if (isCloudProvider) {
        vars.push({
          id: "db-url-pooled",
          name: nodeData?.connectionStringPooledEnv || "DATABASE_URL_POOLED",
          description: "PostgreSQL pooled connection string (Neon / Supabase Pooler)",
        });
      }
      return vars;
    }
    return [
      { id: "db-url", name: connEnv || "DATABASE_URL", description: `${engine.toUpperCase()} database connection URL` },
    ];
  }

  if (nodeType === "service") {
    const rawPort = nodeData?.port || nodeData?.server?.port || nodeData?.serverConfig?.port || 8080;
    const rawGrpcPort = nodeData?.grpcPort || nodeData?.server?.grpcPort || nodeData?.serverConfig?.grpcPort || 50051;
    const isGrpc =
      nodeData?.interServiceProtocol === "grpc" ||
      nodeData?.server?.interServiceProtocol === "grpc" ||
      nodeData?.serverConfig?.interServiceProtocol === "grpc" ||
      Boolean(nodeData?.grpcPort || nodeData?.server?.grpcPort || nodeData?.serverConfig?.grpcPort);

    const vars: EnvVarTemplate[] = [
      { id: "srv-port", name: "PORT", description: `HTTP server port (default: ${rawPort})` },
      { id: "srv-node-env", name: "NODE_ENV", description: "Environment mode (development, production)" },
    ];
    if (isGrpc) {
      vars.push({
        id: "srv-grpc-port",
        name: "GRPC_PORT",
        description: `gRPC server port (default: ${rawGrpcPort})`,
      });
    }
    if (nodeData?.requiresBetterAuthSecret) {
      vars.push({
        id: "srv-better-auth-secret",
        name: "BETTER_AUTH_SECRET",
        description: "Better Auth secret key for HS256 JWT verification",
      });
    }
    return vars;
  }

  if (nodeType === "webApp") {
    return [
      { id: "app-port", name: "PORT", description: `Web app port (default: ${nodeData?.port || 3000})` },
      { id: "app-url", name: "NEXT_PUBLIC_APP_URL", description: "Canonical public app URL" },
      { id: "app-debug-logs", name: "NEXT_PUBLIC_ENABLE_DEBUG_LOGS", description: "Enable/disable output logs on web pages (default: false)" },
      { id: "app-debug-state", name: "NEXT_PUBLIC_ENABLE_DEBUG_STATE", description: "Enable/disable state variables preview on web pages (default: false)" },
    ];
  }

  if (nodeType === "auth") {
    return [
      { id: "auth-secret", name: "BETTER_AUTH_SECRET", description: "Better Auth secret key for session signing" },
      { id: "auth-url", name: "BETTER_AUTH_URL", description: "Base URL of the authentication server" },
    ];
  }

  if (nodeType === "payments") {
    return [
      { id: "pay-api-key", name: nodeData?.apiKeyEnv || "CREEM_API_KEY", description: "Creem Payments API key" },
      { id: "pay-webhook-secret", name: nodeData?.webhookSecretEnv || "CREEM_WEBHOOK_SECRET", description: "Creem webhook secret" },
      { id: "pay-test-mode", name: "CREEM_TEST_MODE", description: "Use Creem test sandbox API (true/false)" },
    ];
  }

  if (nodeType === "email") {
    return [
      { id: "email-api-key", name: nodeData?.apiKeyEnv || "RESEND_API_KEY", description: "Resend API key for outbound & inbound emails" },
      { id: "email-from", name: nodeData?.fromEmailEnv || "EMAIL_FROM", description: "Default verified sender email address" },
      { id: "email-webhook-secret", name: nodeData?.webhookSecretEnv || "RESEND_WEBHOOK_SECRET", description: "Resend Svix webhook signing secret (whsec_...)" },
      { id: "email-receiving-domain", name: nodeData?.receivingDomainEnv || "RESEND_RECEIVING_DOMAIN", description: "Resend inbound receiving domain" },
    ];
  }

  if (nodeType === "kafka") {
    return [
      { id: "kafka-brokers", name: "KAFKA_BROKERS", description: "Comma-separated Kafka broker addresses" },
    ];
  }

  if (nodeType === "sqs") {
    return [
      { id: "sqs-region", name: "AWS_REGION", description: "AWS Region for SQS" },
      { id: "sqs-queue-url", name: "SQS_QUEUE_URL", description: "Amazon SQS Queue URL" },
    ];
  }

  if (
    nodeType === "redis-streams" ||
    nodeType === "redis-pubsub" ||
    nodeType === "redis_instance" ||
    nodeType === "redis-cache"
  ) {
    return [
      { id: "redis-url", name: "REDIS_URL", description: "Redis connection URI (redis://localhost:6379)" },
    ];
  }

  if (nodeType === "langgraph") {
    const customLLMs = nodeData?.customLlmNodes || [];
    const vars: EnvVarTemplate[] = [];
    const seen = new Set<string>();

    const getProviderKey = (p?: string) => {
      switch (p?.toLowerCase()) {
        case "groq":
          return "GROQ_API_KEY";
        case "openai":
          return "OPENAI_API_KEY";
        case "anthropic":
          return "ANTHROPIC_API_KEY";
        case "google":
          return "GEMINI_API_KEY";
        case "ollama":
          return "OLLAMA_BASE_URL";
        case "custom":
          return "CUSTOM_LLM_API_KEY";
        default:
          return "LLM_API_KEY";
      }
    };

    customLLMs.forEach((llm: CustomLlmNodeConfig, idx: number) => {
      const p = (llm.provider || "openai").toLowerCase();
      let key = getProviderKey(p);
      if (llm.apiKeyHeader) {
        const raw = String(llm.apiKeyHeader).replace(/^Bearer\s+/i, "").trim();
        if (/^[A-Z][A-Z0-9_]*$/.test(raw) && !raw.startsWith("GSK_") && !raw.startsWith("SK_")) {
          key = raw;
        }
      }

      if (!seen.has(key)) {
        seen.add(key);
        vars.push({
          id: `lg-llm-key-${idx}`,
          name: key,
          description: `API key for ${llm.label || p} (${llm.model || "default model"})`,
        });
      }

      if ((p === "ollama" || p === "custom") && (llm.baseUrl || llm.url)) {
        const urlKey = `${(llm.label || p).toUpperCase().replace(/[^A-Z0-9_]/g, "_")}_BASE_URL`;
        if (!seen.has(urlKey)) {
          seen.add(urlKey);
          vars.push({
            id: `lg-llm-url-${idx}`,
            name: urlKey,
            description: `Base URL for ${llm.label || p} LLM endpoint`,
          });
        }
      }
    });

    if (vars.length === 0) {
      vars.push({
        id: "lg-groq-key",
        name: "GROQ_API_KEY",
        description: "API key for Groq LLM provider",
      });
    }

    if (nodeData?.memoryConfig?.enabled !== false && nodeData?.memoryConfig?.checkpointerEnvVar) {
      vars.push({
        id: "lg-checkpointer",
        name: nodeData.memoryConfig.checkpointerEnvVar,
        description: `${nodeData.memoryConfig.checkpointer || "Memory"} checkpointer connection string`,
      });
    }

    return vars;
  }

  return [];
}
