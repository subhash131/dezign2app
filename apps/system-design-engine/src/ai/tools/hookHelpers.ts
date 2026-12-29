import {
  buildHookData,
  buildHookItem,
  canUseHookInScope,
  generateCanvasId,
  getHookOutHandle,
  getSectionHookInHandle,
  resolveEffectiveShareMode,
  type AnyHookScope,
  type EdgeLike,
  type FrontendActionStepDraft,
  type HookItem,
  type HookScope,
  type NodeLike,
} from "@workspace/canvas";
import type {
  BindingSlot,
  FrontendActionStepLike,
  FrontendActionStepType,
  FrontendFieldSource,
  FrontendRequestFieldBinding,
  FrontendTransformBinding,
  NavigationMethod,
  NavigationPathParamBinding,
  NavigationQueryParamBinding,
  QueryParamUpdateItem,
} from "@workspace/types";
import type { ConvexHttpClient } from "convex/browser";
import { convexPatchNodeData } from "../utils";
import {
  applyConnectionWithEffects,
  mergeNamedItemsByIdOrName,
  type CanvasNodeRecord,
} from "./shared";

export interface HookItemDraftInput {
  id?: string;
  name: string;
  hookType?: HookItem["hookType"];
  shareMode?: HookItem["shareMode"];
  description?: string;
  valueType?: string;
  setterName?: string;
  initialValue?: string;
  deps?: string[];
  effectTrigger?: HookItem["effectTrigger"];
  providerName?: string;
  actions?: Array<{
    id?: string;
    name: string;
    payloadType?: string;
    description?: string;
  }>;
  inputParams?: Array<{
    id?: string;
    name: string;
    type: string;
    required?: boolean;
    defaultValue?: string;
    description?: string;
  }>;
  returnSchema?: Array<{
    id?: string;
    name: string;
    type: string;
    required?: boolean;
    description?: string;
  }>;
  logicMode?: HookItem["logicMode"];
  prompt?: string;
  code?: string;
  actionSteps?:
    | HookItem["actionSteps"]
    | ReadonlyArray<FrontendActionStepLike>;
  hasCleanup?: boolean;
  cleanupMode?: HookItem["cleanupMode"];
  cleanupPrompt?: string;
  cleanupCode?: string;
  cleanupSteps?:
    | HookItem["cleanupSteps"]
    | ReadonlyArray<FrontendActionStepLike>;
  targetEndpointId?: string;
  targetEventId?: string;
}

const VALID_FRONTEND_STEP_TYPES = new Set<FrontendActionStepType>([
  "api_call",
  "storage_put",
  "state_mutation",
  "hook_call",
  "define_hook",
  "navigation",
  "custom_code",
  "condition",
  "notification",
  "reset_form",
  "update_query_params",
  "transform",
  "browser_storage",
  "auth",
  "websocket_emit",
  "webrtc_emit",
  "variable",
  "loop",
  "try_catch",
  "parallel",
  "early_return",
]);

function isValidFrontendStepType(val: string): val is FrontendActionStepType {
  return (VALID_FRONTEND_STEP_TYPES as ReadonlySet<string>).has(val);
}

function asObj(val: unknown): object | undefined {
  return val && typeof val === "object" && !Array.isArray(val) ? val : undefined;
}

function readStrProp(obj: object, key: string): string | undefined {
  const val = Reflect.get(obj, key);
  return typeof val === "string" ? val : undefined;
}

function readBoolProp(obj: object, key: string): boolean | undefined {
  const val = Reflect.get(obj, key);
  return typeof val === "boolean" ? val : undefined;
}

function toBindingSlot(val: unknown): BindingSlot {
  if (val === "header" || val === "path_param" || val === "query_param" || val === "body") {
    return val;
  }
  return "body";
}

function toFrontendFieldSource(
  raw: { kind: string } | FrontendFieldSource | undefined,
): FrontendFieldSource | undefined {
  if (!raw || typeof raw !== "object" || typeof raw.kind !== "string") return undefined;
  switch (raw.kind) {
    case "literal":
      return { kind: "literal", value: readStrProp(raw, "value") ?? "" };
    case "state_var": {
      const stType = readStrProp(raw, "sourceType");
      const storeNodeId = readStrProp(raw, "storeNodeId");
      const storeName = readStrProp(raw, "storeName");
      const fieldPath = readStrProp(raw, "fieldPath");
      return {
        kind: "state_var",
        stateKey: readStrProp(raw, "stateKey") ?? "",
        ...(stType === "store" || stType === "local" ? { sourceType: stType } : {}),
        ...(storeNodeId !== undefined ? { storeNodeId } : {}),
        ...(storeName !== undefined ? { storeName } : {}),
        ...(fieldPath !== undefined ? { fieldPath } : {}),
      };
    }
    case "prev_response":
      return {
        kind: "prev_response",
        stepId: readStrProp(raw, "stepId") ?? "",
        fieldPath: readStrProp(raw, "fieldPath") ?? "",
      };
    case "user_input":
      return { kind: "user_input", fieldName: readStrProp(raw, "fieldName") ?? "" };
    case "route_param":
      return { kind: "route_param", paramName: readStrProp(raw, "paramName") ?? "" };
    case "query_param":
      return { kind: "query_param", paramName: readStrProp(raw, "paramName") ?? "" };
    case "session_storage":
      return { kind: "session_storage", key: readStrProp(raw, "key") ?? "" };
    case "event_target": {
      const targetRef = readStrProp(raw, "targetRef");
      return {
        kind: "event_target",
        ...(targetRef === "currentTarget" || targetRef === "target" || targetRef === "event"
          ? { targetRef }
          : {}),
        propPath: readStrProp(raw, "propPath") ?? "value",
      };
    }
    case "local_storage":
      return { kind: "local_storage", key: readStrProp(raw, "key") ?? "" };
    case "cookie":
      return { kind: "cookie", cookieName: readStrProp(raw, "cookieName") ?? "" };
    case "auth_token": {
      const tokenType = readStrProp(raw, "tokenType");
      return {
        kind: "auth_token",
        ...(tokenType === "session" || tokenType === "cookie" || tokenType === "local_storage"
          ? { tokenType }
          : {}),
      };
    }
    case "realtime_payload": {
      const fieldPath = readStrProp(raw, "fieldPath");
      return {
        kind: "realtime_payload",
        ...(fieldPath !== undefined ? { fieldPath } : {}),
      };
    }
    default:
      return undefined;
  }
}

