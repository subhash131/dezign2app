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
  testModeEnv?: string;
  fromEmailEnv?: string;
  receivingDomainEnv?: string;
  requiresBetterAuthSecret?: boolean;
  framework?: string;
  customLlmNodes?: CustomLlmNodeConfig[];
  memoryConfig?: {
    enabled?: boolean;
    checkpointer?: string;
    checkpointerEnvVar?: string;
    connectionString?: string;
  };
}

/**
 * Builds the canonical Creem payment env variable entries from a PaymentsNode's config.
 */
export function buildPaymentsEnvVarEntries(
  nodeData?: Pick<NodeEnvDataConfig, "apiKeyEnv" | "webhookSecretEnv" | "testModeEnv">,
): EnvVarTemplate[] {
  return [
    { id: "pay-api-key", name: nodeData?.apiKeyEnv || "CREEM_API_KEY", description: "Creem Payments API key" },
    { id: "pay-webhook-secret", name: nodeData?.webhookSecretEnv || "CREEM_WEBHOOK_SECRET", description: "Creem webhook secret" },
    { id: "pay-test-mode", name: nodeData?.testModeEnv || "CREEM_TEST_MODE", description: "Use Creem test sandbox API (true/false)" },
  ];
}

/**
 * Builds the canonical Resend email env variable entries from an EmailNode's config.
 */
export function buildEmailEnvVarEntries(
  nodeData?: Pick<
    NodeEnvDataConfig,
    "apiKeyEnv" | "fromEmailEnv" | "webhookSecretEnv" | "receivingDomainEnv"
  > & {
    mailboxConfig?: { receivingDomainEnv?: string };
  },
): EnvVarTemplate[] {
  const receivingDomainEnv =
    nodeData?.mailboxConfig?.receivingDomainEnv ||
    nodeData?.receivingDomainEnv ||
    "RESEND_RECEIVING_DOMAIN";
  return [
    { id: "email-api-key", name: nodeData?.apiKeyEnv || "RESEND_API_KEY", description: "Resend API key for outbound & inbound emails" },
    { id: "email-from", name: nodeData?.fromEmailEnv || "EMAIL_FROM", description: "Default verified sender email address" },
    { id: "email-webhook-secret", name: nodeData?.webhookSecretEnv || "RESEND_WEBHOOK_SECRET", description: "Resend Svix webhook signing secret (whsec_...)" },
    { id: "email-receiving-domain", name: receivingDomainEnv, description: "Resend inbound receiving domain" },
  ];
}

/**
 * Merges candidate env variable entries into an existing list without duplicating names.
 */
export function mergeEnvVarEntries(
  existing: EnvVarTemplate[] = [],
  additions: EnvVarTemplate[] = [],
): { merged: EnvVarTemplate[]; added: EnvVarTemplate[] } {
  const seen = new Set(existing.map((e) => e.name));
  const added: EnvVarTemplate[] = [];
  for (const entry of additions) {
    if (!entry.name || seen.has(entry.name)) continue;
    seen.add(entry.name);
    added.push(entry);
  }
  return {
    merged: added.length > 0 ? [...existing, ...added] : existing,
    added,
  };
}

export interface EnvGraphNodeDataLike {
  label?: unknown;
  authNodeId?: unknown;
  paymentsNodeId?: unknown;
  emailNodeId?: unknown;
  endpoints?: ReadonlyArray<{
    pipelineSteps?: ReadonlyArray<{
      type?: string;
      emailNodeId?: string;
      paymentsNodeId?: string;
      langGraphTargetNodeId?: string;
      databaseId?: string;
      enabled?: boolean;
    }>;
  }>;
  webSocketListeners?: ReadonlyArray<{
    pipelineSteps?: ReadonlyArray<{
      type?: string;
      langGraphTargetNodeId?: string;
      enabled?: boolean;
    }>;
  }>;
}

export interface EnvGraphNodeLike {
  id: string;
  type?: string;
  data?: EnvGraphNodeDataLike;
}

export interface EnvGraphEdgeLike {
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}

function hasEdgeBetween(
  aId: string,
  bId: string,
  allEdges: readonly EnvGraphEdgeLike[],
): boolean {
  return allEdges.some(
    (e) =>
      (e.source === aId && e.target === bId) ||
      (e.target === aId && e.source === bId),
  );
}

