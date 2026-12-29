import { v, ConvexError } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { paginationOptsValidator, type UserIdentity } from "convex/server";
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
          try {
            const project = await ctx.db.get(key.projectId as Id<"projects">);
            projectName = project?.name;
          } catch {
            // project may have been deleted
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
  _handler?: (ctx: TCtx, args: Record<string, unknown>) => Promise<unknown>;
};

const ALLOWED_MCP_QUERIES: Record<string, RegisteredHandlerFn<QueryCtx>> = {
  "canvas:getCanvasRevision": canvas.getCanvasRevision as RegisteredHandlerFn<QueryCtx>,
  "canvas/elements:getCanvasRevision": canvas.getCanvasRevision as RegisteredHandlerFn<QueryCtx>,
  "canvas:getBackendElements": canvas.getBackendElements as RegisteredHandlerFn<QueryCtx>,
  "canvas/elements:getBackendElements": canvas.getBackendElements as RegisteredHandlerFn<QueryCtx>,
  "canvas:getTargetedBackendElements": canvas.getTargetedBackendElements as RegisteredHandlerFn<QueryCtx>,
  "canvas/elements:getTargetedBackendElements": canvas.getTargetedBackendElements as RegisteredHandlerFn<QueryCtx>,
  "canvas:getStudioDocumentsByProject": canvas.getStudioDocumentsByProject as RegisteredHandlerFn<QueryCtx>,
  "canvas/studio:getStudioDocumentsByProject": canvas.getStudioDocumentsByProject as RegisteredHandlerFn<QueryCtx>,
  "canvas:getStudioNodesByProject": canvas.getStudioNodesByProject as RegisteredHandlerFn<QueryCtx>,
  "canvas/studio:getStudioNodesByProject": canvas.getStudioNodesByProject as RegisteredHandlerFn<QueryCtx>,
  "canvas:getTransformerTestCases": canvas.getTransformerTestCases as RegisteredHandlerFn<QueryCtx>,
  "canvas/transformerTestCases:getTransformerTestCases": canvas.getTransformerTestCases as RegisteredHandlerFn<QueryCtx>,
  "canvas:getWebPageDetails": canvasWebpages.getWebPageDetails as RegisteredHandlerFn<QueryCtx>,
  "canvas/webpages:getWebPageDetails": canvasWebpages.getWebPageDetails as RegisteredHandlerFn<QueryCtx>,
  "canvas:getFrontendRecords": canvas.getFrontendRecords as RegisteredHandlerFn<QueryCtx>,
  "canvas/frontend:getFrontendRecords": canvas.getFrontendRecords as RegisteredHandlerFn<QueryCtx>,
  "canvas:getProjectVersions": canvas.getProjectVersions as RegisteredHandlerFn<QueryCtx>,
  "canvas/versions:getProjectVersions": canvas.getProjectVersions as RegisteredHandlerFn<QueryCtx>,
  "canvas:getVersionById": canvas.getVersionById as RegisteredHandlerFn<QueryCtx>,
  "canvas/versions:getVersionById": canvas.getVersionById as RegisteredHandlerFn<QueryCtx>,
  "requirements:get": requirements.get as RegisteredHandlerFn<QueryCtx>,
  "requirements:getPlan": requirements.getPlan as RegisteredHandlerFn<QueryCtx>,
  "requirements:listPhases": requirements.listPhases as RegisteredHandlerFn<QueryCtx>,
  "ai/conversations:listConversations": aiConversations.listConversations as RegisteredHandlerFn<QueryCtx>,
  "ai/conversations:listConversationsByProject": aiConversations.listConversationsByProject as RegisteredHandlerFn<QueryCtx>,
  "ai/conversations:listNodeConversations": aiConversations.listNodeConversations as RegisteredHandlerFn<QueryCtx>,
  "ai/conversations:getConversation": aiConversations.getConversation as RegisteredHandlerFn<QueryCtx>,
  "ai/messages:getConversationMessages": aiMessages.getConversationMessages as RegisteredHandlerFn<QueryCtx>,
  "ai/messages:listMessages": aiMessages.listMessages as RegisteredHandlerFn<QueryCtx>,
  "ai/messages:getLastNMessages": aiMessages.getLastNMessages as RegisteredHandlerFn<QueryCtx>,
  "ai/usage:getMyUsageByModel": aiUsage.getMyUsageByModel as RegisteredHandlerFn<QueryCtx>,
  "ai/usage:getMyUsageSummary": aiUsage.getMyUsageSummary as RegisteredHandlerFn<QueryCtx>,
  "ai/usage:getProjectUsageSummary": aiUsage.getProjectUsageSummary as RegisteredHandlerFn<QueryCtx>,
  "ai/connections:resolveForExecution": aiConnections.resolveForExecution as RegisteredHandlerFn<QueryCtx>,
  "project_chat:getChats": projectChat.getChats as RegisteredHandlerFn<QueryCtx>,
  "project_chat:getMessages": projectChat.getMessages as RegisteredHandlerFn<QueryCtx>,
  "projects:getProjectById": projects.getProjectById as RegisteredHandlerFn<QueryCtx>,
  "langgraph:getLangGraphStudioState": langgraph.getLangGraphStudioState as RegisteredHandlerFn<QueryCtx>,
  "langgraph:getLangGraphBundleByProject": langgraph.getLangGraphBundleByProject as RegisteredHandlerFn<QueryCtx>,
  "langgraph:getLangGraphResourceCatalog": langgraph.getLangGraphResourceCatalog as RegisteredHandlerFn<QueryCtx>,
  "langgraph:getLangGraphSteps": langgraph.getLangGraphSteps as RegisteredHandlerFn<QueryCtx>,
  "langgraph:getLangGraphEdges": langgraph.getLangGraphEdges as RegisteredHandlerFn<QueryCtx>,
};