function toTransformBindings(rawList: unknown): FrontendTransformBinding[] | undefined {
  if (!Array.isArray(rawList)) return undefined;
  const out: FrontendTransformBinding[] = [];
  for (const item of rawList) {
    const obj = asObj(item);
    if (!obj) continue;
    const rawSrc = asObj(Reflect.get(obj, "source"));
    const srcKind = rawSrc ? readStrProp(rawSrc, "kind") : undefined;
    const src = srcKind !== undefined && rawSrc
      ? toFrontendFieldSource(Object.assign({}, rawSrc, { kind: srcKind }))
      : undefined;
    if (!src) continue;
    out.push({
      argName: readStrProp(obj, "argName") ?? "",
      source: src,
    });
  }
  return out;
}

function toRequestBindings(
  rawList: FrontendActionStepLike["requestBindings"],
): FrontendRequestFieldBinding[] | undefined {
  if (!Array.isArray(rawList)) return undefined;
  const out: FrontendRequestFieldBinding[] = [];
  for (let idx = 0; idx < rawList.length; idx++) {
    const item = rawList[idx];
    if (!item || typeof item !== "object") continue;
    const src = toFrontendFieldSource(item.source);
    if (!src) continue;
    out.push({
      id: typeof item.id === "string" && item.id ? item.id : `reqb-${idx + 1}`,
      slot: toBindingSlot(item.slot),
      targetField: item.targetField,
      source: src,
    });
  }
  return out;
}

function toNavigationMethod(val: unknown): NavigationMethod | undefined {
  if (
    val === "router_push" ||
    val === "router_replace" ||
    val === "history_push" ||
    val === "history_replace"
  ) {
    return val;
  }
  return undefined;
}

function toNavPathBindings(rawList: unknown): NavigationPathParamBinding[] | undefined {
  if (!Array.isArray(rawList)) return undefined;
  const out: NavigationPathParamBinding[] = [];
  for (const item of rawList) {
    const obj = asObj(item);
    if (!obj) continue;
    const rawSrc = asObj(Reflect.get(obj, "source"));
    const srcKind = rawSrc ? readStrProp(rawSrc, "kind") : undefined;
    const src = srcKind !== undefined && rawSrc
      ? toFrontendFieldSource(Object.assign({}, rawSrc, { kind: srcKind }))
      : undefined;
    if (!src) continue;
    out.push({ paramName: readStrProp(obj, "paramName") ?? "", source: src });
  }
  return out;
}

function toNavQueryBindings(rawList: unknown): NavigationQueryParamBinding[] | undefined {
  if (!Array.isArray(rawList)) return undefined;
  const out: NavigationQueryParamBinding[] = [];
  for (const item of rawList) {
    const obj = asObj(item);
    if (!obj) continue;
    const rawSrc = asObj(Reflect.get(obj, "source"));
    const srcKind = rawSrc ? readStrProp(rawSrc, "kind") : undefined;
    const src = srcKind !== undefined && rawSrc
      ? toFrontendFieldSource(Object.assign({}, rawSrc, { kind: srcKind }))
      : undefined;
    if (!src) continue;
    out.push({ key: readStrProp(obj, "key") ?? "", source: src });
  }
  return out;
}

function toQueryParamUpdates(rawList: unknown): QueryParamUpdateItem[] | undefined {
  if (!Array.isArray(rawList)) return undefined;
  const out: QueryParamUpdateItem[] = [];
  for (const item of rawList) {
    const obj = asObj(item);
    if (!obj) continue;
    const rawMode = readStrProp(obj, "mode");
    const mode = rawMode === "remove" || rawMode === "toggle" ? rawMode : "set";
    const rawSrc = asObj(Reflect.get(obj, "valueSource"));
    const srcKind = rawSrc ? readStrProp(rawSrc, "kind") : undefined;
    const valueSource = srcKind !== undefined && rawSrc
      ? toFrontendFieldSource(Object.assign({}, rawSrc, { kind: srcKind }))
      : undefined;
    out.push({
      key: readStrProp(obj, "key") ?? "",
      mode,
      ...(valueSource ? { valueSource } : {}),
    });
  }
  return out;
}

function toSchemaFieldList(
  rawList: unknown,
): Array<{ name: string; type: string; required?: boolean }> | undefined {
  if (!Array.isArray(rawList)) return undefined;
  const out: Array<{ name: string; type: string; required?: boolean }> = [];
  for (const item of rawList) {
    const obj = asObj(item);
    if (!obj) continue;
    const name = readStrProp(obj, "name");
    const type = readStrProp(obj, "type") ?? "string";
    if (!name) continue;
    const required = readBoolProp(obj, "required");
    out.push({ name, type, ...(required !== undefined ? { required } : {}) });
  }
  return out;
}

