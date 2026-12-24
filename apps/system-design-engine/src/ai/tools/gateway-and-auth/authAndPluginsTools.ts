import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  accountLinkingPolicySchema,
  additionalAuthTableConfigSchema,
  AUTH_FRAMEWORK_OPTIONS,
  authDataSchema,
  authHookConfigSchema,
  authRevocationCheckSchema,
  BETTER_AUTH_VERSIONS,
  betterAuthJwtConfigSchema,
  betterAuthSecondaryStorageSchema,
  buildAuthData,
  buildDatabaseData,
  buildEmailData,
  buildEntityData,
  buildPaymentsData,
  DEFAULT_AUTH_FRAMEWORK,
  DEFAULT_BETTER_AUTH_VERSION,
  emailPasswordConfigSchema,
  generateCanvasId,
  orgInvitationsConfigSchema,
  planBetterAuthSchemaTables,
  rbacConfigSchema,
  sessionConfigSchema,
  type NodeLike,
} from "@workspace/canvas";
import { computeNextTierPosition } from "../../layout/tierLayout";
import {
  convexUpsertEdge,
  convexUpsertNode,
  fetchCanvasElements,
} from "../../utils";
import {
  applyConnectionWithEffects,
  deepMergePlainObjects,
  resolveToolContext,
  snapshotToCanvasRecords,
} from "../shared";
import { safeParseAuthoritativeNodeData } from "../convexSchemaAdapter";
import {
  authRedirectsSchema,
  detectEmailAuthRequirements,
  isPlainObject,
  readOptionalBoolean,
  readOptionalString,
  readStringRecord,
  resolveAuthRedirectLinks,
} from "./helpers";

interface OAuthProviderEntry {
  id: string;
  provider: string;
  clientIdEnv: string;
  clientSecretEnv: string;
}

function readOAuthEntries(value: unknown): OAuthProviderEntry[] {
  if (!Array.isArray(value)) return [];
  const entries: OAuthProviderEntry[] = [];
  for (const item of value) {
    if (!isPlainObject(item) || typeof item.provider !== "string") continue;
    entries.push({
      id: typeof item.id === "string" ? item.id : generateCanvasId("oauth"),
      provider: item.provider,
      clientIdEnv:
        typeof item.clientIdEnv === "string"
          ? item.clientIdEnv
          : `${item.provider.toUpperCase()}_CLIENT_ID`,
      clientSecretEnv:
        typeof item.clientSecretEnv === "string"
          ? item.clientSecretEnv
          : `${item.provider.toUpperCase()}_CLIENT_SECRET`,
    });
  }
  return entries;
}

const authInputSchema = z.object({
  nodeId: z.string().optional(),
  label: z.string().optional(),
  description: z.string().optional(),
  webAppNodeId: z
    .string()
    .optional()
    .describe("Optional WebApp nodeId to auto-connect `auth-out` -> `auth-in`"),
  framework: z.string().optional(),
  version: z.string().optional(),
  plugins: z.array(z.string()).optional(),
  databaseId: z.string().optional(),
  dbAdapter: z.string().optional(),
  tableMappings: z.record(z.string(), z.string()).optional(),
  additionalUserTables: z.array(additionalAuthTableConfigSchema).optional(),
  additionalTables: z.array(additionalAuthTableConfigSchema).optional(),
  emailPasswordEnabled: z.boolean().optional(),
  emailPasswordRequireVerification: z.boolean().optional(),
  emailPassword: emailPasswordConfigSchema.partial().optional(),
  oauthProviders: z.array(z.string()).optional().describe("e.g. ['google', 'github']"),
  magicLink: z.boolean().optional(),
  passkey: z.boolean().optional(),
  twoFactor: z.boolean().optional(),
  accountLinking: accountLinkingPolicySchema.optional(),
  organization: z
    .object({
      enabled: z.boolean().optional(),
      roles: z.array(z.string()).optional(),
      teams: z.boolean().optional(),
      multiOrg: z.boolean().optional(),
      invitations: z.boolean().optional(),
      invitationsConfig: orgInvitationsConfigSchema.optional(),
    })
    .optional(),
  rbac: rbacConfigSchema.optional(),
  session: sessionConfigSchema.optional(),
  secondaryStorage: betterAuthSecondaryStorageSchema.optional(),
  jwtConfig: betterAuthJwtConfigSchema.optional(),
  revocationCheck: authRevocationCheckSchema.optional(),
  hooks: z.array(authHookConfigSchema).optional(),
  redirects: authRedirectsSchema,
  serviceAuthStrategy: z.enum(["auto", "jwks", "db", "http"]).optional(),
  trustedOrigins: z.array(z.string()).optional(),
  autoProvisionAuthTables: z.boolean().optional(),
});

