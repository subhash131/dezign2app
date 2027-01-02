import type { FrontendActionStepLike } from "@workspace/types";
import type {
  BackendNode,
  CustomTypeItem,
  Endpoint,
  GlobalStoreField,
  HookItem,
  PageSection,
  PageStateObject,
  Parameter,
  SectionComponentBinding,
  StudioFrameNode,
  StudioNode,
  UIEventItem,
} from "./types";
import {
  flattenAllPipelineSteps,
  parseSchemaJsonObject,
} from "./pipeline-validation/bindingsAndTree";
import { matchesDeclaredPath } from "./pipeline-validation/endpointContract";
import { getPriorStepDeclaredOutputPaths } from "./pipeline-validation/stepOutputContract";
import {
  readValidationNodeData,
  type DeclaredSchemaPath,
  type ValidationEndpointLike,
  type ValidationNodeLike,
} from "./pipeline-validation/types";
import type { PipelineStepDraft } from "./types";
import {
  extractEndpointPathParams,
  extractEndpointQueryParams,
  isValuelessReducerAction,
  resolveCanonicalStoreAction,
  resolveStateStoreFieldActions,
} from "./utils";

export interface SectionTypeMismatch {
  sectionId: string;
  sectionName: string;
  kind: "state" | "component" | "action" | "hook";
  itemId?: string;
  itemName?: string;
  studioNodeId?: string;
  stepId?: string;
  expected?: string;
  actual?: string;
  message: string;
}

const PRIMITIVE_OR_BUILTIN_TYPES = new Set([
  "string",
  "number",
  "boolean",
  "unknown",
  "any",
  "void",
  "null",
  "undefined",
  "never",
  "date",
  "object",
  "array",
  "json",
]);

const UNTYPED_GENERIC_TYPES = new Set([
  "array",
  "unknown",
  "unknown[]",
  "any",
  "any[]",
  "object",
  "object[]",
]);

function normalizeTypeString(rawType: string | undefined, isArray?: boolean): string {
  const trimmed = (rawType || "").trim();
  if (!trimmed) return "";
  if (isArray && !trimmed.endsWith("[]") && trimmed.toLowerCase() !== "array") {
    return `${trimmed}[]`;
  }
  return trimmed;
}

function normalizeTypeKey(rawType: string | undefined): string {
  return (rawType || "").trim().replace(/\[\]$/, "").trim().toLowerCase();
}

type SectionValidationNode = BackendNode | ValidationNodeLike;

function collectKnownTypes(allNodes: readonly SectionValidationNode[]): {
  knownTypeIds: Set<string>;
  knownTypeNames: Set<string>;
} {
  const knownTypeIds = new Set<string>();
  const knownTypeNames = new Set<string>();

  for (const n of allNodes) {
    const nData = readValidationNodeData(n);
    if (n.type === "types" && Array.isArray(nData?.types)) {
      for (const item of nData.types) {
        if (item?.id) knownTypeIds.add(item.id);
        if (item?.name) knownTypeNames.add(item.name.trim().toLowerCase());
      }
    } else if (n.type === "entity" || n.type === "redis_schema" || n.type === "redis-cache") {
      knownTypeIds.add(`type-entity-${n.id}`);
      const lbl = String(nData?.label || "").trim().toLowerCase();
      const tbl = String(nData?.tableName || "").trim().toLowerCase();
      if (lbl) knownTypeNames.add(lbl);
      if (tbl) {
        knownTypeNames.add(tbl);
        if (tbl.endsWith("s") && tbl.length > 3) knownTypeNames.add(tbl.slice(0, -1));
      }
    }
  }

  return { knownTypeIds, knownTypeNames };
}

function findBackingStoreField(
  st: PageStateObject,
  allNodes: readonly SectionValidationNode[],
): { storeName: string; field: GlobalStoreField } | undefined {
  const storeId = st.storeId || st.storeNodeId;
  const storeNameKey = (st.storeName || "").trim().toLowerCase();
  const storeNode = storeId
    ? allNodes.find((n) => n.id === storeId && n.type === "state_store")
    : storeNameKey
      ? allNodes.find(
          (n) =>
            n.type === "state_store" &&
            String(readValidationNodeData(n)?.storeName || readValidationNodeData(n)?.label || "")
              .trim()
              .toLowerCase() === storeNameKey,
        )
      : undefined;

  const storeData = readValidationNodeData(storeNode);
  if (!storeNode || !Array.isArray(storeData?.fields)) return undefined;
  const fields: GlobalStoreField[] = storeData.fields as GlobalStoreField[];
  const targetFieldId = st.fieldId || st.storeFieldId;
  const stateNameKey = (st.name || "").trim().toLowerCase();
  const field = targetFieldId
    ? fields.find((f) => f.id === targetFieldId)
    : fields.find((f) => String(f.name || "").trim().toLowerCase() === stateNameKey);
  if (!field) return undefined;

  return {
    storeName: String(storeData.storeName || storeData.label || storeNode.id),
    field,
  };
}

function normalizeEndpointRoute(raw?: string): string {
  if (!raw) return "";
  return `/${(raw.trim().split("?")[0] || "").replace(/^\/+|\/+$/g, "")}`;
}

type ActionStepInput = FrontendActionStepLike | Record<string, unknown>;

interface ActionStepRecord extends FrontendActionStepLike {
  paramBindings?: Record<string, unknown>;
  apiBindings?: Array<{ name?: string; argName?: string; source?: unknown }>;
  nestedFields?: ReadonlyArray<ReturnSchemaPathField>;
}

function asActionStepRecord(step: ActionStepInput): ActionStepRecord {
  return step as ActionStepRecord;
}

function findLinkedEndpoint(
  step: ActionStepRecord,
  allNodes: readonly SectionValidationNode[],
  endpoints?: readonly ValidationEndpointLike[],
): ValidationEndpointLike | undefined {
  const endpointId = typeof step.endpointId === "string" ? step.endpointId : undefined;
  const serviceNodeId = typeof step.serviceNodeId === "string" ? step.serviceNodeId : undefined;
  const route = typeof step.route === "string" ? step.route.trim() : undefined;
  const method = typeof step.method === "string" ? step.method.trim().toUpperCase() : undefined;
  const normTargetRoute = normalizeEndpointRoute(route);

  const matchFromList = (
    eps: readonly ValidationEndpointLike[],
  ): ValidationEndpointLike | undefined => {
    for (const ep of eps) {
      if (endpointId && ep.id === endpointId) return ep;
    }
    if (normTargetRoute) {
      for (const ep of eps) {
        const epName = readEpName(ep);
        const epType = readEpType(ep);
        if (
          normalizeEndpointRoute(epName) === normTargetRoute &&
          (!method || (epType || "GET").toUpperCase() === method)
        ) {
          return ep;
        }
      }
    }
    return undefined;
  };

  if (Array.isArray(endpoints) && endpoints.length > 0) {
    const scoped = serviceNodeId
      ? endpoints.filter((ep) => !("nodeId" in ep) || (ep as { nodeId?: string }).nodeId === serviceNodeId)
      : endpoints;
    const hit = matchFromList(scoped);
    if (hit) return hit;
  }

  const serviceNodes = serviceNodeId
    ? allNodes.filter((n) => n.id === serviceNodeId)
    : allNodes.filter((n) => n.type === "service" || n.type === "serverless" || n.type === "api_gateway");

  for (const svc of serviceNodes) {
    const svcData = readValidationNodeData(svc);
    const eps = Array.isArray(svcData?.endpoints)
      ? (svcData.endpoints as readonly ValidationEndpointLike[])
      : [];
    const hit = matchFromList(eps);
    if (hit) return hit;
  }
  return undefined;
}

function hasAnySourceConfigured(src: unknown): src is { kind: string; [k: string]: unknown } {
  return (
    Boolean(src) &&
    typeof src === "object" &&
    "kind" in (src as object) &&
    typeof (src as { kind?: unknown }).kind === "string" &&
    ((src as { kind: string }).kind).trim().length > 0
  );
}

/**
 * Returns true when an empty literal (`""`) is valid for the target hook valueType
 * (e.g. resetting a `string`, `string | null`, `any`, or untyped state variable).
 */
function typeAllowsEmptyStringLiteral(expectedType: string): boolean {
  const trimmed = expectedType.trim();
  if (!trimmed) return true;
  return splitTopLevelUnion(trimmed).some((part) => {
    const norm = part.trim().toLowerCase();
    return (
      norm === "string" ||
      norm === "any" ||
      norm === "unknown" ||
      norm === '""' ||
      norm === "''"
    );
  });
}

function isObjectContainerSchemaType(typeName?: string): boolean {
  const norm = (typeName || "").trim().toLowerCase();
  return (
    norm === "object" ||
    norm === "json" ||
    norm === "jsonb" ||
    norm === "record" ||
    norm === "any" ||
    norm.startsWith("record<")
  );
}

function collectObjectSchemaPaths(
  obj: object,
  prefix: string,
  out: DeclaredSchemaPath[],
): void {
  for (const [key, val] of Object.entries(obj)) {
    const fullPath = prefix ? `${prefix}.${key}` : key;
    const isNestedObj =
      val !== null && typeof val === "object" && !Array.isArray(val);
    out.push({ path: fullPath, isObjectContainer: isNestedObj });
    if (isNestedObj) {
      collectObjectSchemaPaths(val, fullPath, out);
    }
  }
}

function readEpName(ep: ValidationEndpointLike): string | undefined {
  return "name" in ep && typeof ep.name === "string" ? ep.name : undefined;
}

function readEpType(ep: ValidationEndpointLike): string | undefined {
  return "type" in ep && typeof ep.type === "string" ? ep.type : undefined;
}

function readSchemaFieldsList(schemaObj: unknown): Array<{ name?: string; type?: string }> {
  if (!schemaObj || typeof schemaObj !== "object" || !("fields" in schemaObj)) return [];
  const fields = schemaObj.fields;
  if (!Array.isArray(fields)) return [];
  return fields
    .filter((f): f is { name?: unknown; type?: unknown } => Boolean(f) && typeof f === "object")
    .map((f) => ({
      name: typeof f.name === "string" ? f.name : undefined,
      type: typeof f.type === "string" ? f.type : undefined,
    }));
}

function readSchemaRawJson(schemaObj: unknown): string | undefined {
  if (!schemaObj || typeof schemaObj !== "object" || !("rawJson" in schemaObj)) return undefined;
  return typeof schemaObj.rawJson === "string" ? schemaObj.rawJson : undefined;
}

function readEndpointParamList(
  rawList: unknown,
): Array<{ name?: string; type?: string }> {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter((p): p is { name?: unknown; type?: unknown } => Boolean(p) && typeof p === "object")
    .map((p) => ({
      name: typeof p.name === "string" ? p.name : undefined,
      type: typeof p.type === "string" ? p.type : undefined,
    }));
}

function collectEndpointBodyPaths(ep: ValidationEndpointLike): DeclaredSchemaPath[] {
  const paths: DeclaredSchemaPath[] = [];
  const reqBody = "requestBody" in ep ? ep.requestBody : undefined;
  for (const f of readSchemaFieldsList(reqBody)) {
    if (f.name?.trim()) {
      paths.push({
        path: f.name.trim(),
        isObjectContainer: isObjectContainerSchemaType(f.type),
      });
    }
  }
  const epBody = "body" in ep && typeof ep.body === "string" ? ep.body : undefined;
  const rawJson = readSchemaRawJson(reqBody) || epBody;
  if (typeof rawJson === "string" && rawJson.trim()) {
    const parsed = parseSchemaJsonObject(rawJson);
    if (parsed) collectObjectSchemaPaths(parsed, "", paths);
  }
  return paths;
}

function collectEndpointResponsePaths(
  ep: ValidationEndpointLike,
  allNodes: readonly SectionValidationNode[] = [],
  endpoints?: readonly ValidationEndpointLike[],
): DeclaredSchemaPath[] {
  const rawSteps = Array.isArray((ep as { pipelineSteps?: unknown[] }).pipelineSteps)
    ? ((ep as { pipelineSteps: PipelineStepDraft[] }).pipelineSteps)
    : [];
  const flatSteps = flattenAllPipelineSteps(rawSteps);
  const hasStreaming = flatSteps.some(
    (s) =>
      s.enabled !== false &&
      Boolean((s as { langGraphStreamingEnabled?: boolean }).langGraphStreamingEnabled),
  );
  const returnStep = !hasStreaming
    ? flatSteps.find((s) => s.enabled !== false && s.type === "return_response")
    : undefined;

  if (returnStep && Array.isArray(returnStep.inputBindings) && returnStep.inputBindings.length > 0) {
    const bindings = returnStep.inputBindings;
    const first = bindings[0];
    if (
      bindings.length === 1 &&
      first &&
      (first.argName === "_spread" || !first.argName?.trim())
    ) {
      const firstSrc = first.source;
      if (firstSrc?.kind === "step_output" && "stepId" in firstSrc && typeof firstSrc.stepId === "string" && firstSrc.stepId) {
        const targetStep = flatSteps.find((s) => s.id === firstSrc.stepId);
        if (targetStep) {
          const priorOut = getPriorStepDeclaredOutputPaths(
            targetStep,
            allNodes as readonly ValidationNodeLike[],
            endpoints,
          );
          if (!priorOut.isOpenEnded && priorOut.paths.length > 0) {
            return priorOut.paths;
          }
        }
      }
    } else if (bindings.some((b) => Boolean(b.argName?.trim()) && b.argName?.trim() !== "_spread")) {
      const returnPaths: DeclaredSchemaPath[] = [];
      const seen = new Set<string>();
      for (const b of bindings) {
        const argName = b.argName?.trim();
        if (!argName || argName === "_spread") continue;
        const bSrc = b.source;
        if (!seen.has(argName)) {
          seen.add(argName);
          returnPaths.push({
            path: argName,
            isObjectContainer: bSrc?.kind === "step_output",
          });
        }
        if (bSrc?.kind === "step_output" && "stepId" in bSrc && typeof bSrc.stepId === "string" && bSrc.stepId) {
          const targetStep = flatSteps.find((s) => s.id === bSrc.stepId);
          if (targetStep) {
            const priorOut = getPriorStepDeclaredOutputPaths(
              targetStep,
              allNodes as readonly ValidationNodeLike[],
              endpoints,
            );
            for (const p of priorOut.paths) {
              const nested = `${argName}.${p.path}`;
              if (!seen.has(nested)) {
                seen.add(nested);
                returnPaths.push({
                  path: nested,
                  isObjectContainer: p.isObjectContainer,
                });
              }
            }
          }
        }
      }
      if (returnPaths.length > 0) return returnPaths;
    }
  }

  const paths: DeclaredSchemaPath[] = [];
  const resBody = "responseBody" in ep ? ep.responseBody : undefined;
  for (const f of readSchemaFieldsList(resBody)) {
    if (f.name?.trim()) {
      paths.push({
        path: f.name.trim(),
        isObjectContainer: isObjectContainerSchemaType(f.type),
      });
    }
  }
  const rawResFields = "responseFields" in ep && Array.isArray(ep.responseFields) ? ep.responseFields : undefined;
  for (const rf of readEndpointParamList(rawResFields)) {
    if (rf.name?.trim()) {
      paths.push({
        path: rf.name.trim(),
        isObjectContainer: isObjectContainerSchemaType(rf.type),
      });
    }
  }
  const rawResJson = readSchemaRawJson(resBody);
  if (typeof rawResJson === "string" && rawResJson.trim()) {
    const parsed = parseSchemaJsonObject(rawResJson);
    if (parsed) collectObjectSchemaPaths(parsed, "", paths);
  }
  return paths;
}

