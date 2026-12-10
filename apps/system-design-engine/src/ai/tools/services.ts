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
  nodeDependencyItemInputSchema,
  transformerPackageImportInputSchema,
  type EdgeLike,
} from "@workspace/canvas";
import { computeNextTierPosition } from "../layout/tierLayout";
import {
  convexPatchNodeData,
  convexUpsertEndpoint,
  convexUpsertNode,
  detectWebAppServiceConfusion,
  fetchCanvasElements,
  renderCompiledTransformerPreview,
} from "../utils";
import {
  applyConnectionWithEffects,
  mergeNamedItemsByIdOrName,
  resolveToolContext,
  snapshotToCanvasRecords,
} from "./shared";
import { executeTransformerTests } from "./transformerRunner";
import {
  extractHumanConversationText,
  sanitizeServiceEndpointRoute,
} from "./routeNaming";
import type {
  EndpointDataForBinding,
  NodeLike,
  ParamFieldLike,
  PipelineStepLike,
} from "@workspace/types";
import {
  normalizeIdentifier,
  resolveDbOperationForEntity,
  resolveDbOperationTargetEntity,
} from "./dbOperationBindings";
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

function findConnectedDbRefId(
  step: PipelineStepLike,
  nodes: readonly NodeLike[],
  edges: readonly EdgeLike[],
  endpointId?: string,
): string | undefined {
  if (!endpointId) return undefined;
  const { entity } = resolveDbOperationTargetEntity(step, nodes);
  if (!entity) return undefined;
  const epInHandle = getEndpointInHandle(endpointId);
  const dbRefNodes = nodes.filter(
    (n) => n.type === "db_ref" && n.data?.tableRef === entity.id,
  );
  for (const dbRef of dbRefNodes) {
    const isConnected = edges.some(
      (e) =>
        (e.source === dbRef.id && e.targetHandle === epInHandle) ||
        (e.target === dbRef.id && e.sourceHandle === epInHandle),
    );
    if (isConnected) return dbRef.id;
  }
  return undefined;
}

function getDbStepDedupeKey(
  step: PipelineStepLike,
  nodes: readonly NodeLike[],
): { tableKey: string; opKey: string } | undefined {
  if (step.type !== "db_operation") return undefined;
  const { entity } = resolveDbOperationTargetEntity(step, nodes);
  const resolvedOp = entity ? resolveDbOperationForEntity(step, entity) : undefined;
  const tableKey =
    entity?.id ||
    normalizeIdentifier(step.tableNodeId) ||
    normalizeIdentifier(step.dbRefNodeId);
  const opKey =
    resolvedOp?.id ||
    normalizeIdentifier(resolvedOp?.name) ||
    normalizeIdentifier(step.operationId || step.functionRef?.name);
  if (!tableKey || !opKey) return undefined;
  return { tableKey, opKey };
}

function isReturnLikeStep(s: {
  type: string;
  name?: string;
  outputVariable?: string;
  tableNodeId?: string;
  dbRefNodeId?: string;
  operationId?: string;
  functionRef?: unknown;
  statusCode?: number;
}): boolean {
  if (s.type !== "db_operation") return false;
  const hasDbIds = Boolean(
    s.tableNodeId?.trim() ||
      s.dbRefNodeId?.trim() ||
      s.operationId?.trim() ||
      s.functionRef,
  );
  if (hasDbIds) return false;
  const labelKey = normalizeIdentifier(s.name || s.outputVariable);
  return (
    labelKey === "returnresponse" ||
    labelKey === "earlyreturn" ||
    labelKey === "sendresponse" ||
    labelKey === "returnjson" ||
    labelKey === "httpresponse"
  );
}

function buildNormalizedPipelineSteps(
  inputSteps: Array<z.infer<typeof pipelineStepToolSchema>>,
  existingSteps: PipelineStepLike[],
  nodes: readonly NodeLike[],
  edges: readonly EdgeLike[],
  endpointId?: string,
): PipelineStepLike[] {
  return inputSteps.map((s) => {
    const recoveredType = isReturnLikeStep(s)
      ? typeof s.statusCode === "number" && s.statusCode >= 400
        ? "early_return"
        : "return_response"
      : s.type;

    const normalizedBase: PipelineStepLike = {
      ...s,
      type: recoveredType,
      name:
        s.name?.trim() ||
        s.outputVariable?.trim() ||
        s.operationId?.trim() ||
        recoveredType,
      enabled: s.enabled ?? true,
      inputBindings: s.inputBindings || [],
    };

    if (recoveredType === "db_operation" && !normalizedBase.dbRefNodeId) {
      const incomingEntity = resolveDbOperationTargetEntity(normalizedBase, nodes).entity;
      const incomingOpNorm = normalizeIdentifier(
        normalizedBase.operationId || normalizedBase.functionRef?.name,
      );
      const priorMatch = existingSteps.find((es) => {
        if (es.type !== "db_operation" || typeof es.dbRefNodeId !== "string") return false;
        if (normalizedBase.id && es.id === normalizedBase.id) return true;
        if (
          normalizedBase.tableNodeId &&
          normalizeIdentifier(es.tableNodeId) === normalizeIdentifier(normalizedBase.tableNodeId)
        ) {
          return true;
        }
        const existingEntity = resolveDbOperationTargetEntity(es, nodes).entity;
        if (incomingEntity && existingEntity && incomingEntity.id === existingEntity.id) {
          const existingOpNorm = normalizeIdentifier(
            es.operationId || es.functionRef?.name,
          );
          if (!incomingOpNorm || !existingOpNorm || incomingOpNorm === existingOpNorm) {
            return true;
          }
        }
        return Boolean(
          incomingOpNorm &&
            (normalizeIdentifier(es.operationId) === incomingOpNorm ||
              normalizeIdentifier(es.functionRef?.name) === incomingOpNorm),
        );
      });
      const connectedDbRefId =
        priorMatch?.dbRefNodeId ||
        findConnectedDbRefId(normalizedBase, nodes, edges, endpointId);
      if (connectedDbRefId) {
        normalizedBase.dbRefNodeId = String(connectedDbRefId);
      }
    }

    return normalizedBase;
  });
}

