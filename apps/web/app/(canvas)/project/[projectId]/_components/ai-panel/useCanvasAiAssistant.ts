"use client";

import { useState, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useReactFlow } from "@xyflow/react";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { Id, Doc } from "@workspace/backend/_generated/dataModel";
import { toast } from "sonner";
import { BackendCanvasView } from "@/types/canvas";
import { Message, SerializedEndpoint, SerializedEvent, SerializedNodeData } from "./types";
import {
  GRAPH_TOOL_NAMES,
  SCHEMA_TOOL_NAMES,
  serializeBackendCanvasForAI,
} from "./serializeCanvasForAI";
import { log } from "@/lib/logger";
import { authClient } from "@/lib/auth-client";
import { useAiModelStore } from "@/lib/stores/aiModelStore";
import { resolveCanvasAiRequestTarget } from "@/lib/ai/engineRouting";

export { serializeBackendCanvasForAI };

interface UseCanvasAiAssistantOptions {
  projectId: string;
  activePhase?: number;
  activeChatId: Id<"project_chats"> | null;
  setActiveChatId: (id: Id<"project_chats"> | null) => void;
  convexMessages: Doc<"project_chat_messages">[] | undefined;
  setMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  createChat: (args: { projectId: Id<"projects">; title: string }) => Promise<Id<"project_chats">>;
  addMessage: (args: { chatId: Id<"project_chats">; role: "user" | "assistant"; content: string }) => Promise<unknown>;
  updateChatTitleMutation: (args: { chatId: Id<"project_chats">; title: string }) => Promise<unknown>;
  setView?: (view: BackendCanvasView) => void;
}

