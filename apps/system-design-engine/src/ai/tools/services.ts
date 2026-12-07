import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  buildDefaultHealthEndpoint,
  buildServiceData,
  buildTransformerData,
  buildTypesNodeData,
  generateCanvasId,
  getEndpointInHandle,
  getEndpointOutHandle,
  getTypeItemOutHandle,
} from "@workspace/canvas";
import { computeNextTierPosition } from "../layout/tierLayout";
import {
  convexPatchNodeData,
  convexUpsertEndpoint,
  convexUpsertNode,
  detectWebAppServiceConfusion,
  fetchCanvasElements,
} from "../utils";
import {
  applyConnectionWithEffects,
  mergeNamedItemsByIdOrName,
  resolveToolContext,
  snapshotToCanvasRecords,
} from "./shared";
import type {
  EndpointDataForBinding,
  PipelineStepLike,
} from "@workspace/types";
import { enrichEndpointPipelineSteps } from "./pipelineStepConfig";

// ─── 1. Service Node & Normalized Endpoints ───────────────────────────────────

export const upsertServiceTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    if (input.nodeId) {
      const matchedNode = nodes.find((n) => n.id === input.nodeId);
      if (matchedNode && matchedNode.type !== "service") {
        return JSON.stringify({
          ok: false,
          error: "node_type_mismatch",
          message:
            matchedNode.type === "webApp"
              ? `Node "${input.nodeId}" is a WebAppNode (type: "webApp"), not a ServiceNode. Use \`upsert_web_app\` or \`design_web_app_and_pages\` instead.`
              : `Node "${input.nodeId}" has type "${matchedNode.type}", not "service".`,
        });
      }
    }

    const confusionReason = detectWebAppServiceConfusion({
      label: input.label,
      description: input.description,
      techStack: input.techStack,
      port: input.port,
    });
    if (confusionReason) {
      return JSON.stringify({
        ok: false,
        error: "wrong_node_type_for_webapp",
        message: `${confusionReason} Use \`design_web_app_and_pages\` or \`upsert_web_app\` to create/update a Next.js \`webApp\` node (port 3000 with routing/security zones), NOT \`upsert_service\`.`,
      });
    }

    const normalizedInputLabel = input.label.trim().toLowerCase();
    const existing =
      (input.nodeId
        ? nodes.find((n) => n.id === input.nodeId && n.type === "service")
        : undefined) ??
      nodes.find(
        (n) =>
          n.type === "service" &&
          String(n.data?.label || "").trim().toLowerCase() === normalizedInputLabel,
      );
    const nodeId = existing?.id || generateCanvasId("service");

    const built = buildServiceData({
      label: input.label,
      description: input.description,
      techStack: input.techStack,
      techVersion: input.techVersion,
      port: input.port ?? (existing?.data?.port as string | undefined),
      interServiceProtocol: input.interServiceProtocol,
      cors: input.cors,
      enableWebSocket: input.enableWebSocket,
      enableSse: input.enableSse,
      existingNodes: nodes.filter((n) => n.id !== nodeId),
    });

    const position = existing?.position || computeNextTierPosition(nodes, "service");

    let healthEpId: string | undefined;
    const hasHealthAlready = snapshot.endpoints.some(
      (e) =>
        e.nodeId === nodeId &&
        String(e.type || "").toUpperCase() === "GET" &&
        e.name === "/health",
    );
    if (!existing && input.includeHealthEndpoint !== false && !hasHealthAlready) {
      const health = buildDefaultHealthEndpoint(nodeId);
      // Persist /health endpoint BEFORE the node so live UI subscribers don't mount
      // ServiceNode with 0 endpoints and auto-create a duplicate GET /health.
      await convexUpsertEndpoint(convex, projectId, nodeId, health.id, health.data);
      healthEpId = health.id;
    }

    await convexUpsertNode(convex, projectId, nodeId, "service", position, {
      ...(existing?.data || {}),
      ...built,
    });

    return JSON.stringify({
      ok: true,
      nodeId,
      port: built.port,
      techStack: built.techStack,
      healthEndpointId: healthEpId,
    });
  },
  {
    name: "upsert_service",
    description:
      "Create or update a backend API ServiceNode (`type: 'service'`: Express, FastAPI, Go, or a standalone headless Next.js API server) with automatic unique port allocation (3001+) and optional default `/health` endpoint. NEVER use this for the Next.js v16 WebApp frontend with public/private routing zones or WebPages — use `design_web_app_and_pages` or `upsert_web_app` (`type: 'webApp'`, port 3000) instead.",
    schema: z.object({
      nodeId: z.string().optional(),
      label: z
        .string()
        .describe("Backend API/microservice name (e.g. 'API Server', 'Orders Service'). Never 'webApp'."),
      description: z.string().optional(),
      techStack: z
        .enum(["express", "fastapi", "nextjs", "go"])
        .optional()
        .describe("Backend runtime. 'nextjs' here means a standalone Next.js API-only backend server, NOT a WebAppNode."),
      techVersion: z.enum(["4.x", "0.110.x", "16.x", "1.23"]).optional(),
      port: z.number().optional().describe("Backend HTTP port (auto-allocated from 3001+ if omitted)"),
      interServiceProtocol: z.enum(["http", "grpc"]).optional(),
      cors: z.boolean().optional(),
      enableWebSocket: z.boolean().optional(),
      enableSse: z.boolean().optional(),
      includeHealthEndpoint: z.boolean().optional(),
    }),
  },
);

