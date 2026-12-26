import { ConvexHttpClient } from "convex/browser";
import { createAuthenticatedConvexClient } from "../lib/convexClient";
import { logger } from "@workspace/logger";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import {
  DEFAULT_AUTH_FRAMEWORK,
  DEFAULT_BETTER_AUTH_VERSION,
  canUseHookInScope,
  flattenAllPipelineSteps,
  generateCanvasId,
  getEmailTemplateOutHandle,
  getEndpointPipelineValidationIssues,
  getHookInHandle,
  getHookOutHandle,
  getNodePipelineValidationIssues,
  getSectionHookInHandle,
  getSectionStateInHandle,
  getStateStoreFieldInHandle,
  getStateStoreFieldOutHandle,
  getStepValidationIssues,
  getWebPageActionInHandle,
  getWebPageActionOutHandle,
  isBackendNode,
  resolveEffectiveShareMode,
  toPascalCase,
  toVarName,
  WEBSOCKET_HANDLE_PREFIXES,
  WEBSOCKET_SECTION_METADATA,
  type BackendEdgeType,
  type BackendNodeData,
  type BackendNodeType,
  type CanvasAuthNodeData,
  type CanvasElements,
  type CanvasEntityNodeData,
  type CanvasTransformerNodeData,
  type CanvasWebAppNodeData,
  type Endpoint,
  type EdgeData,
  type IdentityProviderWithNode,
  type Parameter,
  type PipelineStepDraft,
  type RawEdgeRecord,
  type RawEndpointRecord,
  type RawEventRecord,
  type RawNodeRecord,
  type RawTestCaseRecord,
  type TransformerTestCase,
} from "@workspace/canvas";
import {
  getAuthoritativeEdgeDataSchema,
  getAuthoritativeEndpointSchema,
  getAuthoritativeNodeSchema,
  isKnownConvexOrCanvasNodeType,
} from "./tools/convexSchemaAdapter";
import { buildGraph } from "../graph/engine/builder";
import { resolveHandleLabel } from "../graph/engine/formatters";
import type { TargetedCanvasElementsInput } from "@workspace/types";
import {
  findUnmappedDbOperationArgs,
  getAvailableEntityDbOperations,
} from "./tools/dbOperationBindings";
import {
  sanitizeEndpointDataForConvex,
  stripLegacyUnsupportedConvexFields,
} from "./tools/pipeline-steps/inputNormalization";
import { encodeToon } from "./toon";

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

export type CanvasNodeDataRecord = Omit<
  BackendNodeData,
  "authMode" | "dbType" | "framework" | "inputSchema" | "returnSchema"
> & {
  authMode?: CanvasWebAppNodeData["authMode"] | CanvasAuthNodeData["authMode"];
  dbType?: CanvasEntityNodeData["dbType"] | "nosql";
  framework?: CanvasAuthNodeData["framework"] | string;
  inputSchema?: Array<
    | Parameter
    | {
        id?: string;
        name: string;
        type: string;
        required?: boolean;
        isArray?: boolean;
        description?: string;
      }
  >;
  returnSchema?: Array<
    | Parameter
    | {
        id?: string;
        name: string;
        type: string;
        required?: boolean;
        isArray?: boolean;
        description?: string;
      }
  >;
} & Record<string, unknown>;

export interface FetchedCanvasNode extends Omit<RawNodeRecord, "type" | "data"> {
  nodeId: string;
  type: BackendNodeType | (string & {});
  position: { x: number; y: number };
  data?: CanvasNodeDataRecord;
}

export interface FetchedCanvasEdge
  extends Omit<RawEdgeRecord, "type" | "sourceHandle" | "targetHandle" | "data"> {
  edgeId: string;
  source: string;
  target: string;
  type: BackendEdgeType | (string & {});
  sourceHandle?: string;
  targetHandle?: string;
  data?: EdgeData & Record<string, unknown>;
}

export type CanvasSnapshotEndpointRecord =
  | RawEndpointRecord
  | (Omit<Partial<RawEndpointRecord>, "pipelineSteps" | "publishedEvents"> & {
      id: string;
      nodeId: string;
      name: string;
      type: string;
      pipelineSteps?: Array<
        | PipelineStepDraft
        | (Omit<
            Partial<PipelineStepDraft>,
            "type" | "langGraphMessagesConfig" | "inputBindings" | "functionRef"
          > & {
            name: string;
            type: string;
            inputBindings?: Array<{
              argName: string;
              source: { kind: string; [k: string]: unknown };
            }>;
            functionRef?: { name?: string; importPath?: string; [k: string]: unknown };
            langGraphMessagesConfig?: Record<string, unknown>;
            [key: string]: unknown;
          })
      >;
      publishedEvents?: Array<Record<string, unknown>>;
      [key: string]: unknown;
    });

export type CanvasSnapshotTestCaseRecord = (RawTestCaseRecord | (Partial<RawTestCaseRecord> & { id: string })) & {
  label?: string;
  targetRouteId?: string;
  initialState?: Record<string, unknown>;
  expectedState?: Record<string, unknown>;
  expectedPath?: string[];
  lastError?: string;
};

export interface FetchedCanvasElements {
  rawNodes: FetchedCanvasNode[];
  rawEdges: FetchedCanvasEdge[];
  endpoints: Array<CanvasSnapshotEndpointRecord & Record<string, unknown>>;
  events: Array<RawEventRecord & Record<string, unknown>>;
  identityProviders: Array<IdentityProviderWithNode & Record<string, unknown>>;
  testCases: CanvasSnapshotTestCaseRecord[];
}

export async function fetchCanvasElements(
  convex: ConvexHttpClient,
  projectId: string,
): Promise<FetchedCanvasElements> {
  const elements = await convex.query(api.canvas.getBackendElements, {
    projectId: projectId as Id<"projects">,
    view: "all",
  });
  return {
    rawNodes: (elements.nodes || []) as FetchedCanvasNode[],
    rawEdges: (elements.edges || []) as FetchedCanvasEdge[],
    endpoints: (elements.endpoints || []) as FetchedCanvasElements["endpoints"],
    events: (elements.events || []) as FetchedCanvasElements["events"],
    identityProviders: (elements.identityProviders || []) as FetchedCanvasElements["identityProviders"],
    testCases: (elements.testCases || []) as CanvasSnapshotTestCaseRecord[],
  };
}

export async function fetchCanvasRevision(
  convex: ConvexHttpClient,
  projectId: string,
): Promise<number | null> {
  if (typeof convex?.query !== "function") {
    return null;
  }
  try {
    const res = await convex.query(api.canvas.getCanvasRevision, {
      projectId: projectId as Id<"projects">,
    });
    return typeof res?.revision === "number" ? res.revision : null;
  } catch {
    return null;
  }
}

export interface FreshCanvasSnapshotResult {
  snapshot?: FetchedCanvasElements;
  revision?: number;
  refreshed: boolean;
}
export async function fetchTargetedCanvasElements(
  convex: ConvexHttpClient,
  projectId: string,
  input: TargetedCanvasElementsInput,
): Promise<FetchedCanvasElements> {
  const elements = await convex.query(api.canvas.getTargetedBackendElements, {
    projectId: projectId as Id<"projects">,
    ...input,
  });
  return {
    rawNodes: (elements.nodes || []) as FetchedCanvasNode[],
    rawEdges: (elements.edges || []) as FetchedCanvasEdge[],
    endpoints: (elements.endpoints || []) as FetchedCanvasElements["endpoints"],
    events: (elements.events || []) as FetchedCanvasElements["events"],
    identityProviders: (elements.identityProviders || []) as FetchedCanvasElements["identityProviders"],
    testCases: (elements.testCases || []) as CanvasSnapshotTestCaseRecord[],
  };
}

export function renderCompiledTransformerPreview(
  data: CanvasTransformerNodeData | BackendNodeData | CanvasNodeDataRecord,
  label: string,
): string {
  const fnName = toVarName(String(data.functionName || label || "transform")) || "transform";
  const pascal = toPascalCase(fnName) || "Transform";
  const inputTypeName = `${pascal}Input`;
  const outputTypeName = `${pascal}Output`;

  const packageImports = Array.isArray(data.packageImports) ? data.packageImports : [];

  const importsStr = packageImports
    .map((item) => {
      const pkg = item?.packageName?.trim();
      if (!pkg) return "";
      const typePrefix = item.isTypeOnly ? "type " : "";
      if (item.namespaceImport) {
        const ns = item.namespaceImport.replace(/^\*\s+as\s+/, "").trim();
        return `import ${typePrefix}* as ${ns || "_"} from "${pkg}";`;
      }
      const parts: string[] = [];
      if (item.defaultImport?.trim()) {
        parts.push(item.defaultImport.trim());
      }
      const named = (item.namedImports || []).map((s) => s.trim()).filter(Boolean);
      if (named.length > 0) {
        parts.push(`{ ${named.join(", ")} }`);
      }
      if (parts.length === 0) {
        return `import "${pkg}";`;
      }
      return `import ${typePrefix}${parts.join(", ")} from "${pkg}";`;
    })
    .filter(Boolean)
    .join("\n");

  const inputSchema = Array.isArray(data.inputSchema) ? data.inputSchema : [];
  const validInputs = inputSchema.filter((f) => Boolean(f?.name?.trim()));
  const inputParamNames = validInputs.map((f) => f.name.trim());

  const formatFieldType = (f: { type?: string; isArray?: boolean }) => {
    const base = f.type?.trim() || "string";
    return f.isArray && !base.endsWith("[]") ? `${base}[]` : base;
  };

  const inputInterface =
    validInputs.length > 0
      ? `export interface ${inputTypeName} {\n${validInputs
          .map(
            (f) =>
              `  ${f.name.trim()}${f.required === false ? "?" : ""}: ${formatFieldType(f)};`,
          )
          .join("\n")}\n}\n\n`
      : "";

  const returnSchema = Array.isArray(data.returnSchema) ? data.returnSchema : [];
  const validReturns = returnSchema.filter((f) => Boolean(f?.name?.trim()));
  const outputFields =
    validReturns.length > 0
      ? validReturns
          .map(
            (f) =>
              `  ${f.name.trim()}${f.required === false ? "?" : ""}: ${formatFieldType(f)};`,
          )
          .join("\n")
      : "  [key: string]: string | number | boolean | null;";
  const outputInterface = `export interface ${outputTypeName} {\n${outputFields}\n}\n\n`;

  const isAsync = Boolean(data.isAsync);
  const asyncKw = isAsync ? "async " : "";
  const returnTypeAnnotation = isAsync ? `Promise<${outputTypeName}>` : outputTypeName;
  const paramSignature =
    inputParamNames.length > 0 ? `{ ${inputParamNames.join(", ")} }: ${inputTypeName}` : "";

  const rawCode = typeof data.code === "string" ? data.code.trim() : "";
  const rawPrompt = typeof data.prompt === "string" ? data.prompt.trim() : "";
  const body = rawCode
    ? rawCode
        .split("\n")
        .map((l) => `  ${l}`)
        .join("\n")
    : rawPrompt
      ? `  // TODO: Implement transformation\n  // Description: ${rawPrompt}`
      : `  // [no implementation provided]`;

  const importsPrefix = importsStr ? `${importsStr}\n\n` : "";
  return `${importsPrefix}${inputInterface}${outputInterface}export ${asyncKw}function ${fnName}(${paramSignature}): ${returnTypeAnnotation} {\n${body}\n}`;
}

