import {
  backendEdgeDataValidator,
  backendEndpointDataValidator,
  backendEventDataValidator,
  browserStorageConvexDataValidator,
  convexNodeDataValidators,
  langgraphConvexDataValidator,
  stateStoreConvexDataValidator,
  webPageConvexDataValidator,
} from "@workspace/backend/schema/canvasValidators";
import type { api } from "@workspace/backend/_generated/api";
import type { FunctionArgs } from "convex/server";
import { validateLangGraphTopology } from "@workspace/canvas";
import {
  consumedEventSchema,
  edgeDataSchema,
  endpointSchema,
  nodeDataSchemas,
  webPageDataSchema,
} from "@workspace/canvas/schemas";
import { z } from "zod";

interface RuntimeConvexValidator {
  kind: string;
  isOptional?: string;
  value?: unknown;
  element?: RuntimeConvexValidator;
  key?: RuntimeConvexValidator;
  members?: readonly RuntimeConvexValidator[];
  fields?: Record<string, RuntimeConvexValidator>;
}

const convertedValidatorCache = new WeakMap<object, z.ZodTypeAny>();
const mergedSchemaCache = new Map<string, z.ZodTypeAny>();

const HANDWRITTEN_CONVEX_VALIDATORS = new Set<object>([
  webPageConvexDataValidator,
  stateStoreConvexDataValidator,
  browserStorageConvexDataValidator,
  langgraphConvexDataValidator,
]);

/**
 * Converts a Convex runtime validator (`v.object`, `v.union`, `v.array`, etc.)
 * into an equivalent Zod schema so `system-design-engine` reuses Convex
 * validators directly with zero manual duplication.
 */
export function convexValidatorToZod(validator: unknown): z.ZodTypeAny {
  if (!validator || typeof validator !== "object") {
    return z.any();
  }
  const cached = convertedValidatorCache.get(validator);
  if (cached) return cached;

  const rv = validator as RuntimeConvexValidator;

  let base: z.ZodTypeAny;
  switch (rv.kind) {
    case "string":
    case "id":
      base = z.string();
      break;
    case "float64":
      base = z.number();
      break;
    case "int64":
      base = z.union([z.number(), z.bigint()]);
      break;
    case "boolean":
      base = z.boolean();
      break;
    case "null":
      base = z.null();
      break;
    case "any":
    case "bytes":
      base = z.any();
      break;
    case "literal": {
      const lit = rv.value;
      if (
        typeof lit === "string" ||
        typeof lit === "number" ||
        typeof lit === "boolean" ||
        lit === null
      ) {
        base = z.literal(lit);
      } else {
        base = z.any();
      }
      break;
    }
    case "array":
      base = rv.element
        ? z.array(convexValidatorToZod(rv.element))
        : z.array(z.any());
      break;
    case "record": {
      const keySchema = rv.key
        ? (convexValidatorToZod(rv.key) as z.ZodType<string>)
        : z.string();
      const valValidator =
        rv.value && typeof rv.value === "object" && "kind" in rv.value
          ? (rv.value as RuntimeConvexValidator)
          : undefined;
      const valSchema = valValidator
        ? convexValidatorToZod(valValidator)
        : z.any();
      base = z.record(keySchema, valSchema);
      break;
    }
    case "union": {
      const members = Array.isArray(rv.members) ? rv.members : [];
      if (members.length === 0) {
        base = z.never();
        break;
      }
      if (members.length === 1) {
        base = convexValidatorToZod(members[0]);
        break;
      }
      const allStringLiterals = members.every(
        (m) =>
          m.kind === "literal" &&
          typeof m.value === "string" &&
          m.isOptional !== "optional",
      );
      if (allStringLiterals) {
        const lits = members.map((m) => String(m.value)) as [
          string,
          ...string[],
        ];
        base = z.enum(lits);
        break;
      }
      const zodMembers = members.map((m) => convexValidatorToZod(m));
      base = z.union(
        zodMembers as [z.ZodTypeAny, z.ZodTypeAny, ...z.ZodTypeAny[]],
      );
      break;
    }
    case "object": {
      const shape: Record<string, z.ZodTypeAny> = {};
      for (const [fieldKey, fieldValidator] of Object.entries(rv.fields ?? {})) {
        shape[fieldKey] = convexValidatorToZod(fieldValidator);
      }
      base = z.object(shape).strict();
      break;
    }
    default:
      base = z.any();
      break;
  }

  const finalSchema = rv.isOptional === "optional" ? base.optional() : base;
  convertedValidatorCache.set(validator, finalSchema);
  return finalSchema;
}

