import {
  accountLinkingPolicySchema,
  additionalAuthTableConfigSchema,
  authHookConfigSchema,
  authRevocationCheckSchema,
  betterAuthJwtConfigSchema,
  betterAuthSecondaryStorageSchema,
  customTypeItemSchema,
  databaseDataSchema,
  DEFAULT_AUTH_FRAMEWORK,
  DEFAULT_BETTER_AUTH_VERSION,
  emailCapabilitiesSchema,
  emailPasswordConfigSchema,
  emailTemplateConfigSchema,
  entityColumnSchema,
  entityDataSchema,
  kafkaDataSchema,
  orgInvitationsConfigSchema,
  paymentsCapabilitiesSchema,
  paymentsPlanConfigSchema,
  pipelineStepInputBindingSchema,
  rbacConfigSchema,
  redisCacheDataSchema,
  sessionConfigSchema,
  storageDataSchema,
  targetedCanvasElementsInputSchema,
  typesNodeDataSchema,
  vectorDbRefDataSchema,
} from "@workspace/canvas";
import { z } from "zod";
import { sliceAuthAndWebAppContext, sliceBackendContext, sliceSchemaContext } from "./canvasSlice";
import {
  extractAnchorDetails,
  findEndpointOnCanvas,
  findNodeByIdOrName,
  hasNonEmptyArrayProp,
  hasNonEmptyStringProp,
  hasObjectProp,
  invokeSemanticGenerator,
} from "./generatorRuntime";
import {
  getNodeDetailsSchema,
  queryCanvasNodesSchema,
  traverseCanvasGraphSchema,
  webPageSliceQuerySchema,
} from "../canvasQuery";
import { dbOperationInputSchema } from "../databases";
import { defineActionGenerator, type ActionBodyGenerator } from "./types";
import { safeParseAuthoritativeNodeData } from "../convexSchemaAdapter";

// ─── 1. inspect_canvas_graph ──────────────────────────────────────────────────

const inspectIntentSchema = z
  .object({
    nodeIds: z.array(z.string()).optional(),
    endpointRefs: z
      .array(z.object({ nodeId: z.string(), endpointId: z.string() }))
      .optional(),
    eventRefs: z
      .array(z.object({ nodeId: z.string(), eventId: z.string() }))
      .optional(),
    testCaseIds: z.array(z.string()).optional(),
    identityProviderRefs: z
      .array(z.object({ nodeId: z.string(), providerId: z.string() }))
      .optional(),
    includeConnectedEdges: z.boolean().optional(),
    intent: z.string().optional().describe("What part of the canvas to inspect"),
  })
  .passthrough();

export const inspectCanvasGraphGenerator = defineActionGenerator({
  toolName: "inspect_canvas_graph",
  intentSchema: inspectIntentSchema,
  outputSchema: targetedCanvasElementsInputSchema,
  hasRequiredStructure: () => true,
  generate: async ({ intentArgs, nodes, endpoints, llm, config, state, snapshot, edges, events }) => {
    const hasExplicitFilter = Boolean(
      intentArgs.nodeIds?.length ||
        intentArgs.endpointRefs?.length ||
        intentArgs.eventRefs?.length ||
        intentArgs.testCaseIds?.length ||
        intentArgs.identityProviderRefs?.length,
    );
    if (hasExplicitFilter || !intentArgs.intent) {
      return {
        ...(intentArgs.nodeIds ? { nodeIds: intentArgs.nodeIds } : {}),
        ...(intentArgs.endpointRefs ? { endpointRefs: intentArgs.endpointRefs } : {}),
        ...(intentArgs.eventRefs ? { eventRefs: intentArgs.eventRefs } : {}),
        ...(intentArgs.testCaseIds ? { testCaseIds: intentArgs.testCaseIds } : {}),
        ...(intentArgs.identityProviderRefs
          ? { identityProviderRefs: intentArgs.identityProviderRefs }
          : {}),
        ...(intentArgs.includeConnectedEdges !== undefined
          ? { includeConnectedEdges: intentArgs.includeConnectedEdges }
          : {}),
      };
    }

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "inspect_canvas_graph",
      semanticSchema: targetedCanvasElementsInputSchema,
      systemPrompt:
        "Select targeted nodeIds/endpointRefs to inspect based on the intent, or return {} to inspect the whole canvas.",
      userPrompt: `${extractAnchorDetails({ toolName: "inspect_canvas_graph", state, snapshot, nodes, edges, endpoints, events }, intentArgs)}\n\n${sliceBackendContext(nodes, endpoints)}`,
      config,
    });
    return semantic ?? {};
  },
});

// ─── 2. upsert_database_and_entity ────────────────────────────────────────────

const dbEntityColSchema = entityColumnSchema.pick({
  name: true,
  type: true,
  isPrimaryKey: true,
  isForeignKey: true,
  isNotNull: true,
  isUnique: true,
  references: true,
});

const dbEntityItemSchema = z.object({
  nodeId: z.string().optional(),
  label: z.string(),
  tableName: z.string().optional(),
  description: z.string().optional(),
  dbType: z.enum(["relational", "vector", "document", "key-value"]).optional(),
  columns: z.array(dbEntityColSchema).optional(),
  indexes: z
    .array(z.object({ name: z.string(), columns: z.string(), isUnique: z.boolean().optional() }))
    .optional(),
  embeddingModel: z.string().optional(),
  dimensions: z.number().optional(),
  metric: z.enum(["Cosine", "Dot Product", "Euclidean"]).optional(),
});

const upsertDbOutputSchema = z.object({
  databaseNodeId: z.string().optional(),
  databaseLabel: z.string().optional(),
  dbEngine: z
    .enum(["sqlite", "postgres", "mysql", "mongodb", "pinecone", "qdrant", "convex"])
    .optional(),
  entities: z.array(dbEntityItemSchema).default([]),
});

