import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { assertActiveSubscriptionForProject } from "./auth_guards";
import { canvasContextReferenceValidator } from "./schema/canvasValidators";
import {
  applyCanvasSnapshot,
  bumpCanvasRevision,
  collectCanvasSnapshot,
  computeDetailedCanvasDiff,
  parseSnapshot,
  saveAutoSafetyVersion,
} from "./canvas/snapshotHelpers";

export const getChats = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("project_chats")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .order("desc")
      .collect();
  },
});

export const createChat = mutation({
  args: {
    projectId: v.id("projects"),
    title: v.string(),
  },
  handler: async (ctx, args) => {
    await assertActiveSubscriptionForProject(ctx, args.projectId);
    return await ctx.db.insert("project_chats", {
      projectId: args.projectId,
      title: args.title,
      createdAt: Date.now(),
    });
  },
});

export const getMessages = query({
  args: { chatId: v.id("project_chats") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("project_chat_messages")
      .withIndex("by_chat", (q) => q.eq("chatId", args.chatId))
      .order("asc")
      .collect();
  },
});

export const addMessage = mutation({
  args: {
    chatId: v.id("project_chats"),
    role: v.union(v.literal("user"), v.literal("assistant")),
    content: v.string(),
    references: v.optional(v.array(canvasContextReferenceValidator)),
  },
  handler: async (ctx, args) => {
    const chat = await ctx.db.get(args.chatId);
    if (!chat) throw new ConvexError("Chat not found");
    await assertActiveSubscriptionForProject(ctx, chat.projectId);

    return await ctx.db.insert("project_chat_messages", {
      chatId: args.chatId,
      role: args.role,
      content: args.content,
      ...(args.references && args.references.length > 0
        ? { references: args.references }
        : {}),
      createdAt: Date.now(),
    });
  },
});

export const updateMessage = mutation({
  args: {
    messageId: v.id("project_chat_messages"),
    content: v.string(),
  },
  handler: async (ctx, args) => {
    const msg = await ctx.db.get(args.messageId);
    if (!msg) throw new ConvexError("Message not found");
    const chat = await ctx.db.get(msg.chatId);
    if (!chat) throw new ConvexError("Chat not found");
    await assertActiveSubscriptionForProject(ctx, chat.projectId);

    await ctx.db.patch(args.messageId, {
      content: args.content,
    });
  },
});

export const updateChatTitle = mutation({
  args: {
    chatId: v.id("project_chats"),
    title: v.string(),
  },
  handler: async (ctx, args) => {
    const chat = await ctx.db.get(args.chatId);
    if (!chat) throw new ConvexError("Chat not found");
    await assertActiveSubscriptionForProject(ctx, chat.projectId);

    await ctx.db.patch(args.chatId, {
      title: args.title,
    });
  },
});

export const clearChatMessages = mutation({
  args: {
    chatId: v.id("project_chats"),
  },
  handler: async (ctx, args) => {
    const chat = await ctx.db.get(args.chatId);
    if (!chat) throw new ConvexError("Chat not found");
    await assertActiveSubscriptionForProject(ctx, chat.projectId);

    const messages = await ctx.db
      .query("project_chat_messages")
      .withIndex("by_chat", (q) => q.eq("chatId", args.chatId))
      .collect();
    await Promise.all(messages.map((m) => ctx.db.delete(m._id)));

    const checkpoints = await ctx.db
      .query("project_ai_checkpoints")
      .withIndex("by_chat", (q) => q.eq("chatId", args.chatId))
      .collect();
    await Promise.all(checkpoints.map((cp) => ctx.db.delete(cp._id)));
  },
});

export const deleteChat = mutation({
  args: {
    chatId: v.id("project_chats"),
  },
  handler: async (ctx, args) => {
    const chat = await ctx.db.get(args.chatId);
    if (!chat) throw new ConvexError("Chat not found");
    await assertActiveSubscriptionForProject(ctx, chat.projectId);

    const messages = await ctx.db
      .query("project_chat_messages")
      .withIndex("by_chat", (q) => q.eq("chatId", args.chatId))
      .collect();
    await Promise.all(messages.map((m) => ctx.db.delete(m._id)));

    const checkpoints = await ctx.db
      .query("project_ai_checkpoints")
      .withIndex("by_chat", (q) => q.eq("chatId", args.chatId))
      .collect();
    await Promise.all(checkpoints.map((cp) => ctx.db.delete(cp._id)));

    await ctx.db.delete(args.chatId);
  },
});

export const captureAiTurnCheckpoint = mutation({
  args: {
    projectId: v.id("projects"),
    chatId: v.id("project_chats"),
  },
  handler: async (ctx, args) => {
    const chat = await ctx.db.get(args.chatId);
    if (!chat || chat.projectId !== args.projectId) {
      throw new ConvexError("Chat not found for project");
    }
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    const snapshot = await collectCanvasSnapshot(ctx, args.projectId);
    return await ctx.db.insert("project_ai_checkpoints", {
      projectId: args.projectId,
      chatId: args.chatId,
      snapshotJson: JSON.stringify(snapshot),
      createdAt: Date.now(),
    });
  },
});

