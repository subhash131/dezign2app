import {
  canUseHookInScope,
  isHookType,
  resolveCanonicalStoreAction,
  toVarName,
  type HookItem,
} from "@workspace/canvas";
import { normalizeIdentifier } from "../dbOperationBindings";
import { findMatchingServiceEndpointForApiCall } from "../shared";
import type {
  EventTargetRef,
  FrontendActionStepLike,
  FrontendFieldSource,
  FrontendStepContext,
} from "@workspace/types";
import {
  type EnrichFrontendStepContext,
  normalizePrevResponseFieldPath,
  resolveApiCallRequestBindings,
  resolveFrontendPrevResponseSource,
  resolvePriorFrontendStepId,
} from "./bindings";

export type { EnrichFrontendStepContext };

const INTERACTION_EVENT_RE = /^(?:change|input|keydown|keyup|submit)$/i;

function isInteractionTriggerEvent(event?: string): boolean {
  return Boolean(event && INTERACTION_EVENT_RE.test(event.trim()));
}

function resolveDefaultTargetRef(
  actionEvent?: string,
  explicitDefault?: EventTargetRef,
): EventTargetRef {
  if (explicitDefault) return explicitDefault;
  const lower = (actionEvent || "").trim().toLowerCase();
  if (lower === "keydown" || lower === "keyup") return "event";
  return "currentTarget";
}

function resolveDefaultEventTargetProp(
  actionEvent?: string,
  targetRef: EventTargetRef = "currentTarget",
): string {
  const lower = (actionEvent || "").trim().toLowerCase();
  if (targetRef === "event") {
    if (lower === "keydown" || lower === "keyup") return "key";
    if (lower === "click" || lower === "dblclick" || lower === "doubleclick") {
      return "clientX";
    }
    return "type";
  }
  if (lower === "change" || lower === "input" || lower === "submit") return "value";
  if (lower === "scroll") return "scrollTop";
  return "dataset.id";
}

type FieldSourceLike = FrontendFieldSource | { kind: string; [k: string]: unknown };

function normalizeFrontendFieldSource(
  source: FieldSourceLike | undefined,
  ctx: EnrichFrontendStepContext,
  preferEventTarget = false,
): FrontendFieldSource | undefined {
  if (!source || typeof source !== "object") return source as FrontendFieldSource | undefined;
  if (source.kind === "event_target") {
    const rawRef = source.targetRef;
    const targetRef: EventTargetRef =
      rawRef === "currentTarget" || rawRef === "target" || rawRef === "event"
        ? rawRef
        : resolveDefaultTargetRef(ctx.actionEvent, ctx.defaultTargetRef);
    const propPath =
      typeof source.propPath === "string" && source.propPath.trim()
        ? source.propPath.trim()
        : resolveDefaultEventTargetProp(ctx.actionEvent, targetRef);
    return {
      kind: "event_target",
      targetRef,
      propPath,
    };
  }
  if (source.kind === "user_input") {
    if (preferEventTarget && isInteractionTriggerEvent(ctx.actionEvent)) {
      const targetRef = resolveDefaultTargetRef(ctx.actionEvent, ctx.defaultTargetRef);
      return {
        kind: "event_target",
        targetRef,
        propPath: resolveDefaultEventTargetProp(ctx.actionEvent, targetRef),
      };
    }
    return {
      kind: "state_var",
      sourceType: "local",
      stateKey: typeof source.fieldName === "string" ? source.fieldName : "",
    };
  }
  if (source.kind === "prev_response") {
    return resolveFrontendPrevResponseSource(source, ctx);
  }
  if (source.kind === "literal") {
    const rawVal =
      source.value === undefined || source.value === null
        ? ""
        : String(source.value).trim();
    if (
      preferEventTarget &&
      !rawVal &&
      /^(?:change|input)$/i.test((ctx.actionEvent || "").trim())
    ) {
      const targetRef = resolveDefaultTargetRef(ctx.actionEvent, ctx.defaultTargetRef);
      return {
        kind: "event_target",
        targetRef,
        propPath: resolveDefaultEventTargetProp(ctx.actionEvent, targetRef),
      };
    }
  }
  return source as FrontendFieldSource;
}

export function configureApiCallStep(
  step: FrontendActionStepLike,
  ctx: EnrichFrontendStepContext,
): FrontendActionStepLike {
  const matchedEp = findMatchingServiceEndpointForApiCall(
    step as Record<string, unknown>,
    ctx.nodes,
    ctx.endpoints as Parameters<typeof findMatchingServiceEndpointForApiCall>[2],
  );

  const requestBindings = resolveApiCallRequestBindings(
    step,
    matchedEp as Parameters<typeof resolveApiCallRequestBindings>[1],
    ctx,
    normalizeFrontendFieldSource,
  );

  const hasExecutingSteps =
    Array.isArray(step.onExecutingSteps) && step.onExecutingSteps.length > 0;
  const hasSuccessSteps =
    Array.isArray(step.onSuccessSteps) && step.onSuccessSteps.length > 0;
  const hasErrorSteps =
    Array.isArray(step.onErrorSteps) && step.onErrorSteps.length > 0;

  return {
    ...step,
    ...(matchedEp
      ? {
          serviceNodeId: matchedEp.nodeId,
          endpointId: matchedEp.id,
          method: step.method || matchedEp.type,
          route: step.route || matchedEp.name,
        }
      : {}),
    requestBindings,
    ...(hasExecutingSteps && step.enableOnExecuting === undefined
      ? { enableOnExecuting: true }
      : {}),
    ...(hasSuccessSteps && step.enableOnSuccess === undefined
      ? { enableOnSuccess: true }
      : {}),
    ...(hasErrorSteps && step.enableOnError === undefined
      ? { enableOnError: true }
      : {}),
  };
}