const upsertDbIntentSchema = z
  .object({
    databaseNodeId: z.string().optional(),
    databaseLabel: z.string().optional(),
    dbEngine: z
      .enum(["sqlite", "postgres", "mysql", "mongodb", "pinecone", "qdrant", "convex"])
      .optional(),
    tableNames: z.array(z.string()).optional().describe("Entity/table names to create or update"),
    intent: z.string().optional().describe("Tables, columns, FKs, and indexes to create/update"),
  })
  .passthrough();

export const upsertDatabaseAndEntityGenerator = defineActionGenerator({
  toolName: "upsert_database_and_entity",
  intentSchema: upsertDbIntentSchema,
  outputSchema: upsertDbOutputSchema,
  hasRequiredStructure: (raw) => hasNonEmptyArrayProp(raw, "entities"),
  generate: async (ctx) => {
    const { intentArgs, nodes, llm, config } = ctx;
    const existingDb =
      findNodeByIdOrName(nodes, "database", intentArgs.databaseNodeId, intentArgs.databaseLabel) ??
      nodes.find((n) => {
        if (n.type !== "database") return false;
        const parsed = safeParseAuthoritativeNodeData("database", n.data, databaseDataSchema);
        return !parsed.success || parsed.data.dbEngine !== "redis";
      });
    const parsedDb = existingDb
      ? safeParseAuthoritativeNodeData("database", existingDb.data, databaseDataSchema)
      : undefined;
    const defaultEngine =
      intentArgs.dbEngine ??
      (parsedDb?.success &&
      (parsedDb.data.dbEngine === "sqlite" ||
        parsedDb.data.dbEngine === "postgres" ||
        parsedDb.data.dbEngine === "mysql" ||
        parsedDb.data.dbEngine === "mongodb" ||
        parsedDb.data.dbEngine === "pinecone" ||
        parsedDb.data.dbEngine === "qdrant" ||
        parsedDb.data.dbEngine === "convex")
        ? parsedDb.data.dbEngine
        : "postgres");

    const semanticSchema = z.object({
      databaseLabel: z.string().optional(),
      entities: z.array(dbEntityItemSchema).min(1),
    });

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_database_and_entity",
      semanticSchema,
      systemPrompt:
        "Design the SchemaView entities (tables, columns with PK/FK/unique/notNull, and indexes). Never set isNotNull=true on createdAt/updatedAt. Point auth FKs to user.id.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceSchemaContext(nodes)}`,
      config,
    });

    const fallbackEntities = (intentArgs.tableNames ?? []).map((name) => {
      const matched = findNodeByIdOrName(nodes, "entity", undefined, name);
      const parsedEnt = matched
        ? safeParseAuthoritativeNodeData("entity", matched.data, entityDataSchema)
        : undefined;
      return {
        ...(matched ? { nodeId: matched.id } : {}),
        label: name,
        tableName: name.toLowerCase(),
        columns: parsedEnt?.success
          ? parsedEnt.data.columns.map((c) => ({
              name: c.name,
              type: c.type,
              isPrimaryKey: c.isPrimaryKey,
              isForeignKey: c.isForeignKey,
              isNotNull: c.isNotNull,
              isUnique: c.isUnique,
            }))
          : [
              { name: "id", type: "uuid", isPrimaryKey: true, isNotNull: true },
              { name: "createdAt", type: "timestamp" },
            ],
      };
    });

    const entities = (semantic?.entities ?? fallbackEntities).map((ent) => {
      const matched = findNodeByIdOrName(nodes, "entity", ent.nodeId, ent.tableName ?? ent.label);
      return {
        ...ent,
        ...(matched && !ent.nodeId ? { nodeId: matched.id } : {}),
        tableName: ent.tableName ?? ent.label.toLowerCase().replace(/\s+/g, "_"),
      };
    });

    return {
      ...(existingDb ? { databaseNodeId: existingDb.id } : {}),
      databaseLabel:
        semantic?.databaseLabel ??
        intentArgs.databaseLabel ??
        (parsedDb?.success ? parsedDb.data.label : "Primary PostgreSQL DB"),
      dbEngine: defaultEngine,
      entities,
    };
  },
});

// ─── 3. upsert_redis_instance_and_schema ──────────────────────────────────────

const upsertRedisOutputSchema = z.object({
  redisInstanceNodeId: z.string().optional(),
  instanceLabel: z.string().optional(),
  schemaNodeId: z.string().optional(),
  schemaLabel: z.string(),
  redisDataStructure: z
    .enum(["hash", "string", "json", "set", "list", "zset", "geo", "stream"])
    .optional(),
  keyTemplate: z.string().optional(),
  columns: z.array(z.object({ name: z.string(), type: z.string() })).optional(),
});

const upsertRedisIntentSchema = z
  .object({
    redisInstanceNodeId: z.string().optional(),
    instanceLabel: z.string().optional(),
    schemaNodeId: z.string().optional(),
    schemaLabel: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertRedisInstanceAndSchemaGenerator = defineActionGenerator({
  toolName: "upsert_redis_instance_and_schema",
  intentSchema: upsertRedisIntentSchema,
  outputSchema: upsertRedisOutputSchema,
  hasRequiredStructure: (raw) => hasNonEmptyStringProp(raw, "schemaLabel"),
  generate: async (ctx) => {
    const { intentArgs, nodes, llm, config } = ctx;
    const existingInst =
      findNodeByIdOrName(nodes, "redis_instance", intentArgs.redisInstanceNodeId, intentArgs.instanceLabel) ??
      nodes.find((n) => n.type === "redis_instance");
    const existingSchema = findNodeByIdOrName(
      nodes,
      "redis_schema",
      intentArgs.schemaNodeId,
      intentArgs.schemaLabel,
    );

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_redis_instance_and_schema",
      semanticSchema: z.object({
        schemaLabel: z.string(),
        redisDataStructure: z
          .enum(["hash", "string", "json", "set", "list", "zset", "geo", "stream"])
          .default("hash"),
        keyTemplate: z.string(),
        columns: z.array(z.object({ name: z.string(), type: z.string() })).min(1),
      }),
      systemPrompt: "Design the Redis schema structure, keyTemplate, and typed fields.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceSchemaContext(nodes)}`,
      config,
    });

    const schemaLabel = semantic?.schemaLabel ?? intentArgs.schemaLabel ?? "SessionCache";
    return {
      ...(existingInst ? { redisInstanceNodeId: existingInst.id } : {}),
      instanceLabel: intentArgs.instanceLabel ?? "Redis Cache Instance",
      ...(existingSchema ? { schemaNodeId: existingSchema.id } : {}),
      schemaLabel,
      redisDataStructure: semantic?.redisDataStructure ?? "hash",
      keyTemplate: semantic?.keyTemplate ?? `${schemaLabel.toLowerCase()}:{id}`,
      columns: semantic?.columns ?? [{ name: "value", type: "string" }],
    };
  },
});