const BETTER_AUTH_STEP_OUTPUT_PATHS: DeclaredSchemaPath[] = [
  { path: "data", isObjectContainer: true },
  { path: "user", isObjectContainer: true },
  { path: "session", isObjectContainer: true },
  { path: "error", isObjectContainer: true },
  { path: "token" },
  { path: "url" },
];

const STORAGE_PUT_OUTPUT_PATHS: DeclaredSchemaPath[] = [
  { path: "presignedUrl" },
  { path: "signedUrl" },
  { path: "uploadUrl" },
  { path: "downloadUrl" },
  { path: "url" },
  { path: "fileUrl" },
  { path: "data", isObjectContainer: true },
  { path: "key" },
  { path: "fileKey" },
  { path: "id" },
];

interface ReturnSchemaPathField {
  name?: string;
  type?: string;
  nestedFields?: ReadonlyArray<ReturnSchemaPathField>;
}

function collectReturnSchemaPathsRecursive(
  fields: ReadonlyArray<ReturnSchemaPathField>,
  prefix: string,
  out: DeclaredSchemaPath[],
): void {
  for (const f of fields) {
    if (!f || typeof f !== "object" || !f.name?.trim()) continue;
    const fullPath = prefix ? `${prefix}.${f.name.trim()}` : f.name.trim();
    const hasNested = Array.isArray(f.nestedFields) && f.nestedFields.length > 0;
    out.push({
      path: fullPath,
      isObjectContainer: hasNested || isObjectContainerSchemaType(f.type),
    });
    if (hasNested && f.nestedFields) {
      collectReturnSchemaPathsRecursive(
        f.nestedFields,
        fullPath,
        out,
      );
    }
  }
}

function getFrontendStepOutputSchema(
  priorStep: ActionStepRecord,
  allNodes: readonly SectionValidationNode[],
  endpoints?: readonly ValidationEndpointLike[],
): { hasKnownSchema: boolean; paths: DeclaredSchemaPath[] } {
  const stepType = typeof priorStep.type === "string" ? priorStep.type : "";
  if (stepType === "api_call") {
    const ep = findLinkedEndpoint(priorStep, allNodes, endpoints);
    if (!ep) return { hasKnownSchema: false, paths: [] };
    const paths = collectEndpointResponsePaths(ep, allNodes, endpoints);
    return { hasKnownSchema: paths.length > 0, paths };
  }
  if (stepType === "auth") {
    return { hasKnownSchema: true, paths: BETTER_AUTH_STEP_OUTPUT_PATHS };
  }
  if (stepType === "storage_put") {
    return { hasKnownSchema: true, paths: STORAGE_PUT_OUTPUT_PATHS };
  }
  if (stepType === "transform") {
    const trId =
      typeof priorStep.transformerNodeId === "string"
        ? priorStep.transformerNodeId
        : undefined;
    const trRefId =
      typeof priorStep.transformerRefNodeId === "string"
        ? priorStep.transformerRefNodeId
        : undefined;
    const trName =
      typeof priorStep.transformerName === "string"
        ? priorStep.transformerName
        : undefined;
    const fnName = priorStep.functionRef?.name;

    let trNode = trId
      ? allNodes.find((n) => n.id === trId)
      : trRefId
        ? allNodes.find((n) => n.id === trRefId)
        : undefined;
    const trNodeData = readValidationNodeData(trNode);
    if (trNode?.type === "transformer_ref" && typeof trNodeData?.transformerRef === "string") {
      const refTarget = trNodeData.transformerRef;
      trNode =
        allNodes.find(
          (n) => {
            const nd = readValidationNodeData(n);
            return (
              n.type === "transformer" &&
              (n.id === refTarget || nd?.functionName === refTarget || nd?.label === refTarget)
            );
          },
        ) || trNode;
    }
    if (!trNode && (fnName || trName)) {
      trNode = allNodes.find(
        (n) => {
          const nd = readValidationNodeData(n);
          return (
            n.type === "transformer" &&
            ((fnName && (nd?.functionName === fnName || nd?.label === fnName)) ||
              (trName && (nd?.label === trName || nd?.functionName === trName)))
          );
        },
      );
    }

    const resolvedTrData = readValidationNodeData(trNode);
    const paths: DeclaredSchemaPath[] = [];
    if (
      resolvedTrData?.returnSchemaMode === "raw_json" &&
      typeof resolvedTrData?.returnSchemaRawJson === "string"
    ) {
      const parsed = parseSchemaJsonObject(resolvedTrData.returnSchemaRawJson);
      if (parsed) collectObjectSchemaPaths(parsed, "", paths);
    }
    if (Array.isArray(resolvedTrData?.returnSchema)) {
      collectReturnSchemaPathsRecursive(
        resolvedTrData.returnSchema as Parameter[],
        "",
        paths,
      );
    }
    const fnReturn = priorStep.functionRef?.returnSchema as
      | ReadonlyArray<ReturnSchemaPathField>
      | undefined;
    if (paths.length === 0 && Array.isArray(fnReturn)) {
      collectReturnSchemaPathsRecursive(fnReturn, "", paths);
    }
    return { hasKnownSchema: paths.length > 0, paths };
  }
  if (stepType === "websocket_emit" || stepType === "webrtc_emit") {
    const fnReturn = priorStep.functionRef?.returnSchema as
      | ReadonlyArray<ReturnSchemaPathField>
      | undefined;
    if (Array.isArray(fnReturn) && fnReturn.length > 0) {
      const paths: DeclaredSchemaPath[] = [];
      collectReturnSchemaPathsRecursive(fnReturn, "", paths);
      return { hasKnownSchema: true, paths };
    }
    return {
      hasKnownSchema: true,
      paths: [{ path: "emitted" }, { path: "event" }],
    };
  }
  return { hasKnownSchema: false, paths: [] };
}

function validatePrevResponseRef(params: {
  src: { stepId?: unknown; fieldPath?: unknown } | undefined;
  priorSteps: readonly ActionStepRecord[];
  allNodes: readonly SectionValidationNode[];
  endpoints?: readonly ValidationEndpointLike[];
  mismatches: SectionTypeMismatch[];
  sectionId: string;
  sectionName: string;
  actionId?: string;
  actionName: string;
  stepId?: string;
  label: string;
  expected?: string;
}): void {
  const {
    src,
    priorSteps,
    allNodes,
    endpoints,
    mismatches,
    sectionId,
    sectionName,
    actionId,
    actionName,
    stepId,
    label,
    expected = "string",
  } = params;
  if (!src) return;

  const refStepId = typeof src.stepId === "string" ? src.stepId.trim() : "";
  const fieldPath = typeof src.fieldPath === "string" ? src.fieldPath.trim() : "";

  if (priorSteps.length === 0) {
    mismatches.push({
      sectionId,
      sectionName,
      kind: "action",
      itemId: actionId,
      itemName: actionName,
      stepId,
      expected,
      actual: "undefined",
      message: `Action "${actionName}" ${label} uses prev_response with no preceding step (passes undefined).`,
    });
    return;
  }

  let matchedPrior: ActionStepRecord | undefined;
  if (refStepId) {
    matchedPrior = priorSteps.find((ps) => ps.id === refStepId);
    if (!matchedPrior) {
      mismatches.push({
        sectionId,
        sectionName,
        kind: "action",
        itemId: actionId,
        itemName: actionName,
        stepId,
        expected: "prior step id",
        actual: refStepId,
        message: `Action "${actionName}" ${label} references missing prior step "${refStepId}".`,
      });
      return;
    }
  } else {
    matchedPrior = [...priorSteps].reverse().find((ps) => {
      const t = typeof ps.type === "string" ? ps.type : "";
      return (
        t === "api_call" ||
        t === "transform" ||
        t === "auth" ||
        t === "storage_put" ||
        t === "websocket_emit" ||
        t === "webrtc_emit"
      );
    });
  }

  if (matchedPrior && fieldPath) {
    const schema = getFrontendStepOutputSchema(matchedPrior, allNodes, endpoints);
    if (schema.hasKnownSchema && schema.paths.length > 0) {
      if (!matchesDeclaredPath(fieldPath, schema.paths)) {
        const available = schema.paths
          .slice(0, 8)
          .map((p) => p.path)
          .join(", ");
        mismatches.push({
          sectionId,
          sectionName,
          kind: "action",
          itemId: actionId,
          itemName: actionName,
          stepId,
          expected: available || expected,
          actual: fieldPath,
          message: `Action "${actionName}" ${label} references field "${fieldPath}" which does not exist on prior step "${String(matchedPrior.name || matchedPrior.type || "step")}" (available: ${available}).`,
        });
      }
    }
  }
}

function parseTypeShape(rawType: string): { base: string; dims: number } {
  let t = rawType.trim();
  let dims = 0;
  while (true) {
    if (t.endsWith("[]")) {
      dims += 1;
      t = t.slice(0, -2).trim();
      continue;
    }
    const arrMatch = t.match(/^Array<(.+)>$/i);
    if (arrMatch && arrMatch[1]) {
      dims += 1;
      t = arrMatch[1].trim();
      continue;
    }
    break;
  }
  const lower = t.toLowerCase();
  if (lower === "array" || lower === "messages") {
    dims = Math.max(1, dims);
  }
  return { base: lower, dims };
}

function isBaseTypeCompatible(actualBase: string, targetBase: string): boolean {
  if (!actualBase || !targetBase) return true;
  if (
    actualBase === "any" ||
    actualBase === "unknown" ||
    targetBase === "any" ||
    targetBase === "unknown"
  ) {
    return true;
  }
  if (actualBase === targetBase) return true;
  if (targetBase === "array" || actualBase === "array") return true;
  if (
    (targetBase === "object" || targetBase === "json" || targetBase === "record") &&
    !["string", "number", "boolean", "void", "null", "undefined"].includes(actualBase)
  ) {
    return true;
  }
  if (
    (actualBase === "object" || actualBase === "json" || actualBase === "record") &&
    !["string", "number", "boolean", "void", "null", "undefined"].includes(targetBase)
  ) {
    return true;
  }
  if (targetBase.includes("|")) {
    return targetBase
      .split("|")
      .map((p) => p.trim())
      .some((p) => isBaseTypeCompatible(actualBase, p));
  }
  return false;
}

function isStoreValueTypeCompatible(
  actualType: string,
  targetType: string,
  actionOp: string,
): boolean {
  const actual = parseTypeShape(actualType);
  const target = parseTypeShape(targetType);
  if (
    actual.base === "any" ||
    actual.base === "unknown" ||
    target.base === "any" ||
    target.base === "unknown"
  ) {
    return true;
  }

  const op = actionOp.trim().toLowerCase();
  if (op === "remove" || op === "filter" || op === "pop" || op === "reset" || op === "clear" || op === "toggle") {
    return true;
  }

  const isAppendLikeOp =
    op === "append" ||
    op === "add" ||
    op === "prepend" ||
    op === "push" ||
    op === "insert" ||
    op.startsWith("append_") ||
    op.startsWith("add_") ||
    op.startsWith("prepend_") ||
    op.startsWith("push_") ||
    op.startsWith("insert_");
  if (isAppendLikeOp) {
    if (target.dims >= 1) {
      const dimsOk = actual.dims === target.dims || actual.dims === target.dims - 1;
      return dimsOk && isBaseTypeCompatible(actual.base, target.base);
    }
    return actual.dims === target.dims && isBaseTypeCompatible(actual.base, target.base);
  }

  if (
    actual.dims !== target.dims &&
    !(target.dims === 0 && (target.base === "object" || target.base === "json"))
  ) {
    return false;
  }
  return isBaseTypeCompatible(actual.base, target.base);
}

