import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { AuthContext } from "./auth.js";
import { registerMcpTools } from "./registerTools.js";

export interface Session {
  server: McpServer;
  transport: StreamableHTTPServerTransport;
  createdAt: number;
  userId?: string;
  orgId?: string;
  keyId?: string;
  projectId?: string;
  authToken?: string;
}

export interface CreateSessionOptions {
  requestedProjectId?: string;
  onClose?: () => void;
}

export async function createSession(
  sessionId: string,
  auth?: AuthContext | null,
  options?: CreateSessionOptions,
): Promise<Session> {
  const requestedProjectId = options?.requestedProjectId?.trim() || undefined;
  if (auth?.projectId && requestedProjectId && auth.projectId !== requestedProjectId) {
    throw new Error("API key is bound to a different project");
  }

  const effectiveProjectId = auth?.projectId || requestedProjectId;

  console.log(
    `[SESSION] Creating new session: ${sessionId}${auth ? ` for user ${auth.userId}` : ""}${effectiveProjectId ? ` (project=${effectiveProjectId})` : ""}`,
  );

  const server = new McpServer({
    name: "System Design Engine",
    version: "1.0.0",
  });

  registerMcpTools(server, {
    boundProjectId: effectiveProjectId,
    boundAuthToken: auth?.token,
    requireBoundProject: Boolean(effectiveProjectId),
  });

  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: () => sessionId,
    enableJsonResponse: true,
  });

  if (options?.onClose) {
    transport.onclose = options.onClose;
  }
  transport.onerror = (err) => {
    console.error(`[SESSION] Transport error (${sessionId}):`, err);
  };

  await server.connect(transport);

  return {
    server,
    transport,
    createdAt: Date.now(),
    userId: auth?.userId,
    orgId: auth?.orgId,
    keyId: auth?.keyId,
    projectId: effectiveProjectId,
    authToken: auth?.token,
  };
}

export function cleanupOldSessions(
  sessions: Map<string, Session>,
  maxAge: number,
): void {
  const now = Date.now();

  for (const [id, session] of sessions.entries()) {
    if (now - session.createdAt > maxAge) {
      console.log(`[CLEANUP] Removing session: ${id}`);
      sessions.delete(id);
      session.transport.close().catch(() => { });
      session.server.close().catch(() => { });
    }
  }
}
