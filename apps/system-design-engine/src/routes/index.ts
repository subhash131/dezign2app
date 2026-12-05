import { Router, type Router as ExpressRouter } from "express";
import { canvasAiRouter } from "./canvas-ai";
import { pageEditorRouter } from "./page-editor";
import { generatorsRouter } from "./generators";

export const routes: ExpressRouter = Router();

routes.get("/auth-check", (_req, res) => {
    res.json({
        ok: true,
        userId: res.locals.auth?.sub ?? null,
        auth: res.locals.auth ?? null,
    });
});


routes.use("/canvas-ai", canvasAiRouter);
routes.use("/page-editor", pageEditorRouter);
routes.use(generatorsRouter);
