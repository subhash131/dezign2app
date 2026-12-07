import express, { type Express } from "express";
import cors from "cors";
import { routes } from "./routes";
import { requireAuth } from "./middleware/auth";

export const app: Express = express();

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
  }),
);
app.use(express.json({ limit: "50mb" }));

app.get("/", (req, res) => {
  res.send("System Design Engine is running!");
});

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "system-design-engine" });
});

app.use(requireAuth, routes);
