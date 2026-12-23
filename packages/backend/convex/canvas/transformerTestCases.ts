import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { transformerTestCaseDataValidator } from "../schema/canvasValidators";
import { assertActiveSubscriptionForProject } from "../auth_guards";
import { log } from "../logger";
import { bumpCanvasRevision } from "./snapshotHelpers";

export const getTransformerTestCases = query({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
  },
  async handler(ctx, args) {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return [];
    }

    const docs = await ctx.db
      .query("canvas_backend_transformer_test_cases")
      .withIndex("by_project_node", (q) =>
        q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
      )
      .collect();

    return docs.map((doc) => ({
      ...doc.data,
      id: doc.testCaseId,
    }));
  },
});

export const upsertTransformerTestCase = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    testCaseId: v.string(),
    data: transformerTestCaseDataValidator,
  },
  async handler(ctx, args) {
    log(
      `[upsertTransformerTestCase] Upserting testCase ${args.testCaseId} for node ${args.nodeId} in project ${args.projectId}`,
    );
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    const existing = await ctx.db
      .query("canvas_backend_transformer_test_cases")
      .withIndex("by_project_test_case", (q) =>
        q.eq("projectId", args.projectId).eq("testCaseId", args.testCaseId),
      )
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, {
        nodeId: args.nodeId,
        data: args.data,
      });
    } else {
      await ctx.db.insert("canvas_backend_transformer_test_cases", {
        projectId: args.projectId,
        nodeId: args.nodeId,
        testCaseId: args.testCaseId,
        data: args.data,
      });
    }
    await bumpCanvasRevision(ctx, args.projectId);
  },
});

export const removeTransformerTestCase = mutation({
  args: {
    projectId: v.id("projects"),
    testCaseId: v.string(),
  },
  async handler(ctx, args) {
    log(
      `[removeTransformerTestCase] Removing testCase ${args.testCaseId} in project ${args.projectId}`,
    );
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    const existing = await ctx.db
      .query("canvas_backend_transformer_test_cases")
      .withIndex("by_project_test_case", (q) =>
        q.eq("projectId", args.projectId).eq("testCaseId", args.testCaseId),
      )
      .unique();

    if (existing) {
      await ctx.db.delete(existing._id);
      await bumpCanvasRevision(ctx, args.projectId);
    }
  },
});
