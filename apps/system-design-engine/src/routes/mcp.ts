import { Router, type Request, type Router as ExpressRouter } from "express";
import crypto from "crypto";
import { extractAuthToken, resolveAuth, type AuthContext } from "../mcp/auth";
import { createSession, cleanupOldSessions, Session } from "../mcp/session";

export const mcpRouter: ExpressRouter = Router();

const sessions = new Map<string, Session>();
const SESSION_MAX_AGE = 1000 * 60 * 60 * 24; // 24 hours
const SESSION_CLEANUP_INTERVAL = 1000 * 60 * 60; // 1 hour

setInterval(() => {
  cleanupOldSessions(sessions, SESSION_MAX_AGE);
}, SESSION_CLEANUP_INTERVAL).unref();

function extractRequestedProjectId(req: Request): string | undefined {
  const headerVal = req.headers["x-project-id"];
  if (typeof headerVal === "string" && headerVal.trim().length > 0) {
    return headerVal.trim();
  }
  const queryVal = req.query.projectId;
  if (typeof queryVal === "string" && queryVal.trim().length > 0) {
    return queryVal.trim();
  }
  return undefined;
}

mcpRouter.options("/", (_req, res) => {
  res.sendStatus(204);
});

mcpRouter.all("/", async (req, res) => {
  try {
    const allowUnauthenticated = process.env.ALLOW_UNAUTHENTICATED === "true";
    const authToken = extractAuthToken(req);

    let authContext: AuthContext | null = null;
    if (authToken) {
      authContext = await resolveAuth(authToken);
    }

    if (!allowUnauthenticated && !authContext) {
      res.status(401).json({
        error: "Unauthorized: valid API key or JWT Bearer token required",
      });
      return;
    }

    const existingSessionId =
      typeof req.headers["mcp-session-id"] === "string"
        ? req.headers["mcp-session-id"].trim()
        : undefined;

    const isInitialize =
      req.method === "POST" &&
      (req.body?.method === "initialize" ||
        (Array.isArray(req.body) &&
          req.body.some(
            (m: unknown) =>
              Boolean(m && typeof m === "object" && "method" in m && m.method === "initialize"),
          )));

    if (req.method === "GET") {
      res.setHeader("X-Accel-Buffering", "no");
    }

    if (existingSessionId && !isInitialize) {
      const session = sessions.get(existingSessionId);
      if (!session) {
        const rpcMethod =
          typeof req.body?.method === "string" ? req.body.method : req.method;
        console.warn(
          `[MCP] 404 Session not found: ${existingSessionId} (${rpcMethod})`,
        );
        res.status(404).json({ error: "Session not found" });
        return;
      }

      if (!allowUnauthenticated && authContext) {
        if (session.userId && session.userId !== authContext.userId) {
          res.status(403).json({
            error: "Forbidden: session belongs to another user",
          });
          return;
        }
        if (
          session.keyId &&
          authContext.keyId &&
          session.keyId !== authContext.keyId
        ) {
          res.status(403).json({
            error: "Forbidden: session belongs to another API key",
          });
          return;
        }
        session.authToken = authContext.token;
      }

      await session.transport.handleRequest(
        req,
        res,
        req.method === "POST" ? req.body : undefined,
      );

      if (req.method === "DELETE") {
        sessions.delete(existingSessionId);
      }
      return;
    }

    if (isInitialize) {
      const sessionId = crypto.randomUUID();
      const requestedProjectId = extractRequestedProjectId(req);

      let session: Session;
      try {
        session = await createSession(sessionId, authContext, {
          requestedProjectId,
          onClose: () => {
            sessions.delete(sessionId);
          },
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Forbidden";
        res.status(403).json({ error: message });
        return;
      }

      sessions.set(sessionId, session);
      try {
        await session.transport.handleRequest(req, res, req.body);
      } catch (err) {
        sessions.delete(sessionId);
        throw err;
      }
      if (res.statusCode >= 400) {
        sessions.delete(sessionId);
      }
      return;
    }

    res.status(400).json({
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: "Bad Request: No valid session ID provided",
      },
      id: null,
    });
  } catch (err) {
    console.error("[MCP] Error handling request:", err);
    if (!res.headersSent) {
      res.status(500).json({ error: "Internal MCP server error" });
    }
  }
});