export interface FormatCanvasStateOptions {
  detail?: "full" | "topology";
  includeToon?: boolean;
  /** Optional associated neighbor nodes used only for edge connectivity/label resolution without expanding them into the node list. */
  connectedNodes?: ReadonlyArray<{
    id?: string;
    nodeId?: string;
    type?: string;
    data?: CanvasNodeDataRecord | Record<string, unknown>;
  }>;
  /** Optional incident edges used only for connectivity resolution without expanding the displayed edge list. */
  connectedEdges?: ReadonlyArray<{
    source?: string;
    target?: string;
  }>;
  /** Suppress false-positive disconnection errors when formatting a partial subgraph whose edges were omitted. */
  omitDisconnectedDiagnostics?: boolean;
}

export function formatSnapshotCanvasState(
  snapshot: Awaited<ReturnType<typeof fetchCanvasElements>>,
  options?: FormatCanvasStateOptions,
): string {
  return formatCanvasState(
    {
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
      })),
      endpoints: snapshot.endpoints,
      events: snapshot.events,
      identityProviders: snapshot.identityProviders,
      testCases: snapshot.testCases,
    },
    options,
  );
}

export function formatSnapshotTopologyState(
  snapshot: Awaited<ReturnType<typeof fetchCanvasElements>>,
): string {
  return formatSnapshotCanvasState(snapshot, {
    detail: "topology",
    includeToon: false,
  });
}

/**
 * Strips redundant raw JSON / compiled code / TOON dumps from an already-formatted
 * canvas text string when no structured snapshot is available (e.g. unit tests).
 */