export function getActionStepTypeMismatches(
  steps: readonly (ActionStepInput | unknown)[],
  allNodes: readonly SectionValidationNode[],
  options?: {
    sectionId?: string;
    sectionName?: string;
    actionId?: string;
    actionName?: string;
    hasPriorProducerStep?: boolean;
    priorSteps?: readonly ActionStepInput[];
    endpoints?: readonly ValidationEndpointLike[];
    localHooks?: ReadonlyArray<{
      id?: string;
      name?: string;
      hookType?: string;
      valueType?: string;
      setterName?: string;
    }>;
  },
): SectionTypeMismatch[] {
  const mismatches: SectionTypeMismatch[] = [];
  const sectionId = options?.sectionId || "";
  const sectionName = options?.sectionName || "";
  const actionId = options?.actionId;
  const actionName = options?.actionName || "action";
  const endpoints = options?.endpoints;
  const priorSteps: ActionStepRecord[] = (options?.priorSteps || []).map(asActionStepRecord);
  let sawProducerStep = Boolean(options?.hasPriorProducerStep) || priorSteps.length > 0;

  const declaredVarTypes = new Map<string, string>();
  for (const ps of priorSteps) {
    if (
      ps.type === "variable" &&
      typeof ps.outputVariable === "string" &&
      ps.outputVariable.trim() &&
      typeof ps.variableType === "string" &&
      ps.variableType.trim()
    ) {
      declaredVarTypes.set(ps.outputVariable.trim(), ps.variableType.trim());
    }
  }
  for (const lh of options?.localHooks || []) {
    if (lh?.name && lh?.valueType) {
      declaredVarTypes.set(lh.name.trim(), lh.valueType.trim());
    }
  }
  for (const n of allNodes) {
    if (n.type !== "webPage") continue;
    const nData = readValidationNodeData(n);
    const secs = Array.isArray(nData?.sections) ? nData.sections : [];
    for (const sec of secs) {
      const matchesSection =
        (sectionId && sec.id === sectionId) ||
        (actionId &&
          Array.isArray(sec.actions) &&
          sec.actions.some((a) => a?.id === actionId));
      if (!matchesSection) continue;
      for (const lh of Array.isArray(sec.localHooks) ? sec.localHooks : []) {
        if (lh?.name && lh?.valueType && !declaredVarTypes.has(lh.name.trim())) {
          declaredVarTypes.set(lh.name.trim(), lh.valueType.trim());
        }
      }
      for (const st of Array.isArray(sec.stateObjects) ? sec.stateObjects : []) {
        if (st?.name && st?.type && !declaredVarTypes.has(st.name.trim())) {
          declaredVarTypes.set(st.name.trim(), normalizeTypeString(st.type, st.isArray));
        }
      }
    }
  }

  const readOrder = (v: unknown): number =>
    v && typeof v === "object" && "order" in v && typeof (v as { order?: unknown }).order === "number"
      ? (v as { order: number }).order
      : 0;
  const sorted = [...steps].sort((a, b) => readOrder(a) - readOrder(b));

  const checkSourcePrevResponse = (src: unknown, label: string, stepId?: string, expected?: string) => {
    if (!hasAnySourceConfigured(src)) return;
    if (src.kind === "prev_response") {
      validatePrevResponseRef({
        src: src as { stepId?: unknown; fieldPath?: unknown },
        priorSteps:
          sawProducerStep && priorSteps.length === 0
            ? [{ id: "__prior__", type: "api_call" }]
            : priorSteps,
        allNodes,
        endpoints,
        mismatches,
        sectionId,
        sectionName,
        actionId,
        actionName,
        stepId,
        label,
        expected,
      });
    }
  };

  for (const rawStep of sorted) {
    if (!rawStep || typeof rawStep !== "object") continue;
    const step = asActionStepRecord(rawStep as ActionStepInput);
    const stepType = typeof step.type === "string" ? step.type : "";
    const stepId = typeof step.id === "string" ? step.id : undefined;

    if (stepType === "api_call") {
      const ep = findLinkedEndpoint(step, allNodes, endpoints);
      const reqBindings = Array.isArray(step.requestBindings)
        ? step.requestBindings
        : [];
      for (const b of reqBindings) {
        const slot = b.slot || "body";
        const target = (b.targetField || "").trim();
        if (!hasAnySourceConfigured(b.source)) {
          mismatches.push({
            sectionId,
            sectionName,
            kind: "action",
            itemId: actionId,
            itemName: actionName,
            stepId,
            expected: "source",
            actual: "undefined",
            message: `Action "${actionName}" request binding (${slot}: "${target || "field"}") has no value source configured.`,
          });
        } else {
          checkSourcePrevResponse(
            b.source,
            `request binding (${slot}: "${target || "field"}")`,
            stepId,
          );
        }
      }

      if (ep) {
        const epName = readEpName(ep) || "";
        const epType = readEpType(ep);
        const pathParams = readEndpointParamList("pathParams" in ep ? ep.pathParams : undefined);
        const declaredPathNames = new Set<string>(
          [
            ...pathParams.map((p) => p.name?.trim()).filter((x): x is string => Boolean(x)),
            ...extractEndpointPathParams(epName).map((p) => p.trim()).filter(Boolean),
          ],
        );
        const bindings = (step.paramBindings ||
          (typeof step.pathParamBindings === "object" && !Array.isArray(step.pathParamBindings)
            ? step.pathParamBindings
            : undefined) ||
          {}) as Record<string, unknown>;
        const apiBindings = Array.isArray(step.apiBindings) ? step.apiBindings : [];
        for (const p of pathParams) {
          if (!p.name) continue;
          const boundVal = bindings[p.name];
          const apiBinding = apiBindings.find(
            (ab) => ab.name === p.name || ab.argName === p.name,
          );
          const reqPathBinding = reqBindings.find(
            (rb) => rb.slot === "path_param" && rb.targetField?.trim() === p.name,
          );
          const hasDirectVal =
            boundVal !== undefined && boundVal !== null && String(boundVal).trim() !== "";
          const hasApiBinding = apiBinding && hasAnySourceConfigured(apiBinding.source);
          const hasReqBinding = reqPathBinding && hasAnySourceConfigured(reqPathBinding.source);
          if (!hasDirectVal && !hasApiBinding && !hasReqBinding) {
            mismatches.push({
              sectionId,
              sectionName,
              kind: "action",
              itemId: actionId,
              itemName: actionName,
              stepId,
              expected: p.type || "string",
              actual: "undefined",
              message: `Action "${actionName}" is missing required path param "${p.name}" (${p.type || "string"}) for ${epName}.`,
            });
          }
        }

        const declaredQueryNames = new Set<string>(
          [
            ...readEndpointParamList("queryParams" in ep ? ep.queryParams : undefined)
              .map((q) => q.name?.trim())
              .filter((x): x is string => Boolean(x)),
            ...extractEndpointQueryParams(epName).map((q) => q.name.trim()).filter(Boolean),
          ],
        );
        const declaredBodyPaths = collectEndpointBodyPaths(ep);

        for (const b of reqBindings) {
          const target = (b.targetField || "").trim();
          if (!target) continue;
          if (b.slot === "path_param" && declaredPathNames.size > 0 && !declaredPathNames.has(target)) {
            mismatches.push({
              sectionId,
              sectionName,
              kind: "action",
              itemId: actionId,
              itemName: actionName,
              stepId,
              expected: Array.from(declaredPathNames).join(", "),
              actual: target,
              message: `Action "${actionName}" maps path param "${target}" which does not exist on ${epType || "GET"} ${epName}.`,
            });
          } else if (
            b.slot === "query_param" &&
            declaredQueryNames.size > 0 &&
            !declaredQueryNames.has(target)
          ) {
            mismatches.push({
              sectionId,
              sectionName,
              kind: "action",
              itemId: actionId,
              itemName: actionName,
              stepId,
              expected: Array.from(declaredQueryNames).join(", "),
              actual: target,
              message: `Action "${actionName}" maps query param "${target}" which does not exist on ${epType || "GET"} ${epName}.`,
            });
          } else if (
            (b.slot === "body" || !b.slot) &&
            declaredBodyPaths.length > 0 &&
            !matchesDeclaredPath(target, declaredBodyPaths)
          ) {
            const availableBody = declaredBodyPaths.map((d) => d.path).join(", ");
            mismatches.push({
              sectionId,
              sectionName,
              kind: "action",
              itemId: actionId,
              itemName: actionName,
              stepId,
              expected: availableBody,
              actual: target,
              message: `Action "${actionName}" maps request body field "${target}" which does not exist on ${epType || "POST"} ${epName} (available: ${availableBody}).`,
            });
          }
        }
      }
      sawProducerStep = true;
    } else if (stepType === "storage_put") {
      if (step.presignedUrlSource && typeof step.presignedUrlSource === "object") {
        validatePrevResponseRef({
          src: step.presignedUrlSource,
          priorSteps: sawProducerStep && priorSteps.length === 0 ? [{ id: "__prior__", type: "api_call" }] : priorSteps,
          allNodes,
          endpoints,
          mismatches,
          sectionId,
          sectionName,
          actionId,
          actionName,
          stepId,
          label: "presignedUrlSource",
          expected: "presignedUrl",
        });
      }
      sawProducerStep = true;
    } else if (stepType === "transform") {
      const tBindings = Array.isArray(step.transformBindings) ? step.transformBindings : [];
      const trId =
        typeof step.transformerNodeId === "string" ? step.transformerNodeId : undefined;
      const trRefId =
        typeof step.transformerRefNodeId === "string" ? step.transformerRefNodeId : undefined;
      const trName =
        typeof step.transformerName === "string" ? step.transformerName : undefined;
      const fnName = step.functionRef?.name;
      let trNode = trId
        ? allNodes.find((n) => n.id === trId)
        : trRefId
          ? allNodes.find((n) => n.id === trRefId)
          : undefined;
      const trNodeData = readValidationNodeData(trNode);
      if (trNode?.type === "transformer_ref" && typeof trNodeData?.transformerRef === "string") {
        const refTarget = trNodeData.transformerRef;
        trNode =
          allNodes.find((n) => {
            const nd = readValidationNodeData(n);
            return (
              n.type === "transformer" &&
              (n.id === refTarget || nd?.functionName === refTarget || nd?.label === refTarget)
            );
          }) || trNode;
      }
      if (!trNode && (fnName || trName)) {
        trNode = allNodes.find((n) => {
          const nd = readValidationNodeData(n);
          return (
            n.type === "transformer" &&
            ((fnName && (nd?.functionName === fnName || nd?.label === fnName)) ||
              (trName && (nd?.label === trName || nd?.functionName === trName)))
          );
        });
      }
      const resolvedTrData = readValidationNodeData(trNode);
      const inputSchema: Array<{ name?: string; type?: string; required?: boolean }> =
        Array.isArray(resolvedTrData?.inputSchema)
          ? (resolvedTrData.inputSchema as Array<{ name?: string; type?: string; required?: boolean }>)
          : Array.isArray(step.functionRef?.inputSchema)
            ? step.functionRef.inputSchema
            : [];

      for (const schemaParam of inputSchema) {
        const pName = schemaParam?.name?.trim();
        if (!pName || schemaParam.required === false) continue;
        const matchedBinding = tBindings.find((b) => b.argName?.trim() === pName);
        if (!matchedBinding || !hasAnySourceConfigured(matchedBinding.source)) {
          mismatches.push({
            sectionId,
            sectionName,
            kind: "action",
            itemId: actionId,
            itemName: actionName,
            stepId,
            expected: schemaParam.type || "string",
            actual: "undefined",
            message: `Action "${actionName}" transform "${String(fnName || trName || "transform")}" is missing required arg "${pName}" (${schemaParam.type || "string"}).`,
          });
        }
      }

      for (const b of tBindings) {
        const argLabel = b.argName || "arg";
        const schemaParam = inputSchema.find((p) => p?.name?.trim() === argLabel.trim());
        const expectedType = (schemaParam?.type || "").trim();
        const expectedLower = expectedType.toLowerCase();

        if (!hasAnySourceConfigured(b.source)) {
          mismatches.push({
            sectionId,
            sectionName,
            kind: "action",
            itemId: actionId,
            itemName: actionName,
            stepId,
            expected: expectedType || "string",
            actual: "undefined",
            message: `Action "${actionName}" transform arg "${argLabel}" has no source (passes undefined).`,
          });
        } else {
          checkSourcePrevResponse(b.source, `transform arg "${argLabel}"`, stepId);
          if (expectedLower && expectedLower !== "any" && expectedLower !== "unknown") {
            if (b.source?.kind === "event_target") {
              const isChecked =
                b.source.targetRef !== "event" &&
                (b.source.propPath || "").trim() === "checked";
              const actualEventType = isChecked ? "boolean" : "string";
              const compatible =
                actualEventType === expectedLower ||
                (actualEventType === "string" && expectedLower === "text") ||
                (actualEventType === "boolean" && expectedLower === "bool");
              if (!compatible) {
                mismatches.push({
                  sectionId,
                  sectionName,
                  kind: "action",
                  itemId: actionId,
                  itemName: actionName,
                  stepId,
                  expected: expectedType,
                  actual: actualEventType,
                  message: `Action "${actionName}" transform arg "${argLabel}" expects ${expectedType}, got ${actualEventType} from event_target.`,
                });
              }
            } else if (b.source?.kind === "state_var" && typeof b.source.stateKey === "string") {
              const stateKey = b.source.stateKey;
              const storeNodeId =
                typeof b.source.storeNodeId === "string" ? b.source.storeNodeId : undefined;
              let actualType: string | undefined;
              if (storeNodeId) {
                const stNode = allNodes.find(
                  (n) => n.id === storeNodeId && n.type === "state_store",
                );
                const stFields = readValidationNodeData(stNode)?.fields;
                actualType = (Array.isArray(stFields) ? stFields : []).find(
                  (f) => f.name === stateKey,
                )?.type;
              } else {
                for (const n of allNodes) {
                  if (n.type === "state_store") {
                    const stFields = readValidationNodeData(n)?.fields;
                    const found = (Array.isArray(stFields) ? stFields : []).find(
                      (f) => f.name === stateKey,
                    );
                    if (found?.type) {
                      actualType = found.type;
                      break;
                    }
                  }
                }
              }
              if (actualType) {
                const normExp = expectedLower.replace(/\s+/g, "");
                const normAct = actualType.trim().toLowerCase().replace(/\s+/g, "");
                const compatible =
                  normExp === normAct ||
                  normAct === "any" ||
                  normAct === "unknown" ||
                  (normExp === "string" && normAct === "text") ||
                  (normExp === "boolean" && normAct === "bool") ||
                  (normExp === "array" && normAct.endsWith("[]")) ||
                  (normAct === "array" && normExp.endsWith("[]"));
                if (!compatible) {
                  mismatches.push({
                    sectionId,
                    sectionName,
                    kind: "action",
                    itemId: actionId,
                    itemName: actionName,
                    stepId,
                    expected: expectedType,
                    actual: actualType,
                    message: `Action "${actionName}" transform arg "${argLabel}" expects ${expectedType}, got ${actualType} from "${stateKey}".`,
                  });
                }
              }
            }
          }
        }
      }
      if (step.responseSource && typeof step.responseSource === "object") {
        validatePrevResponseRef({
          src: step.responseSource,
          priorSteps: sawProducerStep && priorSteps.length === 0 ? [{ id: "__prior__", type: "api_call" }] : priorSteps,
          allNodes,
          endpoints,
          mismatches,
          sectionId,
          sectionName,
          actionId,
          actionName,
          stepId,
          label: "responseSource",
        });
      }
      sawProducerStep = true;
    } else if (stepType === "websocket_emit") {
      const wsBindings = Array.isArray(step.websocketBindings) ? step.websocketBindings : [];
      for (const b of wsBindings) {
        const argLabel = b.argName || "arg";
        if (!hasAnySourceConfigured(b.source)) {
          mismatches.push({
            sectionId,
            sectionName,
            kind: "action",
            itemId: actionId,
            itemName: actionName,
            stepId,
            expected: "string",
            actual: "undefined",
            message: `Action "${actionName}" websocket arg "${argLabel}" has no source (passes undefined).`,
          });
        } else {
          checkSourcePrevResponse(b.source, `websocket arg "${argLabel}"`, stepId);
        }
      }
      sawProducerStep = true;
    } else if (stepType === "webrtc_emit") {
      const rtcBindings = Array.isArray(step.webrtcBindings) ? step.webrtcBindings : [];
      for (const b of rtcBindings) {
        const argLabel = b.argName || "arg";
        if (!hasAnySourceConfigured(b.source)) {
          mismatches.push({
            sectionId,
            sectionName,
            kind: "action",
            itemId: actionId,
            itemName: actionName,
            stepId,
            expected: "string",
            actual: "undefined",
            message: `Action "${actionName}" webrtc arg "${argLabel}" has no source (passes undefined).`,
          });
        } else {
          checkSourcePrevResponse(b.source, `webrtc arg "${argLabel}"`, stepId);
        }
      }
      sawProducerStep = true;
    } else if (stepType === "state_mutation") {
      const src = step.stateValueSource;
      const targetKind =
        step.stateTargetKind === "store" || Boolean(step.stateStoreNodeId) ? "store" : "local";
      const stateKey = typeof step.stateKey === "string" ? step.stateKey.trim() : "";
      const rawActionName =
        typeof step.stateActionName === "string" ? step.stateActionName.trim() : "";
      const rawUpdateType =
        typeof step.stateUpdateType === "string" ? step.stateUpdateType.trim() : "";
      const op = rawActionName || rawUpdateType;

      let targetFieldType: string | undefined;
      let matchedStoreField: GlobalStoreField | undefined;
      let matchedStoreActionParams: Array<{ name?: string; type?: string; required?: boolean }> = [];
      if (targetKind === "store") {
        const storeRef =
          typeof step.stateStoreNodeId === "string" ? step.stateStoreNodeId.trim() : "";
        const storeNodes = allNodes.filter((n) => n.type === "state_store");
        const matchedStore = storeRef
          ? storeNodes.find((n) => {
              if (n.id === storeRef) return true;
              const nd = readValidationNodeData(n);
              const sName = typeof nd?.storeName === "string" ? nd.storeName.trim().toLowerCase() : "";
              const lbl = typeof nd?.label === "string" ? nd.label.trim().toLowerCase() : "";
              return sName === storeRef.toLowerCase() || lbl === storeRef.toLowerCase();
            })
          : undefined;

        if (!storeRef) {
          mismatches.push({
            sectionId,
            sectionName,
            kind: "action",
            itemId: actionId,
            itemName: actionName,
            stepId,
            expected: "Existing StateStoreNode",
            actual: "undefined",
            message: `Action "${actionName}" state mutation "${stateKey || "state"}" is missing a target StateStoreNode.`,
          });
        } else if (!matchedStore) {
          mismatches.push({
            sectionId,
            sectionName,
            kind: "action",
            itemId: actionId,
            itemName: actionName,
            stepId,
            expected: "Existing StateStoreNode",
            actual: storeRef,
            message: `Action "${actionName}" state mutation "${stateKey || "state"}" references missing StateStore "${storeRef}".`,
          });
        } else if (matchedStore) {
          const storeData = readValidationNodeData(matchedStore);
          const storeLabel = String(storeData?.storeName || storeData?.label || matchedStore.id);
          const fields = Array.isArray(storeData?.fields)
            ? (storeData.fields as GlobalStoreField[])
            : [];
          const targetFieldId =
            typeof step.stateTargetFieldId === "string" ? step.stateTargetFieldId.trim() : "";
          const matchedField =
            (targetFieldId ? fields.find((f) => f.id === targetFieldId) : undefined) ||
            (stateKey
              ? fields.find((f) => (f.name || "").trim().toLowerCase() === stateKey.toLowerCase())
              : undefined);

          if (!matchedField) {
            mismatches.push({
              sectionId,
              sectionName,
              kind: "action",
              itemId: actionId,
              itemName: actionName,
              stepId,
              expected: fields.map((f) => f.name).filter(Boolean).join(", ") || "field",
              actual: stateKey || targetFieldId || "undefined",
              message: `Action "${actionName}" state mutation references missing field "${stateKey || targetFieldId || "state"}" on StateStore "${storeLabel}".`,
            });
          } else {
            matchedStoreField = matchedField;
            targetFieldType = normalizeTypeString(matchedField.type, matchedField.isArray);
            const storeActions = Array.isArray(storeData?.actions)
              ? (storeData.actions as Array<{
                  id?: string;
                  name?: string;
                  targetFieldId?: string;
                  targetFieldName?: string;
                  actionType?: string;
                  parameters?: Array<{ name?: string; type?: string; required?: boolean }>;
                }>)
              : undefined;
            const { actions: validActions } = resolveStateStoreFieldActions(
              matchedField,
              storeActions,
            );
            const matchedActionObj = op
              ? storeActions?.find(
                  (a) =>
                    (a.name || "").trim().toLowerCase() === op.toLowerCase() &&
                    (!a.targetFieldId || a.targetFieldId === matchedField.id),
                )
              : undefined;
            if (Array.isArray(matchedActionObj?.parameters)) {
              matchedStoreActionParams = matchedActionObj.parameters.filter((p) =>
                Boolean(p?.name?.trim()),
              );
            }
            if (!op) {
              mismatches.push({
                sectionId,
                sectionName,
                kind: "action",
                itemId: actionId,
                itemName: actionName,
                stepId,
                expected: validActions.join(", "),
                actual: "undefined",
                message: `Action "${actionName}" state mutation "${matchedField.name}" has no reducer dispatch action selected (available: ${validActions.join(", ")}).`,
              });
            } else if (!resolveCanonicalStoreAction(op, matchedField, storeActions)) {
              mismatches.push({
                sectionId,
                sectionName,
                kind: "action",
                itemId: actionId,
                itemName: actionName,
                stepId,
                expected: validActions.join(", "),
                actual: op,
                message: `Action "${actionName}" state mutation "${matchedField.name}" dispatches unsupported action "${op}" on "${storeLabel}" (available: ${validActions.join(", ")}).`,
              });
            }
          }
        }
      } else if (stateKey) {
        targetFieldType = declaredVarTypes.get(stateKey);
      }

      const effectiveOp = op || "set";
      const isValueless = isValuelessReducerAction(effectiveOp);
      const reducerInputFields =
        targetKind === "store" && Array.isArray(matchedStoreField?.reducerInputFields)
          ? matchedStoreField.reducerInputFields.filter((f) => Boolean(f?.name?.trim()))
          : [];
      const payloadBindings = Array.isArray(step.statePayloadBindings)
        ? step.statePayloadBindings
        : [];

      const validateStateSource = (
        valSrc: FrontendActionStepLike["stateValueSource"],
        expectedType: string | undefined,
        opForTypeCheck: string,
        labelSuffix: string,
      ) => {
        const srcKind = valSrc && typeof valSrc.kind === "string" ? valSrc.kind : "";
        const literalVal =
          valSrc && "value" in valSrc ? valSrc.value : undefined;
        if (
          srcKind === "literal" &&
          (literalVal === undefined ||
            literalVal === null ||
            String(literalVal).trim() === "")
        ) {
          mismatches.push({
            sectionId,
            sectionName,
            kind: "action",
            itemId: actionId,
            itemName: actionName,
            stepId,
            expected: expectedType || "string",
            actual: "undefined",
            message: `Action "${actionName}" state mutation "${stateKey || "state"}"${labelSuffix} has empty literal value (passes undefined).`,
          });
        } else if (
          srcKind === "literal" &&
          expectedType &&
          !isValueless &&
          !["remove", "filter"].includes(opForTypeCheck.toLowerCase())
        ) {
          const targetShape = parseTypeShape(expectedType);
          if (targetShape.dims === 0 && targetShape.base === "boolean") {
            const valStr = String(literalVal).trim().toLowerCase();
            if (typeof literalVal !== "boolean" && valStr !== "true" && valStr !== "false") {
              mismatches.push({
                sectionId,
                sectionName,
                kind: "action",
                itemId: actionId,
                itemName: actionName,
                stepId,
                expected: "boolean",
                actual: String(literalVal),
                message: `Action "${actionName}" state mutation "${stateKey || "state"}"${labelSuffix} expects boolean, but literal "${String(literalVal)}" is not a boolean.`,
              });
            }
          } else if (targetShape.dims === 0 && targetShape.base === "number") {
            if (
              typeof literalVal !== "number" &&
              (String(literalVal).trim() === "" || Number.isNaN(Number(literalVal)))
            ) {
              mismatches.push({
                sectionId,
                sectionName,
                kind: "action",
                itemId: actionId,
                itemName: actionName,
                stepId,
                expected: "number",
                actual: String(literalVal),
                message: `Action "${actionName}" state mutation "${stateKey || "state"}"${labelSuffix} expects number, but literal "${String(literalVal)}" is not a number.`,
              });
            }
          }
        } else if (srcKind === "state_var" && valSrc) {
          const srcKey =
            "stateKey" in valSrc && typeof valSrc.stateKey === "string"
              ? valSrc.stateKey.trim()
              : "";
          if (!srcKey) {
            mismatches.push({
              sectionId,
              sectionName,
              kind: "action",
              itemId: actionId,
              itemName: actionName,
              stepId,
              expected: expectedType || "stateKey",
              actual: "undefined",
              message: `Action "${actionName}" state mutation "${stateKey || "state"}"${labelSuffix} has empty state_var key.`,
            });
          } else {
            let actualVarType: string | undefined;
            const srcStoreRef =
              "storeNodeId" in valSrc && typeof valSrc.storeNodeId === "string"
                ? valSrc.storeNodeId.trim()
                : "";
            const srcSourceType =
              "sourceType" in valSrc && typeof valSrc.sourceType === "string"
                ? valSrc.sourceType
                : "";
            if (srcSourceType === "store" || srcStoreRef) {
              const storeNodes = allNodes.filter((n) => n.type === "state_store");
              const srcStore = srcStoreRef
                ? storeNodes.find((n) => n.id === srcStoreRef)
                : storeNodes.find((n) => {
                    const nd = readValidationNodeData(n);
                    const fs = Array.isArray(nd?.fields) ? (nd.fields as GlobalStoreField[]) : [];
                    return fs.some((f) => (f.name || "").trim().toLowerCase() === srcKey.toLowerCase());
                  });
              if (srcStoreRef && !srcStore) {
                mismatches.push({
                  sectionId,
                  sectionName,
                  kind: "action",
                  itemId: actionId,
                  itemName: actionName,
                  stepId,
                  expected: "Existing StateStoreNode",
                  actual: srcStoreRef,
                  message: `Action "${actionName}" state mutation "${stateKey || "state"}"${labelSuffix} references missing source StateStore "${srcStoreRef}".`,
                });
              } else if (srcStore) {
                const nd = readValidationNodeData(srcStore);
                const fs = Array.isArray(nd?.fields) ? (nd.fields as GlobalStoreField[]) : [];
                const srcField = fs.find(
                  (f) => (f.name || "").trim().toLowerCase() === srcKey.toLowerCase(),
                );
                if (!srcField) {
                  mismatches.push({
                    sectionId,
                    sectionName,
                    kind: "action",
                    itemId: actionId,
                    itemName: actionName,
                    stepId,
                    expected: fs.map((f) => f.name).filter(Boolean).join(", ") || "field",
                    actual: srcKey,
                    message: `Action "${actionName}" state mutation "${stateKey || "state"}"${labelSuffix} references missing source field "${srcKey}" on StateStore "${String(nd?.storeName || nd?.label || srcStore.id)}".`,
                  });
                } else {
                  actualVarType = normalizeTypeString(srcField.type, srcField.isArray);
                }
              }
            } else {
              actualVarType = declaredVarTypes.get(srcKey);
              if (!actualVarType) {
                for (const n of allNodes) {
                  if (n.type !== "state_store") continue;
                  const nd = readValidationNodeData(n);
                  const fs = Array.isArray(nd?.fields) ? (nd.fields as GlobalStoreField[]) : [];
                  const hit = fs.find(
                    (f) => (f.name || "").trim().toLowerCase() === srcKey.toLowerCase(),
                  );
                  if (hit) {
                    actualVarType = normalizeTypeString(hit.type, hit.isArray);
                    break;
                  }
                }
              }
            }

            if (
              actualVarType &&
              expectedType &&
              !isValueless &&
              !isStoreValueTypeCompatible(actualVarType, expectedType, opForTypeCheck)
            ) {
              mismatches.push({
                sectionId,
                sectionName,
                kind: "action",
                itemId: actionId,
                itemName: actionName,
                stepId,
                expected: expectedType,
                actual: actualVarType,
                message: `Action "${actionName}" state mutation "${stateKey || "state"}"${labelSuffix} (${effectiveOp}) maps "${srcKey}" (${actualVarType}) to incompatible target type "${expectedType}".`,
              });
            }
          }
        } else {
          checkSourcePrevResponse(
            valSrc,
            `state mutation "${String(step.stateKey || "state")}"${labelSuffix}`,
            stepId,
            expectedType,
          );
        }
      };

      if (!isValueless && payloadBindings.length > 0) {
        for (const pf of reducerInputFields) {
          if (!pf.required) continue;
          const matchedBinding = payloadBindings.find(
            (b) => (b.argName || "").trim().toLowerCase() === pf.name.trim().toLowerCase(),
          );
          if (!matchedBinding || !hasAnySourceConfigured(matchedBinding.source)) {
            mismatches.push({
              sectionId,
              sectionName,
              kind: "action",
              itemId: actionId,
              itemName: actionName,
              stepId,
              expected: pf.type || "string",
              actual: "undefined",
              message: `Action "${actionName}" state mutation "${stateKey || "state"}" (${effectiveOp}) is missing required payload field "${pf.name}" (${pf.type || "string"}).`,
            });
          }
        }
        for (const b of payloadBindings) {
          const argLabel = (b.argName || "").trim();
          const matchedPf = reducerInputFields.find(
            (pf) => pf.name.trim().toLowerCase() === argLabel.toLowerCase(),
          );
          const expectedPfType =
            matchedPf?.type || (targetKind === "store" ? undefined : targetFieldType);
          if (!hasAnySourceConfigured(b.source)) {
            mismatches.push({
              sectionId,
              sectionName,
              kind: "action",
              itemId: actionId,
              itemName: actionName,
              stepId,
              expected: expectedPfType || "value",
              actual: "undefined",
              message: `Action "${actionName}" state mutation "${stateKey || "state"}" payload.${argLabel || "field"} (${effectiveOp}) has no value source configured.`,
            });
          } else {
            validateStateSource(
              b.source,
              expectedPfType,
              "set",
              argLabel ? ` payload.${argLabel}` : "",
            );
          }
        }
      } else if (!isValueless && reducerInputFields.length > 0 && hasAnySourceConfigured(src)) {
        const singleExpectedType =
          reducerInputFields.length === 1
            ? reducerInputFields[0]!.type
            : targetKind === "store"
              ? undefined
              : targetFieldType;
        validateStateSource(
          src,
          singleExpectedType,
          reducerInputFields.length === 1 ? "set" : effectiveOp,
          "",
        );
      } else if (!isValueless && !hasAnySourceConfigured(src)) {
        mismatches.push({
          sectionId,
          sectionName,
          kind: "action",
          itemId: actionId,
          itemName: actionName,
          stepId,
          expected:
            (reducerInputFields.length === 1
              ? reducerInputFields[0]!.type
              : targetKind === "store"
                ? "payload"
                : targetFieldType) || "value",
          actual: "undefined",
          message: `Action "${actionName}" state mutation "${stateKey || "state"}" (${effectiveOp}) has no value source configured.`,
        });
      } else if (!isValueless) {
        const singleActionParamType =
          targetKind === "store" && matchedStoreActionParams.length === 1
            ? matchedStoreActionParams[0]?.type?.trim() || undefined
            : undefined;
        validateStateSource(
          src,
          targetKind === "store" ? singleActionParamType : targetFieldType,
          singleActionParamType ? "set" : effectiveOp,
          "",
        );
      }
    } else if (stepType === "auth") {
      checkSourcePrevResponse(step.authEmailSource, "auth email source", stepId);
      checkSourcePrevResponse(step.authPasswordSource, "auth password source", stepId);
      checkSourcePrevResponse(step.authNameSource, "auth name source", stepId);
      checkSourcePrevResponse(step.authOrgIdSource, "auth orgId source", stepId);
      sawProducerStep = true;
    } else if (stepType === "navigation") {
      for (const b of Array.isArray(step.pathParamBindings) ? step.pathParamBindings : []) {
        checkSourcePrevResponse(b.source, `navigation path param "${b.paramName || "param"}"`, stepId);
      }
      for (const b of Array.isArray(step.queryParamBindings) ? step.queryParamBindings : []) {
        checkSourcePrevResponse(b.source, `navigation query param "${b.key || "key"}"`, stepId);
      }
    } else if (stepType === "update_query_params") {
      checkSourcePrevResponse(step.queryParamValueSource, `query param "${String(step.queryParamKey || "key")}"`, stepId);
      for (const u of Array.isArray(step.queryParamsUpdates) ? step.queryParamsUpdates : []) {
        checkSourcePrevResponse(u.valueSource, `query param "${u.key || "key"}"`, stepId);
      }
    } else if (stepType === "browser_storage") {
      checkSourcePrevResponse(step.storageValueSource, `browser storage "${String(step.storageKey || "key")}"`, stepId);
    } else if (stepType === "variable") {
      if (
        typeof step.outputVariable === "string" &&
        step.outputVariable.trim() &&
        typeof step.variableType === "string" &&
        step.variableType.trim()
      ) {
        declaredVarTypes.set(step.outputVariable.trim(), step.variableType.trim());
      }
      checkSourcePrevResponse(step.variableSource, `variable "${String(step.outputVariable || "var")}"`, stepId);
      sawProducerStep = true;
    } else if (stepType === "loop") {
      checkSourcePrevResponse(step.loopSource, "loop collection source", stepId);
    } else if (stepType === "early_return") {
      checkSourcePrevResponse(step.returnValueSource, "early_return value source", stepId);
    } else if (stepType === "hook_call") {
      const hookNodeId = typeof step.hookNodeId === "string" ? step.hookNodeId : undefined;
      const hookId = typeof step.hookId === "string" ? step.hookId : undefined;
      const isLocalSectionHook = Boolean(hookNodeId?.startsWith("local:section:"));
      const isLocalPageHook = Boolean(hookNodeId?.startsWith("local:page:"));

      let hookSourceExists = false;
      let hookItem:
        | {
            id?: string;
            name?: string;
            hookType?: string;
            valueType?: string;
            setterName?: string;
          }
        | undefined;

      if (isLocalSectionHook) {
        const targetSecId = hookNodeId!.slice("local:section:".length);
        if (options?.localHooks && (!sectionId || targetSecId === sectionId)) {
          hookSourceExists = true;
          hookItem = hookId
            ? options.localHooks.find((h) => h.id === hookId)
            : undefined;
        } else {
          for (const n of allNodes) {
            const nData = readValidationNodeData(n);
            if (n.type !== "webPage" || !Array.isArray(nData?.sections)) continue;
            const sec = nData.sections.find(
              (s) => s.id === targetSecId,
            );
            if (sec) {
              hookSourceExists = true;
              const secHooks = Array.isArray(sec.localHooks) ? sec.localHooks : [];
              hookItem = hookId ? secHooks.find((h) => h.id === hookId) : undefined;
              break;
            }
          }
        }
      } else if (isLocalPageHook) {
        const targetPageId = hookNodeId!.slice("local:page:".length);
        const pageNode = allNodes.find(
          (n) => n.id === targetPageId && n.type === "webPage",
        );
        const pageData = readValidationNodeData(pageNode);
        if (pageNode) {
          hookSourceExists = true;
          const pageHooks: HookItem[] = Array.isArray(pageData?.localHooks)
            ? (pageData.localHooks as HookItem[])
            : [];
          hookItem = hookId ? pageHooks.find((h) => h.id === hookId) : undefined;
        }
      } else {
        const hookNode = hookNodeId
          ? allNodes.find((n) => n.id === hookNodeId && n.type === "hook")
          : undefined;
        const hookNodeData = readValidationNodeData(hookNode);
        hookSourceExists = Boolean(hookNode);
        const reactHooks: HookItem[] =
          hookNode && Array.isArray(hookNodeData?.reactHooks)
            ? (hookNodeData.reactHooks as HookItem[])
            : [];
        hookItem = hookId
          ? reactHooks.find((h) => h.id === hookId)
          : undefined;
      }

      const hookName = hookItem?.name || String(step.hookName || "hook");
      const mode =
        hookItem?.hookType === "useState"
          ? "setter"
          : hookItem?.hookType === "useReducer"
            ? "dispatch"
            : typeof step.hookCallMode === "string"
              ? step.hookCallMode
              : "call";

      if (hookNodeId && !hookSourceExists) {
        mismatches.push({
          sectionId,
          sectionName,
          kind: "action",
          itemId: actionId,
          itemName: actionName,
          stepId,
          expected: "hook",
          actual: "missing",
          message: `Action "${actionName}" hook call "${hookName}" references a missing ${isLocalSectionHook ? "section" : isLocalPageHook ? "page" : "Hook"} hook source.`,
        });
      } else if (hookSourceExists && hookId && !hookItem) {
        mismatches.push({
          sectionId,
          sectionName,
          kind: "action",
          itemId: actionId,
          itemName: actionName,
          stepId,
          expected: "hook",
          actual: "missing",
          message: `Action "${actionName}" hook call "${hookName}" references a missing hook variable.`,
        });
      } else if (mode === "setter") {
        const expectedType = (hookItem?.valueType || "").trim();
        const setterLabel =
          hookItem?.setterName?.trim() ||
          String(
            step.hookSetterName ||
              `set${hookName.charAt(0).toUpperCase()}${hookName.slice(1)}`,
          );
        const src = step.hookValueSource;

        if (!hasAnySourceConfigured(src)) {
          mismatches.push({
            sectionId,
            sectionName,
            kind: "action",
            itemId: actionId,
            itemName: actionName,
            stepId,
            expected: expectedType || "value",
            actual: "undefined",
            message: `Action "${actionName}" ${setterLabel}() has no value source configured.`,
          });
        } else if (src?.kind === "literal") {
          const rawVal =
            src.value === undefined || src.value === null
              ? ""
              : String(src.value).trim();
          if (!rawVal) {
            if (!typeAllowsEmptyStringLiteral(expectedType)) {
              mismatches.push({
                sectionId,
                sectionName,
                kind: "action",
                itemId: actionId,
                itemName: actionName,
                stepId,
                expected: expectedType || "value",
                actual: "empty",
                message: `Action "${actionName}" ${setterLabel}() has an empty literal value${expectedType ? ` (expected ${expectedType})` : ""}.`,
              });
            }
          } else if (expectedType) {
            const lower = expectedType.toLowerCase();
            let literalError: string | null = null;
            if (lower === "number" && Number.isNaN(Number(rawVal))) {
              literalError = `expected number, got literal "${rawVal}"`;
            } else if (lower === "boolean" && rawVal !== "true" && rawVal !== "false") {
              literalError = `expected boolean, got literal "${rawVal}"`;
            } else if (
              expectedType.endsWith("[]") ||
              lower === "array" ||
              lower.startsWith("array<")
            ) {
              try {
                const parsed = JSON.parse(rawVal);
                if (!Array.isArray(parsed)) {
                  literalError = `expected ${expectedType} (JSON array), got non-array`;
                }
              } catch {
                literalError = `expected ${expectedType} (valid JSON array), got literal "${rawVal}"`;
              }
            } else if (lower === "object" || lower.startsWith("record<")) {
              try {
                const parsed = JSON.parse(rawVal);
                if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
                  literalError = `expected ${expectedType} (JSON object), got non-object`;
                }
              } catch {
                literalError = `expected ${expectedType} (valid JSON object), got literal "${rawVal}"`;
              }
            }

            if (literalError) {
              mismatches.push({
                sectionId,
                sectionName,
                kind: "action",
                itemId: actionId,
                itemName: actionName,
                stepId,
                expected: expectedType,
                actual: "literal",
                message: `Action "${actionName}" ${setterLabel}() type mismatch: ${literalError}.`,
              });
            }
          }
        } else if (src?.kind === "prev_response") {
          checkSourcePrevResponse(
            src,
            `${setterLabel}()`,
            stepId,
            expectedType || "value",
          );
        } else if (src?.kind === "state_var" && expectedType) {
          const stateKey = typeof src.stateKey === "string" ? src.stateKey : "";
          const storeNodeId =
            typeof src.storeNodeId === "string" ? src.storeNodeId : undefined;
          let actualType: string | undefined;

          if (storeNodeId) {
            const storeNode = allNodes.find(
              (n) => n.id === storeNodeId && n.type === "state_store",
            );
            const storeFields = readValidationNodeData(storeNode)?.fields;
            const field = (Array.isArray(storeFields) ? storeFields : []).find((f) => f.name === stateKey);
            actualType = field?.type;
          } else {
            for (const n of allNodes) {
              if (n.type === "state_store") {
                const nFields = readValidationNodeData(n)?.fields;
                const field = (Array.isArray(nFields) ? nFields : []).find((f) => f.name === stateKey);
                if (field?.type) {
                  actualType = field.type;
                  break;
                }
              }
            }
          }

          if (actualType) {
            const normExp = expectedType.replace(/\s+/g, "").toLowerCase();
            const normAct = actualType.replace(/\s+/g, "").toLowerCase();
            const compatible =
              normExp === normAct ||
              normExp === "any" ||
              normAct === "any" ||
              normExp === "unknown" ||
              (normExp === "array" && normAct.endsWith("[]")) ||
              (normAct === "array" && normExp.endsWith("[]"));
            if (!compatible) {
              mismatches.push({
                sectionId,
                sectionName,
                kind: "action",
                itemId: actionId,
                itemName: actionName,
                stepId,
                expected: expectedType,
                actual: actualType,
                message: `Action "${actionName}" ${setterLabel}() type mismatch: expected ${expectedType}, got ${actualType} from "${stateKey}".`,
              });
            }
          }
        }
      } else if (mode === "dispatch") {
        const src = step.hookValueSource;
        checkSourcePrevResponse(src, "dispatch payload", stepId, "payload");
      } else {
        const hBindings = Array.isArray(step.hookBindings) ? step.hookBindings : [];
        for (const b of hBindings) {
          const argLabel = ("paramName" in b && typeof b.paramName === "string" ? b.paramName : undefined) || b.argName || "arg";
          if (!hasAnySourceConfigured(b.source)) {
            mismatches.push({
              sectionId,
              sectionName,
              kind: "action",
              itemId: actionId,
              itemName: actionName,
              stepId,
              expected: "string",
              actual: "undefined",
              message: `Action "${actionName}" hook "${hookName}" arg "${argLabel}" has no source configured.`,
            });
          } else {
            checkSourcePrevResponse(b.source, `hook "${hookName}" arg "${argLabel}"`, stepId);
          }
        }
        sawProducerStep = true;
      }
    }

    for (const nestedKey of [
      "thenSteps",
      "elseSteps",
      "onExecutingSteps",
      "onSuccessSteps",
      "onErrorSteps",
      "loopSteps",
      "trySteps",
      "catchSteps",
    ] as const) {
      const nestedSteps = step[nestedKey];
      if (Array.isArray(nestedSteps)) {
        mismatches.push(
          ...getActionStepTypeMismatches(nestedSteps, allNodes, {
            sectionId,
            sectionName,
            actionId,
            actionName,
            hasPriorProducerStep: sawProducerStep,
            priorSteps: [...priorSteps, step],
            endpoints,
            localHooks: options?.localHooks,
          }),
        );
      }
    }
    if (Array.isArray(step.parallelBranches)) {
      for (const branch of step.parallelBranches) {
        if (branch && Array.isArray(branch.steps)) {
          mismatches.push(
            ...getActionStepTypeMismatches(branch.steps, allNodes, {
              sectionId,
              sectionName,
              actionId,
              actionName,
              hasPriorProducerStep: sawProducerStep,
              priorSteps: [...priorSteps, step],
              endpoints,
              localHooks: options?.localHooks,
            }),
          );
        }
      }
    }
    priorSteps.push(step);
  }

  return mismatches;
}