const inFlightAuthByProject = new Map<string, Promise<unknown>>();

/**
 * Waits for any in-flight `upsert_auth_node` / `configure_auth` call on `projectId`
 * to finish so concurrent `upsert_web_page` / `design_web_app_and_pages` calls in
 * the same tool batch see the newly created AuthNode.
 */
export async function waitForInFlightAuth(projectId: string): Promise<boolean> {
  const pending = inFlightAuthByProject.get(projectId);
  if (!pending) return false;
  try {
    await pending;
  } catch {
    // Ignore errors from the auth call; caller will re-check live canvas state.
  }
  return true;
}

function withProjectAuthLock<T>(projectId: string, fn: () => Promise<T>): Promise<T> {
  const previous = inFlightAuthByProject.get(projectId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(fn);
  const tracked = next.finally(() => {
    if (inFlightAuthByProject.get(projectId) === tracked) {
      inFlightAuthByProject.delete(projectId);
    }
  });
  inFlightAuthByProject.set(projectId, tracked);
  return next;
}

function isDuplicateEdgeError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /DUPLICATE_EDGE|already exists between these exact handles/i.test(msg);
}

async function upsertEdgeIdempotent(
  convex: Parameters<typeof convexUpsertEdge>[0],
  projectId: string,
  edge: Parameters<typeof convexUpsertEdge>[2],
): Promise<boolean> {
  try {
    await convexUpsertEdge(convex, projectId, edge);
    return true;
  } catch (err) {
    if (isDuplicateEdgeError(err)) {
      return false;
    }
    throw err;
  }
}

export interface EnsureBetterAuthSchemaParams {
  convex: Parameters<typeof convexUpsertNode>[0];
  projectId: string;
  nodes: NodeLike[];
  edges: Array<{
    id: string;
    source: string;
    target: string;
    type?: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
  }>;
  databaseId?: string;
  tableMappings?: Record<string, string>;
  isOrgEnabled?: boolean;
  teamsEnabled?: boolean;
  enabledPlugins?: string[];
  providers?: Parameters<typeof planBetterAuthSchemaTables>[0]["providers"];
}

/**
 * Deterministically ensures the primary SQL database and canonical BetterAuth v1.6
 * SchemaView entities, database-connection edges, and foreign-key edges exist.
 */
