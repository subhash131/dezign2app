import { generateCanvasId, toVarName } from "@workspace/canvas";
import { normalizeIdentifier } from "../dbOperationBindings";
import { findMatchingServiceEndpointForApiCall } from "../shared";
import type {
  FrontendActionStepLike,
  FrontendStepContext,
} from "@workspace/types";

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

  return {
    ...step,
    ...(matchedAuth ? { authNodeId: matchedAuth.id } : {}),
    authOperation: step.authOperation || "getSession",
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
