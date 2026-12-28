import {
  isValidConnection,
  validateDatabaseEngine,
  validateWebAppPageConnection,
} from "../validators";
import {
  generateCanvasId,
  getWebRtcEmitterFunctionName,
  getWebSocketEmitterFunctionName,
  toServiceBaseUrlEnvName,
} from "../naming";
import {
  buildEmailEnvVarEntries,
  buildLangGraphEnvVarEntries,
  buildPaymentsEnvVarEntries,
  findEmailNodesForWebApp,
  findPaymentsNodesForWebApp,
  findWebAppsForEmailNode,
  findWebAppsForPaymentsNode,
  mergeEnvVarEntries,
  type EnvVarTemplate,
} from "../constants/envVars";
import { computeCompiledPageRoute, normalizePageRoute } from "../utils";
import type { z } from "zod";
import type {
  EdgeLike,
  EndpointLikeRecord,
  EventLikeRecord,
  FrontendActionStepLike,
  NodeLike,
  PipelineStepLike,
} from "@workspace/types";
import { buildTransformerRefData } from "../builders/serviceAndTypesBuilders";
import {
  AUTH_OUT_HANDLE,
  EMAIL_PLUGIN_IN_HANDLE,
  EMAIL_PLUGIN_OUT_HANDLE,
  LANGGRAPH_OUT_HANDLE,
  PAGE_REF_IN_HANDLE,
  PAGE_REF_OUT_HANDLE,
  parseEmailTemplateOutHandle,
  parseEmailWebhookOutHandle,
  parsePaymentsDiscountOutHandle,
  parsePaymentsProductOutHandle,
  parsePaymentsWebhookOutHandle,
  parseSectionComponentInHandle,
  PAYMENTS_PLUGIN_IN_HANDLE,
  PAYMENTS_PLUGIN_OUT_HANDLE,
  TRANSFORMER_IN_HANDLE,
  TRANSFORMER_OUT_HANDLE,
  WEB_APP_AUTH_IN_HANDLE,
  WEB_PAGE_IN_HANDLE,
} from "../handles";
import { buildStoreFieldComponentPatch } from "../componentStateMapping";
import type {
  BackendNodeType,
  BaseNodeData,
  CanvasAuthNodeData,
  CanvasBrowserStorageNodeData,
  CanvasEmailNodeData,
  CanvasEntityNodeData,
  CanvasHookNodeData,
  CanvasLangGraphNodeData,
  CanvasPageRefNodeData,
  CanvasPaymentsNodeData,
  CanvasServiceNodeData,
  CanvasStateStoreNodeData,
  CanvasStorageNodeData,
  CanvasTransformerNodeData,
  CanvasTypesNodeData,
  CanvasWebAppNodeData,
  CanvasWebPageNodeData,
  Endpoint,
  FrontendActionStepDraft,
  PageSection,
  PageStateObject,
  StoreActionBinding,
  UIEventItem,
  webPageEventSchema,
  WebRtcNodeData,
  WebSocketNodeData,
} from "../types";
import { buildEmailTemplateSendStep } from "../constants/email";
import { canUseHookInScope, parseHookHandleId } from "../constants/hooks";
import {
  WEBRTC_HANDLE_PREFIXES,
  WEBSOCKET_HANDLE_PREFIXES,
} from "../constants/realtime";

export interface DerivedNodePatch {
  nodeId: string;
  dataPatch: Record<string, unknown>;
}

export interface DerivedEndpointPatch {
  endpointId: string;
  nodeId: string;
  patch: Record<string, unknown>;
}

export interface DerivedEventPatch {
  eventId: string;
  nodeId: string;
  variant: "publish" | "consume";
  patch: Record<string, unknown>;
}

export interface ConnectionSideEffectsResult {
  valid: boolean;
  reason?: string;
  edgeType: string;
  resourceKind?: string;
  sourceHandle?: string;
  targetHandle?: string;
  skipOriginalEdge?: boolean;
  edgeData?: Record<string, unknown>;
  edgeLabel?: string;
  nodePatches: DerivedNodePatch[];
  endpointPatches: DerivedEndpointPatch[];
  eventPatches: DerivedEventPatch[];
  createdNodes: Array<{
    id: string;
    type: string;
    position: { x: number; y: number };
    data: Record<string, unknown>;
  }>;
  createdEdges: Array<{
    id: string;
    source: string;
    target: string;
    sourceHandle?: string;
    targetHandle?: string;
    type: string;
    data?: Record<string, unknown>;
    label?: string;
  }>;
}

type WebPageEventPatch = Partial<UIEventItem & z.infer<typeof webPageEventSchema>>;

function readNodeData<T>(node: NodeLike | undefined): Partial<T & BaseNodeData> {
  return (node?.data ?? {}) as Partial<T & BaseNodeData>;
}

function readEndpointRecord(endpoint: EndpointLikeRecord): EndpointLikeRecord & Partial<Endpoint> {
  return endpoint as EndpointLikeRecord & Partial<Endpoint>;
}

function readPipelineSteps(record: EndpointLikeRecord | EventLikeRecord): PipelineStepLike[] {
  return Array.isArray(record.pipelineSteps)
    ? (record.pipelineSteps as PipelineStepLike[])
    : [];
}

function asActionStepLike(step: FrontendActionStepDraft): FrontendActionStepLike {
  return step as FrontendActionStepLike;
}

function asActionStepDraft(step: FrontendActionStepLike): FrontendActionStepDraft {
  return step as FrontendActionStepDraft;
}

function findWebAppForPage(
  webPageId: string,
  nodes: readonly NodeLike[],
  edges: readonly EdgeLike[],
): NodeLike | undefined {
  const direct = edges.find(
    (e) =>
      (e.target === webPageId && nodes.some((n) => n.id === e.source && n.type === "webApp")) ||
      (e.source === webPageId && nodes.some((n) => n.id === e.target && n.type === "webApp")),
  );
  if (direct) {
    return nodes.find(
      (n) => n.id === (direct.source === webPageId ? direct.target : direct.source),
    );
  }
  return nodes.find((n) => n.type === "webApp");
}

/**
 * Pure declarative resolver that validates an edge connection against `@workspace/canvas`
 * `isValidConnection` and returns all corresponding side-effects across nodes,
 * normalized endpoints, normalized events, and bridge ref nodes (e.g. `transformer_ref`).
 *
 * Used identically by `apps/system-design-engine` tools before writing to Convex
 * so AI-constructed graphs possess complete runtime metadata (`actionSteps`,
 * `pipelineSteps`, `stateObjects`, `envVars`, `authNodeId`, `transformer_ref`).
 */