export function getWebPageSectionTypeMismatches(
  section: PageSection,
  allNodes: readonly SectionValidationNode[],
  options?: { endpoints?: readonly ValidationEndpointLike[] },
): SectionTypeMismatch[] {
  const mismatches: SectionTypeMismatch[] = [];
  const sectionName = section.name || section.id;
  const { knownTypeIds, knownTypeNames } = collectKnownTypes(allNodes);
  const hasTypeRegistry = knownTypeIds.size > 0 || knownTypeNames.size > 0;
  const states = section.stateObjects || [];

  // 1. Check stateObjects against TypesNode / entities and backing StateStore fields
  for (const st of states) {
    const rawType = normalizeTypeString(st.type, st.isArray);
    const baseKey = normalizeTypeKey(st.type);

    if (
      hasTypeRegistry &&
      baseKey &&
      !PRIMITIVE_OR_BUILTIN_TYPES.has(baseKey) &&
      !/^record<|[\s|&{}<>()=>]/.test(baseKey) &&
      !(st.customTypeId && knownTypeIds.has(st.customTypeId)) &&
      !knownTypeNames.has(baseKey)
    ) {
      mismatches.push({
        sectionId: section.id,
        sectionName,
        kind: "state",
        itemId: st.id,
        itemName: st.name,
        expected: "Defined custom type in TypesNode or Entity",
        actual: rawType,
        message: `State "${st.name}" uses undefined type "${rawType}".`,
      });
    }

    const backing = findBackingStoreField(st, allNodes);
    if (backing) {
      const storeFieldType = normalizeTypeString(backing.field.type, backing.field.isArray);
      if (
        rawType &&
        storeFieldType &&
        rawType.toLowerCase() !== storeFieldType.toLowerCase()
      ) {
        mismatches.push({
          sectionId: section.id,
          sectionName,
          kind: "state",
          itemId: st.id,
          itemName: st.name,
          expected: storeFieldType,
          actual: rawType,
          message: `State "${st.name}" (${rawType}) mismatches store "${backing.storeName}.${backing.field.name}" (${storeFieldType}).`,
        });
      }
    }
  }

  // 2. Check componentBindings against their bound stateObjects / store fields
  const checkComponentBinding = (comp: SectionComponentBinding) => {
    const pm = comp.propMappings;
    const expectedType =
      comp.componentType === "chat"
        ? "ChatMessage[]"
        : comp.componentType === "sidebar" || comp.componentType === "topbar"
          ? "NavItem[]"
          : undefined;
    if (!expectedType) return;

    const boundStateName =
      comp.componentType === "chat"
        ? (typeof pm?.chatMessagesBinding === "string" && pm.chatMessagesBinding.trim()) ||
          comp.valueStateName
        : (typeof pm?.sidebarNavBinding === "string" && pm.sidebarNavBinding.trim()) ||
          comp.valueStateName;
    if (!boundStateName) return;

    const boundState = states.find(
      (st) =>
        (comp.valueStateId && st.id === comp.valueStateId) ||
        st.name.trim().toLowerCase() === boundStateName.trim().toLowerCase(),
    );
    if (!boundState) return;

    const actualType = normalizeTypeString(boundState.type, boundState.isArray);
    const expectedBase = normalizeTypeKey(expectedType);
    const actualBase = normalizeTypeKey(boundState.type);
    if (UNTYPED_GENERIC_TYPES.has(actualType.toLowerCase()) || actualBase !== expectedBase) {
      mismatches.push({
        sectionId: section.id,
        sectionName,
        kind: "component",
        itemId: comp.id,
        itemName: comp.name || comp.componentType,
        expected: expectedType,
        actual: actualType || "unknown",
        message: `${comp.componentType} "${comp.name || comp.componentType}" expects ${expectedType}, but "${boundState.name}" is ${actualType || "untyped"}.`,
      });
    }
  };

  for (const comp of section.componentBindings || []) {
    checkComponentBinding(comp);
  }

  for (const act of section.actions || []) {
    const storeBindings = [
      ...(Array.isArray(act.storeActionBindings) ? act.storeActionBindings : []),
      ...(act.storeActionBinding && !act.storeActionBindings?.length ? [act.storeActionBinding] : []),
    ];
    for (const sb of storeBindings) {
      if (sb.updateSource === "static" && (!sb.customValue || !String(sb.customValue).trim())) {
        mismatches.push({
          sectionId: section.id,
          sectionName,
          kind: "action",
          itemId: act.id,
          itemName: act.name,
          expected: sb.targetFieldType || "string",
          actual: "undefined",
          message: `Action "${act.name}" store update "${sb.actionName || sb.targetFieldName || "action"}" has static source with empty value (passes undefined).`,
        });
      }
      if (sb.actionType === "custom" && sb.parameterMappings) {
        for (const [paramKey, paramPath] of Object.entries(sb.parameterMappings)) {
          if (!paramPath || !String(paramPath).trim()) {
            mismatches.push({
              sectionId: section.id,
              sectionName,
              kind: "action",
              itemId: act.id,
              itemName: act.name,
              expected: "string",
              actual: "undefined",
              message: `Action "${act.name}" store action "${sb.actionName || "custom"}" param "${paramKey}" is unbound (passes undefined).`,
            });
          }
        }
      }
    }

    if (Array.isArray(act.actionSteps)) {
      mismatches.push(
        ...getActionStepTypeMismatches(act.actionSteps, allNodes, {
          sectionId: section.id,
          sectionName,
          actionId: act.id,
          actionName: act.name,
          localHooks: section.localHooks,
          endpoints: options?.endpoints,
        }),
      );
    }
  }

  if (Array.isArray(section.localHooks) && section.localHooks.length > 0) {
    mismatches.push(
      ...collectHookInitialValueMismatches(section.localHooks, allNodes, {
        sectionId: section.id,
        sectionName,
        scopeLabel: "Hook",
      }),
    );
  }

  return mismatches;
}