// ─── 4. upsert_types_node ─────────────────────────────────────────────────────

const typesItemSchema = customTypeItemSchema
  .pick({ name: true, enumValues: true })
  .extend({
    id: z.string().optional(),
    kind: z.enum(["interface", "type", "enum"]).default("interface"),
    fields: z
      .array(
        z.object({
          name: z.string(),
          type: z.string(),
          required: z.boolean().optional(),
          isArray: z.boolean().optional(),
        }),
      )
      .optional(),
    rawDefinition: z.string().optional(),
  });

const upsertTypesOutputSchema = z.object({
  nodeId: z.string().optional(),
  label: z.string(),
  description: z.string().optional(),
  scope: z.enum(["global", "local"]).default("global"),
  targetServiceId: z.string().optional(),
  targetWebAppId: z.string().optional(),
  definitionMode: z.enum(["visual", "raw"]).optional(),
  rawTypeScript: z.string().optional(),
  types: z.array(typesItemSchema).optional(),
});

const upsertTypesIntentSchema = z
  .object({
    nodeId: z.string().optional(),
    label: z.string().optional(),
    scope: z.enum(["global", "local"]).optional(),
    targetServiceId: z.string().optional(),
    targetWebAppId: z.string().optional(),
    typeNames: z.array(z.string()).optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertTypesNodeGenerator = defineActionGenerator({
  toolName: "upsert_types_node",
  intentSchema: upsertTypesIntentSchema,
  outputSchema: upsertTypesOutputSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "label") &&
    (hasNonEmptyArrayProp(raw, "types") || hasNonEmptyStringProp(raw, "rawTypeScript")),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const scope = intentArgs.scope ?? "global";
    const existingTypesNode =
      findNodeByIdOrName(nodes, "types", intentArgs.nodeId, intentArgs.label) ??
      (scope === "global"
        ? nodes.find((n) => {
            if (n.type !== "types") return false;
            const parsed = safeParseAuthoritativeNodeData("types", n.data, typesNodeDataSchema);
            return parsed.success && !parsed.data.isPackageNode && n.id !== "types-entity-schemas";
          })
        : undefined);
    const parsedExisting = existingTypesNode
      ? safeParseAuthoritativeNodeData("types", existingTypesNode.data, typesNodeDataSchema)
      : undefined;

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_types_node",
      semanticSchema: z.object({
        label: z.string().optional(),
        description: z.string().optional(),
        types: z.array(typesItemSchema).min(1),
      }),
      systemPrompt:
        "Generate clean PascalCase TypeScript interfaces, type aliases, or enums for the requested DTOs/UI types.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceSchemaContext(nodes)}\n${sliceBackendContext(nodes, endpoints)}`,
      config,
    });

    return {
      ...(existingTypesNode ? { nodeId: existingTypesNode.id } : {}),
      label:
        semantic?.label ??
        intentArgs.label ??
        ((parsedExisting?.success ? parsedExisting.data.label : undefined) || "Shared Types"),
      ...(semantic?.description ? { description: semantic.description } : {}),
      scope,
      ...(intentArgs.targetServiceId ? { targetServiceId: intentArgs.targetServiceId } : {}),
      ...(intentArgs.targetWebAppId ? { targetWebAppId: intentArgs.targetWebAppId } : {}),
      definitionMode: "visual" as const,
      types:
        semantic?.types ??
        (intentArgs.typeNames ?? ["SharedDto"]).map((name) => ({
          name,
          kind: "interface" as const,
          fields: [{ name: "id", type: "string", required: true }],
        })),
    };
  },
});

// ─── 5 & 6. configure_auth & upsert_auth_node ─────────────────────────────────

const authRedirectsSchema = z
  .object({
    signInPageUrl: z.string().optional(),
    signUpPageUrl: z.string().optional(),
    signInRedirectUrl: z.string().optional(),
    signOutRedirectUrl: z.string().optional(),
    unauthorizedUrl: z.string().optional(),
    callbackUrl: z.string().optional(),
    pricingPageUrl: z.string().optional(),
    errorPageUrl: z.string().optional(),
  })
  .optional();