function findMatchingAuthStateVar(
  candidates: readonly string[],
  ctx: EnrichFrontendStepContext,
): FrontendFieldSource | undefined {
  const normalizedCandidates = candidates
    .map((c) => c.trim().toLowerCase())
    .filter(Boolean);
  if (normalizedCandidates.length === 0) return undefined;

  const allLocalHooks = [
    ...(ctx.sectionLocalHooks ?? []),
    ...(ctx.pageLocalHooks ?? []),
  ];
  for (const cand of normalizedCandidates) {
    const matchedHook = allLocalHooks.find(
      (h) =>
        h.id === cand ||
        h.name.trim().toLowerCase() === cand ||
        h.name.trim().replace(/^use(?=[A-Z_])/, "").toLowerCase() === cand,
    );
    if (matchedHook) {
      const cleanKey = matchedHook.name.trim().replace(/^use(?=[A-Z_])/, "");
      const stateKey =
        cleanKey && cleanKey !== matchedHook.name.trim()
          ? cleanKey.charAt(0).toLowerCase() + cleanKey.slice(1)
          : matchedHook.name.trim();
      return {
        kind: "state_var",
        stateKey,
        sourceType: "local",
      };
    }
  }

  for (const cand of normalizedCandidates) {
    const matchedState = (ctx.sectionStates ?? []).find(
      (s) => typeof s.name === "string" && s.name.trim().toLowerCase() === cand,
    ) as
      | { id?: string; name?: string; storeNodeId?: string; storeId?: string; storeName?: string }
      | undefined;
    if (matchedState?.name) {
      const storeNodeId = matchedState.storeNodeId || matchedState.storeId;
      return {
        kind: "state_var",
        stateKey: matchedState.name,
        sourceType: storeNodeId || matchedState.storeName ? "store" : "local",
        ...(storeNodeId ? { storeNodeId } : {}),
        ...(matchedState.storeName ? { storeName: matchedState.storeName } : {}),
      };
    }
  }

  for (const node of ctx.nodes) {
    if (node.type !== "state_store") continue;
    const fields = Array.isArray(node.data?.fields)
      ? (node.data.fields as Array<{ name?: string }>)
      : [];
    const storeName = String(node.data?.storeName || node.data?.label || "").trim();
    for (const cand of normalizedCandidates) {
      const matchedField = fields.find(
        (f) => typeof f.name === "string" && f.name.trim().toLowerCase() === cand,
      );
      if (matchedField?.name) {
        return {
          kind: "state_var",
          stateKey: matchedField.name,
          sourceType: "store",
          storeNodeId: node.id,
          ...(storeName ? { storeName } : {}),
        };
      }
    }
  }

  return undefined;
}

const AUTH_DOM_EVENT_PROP_RE = /^(?:formData\.|dataset\.|aria-|value$|checked$|files$|id$|name$|type$)/i;

function normalizeAuthFieldSource(
  source: FieldSourceLike | undefined,
  defaultFieldNames: readonly string[],
  ctx: EnrichFrontendStepContext,
): FrontendFieldSource | undefined {
  if (!source || typeof source !== "object") return source as FrontendFieldSource | undefined;

  if (source.kind === "local_hook" || source.kind === "hook") {
    const rawName =
      typeof source.hookName === "string" && source.hookName.trim()
        ? source.hookName.trim()
        : typeof source.hookId === "string" && source.hookId.trim()
          ? source.hookId.trim()
          : "";
    return (
      findMatchingAuthStateVar(
        rawName ? [rawName, ...defaultFieldNames] : defaultFieldNames,
        ctx,
      ) ?? {
        kind: "state_var",
        stateKey: rawName || defaultFieldNames[0] || "",
        sourceType: "local",
      }
    );
  }

  // Repair invalid `event_target` mappings like `e.currentTarget.email` / `e.currentTarget.password`
  // on auth submit/click steps, while preserving intentional `formData.<field>` bindings.
  if (source.kind === "event_target") {
    const rawProp = typeof source.propPath === "string" ? source.propPath.trim() : "";
    if (!rawProp.startsWith("formData.")) {
      const matched = findMatchingAuthStateVar(
        rawProp ? [rawProp, ...defaultFieldNames] : defaultFieldNames,
        ctx,
      );
      if (matched) return matched;
      if (rawProp && !AUTH_DOM_EVENT_PROP_RE.test(rawProp)) {
        const normalizedKey = rawProp.includes(".") ? rawProp.split(".").pop() || rawProp : rawProp;
        return {
          kind: "state_var",
          stateKey: normalizedKey,
          sourceType: "local",
        };
      }
    }
  }

  // Resolve shorthand literal identifier strings (e.g. "email" / "password") when a matching hook/state exists.
  if (source.kind === "prev_response") {
    return resolveFrontendPrevResponseSource(source, ctx);
  }
  if (source.kind === "literal") {
    const rawVal =
      source.value === undefined || source.value === null ? "" : String(source.value).trim();
    if (rawVal && /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(rawVal)) {
      const matched = findMatchingAuthStateVar([rawVal], ctx);
      if (matched) return matched;
    }
  }

  return normalizeFrontendFieldSource(source, ctx);
}