export async function ensureBetterAuthSchemaTablesOnCanvas(
  params: EnsureBetterAuthSchemaParams,
): Promise<{
  databaseId: string;
  tableMappings: Record<string, string>;
  entityCount: number;
}> {
  const { convex, projectId, nodes, edges } = params;
  let databaseId = params.databaseId;
  let dbNode = databaseId
    ? nodes.find((n) => n.id === databaseId && n.type === "database")
    : nodes.find(
        (n) =>
          n.type === "database" &&
          n.data?.dbEngine !== "redis" &&
          n.data?.dbType !== "vector",
      );

  if (!dbNode) {
    const dbId = generateCanvasId("db");
    const dbPos = computeNextTierPosition(nodes, "database", { isSchemaView: true });
    const dbData = buildDatabaseData({ label: "Primary PostgreSQL DB", dbEngine: "postgres" });
    await convexUpsertNode(convex, projectId, dbId, "database", dbPos, dbData);
    dbNode = { id: dbId, type: "database", position: dbPos, data: dbData };
    nodes.push(dbNode);
  }
  databaseId = dbNode.id;

  const plannedSchema = planBetterAuthSchemaTables({
    databaseId,
    dbEngine: String(dbNode.data?.dbEngine || "postgres"),
    existingEntities: nodes,
    existingTableMappings: params.tableMappings || {},
    isOrgEnabled: Boolean(params.isOrgEnabled),
    teamsEnabled: Boolean(params.teamsEnabled),
    enabledPlugins: params.enabledPlugins || ["bearer", "jwt"],
    providers: params.providers,
  });

  for (const ent of plannedSchema.entities) {
    const existingNode = nodes.find((n) => n.id === ent.entityId);
    const entPos =
      existingNode?.position ||
      computeNextTierPosition(nodes, "entity", { isSchemaView: true });
    const entData = buildEntityData({
      label: ent.tableName,
      tableName: ent.tableName,
      description: ent.description,
      databaseId,
      dbType: "relational",
      columns: ent.columns,
      indexes: ent.indexes,
      systemBadge: "auth",
      readOnly: true,
    });
    await convexUpsertNode(convex, projectId, ent.entityId, "entity", entPos, entData);
    if (!existingNode) {
      nodes.push({ id: ent.entityId, type: "entity", position: entPos, data: entData });
    } else {
      existingNode.data = entData;
    }

    const hasDbConn = edges.some(
      (e) =>
        e.source === databaseId &&
        e.target === ent.entityId &&
        (e.type === "database-connection" ||
          (e.sourceHandle === "database-source" &&
            e.targetHandle === "database-entity-target")),
    );
    if (!hasDbConn) {
      const edgeId = generateCanvasId("edge");
      const inserted = await upsertEdgeIdempotent(convex, projectId, {
        edgeId,
        source: databaseId,
        target: ent.entityId,
        type: "database-connection",
        sourceHandle: "database-source",
        targetHandle: "database-entity-target",
      });
      if (inserted) {
        edges.push({
          id: edgeId,
          source: databaseId,
          target: ent.entityId,
          type: "database-connection",
          sourceHandle: "database-source",
          targetHandle: "database-entity-target",
        });
      }
    }
  }

  for (const fk of plannedSchema.foreignKeys) {
    const sourceHandle = `source-${fk.sourceColIdx}`;
    const targetHandle = `target-${fk.targetColIdx}`;
    const fkExists = edges.some(
      (e) =>
        e.source === fk.sourceEntityId &&
        e.target === fk.targetEntityId &&
        (e.sourceHandle === sourceHandle || !e.sourceHandle) &&
        e.targetHandle === targetHandle,
    );
    if (!fkExists) {
      const edgeId = generateCanvasId("fk");
      const inserted = await upsertEdgeIdempotent(convex, projectId, {
        edgeId,
        source: fk.sourceEntityId,
        target: fk.targetEntityId,
        type: "foreign-key",
        sourceHandle,
        targetHandle,
      });
      if (inserted) {
        edges.push({
          id: edgeId,
          source: fk.sourceEntityId,
          target: fk.targetEntityId,
          type: "foreign-key",
          sourceHandle,
          targetHandle,
        });
      }
    }
  }

  return {
    databaseId,
    tableMappings: plannedSchema.tableMappings,
    entityCount: plannedSchema.entities.length,
  };
}

