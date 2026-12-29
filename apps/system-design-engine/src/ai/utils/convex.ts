import { ConvexHttpClient } from "convex/browser";
import { createAuthenticatedConvexClient } from "../../lib/convexClient";
import { logger } from "@workspace/logger";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import {
  generateCanvasId,
  isBackendNode,
  type LangGraphBundleRecord,
  type TransformerTestCase,
} from "@workspace/canvas";
import { toSyncLangGraphStudioArgs } from "@workspace/backend/canvas/langgraphSyncPayload";
import {
  getAuthoritativeEdgeDataSchema,
  getAuthoritativeEndpointSchema,
  getAuthoritativeNodeSchema,
  isKnownConvexOrCanvasNodeType,
} from "../tools/convexSchemaAdapter";
import {
  sanitizeEndpointDataForConvex,
  stripLegacyUnsupportedConvexFields,
} from "../tools/pipeline-steps/inputNormalization";

let fractionalSeq = 0;

export function nextFractionalIndex(): string {
  fractionalSeq += 1;
  return `a0${Date.now().toString(36)}${fractionalSeq.toString(36).padStart(4, "0")}`;
}

export function getConvexClient(state: { convexUrl?: string; token?: string }) {
  if (!state?.convexUrl) {
    throw new Error("Convex URL is missing from agent state.");
  }
  return createAuthenticatedConvexClient(state.convexUrl, state.token);
}

function logConvexMutationBody(op: string, body: Record<string, unknown>): void {
  try {
    logger.info(`[convex:${op}] body=${JSON.stringify(body)}`);
  } catch {
    logger.info(`[convex:${op}] body=<unserializable>`);
  }
}

export function isOpaqueConvexServerError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /Server Error/i.test(msg);
}

export function formatConvexMutationError(
  op: string,
  err: unknown,
  context: Record<string, unknown>,
  diagnosticDetail?: string,
): Error {
  const rawMsg = err instanceof Error ? err.message : String(err);
  const errData =
    err && typeof err === "object" && "data" in err
      ? (err as { data?: unknown }).data
      : undefined;

  let dataSummary = "";
  if (typeof errData === "string" && errData.trim()) {
    dataSummary = errData.trim();
  } else if (errData && typeof errData === "object") {
    const rec = errData as Record<string, unknown>;
    const code = typeof rec.code === "string" ? rec.code : "";
    const message = typeof rec.message === "string" ? rec.message : "";
    dataSummary = [code, message].filter(Boolean).join(": ") || JSON.stringify(rec);
  }

  const ctxLabel = Object.entries(context)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `${k}=${String(v)}`)
    .join(", ");

  const parts = [`Convex ${op} failed${ctxLabel ? ` (${ctxLabel})` : ""}:`];
  if (dataSummary) {
    parts.push(dataSummary);
  } else {
    parts.push(rawMsg.replace(/\s+/g, " ").trim());
  }
  if (diagnosticDetail) {
    parts.push(diagnosticDetail);
  } else if (isOpaqueConvexServerError(err) && !dataSummary) {
    parts.push(
      "(Convex backend rejected the mutation payload or threw an internal error; check argument validator fields and backend logs for this Request ID)",
    );
  }

  const fullMessage = parts.join(" ");
  logger.error(`[convex:${op}] ${fullMessage}`);

  // Prevent giant Convex `.data` schema-mismatch dumps from bloating LLM tool error context.
  const MAX_RETURNED_CONVEX_ERROR_CHARS = 750;
  let conciseMessage = fullMessage;
  if (conciseMessage.length > MAX_RETURNED_CONVEX_ERROR_CHARS) {
    const valueIdx = conciseMessage.indexOf(" Value: ");
    if (valueIdx !== -1 && valueIdx < MAX_RETURNED_CONVEX_ERROR_CHARS - 80) {
      const remaining = MAX_RETURNED_CONVEX_ERROR_CHARS - valueIdx;
      conciseMessage = `${conciseMessage.slice(0, valueIdx)}${conciseMessage.slice(valueIdx, valueIdx + remaining)}... [truncated]`;
    } else {
      conciseMessage = `${conciseMessage.slice(0, MAX_RETURNED_CONVEX_ERROR_CHARS)}... [truncated]`;
    }
  }
  return new Error(conciseMessage);
}

async function runConvexMutation(
  op: string,
  fn: () => Promise<unknown>,
  context: Record<string, unknown>,
  buildDiagnostic?: () => string | undefined,
) {
  try {
    return await fn();
  } catch (err) {
    throw formatConvexMutationError(op, err, context, buildDiagnostic?.());
  }
}

