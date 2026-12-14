import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { logger } from "@workspace/logger";
import { HumanMessage, AIMessage } from "@langchain/core/messages";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import { canvasContextReferenceSchema } from "@workspace/canvas/schemas";
import {
  deduplicateCanvasContextReferences,
  groupContextReferencesToQueryInput,
  type CanvasAiRequestPayload,
  type CanvasContextReference,
} from "@workspace/types";
import {
  compressPriorPhasesContext,
  createGraph,
  FALLBACK_TEXT_NODES,
  MAX_PRIOR_CONTEXT_CHARS,
  STREAMING_TEXT_NODES,
} from "../ai/agent";
import {
  createChatModel,
  parseLlmRequestConfig,
  resolveLlmConfig,
  type LlmRuntimeOverride,
} from "../ai/llmFactory";
import {
  extractChunkReasoningAndText,
  stripInlineThinkTags,
  ThinkTagStreamSplitter,
} from "../ai/reasoningStream";
import { createRequestUsageCollector } from "../ai/usageTracker";
import {
  extractEditedLangGraphNodeId,
  formatToolCallLog,
  formatToolErrorSummary,
  formatCanvasState,
  type ToolCallLogArgs,
} from "../ai/utils";

const STAGE_BUILDER_NODES = new Set([
  "schemaBuilder",
  "frontendAuthBuilder",
  "backendBuilder",
  "wiringBuilder",
]);

const NON_MUTATION_TOOL_NAMES = new Set(["inspect_canvas_graph", "deliver_response"]);

type MessageFieldValue = string | number | boolean | null | undefined | object;

function getMessageProp(obj: object, key: string): MessageFieldValue {
  const entry = Object.entries(obj).find(([k]) => k === key);
  return entry ? entry[1] : undefined;
}

function getMessagePropNested(obj: object, key: string): MessageFieldValue {
  const direct = getMessageProp(obj, key);
  if (direct !== undefined) return direct;
  const kwargs = getMessageProp(obj, "kwargs");
  if (kwargs && typeof kwargs === "object") {
    return getMessageProp(kwargs, key);
  }
  return undefined;
}

function extractMessageTextContent(rawMsg: MessageFieldValue): string {
  if (typeof rawMsg === "string") return rawMsg;
  if (!rawMsg || typeof rawMsg !== "object") return "";
  const content = getMessagePropNested(rawMsg, "content");
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object") {
          const textVal = getMessageProp(part, "text");
          if (typeof textVal === "string") return textVal;
        }
        return "";
      })
      .filter(Boolean)
      .join("");
  }
  return "";
}

function truncatePayloadValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return value.length > 600 ? `${value.slice(0, 600)}…` : value;
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    if (depth >= 4) return `[Array(${value.length})]`;
    const sliced = value.slice(0, 12).map((item) => truncatePayloadValue(item, depth + 1));
    if (value.length > 12) {
      sliced.push(`… (+${value.length - 12} more)`);
    }
    return sliced;
  }
  if (typeof value === "object") {
    if (depth >= 4) return "{…}";
    const entries = Object.entries(value as Record<string, unknown>);
    const out: Record<string, unknown> = {};
    for (const [k, v] of entries.slice(0, 30)) {
      if (v === undefined) continue;
      out[k] = truncatePayloadValue(v, depth + 1);
    }
    if (entries.length > 30) {
      out.__truncatedKeys = entries.length - 30;
    }
    return out;
  }
  return String(value);
}

function sanitizeToolPayloadPreview(
  rawInput: unknown,
  maxJsonChars = 4000,
): Record<string, unknown> | undefined {
  let candidate = rawInput;
  if (typeof candidate === "string") {
    const trimmed = candidate.trim();
    if (!trimmed) return undefined;
    try {
      candidate = JSON.parse(trimmed);
    } catch {
      return { raw: trimmed.slice(0, maxJsonChars) };
    }
  }
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    return undefined;
  }
  const obj = candidate as Record<string, unknown>;
  if (
    "input" in obj &&
    Object.keys(obj).length === 1 &&
    typeof obj.input === "string"
  ) {
    return sanitizeToolPayloadPreview(obj.input, maxJsonChars);
  }
  const truncated = truncatePayloadValue(obj) as Record<string, unknown>;
  try {
    const serialized = JSON.stringify(truncated);
    if (serialized.length <= maxJsonChars) {
      return truncated;
    }
    return {
      __preview: serialized.slice(0, maxJsonChars) + "…",
    };
  } catch {
    return undefined;
  }
}

