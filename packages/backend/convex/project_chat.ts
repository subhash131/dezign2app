import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { assertActiveSubscriptionForProject } from "./auth_guards";
import { canvasContextReferenceValidator } from "./schema/canvasValidators";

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

    await ctx.db.insert("project_chat_messages", {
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
    await ctx.db.delete(args.chatId);
  },
});