export function buildCustomTypeMap(
  allNodes: readonly SectionValidationNode[],
): Map<string, CustomTypeItem> {
  const map = new Map<string, CustomTypeItem>();
  for (const n of allNodes) {
    const nData = readValidationNodeData(n);
    if (n.type === "types" && Array.isArray(nData?.types)) {
      for (const t of nData.types) {
        const key = t?.name?.trim();
        if (key && !map.has(key)) {
          map.set(key, t);
        }
      }
    }
  }
  return map;
}

export function splitTopLevelUnion(rawType: string): string[] {
  const parts: string[] = [];
  let depthAngle = 0;
  let depthBrace = 0;
  let depthParen = 0;
  let depthBracket = 0;
  let quote: string | null = null;
  let current = "";
  for (let i = 0; i < rawType.length; i += 1) {
    const ch = rawType[i]!;
    if (quote) {
      current += ch;
      if (ch === quote && rawType[i - 1] !== "\\") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === "<") depthAngle += 1;
    else if (ch === ">") depthAngle = Math.max(0, depthAngle - 1);
    else if (ch === "{") depthBrace += 1;
    else if (ch === "}") depthBrace = Math.max(0, depthBrace - 1);
    else if (ch === "(") depthParen += 1;
    else if (ch === ")") depthParen = Math.max(0, depthParen - 1);
    else if (ch === "[") depthBracket += 1;
    else if (ch === "]") depthBracket = Math.max(0, depthBracket - 1);

    if (
      ch === "|" &&
      depthAngle === 0 &&
      depthBrace === 0 &&
      depthParen === 0 &&
      depthBracket === 0
    ) {
      if (current.trim()) parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

interface ParsedObjectField {
  name: string;
  type: string;
  required: boolean;
  enumValues?: string[];
}

function parseRawInterfaceFields(rawCode: string): ParsedObjectField[] {
  const braceStart = rawCode.indexOf("{");
  const braceEnd = rawCode.lastIndexOf("}");
  if (braceStart === -1 || braceEnd <= braceStart) return [];
  const body = rawCode.slice(braceStart + 1, braceEnd);
  const fields: ParsedObjectField[] = [];
  body
    .split(/[;\n]+/)
    .map((line) => line.trim())
    .forEach((line) => {
      if (!line || line.startsWith("//") || line.startsWith("/*")) return;
      const match = line.match(/^([a-zA-Z_$][a-zA-Z0-9_$]*)(\??)\s*:\s*(.+?)\s*,?$/);
      if (match && match[1] && match[3]) {
        fields.push({
          name: match[1],
          type: match[3].trim(),
          required: match[2] !== "?",
        });
      }
    });
  return fields;
}

function extractArrayElementType(rawType: string): string | null {
  const trimmed = rawType.trim();
  if (trimmed.toLowerCase() === "array") return null;
  if (trimmed.endsWith("[]")) {
    let elem = trimmed.slice(0, -2).trim();
    if (elem.startsWith("(") && elem.endsWith(")")) {
      elem = elem.slice(1, -1).trim();
    }
    return elem || null;
  }
  const genericMatch = /^Array<(.+)>$/i.exec(trimmed);
  if (genericMatch?.[1]) {
    return genericMatch[1].trim();
  }
  return null;
}

function extractRecordValueType(rawType: string): string | null {
  const trimmed = rawType.trim();
  const match = /^Record<(.+)>$/i.exec(trimmed);
  if (!match?.[1]) return null;
  const inner = match[1];
  let depthAngle = 0;
  let depthBrace = 0;
  let depthParen = 0;
  let depthBracket = 0;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i]!;
    if (ch === "<") depthAngle += 1;
    else if (ch === ">") depthAngle = Math.max(0, depthAngle - 1);
    else if (ch === "{") depthBrace += 1;
    else if (ch === "}") depthBrace = Math.max(0, depthBrace - 1);
    else if (ch === "(") depthParen += 1;
    else if (ch === ")") depthParen = Math.max(0, depthParen - 1);
    else if (ch === "[") depthBracket += 1;
    else if (ch === "]") depthBracket = Math.max(0, depthBracket - 1);
    else if (
      ch === "," &&
      depthAngle === 0 &&
      depthBrace === 0 &&
      depthParen === 0 &&
      depthBracket === 0
    ) {
      return inner.slice(i + 1).trim() || null;
    }
  }
  return null;
}

function extractStringLiteralType(rawType: string): string | null {
  const trimmed = rawType.trim();
  const dbl = /^"([^"]*)"$/.exec(trimmed);
  if (dbl) return dbl[1]!;
  const sgl = /^'([^']*)'$/.exec(trimmed);
  if (sgl) return sgl[1]!;
  return null;
}

