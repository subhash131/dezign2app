import { v, ConvexError } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import {
  paginationOptsValidator,
  type DefaultFunctionArgs,
  type RegisteredMutation,
  type RegisteredQuery,
  type UserIdentity,
} from "convex/server";
import { Doc, Id } from "./_generated/dataModel";
import {
  assertCanManageApiKeys,
  hashApiKey,
  isUserAuthorizedForOrg,
} from "./auth_guards";
import * as canvas from "./canvas";
import * as canvasWebpages from "./canvas/webpages";
import * as requirements from "./requirements";
import * as aiConversations from "./ai/conversations";
import * as aiMessages from "./ai/messages";
import * as aiUsage from "./ai/usage";
import * as aiConnections from "./ai/connections";
import * as projectChat from "./project_chat";
import * as projects from "./projects";
import * as langgraph from "./langgraph";

// Helper to generate a random key
function generateRawKey() {
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  return `sk_live_${Array.from(array)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")}`;
}

export const generate = mutation({
  args: {
    name: v.optional(v.string()),
    projectId: v.optional(v.string()),
  },
  async handler(ctx, args) {
    const { identity } = await assertCanManageApiKeys(
      ctx,
      ctx.auth ? (await ctx.auth.getUserIdentity())?.org_id?.toString() : undefined,
    );

    const rawKey = generateRawKey();
    const keyHash = await hashApiKey(rawKey);

    await ctx.db.insert("api_keys", {
      keyHash,
      userId: identity.subject,
      name: args.name,
      projectId: args.projectId,
      orgId: identity.org_id?.toString() || undefined,
      createdAt: Date.now(),
    });

    return rawKey; // Return the raw key only once
  },
});

export const list = query({
  args: {},
  async handler(ctx) {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new ConvexError("Unauthorized");
    }

    const keys = await ctx.db
      .query("api_keys")
      .withIndex("by_user", (q) => q.eq("userId", identity.subject))
      .order("desc")
      .collect();

    return keys;
  },
});

export const listPaginated = query({
  args: {
    paginationOpts: paginationOptsValidator,
  },
  async handler(ctx, args) {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new ConvexError("Unauthorized");
    }

    const { page, isDone, continueCursor } = await ctx.db
      .query("api_keys")
      .withIndex("by_user", (q) => q.eq("userId", identity.subject))
      .order("desc")
      .paginate(args.paginationOpts);

    // Enrich with project name
    const keysWithProjects = await Promise.all(
      page.map(async (key) => {
        let projectName: string | undefined;
        if (key.projectId) {
          const normalizedProjectId = ctx.db.normalizeId("projects", key.projectId);
          if (normalizedProjectId) {
            try {
              const project = await ctx.db.get(normalizedProjectId);
              projectName = project?.name;
            } catch {
              // project may have been deleted
            }
          }
        }
        return { ...key, projectName };
      }),
    );

    return {
      page: keysWithProjects,
      isDone,
      continueCursor,
    };
  },
});

export const revoke = mutation({
  args: { id: v.id("api_keys") },
  async handler(ctx, args) {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new ConvexError("Unauthorized");
    }

    const existing = await ctx.db.get(args.id);
    if (!existing) return;

    if (existing.userId !== identity.subject) {
      throw new ConvexError("Unauthorized");
    }

    await ctx.db.delete(args.id);
  },
});

export const validate = query({
  args: {
    key: v.string(),
  },
  async handler(ctx, args) {
    const keyHash = await hashApiKey(args.key);
    const keyRecord = await ctx.db
      .query("api_keys")
      .withIndex("by_key_hash", (q) => q.eq("keyHash", keyHash))
      .unique();

    if (!keyRecord) return null;

    // Update last used timestamp (best-effort, cannot do inside a query, but logged here)
    return {
      userId: keyRecord.userId,
      keyId: keyRecord._id,
      orgId: keyRecord.orgId,
      projectId: keyRecord.projectId,
    };
  },
});

type RegisteredHandlerFn<TCtx> = {
  isConvexFunction: true;
  _handler?: (ctx: TCtx, args: Record<string, unknown>) => Promise<unknown>;
};

function mcpQuery<TArgs extends DefaultFunctionArgs, TReturns>(
  fn: RegisteredQuery<"public", TArgs, TReturns>,
): RegisteredHandlerFn<QueryCtx> {
  return fn as RegisteredHandlerFn<QueryCtx>;
}