function deduplicateEndpointPipelineSteps(
  steps: PipelineStepLike[],
  nodes: readonly NodeLike[],
): PipelineStepLike[] {
  const nonReturnSteps: PipelineStepLike[] = [];
  let lastReturnStep: PipelineStepLike | undefined;
  const seenDbStepIndex = new Map<string, number>();

  for (const step of steps) {
    if (step.type === "return_response") {
      lastReturnStep = step;
      continue;
    }

    if (step.type === "db_operation") {
      const keyParts = getDbStepDedupeKey(step, nodes);
      if (keyParts) {
        const key = `${keyParts.tableKey}::${keyParts.opKey}`;
        const existingIdx = seenDbStepIndex.get(key);
        if (existingIdx !== undefined) {
          const prev = nonReturnSteps[existingIdx]!;
          const mergedBindings =
            (step.inputBindings?.length ?? 0) >= (prev.inputBindings?.length ?? 0)
              ? step.inputBindings
              : prev.inputBindings;
          nonReturnSteps[existingIdx] = {
            ...prev,
            ...step,
            id: prev.id || step.id,
            dbRefNodeId: step.dbRefNodeId || prev.dbRefNodeId,
            tableNodeId: step.tableNodeId || prev.tableNodeId,
            inputBindings: mergedBindings || [],
          };
          continue;
        }
        seenDbStepIndex.set(key, nonReturnSteps.length);
      }
    }

    nonReturnSteps.push(step);
  }

  return lastReturnStep ? [...nonReturnSteps, lastReturnStep] : nonReturnSteps;
}