export function resolveConnectionSideEffects({
  nodes,
  edges,
  endpoints = [],
  events = [],
  sourceNode,
  targetNode,
  sourceHandle,
  targetHandle,
}: {
  nodes: readonly NodeLike[];
  edges: readonly EdgeLike[];
  endpoints?: readonly EndpointLikeRecord[];
  events?: readonly EventLikeRecord[];
  sourceNode: NodeLike;
  targetNode: NodeLike;
  sourceHandle?: string;
  targetHandle?: string;
}): ConnectionSideEffectsResult {
  const sType = sourceNode.type || "service";
  const tType = targetNode.type || "service";

  // Auto-infer obvious header handles if caller passed none
  let effSourceHandle = sourceHandle;
  let effTargetHandle = targetHandle;

  if (!effSourceHandle && !effTargetHandle) {
    if (sType === "auth" && tType === "webApp") {
      effSourceHandle = AUTH_OUT_HANDLE;
      effTargetHandle = WEB_APP_AUTH_IN_HANDLE;
    } else if (sType === "payments" && tType === "auth") {
      effSourceHandle = PAYMENTS_PLUGIN_OUT_HANDLE;
      effTargetHandle = PAYMENTS_PLUGIN_IN_HANDLE;
    } else if (sType === "payments" && tType === "webApp") {
      effSourceHandle = PAYMENTS_PLUGIN_OUT_HANDLE;
      effTargetHandle = PAYMENTS_PLUGIN_IN_HANDLE;
    } else if (sType === "email" && tType === "auth") {
      effSourceHandle = EMAIL_PLUGIN_OUT_HANDLE;
      effTargetHandle = EMAIL_PLUGIN_IN_HANDLE;
    } else if (sType === "hook" && tType === "webPage") {
      if (!parseHookHandleId(effSourceHandle)) {
        effSourceHandle = effSourceHandle || "hook-out";
      }
      effTargetHandle = effTargetHandle || WEB_PAGE_IN_HANDLE;
    } else if (sType === "langgraph" && tType === "service") {
      effSourceHandle = LANGGRAPH_OUT_HANDLE;
    }
  }

  // Normalize WebApp zone -> WebPage handles before validation so partial handles
  // (e.g. only sourceHandle="protected-in" or zone.id="protected") and duplicate
  // edge detection use the canonical zone handleId and "page-in".
  if (sType === "webApp" && tType === "webPage") {
    const zones = readNodeData<CanvasWebAppNodeData>(sourceNode).zones || [];
    const targetZoneId = readNodeData<CanvasWebPageNodeData>(targetNode).zoneId;
    const normalizedZoneSourceHandle =
      effSourceHandle === "zone-public-in"
        ? "public-in"
        : effSourceHandle === "zone-private-in"
          ? "private-in"
          : effSourceHandle;
    const matchedZone =
      (effSourceHandle
        ? zones.find(
          (z) =>
            z.handleId === effSourceHandle ||
            z.handleId === normalizedZoneSourceHandle ||
            z.id === effSourceHandle,
        )
        : undefined) ||
      (targetZoneId
        ? zones.find((z) => z.id === targetZoneId)
        : undefined) ||
      zones[0];
    if (matchedZone?.handleId) {
      effSourceHandle = matchedZone.handleId;
    } else if (!effSourceHandle) {
      effSourceHandle = "public-in";
    }
    if (!effTargetHandle) {
      effTargetHandle = WEB_PAGE_IN_HANDLE;
    }
  }

  const validation = isValidConnection(
    sType as BackendNodeType,
    effSourceHandle,
    tType as BackendNodeType,
    effTargetHandle,
    {
      sourceNodeId: sourceNode.id,
      targetNodeId: targetNode.id,
      existingEdges: [...edges],
    },
  );
  if (!validation.valid) {
    return {
      valid: false,
      reason: validation.message,
      edgeType: "connection",
      sourceHandle: effSourceHandle,
      targetHandle: effTargetHandle,
      nodePatches: [],
      endpointPatches: [],
      eventPatches: [],
      createdNodes: [],
      createdEdges: [],
    };
  }

  const dbEngineValidation = validateDatabaseEngine(sourceNode, targetNode);
  if (!dbEngineValidation.valid) {
    return {
      valid: false,
      reason: dbEngineValidation.message,
      edgeType: "connection",
      sourceHandle: effSourceHandle,
      targetHandle: effTargetHandle,
      nodePatches: [],
      endpointPatches: [],
      eventPatches: [],
      createdNodes: [],
      createdEdges: [],
    };
  }

  if (
    (sType === "webApp" && tType === "webPage") ||
    (sType === "webPage" && tType === "webApp")
  ) {
    const webAppNode = sType === "webApp" ? sourceNode : targetNode;
    const pageNode = sType === "webPage" ? sourceNode : targetNode;
    const zoneHandle = sType === "webApp" ? effSourceHandle : effTargetHandle;
    const pageValidation = validateWebAppPageConnection({
      webAppNode,
      pageNode,
      zoneHandle,
      nodes,
      edges,
    });
    if (!pageValidation.valid) {
      return {
        valid: false,
        reason: pageValidation.message,
        edgeType: "connection",
        sourceHandle: effSourceHandle,
        targetHandle: effTargetHandle,
        nodePatches: [],
        endpointPatches: [],
        eventPatches: [],
        createdNodes: [],
        createdEdges: [],
      };
    }
  }

  const nodePatches: DerivedNodePatch[] = [];
  const endpointPatches: DerivedEndpointPatch[] = [];
  const eventPatches: DerivedEventPatch[] = [];
  const createdNodes: ConnectionSideEffectsResult["createdNodes"] = [];
  const createdEdges: ConnectionSideEffectsResult["createdEdges"] = [];
  const edgeData: Record<string, unknown> = {};
  let edgeLabel: string | undefined;
  let skipOriginalEdge = false;

  // 1. Auth <-> WebApp
  if ((sType === "auth" && tType === "webApp") || (sType === "webApp" && tType === "auth")) {
    const authNode = sType === "auth" ? sourceNode : targetNode;
    const webAppNode = sType === "webApp" ? sourceNode : targetNode;
    const authData = readNodeData<CanvasAuthNodeData>(authNode);
    const webAppData = readNodeData<CanvasWebAppNodeData>(webAppNode);
    const existingEnvVars = webAppData.envVars || [];
    const authFramework = authData.framework || "better_auth";
    const authAdditions: EnvVarTemplate[] = [
      ...(authFramework === "better_auth"
        ? [
            {
              id: generateCanvasId("env"),
              name: "BETTER_AUTH_SECRET",
              description: "Better Auth secret key for session signing",
            },
          ]
        : []),
      { id: generateCanvasId("env"), name: "BETTER_AUTH_URL", description: "Better Auth base URL" },
      { id: generateCanvasId("env"), name: "AUTH_SERVICE_URL", description: "Auth backend service URL" },
    ];
    // Include Creem env vars if AuthNode is already wired to a PaymentsNode
    const syntheticEdges = [...edges, { source: sourceNode.id, target: targetNode.id }];
    const connectedPayments = findPaymentsNodesForWebApp(
      { ...webAppNode, data: { ...webAppNode.data, authNodeId: authNode.id } },
      nodes,
      syntheticEdges,
    );
    const paymentsAdditions = connectedPayments.flatMap((p) =>
      buildPaymentsEnvVarEntries(readNodeData<CanvasPaymentsNodeData>(p)),
    );
    if (paymentsAdditions.length === 0 && authData.paymentsPlugin) {
      paymentsAdditions.push(...buildPaymentsEnvVarEntries(authData.paymentsPlugin));
    }
    const connectedEmails = findEmailNodesForWebApp(
      { ...webAppNode, data: { ...webAppNode.data, authNodeId: authNode.id } },
      nodes,
      syntheticEdges,
    );
    const emailAdditions = connectedEmails.flatMap((em) =>
      buildEmailEnvVarEntries(readNodeData<CanvasEmailNodeData>(em)),
    );
    if (emailAdditions.length === 0 && authData.emailPlugin) {
      emailAdditions.push(...buildEmailEnvVarEntries(authData.emailPlugin));
    }
    const { merged: mergedEnvVars } = mergeEnvVarEntries(existingEnvVars, [
      ...authAdditions,
      ...paymentsAdditions,
      ...emailAdditions,
    ]);

    nodePatches.push({
      nodeId: webAppNode.id,
      dataPatch: {
        authNodeId: authNode.id,
        authMode: "better_auth",
        envVars: mergedEnvVars,
      },
    });
  }

  // 2. Payments <-> Auth
  if ((sType === "payments" && tType === "auth") || (sType === "auth" && tType === "payments")) {
    const paymentsNode = sType === "payments" ? sourceNode : targetNode;
    const authNode = sType === "auth" ? sourceNode : targetNode;
    const paymentsData = readNodeData<CanvasPaymentsNodeData>(paymentsNode);
    const capabilities = paymentsData.capabilities || {};
    nodePatches.push({
      nodeId: authNode.id,
      dataPatch: {
        paymentsPlugin: {
          provider: "creem",
          apiKeyEnv: paymentsData.apiKeyEnv || "CREEM_API_KEY",
          webhookSecretEnv: paymentsData.webhookSecretEnv || "CREEM_WEBHOOK_SECRET",
          integrationMode: paymentsData.integrationMode || "better_auth_plugin",
          gracePeriodDays:
            typeof paymentsData.gracePeriodDays === "number"
              ? paymentsData.gracePeriodDays
              : 3,
          enablePortal: capabilities.portal !== false,
          defaultSuccessUrl: paymentsData.successUrl || "/billing/success",
        },
      },
    });

    // Propagate Creem env vars onto every WebApp connected to this AuthNode
    const syntheticEdges = [...edges, { source: sourceNode.id, target: targetNode.id }];
    const connectedWebApps = findWebAppsForPaymentsNode(paymentsNode.id, nodes, syntheticEdges);
    const payVars = buildPaymentsEnvVarEntries(paymentsData);
    for (const webAppNode of connectedWebApps) {
      const existingEnvVars = readNodeData<CanvasWebAppNodeData>(webAppNode).envVars || [];
      const { merged, added } = mergeEnvVarEntries(existingEnvVars, payVars);
      if (added.length > 0) {
        nodePatches.push({
          nodeId: webAppNode.id,
          dataPatch: { envVars: merged },
        });
      }
    }
  }

  // 2c. Payments <-> WebApp (Direct binding)
  if ((sType === "payments" && tType === "webApp") || (sType === "webApp" && tType === "payments")) {
    const paymentsNode = sType === "payments" ? sourceNode : targetNode;
    const webAppNode = sType === "webApp" ? sourceNode : targetNode;
    const existingEnvVars = readNodeData<CanvasWebAppNodeData>(webAppNode).envVars || [];
    const payVars = buildPaymentsEnvVarEntries(readNodeData<CanvasPaymentsNodeData>(paymentsNode));
    const { merged } = mergeEnvVarEntries(existingEnvVars, payVars);
    nodePatches.push({
      nodeId: webAppNode.id,
      dataPatch: {
        paymentsNodeId: paymentsNode.id,
        envVars: merged,
      },
    });
  }

  // 2b. Email (Resend) <-> Auth
  if ((sType === "email" && tType === "auth") || (sType === "auth" && tType === "email")) {
    const emailNode = sType === "email" ? sourceNode : targetNode;
    const authNode = sType === "auth" ? sourceNode : targetNode;
    const emailData = readNodeData<CanvasEmailNodeData>(emailNode);
    const authFlows = emailData.authFlows || {};
    nodePatches.push({
      nodeId: authNode.id,
      dataPatch: {
        emailPlugin: {
          provider: "resend",
          apiKeyEnv: emailData.apiKeyEnv || "RESEND_API_KEY",
          fromEmailEnv: emailData.fromEmailEnv || "EMAIL_FROM",
          defaultFromEmail: emailData.defaultFromEmail || "Acme <onboarding@resend.dev>",
          flows: {
            verification: authFlows.verification !== false,
            passwordReset: authFlows.passwordReset !== false,
            magicLink: authFlows.magicLink !== false,
            orgInvitation: authFlows.orgInvitation !== false,
          },
        },
      },
    });

    // Propagate Resend env vars onto every WebApp connected to this AuthNode
    const syntheticEdges = [...edges, { source: sourceNode.id, target: targetNode.id }];
    const connectedWebApps = findWebAppsForEmailNode(emailNode.id, nodes, syntheticEdges);
    const emailVars = buildEmailEnvVarEntries(emailData);
    for (const webAppNode of connectedWebApps) {
      const existingEnvVars = readNodeData<CanvasWebAppNodeData>(webAppNode).envVars || [];
      const { merged, added } = mergeEnvVarEntries(existingEnvVars, emailVars);
      if (added.length > 0) {
        nodePatches.push({
          nodeId: webAppNode.id,
          dataPatch: { envVars: merged },
        });
      }
    }
  }

  // 2d. Email (Resend) <-> Service / Serverless / Worker / LangGraph / WebApp (env var sync)
  const emailConsumerTypes = new Set(["service", "serverless", "worker", "langgraph", "webApp"]);
  if (
    (sType === "email" && emailConsumerTypes.has(tType)) ||
    (emailConsumerTypes.has(sType) && tType === "email")
  ) {
    const emailNode = sType === "email" ? sourceNode : targetNode;
    const consumerNode = sType === "email" ? targetNode : sourceNode;
    const existingEnvVars = readNodeData<CanvasWebAppNodeData>(consumerNode).envVars || [];
    const emailVars = buildEmailEnvVarEntries(readNodeData<CanvasEmailNodeData>(emailNode));
    const { merged, added } = mergeEnvVarEntries(existingEnvVars, emailVars);
    if (added.length > 0 || (consumerNode.type === "webApp" && readNodeData<CanvasWebAppNodeData>(consumerNode).emailNodeId !== emailNode.id)) {
      nodePatches.push({
        nodeId: consumerNode.id,
        dataPatch: {
          ...(consumerNode.type === "webApp" ? { emailNodeId: emailNode.id } : {}),
          envVars: merged,
        },
      });
    }
  }

  // 3. WebApp Zone -> WebPage
  if (sType === "webApp" && tType === "webPage") {
    const webAppData = readNodeData<CanvasWebAppNodeData>(sourceNode);
    const webPageData = readNodeData<CanvasWebPageNodeData>(targetNode);
    const zones = webAppData.zones || [];
    const normalizedZoneSourceHandle =
      effSourceHandle === "zone-public-in"
        ? "public-in"
        : effSourceHandle === "zone-private-in"
          ? "private-in"
          : effSourceHandle;
    const matchedZone =
      zones.find(
        (z) =>
          z.handleId === effSourceHandle ||
          z.handleId === normalizedZoneSourceHandle ||
          z.id === effSourceHandle,
      ) ||
      zones.find((z) => z.id === webPageData.zoneId) ||
      zones[0];
    if (matchedZone?.handleId) {
      effSourceHandle = matchedZone.handleId;
    }

    const isLayout =
      Boolean(webPageData.isLayout) ||
      String(webPageData.label || "").trim().toLowerCase() === "layout";

    // Prevent route & layout collisions under same zone / webApp
    const siblingPages = edges
      .filter((e) => e.source === sourceNode.id && e.target !== targetNode.id)
      .map((e) => nodes.find((n) => n.id === e.target))
      .filter((n): n is NodeLike => Boolean(n && n.type === "webPage"));

    if (matchedZone && isLayout) {
      const dupLayout = siblingPages.find((p) => {
        const pData = readNodeData<CanvasWebPageNodeData>(p);
        return (
          pData.zoneId === matchedZone.id &&
          (pData.isLayout || String(pData.label || "").trim().toLowerCase() === "layout")
        );
      });
      if (dupLayout) {
        return {
          valid: false,
          reason: `Zone "${matchedZone.id}" already has layout node "${dupLayout.id}".`,
          edgeType: validation.edgeType || "connection",
          sourceHandle: effSourceHandle,
          targetHandle: effTargetHandle,
          nodePatches: [],
          endpointPatches: [],
          eventPatches: [],
          createdNodes: [],
          createdEdges: [],
        };
      }
    } else if (!isLayout) {
      const candidateRoute = normalizePageRoute(
        computeCompiledPageRoute({
          label: webPageData.route || webPageData.label || "/",
          pathParams: webPageData.pathParams,
        }),
      );
      const dupRoutePage = siblingPages.find((p) => {
        const pData = readNodeData<CanvasWebPageNodeData>(p);
        if (pData.isLayout) return false;
        const pRoute = normalizePageRoute(
          computeCompiledPageRoute({
            label: pData.route || pData.label || "/",
            pathParams: pData.pathParams,
          }),
        );
        return pRoute === candidateRoute;
      });
      if (dupRoutePage) {
        return {
          valid: false,
          reason: `WebApp "${sourceNode.id}" already has a page compiled at route "${candidateRoute}" (${dupRoutePage.id}).`,
          edgeType: validation.edgeType || "connection",
          sourceHandle: effSourceHandle,
          targetHandle: effTargetHandle,
          nodePatches: [],
          endpointPatches: [],
          eventPatches: [],
          createdNodes: [],
          createdEdges: [],
        };
      }
    }

    const existingAccess = webPageData.accessType;
    const isGranularProtected =
      existingAccess === "role-gated" ||
      existingAccess === "org-gated" ||
      existingAccess === "payment-gated";
    const effIsProtectedZone =
      matchedZone !== undefined
        ? matchedZone.accessType === "protected"
        : effSourceHandle !== undefined &&
        effSourceHandle !== "public-in" &&
        effSourceHandle !== "zone-public-in";
    const accessType =
      effIsProtectedZone
        ? isGranularProtected
          ? existingAccess
          : "private"
        : "public";
    nodePatches.push({
      nodeId: targetNode.id,
      dataPatch: {
        zoneId:
          matchedZone?.id ||
          webPageData.zoneId ||
          (effIsProtectedZone ? "private" : "public"),
        useZoneDefault: accessType === "public" || !isGranularProtected,
        accessType,
        requireAuth: accessType !== "public",
        ...(webAppData.authNodeId ? { authNodeId: webAppData.authNodeId } : {}),
        ...(webAppData.appSlug ? { appSlug: webAppData.appSlug } : {}),
        ...(isLayout ? { isLayout: true, stackOrder: 0 } : {}),
      },
    });

    if (isLayout && matchedZone && !matchedZone.hasLayout) {
      nodePatches.push({
        nodeId: sourceNode.id,
        dataPatch: {
          zones: zones.map((z) => (z.id === matchedZone.id ? { ...z, hasLayout: true } : z)),
        },
      });
    }
  }

  // 4. StateStore field -> WebPage section state subscription (`store-field-out-*` -> `section-state-in-*`)
  if (
    sType === "state_store" &&
    tType === "webPage" &&
    effSourceHandle?.startsWith("store-field-out-") &&
    effTargetHandle?.startsWith("section-state-in-")
  ) {
    const fieldId = effSourceHandle.replace("store-field-out-", "");
    const storeData = readNodeData<CanvasStateStoreNodeData>(sourceNode);
    const storeFields = storeData.fields || [];
    const matchedField = storeFields.find((f) => f.id === fieldId);
    const sections = readNodeData<CanvasWebPageNodeData>(targetNode).sections || [];

    const suffix = effTargetHandle.replace("section-state-in-", "");
    const matchedSection = sections.find((s) => suffix.startsWith(`${s.id}-`)) || sections[0];
    if (matchedSection && matchedField) {
      const storeName = storeData.storeName || storeData.label;
      edgeData.isStateSubscription = true;
      if (storeName) edgeData.storeName = storeName;
      edgeData.fieldName = matchedField.name;

      const stateObjId = suffix.startsWith(`${matchedSection.id}-`)
        ? suffix.slice(matchedSection.id.length + 1)
        : generateCanvasId("st");
      const existingStates = matchedSection.stateObjects || [];
      if (!existingStates.some((st) => st.id === stateObjId)) {
        const nextStateObject: PageStateObject = {
          id: stateObjId,
          name: matchedField.name,
          type: matchedField.type,
          isArray: matchedField.isArray ?? matchedField.type.endsWith("[]"),
          storeId: sourceNode.id,
          storeNodeId: sourceNode.id,
          storeName,
          fieldId: matchedField.id,
          storeFieldId: matchedField.id,
          ...(matchedField.customTypeId
            ? { customTypeId: matchedField.customTypeId }
            : {}),
          ...(matchedField.customTypeGroupId
            ? { customTypeGroupId: matchedField.customTypeGroupId }
            : {}),
        };
        const updatedSections: PageSection[] = sections.map((sec) =>
          sec.id === matchedSection.id
            ? {
              ...sec,
              stateObjects: [...existingStates, nextStateObject],
            }
            : sec,
        );
        nodePatches.push({
          nodeId: targetNode.id,
          dataPatch: { sections: updatedSections },
        });
      }
    }
  }

  // 4A. StateStore field -> WebPage UI component direct value binding (`store-field-out-*` -> `component-in:*`)
  const parsedCompTarget = parseSectionComponentInHandle(effTargetHandle);
  if (
    sType === "state_store" &&
    tType === "webPage" &&
    effSourceHandle?.startsWith("store-field-out-") &&
    parsedCompTarget
  ) {
    const fieldId = effSourceHandle.replace("store-field-out-", "");
    const storeData = readNodeData<CanvasStateStoreNodeData>(sourceNode);
    const storeFields = storeData.fields || [];
    const matchedField = storeFields.find((f) => f.id === fieldId);
    const sections = readNodeData<CanvasWebPageNodeData>(targetNode).sections || [];
    const matchedSection = sections.find((s) => s.id === parsedCompTarget.sectionId);

    if (matchedSection && matchedField) {
      const storeName = storeData.storeName || storeData.label || "Store";
      edgeData.isStateSubscription = true;
      edgeData.storeName = storeName;
      edgeData.fieldName = matchedField.name;
      edgeData.componentId = parsedCompTarget.componentId;
      if (parsedCompTarget.elementId) {
        edgeData.elementId = parsedCompTarget.elementId;
      }

      const existingStates = matchedSection.stateObjects || [];
      const existingBackingState = existingStates.find(
        (st) =>
          st.fieldId === matchedField.id ||
          (st.storeId === sourceNode.id && st.name === matchedField.name),
      );
      const backingStateId = existingBackingState?.id || generateCanvasId("st");
      const nextStateObjects = existingBackingState
        ? existingStates
        : [
            ...existingStates,
            {
              id: backingStateId,
              name: matchedField.name,
              type: matchedField.type,
              isArray: matchedField.isArray ?? matchedField.type.endsWith("[]"),
              storeId: sourceNode.id,
              storeNodeId: sourceNode.id,
              storeName,
              fieldId: matchedField.id,
              storeFieldId: matchedField.id,
              renderConfig: { enabled: false, component: "badge" },
              ...(matchedField.customTypeId
                ? { customTypeId: matchedField.customTypeId }
                : {}),
              ...(matchedField.customTypeGroupId
                ? { customTypeGroupId: matchedField.customTypeGroupId }
                : {}),
            } satisfies PageStateObject,
          ];

      const updatedSections: PageSection[] = sections.map((sec) => {
        if (sec.id !== matchedSection.id) return sec;
        const nextBindings = (sec.componentBindings || []).map((comp) => {
          if (comp.id !== parsedCompTarget.componentId) return comp;
          if (parsedCompTarget.elementId) {
            return {
              ...comp,
              elements: (comp.elements || []).map((el) => {
                if (el.id !== parsedCompTarget.elementId) return el;
                const patch = buildStoreFieldComponentPatch({
                  existing: el,
                  componentType: el.elementType,
                  storeNodeId: sourceNode.id,
                  storeName,
                  field: matchedField,
                  valueStateId: backingStateId,
                });
                return { ...el, ...patch };
              }),
            };
          }
          const patch = buildStoreFieldComponentPatch({
            existing: comp,
            componentType: comp.componentType,
            storeNodeId: sourceNode.id,
            storeName,
            field: matchedField,
            valueStateId: backingStateId,
          });
          return { ...comp, ...patch };
        });

        return {
          ...sec,
          stateObjects: nextStateObjects,
          componentBindings: nextBindings,
        };
      });

      nodePatches.push({
        nodeId: targetNode.id,
        dataPatch: { sections: updatedSections },
      });
    }
  }

  // 4B. TypesNode item (`type-out-*`) -> StateStore field or WebPage section stateObject
  if (sType === "types" && effSourceHandle?.startsWith("type-out-")) {
    const typeId = effSourceHandle.replace(/^type-out-/, "");
    const typesList = readNodeData<CanvasTypesNodeData>(sourceNode).types || [];
    const matchedType = typesList.find((t) => t.id === typeId);
    if (matchedType) {
      edgeData.baseTypeName = matchedType.name;
      if (tType === "state_store" && effTargetHandle?.startsWith("store-field-in-")) {
        const fieldId = effTargetHandle.replace("store-field-in-", "");
        const fields = readNodeData<CanvasStateStoreNodeData>(targetNode).fields || [];
        const updatedFields = fields.map((f) => {
          if (f.id !== fieldId) return f;
          const isArray = Boolean(
            f.isArray || (typeof f.type === "string" && f.type.endsWith("[]")),
          );
          return {
            ...f,
            type: isArray ? `${matchedType.name}[]` : matchedType.name,
            isArray,
            customTypeId: matchedType.id,
          };
        });
        nodePatches.push({
          nodeId: targetNode.id,
          dataPatch: { fields: updatedFields },
        });
      } else if (tType === "webPage" && effTargetHandle?.startsWith("section-state-in-")) {
        const sections = readNodeData<CanvasWebPageNodeData>(targetNode).sections || [];
        const updatedSections: PageSection[] = sections.map((sec) => ({
          ...sec,
          stateObjects: (sec.stateObjects || []).map((st) => {
            if (effTargetHandle !== `section-state-in-${sec.id}-${st.id}`) return st;
            const isArray = Boolean(
              st.isArray || (typeof st.type === "string" && st.type.endsWith("[]")),
            );
            return {
              ...st,
              type: isArray ? `${matchedType.name}[]` : matchedType.name,
              isArray,
              customTypeId: matchedType.id,
            };
          }),
        }));
        nodePatches.push({
          nodeId: targetNode.id,
          dataPatch: { sections: updatedSections },
        });
      }
    }
  }

  // 5. WebPage action (`events-*`) -> Service endpoint (`endpoint-in-*`), StateStore, BrowserStorage, PageRef
  if (sType === "webPage" && effSourceHandle?.startsWith("events-")) {
    const actionId = effSourceHandle.replace(/^events-/, "");
    const stepOrder =
      edges.filter((e) => e.source === sourceNode.id && e.sourceHandle === effSourceHandle).length +
      1;
    edgeData.sequenceOrder = stepOrder;
    edgeData.label = String(stepOrder);
    edgeLabel = String(stepOrder);

    const sections = readNodeData<CanvasWebPageNodeData>(sourceNode).sections || [];

    const appendActionStep = (
      step: FrontendActionStepLike,
      extraActionPatch?: WebPageEventPatch,
    ) => {
      const updatedSections: PageSection[] = sections.map((sec) => ({
        ...sec,
        actions: (sec.actions || []).map((act) => {
          if (act.id !== actionId) return act;
          const prevSteps = act.actionSteps || [];
          return {
            ...act,
            ...(extraActionPatch || {}),
            actionSteps: [
              ...prevSteps,
              asActionStepDraft({
                ...step,
                order: typeof step.order === "number" ? step.order : prevSteps.length + 1,
              }),
            ],
          };
        }),
      }));
      nodePatches.push({
        nodeId: sourceNode.id,
        dataPatch: { sections: updatedSections },
      });
    };

    const upsertApiCallActionStep = (
      stepPatch: FrontendActionStepLike,
      epMethod: string,
      epRoute: string,
      epId: string,
      extraActionPatch?: WebPageEventPatch,
    ) => {
      const normRoute = (v: unknown) =>
        typeof v === "string" ? v.trim().replace(/\/+$/, "") || "/" : "";
      const normMethod = (v: unknown) =>
        typeof v === "string" ? v.trim().toUpperCase() : "";
      const targetNormRoute = normRoute(epRoute);
      const targetNormMethod = normMethod(epMethod);

      const updatedSections: PageSection[] = sections.map((sec) => ({
        ...sec,
        actions: (sec.actions || []).map((act) => {
          if (act.id !== actionId) return act;
          const prevSteps = act.actionSteps || [];
          const matchIdx = prevSteps.findIndex((rawStep) => {
            const s = asActionStepLike(rawStep);
            if (s.type !== "api_call") return false;
            if (s.endpointId === epId || s.targetEndpointId === epId) return true;
            const sRoute = normRoute(s.route ?? s.url);
            const sMethod = normMethod(s.method) || "GET";
            return Boolean(sRoute) && sRoute === targetNormRoute && sMethod === targetNormMethod;
          });
          const nextSteps: FrontendActionStepDraft[] =
            matchIdx >= 0
              ? prevSteps.map((rawStep, idx) => {
                if (idx !== matchIdx) return rawStep;
                const s = asActionStepLike(rawStep);
                const merged: FrontendActionStepLike = {
                  ...s,
                  ...stepPatch,
                  id: s.id || stepPatch.id,
                  order: typeof s.order === "number" ? s.order : idx + 1,
                };
                delete merged.method;
                delete merged.url;
                delete merged.route;
                delete merged.targetNodeId;
                delete merged.targetEndpointId;
                delete merged.endpointEnvVarName;
                return asActionStepDraft(merged);
              })
              : [
                ...prevSteps,
                asActionStepDraft({
                  ...stepPatch,
                  order: prevSteps.length + 1,
                }),
              ];
          return {
            ...act,
            ...(extraActionPatch || {}),
            actionSteps: nextSteps,
          };
        }),
      }));
      nodePatches.push({
        nodeId: sourceNode.id,
        dataPatch: { sections: updatedSections },
      });
    };

    if (tType === "service" && effTargetHandle?.startsWith("endpoint-in-")) {
      const epId = effTargetHandle.replace("endpoint-in-", "");
      const ep = endpoints.find((e) => e.id === epId && e.nodeId === targetNode.id);
      const serviceLabel = readNodeData<CanvasServiceNodeData>(targetNode).label || targetNode.id;
      const { publicEnvVarName } = toServiceBaseUrlEnvName(serviceLabel);
      if (ep) {
        upsertApiCallActionStep(
          {
            id: generateCanvasId("astep"),
            type: "api_call",
            name: `${ep.type} ${ep.name}`,
            serviceNodeId: targetNode.id,
            endpointId: ep.id,
          },
          ep.type,
          ep.name,
          ep.id,
          {
            targetNodeId: targetNode.id,
            targetEndpointId: ep.id,
            method: ep.type,
            url: ep.name,
          },
        );
      }

      const webApp = findWebAppForPage(sourceNode.id, nodes, edges);
      if (webApp) {
        const curEnv = readNodeData<CanvasWebAppNodeData>(webApp).envVars || [];
        if (!curEnv.some((v) => v.name === publicEnvVarName)) {
          nodePatches.push({
            nodeId: webApp.id,
            dataPatch: {
              envVars: [
                ...curEnv,
                {
                  id: generateCanvasId("env"),
                  name: publicEnvVarName,
                  description: `Public base URL for ${serviceLabel}`,
                },
              ],
            },
          });
        }
      }
    } else if (tType === "state_store") {
      const fieldId = effTargetHandle?.startsWith("store-field-in-")
        ? effTargetHandle.replace("store-field-in-", "")
        : undefined;
      const targetStore = readNodeData<CanvasStateStoreNodeData>(targetNode);
      const fields = targetStore.fields || [];
      const matchedField = fieldId ? fields.find((f) => f.id === fieldId) : fields[0];
      if (matchedField) {
        const binding: StoreActionBinding = {
          id: generateCanvasId("sab"),
          storeNodeId: targetNode.id,
          storeName: targetStore.storeName || targetStore.label,
          targetFieldId: matchedField.id,
          targetFieldName: matchedField.name,
          actionType: "set",
          updateSource: "response",
        };
        appendActionStep({
          id: generateCanvasId("astep"),
          type: "state_mutation",
          stateTargetKind: "store",
          stateStoreNodeId: targetNode.id,
          stateTargetFieldId: matchedField.id,
          stateKey: matchedField.name,
          stateUpdateType: "set",
        }, {
          storeActionBinding: binding,
        });
      }
    } else if (tType === "browser_storage") {
      const keyId = effTargetHandle?.startsWith("storage-key-in-")
        ? effTargetHandle.replace("storage-key-in-", "")
        : undefined;
      const storageData = readNodeData<CanvasBrowserStorageNodeData>(targetNode);
      const keys = storageData.keys || [];
      const matchedKey = keyId ? keys.find((k) => k.id === keyId) : keys[0];
      appendActionStep({
        id: generateCanvasId("astep"),
        type: "browser_storage",
        browserStorageNodeId: targetNode.id,
        storageEngine: storageData.storageEngine || "localStorage",
        storageKey: matchedKey?.name,
        storageOperation: "set",
      });
    } else if (tType === "page_ref") {
      const targetPageId = readNodeData<CanvasPageRefNodeData>(targetNode).targetPageId;
      const targetPage = targetPageId ? nodes.find((n) => n.id === targetPageId) : undefined;
      const targetRoute = readNodeData<CanvasWebPageNodeData>(targetPage).route || "/";
      appendActionStep(
        {
          id: generateCanvasId("astep"),
          type: "navigation",
          navType: "page",
          targetPageId,
          targetRoute,
        },
        {
          targetPageId,
          targetRoute,
          navigationType: "router",
        },
      );
    } else if (tType === "websocket") {
      const emMatch = effTargetHandle?.match(/^ws-(?:client-)?emit-(?:in|out)-(.+)$/);
      const wsData = readNodeData<WebSocketNodeData>(targetNode);
      const clientEmitters = wsData.clientEmitters || [];
      const serverEmitters = wsData.emitters || [];
      const matchedEmitter = emMatch?.[1]
        ? clientEmitters.find((em) => em.id === emMatch[1]) ||
        serverEmitters.find((em) => em.id === emMatch[1])
        : clientEmitters[0];
      const emitterName = matchedEmitter?.name?.trim() || "";
      const fnName = getWebSocketEmitterFunctionName(
        emitterName || "message",
        "client",
      );
      const inputFields = (matchedEmitter?.payloadSchema?.fields || [])
        .filter((f) => Boolean(f?.name?.trim()))
        .map((f) => ({
          name: f.name.trim(),
          type: f.type || "string",
          required: f.required !== false,
        }));
      const returnFields = matchedEmitter?.ackSchema?.fields
        ?.filter((f) => Boolean(f?.name?.trim()))
        .map((f) => ({
          name: f.name.trim(),
          type: f.type || "string",
          required: f.required !== false,
        }));

      const wsEmitStep: FrontendActionStepDraft = {
        id: generateCanvasId("astep"),
        order: 1,
        type: "websocket_emit",
        name: emitterName ? `Emit ${emitterName}` : "WebSocket Emit",
        outputVariable: `${fnName}Result`,
        websocketNodeId: targetNode.id,
        ...(matchedEmitter?.id ? { websocketEmitterId: matchedEmitter.id } : {}),
        ...(emitterName ? { websocketEmitterName: emitterName } : {}),
        functionRef: {
          name: fnName,
          importPath: "@/lib/ws-emitters",
          isGlobal: false,
          inputSchema: inputFields,
          ...(returnFields ? { returnSchema: returnFields } : {}),
        },
        websocketBindings: inputFields.map((field) => ({
          argName: field.name,
          source: { kind: "literal", value: "" },
        })),
      };

      const updatedSections: PageSection[] = sections.map((sec) => ({
        ...sec,
        actions: (sec.actions || []).map((act) => {
          if (act.id !== actionId) return act;
          const prevSteps = act.actionSteps || [];
          const matchIdx = prevSteps.findIndex(
            (s) =>
              s.type === "websocket_emit" &&
              s.websocketNodeId === targetNode.id &&
              (!matchedEmitter?.id || s.websocketEmitterId === matchedEmitter.id),
          );
          const nextSteps: FrontendActionStepDraft[] =
            matchIdx >= 0
              ? prevSteps.map((s, idx) =>
                idx === matchIdx
                  ? {
                    ...s,
                    ...wsEmitStep,
                    id: s.id || wsEmitStep.id,
                    order: typeof s.order === "number" ? s.order : idx + 1,
                    websocketBindings:
                      Array.isArray(s.websocketBindings) && s.websocketBindings.length > 0
                        ? s.websocketBindings
                        : wsEmitStep.websocketBindings,
                  }
                  : s,
              )
              : [
                ...prevSteps,
                {
                  ...wsEmitStep,
                  order: prevSteps.length + 1,
                },
              ];
          return {
            ...act,
            actionSteps: nextSteps,
          };
        }),
      }));

      nodePatches.push({
        nodeId: sourceNode.id,
        dataPatch: {
          sections: updatedSections,
          websocketEnabled: true,
        },
      });
    } else if (tType === "webrtc") {
      const emMatch = effTargetHandle?.match(/^webrtc-(?:client-)?emit-(?:in|out)-(.+)$/);
      const rtcData = readNodeData<WebRtcNodeData>(targetNode);
      const clientEmitters = rtcData.rtcClientEmitters || [];
      const serverEmitters = rtcData.rtcEmitters || [];
      const matchedEmitter = emMatch?.[1]
        ? clientEmitters.find((em) => em.id === emMatch[1]) ||
          serverEmitters.find((em) => em.id === emMatch[1])
        : clientEmitters[0];
      const emitterName = matchedEmitter?.name?.trim() || "";
      const fnName = getWebRtcEmitterFunctionName(
        emitterName || "message",
        "client",
      );
      const inputFields = (matchedEmitter?.payloadSchema?.fields || [])
        .filter((f) => Boolean(f?.name?.trim()))
        .map((f) => ({
          name: f.name.trim(),
          type: f.type || "string",
          required: f.required !== false,
        }));
      const returnFields = matchedEmitter?.ackSchema?.fields
        ?.filter((f) => Boolean(f?.name?.trim()))
        .map((f) => ({
          name: f.name.trim(),
          type: f.type || "string",
          required: f.required !== false,
        }));

      const rtcEmitStep: FrontendActionStepDraft = {
        id: generateCanvasId("astep"),
        order: 1,
        type: "webrtc_emit",
        name: emitterName ? `Emit ${emitterName}` : "WebRTC Emit",
        outputVariable: `${fnName}Result`,
        webrtcNodeId: targetNode.id,
        ...(matchedEmitter?.id ? { webrtcEmitterId: matchedEmitter.id } : {}),
        ...(emitterName ? { webrtcEmitterName: emitterName } : {}),
        functionRef: {
          name: fnName,
          importPath: "@/lib/rtc-emitters",
          isGlobal: false,
          inputSchema: inputFields,
          ...(returnFields ? { returnSchema: returnFields } : {}),
        },
        webrtcBindings: inputFields.map((field) => ({
          argName: field.name,
          source: { kind: "literal", value: "" },
        })),
      };

      const updatedSections: PageSection[] = sections.map((sec) => ({
        ...sec,
        actions: (sec.actions || []).map((act) => {
          if (act.id !== actionId) return act;
          const prevSteps = act.actionSteps || [];
          const matchIdx = prevSteps.findIndex(
            (s) =>
              s.type === "webrtc_emit" &&
              s.webrtcNodeId === targetNode.id &&
              (!matchedEmitter?.id || s.webrtcEmitterId === matchedEmitter.id),
          );
          const nextSteps: FrontendActionStepDraft[] =
            matchIdx >= 0
              ? prevSteps.map((s, idx) =>
                  idx === matchIdx
                    ? {
                        ...s,
                        ...rtcEmitStep,
                        id: s.id || rtcEmitStep.id,
                        order: typeof s.order === "number" ? s.order : idx + 1,
                        webrtcBindings:
                          Array.isArray(s.webrtcBindings) && s.webrtcBindings.length > 0
                            ? s.webrtcBindings
                            : rtcEmitStep.webrtcBindings,
                      }
                    : s,
                )
              : [
                  ...prevSteps,
                  {
                    ...rtcEmitStep,
                    order: prevSteps.length + 1,
                  },
                ];
          return {
            ...act,
            actionSteps: nextSteps,
          };
        }),
      }));

      nodePatches.push({
        nodeId: sourceNode.id,
        dataPatch: {
          sections: updatedSections,
          webrtcEnabled: true,
        },
      });
    }
  }

  // 5b. WebSocketNode client listener (`ws-client-listen-out-*`) -> WebPage subscription (`ws-client-listen-in-*`)
  if (
    sType === "websocket" &&
    tType === "webPage" &&
    effSourceHandle?.startsWith(WEBSOCKET_HANDLE_PREFIXES.PAGE_WS_LISTENER_OUT) &&
    effTargetHandle?.startsWith(WEBSOCKET_HANDLE_PREFIXES.PAGE_WS_LISTENER_IN) &&
    targetNode.data?.websocketEnabled !== true
  ) {
    nodePatches.push({
      nodeId: targetNode.id,
      dataPatch: {
        websocketEnabled: true,
      },
    });
  }
  if (
    sType === "webPage" &&
    tType === "websocket" &&
    effSourceHandle?.startsWith(WEBSOCKET_HANDLE_PREFIXES.PAGE_WS_LISTENER_OUT) &&
    sourceNode.data?.websocketEnabled !== true
  ) {
    nodePatches.push({
      nodeId: sourceNode.id,
      dataPatch: {
        websocketEnabled: true,
      },
    });
  }

  // 5c. WebPage subscription (`webrtc-client-listen-out-*`) -> WebRtcNode client listener (`webrtc-client-listen-in-*`)
  if (
    sType === "webPage" &&
    tType === "webrtc" &&
    effSourceHandle?.startsWith(WEBRTC_HANDLE_PREFIXES.PAGE_WEBRTC_LISTENER_OUT) &&
    sourceNode.data?.webrtcEnabled !== true
  ) {
    nodePatches.push({
      nodeId: sourceNode.id,
      dataPatch: {
        webrtcEnabled: true,
      },
    });
  }

  // 6. Global Transformer -> Service / WebPage (auto-bridge via transformer_ref!)
  if (
    sType === "transformer" &&
    sourceNode.data?.scope !== "local" &&
    (tType === "service" || tType === "webPage")
  ) {
    skipOriginalEdge = true;
    const isEp = tType === "service" && Boolean(effTargetHandle?.startsWith("endpoint-in-"));
    const epId = isEp ? effTargetHandle!.replace("endpoint-in-", "") : undefined;
    const isEv = tType === "service" && Boolean(effTargetHandle?.startsWith("consumedEvents-in-"));
    const evId = isEv ? effTargetHandle!.replace("consumedEvents-in-", "") : undefined;
    const actId = tType === "webPage" && effTargetHandle ? effTargetHandle.replace(/^.*?-in-/, "") : undefined;

    const existingRef = nodes.find(
      (n) =>
        n.type === "transformer_ref" &&
        n.data?.transformerRef === sourceNode.id &&
        ((tType === "service" && n.data?.targetServiceId === targetNode.id) ||
          (tType === "webPage" && n.data?.targetWebPageId === targetNode.id)),
    );

    const transformerData = readNodeData<CanvasTransformerNodeData>(sourceNode);
    const refId = existingRef?.id || generateCanvasId("node");
    const fnName = transformerData.functionName || transformerData.label || "transform";

    if (!existingRef) {
      createdNodes.push({
        id: refId,
        type: "transformer_ref",
        position: {
          x: Math.max(60, (targetNode.position?.x ?? 300) - 280),
          y: targetNode.position?.y ?? 100,
        },
        data: buildTransformerRefData({
          label: `${fnName} (Ref)`,
          transformerRef: sourceNode.id,
          ...(tType === "service" ? { targetServiceId: targetNode.id } : { targetWebPageId: targetNode.id }),
          ...(epId ? { targetEndpointIds: [epId] } : {}),
          ...(evId ? { targetEventIds: [evId] } : {}),
          ...(actId ? { targetActionIds: [actId] } : {}),
        }),
      });
      createdEdges.push({
        id: generateCanvasId("edge"),
        source: sourceNode.id,
        target: refId,
        sourceHandle: TRANSFORMER_OUT_HANDLE,
        targetHandle: TRANSFORMER_IN_HANDLE,
        type: "reference",
      });
    }

    createdEdges.push({
      id: generateCanvasId("edge"),
      source: refId,
      target: targetNode.id,
      sourceHandle: TRANSFORMER_OUT_HANDLE,
      targetHandle: effTargetHandle,
      type: "connection",
    });
  }

  // 7. DB Ref <-> Service endpoint (`db_operation` pipeline step)
  if ((sType === "db_ref" && tType === "service") || (sType === "service" && tType === "db_ref")) {
    const dbRefNode = sType === "db_ref" ? sourceNode : targetNode;
    const serviceNode = sType === "service" ? sourceNode : targetNode;
    const srvHandle = sType === "service" ? effSourceHandle : effTargetHandle;
    const epId = srvHandle?.replace(/^(?:endpoint-in-|endpoint-out-|endpoints-in-|endpoints-out-)/, "");
    const endpoint = endpoints.find((e) => e.id === epId && e.nodeId === serviceNode.id);

    if (endpoint && epId) {
      const dbRefData = readNodeData<CanvasEntityNodeData>(dbRefNode);
      const dbRefHandle = sType === "db_ref" ? effSourceHandle : effTargetHandle;
      const opName = dbRefHandle?.replace(/^(?:func-out-|func-)/, "") || "queryRecords";
      const opNorm = opName.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
      const refLabelNorm =
        typeof dbRefData.label === "string"
          ? dbRefData.label.trim().toLowerCase().replace(/[^a-z0-9]/g, "")
          : "";
      const existingSteps = readPipelineSteps(endpoint);
      const matchesStepOp = (s: PipelineStepLike): boolean => {
        if (!opNorm) return false;
        const stepOpNorm = String(s.operationId || "")
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "");
        const stepNameNorm = String(s.name || "")
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "");
        const fnNameNorm = String(s.functionRef?.name || "")
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "");
        return (
          stepOpNorm === opNorm ||
          stepNameNorm === opNorm ||
          fnNameNorm === opNorm
        );
      };
      const hasLinkedStep = existingSteps.some(
        (s) =>
          s.type === "db_operation" &&
          s.dbRefNodeId === dbRefNode.id &&
          (!opNorm || matchesStepOp(s)),
      );
      if (!hasLinkedStep) {
        const matchesStepTable = (s: PipelineStepLike): boolean => {
          if (dbRefData.tableRef && s.tableNodeId === dbRefData.tableRef) {
            return true;
          }
          const stepTableNorm =
            typeof s.tableNodeId === "string"
              ? s.tableNodeId.trim().toLowerCase().replace(/[^a-z0-9]/g, "")
              : "";
          return Boolean(refLabelNorm && stepTableNorm && stepTableNorm === refLabelNorm);
        };

        let unlinkedMatchIdx = existingSteps.findIndex(
          (s) =>
            s.type === "db_operation" &&
            !s.dbRefNodeId &&
            matchesStepTable(s) &&
            matchesStepOp(s),
        );
        if (unlinkedMatchIdx < 0) {
          unlinkedMatchIdx = existingSteps.findIndex(
            (s) =>
              s.type === "db_operation" &&
              !s.dbRefNodeId &&
              (matchesStepTable(s) || matchesStepOp(s)),
          );
        }
        const nextSteps = [...existingSteps];
        if (unlinkedMatchIdx >= 0) {
          const existingStep = nextSteps[unlinkedMatchIdx]!;
          nextSteps[unlinkedMatchIdx] = {
            ...existingStep,
            databaseId: existingStep.databaseId ?? dbRefData.databaseId,
            tableNodeId: existingStep.tableNodeId ?? dbRefData.tableRef,
            dbRefNodeId: dbRefNode.id,
            operationId: existingStep.operationId || opName,
          };
        } else {
          const dbStep: PipelineStepLike = {
            id: generateCanvasId("step-db"),
            name: opName,
            type: "db_operation",
            enabled: true,
            databaseId: dbRefData.databaseId,
            tableNodeId: dbRefData.tableRef,
            dbRefNodeId: dbRefNode.id,
            operationId: opName,
            outputVariable: `${opName}Result`,
            inputBindings: [],
          };
          const returnIdx = existingSteps.findIndex((s) => s.type === "return_response");
          if (returnIdx >= 0) nextSteps.splice(returnIdx, 0, dbStep);
          else nextSteps.push(dbStep);
        }

        const epRecord = readEndpointRecord(endpoint);
        const prevDbIds = epRecord.databaseNodeIds || [];
        const targetDbId = dbRefData.databaseId;
        endpointPatches.push({
          endpointId: endpoint.id,
          nodeId: serviceNode.id,
          patch: {
            pipelineSteps: nextSteps,
            ...(targetDbId && !prevDbIds.includes(targetDbId)
              ? { databaseNodeIds: [...prevDbIds, targetDbId] }
              : {}),
          },
        });
      }
    }
  }

  // 8. RedisCache <-> Service endpoint (`redis_operation` step)
  if (
    (sType === "service" && tType === "redis-cache") ||
    (sType === "redis-cache" && tType === "service")
  ) {
    const serviceNode = sType === "service" ? sourceNode : targetNode;
    const cacheNode = sType === "redis-cache" ? sourceNode : targetNode;
    const srvHandle = sType === "service" ? effSourceHandle : effTargetHandle;
    const epId = srvHandle?.replace(/^(?:endpoint-out-|endpoint-in-)/, "");
    const endpoint = endpoints.find((e) => e.id === epId && e.nodeId === serviceNode.id);
    if (endpoint) {
      const cacheData = readNodeData<CanvasEntityNodeData>(cacheNode);
      const existingSteps = readPipelineSteps(endpoint);
      const tableNodeId = cacheData.schemaRef || cacheNode.id;
      if (!existingSteps.some((s) => s.type === "redis_operation" && s.tableNodeId === tableNodeId)) {
        const redisStep: PipelineStepLike = {
          id: generateCanvasId("step-redis"),
          name: `Cache ${cacheData.label || "Lookup"}`,
          type: "redis_operation",
          enabled: true,
          databaseId: cacheData.databaseId,
          tableNodeId,
          outputVariable: "cachedResult",
          inputBindings: [],
        };
        endpointPatches.push({
          endpointId: endpoint.id,
          nodeId: serviceNode.id,
          patch: {
            pipelineSteps: [...existingSteps, redisStep],
          },
        });
      }
    }
  }

  // 9. Storage <-> StorageOperationRef
  if (
    (sType === "storage" && (tType === "storage_operation_ref" || tType === "storage_bucket_ref" || tType === "storage_ref")) ||
    (tType === "storage" && (sType === "storage_operation_ref" || sType === "storage_bucket_ref" || sType === "storage_ref"))
  ) {
    const storageNode = sType === "storage" ? sourceNode : targetNode;
    const refNode = sType === "storage" ? targetNode : sourceNode;
    const storageData = readNodeData<CanvasStorageNodeData>(storageNode);
    const refData = readNodeData<CanvasStorageNodeData>(refNode);
    const handle = sType === "storage" ? effSourceHandle : effTargetHandle;
    const bucketIdMatch = handle?.match(/^buckets?:(?:out|in):(.+)$/);
    const buckets = storageData.buckets || [];
    const matchedBucket =
      (bucketIdMatch?.[1]
        ? buckets.find((b) => b.id === bucketIdMatch[1] || b.name === bucketIdMatch[1])
        : undefined) || buckets[0];
    if (matchedBucket) {
      nodePatches.push({
        nodeId: refNode.id,
        dataPatch: {
          storageNodeId: storageNode.id,
          bucketId: matchedBucket.id,
          bucketName: matchedBucket.name,
          storageProvider: storageData.storageProvider || "s3",
          label: refData.label || matchedBucket.name,
        },
      });
    }
  }

  // 10. Event Broker (`kafka`, etc.) <-> Service published/consumed events
  if (effSourceHandle?.startsWith("publishedEvents-out-")) {
    const eventId = effSourceHandle.replace("publishedEvents-out-", "");
    const resourceId = effTargetHandle?.includes(":in:")
      ? effTargetHandle.split(":in:")[1]
      : undefined;
    const existingEv = events.find((e) => e.id === eventId);
    eventPatches.push({
      eventId,
      nodeId: sourceNode.id,
      variant: "publish",
      patch: {
        ...(existingEv ? {} : {}),
        brokerNodeId: targetNode.id,
        ...(resourceId ? { messagingResourceId: resourceId } : {}),
      },
    });
  }
  if (effTargetHandle?.startsWith("consumedEvents-in-")) {
    const eventId = effTargetHandle.replace("consumedEvents-in-", "");
    const resourceId = effSourceHandle?.includes(":out:")
      ? effSourceHandle.split(":out:")[1]
      : undefined;
    const existingEv = events.find((e) => e.id === eventId);
    eventPatches.push({
      eventId,
      nodeId: targetNode.id,
      variant: "consume",
      patch: {
        ...(existingEv ? {} : {}),
        brokerNodeId: sourceNode.id,
        ...(resourceId ? { messagingResourceId: resourceId } : {}),
      },
    });
  }

  // 11. LangGraph <-> Service endpoint
  if (
    (sType === "langgraph" && tType === "service") ||
    (sType === "service" && tType === "langgraph")
  ) {
    const lgNode = sType === "langgraph" ? sourceNode : targetNode;
    const serviceNode = sType === "service" ? sourceNode : targetNode;
    const lgData = readNodeData<CanvasLangGraphNodeData>(lgNode);
    const serviceData = readNodeData<CanvasServiceNodeData>(serviceNode);
    const srvHandle = sType === "service" ? effSourceHandle : effTargetHandle;
    const epId = srvHandle?.replace(/^(?:endpoint-in-|endpoint-out-)/, "");
    const endpoint = endpoints.find((e) => e.id === epId && e.nodeId === serviceNode.id);
    if (endpoint) {
      const existingSteps = readPipelineSteps(endpoint);
      if (!existingSteps.some((s) => s.type === "langgraph_invoke" && s.langGraphTargetNodeId === lgNode.id)) {
        const lgStep: PipelineStepLike = {
          id: generateCanvasId("step-lg"),
          name: lgData.label || "Invoke AI Agent",
          type: "langgraph_invoke",
          enabled: true,
          langGraphAction: "invoke",
          langGraphTargetNodeId: lgNode.id,
          langGraphStreamingEnabled: Boolean(
            serviceData.enableSse || serviceData.enableWebSocket,
          ),
          langGraphStreamingProtocol: serviceData.enableSse
            ? "sse"
            : serviceData.enableWebSocket
              ? "websocket"
              : "sse",
          langGraphStateMapping: { messages: "body.message" },
          langGraphThreadIdSource: "body.thread_id",
          outputVariable: "agentResult",
          inputBindings: [],
        };
        endpointPatches.push({
          endpointId: endpoint.id,
          nodeId: serviceNode.id,
          patch: {
            pipelineSteps: [...existingSteps, lgStep],
          },
        });
      }
    }

    // Propagate LangGraph env vars (e.g. GROQ_API_KEY, DATABASE_URL) to the connected ServiceNode
    const lgVars = buildLangGraphEnvVarEntries(lgData);
    if (lgVars.length > 0) {
      const existingSrvVars = serviceData.envVars || [];
      const { merged, added } = mergeEnvVarEntries(existingSrvVars, lgVars);
      if (added.length > 0) {
        nodePatches.push({
          nodeId: serviceNode.id,
          dataPatch: { envVars: merged },
        });
      }
    }
  }

  // 12. PageRef <-> WebPage realtime right-in handle (`ref-out` -> `rtc-right-in-*`)
  if (
    sType === "page_ref" &&
    tType === "webPage" &&
    effSourceHandle === PAGE_REF_OUT_HANDLE &&
    effTargetHandle?.startsWith("rtc-right-in-")
  ) {
    const rtcId = effTargetHandle.replace("rtc-right-in-", "");
    const existingRtcs = readNodeData<CanvasWebPageNodeData>(targetNode).realtimeConnections || [];
    if (!existingRtcs.some((c) => c.id === rtcId)) {
      nodePatches.push({
        nodeId: targetNode.id,
        dataPatch: {
          realtimeConnections: [
            ...existingRtcs,
            {
              id: rtcId,
              protocol: "SSE",
              eventName: "stream_update",
            },
          ],
        },
      });
    }
  }

  // 13. Email Webhook (`email-out-webhook-<id-or-event>`) or Template (`email-out-template-<id>`)
  if (sType === "email" && effSourceHandle?.startsWith("email-out")) {
    const emailData = readNodeData<CanvasEmailNodeData>(sourceNode);
    const webhookKey = parseEmailWebhookOutHandle(effSourceHandle);
    if (webhookKey) {
      const handlers = emailData.webhookHandlers || [];
      const matchedHandler = handlers.find((h) => h.id === webhookKey);
      if (matchedHandler) {
        edgeData.emailWebhookHandlerId = matchedHandler.id;
        edgeData.emailWebhookEvents = [...matchedHandler.events];
        edgeData.emailWebhookEvent = matchedHandler.events[0] || webhookKey;
      } else {
        edgeData.emailWebhookEvent = webhookKey;
        edgeData.emailWebhookEvents = [webhookKey];
      }
    } else {
      const templateId = parseEmailTemplateOutHandle(effSourceHandle);
      const templates = emailData.templates || [];
      const matchedTemplate = templateId
        ? templates.find((t) => t.id === templateId) || templates[0]
        : templates[0];

      if (matchedTemplate) {
        edgeData.emailTemplateId = matchedTemplate.id;
        edgeData.emailTemplateName = matchedTemplate.name;
      }

      if (tType === "service" || tType === "serverless" || tType === "worker") {
        const epId = effTargetHandle?.startsWith("endpoint-in-")
          ? effTargetHandle.replace("endpoint-in-", "")
          : undefined;
        const evId = effTargetHandle?.startsWith("consumedEvents-in-")
          ? effTargetHandle.replace("consumedEvents-in-", "")
          : undefined;

        const buildNextSteps = (existingSteps: PipelineStepLike[]) => {
          const alreadyHas = existingSteps.some(
            (s) =>
              s.type === "email_send" &&
              s.emailNodeId === sourceNode.id &&
              (!matchedTemplate || s.emailTemplateId === matchedTemplate.id),
          );
          if (alreadyHas) return null;
          const step = buildEmailTemplateSendStep({
            stepId: generateCanvasId("step-email"),
            emailNodeId: sourceNode.id,
            template: matchedTemplate,
            existingOutputVariables: existingSteps
              .map((s) => s.outputVariable)
              .filter((v): v is string => Boolean(v)),
          });
          const returnIdx = existingSteps.findIndex((s) => s.type === "return_response");
          return returnIdx !== -1
            ? [...existingSteps.slice(0, returnIdx), step, ...existingSteps.slice(returnIdx)]
            : [...existingSteps, step];
        };

        if (epId) {
          const ep = endpoints.find((e) => e.id === epId && e.nodeId === targetNode.id);
          if (ep) {
            const existingSteps = readPipelineSteps(ep);
            const nextSteps = buildNextSteps(existingSteps);
            if (nextSteps) {
              endpointPatches.push({
                endpointId: ep.id,
                nodeId: targetNode.id,
                patch: { pipelineSteps: nextSteps },
              });
            }
          }
        } else if (evId) {
          const ev = events.find((e) => e.id === evId && e.nodeId === targetNode.id);
          if (ev) {
            const existingSteps = readPipelineSteps(ev);
            const nextSteps = buildNextSteps(existingSteps);
            if (nextSteps) {
              eventPatches.push({
                eventId: ev.id,
                nodeId: targetNode.id,
                variant: "consume",
                patch: { pipelineSteps: nextSteps },
              });
            }
          }
        }
      }
    }
  }

  // 14. Payments Webhook (`payments-out-webhook-<id-or-event>`) or Product (`payments-out-product-<id>`)
  if (sType === "payments" && effSourceHandle?.startsWith("payments-out")) {
    const paymentsData = readNodeData<CanvasPaymentsNodeData>(sourceNode);
    const webhookKey = parsePaymentsWebhookOutHandle(effSourceHandle);
    if (webhookKey) {
      const handlers = paymentsData.webhookHandlers || [];
      const matchedHandler = handlers.find((h) => h.id === webhookKey);
      if (matchedHandler) {
        edgeData.paymentsWebhookHandlerId = matchedHandler.id;
        edgeData.paymentsWebhookEvents = [...matchedHandler.events];
        edgeData.paymentsWebhookEvent = matchedHandler.events[0] || webhookKey;
      } else {
        edgeData.paymentsWebhookEvent = webhookKey;
        edgeData.paymentsWebhookEvents = [webhookKey];
      }
    } else {
      const discountId = parsePaymentsDiscountOutHandle(effSourceHandle);
      if (discountId) {
        const discounts = paymentsData.discounts || [];
        const matchedDiscount = discounts.find((d) => d.id === discountId) || discounts[0];
        if (matchedDiscount) {
          edgeData.paymentsDiscountId = matchedDiscount.id;
          edgeData.paymentsDiscountCode = matchedDiscount.code;
        }
      } else {
        const productId = parsePaymentsProductOutHandle(effSourceHandle);
        const plans = paymentsData.plans || [];
        const matchedPlan = productId
          ? plans.find((p) => p.id === productId) || plans[0]
          : plans[0];

        if (matchedPlan) {
          edgeData.paymentsProductId = matchedPlan.id;
          edgeData.paymentsProductName = matchedPlan.name;
        }
      }
    }
  }

  // 15. Database / Redis instance -> Entity / Redis schema (`databaseId` sync)
  if (
    (sType === "database" && tType === "entity") ||
    (sType === "redis_instance" && (tType === "redis_schema" || tType === "entity"))
  ) {
    const targetEntity = readNodeData<CanvasEntityNodeData>(targetNode);
    if (targetEntity.databaseId !== sourceNode.id) {
      nodePatches.push({
        nodeId: targetNode.id,
        dataPatch: { databaseId: sourceNode.id },
      });
    }
  }

  // 16. Entity <-> Entity Foreign Key (`foreign-key` column reference sync)
  if (
    sType === "entity" &&
    tType === "entity" &&
    validation.edgeType === "foreign-key"
  ) {
    let sourceColIndex: number | undefined;
    let targetColIndex: number | undefined;
    if (effSourceHandle?.startsWith("source-")) {
      sourceColIndex = parseInt(effSourceHandle.replace("source-", ""), 10);
    } else if (effSourceHandle?.startsWith("target-")) {
      targetColIndex = parseInt(effSourceHandle.replace("target-", ""), 10);
    }
    if (effTargetHandle?.startsWith("target-")) {
      targetColIndex = parseInt(effTargetHandle.replace("target-", ""), 10);
    } else if (effTargetHandle?.startsWith("source-")) {
      sourceColIndex = parseInt(effTargetHandle.replace("source-", ""), 10);
    }

    const srcData = readNodeData<CanvasEntityNodeData>(sourceNode);
    const tgtData = readNodeData<CanvasEntityNodeData>(targetNode);
    const srcCols = Array.isArray(srcData.columns) ? srcData.columns : [];
    const tgtCols = Array.isArray(tgtData.columns) ? tgtData.columns : [];

    if (
      sourceColIndex !== undefined &&
      !Number.isNaN(sourceColIndex) &&
      targetColIndex !== undefined &&
      !Number.isNaN(targetColIndex) &&
      srcCols[sourceColIndex] &&
      tgtCols[targetColIndex]
    ) {
      const sourceCol = srcCols[sourceColIndex]!;
      const targetCol = tgtCols[targetColIndex]!;
      const isSourcePK = Boolean(
        sourceCol.isPrimaryKey || sourceCol.isUnique || sourceCol.name === "_id" || sourceCol.name === "id",
      );
      const isTargetPK = Boolean(
        targetCol.isPrimaryKey || targetCol.isUnique || targetCol.name === "_id" || targetCol.name === "id",
      );

      const fkIsTarget = !(isTargetPK && !isSourcePK);
      const fkNode = fkIsTarget ? targetNode : sourceNode;
      const fkCols = fkIsTarget ? tgtCols : srcCols;
      const fkColIndex = fkIsTarget ? targetColIndex : sourceColIndex;
      const refNodeData = fkIsTarget ? srcData : tgtData;
      const refCol = fkIsTarget ? sourceCol : targetCol;
      const fkCol = fkCols[fkColIndex]!;

      const refTable = String(refNodeData.tableName || refNodeData.label || fkNode.id);
      const refColName = String(refCol.name || "_id");
      const nextCols = [...fkCols];
      nextCols[fkColIndex] = {
        ...fkCol,
        isForeignKey: true,
        references: {
          table: refTable,
          column: refColName,
        },
      };
      nodePatches.push({
        nodeId: fkNode.id,
        dataPatch: { columns: nextCols },
      });
    }
  }

  // Ensure canonical non-empty handle if PAGE_REF target
  if (tType === "page_ref" && !effTargetHandle) {
    effTargetHandle = PAGE_REF_IN_HANDLE;
  }

  let resolvedEdgeType = validation.edgeType || "connection";

  // Enforce scope rules and attach hook metadata for HooksNode -> WebPage edges
  if (sType === "hook" && tType === "webPage") {
    const hookNodeData = readNodeData<CanvasHookNodeData>(sourceNode);
    const pageData = readNodeData<CanvasWebPageNodeData>(targetNode);
    if (
      hookNodeData.scope === "zone" &&
      hookNodeData.zoneId &&
      pageData.zoneId &&
      hookNodeData.zoneId !== pageData.zoneId
    ) {
      return {
        valid: false,
        reason: "Zone-scoped hooks can only connect to pages in the same zone. Promote this hook to App scope to share it across zones.",
        edgeType: "hook-reference",
        sourceHandle: effSourceHandle,
        targetHandle: effTargetHandle,
        nodePatches: [],
        endpointPatches: [],
        eventPatches: [],
        createdNodes: [],
        createdEdges: [],
      };
    }

    const parsed = parseHookHandleId(effSourceHandle);
    if (parsed?.direction === "out") {
      const matchedHook = (hookNodeData.reactHooks || []).find((h) => h.id === parsed.hookId);
      if (matchedHook) {
        const hookScope = hookNodeData.scope || "zone";
        if (!canUseHookInScope(matchedHook.hookType, hookScope)) {
          return {
            valid: false,
            reason: `Hook "${matchedHook.name}" (${matchedHook.hookType}) is not allowed at ${hookScope} scope.`,
            edgeType: "hook-reference",
            sourceHandle: effSourceHandle,
            targetHandle: effTargetHandle,
            nodePatches: [],
            endpointPatches: [],
            eventPatches: [],
            createdNodes: [],
            createdEdges: [],
          };
        }
        edgeData.hookId = matchedHook.id;
        edgeData.hookName = matchedHook.name;
        edgeData.hookType = matchedHook.hookType;
        edgeData.hookScope = hookScope;
      }
    }
    resolvedEdgeType = "hook-reference";
  }

  return {
    valid: true,
    edgeType: resolvedEdgeType,
    resourceKind: validation.resourceKind,
    sourceHandle: effSourceHandle,
    targetHandle: effTargetHandle,
    skipOriginalEdge,
    ...(Object.keys(edgeData).length > 0 ? { edgeData } : {}),
    ...(edgeLabel ? { edgeLabel } : {}),
    nodePatches,
    endpointPatches,
    eventPatches,
    createdNodes,
    createdEdges,
  };
}
