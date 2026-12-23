import {
  canUseHookInScope,
  generateCanvasId,
  isHookType,
  toVarName,
  type HookItem,
  type SectionHookRef,
} from "@workspace/canvas";
import { normalizeIdentifier } from "../dbOperationBindings";
import { findMatchingServiceEndpointForApiCall } from "../shared";
import type {
  FrontendActionStepLike,
  FrontendStepContext,
} from "@workspace/types";

export interface EnrichFrontendStepContext extends FrontendStepContext {
  pageNodeId?: string;
  sectionId?: string;
  sectionLocalHooks?: ReadonlyArray<HookItem>;
  pageLocalHooks?: ReadonlyArray<HookItem>;
  sectionHookRefs?: ReadonlyArray<SectionHookRef>;
}

export function configureApiCallStep(
  step: FrontendActionStepLike,
  ctx: FrontendStepContext,
): FrontendActionStepLike {
  const matchedEp = findMatchingServiceEndpointForApiCall(
    step as Record<string, unknown>,
    ctx.nodes,
    ctx.endpoints as Parameters<typeof findMatchingServiceEndpointForApiCall>[2],
  );

  const requestBindings = Array.isArray(step.requestBindings)
    ? step.requestBindings.map((b) => ({
        ...b,
        id: b.id || generateCanvasId("bind"),
      }))
    : [];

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
  };
}

export function configureAuthActionStep(
  step: FrontendActionStepLike,
  ctx: FrontendStepContext,
): FrontendActionStepLike {
  const authNodes = ctx.nodes.filter((n) => n.type === "auth");
  const matchedAuth =
    (step.authNodeId
      ? authNodes.find((n) => n.id === step.authNodeId)
      : undefined) || authNodes[0];

  const hasSuccessSteps = Array.isArray(step.onSuccessSteps) && step.onSuccessSteps.length > 0;
  const hasErrorSteps = Array.isArray(step.onErrorSteps) && step.onErrorSteps.length > 0;

  return {
    ...step,
    ...(matchedAuth ? { authNodeId: matchedAuth.id } : {}),
    authOperation: step.authOperation || "getSession",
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
  ctx: FrontendStepContext,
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

  return {
    ...step,
    ...(matchedStorage ? { storageNodeId: matchedStorage.id } : {}),
    ...(matchedBucket?.id ? { bucketId: matchedBucket.id } : {}),
  };
}

export function configureStateMutationStep(
  step: FrontendActionStepLike,
  ctx: FrontendStepContext,
): FrontendActionStepLike {
  const stores = ctx.nodes.filter((n) => n.type === "state_store");
  const targetKind =
    step.stateTargetKind === "store" || step.stateStoreNodeId
      ? "store"
      : "local";

  let matchedStore = step.stateStoreNodeId
    ? stores.find((n) => n.id === step.stateStoreNodeId)
    : undefined;
  if (!matchedStore && targetKind === "store") {
    matchedStore = stores[0];
  }

  let stateKey = step.stateKey;
  if (!stateKey && targetKind === "local" && ctx.sectionStates.length === 1) {
    stateKey = ctx.sectionStates[0]?.name;
  }

  return {
    ...step,
    stateTargetKind: targetKind,
    ...(matchedStore ? { stateStoreNodeId: matchedStore.id } : {}),
    ...(stateKey ? { stateKey } : {}),
    stateUpdateType: step.stateUpdateType || "set",
  };
}

export function configureBrowserStorageStep(
  step: FrontendActionStepLike,
): FrontendActionStepLike {
  return {
    ...step,
    storageEngine:
      step.storageEngine === "sessionStorage" ? "sessionStorage" : "localStorage",
    storageOperation: step.storageOperation || "set",
  };
}

export function configureNavigationStep(
  step: FrontendActionStepLike,
  ctx: FrontendStepContext,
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
  };
}

export function configureFrontendTransformStep(
  step: FrontendActionStepLike,
  ctx: FrontendStepContext,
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

export function configureWebSocketEmitActionStep(
  step: FrontendActionStepLike,
  ctx: FrontendStepContext,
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

  return {
    ...step,
    ...(wsNode ? { websocketNodeId: wsNode.id } : {}),
    ...(matchedEmitter?.id ? { websocketEmitterId: matchedEmitter.id } : {}),
    ...(matchedEmitter?.name && !step.websocketEmitterName
      ? { websocketEmitterName: matchedEmitter.name }
      : {}),
  };
}

export function configureWebRtcEmitActionStep(
  step: FrontendActionStepLike,
  ctx: FrontendStepContext,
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

  return {
    ...step,
    ...(rtcNode ? { webrtcNodeId: rtcNode.id } : {}),
    ...(matchedEmitter?.id ? { webrtcEmitterId: matchedEmitter.id } : {}),
    ...(matchedEmitter?.name && !step.webrtcEmitterName
      ? { webrtcEmitterName: matchedEmitter.name }
      : {}),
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
  const callMode =
    step.hookCallMode === "setter" ||
    step.hookCallMode === "dispatch" ||
    step.hookCallMode === "call"
      ? step.hookCallMode
      : defaultCallModeForHookType(effectiveHookType);

  const setterName =
    callMode === "setter" && effectiveHookName
      ? (typeof step.hookSetterName === "string" && step.hookSetterName.trim()
          ? step.hookSetterName.trim()
          : defaultSetterNameForHook(effectiveHookName, resolvedHook?.setterName))
      : step.hookSetterName;

  return {
    ...step,
    ...(resolvedHookNodeId ? { hookNodeId: resolvedHookNodeId } : {}),
    ...(resolvedHook?.id ? { hookId: resolvedHook.id } : {}),
    ...(effectiveHookName ? { hookName: effectiveHookName } : {}),
    ...(effectiveHookType ? { hookType: effectiveHookType } : {}),
    ...(resolvedScope ? { hookScope: resolvedScope } : {}),
    hookCallMode: callMode,
    ...(setterName ? { hookSetterName: setterName } : {}),
  };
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