function toFrontendActionStepDraftList(
  steps:
    | HookItem["actionSteps"]
    | ReadonlyArray<FrontendActionStepLike>
    | undefined,
): FrontendActionStepDraft[] | undefined {
  if (!Array.isArray(steps)) return undefined;
  return steps.map((raw, idx): FrontendActionStepDraft => {
    const fnRef = raw.functionRef;
    const fnName = fnRef && typeof fnRef.name === "string" ? fnRef.name : undefined;
    const fnImportPath =
      fnRef && typeof fnRef.importPath === "string" ? fnRef.importPath : "";
    const reqBindings = toRequestBindings(raw.requestBindings);
    const stateValSrc = toFrontendFieldSource(raw.stateValueSource);
    const queryParamValSrc = toFrontendFieldSource(raw.queryParamValueSource);
    const storageValSrc = toFrontendFieldSource(raw.storageValueSource);
    const authEmailSrc = toFrontendFieldSource(raw.authEmailSource);
    const authPasswordSrc = toFrontendFieldSource(raw.authPasswordSource);
    const authNameSrc = toFrontendFieldSource(raw.authNameSource);
    const authOrgIdSrc = toFrontendFieldSource(raw.authOrgIdSource);
    const varSrc = toFrontendFieldSource(raw.variableSource);
    const loopSrc = toFrontendFieldSource(raw.loopSource);
    const hookValSrc = toFrontendFieldSource(raw.hookValueSource);
    const retValSrc = toFrontendFieldSource(raw.returnValueSource);
    const navMethod = toNavigationMethod(raw.navMethod);

    const step: FrontendActionStepDraft = {
      id: typeof raw.id === "string" && raw.id ? raw.id : generateCanvasId("astep"),
      order: typeof raw.order === "number" ? raw.order : idx + 1,
      type: isValidFrontendStepType(raw.type) ? raw.type : "custom_code",
      ...(typeof raw.name === "string" ? { name: raw.name } : {}),
      ...(typeof raw.description === "string" ? { description: raw.description } : {}),
      ...(typeof raw.edgeId === "string" ? { edgeId: raw.edgeId } : {}),
      ...(typeof raw.serviceNodeId === "string" ? { serviceNodeId: raw.serviceNodeId } : {}),
      ...(typeof raw.endpointId === "string" ? { endpointId: raw.endpointId } : {}),
      ...(reqBindings ? { requestBindings: reqBindings } : {}),
      ...(typeof raw.storageNodeId === "string" ? { storageNodeId: raw.storageNodeId } : {}),
      ...(typeof raw.storageRefNodeId === "string" ? { storageRefNodeId: raw.storageRefNodeId } : {}),
      ...(typeof raw.storageServiceNodeId === "string" ? { storageServiceNodeId: raw.storageServiceNodeId } : {}),
      ...(typeof raw.bucketId === "string" ? { bucketId: raw.bucketId } : {}),
      ...(typeof raw.bucketName === "string" ? { bucketName: raw.bucketName } : {}),
      ...(raw.presignedUrlSource ? { presignedUrlSource: raw.presignedUrlSource } : {}),
      ...(raw.fileSource ? { fileSource: raw.fileSource } : {}),
      ...(typeof raw.contentType === "string" ? { contentType: raw.contentType } : {}),
      ...(raw.stateTargetKind === "local" || raw.stateTargetKind === "store"
        ? { stateTargetKind: raw.stateTargetKind }
        : {}),
      ...(typeof raw.stateStoreNodeId === "string" ? { stateStoreNodeId: raw.stateStoreNodeId } : {}),
      ...(typeof raw.stateKey === "string" ? { stateKey: raw.stateKey } : {}),
      ...(typeof raw.stateUpdateType === "string" ? { stateUpdateType: raw.stateUpdateType } : {}),
      ...(typeof raw.stateReducerName === "string" ? { stateReducerName: raw.stateReducerName } : {}),
      ...(typeof raw.stateActionName === "string" ? { stateActionName: raw.stateActionName } : {}),
      ...(typeof raw.stateTargetFieldId === "string" ? { stateTargetFieldId: raw.stateTargetFieldId } : {}),
      ...(stateValSrc ? { stateValueSource: stateValSrc } : {}),
      ...(raw.navType === "route" || raw.navType === "page" ? { navType: raw.navType } : {}),
      ...(typeof raw.targetRoute === "string" ? { targetRoute: raw.targetRoute } : {}),
      ...(typeof raw.targetPageId === "string" ? { targetPageId: raw.targetPageId } : {}),
      ...(raw.navCondition === "direct" ||
      raw.navCondition === "on_success" ||
      raw.navCondition === "on_error"
        ? { navCondition: raw.navCondition }
        : {}),
      ...(navMethod ? { navMethod } : {}),
      ...(toNavPathBindings(raw.pathParamBindings)
        ? { pathParamBindings: toNavPathBindings(raw.pathParamBindings) }
        : {}),
      ...(toNavQueryBindings(raw.queryParamBindings)
        ? { queryParamBindings: toNavQueryBindings(raw.queryParamBindings) }
        : {}),
      ...(typeof raw.code === "string" ? { code: raw.code } : {}),
      ...(typeof raw.conditionExpr === "string" ? { conditionExpr: raw.conditionExpr } : {}),
      ...(Array.isArray(raw.thenSteps)
        ? { thenSteps: toFrontendActionStepDraftList(raw.thenSteps) }
        : {}),
      ...(Array.isArray(raw.elseSteps)
        ? { elseSteps: toFrontendActionStepDraftList(raw.elseSteps) }
        : {}),
      ...(raw.notifyType === "toast" || raw.notifyType === "alert"
        ? { notifyType: raw.notifyType }
        : {}),
      ...(typeof raw.notifyMessage === "string" ? { notifyMessage: raw.notifyMessage } : {}),
      ...(raw.notifyLevel === "success" ||
      raw.notifyLevel === "error" ||
      raw.notifyLevel === "info" ||
      raw.notifyLevel === "warning"
        ? { notifyLevel: raw.notifyLevel }
        : {}),
      ...(typeof raw.formTarget === "string" ? { formTarget: raw.formTarget } : {}),
      ...(typeof raw.queryParamKey === "string" ? { queryParamKey: raw.queryParamKey } : {}),
      ...(raw.queryParamMode === "set" ||
      raw.queryParamMode === "remove" ||
      raw.queryParamMode === "toggle"
        ? { queryParamMode: raw.queryParamMode }
        : {}),
      ...(queryParamValSrc ? { queryParamValueSource: queryParamValSrc } : {}),
      ...(raw.queryParamNavMode === "replace" || raw.queryParamNavMode === "push"
        ? { queryParamNavMode: raw.queryParamNavMode }
        : {}),
      ...(typeof raw.queryParamScroll === "boolean"
        ? { queryParamScroll: raw.queryParamScroll }
        : {}),
      ...(toQueryParamUpdates(raw.queryParamsUpdates)
        ? { queryParamsUpdates: toQueryParamUpdates(raw.queryParamsUpdates) }
        : {}),
      ...(typeof raw.transformerNodeId === "string" ? { transformerNodeId: raw.transformerNodeId } : {}),
      ...(typeof raw.transformerRefNodeId === "string"
        ? { transformerRefNodeId: raw.transformerRefNodeId }
        : {}),
      ...(typeof raw.transformerName === "string" ? { transformerName: raw.transformerName } : {}),
      ...(typeof raw.outputVariable === "string" ? { outputVariable: raw.outputVariable } : {}),
      ...(fnRef && fnName
        ? {
            functionRef: {
              name: fnName,
              importPath: fnImportPath,
              ...(readStrProp(fnRef, "signature") !== undefined
                ? { signature: readStrProp(fnRef, "signature") }
                : {}),
              ...(readBoolProp(fnRef, "isGlobal") !== undefined
                ? { isGlobal: readBoolProp(fnRef, "isGlobal") }
                : {}),
              ...(toSchemaFieldList(Reflect.get(fnRef, "inputSchema"))
                ? { inputSchema: toSchemaFieldList(Reflect.get(fnRef, "inputSchema")) }
                : {}),
              ...(toSchemaFieldList(Reflect.get(fnRef, "returnSchema"))
                ? { returnSchema: toSchemaFieldList(Reflect.get(fnRef, "returnSchema")) }
                : {}),
            },
          }
        : {}),
      ...(toTransformBindings(raw.transformBindings)
        ? { transformBindings: toTransformBindings(raw.transformBindings) }
        : {}),
      ...(raw.responseSource ? { responseSource: raw.responseSource } : {}),
      ...(typeof raw.browserStorageNodeId === "string"
        ? { browserStorageNodeId: raw.browserStorageNodeId }
        : {}),
      ...(raw.storageEngine === "localStorage" || raw.storageEngine === "sessionStorage"
        ? { storageEngine: raw.storageEngine }
        : {}),
      ...(raw.storageOperation === "set" ||
      raw.storageOperation === "remove" ||
      raw.storageOperation === "clear" ||
      raw.storageOperation === "toggle" ||
      raw.storageOperation === "append"
        ? { storageOperation: raw.storageOperation }
        : {}),
      ...(typeof raw.storageKey === "string" ? { storageKey: raw.storageKey } : {}),
      ...(storageValSrc ? { storageValueSource: storageValSrc } : {}),
      ...(raw.authOperation ? { authOperation: raw.authOperation } : {}),
      ...(typeof raw.authProvider === "string" ? { authProvider: raw.authProvider } : {}),
      ...(authEmailSrc ? { authEmailSource: authEmailSrc } : {}),
      ...(authPasswordSrc ? { authPasswordSource: authPasswordSrc } : {}),
      ...(authNameSrc ? { authNameSource: authNameSrc } : {}),
      ...(authOrgIdSrc ? { authOrgIdSource: authOrgIdSrc } : {}),
      ...(typeof raw.authCallbackUrl === "string" ? { authCallbackUrl: raw.authCallbackUrl } : {}),
      ...(typeof raw.authOutputVariable === "string"
        ? { authOutputVariable: raw.authOutputVariable }
        : {}),
      ...(typeof raw.enableOnExecuting === "boolean"
        ? { enableOnExecuting: raw.enableOnExecuting }
        : {}),
      ...(Array.isArray(raw.onExecutingSteps)
        ? { onExecutingSteps: toFrontendActionStepDraftList(raw.onExecutingSteps) }
        : {}),
      ...(typeof raw.enableOnSuccess === "boolean"
        ? { enableOnSuccess: raw.enableOnSuccess }
        : {}),
      ...(Array.isArray(raw.onSuccessSteps)
        ? { onSuccessSteps: toFrontendActionStepDraftList(raw.onSuccessSteps) }
        : {}),
      ...(typeof raw.enableOnError === "boolean" ? { enableOnError: raw.enableOnError } : {}),
      ...(Array.isArray(raw.onErrorSteps)
        ? { onErrorSteps: toFrontendActionStepDraftList(raw.onErrorSteps) }
        : {}),
      ...(typeof raw.websocketNodeId === "string" ? { websocketNodeId: raw.websocketNodeId } : {}),
      ...(typeof raw.websocketEmitterId === "string"
        ? { websocketEmitterId: raw.websocketEmitterId }
        : {}),
      ...(typeof raw.websocketEmitterName === "string"
        ? { websocketEmitterName: raw.websocketEmitterName }
        : {}),
      ...(toTransformBindings(raw.websocketBindings)
        ? { websocketBindings: toTransformBindings(raw.websocketBindings) }
        : {}),
      ...(typeof raw.webrtcNodeId === "string" ? { webrtcNodeId: raw.webrtcNodeId } : {}),
      ...(typeof raw.webrtcEmitterId === "string" ? { webrtcEmitterId: raw.webrtcEmitterId } : {}),
      ...(typeof raw.webrtcEmitterName === "string"
        ? { webrtcEmitterName: raw.webrtcEmitterName }
        : {}),
      ...(toTransformBindings(raw.webrtcBindings)
        ? { webrtcBindings: toTransformBindings(raw.webrtcBindings) }
        : {}),
      ...(raw.variableOperation === "declare" || raw.variableOperation === "mutate"
        ? { variableOperation: raw.variableOperation }
        : {}),
      ...(raw.declarationKind === "const" || raw.declarationKind === "let"
        ? { declarationKind: raw.declarationKind }
        : {}),
      ...(raw.variableOperator === "=" ||
      raw.variableOperator === "+=" ||
      raw.variableOperator === "-=" ||
      raw.variableOperator === "push"
        ? { variableOperator: raw.variableOperator }
        : {}),
      ...(typeof raw.variableDataType === "string"
        ? { variableDataType: raw.variableDataType }
        : {}),
      ...(raw.variableMutationKind === "variable" ||
      raw.variableMutationKind === "property" ||
      raw.variableMutationKind === "array_push"
        ? { variableMutationKind: raw.variableMutationKind }
        : {}),
      ...(typeof raw.variablePropertyPath === "string"
        ? { variablePropertyPath: raw.variablePropertyPath }
        : {}),
      ...(varSrc ? { variableSource: varSrc } : {}),
      ...(raw.loopKind === "for_each" || raw.loopKind === "while" || raw.loopKind === "for"
        ? { loopKind: raw.loopKind }
        : {}),
      ...(loopSrc ? { loopSource: loopSrc } : {}),
      ...(typeof raw.iteratorVariable === "string"
        ? { iteratorVariable: raw.iteratorVariable }
        : {}),
      ...(typeof raw.loopConditionExpr === "string"
        ? { loopConditionExpr: raw.loopConditionExpr }
        : {}),
      ...(typeof raw.loopForStart === "number" ? { loopForStart: raw.loopForStart } : {}),
      ...(typeof raw.loopForEnd === "number" ? { loopForEnd: raw.loopForEnd } : {}),
      ...(typeof raw.loopForStep === "number" ? { loopForStep: raw.loopForStep } : {}),
      ...(typeof raw.loopMaxIterations === "number"
        ? { loopMaxIterations: raw.loopMaxIterations }
        : {}),
      ...(Array.isArray(raw.loopSteps)
        ? { loopSteps: toFrontendActionStepDraftList(raw.loopSteps) }
        : {}),
      ...(Array.isArray(raw.trySteps)
        ? { trySteps: toFrontendActionStepDraftList(raw.trySteps) }
        : {}),
      ...(Array.isArray(raw.catchSteps)
        ? { catchSteps: toFrontendActionStepDraftList(raw.catchSteps) }
        : {}),
      ...(typeof raw.catchErrorVariable === "string"
        ? { catchErrorVariable: raw.catchErrorVariable }
        : {}),
      ...(raw.failureMode === "all" || raw.failureMode === "allSettled"
        ? { failureMode: raw.failureMode }
        : {}),
      ...(Array.isArray(raw.parallelBranches)
        ? {
            parallelBranches: raw.parallelBranches.map((b) => ({
              id: b.id,
              label: b.label,
              steps: toFrontendActionStepDraftList(b.steps) ?? [],
            })),
          }
        : {}),
      ...(typeof raw.hookNodeId === "string" ? { hookNodeId: raw.hookNodeId } : {}),
      ...(typeof raw.hookId === "string" ? { hookId: raw.hookId } : {}),
      ...(typeof raw.hookName === "string" ? { hookName: raw.hookName } : {}),
      ...(raw.hookScope === "app" || raw.hookScope === "zone"
        ? { hookScope: raw.hookScope }
        : {}),
      ...(typeof raw.hookType === "string" ? { hookType: raw.hookType } : {}),
      ...(raw.hookCallMode === "setter" ||
      raw.hookCallMode === "dispatch" ||
      raw.hookCallMode === "call"
        ? { hookCallMode: raw.hookCallMode }
        : {}),
      ...(typeof raw.hookSetterName === "string" ? { hookSetterName: raw.hookSetterName } : {}),
      ...(typeof raw.hookActionName === "string" ? { hookActionName: raw.hookActionName } : {}),
      ...(hookValSrc ? { hookValueSource: hookValSrc } : {}),
      ...(toTransformBindings(raw.hookBindings)
        ? { hookBindings: toTransformBindings(raw.hookBindings) }
        : {}),
      ...(typeof raw.defineHookType === "string" ? { defineHookType: raw.defineHookType } : {}),
      ...(typeof raw.defineHookVarName === "string"
        ? { defineHookVarName: raw.defineHookVarName }
        : {}),
      ...(typeof raw.defineHookSetterName === "string"
        ? { defineHookSetterName: raw.defineHookSetterName }
        : {}),
      ...(typeof raw.defineHookValueType === "string"
        ? { defineHookValueType: raw.defineHookValueType }
        : {}),
      ...(typeof raw.defineHookInitialValue === "string"
        ? { defineHookInitialValue: raw.defineHookInitialValue }
        : {}),
      ...(Array.isArray(raw.defineHookDeps) ? { defineHookDeps: raw.defineHookDeps } : {}),
      ...(typeof raw.defineHookCode === "string" ? { defineHookCode: raw.defineHookCode } : {}),
      ...(retValSrc ? { returnValueSource: retValSrc } : {}),
    };
    return step;
  });
}