function unwrapInnerZodObject(
  schema: z.ZodTypeAny | undefined,
): z.ZodObject<z.ZodRawShape> | null {
  let current = schema;
  for (let i = 0; i < 6 && current; i++) {
    const def = current._def as {
      typeName?: string;
      innerType?: z.ZodTypeAny;
      schema?: z.ZodTypeAny;
    };
    if (def.typeName === "ZodObject") {
      return current as z.ZodObject<z.ZodRawShape>;
    }
    if (
      (def.typeName === "ZodOptional" ||
        def.typeName === "ZodDefault" ||
        def.typeName === "ZodNullable") &&
      def.innerType
    ) {
      current = def.innerType;
      continue;
    }
    if (def.typeName === "ZodEffects" && def.schema) {
      current = def.schema;
      continue;
    }
    break;
  }
  return null;
}

function extendObjectWithExtraFields(
  baseObj: z.ZodObject<z.ZodRawShape>,
  extraObj: z.ZodObject<z.ZodRawShape>,
): z.ZodObject<z.ZodRawShape> {
  const baseShape = baseObj.shape;
  const extraShape = extraObj.shape;
  const missingEntries: Record<string, z.ZodTypeAny> = {};
  let hasMissing = false;
  for (const [key, fieldSchema] of Object.entries(extraShape)) {
    if (!(key in baseShape)) {
      missingEntries[key] = fieldSchema;
      hasMissing = true;
    }
  }
  if (!hasMissing) return baseObj;
  const extended = baseObj.extend(missingEntries);
  const baseCatchall = (baseObj._def as { catchall?: z.ZodTypeAny }).catchall;
  const isStrict =
    baseCatchall?._def &&
    (baseCatchall._def as { typeName?: string }).typeName === "ZodNever";
  return isStrict ? extended.strict() : extended;
}

/**
 * Resolves the authoritative Zod schema for a backend node type by reusing
 * `packages/backend/convex/schema/canvasValidators.ts` together with
 * `@workspace/canvas/schemas` refinements (such as `pipelineStepSchema` and
 * `validateLangGraphTopology`).
 */
export function getAuthoritativeNodeSchema(
  nodeType: string,
): z.ZodTypeAny | undefined {
  const cached = mergedSchemaCache.get(nodeType);
  if (cached) return cached;

  const convexValidator: unknown = (
    convexNodeDataValidators as Record<string, unknown>
  )[nodeType];
  const canvasZod = nodeDataSchemas[nodeType];

  if (!convexValidator && !canvasZod) {
    return undefined;
  }

  let resolved: z.ZodTypeAny;

  if (convexValidator) {
    const convexZod = convexValidatorToZod(convexValidator);
    const convexObj = unwrapInnerZodObject(convexZod);
    const canvasObj = unwrapInnerZodObject(canvasZod);

    if (
      typeof convexValidator === "object" &&
      convexValidator !== null &&
      HANDWRITTEN_CONVEX_VALIDATORS.has(convexValidator)
    ) {
      if (nodeType === "langgraph") {
        // Keep @workspace/canvas LangGraph defaults + topology superRefine while picking up any extra Convex fields
        const baseObj =
          canvasObj && convexObj
            ? extendObjectWithExtraFields(canvasObj, convexObj)
            : canvasObj ?? convexZod;
        resolved = baseObj.superRefine((data, ctx) => {
          validateLangGraphTopology(
            data as Parameters<typeof validateLangGraphTopology>[0],
            ctx,
          );
        });
      } else if (
        (nodeType === "state_store" || nodeType === "browser_storage") &&
        convexObj &&
        canvasObj
      ) {
        resolved = extendObjectWithExtraFields(convexObj, canvasObj);
      } else {
        resolved = convexZod;
      }
    } else if (canvasZod) {
      // Convex uses zodToConvex(canvasZod) or zodToConvex(safe*Schema);
      // preserve deeper @workspace/canvas/schemas checks while picking up any extra Convex fields.
      if (canvasObj && convexObj) {
        resolved = extendObjectWithExtraFields(canvasObj, convexObj);
      } else {
        resolved = canvasZod;
      }
    } else {
      resolved = convexZod;
    }
  } else {
    resolved = canvasZod!;
  }

  mergedSchemaCache.set(nodeType, resolved);
  return resolved;
}

export function isKnownConvexOrCanvasNodeType(nodeType: string): boolean {
  return nodeType in convexNodeDataValidators || nodeType in nodeDataSchemas;
}

export function safeParseWebPageData(
  data: unknown,
): z.SafeParseReturnType<unknown, z.infer<typeof webPageDataSchema>> {
  return safeParseAuthoritativeNodeData("webPage", data, webPageDataSchema);
}

/**
 * Validates `data` against the authoritative Convex + `@workspace/canvas/schemas`
 * node schema while preserving the caller's TypeScript inferred type `TSchema`.
 */
