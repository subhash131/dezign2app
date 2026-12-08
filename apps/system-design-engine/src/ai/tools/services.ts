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
  NodeLike,
  ParamFieldLike,
  PipelineStepLike,
} from "@workspace/types";
import { enrichEndpointPipelineSteps } from "./pipelineStepConfig";
import {
  normalizeUpsertEndpointPipelineStepsInput,
  normalizeUpsertServiceEndpointInput,
  pipelineStepToolSchema,
  upsertEndpointPipelineStepsBaseSchema,
  upsertServiceEndpointBaseSchema,
} from "./pipeline-steps/inputNormalization";

function normalizeEpRoute(r?: string): string {
  return `/${(r || "").trim().split("?")[0]!.replace(/^\/+|\/+$/g, "")}`;
}

function cleanEndpointHandlePrefix(endpointId?: string): string | undefined {
  return endpointId
    ? endpointId.replace(/^(?:endpoint-in-|endpoint-out-|endpoints-in-|endpoints-out-)/, "")
    : undefined;
}

const ENDPOINT_OWNER_TYPES = new Set(["service", "serverless", "api_gateway"]);

type SnapshotEndpoint = Awaited<ReturnType<typeof fetchCanvasElements>>["endpoints"][number];

const storedParamFieldSchema = z
  .object({
    id: z.string().optional(),
    name: z.string(),
    type: z.string().optional(),
    required: z.boolean().optional(),
    defaultValue: z.string().optional(),
    description: z.string().optional(),
  })
  .passthrough();

const storedBodySchema = z
  .object({
    id: z.string().optional(),
    fields: z.array(storedParamFieldSchema).optional(),
  })
  .passthrough();

const storedPipelineStepSchema = z
  .object({
    id: z.string().optional(),
    name: z.string().optional(),
    type: z.string(),
    description: z.string().optional(),
    enabled: z.boolean().optional(),
    outputVariable: z.string().optional(),
    databaseId: z.string().optional(),
    tableNodeId: z.string().optional(),
    dbRefNodeId: z.string().optional(),
    operationId: z.string().optional(),
    inputBindings: z
      .array(
        z.object({
          argName: z.string(),
          source: z.object({ kind: z.string() }).passthrough(),
        }),
      )
      .optional(),
  })
  .passthrough();

export function extractExistingPipelineSteps(ep: SnapshotEndpoint | undefined): PipelineStepLike[] {
  if (!ep || !Array.isArray(ep.pipelineSteps)) return [];
  const steps: PipelineStepLike[] = [];
  for (const item of ep.pipelineSteps) {
    const parsed = storedPipelineStepSchema.safeParse(item);
    if (!parsed.success) continue;
    const step = parsed.data;
    steps.push({
      ...step,
      name: step.name?.trim() || step.type,
      type: step.type,
    });
  }
  return steps;
}

export function extractExistingParams(raw: SnapshotEndpoint[string]): ParamFieldLike[] {
  if (!Array.isArray(raw)) return [];
  const params: ParamFieldLike[] = [];
  for (const item of raw) {
    const parsed = storedParamFieldSchema.safeParse(item);
    if (parsed.success) params.push(parsed.data);
  }
  return params;
}

