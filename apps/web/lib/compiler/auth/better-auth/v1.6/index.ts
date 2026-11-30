import { BackendNode, BackendEdge } from "@/types/canvas";
import { CompiledFile, CompiledServiceResult } from "@workspace/canvas/types";
import { BetterAuthV16NodeData } from "./types";
import {
  generateAuthConfig,
  generateBetterAuthPermissions,
  generateNextJsRouteHandler,
  generateEnvExample,
  generateFastApiMiddleware,
} from "./generators";
import { generateAuthClient } from "../../../generators/auth-providers/better-auth/v1.6/generateAuthClient";
import { compileRedisNodes } from "../../../compileRedisNodes";

export * from "./types";
export * from "./adapters";
export * from "./providers";
export * from "./generators";

/**
 * Compiles a Canvas Auth Node into integrated monorepo auth artifacts (Better Auth config,
 * client SDK, Next.js route handler, FastAPI middleware, and environment variables).
 */
export function compileBetterAuthV16(
  node: BackendNode,
  _allNodes: BackendNode[] = [],
  _allEdges: BackendEdge[] = []
): CompiledServiceResult & { authNodeId: string } {
  const rawData: BetterAuthV16NodeData = node.data || {};
  const serviceName = rawData.label || "Auth";
  const authPort = rawData.port || "3000";
  const authBaseUrl = rawData.baseUrl || `http://localhost:${authPort}`;

  // Check if Payments node is wired to this AuthNode
  const paymentsEdge = _allEdges.find(
    (e) =>
      (e.target === node.id && (e.targetHandle === "payments-plugin-in" || e.targetHandle === "auth-in")) ||
      (e.source === node.id && e.sourceHandle === "payments-plugin-in")
  );
  const connectedPaymentsNode = paymentsEdge
    ? _allNodes.find(
        (n) => n.id === (paymentsEdge.target === node.id ? paymentsEdge.source : paymentsEdge.target) && n.type === "payments"
      )
    : _allNodes.find((n) => n.type === "payments" && _allNodes.filter((x) => x.type === "auth").length <= 1);

  // Check if Email (Resend) node is wired to this AuthNode
  const emailEdge = _allEdges.find(
    (e) =>
      (e.target === node.id && (e.targetHandle === "email-plugin-in" || e.targetHandle === "auth-in")) ||
      (e.source === node.id && e.sourceHandle === "email-plugin-in")
  );
  const connectedEmailNode = emailEdge
    ? _allNodes.find(
        (n) => n.id === (emailEdge.target === node.id ? emailEdge.source : emailEdge.target) && n.type === "email"
      )
    : _allNodes.find(
        (n) =>
          n.type === "email" &&
          _allEdges.some(
            (e) =>
              (e.source === n.id && e.target === node.id) ||
              (e.target === n.id && e.source === node.id)
          )
      );

  // Resolve connected DB node if any to infer dbAdapter
  const connectedDbEdge = _allEdges.find(
    (e) =>
      ((e.target === node.id || e.target === node.nodeId) &&
        _allNodes.some((n) => (n.id === e.source || n.nodeId === e.source) && n.type === "database")) ||
      ((e.source === node.id || e.source === node.nodeId) &&
        _allNodes.some((n) => (n.id === e.target || n.nodeId === e.target) && n.type === "database"))
  );
  const connectedEdgeDbNode = connectedDbEdge
    ? _allNodes.find(
        (n) =>
          (n.id === (connectedDbEdge.target === node.id ? connectedDbEdge.source : connectedDbEdge.target) ||
            n.nodeId === (connectedDbEdge.target === node.id ? connectedDbEdge.source : connectedDbEdge.target)) &&
          n.type === "database"
      )
    : undefined;

  const connectedDbNode =
    _allNodes.find((n) => n.id === rawData.databaseId) ||
    connectedEdgeDbNode ||
    _allNodes.find((n) => n.type === "database" && n.data?.dbEngine !== "redis");
  const resolvedDbEngine = (connectedDbNode?.data?.dbEngine || "").toLowerCase();
  const resolvedDbAdapter =
    rawData.dbAdapter ||
    (resolvedDbEngine.includes("postgres") || resolvedDbEngine.includes("pg")
      ? "postgres"
      : resolvedDbEngine.includes("mysql")
      ? "mysql"
      : "sqlite-raw");

  const resolvedConnectionString =
    rawData.connectionString ||
    connectedDbNode?.data?.connectionString ||
    connectedDbNode?.data?.connectionStringPooled;

  // Resolve optional Redis package for Better Auth secondaryStorage (only when enabled)
  let resolvedRedisPackageName: string | undefined = rawData.redisPackageName;
  if (!resolvedRedisPackageName && rawData.secondaryStorage?.enabled) {
    const compiledRedis = compileRedisNodes(_allNodes, _allEdges);
    const targetRedisId = rawData.secondaryStorage.redisNodeId;
    const matchedPkg = targetRedisId
      ? compiledRedis.packages?.find((p) => p.redisNodeId === targetRedisId)
      : compiledRedis.packages?.[0];
    if (matchedPkg?.packageName) {
      resolvedRedisPackageName = matchedPkg.packageName;
    } else if (compiledRedis.files.length > 0) {
      resolvedRedisPackageName = `@workspace/${compiledRedis.packageFolder || "redis"}`;
    }
  }

  const resolvedPaymentsPlugin =
    rawData.paymentsPlugin ||
    (connectedPaymentsNode
      ? {
          provider: "creem" as const,
          apiKeyEnv: connectedPaymentsNode.data?.apiKeyEnv || "CREEM_API_KEY",
          webhookSecretEnv: connectedPaymentsNode.data?.webhookSecretEnv || "CREEM_WEBHOOK_SECRET",
          integrationMode: connectedPaymentsNode.data?.integrationMode || "better_auth_plugin",
          gracePeriodDays: connectedPaymentsNode.data?.gracePeriodDays ?? 3,
          enablePortal: connectedPaymentsNode.data?.capabilities?.portal !== false,
          defaultSuccessUrl: connectedPaymentsNode.data?.successUrl || "/billing/success",
        }
      : undefined);

  const resolvedEmailPlugin =
    rawData.emailPlugin ||
    (connectedEmailNode
      ? {
          provider: "resend" as const,
          apiKeyEnv: connectedEmailNode.data?.apiKeyEnv || "RESEND_API_KEY",
          fromEmailEnv: connectedEmailNode.data?.fromEmailEnv || "EMAIL_FROM",
          defaultFromEmail:
            connectedEmailNode.data?.defaultFromEmail || "Acme <onboarding@resend.dev>",
          flows: {
            verification: connectedEmailNode.data?.authFlows?.verification !== false,
            passwordReset: connectedEmailNode.data?.authFlows?.passwordReset !== false,
            magicLink: connectedEmailNode.data?.authFlows?.magicLink !== false,
            orgInvitation: connectedEmailNode.data?.authFlows?.orgInvitation !== false,
          },
        }
      : undefined);

  const data: BetterAuthV16NodeData = {
    ...rawData,
    dbAdapter: resolvedDbAdapter,
    dbEngine: resolvedDbEngine || rawData.dbEngine,
    connectionString: resolvedConnectionString,
    validateSchema: rawData.validateSchema ?? false,
    ...(resolvedRedisPackageName ? { redisPackageName: resolvedRedisPackageName } : {}),
    paymentsPlugin: resolvedPaymentsPlugin,
    emailPlugin: resolvedEmailPlugin,
  };

  const enabledPlugins = data.plugins || ["bearer", "admin", "organization", "jwt"];
  const clientPlugins: string[] = [];
  if (enabledPlugins.includes("admin")) clientPlugins.push("adminClient");
  if (enabledPlugins.includes("organization")) clientPlugins.push("organizationClient");
  // Register jwtClient whenever jwt() is active so the frontend can call authClient.token()
  // and issue JWKS-verifiable JWTs to decoupled microservices.
  if (enabledPlugins.includes("jwt")) clientPlugins.push("jwtClient");
  if (
    resolvedPaymentsPlugin &&
    resolvedPaymentsPlugin.integrationMode !== "standalone_sdk"
  ) {
    clientPlugins.push("creemClient");
  }
  if (clientPlugins.length === 0) {
    clientPlugins.push("adminClient", "organizationClient");
  }

  const generatedPermissions = generateBetterAuthPermissions(data);

  const files: CompiledFile[] = [
    ...(generatedPermissions.permissionsCode
      ? [
          {
            filename: "auth-permissions.ts",
            language: "typescript",
            content: generatedPermissions.permissionsCode,
          },
        ]
      : []),
    {
      filename: "auth.ts",
      language: "typescript",
      content: generateAuthConfig(data),
    },
    {
      filename: "auth-client.ts",
      language: "typescript",
      content: generateAuthClient({
        baseURL: authBaseUrl,
        plugins: clientPlugins,
        customAdminRbac: generatedPermissions.hasCustomAdminAccess,
        customOrgRbac: generatedPermissions.hasCustomOrgAccess,
      }),
    },
    {
      filename: "route.ts",
      language: "typescript",
      content: generateNextJsRouteHandler(data),
    },
    {
      filename: ".env",
      language: "env",
      content: generateEnvExample(data, { includeSecrets: true }),
    },
    {
      filename: ".env.example",
      language: "env",
      content: generateEnvExample(data, { includeSecrets: false }),
    },
    {
      filename: "auth_middleware.py",
      language: "python",
      content: generateFastApiMiddleware(data),
    },
  ];

  return {
    authNodeId: node.id,
    serviceId: node.id,
    serviceName,
    files,
  };
}

export const compileBetterAuthV16Service = compileBetterAuthV16;