export function safeParseAuthoritativeNodeData<TSchema extends z.ZodTypeAny>(
  nodeType: string,
  data: unknown,
  fallbackSchema: TSchema,
): z.SafeParseReturnType<unknown, z.infer<TSchema>> {
  const schema = getAuthoritativeNodeSchema(nodeType) ?? fallbackSchema;
  return schema.safeParse(data) as z.SafeParseReturnType<
    unknown,
    z.infer<TSchema>
  >;
}

/**
 * Strips unknown keys using the authoritative Convex + `@workspace/canvas/schemas`
 * object shape before validating, preserving `TSchema` return typing.
 */
export function stripAndParseAuthoritativeNodeData<
  TSchema extends z.ZodObject<z.ZodRawShape>,
>(
  nodeType: string,
  data: unknown,
  fallbackSchema: TSchema,
): z.SafeParseReturnType<unknown, z.infer<TSchema>> {
  const authSchema = getAuthoritativeNodeSchema(nodeType);
  const authObj = unwrapInnerZodObject(authSchema);
  const targetSchema = authObj ? authObj.strip() : fallbackSchema.strip();
  return targetSchema.safeParse(data) as z.SafeParseReturnType<
    unknown,
    z.infer<TSchema>
  >;
}

let cachedEdgeSchema: z.ZodTypeAny | undefined;
export function getAuthoritativeEdgeDataSchema(): z.ZodTypeAny {
  if (cachedEdgeSchema) return cachedEdgeSchema;
  const convexObj = unwrapInnerZodObject(
    convexValidatorToZod(backendEdgeDataValidator),
  );
  const canvasObj = unwrapInnerZodObject(edgeDataSchema);
  if (canvasObj && convexObj) {
    cachedEdgeSchema = extendObjectWithExtraFields(canvasObj, convexObj);
  } else {
    cachedEdgeSchema = edgeDataSchema;
  }
  return cachedEdgeSchema;
}

let cachedEndpointSchema: z.ZodTypeAny | undefined;
export function getAuthoritativeEndpointSchema(): z.ZodTypeAny {
  if (cachedEndpointSchema) return cachedEndpointSchema;
  const convexObj = unwrapInnerZodObject(
    convexValidatorToZod(backendEndpointDataValidator),
  );
  const canvasObj = unwrapInnerZodObject(endpointSchema);
  if (canvasObj && convexObj) {
    cachedEndpointSchema = extendObjectWithExtraFields(canvasObj, convexObj);
  } else {
    cachedEndpointSchema = endpointSchema;
  }
  return cachedEndpointSchema;
}

export function safeParseAuthoritativeEndpoint(
  data: unknown,
): z.SafeParseReturnType<unknown, z.infer<typeof endpointSchema>> {
  return getAuthoritativeEndpointSchema().safeParse(
    data,
  ) as z.SafeParseReturnType<unknown, z.infer<typeof endpointSchema>>;
}

let cachedEventSchema: z.ZodTypeAny | undefined;
export function getAuthoritativeEventSchema(): z.ZodTypeAny {
  if (cachedEventSchema) return cachedEventSchema;
  const convexObj = unwrapInnerZodObject(
    convexValidatorToZod(backendEventDataValidator),
  );
  const canvasObj = unwrapInnerZodObject(consumedEventSchema);
  if (canvasObj && convexObj) {
    cachedEventSchema = extendObjectWithExtraFields(canvasObj, convexObj);
  } else {
    cachedEventSchema = consumedEventSchema;
  }
  return cachedEventSchema;
}

export type ConvexBackendNodeDataPayload = FunctionArgs<
  typeof api.canvas.upsertBackendNode
>["data"];

/**
 * Validates `data` against the authoritative Convex + `@workspace/canvas/schemas`
 * schema for `type` and narrows the parsed result to Convex's `upsertBackendNode` payload type.
 */
export function validateBackendNodeDataForConvex(
  nodeId: string,
  type: string,
  data: Record<string, unknown>,
): ConvexBackendNodeDataPayload {
  const rawSchema = getAuthoritativeNodeSchema(type);
  if (rawSchema) {
    const typedSchema =
      rawSchema as z.ZodType<ConvexBackendNodeDataPayload>;
    const parsed = typedSchema.safeParse(data);
    if (!parsed.success) {
      const details = parsed.error.issues
        .slice(0, 4)
        .map((iss) => `${iss.path.join(".") || "data"}: ${iss.message}`)
        .join("; ");
      throw new Error(`Invalid ${type} node data for "${nodeId}": ${details}`);
    }
    return parsed.data;
  }
  return {
    label: typeof data.label === "string" && data.label ? data.label : type,
  };
}
