"use client";

import React, { useCallback, useState } from "react";
import type { Id } from "@workspace/backend/_generated/dataModel";
import { Resizable } from "re-resizable";
import { ChevronLeft, Sparkles } from "lucide-react";
import { useSidebarStore } from "@/lib/stores/sidebarStore";
import {
  useBackendCanvasStore,
  getCombinedCanvasNodes,
} from "@/lib/stores/backendCanvasStore";
import {
  AiPanelProps,
  useProjectChats,
  useCanvasAiAssistant,
  AiPanelHeader,
  AiPanelHistory,
  AiPanelChatView,
} from "./ai-panel";

export function AiPanel({ projectId, isOpen, onClose, setView }: AiPanelProps) {
  const aiPanelWidth = useSidebarStore((s) => s.aiPanelWidth);
  const setAiPanelWidth = useSidebarStore((s) => s.setAiPanelWidth);
  const setAiPanelOpen = useSidebarStore((s) => s.setAiPanelOpen);
  const nodes = useBackendCanvasStore(getCombinedCanvasNodes);
  const edges = useBackendCanvasStore((s) => s.edges);
  const canvasView = useBackendCanvasStore((s) => s.canvasView);
  const [isResizing, setIsResizing] = useState(false);

  const handleAutoLayout = useCallback(() => {
    window.dispatchEvent(
      new CustomEvent("canvas:ai-run-auto-layout", {
        detail: { projectId, manual: true },
      }),
    );
  }, [projectId]);

  const {
    chats,
    activeChatId,
    setActiveChatId,
    activeSessionKey,
    convexMessages,
    messages: persistedMessages,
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
    updateChatTitleMutation,
    captureAiCheckpoint,
    finalizeAiCheckpoint,
    discardAiCheckpoint,
  } = useProjectChats({ projectId });

  const {
    input,
    setInput,
    queuedMessages,
    removeQueuedMessage,
    clearQueuedMessages,
    runQueuedMessages,
    isLoading,
    streamingStatus,
    streamingChatIds,
    messages,
    handleSubmit,
    handleContinue,
    handleStop,
    abortSession,
  } = useCanvasAiAssistant({
    projectId,
    activeChatId,
    activeSessionKey,
    setActiveChatId,
    convexMessages,
    persistedMessages,
    createChat,
    addMessage,
    captureAiCheckpoint,
    finalizeAiCheckpoint,
    discardAiCheckpoint,
    updateChatTitleMutation,
    setView,
  });

  const handleDeleteChatWithAbort = useCallback(
    async (e: React.MouseEvent, chatId: Id<"project_chats">) => {
      abortSession(chatId);
      await handleDeleteChat(e, chatId);
    },
    [abortSession, handleDeleteChat],
  );

  const handleClearHistoryWithAbort = useCallback(async () => {
    if (activeChatId) {
      abortSession(activeChatId);
    }
    await handleClearHistory();
  }, [activeChatId, abortSession, handleClearHistory]);

  return (
    <>
      {/* Floating Trigger Button on Canvas when AI panel is collapsed */}
      <button
        type="button"
        onClick={() => setAiPanelOpen(true)}
        className={`pointer-events-auto absolute top-3.5 right-3.5 z-30 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-sidebar border border-sidebar-border shadow-md text-xs font-semibold text-sidebar-foreground hover:bg-sidebar-accent select-none group transition-all duration-200 ease-in-out ${
          isOpen
            ? "opacity-0 translate-x-4 pointer-events-none scale-95"
            : "opacity-100 translate-x-0 pointer-events-auto scale-100"
        }`}
        title="Open AI Assistant"
      >
        <ChevronLeft className="w-3.5 h-3.5 text-muted-foreground group-hover:-translate-x-0.5 transition-transform" />
        <Sparkles className="w-4 h-4 text-muted-foreground group-hover:text-sidebar-foreground transition-colors" />
        <span className="font-semibold text-[11px]">AI Architect</span>
      </button>

      {/* Resizable Sidebar Panel */}
      <Resizable
        size={{ width: isOpen ? aiPanelWidth : 0, height: "100%" }}
        minWidth={isOpen ? 300 : 0}
        maxWidth={800}
        enable={{ left: isOpen }}
        onResizeStart={() => setIsResizing(true)}
        onResizeStop={(e, direction, ref, d) => {
          setIsResizing(false);
          setAiPanelWidth(aiPanelWidth + d.width);
        }}
        handleClasses={{
          left: "w-1.5 bg-sidebar-border hover:bg-muted-foreground/40 cursor-col-resize transition-colors z-30 hover:w-2",
        }}
        className={`h-full pointer-events-auto shrink-0 flex flex-col bg-sidebar border-l border-sidebar-border shadow-lg z-20 font-sans overflow-hidden ${
          isResizing
            ? ""
            : "transition-[width,opacity] duration-200 ease-in-out"
        } ${
          isOpen ? "opacity-100" : "opacity-0 pointer-events-none border-l-0"
        }`}
      >
        {/* Top Header */}
        <AiPanelHeader
          showHistory={showHistory}
          chatsCount={chats?.length}
          hasMessages={messages.length > 0}
          isLoading={isLoading}
          nodeCount={nodes.length}
          canvasView={canvasView}
          latestActiveCheckpoint={latestActiveCheckpoint}
          nextRedoCheckpoint={nextRedoCheckpoint}
          revertingCheckpointId={revertingCheckpointId}
          redoingCheckpointId={redoingCheckpointId}
          onUndoLatestAiChange={
            latestActiveCheckpoint
              ? () => {
                  void handleRevertCheckpoint(latestActiveCheckpoint._id);
                }
              : undefined
          }
          onRedoLatestAiChange={
            nextRedoCheckpoint
              ? () => {
                  void handleRedoCheckpoint(nextRedoCheckpoint._id);
                }
              : undefined
          }
          onBackToChat={() => setShowHistory(false)}
          onOpenHistory={() => setShowHistory(true)}
          onNewChat={handleNewChat}
          onClearHistory={activeChatId ? handleClearHistoryWithAbort : undefined}
          onClose={onClose}
        />

        {/* Body */}
        {showHistory ? (
          <AiPanelHistory
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            chats={chats}
            filteredChats={filteredChats}
            activeChatId={activeChatId}
            deletingChatId={deletingChatId}
            streamingChatIds={streamingChatIds}
            onSelectChat={handleSelectChat}
            onDeleteChat={handleDeleteChatWithAbort}
            onNewChat={handleNewChat}
          />
        ) : (
          <AiPanelChatView
            sessionKey={activeSessionKey}
            messages={messages}
            queuedMessages={queuedMessages}
            onRemoveQueuedMessage={removeQueuedMessage}
            onClearQueuedMessages={clearQueuedMessages}
            onRunQueuedMessages={runQueuedMessages}
            input={input}
            setInput={setInput}
            isLoading={isLoading}
            streamingStatus={streamingStatus}
            nodeCount={nodes.length}
            edgeCount={edges.length}
            checkpointsByMessageId={checkpointsByMessageId}
            latestActiveCheckpointId={latestActiveCheckpoint?._id}
            nextRedoCheckpointId={nextRedoCheckpoint?._id}
            revertingCheckpointId={revertingCheckpointId}
            redoingCheckpointId={redoingCheckpointId}
            onRevertCheckpoint={(checkpointId) => {
              void handleRevertCheckpoint(checkpointId);
            }}
            onRedoCheckpoint={(checkpointId) => {
              void handleRedoCheckpoint(checkpointId);
            }}
            onAutoLayout={handleAutoLayout}
            onSubmit={handleSubmit}
            onContinue={handleContinue}
            onStop={handleStop}
          />
        )}
      </Resizable>
    </>
  );
}

export * from "./ai-panel";