function collectPipelineStepWarnings(
  steps: readonly PipelineStepLike[] | undefined,
  nodes: readonly NodeLike[],
): string[] {
  if (!Array.isArray(steps)) return [];
  const warnings: string[] = [];
  for (const step of steps) {
    if (step.type !== "db_operation") continue;
    const { entity } = resolveDbOperationTargetEntity(step, nodes);
    if (!entity) {
      warnings.push(
        `DB operation step "${step.name || step.outputVariable || "db_operation"}" did not match any SchemaView entity on the canvas.`,
      );
    }
  }
  return warnings;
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
    const { state, projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);
    const userText = extractHumanConversationText(state);
    const sanitizedInputRoute = input.route?.trim()
      ? sanitizeServiceEndpointRoute(input.route.trim(), userText)
      : undefined;

    const resolved = resolveServiceNodeAndEndpoint(nodes, snapshot.endpoints, {
      ...input,
      ...(sanitizedInputRoute ? { route: sanitizedInputRoute } : {}),
    });
    if (resolved.error || !resolved.serviceNode) {
      return resolved.error || `Error: service node "${input.serviceNodeId || ""}" not found.`;
    }
    const { serviceNode, existingEp, cleanedInputEpId } = resolved;
    const endpointId = existingEp?.id || cleanedInputEpId || generateCanvasId("ep");
    const endpointRoute = sanitizedInputRoute || existingEp?.name;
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
      ? deduplicateEndpointPipelineSteps(
          buildNormalizedPipelineSteps(
            input.pipelineSteps,
            existingSteps,
            nodes,
            edges,
            endpointId,
          ),
          nodes,
        )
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

    const savedSteps = Array.isArray(endpointData.pipelineSteps)
      ? endpointData.pipelineSteps
      : [];
    const warnings = collectPipelineStepWarnings(savedSteps, nodes);

    return JSON.stringify({
      ok: true,
      serviceNodeId: serviceNode.id,
      endpointId,
      method: endpointMethod,
      route: endpointRoute,
      inHandle: getEndpointInHandle(endpointId),
      outHandle: getEndpointOutHandle(endpointId),
      pipelineStepsCount: savedSteps.length,
      steps: savedSteps.map((s) => ({
        id: s.id,
        name: s.name,
        type: s.type,
      })),
      ...(warnings.length > 0 ? { warnings } : {}),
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
    const { state, projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);
    const userText = extractHumanConversationText(state);
    const sanitizedInputRoute = input.route?.trim()
      ? sanitizeServiceEndpointRoute(input.route.trim(), userText)
      : undefined;

    const resolved = resolveServiceNodeAndEndpoint(nodes, snapshot.endpoints, {
      ...input,
      ...(sanitizedInputRoute ? { route: sanitizedInputRoute } : {}),
    });
    if (resolved.error || !resolved.serviceNode) {
      return resolved.error || `Error: service node "${input.serviceNodeId || ""}" not found.`;
    }
    const { serviceNode, existingEp } = resolved;

    if (!existingEp) {
      const targetLabel = input.endpointId || `${input.method?.toUpperCase() || ""} ${input.route || ""}`.trim();
      return `Error: endpoint "${targetLabel}" not found on service "${serviceNode.id}". Create it first with \`upsert_service_endpoint\`.`;
    }

    const existingSteps = extractExistingPipelineSteps(existingEp);
    const normalizedNewSteps = buildNormalizedPipelineSteps(
      input.pipelineSteps,
      existingSteps,
      nodes,
      edges,
      existingEp.id,
    );

    let nextSteps: PipelineStepLike[];
    if (input.mode === "append") {
      const returnIdx = existingSteps.findIndex((s) => s.type === "return_response");
      const newHasReturn = normalizedNewSteps.some((s) => s.type === "return_response");
      const combined =
        returnIdx >= 0 && !newHasReturn
          ? [
              ...existingSteps.slice(0, returnIdx),
              ...normalizedNewSteps,
              ...existingSteps.slice(returnIdx),
            ]
          : [...existingSteps, ...normalizedNewSteps];
      nextSteps = deduplicateEndpointPipelineSteps(combined, nodes);
    } else {
      nextSteps = deduplicateEndpointPipelineSteps(normalizedNewSteps, nodes);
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

    const savedSteps = Array.isArray(endpointData.pipelineSteps)
      ? endpointData.pipelineSteps
      : [];
    const warnings = collectPipelineStepWarnings(savedSteps, nodes);

    return JSON.stringify({
      ok: true,
      serviceNodeId: serviceNode.id,
      endpointId: existingEp.id,
      method: existingEp.type,
      route: existingEp.name,
      pipelineStepsCount: savedSteps.length,
      steps: savedSteps.map((s) => ({
        id: s.id,
        name: s.name,
        type: s.type,
      })),
      ...(warnings.length > 0 ? { warnings } : {}),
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

type TransformerDependencyInput = {
  name: string;
  version?: string;
  isDev?: boolean;
  description?: string;
  category?: string;
  source?: "manual" | "ai_inferred" | "canvas_inferred";
};

type TransformerPackageImportInput = {
  id?: string;
  packageName: string;
  namedImports?: string[];
  defaultImport?: string;
  namespaceImport?: string;
  isTypeOnly?: boolean;
};

async function resolveNpmPackageVersions(
  deps: TransformerDependencyInput[],
): Promise<TransformerDependencyInput[]> {
  if (deps.length === 0 || process.env.VITEST) {
    return deps.map((d) => ({ ...d, version: d.version?.trim() || "latest" }));
  }

  return Promise.all(
    deps.map(async (dep) => {
      const trimmedName = dep.name.trim();
      const rawVersion = dep.version?.trim();
      if (!trimmedName || (rawVersion && rawVersion !== "latest")) {
        return { ...dep, name: trimmedName, version: rawVersion || "latest" };
      }

      try {
        const res = await fetch(
          `https://registry.npmjs.org/${encodeURIComponent(trimmedName)}/latest`,
          { signal: AbortSignal.timeout(2500) },
        );
        if (res.ok) {
          const data = (await res.json()) as { version?: unknown };
          if (typeof data.version === "string" && data.version.trim()) {
            return { ...dep, name: trimmedName, version: `^${data.version.trim()}` };
          }
        }
      } catch {
        // Offline or registry timeout — keep fallback version
      }

      return { ...dep, name: trimmedName, version: rawVersion || "latest" };
    }),
  );
}

export const upsertTransformerTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId && n.type === "transformer")
      : undefined;
    const nodeId = existing?.id || generateCanvasId("transformer");

    const existingDeps = Array.isArray(existing?.data?.customDependencies)
      ? (existing.data.customDependencies as TransformerDependencyInput[])
      : [];
    const existingImports = Array.isArray(existing?.data?.packageImports)
      ? (existing.data.packageImports as TransformerPackageImportInput[])
      : [];

    const resolvedPackageImports =
      input.packageImports !== undefined ? input.packageImports : existingImports;

    const mergedDepsMap = new Map<string, TransformerDependencyInput>();
    for (const d of existingDeps) {
      if (d?.name?.trim()) mergedDepsMap.set(d.name.trim(), d);
    }
    for (const d of input.customDependencies || []) {
      const name = d.name?.trim();
      if (!name || name.startsWith("@workspace/")) continue;
      mergedDepsMap.set(name, { ...d, name, source: d.source || "ai_inferred" });
    }
    for (const imp of resolvedPackageImports) {
      const pkgName = imp.packageName?.trim();
      if (!pkgName || pkgName.startsWith("@workspace/") || mergedDepsMap.has(pkgName)) {
        continue;
      }
      mergedDepsMap.set(pkgName, {
        name: pkgName,
        version: "latest",
        isDev: false,
        source: "ai_inferred",
      });
    }

    const shouldSetDeps =
      input.customDependencies !== undefined ||
      resolvedPackageImports.length > 0 ||
      existingDeps.length > 0;
    const resolvedCustomDependencies = shouldSetDeps
      ? await resolveNpmPackageVersions(Array.from(mergedDepsMap.values()))
      : undefined;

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
      ...(resolvedCustomDependencies !== undefined
        ? { customDependencies: resolvedCustomDependencies }
        : {}),
      ...(input.packageImports !== undefined || existingImports.length > 0
        ? { packageImports: resolvedPackageImports }
        : {}),
      ...(input.testCases !== undefined
        ? { testCases: input.testCases }
        : Array.isArray(existing?.data?.testCases)
          ? { testCases: existing.data.testCases as Array<{ id?: string; label: string; inputs?: Record<string, unknown> }> }
          : {}),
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
      installedPackages: (built.customDependencies || []).map((d) => `${d.name}@${d.version}`),
      packageImportsCount: (built.packageImports || []).length,
      wireNote,
    });
  },
  {
    name: "upsert_transformer",
    description:
      "Create or update a TransformerNode (`functionName`, `inputSchema`, `returnSchema`, `code` or `prompt`, plus optional npm `customDependencies` and `packageImports`). Any package in `packageImports` is automatically registered in `customDependencies` with its npm version resolved. If `scope='global'` and `attachToTargetNodeId`/`attachToTargetHandle` are provided, automatically bridges through a `transformer_ref` node.",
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
      code: z
        .string()
        .optional()
        .describe(
          "Inner TypeScript function body ONLY (imports, Input/Output interfaces, and `export function` wrapper are auto-generated from `packageImports`, `inputSchema`, and `returnSchema`). Never include `import`, `require()`, `export interface`, `export function`, or `const input = {}`; reference `inputSchema` fields directly as destructured parameters and ALWAYS return a plain object matching `returnSchema`.",
        ),
      isAsync: z.boolean().optional(),
      customDependencies: z
        .array(nodeDependencyItemInputSchema)
        .optional()
        .describe("Npm packages to install for this transformer (e.g. [{ name: 'lodash-es', version: '^4.17.21' }])."),
      packageImports: z
        .array(transformerPackageImportInputSchema)
        .optional()
        .describe("ES/TS imports from installed npm packages to inject at the top of the transformer (e.g. [{ packageName: 'date-fns', namedImports: ['format'] }])."),
      testCases: z
        .array(
          z.object({
            id: z.string().optional(),
            label: z.string(),
            inputs: z.record(z.unknown()).optional().default({}),
            expectedOutput: z
              .unknown()
              .optional()
              .describe("Optional exact expected output value/object to assert against."),
            expectedPattern: z
              .string()
              .optional()
              .describe("Optional regex pattern string to assert against the serialized/string output (e.g. UUID v4 format)."),
          }),
        )
        .optional()
        .describe("Test cases for the transformer Testing tab (e.g. [{ label: 'valid input', inputs: { prefix: 'usr' }, expectedPattern: '^USR_' }])."),
      attachToTargetNodeId: z.string().optional(),
      attachToTargetHandle: z.string().optional(),
    }),
  },
);