const ALLOWED_MCP_MUTATIONS: Record<string, RegisteredHandlerFn<MutationCtx>> = {
  "canvas:upsertBackendNode": canvas.upsertBackendNode as RegisteredHandlerFn<MutationCtx>,
  "canvas/nodes:upsertBackendNode": canvas.upsertBackendNode as RegisteredHandlerFn<MutationCtx>,
  "canvas:patchNodeData": canvas.patchNodeData as RegisteredHandlerFn<MutationCtx>,
  "canvas/nodes:patchNodeData": canvas.patchNodeData as RegisteredHandlerFn<MutationCtx>,
  "canvas:removeBackendNode": canvas.removeBackendNode as RegisteredHandlerFn<MutationCtx>,
  "canvas/nodes:removeBackendNode": canvas.removeBackendNode as RegisteredHandlerFn<MutationCtx>,
  "canvas:upsertBackendEdge": canvas.upsertBackendEdge as RegisteredHandlerFn<MutationCtx>,
  "canvas/edges:upsertBackendEdge": canvas.upsertBackendEdge as RegisteredHandlerFn<MutationCtx>,
  "canvas:removeBackendEdge": canvas.removeBackendEdge as RegisteredHandlerFn<MutationCtx>,
  "canvas/edges:removeBackendEdge": canvas.removeBackendEdge as RegisteredHandlerFn<MutationCtx>,
  "canvas:upsertBackendEndpoint": canvas.upsertBackendEndpoint as RegisteredHandlerFn<MutationCtx>,
  "canvas/entities:upsertBackendEndpoint": canvas.upsertBackendEndpoint as RegisteredHandlerFn<MutationCtx>,
  "canvas:removeBackendEndpoint": canvas.removeBackendEndpoint as RegisteredHandlerFn<MutationCtx>,
  "canvas/entities:removeBackendEndpoint": canvas.removeBackendEndpoint as RegisteredHandlerFn<MutationCtx>,
  "canvas:upsertBackendIdentityProvider": canvas.upsertBackendIdentityProvider as RegisteredHandlerFn<MutationCtx>,
  "canvas/entities:upsertBackendIdentityProvider": canvas.upsertBackendIdentityProvider as RegisteredHandlerFn<MutationCtx>,
  "canvas:removeBackendIdentityProvider": canvas.removeBackendIdentityProvider as RegisteredHandlerFn<MutationCtx>,
  "canvas/entities:removeBackendIdentityProvider": canvas.removeBackendIdentityProvider as RegisteredHandlerFn<MutationCtx>,
  "canvas:upsertBackendEvent": canvas.upsertBackendEvent as RegisteredHandlerFn<MutationCtx>,
  "canvas/entities:upsertBackendEvent": canvas.upsertBackendEvent as RegisteredHandlerFn<MutationCtx>,
  "canvas:removeBackendEvent": canvas.removeBackendEvent as RegisteredHandlerFn<MutationCtx>,
  "canvas/entities:removeBackendEvent": canvas.removeBackendEvent as RegisteredHandlerFn<MutationCtx>,
  "canvas:upsertBackendTestCase": canvas.upsertBackendTestCase as RegisteredHandlerFn<MutationCtx>,
  "canvas/testCases:upsertBackendTestCase": canvas.upsertBackendTestCase as RegisteredHandlerFn<MutationCtx>,
  "canvas:removeBackendTestCase": canvas.removeBackendTestCase as RegisteredHandlerFn<MutationCtx>,
  "canvas/testCases:removeBackendTestCase": canvas.removeBackendTestCase as RegisteredHandlerFn<MutationCtx>,
  "canvas:upsertTransformerTestCase": canvas.upsertTransformerTestCase as RegisteredHandlerFn<MutationCtx>,
  "canvas/transformerTestCases:upsertTransformerTestCase": canvas.upsertTransformerTestCase as RegisteredHandlerFn<MutationCtx>,
  "canvas:removeTransformerTestCase": canvas.removeTransformerTestCase as RegisteredHandlerFn<MutationCtx>,
  "canvas/transformerTestCases:removeTransformerTestCase": canvas.removeTransformerTestCase as RegisteredHandlerFn<MutationCtx>,
  "canvas:upsertWebPageSection": canvasWebpages.upsertWebPageSection as RegisteredHandlerFn<MutationCtx>,
  "canvas/webpages:upsertWebPageSection": canvasWebpages.upsertWebPageSection as RegisteredHandlerFn<MutationCtx>,
  "canvas:removeWebPageSection": canvasWebpages.removeWebPageSection as RegisteredHandlerFn<MutationCtx>,
  "canvas/webpages:removeWebPageSection": canvasWebpages.removeWebPageSection as RegisteredHandlerFn<MutationCtx>,
  "canvas:upsertWebPageAction": canvasWebpages.upsertWebPageAction as RegisteredHandlerFn<MutationCtx>,
  "canvas/webpages:upsertWebPageAction": canvasWebpages.upsertWebPageAction as RegisteredHandlerFn<MutationCtx>,
  "canvas:removeWebPageAction": canvasWebpages.removeWebPageAction as RegisteredHandlerFn<MutationCtx>,
  "canvas/webpages:removeWebPageAction": canvasWebpages.removeWebPageAction as RegisteredHandlerFn<MutationCtx>,
  "canvas:upsertWebPageComponentBinding": canvasWebpages.upsertWebPageComponentBinding as RegisteredHandlerFn<MutationCtx>,
  "canvas/webpages:upsertWebPageComponentBinding": canvasWebpages.upsertWebPageComponentBinding as RegisteredHandlerFn<MutationCtx>,
  "canvas:removeWebPageComponentBinding": canvasWebpages.removeWebPageComponentBinding as RegisteredHandlerFn<MutationCtx>,
  "canvas/webpages:removeWebPageComponentBinding": canvasWebpages.removeWebPageComponentBinding as RegisteredHandlerFn<MutationCtx>,
  "canvas:upsertWebPageHook": canvasWebpages.upsertWebPageHook as RegisteredHandlerFn<MutationCtx>,
  "canvas/webpages:upsertWebPageHook": canvasWebpages.upsertWebPageHook as RegisteredHandlerFn<MutationCtx>,
  "canvas:removeWebPageHook": canvasWebpages.removeWebPageHook as RegisteredHandlerFn<MutationCtx>,
  "canvas/webpages:removeWebPageHook": canvasWebpages.removeWebPageHook as RegisteredHandlerFn<MutationCtx>,
  "canvas:upsertWebPageRealtimeConnection": canvasWebpages.upsertWebPageRealtimeConnection as RegisteredHandlerFn<MutationCtx>,
  "canvas/webpages:upsertWebPageRealtimeConnection": canvasWebpages.upsertWebPageRealtimeConnection as RegisteredHandlerFn<MutationCtx>,
  "canvas:removeWebPageRealtimeConnection": canvasWebpages.removeWebPageRealtimeConnection as RegisteredHandlerFn<MutationCtx>,
  "canvas/webpages:removeWebPageRealtimeConnection": canvasWebpages.removeWebPageRealtimeConnection as RegisteredHandlerFn<MutationCtx>,
  "canvas:syncWebPageSubResources": canvasWebpages.syncWebPageSubResources as RegisteredHandlerFn<MutationCtx>,
  "canvas/webpages:syncWebPageSubResources": canvasWebpages.syncWebPageSubResources as RegisteredHandlerFn<MutationCtx>,
  "canvas:upsertStudioDocument": canvas.upsertStudioDocument as RegisteredHandlerFn<MutationCtx>,
  "canvas/studio:upsertStudioDocument": canvas.upsertStudioDocument as RegisteredHandlerFn<MutationCtx>,
  "canvas:upsertStudioNode": canvas.upsertStudioNode as RegisteredHandlerFn<MutationCtx>,
  "canvas/studio:upsertStudioNode": canvas.upsertStudioNode as RegisteredHandlerFn<MutationCtx>,
  "canvas:syncPageStudioNodes": canvas.syncPageStudioNodes as RegisteredHandlerFn<MutationCtx>,
  "canvas/studio:syncPageStudioNodes": canvas.syncPageStudioNodes as RegisteredHandlerFn<MutationCtx>,
  "canvas:deleteStudioNodeRow": canvas.deleteStudioNodeRow as RegisteredHandlerFn<MutationCtx>,
  "canvas/studio:deleteStudioNodeRow": canvas.deleteStudioNodeRow as RegisteredHandlerFn<MutationCtx>,
  "canvas:removeStudioDocument": canvas.removeStudioDocument as RegisteredHandlerFn<MutationCtx>,
  "canvas/studio:removeStudioDocument": canvas.removeStudioDocument as RegisteredHandlerFn<MutationCtx>,
  "canvas:syncFrontendRecords": canvas.syncFrontendRecords as RegisteredHandlerFn<MutationCtx>,
  "canvas/frontend:syncFrontendRecords": canvas.syncFrontendRecords as RegisteredHandlerFn<MutationCtx>,
  "canvas:createProjectVersion": canvas.createProjectVersion as RegisteredHandlerFn<MutationCtx>,
  "canvas/versions:createProjectVersion": canvas.createProjectVersion as RegisteredHandlerFn<MutationCtx>,
  "canvas:restoreProjectVersion": canvas.restoreProjectVersion as RegisteredHandlerFn<MutationCtx>,
  "canvas/versions:restoreProjectVersion": canvas.restoreProjectVersion as RegisteredHandlerFn<MutationCtx>,
  "requirements:upsert": requirements.upsert as RegisteredHandlerFn<MutationCtx>,
  "requirements:upsertPlan": requirements.upsertPlan as RegisteredHandlerFn<MutationCtx>,
  "ai/conversations:getOrCreateNodeConversation": aiConversations.getOrCreateNodeConversation as RegisteredHandlerFn<MutationCtx>,
  "ai/messages:insertMessage": aiMessages.insertMessage as RegisteredHandlerFn<MutationCtx>,
  "ai/usage:recordUsage": aiUsage.recordUsage as RegisteredHandlerFn<MutationCtx>,
  "ai/usage:recordUsageBatch": aiUsage.recordUsageBatch as RegisteredHandlerFn<MutationCtx>,
  "langgraph:upsertLangGraphGraph": langgraph.upsertLangGraphGraph as RegisteredHandlerFn<MutationCtx>,
  "langgraph:upsertLangGraphTool": langgraph.upsertLangGraphTool as RegisteredHandlerFn<MutationCtx>,
  "langgraph:removeLangGraphTool": langgraph.removeLangGraphTool as RegisteredHandlerFn<MutationCtx>,
  "langgraph:upsertLangGraphAgent": langgraph.upsertLangGraphAgent as RegisteredHandlerFn<MutationCtx>,
  "langgraph:removeLangGraphAgent": langgraph.removeLangGraphAgent as RegisteredHandlerFn<MutationCtx>,
  "langgraph:upsertLangGraphResource": langgraph.upsertLangGraphResource as RegisteredHandlerFn<MutationCtx>,
  "langgraph:removeLangGraphResource": langgraph.removeLangGraphResource as RegisteredHandlerFn<MutationCtx>,
  "langgraph:upsertLangGraphStep": langgraph.upsertLangGraphStep as RegisteredHandlerFn<MutationCtx>,
  "langgraph:removeLangGraphStep": langgraph.removeLangGraphStep as RegisteredHandlerFn<MutationCtx>,
  "langgraph:upsertLangGraphEdge": langgraph.upsertLangGraphEdge as RegisteredHandlerFn<MutationCtx>,
  "langgraph:removeLangGraphEdge": langgraph.removeLangGraphEdge as RegisteredHandlerFn<MutationCtx>,
  "langgraph:syncLangGraphStudioState": langgraph.syncLangGraphStudioState as RegisteredHandlerFn<MutationCtx>,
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
    const project = await ctx.db.get(targetProjectId as Id<"projects">);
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