export function compactCanvasTextToTopology(rawCanvasText: string): string {
  if (!rawCanvasText) return "";
  return rawCanvasText
    .replace(/\n*### FULL CANVAS DATA \(TOON\)[\s\S]*$/m, "")
    .replace(/\n  compiledCode:\n```[\s\S]*?\n```/g, "")
    .replace(/\n  data: \{[^\n]*\}/g, "")
    .trim();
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
      throw new Error(
        `Invalid ${type} node data for "${nodeId}": ${details}`,
      );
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

export interface ToolCallLogArgs {
  label?: string;
  type?: string;
  source?: string;
  target?: string;
  sourceNodeId?: string;
  targetNodeId?: string;
  sourceHandle?: string;
  targetHandle?: string;
  storeName?: string;
  route?: string;
  method?: string;
  name?: string;
  actionName?: string;
  buttonLabel?: string;
  edgeId?: string;
  nodeId?: string;
  endpointId?: string;
  functionName?: string;
  databaseNodeId?: string;
  databaseLabel?: string;
  dbEngine?: string;
  entities?: Array<{ label?: string; tableName?: string }>;
  instanceLabel?: string;
  schemaLabel?: string;
  appName?: string;
  pages?: Array<{ route?: string; label?: string }>;
  zoneId?: string;
  hookId?: string;
  hookName?: string;
  storageName?: string;
  storageEngine?: string;
  storageProvider?: string;
  entityNodeId?: string;
  tableName?: string;
  operation?: string | { name?: string };
  operations?: Array<{ name?: string }>;
  redisSchemaNodeId?: string;
  collectionEntityId?: string;
  targetPageId?: string;
  action?: string;
  actionId?: string;
  newActionName?: string;
  componentId?: string;
  componentName?: string;
  componentType?: string;
  webPageNodeId?: string;
  webAppNodeId?: string;
  mode?: string;
  parentFrameId?: string;
  zone?: string;
  topics?: Array<{ name?: string }>;
  intent?: string;
  nodeIds?: string[];
  endpointRefs?: Array<{ nodeId?: string; endpointId?: string }>;
  eventRefs?: Array<{ nodeId?: string; eventId?: string }>;
  testCaseIds?: string[];
  identityProviderRefs?: Array<{ nodeId?: string; providerId?: string }>;
  startNodeId?: string;
  search?: string;
  types?: string[];
  endpointIds?: string[];
}

const LEADING_INSPECT_VERB_RE =
  /^(?:inspect(?:ing)?|analyze|analyzing|check(?:ing)?|fetch(?:ing)?|look\s+up|view(?:ing)?)\s+/i;

function resolveNodeLabel(
  nodeId: string | undefined,
  nodeLabelLookup?: ReadonlyMap<string, string>,
): string {
  if (!nodeId) return "";
  const resolved = nodeLabelLookup?.get(nodeId)?.trim();
  return resolved || nodeId;
}

function formatInspectGraphLog(
  safeArgs: ToolCallLogArgs,
  nodeLabelLookup?: ReadonlyMap<string, string>,
): string {
  const targets: string[] = [];
  const seen = new Set<string>();
  const pushTarget = (value: string) => {
    const clean = value.trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    targets.push(clean);
  };

  if (Array.isArray(safeArgs.nodeIds)) {
    for (const id of safeArgs.nodeIds) {
      if (typeof id === "string" && id.trim()) {
        pushTarget(resolveNodeLabel(id.trim(), nodeLabelLookup));
      }
    }
  }
  if (Array.isArray(safeArgs.endpointRefs)) {
    for (const ref of safeArgs.endpointRefs) {
      if (ref?.nodeId && ref?.endpointId) {
        pushTarget(
          `${resolveNodeLabel(ref.nodeId, nodeLabelLookup)}:${ref.endpointId}`,
        );
      }
    }
  }
  if (Array.isArray(safeArgs.eventRefs)) {
    for (const ref of safeArgs.eventRefs) {
      if (ref?.nodeId && ref?.eventId) {
        pushTarget(
          `${resolveNodeLabel(ref.nodeId, nodeLabelLookup)}:${ref.eventId}`,
        );
      }
    }
  }
  if (Array.isArray(safeArgs.identityProviderRefs)) {
    for (const ref of safeArgs.identityProviderRefs) {
      if (ref?.nodeId && ref?.providerId) {
        pushTarget(
          `${resolveNodeLabel(ref.nodeId, nodeLabelLookup)}:${ref.providerId}`,
        );
      }
    }
  }
  if (Array.isArray(safeArgs.testCaseIds)) {
    for (const id of safeArgs.testCaseIds) {
      if (typeof id === "string" && id.trim()) {
        pushTarget(`test:${id.trim()}`);
      }
    }
  }

  if (targets.length > 0) {
    const shown = targets.slice(0, 3);
    const remaining = targets.length - shown.length;
    return `Inspecting ${shown.join(", ")}${remaining > 0 ? ` (+${remaining} more)` : ""}`;
  }

  if (typeof safeArgs.intent === "string" && safeArgs.intent.trim()) {
    const cleaned = safeArgs.intent
      .trim()
      .replace(LEADING_INSPECT_VERB_RE, "")
      .trim();
    const subject = cleaned || safeArgs.intent.trim();
    return `Inspecting ${subject.length > 72 ? `${subject.slice(0, 72)}…` : subject}`;
  }

  return "Inspecting live canvas architecture";
}

export function formatToolCallLog(
  toolName: string,
  args: ToolCallLogArgs | undefined,
  nodeLabelLookup?: ReadonlyMap<string, string>,
): string {
  const safeArgs = args ?? {};
  switch (toolName) {
    case "inspect_canvas_graph":
      return formatInspectGraphLog(safeArgs, nodeLabelLookup);
    case "query_canvas_nodes": {
      const filters = [
        Array.isArray(safeArgs.types) && safeArgs.types.length > 0
          ? safeArgs.types.join(",")
          : "",
        safeArgs.search ? `"${safeArgs.search}"` : "",
        safeArgs.route ? `route:${safeArgs.route}` : "",
        safeArgs.zoneId ? `zone:${safeArgs.zoneId}` : "",
      ]
        .filter(Boolean)
        .join(" ");
      return filters ? `Querying canvas (${filters})` : "Querying canvas nodes";
    }
    case "get_node_details": {
      const ids = Array.isArray(safeArgs.nodeIds)
        ? safeArgs.nodeIds
            .map((id) => resolveNodeLabel(id, nodeLabelLookup))
            .filter(Boolean)
        : [];
      const epCount = Array.isArray(safeArgs.endpointIds)
        ? safeArgs.endpointIds.length
        : 0;
      if (ids.length > 0) {
        return `Inspecting details: ${ids.slice(0, 3).join(", ")}${ids.length > 3 ? ` (+${ids.length - 3} more)` : ""}`;
      }
      return epCount > 0
        ? `Inspecting ${epCount} endpoint(s)`
        : "Inspecting node details";
    }
    case "traverse_canvas_graph": {
      const start = safeArgs.startNodeId
        ? resolveNodeLabel(safeArgs.startNodeId, nodeLabelLookup)
        : "node";
      return `Traversing graph from ${start}`;
    }
    case "get_webpage_sections":
    case "get_webpage_hooks":
    case "get_webpage_actions":
    case "get_webpage_components":
    case "get_webpage_realtime": {
      const pageLabel = safeArgs.webPageNodeId
        ? resolveNodeLabel(safeArgs.webPageNodeId, nodeLabelLookup)
        : "page";
      const sliceName = toolName.replace("get_webpage_", "");
      return `Inspecting ${sliceName}: ${pageLabel}`;
    }
    case "upsert_database_and_entity": {
      const entityNames = Array.isArray(safeArgs.entities)
        ? safeArgs.entities
          .map((e) => e?.label || e?.tableName)
          .filter((v): v is string => Boolean(v))
        : [];
      const dbTarget =
        safeArgs.databaseLabel ||
        safeArgs.label ||
        safeArgs.name ||
        (safeArgs.dbEngine ? safeArgs.dbEngine.toUpperCase() : "") ||
        safeArgs.databaseNodeId ||
        "";
      if (dbTarget && entityNames.length > 0) {
        return `Schema DB/Entity: ${dbTarget} (${entityNames.join(", ")})`;
      }
      if (entityNames.length > 0) {
        return `Schema DB/Entity: ${entityNames.join(", ")}`;
      }
      return `Schema DB/Entity: ${dbTarget || "Database"}`;
    }
    case "upsert_entity_db_operation": {
      const opName =
        (typeof safeArgs.operation === "object"
          ? safeArgs.operation?.name
          : undefined) ||
        (Array.isArray(safeArgs.operations)
          ? safeArgs.operations
              .map((o) => o?.name)
              .filter(Boolean)
              .join(", ")
          : "");
      const target = safeArgs.tableName || safeArgs.entityNodeId || "Entity";
      return opName
        ? `DB Operation: ${target}.${opName}`
        : `DB Operation: ${target}`;
    }
    case "upsert_redis_instance_and_schema": {
      const target =
        safeArgs.schemaLabel ||
        safeArgs.instanceLabel ||
        safeArgs.label ||
        "Redis";
      return `Schema Redis: ${target}`;
    }
    case "design_web_app_and_pages": {
      const appName = safeArgs.appName || safeArgs.label || "WebApp";
      const pageCount = Array.isArray(safeArgs.pages) ? safeArgs.pages.length : 0;
      return pageCount > 0
        ? `WebApp & Pages: ${appName} (${pageCount} ${pageCount === 1 ? "page" : "pages"})`
        : `WebApp & Pages: ${appName}`;
    }
    case "upsert_web_app":
      return `WebApp: ${safeArgs.label || safeArgs.nodeId || "WebApp"}`;
    case "manage_web_app_zone":
      return `WebApp Zone: ${safeArgs.name || safeArgs.zoneId || safeArgs.label || "Zone"}`;
    case "upsert_web_page":
      return `WebPage: ${safeArgs.label || "Page"}${safeArgs.route ? ` (${safeArgs.route})` : ""}`;
    case "configure_web_page_realtime_and_cleanup":
      return `Page Realtime & Cleanup: ${safeArgs.webPageNodeId || "Page"}`;
    case "add_web_page_action":
      return `Page Action: ${safeArgs.buttonLabel || safeArgs.actionName || safeArgs.name || "Action"}`;
    case "remove_web_page_action":
      return `Remove Page Action: ${safeArgs.actionName || safeArgs.actionId || "Action"}`;
    case "remove_web_page_component":
      return `Remove UI Component: ${safeArgs.componentName || safeArgs.componentId || safeArgs.componentType || "Component"}`;
    case "rename_web_page_action": {
      const from = safeArgs.actionName || safeArgs.actionId || "Action";
      const to = safeArgs.newActionName || safeArgs.name || "";
      return to ? `Rename Page Action: ${from} → ${to}` : `Rename Page Action: ${from}`;
    }
    case "upsert_web_page_hook":
      return `Page Hook: ${safeArgs.name || safeArgs.hookName || "Hook"}`;
    case "remove_web_page_hook":
      return `Remove Page Hook: ${safeArgs.hookName || safeArgs.hookId || "Hook"}`;
    case "upsert_web_page_section":
      return `Page Section: ${safeArgs.name || safeArgs.label || "Section"}`;
    case "inspect_studio_tree":
      return `Inspect Studio: ${safeArgs.webPageNodeId || safeArgs.route || safeArgs.webAppNodeId || "Page"}`;
    case "upsert_studio_tree":
      return `Studio Tree: ${safeArgs.webPageNodeId || safeArgs.route || "Page"} (${safeArgs.mode || "replace_root"})`;
    case "mutate_studio_node": {
      const opLabel =
        typeof safeArgs.operation === "string"
          ? safeArgs.operation
          : safeArgs.operation?.name || "mutate";
      return `Studio ${opLabel}: ${safeArgs.targetNodeId || safeArgs.parentFrameId || "node"}`;
    }
    case "upsert_studio_theme_and_components":
      return `Studio Theme/Components: ${safeArgs.webAppNodeId || "WebApp"}`;
    case "configure_auth":
    case "upsert_auth_node":
      return `Auth Server: ${safeArgs.label || "BetterAuth"}`;
    case "upsert_payments_node":
      return `Payments Plugin: ${safeArgs.label || "Creem"}`;
    case "upsert_email_node":
      return `Email & Mailbox: ${safeArgs.label || "Resend"}`;
    case "upsert_state_store":
      return `State Store: ${safeArgs.storeName || safeArgs.label || "State Store"}`;
    case "upsert_browser_storage":
      return `Browser Storage: ${safeArgs.label || safeArgs.storageName || safeArgs.storageEngine || "Browser Storage"}`;
    case "upsert_custom_hook":
      return `Hook: ${safeArgs.label || safeArgs.hookName || safeArgs.name || "Hook"}`;
    case "upsert_page_ref":
      return `Page Ref: ${safeArgs.label || safeArgs.targetPageId || "Page Ref"}`;
    case "upsert_service":
      return `Service: ${safeArgs.label || safeArgs.nodeId || "Service"}`;
    case "upsert_service_endpoint": {
      const endpointLabel =
        [safeArgs.method, safeArgs.route].filter(Boolean).join(" ") ||
        safeArgs.name ||
        safeArgs.endpointId ||
        (safeArgs.intent ? safeArgs.intent.slice(0, 60) : "") ||
        "Endpoint";
      return `Endpoint: ${endpointLabel}`;
    }
    case "upsert_endpoint_pipeline_steps": {
      const endpointLabel =
        [safeArgs.method, safeArgs.route].filter(Boolean).join(" ") ||
        safeArgs.endpointId ||
        "Endpoint";
      return `Pipeline Steps: ${endpointLabel}`;
    }
    case "upsert_langgraph_invoke_step": {
      const endpointLabel =
        [safeArgs.method, safeArgs.route].filter(Boolean).join(" ") ||
        safeArgs.endpointId ||
        "Endpoint";
      const mode = safeArgs.action === "history" ? "history" : "invoke";
      return `LangGraph Step (${mode}): ${endpointLabel}`;
    }
    case "upsert_transformer":
      return `Transformer: ${safeArgs.functionName || safeArgs.label || "Transformer"}`;
    case "upsert_types_node":
      return `Types: ${safeArgs.label || safeArgs.nodeId || "Shared Types"}`;
    case "upsert_db_ref":
      return `DB Table Ref: ${safeArgs.label || safeArgs.entityNodeId || "Table Ref"}`;
    case "upsert_redis_cache_ref":
      return `Redis Cache Ref: ${safeArgs.label || safeArgs.redisSchemaNodeId || "Redis Cache"}`;
    case "upsert_vector_db_ref":
      return `Vector DB Ref: ${safeArgs.label || safeArgs.collectionEntityId || "Vector DB"}`;
    case "upsert_storage_and_op_ref":
      return `Object Storage: ${safeArgs.label || safeArgs.storageProvider || "Storage"}`;
    case "upsert_kafka_and_events": {
      const topicNames = Array.isArray(safeArgs.topics)
        ? safeArgs.topics
          .map((t) => t?.name)
          .filter((v): v is string => Boolean(v))
          .join(", ")
        : "";
      return `Kafka / Events: ${safeArgs.label || topicNames || "Kafka"}`;
    }
    case "upsert_external_api":
      return `External API: ${safeArgs.label || safeArgs.functionName || "External API"}`;
    case "upsert_langgraph_agent":
      return `LangGraph Agent: ${safeArgs.label || "Agent"}`;
    case "upsert_langgraph_studio_graph":
      return `LangGraph Studio: ${safeArgs.nodeId || "Graph"}`;
    case "connect_graph_nodes": {
      const src = safeArgs.sourceNodeId || safeArgs.source || "";
      const tgt = safeArgs.targetNodeId || safeArgs.target || "";
      const srcHandle = safeArgs.sourceHandle || "";
      const tgtHandle = safeArgs.targetHandle || "";
      if (src && tgt) {
        const srcPart = srcHandle ? `${src} : ${srcHandle}` : src;
        const tgtPart = tgtHandle ? `${tgtHandle} : ${tgt}` : tgt;
        return `Wiring ${srcPart} -> ${tgtPart}`;
      }
      return safeArgs.intent ? `Wiring: ${safeArgs.intent.slice(0, 60)}` : "Wiring nodes";
    }
    case "delete_graph_edge":
      return safeArgs.edgeId ? `Removing edge ${safeArgs.edgeId}` : "Removing edge";
    case "patch_node_data": {
      const target = safeArgs.nodeId
        ? resolveNodeLabel(safeArgs.nodeId, nodeLabelLookup)
        : "";
      return target ? `Patching node ${target}` : "Patching node";
    }
    case "remove_graph_element": {
      const target = safeArgs.nodeId || safeArgs.edgeId;
      return target ? `Removing element ${target}` : "Removing element";
    }
    case "addNode":
      return `Adding node [${safeArgs.type || ""}] ${safeArgs.label || ""}`.trim();
    case "addEdge": {
      const src = safeArgs.source || "";
      const tgt = safeArgs.target || "";
      return src && tgt ? `Connecting ${src} -> ${tgt}` : "Connecting nodes";
    }
    default: {
      if (toolName === "connect_web_page_to_zone") {
        const page = safeArgs.webPageNodeId || "page";
        const zone = safeArgs.zone || "zone";
        return `Zone Wire: ${zone} -> ${page}`;
      }
      if (toolName.startsWith("connect_") && toolName.endsWith("_edge")) {
        const src = safeArgs.sourceNodeId || safeArgs.source || "";
        const tgt = safeArgs.targetNodeId || safeArgs.target || "";
        const srcHandle = safeArgs.sourceHandle || "";
        const tgtHandle = safeArgs.targetHandle || "";
        if (src && tgt) {
          const srcPart = srcHandle ? `${src} : ${srcHandle}` : src;
          const tgtPart = tgtHandle ? `${tgtHandle} : ${tgt}` : tgt;
          return `${toolName}: ${srcPart} -> ${tgtPart}`;
        }
      }
      return safeArgs.intent
        ? `${toolName}: ${safeArgs.intent.slice(0, 60)}`
        : `${toolName}`;
    }
  }
}

function extractSchemaDetailsFromRaw(raw: string): string {
  const lines = raw
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const prettyLines = lines
    .filter((l) => l.startsWith("✖") || l.startsWith("→"))
    .slice(0, 6);
  if (prettyLines.length > 0) {
    return prettyLines.join(" ");
  }

  const detailsMatch = raw.match(
    /Details:\s*([\s\S]*?)(?:\n\s*Please fix your mistakes\.|\n\s*Fix the exact validation issue|$)/i,
  );
  const detailsBody = detailsMatch?.[1]?.trim();
  if (!detailsBody) return "";

  if (detailsBody.startsWith("[")) {
    try {
      const parsedIssues = JSON.parse(detailsBody) as unknown;
      if (Array.isArray(parsedIssues)) {
        const formatted = parsedIssues
          .slice(0, 3)
          .map((item) => {
            if (!item || typeof item !== "object") return "";
            const rec = item as { message?: unknown; path?: unknown };
            const msg = typeof rec.message === "string" ? rec.message.trim() : "";
            const path = Array.isArray(rec.path)
              ? rec.path.map((p) => String(p)).join(".")
              : "";
            if (!msg && !path) return "";
            return path ? `✖ ${msg || "Invalid value"} → at ${path}` : `✖ ${msg}`;
          })
          .filter(Boolean);
        if (formatted.length > 0) {
          return formatted.join(" ");
        }
      }
    } catch {
      // Fall through to plain-text Details normalization
    }
  }

  return detailsBody.replace(/\s+/g, " ").trim();
}

/**
 * Summarizes a tool error payload (JSON `{ ok: false }`, LangChain Zod schema validation
 * errors, or plain-text errors) into a single concise line preserving field-level details.
 */
export function formatToolErrorSummary(
  raw: string,
  options?: { stripErrorPrefix?: boolean; maxLength?: number },
): string {
  const maxLength = options?.maxLength ?? 420;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const jsonMsg =
        typeof parsed.message === "string" && parsed.message.trim()
          ? parsed.message.trim()
          : typeof parsed.error === "string" && parsed.error.trim()
            ? parsed.error.trim()
            : "";
      if (jsonMsg) {
        return jsonMsg.replace(/\s+/g, " ").trim().slice(0, maxLength);
      }
    }
  } catch {
    // Non-JSON tool output
  }

  const lines = raw
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const rawFirstLine = lines[0] ?? "";
  const firstLine = options?.stripErrorPrefix
    ? rawFirstLine.replace(/^Error:\s*/i, "")
    : rawFirstLine;

  const schemaDetails = raw.includes("Received tool input did not match expected schema")
    ? extractSchemaDetailsFromRaw(raw)
    : "";
  const combined =
    schemaDetails && firstLine ? `${firstLine} (${schemaDetails})` : firstLine;

  return combined.replace(/\s+/g, " ").trim().slice(0, maxLength);
}

export type CanvasSnapshotNodeData = CanvasNodeDataRecord;