function mcpMutation<TArgs extends DefaultFunctionArgs, TReturns>(
  fn: RegisteredMutation<"public", TArgs, TReturns>,
): RegisteredHandlerFn<MutationCtx> {
  return fn as RegisteredHandlerFn<MutationCtx>;
}

const ALLOWED_MCP_QUERIES: Record<string, RegisteredHandlerFn<QueryCtx>> = {
  "canvas:getCanvasRevision": mcpQuery(canvas.getCanvasRevision),
  "canvas/elements:getCanvasRevision": mcpQuery(canvas.getCanvasRevision),
  "canvas:getBackendElements": mcpQuery(canvas.getBackendElements),
  "canvas/elements:getBackendElements": mcpQuery(canvas.getBackendElements),
  "canvas:getTargetedBackendElements": mcpQuery(canvas.getTargetedBackendElements),
  "canvas/elements:getTargetedBackendElements": mcpQuery(canvas.getTargetedBackendElements),
  "canvas:getStudioDocumentsByProject": mcpQuery(canvas.getStudioDocumentsByProject),
  "canvas/studio:getStudioDocumentsByProject": mcpQuery(canvas.getStudioDocumentsByProject),
  "canvas:getStudioNodesByProject": mcpQuery(canvas.getStudioNodesByProject),
  "canvas/studio:getStudioNodesByProject": mcpQuery(canvas.getStudioNodesByProject),
  "canvas:getTransformerTestCases": mcpQuery(canvas.getTransformerTestCases),
  "canvas/transformerTestCases:getTransformerTestCases": mcpQuery(canvas.getTransformerTestCases),
  "canvas:getWebPageDetails": mcpQuery(canvasWebpages.getWebPageDetails),
  "canvas/webpages:getWebPageDetails": mcpQuery(canvasWebpages.getWebPageDetails),
  "canvas:getFrontendRecords": mcpQuery(canvas.getFrontendRecords),
  "canvas/frontend:getFrontendRecords": mcpQuery(canvas.getFrontendRecords),
  "canvas:getProjectVersions": mcpQuery(canvas.getProjectVersions),
  "canvas/versions:getProjectVersions": mcpQuery(canvas.getProjectVersions),
  "canvas:getVersionById": mcpQuery(canvas.getVersionById),
  "canvas/versions:getVersionById": mcpQuery(canvas.getVersionById),
  "requirements:get": mcpQuery(requirements.get),
  "requirements:getPlan": mcpQuery(requirements.getPlan),
  "requirements:listPhases": mcpQuery(requirements.listPhases),
  "ai/conversations:listConversations": mcpQuery(aiConversations.listConversations),
  "ai/conversations:listConversationsByProject": mcpQuery(aiConversations.listConversationsByProject),
  "ai/conversations:listNodeConversations": mcpQuery(aiConversations.listNodeConversations),
  "ai/conversations:getConversation": mcpQuery(aiConversations.getConversation),
  "ai/messages:getConversationMessages": mcpQuery(aiMessages.getConversationMessages),
  "ai/messages:listMessages": mcpQuery(aiMessages.listMessages),
  "ai/messages:getLastNMessages": mcpQuery(aiMessages.getLastNMessages),
  "ai/usage:getMyUsageByModel": mcpQuery(aiUsage.getMyUsageByModel),
  "ai/usage:getMyUsageSummary": mcpQuery(aiUsage.getMyUsageSummary),
  "ai/usage:getProjectUsageSummary": mcpQuery(aiUsage.getProjectUsageSummary),
  "ai/connections:resolveForExecution": mcpQuery(aiConnections.resolveForExecution),
  "project_chat:getChats": mcpQuery(projectChat.getChats),
  "project_chat:getMessages": mcpQuery(projectChat.getMessages),
  "projects:getProjectById": mcpQuery(projects.getProjectById),
  "langgraph:getLangGraphStudioState": mcpQuery(langgraph.getLangGraphStudioState),
  "langgraph:getLangGraphBundleByProject": mcpQuery(langgraph.getLangGraphBundleByProject),
  "langgraph:getLangGraphResourceCatalog": mcpQuery(langgraph.getLangGraphResourceCatalog),
  "langgraph:getLangGraphSteps": mcpQuery(langgraph.getLangGraphSteps),
  "langgraph:getLangGraphEdges": mcpQuery(langgraph.getLangGraphEdges),
};

