import { Router, type Router as ExpressRouter } from "express";
import type { BaseMessage } from "@langchain/core/messages";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import {
  createTieredModels,
  parseLlmRequestConfig,
  resolveLlmConfig,
} from "../ai/llmFactory";
import { buildDraftOrEditRequirementsPrompt } from "../ai/prompts";
import { canonicalizeRequirementsPayload } from "../ai/agent/nodes";
import { parseRequirementsWithRetry } from "../ai/agent/utils";
import { recordLangChainInvokeUsage } from "../ai/usageTracker";

export const requirementsRouter: ExpressRouter = Router();

interface DraftRequirementsRequestBody {
  projectId?: string;
  phase?: number;
  instruction?: string;
  existing?: {
    functional?: string[];
    nonFunctional?: string[];
    assumptions?: string[];
  };
  priorPhasesContext?: string;
  canvasStateContext?: string;
  convexUrl?: string;
  token?: string;
  llmConfig?: unknown;
}

function normalizeStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((item): item is string => typeof item === "string")
    .map((s) => s.trim())
    .filter(Boolean);
}

requirementsRouter.post("/draft", async (req, res) => {
  const startedAt = Date.now();
  try {
    const body = (req.body ?? {}) as DraftRequirementsRequestBody;
    const instruction =
      typeof body.instruction === "string" ? body.instruction.trim() : "";
    if (!instruction) {
      res.status(400).json({ ok: false, error: "Missing instruction" });
      return;
    }

    const activePhase =
      typeof body.phase === "number" &&
      Number.isFinite(body.phase) &&
      body.phase >= 1
        ? Math.floor(body.phase)
        : 1;

    const existing = {
      functional: normalizeStringArray(body.existing?.functional),
      nonFunctional: normalizeStringArray(body.existing?.nonFunctional),
      assumptions: normalizeStringArray(body.existing?.assumptions),
    };

    const authHeader = req.headers.authorization;
    const headerToken = authHeader?.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : undefined;
    const token =
      (typeof body.token === "string" && body.token.trim()) || headerToken;
    const convexUrl = body.convexUrl || process.env.CONVEX_URL;

    const parsedLlmConfig = parseLlmRequestConfig(body.llmConfig);
    let llmOverride = parsedLlmConfig.override;

    if (parsedLlmConfig.connectionId && convexUrl) {
      const client = new ConvexHttpClient(convexUrl);
      if (
        token &&
        typeof token === "string" &&
        token.includes(".") &&
        !token.startsWith("sk_")
      ) {
        client.setAuth(token);
      }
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

    const resolvedConfig = resolveLlmConfig(process.env, llmOverride);
    const models = createTieredModels(llmOverride);
    const prompt = buildDraftOrEditRequirementsPrompt({
      instruction,
      existing,
      activePhase,
      priorPhasesContext:
        typeof body.priorPhasesContext === "string"
          ? body.priorPhasesContext
          : undefined,
      canvasStateContext:
        typeof body.canvasStateContext === "string"
          ? body.canvasStateContext
          : undefined,
    });

    let lastResponse: BaseMessage | undefined;
    const parsed = await parseRequirementsWithRetry(
      models.planner,
      prompt,
      {},
      2,
      (resp) => {
        lastResponse = resp;
      },
    );

    if (!parsed) {
      await recordLangChainInvokeUsage({
        ctx: { convexUrl, token, projectId: body.projectId },
        feature: "canvas_ai",
        operation: "requirements_draft",
        defaultModel: resolvedConfig.model,
        defaultProvider: resolvedConfig.provider,
        latencyMs: Date.now() - startedAt,
        status: "error",
        error: "Failed to parse structured requirements JSON from model",
      });
      res.status(422).json({
        ok: false,
        error:
          "Model did not return valid specifications JSON. Please try again or rephrase.",
      });
      return;
    }

    await recordLangChainInvokeUsage({
      ctx: { convexUrl, token, projectId: body.projectId },
      feature: "canvas_ai",
      operation: "requirements_draft",
      defaultModel: resolvedConfig.model,
      defaultProvider: resolvedConfig.provider,
      output: lastResponse,
      latencyMs: Date.now() - startedAt,
      status: "success",
    });

    const canonicalized = canonicalizeRequirementsPayload(parsed);
    res.json({ ok: true, requirements: canonicalized });
  } catch (error) {
    console.error("[requirementsRouter] Error drafting requirements:", error);
    const message =
      error instanceof Error
        ? error.message
        : "Failed to draft specifications with AI";
    res.status(500).json({ ok: false, error: message });
  }
});