/**
 * Rejects obvious simple single-field form/UI state wrappers (e.g. `useEmail`,
 * `usePassword`, `useError`, `useLoading`, `useIsOpen`) when placed on a
 * shared `HookNode` with no custom logic/steps/code/prompt/actions.
 */
const SIMPLE_LOCAL_STATE_HOOK_NAME_RE =
  /^use(?:email|password|confirmpassword|newpassword|currentpassword|username|displayname|fullname|firstname|lastname|name|phone|bio|title|description|error|errormessage|success|message|messagetext|inputtext|searchinput|searchquery|query|filter|filtertext|draft|drafttext|text|value|val|count|counter|loading|isloading|submitting|issubmitting|pending|ispending|open|isopen|closed|isclosed|visible|isvisible|show|modalopen|dialogopen|draweropen|selected|activetab|tab|step|page|checked|ischecked|enabled|isenabled|disabled|isdisabled|dirty|touched|focused|hovered|expanded|collapsed|flag|toggle)$/i;

export function isTrivialStateWrapperHook(hook: {
  name?: string;
  hookType?: HookItem["hookType"];
  actionSteps?: ReadonlyArray<unknown>;
  code?: string;
  prompt?: string;
  actions?: ReadonlyArray<unknown>;
}): boolean {
  const hookType = hook.hookType ?? "custom";
  if (hookType !== "custom") return false;
  const name = typeof hook.name === "string" ? hook.name.trim() : "";
  if (!SIMPLE_LOCAL_STATE_HOOK_NAME_RE.test(name)) return false;
  const hasSteps = Array.isArray(hook.actionSteps) && hook.actionSteps.length > 0;
  const hasCode = typeof hook.code === "string" && hook.code.trim().length > 0;
  const hasPrompt = typeof hook.prompt === "string" && hook.prompt.trim().length > 0;
  const hasActions = Array.isArray(hook.actions) && hook.actions.length > 0;
  return !hasSteps && !hasCode && !hasPrompt && !hasActions;
}