export function configureAuthActionStep(
  step: FrontendActionStepLike,
  ctx: EnrichFrontendStepContext,
): FrontendActionStepLike {
  const authNodes = ctx.nodes.filter((n) => n.type === "auth");
  const matchedAuth =
    (step.authNodeId
      ? authNodes.find((n) => n.id === step.authNodeId)
      : undefined) || authNodes[0];

  const hasExecutingSteps = Array.isArray(step.onExecutingSteps) && step.onExecutingSteps.length > 0;
  const hasSuccessSteps = Array.isArray(step.onSuccessSteps) && step.onSuccessSteps.length > 0;
  const hasErrorSteps = Array.isArray(step.onErrorSteps) && step.onErrorSteps.length > 0;
  const authEmailSource = normalizeAuthFieldSource(step.authEmailSource, ["email"], ctx);
  const authPasswordSource = normalizeAuthFieldSource(step.authPasswordSource, ["password"], ctx);
  const authNameSource = normalizeAuthFieldSource(
    step.authNameSource,
    ["name", "displayName", "fullName"],
    ctx,
  );
  const authOrgIdSource = normalizeAuthFieldSource(
    step.authOrgIdSource,
    ["organizationId", "orgId"],
    ctx,
  );

  return {
    ...step,
    ...(matchedAuth ? { authNodeId: matchedAuth.id } : {}),
    authOperation: step.authOperation || "getSession",
    ...(authEmailSource ? { authEmailSource } : {}),
    ...(authPasswordSource ? { authPasswordSource } : {}),
    ...(authNameSource ? { authNameSource } : {}),
    ...(authOrgIdSource ? { authOrgIdSource } : {}),
    ...(hasExecutingSteps && step.enableOnExecuting === undefined
      ? { enableOnExecuting: true }
      : {}),
    ...(hasSuccessSteps && step.enableOnSuccess === undefined
      ? { enableOnSuccess: true }
      : {}),
    ...(hasErrorSteps && step.enableOnError === undefined
      ? { enableOnError: true }
      : {}),
  };
}

export function configureStoragePutStep(
  step: FrontendActionStepLike,
  ctx: EnrichFrontendStepContext,
): FrontendActionStepLike {
  const storageNodes = ctx.nodes.filter((n) => n.type === "storage");
  const matchedStorage =
    (step.storageNodeId
      ? storageNodes.find((n) => n.id === step.storageNodeId)
      : undefined) || storageNodes[0];

  const buckets =
    (matchedStorage?.data?.buckets as Array<{ id?: string; name?: string }> | undefined) ||
    [];
  const matchedBucket =
    (step.bucketId
      ? buckets.find((b) => b.id === step.bucketId || b.name === step.bucketId)
      : undefined) || buckets[0];

  let presignedUrlSource = step.presignedUrlSource;
  if (presignedUrlSource && typeof presignedUrlSource === "object") {
    const priorSteps = ctx.priorSteps ?? [];
    const resolvedStepId =
      resolvePriorFrontendStepId(presignedUrlSource.stepId, priorSteps) ??
      presignedUrlSource.stepId;
    const matchedPrior = resolvedStepId
      ? priorSteps.find((s) => s.id === resolvedStepId)
      : undefined;
    presignedUrlSource = {
      stepId: resolvedStepId || "",
      fieldPath: normalizePrevResponseFieldPath(
        presignedUrlSource.fieldPath,
        matchedPrior,
        ctx,
      ),
    };
  }

  return {
    ...step,
    ...(matchedStorage ? { storageNodeId: matchedStorage.id } : {}),
    ...(matchedBucket?.id ? { bucketId: matchedBucket.id } : {}),
    ...(presignedUrlSource ? { presignedUrlSource } : {}),
  };
}

