import { ConvexError, v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { assertActiveSubscriptionForProject } from "../auth_guards";
import {
  applyCanvasSnapshot,
  bumpCanvasRevision,
  collectCanvasSnapshot,
  computeDetailedCanvasDiff,
  parseSnapshot,
  saveAutoSafetyVersion,
} from "../canvas/snapshotHelpers";

export const captureStudioTurnCheckpoint = mutation({
  args: {
    projectId: v.id("projects"),
    conversationId: v.id("conversations"),
    targetNodeId: v.string(),
  },
  handler: async (ctx, args) => {
    const conversation = await ctx.db.get(args.conversationId);
    if (!conversation || conversation.projectId !== args.projectId) {
      throw new ConvexError("Conversation not found for project");
    }
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    const snapshot = await collectCanvasSnapshot(ctx, args.projectId);
    return await ctx.db.insert("studio_ai_checkpoints", {
      projectId: args.projectId,
      conversationId: args.conversationId,
      targetNodeId: args.targetNodeId,
      snapshotJson: JSON.stringify(snapshot),
      createdAt: Date.now(),
    });
  },
});

export const finalizeStudioTurnCheckpoint = mutation({
  args: {
    checkpointId: v.id("studio_ai_checkpoints"),
    messageId: v.optional(v.id("messages")),
  },
  handler: async (ctx, args) => {
    const checkpoint = await ctx.db.get(args.checkpointId);
    if (!checkpoint) return { saved: false };
    await assertActiveSubscriptionForProject(ctx, checkpoint.projectId);

    let resolvedMessageId = args.messageId;
    if (!resolvedMessageId) {
      const convMessages = await ctx.db
        .query("messages")
        .withIndex("by_conversation", (q) =>
          q.eq("conversationId", checkpoint.conversationId),
        )
        .collect();
      const latestAssistant = convMessages
        .filter(
          (m) =>
            (m.role === "assistant" || m.role === "AI") &&
            (m.createdAt ?? m._creationTime) >= checkpoint.createdAt - 1000,
        )
        .sort(
          (a, b) =>
            (b.createdAt ?? b._creationTime) - (a.createdAt ?? a._creationTime),
        )[0];
      resolvedMessageId = latestAssistant?._id;
    }

    if (!resolvedMessageId) {
      await ctx.db.delete(checkpoint._id);
      return { saved: false };
    }

    const before = parseSnapshot(checkpoint.snapshotJson);
    const after = await collectCanvasSnapshot(ctx, checkpoint.projectId);
    const diff = computeDetailedCanvasDiff(before, after);

    if (!diff.hasChanges) {
      await ctx.db.delete(checkpoint._id);
      return { saved: false };
    }

    await ctx.db.patch(checkpoint._id, {
      messageId: resolvedMessageId,
      changeSummary: diff.summary,
      changedNodes: diff.changedNodes,
      changeDetails: diff.changeDetails,
    });

    // Clear stale redo snapshots from previously reverted checkpoints in this conversation
    // now that the user has branched forward with a new Studio AI edit.
    const convCheckpoints = await ctx.db
      .query("studio_ai_checkpoints")
      .withIndex("by_conversation", (q) =>
        q.eq("conversationId", checkpoint.conversationId),
      )
      .collect();
    for (const cp of convCheckpoints) {
      if (
        cp._id !== checkpoint._id &&
        cp.revertedAt !== undefined &&
        cp.redoSnapshotJson !== undefined
      ) {
        await ctx.db.patch(cp._id, { redoSnapshotJson: undefined });
      }
    }

    return {
      saved: true,
      messageId: resolvedMessageId,
      changeSummary: diff.summary,
      changedNodes: diff.changedNodes,
      changeDetails: diff.changeDetails,
    };
  },
});

export const discardStudioTurnCheckpoint = mutation({
  args: {
    checkpointId: v.id("studio_ai_checkpoints"),
  },
  handler: async (ctx, args) => {
    const checkpoint = await ctx.db.get(args.checkpointId);
    if (!checkpoint) return;
    await assertActiveSubscriptionForProject(ctx, checkpoint.projectId);
    if (!checkpoint.messageId) {
      await ctx.db.delete(checkpoint._id);
    }
  },
});

export const getConversationCheckpoints = query({
  args: {
    conversationId: v.id("conversations"),
  },
  handler: async (ctx, args) => {
    const checkpoints = await ctx.db
      .query("studio_ai_checkpoints")
      .withIndex("by_conversation", (q) =>
        q.eq("conversationId", args.conversationId),
      )
      .order("asc")
      .collect();

    return checkpoints
      .filter((cp) => cp.messageId !== undefined && cp.changeSummary !== undefined)
      .map((cp) => ({
        _id: cp._id,
        messageId: cp.messageId!,
        targetNodeId: cp.targetNodeId,
        changeSummary: cp.changeSummary!,
        changedNodes: cp.changedNodes ?? [],
        changeDetails: cp.changeDetails ?? [],
        revertedAt: cp.revertedAt,
        canRedo: cp.revertedAt !== undefined && cp.redoSnapshotJson !== undefined,
        createdAt: cp.createdAt,
      }));
  },
});

export const revertToStudioCheckpoint = mutation({
  args: {
    projectId: v.id("projects"),
    checkpointId: v.id("studio_ai_checkpoints"),
  },
  handler: async (ctx, args) => {
    const { identity } = await assertActiveSubscriptionForProject(
      ctx,
      args.projectId,
    );
    const checkpoint = await ctx.db.get(args.checkpointId);
    if (!checkpoint || checkpoint.projectId !== args.projectId) {
      throw new ConvexError("Studio AI checkpoint not found for project");
    }
    if (checkpoint.revertedAt !== undefined) {
      throw new ConvexError("Studio AI checkpoint is already reverted");
    }

    // Save a safety auto-snapshot of the current state before reverting
    const currentSnapshot = await collectCanvasSnapshot(ctx, args.projectId);
    const currentSnapshotJson = JSON.stringify(currentSnapshot);

    const targetSnapshot = parseSnapshot(checkpoint.snapshotJson);
    const {
      deletedNodesCount,
      deletedEdgesCount,
      restoredStudioDocsCount,
      restoredStudioNodesCount,
    } = await applyCanvasSnapshot(ctx, args.projectId, targetSnapshot);
    await bumpCanvasRevision(ctx, args.projectId);

    const safetyVersionNumber = await saveAutoSafetyVersion(ctx, {
      projectId: args.projectId,
      identity,
      title: "Studio AI Undo: Snapshot before revert",
      description:
        "Automatic safety snapshot saved before reverting a Webpage Studio AI edit.",
      currentSnapshot,
      deletedNodesCount,
      deletedEdgesCount,
    });

    const now = Date.now();
    const convCheckpoints = await ctx.db
      .query("studio_ai_checkpoints")
      .withIndex("by_conversation", (q) =>
        q.eq("conversationId", checkpoint.conversationId),
      )
      .order("asc")
      .collect();

    const toRevert = convCheckpoints
      .filter(
        (cp) =>
          cp.messageId !== undefined &&
          cp.changeSummary !== undefined &&
          cp.revertedAt === undefined &&
          (cp._id === checkpoint._id || cp.createdAt >= checkpoint.createdAt),
      )
      .sort((a, b) => a.createdAt - b.createdAt || a._creationTime - b._creationTime);

    let revertedCount = 0;
    for (let i = 0; i < toRevert.length; i++) {
      const cp = toRevert[i]!;
      const nextCp = toRevert[i + 1];
      await ctx.db.patch(cp._id, {
        revertedAt: now,
        redoSnapshotJson: nextCp ? nextCp.snapshotJson : currentSnapshotJson,
      });
      revertedCount++;
    }

    return {
      ok: true,
      revertedCount,
      restoredNodesCount: targetSnapshot.nodes.length,
      restoredEdgesCount: targetSnapshot.edges.length,
      restoredStudioDocsCount,
      restoredStudioNodesCount,
      safetyVersionNumber,
    };
  },
});

export const redoStudioCheckpoint = mutation({
  args: {
    projectId: v.id("projects"),
    checkpointId: v.id("studio_ai_checkpoints"),
  },
  handler: async (ctx, args) => {
    const { identity } = await assertActiveSubscriptionForProject(
      ctx,
      args.projectId,
    );
    const checkpoint = await ctx.db.get(args.checkpointId);
    if (!checkpoint || checkpoint.projectId !== args.projectId) {
      throw new ConvexError("Studio AI checkpoint not found for project");
    }
    if (checkpoint.revertedAt === undefined) {
      throw new ConvexError("Studio AI checkpoint is not reverted");
    }
    if (!checkpoint.redoSnapshotJson) {
      throw new ConvexError("No redo snapshot available for this Studio AI checkpoint");
    }

    const currentSnapshot = await collectCanvasSnapshot(ctx, args.projectId);
    const targetSnapshot = parseSnapshot(checkpoint.redoSnapshotJson);
    const {
      deletedNodesCount,
      deletedEdgesCount,
      restoredStudioDocsCount,
      restoredStudioNodesCount,
    } = await applyCanvasSnapshot(ctx, args.projectId, targetSnapshot);
    await bumpCanvasRevision(ctx, args.projectId);

    const safetyVersionNumber = await saveAutoSafetyVersion(ctx, {
      projectId: args.projectId,
      identity,
      title: "Studio AI Redo: Snapshot before redo",
      description:
        "Automatic safety snapshot saved before redoing an undone Webpage Studio AI edit.",
      currentSnapshot,
      deletedNodesCount,
      deletedEdgesCount,
    });

    const convCheckpoints = await ctx.db
      .query("studio_ai_checkpoints")
      .withIndex("by_conversation", (q) =>
        q.eq("conversationId", checkpoint.conversationId),
      )
      .order("asc")
      .collect();

    const toRedo = convCheckpoints.filter(
      (cp) =>
        cp.revertedAt !== undefined &&
        cp.redoSnapshotJson !== undefined &&
        (cp._id === checkpoint._id || cp.createdAt <= checkpoint.createdAt),
    );

    let redoneCount = 0;
    for (const cp of toRedo) {
      await ctx.db.patch(cp._id, {
        revertedAt: undefined,
        redoSnapshotJson: undefined,
      });
      redoneCount++;
    }

    return {
      ok: true,
      redoneCount,
      restoredNodesCount: targetSnapshot.nodes.length,
      restoredEdgesCount: targetSnapshot.edges.length,
      restoredStudioDocsCount,
      restoredStudioNodesCount,
      safetyVersionNumber,
    };
  },
});