export async function runUpsertAuth(
  input: z.infer<typeof authInputSchema>,
  config: Parameters<typeof resolveToolContext>[0],
): Promise<string> {
  const { projectId, convex } = resolveToolContext(config);
  return withProjectAuthLock(projectId, async () => {
  const snapshot = await fetchCanvasElements(convex, projectId);
  const { nodes, edges } = snapshotToCanvasRecords(snapshot);

  const existing =
    (input.nodeId ? nodes.find((n) => n.id === input.nodeId && n.type === "auth") : undefined) ||
    nodes.find((n) => n.type === "auth");
  const nodeId = existing?.id || generateCanvasId("auth");

  const existingPlugins = Array.isArray(existing?.data?.plugins)
    ? existing.data.plugins.filter((p): p is string => typeof p === "string")
    : undefined;
  const plugins = new Set(input.plugins || existingPlugins || ["bearer", "jwt"]);
  if (input.organization?.enabled) plugins.add("organization");
  if (input.rbac?.roles?.length) plugins.add("admin");
  if (input.passkey) plugins.add("passkey");
  if (input.magicLink) plugins.add("magicLink");
  if (input.twoFactor) plugins.add("twoFactor");
  if (input.jwtConfig) plugins.add("jwt");
  const pluginList = Array.from(plugins);

  const hasProviderOverrides =
    input.oauthProviders !== undefined ||
    input.emailPasswordEnabled !== undefined ||
    input.emailPasswordRequireVerification !== undefined ||
    input.emailPassword !== undefined ||
    input.magicLink !== undefined ||
    input.passkey !== undefined ||
    input.accountLinking !== undefined;

  const existingProviders = isPlainObject(existing?.data?.providers)
    ? existing.data.providers
    : undefined;
  const existingEmailPassword = isPlainObject(existingProviders?.emailPassword)
    ? existingProviders.emailPassword
    : undefined;
  const existingAccountLinking = isPlainObject(existingProviders?.accountLinking)
    ? existingProviders.accountLinking
    : undefined;
  const oauthList: OAuthProviderEntry[] = input.oauthProviders
    ? input.oauthProviders.map((p) => ({
        id: generateCanvasId("oauth"),
        provider: p,
        clientIdEnv: `${p.toUpperCase()}_CLIENT_ID`,
        clientSecretEnv: `${p.toUpperCase()}_CLIENT_SECRET`,
      }))
    : readOAuthEntries(existingProviders?.oauth);

  const providersObj = hasProviderOverrides
    ? {
        emailPassword: {
          ...existingEmailPassword,
          ...(input.emailPassword || {}),
          enabled:
            input.emailPassword?.enabled ??
            input.emailPasswordEnabled ??
            readOptionalBoolean(existingEmailPassword, "enabled") ??
            true,
          requireVerification:
            input.emailPassword?.requireVerification ??
            input.emailPasswordRequireVerification ??
            readOptionalBoolean(existingEmailPassword, "requireVerification") ??
            false,
          minLength:
            input.emailPassword?.minLength ??
            (typeof existingEmailPassword?.minLength === "number"
              ? existingEmailPassword.minLength
              : 8),
        },
        socialEnabled: oauthList.length > 0,
        oauthEnabled: oauthList.length > 0,
        oauth: oauthList,
        magicLink: input.magicLink ?? Boolean(existingProviders?.magicLink),
        passkey: input.passkey ?? Boolean(existingProviders?.passkey),
        accountLinking: {
          enabled: true,
          policy: "merge" as const,
          ...existingAccountLinking,
          ...(input.accountLinking || {}),
        },
      }
    : undefined;

  let databaseId = input.databaseId || readOptionalString(existing?.data, "databaseId");
  let tableMappings: Record<string, string> = {
    ...readStringRecord(existing?.data?.tableMappings),
    ...(input.tableMappings || {}),
  };

  if (input.autoProvisionAuthTables !== false && input.framework !== "custom") {
    const existingOrg = isPlainObject(existing?.data?.organization)
      ? existing.data.organization
      : undefined;
    const provisioned = await ensureBetterAuthSchemaTablesOnCanvas({
      convex,
      projectId,
      nodes,
      edges,
      databaseId,
      tableMappings,
      isOrgEnabled: Boolean(
        input.organization?.enabled ?? readOptionalBoolean(existingOrg, "enabled"),
      ),
      teamsEnabled: Boolean(
        input.organization?.teams ?? readOptionalBoolean(existingOrg, "teams"),
      ),
      enabledPlugins: pluginList,
      providers: providersObj,
    });
    databaseId = provisioned.databaseId;
    tableMappings = provisioned.tableMappings;
  }

  const baseRedirects = {
    signInPageUrl: "/login",
    signUpPageUrl: "/register",
    signInRedirectUrl: "/dashboard",
    signOutRedirectUrl: "/",
    unauthorizedUrl: "/unauthorized",
    callbackUrl: "/api/auth/callback",
    ...readStringRecord(existing?.data?.redirects),
    ...(input.redirects || {}),
  };
  const resolvedRedirects = resolveAuthRedirectLinks(baseRedirects, nodes);

  const normalizedFrameworkInput = (input.framework || "").trim().toLowerCase().replace(/[-\s]+/g, "_");
  const matchedFramework =
    AUTH_FRAMEWORK_OPTIONS.find((opt) => opt.value === normalizedFrameworkInput) ||
    AUTH_FRAMEWORK_OPTIONS.find((opt) => opt.value === DEFAULT_AUTH_FRAMEWORK) ||
    AUTH_FRAMEWORK_OPTIONS[0];
  const rawVersion = (input.version || "").trim();
  const prefixedVersion = rawVersion && !rawVersion.startsWith("v") ? `v${rawVersion}` : rawVersion;
  const matchedVersion =
    BETTER_AUTH_VERSIONS.find((v) => v.value === prefixedVersion) ||
    BETTER_AUTH_VERSIONS.find((v) => v.value === DEFAULT_BETTER_AUTH_VERSION) ||
    BETTER_AUTH_VERSIONS[0];

  const existingOrg = isPlainObject(existing?.data?.organization)
    ? existing.data.organization
    : undefined;
  const existingRbac = isPlainObject(existing?.data?.rbac)
    ? existing.data.rbac
    : undefined;
  const existingSession = isPlainObject(existing?.data?.session)
    ? existing.data.session
    : undefined;
  const existingSecondaryStorage = isPlainObject(existing?.data?.secondaryStorage)
    ? existing.data.secondaryStorage
    : undefined;
  const existingJwtConfig = isPlainObject(existing?.data?.jwtConfig)
    ? existing.data.jwtConfig
    : undefined;
  const existingRevocationCheck = isPlainObject(existing?.data?.revocationCheck)
    ? existing.data.revocationCheck
    : undefined;

  const mergedOrganization =
    input.organization || existingOrg
      ? {
          ...(existingOrg || {}),
          ...(input.organization || {}),
          ...(input.organization?.invitationsConfig || isPlainObject(existingOrg?.invitationsConfig)
            ? {
                invitationsConfig: {
                  ...(isPlainObject(existingOrg?.invitationsConfig)
                    ? existingOrg.invitationsConfig
                    : {}),
                  ...(input.organization?.invitationsConfig || {}),
                },
              }
            : {}),
        }
      : undefined;
  const mergedRbac =
    input.rbac || existingRbac
      ? { ...(existingRbac || {}), ...(input.rbac || {}) }
      : undefined;
  const mergedSession =
    input.session || existingSession
      ? {
          ...(existingSession || {}),
          ...(input.session || {}),
          ...(input.session?.cookieCache || isPlainObject(existingSession?.cookieCache)
            ? {
                cookieCache: {
                  ...(isPlainObject(existingSession?.cookieCache)
                    ? existingSession.cookieCache
                    : {}),
                  ...(input.session?.cookieCache || {}),
                },
              }
            : {}),
        }
      : undefined;

  const built = buildAuthData({
    label: input.label ?? readOptionalString(existing?.data, "label"),
    description: input.description ?? readOptionalString(existing?.data, "description"),
    framework: matchedFramework.value,
    version: matchedVersion.value,
    plugins: pluginList,
    databaseId,
    dbAdapter: input.dbAdapter || readOptionalString(existing?.data, "dbAdapter") || "drizzle",
    tableMappings,
    providers: providersObj,
    organization: mergedOrganization,
    rbac: mergedRbac,
    redirects: resolvedRedirects,
    serviceAuthStrategy:
      input.serviceAuthStrategy ||
      (readOptionalString(existing?.data, "serviceAuthStrategy") as
        | "auto"
        | "jwks"
        | "db"
        | "http"
        | undefined) ||
      "auto",
    trustedOrigins:
      input.trustedOrigins ??
      (Array.isArray(existing?.data?.trustedOrigins)
        ? existing.data.trustedOrigins.filter((o): o is string => typeof o === "string")
        : undefined),
  });

  const extraAuthConfig: Record<string, unknown> = {
    ...(mergedSession ? { session: mergedSession } : {}),
    ...(input.secondaryStorage || existingSecondaryStorage
      ? {
          secondaryStorage: {
            ...(existingSecondaryStorage || {}),
            ...(input.secondaryStorage || {}),
          },
        }
      : {}),
    ...(input.jwtConfig || existingJwtConfig
      ? {
          jwtConfig: {
            ...(existingJwtConfig || {}),
            ...(input.jwtConfig || {}),
          },
        }
      : {}),
    ...(input.revocationCheck || existingRevocationCheck
      ? {
          revocationCheck: {
            ...(existingRevocationCheck || {}),
            ...(input.revocationCheck || {}),
          },
        }
      : {}),
    ...(input.hooks !== undefined
      ? { hooks: input.hooks }
      : Array.isArray(existing?.data?.hooks)
        ? { hooks: existing.data.hooks }
        : {}),
    ...(input.additionalUserTables !== undefined
      ? { additionalUserTables: input.additionalUserTables }
      : {}),
    ...(input.additionalTables !== undefined
      ? { additionalTables: input.additionalTables }
      : {}),
  };

  const mergedData = existing
    ? {
        ...existing.data,
        ...built,
        ...(providersObj ? { providers: providersObj } : { providers: existing.data?.providers ?? built.providers }),
        ...extraAuthConfig,
        framework: matchedFramework.value,
        provider: matchedFramework.label,
        version: matchedVersion.value,
      }
    : {
        ...built,
        ...extraAuthConfig,
      };
  const schemaCheck = safeParseAuthoritativeNodeData("auth", mergedData, authDataSchema);
  if (!schemaCheck.success) {
    return JSON.stringify({
      ok: false,
      error: "invalid_auth_schema",
      message: `AuthNode data failed schema validation: ${schemaCheck.error.issues
        .map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
        .join("; ")}`,
    });
  }
  const position =
    existing?.position ||
    computeNextTierPosition(nodes, "auth", {
      anchorNodeId: input.webAppNodeId,
      offsetX: -380,
    });

  await convexUpsertNode(convex, projectId, nodeId, "auth", position, mergedData);

  const targetWebAppId =
    input.webAppNodeId || nodes.find((n) => n.type === "webApp")?.id;
  let wireNote = "";
  if (targetWebAppId) {
    const alreadyWired = edges.some(
      (e) =>
        (e.source === nodeId && e.target === targetWebAppId) ||
        (e.target === nodeId && e.source === targetWebAppId),
    );
    if (!alreadyWired) {
      const res = await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: nodeId,
        targetNodeId: targetWebAppId,
        sourceHandle: "auth-out",
        targetHandle: "auth-in",
      });
      wireNote = ` ${res.message}`;
    }
  }

  const emailAuthReqs = detectEmailAuthRequirements(mergedData);
  let emailNodeId: string | undefined;
  if (emailAuthReqs.needsEmailNode) {
    const existingEmail = nodes.find((n) => n.type === "email");
    emailNodeId = existingEmail?.id || generateCanvasId("email");
    if (!existingEmail) {
      const emailData = buildEmailData({
        authFlows: {
          magicLink: emailAuthReqs.hasMagicLink,
          verification: emailAuthReqs.hasEmailVerification,
          orgInvitation: emailAuthReqs.hasOrgInvitations,
          passwordReset: true,
        },
      });
      const emailPos = computeNextTierPosition(nodes, "email", {
        anchorNodeId: nodeId,
        offsetX: -320,
      });
      await convexUpsertNode(convex, projectId, emailNodeId, "email", emailPos, emailData);
      wireNote += ` Provisioned Resend Email node "${emailData.label}" (id=${emailNodeId}).`;
    }

    const alreadyWiredEmail = edges.some(
      (e) =>
        (e.source === emailNodeId && e.target === nodeId) ||
        (e.target === emailNodeId && e.source === nodeId),
    );
    if (!alreadyWiredEmail) {
      const emailWireRes = await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: emailNodeId,
        targetNodeId: nodeId,
        sourceHandle: "injects-plugin-out",
        targetHandle: "email-plugin-in",
      });
      wireNote += ` ${emailWireRes.message}`;
    }
  }

  return JSON.stringify({
    ok: true,
    nodeId,
    ...(emailNodeId ? { emailNodeId } : {}),
    databaseId,
    tableMappings,
    redirects: resolvedRedirects,
    outHandle: "auth-out",
    message: `${existing ? "Updated" : "Created"} AuthNode "${built.label}" (id=${nodeId}, framework=${built.framework}, provider=${built.provider}, version=${built.version}).${wireNote}`,
  });
  });
}