const authOutputSchema = z.object({
  nodeId: z.string().optional(),
  label: z.string().optional(),
  description: z.string().optional(),
  webAppNodeId: z.string().optional(),
  framework: z.string().optional(),
  version: z.string().optional(),
  plugins: z.array(z.string()).optional(),
  databaseId: z.string().optional(),
  dbAdapter: z.string().optional(),
  additionalUserTables: z.array(additionalAuthTableConfigSchema).optional(),
  additionalTables: z.array(additionalAuthTableConfigSchema).optional(),
  emailPasswordEnabled: z.boolean().optional(),
  emailPasswordRequireVerification: z.boolean().optional(),
  emailPassword: emailPasswordConfigSchema.partial().optional(),
  oauthProviders: z.array(z.string()).optional(),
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

const authIntentSchema = z
  .object({
    nodeId: z.string().optional(),
    webAppNodeId: z.string().optional(),
    label: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

function makeAuthGenerator(toolName: "configure_auth" | "upsert_auth_node"): ActionBodyGenerator {
  return defineActionGenerator({
    toolName,
    intentSchema: authIntentSchema,
    outputSchema: authOutputSchema,
    hasRequiredStructure: (raw) =>
      hasNonEmptyStringProp(raw, "framework") ||
      hasNonEmptyArrayProp(raw, "plugins") ||
      hasNonEmptyArrayProp(raw, "oauthProviders") ||
      hasObjectProp(raw, "session") ||
      hasObjectProp(raw, "rbac") ||
      hasObjectProp(raw, "organization") ||
      hasNonEmptyArrayProp(raw, "hooks"),
    generate: async (ctx) => {
      const { intentArgs, nodes, llm, config } = ctx;
      const existingAuth =
        findNodeByIdOrName(nodes, "auth", intentArgs.nodeId, intentArgs.label) ??
        nodes.find((n) => n.type === "auth");
      const existingWebApp =
        findNodeByIdOrName(nodes, "webApp", intentArgs.webAppNodeId) ??
        nodes.find((n) => n.type === "webApp");
      const existingDb = nodes.find((n) => n.type === "database");

      const semantic = await invokeSemanticGenerator({
        llm,
        toolName,
        semanticSchema: authOutputSchema.omit({ nodeId: true, webAppNodeId: true, databaseId: true }),
        systemPrompt:
          "Configure BetterAuth v1.6 settings matching AuthConfig sections: plugins, emailPassword (enabled, requireVerification, password rules/rateLimit), oauthProviders, magicLink, passkey, twoFactor, accountLinking, rbac, organization (and invitationsConfig), session (lifetime, cookieCache, claims), secondaryStorage (Redis), jwtConfig, serviceAuthStrategy, revocationCheck, trustedOrigins, redirects, and hooks[].",
        userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceAuthAndWebAppContext(nodes)}\n\n${sliceSchemaContext(nodes)}`,
        config,
      });

      return {
        ...(existingAuth ? { nodeId: existingAuth.id } : {}),
        ...(existingWebApp ? { webAppNodeId: existingWebApp.id } : {}),
        ...(existingDb ? { databaseId: existingDb.id } : {}),
        ...(!existingAuth
          ? {
              framework: DEFAULT_AUTH_FRAMEWORK,
              version: DEFAULT_BETTER_AUTH_VERSION,
              dbAdapter: "drizzle",
              autoProvisionAuthTables: true,
              emailPasswordEnabled: true,
            }
          : {}),
        ...semantic,
        label:
          semantic?.label ??
          intentArgs.label ??
          (typeof existingAuth?.data?.label === "string" ? existingAuth.data.label : undefined) ??
          "BetterAuth",
      };
    },
  });
}

export const configureAuthGenerator = makeAuthGenerator("configure_auth");
export const upsertAuthNodeGenerator = makeAuthGenerator("upsert_auth_node");

// ─── 7. upsert_payments_node ──────────────────────────────────────────────────

const paymentsOutputSchema = z.object({
  nodeId: z.string().optional(),
  label: z.string().optional(),
  description: z.string().optional(),
  authNodeId: z.string().optional(),
  integrationMode: z.enum(["better_auth_plugin", "standalone_sdk"]).optional(),
  successUrl: z.string().optional(),
  gracePeriodDays: z.number().optional(),
  capabilities: paymentsCapabilitiesSchema.optional(),
  plans: z
    .array(
      paymentsPlanConfigSchema
        .pick({
          name: true,
          price: true,
          billingType: true,
          features: true,
        })
        .extend({
          id: z.string().optional(),
          interval: z.enum(["monthly", "quarterly", "semiannual", "yearly", "once"]).default("monthly"),
        }),
    )
    .optional(),
});

const paymentsIntentSchema = z
  .object({
    nodeId: z.string().optional(),
    authNodeId: z.string().optional(),
    label: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertPaymentsNodeGenerator = defineActionGenerator({
  toolName: "upsert_payments_node",
  intentSchema: paymentsIntentSchema,
  outputSchema: paymentsOutputSchema,
  hasRequiredStructure: (raw) => hasNonEmptyArrayProp(raw, "plans"),
  generate: async (ctx) => {
    const { intentArgs, nodes, llm, config } = ctx;
    const existing =
      findNodeByIdOrName(nodes, "payments", intentArgs.nodeId, intentArgs.label) ??
      nodes.find((n) => n.type === "payments");
    const authNode =
      findNodeByIdOrName(nodes, "auth", intentArgs.authNodeId) ??
      nodes.find((n) => n.type === "auth");

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_payments_node",
      semanticSchema: paymentsOutputSchema.omit({ nodeId: true, authNodeId: true }),
      systemPrompt: "Configure Creem.io subscription plans, capabilities, and integrationMode.",
      userPrompt: extractAnchorDetails(ctx, intentArgs),
      config,
    });

    const integrationMode: "better_auth_plugin" | "standalone_sdk" = authNode
      ? "better_auth_plugin"
      : "standalone_sdk";
    return {
      ...(existing ? { nodeId: existing.id } : {}),
      ...(authNode ? { authNodeId: authNode.id } : {}),
      integrationMode,
      ...semantic,
      label: semantic?.label ?? intentArgs.label ?? "Creem Payments",
      plans: semantic?.plans ?? [
        { name: "Pro", price: "$20", billingType: "recurring", interval: "monthly" },
      ],
    };
  },
});

// ─── 8. upsert_email_node ─────────────────────────────────────────────────────

const emailOutputSchema = z.object({
  nodeId: z.string().optional(),
  label: z.string().optional(),
  description: z.string().optional(),
  authNodeId: z.string().optional(),
  defaultFromEmail: z.string().optional(),
  replyTo: z.string().optional(),
  receivingDomain: z.string().optional(),
  addresses: z.array(z.string()).optional(),
  capabilities: emailCapabilitiesSchema.optional(),
  templates: z
    .array(
      emailTemplateConfigSchema
        .pick({ name: true, subject: true, mode: true, html: true, text: true })
        .extend({ id: z.string().optional() }),
    )
    .optional(),
});

const emailIntentSchema = z
  .object({
    nodeId: z.string().optional(),
    authNodeId: z.string().optional(),
    label: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertEmailNodeGenerator = defineActionGenerator({
  toolName: "upsert_email_node",
  intentSchema: emailIntentSchema,
  outputSchema: emailOutputSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyArrayProp(raw, "templates") || hasNonEmptyStringProp(raw, "defaultFromEmail"),
  generate: async (ctx) => {
    const { intentArgs, nodes, llm, config } = ctx;
    const existing =
      findNodeByIdOrName(nodes, "email", intentArgs.nodeId, intentArgs.label) ??
      nodes.find((n) => n.type === "email");
    const authNode =
      findNodeByIdOrName(nodes, "auth", intentArgs.authNodeId) ??
      nodes.find((n) => n.type === "auth");

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_email_node",
      semanticSchema: emailOutputSchema.omit({ nodeId: true, authNodeId: true }),
      systemPrompt: "Configure Resend email templates, addresses, and capabilities.",
      userPrompt: extractAnchorDetails(ctx, intentArgs),
      config,
    });

    return {
      ...(existing ? { nodeId: existing.id } : {}),
      ...(authNode ? { authNodeId: authNode.id } : {}),
      ...semantic,
      label: semantic?.label ?? intentArgs.label ?? "Resend Email",
    };
  },
});

// ─── 9. upsert_db_ref ─────────────────────────────────────────────────────────

const dbRefOutputSchema = z.object({
  nodeId: z.string().optional(),
  label: z.string().optional(),
  entityNodeId: z.string(),
  databaseId: z.string().optional(),
  wireToService: z
    .object({
      serviceNodeId: z.string(),
      endpointId: z.string(),
      operationName: z.string().optional(),
      inputBindings: z.array(pipelineStepInputBindingSchema).optional(),
    })
    .optional(),
});

const dbRefIntentSchema = z
  .object({
    nodeId: z.string().optional(),
    entityNodeId: z.string().optional(),
    tableName: z.string().optional(),
    serviceNodeId: z.string().optional(),
    endpointId: z.string().optional(),
    method: z.string().optional(),
    route: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertDbRefGenerator = defineActionGenerator({
  toolName: "upsert_db_ref",
  intentSchema: dbRefIntentSchema,
  outputSchema: dbRefOutputSchema,
  hasRequiredStructure: (raw) => hasNonEmptyStringProp(raw, "entityNodeId"),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const matchedEntity = findNodeByIdOrName(
      nodes,
      "entity",
      intentArgs.entityNodeId,
      intentArgs.tableName,
    );
    const matchedEp = findEndpointOnCanvas(endpoints, {
      serviceNodeId: intentArgs.serviceNodeId,
      endpointId: intentArgs.endpointId,
      method: intentArgs.method,
      route: intentArgs.route,
    });

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_db_ref",
      semanticSchema: dbRefOutputSchema,
      systemPrompt:
        "Resolve the exact SchemaView `entityNodeId` and optionally `wireToService` (`serviceNodeId`, `endpointId`, `operationName`, `inputBindings`). Use ONLY IDs present in the context.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceBackendContext(nodes, endpoints, intentArgs.serviceNodeId)}`,
      config,
    });

    const finalEntity =
      findNodeByIdOrName(nodes, "entity", semantic?.entityNodeId ?? matchedEntity?.id, intentArgs.tableName) ??
      matchedEntity ??
      nodes.find((n) => n.type === "entity");
    const parsedEntity = finalEntity
      ? safeParseAuthoritativeNodeData("entity", finalEntity.data, entityDataSchema)
      : undefined;
    const entityLabel = parsedEntity?.success ? parsedEntity.data.label : "Table Ref";
    const databaseId = parsedEntity?.success ? parsedEntity.data.databaseId : undefined;

    const existingRef =
      findNodeByIdOrName(nodes, "db_ref", intentArgs.nodeId) ??
      nodes.find((n) => n.type === "db_ref" && n.data?.tableRef === finalEntity?.id);

    const wireTarget =
      semantic?.wireToService ??
      (matchedEp
        ? { serviceNodeId: matchedEp.nodeId, endpointId: matchedEp.id }
        : undefined);

    return {
      ...(existingRef ? { nodeId: existingRef.id } : {}),
      label: semantic?.label ?? entityLabel,
      entityNodeId: finalEntity?.id ?? semantic?.entityNodeId ?? intentArgs.entityNodeId ?? "",
      ...(databaseId ? { databaseId } : {}),
      ...(wireTarget ? { wireToService: wireTarget } : {}),
    };
  },
});

// ─── 10. upsert_redis_cache_ref ───────────────────────────────────────────────

const redisCacheRefOutputSchema = z.object({
  nodeId: z.string().optional(),
  label: z.string().optional(),
  redisSchemaNodeId: z.string(),
  redisInstanceNodeId: z.string().optional(),
  description: z.string().optional(),
  wireToService: z
    .object({
      serviceNodeId: z.string(),
      endpointId: z.string(),
    })
    .optional(),
});

const redisCacheRefIntentSchema = z
  .object({
    nodeId: z.string().optional(),
    redisSchemaNodeId: z.string().optional(),
    serviceNodeId: z.string().optional(),
    endpointId: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertRedisCacheRefGenerator = defineActionGenerator({
  toolName: "upsert_redis_cache_ref",
  intentSchema: redisCacheRefIntentSchema,
  outputSchema: redisCacheRefOutputSchema,
  hasRequiredStructure: (raw) => hasNonEmptyStringProp(raw, "redisSchemaNodeId"),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const existing = findNodeByIdOrName(nodes, "redis-cache", intentArgs.nodeId);
    const parsedExisting = existing
      ? safeParseAuthoritativeNodeData("redis-cache", existing.data, redisCacheDataSchema)
      : undefined;
    const schemaNode =
      findNodeByIdOrName(nodes, "redis_schema", intentArgs.redisSchemaNodeId) ??
      nodes.find((n) => n.type === "redis_schema");
    const instNode = nodes.find((n) => n.type === "redis_instance");

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_redis_cache_ref",
      semanticSchema: redisCacheRefOutputSchema,
      systemPrompt: "Select the target `redisSchemaNodeId` and optional `wireToService` endpoint.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceSchemaContext(nodes)}\n${sliceBackendContext(nodes, endpoints)}`,
      config,
    });

    return {
      ...(existing ? { nodeId: existing.id } : {}),
      label:
        semantic?.label ??
        (parsedExisting?.success ? parsedExisting.data.label : undefined) ??
        "Redis Cache",
      redisSchemaNodeId:
        semantic?.redisSchemaNodeId ?? schemaNode?.id ?? intentArgs.redisSchemaNodeId ?? "",
      ...(semantic?.redisInstanceNodeId || instNode?.id
        ? { redisInstanceNodeId: semantic?.redisInstanceNodeId ?? instNode?.id }
        : {}),
      ...(semantic?.description ? { description: semantic.description } : {}),
      ...(semantic?.wireToService ? { wireToService: semantic.wireToService } : {}),
    };
  },
});

// ─── 11. upsert_vector_db_ref ─────────────────────────────────────────────────

const vectorDbRefOutputSchema = z.object({
  nodeId: z.string().optional(),
  label: z.string().optional(),
  collectionEntityId: z.string(),
  vectorDbNodeId: z.string().optional(),
  description: z.string().optional(),
});

const vectorDbRefIntentSchema = z
  .object({
    nodeId: z.string().optional(),
    collectionEntityId: z.string().optional(),
    vectorDbNodeId: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertVectorDbRefGenerator = defineActionGenerator({
  toolName: "upsert_vector_db_ref",
  intentSchema: vectorDbRefIntentSchema,
  outputSchema: vectorDbRefOutputSchema,
  hasRequiredStructure: (raw) => hasNonEmptyStringProp(raw, "collectionEntityId"),
  generate: async (ctx) => {
    const { intentArgs, nodes, llm, config } = ctx;
    const existing = findNodeByIdOrName(nodes, "vector_db_ref", intentArgs.nodeId);
    const parsedExisting = existing
      ? safeParseAuthoritativeNodeData("vector_db_ref", existing.data, vectorDbRefDataSchema)
      : undefined;
    const vectorEntity =
      findNodeByIdOrName(nodes, "entity", intentArgs.collectionEntityId) ??
      nodes.find((n) => {
        if (n.type !== "entity") return false;
        const p = safeParseAuthoritativeNodeData("entity", n.data, entityDataSchema);
        return p.success && p.data.dbType === "vector";
      });

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_vector_db_ref",
      semanticSchema: vectorDbRefOutputSchema,
      systemPrompt: "Select `collectionEntityId` and `vectorDbNodeId` from SchemaView.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceSchemaContext(nodes)}`,
      config,
    });

    return {
      ...(existing ? { nodeId: existing.id } : {}),
      label:
        semantic?.label ??
        (parsedExisting?.success ? parsedExisting.data.label : undefined) ??
        "Vector Collection",
      collectionEntityId:
        semantic?.collectionEntityId ?? vectorEntity?.id ?? intentArgs.collectionEntityId ?? "",
      ...(semantic?.vectorDbNodeId ? { vectorDbNodeId: semantic.vectorDbNodeId } : {}),
      ...(semantic?.description ? { description: semantic.description } : {}),
    };
  },
});

// ─── 12. upsert_storage_and_op_ref ────────────────────────────────────────────

const storageOutputSchema = z.object({
  storageNodeId: z.string().optional(),
  label: z.string(),
  description: z.string().optional(),
  storageProvider: z.string().default("s3"),
  defaultRegion: z.string().optional(),
  endpointUrl: z.string().optional(),
  cdnUrl: z.string().optional(),
  buckets: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string(),
        public: z.boolean().optional(),
        description: z.string().optional(),
      }),
    )
    .optional(),
  createBucketRefs: z.boolean().optional(),
});

