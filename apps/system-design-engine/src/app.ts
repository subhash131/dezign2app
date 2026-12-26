import express, { type Express } from "express";
import cors from "cors";
import fs from "node:fs";
import path from "node:path";
import { routes } from "./routes";
import { mcpRouter } from "./routes/mcp";
import { requireAuth } from "./middleware/auth";

export const app: Express = express();

function resolveDesktopArtifactPath(filename: string): string | null {
  const candidates = [
    path.resolve(process.cwd(), "dist", filename),
    path.resolve(process.cwd(), "apps/system-design-engine/dist", filename),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

const ALLOWED_ORIGINS = [
  "https://www.dezign2app.com",
  "https://dezign2app.com",
];

app.use((req, res, next) => {
  if (req.headers["access-control-request-private-network"] === "true") {
    res.setHeader("Access-Control-Allow-Private-Network", "true");
  }
  next();
});

app.use(
  cors({
    origin(origin, callback) {
      // Allow requests with no Origin (Electron, curl, server-to-server)
      if (!origin) {
        callback(null, true);
        return;
      }
      if (
        ALLOWED_ORIGINS.includes(origin) ||
        /^http:\/\/localhost(:\d+)?$/.test(origin) ||
        /^http:\/\/127\.0\.0\.1(:\d+)?$/.test(origin)
      ) {
        callback(null, true);
        return;
      }
      callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    exposedHeaders: ["mcp-session-id"],
  }),
);
app.use(express.json({ limit: "50mb" }));

app.get("/", (req, res) => {
  res.send("System Design Engine is running!");
});

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "system-design-engine" });
});

app.get("/desktop-engine/manifest.json", (_req, res) => {
  const manifestPath = resolveDesktopArtifactPath("desktop-manifest.json");
  if (!manifestPath) {
    res.status(404).json({ error: "Desktop engine manifest not available" });
    return;
  }
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.sendFile(manifestPath);
});

app.get("/desktop-engine/index.cjs", (_req, res) => {
  const bundlePath = resolveDesktopArtifactPath("desktop.cjs");
  if (!bundlePath) {
    res.status(404).json({ error: "Desktop engine bundle not available" });
    return;
  }
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/javascript; charset=utf-8");
  res.sendFile(bundlePath);
});

app.use("/mcp", mcpRouter);
app.use(requireAuth, routes);