export const runTransformerTestsTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);

    const normalizedName = input.functionName?.trim().toLowerCase();
    const targetNode =
      (input.nodeId
        ? nodes.find((n) => n.id === input.nodeId && n.type === "transformer")
        : undefined) ??
      (normalizedName
        ? nodes.find(
            (n) =>
              n.type === "transformer" &&
              (String(n.data?.functionName || "").trim().toLowerCase() === normalizedName ||
                String(n.data?.label || "").trim().toLowerCase() === normalizedName),
          )
        : undefined);

    if (!targetNode) {
      return JSON.stringify({
        ok: false,
        error: "TRANSFORMER_NOT_FOUND",
        message:
          "No matching TransformerNode found. Pass a valid `nodeId` or `functionName`.",
      });
    }

    const result = await executeTransformerTests({
      targetNode: {
        id: targetNode.id,
        type: targetNode.type,
        data: targetNode.data as Record<string, unknown>,
      },
      allNodes: nodes.map((n) => ({
        id: n.id,
        type: n.type,
        data: n.data as Record<string, unknown>,
      })),
      allEdges: edges.map((e) => ({
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle,
        targetHandle: e.targetHandle,
      })),
    });

    if (input.saveResults !== false && !result.skipped && !result.skippedExecution) {
      await convexPatchNodeData(convex, projectId, targetNode.id, {
        testCases: result.updatedTestCases,
      });
    }

    return JSON.stringify(result);
  },
  {
    name: "run_transformer_tests",
    description:
      "Compile and execute a TransformerNode's `code` against its saved `testCases` (or a synthesized smoke-test input from `inputSchema` if none exist), validate `returnSchema`, and save `lastOutput`/`lastError`/`lastRunAt` back to the node's `testCases`.",
    schema: z.object({
      nodeId: z.string().optional().describe("Target TransformerNode ID."),
      functionName: z
        .string()
        .optional()
        .describe("Existing transformer `functionName` or label (used if `nodeId` is omitted)."),
      saveResults: z
        .boolean()
        .optional()
        .default(true)
        .describe("Persist `lastOutput`, `lastError`, and `lastRunAt` back to `node.data.testCases` (default true)."),
    }),
  },
);