export function configureStateMutationStep(
  step: FrontendActionStepLike,
  ctx: EnrichFrontendStepContext,
): FrontendActionStepLike {
  const stores = ctx.nodes.filter((n) => n.type === "state_store");
  const targetKind =
    step.stateTargetKind === "store" || step.stateStoreNodeId
      ? "store"
      : "local";

  const storeRef = typeof step.stateStoreNodeId === "string" ? step.stateStoreNodeId.trim() : "";
  let matchedStore = storeRef
    ? stores.find((n) => {
        if (n.id === storeRef) return true;
        const sName =
          typeof n.data?.storeName === "string" ? n.data.storeName.trim().toLowerCase() : "";
        const lbl = typeof n.data?.label === "string" ? n.data.label.trim().toLowerCase() : "";
        return sName === storeRef.toLowerCase() || lbl === storeRef.toLowerCase();
      })
    : undefined;
  if (!matchedStore && targetKind === "store") {
    matchedStore = stores[0];
  }

  let stateKey = step.stateKey;
  if (!stateKey && targetKind === "local" && ctx.sectionStates.length === 1) {
    stateKey = ctx.sectionStates[0]?.name;
  }

  const normalizedValueSource = normalizeFrontendFieldSource(
    step.stateValueSource,
    ctx,
    true,
  );
  const normalizedPayloadBindings = Array.isArray(step.statePayloadBindings)
    ? step.statePayloadBindings.map((b) => ({
        ...b,
        source: normalizeFrontendFieldSource(b.source, ctx, true) || b.source,
      }))
    : undefined;

  let stateTargetFieldId = step.stateTargetFieldId;
  let stateReducerName = step.stateReducerName;
  const requestedAction =
    (typeof step.stateActionName === "string" && step.stateActionName.trim()) ||
    (typeof step.stateUpdateType === "string" && step.stateUpdateType.trim()) ||
    undefined;
  let resolvedAction = requestedAction || "set";

  if (targetKind === "store" && matchedStore) {
    const storeFields = Array.isArray(matchedStore.data?.fields)
      ? (matchedStore.data.fields as Array<{
          id?: string;
          name?: string;
          type?: string;
          isArray?: boolean;
          reducer?: string;
          customReducerCode?: string;
          actions?: string[];
          reducerActions?: string[];
        }>)
      : [];
    const storeActions = Array.isArray(matchedStore.data?.actions)
      ? (matchedStore.data.actions as Array<{
          id?: string;
          name?: string;
          targetFieldId?: string;
          targetFieldName?: string;
          actionType?: string;
        }>)
      : undefined;
    const matchedField =
      (stateTargetFieldId ? storeFields.find((f) => f.id === stateTargetFieldId) : undefined) ||
      (stateKey
        ? storeFields.find(
            (f) => (f.name || "").trim().toLowerCase() === stateKey!.trim().toLowerCase(),
          )
        : undefined) ||
      (storeFields.length === 1 ? storeFields[0] : undefined);

    if (matchedField) {
      if (!stateTargetFieldId && matchedField.id) {
        stateTargetFieldId = matchedField.id;
      }
      if (matchedField.name) {
        stateKey = matchedField.name;
      }
      if (!stateReducerName) {
        stateReducerName =
          matchedField.reducer || (matchedField.name ? `${matchedField.name}_reducer` : undefined);
      }
      const canonical = resolveCanonicalStoreAction(
        requestedAction,
        matchedField,
        storeActions,
        Boolean(normalizedValueSource) || Boolean(normalizedPayloadBindings?.length),
      );
      if (canonical) {
        resolvedAction = canonical;
      } else if (requestedAction) {
        // Recover when AI emits a setter-style name (e.g. "setIsSending", "toggleIsSending", "resetMessages")
        // that isn't defined on store.actions — map its verb prefix onto the field's canonical reducer action.
        const fieldNameSuffix = (matchedField.name || "").trim().toLowerCase();
        const reqLower = requestedAction.trim().toLowerCase();
        const verbMatch = fieldNameSuffix && reqLower.endsWith(fieldNameSuffix)
          ? reqLower.slice(0, reqLower.length - fieldNameSuffix.length)
          : undefined;
        const prefixCanonical = verbMatch
          ? resolveCanonicalStoreAction(
              verbMatch,
              matchedField,
              storeActions,
              Boolean(normalizedValueSource) || Boolean(normalizedPayloadBindings?.length),
            )
          : undefined;
        resolvedAction = prefixCanonical ?? requestedAction;
      }
    }
  }

  return {
    ...step,
    stateTargetKind: targetKind,
    ...(matchedStore ? { stateStoreNodeId: matchedStore.id } : {}),
    ...(stateTargetFieldId ? { stateTargetFieldId } : {}),
    ...(stateReducerName ? { stateReducerName } : {}),
    ...(stateKey ? { stateKey } : {}),
    stateUpdateType: resolvedAction,
    ...(targetKind === "store" ? { stateActionName: resolvedAction } : {}),
    ...(normalizedValueSource ? { stateValueSource: normalizedValueSource } : {}),
    ...(normalizedPayloadBindings ? { statePayloadBindings: normalizedPayloadBindings } : {}),
  };
}

export function configureBrowserStorageStep(
  step: FrontendActionStepLike,
  ctx?: EnrichFrontendStepContext,
): FrontendActionStepLike {
  const storageValueSource = ctx
    ? normalizeFrontendFieldSource(step.storageValueSource, ctx)
    : step.storageValueSource;
  return {
    ...step,
    storageEngine:
      step.storageEngine === "sessionStorage" ? "sessionStorage" : "localStorage",
    storageOperation: step.storageOperation || "set",
    ...(storageValueSource ? { storageValueSource } : {}),
  };
}