function findAuthMediatedNodesForWebApp<T extends EnvGraphNodeLike>(
  webAppNode: T | undefined | null,
  allNodes: readonly T[],
  allEdges: readonly EnvGraphEdgeLike[],
  targetType: string,
  explicitNodeIdKey: "paymentsNodeId" | "emailNodeId",
): T[] {
  if (!webAppNode) return [];
  const targets = allNodes.filter((n) => n.type === targetType);
  if (targets.length === 0) return [];

  const authNodes = allNodes.filter((n) => n.type === "auth");
  const connectedAuthIds = new Set<string>();
  const explicitAuthId = webAppNode.data?.authNodeId;
  if (typeof explicitAuthId === "string" && authNodes.some((a) => a.id === explicitAuthId)) {
    connectedAuthIds.add(explicitAuthId);
  }
  for (const auth of authNodes) {
    if (hasEdgeBetween(webAppNode.id, auth.id, allEdges)) {
      connectedAuthIds.add(auth.id);
    }
  }

  const matched: T[] = [];
  const seen = new Set<string>();
  const addMatch = (node: T | undefined) => {
    if (node && !seen.has(node.id)) {
      seen.add(node.id);
      matched.push(node);
    }
  };

  const explicitTargetId = webAppNode.data?.[explicitNodeIdKey];
  if (typeof explicitTargetId === "string") {
    addMatch(targets.find((p) => p.id === explicitTargetId));
  }

  for (const t of targets) {
    if (hasEdgeBetween(webAppNode.id, t.id, allEdges)) {
      addMatch(t);
      continue;
    }
    for (const authId of connectedAuthIds) {
      if (hasEdgeBetween(authId, t.id, allEdges)) {
        addMatch(t);
        break;
      }
    }
  }

  return matched;
}

function findWebAppsForAuthMediatedNode<T extends EnvGraphNodeLike>(
  targetNodeId: string | undefined,
  allNodes: readonly T[],
  allEdges: readonly EnvGraphEdgeLike[],
  explicitNodeIdKey: "paymentsNodeId" | "emailNodeId",
): T[] {
  if (!targetNodeId) return [];
  const webApps = allNodes.filter((n) => n.type === "webApp");
  if (webApps.length === 0) return [];

  const authNodes = allNodes.filter((n) => n.type === "auth");
  const connectedAuthIds = new Set(
    authNodes
      .filter((a) => hasEdgeBetween(targetNodeId, a.id, allEdges))
      .map((a) => a.id),
  );

  return webApps.filter((webApp) => {
    if (webApp.data?.[explicitNodeIdKey] === targetNodeId) return true;
    if (hasEdgeBetween(webApp.id, targetNodeId, allEdges)) return true;
    const explicitAuthId = webApp.data?.authNodeId;
    if (typeof explicitAuthId === "string" && connectedAuthIds.has(explicitAuthId)) {
      return true;
    }
    for (const authId of connectedAuthIds) {
      if (hasEdgeBetween(webApp.id, authId, allEdges)) return true;
    }
    return false;
  });
}

/**
 * Finds all PaymentsNodes connected to a WebAppNode directly (edge or paymentsNodeId)
 * or indirectly through a connected AuthNode.
 */
export function findPaymentsNodesForWebApp<T extends EnvGraphNodeLike>(
  webAppNode: T | undefined | null,
  allNodes: readonly T[],
  allEdges: readonly EnvGraphEdgeLike[],
): T[] {
  return findAuthMediatedNodesForWebApp(
    webAppNode,
    allNodes,
    allEdges,
    "payments",
    "paymentsNodeId",
  );
}

/**
 * Finds all WebAppNodes connected to a PaymentsNode directly or through a connected AuthNode.
 */
export function findWebAppsForPaymentsNode<T extends EnvGraphNodeLike>(
  paymentsNodeId: string | undefined,
  allNodes: readonly T[],
  allEdges: readonly EnvGraphEdgeLike[],
): T[] {
  return findWebAppsForAuthMediatedNode(
    paymentsNodeId,
    allNodes,
    allEdges,
    "paymentsNodeId",
  );
}

/**
 * Finds all EmailNodes connected to a WebAppNode directly (edge or emailNodeId)
 * or indirectly through a connected AuthNode.
 */
