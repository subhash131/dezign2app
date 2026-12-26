import type {
  BackendNode,
  CustomTypeItem,
  Endpoint,
  GlobalStoreField,
  HookItem,
  PageSection,
  PageStateObject,
  SectionComponentBinding,
  UIEventItem,
} from "./types";
import { parseSchemaJsonObject } from "./pipeline-validation/bindingsAndTree";
import { matchesDeclaredPath } from "./pipeline-validation/endpointContract";
import type { DeclaredSchemaPath } from "./pipeline-validation/types";
import {
  extractEndpointPathParams,
  extractEndpointQueryParams,
} from "./utils";

export interface SectionTypeMismatch {
  sectionId: string;
  sectionName: string;
  kind: "state" | "component" | "action" | "hook";
  itemId?: string;
  itemName?: string;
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

function collectKnownTypes(allNodes: readonly BackendNode[]): {
  knownTypeIds: Set<string>;
  knownTypeNames: Set<string>;
} {
  const knownTypeIds = new Set<string>();
  const knownTypeNames = new Set<string>();

  for (const n of allNodes) {
    if (n.type === "types" && Array.isArray(n.data?.types)) {
      for (const item of n.data.types as Array<{ id?: string; name?: string }>) {
        if (item?.id) knownTypeIds.add(item.id);
        if (item?.name) knownTypeNames.add(item.name.trim().toLowerCase());
      }
    } else if (n.type === "entity" || n.type === "redis_schema" || n.type === "redis-cache") {
      knownTypeIds.add(`type-entity-${n.id}`);
      const lbl = String(n.data?.label || "").trim().toLowerCase();
      const tbl = String(n.data?.tableName || "").trim().toLowerCase();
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
  allNodes: readonly BackendNode[],
): { storeName: string; field: GlobalStoreField } | undefined {
  const storeId = st.storeId || st.storeNodeId;
  const storeNameKey = (st.storeName || "").trim().toLowerCase();
  const storeNode = storeId
    ? allNodes.find((n) => n.id === storeId && n.type === "state_store")
    : storeNameKey
      ? allNodes.find(
          (n) =>
            n.type === "state_store" &&
            String(n.data?.storeName || n.data?.label || "")
              .trim()
              .toLowerCase() === storeNameKey,
        )
      : undefined;

  if (!storeNode || !Array.isArray(storeNode.data?.fields)) return undefined;
  const fields = storeNode.data.fields as GlobalStoreField[];
  const targetFieldId = st.fieldId || st.storeFieldId;
  const stateNameKey = (st.name || "").trim().toLowerCase();
  const field = targetFieldId
    ? fields.find((f) => f.id === targetFieldId)
    : fields.find((f) => String(f.name || "").trim().toLowerCase() === stateNameKey);
  if (!field) return undefined;

  return {
    storeName: String(storeNode.data?.storeName || storeNode.data?.label || storeNode.id),
    field,
  };
}

function normalizeEndpointRoute(raw?: string): string {
  if (!raw) return "";
  return `/${(raw.trim().split("?")[0] || "").replace(/^\/+|\/+$/g, "")}`;
}

function findLinkedEndpoint(
  step: Record<string, unknown>,
  allNodes: readonly BackendNode[],
  endpoints?: readonly Endpoint[],
): Endpoint | undefined {
  const endpointId = typeof step.endpointId === "string" ? step.endpointId : undefined;
  const serviceNodeId = typeof step.serviceNodeId === "string" ? step.serviceNodeId : undefined;
  const route = typeof step.route === "string" ? step.route.trim() : undefined;
  const method = typeof step.method === "string" ? step.method.trim().toUpperCase() : undefined;
  const normTargetRoute = normalizeEndpointRoute(route);

  const matchFromList = (eps: readonly Endpoint[]): Endpoint | undefined => {
    for (const ep of eps) {
      if (endpointId && ep.id === endpointId) return ep;
    }
    if (normTargetRoute) {
      for (const ep of eps) {
        if (
          normalizeEndpointRoute(ep.name) === normTargetRoute &&
          (!method || (ep.type || "GET").toUpperCase() === method)
        ) {
          return ep;
        }
      }
    }
    return undefined;
  };

  if (Array.isArray(endpoints) && endpoints.length > 0) {
    const scoped = serviceNodeId
      ? endpoints.filter((ep) => (ep as Endpoint & { nodeId?: string }).nodeId === serviceNodeId || !("nodeId" in ep))
      : endpoints;
    const hit = matchFromList(scoped);
    if (hit) return hit;
  }

  const serviceNodes = serviceNodeId
    ? allNodes.filter((n) => n.id === serviceNodeId)
    : allNodes.filter((n) => n.type === "service" || n.type === "serverless" || n.type === "api_gateway");

  for (const svc of serviceNodes) {
    const eps = Array.isArray(svc.data?.endpoints) ? (svc.data.endpoints as Endpoint[]) : [];
    const hit = matchFromList(eps);
    if (hit) return hit;
  }
  return undefined;
}

function hasAnySourceConfigured(src: unknown): boolean {
  if (!src || typeof src !== "object") return false;
  const s = src as Record<string, unknown>;
  return typeof s.kind === "string" && s.kind.trim().length > 0;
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

function collectEndpointBodyPaths(ep: Endpoint): DeclaredSchemaPath[] {
  const paths: DeclaredSchemaPath[] = [];
  if (Array.isArray(ep.requestBody?.fields)) {
    for (const f of ep.requestBody.fields) {
      if (f?.name?.trim()) {
        paths.push({
          path: f.name.trim(),
          isObjectContainer: isObjectContainerSchemaType(f.type),
        });
      }
    }
  }
  const rawJson = ep.requestBody?.rawJson || ep.body;
  if (typeof rawJson === "string" && rawJson.trim()) {
    const parsed = parseSchemaJsonObject(rawJson);
    if (parsed) collectObjectSchemaPaths(parsed, "", paths);
  }
  return paths;
}

function collectEndpointResponsePaths(ep: Endpoint): DeclaredSchemaPath[] {
  const paths: DeclaredSchemaPath[] = [];
  if (Array.isArray(ep.responseBody?.fields)) {
    for (const f of ep.responseBody.fields) {
      if (f?.name?.trim()) {
        paths.push({
          path: f.name.trim(),
          isObjectContainer: isObjectContainerSchemaType(f.type),
        });
      }
    }
  }
  if (Array.isArray(ep.responseFields)) {
    for (const rf of ep.responseFields) {
      if (rf?.name?.trim()) {
        paths.push({
          path: rf.name.trim(),
          isObjectContainer: isObjectContainerSchemaType(rf.type),
        });
      }
    }
  }
  if (typeof ep.responseBody?.rawJson === "string" && ep.responseBody.rawJson.trim()) {
    const parsed = parseSchemaJsonObject(ep.responseBody.rawJson);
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
  nestedFields?: ReadonlyArray<unknown>;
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
    if (hasNested) {
      collectReturnSchemaPathsRecursive(
        f.nestedFields as ReadonlyArray<ReturnSchemaPathField>,
        fullPath,
        out,
      );
    }
  }
}

function getFrontendStepOutputSchema(
  priorStep: Record<string, unknown>,
  allNodes: readonly BackendNode[],
  endpoints?: readonly Endpoint[],
): { hasKnownSchema: boolean; paths: DeclaredSchemaPath[] } {
  const stepType = typeof priorStep.type === "string" ? priorStep.type : "";
  if (stepType === "api_call") {
    const ep = findLinkedEndpoint(priorStep, allNodes, endpoints);
    if (!ep) return { hasKnownSchema: false, paths: [] };
    const paths = collectEndpointResponsePaths(ep);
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
    const fnName = (priorStep.functionRef as { name?: string } | undefined)?.name;

    let trNode = trId
      ? allNodes.find((n) => n.id === trId)
      : trRefId
        ? allNodes.find((n) => n.id === trRefId)
        : undefined;
    if (trNode?.type === "transformer_ref" && typeof trNode.data?.transformerRef === "string") {
      const refTarget = trNode.data.transformerRef;
      trNode =
        allNodes.find(
          (n) =>
            n.type === "transformer" &&
            (n.id === refTarget || n.data?.functionName === refTarget || n.data?.label === refTarget),
        ) || trNode;
    }
    if (!trNode && (fnName || trName)) {
      trNode = allNodes.find(
        (n) =>
          n.type === "transformer" &&
          ((fnName && (n.data?.functionName === fnName || n.data?.label === fnName)) ||
            (trName && (n.data?.label === trName || n.data?.functionName === trName))),
      );
    }

    const paths: DeclaredSchemaPath[] = [];
    if (
      trNode?.data?.returnSchemaMode === "raw_json" &&
      typeof trNode.data?.returnSchemaRawJson === "string"
    ) {
      const parsed = parseSchemaJsonObject(trNode.data.returnSchemaRawJson);
      if (parsed) collectObjectSchemaPaths(parsed, "", paths);
    }
    if (Array.isArray(trNode?.data?.returnSchema)) {
      collectReturnSchemaPathsRecursive(
        trNode.data.returnSchema as Array<{ name?: string; type?: string; nestedFields?: unknown[] }>,
        "",
        paths,
      );
    }
    const fnReturn = (
      priorStep.functionRef as { returnSchema?: Array<{ name?: string; type?: string }> } | undefined
    )?.returnSchema;
    if (paths.length === 0 && Array.isArray(fnReturn)) {
      collectReturnSchemaPathsRecursive(fnReturn, "", paths);
    }
    return { hasKnownSchema: paths.length > 0, paths };
  }
  if (stepType === "websocket_emit" || stepType === "webrtc_emit") {
    const fnReturn = (
      priorStep.functionRef as { returnSchema?: Array<{ name?: string; type?: string }> } | undefined
    )?.returnSchema;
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
  src: Record<string, unknown> | undefined;
  priorSteps: readonly Record<string, unknown>[];
  allNodes: readonly BackendNode[];
  endpoints?: readonly Endpoint[];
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

  let matchedPrior: Record<string, unknown> | undefined;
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

export function getActionStepTypeMismatches(
  steps: readonly unknown[],
  allNodes: readonly BackendNode[],
  options?: {
    sectionId?: string;
    sectionName?: string;
    actionId?: string;
    actionName?: string;
    hasPriorProducerStep?: boolean;
    priorSteps?: readonly Record<string, unknown>[];
    endpoints?: readonly Endpoint[];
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
  const priorSteps: Record<string, unknown>[] = [...(options?.priorSteps || [])];
  let sawProducerStep = Boolean(options?.hasPriorProducerStep) || priorSteps.length > 0;

  const sorted = [...steps].sort((a, b) => {
    const ao = typeof (a as Record<string, unknown>)?.order === "number" ? ((a as Record<string, unknown>).order as number) : 0;
    const bo = typeof (b as Record<string, unknown>)?.order === "number" ? ((b as Record<string, unknown>).order as number) : 0;
    return ao - bo;
  });

  const checkSourcePrevResponse = (src: unknown, label: string, stepId?: string, expected?: string) => {
    if (!src || typeof src !== "object") return;
    const s = src as Record<string, unknown>;
    if (s.kind === "prev_response") {
      validatePrevResponseRef({
        src: s,
        priorSteps: sawProducerStep && priorSteps.length === 0 ? [{ id: "__prior__", type: "api_call" }] : priorSteps,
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
    const step = rawStep as Record<string, unknown>;
    const stepType = typeof step.type === "string" ? step.type : "";
    const stepId = typeof step.id === "string" ? step.id : undefined;

    if (stepType === "api_call") {
      const ep = findLinkedEndpoint(step, allNodes, endpoints);
      const reqBindings = Array.isArray(step.requestBindings)
        ? (step.requestBindings as Array<{
            id?: string;
            slot?: string;
            targetField?: string;
            source?: Record<string, unknown>;
          }>)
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
        const pathParams = ep.pathParams || [];
        const declaredPathNames = new Set<string>(
          [
            ...pathParams.map((p) => p?.name?.trim()).filter((x): x is string => Boolean(x)),
            ...extractEndpointPathParams(ep.name || "").map((p) => p.trim()).filter(Boolean),
          ],
        );
        const bindings = (step.paramBindings || step.pathParamBindings || {}) as Record<string, unknown>;
        const apiBindings = Array.isArray(step.apiBindings)
          ? (step.apiBindings as Array<{ name?: string; argName?: string; source?: unknown }>)
          : [];
        for (const p of pathParams) {
          if (!p?.name) continue;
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
              message: `Action "${actionName}" is missing required path param "${p.name}" (${p.type || "string"}) for ${ep.name}.`,
            });
          }
        }

        const declaredQueryNames = new Set<string>(
          [
            ...(ep.queryParams || []).map((q) => q?.name?.trim()).filter((x): x is string => Boolean(x)),
            ...extractEndpointQueryParams(ep.name || "").map((q) => q.name.trim()).filter(Boolean),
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
              message: `Action "${actionName}" maps path param "${target}" which does not exist on ${ep.type || "GET"} ${ep.name}.`,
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
              message: `Action "${actionName}" maps query param "${target}" which does not exist on ${ep.type || "GET"} ${ep.name}.`,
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
              message: `Action "${actionName}" maps request body field "${target}" which does not exist on ${ep.type || "POST"} ${ep.name} (available: ${availableBody}).`,
            });
          }
        }
      }
      sawProducerStep = true;
    } else if (stepType === "storage_put") {
      if (step.presignedUrlSource && typeof step.presignedUrlSource === "object") {
        validatePrevResponseRef({
          src: step.presignedUrlSource as Record<string, unknown>,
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
      const tBindings = Array.isArray(step.transformBindings)
        ? (step.transformBindings as Array<{ argName?: string; source?: Record<string, unknown> }>)
        : [];
      for (const b of tBindings) {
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
            message: `Action "${actionName}" transform arg "${argLabel}" has no source (passes undefined).`,
          });
        } else {
          checkSourcePrevResponse(b.source, `transform arg "${argLabel}"`, stepId);
        }
      }
      if (step.responseSource && typeof step.responseSource === "object") {
        validatePrevResponseRef({
          src: step.responseSource as Record<string, unknown>,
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
      const wsBindings = Array.isArray(step.websocketBindings)
        ? (step.websocketBindings as Array<{ argName?: string; source?: Record<string, unknown> }>)
        : [];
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
      const rtcBindings = Array.isArray(step.webrtcBindings)
        ? (step.webrtcBindings as Array<{ argName?: string; source?: Record<string, unknown> }>)
        : [];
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
      const src = step.stateValueSource as Record<string, unknown> | undefined;
      if (src?.kind === "literal" && (src.value === undefined || src.value === null || String(src.value).trim() === "")) {
        mismatches.push({
          sectionId,
          sectionName,
          kind: "action",
          itemId: actionId,
          itemName: actionName,
          stepId,
          expected: "string",
          actual: "undefined",
          message: `Action "${actionName}" state mutation "${String(step.stateKey || "state")}" has empty literal value (passes undefined).`,
        });
      } else {
        checkSourcePrevResponse(
          src,
          `state mutation "${String(step.stateKey || "state")}"`,
          stepId,
        );
      }
    } else if (stepType === "auth") {
      checkSourcePrevResponse(step.authEmailSource, "auth email source", stepId);
      checkSourcePrevResponse(step.authPasswordSource, "auth password source", stepId);
      checkSourcePrevResponse(step.authNameSource, "auth name source", stepId);
      checkSourcePrevResponse(step.authOrgIdSource, "auth orgId source", stepId);
      sawProducerStep = true;
    } else if (stepType === "navigation") {
      for (const b of (Array.isArray(step.pathParamBindings) ? step.pathParamBindings : []) as Array<{ paramName?: string; source?: unknown }>) {
        checkSourcePrevResponse(b.source, `navigation path param "${b.paramName || "param"}"`, stepId);
      }
      for (const b of (Array.isArray(step.queryParamBindings) ? step.queryParamBindings : []) as Array<{ key?: string; source?: unknown }>) {
        checkSourcePrevResponse(b.source, `navigation query param "${b.key || "key"}"`, stepId);
      }
    } else if (stepType === "update_query_params") {
      checkSourcePrevResponse(step.queryParamValueSource, `query param "${String(step.queryParamKey || "key")}"`, stepId);
      for (const u of (Array.isArray(step.queryParamsUpdates) ? step.queryParamsUpdates : []) as Array<{ key?: string; valueSource?: unknown }>) {
        checkSourcePrevResponse(u.valueSource, `query param "${u.key || "key"}"`, stepId);
      }
    } else if (stepType === "browser_storage") {
      checkSourcePrevResponse(step.storageValueSource, `browser storage "${String(step.storageKey || "key")}"`, stepId);
    } else if (stepType === "variable") {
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
            if (n.type !== "webPage" || !Array.isArray(n.data?.sections)) continue;
            const sec = (n.data.sections as PageSection[]).find(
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
        if (pageNode) {
          hookSourceExists = true;
          const pageHooks = Array.isArray(pageNode.data?.localHooks)
            ? (pageNode.data.localHooks as Array<{
                id?: string;
                name?: string;
                hookType?: string;
                valueType?: string;
                setterName?: string;
              }>)
            : [];
          hookItem = hookId ? pageHooks.find((h) => h.id === hookId) : undefined;
        }
      } else {
        const hookNode = hookNodeId
          ? allNodes.find((n) => n.id === hookNodeId && n.type === "hook")
          : undefined;
        hookSourceExists = Boolean(hookNode);
        const reactHooks =
          hookNode && Array.isArray(hookNode.data?.reactHooks)
            ? (hookNode.data.reactHooks as Array<{
                id?: string;
                name?: string;
                hookType?: string;
                valueType?: string;
                setterName?: string;
              }>)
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
        const src = step.hookValueSource as Record<string, unknown> | undefined;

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
            const field = (
              (storeNode?.data?.fields || []) as Array<{ name?: string; type?: string }>
            ).find((f) => f.name === stateKey);
            actualType = field?.type;
          } else {
            for (const n of allNodes) {
              if (n.type === "state_store") {
                const field = (
                  (n.data?.fields || []) as Array<{ name?: string; type?: string }>
                ).find((f) => f.name === stateKey);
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
        const src = step.hookValueSource as Record<string, unknown> | undefined;
        checkSourcePrevResponse(src, "dispatch payload", stepId, "payload");
      } else {
        const hBindings = Array.isArray(step.hookBindings)
          ? (step.hookBindings as Array<{ paramName?: string; argName?: string; source?: Record<string, unknown> }>)
          : [];
        for (const b of hBindings) {
          const argLabel = b.paramName || b.argName || "arg";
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
    ]) {
      if (Array.isArray(step[nestedKey])) {
        mismatches.push(
          ...getActionStepTypeMismatches(step[nestedKey] as unknown[], allNodes, {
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
      for (const branch of step.parallelBranches as Array<{ steps?: unknown[] }>) {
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
  allNodes: readonly BackendNode[],
  options?: { endpoints?: readonly Endpoint[] },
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
    const pm = comp.propMappings as Record<string, unknown> | undefined;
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
  allNodes: readonly BackendNode[],
): Map<string, CustomTypeItem> {
  const map = new Map<string, CustomTypeItem>();
  for (const n of allNodes) {
    if (n.type === "types" && Array.isArray(n.data?.types)) {
      for (const t of n.data.types as CustomTypeItem[]) {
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
  allNodes: readonly BackendNode[],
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

export function getWebPageTypeMismatches(
  sections: readonly PageSection[],
  allNodes: readonly BackendNode[],
  pageLocalHooks?: readonly HookItem[],
  options?: { endpoints?: readonly Endpoint[] },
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
  return all;
}