export function configureNavigationStep(
  step: FrontendActionStepLike,
  ctx: EnrichFrontendStepContext,
): FrontendActionStepLike {
  const pages = ctx.nodes.filter((n) => n.type === "webPage");
  const routeNorm = normalizeIdentifier(step.targetRoute);
  const matchedPage =
    (step.targetPageId
      ? pages.find((p) => p.id === step.targetPageId)
      : undefined) ||
    pages.find(
      (p) =>
        routeNorm &&
        (normalizeIdentifier(String(p.data?.route || "")) === routeNorm ||
          normalizeIdentifier(String(p.data?.label || "")) === routeNorm),
    );

  const pathParamBindings = Array.isArray(step.pathParamBindings)
    ? step.pathParamBindings.map((b) => ({
        ...b,
        source: normalizeFrontendFieldSource(b.source, ctx) || b.source,
      }))
    : undefined;
  const queryParamBindings = Array.isArray(step.queryParamBindings)
    ? step.queryParamBindings.map((b) => ({
        ...b,
        source: normalizeFrontendFieldSource(b.source, ctx) || b.source,
      }))
    : undefined;

  return {
    ...step,
    navType: step.navType || (matchedPage ? "page" : "route"),
    ...(matchedPage
      ? {
          targetPageId: matchedPage.id,
          targetRoute: step.targetRoute || String(matchedPage.data?.route || ""),
        }
      : {}),
    navCondition: step.navCondition || "direct",
    ...(pathParamBindings ? { pathParamBindings } : {}),
    ...(queryParamBindings ? { queryParamBindings } : {}),
  };
}

export function configureFrontendTransformStep(
  step: FrontendActionStepLike,
  ctx: EnrichFrontendStepContext,
): FrontendActionStepLike {
  const candidates = ctx.nodes.filter(
    (n) => n.type === "transformer" || n.type === "transformer_ref",
  );
  const fnName = step.functionRef?.name || step.name;
  const fnNorm = normalizeIdentifier(fnName);
  const matched = candidates.find(
    (n) =>
      (step.transformerNodeId && n.id === step.transformerNodeId) ||
      (fnNorm &&
        (normalizeIdentifier(String(n.data?.functionName || "")) === fnNorm ||
          normalizeIdentifier(String(n.data?.label || "")) === fnNorm)),
  );

  const transformBindings = Array.isArray(step.transformBindings)
    ? step.transformBindings.map((b) => ({
        ...b,
        source: normalizeFrontendFieldSource(b.source, ctx) || b.source,
      }))
    : undefined;

  let responseSource = step.responseSource;
  if (responseSource && typeof responseSource === "object") {
    const priorSteps = ctx.priorSteps ?? [];
    const resolvedStepId =
      resolvePriorFrontendStepId(responseSource.stepId, priorSteps) ??
      responseSource.stepId;
    const matchedPrior = resolvedStepId
      ? priorSteps.find((s) => s.id === resolvedStepId)
      : undefined;
    responseSource = {
      stepId: resolvedStepId || "",
      ...(responseSource.fieldPath !== undefined
        ? {
            fieldPath: normalizePrevResponseFieldPath(
              responseSource.fieldPath,
              matchedPrior,
              ctx,
            ),
          }
        : {}),
    };
  }

  return {
    ...step,
    ...(matched ? { transformerNodeId: matched.id } : {}),
    functionRef: {
      ...(step.functionRef || {}),
      name:
        step.functionRef?.name ||
        (matched?.data?.functionName ? String(matched.data.functionName) : undefined) ||
        toVarName(step.name || "transform"),
      importPath:
        step.functionRef?.importPath || "@workspace/transformers",
    },
    ...(transformBindings ? { transformBindings } : {}),
    ...(responseSource ? { responseSource } : {}),
  };
}

export function configureNotificationStep(
  step: FrontendActionStepLike,
): FrontendActionStepLike {
  return {
    ...step,
    notifyType: step.notifyType === "alert" ? "alert" : "toast",
    notifyLevel: step.notifyLevel || "info",
  };
}

export function configureUpdateQueryParamsStep(
  step: FrontendActionStepLike,
  ctx: EnrichFrontendStepContext,
): FrontendActionStepLike {
  const queryParamValueSource = normalizeFrontendFieldSource(
    step.queryParamValueSource,
    ctx,
  );
  const queryParamsUpdates = Array.isArray(step.queryParamsUpdates)
    ? step.queryParamsUpdates.map((u) => ({
        ...u,
        ...(u.valueSource !== undefined
          ? {
              valueSource:
                normalizeFrontendFieldSource(u.valueSource, ctx) || u.valueSource,
            }
          : {}),
      }))
    : undefined;
  return {
    ...step,
    ...(queryParamValueSource ? { queryParamValueSource } : {}),
    ...(queryParamsUpdates ? { queryParamsUpdates } : {}),
  };
}

export function configureVariableActionStep(
  step: FrontendActionStepLike,
  ctx: EnrichFrontendStepContext,
): FrontendActionStepLike {
  const variableSource = normalizeFrontendFieldSource(step.variableSource, ctx);
  return {
    ...step,
    ...(variableSource ? { variableSource } : {}),
  };
}

export function configureLoopActionStep(
  step: FrontendActionStepLike,
  ctx: EnrichFrontendStepContext,
): FrontendActionStepLike {
  const loopSource = normalizeFrontendFieldSource(step.loopSource, ctx);
  return {
    ...step,
    ...(loopSource ? { loopSource } : {}),
  };
}