function resolveTypeAliasTarget(
  customType: CustomTypeItem,
): string | null {
  if (customType.kind !== "type") return null;
  if (customType.typeAliasValue?.trim()) return customType.typeAliasValue.trim();
  const allFields = customType.fields || [];
  if (allFields.length > 0 && allFields.every((f) => !f.name?.trim())) {
    return allFields
      .map((f) => {
        const isArr = Boolean(f.isArray || f.type?.endsWith("[]"));
        const base = (f.type || "string").replace(/\[\]$/, "").trim();
        return isArr ? `${base}[]` : base;
      })
      .join(" | ");
  }
  if ((!customType.fields || customType.fields.length === 0) && customType.rawCode) {
    const aliasMatch = customType.rawCode.match(/=\s*([^;]+);?$/m);
    if (aliasMatch?.[1] && !aliasMatch[1].trim().startsWith("{")) {
      return aliasMatch[1].trim();
    }
  }
  return null;
}

function typeAllowsUndefined(
  rawType: string,
  customTypeMap?: Map<string, CustomTypeItem>,
  visited = new Set<string>(),
): boolean {
  const type = rawType.trim() || "string";
  if (visited.has(type)) return false;
  const nextVisited = new Set(visited);
  nextVisited.add(type);

  const unionParts = splitTopLevelUnion(type);
  if (unionParts.length > 1) {
    return unionParts.some((p) => typeAllowsUndefined(p, customTypeMap, nextVisited));
  }
  const lower = type.toLowerCase();
  if (lower === "undefined" || lower === "any" || lower === "unknown") return true;

  const customType = customTypeMap?.get(type);
  if (customType) {
    const alias = resolveTypeAliasTarget(customType);
    if (alias) return typeAllowsUndefined(alias, customTypeMap, nextVisited);
  }
  return false;
}

