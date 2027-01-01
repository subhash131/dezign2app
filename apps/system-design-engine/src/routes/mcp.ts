import { Router, type Request, type Router as ExpressRouter } from "express";
import crypto from "crypto";
import {
  AuthUpstreamError,
  extractAuthToken,
  resolveAuth,
  type AuthContext,
} from "../mcp/auth";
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

function summarizeRpcMethod(req: Request): string {
  if (typeof req.body?.method === "string") {
    return req.body.method;
  }
  if (Array.isArray(req.body)) {
    const methods = req.body
      .map((m: unknown) =>
        m && typeof m === "object" && "method" in m && typeof m.method === "string"
          ? m.method
          : null,
      )
      .filter((m): m is string => m !== null);
    if (methods.length > 0) {
      return methods.join(",");
    }
  }
  return req.method;
}

function classifyTokenKind(authToken: string | null): string {
  if (!authToken) return "none";
  if (authToken.startsWith("sk_live_") || authToken.startsWith("sk_test_")) {
    return "api_key";
  }
  if (authToken.includes(".")) return "jwt";
  return "unknown";
}

mcpRouter.options("/", (_req, res) => {
  res.sendStatus(204);
});

mcpRouter.all("/", async (req, res) => {
  try {
    const allowUnauthenticated = process.env.ALLOW_UNAUTHENTICATED === "true";
    const authToken = extractAuthToken(req);
    const rpcMethod = summarizeRpcMethod(req);
    const tokenKind = classifyTokenKind(authToken);

    let authContext: AuthContext | null = null;
    if (authToken) {
      try {
        authContext = await resolveAuth(authToken);
      } catch (err) {
        if (err instanceof AuthUpstreamError) {
          console.error(
            `[MCP] 503 Upstream auth unavailable (${req.method} ${rpcMethod}, tokenKind=${tokenKind}): ${err.message}`,
          );
          if (!allowUnauthenticated) {
            res.setHeader("Retry-After", "1");
            res.status(503).json({
              jsonrpc: "2.0",
              error: {
                code: -32000,
                message:
                  "Service Unavailable: authentication backend temporarily unavailable, please retry",
              },
              id: null,
            });
            return;
          }
        } else {
          throw err;
        }
      }
    }

    if (!allowUnauthenticated && !authContext) {
      console.warn(
        `[MCP] 401 Unauthorized (${req.method} ${rpcMethod}, hasAuthHeader=${Boolean(req.headers.authorization)}, tokenKind=${tokenKind})`,
      );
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
        console.warn(
          `[MCP] 404 Session not found: ${existingSessionId} (${req.method} ${rpcMethod})`,
        );
        res.status(404).json({ error: "Session not found" });
        return;
      }

      if (!allowUnauthenticated && authContext) {
        if (session.userId && session.userId !== authContext.userId) {
          console.warn(
            `[MCP] 403 Forbidden: session ${existingSessionId} user mismatch (${req.method} ${rpcMethod})`,
          );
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
          console.warn(
            `[MCP] 403 Forbidden: session ${existingSessionId} API key mismatch (${req.method} ${rpcMethod})`,
          );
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
        console.log(`[MCP] Deleted session via DELETE: ${existingSessionId}`);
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
            if (sessions.delete(sessionId)) {
              console.log(`[MCP] Session closed and removed: ${sessionId}`);
            }
          },
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Forbidden";
        console.warn(
          `[MCP] 403 Session creation rejected (${sessionId}): ${message}`,
        );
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
        console.warn(
          `[MCP] Initialize returned HTTP ${res.statusCode}; removing session ${sessionId}`,
        );
        sessions.delete(sessionId);
      }
      return;
    }

    if (req.method === "GET") {
      console.warn(
        `[MCP] 405 Method Not Allowed: GET without mcp-session-id (user=${authContext?.userId ?? "unauthenticated"})`,
      );
      res.setHeader("Allow", "POST, DELETE");
      res.status(405).json({
        jsonrpc: "2.0",
        error: {
          code: -32000,
          message:
            "Method Not Allowed: initialize a session via POST before opening a GET SSE stream",
        },
        id: null,
      });
      return;
    }

    console.warn(
      `[MCP] 400 Bad Request: No valid session ID provided (${req.method} ${rpcMethod}, user=${authContext?.userId ?? "unauthenticated"})`,
    );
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
