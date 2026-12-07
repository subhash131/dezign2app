import { Router, type Router as ExpressRouter } from "express";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import {
  discoverModelsFromEndpoint,
  getConfiguredModelStatus,
} from "../ai/llmFactory";

export const modelsRouter: ExpressRouter = Router();

modelsRouter.get("/info", (_req, res) => {
  const status = getConfiguredModelStatus();
  res.json({
    available: true,
    configured: status.hasApiKey,
    provider: status.provider,
    model: status.model,
    fastModel: status.fastModel,
    isLocal: status.isLocal,
  });
});

modelsRouter.post("/discover", async (req, res) => {
  const body = (req.body && typeof req.body === "object" ? req.body : {}) as {
    connectionId?: unknown;
    provider?: unknown;
    baseURL?: unknown;
    apiKey?: unknown;
    convexUrl?: unknown;
    token?: unknown;
  };

  const connectionId =
    typeof body.connectionId === "string" ? body.connectionId.trim() : undefined;
  let provider =
    typeof body.provider === "string" ? body.provider.trim() : undefined;
  let baseURL =
    typeof body.baseURL === "string" ? body.baseURL.trim() : undefined;
  let apiKey =
    typeof body.apiKey === "string" ? body.apiKey.trim() : undefined;

  if (connectionId && !apiKey) {
    const convexUrl =
      (typeof body.convexUrl === "string" ? body.convexUrl.trim() : undefined) ||
      process.env.CONVEX_URL;
    const authHeader = req.headers.authorization;
    const bearerToken = authHeader?.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : undefined;
    const token =
      bearerToken ||
      (typeof body.token === "string" ? body.token.trim() : undefined);

    if (convexUrl) {
      try {
        const client = new ConvexHttpClient(convexUrl);
        if (token && token.includes(".") && !token.startsWith("sk_")) {
          client.setAuth(token);
        }
        const resolved = await client.query(
          api.ai.connections.resolveForExecution,
          {
            connectionId: connectionId as Id<"user_ai_connections">,
          },
        );
        provider = provider || resolved.provider;
        baseURL = baseURL || resolved.baseURL;
        apiKey = resolved.apiKey || undefined;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to resolve saved connection";
        res.status(200).json({
          ok: false,
          provider: provider || "custom",
          baseURL: baseURL || "",
          models: [],
          error: msg,
        });
        return;
      }
    }
  }

  const result = await discoverModelsFromEndpoint({
    provider,
    baseURL,
    apiKey,
  });

  res.status(200).json(result);
});
