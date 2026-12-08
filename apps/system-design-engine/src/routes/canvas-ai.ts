import { Router, type Router as ExpressRouter } from "express";
import { HumanMessage, AIMessage } from "@langchain/core/messages";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import {
  createGraph,
  FALLBACK_TEXT_NODES,
  STREAMING_TEXT_NODES,
} from "../ai/agent";
import { resolveLlmConfig, type LlmRuntimeOverride } from "../ai/llmFactory";
import {
  extractChunkReasoningAndText,
  stripInlineThinkTags,
  ThinkTagStreamSplitter,
} from "../ai/reasoningStream";
import { createRequestUsageCollector } from "../ai/usageTracker";
import {
  extractEditedLangGraphNodeId,
  formatToolCallLog,
  formatCanvasState,
} from "../ai/utils";

const STAGE_BUILDER_NODES = new Set([
  "schemaBuilder",
  "frontendAuthBuilder",
  "backendBuilder",
  "wiringBuilder",
]);

interface ParsedLlmRequestConfig {
  connectionId?: string;
  override?: LlmRuntimeOverride;
}

function parseLlmRequestConfig(raw: unknown): ParsedLlmRequestConfig {
  if (!raw || typeof raw !== "object") return {};
  const obj = raw as Record<string, unknown>;
  const connectionId =
    typeof obj.connectionId === "string" ? obj.connectionId.trim() : undefined;
  const provider =
    typeof obj.provider === "string" ? obj.provider.trim() : undefined;
  const baseURL =
    typeof obj.baseURL === "string" ? obj.baseURL.trim() : undefined;
  const model = typeof obj.model === "string" ? obj.model.trim() : undefined;
  const fastModel =
    typeof obj.fastModel === "string" ? obj.fastModel.trim() : undefined;
  const apiKey = typeof obj.apiKey === "string" ? obj.apiKey.trim() : undefined;
  const streamUsage =
    typeof obj.streamUsage === "boolean" ? obj.streamUsage : undefined;
  const thinkingEnabled =
    typeof obj.thinkingEnabled === "boolean" ? obj.thinkingEnabled : undefined;

  const hasOverrideFields = Boolean(
    provider ||
      baseURL ||
      model ||
      fastModel ||
      apiKey ||
      streamUsage !== undefined ||
      thinkingEnabled !== undefined,
  );

  return {
    ...(connectionId ? { connectionId } : {}),
    ...(hasOverrideFields
      ? {
          override: {
            ...(provider ? { provider } : {}),
            ...(baseURL ? { baseURL } : {}),
            ...(model ? { model } : {}),
            ...(fastModel ? { fastModel } : {}),
            ...(apiKey ? { apiKey } : {}),
            ...(streamUsage !== undefined ? { streamUsage } : {}),
            ...(thinkingEnabled !== undefined ? { thinkingEnabled } : {}),
          },
        }
      : {}),
  };
}

const NON_MUTATION_TOOL_NAMES = new Set(["inspect_canvas_graph", "deliver_response"]);

function inspectToolOutcome(msg: unknown): { isError: boolean; error?: string } {
  const rec = (msg && typeof msg === "object" ? msg : {}) as {
    status?: unknown;
    content?: unknown;
  };
  const raw =
    typeof rec.content === "string"
      ? rec.content
      : typeof msg === "string"
        ? msg
        : JSON.stringify(rec.content ?? "");

  let parsedObj: Record<string, unknown> | null = null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      parsedObj = parsed as Record<string, unknown>;
    }
  } catch {
    // Non-JSON tool output
  }

  const isError =
    rec.status === "error" ||
    parsedObj?.ok === false ||
    raw.startsWith("Error:") ||
    raw.startsWith("Failed") ||
    raw.includes("Received tool input did not match expected schema") ||
    /"ok"\s*:\s*false/.test(raw);

  if (!isError) {
    return { isError: false };
  }

  const jsonMsg =
    typeof parsedObj?.message === "string"
      ? parsedObj.message
      : typeof parsedObj?.error === "string"
        ? parsedObj.error
        : undefined;
  const lines = raw
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const firstLine = lines[0]?.replace(/^Error:\s*/i, "");
  const schemaDetails = raw.includes("Received tool input did not match expected schema")
    ? lines
        .filter((l) => l.startsWith("✖") || l.startsWith("→"))
        .slice(0, 4)
        .join(" ")
    : "";
  const fallbackLine = schemaDetails
    ? `${firstLine} (${schemaDetails})`
    : firstLine;
  const cleanError = (jsonMsg || fallbackLine || "Tool execution failed")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);

  return { isError: true, error: cleanError };
}

export const canvasAiRouter: ExpressRouter = Router();