export const finalizeAiTurnCheckpoint = mutation({
  args: {
    checkpointId: v.id("project_ai_checkpoints"),
    messageId: v.id("project_chat_messages"),
  },
  handler: async (ctx, args) => {
    const checkpoint = await ctx.db.get(args.checkpointId);
    if (!checkpoint) return { saved: false };
    await assertActiveSubscriptionForProject(ctx, checkpoint.projectId);

    const before = parseSnapshot(checkpoint.snapshotJson);
    const after = await collectCanvasSnapshot(ctx, checkpoint.projectId);
    const diff = computeDetailedCanvasDiff(before, after);

    if (!diff.hasChanges) {
      await ctx.db.delete(checkpoint._id);
      return { saved: false };
    }

    await ctx.db.patch(checkpoint._id, {
      messageId: args.messageId,
      changeSummary: diff.summary,
      changedNodes: diff.changedNodes,
      changeDetails: diff.changeDetails,
    });

    // Clear stale redo snapshots from previously reverted checkpoints in this chat
    // now that the user has branched forward with a new AI canvas edit.
    const chatCheckpoints = await ctx.db
      .query("project_ai_checkpoints")
      .withIndex("by_chat", (q) => q.eq("chatId", checkpoint.chatId))
      .collect();
    for (const cp of chatCheckpoints) {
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
      changeSummary: diff.summary,
      changedNodes: diff.changedNodes,
      changeDetails: diff.changeDetails,
    };
  },
});

export const discardAiTurnCheckpoint = mutation({
  args: {
    checkpointId: v.id("project_ai_checkpoints"),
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

export const getChatCheckpoints = query({
  args: {
    chatId: v.id("project_chats"),
  },
  handler: async (ctx, args) => {
    const checkpoints = await ctx.db
      .query("project_ai_checkpoints")
      .withIndex("by_chat", (q) => q.eq("chatId", args.chatId))
      .order("asc")
      .collect();

    return checkpoints
      .filter((cp) => cp.messageId !== undefined && cp.changeSummary !== undefined)
      .map((cp) => ({
        _id: cp._id,
        messageId: cp.messageId!,
        changeSummary: cp.changeSummary!,
        changedNodes: cp.changedNodes ?? [],
        changeDetails: cp.changeDetails ?? [],
        revertedAt: cp.revertedAt,
        canRedo: cp.revertedAt !== undefined && cp.redoSnapshotJson !== undefined,
        createdAt: cp.createdAt,
      }));
  },
});

export const revertToAiCheckpoint = mutation({
  args: {
    projectId: v.id("projects"),
    checkpointId: v.id("project_ai_checkpoints"),
  },
  handler: async (ctx, args) => {
    const { identity } = await assertActiveSubscriptionForProject(
      ctx,
      args.projectId,
    );
    const checkpoint = await ctx.db.get(args.checkpointId);
    if (!checkpoint || checkpoint.projectId !== args.projectId) {
      throw new ConvexError("AI checkpoint not found for project");
    }
    if (checkpoint.revertedAt !== undefined) {
      throw new ConvexError("AI checkpoint is already reverted");
    }

    // Save a safety auto-snapshot of the current state in project_versions before reverting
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
      title: "AI Undo: Snapshot before revert",
      description: "Automatic safety snapshot saved before reverting an AI canvas edit.",
      currentSnapshot,
      deletedNodesCount,
      deletedEdgesCount,
    });

    const now = Date.now();
    const chatCheckpoints = await ctx.db
      .query("project_ai_checkpoints")
      .withIndex("by_chat", (q) => q.eq("chatId", checkpoint.chatId))
      .order("asc")
      .collect();

    const toRevert = chatCheckpoints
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
        // Each reverted checkpoint stores the state right after it:
        // the next checkpoint's pre-edit snapshot, or the current canvas for the latest one.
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

export const redoAiCheckpoint = mutation({
  args: {
    projectId: v.id("projects"),
    checkpointId: v.id("project_ai_checkpoints"),
  },
  handler: async (ctx, args) => {
    const { identity } = await assertActiveSubscriptionForProject(
      ctx,
      args.projectId,
    );
    const checkpoint = await ctx.db.get(args.checkpointId);
    if (!checkpoint || checkpoint.projectId !== args.projectId) {
      throw new ConvexError("AI checkpoint not found for project");
    }
    if (checkpoint.revertedAt === undefined) {
      throw new ConvexError("AI checkpoint is not reverted");
    }
    if (!checkpoint.redoSnapshotJson) {
      throw new ConvexError("No redo snapshot available for this AI checkpoint");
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
      title: "AI Redo: Snapshot before redo",
      description: "Automatic safety snapshot saved before redoing an undone AI canvas edit.",
      currentSnapshot,
      deletedNodesCount,
      deletedEdgesCount,
    });

    const chatCheckpoints = await ctx.db
      .query("project_ai_checkpoints")
      .withIndex("by_chat", (q) => q.eq("chatId", checkpoint.chatId))
      .order("asc")
      .collect();

    const toRedo = chatCheckpoints.filter(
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

