"use client";

import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@workspace/backend/_generated/api";
import { Id } from "@workspace/backend/_generated/dataModel";
import { toast } from "sonner";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { useDiskSyncStore } from "@/lib/stores/diskSyncStore";
import { AiChatCheckpoint, Message } from "./types";

interface UseProjectChatsOptions {
  projectId: string;
}

export function useProjectChats({ projectId }: UseProjectChatsOptions) {
  const [activeChatId, setActiveChatId] = useState<Id<"project_chats"> | null>(null);
  const [draftSessionKey, setDraftSessionKey] = useState("draft:0");
  const draftCounterRef = useRef(0);
  const syncedChatIdRef = useRef<Id<"project_chats"> | null>(null);
  const [hasInitializedChat, setHasInitializedChat] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [deletingChatId, setDeletingChatId] = useState<string | null>(null);
  const [revertingCheckpointId, setRevertingCheckpointId] = useState<Id<"project_ai_checkpoints"> | null>(null);
  const [redoingCheckpointId, setRedoingCheckpointId] = useState<Id<"project_ai_checkpoints"> | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);

  const activeSessionKey = activeChatId ?? draftSessionKey;

  // Fetch all chats for this project
  const chats = useQuery(api.project_chat.getChats, {
    projectId: projectId as Id<"projects">,
  });

  // Fetch messages for active chat
  const convexMessages = useQuery(
    api.project_chat.getMessages,
    activeChatId ? { chatId: activeChatId } : "skip",
  );

  // Fetch AI canvas checkpoints for active chat
  const chatCheckpoints = useQuery(
    api.project_chat.getChatCheckpoints,
    activeChatId ? { chatId: activeChatId } : "skip",
  );

  const createChat = useMutation(api.project_chat.createChat);
  const addMessage = useMutation(api.project_chat.addMessage);
  const updateMessage = useMutation(api.project_chat.updateMessage);
  const deleteChatMutation = useMutation(api.project_chat.deleteChat);
  const clearChatMessagesMutation = useMutation(api.project_chat.clearChatMessages);
  const updateChatTitleMutation = useMutation(api.project_chat.updateChatTitle);
  const captureAiCheckpoint = useMutation(api.project_chat.captureAiTurnCheckpoint);
  const finalizeAiCheckpoint = useMutation(api.project_chat.finalizeAiTurnCheckpoint);
  const discardAiCheckpoint = useMutation(api.project_chat.discardAiTurnCheckpoint);
  const revertToAiCheckpointMutation = useMutation(api.project_chat.revertToAiCheckpoint);
  const redoAiCheckpointMutation = useMutation(api.project_chat.redoAiCheckpoint);

  // Initialize activeChatId with first chat if none is active
  useEffect(() => {
    if (chats && !hasInitializedChat) {
      if (chats.length > 0 && !activeChatId && chats[0]?._id) {
        setActiveChatId(chats[0]._id);
      }
      setHasInitializedChat(true);
    }
  }, [chats, hasInitializedChat, activeChatId]);

  // Synchronize persisted messages when convexMessages or activeChatId changes
  useEffect(() => {
    if (!activeChatId) {
      syncedChatIdRef.current = null;
      setMessages([]);
      return;
    }

    if (convexMessages === undefined) {
      if (syncedChatIdRef.current !== activeChatId) {
        syncedChatIdRef.current = activeChatId;
        setMessages([]);
      }
      return;
    }

    const isSameChat = syncedChatIdRef.current === activeChatId;
    syncedChatIdRef.current = activeChatId;

    setMessages((prev) =>
      convexMessages.map((m) => {
        const existing = isSameChat ? prev.find((p) => p.id === m._id) : undefined;
        return {
          id: m._id,
          role: m.role as "user" | "assistant",
          content: m.content,
          ...(m.references && m.references.length > 0
            ? { references: m.references }
            : {}),
          ...(existing?.reasoning ? { reasoning: existing.reasoning } : {}),
          timestamp: new Date(m.createdAt || m._creationTime),
        };
      }),
    );
  }, [convexMessages, activeChatId]);

  // Filtered chats based on search query
  const filteredChats = useMemo(() => {
    if (!chats) return [];
    if (!searchQuery.trim()) return chats;
    const q = searchQuery.toLowerCase();
    return chats.filter((c) => c.title?.toLowerCase().includes(q));
  }, [chats, searchQuery]);

  const handleNewChat = useCallback(() => {
    draftCounterRef.current += 1;
    setDraftSessionKey(`draft:${draftCounterRef.current}`);
    setActiveChatId(null);
    setMessages([]);
    setShowHistory(false);
  }, []);

  const handleSelectChat = useCallback((chatId: Id<"project_chats">) => {
    setActiveChatId(chatId);
    setShowHistory(false);
  }, []);

  const handleDeleteChat = useCallback(
    async (e: React.MouseEvent, chatId: Id<"project_chats">) => {
      e.stopPropagation();
      if (deletingChatId) return;
      setDeletingChatId(chatId);
      try {
        await deleteChatMutation({ chatId });
        if (activeChatId === chatId) {
          setActiveChatId(null);
          setMessages([]);
        }
        toast.success("Conversation deleted");
      } catch (err) {
        console.error("[useProjectChats] Failed to delete chat:", err);
        toast.error("Failed to delete conversation");
      } finally {
        setDeletingChatId(null);
      }
    },
    [deleteChatMutation, activeChatId, deletingChatId]
  );

  const handleClearHistory = useCallback(async () => {
    if (!activeChatId) return;
    try {
      await clearChatMessagesMutation({ chatId: activeChatId });
      setMessages([]);
      toast.success("Chat history cleared");
    } catch (err) {
      console.error("[useProjectChats] Failed to clear chat history:", err);
      toast.error("Failed to clear chat history");
    }
  }, [activeChatId, clearChatMessagesMutation]);

  const checkpointsByMessageId = useMemo(() => {
    const map: Record<string, AiChatCheckpoint> = {};
    if (!chatCheckpoints) return map;
    for (const cp of chatCheckpoints) {
      map[cp.messageId] = cp;
    }
    return map;
  }, [chatCheckpoints]);

  const latestActiveCheckpoint = useMemo(() => {
    if (!chatCheckpoints || chatCheckpoints.length === 0) return undefined;
    for (let i = chatCheckpoints.length - 1; i >= 0; i--) {
      const cp = chatCheckpoints[i];
      if (cp && cp.revertedAt === undefined) return cp;
    }
    return undefined;
  }, [chatCheckpoints]);

  const nextRedoCheckpoint = useMemo(() => {
    if (!chatCheckpoints || chatCheckpoints.length === 0) return undefined;
    return chatCheckpoints.find(
      (cp) => cp.revertedAt !== undefined && cp.canRedo,
    );
  }, [chatCheckpoints]);

  const handleRevertCheckpoint = useCallback(
    async (checkpointId: Id<"project_ai_checkpoints">) => {
      if (revertingCheckpointId || redoingCheckpointId) return;
      setRevertingCheckpointId(checkpointId);
      try {
        const res = await revertToAiCheckpointMutation({
          projectId: projectId as Id<"projects">,
          checkpointId,
        });
        useBackendCanvasStore.getState().setPreviewMode(false);
        useDiskSyncStore.getState().markHardSyncPending(projectId, "ai");
        const studioSummary =
          res.restoredStudioNodesCount > 0 || res.restoredStudioDocsCount > 0
            ? `, ${res.restoredStudioNodesCount} studio nodes`
            : "";
        toast.success(
          `Reverted canvas to pre-edit state (${res.restoredNodesCount} nodes, ${res.restoredEdgesCount} edges${studioSummary}). Safety snapshot saved as v${res.safetyVersionNumber}.`,
        );
      } catch (err) {
        console.error("[useProjectChats] Failed to revert AI checkpoint:", err);
        toast.error(
          err instanceof Error ? err.message : "Failed to revert AI changes",
        );
      } finally {
        setRevertingCheckpointId(null);
      }
    },
    [projectId, revertToAiCheckpointMutation, revertingCheckpointId, redoingCheckpointId],
  );

  const handleRedoCheckpoint = useCallback(
    async (checkpointId: Id<"project_ai_checkpoints">) => {
      if (revertingCheckpointId || redoingCheckpointId) return;
      setRedoingCheckpointId(checkpointId);
      try {
        const res = await redoAiCheckpointMutation({
          projectId: projectId as Id<"projects">,
          checkpointId,
        });
        useBackendCanvasStore.getState().setPreviewMode(false);
        useDiskSyncStore.getState().markHardSyncPending(projectId, "ai");
        const studioSummary =
          res.restoredStudioNodesCount > 0 || res.restoredStudioDocsCount > 0
            ? `, ${res.restoredStudioNodesCount} studio nodes`
            : "";
        toast.success(
          `Redid AI changes (${res.restoredNodesCount} nodes, ${res.restoredEdgesCount} edges${studioSummary}). Safety snapshot saved as v${res.safetyVersionNumber}.`,
        );
      } catch (err) {
        console.error("[useProjectChats] Failed to redo AI checkpoint:", err);
        toast.error(
          err instanceof Error ? err.message : "Failed to redo AI changes",
        );
      } finally {
        setRedoingCheckpointId(null);
      }
    },
    [projectId, redoAiCheckpointMutation, revertingCheckpointId, redoingCheckpointId],
  );

  return {
    chats,
    activeChatId,
    setActiveChatId,
    activeSessionKey,
    convexMessages,
    messages,
    setMessages,
    checkpointsByMessageId,
    latestActiveCheckpoint,
    nextRedoCheckpoint,
    revertingCheckpointId,
    redoingCheckpointId,
    handleRevertCheckpoint,
    handleRedoCheckpoint,
    showHistory,
    setShowHistory,
    searchQuery,
    setSearchQuery,
    deletingChatId,
    filteredChats,
    handleNewChat,
    handleSelectChat,
    handleDeleteChat,
    handleClearHistory,
    createChat,
    addMessage,
    updateMessage,
    updateChatTitleMutation,
    captureAiCheckpoint,
    finalizeAiCheckpoint,
    discardAiCheckpoint,
  };
}