export function configureEarlyReturnActionStep(
  step: FrontendActionStepLike,
  ctx: EnrichFrontendStepContext,
): FrontendActionStepLike {
  const returnValueSource = normalizeFrontendFieldSource(
    step.returnValueSource,
    ctx,
  );
  return {
    ...step,
    ...(returnValueSource ? { returnValueSource } : {}),
  };
}

export function configureWebSocketEmitActionStep(
  step: FrontendActionStepLike,
  ctx: EnrichFrontendStepContext,
): FrontendActionStepLike {
  const wsNodes = ctx.nodes.filter((n) => n.type === "websocket");
  const wsNode =
    (step.websocketNodeId
      ? wsNodes.find((n) => n.id === step.websocketNodeId)
      : undefined) || wsNodes[0];

  const clientEmitters =
    (wsNode?.data?.clientEmitters as Array<{ id?: string; name?: string }> | undefined) || [];
  const serverEmitters =
    (wsNode?.data?.emitters as Array<{ id?: string; name?: string }> | undefined) || [];
  const allEmitters = [...clientEmitters, ...serverEmitters];
  const requestedName =
    typeof step.websocketEmitterName === "string"
      ? step.websocketEmitterName.trim().toLowerCase()
      : "";
  const matchedEmitter =
    (step.websocketEmitterId
      ? allEmitters.find((em) => em.id === step.websocketEmitterId)
      : undefined) ||
    (requestedName
      ? allEmitters.find((em) => String(em.name || "").trim().toLowerCase() === requestedName)
      : undefined) ||
    clientEmitters[0] ||
    serverEmitters[0];

  const websocketBindings = Array.isArray(step.websocketBindings)
    ? step.websocketBindings.map((b) => ({
        ...b,
        source: normalizeFrontendFieldSource(b.source, ctx) || b.source,
      }))
    : undefined;

  return {
    ...step,
    ...(wsNode ? { websocketNodeId: wsNode.id } : {}),
    ...(matchedEmitter?.id ? { websocketEmitterId: matchedEmitter.id } : {}),
    ...(matchedEmitter?.name && !step.websocketEmitterName
      ? { websocketEmitterName: matchedEmitter.name }
      : {}),
    ...(websocketBindings ? { websocketBindings } : {}),
  };
}

export function configureWebRtcEmitActionStep(
  step: FrontendActionStepLike,
  ctx: EnrichFrontendStepContext,
): FrontendActionStepLike {
  const rtcNodes = ctx.nodes.filter((n) => n.type === "webrtc");
  const rtcNode =
    (step.webrtcNodeId
      ? rtcNodes.find((n) => n.id === step.webrtcNodeId)
      : undefined) || rtcNodes[0];

  const clientEmitters =
    (rtcNode?.data?.rtcClientEmitters as Array<{ id?: string; name?: string }> | undefined) || [];
  const serverEmitters =
    (rtcNode?.data?.rtcEmitters as Array<{ id?: string; name?: string }> | undefined) || [];
  const allEmitters = [...clientEmitters, ...serverEmitters];
  const requestedName =
    typeof step.webrtcEmitterName === "string"
      ? step.webrtcEmitterName.trim().toLowerCase()
      : "";
  const matchedEmitter =
    (step.webrtcEmitterId
      ? allEmitters.find((em) => em.id === step.webrtcEmitterId)
      : undefined) ||
    (requestedName
      ? allEmitters.find((em) => String(em.name || "").trim().toLowerCase() === requestedName)
      : undefined) ||
    clientEmitters[0] ||
    serverEmitters[0];

  const webrtcBindings = Array.isArray(step.webrtcBindings)
    ? step.webrtcBindings.map((b) => ({
        ...b,
        source: normalizeFrontendFieldSource(b.source, ctx) || b.source,
      }))
    : undefined;

  return {
    ...step,
    ...(rtcNode ? { webrtcNodeId: rtcNode.id } : {}),
    ...(matchedEmitter?.id ? { webrtcEmitterId: matchedEmitter.id } : {}),
    ...(matchedEmitter?.name && !step.webrtcEmitterName
      ? { webrtcEmitterName: matchedEmitter.name }
      : {}),
    ...(webrtcBindings ? { webrtcBindings } : {}),
  };
}

function defaultSetterNameForHook(hookName: string, setterName?: string): string {
  if (setterName && setterName.trim()) return setterName.trim();
  const base = hookName.trim() || "state";
  return `set${base.charAt(0).toUpperCase()}${base.slice(1)}`;
}

function defaultCallModeForHookType(hookType?: string): "setter" | "dispatch" | "call" {
  if (hookType === "useState") return "setter";
  if (hookType === "useReducer") return "dispatch";
  return "call";
}

