import { Router, type Router as ExpressRouter } from "express";
import { canvasAiRouter } from "./canvas-ai";
import { pageEditorRouter } from "./page-editor";
import { generatorsRouter } from "./generators";
import { modelsRouter } from "./models";
import { requirementsRouter } from "./requirements";
import { getUserModelUsage } from "../ai/usageTracker";

export const routes: ExpressRouter = Router();

routes.get("/auth-check", (_req, res) => {
    res.json({
        ok: true,
        userId: res.locals.auth?.sub ?? null,
        auth: res.locals.auth ?? null,
    });
});

routes.get("/usage", async (req, res) => {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith("Bearer ")
        ? authHeader.slice(7).trim()
        : undefined;
    const model =
        typeof req.query.model === "string" && req.query.model.trim().length > 0
            ? req.query.model.trim()
            : undefined;
    const convexUrl =
        typeof req.query.convexUrl === "string" && req.query.convexUrl.trim().length > 0
            ? req.query.convexUrl.trim()
            : undefined;

    const usageByModel = await getUserModelUsage({ token, convexUrl }, model);
    res.json({
        userId: res.locals.auth?.sub ?? null,
        usageByModel,
    });
});


routes.use("/canvas-ai", canvasAiRouter);
routes.use("/page-editor", pageEditorRouter);
routes.use("/models", modelsRouter);
routes.use("/requirements", requirementsRouter);
routes.use(generatorsRouter);