export const searchNpmPackagesTool = tool(
  async (input) => {
    const query = input.query.trim();
    const limit = Math.min(Math.max(input.limit ?? 5, 1), 20);
    if (!query) {
      return JSON.stringify({
        ok: false,
        error: "INVALID_QUERY",
        message: "Search query must be non-empty.",
      });
    }

    try {
      const res = await fetch(
        `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(query)}&size=${limit}`,
        { signal: AbortSignal.timeout(4000) },
      );
      if (!res.ok) {
        return JSON.stringify({
          ok: false,
          error: "NPM_SEARCH_FAILED",
          message: `npm registry search returned HTTP ${res.status}.`,
        });
      }

      const data = (await res.json()) as {
        objects?: Array<{
          package?: {
            name?: string;
            version?: string;
            description?: string;
            keywords?: string[];
            links?: { npm?: string; homepage?: string };
          };
        }>;
      };

      const packages = (data.objects || [])
        .map((obj) => obj.package)
        .filter((pkg): pkg is NonNullable<typeof pkg> => Boolean(pkg?.name))
        .map((pkg) => ({
          name: pkg.name!,
          version: pkg.version || "latest",
          ...(pkg.description ? { description: pkg.description } : {}),
          ...(Array.isArray(pkg.keywords) && pkg.keywords.length > 0
            ? { keywords: pkg.keywords.slice(0, 6) }
            : {}),
          ...(pkg.links?.npm ? { npmUrl: pkg.links.npm } : {}),
        }));

      return JSON.stringify({
        ok: true,
        query,
        count: packages.length,
        packages,
      });
    } catch (err) {
      return JSON.stringify({
        ok: false,
        error: "NPM_SEARCH_FAILED",
        message: err instanceof Error ? err.message : "Failed to query npm registry.",
      });
    }
  },
  {
    name: "search_npm_packages",
    description:
      "Search the public npm registry by keyword or package name to discover exact package names, latest versions, and descriptions before installing/importing them into a TransformerNode via `upsert_transformer` or `configure_transformer_packages`.",
    schema: z.object({
      query: z
        .string()
        .min(1)
        .describe("Search keywords or package name (e.g. 'uuid', 'csv parser', 'date formatting')."),
      limit: z
        .number()
        .int()
        .min(1)
        .max(20)
        .optional()
        .default(5)
        .describe("Maximum number of npm results to return (1-20, default 5)."),
    }),
  },
);

