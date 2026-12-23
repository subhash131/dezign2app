"use client";

import { useState, useCallback, useRef } from "react";
import { useMutation } from "convex/react";
import { api } from "@workspace/backend/_generated/api";
import { Id, Doc } from "@workspace/backend/_generated/dataModel";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { normalizeSystemDesignEngineUrl } from "@/lib/ai/engineUrl";
import { authClient } from "@/lib/auth-client";
import { toast } from "sonner";
import {
  JSONValue,
  pageEditorStreamEventSchema,
  type PageEditorStreamEvent,
  type BackendNode,
  type StudioFrameNode,
} from "@workspace/canvas";
import { Message } from "../_components/PageAiPanel";
import {
  flattenStudioMentionItems,
  resolveStudioMentionsInText,
} from "../_components/studio/studioMentionUtils";
import { ResolvedCodeResult } from "./usePageCodeSync";
import { log } from "@/lib/logger";

async function getConvexAuthToken(): Promise<string | undefined> {
  try {
    const tokenRes = await authClient.convex.token({
      fetchOptions: { throw: false },
    });
    return tokenRes?.data?.token || undefined;
  } catch {
    return undefined;
  }
}

interface UsePageAiEditorOptions {
  projectId: string;
  nodeId: string;
  pageName: string;
  pageRoute: string;
  mode?: "design" | "code";
  activeTargetNodeId?: string;
  viewport?: "desktop" | "tablet" | "mobile";
  studioRoot?: StudioFrameNode | null;
  node: BackendNode | null | undefined;
  convexUrl: string;
  activeConversationId: Id<"conversations"> | null;
  setActiveConversationId: (id: Id<"conversations"> | null) => void;
  convexMessages: Doc<"messages">[] | undefined;
  setTransientMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  updateTitleOnFirstMessage: (convId: Id<"conversations">, prompt: string) => Promise<void>;
  captureStudioCheckpoint?: (args: {
    projectId: Id<"projects">;
    conversationId: Id<"conversations">;
    targetNodeId: string;
  }) => Promise<Id<"studio_ai_checkpoints">>;
  finalizeStudioCheckpoint?: (args: {
    checkpointId: Id<"studio_ai_checkpoints">;
    messageId?: Id<"messages">;
  }) => Promise<unknown>;
  discardStudioCheckpoint?: (args: {
    checkpointId: Id<"studio_ai_checkpoints">;
  }) => Promise<unknown>;
  resolveCurrentPageCode: () => Promise<ResolvedCodeResult>;
  writeCodeToDisk: (code: string, targetPath?: string) => Promise<void>;
  onCodeUpdated?: () => void;
  onStudioUpdated?: () => void;
}

