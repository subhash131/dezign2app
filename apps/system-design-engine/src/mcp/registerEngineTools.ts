import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { HumanMessage } from "@langchain/core/messages";
import { z } from "zod";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import { allTools } from "../ai/tools/index.js";
import { createGraph } from "../ai/agent.js";
import { createUiEditorGraph, runStudioDesignPipeline } from "../ai/ui-agent/index.js";
import { generateBusinessLogicCode, generateDbOperationCode } from "../ai/code-generator.js";
import { generateCacheConfig } from "../ai/cache-generator.js";
import { discoverModelsFromEndpoint, getConfiguredModelStatus } from "../ai/llmFactory.js";
import { getUserModelUsage } from "../ai/usageTracker.js";
import {
  fetchCanvasElements,
  fetchCanvasRevision,
  formatCanvasState,
} from "../ai/utils.js";
import { createAuthenticatedConvexClient } from "../lib/convexClient.js";

function mcpText(text: string, isError?: boolean): CallToolResult {
  const content: CallToolResult["content"] = [{ type: "text", text }];
  return isError ? { content, isError } : { content };
}

function resolveTokenFromEnv(boundAuthToken?: string): string | undefined {
  return (
    boundAuthToken ||
    process.env.DEZIGN2APP_API_KEY?.trim() ||
    process.env.SYSTEM_DESIGN_ENGINE_API_KEY?.trim() ||
    process.env.MCP_API_KEY?.trim() ||
    undefined
  );
}

function extractZodObjectShape(
  schema: unknown,
): Record<string, z.ZodTypeAny> | null {
  let current: unknown = schema;
  for (let i = 0; i < 6 && current && typeof current === "object"; i++) {
    if ("shape" in current && current.shape && typeof current.shape === "object") {
      return current.shape as Record<string, z.ZodTypeAny>;
    }
    if ("_def" in current && current._def && typeof current._def === "object") {
      const def = current._def as { schema?: unknown; innerType?: unknown };
      if (def.schema) {
        current = def.schema;
        continue;
      }
      if (def.innerType) {
        current = def.innerType;
        continue;
      }
    }
    break;
  }
  return null;
}

export interface RegisterEngineToolsContext {
  resolveProjectId: (argProjectId?: string) => string | { error: string };
  boundAuthToken?: string;
  requireBoundProject: boolean;
  registeredNames: Set<string>;
}

/**
 * Registers all LangChain canvas tools (`allTools`) and high-level AI/generator
 * workflows from `apps/system-design-engine` onto an MCP server.
 */