export function findEmailNodesForWebApp<T extends EnvGraphNodeLike>(
  webAppNode: T | undefined | null,
  allNodes: readonly T[],
  allEdges: readonly EnvGraphEdgeLike[],
): T[] {
  return findAuthMediatedNodesForWebApp(
    webAppNode,
    allNodes,
    allEdges,
    "email",
    "emailNodeId",
  );
}

/**
 * Finds all WebAppNodes connected to an EmailNode directly or through a connected AuthNode.
 */
export function findWebAppsForEmailNode<T extends EnvGraphNodeLike>(
  emailNodeId: string | undefined,
  allNodes: readonly T[],
  allEdges: readonly EnvGraphEdgeLike[],
): T[] {
  return findWebAppsForAuthMediatedNode(
    emailNodeId,
    allNodes,
    allEdges,
    "emailNodeId",
  );
}

const EMAIL_CONSUMER_SERVICE_TYPES = new Set([
  "service",
  "serverless",
  "worker",
  "langgraph",
]);

/**
 * Finds all Service, Serverless, Worker, or LangGraph nodes connected to an EmailNode
 * via a canvas edge or an `email_send` pipeline step.
 */
export function findServicesForEmailNode<T extends EnvGraphNodeLike>(
  emailNodeId: string | undefined,
  allNodes: readonly T[],
  allEdges: readonly EnvGraphEdgeLike[],
  allEndpoints?: ReadonlyArray<{
    nodeId?: string;
    pipelineSteps?: ReadonlyArray<{
      type?: string;
      emailNodeId?: string;
      databaseId?: string;
      enabled?: boolean;
    }>;
  }>,
): T[] {
  if (!emailNodeId) return [];
  const stepServiceIds = new Set<string>();
  if (allEndpoints) {
    for (const ep of allEndpoints) {
      if (!ep.nodeId) continue;
      const usesEmail = (ep.pipelineSteps || []).some(
        (s) =>
          s.type === "email_send" &&
          s.enabled !== false &&
          (s.emailNodeId === emailNodeId || s.databaseId === emailNodeId),
      );
      if (usesEmail) stepServiceIds.add(ep.nodeId);
    }
  }

  return allNodes.filter((n) => {
    if (!n.type || !EMAIL_CONSUMER_SERVICE_TYPES.has(n.type)) return false;
    if (hasEdgeBetween(emailNodeId, n.id, allEdges)) return true;
    if (stepServiceIds.has(n.id)) return true;
    const inlineEps = n.data?.endpoints || [];
    return inlineEps.some((ep) =>
      (ep.pipelineSteps || []).some(
        (s) =>
          s.type === "email_send" &&
          s.enabled !== false &&
          (s.emailNodeId === emailNodeId || s.databaseId === emailNodeId),
      ),
    );
  });
}

/**
 * Finds all EmailNodes connected to a Service, Serverless, Worker, or LangGraph node
 * via a canvas edge or an `email_send` pipeline step.
 */
export function findEmailNodesForService<T extends EnvGraphNodeLike>(
  serviceNode: T | undefined | null,
  allNodes: readonly T[],
  allEdges: readonly EnvGraphEdgeLike[],
  allEndpoints?: ReadonlyArray<{
    nodeId?: string;
    pipelineSteps?: ReadonlyArray<{
      type?: string;
      emailNodeId?: string;
      databaseId?: string;
      enabled?: boolean;
    }>;
  }>,
): T[] {
  if (!serviceNode) return [];
  const emailNodes = allNodes.filter((n) => n.type === "email");
  if (emailNodes.length === 0) return [];

  const matchedIds = new Set<string>();
  for (const em of emailNodes) {
    if (hasEdgeBetween(serviceNode.id, em.id, allEdges)) {
      matchedIds.add(em.id);
    }
  }

  const serviceEndpoints =
    allEndpoints?.filter((ep) => ep.nodeId === serviceNode.id) ||
    serviceNode.data?.endpoints ||
    [];
  for (const ep of serviceEndpoints) {
    for (const step of ep.pipelineSteps || []) {
      if (step.type === "email_send" && step.enabled !== false) {
        const targetId = step.emailNodeId || step.databaseId;
        const matched = targetId
          ? emailNodes.find((em) => em.id === targetId)
          : emailNodes[0];
        if (matched) matchedIds.add(matched.id);
      }
    }
  }

  return emailNodes.filter((em) => matchedIds.has(em.id));
}

