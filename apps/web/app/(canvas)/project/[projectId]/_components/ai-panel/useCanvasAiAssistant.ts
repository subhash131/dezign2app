"use client";

import { useState, useRef, useCallback, useMemo, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useReactFlow } from "@xyflow/react";
import {
  useBackendCanvasStore,
  getCombinedCanvasNodes,
} from "@/lib/stores/backendCanvasStore";
import { useSimulationStore } from "@/lib/stores/simulationStore";
import { useDiskSyncStore } from "@/lib/stores/diskSyncStore";
import { Id, Doc } from "@workspace/backend/_generated/dataModel";
import { toast } from "sonner";
import { BackendCanvasView } from "@/types/canvas";
import {
  type AgentTraceStep,
  CanvasAiRequestPayload,
  CanvasContextReference,
  deduplicateCanvasContextReferences,
  type DirectEditPlanStep,
} from "@workspace/types";
import {
  Message,
  QueuedAiMessage,
  SerializedEndpoint,
  SerializedEvent,
  SerializedNodeData,
} from "./types";
import {
  ARCHITECTURE_TOOL_NAMES,
  SCHEMA_TOOL_NAMES,
  serializeBackendCanvasForAI,
} from "./serializeCanvasForAI";
import {
  buildMentionNodeTree,
  findMentionsInText,
  matchedMentionsToContextReferences,
} from "./nodeMentionUtils";
import { log } from "@/lib/logger";
import { authClient } from "@/lib/auth-client";
import { useAiModelStore } from "@/lib/stores/aiModelStore";
import { resolveCanvasAiRequestTarget } from "@/lib/ai/engineRouting";
import {
  encodeToolDetailComment,
  finalizePendingAgentTrace,
  upsertAgentTraceInContent,
  upsertPlanStepsInContent,
  type ToolActivityDetail,
} from "./aiMessageUtils";
import {
  AI_ERROR_MESSAGE_PREFIX,
  ChatSessionStreamState,
  completeChatSessionStream,
  failChatSessionStream,
  finalizePendingToolMarkers,
  mergeSessionMessages,
  startChatSessionStream,
  stopChatSessionStream,
} from "./chatSessionState";

export { serializeBackendCanvasForAI };

const READ_ONLY_AI_TOOLS = new Set([
  "inspect_canvas_graph",
  "query_canvas_nodes",
  "get_node_details",
  "search_architecture_nodes",
  "traverse_architecture_graph",
  "traverse_canvas_graph",
  "audit_canvas_errors",
  "get_system_design_context",
  "get_webpage_sections",
  "get_webpage_actions",
  "get_webpage_components",
  "get_webpage_hooks",
  "get_webpage_realtime",
  "inspect_studio_tree",
  "inspect_studio_components",
  "deliver_response",
]);

interface UseCanvasAiAssistantOptions {
  projectId: string;
  activePhase?: number;
  activeChatId: Id<"project_chats"> | null;
  activeSessionKey?: string;
  setActiveChatId: (id: Id<"project_chats"> | null) => void;
  convexMessages: Doc<"project_chat_messages">[] | undefined;
  persistedMessages?: Message[];
  createChat: (args: {
    projectId: Id<"projects">;
    title: string;
  }) => Promise<Id<"project_chats">>;
  addMessage: (args: {
    chatId: Id<"project_chats">;
    role: "user" | "assistant";
    content: string;
    references?: CanvasContextReference[];
  }) => Promise<Id<"project_chat_messages"> | unknown>;
  captureAiCheckpoint?: (args: {
    projectId: Id<"projects">;
    chatId: Id<"project_chats">;
  }) => Promise<Id<"project_ai_checkpoints">>;
  finalizeAiCheckpoint?: (args: {
    checkpointId: Id<"project_ai_checkpoints">;
    messageId: Id<"project_chat_messages">;
  }) => Promise<unknown>;
  discardAiCheckpoint?: (args: {
    checkpointId: Id<"project_ai_checkpoints">;
  }) => Promise<unknown>;
  updateChatTitleMutation: (args: {
    chatId: Id<"project_chats">;
    title: string;
  }) => Promise<unknown>;
  setView?: (view: BackendCanvasView) => void;
}