export function registerEngineTools(
  server: McpServer,
  ctx: RegisterEngineToolsContext,
): void {
  const { resolveProjectId, boundAuthToken, requireBoundProject, registeredNames } = ctx;

  const withProjectSchema = <T extends Record<string, z.ZodTypeAny>>(
    shape: T,
  ): T & { projectId?: z.ZodString } => {
    if (requireBoundProject || Object.prototype.hasOwnProperty.call(shape, "projectId")) {
      return shape as T & { projectId?: z.ZodString };
    }
    return {
      projectId: z.string().describe("The ID of the project to operate on"),
      ...shape,
    };
  };

  // 1. Register every LangChain canvas inspection, query, mutation, edge, studio & transformer tool
  for (const lcTool of allTools) {
    if (registeredNames.has(lcTool.name)) {
      continue;
    }
    registeredNames.add(lcTool.name);

    const rawShape = extractZodObjectShape(lcTool.schema);
    const schemaHasProjectId = Boolean(
      rawShape && Object.prototype.hasOwnProperty.call(rawShape, "projectId"),
    );
    const inputSchema: Record<string, z.ZodTypeAny> = rawShape
      ? withProjectSchema(rawShape)
      : withProjectSchema({
          args: z
            .record(z.unknown())
            .optional()
            .describe("Tool arguments object"),
        });

    server.registerTool(
      lcTool.name,
      {
        description: lcTool.description,
        inputSchema,
      },
      async (rawArgs: Record<string, unknown>) => {
        const argProjectId =
          typeof rawArgs.projectId === "string" ? rawArgs.projectId : undefined;
        const projectId = resolveProjectId(argProjectId);
        if (typeof projectId !== "string") {
          return mcpText(projectId.error, true);
        }

        const convexUrl = process.env.CONVEX_URL?.trim();
        if (!convexUrl) {
          return mcpText("CONVEX_URL environment variable is not set.", true);
        }

        const token = resolveTokenFromEnv(boundAuthToken);
        if (!token && process.env.ALLOW_UNAUTHENTICATED !== "true") {
          return mcpText(
            "Authentication token is required (provide Authorization: Bearer <token> or set DEZIGN2APP_API_KEY).",
            true,
          );
        }

        try {
          const payload: Record<string, unknown> = rawShape
            ? { ...rawArgs }
            : ((rawArgs.args as Record<string, unknown> | undefined) ?? {});
          if (!schemaHasProjectId) {
            delete payload.projectId;
          }

          const zodSchema = lcTool.schema as z.ZodTypeAny | undefined;
          let validatedInput: unknown = payload;
          if (zodSchema && typeof zodSchema.safeParseAsync === "function") {
            const parsed = await zodSchema.safeParseAsync(payload);
            if (!parsed.success) {
              return mcpText(
                `Invalid arguments for ${lcTool.name}: ${parsed.error.message}`,
                true,
              );
            }
            validatedInput = parsed.data;
          }

          const result = await (
            lcTool as {
              invoke: (
                input: unknown,
                config?: { configurable?: Record<string, unknown> },
              ) => Promise<unknown>;
            }
          ).invoke(validatedInput, {
            configurable: {
              state: {
                projectId,
                convexUrl,
                token: token || "",
              },
            },
          });

          const text =
            typeof result === "string" ? result : JSON.stringify(result, null, 2);
          return mcpText(text);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return mcpText(`Error executing ${lcTool.name}: ${message}`, true);
        }
      },
    );
  }

  // 2. Register high-level AI orchestrators, UI/Studio agents, generators & model/usage tools
  if (!registeredNames.has("run_canvas_architect")) {
    registeredNames.add("run_canvas_architect");
    server.registerTool(
      "run_canvas_architect",
      {
        description:
          "Runs the full multi-agent LangGraph System Design Architect pipeline (intent analysis, planning, 20 domain specialist agents, verification, and summarization) on the project canvas.",
        inputSchema: withProjectSchema({
          prompt: z.string().describe("Instruction or design request for the AI architect."),
          approvePlan: z
            .boolean()
            .optional()
            .describe("If true and a proposed plan exists, sets plan status to approved."),
          phase: z.number().int().min(1).optional().describe("Optional roadmap phase number."),
          viewportCenter: z
            .object({ x: z.number(), y: z.number() })
            .optional()
            .describe("Optional canvas viewport center for placing newly created nodes."),
        }),
      },
      async (args: {
        projectId?: string;
        prompt: string;
        approvePlan?: boolean;
        phase?: number;
        viewportCenter?: { x: number; y: number };
      }) => {
        const projectId = resolveProjectId(args.projectId);
        if (typeof projectId !== "string") return mcpText(projectId.error, true);

        const convexUrl = process.env.CONVEX_URL?.trim();
        if (!convexUrl) return mcpText("CONVEX_URL environment variable is not set.", true);

        const token = resolveTokenFromEnv(boundAuthToken);
        if (!token && process.env.ALLOW_UNAUTHENTICATED !== "true") {
          return mcpText("Authentication token is required.", true);
        }

        try {
          const client = createAuthenticatedConvexClient(convexUrl, token);
          const typedProjectId = projectId as Id<"projects">;

          const allPhases = await client.query(api.requirements.listPhases, {
            projectId: typedProjectId,
          });
          const maxPersistedPhase =
            allPhases.length > 0 ? Math.max(...allPhases.map((p) => p.phase)) : 1;
          const effectivePhase =
            allPhases.length > 0 && (!args.phase || args.phase < maxPersistedPhase)
              ? maxPersistedPhase
              : (args.phase ?? 1);

          const [existingRequirements, existingPlan, snapshot, revision] = await Promise.all([
            client.query(api.requirements.get, {
              projectId: typedProjectId,
              phase: effectivePhase,
            }),
            client.query(api.requirements.getPlan, {
              projectId: typedProjectId,
              phase: effectivePhase,
            }),
            fetchCanvasElements(client, projectId),
            fetchCanvasRevision(client, projectId),
          ]);

          const canvasStateContext = formatCanvasState({
            nodes: snapshot.rawNodes.map((n) => ({
              id: n.nodeId,
              nodeId: n.nodeId,
              type: n.type,
              data: n.data,
              position: n.position,
            })),
            edges: snapshot.rawEdges.map((e) => ({
              id: e.edgeId,
              edgeId: e.edgeId,
              source: e.source,
              target: e.target,
              type: e.type,
              sourceHandle: e.sourceHandle,
              targetHandle: e.targetHandle,
              label: (e.data?.label as string | undefined) || undefined,
            })),
            endpoints: snapshot.endpoints,
            events: snapshot.events,
            identityProviders: snapshot.identityProviders,
            testCases: snapshot.testCases,
          });

          const planStatus =
            args.approvePlan && existingPlan?.status === "proposed"
              ? ("approved" as const)
              : ((existingPlan?.status as
                  | "none"
                  | "proposed"
                  | "approved"
                  | "schema_built"
                  | "schema_approved"
                  | "nodes_built"
                  | "nodes_approved"
                  | "edges_built"
                  | undefined) ?? ("none" as const));

          const agent = createGraph();
          const finalState = await agent.invoke(
            {
              messages: [new HumanMessage(args.prompt)],
              projectId,
              convexUrl,
              token: token || "",
              viewportCenter: args.viewportCenter ?? { x: 0, y: 0 },
              phase: effectivePhase,
              priorPhasesContext: "",
              canvasStateContext,
              canvasSnapshot: snapshot,
              canvasRevision: revision ?? undefined,
              referencedEntities: [],
              requirements: {
                functional: existingRequirements?.functional ?? [],
                nonFunctional: existingRequirements?.nonFunctional ?? [],
                assumptions: existingRequirements?.assumptions ?? [],
                status:
                  existingRequirements?.status === "confirmed" ? "confirmed" : "pending",
              },
              implementationPlan: {
                content: existingPlan?.content ?? "",
                status: planStatus,
              },
            },
            { recursionLimit: 250 },
          );

          const messages = Array.isArray(finalState.messages) ? finalState.messages : [];
          const lastMsg = messages[messages.length - 1];
          const responseText =
            lastMsg && typeof lastMsg.content === "string"
              ? lastMsg.content
              : Array.isArray(lastMsg?.content)
                ? lastMsg.content
                    .map((p: unknown) =>
                      typeof p === "string"
                        ? p
                        : p && typeof p === "object" && "text" in p
                          ? String((p as { text: unknown }).text)
                          : "",
                    )
                    .join("")
                : "";

          return mcpText(
            JSON.stringify(
              {
                response: responseText,
                toolCallCount: finalState.toolCallCount,
                requirements: finalState.requirements,
                implementationPlan: finalState.implementationPlan,
                verificationResult: finalState.verificationResult,
              },
              null,
              2,
            ),
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return mcpText(`Error running canvas architect: ${message}`, true);
        }
      },
    );
  }

  if (!registeredNames.has("run_studio_design_pipeline")) {
    registeredNames.add("run_studio_design_pipeline");
    server.registerTool(
      "run_studio_design_pipeline",
      {
        description:
          "Runs the Webpage Studio v2 Design AI pipeline to design, edit, or verify Studio component trees and theme tokens for a target webPage node.",
        inputSchema: withProjectSchema({
          nodeId: z.string().describe("Target webPage nodeId on the canvas."),
          prompt: z.string().describe("Design or layout editing prompt."),
          pageName: z.string().optional().describe("Optional display name of the page."),
          pageRoute: z.string().optional().describe("Optional route path (e.g. '/dashboard')."),
          viewport: z
            .enum(["desktop", "tablet", "mobile"])
            .optional()
            .describe("Optional viewport target."),
        }),
      },
      async (args: {
        projectId?: string;
        nodeId: string;
        prompt: string;
        pageName?: string;
        pageRoute?: string;
        viewport?: "desktop" | "tablet" | "mobile";
      }) => {
        const projectId = resolveProjectId(args.projectId);
        if (typeof projectId !== "string") return mcpText(projectId.error, true);

        const convexUrl = process.env.CONVEX_URL?.trim();
        if (!convexUrl) return mcpText("CONVEX_URL environment variable is not set.", true);

        const token = resolveTokenFromEnv(boundAuthToken);
        if (!token && process.env.ALLOW_UNAUTHENTICATED !== "true") {
          return mcpText("Authentication token is required.", true);
        }

        try {
          const result = await runStudioDesignPipeline({
            projectId,
            nodeId: args.nodeId,
            pageName: args.pageName || args.nodeId,
            pageRoute: args.pageRoute || "/",
            prompt: args.prompt,
            convexUrl,
            token: token || "",
            viewport: args.viewport,
          });
          return mcpText(JSON.stringify(result, null, 2));
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return mcpText(`Error running Studio design pipeline: ${message}`, true);
        }
      },
    );
  }

  if (!registeredNames.has("run_page_code_editor")) {
    registeredNames.add("run_page_code_editor");
    server.registerTool(
      "run_page_code_editor",
      {
        description:
          "Runs the UI Code Editor LangGraph pipeline to plan, generate, validate, and repair Next.js TSX code for a webPage node.",
        inputSchema: withProjectSchema({
          nodeId: z.string().describe("Target webPage nodeId."),
          prompt: z.string().describe("UI code generation or modification prompt."),
          currentCode: z.string().optional().describe("Existing TSX code to modify."),
          pageName: z.string().optional().describe("Page display name."),
          pageRoute: z.string().optional().describe("Page route (default '/')."),
        }),
      },
      async (args: {
        projectId?: string;
        nodeId: string;
        prompt: string;
        currentCode?: string;
        pageName?: string;
        pageRoute?: string;
      }) => {
        const projectId = resolveProjectId(args.projectId);
        if (typeof projectId !== "string") return mcpText(projectId.error, true);

        const convexUrl = process.env.CONVEX_URL?.trim();
        if (!convexUrl) return mcpText("CONVEX_URL environment variable is not set.", true);

        const token = resolveTokenFromEnv(boundAuthToken);
        if (!token && process.env.ALLOW_UNAUTHENTICATED !== "true") {
          return mcpText("Authentication token is required.", true);
        }

        try {
          const graph = createUiEditorGraph();
          const result = await graph.invoke({
            nodeId: args.nodeId,
            projectId,
            convexUrl,
            token: token || "",
            conversationId: "",
            chatHistory: [],
            pageName: args.pageName || args.nodeId,
            pageRoute: args.pageRoute || "/",
            currentCode: args.currentCode || "",
            prompt: args.prompt,
            canvasEndpoints: "",
          });
          return mcpText(
            JSON.stringify(
              {
                plan: result.plan,
                code: result.cleanCode || result.generatedCode,
                validationStatus: result.validationStatus,
                validationErrors: result.validationErrors,
              },
              null,
              2,
            ),
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return mcpText(`Error running page code editor: ${message}`, true);
        }
      },
    );
  }

  if (!registeredNames.has("generate_code")) {
    registeredNames.add("generate_code");
    server.registerTool(
      "generate_code",
      {
        description:
          "Generates TypeScript business logic or database operation code for an endpoint or node using the engine's LLM code generator.",
        inputSchema: withProjectSchema({
          contextType: z
            .enum(["business_logic", "db_operation"])
            .optional()
            .describe("Code generation mode (defaults to business_logic unless dbType/operation is set)."),
          prompt: z.string().optional().describe("Prompt describing the logic or query."),
          serviceName: z.string().optional(),
          endpointMethod: z.string().optional(),
          endpointPath: z.string().optional(),
          dbType: z.string().optional(),
          operationName: z.string().optional(),
          operationKind: z.string().optional(),
          tableName: z.string().optional(),
          nodeId: z.string().optional(),
        }),
      },
      async (args: {
        projectId?: string;
        contextType?: "business_logic" | "db_operation";
        prompt?: string;
        serviceName?: string;
        endpointMethod?: string;
        endpointPath?: string;
        dbType?: string;
        operationName?: string;
        operationKind?: string;
        tableName?: string;
        nodeId?: string;
      }) => {
        const projectId = resolveProjectId(args.projectId);
        if (typeof projectId !== "string") return mcpText(projectId.error, true);

        const convexUrl = process.env.CONVEX_URL?.trim();
        const token = resolveTokenFromEnv(boundAuthToken);

        try {
          const isDbOp =
            args.contextType === "db_operation" ||
            Boolean(args.dbType) ||
            Boolean(args.operationName) ||
            Boolean(args.operationKind);
          const code = isDbOp
            ? await generateDbOperationCode({
                prompt: args.prompt,
                contextType: args.contextType,
                dbType: args.dbType,
                tableName: args.tableName,
                nodeId: args.nodeId,
                projectId,
                convexUrl,
                token,
                ...(args.operationName || args.operationKind
                  ? {
                      operation: {
                        name: args.operationName,
                        kind: args.operationKind,
                      },
                    }
                  : {}),
              })
            : await generateBusinessLogicCode({
                prompt: args.prompt,
                serviceName: args.serviceName,
                endpointMethod: args.endpointMethod,
                endpointPath: args.endpointPath,
                nodeId: args.nodeId,
                projectId,
                convexUrl,
                token,
              });
          return mcpText(code);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return mcpText(`Error generating code: ${message}`, true);
        }
      },
    );
  }

  if (!registeredNames.has("generate_cache_config")) {
    registeredNames.add("generate_cache_config");
    server.registerTool(
      "generate_cache_config",
      {
        description:
          "Generates a structured Redis cache configuration (namespace, keyPattern, TTL, strategy, eviction, serialization, payloadSchema) from a natural-language description.",
        inputSchema: withProjectSchema({
          description: z.string().describe("Description of what is being cached and access patterns."),
          nodeId: z.string().optional().describe("Optional target cache nodeId for usage attribution."),
        }),
      },
      async (args: { projectId?: string; description: string; nodeId?: string }) => {
        const projectId = resolveProjectId(args.projectId);
        if (typeof projectId !== "string") return mcpText(projectId.error, true);

        const convexUrl = process.env.CONVEX_URL?.trim();
        const token = resolveTokenFromEnv(boundAuthToken);
        try {
          const config = await generateCacheConfig(args.description, {
            convexUrl,
            token,
            projectId,
            nodeId: args.nodeId,
          });
          return mcpText(JSON.stringify(config, null, 2));
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return mcpText(`Error generating cache config: ${message}`, true);
        }
      },
    );
  }

  if (!registeredNames.has("get_model_info")) {
    registeredNames.add("get_model_info");
    server.registerTool(
      "get_model_info",
      {
        description:
          "Returns the system-design-engine's configured LLM provider/model status and optionally discovers available models from an OpenAI-compatible or Ollama endpoint.",
        inputSchema: {
          discover: z
            .boolean()
            .optional()
            .describe("If true, queries the configured or specified endpoint for available models."),
          provider: z.string().optional(),
          baseURL: z.string().optional(),
        },
      },
      async (args: { discover?: boolean; provider?: string; baseURL?: string }) => {
        try {
          const status = getConfiguredModelStatus();
          if (!args.discover) {
            return mcpText(JSON.stringify(status, null, 2));
          }
          const discovered = await discoverModelsFromEndpoint({
            provider: args.provider,
            baseURL: args.baseURL,
          });
          return mcpText(JSON.stringify({ status, discovered }, null, 2));
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return mcpText(`Error fetching model info: ${message}`, true);
        }
      },
    );
  }

  if (!registeredNames.has("get_ai_usage")) {
    registeredNames.add("get_ai_usage");
    server.registerTool(
      "get_ai_usage",
      {
        description:
          "Retrieves aggregated AI token usage totals for the authenticated user, optionally filtered by model name.",
        inputSchema: {
          model: z.string().optional().describe("Optional model ID filter."),
        },
      },
      async (args: { model?: string }) => {
        try {
          const convexUrl = process.env.CONVEX_URL?.trim();
          const token = resolveTokenFromEnv(boundAuthToken);
          const usageByModel = await getUserModelUsage(
            { token, convexUrl },
            args.model?.trim() || undefined,
          );
          return mcpText(JSON.stringify({ usageByModel }, null, 2));
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return mcpText(`Error fetching AI usage: ${message}`, true);
        }
      },
    );
  }
}
