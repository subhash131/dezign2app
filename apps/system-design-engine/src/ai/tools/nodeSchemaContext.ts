import type { SpecialistAgentKind } from "@workspace/types";
import {
  BACKEND_NODE_API_GATEWAY,
  BACKEND_NODE_AUTH,
  BACKEND_NODE_CUSTOM_TYPES,
  BACKEND_NODE_DATABASE,
  BACKEND_NODE_DB_REF,
  BACKEND_NODE_EMAIL,
  BACKEND_NODE_ENTITY,
  BACKEND_NODE_EVENTSTREAM,
  BACKEND_NODE_EXTERNAL,
  BACKEND_NODE_HOOK,
  BACKEND_NODE_IDENTITY_PROVIDER,
  BACKEND_NODE_KAFKA,
  BACKEND_NODE_LANGGRAPH,
  BACKEND_NODE_LANGGRAPH_STEP,
  BACKEND_NODE_LLM,
  BACKEND_NODE_LOAD_BALANCER,
  BACKEND_NODE_MCP_SERVER,
  BACKEND_NODE_PAGE_REF,
  BACKEND_NODE_PAYMENTS,
  BACKEND_NODE_PUBSUB,
  BACKEND_NODE_QUEUE,
  BACKEND_NODE_REDIS_CACHE,
  BACKEND_NODE_REDIS_INSTANCE,
  BACKEND_NODE_REDIS_PUBSUB,
  BACKEND_NODE_REDIS_SCHEMA,
  BACKEND_NODE_REDIS_STREAMS,
  BACKEND_NODE_SEARCH_INDEX,
  BACKEND_NODE_SERVERLESS,
  BACKEND_NODE_SERVICE,
  BACKEND_NODE_SQS,
  BACKEND_NODE_STORAGE,
  BACKEND_NODE_STORAGE_OPERATION_REF,
  BACKEND_NODE_TRANSFORMER,
  BACKEND_NODE_TRANSFORMER_REF,
  BACKEND_NODE_VECTOR_DB_REF,
  BACKEND_NODE_WEB_PAGE,
  BACKEND_NODE_WEBHOOK,
  BACKEND_NODE_WEBRTC,
  BACKEND_NODE_WEBSOCKET,
  BACKEND_NODE_WORKER,
  isBackendNode,
} from "@workspace/canvas";
import { z } from "zod";
import {
  getAuthoritativeNodeSchema,
  isKnownConvexOrCanvasNodeType,
} from "./convexSchemaAdapter";

export const SPECIALIST_OWNED_NODE_TYPES: Record<
  SpecialistAgentKind,
  readonly string[]
> = {
  database: [BACKEND_NODE_DATABASE, BACKEND_NODE_ENTITY, BACKEND_NODE_DB_REF],
  cache: [
    BACKEND_NODE_REDIS_INSTANCE,
    BACKEND_NODE_REDIS_SCHEMA,
    BACKEND_NODE_REDIS_CACHE,
    BACKEND_NODE_VECTOR_DB_REF,
    BACKEND_NODE_SEARCH_INDEX,
  ],
  storage: [BACKEND_NODE_STORAGE, BACKEND_NODE_STORAGE_OPERATION_REF],
  messaging: [
    BACKEND_NODE_KAFKA,
    BACKEND_NODE_SQS,
    BACKEND_NODE_PUBSUB,
    BACKEND_NODE_QUEUE,
    BACKEND_NODE_EVENTSTREAM,
    BACKEND_NODE_REDIS_PUBSUB,
    BACKEND_NODE_REDIS_STREAMS,
  ],
  websocket: [BACKEND_NODE_WEBSOCKET],
  webrtc: [BACKEND_NODE_WEBRTC],
  transformer: [BACKEND_NODE_TRANSFORMER, BACKEND_NODE_TRANSFORMER_REF],
  langgraph: [
    BACKEND_NODE_LANGGRAPH,
    BACKEND_NODE_LANGGRAPH_STEP,
    BACKEND_NODE_LLM,
    BACKEND_NODE_MCP_SERVER,
  ],
  service: [BACKEND_NODE_SERVICE, BACKEND_NODE_WORKER, BACKEND_NODE_SERVERLESS],
  auth: [BACKEND_NODE_AUTH, BACKEND_NODE_IDENTITY_PROVIDER],
  payments: [BACKEND_NODE_PAYMENTS],
  email: [BACKEND_NODE_EMAIL],
  gatewayExternal: [
    BACKEND_NODE_API_GATEWAY,
    BACKEND_NODE_LOAD_BALANCER,
    BACKEND_NODE_WEBHOOK,
    BACKEND_NODE_EXTERNAL,
  ],
  webApp: ["webApp"],
  webPage: [BACKEND_NODE_WEB_PAGE, BACKEND_NODE_PAGE_REF],
  stateStore: ["state_store"],
  browserStorage: ["browser_storage"],
  types: [BACKEND_NODE_CUSTOM_TYPES],
  customHook: [BACKEND_NODE_HOOK],
  edgeWiring: [],
};