export interface CanvasSnapshotElements {
  nodes?: Array<
    Omit<RawNodeRecord, "type" | "data"> & {
      type?: BackendNodeType | (string & {});
      data?: CanvasNodeDataRecord | Record<string, unknown>;
      position?: { x: number; y: number };
      selected?: boolean;
      dragging?: boolean;
      measured?: { width?: number; height?: number };
    }
  >;
  edges?: Array<
    Omit<RawEdgeRecord, "type" | "sourceHandle" | "targetHandle" | "data"> & {
      source?: string;
      target?: string;
      type?: BackendEdgeType | (string & {});
      sourceHandle?: string | null;
      targetHandle?: string | null;
      label?: string;
      data?: EdgeData | Record<string, unknown>;
    }
  >;
  endpoints?: CanvasSnapshotEndpointRecord[];
  events?: Array<
    RawEventRecord | (Partial<RawEventRecord> & { id: string; nodeId: string; name?: string; variant?: "publish" | "consume" })
  >;
  identityProviders?: Array<
    IdentityProviderWithNode | { id?: string; nodeId?: string; name?: string; [key: string]: unknown }
  >;
  testCases?: CanvasSnapshotTestCaseRecord[];
}

function summarizeConditionNode(node: unknown): string[] {
  if (!node || typeof node !== "object") return [];
  const rec = node as Record<string, unknown>;
  if (rec.kind === "leaf" && rec.condition && typeof rec.condition === "object") {
    const c = rec.condition as Record<string, unknown>;
    const t = String(c.type || "");
    if (t === "auth") return [String(c.op || "signedIn")];
    if (t === "org") return [`org:${String(c.op || "required")}`];
    if (t === "access") return [`access:${String(c.op || "granted")}`];
    if (t === "orgRole" || t === "plan" || t === "subscriptionStatus") {
      const vals = Array.isArray(c.values) ? c.values.join("|") : "";
      return [`${t}(${vals})`];
    }
    if (t === "customClaim") {
      const key = String(c.key || "claim");
      const vals = Array.isArray(c.values)
        ? c.values.join("|")
        : c.value !== undefined
          ? String(c.value)
          : String(c.op || "");
      return [`${key}=${vals}`];
    }
    if (t === "serverGuard") return [`serverGuard:${String(c.entityLabel || c.entityNodeId || "")}`];
    return [t];
  }
  if (rec.kind === "group" && Array.isArray(rec.children)) {
    return rec.children.flatMap(summarizeConditionNode);
  }
  return [];
}

/**
 * Rich lossless GraphView + SchemaView snapshot serializer for LangGraph planning,
 * surgical multi-turn edits, and reflection verification.
 */