/**
 * Finds all Service, Serverless, Worker, or LangGraph nodes connected to a PaymentsNode
 * via a canvas edge or a `payments_operation` pipeline step.
 */
export function findServicesForPaymentsNode<T extends EnvGraphNodeLike>(
  paymentsNodeId: string | undefined,
  allNodes: readonly T[],
  allEdges: readonly EnvGraphEdgeLike[],
  allEndpoints?: ReadonlyArray<{
    nodeId?: string;
    pipelineSteps?: ReadonlyArray<{
      type?: string;
      paymentsNodeId?: string;
      databaseId?: string;
      enabled?: boolean;
    }>;
  }>,
): T[] {
  if (!paymentsNodeId) return [];
  const stepServiceIds = new Set<string>();
  if (allEndpoints) {
    for (const ep of allEndpoints) {
      if (!ep.nodeId) continue;
      const usesPayments = (ep.pipelineSteps || []).some(
        (s) =>
          s.type === "payments_operation" &&
          s.enabled !== false &&
          (s.paymentsNodeId === paymentsNodeId || s.databaseId === paymentsNodeId),
      );
      if (usesPayments) stepServiceIds.add(ep.nodeId);
    }
  }

  return allNodes.filter((n) => {
    if (!n.type || !EMAIL_CONSUMER_SERVICE_TYPES.has(n.type)) return false;
    if (hasEdgeBetween(paymentsNodeId, n.id, allEdges)) return true;
    if (stepServiceIds.has(n.id)) return true;
    const inlineEps = n.data?.endpoints || [];
    return inlineEps.some((ep) =>
      (ep.pipelineSteps || []).some(
        (s) =>
          s.type === "payments_operation" &&
          s.enabled !== false &&
          (s.paymentsNodeId === paymentsNodeId || s.databaseId === paymentsNodeId),
      ),
    );
  });
}

/**
 * Finds all PaymentsNodes connected to a Service, Serverless, Worker, or LangGraph node
 * via a canvas edge or a `payments_operation` pipeline step.
 */
export function findPaymentsNodesForService<T extends EnvGraphNodeLike>(
  serviceNode: T | undefined | null,
  allNodes: readonly T[],
  allEdges: readonly EnvGraphEdgeLike[],
  allEndpoints?: ReadonlyArray<{
    nodeId?: string;
    pipelineSteps?: ReadonlyArray<{
      type?: string;
      paymentsNodeId?: string;
      databaseId?: string;
      enabled?: boolean;
    }>;
  }>,
): T[] {
  if (!serviceNode) return [];
  const paymentsNodes = allNodes.filter((n) => n.type === "payments");
  if (paymentsNodes.length === 0) return [];

  const matchedIds = new Set<string>();
  for (const pn of paymentsNodes) {
    if (hasEdgeBetween(serviceNode.id, pn.id, allEdges)) {
      matchedIds.add(pn.id);
    }
  }

  const serviceEndpoints =
    allEndpoints?.filter((ep) => ep.nodeId === serviceNode.id) ||
    serviceNode.data?.endpoints ||
    [];
  for (const ep of serviceEndpoints) {
    for (const step of ep.pipelineSteps || []) {
      if (step.type === "payments_operation" && step.enabled !== false) {
        const targetId = step.paymentsNodeId || step.databaseId;
        const matched = targetId
          ? paymentsNodes.find((pn) => pn.id === targetId)
          : paymentsNodes[0];
        if (matched) matchedIds.add(matched.id);
      }
    }
  }

  return paymentsNodes.filter((pn) => matchedIds.has(pn.id));
}

export interface ResolvedLangGraphEnvVar extends EnvVarTemplate {
  value?: string;
}

/**
 * Returns the canonical API key / primary env var name for a LangGraph LLM provider.
 */
export function getLangGraphLlmProviderEnvKey(provider?: string): string {
  switch (provider?.toLowerCase()) {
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
}

/**
 * Returns true if the given apiKeyHeader string looks like an env var name reference
 * (e.g. `MY_LLM_KEY`) rather than a literal secret token.
 */
export function isLangGraphEnvVarRef(raw: string): boolean {
  const cleaned = raw.replace(/^Bearer\s+/i, "").trim();
  return (
    /^[A-Z][A-Z0-9_]*$/.test(cleaned) &&
    !cleaned.startsWith("GSK_") &&
    !cleaned.startsWith("SK_")
  );
}

/**
 * Returns the canonical `<LABEL>_BASE_URL` env var name for a custom or Ollama LLM node.
 */
export function getLangGraphLlmBaseUrlEnvKey(llm: CustomLlmNodeConfig): string {
  const p = (llm.provider || "openai").toLowerCase();
  const prefix =
    (llm.label || p)
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_]+/g, "_")
      .replace(/^_+|_+$/g, "") || p.toUpperCase();
  return `${prefix}_BASE_URL`;
}