function summarizeToolResultOutput(msg: MessageFieldValue): unknown {
  const contentVal =
    msg && typeof msg === "object" ? getMessagePropNested(msg, "content") : undefined;
  const raw =
    typeof contentVal === "string"
      ? contentVal
      : typeof msg === "string"
        ? msg
        : extractMessageTextContent(msg);
  if (!raw || !raw.trim()) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return truncatePayloadValue(parsed, 0);
  } catch {
    return raw.length > 800 ? `${raw.slice(0, 800)}…` : raw;
  }
}

function inspectToolOutcome(msg: MessageFieldValue): { isError: boolean; error?: string } {
  const status = msg && typeof msg === "object" ? getMessagePropNested(msg, "status") : undefined;
  const contentVal = msg && typeof msg === "object" ? getMessagePropNested(msg, "content") : undefined;
  const raw =
    typeof contentVal === "string"
      ? contentVal
      : typeof msg === "string"
        ? msg
        : extractMessageTextContent(msg) || JSON.stringify(contentVal ?? "");

  let parsedOk: MessageFieldValue;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      parsedOk = getMessageProp(parsed, "ok");
    }
  } catch {
    // Non-JSON tool output
  }

  const isError =
    status === "error" ||
    parsedOk === false ||
    raw.startsWith("Error:") ||
    raw.startsWith("Failed") ||
    raw.includes("Received tool input did not match expected schema") ||
    /"ok"\s*:\s*false/.test(raw);

  if (!isError) {
    return { isError: false };
  }

  const cleanError =
    formatToolErrorSummary(raw, {
      stripErrorPrefix: true,
      maxLength: 420,
    }) || "Tool execution failed";

  return { isError: true, error: cleanError };
}

export const canvasAiRouter: ExpressRouter = Router();

export function resolveReferencedEntitiesForTurn(
  messages: ReadonlyArray<{ role?: string; content?: string; references?: unknown }>,
  rawReferences: unknown,
): CanvasContextReference[] {
  const parsedBodyRefs = z
    .array(canvasContextReferenceSchema)
    .safeParse(rawReferences);
  const bodyRefs = parsedBodyRefs.success ? parsedBodyRefs.data : [];

  const collected: CanvasContextReference[] = [...bodyRefs];

  let seenLatestUser = false;
  let expectingPriorExchangeRefs = bodyRefs.length === 0;
  let userTurnsChecked = 0;

  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (!m) continue;

    if (m.role === "assistant") {
      if (!seenLatestUser) continue;
      const aiText = typeof m.content === "string" ? m.content.trim() : "";
      const askedFollowUp = aiText.includes("?");
      if (!askedFollowUp) {
        break;
      }
      expectingPriorExchangeRefs = true;
      continue;
    }

    if (m.role === "user") {
      seenLatestUser = true;
      userTurnsChecked += 1;
      const parsed = z
        .array(canvasContextReferenceSchema)
        .safeParse(m.references);
      const msgRefs = parsed.success ? parsed.data : [];

      if (msgRefs.length > 0) {
        if (collected.length === 0 || expectingPriorExchangeRefs) {
          collected.push(...msgRefs);
        }
        if (!expectingPriorExchangeRefs) break;
      } else if (userTurnsChecked === 1 && bodyRefs.length > 0) {
        // Current turn has explicit body refs; still inspect preceding AI turn to see if it's a follow-up.
      } else if (!expectingPriorExchangeRefs) {
        break;
      }

      if (userTurnsChecked >= 4) break;
      expectingPriorExchangeRefs = false;
    }
  }

  return deduplicateCanvasContextReferences(collected);
}