/**
 * Normalizes and builds a `HookItem` while enforcing `@workspace/canvas` scope rules
 * and preserving extended fields (`logicMode: "steps"`, `effectTrigger`, cleanup).
 */
export function buildNormalizedHookItem(
  input: HookItemDraftInput,
  scope: AnyHookScope,
  existingHook?: HookItem,
): { ok: true; hook: HookItem } | { ok: false; error: string } {
  const hookType: HookItem["hookType"] =
    input.hookType ?? existingHook?.hookType ?? "custom";

  if (!canUseHookInScope(hookType, scope)) {
    const hint =
      scope === "app" || scope === "zone"
        ? `HookNode (${scope} scope) only supports "custom", "useSyncExternalStore", and "useContext". Put component-local hooks like "${hookType}" in WebPage \`localHooks\` or PageSection \`localHooks\` instead.`
        : `Hook type "${hookType}" is not allowed at "${scope}" scope.`;
    return { ok: false, error: hint };
  }

  const effectiveShareMode =
    scope === "section" || scope === "page"
      ? undefined
      : resolveEffectiveShareMode(
          {
            name: input.name,
            hookType,
            shareMode: input.shareMode ?? existingHook?.shareMode,
            targetEndpointId:
              input.targetEndpointId ?? existingHook?.targetEndpointId,
          },
          scope,
        );

  const rawLogicMode = input.logicMode ?? existingHook?.logicMode;
  const builderLogicMode =
    rawLogicMode === "natural_language" || rawLogicMode === "code"
      ? rawLogicMode
      : undefined;

  const base = buildHookItem({
    id: input.id ?? existingHook?.id,
    name: input.name,
    hookType,
    ...(effectiveShareMode ? { shareMode: effectiveShareMode } : {}),
    description: input.description ?? existingHook?.description,
    valueType: input.valueType ?? existingHook?.valueType,
    setterName: input.setterName ?? existingHook?.setterName,
    initialValue: input.initialValue ?? existingHook?.initialValue,
    deps: input.deps ?? existingHook?.deps,
    providerName: input.providerName ?? existingHook?.providerName,
    actions: input.actions
      ? mergeNamedItemsByIdOrName(existingHook?.actions || [], input.actions)
      : existingHook?.actions,
    inputParams: input.inputParams
      ? mergeNamedItemsByIdOrName(
          existingHook?.inputParams || [],
          input.inputParams,
        )
      : existingHook?.inputParams,
    returnSchema: input.returnSchema
      ? mergeNamedItemsByIdOrName(
          existingHook?.returnSchema || [],
          input.returnSchema,
        )
      : existingHook?.returnSchema,
    logicMode: builderLogicMode,
    prompt: input.prompt ?? existingHook?.prompt,
    code: input.code ?? existingHook?.code,
    targetEndpointId: input.targetEndpointId ?? existingHook?.targetEndpointId,
    targetEventId: input.targetEventId ?? existingHook?.targetEventId,
  });

  const effectTrigger = input.effectTrigger ?? existingHook?.effectTrigger;
  const actionSteps =
    input.actionSteps !== undefined
      ? toFrontendActionStepDraftList(input.actionSteps)
      : existingHook?.actionSteps;
  const effectiveLogicMode =
    rawLogicMode ??
    (Array.isArray(actionSteps) && actionSteps.length > 0 && !input.code && !input.prompt
      ? ("steps" as const)
      : undefined);
  const hasCleanup = input.hasCleanup ?? existingHook?.hasCleanup;
  const cleanupMode = input.cleanupMode ?? existingHook?.cleanupMode;
  const cleanupPrompt = input.cleanupPrompt ?? existingHook?.cleanupPrompt;
  const cleanupCode = input.cleanupCode ?? existingHook?.cleanupCode;
  const cleanupSteps =
    input.cleanupSteps !== undefined
      ? toFrontendActionStepDraftList(input.cleanupSteps)
      : existingHook?.cleanupSteps;

  if (Array.isArray(actionSteps)) {
    const stepValidation = validateHookActionSteps(hookType, actionSteps);
    if (!stepValidation.ok) {
      return { ok: false, error: stepValidation.error };
    }
  }

  const hook: HookItem = {
    ...base,
    ...(effectiveLogicMode ? { logicMode: effectiveLogicMode } : {}),
    ...(effectTrigger ? { effectTrigger } : {}),
    ...(actionSteps ? { actionSteps } : {}),
    ...(hasCleanup !== undefined ? { hasCleanup } : {}),
    ...(cleanupMode ? { cleanupMode } : {}),
    ...(cleanupPrompt !== undefined ? { cleanupPrompt } : {}),
    ...(cleanupCode !== undefined ? { cleanupCode } : {}),
    ...(cleanupSteps ? { cleanupSteps } : {}),
  };

  if (scope === "section" || scope === "page") {
    delete hook.shareMode;
  }

  return { ok: true, hook };
}