const VISUAL_BOILERPLATE_KEYS = new Set([
  "color",
  "parentId",
  "groupId",
  "group",
  "badge",
  "position",
  "graphPosition",
  "style",
  "width",
  "height",
  "stackOrder",
  "aiEditing",
  "expandedStepStacks",
  "isReadOnly",
  "readOnly",
  "systemBadge",
]);

const INHERITED_SERVICE_DB_ONLY_KEYS = new Set([
  "dbEngine",
  "dbEngineVersion",
  "techStack",
  "techVersion",
  "pageSourceCode",
  "targetServiceId",
]);

const SERVICE_OR_DB_NODE_TYPES = new Set<string>([
  BACKEND_NODE_SERVICE,
  BACKEND_NODE_WORKER,
  BACKEND_NODE_SERVERLESS,
  BACKEND_NODE_API_GATEWAY,
  BACKEND_NODE_DATABASE,
  BACKEND_NODE_ENTITY,
  BACKEND_NODE_REDIS_INSTANCE,
  BACKEND_NODE_REDIS_SCHEMA,
]);

const COMMON_FALLBACK_PATCH_KEYS = new Set([
  "label",
  "description",
  ...VISUAL_BOILERPLATE_KEYS,
]);

type AnyZodDef = {
  typeName?: string;
  innerType?: z.ZodTypeAny;
  schema?: z.ZodTypeAny;
  type?: z.ZodTypeAny;
  value?: unknown;
  values?: unknown[] | Record<string, unknown>;
  options?: z.ZodTypeAny[] | Map<unknown, z.ZodTypeAny>;
  valueType?: z.ZodTypeAny;
  items?: z.ZodTypeAny[];
  shape?: (() => Record<string, z.ZodTypeAny>) | Record<string, z.ZodTypeAny>;
  getter?: () => z.ZodTypeAny;
};

function unwrapZodSchema(schema: z.ZodTypeAny): {
  inner: z.ZodTypeAny;
  optional: boolean;
} {
  let current: z.ZodTypeAny = schema;
  let optional = false;

  for (let i = 0; i < 8; i++) {
    const def = current?._def as AnyZodDef | undefined;
    const typeName = def?.typeName;
    if (typeName === "ZodOptional" || typeName === "ZodDefault") {
      optional = true;
      if (def?.innerType) {
        current = def.innerType;
        continue;
      }
    }
    if (
      typeName === "ZodNullable" ||
      typeName === "ZodCatch" ||
      typeName === "ZodReadonly" ||
      typeName === "ZodBranded"
    ) {
      if (def?.innerType) {
        current = def.innerType;
        continue;
      }
    }
    if (typeName === "ZodEffects" && def?.schema) {
      current = def.schema;
      continue;
    }
    break;
  }

  return { inner: current, optional };
}