function validateParsedJsonAgainstType(
  val: unknown,
  rawType: string,
  customTypeMap?: Map<string, CustomTypeItem>,
  depth = 0,
  path = "value",
  inlineEnumValues?: string[],
): string | null {
  if (depth > 8) return null;
  const type = rawType.trim() || "any";
  const lower = type.toLowerCase();

  const unionParts = splitTopLevelUnion(type);
  if (unionParts.length > 1) {
    const matched = unionParts.some(
      (part) =>
        validateParsedJsonAgainstType(val, part, customTypeMap, depth + 1, path) === null,
    );
    return matched ? null : `${path} does not match union type ${type}.`;
  }

  if (lower === "any" || lower === "unknown") return null;
  if (lower === "null") {
    return val === null ? null : `${path} expected null.`;
  }
  if (lower === "undefined") {
    return `${path} expected undefined (not representable in JSON).`;
  }

  const strLit = extractStringLiteralType(type);
  if (strLit !== null) {
    return val === strLit ? null : `${path} expected literal "${strLit}".`;
  }
  if (lower === "true" || lower === "false") {
    const expectedBool = lower === "true";
    return val === expectedBool ? null : `${path} expected ${lower}.`;
  }
  if (/^-?\d+(?:\.\d+)?$/.test(type)) {
    return val === Number(type) ? null : `${path} expected ${type}.`;
  }

  if (lower === "enum") {
    if (typeof val !== "string") {
      return `${path} expected an enum string.`;
    }
    if (inlineEnumValues && inlineEnumValues.length > 0 && !inlineEnumValues.includes(val)) {
      return `${path} expected one of: ${inlineEnumValues.map((v) => `"${v}"`).join(" | ")}.`;
    }
    return null;
  }

  if (lower === "string") {
    return typeof val === "string" ? null : `${path} expected a string.`;
  }
  if (lower === "number" || lower === "bigint") {
    return typeof val === "number" && Number.isFinite(val)
      ? null
      : `${path} expected a ${type}.`;
  }
  if (lower === "boolean") {
    return typeof val === "boolean" ? null : `${path} expected a boolean.`;
  }

  const isArrayType =
    lower === "array" || lower.endsWith("[]") || lower.startsWith("array<");
  if (isArrayType) {
    if (!Array.isArray(val)) {
      return `${path} expected an array (${type}).`;
    }
    const elemType = extractArrayElementType(type);
    if (elemType) {
      for (let i = 0; i < val.length; i += 1) {
        const err = validateParsedJsonAgainstType(
          val[i],
          elemType,
          customTypeMap,
          depth + 1,
          `${path}[${i}]`,
          inlineEnumValues,
        );
        if (err) return err;
      }
    }
    return null;
  }

  const customType = customTypeMap?.get(type);
  if (customType) {
    if (customType.kind === "enum" && customType.enumValues?.length) {
      return typeof val === "string" && customType.enumValues.includes(val)
        ? null
        : `${path} expected one of: ${customType.enumValues.map((v) => `"${v}"`).join(" | ")}.`;
    }
    const alias = resolveTypeAliasTarget(customType);
    if (alias) {
      return validateParsedJsonAgainstType(val, alias, customTypeMap, depth + 1, path);
    }
    if (!val || typeof val !== "object" || Array.isArray(val)) {
      return `${path} expected an object (${type}).`;
    }
    const obj = val as Record<string, unknown>;
    const structuredFields: ParsedObjectField[] = (customType.fields || [])
      .filter((f) => !f.isOmitted && f.name)
      .map((f) => ({
        name: f.name,
        type: f.isArray ? `${f.type}[]` : f.type,
        required: f.required !== false,
        enumValues: f.enumValues,
      }));
    const fields =
      structuredFields.length > 0
        ? structuredFields
        : customType.rawCode
          ? parseRawInterfaceFields(customType.rawCode)
          : [];
    if (fields.length > 0) {
      for (const f of fields) {
        if (f.required && !(f.name in obj)) {
          return `${path} is missing required field "${f.name}" for type ${type}.`;
        }
      }
      if (structuredFields.length > 0) {
        const fieldMap = new Map(fields.map((f) => [f.name, f]));
        for (const [k, v] of Object.entries(obj)) {
          const def = fieldMap.get(k);
          if (!def) {
            return `${path} has unknown property "${k}" for type ${type}.`;
          }
          const err = validateParsedJsonAgainstType(
            v,
            def.type,
            customTypeMap,
            depth + 1,
            `${path}.${k}`,
            def.enumValues,
          );
          if (err) return err;
        }
      }
    }
    return null;
  }

  if (!val || typeof val !== "object" || Array.isArray(val)) {
    return `${path} expected an object (${type}).`;
  }

  const recordValType = extractRecordValueType(type);
  if (recordValType) {
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      const err = validateParsedJsonAgainstType(
        v,
        recordValType,
        customTypeMap,
        depth + 1,
        `${path}.${k}`,
      );
      if (err) return err;
    }
  } else if (type.trim().startsWith("{") && type.trim().endsWith("}")) {
    const inlineFields = parseRawInterfaceFields(type);
    const obj = val as Record<string, unknown>;
    for (const f of inlineFields) {
      if (f.required && !(f.name in obj)) {
        return `${path} is missing required field "${f.name}".`;
      }
    }
    const fieldMap = new Map(inlineFields.map((f) => [f.name, f]));
    for (const [k, v] of Object.entries(obj)) {
      const def = fieldMap.get(k);
      if (def) {
        const err = validateParsedJsonAgainstType(
          v,
          def.type,
          customTypeMap,
          depth + 1,
          `${path}.${k}`,
        );
        if (err) return err;
      }
    }
  }

  return null;
}

export function getDefaultInitialValueForType(
  rawType: string,
  customTypeMap?: Map<string, CustomTypeItem>,
  depth = 0,
): string {
  const type = rawType.trim() || "string";
  const unionParts = splitTopLevelUnion(type);
  if (unionParts.length > 1) {
    if (unionParts.some((p) => p.toLowerCase() === "undefined")) return "undefined";
    if (unionParts.some((p) => p.toLowerCase() === "null")) return "null";
    return getDefaultInitialValueForType(unionParts[0] || "string", customTypeMap, depth + 1);
  }

  const lower = type.toLowerCase();
  if (lower === "string") return '""';
  if (lower === "number" || lower === "bigint") return "0";
  if (lower === "boolean") return "false";
  if (lower === "null") return "null";
  if (lower === "undefined") return "undefined";
  if (lower === "array" || lower.endsWith("[]") || lower.startsWith("array<")) {
    return "[]";
  }
  if (lower === "object" || lower.startsWith("record<") || lower.startsWith("{")) {
    return "{}";
  }
  if (lower === "any" || lower === "unknown") return "undefined";

  const strLit = extractStringLiteralType(type);
  if (strLit !== null) return JSON.stringify(strLit);
  if (lower === "true" || lower === "false") return lower;
  if (/^-?\d+(?:\.\d+)?$/.test(type)) return type;

  const customType = customTypeMap?.get(type);
  if (customType && depth < 3) {
    if (customType.kind === "enum" && customType.enumValues && customType.enumValues.length > 0) {
      return JSON.stringify(customType.enumValues[0]);
    }
    const alias = resolveTypeAliasTarget(customType);
    if (alias) {
      return getDefaultInitialValueForType(alias, customTypeMap, depth + 1);
    }
    const activeFields = (customType.fields || []).filter((f) => !f.isOmitted && f.name);
    if (activeFields.length > 0) {
      const entries = activeFields.map((field) => {
        if (field.defaultValue !== undefined && field.defaultValue.trim() !== "") {
          const defVal = field.defaultValue.trim();
          const fieldType = field.isArray ? `${field.type}[]` : field.type;
          const formatted = validateHookInitialValue(defVal, fieldType, customTypeMap).formatted;
          return `${JSON.stringify(field.name)}: ${formatted}`;
        }
        const fieldType = field.isArray ? `${field.type}[]` : field.type;
        const val = getDefaultInitialValueForType(fieldType, customTypeMap, depth + 1);
        return `${JSON.stringify(field.name)}: ${val}`;
      });
      return `{ ${entries.join(", ")} }`;
    }
    if (customType.rawCode) {
      const rawFields = parseRawInterfaceFields(customType.rawCode);
      if (rawFields.length > 0) {
        const entries = rawFields.map(
          (f) =>
            `${JSON.stringify(f.name)}: ${getDefaultInitialValueForType(f.type, customTypeMap, depth + 1)}`,
        );
        return `{ ${entries.join(", ")} }`;
      }
    }
    return "{}";
  }

  return "{}";
}

function validateHookInitialValueInner(
  rawValue: string,
  rawType: string,
  customTypeMap?: Map<string, CustomTypeItem>,
  visited = new Set<string>(),
): { formatted: string; error: string | null } {
  const value = rawValue.trim();
  const type = rawType.trim() || "string";
  const lower = type.toLowerCase();

  if (!value) {
    if (typeAllowsUndefined(type, customTypeMap, visited)) {
      return { formatted: "", error: null };
    }
    return {
      formatted: "",
      error: `Initial value is required for type ${type} (empty defaults to undefined).`,
    };
  }

  if (visited.has(type)) {
    return { formatted: value, error: null };
  }
  const nextVisited = new Set(visited);
  nextVisited.add(type);

  const unionParts = splitTopLevelUnion(type);
  if (unionParts.length > 1) {
    // Evaluate specific types before generic `string` / `any` / `unknown` so
    // literals like `42` or `null` match `number`/`null` in `string | number | null`.
    const ordered = [...unionParts].sort((a, b) => {
      const rank = (t: string) => {
        const tl = t.trim().toLowerCase();
        if (tl === "any" || tl === "unknown") return 2;
        if (tl === "string") return 1;
        return 0;
      };
      return rank(a) - rank(b);
    });
    const memberResults = ordered.map((part) =>
      validateHookInitialValueInner(value, part, customTypeMap, nextVisited),
    );
    const match = memberResults.find((r) => !r.error);
    if (match) return match;
    return {
      formatted: value,
      error: `Value does not match any member of union type ${type}.`,
    };
  }

  if (lower === "any" || lower === "unknown") {
    return { formatted: value, error: null };
  }

  if (lower === "null") {
    return value === "null"
      ? { formatted: "null", error: null }
      : { formatted: value, error: `Expected "null" for type null.` };
  }

  if (lower === "undefined") {
    return value === "undefined"
      ? { formatted: "undefined", error: null }
      : { formatted: value, error: `Expected "undefined" for type undefined.` };
  }

  const strLit = extractStringLiteralType(type);
  if (strLit !== null) {
    const isQuoted =
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2);
    const unquoted = isQuoted ? value.slice(1, -1) : value;
    if (unquoted === strLit) {
      return { formatted: JSON.stringify(strLit), error: null };
    }
    return { formatted: value, error: `Expected literal ${type}.` };
  }
  if (lower === "true" || lower === "false") {
    return value === lower
      ? { formatted: lower, error: null }
      : { formatted: value, error: `Expected "${lower}" for type ${type}.` };
  }
  if (/^-?\d+(?:\.\d+)?$/.test(type)) {
    const num = Number(value);
    return Number.isFinite(num) && num === Number(type)
      ? { formatted: value, error: null }
      : { formatted: value, error: `Expected ${type} for type ${type}.` };
  }

  if (lower === "string") {
    if (value === "null" || value === "undefined") {
      return {
        formatted: value,
        error: `Expected a string literal for type ${type}, got ${value}.`,
      };
    }
    const startsWithQuote = value.startsWith('"') || value.startsWith("'") || value.startsWith("`");
    const isQuoted =
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2) ||
      (value.startsWith("`") && value.endsWith("`") && value.length >= 2);
    if (startsWithQuote && !isQuoted) {
      return {
        formatted: value,
        error: `Unterminated string literal for type ${type}.`,
      };
    }
    return {
      formatted: isQuoted ? value : JSON.stringify(value),
      error: null,
    };
  }

  if (lower === "number" || lower === "bigint") {
    if (lower === "bigint" && /^-?\d+n$/.test(value)) {
      return { formatted: value, error: null };
    }
    const num = Number(value);
    if (!Number.isFinite(num)) {
      return {
        formatted: value,
        error: `Expected a valid ${type} literal (e.g. 0, 42, 3.14).`,
      };
    }
    return { formatted: value, error: null };
  }

  if (lower === "boolean") {
    if (value === "true" || value === "false") {
      return { formatted: value, error: null };
    }
    return {
      formatted: value,
      error: `Expected "true" or "false" for type ${type}.`,
    };
  }

  const isArrayType =
    lower === "array" || lower.endsWith("[]") || lower.startsWith("array<");
  if (isArrayType) {
    if (!value.startsWith("[")) {
      return {
        formatted: value,
        error: `Expected an array literal (e.g. []) for type ${type}.`,
      };
    }
    try {
      const parsed: unknown = JSON.parse(value);
      if (!Array.isArray(parsed)) {
        return {
          formatted: value,
          error: `Expected an array literal (e.g. []) for type ${type}.`,
        };
      }
      const elemType = extractArrayElementType(type);
      if (elemType) {
        for (let i = 0; i < parsed.length; i += 1) {
          const elemErr = validateParsedJsonAgainstType(
            parsed[i],
            elemType,
            customTypeMap,
            0,
            `Element at index ${i}`,
          );
          if (elemErr) {
            return { formatted: value, error: elemErr };
          }
        }
      }
      return { formatted: JSON.stringify(parsed), error: null };
    } catch {
      return {
        formatted: value,
        error: `Invalid JSON array syntax for type ${type} (e.g. ["a", "b"]).`,
      };
    }
  }

  const customType = customTypeMap?.get(type);
  if (customType) {
    const alias = resolveTypeAliasTarget(customType);
    if (alias) {
      return validateHookInitialValueInner(value, alias, customTypeMap, nextVisited);
    }
    if (customType.kind === "enum" && customType.enumValues && customType.enumValues.length > 0) {
      const stripped = value.replace(/^['"]|['"]$/g, "");
      if (customType.enumValues.includes(stripped)) {
        return { formatted: JSON.stringify(stripped), error: null };
      }
      return {
        formatted: value,
        error: `Expected one of: ${customType.enumValues.map((v) => `"${v}"`).join(" | ")}.`,
      };
    }
  }

  if (!value.startsWith("{")) {
    return {
      formatted: value,
      error: `Expected an object literal (e.g. {}) for type ${type}.`,
    };
  }
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        formatted: value,
        error: `Expected an object literal (e.g. {}) for type ${type}.`,
      };
    }
    const objErr = validateParsedJsonAgainstType(
      parsed,
      type,
      customTypeMap,
      0,
      `Value`,
    );
    if (objErr) {
      return { formatted: value, error: objErr };
    }
    return { formatted: JSON.stringify(parsed), error: null };
  } catch {
    return {
      formatted: value,
      error: `Invalid JSON object syntax for type ${type} (e.g. {"key": "value"}).`,
    };
  }
}

export function validateHookInitialValue(
  rawValue: string,
  rawType: string,
  customTypeMap?: Map<string, CustomTypeItem>,
): { formatted: string; error: string | null } {
  return validateHookInitialValueInner(rawValue, rawType, customTypeMap);
}