export function extractExistingBody(
  raw: SnapshotEndpoint[string],
): { id?: string; fields?: ParamFieldLike[] } | undefined {
  const parsed = storedBodySchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

export function resolveServiceNodeAndEndpoint<
  TEp extends { id: string; nodeId: string; name?: string; type?: string; pipelineSteps?: SnapshotEndpoint[string] },
>(
  nodes: NodeLike[],
  endpoints: TEp[],
  input: { serviceNodeId?: string; endpointId?: string; method?: string; route?: string },
): {
  serviceNode?: NodeLike;
  existingEp?: TEp;
  cleanedInputEpId?: string;
  error?: string;
} {
  const cleanedInputEpId = cleanEndpointHandlePrefix(input.endpointId);
  const targetMethod = input.method?.toUpperCase();
  const targetNormRoute = input.route ? normalizeEpRoute(input.route) : undefined;
  const requestedServiceId = input.serviceNodeId?.trim() || undefined;

  const matchedById = cleanedInputEpId
    ? endpoints.find(
      (e) => e.id === cleanedInputEpId && (!requestedServiceId || e.nodeId === requestedServiceId),
    )
    : undefined;

  const candidateEps = endpoints.filter((e) => !requestedServiceId || e.nodeId === requestedServiceId);
  const routeMatches = targetNormRoute
    ? candidateEps.filter(
      (e) =>
        normalizeEpRoute(e.name) === targetNormRoute &&
        (!targetMethod || String(e.type || "").toUpperCase() === targetMethod),
    )
    : [];
  const matchedByRoute =
    routeMatches.find((e) => Array.isArray(e.pipelineSteps) && e.pipelineSteps.length > 0) ??
    routeMatches[0];
  const methodOnlyMatches =
    !matchedById && !targetNormRoute && targetMethod
      ? candidateEps.filter(
        (e) =>
          String(e.type || "").toUpperCase() === targetMethod &&
          normalizeEpRoute(e.name) !== "/health",
      )
      : [];
  const matchedByUniqueMethod = methodOnlyMatches.length === 1 ? methodOnlyMatches[0] : undefined;
  const existingEp = matchedById ?? matchedByRoute ?? matchedByUniqueMethod;

  const ownerNodes = nodes.filter((n) => n.type && ENDPOINT_OWNER_TYPES.has(n.type));
  const resolvedServiceId =
    requestedServiceId ??
    existingEp?.nodeId ??
    (ownerNodes.length === 1 ? ownerNodes[0]!.id : undefined);

  if (!resolvedServiceId) {
    return {
      cleanedInputEpId,
      error: `Error: \`serviceNodeId\` could not be resolved for endpoint "${input.endpointId || `${targetMethod || ""} ${input.route || ""}`.trim()}". Pass an existing service node ID.`,
    };
  }

  const serviceNode = ownerNodes.find((n) => n.id === resolvedServiceId);
  if (!serviceNode) {
    return {
      cleanedInputEpId,
      error: `Error: service node "${resolvedServiceId}" not found.`,
    };
  }

  return { serviceNode, existingEp, cleanedInputEpId };
}

function buildNormalizedPipelineSteps(
  inputSteps: Array<z.infer<typeof pipelineStepToolSchema>>,
  existingSteps: PipelineStepLike[],
): PipelineStepLike[] {
  return inputSteps.map((s) => {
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
  });
}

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

    const resolved = resolveServiceNodeAndEndpoint(nodes, snapshot.endpoints, input);
    if (resolved.error || !resolved.serviceNode) {
      return resolved.error || `Error: service node "${input.serviceNodeId || ""}" not found.`;
    }
    const { serviceNode, existingEp, cleanedInputEpId } = resolved;
    const endpointId = existingEp?.id || cleanedInputEpId || generateCanvasId("ep");
    const endpointRoute = input.route?.trim() || existingEp?.name;
    if (!endpointRoute) {
      return `Error: \`route\` is required when creating a new endpoint (or pass an existing \`endpointId\` to update).`;
    }
    const endpointMethod = input.method || existingEp?.type || "GET";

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

    const existingSteps = extractExistingPipelineSteps(existingEp);

    const pipelineSteps = input.pipelineSteps
      ? buildNormalizedPipelineSteps(input.pipelineSteps, existingSteps)
      : existingSteps;

    const existingReqBody = extractExistingBody(existingEp?.requestBody);
    const existingResBody = extractExistingBody(existingEp?.responseBody);

    const rawEndpointData: EndpointDataForBinding = {
      ...(existingEp ? (() => { const { nodeId: _drop, ...rest } = existingEp; return rest; })() : {}),
      id: endpointId,
      name: endpointRoute,
      type: endpointMethod,
      ...(input.summary ? { summary: input.summary } : {}),
      ...(input.businessLogic
        ? {
          businessLogic: input.businessLogic,
          logicMode: "natural_language",
        }
        : {}),
      requireAuth:
        input.requireAuth ??
        (typeof existingEp?.requireAuth === "boolean" ? existingEp.requireAuth : false),
      ...(input.requiredRoles ? { requiredRoles: input.requiredRoles } : {}),
      headers: input.headers ? mapParams(input.headers) : extractExistingParams(existingEp?.headers),
      pathParams: input.pathParams
        ? mapParams(input.pathParams)
        : extractExistingParams(existingEp?.pathParams),
      queryParams: input.queryParams
        ? mapParams(input.queryParams)
        : extractExistingParams(existingEp?.queryParams),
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

    const endpointData = enrichEndpointPipelineSteps(rawEndpointData, nodes, {
      existingSteps,
      serviceNode,
    });

    await convexUpsertEndpoint(convex, projectId, serviceNode.id, endpointId, endpointData);

    return JSON.stringify({
      ok: true,
      serviceNodeId: serviceNode.id,
      endpointId,
      method: endpointMethod,
      route: endpointRoute,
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
    verboseParsingErrors: true,
    schema: z.preprocess(
      normalizeUpsertServiceEndpointInput,
      upsertServiceEndpointBaseSchema,
    ),
  },
);

export const upsertEndpointPipelineStepsTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const resolved = resolveServiceNodeAndEndpoint(nodes, snapshot.endpoints, input);
    if (resolved.error || !resolved.serviceNode) {
      return resolved.error || `Error: service node "${input.serviceNodeId || ""}" not found.`;
    }
    const { serviceNode, existingEp } = resolved;

    if (!existingEp) {
      const targetLabel = input.endpointId || `${input.method?.toUpperCase() || ""} ${input.route || ""}`.trim();
      return `Error: endpoint "${targetLabel}" not found on service "${serviceNode.id}". Create it first with \`upsert_service_endpoint\`.`;
    }

    const existingSteps = extractExistingPipelineSteps(existingEp);
    const normalizedNewSteps = buildNormalizedPipelineSteps(input.pipelineSteps, existingSteps);

    let nextSteps: PipelineStepLike[];
    if (input.mode === "append") {
      const returnIdx = existingSteps.findIndex((s) => s.type === "return_response");
      const newHasReturn = normalizedNewSteps.some((s) => s.type === "return_response");
      if (returnIdx >= 0 && !newHasReturn) {
        nextSteps = [
          ...existingSteps.slice(0, returnIdx),
          ...normalizedNewSteps,
          ...existingSteps.slice(returnIdx),
        ];
      } else {
        nextSteps = [...existingSteps, ...normalizedNewSteps];
      }
    } else {
      nextSteps = normalizedNewSteps;
    }

    const { nodeId: _drop, ...existingRest } = existingEp;
    const rawEndpointData: EndpointDataForBinding = {
      ...existingRest,
      requireAuth: typeof existingEp.requireAuth === "boolean" ? existingEp.requireAuth : undefined,
      headers: extractExistingParams(existingEp.headers),
      pathParams: extractExistingParams(existingEp.pathParams),
      queryParams: extractExistingParams(existingEp.queryParams),
      requestBody: extractExistingBody(existingEp.requestBody),
      pipelineSteps: nextSteps,
    };

    const endpointData = enrichEndpointPipelineSteps(rawEndpointData, nodes, {
      existingSteps,
      serviceNode,
    });

    await convexUpsertEndpoint(convex, projectId, serviceNode.id, existingEp.id, endpointData);

    return JSON.stringify({
      ok: true,
      serviceNodeId: serviceNode.id,
      endpointId: existingEp.id,
      method: existingEp.type,
      route: existingEp.name,
      pipelineStepsCount: Array.isArray(endpointData.pipelineSteps)
        ? endpointData.pipelineSteps.length
        : 0,
      steps: (Array.isArray(endpointData.pipelineSteps) ? endpointData.pipelineSteps : []).map(
        (s) => ({
          id: s.id,
          name: s.name,
          type: s.type,
        }),
      ),
    });
  },
  {
    name: "upsert_endpoint_pipeline_steps",
    description:
      "Add or replace ordered declarative `pipelineSteps[]` on an existing Service endpoint (without overwriting its request/response schemas or headers). Matches the `PipelineStepEditor` schema (`auth_verify`, `variable`, `condition`, `try_catch`, `switch`, `parallel`, `loop`, `early_return`, `db_operation`, `redis_operation`, `storage_operation`, `transform`, `payments_operation`, `email_send`, `kafka_publish`, `service_call`, `external_call`, `langgraph_invoke`, `push_to_client`, `return_response`).",
    verboseParsingErrors: true,
    schema: z.preprocess(
      normalizeUpsertEndpointPipelineStepsInput,
      upsertEndpointPipelineStepsBaseSchema,
    ),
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