export const configureTransformerPackagesTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const normalizedName = input.functionName?.trim().toLowerCase();
    const targetNode =
      (input.nodeId
        ? nodes.find((n) => n.id === input.nodeId && n.type === "transformer")
        : undefined) ??
      (normalizedName
        ? nodes.find(
            (n) =>
              n.type === "transformer" &&
              (String(n.data?.functionName || "").trim().toLowerCase() === normalizedName ||
                String(n.data?.label || "").trim().toLowerCase() === normalizedName),
          )
        : undefined);

    if (!targetNode) {
      return JSON.stringify({
        ok: false,
        error: "TRANSFORMER_NOT_FOUND",
        message:
          "No matching TransformerNode found. Create the transformer first with `upsert_transformer` (or pass a valid `nodeId` / `functionName`).",
      });
    }

    const action = input.action || "add";
    const existingDeps = Array.isArray(targetNode.data?.customDependencies)
      ? (targetNode.data.customDependencies as TransformerDependencyInput[])
      : [];
    const existingImports = Array.isArray(targetNode.data?.packageImports)
      ? (targetNode.data.packageImports as TransformerPackageImportInput[])
      : [];

    const depsMap = new Map<string, TransformerDependencyInput>();
    const importsMap = new Map<string, TransformerPackageImportInput>();

    if (action !== "replace") {
      for (const dep of existingDeps) {
        if (dep?.name?.trim()) depsMap.set(dep.name.trim(), dep);
      }
      for (const imp of existingImports) {
        if (imp?.packageName?.trim()) importsMap.set(imp.packageName.trim(), imp);
      }
    }

    if (action === "remove") {
      for (const pkg of input.packages) {
        const pkgName = pkg.packageName.trim();
        depsMap.delete(pkgName);
        importsMap.delete(pkgName);
      }
    } else {
      for (const pkg of input.packages) {
        const pkgName = pkg.packageName.trim();
        if (!pkgName || pkgName.startsWith("@workspace/")) continue;

        const prevDep = depsMap.get(pkgName);
        depsMap.set(pkgName, {
          name: pkgName,
          version: pkg.version?.trim() || prevDep?.version || "latest",
          isDev: pkg.isDev ?? prevDep?.isDev ?? false,
          source: "ai_inferred",
        });

        const hasImportSpec =
          (pkg.namedImports && pkg.namedImports.length > 0) ||
          Boolean(pkg.defaultImport?.trim()) ||
          Boolean(pkg.namespaceImport?.trim());

        if (hasImportSpec) {
          const prevImp = importsMap.get(pkgName);
          const mergedNamed = Array.from(
            new Set([
              ...(action === "add" ? prevImp?.namedImports || [] : []),
              ...(pkg.namedImports || []).map((s) => s.trim()).filter(Boolean),
            ]),
          );
          importsMap.set(pkgName, {
            id: prevImp?.id || generateCanvasId("pkgimp"),
            packageName: pkgName,
            ...(mergedNamed.length > 0 ? { namedImports: mergedNamed } : {}),
            ...(pkg.defaultImport?.trim()
              ? { defaultImport: pkg.defaultImport.trim() }
              : prevImp?.defaultImport && action === "add"
                ? { defaultImport: prevImp.defaultImport }
                : {}),
            ...(pkg.namespaceImport?.trim()
              ? { namespaceImport: pkg.namespaceImport.trim() }
              : prevImp?.namespaceImport && action === "add"
                ? { namespaceImport: prevImp.namespaceImport }
                : {}),
            ...(pkg.isTypeOnly !== undefined
              ? { isTypeOnly: pkg.isTypeOnly }
              : prevImp?.isTypeOnly !== undefined
                ? { isTypeOnly: prevImp.isTypeOnly }
                : {}),
          });
        }
      }
    }

    const resolvedDeps = await resolveNpmPackageVersions(Array.from(depsMap.values()));
    const nextImports = Array.from(importsMap.values());

    const patch: Record<string, unknown> = {
      customDependencies: resolvedDeps,
      packageImports: nextImports,
    };
    if (input.code !== undefined) {
      patch.code = input.code;
      patch.logicMode = input.logicMode || "code";
    } else if (input.logicMode !== undefined) {
      patch.logicMode = input.logicMode;
    }

    await convexPatchNodeData(convex, projectId, targetNode.id, patch);

    return JSON.stringify({
      ok: true,
      nodeId: targetNode.id,
      functionName: targetNode.data?.functionName || targetNode.data?.label,
      action,
      installedPackages: resolvedDeps.map((d) => `${d.name}@${d.version}`),
      packageImports: nextImports.map((imp) => ({
        packageName: imp.packageName,
        namedImports: imp.namedImports,
        defaultImport: imp.defaultImport,
        namespaceImport: imp.namespaceImport,
      })),
    });
  },
  {
    name: "configure_transformer_packages",
    description:
      "Install npm packages (`customDependencies`) and configure ES/TS `packageImports` on an existing TransformerNode (plus optionally update `code`/`logicMode` to use those imports). Use this whenever adding, updating, or removing npm packages/imports on a TransformerNode.",
    schema: z.object({
      nodeId: z
        .string()
        .optional()
        .describe("Target TransformerNode ID. Optional if `functionName` matches an existing transformer."),
      functionName: z
        .string()
        .optional()
        .describe("Existing transformer `functionName` or `label` to match if `nodeId` is not provided."),
      action: z
        .enum(["add", "replace", "remove"])
        .default("add")
        .describe("'add' merges packages/imports with existing ones; 'replace' overwrites them; 'remove' deletes matching packages/imports."),
      packages: z
        .array(
          z.object({
            packageName: z.string().describe("Exact npm package name (e.g. 'uuid', 'lodash-es', 'date-fns')."),
            version: z.string().optional().describe("Semver range (defaults to resolved latest npm version)."),
            isDev: z.boolean().optional(),
            namedImports: z.array(z.string()).optional().describe("Named exports to import (e.g. ['v4'] or ['format', 'parseISO'])."),
            defaultImport: z.string().optional().describe("Default import identifier (e.g. 'slugify')."),
            namespaceImport: z.string().optional().describe("Namespace import identifier (e.g. '_' for `import * as _`)."),
            isTypeOnly: z.boolean().optional(),
          }),
        )
        .min(1),
      logicMode: z.enum(["code", "natural_language"]).optional(),
      code: z
        .string()
        .optional()
        .describe("Optional updated TypeScript function body using the imported symbols (no `import` statements inside `code`)."),
    }),
  },
);

/**
 * Finds the index of the matching closing brace `}` for the opening `{` at `openIdx`,
 * skipping string literals, template literals, and comments. Returns -1 if unbalanced.
 */