const ALLOWED_MCP_MUTATIONS: Record<string, RegisteredHandlerFn<MutationCtx>> = {
  "canvas:upsertBackendNode": mcpMutation(canvas.upsertBackendNode),
  "canvas/nodes:upsertBackendNode": mcpMutation(canvas.upsertBackendNode),
  "canvas:patchNodeData": mcpMutation(canvas.patchNodeData),
  "canvas/nodes:patchNodeData": mcpMutation(canvas.patchNodeData),
  "canvas:removeBackendNode": mcpMutation(canvas.removeBackendNode),
  "canvas/nodes:removeBackendNode": mcpMutation(canvas.removeBackendNode),
  "canvas:upsertBackendEdge": mcpMutation(canvas.upsertBackendEdge),
  "canvas/edges:upsertBackendEdge": mcpMutation(canvas.upsertBackendEdge),
  "canvas:removeBackendEdge": mcpMutation(canvas.removeBackendEdge),
  "canvas/edges:removeBackendEdge": mcpMutation(canvas.removeBackendEdge),
  "canvas:upsertBackendEndpoint": mcpMutation(canvas.upsertBackendEndpoint),
  "canvas/entities:upsertBackendEndpoint": mcpMutation(canvas.upsertBackendEndpoint),
  "canvas:removeBackendEndpoint": mcpMutation(canvas.removeBackendEndpoint),
  "canvas/entities:removeBackendEndpoint": mcpMutation(canvas.removeBackendEndpoint),
  "canvas:upsertBackendIdentityProvider": mcpMutation(canvas.upsertBackendIdentityProvider),
  "canvas/entities:upsertBackendIdentityProvider": mcpMutation(canvas.upsertBackendIdentityProvider),
  "canvas:removeBackendIdentityProvider": mcpMutation(canvas.removeBackendIdentityProvider),
  "canvas/entities:removeBackendIdentityProvider": mcpMutation(canvas.removeBackendIdentityProvider),
  "canvas:upsertBackendEvent": mcpMutation(canvas.upsertBackendEvent),
  "canvas/entities:upsertBackendEvent": mcpMutation(canvas.upsertBackendEvent),
  "canvas:removeBackendEvent": mcpMutation(canvas.removeBackendEvent),
  "canvas/entities:removeBackendEvent": mcpMutation(canvas.removeBackendEvent),
  "canvas:upsertBackendTestCase": mcpMutation(canvas.upsertBackendTestCase),
  "canvas/testCases:upsertBackendTestCase": mcpMutation(canvas.upsertBackendTestCase),
  "canvas:removeBackendTestCase": mcpMutation(canvas.removeBackendTestCase),
  "canvas/testCases:removeBackendTestCase": mcpMutation(canvas.removeBackendTestCase),
  "canvas:upsertTransformerTestCase": mcpMutation(canvas.upsertTransformerTestCase),
  "canvas/transformerTestCases:upsertTransformerTestCase": mcpMutation(canvas.upsertTransformerTestCase),
  "canvas:removeTransformerTestCase": mcpMutation(canvas.removeTransformerTestCase),
  "canvas/transformerTestCases:removeTransformerTestCase": mcpMutation(canvas.removeTransformerTestCase),
  "canvas:upsertWebPageSection": mcpMutation(canvasWebpages.upsertWebPageSection),
  "canvas/webpages:upsertWebPageSection": mcpMutation(canvasWebpages.upsertWebPageSection),
  "canvas:removeWebPageSection": mcpMutation(canvasWebpages.removeWebPageSection),
  "canvas/webpages:removeWebPageSection": mcpMutation(canvasWebpages.removeWebPageSection),
  "canvas:upsertWebPageAction": mcpMutation(canvasWebpages.upsertWebPageAction),
  "canvas/webpages:upsertWebPageAction": mcpMutation(canvasWebpages.upsertWebPageAction),
  "canvas:removeWebPageAction": mcpMutation(canvasWebpages.removeWebPageAction),
  "canvas/webpages:removeWebPageAction": mcpMutation(canvasWebpages.removeWebPageAction),
  "canvas:upsertWebPageComponentBinding": mcpMutation(canvasWebpages.upsertWebPageComponentBinding),
  "canvas/webpages:upsertWebPageComponentBinding": mcpMutation(canvasWebpages.upsertWebPageComponentBinding),
  "canvas:removeWebPageComponentBinding": mcpMutation(canvasWebpages.removeWebPageComponentBinding),
  "canvas/webpages:removeWebPageComponentBinding": mcpMutation(canvasWebpages.removeWebPageComponentBinding),
  "canvas:upsertWebPageHook": mcpMutation(canvasWebpages.upsertWebPageHook),
  "canvas/webpages:upsertWebPageHook": mcpMutation(canvasWebpages.upsertWebPageHook),
  "canvas:removeWebPageHook": mcpMutation(canvasWebpages.removeWebPageHook),
  "canvas/webpages:removeWebPageHook": mcpMutation(canvasWebpages.removeWebPageHook),
  "canvas:upsertWebPageRealtimeConnection": mcpMutation(canvasWebpages.upsertWebPageRealtimeConnection),
  "canvas/webpages:upsertWebPageRealtimeConnection": mcpMutation(canvasWebpages.upsertWebPageRealtimeConnection),
  "canvas:removeWebPageRealtimeConnection": mcpMutation(canvasWebpages.removeWebPageRealtimeConnection),
  "canvas/webpages:removeWebPageRealtimeConnection": mcpMutation(canvasWebpages.removeWebPageRealtimeConnection),
  "canvas:syncWebPageSubResources": mcpMutation(canvasWebpages.syncWebPageSubResources),
  "canvas/webpages:syncWebPageSubResources": mcpMutation(canvasWebpages.syncWebPageSubResources),
  "canvas:upsertStudioDocument": mcpMutation(canvas.upsertStudioDocument),
  "canvas/studio:upsertStudioDocument": mcpMutation(canvas.upsertStudioDocument),
  "canvas:upsertStudioNode": mcpMutation(canvas.upsertStudioNode),
  "canvas/studio:upsertStudioNode": mcpMutation(canvas.upsertStudioNode),
  "canvas:syncPageStudioNodes": mcpMutation(canvas.syncPageStudioNodes),
  "canvas/studio:syncPageStudioNodes": mcpMutation(canvas.syncPageStudioNodes),
  "canvas:deleteStudioNodeRow": mcpMutation(canvas.deleteStudioNodeRow),
  "canvas/studio:deleteStudioNodeRow": mcpMutation(canvas.deleteStudioNodeRow),
  "canvas:removeStudioDocument": mcpMutation(canvas.removeStudioDocument),
  "canvas/studio:removeStudioDocument": mcpMutation(canvas.removeStudioDocument),
  "canvas:syncFrontendRecords": mcpMutation(canvas.syncFrontendRecords),
  "canvas/frontend:syncFrontendRecords": mcpMutation(canvas.syncFrontendRecords),
  "canvas:createProjectVersion": mcpMutation(canvas.createProjectVersion),
  "canvas/versions:createProjectVersion": mcpMutation(canvas.createProjectVersion),
  "canvas:restoreProjectVersion": mcpMutation(canvas.restoreProjectVersion),
  "canvas/versions:restoreProjectVersion": mcpMutation(canvas.restoreProjectVersion),
  "requirements:upsert": mcpMutation(requirements.upsert),
  "requirements:upsertPlan": mcpMutation(requirements.upsertPlan),
  "ai/conversations:getOrCreateNodeConversation": mcpMutation(aiConversations.getOrCreateNodeConversation),
  "ai/messages:insertMessage": mcpMutation(aiMessages.insertMessage),
  "ai/usage:recordUsage": mcpMutation(aiUsage.recordUsage),
  "ai/usage:recordUsageBatch": mcpMutation(aiUsage.recordUsageBatch),
  "langgraph:upsertLangGraphGraph": mcpMutation(langgraph.upsertLangGraphGraph),
  "langgraph:upsertLangGraphTool": mcpMutation(langgraph.upsertLangGraphTool),
  "langgraph:removeLangGraphTool": mcpMutation(langgraph.removeLangGraphTool),
  "langgraph:upsertLangGraphAgent": mcpMutation(langgraph.upsertLangGraphAgent),
  "langgraph:removeLangGraphAgent": mcpMutation(langgraph.removeLangGraphAgent),
  "langgraph:upsertLangGraphResource": mcpMutation(langgraph.upsertLangGraphResource),
  "langgraph:removeLangGraphResource": mcpMutation(langgraph.removeLangGraphResource),
  "langgraph:upsertLangGraphStep": mcpMutation(langgraph.upsertLangGraphStep),
  "langgraph:removeLangGraphStep": mcpMutation(langgraph.removeLangGraphStep),
  "langgraph:upsertLangGraphEdge": mcpMutation(langgraph.upsertLangGraphEdge),
  "langgraph:removeLangGraphEdge": mcpMutation(langgraph.removeLangGraphEdge),
  "langgraph:syncLangGraphStudioState": mcpMutation(langgraph.syncLangGraphStudioState),
};