export async function convexUpsertNode(
  convex: ConvexHttpClient,
  projectId: string,
  nodeId: string,
  type: string,
  position: { x: number; y: number },
  data: Record<string, unknown>,
  fractionalIndex?: string,
) {
  if (!isBackendNode(type) && !isKnownConvexOrCanvasNodeType(type)) {
    throw new Error(`Invalid backend node type "${type}" for node "${nodeId}".`);
  }
  const schema = getAuthoritativeNodeSchema(type);
  if (schema) {
    const parsed = schema.safeParse(data);
    if (!parsed.success) {
      const details = parsed.error.issues
        .slice(0, 4)
        .map((iss) => `${iss.path.join(".") || "data"}: ${iss.message}`)
        .join("; ");
      throw new Error(`Invalid ${type} node data for "${nodeId}": ${details}`);
    }
  }
  const body = {
    projectId: projectId as Id<"projects">,
    nodeId,
    type,
    position,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    data: data as any,
    fractionalIndex: fractionalIndex || nextFractionalIndex(),
  };
  logConvexMutationBody("upsertBackendNode", body);
  await runConvexMutation(
    "upsertBackendNode",
    () => convex.mutation(api.canvas.upsertBackendNode, body),
    { nodeId, type },
  );
}

export async function convexPatchNodeData(
  convex: ConvexHttpClient,
  projectId: string,
  nodeId: string,
  dataPatch: Record<string, unknown>,
) {
  const body = {
    projectId: projectId as Id<"projects">,
    nodeId,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    patch: dataPatch as any,
  };
  logConvexMutationBody("patchNodeData", body);
  await runConvexMutation(
    "patchNodeData",
    () => convex.mutation(api.canvas.patchNodeData, body),
    { nodeId, patchKeys: Object.keys(dataPatch).join(",") },
  );
}

export async function convexSyncLangGraphStudio(
  convex: ConvexHttpClient,
  projectId: string,
  bundle: LangGraphBundleRecord,
) {
  const args = toSyncLangGraphStudioArgs(projectId as Id<"projects">, bundle);
  await runConvexMutation(
    "syncLangGraphStudioState",
    () => convex.mutation(api.langgraph.syncLangGraphStudioState, args),
    { nodeId: bundle.nodeId },
  );
}

export async function convexRemoveNode(
  convex: ConvexHttpClient,
  projectId: string,
  nodeId: string,
) {
  await runConvexMutation(
    "removeBackendNode",
    () =>
      convex.mutation(api.canvas.removeBackendNode, {
        projectId: projectId as Id<"projects">,
        nodeId,
      }),
    { nodeId },
  );
}

export async function fetchTransformerTestCases(
  convex: ConvexHttpClient,
  projectId: string,
  nodeId: string,
): Promise<TransformerTestCase[]> {
  return await convex.query(api.canvas.getTransformerTestCases, {
    projectId: projectId as Id<"projects">,
    nodeId,
  });
}

export async function syncTransformerTestCases(
  convex: ConvexHttpClient,
  projectId: string,
  nodeId: string,
  testCases: Array<{
    id?: string;
    label: string;
    inputs?: Record<string, unknown>;
    expectedOutput?: unknown;
    expectedPattern?: string;
    lastOutput?: unknown;
    lastError?: string;
    lastRunAt?: string;
  }>,
  options?: { replace?: boolean },
): Promise<TransformerTestCase[]> {
  const normalized: TransformerTestCase[] = testCases.map((tc) => ({
    id: tc.id?.trim() || generateCanvasId("tc"),
    label: tc.label,
    inputs: tc.inputs ?? {},
    ...(tc.expectedOutput !== undefined ? { expectedOutput: tc.expectedOutput } : {}),
    ...(tc.expectedPattern !== undefined ? { expectedPattern: tc.expectedPattern } : {}),
    ...(tc.lastOutput !== undefined ? { lastOutput: tc.lastOutput } : {}),
    ...(tc.lastError !== undefined ? { lastError: tc.lastError } : {}),
    ...(tc.lastRunAt !== undefined ? { lastRunAt: tc.lastRunAt } : {}),
  }));

  if (options?.replace) {
    const existing = await fetchTransformerTestCases(convex, projectId, nodeId);
    const keepIds = new Set(normalized.map((tc) => tc.id));
    for (const oldTc of existing) {
      if (!keepIds.has(oldTc.id)) {
        await runConvexMutation(
          "removeTransformerTestCase",
          () =>
            convex.mutation(api.canvas.removeTransformerTestCase, {
              projectId: projectId as Id<"projects">,
              testCaseId: oldTc.id,
            }),
          { nodeId, testCaseId: oldTc.id },
        );
      }
    }
  }

  for (const tc of normalized) {
    await runConvexMutation(
      "upsertTransformerTestCase",
      () =>
        convex.mutation(api.canvas.upsertTransformerTestCase, {
          projectId: projectId as Id<"projects">,
          nodeId,
          testCaseId: tc.id,
          data: tc,
        }),
      { nodeId, testCaseId: tc.id },
    );
  }

  return normalized;
}