export const upsertAuthNodeTool = tool(runUpsertAuth, {
  name: "upsert_auth_node",
  description:
    "Create or update a BetterAuth v1.6 AuthNode matching all AuthConfig sections: providers (emailPassword + password security/rateLimit, OAuth, magicLink, passkey, twoFactor, accountLinking), redirects & trustedOrigins, session (lifetime, cookieCache, token claims), Redis secondaryStorage, jwtConfig, serviceAuthStrategy, revocationCheck, RBAC, organizations & invitationsConfig, plugins, lifecycle hooks, and canonical SchemaView tables/FKs.",
  schema: authInputSchema,
});

export const configureAuthTool = tool(runUpsertAuth, {
  name: "configure_auth",
  description:
    "High-level coordinator to configure BetterAuth v1.6 authentication across all AuthConfig sections: providers/password rules/accountLinking, global RBAC, organizations/teams/invitationsConfig, session claims/cookieCache/Redis secondaryStorage/JWKS jwtConfig/revocationCheck, lifecycle hooks, all 8 redirect routes, trustedOrigins, plugins, and canonical SchemaView tables + FKs.",
  schema: authInputSchema,
});

export const upsertPaymentsNodeTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);

    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId && n.type === "payments")
      : undefined;
    const nodeId = existing?.id || generateCanvasId("payments");

    const existingData = existing?.data as Record<string, unknown> | undefined;
    const built = buildPaymentsData({
      label: input.label ?? (typeof existingData?.label === "string" ? existingData.label : undefined),
      description:
        input.description ??
        (typeof existingData?.description === "string" ? existingData.description : undefined),
      integrationMode:
        input.integrationMode ??
        (typeof existingData?.integrationMode === "string"
          ? (existingData.integrationMode as NonNullable<typeof input.integrationMode>)
          : undefined),
      successUrl:
        input.successUrl ??
        (typeof existingData?.successUrl === "string" ? existingData.successUrl : undefined),
      gracePeriodDays:
        input.gracePeriodDays ??
        (typeof existingData?.gracePeriodDays === "number" ? existingData.gracePeriodDays : undefined),
      capabilities: deepMergePlainObjects(
        isPlainObject(existingData?.capabilities) ? existingData.capabilities : undefined,
        input.capabilities as Record<string, unknown> | undefined,
      ) as typeof input.capabilities,
      creditsConfig: deepMergePlainObjects(
        isPlainObject(existingData?.creditsConfig) ? existingData.creditsConfig : undefined,
        input.creditsConfig as Record<string, unknown> | undefined,
      ) as typeof input.creditsConfig,
      meters: input.meters ?? (existingData?.meters as typeof input.meters),
      plans: input.plans ?? (existingData?.plans as typeof input.plans),
    });
    const position =
      existing?.position ||
      computeNextTierPosition(nodes, "payments", {
        anchorNodeId: input.authNodeId,
        offsetX: -320,
      });

    await convexUpsertNode(
      convex,
      projectId,
      nodeId,
      "payments",
      position,
      existing
        ? deepMergePlainObjects(existingData, built as unknown as Record<string, unknown>)
        : built,
    );

    let wireNote = "";
    if (input.authNodeId) {
      const existsEdge = edges.some(
        (e) => e.source === nodeId && e.target === input.authNodeId,
      );
      if (!existsEdge) {
        const res = await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: nodeId,
          targetNodeId: input.authNodeId,
          sourceHandle: "injects-plugin-out",
          targetHandle: "payments-plugin-in",
        });
        wireNote = ` ${res.message}`;
      }
    }

    return JSON.stringify({
      ok: true,
      nodeId,
      outHandle: "injects-plugin-out",
      message: `${existing ? "Updated" : "Created"} Creem Payments node "${built.label}" (id=${nodeId}).${wireNote}`,
    });
  },
  {
    name: "upsert_payments_node",
    description:
      "Create or update a Creem.io Payments node with subscription plans and optionally wire `injects-plugin-out` -> `payments-plugin-in` onto an AuthNode.",
    schema: z.object({
      nodeId: z.string().optional(),
      label: z.string().optional(),
      description: z.string().optional(),
      authNodeId: z.string().optional(),
      integrationMode: z.enum(["better_auth_plugin", "standalone_sdk"]).optional(),
      successUrl: z.string().optional(),
      gracePeriodDays: z.number().optional(),
      capabilities: z
        .object({
          portal: z.boolean().optional(),
          subscriptionManagement: z.boolean().optional(),
          discounts: z.boolean().optional(),
          transactions: z.boolean().optional(),
          licenses: z.boolean().optional(),
          credits: z.boolean().optional(),
          meters: z.boolean().optional(),
        })
        .optional(),
      creditsConfig: z
        .object({
          unitLabel: z.string().optional(),
          autoGrantOnRenewal: z.boolean().optional(),
        })
        .optional(),
      meters: z
        .array(
          z.object({
            id: z.string().optional(),
            name: z.string(),
            eventName: z.string(),
            aggregation: z.enum(["count", "sum", "max"]).default("count"),
            unitLabel: z.string().optional(),
          }),
        )
        .optional(),
      plans: z
        .array(
          z.object({
            id: z.string().optional(),
            name: z.string(),
            price: z.string(),
            billingType: z.enum(["recurring", "onetime"]).optional(),
            interval: z.enum(["monthly", "quarterly", "semiannual", "yearly", "once"]).default("monthly"),
            creemProductId: z.string().optional(),
            trialDays: z.number().optional(),
            creditsGranted: z.number().optional(),
            seatBased: z.boolean().optional(),
            features: z.array(z.string()).optional(),
          }),
        )
        .optional(),
    }),
  },
);