export function formatCanvasState(
  elements: CanvasSnapshotElements | null | undefined,
  options?: FormatCanvasStateOptions,
): string {
  const testCases = elements?.testCases || [];
  if (!elements?.nodes?.length && testCases.length === 0) {
    return "The canvas is currently EMPTY (0 nodes, 0 edges).";
  }

  const isTopology = options?.detail === "topology";
  const isFullDetail = options?.detail === "full";
  const includeToon = options?.includeToon === true;
  const lines: string[] = [];
  const detectedErrors: string[] = [];
  const rawNodes = elements?.nodes || [];
  const rawEdges = elements?.edges || [];
  const allKnownEdges: ReadonlyArray<{ source?: string; target?: string }> =
    options?.connectedEdges?.length
      ? [...rawEdges, ...options.connectedEdges]
      : rawEdges;
  const endpoints = elements?.endpoints || [];
  const events = elements?.events || [];

  const seenKnownNodeIds = new Set<string>();
  const allKnownNodes: Array<{
    id?: string;
    nodeId?: string;
    type?: string;
    data?: CanvasNodeDataRecord | Record<string, unknown>;
  }> = [];
  for (const n of [...rawNodes, ...(options?.connectedNodes ?? [])]) {
    const knownId = n.nodeId || n.id || "";
    if (!knownId || seenKnownNodeIds.has(knownId)) continue;
    seenKnownNodeIds.add(knownId);
    allKnownNodes.push(n);
  }

  const graphElements: CanvasElements = {
    nodes: allKnownNodes.map((n) => ({
      id: n.id,
      nodeId: n.nodeId,
      type: n.type as BackendNodeType | undefined,
      data: n.data as BackendNodeData | undefined,
    })),
    edges: rawEdges.map((e) => ({
      id: e.id,
      edgeId: e.edgeId,
      source: e.source ?? "",
      target: e.target ?? "",
      type: e.type as BackendEdgeType | undefined,
      sourceHandle: e.sourceHandle ?? null,
      targetHandle: e.targetHandle ?? null,
      data: e.data as EdgeData | undefined,
    })),
    endpoints: endpoints as RawEndpointRecord[],
    events: events as RawEventRecord[],
    testCases: testCases as RawTestCaseRecord[],
  };
  const graph = buildGraph(graphElements);

  lines.push(`### EXISTING CANVAS NODES (${rawNodes.length})`);
  for (const rawNode of rawNodes) {
    const nid = rawNode.nodeId || rawNode.id || "unknown";
    const type = rawNode.type || "unknown";
    const data = (rawNode.data || {}) as CanvasNodeDataRecord;
    const label = data.label || nid;
    const pos =
      !isTopology && rawNode.position
        ? ` (${Math.round(rawNode.position.x)}, ${Math.round(rawNode.position.y)})`
        : "";

    lines.push(
      isTopology
        ? `- **${label}** [id: \`${nid}\`, type: \`${type}\`]`
        : `\n- **${label}** [id: \`${nid}\`, type: \`${type}\`]${pos}`,
    );
    if (!isTopology && data.description) lines.push(`  desc: ${data.description}`);

    if (type === "webApp") {
      const connectedAuthEdge = allKnownEdges.find((e) => {
        if (e.source !== nid && e.target !== nid) return false;
        const otherId = e.source === nid ? e.target : e.source;
        const otherNode = allKnownNodes.find((kn) => (kn.nodeId || kn.id) === otherId);
        return otherNode?.type === "auth";
      });
      const connectedAuthId = connectedAuthEdge
        ? connectedAuthEdge.source === nid
          ? connectedAuthEdge.target
          : connectedAuthEdge.source
        : undefined;
      const effectiveAuthNodeId = data.authNodeId || connectedAuthId || "none";
      const connectedAuthNote = connectedAuthId ? `, authConnected=true` : "";
      lines.push(
        isTopology
          ? `  port=${data.port ?? "3000"}, authNodeId=${effectiveAuthNodeId}${connectedAuthNote}`
          : `  [WebAppNode - Next.js v16 Frontend] port=${data.port ?? "3000"}, slug=${data.appSlug ?? ""}, authNodeId=${effectiveAuthNodeId}${connectedAuthNote}, authMode=${data.authMode ?? "none"}`,
      );
      const zones = data.zones || [];
      if (zones.length > 0) {
        lines.push(
          isTopology
            ? `  zones: ${zones.map((z) => `${z.id}(handle="${z.handleId}", access=${z.accessType}${z.parentId ? `, parentId="${z.parentId}"` : ""})`).join("; ")}`
            : `  zones (wire to WebPage \`page-in\` via sourceNodeId=\`${nid}\`, sourceHandle=<handleId>): ${zones
                .map((z) => {
                  const condSummary = summarizeConditionNode(z.rule?.conditions);
                  const extras = [
                    z.name ? `name="${z.name}"` : "",
                    z.parentId ? `parentId="${z.parentId}"` : "",
                    z.protectionMode ? `mode=${z.protectionMode}` : "",
                    z.hasLayout ? "hasLayout" : "",
                    condSummary.length > 0 ? `rules=[${condSummary.join(" & ")}]` : "",
                  ]
                    .filter(Boolean)
                    .join(", ");
                  return `${z.id}(handle="${z.handleId}", access=${z.accessType}${extras ? `, ${extras}` : ""})`;
                })
                .join("; ")}`,
        );
      }
    } else if (type === "webPage") {
      const connectedWebAppEdge = allKnownEdges.find((e) => {
        const isTarget = e.target === nid;
        const isSource = e.source === nid;
        if (!isTarget && !isSource) return false;
        const otherId = isSource ? e.target : e.source;
        const otherNode = allKnownNodes.find((node) => (node.nodeId || node.id) === otherId);
        return otherNode?.type === "webApp";
      });
      const connectedWebAppId = connectedWebAppEdge
        ? connectedWebAppEdge.source === nid
          ? connectedWebAppEdge.target
          : connectedWebAppEdge.source
        : null;
      const isDisconnected = !connectedWebAppId;
      const suppressDisconnected = Boolean(options?.omitDisconnectedDiagnostics);
      if (isDisconnected && !suppressDisconnected) {
        detectedErrors.push(
          `WebPage "${label}" [id: \`${nid}\`, route: ${data.route ?? "/"}] is DISCONNECTED (not connected to any WebApp node — call \`connect_web_page_to_zone(webPageNodeId='${nid}', zone='<zoneId or handleId>')\` to connect it).`,
        );
      }
      const connectionLabel = !isDisconnected
        ? `connectedWebAppId=${connectedWebAppId}`
        : suppressDisconnected
          ? "connected=unknown (edges omitted)"
          : isTopology
            ? "connected=false (DISCONNECTED)"
            : "connected=false (DISCONNECTED: not connected to any WebApp node)";
      lines.push(
        isTopology
          ? `  route=${data.route ?? "/"}, isLayout=${Boolean(data.isLayout)}, zoneId=${data.zoneId ?? "none"}, access=${data.accessType ?? "public"}, ${connectionLabel}`
          : `  route=${data.route ?? "/"}, isLayout=${Boolean(data.isLayout)}, zoneId=${data.zoneId ?? "none"}, access=${data.accessType ?? "public"}, renderMode=${data.renderMode ?? "client"}, ${connectionLabel}`,
      );
      if (!isTopology) {
        lines.push(`  handles: target=\`page-in\``);
      }
      const pageLocalHooks = Array.isArray(data.localHooks) ? data.localHooks : [];
      if (!isTopology && pageLocalHooks.length > 0) {
        lines.push(
          `  localHooks: ${pageLocalHooks
            .map(
              (h) =>
                `${h.name}:${h.hookType || "useState"}(id="${h.id}"${h.valueType ? `, valueType="${h.valueType}"` : ""}${h.setterName ? `, setter="${h.setterName}"` : ""})`,
            )
            .join(", ")}`,
        );
      }
      const sections = data.sections || [];
      if (isTopology) {
        if (sections.length > 0) {
          lines.push(
            `  sections: ${sections
              .map((sec) => {
                const acts = (sec.actions || []).map((a) => `${a.name}:${a.event || "click"}`).join(",");
                const comps = (sec.componentBindings || [])
                  .map((c) => {
                    const compKind = c.componentType || c.name || "component";
                    const compLabel =
                      c.name && c.name !== compKind ? `:${c.name}` : "";
                    return `${compKind}${compLabel}`;
                  })
                  .join(",");
                return `${sec.name}(id="${sec.id}", states=${sec.stateObjects?.length ?? 0}, actions=[${acts}]${comps ? `, components=[${comps}]` : ""})`;
              })
              .join("; ")}`,
          );
        }
      } else {
        for (const sec of sections) {
          lines.push(`  section "${sec.name}" [secId: \`${sec.id}\`]`);
          if (sec.stateObjects?.length) {
            lines.push(
              `    stateObjects: ${sec.stateObjects
                .map(
                  (st) =>
                    `${st.name}:${st.type || "any"}(id="${st.id}", inHandle="${getSectionStateInHandle(sec.id, st.id)}")`,
                )
                .join(", ")}`,
            );
          }
          if (Array.isArray(sec.hookRefs) && sec.hookRefs.length > 0) {
            lines.push(
              `    hookRefs: ${sec.hookRefs
                .map(
                  (ref) =>
                    `${ref.hookName || ref.hookId}[hookNodeId="${ref.hookNodeId}", hookId="${ref.hookId}", scope=${ref.hookScope || "zone"}, inHandle="${getSectionHookInHandle(sec.id, ref.hookId)}"]`,
                )
                .join(", ")}`,
            );
          }
          if (Array.isArray(sec.localHooks) && sec.localHooks.length > 0) {
            lines.push(
              `    localHooks: ${sec.localHooks
                .map(
                  (h) =>
                    `${h.name}:${h.hookType || "useState"}(id="${h.id}"${h.valueType ? `, valueType="${h.valueType}"` : ""}${h.setterName ? `, setter="${h.setterName}"` : ""}${h.effectTrigger ? `, trigger=${h.effectTrigger}` : ""})`,
                )
                .join(", ")}`,
            );
          }
          if (sec.actions?.length) {
            lines.push(
              `    actions: ${sec.actions
                .map((a) => {
                  const steps = Array.isArray(a.actionSteps) ? a.actionSteps : [];
                  const flow = steps
                    .map((st) => {
                      const stType = typeof st.type === "string" ? st.type : "step";
                      if (stType === "api_call") {
                        const legacy = st as { method?: string; route?: string; url?: string };
                        const m =
                          typeof legacy.method === "string" ? legacy.method.toUpperCase() : "";
                        const r =
                          typeof legacy.route === "string"
                            ? legacy.route
                            : typeof legacy.url === "string"
                              ? legacy.url
                              : "";
                        return [stType, m, r].filter(Boolean).join(" ");
                      }
                      if (stType === "auth") {
                        const aStep = st as {
                          authOperation?: string;
                          onExecutingSteps?: unknown[];
                          onSuccessSteps?: unknown[];
                          onErrorSteps?: unknown[];
                        };
                        const op = aStep.authOperation || "auth";
                        const execCount = Array.isArray(aStep.onExecutingSteps) ? aStep.onExecutingSteps.length : 0;
                        const okCount = Array.isArray(aStep.onSuccessSteps) ? aStep.onSuccessSteps.length : 0;
                        const errCount = Array.isArray(aStep.onErrorSteps) ? aStep.onErrorSteps.length : 0;
                        return `auth(${op}${execCount > 0 ? `, onExecuting=${execCount}` : ""}, onSuccess=${okCount}, onError=${errCount})`;
                      }
                      if (stType === "hook_call") {
                        const hStep = st as {
                          hookName?: string;
                          hookCallMode?: string;
                          hookSetterName?: string;
                          hookScope?: string;
                          hookValueSource?: { kind?: string; targetRef?: string; propPath?: string; value?: unknown };
                        };
                        const hTarget = hStep.hookSetterName || hStep.hookName || "hook";
                        const hMode = hStep.hookCallMode ? `(${hStep.hookCallMode})` : "";
                        const hScope = hStep.hookScope ? `[${hStep.hookScope}]` : "";
                        const valKind = hStep.hookValueSource?.kind
                          ? hStep.hookValueSource.kind === "event_target"
                            ? `<-e.${hStep.hookValueSource.targetRef || "target"}.${hStep.hookValueSource.propPath || "value"}`
                            : `<-${hStep.hookValueSource.kind}`
                          : "";
                        return `hook_call${hScope} ${hTarget}${hMode}${valKind}`;
                      }
                      if (stType === "state_mutation") {
                        const sStep = st as {
                          storeName?: string;
                          stateKey?: string;
                          stateActionName?: string;
                          stateUpdateType?: string;
                        };
                        const prefix = sStep.storeName ? `${sStep.storeName}.` : "";
                        const key = sStep.stateKey || "state";
                        const op = sStep.stateActionName || sStep.stateUpdateType || "set";
                        return `state_mutation(${prefix}${key}.${op})`;
                      }
                      if (stType === "navigation" && typeof st.targetRoute === "string") {
                        return `navigation ${st.targetRoute}`;
                      }
                      if (stType === "websocket_emit") {
                        const targetEm =
                          typeof st.websocketEmitterName === "string" && st.websocketEmitterName
                            ? st.websocketEmitterName
                            : typeof st.websocketEmitterId === "string"
                              ? st.websocketEmitterId
                              : "";
                        return targetEm ? `${stType} ${targetEm}` : stType;
                      }
                      if (stType === "webrtc_emit") {
                        const targetEm =
                          typeof st.webrtcEmitterName === "string" && st.webrtcEmitterName
                            ? st.webrtcEmitterName
                            : typeof st.webrtcEmitterId === "string"
                              ? st.webrtcEmitterId
                              : "";
                        return targetEm ? `${stType} ${targetEm}` : stType;
                      }
                      return stType;
                    })
                    .join(" -> ");
                  return `${a.name}[id="${a.id}", event=${a.event || "click"}](outHandle="${getWebPageActionOutHandle(a.id)}", inHandle="${getWebPageActionInHandle(a.id, a.event)}", steps=${steps.length}${flow ? `, flow=[${flow}]` : ""})`;
                })
                .join(", ")}`,
            );
          }
          if (sec.componentBindings?.length) {
            lines.push(
              `    components: ${sec.componentBindings
                .map((c) => {
                  const pm = c.propMappings as Record<string, unknown> | undefined;
                  const extraKeys =
                    pm?.extraProps && typeof pm.extraProps === "object"
                      ? Object.keys(pm.extraProps as Record<string, unknown>)
                      : [];
                  const labelBind =
                    typeof pm?.labelBinding === "string" && pm.labelBinding.trim()
                      ? pm.labelBinding.trim()
                      : "";
                  return `${c.componentType || c.name || "component"}(id="${c.id}"${c.name && c.name !== c.componentType ? `, name="${c.name}"` : ""}${labelBind ? `, label=${labelBind}` : ""}${c.valueStateName && c.componentType !== "button" ? `, value=${c.valueStateName}` : ""}${c.disabledStateName ? `, disabled=${c.disabledStateName}` : ""}${c.loadingStateName ? `, loading=${c.loadingStateName}` : ""}${c.actionId ? `, action=${c.actionId}` : ""}${extraKeys.length > 0 ? `, props=[${extraKeys.join(",")}]` : ""})`;
                })
                .join(", ")}`,
            );
          }
        }
      }
      const rtcs = data.realtimeConnections || [];
      if (rtcs.length > 0) {
        lines.push(
          `  realtimeConnections: ${rtcs.map((r) => `${r.protocol}:${r.eventName || r.id}(rtcId="${r.id}")`).join(", ")}`,
        );
      }
    } else if (type === "auth") {
      if (isTopology) {
        const oauthList = (data.providers?.oauth || []).map((o) => o.provider).filter(Boolean);
        lines.push(
          `  framework=${data.framework || DEFAULT_AUTH_FRAMEWORK}, plugins=[${(data.plugins || []).join(",")}], oauth=[${oauthList.join(",")}], rbac=${Boolean(data.rbac)}, org=${Boolean(data.organization?.enabled)}, magicLink=${Boolean(data.providers?.magicLink)}`,
        );
      } else {
        lines.push(
          `  framework=${data.framework || DEFAULT_AUTH_FRAMEWORK}, version=${data.version || DEFAULT_BETTER_AUTH_VERSION}, dbAdapter=${data.dbAdapter || "drizzle"}, plugins=[${(data.plugins || []).join(",")}], dbId=${data.databaseId ?? "none"}, serviceAuthStrategy=${data.serviceAuthStrategy || "auto"}`,
        );
        if (data.providers) {
          const ep = data.providers.emailPassword;
          const oauthList = (data.providers.oauth || []).map((o) => o.provider).filter(Boolean);
          lines.push(
            `  providers: emailPassword=${ep ? `{enabled:${Boolean(ep.enabled)},requireVerification:${Boolean(ep.requireVerification)},minLength:${ep.minLength ?? 8},upper:${Boolean(ep.requireUppercase)},num:${Boolean(ep.requireNumbers)},special:${Boolean(ep.requireSpecialChars)}${ep.rateLimit ? `,rateLimit:${JSON.stringify(ep.rateLimit)}` : ""}}` : "default"}, oauth=[${oauthList.join(",")}], magicLink=${Boolean(data.providers.magicLink)}, passkey=${Boolean(data.providers.passkey)}${data.providers.accountLinking ? `, accountLinking=${JSON.stringify(data.providers.accountLinking)}` : ""}`,
          );
        }
        if (data.rbac) {
          lines.push(`  rbac=${JSON.stringify(data.rbac)}`);
        }
        if (data.organization) {
          lines.push(`  organization=${JSON.stringify(data.organization)}`);
        }
        if (data.session) {
          lines.push(`  session=${JSON.stringify(data.session)}`);
        }
        if (data.secondaryStorage?.enabled) {
          lines.push(`  secondaryStorage=${JSON.stringify(data.secondaryStorage)}`);
        }
        if (data.jwtConfig && Object.keys(data.jwtConfig).length > 0) {
          lines.push(`  jwtConfig=${JSON.stringify(data.jwtConfig)}`);
        }
        if (data.revocationCheck?.enabled) {
          lines.push(`  revocationCheck=${JSON.stringify(data.revocationCheck)}`);
        }
        if (Array.isArray(data.trustedOrigins) && data.trustedOrigins.length > 0) {
          lines.push(`  trustedOrigins=${JSON.stringify(data.trustedOrigins)}`);
        }
        if (Array.isArray(data.hooks) && data.hooks.length > 0) {
          lines.push(
            `  hooks=[${data.hooks
              .map((h) =>
                h.hookType === "db"
                  ? `db:${h.phase || "after"}:${h.model || "user"}.${h.operation || "create"}(enabled=${h.enabled ?? true})`
                  : `endpoint:${h.phase || "after"}:${h.event || "/sign-up"}(enabled=${h.enabled ?? true})`,
              )
              .join(", ")}]`,
          );
        }
        if (data.tableMappings) {
          lines.push(`  tableMappings=${JSON.stringify(data.tableMappings)}`);
        }
        if (Array.isArray(data.additionalUserTables) && data.additionalUserTables.length > 0) {
          lines.push(`  additionalUserTables=${JSON.stringify(data.additionalUserTables)}`);
        }
        if (Array.isArray(data.additionalTables) && data.additionalTables.length > 0) {
          lines.push(`  additionalTables=${JSON.stringify(data.additionalTables)}`);
        }
        if (data.redirects) {
          lines.push(`  redirects=${JSON.stringify(data.redirects)}`);
        }
        if (data.paymentsPlugin) {
          lines.push(`  paymentsPlugin=${JSON.stringify(data.paymentsPlugin)}`);
        }
        if (data.emailPlugin) {
          lines.push(`  emailPlugin=${JSON.stringify(data.emailPlugin)}`);
        }
        lines.push(`  handles: targets=\`payments-plugin-in\`, \`email-plugin-in\`; source=\`auth-out\``);
      }
    } else if (type === "payments") {
      const plans = data.plans || [];
      lines.push(`  plans: ${plans.map((p) => `${p.name}(${p.price})`).join(", ")}; source=\`injects-plugin-out\``);
    } else if (type === "email") {
      const templates = data.templates || [];
      lines.push(
        `  provider=${data.provider || "resend"}, templates=[${templates
          .map((t) => `${t.name}(out="${getEmailTemplateOutHandle(t.id)}")`)
          .join(", ")}]; handles: target=\`email-in\`, sources=\`injects-plugin-out\`, \`email-received-out\``,
      );
    } else if (type === "page_ref") {
      lines.push(`  targetPageId=${data.targetPageId ?? "none"}; handles: target=\`page-ref-in\`, source=\`ref-out\``);
    } else if (type === "state_store") {
      const fields = data.fields || [];
      lines.push(
        `  storeName=${data.storeName || label}, fields=[${fields
          .map(
            (f) =>
              `${f.name}:${f.type}(in="${getStateStoreFieldInHandle(f.id)}", out="${getStateStoreFieldOutHandle(f.id)}"${f.customTypeId ? `, customTypeId="${f.customTypeId}"` : ""})`,
          )
          .join(", ")}]`,
      );
    } else if (type === "browser_storage") {
      const keys = data.keys || [];
      lines.push(
        `  engine=${data.storageEngine || "localStorage"}, keys=[${keys.map((k) => `${k.name}:${k.type}(id="${k.id}")`).join(", ")}]`,
      );
    } else if (type === "hook") {
      const hookScope = data.scope === "app" ? "app" : "zone";
      const hookItems = Array.isArray(data.reactHooks) ? data.reactHooks : [];
      const hooks = hookItems
        .map((h) => {
          const hId = h.id ?? "";
          const hName = h.name ?? hId;
          const hType = h.hookType ?? "custom";
          const isValidScope = canUseHookInScope(hType, hookScope);
          if (!isValidScope) {
            detectedErrors.push(
              `HookNode "${label}" [id: \`${nid}\`] contains component-local hook "${hName}" (${hType}) which is disallowed at ${hookScope} scope (move to WebPage/Section localHooks).`,
            );
          }
          const shareMode = isValidScope
            ? resolveEffectiveShareMode(
                { hookType: hType, shareMode: h.shareMode, targetEndpointId: h.targetEndpointId, name: hName },
                hookScope,
              )
            : h.shareMode || "inline";
          const handles = hId
            ? `, out="${getHookOutHandle(hId)}", in="${getHookInHandle(hId)}"`
            : "";
          const stepFlow = Array.isArray(h.actionSteps) && h.actionSteps.length > 0
            ? `, steps=[${h.actionSteps
                .map((st: { type?: string; defineHookType?: string; defineHookVarName?: string }) =>
                  st.type === "define_hook"
                    ? `define_hook ${st.defineHookType || "useState"}(${st.defineHookVarName || "value"})`
                    : st.type || "step",
                )
                .join(" -> ")}]`
            : "";
          return `${hName}:${hType}(id="${hId}", mode=${shareMode}${h.valueType ? `, valueType="${h.valueType}"` : ""}${stepFlow}${handles})`;
        })
        .join(", ");
      lines.push(
        `  scope=${hookScope}, zoneId=${data.zoneId ?? ""}${data.targetWebAppId ? `, targetWebAppId=${data.targetWebAppId}` : ""}, reactHooks=[${hooks}]`,
      );
    } else if (type === "service" || type === "serverless" || type === "api_gateway") {
      const roleLabel =
        type === "serverless"
          ? "ServerlessNode"
          : type === "api_gateway"
            ? "APIGatewayNode"
            : "ServiceNode - Backend API";
      lines.push(
        `  [${roleLabel}] port=${data.port ?? ""}, tech=${data.techStack ?? "express"}${data.techVersion ? `@${data.techVersion}` : ""}; target=\`types-in\``,
      );
      const nodeEps = endpoints.filter((e) => e.nodeId === nid);
      const formatNodes = rawNodes.map((n) => ({
        id: n.nodeId || n.id || "unknown",
        type: n.type,
        position: n.position,
        data: n.data || {},
      }));
      if (nodeEps.length > 0) {
        const readFieldNames = (arr: unknown): string[] =>
          Array.isArray(arr)
            ? arr
              .map((item) =>
                item && typeof item === "object" && "name" in item
                  ? String((item as { name?: unknown }).name || "").trim()
                  : "",
              )
              .filter(Boolean)
            : [];
        lines.push(
          `  endpoints: ${nodeEps
            .map((ep) => {
              const steps = Array.isArray(ep.pipelineSteps)
                ? (ep.pipelineSteps as PipelineStepDraft[])
                : [];
              const allSteps = flattenAllPipelineSteps(steps);
              const unmapped = allSteps
                .filter((s) => s.enabled !== false && s.type === "db_operation")
                .map((s) => {
                  const missing = findUnmappedDbOperationArgs(s, formatNodes);
                  if (missing.length > 0) {
                    detectedErrors.push(
                      `**${label}** (serviceNodeId=\`${nid}\`, endpointId=\`${ep.id}\`) \`${ep.type} ${ep.name}\` step "${s.name}": unmapped db_operation args [${missing.join(", ")}]`,
                    );
                    return `${s.name}(missing=[${missing.join(",")}])`;
                  }
                  return null;
                })
                .filter((v): v is string => Boolean(v));
              const stepErrors = allSteps
                .filter((s) => s.enabled !== false)
                .map((s) => {
                  const issues = getStepValidationIssues(s, formatNodes, ep);
                  if (issues.length > 0) {
                    detectedErrors.push(
                      `**${label}** (serviceNodeId=\`${nid}\`, endpointId=\`${ep.id}\`) \`${ep.type} ${ep.name}\` step "${s.name || s.type}": ${issues.join(" | ")}`,
                    );
                    return `${s.name || s.type}(${issues.join(" | ")})`;
                  }
                  return null;
                })
                .filter((v): v is string => Boolean(v));
              const epPipelineIssues = !options?.omitDisconnectedDiagnostics
                ? getEndpointPipelineValidationIssues(ep, nid, formatNodes, rawEdges)
                : [];
              const extraEpErrors: string[] = [];
              for (const epIssue of epPipelineIssues) {
                const alreadyRecorded =
                  stepErrors.some((se) => se.includes(epIssue)) ||
                  unmapped.length > 0 && epIssue.includes("has unconfigured inputs");
                if (!alreadyRecorded) {
                  detectedErrors.push(
                    `**${label}** (serviceNodeId=\`${nid}\`, endpointId=\`${ep.id}\`) \`${ep.type} ${ep.name}\`: ${epIssue}`,
                  );
                  extraEpErrors.push(epIssue);
                }
              }
              const combinedEpErrors = [...stepErrors, ...extraEpErrors];
              const readRawJsonKeys = (raw: unknown): string[] => {
                if (typeof raw !== "string" || !raw.trim()) return [];
                try {
                  const parsed = JSON.parse(raw);
                  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                    return Object.keys(parsed as Record<string, unknown>);
                  }
                } catch {
                  // ignore non-JSON raw preview
                }
                return [];
              };
              const pathNames = readFieldNames(ep.pathParams);
              const queryNames = readFieldNames(ep.queryParams);
              const headerNames = readFieldNames(ep.headers);
              const reqBody = ep.requestBody as { fields?: unknown; rawJson?: unknown } | undefined;
              const bodyNames = Array.from(
                new Set([
                  ...readFieldNames(reqBody?.fields),
                  ...readRawJsonKeys(reqBody?.rawJson),
                ]),
              );
              const resBody = (ep as { responseBody?: { fields?: unknown; rawJson?: unknown }; responseFields?: unknown }).responseBody;
              const resFields = (ep as { responseFields?: unknown }).responseFields;
              const responseNames = Array.from(
                new Set([
                  ...readFieldNames(resBody?.fields),
                  ...readFieldNames(resFields),
                  ...readRawJsonKeys(resBody?.rawJson),
                ]),
              );
              const contractParts = [
                pathNames.length > 0 ? `params=[${pathNames.join(",")}]` : "",
                queryNames.length > 0 ? `query=[${queryNames.join(",")}]` : "",
                headerNames.length > 0 ? `headers=[${headerNames.join(",")}]` : "",
                bodyNames.length > 0 ? `body=[${bodyNames.join(",")}]` : "",
                responseNames.length > 0 ? `response=[${responseNames.join(",")}]` : "",
              ].filter(Boolean);
              const contractSuffix =
                contractParts.length > 0 ? `, ${contractParts.join(", ")}` : "";
              const unmappedSuffix =
                unmapped.length > 0
                  ? `, unmappedDbSteps=[${unmapped.join("; ")}]`
                  : "";
              const stepErrorsSuffix =
                combinedEpErrors.length > 0
                  ? `, stepErrors=[${combinedEpErrors.join("; ")}]`
                  : "";
              const pipelineSummary =
                (isFullDetail || combinedEpErrors.length > 0 || unmapped.length > 0) &&
                steps.length > 0
                  ? `, pipeline=[${steps
                    .map((s, idx) => {
                      const outVar =
                        typeof s.outputVariable === "string" && s.outputVariable.trim()
                          ? `->${s.outputVariable.trim()}`
                          : "";
                      const tgt =
                        s.type === "langgraph_invoke" &&
                          typeof s.langGraphTargetNodeId === "string"
                          ? `(target=${s.langGraphTargetNodeId})`
                          : "";
                      return `${idx + 1}:${s.type}:${s.name || s.type}${tgt}${outVar}`;
                    })
                    .join(", ")}]`
                  : "";
              const stepDetailsSummary =
                isFullDetail && steps.length > 0
                  ? `, stepDetails=[${steps
                    .map((s) => {
                      const bindings = Array.isArray(s.inputBindings)
                        ? s.inputBindings
                            .map((b) => {
                              const src = b?.source;
                              if (!src) return `${b?.argName || ""}=?`;
                              if (src.kind === "step_output") {
                                return `${b.argName}<=step:${src.stepId || "?"}${src.field ? `.${src.field}` : ""}`;
                              }
                              if (src.kind === "inline") {
                                return `${b.argName}=${JSON.stringify(src.value)}`;
                              }
                              return `${b.argName}<=${src.kind}${src.field ? `.${src.field}` : ""}`;
                            })
                            .join(",")
                        : "";
                      return `${s.id || ""}:${s.type}${s.outputVariable ? `->${s.outputVariable}` : ""}${bindings ? `(${bindings})` : ""}`;
                    })
                    .join("; ")}]`
                  : "";
              const lgSteps = steps.filter((s) => s.type === "langgraph_invoke");
              const langGraphSummary =
                lgSteps.length > 0
                  ? `, langgraph=[${lgSteps
                    .map((s) => {
                      const lgParts: string[] = [];
                      if (typeof s.langGraphTargetNodeId === "string" && s.langGraphTargetNodeId) {
                        lgParts.push(`target=${s.langGraphTargetNodeId}`);
                      }
                      lgParts.push(`action=${s.langGraphAction === "history" ? "history" : "invoke"}`);
                      if (typeof s.langGraphThreadIdSource === "string" && s.langGraphThreadIdSource) {
                        lgParts.push(`thread=${s.langGraphThreadIdSource}`);
                      }
                      if (s.langGraphAction === "history") {
                        if (typeof s.langGraphHistoryFormat === "string") {
                          lgParts.push(`format=${s.langGraphHistoryFormat}`);
                        }
                        if (s.langGraphHistoryPaginationEnabled) {
                          lgParts.push("paginated=true");
                        }
                      } else if (s.langGraphStreamingEnabled) {
                        const proto = String(s.langGraphStreamingProtocol || "sse");
                        const modes = Array.isArray(s.langGraphStreamModes)
                          ? s.langGraphStreamModes.join("+")
                          : "messages";
                        lgParts.push(`stream=${proto}[${modes}]`);
                        if (typeof s.clientDeliveryTargetPageId === "string" && s.clientDeliveryTargetPageId) {
                          lgParts.push(`targetPage=${s.clientDeliveryTargetPageId}`);
                        }
                        if (typeof s.clientDeliveryEventName === "string" && s.clientDeliveryEventName) {
                          lgParts.push(`event=${s.clientDeliveryEventName}`);
                        }
                        if (s.langGraphStreamIncludeReasoning === false) {
                          lgParts.push("reasoning=off");
                        }
                        if (s.langGraphStreamSubgraphs) {
                          lgParts.push("subgraphs=true");
                        }
                      } else if (typeof s.langGraphOutputMode === "string") {
                        lgParts.push(`output=${s.langGraphOutputMode}`);
                      }
                      if (s.langGraphTrackTokenUsage) {
                        lgParts.push("tokenUsage=true");
                      }
                      return `${s.name || "langgraph_invoke"}(${lgParts.join(", ")})`;
                    })
                    .join("; ")}]`
                  : "";
              return isTopology
                ? `${ep.type} ${ep.name}(id="${ep.id}", steps=${steps.length}${unmappedSuffix}${stepErrorsSuffix})`
                : `${ep.type} ${ep.name}(id="${ep.id}", in="endpoint-in-${ep.id}", out="endpoint-out-${ep.id}", steps=${steps.length}${contractSuffix}${pipelineSummary}${stepDetailsSummary}${langGraphSummary}${unmappedSuffix}${stepErrorsSuffix})`;
            })
            .join("; ")}`,
        );
      }
      const nodeEvs = events.filter((ev) => ev.nodeId === nid);
      if (nodeEvs.length > 0) {
        lines.push(
          `  events: ${nodeEvs
            .map((ev) => {
              const evIssues =
                ev.variant === "consume" && !options?.omitDisconnectedDiagnostics
                  ? getEndpointPipelineValidationIssues(ev, nid, formatNodes, rawEdges)
                  : [];
              for (const msg of evIssues) {
                detectedErrors.push(
                  `**${label}** (nodeId=\`${nid}\`, eventId=\`${ev.id}\`) consumer \`${ev.name || ev.id}\`: ${msg}`,
                );
              }
              const errSuffix =
                evIssues.length > 0 ? `, errors=[${evIssues.join(" | ")}]` : "";
              return `${ev.variant || "event"}:${ev.name}(id="${ev.id}"${errSuffix})`;
            })
            .join(", ")}`,
        );
      }
    } else if (type === "transformer") {
      const installedPkgs = Array.isArray(data.customDependencies)
        ? data.customDependencies
            .filter((d) => Boolean(d?.name?.trim()))
            .map((d) => `${d.name.trim()}@${d.version?.trim() || "latest"}`)
        : [];
      const installedSuffix =
        installedPkgs.length > 0 ? `, installedPackages=[${installedPkgs.join(", ")}]` : "";
      lines.push(
        `  fn=${data.functionName ?? label}, scope=${data.scope ?? "global"}, ref=${data.transformerRef ?? ""}${installedSuffix}${isTopology ? "" : "; handles=`transformer-in`, `transformer-out`"}`,
      );
      if (!isTopology) {
        lines.push(`  data: ${JSON.stringify(data)}`);
        lines.push(
          `  compiledCode:\n\`\`\`ts\n${renderCompiledTransformerPreview(data, label)}\n\`\`\``,
        );
      }
    } else if (type === "transformer_ref") {
      lines.push(
        `  fn=${data.functionName ?? label}, scope=${data.scope ?? "global"}, ref=${data.transformerRef ?? ""}${isTopology ? "" : "; handles=`transformer-in`, `transformer-out`"}`,
      );
      if (!isTopology) {
        lines.push(`  data: ${JSON.stringify(data)}`);
      }
    } else if (type === "types") {
      const typesList = data.types || [];
      lines.push(
        isTopology
          ? `  scope=${data.scope ?? "global"}, types=[${typesList.map((t) => t.name).join(", ")}]`
          : `  scope=${data.scope ?? "global"}, types=[${typesList
              .map((t) => {
                const sourceTag = t.id.startsWith("type-entity-")
                  ? "entity"
                  : t.id.startsWith("type-endpoint-")
                    ? "endpoint"
                    : "custom";
                const preview = t.enumValues?.length
                  ? `enum[${t.enumValues.slice(0, 4).join("|")}]`
                  : t.fields?.length
                    ? `{${t.fields.slice(0, 4).map((f) => `${f.name}:${f.type ?? "string"}`).join(", ")}${t.fields.length > 4 ? ", ..." : ""}}`
                    : t.kind || "interface";
                return `${t.name}(${sourceTag}: ${preview}, out="type-out-${t.id}")`;
              })
              .join(", ")}]`,
      );
    } else if (type === "database" || type === "redis_instance") {
      lines.push(`  [SchemaView] engine=${data.dbEngine || "postgres"}, type=${data.dbType || "relational"}`);
    } else if (type === "entity" || type === "redis_schema") {
      const cols = data.columns || [];
      const idxs = data.indexes || [];
      const colStr = cols
        .map((c) => {
          const tags: string[] = [];
          if (c.isPrimaryKey) tags.push("PK");
          if (c.isUnique) tags.push("UQ");
          if (c.isForeignKey && c.references?.table) {
            tags.push(`FK->${c.references.table}.${c.references.column || "id"}`);
          } else if (c.isForeignKey) {
            tags.push("FK");
          }
          return `${c.name}:${c.type}${tags.length > 0 ? `(${tags.join(",")})` : ""}`;
        })
        .join(", ");
      const idxStr = idxs
        .map(
          (i) =>
            `${i.name || "idx"}(${i.columns || ""}${i.isUnique ? ",unique" : ""})`,
        )
        .join(", ");
      const ops =
        type === "entity"
          ? getAvailableEntityDbOperations({
            id: nid,
            type,
            position: rawNode.position || { x: 0, y: 0 },
            data,
          })
          : [];
      const opsStr =
        ops.length > 0
          ? `, ops=[${ops
            .map(
              (o) =>
                `${o.name}(${o.args.map((a) => `${a.name}${a.required ? "" : "?"}`).join(",")})`,
            )
            .join(", ")}]`
          : "";
      lines.push(
        isTopology
          ? `  [SchemaView] dbId=${data.databaseId ?? "none"}, table=${data.tableName ?? label}, cols=[${cols.map((c) => c.name).join(", ")}], ops=[${ops.map((o) => o.name).join(", ")}]`
          : `  [SchemaView] dbId=${data.databaseId ?? "none"}, table=${data.tableName ?? label}, dbType=${data.dbType ?? "relational"}, cols=[${colStr}]${idxStr ? `, indexes=[${idxStr}]` : ", indexes=[]"}${opsStr}`,
      );
    } else if (type === "db_ref") {
      const targetEntity = rawNodes.find(
        (n) => (n.nodeId || n.id) === data.tableRef && n.type === "entity",
      );
      const refOps = targetEntity
        ? getAvailableEntityDbOperations({
          id: targetEntity.nodeId || targetEntity.id || "unknown",
          type: targetEntity.type,
          position: targetEntity.position || { x: 0, y: 0 },
          data: targetEntity.data || {},
        })
        : [];
      const refOpsStr =
        refOps.length > 0
          ? `; ops=[${refOps.map((o) => o.name).join(", ")}]`
          : "";
      lines.push(`  tableRef=${data.tableRef ?? "none"}, dbId=${data.databaseId ?? "none"}${refOpsStr}`);
    } else if (type === "redis-cache") {
      lines.push(`  schemaRef=${data.schemaRef ?? "none"}, dbId=${data.databaseId ?? "none"}; target=\`database-target\``);
    } else if (type === "vector_db_ref") {
      lines.push(`  collectionRef=${data.collectionRef ?? "none"}, dbRef=${data.dbRef ?? "none"}; target=\`database-target\``);
    } else if (type === "storage") {
      const buckets = data.buckets || [];
      lines.push(
        `  provider=${data.storageProvider || "s3"}, buckets=[${buckets.map((b) => `${b.name}(out="buckets:out:${b.id}")`).join(", ")}]`,
      );
    } else if (type === "storage_operation_ref") {
      lines.push(`  storageNodeId=${data.storageNodeId ?? ""}, bucket=${data.bucketName ?? ""}; target=\`storage-ref-header\``);
    } else if (type === "kafka") {
      const topics = data.topics || [];
      lines.push(
        `  topics=[${topics.map((t) => `${t.name}(in="topics:in:${t.id}", out="topics:out:${t.id}")`).join(", ")}]`,
      );
    } else if (type === "external") {
      lines.push(
        `  fn=${data.functionName ?? label}, ${data.method || "POST"} ${data.url || ""}; targets=\`input-vars-in\`, \`external-in\`; source=\`external-out\``,
      );
    } else if (type === "langgraph") {
      const steps = data.graphSteps || [];
      const graphEdges = data.graphEdges || [];
      const stateChs = data.stateChannels || [];
      const inChs = data.inputChannels || [];
      const outChs = data.outputChannels || [];
      const toolDefs = data.toolDefinitions || [];
      const mwDefs = data.middlewareDefinitions || [];
      const memCfg = data.memoryConfig;
      const edgeSummary = graphEdges
        .map((e) => `${e.source}->${(e.targets || []).map((t) => t.id).join("|")}`)
        .join(", ");
      lines.push(
        `  checkpointer=${memCfg?.enabled === false ? "none" : memCfg?.checkpointer || "postgres"}, stateChannels=[${stateChs.map((c) => `${c.key}:${c.type}`).join(", ")}], inputChannels=[${inChs.map((c) => (c.required ? `${c.key}*` : c.key)).join(", ")}], steps=[${steps.map((s) => `${s.name}:${s.type}(${s.id})`).join(", ")}], graphEdges=[${edgeSummary}], tools=[${toolDefs.map((t) => t.name || t.id).join(", ")}], middleware=[${mwDefs.map((m) => m.name || m.type).join(", ")}], outputChannels=[${outChs.map((c) => `${c.name}(out="channel-out-${c.id}")`).join(", ")}]; source=\`langgraph-out\``,
      );
    } else if (type === "websocket") {
      const serverCfg = data.serverConfig;
      const clientCfg = data.clientConfig;
      const formatSectionItems = (key: keyof typeof WEBSOCKET_SECTION_METADATA) => {
        const meta = WEBSOCKET_SECTION_METADATA[key];
        const items = data[meta.dataKey] || [];
        return items.map((item) => {
          const itemId = item.id || "";
          const eventName =
            "eventName" in item && typeof item.eventName === "string"
              ? item.eventName
              : undefined;
          const itemName = item.name || eventName || itemId;
          const action = "action" in item && item.action ? `, action=${item.action}` : "";
          const rooms =
            Array.isArray(item.rooms) && item.rooms.length > 0
              ? `, rooms=[${item.rooms.join(",")}]`
              : "";
          const stepsCount =
            "pipelineSteps" in item && Array.isArray(item.pipelineSteps)
              ? `, steps=${item.pipelineSteps.length}`
              : "";
          return `${itemName}(id="${itemId}", in="${meta.inHandlePrefix}${itemId}", out="${meta.outHandlePrefix}${itemId}"${action}${rooms}${stepsCount})`;
        });
      };
      const ce = formatSectionItems("clientEmitter");
      const sl = formatSectionItems("listener");
      const se = formatSectionItems("emitter");
      const cl = formatSectionItems("clientListener");
      lines.push(
        `  [WebSocketNode] attachMode=${data.attachMode || "attach"}, hostServiceNodeId=${data.hostServiceNodeId || "none"}, serverEnabled=${serverCfg?.enabled !== false}, serverPath=${serverCfg?.path || "/ws"}, clientEnabled=${clientCfg?.enabled !== false}, handleIn=\`${WEBSOCKET_HANDLE_PREFIXES.NODE_IN}\``,
      );
      if (ce.length > 0) lines.push(`  clientEmitters: ${ce.join(", ")}`);
      if (sl.length > 0) lines.push(`  serverListeners: ${sl.join(", ")}`);
      if (se.length > 0) lines.push(`  serverEmitters: ${se.join(", ")}`);
      if (cl.length > 0) lines.push(`  clientListeners: ${cl.join(", ")}`);
    } else if (
      type === "sqs" ||
      type === "pubsub" ||
      type === "queue" ||
      type === "eventstream" ||
      type === "redis-pubsub" ||
      type === "redis-streams"
    ) {
      const queues = data.queues || [];
      const channels = data.channels || [];
      const streams = data.streams || [];
      const resourceItems = queues.length > 0 ? queues : channels.length > 0 ? channels : streams;
      const itemsStr = resourceItems.map((r) => `${r.name || r.id || "item"}(id="${r.id || ""}")`).join(", ");
      const sqsBroker = data.sqsBroker;
      const brokerMeta = [
        sqsBroker?.fifo !== undefined ? `fifo=${Boolean(sqsBroker.fifo)}` : "",
        data.delivery ? `delivery=${String(data.delivery)}` : "",
        data.failureHandling ? `failureHandling=${String(data.failureHandling)}` : "",
      ].filter(Boolean).join(", ");
      lines.push(
        `  [Messaging:${type}]${brokerMeta ? ` ${brokerMeta},` : ""} items=[${itemsStr}]`,
      );
    } else if (
      type === "worker" ||
      type === "load_balancer" ||
      type === "webhook" ||
      type === "search_index" ||
      type === "identity_provider" ||
      type === "llm" ||
      type === "mcp_server"
    ) {
      const extraParts: string[] = [];
      if (data.provider) extraParts.push(`provider=${String(data.provider)}`);
      if (data.model) extraParts.push(`model=${String(data.model)}`);
      if (data.algorithm) extraParts.push(`algorithm=${String(data.algorithm)}`);
      if (data.concurrency !== undefined) extraParts.push(`concurrency=${String(data.concurrency)}`);
      if (Array.isArray(data.webhookEvents) && data.webhookEvents.length > 0) {
        extraParts.push(`events=[${data.webhookEvents.join(",")}]`);
      }
      if (Array.isArray(data.indexes) && data.indexes.length > 0) {
        extraParts.push(`indexes=${data.indexes.length}`);
      }
      lines.push(
        `  [Node:${type}]${extraParts.length > 0 ? ` ${extraParts.join(", ")}` : ""}`,
      );
    }

    if (
      !options?.omitDisconnectedDiagnostics &&
      type !== "service" &&
      type !== "serverless" &&
      type !== "api_gateway"
    ) {
      const uiFormatNodes = rawNodes.map((n) => ({
        id: n.nodeId || n.id || "unknown",
        type: n.type,
        position: n.position,
        data: n.data || {},
      }));
      const nodeIssues = getNodePipelineValidationIssues(
        nid,
        uiFormatNodes,
        rawEdges,
        endpoints,
        events,
      );
      if (nodeIssues.length > 0) {
        for (const msg of nodeIssues) {
          detectedErrors.push(`**${label}** (nodeId=\`${nid}\`, type=\`${type}\`): ${msg}`);
        }
        if (!isTopology) {
          lines.push(`  nodeErrors: [${nodeIssues.join(" | ")}]`);
        }
      }
    }
  }

  lines.push(`\n### EXISTING CONNECTIONS (${rawEdges.length})`);
  for (const e of rawEdges) {
    const eid = e.edgeId || e.id || "";
    const srcNode = graph.nodes.get(e.source || "");
    const tgtNode = graph.nodes.get(e.target || "");
    const srcLbl = resolveHandleLabel(srcNode, e.sourceHandle, graphElements) || e.sourceHandle || "default";
    const tgtLbl = resolveHandleLabel(tgtNode, e.targetHandle, graphElements) || e.targetHandle || "default";
    lines.push(
      isTopology
        ? `- \`${e.source}\` (${srcLbl}) --> \`${e.target}\` (${tgtLbl})`
        : `- [${eid}] \`${e.source}\` (${srcLbl}) --[\`${e.type || "connection"}\`]--> \`${e.target}\` (${tgtLbl})`,
    );
  }

  if (testCases.length > 0) {
    lines.push(`\n### TEST CASES (${testCases.length})`);
    for (const tc of testCases) {
      const tcName = tc.name || tc.label || tc.id;
      const metaParts = [
        `id="${tc.id}"`,
        tc.targetNodeId ? `targetNodeId="${tc.targetNodeId}"` : "",
        tc.targetRouteId ? `targetRouteId="${tc.targetRouteId}"` : "",
        tc.targetEventId ? `targetEventId="${tc.targetEventId}"` : "",
        tc.expectedStatus !== undefined ? `expectedStatus=${tc.expectedStatus}` : "",
      ].filter(Boolean);
      lines.push(`- **${tcName}** (${metaParts.join(", ")})`);
      if (!isTopology) {
        if (tc.request && Object.keys(tc.request).length > 0) {
          lines.push(`  request: ${JSON.stringify(tc.request)}`);
        }
        if (tc.initialState && Object.keys(tc.initialState).length > 0) {
          lines.push(`  initialState: ${JSON.stringify(tc.initialState)}`);
        }
        if (tc.expectedBody !== undefined) {
          lines.push(`  expectedBody: ${JSON.stringify(tc.expectedBody)}`);
        }
        if (tc.expectedState && Object.keys(tc.expectedState).length > 0) {
          lines.push(`  expectedState: ${JSON.stringify(tc.expectedState)}`);
        }
        if (tc.expectedPath && tc.expectedPath.length > 0) {
          lines.push(`  expectedPath: [${tc.expectedPath.join(" -> ")}]`);
        }
        if (tc.lastError) {
          lines.push(`  lastError: ${tc.lastError}`);
        }
      }
      if (tc.lastError) {
        detectedErrors.push(
          `TestCase "${tcName}" (id=\`${tc.id}\`${tc.targetNodeId ? `, targetNodeId=\`${tc.targetNodeId}\`` : ""}): ${tc.lastError}`,
        );
      }
    }
  }

  if (detectedErrors.length > 0) {
    lines.unshift(
      `### DETECTED PIPELINE / STEP ERRORS (${detectedErrors.length})\n${detectedErrors
        .map((err) => `- ${err}`)
        .join("\n")}\n`,
    );
  }

  if (includeToon) {
    const fullCanvasPayload: Record<string, unknown> = {};
    if (rawNodes.length > 0) {
      fullCanvasPayload.nodes = rawNodes.map((n) => stripTransientUiFields(n));
    }
    if (rawEdges.length > 0) {
      fullCanvasPayload.edges = rawEdges.map((e) => stripTransientUiFields(e));
    }
    if (endpoints.length > 0) {
      fullCanvasPayload.endpoints = endpoints;
    }
    if (events.length > 0) {
      fullCanvasPayload.events = events;
    }
    const identityProviders = elements?.identityProviders || [];
    if (identityProviders.length > 0) {
      fullCanvasPayload.identityProviders = identityProviders;
    }
    if (testCases.length > 0) {
      fullCanvasPayload.testCases = testCases;
    }
    if (Object.keys(fullCanvasPayload).length > 0) {
      lines.push(`\n### FULL CANVAS DATA (TOON)\n\`\`\`toon\n${encodeToon(fullCanvasPayload)}\n\`\`\``);
    }
  }

  return lines.join("\n");
}