export const upsertServiceEndpointTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const serviceNode = nodes.find((n) => n.id === input.serviceNodeId && n.type === "service");
    if (!serviceNode) {
      return `Error: service node "${input.serviceNodeId}" not found.`;
    }

    const normalizeEpRoute = (r?: string) =>
      `/${(r || "").trim().split("?")[0]!.replace(/^\/+|\/+$/g, "")}`;
    const cleanedInputEpId = input.endpointId
      ? input.endpointId.replace(/^(?:endpoint-in-|endpoint-out-|endpoints-in-|endpoints-out-)/, "")
      : undefined;
    const targetMethod = input.method.toUpperCase();
    const targetNormRoute = normalizeEpRoute(input.route);

    const matchedById = cleanedInputEpId
      ? snapshot.endpoints.find(
          (e) => e.id === cleanedInputEpId && e.nodeId === input.serviceNodeId,
        )
      : undefined;
    const routeMatches = snapshot.endpoints.filter(
      (e) =>
        e.nodeId === input.serviceNodeId &&
        String(e.type || "").toUpperCase() === targetMethod &&
        normalizeEpRoute(e.name) === targetNormRoute,
    );
    const matchedByRoute =
      routeMatches.find(
        (e) => Array.isArray(e.pipelineSteps) && e.pipelineSteps.length > 0,
      ) ?? routeMatches[0];
    const matchedExisting = matchedById ?? matchedByRoute;
    const endpointId =
      matchedExisting?.id || cleanedInputEpId || generateCanvasId("ep");
    const existingEp = matchedExisting;

    const mapParams = (
      arr?: Array<{ id?: string; name: string; type?: string; required?: boolean; defaultValue?: string; description?: string }>,
    ) =>
      (arr || []).map((p) => ({
        id: p.id || generateCanvasId("param"),
        name: p.name,
        type: p.type || "string",
        required: p.required ?? true,
        ...(p.defaultValue !== undefined ? { defaultValue: p.defaultValue } : {}),
        ...(p.description ? { description: p.description } : {}),
      }));

    const rawExistingSteps = (
      existingEp as { pipelineSteps?: Array<Record<string, unknown>> } | undefined
    )?.pipelineSteps;
    const existingSteps = Array.isArray(rawExistingSteps) ? rawExistingSteps : [];

    const pipelineSteps = input.pipelineSteps
      ? input.pipelineSteps.map((s) => {
          const priorMatch =
            s.type === "db_operation" && !s.dbRefNodeId
              ? existingSteps.find(
                  (es) =>
                    es.type === "db_operation" &&
                    typeof es.dbRefNodeId === "string" &&
                    ((s.id && es.id === s.id) ||
                      (s.tableNodeId && es.tableNodeId === s.tableNodeId) ||
                      (s.operationId && es.operationId === s.operationId)),
                )
              : undefined;
          return {
            ...s,
            ...(priorMatch?.dbRefNodeId ? { dbRefNodeId: String(priorMatch.dbRefNodeId) } : {}),
            name:
              s.name?.trim() ||
              s.outputVariable?.trim() ||
              s.operationId?.trim() ||
              s.type,
            enabled: s.enabled ?? true,
            inputBindings: s.inputBindings || [],
          };
        })
      : existingSteps;

    const existingReqBody = existingEp?.requestBody as
      | { id?: string; fields?: Array<Record<string, unknown>> }
      | undefined;
    const existingResBody = existingEp?.responseBody as
      | { id?: string; fields?: Array<Record<string, unknown>> }
      | undefined;

    const rawEndpointData = {
      ...(existingEp ? (() => { const { nodeId: _drop, ...rest } = existingEp; return rest; })() : {}),
      id: endpointId,
      name: input.route,
      type: input.method,
      ...(input.summary ? { summary: input.summary } : {}),
      ...(input.businessLogic
        ? {
            businessLogic: input.businessLogic,
            logicMode: "natural_language" as const,
          }
        : {}),
      requireAuth: input.requireAuth ?? (existingEp?.requireAuth as boolean | undefined) ?? false,
      ...(input.requiredRoles ? { requiredRoles: input.requiredRoles } : {}),
      headers: input.headers
        ? mapParams(input.headers)
        : Array.isArray(existingEp?.headers)
          ? existingEp.headers
          : [],
      pathParams: input.pathParams
        ? mapParams(input.pathParams)
        : Array.isArray(existingEp?.pathParams)
          ? existingEp.pathParams
          : [],
      queryParams: input.queryParams
        ? mapParams(input.queryParams)
        : Array.isArray(existingEp?.queryParams)
          ? existingEp.queryParams
          : [],
      requestBody: input.requestBodyFields
        ? {
            id: existingReqBody?.id || generateCanvasId("req"),
            fields: mapParams(input.requestBodyFields),
          }
        : existingReqBody || {
            id: generateCanvasId("req"),
            fields: [],
          },
      responseBody: input.responseBodyFields
        ? {
            id: existingResBody?.id || generateCanvasId("res"),
            fields: mapParams(input.responseBodyFields),
          }
        : existingResBody || {
            id: generateCanvasId("res"),
            fields: [],
          },
      pipelineSteps,
    };

    const endpointData = enrichEndpointPipelineSteps(
      rawEndpointData as EndpointDataForBinding,
      nodes,
      {
        existingSteps: existingSteps as PipelineStepLike[],
        serviceNode,
      },
    );

    await convexUpsertEndpoint(convex, projectId, serviceNode.id, endpointId, endpointData);

    return JSON.stringify({
      ok: true,
      serviceNodeId: serviceNode.id,
      endpointId,
      method: input.method,
      route: input.route,
      inHandle: getEndpointInHandle(endpointId),
      outHandle: getEndpointOutHandle(endpointId),
      pipelineStepsCount: Array.isArray(endpointData.pipelineSteps)
        ? endpointData.pipelineSteps.length
        : 0,
    });
  },
  {
    name: "upsert_service_endpoint",
    description:
      "Create or update a normalized backend Endpoint on a ServiceNode (`endpoint-in-<epId>`, `endpoint-out-<epId>`), including request/response schemas, `businessLogic` pseudo-code, and ordered `pipelineSteps[]` (`auth_verify`, `db_operation`, `redis_operation`, `storage_operation`, `transform`, `external_call`, `kafka_publish`, `langgraph_invoke`, `push_to_client`, `return_response`). Always include `tableNodeId`, `operationId`, and `inputBindings[]` on `db_operation` steps.",
    schema: z.object({
      serviceNodeId: z.string(),
      endpointId: z.string().optional(),
      method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).default("GET"),
      route: z.string().describe("Route path e.g. '/api/orders/:id'"),
      summary: z.string().optional(),
      businessLogic: z
        .string()
        .optional()
        .describe(
          "Concise step-by-step pseudo-code for this endpoint (e.g. '1. Verify JWT & org membership\\n2. Validate body\\n3. Insert row into orders\\n4. Return 201')",
        ),
      requireAuth: z.boolean().optional(),
      requiredRoles: z.array(z.string()).optional(),
      headers: z
        .array(z.object({ name: z.string(), type: z.string().optional(), required: z.boolean().optional() }))
        .optional(),
      pathParams: z
        .array(z.object({ name: z.string(), type: z.string().optional(), required: z.boolean().optional() }))
        .optional(),
      queryParams: z
        .array(z.object({ name: z.string(), type: z.string().optional(), required: z.boolean().optional() }))
        .optional(),
      requestBodyFields: z
        .array(z.object({ name: z.string(), type: z.string().optional(), required: z.boolean().optional(), description: z.string().optional() }))
        .optional(),
      responseBodyFields: z
        .array(z.object({ name: z.string(), type: z.string().optional(), required: z.boolean().optional(), description: z.string().optional() }))
        .optional(),
      pipelineSteps: z
        .array(
          z
            .object({
              id: z.string().optional(),
              name: z
                .string()
                .optional()
                .describe("Step label (e.g. 'Verify Auth', 'Create Conversation', 'Return 201')"),
              type: z
                .enum([
                  "auth_verify",
                  "variable",
                  "condition",
                  "try_catch",
                  "switch",
                  "parallel",
                  "loop",
                  "early_return",
                  "db_operation",
                  "redis_operation",
                  "storage_operation",
                  "transform",
                  "payments_operation",
                  "email_send",
                  "kafka_publish",
                  "service_call",
                  "external_call",
                  "langgraph_invoke",
                  "push_to_client",
                  "return_response",
                ])
                .describe("Declarative EndpointConfig pipeline step type (no custom_code)"),
              description: z.string().optional(),
              enabled: z.boolean().optional(),
              outputVariable: z.string().optional(),
              statusCode: z.number().optional(),
              responseMode: z.string().optional(),
              databaseId: z.string().optional(),
              tableNodeId: z
                .string()
                .optional()
                .describe("SchemaView entity ID for `db_operation` steps"),
              dbRefNodeId: z.string().optional(),
              operationId: z
                .string()
                .optional()
                .describe("DB operation name e.g. 'createConversation', 'findConversationById', 'findAllConversations'"),
              authVerifyAuthNodeId: z.string().optional(),
              authVerifyMode: z.enum(["auto", "jwks", "better_auth_session"]).optional(),
              authVerifyRequiredRoles: z.array(z.string()).optional(),
              authVerifyRequiredOrgRoles: z.array(z.string()).optional(),
              emailNodeId: z.string().optional().describe("Target `email` node ID for `email_send`"),
              emailTemplateId: z.string().optional().describe("Template ID on the EmailNode for `email_send`"),
              emailTemplateName: z.string().optional().describe("Template name on the EmailNode for `email_send`"),
              paymentsNodeId: z.string().optional().describe("Target `payments` node ID for `payments_operation`"),
              paymentsAction: z.string().optional().describe("Creem payments action e.g. 'create_checkout', 'get_subscription', 'create_portal'"),
              paymentsProductId: z.string().optional(),
              externalNodeId: z.string().optional().describe("Target `external` API node ID for `external_call`"),
              externalEndpointId: z.string().optional().describe("Target endpoint ID on the External API node"),
              variableOperation: z.enum(["declare", "mutate"]).optional(),
              declarationKind: z.enum(["let", "const"]).optional(),
              storageNodeId: z.string().optional(),
              bucketId: z.string().optional(),
              brokerNodeId: z.string().optional(),
              messagingResourceId: z.string().optional(),
              clientDeliveryProtocol: z.enum(["SSE", "WEBSOCKET", "WEBRTC", "API_PUSH"]).optional(),
              clientDeliveryEventName: z.string().optional(),
              langGraphTargetNodeId: z.string().optional().describe("Target `langgraph` node ID for `langgraph_invoke`"),
              langGraphAction: z.enum(["invoke", "history"]).optional(),
              langGraphThreadIdSource: z.string().optional().describe("e.g. 'body.threadId', 'params.threadId', or 'auth.userId'"),
              langGraphStateMapping: z.record(z.string()).optional().describe("Maps state channel keys to request sources (e.g. { query: 'body.query' })"),
              langGraphMessagesConfig: z
                .object({
                  mode: z.enum(["single", "bulk"]).optional(),
                  userMessageSource: z.string().optional(),
                  systemMessageSource: z.string().optional(),
                  aiMessageSource: z.string().optional(),
                  bulkMessagesSource: z.string().optional(),
                  operation: z.enum(["append", "overwrite"]).optional(),
                })
                .optional(),
              langGraphStreamingEnabled: z.boolean().optional(),
              langGraphStreamingProtocol: z.enum(["sse", "raw", "websocket", "kafka", "redis_stream"]).optional(),
              langGraphStreamModes: z.array(z.enum(["messages", "updates", "values", "custom"])).optional(),
              langGraphStreamIncludeReasoning: z.boolean().optional(),
              langGraphStreamSubgraphs: z.boolean().optional(),
              langGraphOutputMode: z.enum(["full_state", "specific_fields", "last_message"]).optional(),
              langGraphOutputFields: z.array(z.string()).optional(),
              langGraphTrackTokenUsage: z.boolean().optional(),
              langGraphHistoryFormat: z.enum(["chat_messages", "full_state"]).optional(),
              langGraphHistoryExcludeToolMessages: z.boolean().optional(),
              langGraphHistoryPaginationEnabled: z.boolean().optional(),
              langGraphHistoryLimitSource: z.string().optional(),
              langGraphHistoryLimitDefault: z.number().optional(),
              langGraphHistoryBeforeSource: z.string().optional(),
              langGraphHistorySelect: z.array(z.string()).optional(),
              inputBindings: z
                .array(
                  z.object({
                    argName: z
                      .string()
                      .describe("Target column/PK/parameter name (e.g. 'title', 'userId', 'id', 'body')"),
                    source: z
                      .object({ kind: z.string() })
                      .passthrough()
                      .describe(
                        "Source descriptor: { kind: 'req_body'|'req_params'|'req_query'|'req_headers'|'auth', field: '<name>' }, { kind: 'step_output', stepId: '<priorStepId>', field?: '<name>' }, or { kind: 'inline', value: <literal> }",
                      ),
                  }),
                )
                .optional()
                .describe(
                  "Input variable mappings for step arguments (required for db_operation columns/PK and return_response body)",
                ),
            })
            .passthrough(),
        )
        .optional(),
    }),
  },
);