/**
 * Resolves all environment variable entries and their configured values
 * from a LangGraph node's `customLlmNodes` and `memoryConfig`.
 */
export function resolveLangGraphEnvVarEntries(
  lgData?: NodeEnvDataConfig,
): ResolvedLangGraphEnvVar[] {
  const customLLMs = lgData?.customLlmNodes || [];
  const vars: ResolvedLangGraphEnvVar[] = [];
  const seen = new Map<string, ResolvedLangGraphEnvVar>();

  const upsertVar = (entry: ResolvedLangGraphEnvVar) => {
    const existing = seen.get(entry.name);
    if (!existing) {
      seen.set(entry.name, entry);
      vars.push(entry);
    } else if (!existing.value && entry.value) {
      existing.value = entry.value;
    }
  };

  customLLMs.forEach((llm: CustomLlmNodeConfig, idx: number) => {
    const p = (llm.provider || "openai").toLowerCase();
    const rawHeader = llm.apiKeyHeader
      ? String(llm.apiKeyHeader).replace(/^Bearer\s+/i, "").trim()
      : "";
    let key = getLangGraphLlmProviderEnvKey(p);
    let keyValue = "";

    if (rawHeader && isLangGraphEnvVarRef(rawHeader)) {
      key = rawHeader;
      if (llm.apiKey) keyValue = String(llm.apiKey).trim();
    } else if (p === "ollama") {
      keyValue = String(llm.baseUrl || llm.url || "").trim();
    } else if (rawHeader) {
      keyValue = rawHeader;
    } else if (llm.apiKey) {
      keyValue = String(llm.apiKey).trim();
    }

    upsertVar({
      id: `lg-llm-key-${idx}`,
      name: key,
      description: `API key for ${llm.label || p} (${llm.model || "default model"})`,
      ...(keyValue ? { value: keyValue } : {}),
    });

    const targetUrl = String(llm.baseUrl || llm.url || "").trim();
    if ((p === "ollama" || p === "custom") && targetUrl) {
      const urlKey = getLangGraphLlmBaseUrlEnvKey(llm);
      upsertVar({
        id: `lg-llm-url-${idx}`,
        name: urlKey,
        description: `Base URL for ${llm.label || p} LLM endpoint`,
        value: targetUrl,
      });
    }
  });

  if (vars.length === 0) {
    upsertVar({
      id: "lg-groq-key",
      name: "GROQ_API_KEY",
      description: "API key for Groq LLM provider",
    });
  }

  if (
    lgData?.memoryConfig?.enabled !== false &&
    lgData?.memoryConfig?.checkpointerEnvVar
  ) {
    const cpConn = String(lgData.memoryConfig.connectionString || "").trim();
    upsertVar({
      id: "lg-checkpointer",
      name: lgData.memoryConfig.checkpointerEnvVar,
      description: `${lgData.memoryConfig.checkpointer || "Memory"} checkpointer connection string`,
      ...(cpConn ? { value: cpConn } : {}),
    });
  }

  return vars;
}

/**
 * Resolves the configured value for a specific env var name from a LangGraph node's
 * `customLlmNodes` or `memoryConfig`, or `""` if not configured.
 */
export function resolveLangGraphEnvVarValue(
  lgData: NodeEnvDataConfig | undefined,
  varName: string,
): string {
  if (!lgData || !varName) return "";
  const cleanName = varName.trim().toUpperCase();
  const entries = resolveLangGraphEnvVarEntries(lgData);
  const direct = entries.find((e) => e.name.toUpperCase() === cleanName);
  if (direct?.value) return direct.value;

  // Support legacy CUSTOM_API_KEY lookup when CUSTOM_LLM_API_KEY is configured
  if (cleanName === "CUSTOM_API_KEY") {
    const customEntry = entries.find((e) => e.name === "CUSTOM_LLM_API_KEY");
    if (customEntry?.value) return customEntry.value;
  }
  return "";
}