export function getHookInitialValueError(
  hook: Pick<HookItem, "hookType" | "valueType" | "initialValue">,
  customTypeMap?: Map<string, CustomTypeItem>,
): string | null {
  if (hook.hookType === "useState") {
    if (hook.initialValue === undefined) return null;
    return validateHookInitialValue(
      hook.initialValue,
      hook.valueType || "string",
      customTypeMap,
    ).error;
  }
  if (
    hook.hookType === "useReducer" ||
    hook.hookType === "useActionState" ||
    hook.hookType === "useOptimistic"
  ) {
    if (!hook.valueType?.trim() || hook.initialValue === undefined || hook.initialValue.trim() === "") {
      return null;
    }
    return validateHookInitialValue(hook.initialValue, hook.valueType, customTypeMap).error;
  }
  if (hook.hookType === "useRef") {
    const rawInit = hook.initialValue?.trim() ?? "";
    if (!hook.valueType?.trim() || !rawInit || rawInit === "null" || rawInit === "undefined") {
      return null;
    }
    return validateHookInitialValue(rawInit, hook.valueType, customTypeMap).error;
  }
  return null;
}

function collectHookInitialValueMismatches(
  hooks: readonly HookItem[],
  allNodes: readonly SectionValidationNode[],
  options: { sectionId: string; sectionName: string; scopeLabel: string },
): SectionTypeMismatch[] {
  const customTypeMap = buildCustomTypeMap(allNodes);
  const mismatches: SectionTypeMismatch[] = [];
  for (const hook of hooks) {
    const err = getHookInitialValueError(hook, customTypeMap);
    if (err) {
      mismatches.push({
        sectionId: options.sectionId,
        sectionName: options.sectionName,
        kind: "hook",
        itemId: hook.id,
        itemName: hook.name,
        expected: hook.valueType || "string",
        actual: hook.initialValue ?? "",
        message: `${options.scopeLabel} "${hook.name}" initial value mismatch: ${err}`,
      });
    }
  }
  return mismatches;
}

function collectHookScopeMetadata(
  sections: readonly PageSection[],
  pageLocalHooks?: readonly HookItem[],
): { hookVarNames: Set<string>; hookSourceNames: Set<string> } {
  const hookVarNames = new Set<string>();
  const hookSourceNames = new Set<string>(["section hooks", "app hooks", "zone hooks"]);

  for (const lh of pageLocalHooks || []) {
    if (lh.name) hookVarNames.add(lh.name.trim().toLowerCase());
    if (lh.setterName) hookVarNames.add(lh.setterName.trim().toLowerCase());
  }

  for (const sec of sections) {
    if (sec.name) hookSourceNames.add(`${sec.name} hooks`.trim().toLowerCase());
    for (const lh of sec.localHooks || []) {
      if (lh.name) hookVarNames.add(lh.name.trim().toLowerCase());
      if (lh.setterName) hookVarNames.add(lh.setterName.trim().toLowerCase());
    }
    for (const hr of sec.hookRefs || []) {
      if (hr.hookName) hookVarNames.add(hr.hookName.trim().toLowerCase());
    }
    for (const st of sec.stateObjects || []) {
      if (st.sourceType === "hook" || Boolean(st.hookId)) {
        if (st.name) hookVarNames.add(st.name.trim().toLowerCase());
        if (st.hookName) {
          const lower = st.hookName.trim().toLowerCase();
          hookSourceNames.add(lower);
          hookSourceNames.add(`${lower} hooks`);
        }
      }
    }
  }

  return { hookVarNames, hookSourceNames };
}

function isHookBackedStoreName(
  storeName: string | undefined,
  stateName: string | undefined,
  hookMeta: { hookVarNames: Set<string>; hookSourceNames: Set<string> },
): boolean {
  if (stateName && hookMeta.hookVarNames.has(stateName.trim().toLowerCase())) {
    return true;
  }
  if (!storeName) return false;
  const trimmed = storeName.trim().toLowerCase();
  if (!trimmed) return false;
  return (
    hookMeta.hookSourceNames.has(trimmed) ||
    trimmed.startsWith("local:section:") ||
    /\s+hooks?$/i.test(trimmed)
  );
}

/**
 * Validates Studio v2 tree state bindings (`repeat`, `visibilityRule`, `bindings`,
 * `collectionConfig.itemsBinding`, `valueStateName`, `disabledStateName`,
 * `loadingStateName`, `propMappings`, and setter `eventBindings`) against
 * existing `StateStoreNode` definitions so stale/deleted store fields surface
 * immediately in the UI and canvas audits before codegen fails.
 */
export function getStudioTreeMismatches(
  studioRoot: StudioFrameNode | null | undefined,
  sections: readonly PageSection[],
  allNodes: readonly SectionValidationNode[],
  pageLocalHooks?: readonly HookItem[],
): SectionTypeMismatch[] {
  if (!studioRoot) return [];

  const mismatches: SectionTypeMismatch[] = [];
  const seen = new Set<string>();
  const hookMeta = collectHookScopeMetadata(sections, pageLocalHooks);
  const allSectionStates = sections.flatMap((s) => s.stateObjects || []);
  const sectionNameById = new Map(sections.map((s) => [s.id, s.name || s.id]));
  const storeNodes = allNodes.filter((n) => n.type === "state_store");

  const findStoreNode = (storeName?: string, storeId?: string) => {
    if (storeId) {
      const byId = storeNodes.find((n) => n.id === storeId);
      if (byId) return byId;
    }
    const key = (storeName || "").trim().toLowerCase();
    if (!key) return undefined;
    return storeNodes.find((n) => {
      const nData = readValidationNodeData(n);
      const sName = String(nData?.storeName || "").trim().toLowerCase();
      const lbl = String(nData?.label || "").trim().toLowerCase();
      return sName === key || lbl === key;
    });
  };

  const checkStoreStateRef = (params: {
    node: StudioNode;
    sectionId: string;
    refLabel: string;
    stateName?: string;
    storeName?: string;
    stateId?: string;
    sourceType?: "local" | "store";
  }) => {
    const rawState = params.stateName?.trim();
    if (!rawState) return;
    if (params.sourceType === "local") return;
    if (isHookBackedStoreName(params.storeName, rawState, hookMeta)) return;

    const matchingStateObj = allSectionStates.find(
      (s) =>
        (params.stateId && s.id === params.stateId) ||
        s.name.trim().toLowerCase() === rawState.toLowerCase(),
    );
    if (matchingStateObj?.sourceType === "hook" || Boolean(matchingStateObj?.hookId)) {
      return;
    }

    const resolvedStoreName = params.storeName?.trim() || matchingStateObj?.storeName?.trim();
    const resolvedStoreId = matchingStateObj?.storeId || matchingStateObj?.storeNodeId;
    if (!resolvedStoreName && !resolvedStoreId) return;
    if (isHookBackedStoreName(resolvedStoreName, rawState, hookMeta)) return;

    const nodeLabel = params.node.label || params.node.name || params.node.id;
    const sectionName = sectionNameById.get(params.sectionId) || sections[0]?.name || "Studio";
    const kind: SectionTypeMismatch["kind"] =
      params.node.nodeType === "component" ? "component" : "state";

    const storeNode = findStoreNode(resolvedStoreName, resolvedStoreId);
    if (!storeNode) {
      const dedupeKey = `${params.node.id}:${params.refLabel}:missing-store:${resolvedStoreName || resolvedStoreId}`;
      if (seen.has(dedupeKey)) return;
      seen.add(dedupeKey);
      mismatches.push({
        sectionId: params.sectionId,
        sectionName,
        kind,
        itemId: params.node.id,
        itemName: nodeLabel,
        studioNodeId: params.node.id,
        expected: "Existing StateStoreNode",
        actual: resolvedStoreName || resolvedStoreId || "",
        message: `Studio ${params.node.nodeType} "${nodeLabel}" (${params.refLabel}) references missing StateStore "${resolvedStoreName || resolvedStoreId}" (state "${rawState}").`,
      });
      return;
    }

    const storeData = readValidationNodeData(storeNode);
    const fields: GlobalStoreField[] = Array.isArray(storeData?.fields)
      ? (storeData.fields as GlobalStoreField[])
      : [];
    const hasField = fields.some(
      (f) => String(f.name || "").trim().toLowerCase() === rawState.toLowerCase(),
    );
    if (!hasField) {
      const actualStoreName = String(
        storeData?.storeName || storeData?.label || resolvedStoreName || storeNode.id,
      );
      const dedupeKey = `${params.node.id}:${params.refLabel}:missing-field:${actualStoreName}:${rawState.toLowerCase()}`;
      if (seen.has(dedupeKey)) return;
      seen.add(dedupeKey);
      mismatches.push({
        sectionId: params.sectionId,
        sectionName,
        kind,
        itemId: params.node.id,
        itemName: nodeLabel,
        studioNodeId: params.node.id,
        expected: `Field "${rawState}" on ${actualStoreName}`,
        actual: `${actualStoreName}.${rawState} (missing)`,
        message: `Studio ${params.node.nodeType} "${nodeLabel}" (${params.refLabel}) references missing field "${rawState}" on StateStore "${actualStoreName}".`,
      });
    }
  };

  const visit = (node: StudioNode, curSectionId: string) => {
    const activeSectionId =
      node.nodeType === "frame" && node.sectionId ? node.sectionId : curSectionId;

    if (node.repeat?.enabled && node.repeat.arrayStateName?.trim()) {
      checkStoreStateRef({
        node,
        sectionId: activeSectionId,
        refLabel: "repeat",
        stateName: node.repeat.arrayStateName,
        storeName: node.repeat.storeName,
      });
    }

    if (
      node.visibilityRule &&
      node.visibilityRule.mode !== "always" &&
      node.visibilityRule.mode !== "expression" &&
      node.visibilityRule.stateName?.trim()
    ) {
      checkStoreStateRef({
        node,
        sectionId: activeSectionId,
        refLabel: "visibility",
        stateName: node.visibilityRule.stateName,
        storeName: node.visibilityRule.storeName,
      });
    }

    if (node.nodeType === "component") {
      const valState = node.valueStateName || node.propMappings?.valueBinding;
      if (valState) {
        checkStoreStateRef({
          node,
          sectionId: activeSectionId,
          refLabel: "value",
          stateName: valState,
          storeName: node.valueStoreName,
          stateId: node.valueStateId,
          sourceType: node.valueSourceType,
        });
      }
      if (node.disabledStateName) {
        checkStoreStateRef({
          node,
          sectionId: activeSectionId,
          refLabel: "disabled",
          stateName: node.disabledStateName,
          storeName: node.disabledStoreName,
        });
      }
      if (node.loadingStateName) {
        checkStoreStateRef({
          node,
          sectionId: activeSectionId,
          refLabel: "loading",
          stateName: node.loadingStateName,
          storeName: node.loadingStoreName,
        });
      }
      if (
        node.propMappings?.labelMode === "store_var" &&
        node.propMappings.labelBinding
      ) {
        checkStoreStateRef({
          node,
          sectionId: activeSectionId,
          refLabel: "label",
          stateName: node.propMappings.labelBinding,
          storeName: node.propMappings.labelStoreName,
        });
      }
      if (node.propMappings?.extraProps) {
        for (const [extraKey, ep] of Object.entries(node.propMappings.extraProps)) {
          if (ep?.mode === "store_var" && ep.value) {
            checkStoreStateRef({
              node,
              sectionId: activeSectionId,
              refLabel: extraKey,
              stateName: ep.value.replace(/^!/, ""),
              storeName: ep.storeName,
            });
          }
        }
      }
      if (node.bindings) {
        for (const [propKey, src] of Object.entries(node.bindings)) {
          if (src?.kind === "state" && src.stateName) {
            checkStoreStateRef({
              node,
              sectionId: activeSectionId,
              refLabel: propKey,
              stateName: src.stateName,
              storeName: src.storeName,
              sourceType: src.sourceType,
            });
          }
        }
      }
      if (
        node.collectionConfig?.itemsBinding?.kind === "state" &&
        node.collectionConfig.itemsBinding.stateName
      ) {
        checkStoreStateRef({
          node,
          sectionId: activeSectionId,
          refLabel: "items",
          stateName: node.collectionConfig.itemsBinding.stateName,
          storeName: node.collectionConfig.itemsBinding.storeName,
          sourceType: node.collectionConfig.itemsBinding.sourceType,
        });
      }
    }

    if (node.nodeType !== "children-slot" && node.eventBindings) {
      for (const [evName, ev] of Object.entries(node.eventBindings)) {
        if (ev.targetKind === "setter" && ev.setterStateName) {
          checkStoreStateRef({
            node,
            sectionId: activeSectionId,
            refLabel: `on:${evName}`,
            stateName: ev.setterStateName,
            storeName: ev.setterStoreName,
          });
        }
      }
    }

    if (node.nodeType === "frame") {
      for (const child of node.children) {
        visit(child, activeSectionId);
      }
    } else if (node.nodeType === "component" && node.slots) {
      for (const slotFrame of Object.values(node.slots)) {
        visit(slotFrame, activeSectionId);
      }
    }
  };

  visit(studioRoot, sections[0]?.id || "");
  return mismatches;
}

export function getWebPageTypeMismatches(
  sections: readonly PageSection[],
  allNodes: readonly SectionValidationNode[],
  pageLocalHooks?: readonly HookItem[],
  options?: {
    endpoints?: readonly ValidationEndpointLike[];
    studioRoot?: StudioFrameNode | null;
  },
): SectionTypeMismatch[] {
  const all: SectionTypeMismatch[] = [];
  if (Array.isArray(pageLocalHooks) && pageLocalHooks.length > 0) {
    all.push(
      ...collectHookInitialValueMismatches(pageLocalHooks, allNodes, {
        sectionId: "",
        sectionName: "Page Hooks",
        scopeLabel: "Page hook",
      }),
    );
  }
  for (const sec of sections) {
    all.push(...getWebPageSectionTypeMismatches(sec, allNodes, options));
  }
  if (options?.studioRoot) {
    all.push(
      ...getStudioTreeMismatches(
        options.studioRoot,
        sections,
        allNodes,
        pageLocalHooks,
      ),
    );
  }
  return all;
}