function getZodObjectShape(
  schema: z.ZodTypeAny,
): Record<string, z.ZodTypeAny> | null {
  const { inner } = unwrapZodSchema(schema);
  const def = inner?._def as AnyZodDef | undefined;
  if (def?.typeName !== "ZodObject") return null;
  if (typeof def.shape === "function") return def.shape();
  if (def.shape && typeof def.shape === "object") return def.shape;
  return null;
}

function formatZodType(
  schema: z.ZodTypeAny,
  depth = 0,
  maxDepth = 3,
  seen = new Set<object>(),
  stripInheritedBaseKeys = false,
  sharedFieldAliases = new WeakMap<object, string>(),
  currentFieldPath = "",
): string {
  const { inner } = unwrapZodSchema(schema);
  const def = inner?._def as AnyZodDef | undefined;
  const typeName = def?.typeName;

  if (!typeName) return "unknown";
  if (seen.has(inner)) return "recursive";

  switch (typeName) {
    case "ZodString":
      return "string";
    case "ZodNumber":
      return "number";
    case "ZodBoolean":
      return "boolean";
    case "ZodAny":
      return "any";
    case "ZodUnknown":
      return "unknown";
    case "ZodLiteral":
      return JSON.stringify(def?.value);
    case "ZodEnum": {
      const vals = Array.isArray(def?.values) ? def.values : [];
      if (vals.length > 10) {
        return `${vals.slice(0, 8).map((v) => JSON.stringify(v)).join(" | ")} | ... (${vals.length} values)`;
      }
      return vals.map((v) => JSON.stringify(v)).join(" | ") || "string";
    }
    case "ZodNativeEnum": {
      const vals = def?.values
        ? Object.values(def.values).filter(
            (v) => typeof v === "string" || typeof v === "number",
          )
        : [];
      return vals.map((v) => JSON.stringify(v)).join(" | ") || "enum";
    }
    case "ZodArray": {
      if (depth >= maxDepth) return "array<object>";
      const nextSeen = new Set(seen);
      nextSeen.add(inner);
      const elemType = def?.type
        ? formatZodType(
            def.type,
            depth + 1,
            maxDepth,
            nextSeen,
            stripInheritedBaseKeys,
            sharedFieldAliases,
            currentFieldPath,
          )
        : "unknown";
      return `${elemType}[]`;
    }
    case "ZodRecord": {
      const valType = def?.valueType
        ? formatZodType(
            def.valueType,
            depth + 1,
            maxDepth,
            seen,
            stripInheritedBaseKeys,
            sharedFieldAliases,
          )
        : "unknown";
      return `Record<string, ${valType}>`;
    }
    case "ZodUnion":
    case "ZodDiscriminatedUnion": {
      const rawOpts = def?.options;
      const opts: z.ZodTypeAny[] = Array.isArray(rawOpts)
        ? rawOpts
        : rawOpts instanceof Map
          ? Array.from(rawOpts.values())
          : [];
      if (opts.length === 0) return "union";
      const nextSeen = new Set(seen);
      nextSeen.add(inner);
      return opts
        .slice(0, 6)
        .map((o) =>
          formatZodType(
            o,
            depth,
            maxDepth,
            nextSeen,
            stripInheritedBaseKeys,
            sharedFieldAliases,
          ),
        )
        .join(" | ");
    }
    case "ZodTuple": {
      const items = Array.isArray(def?.items) ? def.items : [];
      return `[${items
        .map((i) =>
          formatZodType(
            i,
            depth + 1,
            maxDepth,
            seen,
            stripInheritedBaseKeys,
            sharedFieldAliases,
          ),
        )
        .join(", ")}]`;
    }
    case "ZodLazy": {
      const target = typeof def?.getter === "function" ? def.getter() : undefined;
      if (!target) return "object";
      const lazyShape = getZodObjectShape(target);
      if (lazyShape && "pipelineSteps" in lazyShape === false && "type" in lazyShape && "functionRef" in lazyShape) {
        const stepTypeFormatted = formatZodType(
          lazyShape.type,
          depth + 1,
          maxDepth,
          seen,
          stripInheritedBaseKeys,
          sharedFieldAliases,
        );
        return `{ id: string; name: string; type: ${stepTypeFormatted}; outputVariable?: string; inputBindings?: { source: object; paramName?: string }[]; functionRef?: { name: string; importPath?: string; inputSchema?: { id?: string; name: string; type: string }[] }; websocketNodeId?: string; websocketResourceId?: string; webrtcNodeId?: string; webrtcResourceId?: string }`;
      }
      if (depth >= maxDepth) return "recursiveObject";
      const nextSeen = new Set(seen);
      nextSeen.add(inner);
      return formatZodType(
        target,
        depth + 1,
        maxDepth,
        nextSeen,
        stripInheritedBaseKeys,
        sharedFieldAliases,
      );
    }
    case "ZodObject": {
      const shape = getZodObjectShape(inner);
      if (!shape) return "object";
      const entries = Object.entries(shape).filter(([k]) => {
        if (depth > 0) return true;
        if (VISUAL_BOILERPLATE_KEYS.has(k)) return false;
        if (stripInheritedBaseKeys && INHERITED_SERVICE_DB_ONLY_KEYS.has(k)) return false;
        return true;
      });
      if (depth >= 1 && entries.length >= 6) {
        const existingAlias = sharedFieldAliases.get(inner);
        if (existingAlias) {
          return `SameShapeAs<${existingAlias}>`;
        }
        if (currentFieldPath) {
          sharedFieldAliases.set(inner, currentFieldPath);
        }
      }
      if (depth >= maxDepth) {
        const keysPreview = entries.slice(0, 8).map(([k]) => k).join(", ");
        return `{ ${keysPreview}${entries.length > 8 ? ", ..." : ""} }`;
      }
      const nextSeen = new Set(seen);
      nextSeen.add(inner);
      const maxFields = depth === 0 ? 36 : depth <= 2 ? 16 : 8;
      const parts = entries.slice(0, maxFields).map(([key, fieldSchema]) => {
        const { optional } = unwrapZodSchema(fieldSchema);
        const formatted = formatZodType(
          fieldSchema,
          depth + 1,
          maxDepth,
          nextSeen,
          stripInheritedBaseKeys,
          sharedFieldAliases,
          key,
        );
        return `${key}${optional ? "?" : ""}: ${formatted}`;
      });
      if (entries.length > maxFields) {
        parts.push(`... +${entries.length - maxFields} more`);
      }
      return `{ ${parts.join("; ")} }`;
    }
    default:
      return "unknown";
  }
}

