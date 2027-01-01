import { Router, type Router as ExpressRouter } from "express";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import { generateCacheConfig } from "../ai/cache-generator";
import {
  generateBusinessLogicCode,
  generateDbOperationCode,
  generateTransformerCode,
  generateAuthHookCode,
  generateMiddlewareCode,
  generateLangGraphHookCode,
} from "../ai/code-generator";
import { parseLlmRequestConfig, type LlmRuntimeOverride } from "../ai/llmFactory";

export const generatorsRouter: ExpressRouter = Router();

async function resolveLlmOverrideFromRequest(body: {
  llmConfig?: unknown;
  convexUrl?: string;
  token?: string;
}): Promise<LlmRuntimeOverride | undefined> {
  const parsed = parseLlmRequestConfig(body.llmConfig);
  let llmOverride = parsed.override;
  const convexUrl = body.convexUrl || process.env.CONVEX_URL;

  if (parsed.connectionId && convexUrl) {
    try {
      const client = new ConvexHttpClient(convexUrl);
      if (
        body.token &&
        typeof body.token === "string" &&
        body.token.includes(".") &&
        !body.token.startsWith("sk_")
      ) {
        client.setAuth(body.token);
      }
      const resolvedConn = await client.query(
        api.ai.connections.resolveForExecution,
        {
          connectionId: parsed.connectionId as Id<"user_ai_connections">,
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
    } catch (err) {
      console.warn(
        "[generators/generate-code] Failed to resolve connectionId llmConfig:",
        err instanceof Error ? err.message : err,
      );
    }
  }

  return llmOverride;
}

generatorsRouter.post("/generate-cache-config", async (req, res) => {
  try {
    const { description, convexUrl, token, projectId, nodeId } = req.body;
    if (!description) {
      res.status(400).json({ error: "Missing description" });
      return;
    }
    const config = await generateCacheConfig(description, {
      convexUrl,
      token,
      projectId,
      nodeId,
    });
    res.json(config);
  } catch (error) {
    console.error("Generate cache config error:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

generatorsRouter.post("/generate-code", async (req, res) => {
  try {
    const llmOverride = await resolveLlmOverrideFromRequest(req.body);
    const contextType = req.body.contextType as string | undefined;

    const isDbOperation =
      contextType === "db_operation" ||
      Boolean(req.body.dbType) ||
      Boolean(req.body.tableSchema) ||
      Boolean(req.body.operation);

    let code: string;
    if (isDbOperation) {
      code = await generateDbOperationCode({ ...req.body, llmOverride });
    } else if (contextType === "transformer") {
      code = await generateTransformerCode({ ...req.body, llmOverride });
    } else if (contextType === "auth_hook" || req.body.authHook) {
      code = await generateAuthHookCode({ ...req.body, llmOverride });
    } else if (contextType === "middleware") {
      code = await generateMiddlewareCode({ ...req.body, llmOverride });
    } else if (contextType === "langgraph" || req.body.langGraphPhase) {
      code = await generateLangGraphHookCode({ ...req.body, llmOverride });
    } else {
      code = await generateBusinessLogicCode({ ...req.body, llmOverride });
    }

    res.json({ code, source: "engine" });
  } catch (error) {
    console.error("Generate code error:", error);
    const message = error instanceof Error ? error.message : "Failed to generate business logic code";
    res.status(500).json({ error: message });
  }
});