canvasAiRouter.post("/", async (req, res) => {
  try {
    const body = req.body as Partial<CanvasAiRequestPayload>;
    const {
      projectId,
      chatId,
      phase: rawPhase,
      planMode: rawPlanMode,
      convexUrl: bodyConvexUrl,
      token,
      viewportCenter,
      llmConfig: rawLlmConfig,
      references: rawReferences,
    } = body;
    const planMode = typeof rawPlanMode === "boolean" ? rawPlanMode : false;
    const parsedLlmConfig = parseLlmRequestConfig(rawLlmConfig);
    let llmOverride = parsedLlmConfig.override;
    const activePhase =
      typeof rawPhase === "number" && Number.isFinite(rawPhase) && rawPhase >= 1
        ? Math.floor(rawPhase)
        : 1;

    if (!chatId || !projectId) {
      res.status(400).send("Missing required fields");
      return;
    }

    const convexUrl = bodyConvexUrl || process.env.CONVEX_URL;
    if (!convexUrl) {
      res.status(500).send("Missing CONVEX_URL environment variable");
      return;
    }

    const client = new ConvexHttpClient(convexUrl);
    if (
      token &&
      typeof token === "string" &&
      token.includes(".") &&
      !token.startsWith("sk_")
    ) {
      client.setAuth(token);
    }

    if (parsedLlmConfig.connectionId) {
      const resolvedConn = await client.query(
        api.ai.connections.resolveForExecution,
        {
          connectionId: parsedLlmConfig.connectionId as Id<"user_ai_connections">,
        },
      );
      llmOverride = {
        provider: resolvedConn.provider,
        baseURL: resolvedConn.baseURL,
        model: llmOverride?.model || resolvedConn.model,
        fastModel: llmOverride?.fastModel || resolvedConn.fastModel,
        ...(resolvedConn.apiKey ? { apiKey: resolvedConn.apiKey } : {}),
        ...(llmOverride?.thinkingEnabled !== undefined
          ? { thinkingEnabled: llmOverride.thinkingEnabled }
          : {}),
      };
    }

    const messages = await client.query(api.project_chat.getMessages, {
      chatId: chatId as Id<"project_chats">,
    });

    const referencedEntities = resolveReferencedEntitiesForTurn(
      messages,
      rawReferences,
    );

    const agent = createGraph(llmOverride);

    const typedProjectId = projectId as Id<"projects">;
    const allPhases = await client.query(api.requirements.listPhases, {
      projectId: typedProjectId,
    });
    const effectivePhase =
      !planMode && !body.phase && allPhases.length > 0
        ? Math.max(...allPhases.map((p) => p.phase))
        : activePhase;
    const [existingRequirements, existingPlan] = await Promise.all([
      client.query(api.requirements.get, {
        projectId: typedProjectId,
        phase: effectivePhase,
      }),
      client.query(api.requirements.getPlan, {
        projectId: typedProjectId,
        phase: effectivePhase,
      }),
    ]);

    const rawPriorPhasesContext =
      effectivePhase > 1
        ? allPhases
          .filter(
            (p) =>
              p.phase < effectivePhase &&
              (p.functional.length > 0 ||
                p.nonFunctional.length > 0 ||
                p.planContent.trim().length > 0),
          )
          .map((p) => {
            const title = p.phaseLabel
              ? `Phase ${p.phase} (${p.phaseLabel})`
              : `Phase ${p.phase}`;
            const lines = [
              `${title} [Req: ${p.reqStatus}, Design: ${p.planStatus}]:`,
              p.functional.length > 0
                ? `  Pages/Features: ${p.functional.join("; ")}`
                : "",
              p.nonFunctional.length > 0
                ? `  Access/Scale: ${p.nonFunctional.join("; ")}`
                : "",
              p.planContent.trim()
                ? `  Design Summary:\n${p.planContent.trim().slice(0, 800)}`
                : "",
            ].filter(Boolean);
            return lines.join("\n");
          })
          .join("\n\n")
        : "";

    const priorPhasesContext =
      rawPriorPhasesContext.length > MAX_PRIOR_CONTEXT_CHARS
        ? await compressPriorPhasesContext(rawPriorPhasesContext, {
            llm: createChatModel({
              role: "router",
              temperature: 0,
              maxTokens: 768,
              thinkingEnabled: false,
              llmOverride,
            }),
            maxChars: MAX_PRIOR_CONTEXT_CHARS,
            separator: "\n\n",
          })
        : rawPriorPhasesContext;

    // Fetch targeted canvas elements when user referenced specific entities, otherwise full project canvas
    const useTargetedFetch =
      referencedEntities.length > 0 && !Boolean(body.buildAllStages);
    const elements = useTargetedFetch
      ? await client.query(api.canvas.getTargetedBackendElements, {
          projectId: typedProjectId,
          ...groupContextReferencesToQueryInput(referencedEntities, {
            includeConnectedEdges: true,
          }),
        })
      : await client.query(api.canvas.getBackendElements, {
          projectId: typedProjectId,
        });
    const backendCanvasState = formatCanvasState(elements);

    const nodeLabelLookup = new Map<string, string>();
    const registerNodesForLabels = (
      rawNodesList: ReadonlyArray<{ nodeId?: string; data?: Record<string, unknown> }> | undefined,
    ) => {
      if (!Array.isArray(rawNodesList)) return;
      for (const n of rawNodesList) {
        if (!n?.nodeId) continue;
        const d = n.data;
        const candidate =
          (typeof d?.label === "string" && d.label.trim()) ||
          (typeof d?.tableName === "string" && d.tableName.trim()) ||
          (typeof d?.storeName === "string" && d.storeName.trim()) ||
          (typeof d?.route === "string" && d.route.trim()) ||
          "";
        if (candidate) {
          nodeLabelLookup.set(n.nodeId, candidate);
        }
      }
    };
    registerNodesForLabels(elements.nodes);
    for (const ref of referencedEntities) {
      if (ref.kind === "node" && ref.id && ref.name) {
        nodeLabelLookup.set(ref.id, ref.name);
      } else if (
        "parentNodeId" in ref &&
        ref.parentNodeId &&
        "parentNodeName" in ref &&
        ref.parentNodeName
      ) {
        nodeLabelLookup.set(ref.parentNodeId, ref.parentNodeName);
      }
    }

    let beforeNodeIds: Set<string>;
    if (!useTargetedFetch) {
      beforeNodeIds = new Set((elements.nodes ?? []).map((n) => n.nodeId));
    } else if (Array.isArray(body.knownNodeIds)) {
      beforeNodeIds = new Set(
        body.knownNodeIds.filter((id): id is string => typeof id === "string"),
      );
    } else {
      const fullBeforeElements = await client.query(api.canvas.getBackendElements, {
        projectId: typedProjectId,
      });
      registerNodesForLabels(fullBeforeElements.nodes);
      beforeNodeIds = new Set((fullBeforeElements.nodes ?? []).map((n) => n.nodeId));
    }

    // Prepare initial state
    const formattedMessages = messages.map((m) =>
      m.role === "assistant"
        ? new AIMessage(m.content)
        : new HumanMessage(m.content),
    );

    const baseRequirements = existingRequirements ?? {
      functional: [],
      nonFunctional: [],
      assumptions: [],
      status: "pending" as const,
    };

    res.setHeader("Content-Type", "application/x-ndjson");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");

    let clientDisconnected = false;
    req.on("close", () => {
      clientDisconnected = true;
    });

    let emittedCanvasMutation = false;

    const resolvedLlmConfig = resolveLlmConfig(process.env, llmOverride);
    const usageCollector = createRequestUsageCollector({
      ctx: { convexUrl, token, projectId, chatId },
      feature: "canvas_ai",
      defaultModel: resolvedLlmConfig.model,
      defaultProvider: resolvedLlmConfig.provider,
    });

    const runGraphPass = async (
      passMessages: Array<AIMessage | HumanMessage>,
      passCanvasState: string,
      passPlan: { content: string; status: "none" | "proposed" | "approved" | "schema_built" | "schema_approved" | "nodes_built" | "nodes_approved" | "edges_built" },
    ) => {
      const graphStream = await agent.streamEvents(
        {
          messages: passMessages,
          projectId,
          convexUrl,
          token,
          viewportCenter,
          phase: effectivePhase,
          planMode,
          priorPhasesContext,
          canvasStateContext: passCanvasState,
          referencedEntities,
          requirements: baseRequirements,
          implementationPlan: passPlan,
        },
        { version: "v2" },
      );

      const streamedTextNodes = new Set<string>();
      const thinkSplitters = new Map<string, ThinkTagStreamSplitter>();
      const getSplitter = (key: string) => {
        let s = thinkSplitters.get(key);
        if (!s) {
          s = new ThinkTagStreamSplitter();
          thinkSplitters.set(key, s);
        }
        return s;
      };
      let sawStageBuilder = false;
      let editedLangGraphNodeId: string | null = null;
      let suppressedReasoningChars = 0;
      const suppressedReasoningNodes = new Set<string>();
      const pendingToolCalls = new Map<
        string,
        { name: string; message: string; args?: Record<string, unknown> }
      >();
      const executedArgsByToolName = new Map<string, Record<string, unknown>[]>();
      let emittedAnyText = false;
      const toolOutcomes: Array<{
        name: string;
        message: string;
        isError: boolean;
        error?: string;
      }> = [];
      const emitText = (content: string) => {
        if (!content) return;
        if (!emittedAnyText && !content.trim()) return;
        emittedAnyText = true;
        res.write(JSON.stringify({ type: "text", content }) + "\n");
      };

      try {
        for await (const event of graphStream) {
          usageCollector.handleEvent(event);
          if (clientDisconnected) break;
          const isInternalSilent =
            Boolean(event.metadata?.internalSilent) ||
            (Array.isArray(event.tags) && event.tags.includes("internal_silent"));
          if (isInternalSilent) {
            continue;
          }
          const nodeName = event.metadata?.langgraph_node;
          if (nodeName && STAGE_BUILDER_NODES.has(nodeName)) {
            sawStageBuilder = true;
          }
          if (event.event === "on_chat_model_stream") {
            const chunk = event.data.chunk;
            const { reasoning: explicitReasoning, rawText } =
              extractChunkReasoningAndText(chunk);
            const splitterKey = nodeName || "__default__";
            const split = rawText
              ? getSplitter(splitterKey).push(rawText)
              : { reasoning: "", text: "" };

            const reasoningOut = explicitReasoning + split.reasoning;
            const allowReasoningStream =
              resolvedLlmConfig.thinkingEnabled && nodeName !== "intentIdentifier";
            if (reasoningOut) {
              if (allowReasoningStream) {
                res.write(
                  JSON.stringify({
                    type: "reasoning",
                    content: reasoningOut,
                    ...(nodeName ? { node: nodeName } : {}),
                  }) + "\n",
                );
              } else if (!resolvedLlmConfig.thinkingEnabled) {
                suppressedReasoningChars += reasoningOut.length;
                if (nodeName) suppressedReasoningNodes.add(nodeName);
              }
            }

            if (nodeName && !STREAMING_TEXT_NODES.has(nodeName)) {
              continue;
            }

            if (split.text) {
              if (nodeName) {
                if (nodeName === "requirementsAgent" && !streamedTextNodes.has(nodeName)) {
                  emitText("<!-- DISCOVERY_CARD -->\n");
                } else if (nodeName === "planAgent" && !streamedTextNodes.has(nodeName)) {
                  emitText("<!-- DESIGN_SPEC_CARD -->\n");
                }
                streamedTextNodes.add(nodeName);
              }
              emitText(split.text);
            }
          } else if (event.event === "on_chat_model_end") {
            const splitterKey = nodeName || "__default__";
            const leftover = thinkSplitters.get(splitterKey)?.flush();
            thinkSplitters.delete(splitterKey);
            if (leftover) {
              const allowReasoningStream =
                resolvedLlmConfig.thinkingEnabled && nodeName !== "intentIdentifier";
              if (leftover.reasoning) {
                if (allowReasoningStream) {
                  res.write(
                    JSON.stringify({
                      type: "reasoning",
                      content: leftover.reasoning,
                      ...(nodeName ? { node: nodeName } : {}),
                    }) + "\n",
                  );
                } else if (!resolvedLlmConfig.thinkingEnabled) {
                  suppressedReasoningChars += leftover.reasoning.length;
                  if (nodeName) suppressedReasoningNodes.add(nodeName);
                }
              }
              if (
                leftover.text &&
                (!nodeName || STREAMING_TEXT_NODES.has(nodeName))
              ) {
                emitText(leftover.text);
              }
            }
            if (
              nodeName &&
              !STREAMING_TEXT_NODES.has(nodeName) &&
              nodeName !== "reflectAgent"
            ) {
              continue;
            }
            const output = event.data?.output;
            const toolCalls = Array.isArray(output?.tool_calls)
              ? output.tool_calls
              : [];
            for (const call of toolCalls) {
              const name = call?.name;
              if (!name || name === "deliver_response") continue;
              const callId = typeof call?.id === "string" ? call.id : undefined;
              const message = formatToolCallLog(name, call.args, nodeLabelLookup);
              const previewArgs = sanitizeToolPayloadPreview(call.args);
              logger.info(
                `[canvas-ai] tool_call node=${nodeName || "unknown"} id=${callId || "none"} name=${name} summary="${message}"`,
              );
              if (callId) {
                pendingToolCalls.set(callId, {
                  name,
                  message,
                  ...(previewArgs ? { args: previewArgs } : {}),
                });
              }
              res.write(
                JSON.stringify({
                  type: "tool_call",
                  ...(callId ? { id: callId } : {}),
                  name,
                  message,
                  ...(previewArgs ? { args: previewArgs } : {}),
                }) + "\n",
              );
            }
          } else if (event.event === "on_tool_start" && event.name && event.name !== "deliver_response") {
            const expandedArgs = sanitizeToolPayloadPreview(event.data?.input);
            if (expandedArgs) {
              const queue = executedArgsByToolName.get(event.name) ?? [];
              queue.push(expandedArgs);
              executedArgsByToolName.set(event.name, queue);
            }
          } else if (event.event === "on_chain_end" && nodeName === "tools") {
            const outMessages = Array.isArray(event.data?.output?.messages)
              ? event.data.output.messages
              : [];
            for (const tm of outMessages) {
              const rawCallId =
                tm && typeof tm === "object" ? getMessagePropNested(tm, "tool_call_id") : undefined;
              const callId = typeof rawCallId === "string" ? rawCallId : undefined;
              const pending = callId ? pendingToolCalls.get(callId) : undefined;
              if (callId) pendingToolCalls.delete(callId);
              const rawName =
                tm && typeof tm === "object" ? getMessagePropNested(tm, "name") : undefined;
              const name =
                (typeof rawName === "string" && rawName) ||
                pending?.name ||
                "canvas_tool";
              if (name === "deliver_response") continue;
              const expandedQueue = executedArgsByToolName.get(name);
              const executedArgs =
                expandedQueue && expandedQueue.length > 0
                  ? expandedQueue.shift()
                  : undefined;
              const toolOutputText = extractMessageTextContent(tm);
              if (name === "inspect_canvas_graph" && toolOutputText) {
                const nodeHeaderRe = /^-\s+\*\*([^*]+)\*\*\s+\[id:\s*`([^`]+)`/gm;
                let m: RegExpExecArray | null;
                while ((m = nodeHeaderRe.exec(toolOutputText)) !== null) {
                  if (m[2] && m[1] && !nodeLabelLookup.has(m[2])) {
                    nodeLabelLookup.set(m[2], m[1].trim());
                  }
                }
              }
              const finalArgs = executedArgs ?? pending?.args;
              const formattedFromFinal = finalArgs
                ? formatToolCallLog(name, finalArgs as ToolCallLogArgs, nodeLabelLookup)
                : undefined;
              const isGenericInspectFallback =
                name === "inspect_canvas_graph" &&
                formattedFromFinal === "Inspecting live canvas architecture";
              const message =
                pending?.args &&
                "intent" in pending.args &&
                formattedFromFinal &&
                !isGenericInspectFallback
                  ? formattedFromFinal
                  : pending?.message ||
                    formattedFromFinal ||
                    formatToolCallLog(name, {}, nodeLabelLookup);
              const outcome = inspectToolOutcome(tm);
              const outputPreview = summarizeToolResultOutput(tm);
              const logFn = outcome.isError ? logger.error : logger.info;
              logFn(
                `[canvas-ai] tool_result id=${callId || "none"} name=${name} status=${outcome.isError ? "error" : "success"}${outcome.error ? ` error="${outcome.error}"` : ""}`,
              );
              if (!outcome.isError && !NON_MUTATION_TOOL_NAMES.has(name)) {
                emittedCanvasMutation = true;
              }
              toolOutcomes.push({
                name,
                message,
                isError: outcome.isError,
                ...(outcome.error ? { error: outcome.error } : {}),
              });
              res.write(
                JSON.stringify({
                  type: "tool_result",
                  ...(callId ? { id: callId } : {}),
                  name,
                  message,
                  status: outcome.isError ? "error" : "success",
                  ...(outcome.error ? { error: outcome.error } : {}),
                  ...(finalArgs ? { args: finalArgs } : {}),
                  ...(outputPreview !== undefined ? { output: outputPreview } : {}),
                }) + "\n",
              );
            }
          } else if (
            event.event === "on_chain_end" &&
            nodeName &&
            FALLBACK_TEXT_NODES.has(nodeName)
          ) {
            const outMessages = event.data?.output?.messages;
            const lastOut = Array.isArray(outMessages)
              ? outMessages[outMessages.length - 1]
              : undefined;
            const rawFallback = extractMessageTextContent(lastOut);
            const fallbackText = rawFallback ? stripInlineThinkTags(rawFallback) : "";
            if (!streamedTextNodes.has(nodeName)) {
              if (fallbackText) {
                streamedTextNodes.add(nodeName);
                emitText(fallbackText);
              }
            } else if (
              nodeName === "verifyAgent" &&
              fallbackText.includes("<!-- STAGE_APPROVAL_CARD -->")
            ) {
              emitText("\n<!-- STAGE_APPROVAL_CARD -->");
            }
          } else if (event.event === "on_tool_end") {
            const lgNodeId = extractEditedLangGraphNodeId(
              event.name,
              event.data?.output,
            );
            if (lgNodeId) {
              editedLangGraphNodeId = lgNodeId;
            }
          }
        }
        if (!clientDisconnected && pendingToolCalls.size > 0) {
          logger.warn(
            `[canvas-ai] Flushing ${pendingToolCalls.size} unresolved pending tool call(s) at pass end`,
          );
          for (const [callId, pending] of pendingToolCalls.entries()) {
            const error = "Tool execution did not finish before the response stream ended";
            toolOutcomes.push({
              name: pending.name,
              message: pending.message,
              isError: true,
              error,
            });
            res.write(
              JSON.stringify({
                type: "tool_result",
                id: callId,
                name: pending.name,
                message: pending.message,
                status: "error",
                error,
              }) + "\n",
            );
          }
          pendingToolCalls.clear();
        }
        if (!clientDisconnected && !emittedAnyText && toolOutcomes.length > 0) {
          const failed = toolOutcomes.filter((o) => o.isError);
          const succeeded = toolOutcomes.filter((o) => !o.isError);
          if (failed.length > 0) {
            const failDetails = failed
              .slice(0, 4)
              .map((f) => `- \`${f.name}\` (${f.message}): ${f.error || "Failed"}`)
              .join("\n");
            emitText(
              `One or more canvas updates failed (${failed.length} failed, ${succeeded.length} succeeded):\n\n${failDetails}`,
            );
          } else {
            const summaryList = succeeded
              .slice(0, 6)
              .map((s) => `- ${s.message}`)
              .join("\n");
            emitText(`Completed ${succeeded.length} canvas update(s):\n\n${summaryList}`);
          }
        }
      } finally {
        if (suppressedReasoningChars > 0) {
          logger.info(
            `[canvas-ai] Model still emitted ${suppressedReasoningChars} reasoning chars while thinking=off (nodes=${Array.from(suppressedReasoningNodes).join(",") || "unknown"}, provider=${resolvedLlmConfig.provider}, model=${resolvedLlmConfig.model}, baseURL=${resolvedLlmConfig.baseURL ?? "default"})`,
          );
        }
        await usageCollector.flush();
      }
      return { sawStageBuilder, editedLangGraphNodeId };
    };

    const inferPendingDesignFromMessages = (): {
      content: string;
      status: "proposed";
    } | null => {
      for (let i = messages.length - 1; i >= 0; i--) {
        const msg = messages[i];
        if (!msg || msg.role !== "assistant") continue;
        if (msg.content.includes("<!-- CONFIRMED_DESIGN_SPEC -->")) {
          return null;
        }
        if (msg.content.includes("<!-- DISCOVERY_CARD -->")) {
          return null;
        }
        if (!planMode && /Verified the live canvas/i.test(msg.content)) {
          return null;
        }
        if (planMode && msg.content.includes("<!-- DESIGN_SPEC_CARD -->")) {
          const clean = msg.content
            .replace(/<!--\s*(DESIGN_SPEC_CARD|CONFIRMED_DESIGN_SPEC)\s*-->/g, "")
            .trim();
          return clean ? { content: clean, status: "proposed" } : null;
        }
        if (!planMode && msg.content.includes("<!-- MINI_DESIGN_CARD -->")) {
          const clean = msg.content
            .replace(/<!--\s*MINI_DESIGN_CARD\s*-->/g, "")
            .trim();
          return clean ? { content: clean, status: "proposed" } : null;
        }
      }
      return null;
    };

    const initialPlan =
      existingPlan ??
      inferPendingDesignFromMessages() ?? {
        content: "",
        status: "none" as const,
      };
    // Pause after Stage 1 (`schema_built`) and Stage 2 (`nodes_built`) by default so the user
    // can inspect SchemaView & GraphView nodes before advancing. Auto-chain only when explicitly requested.
    const shouldAutoChainStages =
      planMode &&
      Boolean(body.buildAllStages) &&
      (initialPlan.status === "proposed" || initialPlan.status === "approved");

    const initialPassResult = await runGraphPass(
      formattedMessages,
      backendCanvasState,
      initialPlan,
    );

    if (shouldAutoChainStages && !clientDisconnected) {
      const followUpStages: Array<{
        builtStatus: "schema_built" | "nodes_built";
        approvedStatus: "schema_approved" | "nodes_approved";
        banner: string;
        prompt: string;
      }> = [
          {
            builtStatus: "schema_built",
            approvedStatus: "schema_approved",
            banner:
              "\n\n---\n**Stage 2:** Building WebPages (and endpoints they hit) and Backend Services (with endpoints & pseudo-code)...\n\n",
            prompt:
              "Execute Stage 2: build all GraphView nodes (Auth, Payments, WebApp, WebPages with sections/actions & endpoints hit, StateStores, Backend Services with every endpoint + pseudo-code businessLogic + pipelineSteps, DB/Redis refs) according to the approved plan.",
          },
          {
            builtStatus: "nodes_built",
            approvedStatus: "nodes_approved",
            banner:
              "\n\n---\n**Stage 3:** Wiring WebPages to Service endpoints, Auth, DB refs, and verifying canvas...\n\n",
            prompt:
              "Execute Stage 3: connect all edges (`auth -> webApp -> webPage`, `webPage action -> service endpoint`, `service -> db_ref / redis / kafka`) and verify structural invariants.",
          },
        ];

      for (const stage of followUpStages) {
        if (clientDisconnected) break;
        const latestPlan = await client.query(api.requirements.getPlan, {
          projectId: typedProjectId,
          phase: activePhase,
        });
        if (!latestPlan || latestPlan.status !== stage.builtStatus) {
          break;
        }

        await client.mutation(api.requirements.upsertPlan, {
          projectId: typedProjectId,
          phase: activePhase,
          content: latestPlan.content,
          status: stage.approvedStatus,
        });

        res.write(JSON.stringify({ type: "text", content: stage.banner }) + "\n");

        const freshElements = await client.query(api.canvas.getBackendElements, {
          projectId: typedProjectId,
        });
        const freshCanvasState = formatCanvasState(freshElements);

        await runGraphPass(
          [new HumanMessage(stage.prompt)],
          freshCanvasState,
          { content: latestPlan.content, status: stage.approvedStatus },
        );
      }
    }

    if (emittedCanvasMutation && !clientDisconnected) {
      const afterElements = await client.query(api.canvas.getBackendElements, {
        projectId: typedProjectId,
      });
      const addedNodeIds = (afterElements.nodes ?? [])
        .map((n) => n.nodeId)
        .filter((nodeId) => !beforeNodeIds.has(nodeId));

      if (addedNodeIds.length > 0 && !clientDisconnected) {
        res.write(
          JSON.stringify({
            type: "canvas_action",
            action: "run_auto_layout",
            addedNodeIds,
          }) + "\n",
        );
      }
    }
    if (
      !shouldAutoChainStages &&
      !initialPassResult.sawStageBuilder &&
      initialPassResult.editedLangGraphNodeId &&
      !clientDisconnected
    ) {
      res.write(
        JSON.stringify({
          type: "canvas_action",
          action: "open_langgraph_studio",
          nodeId: initialPassResult.editedLangGraphNodeId,
        }) + "\n",
      );
    }
    res.end();
  } catch (error) {
    logger.error("API error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    if (!res.headersSent) {
      res
        .status(500)
        .send(`Internal Server Error: ${message}`);
    } else {
      res.write(
        JSON.stringify({
          type: "error",
          message: `Internal Server Error: ${message}`,
        }) + "\n",
      );
      res.end();
    }
  }
});