/**
 * Validates `define_hook` steps inside a `HookItem`'s `actionSteps[]`.
 * Mirrors `HookConfig.tsx` (`allowDefineHook={hook.hookType === "custom"}`) and
 * `DefineHookStep.tsx` (`getAllowedHookTypesForScope("page").filter(e => e.type !== "custom")`).
 */
export function validateHookActionSteps(
  parentHookType: HookItem["hookType"],
  steps: ReadonlyArray<Record<string, unknown>>,
): { ok: true } | { ok: false; error: string } {
  for (const step of steps) {
    if (!step || typeof step !== "object") continue;
    if (step.type === "define_hook") {
      if (parentHookType !== "custom") {
        return {
          ok: false,
          error: `Step type "define_hook" is only allowed inside a "custom" hook's actionSteps (got hookType "${parentHookType}").`,
        };
      }
      const defineHookType =
        typeof step.defineHookType === "string" && step.defineHookType.trim()
          ? step.defineHookType.trim()
          : "useState";
      if (!canUseHookInScope(defineHookType, "page") || defineHookType === "custom") {
        return {
          ok: false,
          error: `Invalid defineHookType "${defineHookType}" in define_hook step: must be a built-in page-allowed React hook (e.g. "useState", "useReducer", "useRef", "useMemo", "useCallback", "useEffect", "useContext").`,
        };
      }
    }
    for (const nestedKey of ["thenSteps", "elseSteps", "loopSteps", "trySteps", "catchSteps"] as const) {
      const nested = step[nestedKey];
      if (Array.isArray(nested)) {
        const res = validateHookActionSteps(
          parentHookType,
          nested as ReadonlyArray<Record<string, unknown>>,
        );
        if (!res.ok) return res;
      }
    }
  }
  return { ok: true };
}