function findMatchingBrace(source: string, openIdx: number): number {
  let depth = 0;
  let i = openIdx;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "/" && next === "/") {
      const nl = source.indexOf("\n", i + 2);
      i = nl === -1 ? source.length : nl + 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      i = end === -1 ? source.length : end + 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      i += 1;
      while (i < source.length) {
        if (source[i] === "\\") {
          i += 2;
          continue;
        }
        if (source[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

function dedentBlock(block: string): string {
  const lines = block.replace(/^\r?\n/, "").replace(/\r?\n\s*$/, "").split("\n");
  const indents = lines
    .filter((l) => l.trim().length > 0)
    .map((l) => l.match(/^[ \t]*/)?.[0].length ?? 0);
  const minIndent = indents.length > 0 ? Math.min(...indents) : 0;
  return lines.map((l) => l.slice(minIndent)).join("\n").trim();
}

/**
 * Extracts only the inner function body from `rawInput`.
 * If the caller accidentally provided top-level `import` statements, `export interface`
 * declarations, or a full `export [async] function name(...) { ... }` wrapper, strips
 * the outer wrapper and returns only the inner body statements.
 */
export function extractTransformerFunctionBody(rawInput: string): string {
  let text = rawInput.trim();
  if (!text) return "";

  // Strip leading import statements and interface/type declarations
  let progress = true;
  while (progress) {
    progress = false;
    const importMatch = text.match(
      /^(?:import\s+(?:type\s+)?[\s\S]*?\s+from\s+['"][^'"]+['"];?|import\s+['"][^'"]+['"];?)\s*/m,
    );
    if (importMatch && text.startsWith(importMatch[0])) {
      text = text.slice(importMatch[0].length).trimStart();
      progress = true;
      continue;
    }
    const ifaceMatch = text.match(/^(?:export\s+)?interface\s+[A-Za-z_$][A-Za-z0-9_$]*[^{]*\{/);
    if (ifaceMatch && text.startsWith(ifaceMatch[0])) {
      const openIdx = ifaceMatch[0].length - 1;
      const closeIdx = findMatchingBrace(text, openIdx);
      if (closeIdx !== -1) {
        text = text.slice(closeIdx + 1).trimStart();
        progress = true;
        continue;
      }
    }
    const typeAliasMatch = text.match(/^(?:export\s+)?type\s+[A-Za-z_$][A-Za-z0-9_$]*\s*=[^;]+;\s*/);
    if (typeAliasMatch && text.startsWith(typeAliasMatch[0])) {
      text = text.slice(typeAliasMatch[0].length).trimStart();
      progress = true;
    }
  }

  // Unwrap `export [default] [async] function [name](...) [: ReturnType] { body }`
  const fnMatch = text.match(
    /^(?:export\s+(?:default\s+)?)?(?:async\s+)?function(?:\s+[A-Za-z_$][A-Za-z0-9_$]*)?\s*\(/,
  );
  if (fnMatch) {
    let parenDepth = 0;
    let i = fnMatch[0].length - 1;
    while (i < text.length) {
      const ch = text[i];
      if (ch === "(") parenDepth += 1;
      else if (ch === ")") {
        parenDepth -= 1;
        if (parenDepth === 0) {
          i += 1;
          break;
        }
      }
      i += 1;
    }
    // Find the function's opening `{` (skipping optional `: ReturnType`, including object return types)
    let openBrace = -1;
    while (i < text.length) {
      if (text[i] === "{") {
        // Check if this `{` is followed by a closing `}` that still has `=>` or `{` later? No, in `function f(): RetType { body }`,
        // if return type is inline object `{ a: string } { body }`, findMatchingBrace skips the inline type and we look for the last `{` before body.
        const candidateClose = findMatchingBrace(text, i);
        if (candidateClose !== -1 && candidateClose === text.length - 1) {
          openBrace = i;
          break;
        }
        if (candidateClose !== -1) {
          i = candidateClose + 1;
          continue;
        }
      }
      i += 1;
    }
    if (openBrace !== -1) {
      const closeBrace = findMatchingBrace(text, openBrace);
      if (closeBrace !== -1) {
        return dedentBlock(text.slice(openBrace + 1, closeBrace));
      }
    }
  }

  return text;
}

export const updateTransformerFunctionTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const normalizedName = input.functionName?.trim().toLowerCase();
    const targetNode =
      (input.nodeId
        ? nodes.find((n) => n.id === input.nodeId && n.type === "transformer")
        : undefined) ??
      (normalizedName
        ? nodes.find(
            (n) =>
              n.type === "transformer" &&
              (String(n.data?.functionName || "").trim().toLowerCase() === normalizedName ||
                String(n.data?.label || "").trim().toLowerCase() === normalizedName),
          )
        : undefined);

    if (!targetNode) {
      return JSON.stringify({
        ok: false,
        error: "TRANSFORMER_NOT_FOUND",
        message:
          "No matching TransformerNode found. Create the transformer first with `upsert_transformer` (or pass a valid `nodeId` / `functionName`).",
      });
    }

    const existingData = (targetNode.data || {}) as Record<string, unknown>;
    const rawTrimmed = input.functionBody.trim();
    const extractedBody = extractTransformerFunctionBody(rawTrimmed);

    const resolvedPackageImports =
      input.packageImports !== undefined
        ? input.packageImports
        : Array.isArray(existingData.packageImports)
          ? (existingData.packageImports as TransformerPackageImportInput[])
          : [];

    const existingDeps = Array.isArray(existingData.customDependencies)
      ? (existingData.customDependencies as TransformerDependencyInput[])
      : [];

    let resolvedDeps: TransformerDependencyInput[] | undefined;
    if (input.customDependencies !== undefined || input.packageImports !== undefined) {
      const depsMap = new Map<string, TransformerDependencyInput>();
      for (const d of existingDeps) {
        if (d?.name?.trim()) depsMap.set(d.name.trim(), d);
      }
      for (const d of input.customDependencies || []) {
        const name = d.name?.trim();
        if (!name || name.startsWith("@workspace/")) continue;
        depsMap.set(name, { ...d, name, source: d.source || "ai_inferred" });
      }
      for (const imp of resolvedPackageImports) {
        const pkgName = imp.packageName?.trim();
        if (!pkgName || pkgName.startsWith("@workspace/") || depsMap.has(pkgName)) {
          continue;
        }
        depsMap.set(pkgName, {
          name: pkgName,
          version: "latest",
          isDev: false,
          source: "ai_inferred",
        });
      }
      resolvedDeps = await resolveNpmPackageVersions(Array.from(depsMap.values()));
    }

    const updatedData: Record<string, unknown> = {
      ...existingData,
      logicMode: "code",
      code: extractedBody,
      ...(input.inputSchema !== undefined ? { inputSchema: input.inputSchema } : {}),
      ...(input.returnSchema !== undefined ? { returnSchema: input.returnSchema } : {}),
      ...(input.isAsync !== undefined ? { isAsync: input.isAsync } : {}),
      ...(input.packageImports !== undefined ? { packageImports: resolvedPackageImports } : {}),
      ...(resolvedDeps !== undefined ? { customDependencies: resolvedDeps } : {}),
      ...(input.testCases !== undefined ? { testCases: input.testCases } : {}),
    };

    await convexUpsertNode(
      convex,
      projectId,
      targetNode.id,
      "transformer",
      targetNode.position || { x: 0, y: 0 },
      updatedData,
    );

    const fnName = String(updatedData.functionName || updatedData.label || "transform");
    return JSON.stringify({
      ok: true,
      nodeId: targetNode.id,
      functionName: fnName,
      strippedWrapper: extractedBody !== rawTrimmed,
      compiledCode: renderCompiledTransformerPreview(updatedData, fnName),
    });
  },
  {
    name: "update_transformer_function",
    description:
      "Update an existing TransformerNode's TypeScript function implementation (`functionBody`) while preserving its existing configuration (`functionName`, `scope`, `inputSchema`, `returnSchema`, `packageImports`, `customDependencies`, `isAsync`, `testCases`) unless explicitly overridden. Pass ONLY the inner function body in `functionBody` (no `import`, `export interface`, or `export function` wrapper; if a full function wrapper is accidentally included, it will be unwrapped automatically). Returns the resulting `compiledCode`.",
    schema: z.object({
      nodeId: z
        .string()
        .optional()
        .describe("Target TransformerNode ID. Optional if `functionName` matches an existing transformer."),
      functionName: z
        .string()
        .optional()
        .describe("Existing transformer `functionName` or `label` to match if `nodeId` is not provided."),
      functionBody: z
        .string()
        .min(1)
        .describe(
          "Inner TypeScript function body ONLY (statements + `return { ... };` matching `returnSchema`). Reference `inputSchema` fields directly as destructured parameters (e.g. `inputId`) and call `packageImports` symbols directly (e.g. `v4()`). Do NOT include `import`, `export interface`, or `export function`.",
        ),
      inputSchema: z
        .array(z.object({ name: z.string(), type: z.string(), required: z.boolean().optional(), isArray: z.boolean().optional() }))
        .optional()
        .describe("Optional replacement inputSchema; omit to preserve existing inputSchema."),
      returnSchema: z
        .array(z.object({ name: z.string(), type: z.string(), required: z.boolean().optional(), isArray: z.boolean().optional() }))
        .optional()
        .describe("Optional replacement returnSchema; omit to preserve existing returnSchema."),
      isAsync: z.boolean().optional().describe("Optional replacement isAsync flag; omit to preserve existing."),
      packageImports: z
        .array(transformerPackageImportInputSchema)
        .optional()
        .describe("Optional replacement packageImports; omit to preserve existing."),
      customDependencies: z
        .array(nodeDependencyItemInputSchema)
        .optional()
        .describe("Optional additional npm dependencies; omit to preserve existing."),
      testCases: z
        .array(
          z.object({
            id: z.string().optional(),
            label: z.string(),
            inputs: z.record(z.unknown()).optional().default({}),
            expectedOutput: z.unknown().optional(),
            expectedPattern: z.string().optional(),
          }),
        )
        .optional()
        .describe("Optional replacement testCases; omit to preserve existing."),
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