/**
 * Builds the full list of environment variable entries declared or implied by a LangGraph node
 * (combining its explicit `envVars` with `getDefaultNodeEnvVars("langgraph", lgData)`).
 */
export function buildLangGraphEnvVarEntries(
  lgData?: NodeEnvDataConfig & { envVars?: EnvVarTemplate[] },
): EnvVarTemplate[] {
  const customVars = Array.isArray(lgData?.envVars) ? lgData.envVars : [];
  const defaultVars = getDefaultNodeEnvVars("langgraph", lgData);
  return mergeEnvVarEntries(customVars, defaultVars).merged;
}

/**
 * Finds all LangGraphNodes connected to a Service, Serverless, or Worker node
 * via a canvas edge or a `langgraph_invoke` pipeline step (on endpoints or WebSocket listeners).
 */
export function findLangGraphNodesForService<T extends EnvGraphNodeLike>(
  serviceNode: T | undefined | null,
  allNodes: readonly T[],
  allEdges: readonly EnvGraphEdgeLike[],
  allEndpoints?: ReadonlyArray<{
    nodeId?: string;
    pipelineSteps?: ReadonlyArray<{
      type?: string;
      langGraphTargetNodeId?: string;
      enabled?: boolean;
    }>;
  }>,
): T[] {
  if (!serviceNode) return [];
  const lgNodes = allNodes.filter((n) => n.type === "langgraph");
  if (lgNodes.length === 0) return [];

  const matchedIds = new Set<string>();
  for (const lg of lgNodes) {
    if (hasEdgeBetween(serviceNode.id, lg.id, allEdges)) {
      matchedIds.add(lg.id);
    }
  }

  const checkSteps = (
    steps?: ReadonlyArray<{
      type?: string;
      langGraphTargetNodeId?: string;
      enabled?: boolean;
    }>,
  ) => {
    for (const step of steps || []) {
      if (step.type === "langgraph_invoke" && step.enabled !== false) {
        const matched = step.langGraphTargetNodeId
          ? lgNodes.find((lg) => lg.id === step.langGraphTargetNodeId)
          : lgNodes.length === 1
            ? lgNodes[0]
            : undefined;
        if (matched) matchedIds.add(matched.id);
      }
    }
  };

  const serviceEndpoints =
    allEndpoints?.filter((ep) => ep.nodeId === serviceNode.id) ||
    serviceNode.data?.endpoints ||
    [];
  for (const ep of serviceEndpoints) {
    checkSteps(ep.pipelineSteps);
  }
  for (const listener of serviceNode.data?.webSocketListeners || []) {
    checkSteps(listener.pipelineSteps);
  }

  return lgNodes.filter((lg) => matchedIds.has(lg.id));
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
    const vars: EnvVarTemplate[] = [
      { id: "app-port", name: "PORT", description: `Web app port (default: ${nodeData?.port || 3000})` },
      { id: "app-url", name: "NEXT_PUBLIC_APP_URL", description: "Canonical public app URL" },
      { id: "app-debug-logs", name: "NEXT_PUBLIC_ENABLE_DEBUG_LOGS", description: "Enable/disable output logs on web pages (default: false)" },
      { id: "app-debug-state", name: "NEXT_PUBLIC_ENABLE_DEBUG_STATE", description: "Enable/disable state variables preview on web pages (default: false)" },
    ];
    if (nodeData?.requiresBetterAuthSecret) {
      vars.push({
        id: "app-better-auth-secret",
        name: "BETTER_AUTH_SECRET",
        description: "Better Auth secret key for session signing",
      });
    }
    return vars;
  }

  if (nodeType === "auth") {
    if (nodeData?.framework && nodeData.framework !== "better_auth") {
      return [];
    }
    return [
      { id: "auth-secret", name: "BETTER_AUTH_SECRET", description: "Better Auth secret key for session signing" },
      { id: "auth-url", name: "BETTER_AUTH_URL", description: "Base URL of the authentication server" },
    ];
  }

  if (nodeType === "payments") {
    return buildPaymentsEnvVarEntries(nodeData);
  }

  if (nodeType === "email") {
    return buildEmailEnvVarEntries(nodeData);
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
    return resolveLangGraphEnvVarEntries(nodeData).map(({ id, name, description }) => ({
      id,
      name,
      description,
    }));
  }

  return [];
}