const TRANSIENT_UI_KEYS = new Set([
  "selected",
  "dragging",
  "measured",
  "positionAbsolute",
  "resizing",
  "hidden",
]);

function stripTransientUiFields<T extends object>(
  record: T,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (!TRANSIENT_UI_KEYS.has(key)) {
      out[key] = value;
    }
  }
  return out;
}

const WEB_APP_CONFUSED_LABEL_RE =
  /^(web[-_\s]*app|next\.?js\s*web\s*app|frontend\s*app)$/i;
const WEB_APP_CONFUSED_DESC_RE =
  /(public|private|protected)\s+(and\s+(public|private|protected)\s+)?zones|routing\/security\s+zones|web\s+application\s+with\s+.*zones/i;
const BACKEND_SERVICE_QUALIFIER_RE =
  /\b(api|service|backend|server|bff|microservice|worker|gateway)\b/i;

/**
 * Returns a human-readable reason if `service` node parameters/data look like a
 * Next.js WebApp (`webApp` / WebAppNode) mistakenly modeled as a `ServiceNode`.
 */
export function detectWebAppServiceConfusion(params: {
  label?: string;
  description?: string;
  techStack?: string;
  port?: number | string;
}): string | null {
  const label = (params.label || "").trim();
  const description = (params.description || "").trim();
  const techStack = (params.techStack || "").trim().toLowerCase();
  const portNum = params.port !== undefined && params.port !== "" ? Number(params.port) : NaN;

  if (label && WEB_APP_CONFUSED_LABEL_RE.test(label)) {
    return `Label "${label}" refers to a WebAppNode (\`type: "webApp"\`), not a backend ServiceNode (\`type: "service"\`).`;
  }
  if (description && WEB_APP_CONFUSED_DESC_RE.test(description)) {
    return `Description ("${description}") describes WebApp routing/security zones, which belong on a WebAppNode (\`type: "webApp"\`), not a ServiceNode.`;
  }
  if (
    techStack === "nextjs" &&
    portNum === 3000 &&
    !BACKEND_SERVICE_QUALIFIER_RE.test(label)
  ) {
    return `Next.js on port 3000 ("${label || "untitled"}") is a WebAppNode (\`type: "webApp"\`), whereas backend ServiceNodes start at port 3001+.`;
  }
  return null;
}