async function resolveApiKeyExecutionContext(
  ctx: QueryCtx | MutationCtx,
  apiKey: string,
  rawArgs: unknown,
): Promise<{ keyRecord: Doc<"api_keys">; identity: UserIdentity }> {
  const keyHash = await hashApiKey(apiKey);
  const keyRecord = await ctx.db
    .query("api_keys")
    .withIndex("by_key_hash", (q) => q.eq("keyHash", keyHash))
    .unique();

  if (!keyRecord) {
    throw new ConvexError({ code: "UNAUTHORIZED", message: "Invalid API key" });
  }

  const argObj =
    rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs)
      ? (rawArgs as Record<string, unknown>)
      : {};
  const argProjectId =
    typeof argObj.projectId === "string" ? argObj.projectId : undefined;

  if (keyRecord.projectId && argProjectId && keyRecord.projectId !== argProjectId) {
    throw new ConvexError({
      code: "UNAUTHORIZED",
      message: "API key is not authorized for this project",
    });
  }

  const targetProjectId = argProjectId || keyRecord.projectId;
  if (targetProjectId) {
    const normalizedPid = ctx.db.normalizeId("projects", targetProjectId);
    const project = normalizedPid ? await ctx.db.get(normalizedPid) : null;
    if (!project) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Project not found" });
    }
    let authorized = project.isPublished === true;
    if (!authorized) {
      if (project.organizationId) {
        authorized =
          project.createdBy === keyRecord.userId ||
          (await isUserAuthorizedForOrg(
            ctx,
            keyRecord.userId,
            project.organizationId,
            keyRecord.orgId,
          ));
      } else {
        authorized = project.createdBy === keyRecord.userId;
      }
    }
    if (!authorized) {
      throw new ConvexError({
        code: "UNAUTHORIZED",
        message: "Not authorized to access this project",
      });
    }
  }

  const user = await ctx.db
    .query("users")
    .withIndex("by_auth_id", (q) => q.eq("authId", keyRecord.userId))
    .first();

  const identity: UserIdentity = {
    tokenIdentifier: `apikey:${keyRecord._id}`,
    subject: keyRecord.userId,
    issuer: "dezign2app-api-key",
    ...(user?.email ? { email: user.email } : {}),
    ...(user?.name ? { name: user.name } : {}),
    ...(keyRecord.orgId ? { org_id: keyRecord.orgId } : {}),
  };

  return { keyRecord, identity };
}