// ─── 2. Transformer & Types Tools ─────────────────────────────────────────────

export const upsertTransformerTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId && n.type === "transformer")
      : undefined;
    const nodeId = existing?.id || generateCanvasId("transformer");

    const built = buildTransformerData({
      label: input.label,
      functionName: input.functionName,
      description: input.description,
      scope: input.scope || "global",
      targetServiceId: input.targetServiceId,
      targetWebPageId: input.targetWebPageId,
      inputSchema: input.inputSchema,
      returnSchema: input.returnSchema,
      logicMode: input.logicMode,
      prompt: input.prompt,
      code: input.code,
      isAsync: input.isAsync,
    });

    const position = existing?.position || computeNextTierPosition(nodes, "transformer");
    await convexUpsertNode(convex, projectId, nodeId, "transformer", position, {
      ...(existing?.data || {}),
      ...built,
    });

    let wireNote = "";
    if (input.attachToTargetNodeId && input.attachToTargetHandle) {
      const res = await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: nodeId,
        targetNodeId: input.attachToTargetNodeId,
        sourceHandle: "transformer-out",
        targetHandle: input.attachToTargetHandle,
      });
      wireNote = res.message;
    }

    return JSON.stringify({
      ok: true,
      nodeId,
      functionName: built.functionName,
      scope: built.scope,
      outHandle: "transformer-out",
      wireNote,
    });
  },
  {
    name: "upsert_transformer",
    description:
      "Create or update a TransformerNode (`functionName`, `inputSchema`, `returnSchema`, `code` or `prompt`). If `scope='global'` and `attachToTargetNodeId`/`attachToTargetHandle` are provided, automatically bridges through a `transformer_ref` node.",
    schema: z.object({
      nodeId: z.string().optional(),
      label: z.string().optional(),
      functionName: z.string(),
      description: z.string().optional(),
      scope: z.enum(["global", "local"]).default("global"),
      targetServiceId: z.string().optional(),
      targetWebPageId: z.string().optional(),
      inputSchema: z
        .array(z.object({ name: z.string(), type: z.string(), required: z.boolean().optional(), isArray: z.boolean().optional() }))
        .optional(),
      returnSchema: z
        .array(z.object({ name: z.string(), type: z.string(), required: z.boolean().optional(), isArray: z.boolean().optional() }))
        .optional(),
      logicMode: z.enum(["natural_language", "code"]).optional(),
      prompt: z.string().optional(),
      code: z.string().optional(),
      isAsync: z.boolean().optional(),
      attachToTargetNodeId: z.string().optional(),
      attachToTargetHandle: z.string().optional(),
    }),
  },
);