function readToolOutputText(output: unknown): string {
  if (typeof output === "string") return output;
  if (output && typeof output === "object") {
    const rec = output as Record<string, unknown>;
    if (typeof rec.content === "string") return rec.content;
    if (
      rec.kwargs &&
      typeof rec.kwargs === "object" &&
      typeof (rec.kwargs as Record<string, unknown>).content === "string"
    ) {
      return (rec.kwargs as Record<string, unknown>).content as string;
    }
  }
  return "";
}

/**
 * Extracts the target LangGraph node ID from a tool execution output when a
 * tool creates or edits a `langgraph` node.
 */
export function extractEditedLangGraphNodeId(
  toolName: string | undefined,
  output: unknown,
): string | null {
  if (
    toolName !== "upsert_langgraph_studio_graph" &&
    toolName !== "upsert_langgraph_agent" &&
    toolName !== "patch_node_data"
  ) {
    return null;
  }

  const rawText = readToolOutputText(output).trim();
  if (!rawText) return null;

  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (parsed.ok === false || typeof parsed.nodeId !== "string" || !parsed.nodeId.trim()) {
      return null;
    }
    if (toolName === "patch_node_data" && parsed.nodeType !== "langgraph") {
      return null;
    }
    return parsed.nodeId.trim();
  } catch {
    return null;
  }
}