export function formatSingleNodeSchemaContract(
  nodeType: string,
  maxChars = 4800,
): string | null {
  const schema = getAuthoritativeNodeSchema(nodeType);
  if (!schema) return null;
  const formatted = formatZodType(
    schema,
    0,
    4,
    new Set<object>(),
    !SERVICE_OR_DB_NODE_TYPES.has(nodeType),
  );
  const clipped =
    formatted.length > maxChars
      ? `${formatted.slice(0, maxChars - 3)}...`
      : formatted;
  return `- \`${nodeType}\`: ${clipped}`;
}

export function formatNodeSchemaContextForSpecialist(
  kind: SpecialistAgentKind,
  maxTotalChars?: number,
): string {
  const nodeTypes = SPECIALIST_OWNED_NODE_TYPES[kind] ?? [];
  if (nodeTypes.length === 0) return "";
  const perNodeLimit =
    maxTotalChars && nodeTypes.length > 1
      ? Math.max(450, Math.floor(maxTotalChars / nodeTypes.length))
      : maxTotalChars ?? 4800;
  const lines = nodeTypes
    .map((t) => formatSingleNodeSchemaContract(t, perNodeLimit))
    .filter((line): line is string => Boolean(line));
  const joined = lines.join("\n");
  if (maxTotalChars && joined.length > maxTotalChars) {
    return `${joined.slice(0, maxTotalChars - 3)}...`;
  }
  return joined;
}