export function configureHookCallStep(
  step: FrontendActionStepLike,
  ctx: EnrichFrontendStepContext,
): FrontendActionStepLike {
  const rawHookNodeId =
    typeof step.hookNodeId === "string" && step.hookNodeId.trim()
      ? step.hookNodeId.trim()
      : undefined;
  const rawHookId =
    typeof step.hookId === "string" && step.hookId.trim()
      ? step.hookId.trim()
      : undefined;
  const rawHookName =
    typeof step.hookName === "string" && step.hookName.trim()
      ? step.hookName.trim().toLowerCase()
      : undefined;

  let resolvedHookNodeId = rawHookNodeId;
  let resolvedHook: HookItem | undefined;
  let resolvedScope: "app" | "zone" | undefined =
    step.hookScope === "app" || step.hookScope === "zone" ? step.hookScope : undefined;

  // 1. Try section-local hooks
  const sectionHooks = ctx.sectionLocalHooks ?? [];
  if (
    sectionHooks.length > 0 &&
    (!rawHookNodeId || rawHookNodeId.startsWith("local:section:"))
  ) {
    const matched =
      (rawHookId ? sectionHooks.find((h) => h.id === rawHookId) : undefined) ||
      (rawHookName
        ? sectionHooks.find((h) => h.name.trim().toLowerCase() === rawHookName)
        : undefined);
    if (matched) {
      resolvedHook = matched;
      resolvedHookNodeId =
        rawHookNodeId && rawHookNodeId.startsWith("local:section:")
          ? rawHookNodeId
          : ctx.sectionId
            ? `local:section:${ctx.sectionId}`
            : undefined;
      resolvedScope = undefined;
    }
  }

  // 2. Try page-local hooks
  const pageHooks = ctx.pageLocalHooks ?? [];
  if (
    !resolvedHook &&
    pageHooks.length > 0 &&
    (!rawHookNodeId || rawHookNodeId.startsWith("local:page:"))
  ) {
    const matched =
      (rawHookId ? pageHooks.find((h) => h.id === rawHookId) : undefined) ||
      (rawHookName
        ? pageHooks.find((h) => h.name.trim().toLowerCase() === rawHookName)
        : undefined);
    if (matched) {
      resolvedHook = matched;
      resolvedHookNodeId =
        rawHookNodeId && rawHookNodeId.startsWith("local:page:")
          ? rawHookNodeId
          : ctx.pageNodeId
            ? `local:page:${ctx.pageNodeId}`
            : undefined;
      resolvedScope = undefined;
    }
  }

  // 3. Try shared HookNodes (preferring ones already referenced by section.hookRefs)
  if (!resolvedHook) {
    const hookNodes = ctx.nodes.filter((n) => n.type === "hook");
    const candidateNodes =
      rawHookNodeId && !rawHookNodeId.startsWith("local:")
        ? hookNodes.filter((n) => n.id === rawHookNodeId)
        : hookNodes;

    // Prefer hooks in sectionHookRefs when hookNodeId wasn't explicitly specified
    const refs = ctx.sectionHookRefs ?? [];
    if (!rawHookNodeId && refs.length > 0) {
      const refMatch = refs.find(
        (r) =>
          (rawHookId && r.hookId === rawHookId) ||
          (rawHookName && r.hookName?.trim().toLowerCase() === rawHookName),
      );
      if (refMatch) {
        const hn = hookNodes.find((n) => n.id === refMatch.hookNodeId);
        const hooks = Array.isArray(hn?.data?.reactHooks) ? (hn.data.reactHooks as HookItem[]) : [];
        const matched = hooks.find((h) => h.id === refMatch.hookId);
        if (hn && matched) {
          resolvedHook = matched;
          resolvedHookNodeId = hn.id;
          resolvedScope = hn.data?.scope === "app" ? "app" : "zone";
        }
      }
    }

    if (!resolvedHook) {
      for (const hn of candidateNodes) {
        const hooks = Array.isArray(hn.data?.reactHooks) ? (hn.data.reactHooks as HookItem[]) : [];
        const matched =
          (rawHookId ? hooks.find((h) => h.id === rawHookId) : undefined) ||
          (rawHookName
            ? hooks.find((h) => h.name.trim().toLowerCase() === rawHookName)
            : undefined);
        if (matched) {
          resolvedHook = matched;
          resolvedHookNodeId = hn.id;
          resolvedScope = hn.data?.scope === "app" ? "app" : "zone";
          break;
        }
      }
    }
  }

  // 4. Fallback: if a wrong/stale hookNodeId was passed, still resolve against section/page localHooks
  if (!resolvedHook && rawHookNodeId && !rawHookNodeId.startsWith("local:")) {
    const secMatch =
      (rawHookId ? sectionHooks.find((h) => h.id === rawHookId) : undefined) ||
      (rawHookName
        ? sectionHooks.find((h) => h.name.trim().toLowerCase() === rawHookName)
        : undefined);
    if (secMatch && ctx.sectionId) {
      resolvedHook = secMatch;
      resolvedHookNodeId = `local:section:${ctx.sectionId}`;
      resolvedScope = undefined;
    } else {
      const pageMatch =
        (rawHookId ? pageHooks.find((h) => h.id === rawHookId) : undefined) ||
        (rawHookName
          ? pageHooks.find((h) => h.name.trim().toLowerCase() === rawHookName)
          : undefined);
      if (pageMatch && ctx.pageNodeId) {
        resolvedHook = pageMatch;
        resolvedHookNodeId = `local:page:${ctx.pageNodeId}`;
        resolvedScope = undefined;
      }
    }
  }

  const effectiveHookName = resolvedHook?.name || (typeof step.hookName === "string" ? step.hookName : undefined);
  const effectiveHookType = resolvedHook?.hookType || (typeof step.hookType === "string" ? step.hookType : undefined);
  const callMode: "setter" | "dispatch" | "call" =
    effectiveHookType === "useState"
      ? "setter"
      : effectiveHookType === "useReducer"
        ? "dispatch"
        : step.hookCallMode === "setter" ||
            step.hookCallMode === "dispatch" ||
            step.hookCallMode === "call"
          ? step.hookCallMode
          : defaultCallModeForHookType(effectiveHookType);

  const setterName =
    callMode === "setter" && effectiveHookName
      ? (typeof step.hookSetterName === "string" && step.hookSetterName.trim()
          ? step.hookSetterName.trim()
          : defaultSetterNameForHook(effectiveHookName, resolvedHook?.setterName))
      : undefined;

  const actionName =
    callMode === "dispatch"
      ? (typeof step.hookActionName === "string" && step.hookActionName.trim()
          ? step.hookActionName.trim()
          : resolvedHook?.actions?.[0]?.name)
      : undefined;

  const normalizedValueSource =
    callMode === "setter" || callMode === "dispatch"
      ? normalizeFrontendFieldSource(step.hookValueSource, ctx, true) ??
        (resolvedHook && isInteractionTriggerEvent(ctx.actionEvent)
          ? (() => {
              const targetRef = resolveDefaultTargetRef(ctx.actionEvent, ctx.defaultTargetRef);
              return {
                kind: "event_target" as const,
                targetRef,
                propPath: resolveDefaultEventTargetProp(ctx.actionEvent, targetRef),
              };
            })()
          : resolvedHook
            ? { kind: "literal" as const, value: "" }
            : undefined)
      : undefined;

  const rawBindings = Array.isArray(step.hookBindings) ? step.hookBindings : undefined;
  const hookBindings =
    callMode === "call"
      ? rawBindings && rawBindings.length > 0
        ? rawBindings.map((b) => ({
            ...b,
            source: normalizeFrontendFieldSource(b.source, ctx) || b.source,
          }))
        : Array.isArray(resolvedHook?.inputParams) && resolvedHook.inputParams.length > 0
          ? resolvedHook.inputParams.map((p) => ({
              argName: p.name,
              source: { kind: "literal" as const, value: p.defaultValue ?? "" },
            }))
          : rawBindings
      : undefined;

  const fallbackHookNodeId =
    resolvedHookNodeId ||
    (ctx.sectionId
      ? `local:section:${ctx.sectionId}`
      : ctx.pageNodeId
        ? `local:page:${ctx.pageNodeId}`
        : "");

  const nextStep: FrontendActionStepLike = {
    ...step,
    hookNodeId: fallbackHookNodeId,
    ...(resolvedHook?.id ? { hookId: resolvedHook.id } : {}),
    ...(effectiveHookName ? { hookName: effectiveHookName } : {}),
    ...(effectiveHookType ? { hookType: effectiveHookType } : {}),
    ...(resolvedScope ? { hookScope: resolvedScope } : {}),
    hookCallMode: callMode,
  };

  if (setterName) nextStep.hookSetterName = setterName;
  else delete nextStep.hookSetterName;

  if (actionName) nextStep.hookActionName = actionName;
  else delete nextStep.hookActionName;

  if (normalizedValueSource) nextStep.hookValueSource = normalizedValueSource;
  else delete nextStep.hookValueSource;

  if (hookBindings) nextStep.hookBindings = hookBindings;
  else delete nextStep.hookBindings;

  return nextStep;
}