export function useCanvasAiAssistant({
  projectId,
  activePhase,
  activeChatId,
  activeSessionKey,
  setActiveChatId,
  convexMessages,
  persistedMessages = [],
  createChat,
  addMessage,
  captureAiCheckpoint,
  finalizeAiCheckpoint,
  discardAiCheckpoint,
  updateChatTitleMutation,
  setView,
}: UseCanvasAiAssistantOptions) {
  const currentSessionKey = activeSessionKey ?? activeChatId ?? "draft:0";

  const [inputBySession, setInputBySession] = useState<Record<string, string>>(
    {},
  );
  const inputBySessionRef = useRef<Record<string, string>>({});

  const [referencesBySession, setReferencesBySession] = useState<
    Record<string, CanvasContextReference[]>
  >({});
  const referencesBySessionRef = useRef<
    Record<string, CanvasContextReference[]>
  >({});

  const [sessionsByKey, setSessionsByKey] = useState<
    Record<string, ChatSessionStreamState>
  >({});
  const sessionsRef = useRef<Record<string, ChatSessionStreamState>>({});
  const [queuedMessagesBySession, setQueuedMessagesBySession] = useState<
    Record<string, QueuedAiMessage[]>
  >({});
  const queuedMessagesBySessionRef = useRef<Record<string, QueuedAiMessage[]>>(
    {},
  );
  const queuedIdCounterRef = useRef(0);
  const runningLoopSessionsRef = useRef<Set<string>>(new Set());
  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const activeSessionKeyRef = useRef<string>(currentSessionKey);
  activeSessionKeyRef.current = currentSessionKey;
  const activeChatIdRef = useRef<Id<"project_chats"> | null>(activeChatId);
  activeChatIdRef.current = activeChatId;
  const convexMessagesRef = useRef<
    Doc<"project_chat_messages">[] | undefined
  >(convexMessages);
  convexMessagesRef.current = convexMessages;
  const isUnmountedRef = useRef(false);

  const router = useRouter();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  const reactFlow = useReactFlow();

  useEffect(() => {
    isUnmountedRef.current = false;
    const controllers = abortControllersRef.current;
    const runningLoops = runningLoopSessionsRef.current;
    return () => {
      isUnmountedRef.current = true;
      for (const controller of controllers.values()) {
        controller.abort();
      }
      controllers.clear();
      runningLoops.clear();
    };
  }, []);

  const setInputForSession = useCallback((key: string, value: string) => {
    const next = { ...inputBySessionRef.current };
    if (value) {
      next[key] = value;
    } else {
      delete next[key];
    }
    inputBySessionRef.current = next;
    setInputBySession(next);
  }, []);

  const setInput = useCallback(
    (value: string) => {
      setInputForSession(activeSessionKeyRef.current, value);
    },
    [setInputForSession],
  );

  const setReferencesForSession = useCallback(
    (key: string, refs: CanvasContextReference[]) => {
      const next = { ...referencesBySessionRef.current };
      const deduped = deduplicateCanvasContextReferences(refs);
      if (deduped.length > 0) {
        next[key] = deduped;
      } else {
        delete next[key];
      }
      referencesBySessionRef.current = next;
      setReferencesBySession(next);
    },
    [],
  );

  const setSelectedReferences = useCallback(
    (refs: CanvasContextReference[]) => {
      setReferencesForSession(activeSessionKeyRef.current, refs);
    },
    [setReferencesForSession],
  );

  const updateSession = useCallback(
    (
      key: string,
      updater: (prev: ChatSessionStreamState) => ChatSessionStreamState | null,
    ) => {
      const currentMap = sessionsRef.current;
      const prevSession = currentMap[key] ?? {
        isLoading: false,
        streamingStatus: "",
        baselineConvexCount: null,
        optimisticUserMessage: null,
        streamingMessage: null,
        transientMessages: [],
      };
      const nextSession = updater(prevSession);
      const nextMap = { ...currentMap };
      if (nextSession === null) {
        delete nextMap[key];
      } else {
        nextMap[key] = nextSession;
      }
      sessionsRef.current = nextMap;
      setSessionsByKey(nextMap);
    },
    [],
  );

  const setQueueForSession = useCallback(
    (
      key: string,
      updater: (prev: QueuedAiMessage[]) => QueuedAiMessage[],
    ) => {
      const currentMap = queuedMessagesBySessionRef.current;
      const prevList = currentMap[key] ?? [];
      const nextList = updater(prevList);
      const nextMap = { ...currentMap };
      if (nextList.length > 0) {
        nextMap[key] = nextList;
      } else {
        delete nextMap[key];
      }
      queuedMessagesBySessionRef.current = nextMap;
      setQueuedMessagesBySession(nextMap);
    },
    [],
  );

  const enqueueMessageForSession = useCallback(
    (
      key: string,
      params: {
        content: string;
        references?: CanvasContextReference[];
      },
    ): QueuedAiMessage => {
      queuedIdCounterRef.current += 1;
      const item: QueuedAiMessage = {
        id: `queued_${Date.now()}_${queuedIdCounterRef.current}`,
        content: params.content,
        ...(params.references && params.references.length > 0
          ? { references: params.references }
          : {}),
        queuedAt: new Date(),
      };
      setQueueForSession(key, (prev) => [...prev, item]);
      return item;
    },
    [setQueueForSession],
  );

  const shiftQueuedMessageForSession = useCallback(
    (key: string): QueuedAiMessage | undefined => {
      const currentList = queuedMessagesBySessionRef.current[key];
      if (!currentList || currentList.length === 0) return undefined;
      const [head, ...rest] = currentList;
      const nextMap = { ...queuedMessagesBySessionRef.current };
      if (rest.length > 0) {
        nextMap[key] = rest;
      } else {
        delete nextMap[key];
      }
      queuedMessagesBySessionRef.current = nextMap;
      setQueuedMessagesBySession(nextMap);
      return head;
    },
    [],
  );

  const migrateSessionKey = useCallback((fromKey: string, toKey: string) => {
    if (fromKey === toKey) return;
    const controller = abortControllersRef.current.get(fromKey);
    if (controller) {
      abortControllersRef.current.delete(fromKey);
      abortControllersRef.current.set(toKey, controller);
    }

    if (runningLoopSessionsRef.current.has(fromKey)) {
      runningLoopSessionsRef.current.delete(fromKey);
      runningLoopSessionsRef.current.add(toKey);
    }

    const currentMap = sessionsRef.current;
    const existing = currentMap[fromKey];
    if (existing) {
      const nextMap = { ...currentMap };
      delete nextMap[fromKey];
      nextMap[toKey] = existing;
      sessionsRef.current = nextMap;
      setSessionsByKey(nextMap);
    }

    const existingQueue = queuedMessagesBySessionRef.current[fromKey];
    if (existingQueue && existingQueue.length > 0) {
      const nextQueueMap = { ...queuedMessagesBySessionRef.current };
      delete nextQueueMap[fromKey];
      nextQueueMap[toKey] = [
        ...existingQueue,
        ...(nextQueueMap[toKey] ?? []),
      ];
      queuedMessagesBySessionRef.current = nextQueueMap;
      setQueuedMessagesBySession(nextQueueMap);
    }

    const existingInput = inputBySessionRef.current[fromKey];
    if (existingInput) {
      const nextInputMap = { ...inputBySessionRef.current };
      delete nextInputMap[fromKey];
      if (!nextInputMap[toKey]) {
        nextInputMap[toKey] = existingInput;
      }
      inputBySessionRef.current = nextInputMap;
      setInputBySession(nextInputMap);
    }

    const existingRefs = referencesBySessionRef.current[fromKey];
    if (existingRefs && existingRefs.length > 0) {
      const nextRefsMap = { ...referencesBySessionRef.current };
      delete nextRefsMap[fromKey];
      if (!nextRefsMap[toKey]) {
        nextRefsMap[toKey] = existingRefs;
      }
      referencesBySessionRef.current = nextRefsMap;
      setReferencesBySession(nextRefsMap);
    }
  }, []);

  const abortSession = useCallback(
    (targetSessionKey: string) => {
      const controller = abortControllersRef.current.get(targetSessionKey);
      if (controller) {
        abortControllersRef.current.delete(targetSessionKey);
        controller.abort();
      }
      runningLoopSessionsRef.current.delete(targetSessionKey);
      if (sessionsRef.current[targetSessionKey]) {
        updateSession(targetSessionKey, () => null);
      }
      setQueueForSession(targetSessionKey, () => []);
      setInputForSession(targetSessionKey, "");
      setReferencesForSession(targetSessionKey, []);
    },
    [updateSession, setQueueForSession, setInputForSession, setReferencesForSession],
  );

  const handleStop = useCallback(() => {
    const targetKey = activeSessionKeyRef.current;
    const controller = abortControllersRef.current.get(targetKey);
    if (controller) {
      abortControllersRef.current.delete(targetKey);
      controller.abort();
    }
    updateSession(targetKey, (prev) => stopChatSessionStream(prev));
    toast.info("AI generation stopped");
  }, [updateSession]);

  const executeSingleTurn = useCallback(
    async (
      initialSessionKey: string,
      turn: {
        userMessage: string;
        references: CanvasContextReference[];
        baselineConvexCount: number | null;
      },
    ): Promise<{
      sessionKey: string;
      shouldContinueQueue: boolean;
      nextBaselineConvexCount: number | null;
    }> => {
      const { userMessage, references: submittedReferences, baselineConvexCount } =
        turn;

      let sessionKey = initialSessionKey;
      let targetChatId: Id<"project_chats"> | null = initialSessionKey.startsWith(
        "draft:",
      )
        ? null
        : (initialSessionKey as Id<"project_chats">);

      const abortController = new AbortController();
      abortControllersRef.current.set(sessionKey, abortController);

      const isActiveRequest = () =>
        !abortController.signal.aborted &&
        abortControllersRef.current.get(sessionKey) === abortController;

      updateSession(sessionKey, (prev) =>
        startChatSessionStream(prev, {
          userMessage,
          ...(submittedReferences.length > 0
            ? { references: submittedReferences }
            : {}),
          baselineConvexCount,
        }),
      );

      if (!targetChatId && projectId) {
        try {
          const newChatId = await createChat({
            projectId: projectId as Id<"projects">,
            title:
              userMessage.substring(0, 40) +
              (userMessage.length > 40 ? "..." : ""),
          });
          if (!isActiveRequest()) {
            return {
              sessionKey,
              shouldContinueQueue: false,
              nextBaselineConvexCount: baselineConvexCount,
            };
          }
          targetChatId = newChatId;
          migrateSessionKey(sessionKey, newChatId);
          sessionKey = newChatId;
          if (activeSessionKeyRef.current === initialSessionKey) {
            setActiveChatId(newChatId);
          }
        } catch (err) {
          if (!isActiveRequest()) {
            return {
              sessionKey,
              shouldContinueQueue: false,
              nextBaselineConvexCount: baselineConvexCount,
            };
          }
          console.error("[useCanvasAiAssistant] Failed to create chat:", err);
          const errMsg =
            err instanceof Error ? err.message : "Failed to create conversation";
          toast.error("Failed to create conversation");
          abortControllersRef.current.delete(sessionKey);
          updateSession(sessionKey, (prev) =>
            failChatSessionStream(
              prev,
              `${AI_ERROR_MESSAGE_PREFIX} Failed to create conversation: ${errMsg}`,
            ),
          );
          return {
            sessionKey,
            shouldContinueQueue: false,
            nextBaselineConvexCount: baselineConvexCount,
          };
        }
      } else if (
        targetChatId &&
        (!convexMessagesRef.current || convexMessagesRef.current.length === 0) &&
        (baselineConvexCount === null || baselineConvexCount === 0)
      ) {
        updateChatTitleMutation({
          chatId: targetChatId,
          title:
            userMessage.substring(0, 40) +
            (userMessage.length > 40 ? "..." : ""),
        }).catch(() => {});
      }

      if (!targetChatId) {
        if (abortControllersRef.current.get(sessionKey) === abortController) {
          abortControllersRef.current.delete(sessionKey);
          updateSession(sessionKey, () => null);
        }
        return {
          sessionKey,
          shouldContinueQueue: false,
          nextBaselineConvexCount: baselineConvexCount,
        };
      }

      let didPersistUser = false;
      await addMessage({
        chatId: targetChatId,
        role: "user",
        content: userMessage,
        ...(submittedReferences.length > 0
          ? { references: submittedReferences }
          : {}),
      })
        .then(() => {
          didPersistUser = true;
          updateSession(sessionKey, (prev) => ({
            ...prev,
            optimisticUserMessage: null,
          }));
        })
        .catch(console.error);

      if (!isActiveRequest()) {
        return {
          sessionKey,
          shouldContinueQueue: false,
          nextBaselineConvexCount: baselineConvexCount,
        };
      }

      let assistantContent = "";
      let assistantReasoning = "";
      let agentTraceSteps: AgentTraceStep[] = [];
      let didFail = false;
      let didPersistAssistant = false;
      let checkpointId: Id<"project_ai_checkpoints"> | null = null;

      const syncAgentTraceToContent = () => {
        if (agentTraceSteps.length > 0) {
          assistantContent = upsertAgentTraceInContent(
            assistantContent,
            agentTraceSteps,
          );
        }
      };

      try {
        if (captureAiCheckpoint && targetChatId && projectId) {
          try {
            checkpointId = await captureAiCheckpoint({
              projectId: projectId as Id<"projects">,
              chatId: targetChatId,
            });
          } catch (cpErr) {
            console.warn("[useCanvasAiAssistant] Failed to capture pre-edit checkpoint:", cpErr);
          }
        }

        if (!isActiveRequest()) {
          if (checkpointId && discardAiCheckpoint) {
            await discardAiCheckpoint({ checkpointId }).catch(() => {});
            checkpointId = null;
          }
          return {
            sessionKey,
            shouldContinueQueue: false,
            nextBaselineConvexCount: baselineConvexCount,
          };
        }

        const liveStoreState = useBackendCanvasStore.getState();
        const currentStoreNodes = getCombinedCanvasNodes(liveStoreState);
        const knownNodeIds = currentStoreNodes.map((n) => n.id);
        const beforeNodeIds = new Set(knownNodeIds);

        const canvasStateContext =
          submittedReferences.length > 0
            ? undefined
            : serializeBackendCanvasForAI(
                currentStoreNodes as Array<{
                  id: string;
                  type: string;
                  data?: SerializedNodeData;
                }>,
                liveStoreState.edges,
                {
                  endpoints: liveStoreState.endpoints as SerializedEndpoint[],
                  events: liveStoreState.events as SerializedEvent[],
                },
              );

        const viewportCenter = reactFlow.screenToFlowPosition({
          x: window.innerWidth / 2,
          y: window.innerHeight / 2,
        });

        let token: string | undefined;
        try {
          const tokenRes = await authClient.convex.token({
            fetchOptions: { throw: false },
          });
          token = tokenRes?.data?.token || undefined;
        } catch {
          // Server route will attempt cookie-based fallback if available
        }

        if (!isActiveRequest()) {
          return {
            sessionKey,
            shouldContinueQueue: false,
            nextBaselineConvexCount: baselineConvexCount,
          };
        }

        const modelState = useAiModelStore.getState();
        const llmConfig = modelState.getActiveLlmConfig();
        const activeSelection = modelState.activeSelection;
        const activeConnection =
          activeSelection.mode === "connection"
            ? modelState.connections.find(
                (c) => c._id === activeSelection.connectionId,
              )
            : undefined;
        const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
        const { fetchUrl, isDirectSidecar } =
          await resolveCanvasAiRequestTarget({
            targetBaseUrl: activeConnection?.baseURL,
            convexUrl,
          });

        if (!isActiveRequest()) {
          return {
            sessionKey,
            shouldContinueQueue: false,
            nextBaselineConvexCount: baselineConvexCount,
          };
        }

        const requestPayload: CanvasAiRequestPayload = {
          projectId,
          chatId: targetChatId,
          ...(typeof activePhase === "number" ? { phase: activePhase } : {}),
          ...(canvasStateContext !== undefined ? { canvasStateContext } : {}),
          ...(submittedReferences.length > 0
            ? { references: submittedReferences }
            : {}),
          knownNodeIds,
          ...(isDirectSidecar && convexUrl ? { convexUrl } : {}),
          token,
          viewportCenter,
          ...(llmConfig ? { llmConfig } : {}),
        };

        const res = await fetch(fetchUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(isDirectSidecar && token
              ? { Authorization: `Bearer ${token}` }
              : {}),
          },
          signal: abortController.signal,
          body: JSON.stringify(requestPayload),
        });

        if (!res.ok) {
          const errorText = await res.text().catch(() => "");
          throw new Error(
            errorText
              ? `API request failed (${res.status}): ${errorText}`
              : `API request failed (${res.status})`,
          );
        }

        const reader = res.body?.getReader();
        if (!reader) throw new Error("No stream response available");

        const decoder = new TextDecoder();
        let ndjsonBuffer = "";
        let shouldRunAutoLayout = false;
        const addedNodeIdsFromStream: string[] = [];
        let langGraphStudioNodeIdToOpen: string | null = null;
        const pendingToolLinesById = new Map<string, string>();
        const pendingToolLinesByName = new Map<string, string[]>();

        const attachToolToAgentTrace = (
          phase: "start" | "end",
          payload: {
            id?: string;
            name: string;
            summary: string;
            agentStepId?: string;
            status?: "done" | "error";
            error?: string;
          },
        ) => {
          if (agentTraceSteps.length === 0) return;
          let targetIdx = payload.agentStepId
            ? agentTraceSteps.findIndex((s) => s.id === payload.agentStepId)
            : -1;
          if (targetIdx === -1) {
            for (let i = agentTraceSteps.length - 1; i >= 0; i--) {
              if (agentTraceSteps[i]?.status === "running") {
                targetIdx = i;
                break;
              }
            }
          }
          if (targetIdx === -1) {
            targetIdx = agentTraceSteps.length - 1;
          }
          const step = agentTraceSteps[targetIdx];
          if (!step) return;
          const existingTools = [...(step.tools ?? [])];
          if (phase === "start") {
            existingTools.push({
              ...(payload.id ? { id: payload.id } : {}),
              name: payload.name,
              summary: payload.summary || payload.name,
              status: "running",
            });
          } else {
            let matchIdx = payload.id
              ? existingTools.findIndex((t) => t.id === payload.id)
              : -1;
            if (matchIdx === -1) {
              matchIdx = existingTools.findIndex(
                (t) => t.name === payload.name && t.status === "running",
              );
            }
            const nextTool = {
              ...(payload.id ? { id: payload.id } : {}),
              name: payload.name,
              summary: payload.summary || payload.name,
              status: payload.status ?? "done",
              ...(payload.error ? { error: payload.error } : {}),
            };
            if (matchIdx >= 0) {
              existingTools[matchIdx] = nextTool;
            } else {
              existingTools.push(nextTool);
            }
          }
          agentTraceSteps = agentTraceSteps.map((s, idx) =>
            idx === targetIdx ? { ...s, tools: existingTools } : s,
          );
          syncAgentTraceToContent();
        };

        const formatToolMarkerLine = (
          kind: "running" | "success" | "error",
          name: string,
          summary: string,
          error?: string,
          detail?: ToolActivityDetail,
        ) => {
          const detailSuffix = encodeToolDetailComment(detail);
          if (kind === "running") {
            return `*⏳ Tool running: \`${name}\`*${summary}${detailSuffix}`;
          }
          if (kind === "error") {
            const cleanErr =
              typeof error === "string" && error.trim()
                ? ` :: ${error.replace(/\s+/g, " ").trim().slice(0, 420)}`
                : "";
            return `*❌ Tool failed: \`${name}\`*${summary}${cleanErr}${detailSuffix}`;
          }
          return `*🔧 Tool used: \`${name}\`*${summary}${detailSuffix}`;
        };

        interface AssistantStreamEvent {
          type?: string;
          id?: unknown;
          agent?: unknown;
          label?: unknown;
          isSubagent?: unknown;
          detail?: unknown;
          startedAt?: unknown;
          phase?: string;
          status?: string;
          summary?: unknown;
          finishedAt?: unknown;
          content?: string;
          steps?: unknown;
          message?: string;
          args?: unknown;
          name?: string;
          agentStepId?: unknown;
          output?: unknown;
          error?: unknown;
          action?: string;
          addedNodeIds?: unknown;
          nodeId?: unknown;
          resetTrace?: unknown;
        }

        const processStreamLine = (line: string) => {
          if (!isActiveRequest()) return;
          const trimmed = line.trim();
          if (!trimmed) return;
          let data: AssistantStreamEvent;
          try {
            data = JSON.parse(trimmed) as AssistantStreamEvent;
          } catch {
            console.error(
              "[useCanvasAiAssistant] Failed to parse chunk line",
              trimmed,
            );
            return;
          }

          if (data.type === "agent_event") {
            const stepId =
              typeof data.id === "string" && data.id
                ? data.id
                : `agent_${agentTraceSteps.length + 1}_${String(data.agent || "step")}`;
            const label =
              typeof data.label === "string" && data.label
                ? data.label
                : String(data.agent || "Agent");
            const isSubagent = Boolean(data.isSubagent);
            const existingIdx = agentTraceSteps.findIndex((s) => s.id === stepId);

            if (data.phase === "start") {
              const nextStep: AgentTraceStep = {
                id: stepId,
                agent: String(data.agent || "agent"),
                label,
                status: "running",
                isSubagent,
                ...(typeof data.detail === "string" && data.detail
                  ? { detail: data.detail }
                  : {}),
                startedAt:
                  typeof data.startedAt === "number" ? data.startedAt : Date.now(),
              };
              if (existingIdx >= 0) {
                agentTraceSteps = agentTraceSteps.map((s, i) =>
                  i === existingIdx ? { ...s, ...nextStep } : s,
                );
              } else {
                agentTraceSteps = [...agentTraceSteps, nextStep];
              }
              syncAgentTraceToContent();
              updateSession(sessionKey, (prev) => ({
                ...prev,
                streamingStatus: `${label}...`,
                streamingMessage: prev.streamingMessage
                  ? { ...prev.streamingMessage, content: assistantContent }
                  : {
                      role: "assistant",
                      content: assistantContent,
                      reasoning: assistantReasoning,
                      isStreaming: true,
                      timestamp: new Date(),
                    },
              }));
            } else if (data.phase === "end") {
              const nextStatus = data.status === "error" ? "error" : "done";
              const agentName = String(data.agent || "agent");
              let targetIdx = existingIdx;
              if (targetIdx < 0) {
                for (let i = agentTraceSteps.length - 1; i >= 0; i--) {
                  const candidate = agentTraceSteps[i];
                  if (
                    candidate &&
                    candidate.agent === agentName &&
                    candidate.status === "running"
                  ) {
                    targetIdx = i;
                    break;
                  }
                }
              }
              if (targetIdx >= 0) {
                agentTraceSteps = agentTraceSteps.map((s, i) =>
                  i === targetIdx
                    ? {
                        ...s,
                        status: nextStatus,
                        ...(s.tools && s.tools.some((t) => t.status === "running")
                          ? {
                              tools: s.tools.map((t) =>
                                t.status === "running"
                                  ? { ...t, status: nextStatus }
                                  : t,
                              ),
                            }
                          : {}),
                        ...(typeof data.summary === "string" && data.summary
                          ? { summary: data.summary }
                          : {}),
                        finishedAt:
                          typeof data.finishedAt === "number"
                            ? data.finishedAt
                            : Date.now(),
                      }
                    : s,
                );
              } else {
                agentTraceSteps = [
                  ...agentTraceSteps,
                  {
                    id: stepId,
                    agent: String(data.agent || "agent"),
                    label,
                    status: nextStatus,
                    isSubagent,
                    ...(typeof data.summary === "string" && data.summary
                      ? { summary: data.summary }
                      : {}),
                    finishedAt:
                      typeof data.finishedAt === "number"
                        ? data.finishedAt
                        : Date.now(),
                  },
                ];
              }
              syncAgentTraceToContent();
              updateSession(sessionKey, (prev) => ({
                ...prev,
                ...(typeof data.summary === "string" && data.summary
                  ? { streamingStatus: data.summary }
                  : {}),
                streamingMessage: prev.streamingMessage
                  ? { ...prev.streamingMessage, content: assistantContent }
                  : {
                      role: "assistant",
                      content: assistantContent,
                      reasoning: assistantReasoning,
                      isStreaming: true,
                      timestamp: new Date(),
                    },
              }));
            }
          } else if (data.type === "reasoning" && typeof data.content === "string") {
            assistantReasoning += data.content;
            updateSession(sessionKey, (prev) => ({
              ...prev,
              streamingMessage: prev.streamingMessage
                ? { ...prev.streamingMessage, reasoning: assistantReasoning }
                : {
                    role: "assistant",
                    content: assistantContent,
                    reasoning: assistantReasoning,
                    isStreaming: true,
                    timestamp: new Date(),
                  },
            }));
          } else if (data.type === "text") {
            assistantContent += data.content;
            updateSession(sessionKey, (prev) => ({
              ...prev,
              streamingMessage: prev.streamingMessage
                ? { ...prev.streamingMessage, content: assistantContent }
                : {
                    role: "assistant",
                    content: assistantContent,
                    reasoning: assistantReasoning,
                    isStreaming: true,
                    timestamp: new Date(),
                  },
            }));
          } else if (
            data.type === "plan_steps" &&
            Array.isArray(data.steps) &&
            data.steps.length > 0
          ) {
            const steps = data.steps as DirectEditPlanStep[];
            assistantContent = upsertPlanStepsInContent(assistantContent, steps);
            const activeStep = steps.find((s) => s.status === "in_progress");
            updateSession(sessionKey, (prev) => ({
              ...prev,
              ...(activeStep
                ? { streamingStatus: `Step ${activeStep.order}/${steps.length}: ${activeStep.title}...` }
                : {}),
              streamingMessage: prev.streamingMessage
                ? { ...prev.streamingMessage, content: assistantContent }
                : {
                    role: "assistant",
                    content: assistantContent,
                    reasoning: assistantReasoning,
                    isStreaming: true,
                    timestamp: new Date(),
                  },
            }));
          } else if (data.type === "tool_call") {
            const toolName = typeof data.name === "string" ? data.name : "";
            const argsStr = typeof data.message === "string" ? data.message : "";
            const detail: ToolActivityDetail | undefined =
              data.args && typeof data.args === "object"
                ? { args: data.args as Record<string, unknown> }
                : undefined;
            const lineText = formatToolMarkerLine(
              "running",
              toolName,
              argsStr,
              undefined,
              detail,
            );
            const prefix =
              assistantContent && !assistantContent.endsWith("\n") ? "\n" : "";
            assistantContent += `${prefix}${lineText}\n`;

            if (typeof data.id === "string" && data.id) {
              pendingToolLinesById.set(data.id, lineText);
            } else {
              const list = pendingToolLinesByName.get(toolName) ?? [];
              list.push(lineText);
              pendingToolLinesByName.set(toolName, list);
            }

            attachToolToAgentTrace("start", {
              id: typeof data.id === "string" ? data.id : undefined,
              name: toolName,
              summary: argsStr || toolName,
              agentStepId:
                typeof data.agentStepId === "string" ? data.agentStepId : undefined,
            });

            if (setView) {
              if (SCHEMA_TOOL_NAMES.has(toolName)) {
                setView("schema");
              } else if (ARCHITECTURE_TOOL_NAMES.has(toolName)) {
                setView("architecture");
              }
            }

            updateSession(sessionKey, (prev) => ({
              ...prev,
              streamingStatus:
                toolName === "inspect_canvas_graph"
                  ? argsStr
                    ? argsStr.endsWith("...")
                      ? argsStr
                      : `${argsStr}...`
                    : "Inspecting canvas..."
                  : `Applying: ${toolName}...`,
              streamingMessage: prev.streamingMessage
                ? { ...prev.streamingMessage, content: assistantContent }
                : {
                    role: "assistant",
                    content: assistantContent,
                    reasoning: assistantReasoning,
                    isStreaming: true,
                    timestamp: new Date(),
                  },
            }));
          } else if (data.type === "tool_result") {
            const toolName = typeof data.name === "string" ? data.name : "";
            const argsStr = typeof data.message === "string" ? data.message : "";
            const status = data.status === "error" ? "error" : "success";
            const detail: ToolActivityDetail | undefined =
              (data.args && typeof data.args === "object") || data.output !== undefined
                ? {
                    ...(data.args && typeof data.args === "object"
                      ? { args: data.args as Record<string, unknown> }
                      : {}),
                    ...(data.output !== undefined ? { output: data.output } : {}),
                  }
                : undefined;
            const nextLine = formatToolMarkerLine(
              status,
              toolName,
              argsStr,
              typeof data.error === "string" ? data.error : undefined,
              detail,
            );

            let previousLine: string | undefined;
            if (typeof data.id === "string" && data.id) {
              previousLine = pendingToolLinesById.get(data.id);
              pendingToolLinesById.delete(data.id);
            }
            if (!previousLine) {
              const queue = pendingToolLinesByName.get(toolName);
              if (queue && queue.length > 0) {
                previousLine = queue.shift();
              }
            }

            if (previousLine && assistantContent.includes(previousLine)) {
              assistantContent = assistantContent.replace(previousLine, nextLine);
            } else {
              const prefix =
                assistantContent && !assistantContent.endsWith("\n") ? "\n" : "";
              assistantContent += `${prefix}${nextLine}\n`;
            }

            attachToolToAgentTrace("end", {
              id: typeof data.id === "string" ? data.id : undefined,
              name: toolName,
              summary: argsStr || toolName,
              agentStepId:
                typeof data.agentStepId === "string" ? data.agentStepId : undefined,
              status: status === "error" ? "error" : "done",
              error: typeof data.error === "string" ? data.error : undefined,
            });

            if (status !== "error" && toolName && !READ_ONLY_AI_TOOLS.has(toolName)) {
              useDiskSyncStore.getState().markHardSyncPending(projectId, "ai");
            }

            updateSession(sessionKey, (prev) => ({
              ...prev,
              streamingStatus:
                status === "error"
                  ? `Tool failed: ${data.name}`
                  : data.name === "inspect_canvas_graph"
                    ? data.message || "Analyzing canvas..."
                    : `Applied: ${data.name}`,
              streamingMessage: prev.streamingMessage
                ? { ...prev.streamingMessage, content: assistantContent }
                : {
                    role: "assistant",
                    content: assistantContent,
                    reasoning: assistantReasoning,
                    isStreaming: true,
                    timestamp: new Date(),
                  },
            }));
          } else if (data.type === "canvas_action") {
            if (data.action === "run_auto_layout") {
              shouldRunAutoLayout = true;
              if (Array.isArray(data.addedNodeIds)) {
                for (const id of data.addedNodeIds) {
                  if (
                    typeof id === "string" &&
                    id.trim() &&
                    !addedNodeIdsFromStream.includes(id.trim())
                  ) {
                    addedNodeIdsFromStream.push(id.trim());
                  }
                }
              }
            } else if (
              data.action === "open_langgraph_studio" &&
              typeof data.nodeId === "string" &&
              data.nodeId.trim()
            ) {
              langGraphStudioNodeIdToOpen = data.nodeId.trim();
            }
          } else if (data.type === "status") {
            const statusText =
              typeof data.message === "string" && data.message.trim()
                ? data.message.trim()
                : "Model unavailable, trying again...";
            if (data.resetTrace === true) {
              agentTraceSteps = [];
              assistantReasoning = "";
              assistantContent = assistantContent
                .replace(/^<!--\s*AGENT_TRACE:[\s\S]*?\s*-->\n?/gm, "")
                .trimStart();
            }
            updateSession(sessionKey, (prev) => ({
              ...prev,
              streamingStatus: statusText,
              streamingMessage: prev.streamingMessage
                ? {
                    ...prev.streamingMessage,
                    content: assistantContent,
                    reasoning: assistantReasoning,
                  }
                : {
                    role: "assistant",
                    content: assistantContent,
                    reasoning: assistantReasoning,
                    isStreaming: true,
                    timestamp: new Date(),
                  },
            }));
          } else if (data.type === "error") {
            throw new Error(data.message || "AI stream error");
          }
        };

        while (true) {
          if (!isActiveRequest()) break;

          const { done, value } = await reader.read();
          if (done) {
            ndjsonBuffer += decoder.decode();
            if (ndjsonBuffer.trim()) {
              processStreamLine(ndjsonBuffer);
              ndjsonBuffer = "";
            }
            break;
          }

          ndjsonBuffer += decoder.decode(value, { stream: true });
          const lines = ndjsonBuffer.split("\n");
          ndjsonBuffer = lines.pop() ?? "";
          for (const line of lines) {
            processStreamLine(line);
          }
        }

        const addedNodeIds =
          addedNodeIdsFromStream.length > 0
            ? addedNodeIdsFromStream
            : getCombinedCanvasNodes(useBackendCanvasStore.getState())
                .filter((n) => !beforeNodeIds.has(n.id))
                .map((n) => n.id);

        if (shouldRunAutoLayout && addedNodeIds.length > 0 && isActiveRequest()) {
          window.dispatchEvent(
            new CustomEvent("canvas:ai-run-auto-layout", {
              detail: { projectId, addedNodeIds },
            }),
          );
        }

        // Finalize any leftover running markers if the stream ended before tool_result
        assistantContent = finalizePendingToolMarkers(
          assistantContent,
          "Tool execution did not complete before the stream ended",
        );
        if (agentTraceSteps.length > 0) {
          agentTraceSteps = finalizePendingAgentTrace(agentTraceSteps);
          syncAgentTraceToContent();
        }

        if (isActiveRequest()) {
          updateSession(sessionKey, (prev) => ({
            ...prev,
            streamingMessage: prev.streamingMessage
              ? {
                  ...prev.streamingMessage,
                  content: assistantContent || prev.streamingMessage.content,
                  isStreaming: false,
                }
              : null,
          }));
        }

        if (assistantContent && targetChatId && isActiveRequest()) {
          try {
            const savedMsgId = await addMessage({
              chatId: targetChatId,
              role: "assistant",
              content: assistantContent,
            });
            didPersistAssistant = true;
            if (checkpointId && finalizeAiCheckpoint && typeof savedMsgId === "string") {
              await finalizeAiCheckpoint({
                checkpointId,
                messageId: savedMsgId as Id<"project_chat_messages">,
              }).catch(console.error);
              checkpointId = null;
            }
          } catch (err) {
            console.error(err);
          }
        } else if (checkpointId && discardAiCheckpoint && isActiveRequest()) {
          await discardAiCheckpoint({ checkpointId }).catch(() => {});
          checkpointId = null;
        }

        if (langGraphStudioNodeIdToOpen && isActiveRequest()) {
          const targetPath = `/project/${projectId}/langgraph/${langGraphStudioNodeIdToOpen}`;
          if (pathnameRef.current !== targetPath) {
            router.push(targetPath);
          }
        }
      } catch (error) {
        if (
          (error instanceof Error && error.name === "AbortError") ||
          abortController.signal.aborted ||
          abortControllersRef.current.get(sessionKey) !== abortController
        ) {
          log("[useCanvasAiAssistant] Generation cancelled by user.");
          if (checkpointId && targetChatId && assistantContent.trim()) {
            if (agentTraceSteps.length > 0) {
              agentTraceSteps = finalizePendingAgentTrace(
                agentTraceSteps,
                "Generation stopped before step completed",
              );
              syncAgentTraceToContent();
            }
            const finalizedStopped = finalizePendingToolMarkers(
              assistantContent,
              "Generation stopped before tool completed",
            );
            try {
              const savedMsgId = await addMessage({
                chatId: targetChatId,
                role: "assistant",
                content: finalizedStopped,
              });
              if (finalizeAiCheckpoint && typeof savedMsgId === "string") {
                await finalizeAiCheckpoint({
                  checkpointId,
                  messageId: savedMsgId as Id<"project_chat_messages">,
                }).catch(console.error);
              }
              updateSession(sessionKey, (prev) => ({
                ...prev,
                transientMessages: [],
              }));
            } catch {
              if (discardAiCheckpoint) {
                await discardAiCheckpoint({ checkpointId }).catch(() => {});
              }
            }
          } else if (checkpointId && discardAiCheckpoint) {
            await discardAiCheckpoint({ checkpointId }).catch(() => {});
          }
          checkpointId = null;
          return {
            sessionKey,
            shouldContinueQueue: false,
            nextBaselineConvexCount: baselineConvexCount,
          };
        }
        console.error("[useCanvasAiAssistant] Submission error:", error);
        const errorMessage =
          error instanceof Error ? error.message : "Unknown error";
        const errorContent = `${AI_ERROR_MESSAGE_PREFIX} ${errorMessage}`;
        toast.error(errorMessage);
        didFail = true;

        if (agentTraceSteps.length > 0) {
          agentTraceSteps = finalizePendingAgentTrace(agentTraceSteps, errorMessage);
          syncAgentTraceToContent();
        }

        updateSession(sessionKey, (prev) =>
          failChatSessionStream(
            prev && prev.streamingMessage && agentTraceSteps.length > 0
              ? {
                  ...prev,
                  streamingMessage: {
                    ...prev.streamingMessage,
                    content: assistantContent,
                  },
                }
              : prev,
            errorContent,
          ),
        );

        if (targetChatId) {
          const pendingCheckpointId = checkpointId;
          const combinedErr = assistantContent.trim()
            ? `${finalizePendingToolMarkers(assistantContent, errorMessage)}\n\n${errorContent}`
            : errorContent;
          try {
            const savedMsgId = await addMessage({
              chatId: targetChatId,
              role: "assistant",
              content: combinedErr,
            });
            didPersistAssistant = true;
            if (
              pendingCheckpointId &&
              finalizeAiCheckpoint &&
              typeof savedMsgId === "string"
            ) {
              await finalizeAiCheckpoint({
                checkpointId: pendingCheckpointId,
                messageId: savedMsgId as Id<"project_chat_messages">,
              }).catch(console.error);
              checkpointId = null;
            }
          } catch (persistErr) {
            console.error("[useCanvasAiAssistant] Failed to persist error message:", persistErr);
            if (pendingCheckpointId && discardAiCheckpoint) {
              await discardAiCheckpoint({ checkpointId: pendingCheckpointId }).catch(() => {});
            }
            checkpointId = null;
          }
        }
        return {
          sessionKey,
          shouldContinueQueue: false,
          nextBaselineConvexCount: baselineConvexCount,
        };
      } finally {
        if (checkpointId && discardAiCheckpoint) {
          await discardAiCheckpoint({ checkpointId }).catch(() => {});
        }
        const wasCurrentController =
          abortControllersRef.current.get(sessionKey) === abortController;
        if (wasCurrentController) {
          abortControllersRef.current.delete(sessionKey);
          if (!didFail && !abortController.signal.aborted) {
            if (assistantContent && !didPersistAssistant) {
              updateSession(sessionKey, (prev) =>
                stopChatSessionStream(prev),
              );
            } else {
              updateSession(sessionKey, (prev) =>
                completeChatSessionStream(prev, {
                  assistantContent,
                  assistantReasoning,
                }),
              );
            }
          }
        }
      }

      const shouldContinueQueue =
        !didFail && !abortController.signal.aborted;
      const persistedDelta =
        (didPersistUser ? 1 : 0) + (didPersistAssistant ? 1 : 0);
      const nextBaselineConvexCount =
        targetChatId === null
          ? null
          : Math.max(
              convexMessagesRef.current?.length ?? 0,
              (baselineConvexCount ?? 0) + persistedDelta,
            );

      return {
        sessionKey,
        shouldContinueQueue,
        nextBaselineConvexCount,
      };
    },
    [
      createChat,
      projectId,
      activePhase,
      setActiveChatId,
      updateChatTitleMutation,
      addMessage,
      captureAiCheckpoint,
      finalizeAiCheckpoint,
      discardAiCheckpoint,
      reactFlow,
      setView,
      router,
      updateSession,
      migrateSessionKey,
    ],
  );

  const runSessionTurnLoop = useCallback(
    async (
      initialKey: string,
      firstTurn: {
        userMessage: string;
        references: CanvasContextReference[];
        baselineConvexCount: number | null;
      },
    ) => {
      let loopSessionKey = initialKey;
      runningLoopSessionsRef.current.add(loopSessionKey);
      try {
        let currentTurn: {
          userMessage: string;
          references: CanvasContextReference[];
          baselineConvexCount: number | null;
        } | null = firstTurn;

        while (currentTurn && !isUnmountedRef.current) {
          const turnResult = await executeSingleTurn(loopSessionKey, currentTurn);
          if (turnResult.sessionKey !== loopSessionKey) {
            runningLoopSessionsRef.current.delete(loopSessionKey);
            loopSessionKey = turnResult.sessionKey;
            runningLoopSessionsRef.current.add(loopSessionKey);
          }

          if (!turnResult.shouldContinueQueue || isUnmountedRef.current) {
            break;
          }

          const nextQueued = shiftQueuedMessageForSession(loopSessionKey);
          if (!nextQueued) {
            break;
          }

          currentTurn = {
            userMessage: nextQueued.content,
            references: nextQueued.references ?? [],
            baselineConvexCount: turnResult.nextBaselineConvexCount,
          };
        }
      } finally {
        runningLoopSessionsRef.current.delete(loopSessionKey);
      }
    },
    [executeSingleTurn, shiftQueuedMessageForSession],
  );

  const handleSubmit = useCallback(
    async (
      e?: React.FormEvent | React.KeyboardEvent,
      promptOverride?: string,
      submitOptions?: {
        references?: CanvasContextReference[];
      },
    ) => {
      if (e) e.preventDefault();
      const initialSessionKey = activeSessionKeyRef.current;
      const currentInput = inputBySessionRef.current[initialSessionKey] ?? "";
      const userMessage = (promptOverride || currentInput).trim();
      if (!userMessage) {
        return;
      }

      const liveStoreState = useBackendCanvasStore.getState();
      const mentionTree = buildMentionNodeTree(
        getCombinedCanvasNodes(liveStoreState),
        liveStoreState.endpoints,
        liveStoreState.events,
        useSimulationStore.getState().testCases,
      );
      const textMentionRefs = matchedMentionsToContextReferences(
        findMentionsInText(userMessage, mentionTree),
      );
      const submittedReferences = deduplicateCanvasContextReferences([
        ...(submitOptions?.references ??
          (promptOverride
            ? []
            : (referencesBySessionRef.current[initialSessionKey] ?? []))),
        ...textMentionRefs,
      ]);

      setInputForSession(initialSessionKey, "");
      if (!promptOverride) {
        setReferencesForSession(initialSessionKey, []);
      }

      const isSessionBusy =
        Boolean(sessionsRef.current[initialSessionKey]?.isLoading) ||
        runningLoopSessionsRef.current.has(initialSessionKey);

      if (isSessionBusy) {
        enqueueMessageForSession(initialSessionKey, {
          content: userMessage,
          ...(submittedReferences.length > 0
            ? { references: submittedReferences }
            : {}),
        });
        return;
      }

      const targetChatId: Id<"project_chats"> | null =
        initialSessionKey.startsWith("draft:")
          ? null
          : (initialSessionKey as Id<"project_chats">);

      const baselineConvexCount =
        targetChatId === null
          ? 0
          : activeChatIdRef.current === targetChatId &&
              convexMessagesRef.current
            ? convexMessagesRef.current.length
            : null;

      const existingQueue =
        queuedMessagesBySessionRef.current[initialSessionKey];
      if (existingQueue && existingQueue.length > 0) {
        enqueueMessageForSession(initialSessionKey, {
          content: userMessage,
          ...(submittedReferences.length > 0
            ? { references: submittedReferences }
            : {}),
        });
        const head = shiftQueuedMessageForSession(initialSessionKey);
        if (!head) return;
        await runSessionTurnLoop(initialSessionKey, {
          userMessage: head.content,
          references: head.references ?? [],
          baselineConvexCount,
        });
        return;
      }

      await runSessionTurnLoop(initialSessionKey, {
        userMessage,
        references: submittedReferences,
        baselineConvexCount,
      });
    },
    [
      enqueueMessageForSession,
      shiftQueuedMessageForSession,
      runSessionTurnLoop,
      setInputForSession,
      setReferencesForSession,
    ],
  );

  const removeQueuedMessage = useCallback(
    (queuedId: string) => {
      setQueueForSession(activeSessionKeyRef.current, (prev) =>
        prev.filter((item) => item.id !== queuedId),
      );
    },
    [setQueueForSession],
  );

  const clearQueuedMessages = useCallback(() => {
    setQueueForSession(activeSessionKeyRef.current, () => []);
  }, [setQueueForSession]);

  const runQueuedMessages = useCallback(() => {
    const sessionKey = activeSessionKeyRef.current;
    if (
      sessionsRef.current[sessionKey]?.isLoading ||
      runningLoopSessionsRef.current.has(sessionKey)
    ) {
      return;
    }
    const head = shiftQueuedMessageForSession(sessionKey);
    if (!head) return;

    const targetChatId: Id<"project_chats"> | null = sessionKey.startsWith(
      "draft:",
    )
      ? null
      : (sessionKey as Id<"project_chats">);
    const baselineConvexCount =
      targetChatId === null
        ? 0
        : activeChatIdRef.current === targetChatId && convexMessagesRef.current
          ? convexMessagesRef.current.length
          : null;

    void runSessionTurnLoop(sessionKey, {
      userMessage: head.content,
      references: head.references ?? [],
      baselineConvexCount,
    });
  }, [shiftQueuedMessageForSession, runSessionTurnLoop]);

  const handleContinue = useCallback(() => {
    void handleSubmit(undefined, "Continue");
  }, [handleSubmit]);

  const input = inputBySession[currentSessionKey] ?? "";
  const selectedReferences = referencesBySession[currentSessionKey] ?? [];
  const queuedMessages = queuedMessagesBySession[currentSessionKey] ?? [];
  const activeSession = sessionsByKey[currentSessionKey];
  const isLoading = activeSession?.isLoading ?? false;
  const streamingStatus = activeSession?.streamingStatus ?? "";

  const streamingChatIds = useMemo(() => {
    const ids = new Set<string>();
    for (const [key, session] of Object.entries(sessionsByKey)) {
      if (session.isLoading) {
        ids.add(key);
      }
    }
    return ids;
  }, [sessionsByKey]);

  const messages = useMemo(
    () => mergeSessionMessages(persistedMessages, activeSession),
    [persistedMessages, activeSession],
  );

  return {
    input,
    setInput,
    selectedReferences,
    setSelectedReferences,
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
  };
}