export async function convexUpsertEdge(
  convex: ConvexHttpClient,
  projectId: string,
  edge: {
    edgeId: string;
    source: string;
    target: string;
    type: string;
    sourceHandle?: string;
    targetHandle?: string;
    data?: Record<string, unknown>;
    label?: string;
    fractionalIndex?: string;
  },
) {
  const mergedData =
    edge.label && (!edge.data || edge.data.label === undefined)
      ? { ...(edge.data || {}), label: edge.label }
      : edge.data;
  if (mergedData !== undefined) {
    const parsedEdgeData = getAuthoritativeEdgeDataSchema().safeParse(mergedData);
    if (!parsedEdgeData.success) {
      const details = parsedEdgeData.error.issues
        .slice(0, 4)
        .map((iss) => `${iss.path.join(".") || "data"}: ${iss.message}`)
        .join("; ");
      throw new Error(
        `Invalid edge data for "${edge.edgeId}" (${edge.source} -> ${edge.target}): ${details}`,
      );
    }
  }
  const body = {
    projectId: projectId as Id<"projects">,
    edgeId: edge.edgeId,
    source: edge.source,
    target: edge.target,
    type: edge.type,
    sourceHandle: edge.sourceHandle,
    targetHandle: edge.targetHandle,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    data: mergedData as any,
    fractionalIndex: edge.fractionalIndex || nextFractionalIndex(),
  };
  logConvexMutationBody("upsertBackendEdge", body);
  await runConvexMutation(
    "upsertBackendEdge",
    () => convex.mutation(api.canvas.upsertBackendEdge, body),
    { edgeId: edge.edgeId, source: edge.source, target: edge.target, type: edge.type },
  );
}

export async function convexRemoveEdge(
  convex: ConvexHttpClient,
  projectId: string,
  edgeId: string,
) {
  await runConvexMutation(
    "removeBackendEdge",
    () =>
      convex.mutation(api.canvas.removeBackendEdge, {
        projectId: projectId as Id<"projects">,
        edgeId,
      }),
    { edgeId },
  );
}

function diagnoseEndpointSchemaIssues(data: Record<string, unknown>): string | undefined {
  const parsed = getAuthoritativeEndpointSchema().safeParse(data);
  if (parsed.success) return undefined;
  const issues = parsed.error.issues
    .slice(0, 4)
    .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
    .join("; ");
  return issues ? `Schema validation mismatch -> ${issues}` : undefined;
}

export async function convexUpsertEndpoint(
  convex: ConvexHttpClient,
  projectId: string,
  nodeId: string,
  endpointId: string,
  data: Record<string, unknown>,
) {
  const sanitizedData = sanitizeEndpointDataForConvex(data);
  const body = {
    projectId: projectId as Id<"projects">,
    nodeId,
    endpointId,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    data: sanitizedData as any,
  };
  logConvexMutationBody("upsertBackendEndpoint", body);
  try {
    await convex.mutation(api.canvas.upsertBackendEndpoint, body);
  } catch (err) {
    if (isOpaqueConvexServerError(err)) {
      const legacyCompatible = stripLegacyUnsupportedConvexFields(sanitizedData);
      if (JSON.stringify(legacyCompatible) !== JSON.stringify(sanitizedData)) {
        logger.warn(
          `[convex:upsertBackendEndpoint] Retrying endpoint=${endpointId} without newer optional pipelineStep fields after opaque Convex Server Error`,
        );
        try {
          await convex.mutation(api.canvas.upsertBackendEndpoint, {
            ...body,
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            data: legacyCompatible as any,
          });
          return;
        } catch (retryErr) {
          throw formatConvexMutationError(
            "upsertBackendEndpoint",
            retryErr,
            {
              nodeId,
              endpointId,
              route: `${String(sanitizedData.type || "")} ${String(sanitizedData.name || "")}`.trim(),
            },
            diagnoseEndpointSchemaIssues(sanitizedData),
          );
        }
      }
    }
    throw formatConvexMutationError(
      "upsertBackendEndpoint",
      err,
      {
        nodeId,
        endpointId,
        route: `${String(sanitizedData.type || "")} ${String(sanitizedData.name || "")}`.trim(),
      },
      diagnoseEndpointSchemaIssues(sanitizedData),
    );
  }
}

export async function convexUpsertEvent(
  convex: ConvexHttpClient,
  projectId: string,
  nodeId: string,
  eventId: string,
  variant: "publish" | "consume",
  data: Record<string, unknown>,
) {
  const body = {
    projectId: projectId as Id<"projects">,
    nodeId,
    eventId,
    variant,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    data: data as any,
  };
  logConvexMutationBody("upsertBackendEvent", body);
  await runConvexMutation(
    "upsertBackendEvent",
    () => convex.mutation(api.canvas.upsertBackendEvent, body),
    { nodeId, eventId, variant },
  );
}