export const runMcpQuery = query({
  args: {
    apiKey: v.string(),
    path: v.string(),
    args: v.any(),
  },
  async handler(ctx, args) {
    const target = ALLOWED_MCP_QUERIES[args.path];
    if (!target?._handler) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: `Query "${args.path}" is not allowed via MCP API key`,
      });
    }
    const { identity } = await resolveApiKeyExecutionContext(ctx, args.apiKey, args.args);
    const authedCtx: QueryCtx = {
      ...ctx,
      auth: {
        ...ctx.auth,
        getUserIdentity: async () => identity,
      },
    };
    const fnArgs =
      args.args && typeof args.args === "object" && !Array.isArray(args.args)
        ? (args.args as Record<string, unknown>)
        : {};
    return target._handler(authedCtx, fnArgs);
  },
});

export const runMcpMutation = mutation({
  args: {
    apiKey: v.string(),
    path: v.string(),
    args: v.any(),
  },
  async handler(ctx, args) {
    const target = ALLOWED_MCP_MUTATIONS[args.path];
    if (!target?._handler) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: `Mutation "${args.path}" is not allowed via MCP API key`,
      });
    }
    const { identity } = await resolveApiKeyExecutionContext(ctx, args.apiKey, args.args);
    const authedCtx: MutationCtx = {
      ...ctx,
      auth: {
        ...ctx.auth,
        getUserIdentity: async () => identity,
      },
    };
    const fnArgs =
      args.args && typeof args.args === "object" && !Array.isArray(args.args)
        ? (args.args as Record<string, unknown>)
        : {};
    return target._handler(authedCtx, fnArgs);
  },
});