export function useCanvasAiAssistant({
  projectId,
  activePhase = 1,
  activeChatId,
  setActiveChatId,
  convexMessages,
  setMessages,
  createChat,
  addMessage,
  updateChatTitleMutation,
  setView,
}: UseCanvasAiAssistantOptions) {
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [streamingStatus, setStreamingStatus] = useState<string>("");

  const router = useRouter();
  const abortControllerRef = useRef<AbortController | null>(null);
  const backendNodes = useBackendCanvasStore((state) => state.nodes);
  const backendEdges = useBackendCanvasStore((state) => state.edges);
  const backendEndpoints = useBackendCanvasStore((state) => state.endpoints);
  const backendEvents = useBackendCanvasStore((state) => state.events);
  const reactFlow = useReactFlow();

  const handleStop = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsLoading(false);
    setStreamingStatus("");
    setMessages((prev) =>
      prev
        .filter((m) => !(m.role === "assistant" && m.isStreaming && !m.content.trim()))
        .map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m)),
    );
    toast.info("AI generation stopped");
  }, [setMessages]);

  const handleSubmit = useCallback(
    async (
      e?: React.FormEvent | React.KeyboardEvent,
      promptOverride?: string,
      submitOptions?: { forcePlanMode?: boolean },
    ) => {
      if (e) e.preventDefault();
      const userMessage = (promptOverride || input).trim();
      if (!userMessage || isLoading) return;

      setInput("");
      setIsLoading(true);
      setStreamingStatus("Analyzing architecture...");

      const abortController = new AbortController();
      abortControllerRef.current = abortController;

      let currentChatId: Id<"project_chats"> | null = activeChatId;
      if (!currentChatId && projectId) {
        try {
          const newChatId = await createChat({
            projectId: projectId as Id<"projects">,
            title:
              userMessage.substring(0, 40) +
              (userMessage.length > 40 ? "..." : ""),
          });
          currentChatId = newChatId;
          setActiveChatId(newChatId);
        } catch (err) {
          console.error("[useCanvasAiAssistant] Failed to create chat:", err);
          toast.error("Failed to create conversation");
          setIsLoading(false);
          return;
        }
      } else if (currentChatId && (!convexMessages || convexMessages.length === 0)) {
        updateChatTitleMutation({
          chatId: currentChatId,
          title:
            userMessage.substring(0, 40) +
            (userMessage.length > 40 ? "..." : ""),
        }).catch(() => {});
      }

      if (!currentChatId) {
        setIsLoading(false);
        return;
      }

      const userMsgObj: Message = {
        role: "user",
        content: userMessage,
        timestamp: new Date(),
      };
      const streamingPlaceholder: Message = {
        role: "assistant",
        content: "",
        isStreaming: true,
        timestamp: new Date(),
      };
      setMessages((prev) => [...prev, userMsgObj, streamingPlaceholder]);

      await addMessage({
        chatId: currentChatId,
        role: "user",
        content: userMessage,
      }).catch(console.error);

      try {
        const canvasStateContext = serializeBackendCanvasForAI(
          backendNodes as Array<{ id: string; type: string; data?: SerializedNodeData }>,
          backendEdges,
          {
            endpoints: backendEndpoints as SerializedEndpoint[],
            events: backendEvents as SerializedEvent[],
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
        const { fetchUrl, isDirectSidecar } = await resolveCanvasAiRequestTarget({
          targetBaseUrl: activeConnection?.baseURL,
          convexUrl,
        });

        const res = await fetch(fetchUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(isDirectSidecar && token
              ? { Authorization: `Bearer ${token}` }
              : {}),
          },
          signal: abortController.signal,
          body: JSON.stringify({
            projectId,
            chatId: currentChatId,
            phase: activePhase,
            planMode: submitOptions?.forcePlanMode
              ? true
              : modelState.planModeEnabled,
            canvasStateContext,
            ...(isDirectSidecar && convexUrl ? { convexUrl } : {}),
            token,
            viewportCenter,
            ...(llmConfig ? { llmConfig } : {}),
          }),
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
        let assistantContent = "";
        let assistantReasoning = "";
        let ndjsonBuffer = "";
        let shouldRunAutoLayout = false;
        let langGraphStudioNodeIdToOpen: string | null = null;

        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (last && last.role === "assistant" && last.isStreaming) {
            return prev;
          }
          return [
            ...prev,
            {
              role: "assistant",
              content: "",
              reasoning: "",
              isStreaming: true,
              timestamp: new Date(),
            },
          ];
        });

        const processStreamLine = (line: string) => {
          const trimmed = line.trim();
          if (!trimmed) return;
          let data: Record<string, any>;
          try {
            data = JSON.parse(trimmed);
          } catch {
            console.error("[useCanvasAiAssistant] Failed to parse chunk line", trimmed);
            return;
          }

          if (data.type === "reasoning" && typeof data.content === "string") {
            assistantReasoning += data.content;
            setMessages((prev) => {
              const newMsgs = [...prev];
              const lastIdx = newMsgs.length - 1;
              const lastMsg = newMsgs[lastIdx];
              if (lastMsg && lastMsg.role === "assistant") {
                newMsgs[lastIdx] = {
                  ...lastMsg,
                  reasoning: assistantReasoning,
                };
              }
              return newMsgs;
            });
          } else if (data.type === "text") {
            assistantContent += data.content;
            setMessages((prev) => {
              const newMsgs = [...prev];
              const lastIdx = newMsgs.length - 1;
              const lastMsg = newMsgs[lastIdx];
              if (lastMsg && lastMsg.role === "assistant") {
                newMsgs[lastIdx] = { ...lastMsg, content: assistantContent };
              }
              return newMsgs;
            });
          } else if (data.type === "tool_call") {
            const argsStr = data.message || "";
            const prefix =
              assistantContent && !assistantContent.endsWith("\n") ? "\n" : "";
            assistantContent += `${prefix}*🔧 Tool used: \`${data.name}\`*${argsStr}\n`;
            setStreamingStatus(`Applying: ${data.name}...`);

            if (setView) {
              if (SCHEMA_TOOL_NAMES.has(data.name)) {
                setView("schema");
              } else if (GRAPH_TOOL_NAMES.has(data.name)) {
                setView("graph");
              }
            }

            setMessages((prev) => {
              const newMsgs = [...prev];
              const lastIdx = newMsgs.length - 1;
              const lastMsg = newMsgs[lastIdx];
              if (lastMsg && lastMsg.role === "assistant") {
                newMsgs[lastIdx] = { ...lastMsg, content: assistantContent };
              }
              return newMsgs;
            });
          } else if (data.type === "canvas_action") {
            if (data.action === "run_auto_layout") {
              shouldRunAutoLayout = true;
            } else if (
              data.action === "open_langgraph_studio" &&
              typeof data.nodeId === "string" &&
              data.nodeId.trim()
            ) {
              langGraphStudioNodeIdToOpen = data.nodeId.trim();
            }
          } else if (data.type === "error") {
            throw new Error(data.message || "AI stream error");
          }
        };

        while (true) {
          if (abortController.signal.aborted) break;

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

        if (shouldRunAutoLayout && !abortController.signal.aborted) {
          window.dispatchEvent(
            new CustomEvent("canvas:ai-run-auto-layout", { detail: { projectId } }),
          );
        }

        setMessages((prev) => {
          const newMsgs = [...prev];
          const lastMsg = newMsgs[newMsgs.length - 1];
          if (lastMsg && lastMsg.role === "assistant") {
            lastMsg.isStreaming = false;
          }
          return newMsgs;
        });

        if (assistantContent && currentChatId && !abortController.signal.aborted) {
          await addMessage({
            chatId: currentChatId,
            role: "assistant",
            content: assistantContent,
          }).catch(console.error);
        }

        if (langGraphStudioNodeIdToOpen && !abortController.signal.aborted) {
          router.push(`/project/${projectId}/langgraph/${langGraphStudioNodeIdToOpen}`);
        }
      } catch (error) {
        if ((error instanceof Error && error.name === "AbortError") || abortController.signal.aborted) {
          log("[useCanvasAiAssistant] Generation cancelled by user.");
          return;
        }
        console.error("[useCanvasAiAssistant] Submission error:", error);
        const errorMessage =
          error instanceof Error ? error.message : "Unknown error";
        const errorContent = `Sorry, I encountered an error while designing the architecture: ${errorMessage}`;
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (last && last.role === "assistant" && last.isStreaming && !last.content.trim()) {
            return [
              ...prev.slice(0, -1),
              {
                role: "assistant",
                content: errorContent,
                isStreaming: false,
                timestamp: new Date(),
              },
            ];
          }
          return [
            ...prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m)),
            {
              role: "assistant",
              content: errorContent,
              timestamp: new Date(),
            },
          ];
        });
      } finally {
        setIsLoading(false);
        setStreamingStatus("");
        abortControllerRef.current = null;
      }
    },
    [
      input,
      isLoading,
      activeChatId,
      convexMessages,
      createChat,
      projectId,
      activePhase,
      setActiveChatId,
      updateChatTitleMutation,
      setMessages,
      addMessage,
      backendNodes,
      backendEdges,
      backendEndpoints,
      backendEvents,
      reactFlow,
      setView,
      router,
    ],
  );

  return {
    input,
    setInput,
    isLoading,
    streamingStatus,
    handleSubmit,
    handleStop,
  };
}
