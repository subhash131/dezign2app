import { Router, type Router as ExpressRouter } from "express";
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
    provider?: unknown;
    baseURL?: unknown;
    apiKey?: unknown;
  };

  const provider =
    typeof body.provider === "string" ? body.provider.trim() : undefined;
  const baseURL =
    typeof body.baseURL === "string" ? body.baseURL.trim() : undefined;
  const apiKey =
    typeof body.apiKey === "string" ? body.apiKey.trim() : undefined;

  const result = await discoverModelsFromEndpoint({
    provider,
    baseURL,
    apiKey,
  });

  res.status(result.ok ? 200 : 200).json(result);
});
