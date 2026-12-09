"use client";

import React, { useCallback, useState } from "react";
import type { Id } from "@workspace/backend/_generated/dataModel";
import { Resizable } from "re-resizable";
import { ChevronLeft, Sparkles } from "lucide-react";
import { useSidebarStore } from "@/lib/stores/sidebarStore";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { useAiModelStore } from "@/lib/stores/aiModelStore";
import {
  AiPanelProps,
  useProjectChats,
  useProjectWorkflow,
  useCanvasAiAssistant,
  AiPanelHeader,
  AiPanelWorkflowBar,
  AiPanelRequirementsView,
  AiPanelDesignView,
  AiPanelHistory,
  AiPanelChatView,
  isDesignSpecPrompt,
} from "./ai-panel";

export function AiPanel({ projectId, isOpen, onClose, setView }: AiPanelProps) {
  const aiPanelWidth = useSidebarStore((s) => s.aiPanelWidth);
  const setAiPanelWidth = useSidebarStore((s) => s.setAiPanelWidth);
  const setAiPanelOpen = useSidebarStore((s) => s.setAiPanelOpen);
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const edges = useBackendCanvasStore((s) => s.edges);
  const canvasView = useBackendCanvasStore((s) => s.canvasView);
  const planModeEnabled = useAiModelStore((s) => s.planModeEnabled);
  const [isResizing, setIsResizing] = useState(false);

  const handleAutoLayout = useCallback(() => {
    window.dispatchEvent(
      new CustomEvent("canvas:ai-run-auto-layout", {
        detail: { projectId, manual: true },
      }),
    );
  }, [projectId]);

  // 1. Hook: Manage conversation threads, messages & Convex persistence
  const {
    chats,
    activeChatId,
    setActiveChatId,
    activeSessionKey,
    convexMessages,
    messages: persistedMessages,
    setMessages,
    checkpointsByMessageId,
    latestActiveCheckpoint,
    revertingCheckpointId,
    handleRevertCheckpoint,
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
  } = useProjectChats({ projectId });

  // 2. Hook: Manage Convex project Requirements & Design Plan phases & stages
  const {
    activeTab,
    setActiveTab,
    activePhase,
    setActivePhase,
    phases,
    priorPhases,
    createNewPhase,
    renamePhase,
    isCreatingPhase,
    requirements,
    plan,
    isSavingSpecs,
    saveRequirements,
    savePlan,
    clearPlan,
  } = useProjectWorkflow({ projectId });

  // 3. Hook: Manage canvas AI streaming, tool calls & submission (isolated per session)
  const {
    input,
    setInput,
    isLoading,
    streamingStatus,
    streamingChatIds,
    messages,
    handleSubmit,
    handleStop,
    abortSession,
  } = useCanvasAiAssistant({
    projectId,
    activePhase,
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

  const hasPendingDesignInChat = messages.some(
    (m) =>
      m.role === "assistant" &&
      !m.isStreaming &&
      isDesignSpecPrompt(m.content),
  );

  const handleSelectWorkflowTab = useCallback(
    (tab: typeof activeTab) => {
      setShowHistory(false);
      setActiveTab(tab);
    },
    [setShowHistory, setActiveTab],
  );

  const handleTriggerInBuildChat = useCallback(
    (prompt: string) => {
      setShowHistory(false);
      setActiveTab("implement");
      handleSubmit(undefined, prompt, { forcePlanMode: true });
    },
    [setShowHistory, setActiveTab, handleSubmit],
  );

  const handleRequestRevision = useCallback(() => {
    setShowHistory(false);
    setActiveTab("implement");
    setInput("Revise the design plan: ");
  }, [setShowHistory, setActiveTab, setInput]);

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
          activePhase={activePhase}
          phases={phases}
          isCreatingPhase={isCreatingPhase}
          latestActiveCheckpoint={latestActiveCheckpoint}
          revertingCheckpointId={revertingCheckpointId}
          onUndoLatestAiChange={
            latestActiveCheckpoint
              ? () => {
                  void handleRevertCheckpoint(latestActiveCheckpoint._id);
                }
              : undefined
          }
          onSelectPhase={setActivePhase}
          onCreatePhase={(phaseLabel) => {
            void createNewPhase(phaseLabel);
          }}
          onRenamePhase={(phase, phaseLabel) => {
            void renamePhase(phase, phaseLabel);
          }}
          onBackToChat={() => setShowHistory(false)}
          onOpenHistory={() => setShowHistory(true)}
          onNewChat={() => {
            handleNewChat();
            setActiveTab("implement");
          }}
          onClearHistory={activeChatId ? handleClearHistoryWithAbort : undefined}
          onClose={onClose}
        />

        {!showHistory && planModeEnabled && (
          <AiPanelWorkflowBar
            activeTab={activeTab}
            onSelectTab={handleSelectWorkflowTab}
            requirements={requirements}
            plan={plan}
            nodeCount={nodes.length}
          />
        )}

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
            onSelectChat={(chatId) => {
              handleSelectChat(chatId);
              setActiveTab("implement");
            }}
            onDeleteChat={handleDeleteChatWithAbort}
            onNewChat={() => {
              handleNewChat();
              setActiveTab("implement");
            }}
          />
        ) : planModeEnabled && activeTab === "requirements" ? (
          <AiPanelRequirementsView
            requirements={requirements}
            activePhase={activePhase}
            priorPhases={priorPhases}
            nodes={nodes}
            edges={edges}
            isSaving={isSavingSpecs}
            isLoadingChat={isLoading}
            onSaveRequirements={saveRequirements}
            onAskAiForRequirements={handleTriggerInBuildChat}
            onConfirmAndGenerateDesign={handleTriggerInBuildChat}
          />
        ) : planModeEnabled && activeTab === "design" ? (
          <AiPanelDesignView
            requirements={requirements}
            plan={plan}
            hasPendingDesignInChat={hasPendingDesignInChat}
            activePhase={activePhase}
            isSaving={isSavingSpecs}
            isLoadingChat={isLoading}
            onSavePlan={savePlan}
            onClearPlan={clearPlan}
            onGoToRequirements={() => setActiveTab("requirements")}
            onGoToChat={() => setActiveTab("implement")}
            onTriggerChatAction={handleTriggerInBuildChat}
            onRequestRevision={handleRequestRevision}
            onAutoLayout={handleAutoLayout}
          />
        ) : (
          <AiPanelChatView
            messages={messages}
            setMessages={setMessages}
            input={input}
            setInput={setInput}
            isLoading={isLoading}
            isSavingSpecs={isSavingSpecs}
            streamingStatus={streamingStatus}
            nodeCount={nodes.length}
            edgeCount={edges.length}
            requirements={requirements}
            plan={plan}
            checkpointsByMessageId={checkpointsByMessageId}
            latestActiveCheckpointId={latestActiveCheckpoint?._id}
            revertingCheckpointId={revertingCheckpointId}
            onRevertCheckpoint={(checkpointId) => {
              void handleRevertCheckpoint(checkpointId);
            }}
            onSavePlan={savePlan}
            onUpdateMessage={updateMessage}
            onSelectWorkflowTab={handleSelectWorkflowTab}
            onAutoLayout={handleAutoLayout}
            onSubmit={handleSubmit}
            onStop={handleStop}
          />
        )}
      </Resizable>
    </>
  );
}

export * from "./ai-panel";