/**
 * Builds `HookNode` data using `@workspace/canvas` `buildHookData` while preserving
 * full `HookItem[]` typing (including `logicMode: "steps"` and cleanup fields).
 */
export function buildHookNodeDataPayload(input: {
  label?: string;
  scope?: HookScope;
  targetWebAppId?: string;
  zoneId?: string;
  description?: string;
  hooks: HookItem[];
}) {
  const base = buildHookData({
    label: input.label,
    scope: input.scope,
    targetWebAppId: input.targetWebAppId,
    zoneId: input.zoneId,
    description: input.description,
    hooks: [],
  });
  return {
    ...base,
    reactHooks: input.hooks,
  };
}

export function resolveConnectedWebAppIdForPage(
  pageNode: NodeLike,
  nodes: readonly NodeLike[],
  edges: readonly EdgeLike[],
): string | undefined {
  if (typeof pageNode.data?.targetWebAppId === "string" && pageNode.data.targetWebAppId) {
    return pageNode.data.targetWebAppId;
  }
  if (typeof pageNode.data?.parentId === "string" && pageNode.data.parentId) {
    return pageNode.data.parentId;
  }
  const appEdge = edges.find(
    (e) =>
      (e.source === pageNode.id || e.target === pageNode.id) &&
      nodes.some(
        (n) => n.type === "webApp" && (n.id === e.source || n.id === e.target),
      ),
  );
  if (!appEdge) return undefined;
  return appEdge.source === pageNode.id ? appEdge.target : appEdge.source;
}