canvasAiRouter.post("/", async (req, res) => {
  try {
    const body = req.body;
    const {
      projectId,
      chatId,
      phase: rawPhase,
      planMode: rawPlanMode,
      convexUrl: bodyConvexUrl,
      token,
      viewportCenter,
      llmConfig: rawLlmConfig,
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
      chatId,
    });

    const agent = createGraph(llmOverride);

    const [existingRequirements, existingPlan, allPhases] = planMode
      ? await Promise.all([
          client.query(api.requirements.get, {
            projectId,
            phase: activePhase,
          }),
          client.query(api.requirements.getPlan, {
            projectId,
            phase: activePhase,
          }),
          activePhase > 1
            ? client.query(api.requirements.listPhases, { projectId })
            : Promise.resolve([]),
        ])
      : [null, null, []];

    const priorPhasesContext =
      activePhase > 1
        ? allPhases
            .filter(
              (p) =>
                p.phase < activePhase &&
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

    // Fetch canvas state directly from backend
    const elements = await client.query(api.canvas.getBackendElements, {
      projectId,
    });
    const backendCanvasState = formatCanvasState(elements);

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
          phase: activePhase,
          planMode,
          priorPhasesContext,
          canvasStateContext: passCanvasState,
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
      const pendingToolCalls = new Map<string, { name: string; message: string }>();

      try {
        for await (const event of graphStream) {
          usageCollector.handleEvent(event);
          if (clientDisconnected) break;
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
                res.write(
                  JSON.stringify({ type: "text", content: "<!-- DISCOVERY_CARD -->\n" }) + "\n",
                );
              } else if (nodeName === "planAgent" && !streamedTextNodes.has(nodeName)) {
                res.write(
                  JSON.stringify({ type: "text", content: "<!-- DESIGN_SPEC_CARD -->\n" }) + "\n",
                );
              }
              streamedTextNodes.add(nodeName);
            }
            res.write(
              JSON.stringify({ type: "text", content: split.text }) + "\n",
            );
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
              res.write(
                JSON.stringify({ type: "text", content: leftover.text }) + "\n",
              );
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
            const message = formatToolCallLog(name, call.args);
            if (callId) {
              pendingToolCalls.set(callId, { name, message });
            }
            res.write(
              JSON.stringify({
                type: "tool_call",
                ...(callId ? { id: callId } : {}),
                name,
                message,
              }) + "\n",
            );
          }
        } else if (event.event === "on_chain_end" && nodeName === "tools") {
          const outMessages = Array.isArray(event.data?.output?.messages)
            ? event.data.output.messages
            : [];
          for (const tm of outMessages) {
            const tmRec = (tm && typeof tm === "object" ? tm : {}) as {
              tool_call_id?: unknown;
              name?: unknown;
            };
            const callId =
              typeof tmRec.tool_call_id === "string" ? tmRec.tool_call_id : undefined;
            const pending = callId ? pendingToolCalls.get(callId) : undefined;
            if (callId) pendingToolCalls.delete(callId);
            const name =
              (typeof tmRec.name === "string" && tmRec.name) ||
              pending?.name ||
              "canvas_tool";
            if (name === "deliver_response") continue;
            const message = pending?.message || formatToolCallLog(name, {});
            const outcome = inspectToolOutcome(tm);
            if (!outcome.isError && !NON_MUTATION_TOOL_NAMES.has(name)) {
              emittedCanvasMutation = true;
            }
            res.write(
              JSON.stringify({
                type: "tool_result",
                ...(callId ? { id: callId } : {}),
                name,
                message,
                status: outcome.isError ? "error" : "success",
                ...(outcome.error ? { error: outcome.error } : {}),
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
          const fallbackText =
            typeof lastOut?.content === "string"
              ? stripInlineThinkTags(lastOut.content)
              : "";
          if (!streamedTextNodes.has(nodeName)) {
            if (fallbackText) {
              streamedTextNodes.add(nodeName);
              res.write(
                JSON.stringify({ type: "text", content: fallbackText }) + "\n",
              );
            }
          } else if (
            nodeName === "verifyAgent" &&
            fallbackText.includes("<!-- STAGE_APPROVAL_CARD -->")
          ) {
            res.write(
              JSON.stringify({
                type: "text",
                content: "\n<!-- STAGE_APPROVAL_CARD -->",
              }) + "\n",
            );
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
      } finally {
        if (suppressedReasoningChars > 0) {
          console.warn(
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
        if (msg.content.includes("<!-- DESIGN_SPEC_CARD -->")) {
          const clean = msg.content
            .replace(/<!--\s*(DESIGN_SPEC_CARD|CONFIRMED_DESIGN_SPEC)\s*-->/g, "")
            .trim();
          return clean ? { content: clean, status: "proposed" } : null;
        }
      }
      return null;
    };

    const initialPlan = !planMode
      ? {
          content: "",
          status: "none" as const,
        }
      : existingPlan ??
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
          projectId,
          phase: activePhase,
        });
        if (!latestPlan || latestPlan.status !== stage.builtStatus) {
          break;
        }

        await client.mutation(api.requirements.upsertPlan, {
          projectId,
          phase: activePhase,
          content: latestPlan.content,
          status: stage.approvedStatus,
        });

        res.write(JSON.stringify({ type: "text", content: stage.banner }) + "\n");

        const freshElements = await client.query(api.canvas.getBackendElements, {
          projectId,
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
      res.write(
        JSON.stringify({ type: "canvas_action", action: "run_auto_layout" }) +
          "\n",
      );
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
    console.error("API error:", error);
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