export function configureDefineHookStep(
  step: FrontendActionStepLike,
): FrontendActionStepLike {
  const rawType =
    typeof step.defineHookType === "string" && step.defineHookType.trim()
      ? step.defineHookType.trim()
      : "useState";
  const defineHookType =
    isHookType(rawType) && canUseHookInScope(rawType, "page") && rawType !== "custom"
      ? rawType
      : rawType;

  const rawVarName =
    typeof step.defineHookVarName === "string" && step.defineHookVarName.trim()
      ? step.defineHookVarName.trim()
      : "value";

  const defineHookSetterName =
    defineHookType === "useState"
      ? typeof step.defineHookSetterName === "string" && step.defineHookSetterName.trim()
        ? step.defineHookSetterName.trim()
        : `set${rawVarName.charAt(0).toUpperCase()}${rawVarName.slice(1)}`
      : step.defineHookSetterName;

  const rawDeps = step.defineHookDeps as unknown;
  const defineHookDeps = Array.isArray(rawDeps)
    ? rawDeps.map((d) => String(d).trim()).filter(Boolean)
    : typeof rawDeps === "string"
      ? rawDeps
          .split(",")
          .map((d) => d.trim())
          .filter(Boolean)
      : undefined;

  return {
    ...step,
    name: typeof step.name === "string" && step.name.trim() ? step.name : "Define Hook",
    defineHookType,
    defineHookVarName: rawVarName,
    ...(defineHookSetterName ? { defineHookSetterName } : {}),
    ...(defineHookDeps ? { defineHookDeps } : {}),
  };
}