/**
 * Mirrors `SectionHooksStrip.tsx` visibility rules for whether a `HookNode` is
 * accessible from a `WebPageNode` (app-wide or matching `zoneId` within the same `webApp`).
 */
export function isHookNodeAccessibleToPage(
  hookNode: NodeLike,
  pageNode: NodeLike,
  nodes: readonly NodeLike[],
  edges: readonly EdgeLike[],
): { allowed: true; scope: HookScope } | { allowed: false; reason: string } {
  const scope: HookScope = hookNode.data?.scope === "app" ? "app" : "zone";
  const hookAppId =
    typeof hookNode.data?.targetWebAppId === "string" && hookNode.data.targetWebAppId
      ? hookNode.data.targetWebAppId
      : undefined;
  const pageAppId = resolveConnectedWebAppIdForPage(pageNode, nodes, edges);

  if (hookAppId && pageAppId && hookAppId !== pageAppId) {
    return {
      allowed: false,
      reason: `HookNode "${hookNode.id}" belongs to WebApp "${hookAppId}", not "${pageAppId}".`,
    };
  }

  if (scope === "app") {
    return { allowed: true, scope };
  }

  const hookZoneId =
    typeof hookNode.data?.zoneId === "string" && hookNode.data.zoneId
      ? hookNode.data.zoneId
      : undefined;
  const pageZoneId =
    typeof pageNode.data?.zoneId === "string" && pageNode.data.zoneId
      ? pageNode.data.zoneId
      : undefined;

  if (!hookZoneId) {
    return {
      allowed: false,
      reason: `Zone-scoped HookNode "${hookNode.id}" has no zoneId configured.`,
    };
  }
  if (!pageZoneId || hookZoneId !== pageZoneId) {
    return {
      allowed: false,
      reason: `Zone-scoped HookNode "${hookNode.id}" (zone="${hookZoneId}") can only be included in pages in the same zone (page zone="${pageZoneId || "none"}"). Promote the hook to "app" scope to share across zones.`,
    };
  }

  return { allowed: true, scope };
}

/**
 * Adds/updates a `SectionHookRef` on a `WebPage` section and ensures the
 * `hook-reference` edge (`hook-out-<hookId>` -> `section-hook-in:<sectionId>:<hookId>`) exists.
 */
export async function syncHookRefToPageSection(params: {
  convex: ConvexHttpClient;
  projectId: string;
  pageNode: CanvasNodeRecord;
  sectionId: string;
  hookNode: CanvasNodeRecord;
  hookItem: HookItem;
  nodes: readonly NodeLike[];
  edges: readonly EdgeLike[];
}): Promise<{
  ok: boolean;
  message: string;
  edgeId?: string;
  sectionId: string;
  hookScope?: HookScope;
}> {
  const { convex, projectId, pageNode, sectionId, hookNode, hookItem, nodes, edges } =
    params;

  const access = isHookNodeAccessibleToPage(hookNode, pageNode, nodes, edges);
  if (!access.allowed) {
    return { ok: false, message: access.reason, sectionId };
  }

  const rawSections = Array.isArray(pageNode.data?.sections)
    ? (pageNode.data.sections as Array<Record<string, unknown>>)
    : [];
  const secIdx = rawSections.findIndex((s) => s?.id === sectionId);
  if (secIdx === -1) {
    return {
      ok: false,
      message: `Section "${sectionId}" not found on WebPage "${pageNode.id}".`,
      sectionId,
    };
  }

  const targetSection = rawSections[secIdx]!;
  const existingRefs = Array.isArray(targetSection.hookRefs)
    ? (targetSection.hookRefs as Array<Record<string, unknown>>)
    : [];
  const refEntry = {
    hookNodeId: hookNode.id,
    hookId: hookItem.id,
    hookName: hookItem.name,
    hookType: hookItem.hookType,
    hookScope: access.scope,
  };
  const alreadyHasRef = existingRefs.some(
    (r) => r.hookNodeId === hookNode.id && r.hookId === hookItem.id,
  );
  const nextRefs = alreadyHasRef
    ? existingRefs.map((r) =>
        r.hookNodeId === hookNode.id && r.hookId === hookItem.id ? refEntry : r,
      )
    : [...existingRefs, refEntry];

  const nextSections = rawSections.map((s, idx) =>
    idx === secIdx ? { ...s, hookRefs: nextRefs } : s,
  );

  await convexPatchNodeData(convex, projectId, pageNode.id, {
    sections: nextSections,
  });
  if (pageNode.data) {
    pageNode.data.sections = nextSections as typeof pageNode.data.sections;
  }

  const sourceHandle = getHookOutHandle(hookItem.id);
  const targetHandle = getSectionHookInHandle(sectionId, hookItem.id);
  const wireRes = await applyConnectionWithEffects({
    convex,
    projectId,
    sourceNodeId: hookNode.id,
    targetNodeId: pageNode.id,
    sourceHandle,
    targetHandle,
    extraEdgeData: {
      hookId: hookItem.id,
      hookName: hookItem.name,
      hookType: hookItem.hookType,
      hookScope: access.scope,
      sectionId,
    },
  });

  return {
    ok: wireRes.ok,
    message: wireRes.message,
    edgeId: wireRes.edgeId,
    sectionId,
    hookScope: access.scope,
  };
}
