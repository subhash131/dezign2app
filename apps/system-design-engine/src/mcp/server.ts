import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerMcpTools } from "./registerTools.js";

export function createMcpServer(options?: {
  boundProjectId?: string;
  boundAuthToken?: string;
  requireBoundProject?: boolean;
}) {
  const server = new McpServer({
    name: "System Design Engine",
    version: "1.0.0",
  });

  registerMcpTools(server, options);
  return server;
}

export async function startStdioServer() {
  const boundAuthToken =
    process.env.DEZIGN2APP_API_KEY?.trim() ||
    process.env.SYSTEM_DESIGN_ENGINE_API_KEY?.trim() ||
    process.env.MCP_API_KEY?.trim() ||
    undefined;
  const boundProjectId =
    process.env.DEZIGN2APP_PROJECT_ID?.trim() ||
    process.env.MCP_PROJECT_ID?.trim() ||
    undefined;

  const server = createMcpServer({
    boundAuthToken,
    boundProjectId,
    requireBoundProject: Boolean(boundProjectId),
  });
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("System Design Engine MCP Server running on stdio");
}