export function usePageAiEditor({
  projectId,
  nodeId,
  pageName,
  pageRoute,
  mode = "code",
  activeTargetNodeId,
  viewport = "desktop",
  studioRoot = null,
  node,
  convexUrl,
  activeConversationId,
  setActiveConversationId,
  convexMessages,
  setTransientMessages,
  updateTitleOnFirstMessage,
  captureStudioCheckpoint,
  finalizeStudioCheckpoint,
  discardStudioCheckpoint,
  resolveCurrentPageCode,
  writeCodeToDisk,
  onCodeUpdated,
  onStudioUpdated,
}: UsePageAiEditorOptions) {
  const [prompt, setPrompt] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState("");
  const [streamingStatus, setStreamingStatus] = useState("");
  const abortControllerRef = useRef<AbortController | null>(null);
  const isSendingRef = useRef(false);

  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const patchNodeData = useMutation(api.canvas.patchNodeData);
  const insertMessageMutation = useMutation(api.ai.messages.insertMessage);

  const isAiEditing = Boolean(node?.data?.aiEditing);
  const engineBaseUrl = normalizeSystemDesignEngineUrl(
    process.env.NEXT_PUBLIC_SYSTEM_DESIGN_ENGINE_URL,
  );

  const handleStop = useCallback(async () => {
    log(`[PageEditor] ⏹️ User clicked STOP button for node: "${nodeId}"`);
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
      log(`[PageEditor] ⏹️ Aborted browser stream fetch reader.`);
    }

    // Explicitly notify the backend engine to terminate the LangGraph pipeline
    if (engineBaseUrl) {
      void (async () => {
        try {
          const token = await getConvexAuthToken();
          const res = await fetch(`${engineBaseUrl}/page-editor/stop`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({ nodeId, projectId, token }),
          });
          const data = await res.json();
          log(`[PageEditor] ⏹️ Server response from /page-editor/stop:`, data);
        } catch (err) {
          log.warn("[PageEditor] Non-blocking /stop notify error:", err);
        }
      })();
    }

    setStreaming(false);
    setStreamingContent("");
    setStreamingStatus("");
    if (node) {
      updateNode(nodeId, { data: { ...node.data, aiEditing: false } });
    }
    try {
      await patchNodeData({
        projectId: projectId as Id<"projects">,
        nodeId,
        patch: { aiEditing: false },
      });
    } catch {}
    toast.info("AI generation stopped");
    setTransientMessages((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        role: "assistant",
        content: "⏹️ Generation stopped by user.",
        timestamp: new Date(),
      },
    ]);
  }, [node, updateNode, nodeId, patchNodeData, projectId, engineBaseUrl, setTransientMessages]);

  const handleSend = useCallback(async () => {
    if (!prompt.trim() || isAiEditing || streaming || isSendingRef.current) return;
    isSendingRef.current = true;

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    const effectiveTargetId =
      mode === "design" && activeTargetNodeId ? activeTargetNodeId : nodeId;
    const userPromptText = prompt.trim();
    setPrompt("");
    setStreaming(true);
    setStreamingContent("");
    setStreamingStatus(
      mode === "design"
        ? "Inspecting Studio v2 tree & planning layout..."
        : "Analyzing existing code & planning UI...",
    );

    // Persist user message to Convex immediately for instant UI feedback
    let userMessagePersisted = false;
    if (activeConversationId) {
      try {
        await insertMessageMutation({
          conversationId: activeConversationId,
          content: userPromptText,
          role: "user",
          createdAt: Date.now(),
        });
        userMessagePersisted = true;
        await updateTitleOnFirstMessage(activeConversationId, userPromptText);
      } catch (err) {
        console.warn("[PageEditor] Failed to persist user message in Convex:", err);
      }
    }

    // Capture pre-edit Studio/Canvas checkpoint BEFORE flipping aiEditing: true
    // so reverting restores aiEditing: false and never records a bogus aiEditing diff.
    let checkpointId: Id<"studio_ai_checkpoints"> | null = null;
    if (
      mode === "design" &&
      activeConversationId &&
      captureStudioCheckpoint &&
      projectId
    ) {
      try {
        checkpointId = await captureStudioCheckpoint({
          projectId: projectId as Id<"projects">,
          conversationId: activeConversationId,
          targetNodeId: effectiveTargetId,
        });
      } catch (cpErr) {
        console.warn("[PageEditor] Failed to capture Studio pre-edit checkpoint:", cpErr);
      }
    }

    if (abortController.signal.aborted) {
      if (checkpointId && discardStudioCheckpoint) {
        await discardStudioCheckpoint({ checkpointId }).catch(() => {});
        checkpointId = null;
      }
      setStreaming(false);
      setStreamingContent("");
      setStreamingStatus("");
      abortControllerRef.current = null;
      isSendingRef.current = false;
      return;
    }

    // Mark node as AI-editing in store (optimistic) and sync to Convex
    if (node) {
      updateNode(nodeId, { data: { ...node.data, aiEditing: true } });
    }
    patchNodeData({
      projectId: projectId as Id<"projects">,
      nodeId,
      patch: { aiEditing: true },
    }).catch((err) => {
      console.warn("[PageEditor] Non-blocking lock sync error:", err);
    });

    try {
      // 1. Resolve live code from disk or Convex (code mode only)
      const resolved =
        mode === "design"
          ? { code: "", source: "studio" as const, filePath: undefined }
          : await resolveCurrentPageCode();
      const codeToSend =
        mode === "design"
          ? ""
          : resolved.code ||
            (typeof node?.data?.pageSourceCode === "string"
              ? node.data.pageSourceCode
              : "");

      // 2. Fetch Convex Better Auth JWT for engine and Convex operations
      const token = await getConvexAuthToken();

      // 3. Format chat history for context (include the just-persisted user message so
      // the engine sees an accurate snapshot and never inserts a duplicate copy)
      const chatHistory = (convexMessages || []).map((m) => ({
        role: m.role,
        content: m.content,
      }));
      if (userMessagePersisted) {
        const lastHistoryMsg = chatHistory[chatHistory.length - 1];
        if (
          !lastHistoryMsg ||
          lastHistoryMsg.content !== userPromptText ||
          (lastHistoryMsg.role !== "user" && lastHistoryMsg.role !== "USER")
        ) {
          chatHistory.push({ role: "user", content: userPromptText });
        }
      }

      // 4. Resolve @mentioned Studio components so the AI gets exact node IDs
      const mentionedComponents =
        mode === "design" && studioRoot
          ? resolveStudioMentionsInText(
              userPromptText,
              flattenStudioMentionItems(studioRoot, viewport),
            )
          : undefined;

      if (!engineBaseUrl) {
        toast.error("System Design Engine is not configured (missing NEXT_PUBLIC_SYSTEM_DESIGN_ENGINE_URL)");
        setStreaming(false);
        return;
      }

      const engineUrl = `${engineBaseUrl}/page-editor`;
      log("[PageEditor] Sending request to engine:", {
        nodeId,
        targetNodeId: effectiveTargetId,
        mode,
        viewport,
        projectId,
        pageName,
        pageRoute,
        codeLength: codeToSend.length,
        codeSource: resolved.source,
        filePath: resolved.filePath,
        prompt: userPromptText,
        conversationId: activeConversationId,
        historyCount: chatHistory.length,
      });

      const response = await fetch(engineUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal: abortController.signal,
        body: JSON.stringify({
          nodeId,
          targetNodeId: effectiveTargetId,
          mode,
          viewport,
          projectId,
          currentCode: codeToSend,
          prompt: userPromptText,
          pageName,
          pageRoute,
          convexUrl,
          token,
          conversationId: activeConversationId || undefined,
          chatHistory,
          ...(mentionedComponents && mentionedComponents.length > 0
            ? { mentionedComponents }
            : {}),
        }),
      });

      if (!response.ok || !response.body) {
        const errorText = await response.text().catch(() => "");
        throw new Error(
          errorText
            ? `Engine error: ${response.status} ${response.statusText} - ${errorText}`
            : `Engine error: ${response.status} ${response.statusText}`,
        );
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let finalCode = "";
      let finalPlan = "";
      let doneMode: "design" | "code" = mode;
      let doneStudioUpdated = false;
      let doneMessageId: string | undefined;
      let buffer = "";

      while (true) {
        if (abortController.signal.aborted) break;

        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.trim()) continue;
          let jsonValue: JSONValue;
          try {
            jsonValue = JSON.parse(line);
          } catch {
            continue;
          }

          const parseResult = pageEditorStreamEventSchema.safeParse(jsonValue);
          if (!parseResult.success) continue;

          const event: PageEditorStreamEvent = parseResult.data;

          if (event.type === "status") {
            setStreamingStatus(event.message);
          } else if (event.type === "token") {
            setStreamingContent((prev) => prev + event.content);
          } else if (event.type === "plan") {
            finalPlan += event.content;
          } else if (event.type === "done") {
            finalCode = event.code;
            if (event.plan) finalPlan = event.plan;
            if (event.mode) doneMode = event.mode;
            if (event.studioUpdated !== undefined) {
              doneStudioUpdated = event.studioUpdated;
            }
            if (event.messageId) {
              doneMessageId = event.messageId;
            }
            if (event.conversationId && !activeConversationId) {
              setActiveConversationId(event.conversationId as Id<"conversations">);
            }
          } else if (event.type === "error") {
            throw new Error(event.message || "Engine returned error");
          }
        }
      }

      if (abortController.signal.aborted) {
        log("[PageEditor] Aborted stream read.");
        return;
      }

      if (doneMode === "design") {
        log(`[PageEditor] Studio v2 design update completed (studioUpdated=${doneStudioUpdated})`);
        if (checkpointId && finalizeStudioCheckpoint) {
          try {
            await finalizeStudioCheckpoint({
              checkpointId,
              ...(doneMessageId
                ? { messageId: doneMessageId as Id<"messages"> }
                : {}),
            });
            checkpointId = null;
          } catch (cpFinErr) {
            console.warn("[PageEditor] Failed to finalize Studio checkpoint:", cpFinErr);
          }
        }
        if (node) {
          updateNode(nodeId, { data: { ...node.data, aiEditing: false } });
        }
        if (!doneStudioUpdated) {
          toast.warning("No Studio changes were applied by the AI agent.");
        }
        onStudioUpdated?.();
        if (onCodeUpdated) {
          setTimeout(onCodeUpdated, 500);
        }
        return;
      }

      if (!finalCode) {
        throw new Error("UI generation finished without producing code. Please check system-design-engine terminal logs.");
      }

      log(`[PageEditor] UI generation finished successfully! Code length: ${finalCode.length} chars`);

      // Update local store immediately
      if (node) {
        updateNode(nodeId, {
          data: {
            ...node.data,
            pageSourceCode: finalCode,
            aiEditing: false,
          },
        });
      }

      // Persist code to Convex from authenticated browser client
      try {
        await patchNodeData({
          projectId: projectId as Id<"projects">,
          nodeId,
          patch: {
            pageSourceCode: finalCode,
            aiEditing: false,
          },
        });
      } catch (convexErr) {
        log.warn("[PageEditor] Failed to sync generated code to Convex:", convexErr);
      }

      // Write to local disk via Electron bridge for HMR
      await writeCodeToDisk(finalCode, resolved.filePath);

      // Trigger preview reload callback
      if (onCodeUpdated) {
        setTimeout(onCodeUpdated, 1200);
      }
    } catch (err) {
      if ((err instanceof Error && err.name === "AbortError") || abortController.signal.aborted) {
        log("[PageEditor] Generation cancelled by user.");
        return;
      }
      const errorMessage = err instanceof Error ? err.message : "AI request failed";
      log.error("[PageEditor] handleSend error:", err);
      toast.error(errorMessage);
      if (node) {
        updateNode(nodeId, { data: { ...node.data, aiEditing: false } });
      }
      try {
        await patchNodeData({
          projectId: projectId as Id<"projects">,
          nodeId,
          patch: { aiEditing: false },
        });
      } catch (e) {
        console.warn("[PageEditor] Failed to sync unlock to Convex on error:", e);
      }
      setTransientMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: `❌ Error: ${errorMessage}. Make sure the system-design-engine is running (\`pnpm dev\` in apps/system-design-engine).`,
          timestamp: new Date(),
        },
      ]);
    } finally {
      if (checkpointId && discardStudioCheckpoint) {
        await discardStudioCheckpoint({ checkpointId }).catch(() => {});
      }
      setStreaming(false);
      setStreamingContent("");
      setStreamingStatus("");
      abortControllerRef.current = null;
      isSendingRef.current = false;
    }
  }, [
    prompt,
    isAiEditing,
    streaming,
    activeConversationId,
    insertMessageMutation,
    updateTitleOnFirstMessage,
    captureStudioCheckpoint,
    finalizeStudioCheckpoint,
    discardStudioCheckpoint,
    node,
    nodeId,
    mode,
    activeTargetNodeId,
    viewport,
    studioRoot,
    updateNode,
    patchNodeData,
    projectId,
    resolveCurrentPageCode,
    convexMessages,
    engineBaseUrl,
    pageName,
    pageRoute,
    convexUrl,
    setActiveConversationId,
    writeCodeToDisk,
    onCodeUpdated,
    onStudioUpdated,
    setTransientMessages,
  ]);

  const handleUnlock = async () => {
    if (node) {
      updateNode(nodeId, { data: { ...node.data, aiEditing: false } });
    }
    setStreaming(false);
    setStreamingContent("");
    setStreamingStatus("");
    try {
      await patchNodeData({
        projectId: projectId as Id<"projects">,
        nodeId,
        patch: { aiEditing: false },
      });
    } catch (e) {
      console.warn("[PageEditor] Failed to sync unlock to Convex:", e);
    }
    toast.success("Page unlocked");
  };

  const handleReset = () => {
    if (!node) return;
    if (!window.confirm("Reset to compiler-generated page? This will delete the AI-edited version.")) return;
    updateNode(nodeId, {
      data: { ...node.data, pageSourceCode: undefined, aiEditing: false },
    });
    try {
      patchNodeData({
        projectId: projectId as Id<"projects">,
        nodeId,
        patch: { pageSourceCode: undefined, aiEditing: false },
      });
    } catch (e) {}
    toast.success("Page reset — compiler will regenerate on next build");
  };

  return {
    prompt,
    setPrompt,
    streaming,
    streamingContent,
    streamingStatus,
    isAiEditing,
    handleSend,
    handleStop,
    handleUnlock,
    handleReset,
  };
}