export interface NodePatchValidationResult {
  ok: boolean;
  message?: string;
}

export function getAllowedNodePatchKeys(nodeType: string): Set<string> {
  const schema = getAuthoritativeNodeSchema(nodeType);
  const shape = schema ? getZodObjectShape(schema) : null;
  if (!shape) return new Set(COMMON_FALLBACK_PATCH_KEYS);
  return new Set([...Object.keys(shape), ...COMMON_FALLBACK_PATCH_KEYS]);
}

/**
 * Pre-validates `patch_node_data` writes locally against the authoritative
 * Convex + `@workspace/canvas/schemas` node schema so enum/type/field mismatches
 * fail cleanly before Convex.
 */
export function validateNodePatchAgainstSchema(
  nodeType: string,
  mergedData: Record<string, unknown>,
  patchKeys: string[],
): NodePatchValidationResult {
  const schema = getAuthoritativeNodeSchema(nodeType);
  if (!schema || patchKeys.length === 0) {
    return { ok: true };
  }

  const patchKeySet = new Set(patchKeys);
  const shape = getZodObjectShape(schema);
  if (shape) {
    const unknownKeys = patchKeys.filter(
      (k) => !(k in shape) && !COMMON_FALLBACK_PATCH_KEYS.has(k),
    );
    if (unknownKeys.length > 0) {
      const validDomainKeys = Object.keys(shape).filter(
        (k) => !VISUAL_BOILERPLATE_KEYS.has(k),
      );
      return {
        ok: false,
        message: `Invalid ${nodeType} patch field(s): [${unknownKeys.join(", ")}]. Allowed domain fields: ${validDomainKeys.slice(0, 24).join(", ")}${validDomainKeys.length > 24 ? ", ..." : ""}.`,
      };
    }
  }

  const parsed = schema.safeParse(mergedData);
  if (parsed.success) {
    return { ok: true };
  }

  const patchIssues = parsed.error.issues.filter((issue) => {
    const rootKey = issue.path[0];
    return typeof rootKey === "string" && patchKeySet.has(rootKey);
  });

  if (patchIssues.length === 0) {
    return { ok: true };
  }

  const details = patchIssues
    .slice(0, 4)
    .map((iss) => `${iss.path.join(".")}: ${iss.message}`)
    .join("; ");
  return {
    ok: false,
    message: `Invalid ${nodeType} dataPatch against node schema: ${details}`,
  };
}

/**
 * Validates full node `data` against `@workspace/canvas` `isBackendNode` and
 * `nodeDataSchemas[nodeType]` (including `langgraphDataSchema`'s `validateLangGraphTopology`).
 */
export function validateNodeDataAgainstSchema(
  nodeType: string,
  data: Record<string, unknown>,
): NodePatchValidationResult {
  if (!isBackendNode(nodeType) && !isKnownConvexOrCanvasNodeType(nodeType)) {
    return {
      ok: false,
      message: `Unknown or unsupported backend node type "${nodeType}".`,
    };
  }

  const schema = getAuthoritativeNodeSchema(nodeType);
  if (!schema) {
    return { ok: true };
  }

  const parsed = schema.safeParse(data);
  if (parsed.success) {
    return { ok: true };
  }

  const details = parsed.error.issues
    .slice(0, 4)
    .map((iss) => `${iss.path.join(".") || "data"}: ${iss.message}`)
    .join("; ");
  return {
    ok: false,
    message: `Invalid ${nodeType} node data against schema: ${details}`,
  };
}