export const upsertTypesNodeTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const scope = input.scope || "global";
    const normalizedLabel = input.label.trim().toLowerCase();
    const existing =
      (input.nodeId
        ? nodes.find((n) => n.id === input.nodeId && n.type === "types")
        : undefined) ??
      nodes.find(
        (n) =>
          n.type === "types" &&
          !n.data?.isPackageNode &&
          !n.data?.isServiceEndpointSchemas &&
          !n.data?.isLangGraphPackage &&
          n.id !== "types-entity-schemas" &&
          (scope === "global"
            ? (n.data?.scope ?? "global") === "global"
            : String(n.data?.label || "").trim().toLowerCase() === normalizedLabel),
      );
    const nodeId = existing?.id || generateCanvasId("types");

    type TypeItemInput = NonNullable<Parameters<typeof buildTypesNodeData>[0]["types"]>[number];
    const existingTypes = Array.isArray(existing?.data?.types)
      ? (existing.data.types as TypeItemInput[])
      : [];
    const mergedTypes = input.types
      ? mergeNamedItemsByIdOrName(existingTypes, input.types).map((t) => {
          const prevType = existingTypes.find(
            (pt) =>
              (t.id && pt.id === t.id) ||
              pt.name.trim().toLowerCase() === t.name.trim().toLowerCase(),
          );
          if (!prevType?.fields?.length || !t.fields?.length) return t;
          return {
            ...t,
            fields: mergeNamedItemsByIdOrName(
              prevType.fields as Array<{ id?: string; name: string; type: string }>,
              t.fields as Array<{ id?: string; name: string; type: string }>,
            ),
          };
        })
      : existingTypes;

    const built = buildTypesNodeData({
      label: input.label || (typeof existing?.data?.label === "string" ? existing.data.label : "Types"),
      description:
        input.description ??
        (typeof existing?.data?.description === "string" ? existing.data.description : undefined),
      scope,
      targetServiceId:
        input.targetServiceId ??
        (typeof existing?.data?.targetServiceId === "string"
          ? existing.data.targetServiceId
          : undefined),
      targetWebAppId:
        input.targetWebAppId ??
        (typeof existing?.data?.targetWebAppId === "string"
          ? existing.data.targetWebAppId
          : undefined),
      definitionMode: input.definitionMode,
      rawTypeScript: input.rawTypeScript,
      types: mergedTypes,
    });

    if (existing) {
      await convexPatchNodeData(convex, projectId, nodeId, built);
    } else {
      const position = computeNextTierPosition(nodes, "types");
      await convexUpsertNode(convex, projectId, nodeId, "types", position, built);
    }

    return JSON.stringify({
      ok: true,
      nodeId,
      types: (built.types || []).map((t) => ({
        id: t.id,
        name: t.name,
        outHandle: getTypeItemOutHandle(t.id),
      })),
    });
  },
  {
    name: "upsert_types_node",
    description:
      "Create or update a TypesNode (`types[]` interfaces, type aliases, or enums) returning `type-out-<typeId>` handles to link to WebApp, Service, StateStore, Transformer, or LangGraph nodes.",
    schema: z.object({
      nodeId: z.string().optional(),
      label: z.string(),
      description: z.string().optional(),
      scope: z.enum(["global", "local"]).default("global"),
      targetServiceId: z.string().optional(),
      targetWebAppId: z.string().optional(),
      definitionMode: z.enum(["visual", "raw"]).optional(),
      rawTypeScript: z.string().optional(),
      types: z
        .array(
          z.object({
            id: z.string().optional(),
            name: z.string(),
            kind: z.enum(["interface", "type", "enum"]).default("interface"),
            fields: z
              .array(
                z.object({
                  name: z.string(),
                  type: z.string(),
                  required: z.boolean().optional(),
                  isArray: z.boolean().optional(),
                }),
              )
              .optional(),
            rawDefinition: z.string().optional(),
            enumValues: z.array(z.string()).optional(),
          }),
        )
        .optional(),
    }),
  },
);