const storageIntentSchema = z
  .object({
    storageNodeId: z.string().optional(),
    label: z.string().optional(),
    storageProvider: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertStorageAndOpRefGenerator = defineActionGenerator({
  toolName: "upsert_storage_and_op_ref",
  intentSchema: storageIntentSchema,
  outputSchema: storageOutputSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "label") && hasNonEmptyArrayProp(raw, "buckets"),
  generate: async (ctx) => {
    const { intentArgs, nodes, llm, config } = ctx;
    const existing =
      findNodeByIdOrName(nodes, "storage", intentArgs.storageNodeId, intentArgs.label) ??
      nodes.find((n) => n.type === "storage");
    const parsedExisting = existing
      ? safeParseAuthoritativeNodeData("storage", existing.data, storageDataSchema)
      : undefined;

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_storage_and_op_ref",
      semanticSchema: storageOutputSchema.omit({ storageNodeId: true }),
      systemPrompt: "Configure object storage provider, region, and buckets[].",
      userPrompt: extractAnchorDetails(ctx, intentArgs),
      config,
    });

    return {
      ...(existing ? { storageNodeId: existing.id } : {}),
      label:
        semantic?.label ??
        intentArgs.label ??
        ((parsedExisting?.success ? parsedExisting.data.label : undefined) || "Object Storage"),
      storageProvider:
        semantic?.storageProvider ??
        intentArgs.storageProvider ??
        (parsedExisting?.success ? parsedExisting.data.storageProvider : undefined) ??
        "s3",
      ...(semantic?.description ? { description: semantic.description } : {}),
      ...(semantic?.defaultRegion ? { defaultRegion: semantic.defaultRegion } : {}),
      buckets: semantic?.buckets ?? [{ name: "uploads", public: false }],
      createBucketRefs: semantic?.createBucketRefs ?? true,
    };
  },
});