export const upsertEmailNodeTool = tool(
  async (input, config) => {
    const { convex, projectId } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);
    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId)
      : nodes.find((n) => n.type === "email");
    const nodeId = existing?.id || generateCanvasId("email");

    const existingData = existing?.data as Record<string, unknown> | undefined;
    const built = buildEmailData({
      label: input.label ?? (typeof existingData?.label === "string" ? existingData.label : undefined),
      description:
        input.description ??
        (typeof existingData?.description === "string" ? existingData.description : undefined),
      defaultFromEmail:
        input.defaultFromEmail ??
        (typeof existingData?.defaultFromEmail === "string"
          ? existingData.defaultFromEmail
          : undefined),
      replyTo:
        input.replyTo ??
        (typeof existingData?.replyTo === "string" ? existingData.replyTo : undefined),
      receivingDomain:
        input.receivingDomain ??
        (typeof existingData?.receivingDomain === "string"
          ? existingData.receivingDomain
          : undefined),
      addresses: input.addresses ?? (existingData?.addresses as typeof input.addresses),
      capabilities: deepMergePlainObjects(
        isPlainObject(existingData?.capabilities) ? existingData.capabilities : undefined,
        input.capabilities as Record<string, unknown> | undefined,
      ) as typeof input.capabilities,
      templates: input.templates ?? (existingData?.templates as typeof input.templates),
    });
    const position =
      existing?.position ||
      computeNextTierPosition(nodes, "email", {
        anchorNodeId: input.authNodeId,
        offsetX: -320,
      });

    await convexUpsertNode(
      convex,
      projectId,
      nodeId,
      "email",
      position,
      existing
        ? deepMergePlainObjects(existingData, built as unknown as Record<string, unknown>)
        : built,
    );

    let wireNote = "";
    const targetAuthNode = input.authNodeId
      ? nodes.find((n) => n.id === input.authNodeId && n.type === "auth")
      : nodes.find(
          (n) =>
            n.type === "auth" &&
            detectEmailAuthRequirements(n.data).needsEmailNode,
        );
    const targetAuthId = input.authNodeId || targetAuthNode?.id;
    if (targetAuthId) {
      const existsEdge = edges.some(
        (e) =>
          (e.source === nodeId && e.target === targetAuthId) ||
          (e.target === nodeId && e.source === targetAuthId),
      );
      if (!existsEdge) {
        const res = await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: nodeId,
          targetNodeId: targetAuthId,
          sourceHandle: "injects-plugin-out",
          targetHandle: "email-plugin-in",
        });
        wireNote = ` ${res.message}`;
      }
    }

    return JSON.stringify({
      ok: true,
      nodeId,
      handles: ["email-in", "injects-plugin-out", "email-received-out"],
      message: `${existing ? "Updated" : "Created"} Resend Email & Mailbox node "${built.label}" (id=${nodeId}).${wireNote}`,
    });
  },
  {
    name: "upsert_email_node",
    description:
      "Create or update a Resend Email & Mailbox node (outbound transactional/batch, inbound email.received webhooks, and mailbox DB/APIs) and optionally wire `injects-plugin-out` -> `email-plugin-in` onto an AuthNode.",
    schema: z.object({
      nodeId: z.string().optional(),
      label: z.string().optional(),
      description: z.string().optional(),
      authNodeId: z.string().optional(),
      defaultFromEmail: z.string().optional(),
      replyTo: z.string().optional(),
      receivingDomain: z.string().optional(),
      addresses: z.array(z.string()).optional(),
      capabilities: z
        .object({
          transactional: z.boolean().optional(),
          batch: z.boolean().optional(),
          reactEmail: z.boolean().optional(),
          webhooks: z.boolean().optional(),
          receiving: z.boolean().optional(),
          mailbox: z.boolean().optional(),
          attachments: z.boolean().optional(),
          domains: z.boolean().optional(),
        })
        .optional(),
      templates: z
        .array(
          z.object({
            id: z.string().optional(),
            name: z.string(),
            subject: z.string(),
            mode: z.enum(["html", "react"]).optional(),
            html: z.string().optional(),
            text: z.string().optional(),
          }),
        )
        .optional(),
    }),
  },
);