// ─── 13. upsert_kafka_and_events ──────────────────────────────────────────────

const kafkaTopicSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  description: z.string().optional(),
  fields: z
    .array(z.object({ name: z.string(), type: z.string(), required: z.boolean().optional() }))
    .optional(),
});

const kafkaOutputSchema = z.object({
  nodeId: z.string().optional(),
  label: z.string().optional(),
  description: z.string().optional(),
  topics: z.array(kafkaTopicSchema),
  partitions: z.number().optional(),
  replication: z.number().optional(),
  delivery: z.enum(["At Most Once", "At Least Once", "Exactly Once"]).optional(),
  producers: z
    .array(
      z.object({
        eventId: z.string().optional(),
        serviceNodeId: z.string(),
        endpointId: z.string().optional(),
        topicName: z.string(),
        eventName: z.string().optional(),
        publishedWhen: z.string().optional(),
      }),
    )
    .optional(),
  consumers: z
    .array(
      z.object({
        eventId: z.string().optional(),
        serviceNodeId: z.string(),
        topicName: z.string(),
        eventName: z.string().optional(),
        description: z.string().optional(),
      }),
    )
    .optional(),
});

const kafkaIntentSchema = z
  .object({
    nodeId: z.string().optional(),
    label: z.string().optional(),
    topicNames: z.array(z.string()).optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertKafkaAndEventsGenerator = defineActionGenerator({
  toolName: "upsert_kafka_and_events",
  intentSchema: kafkaIntentSchema,
  outputSchema: kafkaOutputSchema,
  hasRequiredStructure: (raw) => hasNonEmptyArrayProp(raw, "topics"),
  generate: async (ctx) => {
    const { intentArgs, nodes, endpoints, llm, config } = ctx;
    const existing =
      findNodeByIdOrName(nodes, "kafka", intentArgs.nodeId, intentArgs.label) ??
      nodes.find((n) => n.type === "kafka");
    const parsedExisting = existing
      ? safeParseAuthoritativeNodeData("kafka", existing.data, kafkaDataSchema)
      : undefined;

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_kafka_and_events",
      semanticSchema: kafkaOutputSchema.omit({ nodeId: true }),
      systemPrompt:
        "Design Kafka topics[], event schemas, and producer/consumer bindings using valid serviceNodeId/endpointId values from context.",
      userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceBackendContext(nodes, endpoints)}`,
      config,
    });

    return {
      ...(existing ? { nodeId: existing.id } : {}),
      label:
        semantic?.label ??
        intentArgs.label ??
        (parsedExisting?.success ? parsedExisting.data.label : "Kafka Events"),
      ...(semantic?.description ? { description: semantic.description } : {}),
      topics:
        semantic?.topics ??
        (intentArgs.topicNames ?? ["domain.events"]).map((name) => ({ name })),
      ...(semantic?.delivery ? { delivery: semantic.delivery } : {}),
      ...(semantic?.producers ? { producers: semantic.producers } : {}),
      ...(semantic?.consumers ? { consumers: semantic.consumers } : {}),
    };
  },
});

// ─── 14. upsert_external_api ──────────────────────────────────────────────────

const externalApiOutputSchema = z.object({
  nodeId: z.string().optional(),
  label: z.string(),
  functionName: z.string().optional(),
  description: z.string().optional(),
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).default("POST"),
  url: z.string(),
  authType: z.enum(["none", "bearer", "apiKey", "basic", "custom"]).optional(),
  apiKeyEnv: z.string().optional(),
  inputVariables: z
    .array(
      z.object({
        name: z.string(),
        type: z.enum(["string", "number", "boolean", "object", "array"]).default("string"),
        required: z.boolean().optional(),
        description: z.string().optional(),
      }),
    )
    .optional(),
  headers: z.array(z.object({ key: z.string(), value: z.string() })).optional(),
  queryParams: z.array(z.object({ key: z.string(), value: z.string() })).optional(),
  bodyType: z.enum(["json", "text", "raw", "none"]).optional(),
  bodyContent: z.string().optional(),
});

const externalApiIntentSchema = z
  .object({
    nodeId: z.string().optional(),
    label: z.string().optional(),
    url: z.string().optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertExternalApiGenerator = defineActionGenerator({
  toolName: "upsert_external_api",
  intentSchema: externalApiIntentSchema,
  outputSchema: externalApiOutputSchema,
  hasRequiredStructure: (raw) =>
    hasNonEmptyStringProp(raw, "label") && hasNonEmptyStringProp(raw, "url"),
  generate: async (ctx) => {
    const { intentArgs, nodes, llm, config } = ctx;
    const existing = findNodeByIdOrName(nodes, "external", intentArgs.nodeId, intentArgs.label);

    const semantic = await invokeSemanticGenerator({
      llm,
      toolName: "upsert_external_api",
      semanticSchema: externalApiOutputSchema.omit({ nodeId: true }),
      systemPrompt:
        "Configure the External API card (`label`, `functionName`, `method`, `url`, `authType`, `apiKeyEnv`, `inputVariables`, `headers`).",
      userPrompt: extractAnchorDetails(ctx, intentArgs),
      config,
    });

    return {
      ...(existing ? { nodeId: existing.id } : {}),
      ...semantic,
      label: semantic?.label ?? intentArgs.label ?? "External API",
      method: semantic?.method ?? "POST",
      url: semantic?.url ?? intentArgs.url ?? "https://api.example.com/v1/resource",
    };
  },
});

export const queryCanvasNodesGenerator = defineActionGenerator({
  toolName: "query_canvas_nodes",
  intentSchema: queryCanvasNodesSchema,
  outputSchema: queryCanvasNodesSchema,
  hasRequiredStructure: () => true,
  generate: async ({ intentArgs }) => intentArgs,
});

export const getNodeDetailsGenerator = defineActionGenerator({
  toolName: "get_node_details",
  intentSchema: getNodeDetailsSchema,
  outputSchema: getNodeDetailsSchema,
  hasRequiredStructure: () => true,
  generate: async ({ intentArgs }) => intentArgs,
});

export const traverseCanvasGraphGenerator = defineActionGenerator({
  toolName: "traverse_canvas_graph",
  intentSchema: traverseCanvasGraphSchema,
  outputSchema: traverseCanvasGraphSchema,
  hasRequiredStructure: () => true,
  generate: async ({ intentArgs }) => intentArgs,
});

const webPageSliceGenerators: ActionBodyGenerator[] = [
  "get_webpage_sections",
  "get_webpage_hooks",
  "get_webpage_actions",
  "get_webpage_components",
  "get_webpage_realtime",
].map((toolName) =>
  defineActionGenerator({
    toolName,
    intentSchema: webPageSliceQuerySchema,
    outputSchema: webPageSliceQuerySchema,
    hasRequiredStructure: () => true,
    generate: async ({ intentArgs }) => intentArgs,
  }),
);

// ─── 2b. upsert_entity_db_operation ──────────────────────────────────────────

const upsertEntityDbOperationOutputSchema = z.object({
  entityNodeId: z.string().optional(),
  tableName: z.string().optional(),
  operation: dbOperationInputSchema.optional(),
  operations: z.array(dbOperationInputSchema).optional(),
});

const upsertEntityDbOperationSemanticSchema = z.object({
  tableName: z.string().optional(),
  operations: z.array(dbOperationInputSchema).min(1),
});

const upsertEntityDbOperationIntentSchema = z
  .object({
    entityNodeId: z.string().optional(),
    tableName: z.string().optional(),
    operation: dbOperationInputSchema.optional(),
    operations: z.array(dbOperationInputSchema).optional(),
    intent: z.string().optional(),
  })
  .passthrough();

export const upsertEntityDbOperationGenerator = defineActionGenerator({
  toolName: "upsert_entity_db_operation",
  intentSchema: upsertEntityDbOperationIntentSchema,
  outputSchema: upsertEntityDbOperationOutputSchema,
  hasRequiredStructure: (raw) => {
    const hasTarget =
      hasNonEmptyStringProp(raw, "entityNodeId") ||
      hasNonEmptyStringProp(raw, "tableName");
    if (!hasTarget) return false;
    const rec = raw as Record<string, unknown>;
    const hasSingleOp =
      hasObjectProp(raw, "operation") &&
      hasNonEmptyStringProp(rec.operation as object, "name");
    const hasOpsArray =
      hasNonEmptyArrayProp(raw, "operations") &&
      (rec.operations as unknown[]).every(
        (op) =>
          Boolean(op && typeof op === "object" && !Array.isArray(op)) &&
          hasNonEmptyStringProp(op as object, "name"),
      );
    return hasSingleOp || hasOpsArray;
  },
  generate: async (ctx) => {
    const { intentArgs, nodes, llm, config } = ctx;
    const targetNode = findNodeByIdOrName(
      nodes,
      ["entity", "redis_schema"],
      intentArgs.entityNodeId,
      intentArgs.tableName,
    );
    const hasIncomingOps =
      Boolean(intentArgs.operation?.name) ||
      Boolean(intentArgs.operations && intentArgs.operations.length > 0);
    const semantic = hasIncomingOps
      ? null
      : await invokeSemanticGenerator({
          llm,
          toolName: "upsert_entity_db_operation",
          semanticSchema: upsertEntityDbOperationSemanticSchema,
          systemPrompt:
            "Design one or more custom `dbOperations[]` for the target SchemaView `entity` or `redis_schema` node (camelCase `name`, `kind`, typed `params[]`, `returnType`, optional `pagination`, and clear `prompt`/`query` specification).",
          userPrompt: `${extractAnchorDetails(ctx, intentArgs)}\n\n${sliceSchemaContext(nodes)}`,
          config,
        });
    const resolvedTableName =
      intentArgs.tableName ||
      semantic?.tableName ||
      (typeof targetNode?.data?.tableName === "string"
        ? targetNode.data.tableName
        : undefined);
    const resolvedOps =
      intentArgs.operations && intentArgs.operations.length > 0
        ? intentArgs.operations
        : semantic?.operations;
    return {
      ...(targetNode
        ? { entityNodeId: targetNode.id }
        : intentArgs.entityNodeId
          ? { entityNodeId: intentArgs.entityNodeId }
          : {}),
      ...(resolvedTableName ? { tableName: resolvedTableName } : {}),
      ...(intentArgs.operation ? { operation: intentArgs.operation } : {}),
      ...(resolvedOps && resolvedOps.length > 0 ? { operations: resolvedOps } : {}),
    };
  },
});

export const SCHEMA_AUTH_INFRA_GENERATORS: ActionBodyGenerator[] = [
  inspectCanvasGraphGenerator,
  queryCanvasNodesGenerator,
  getNodeDetailsGenerator,
  traverseCanvasGraphGenerator,
  ...webPageSliceGenerators,
  upsertDatabaseAndEntityGenerator,
  upsertEntityDbOperationGenerator,
  upsertRedisInstanceAndSchemaGenerator,
  upsertTypesNodeGenerator,
  configureAuthGenerator,
  upsertAuthNodeGenerator,
  upsertPaymentsNodeGenerator,
  upsertEmailNodeGenerator,
  upsertDbRefGenerator,
  upsertRedisCacheRefGenerator,
  upsertVectorDbRefGenerator,
  upsertStorageAndOpRefGenerator,
  upsertKafkaAndEventsGenerator,
  upsertExternalApiGenerator,
];
