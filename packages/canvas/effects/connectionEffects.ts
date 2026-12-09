import { isValidConnection } from "../validators";
import { generateCanvasId, toServiceBaseUrlEnvName } from "../naming";
import {
  buildEmailEnvVarEntries,
  buildPaymentsEnvVarEntries,
  findEmailNodesForWebApp,
  findPaymentsNodesForWebApp,
  findWebAppsForEmailNode,
  findWebAppsForPaymentsNode,
  mergeEnvVarEntries,
  type EnvVarTemplate,
} from "../constants/envVars";
import { computeCompiledPageRoute, normalizePageRoute } from "../utils";
import type {
  EdgeLike,
  EndpointLikeRecord,
  EventLikeRecord,
  NodeLike,
} from "../builders/types";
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
  PAYMENTS_PLUGIN_IN_HANDLE,
  PAYMENTS_PLUGIN_OUT_HANDLE,
  STORAGE_REF_HEADER_HANDLE,
  TRANSFORMER_IN_HANDLE,
  TRANSFORMER_OUT_HANDLE,
  WEB_APP_AUTH_IN_HANDLE,
  WEB_PAGE_IN_HANDLE,
} from "../handles";
import { buildEmailTemplateSendStep, type EmailTemplateStepSource } from "../constants/email";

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
    } else if (sType === "hook" && tType === "hook_ref") {
      effSourceHandle = "hook-out";
      effTargetHandle = "hook-in";
    } else if ((sType === "hook" || sType === "hook_ref") && tType === "webPage") {
      effSourceHandle = "hook-out";
      effTargetHandle = WEB_PAGE_IN_HANDLE;
    } else if (sType === "langgraph" && tType === "service") {
      effSourceHandle = LANGGRAPH_OUT_HANDLE;
    }
  }

  // Normalize WebApp zone -> WebPage handles before validation so partial handles
  // (e.g. only sourceHandle="protected-in" or zone.id="protected") and duplicate
  // edge detection use the canonical zone handleId and "page-in".
  if (sType === "webApp" && tType === "webPage") {
    const zones =
      (sourceNode.data?.zones as Array<{ id: string; handleId: string }> | undefined) || [];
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
      (targetNode.data?.zoneId
        ? zones.find((z) => z.id === (targetNode.data?.zoneId as string))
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
    sType as Parameters<typeof isValidConnection>[0],
    effSourceHandle,
    tType as Parameters<typeof isValidConnection>[2],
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
    const existingEnvVars =
      (webAppNode.data?.envVars as EnvVarTemplate[] | undefined) || [];
    const authAdditions: EnvVarTemplate[] = [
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
      buildPaymentsEnvVarEntries(p.data as Record<string, string | undefined>),
    );
    if (paymentsAdditions.length === 0 && authNode.data?.paymentsPlugin) {
      const pp = authNode.data.paymentsPlugin as Record<string, string | undefined>;
      paymentsAdditions.push(...buildPaymentsEnvVarEntries(pp));
    }
    const connectedEmails = findEmailNodesForWebApp(
      { ...webAppNode, data: { ...webAppNode.data, authNodeId: authNode.id } },
      nodes,
      syntheticEdges,
    );
    const emailAdditions = connectedEmails.flatMap((em) =>
      buildEmailEnvVarEntries(em.data as Record<string, string | undefined>),
    );
    if (emailAdditions.length === 0 && authNode.data?.emailPlugin) {
      const ep = authNode.data.emailPlugin as Record<string, string | undefined>;
      emailAdditions.push(...buildEmailEnvVarEntries(ep));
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
    const capabilities = (paymentsNode.data?.capabilities as { portal?: boolean } | undefined) || {};
    nodePatches.push({
      nodeId: authNode.id,
      dataPatch: {
        paymentsPlugin: {
          provider: "creem",
          apiKeyEnv: (paymentsNode.data?.apiKeyEnv as string | undefined) || "CREEM_API_KEY",
          webhookSecretEnv:
            (paymentsNode.data?.webhookSecretEnv as string | undefined) || "CREEM_WEBHOOK_SECRET",
          integrationMode:
            (paymentsNode.data?.integrationMode as "better_auth_plugin" | "standalone_sdk" | undefined) ||
            "better_auth_plugin",
          gracePeriodDays:
            typeof paymentsNode.data?.gracePeriodDays === "number"
              ? paymentsNode.data.gracePeriodDays
              : 3,
          enablePortal: capabilities.portal !== false,
          defaultSuccessUrl:
            (paymentsNode.data?.successUrl as string | undefined) || "/billing/success",
        },
      },
    });

    // Propagate Creem env vars onto every WebApp connected to this AuthNode
    const syntheticEdges = [...edges, { source: sourceNode.id, target: targetNode.id }];
    const connectedWebApps = findWebAppsForPaymentsNode(paymentsNode.id, nodes, syntheticEdges);
    const payVars = buildPaymentsEnvVarEntries(paymentsNode.data as Record<string, string | undefined>);
    for (const webAppNode of connectedWebApps) {
      const existingEnvVars = (webAppNode.data?.envVars as EnvVarTemplate[] | undefined) || [];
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
    const existingEnvVars = (webAppNode.data?.envVars as EnvVarTemplate[] | undefined) || [];
    const payVars = buildPaymentsEnvVarEntries(paymentsNode.data as Record<string, string | undefined>);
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
    const authFlows =
      (emailNode.data?.authFlows as
        | {
            verification?: boolean;
            passwordReset?: boolean;
            magicLink?: boolean;
            orgInvitation?: boolean;
          }
        | undefined) || {};
    nodePatches.push({
      nodeId: authNode.id,
      dataPatch: {
        emailPlugin: {
          provider: "resend",
          apiKeyEnv: (emailNode.data?.apiKeyEnv as string | undefined) || "RESEND_API_KEY",
          fromEmailEnv: (emailNode.data?.fromEmailEnv as string | undefined) || "EMAIL_FROM",
          defaultFromEmail:
            (emailNode.data?.defaultFromEmail as string | undefined) ||
            "Acme <onboarding@resend.dev>",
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
    const emailVars = buildEmailEnvVarEntries(
      emailNode.data as Record<string, string | undefined>,
    );
    for (const webAppNode of connectedWebApps) {
      const existingEnvVars = (webAppNode.data?.envVars as EnvVarTemplate[] | undefined) || [];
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
    const existingEnvVars = (consumerNode.data?.envVars as EnvVarTemplate[] | undefined) || [];
    const emailVars = buildEmailEnvVarEntries(
      emailNode.data as Record<string, string | undefined>,
    );
    const { merged, added } = mergeEnvVarEntries(existingEnvVars, emailVars);
    if (added.length > 0 || (consumerNode.type === "webApp" && consumerNode.data?.emailNodeId !== emailNode.id)) {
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
    const zones =
      (sourceNode.data?.zones as Array<{
        id: string;
        handleId: string;
        accessType?: string;
        hasLayout?: boolean;
      }> | undefined) || [];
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
      zones.find((z) => z.id === (targetNode.data?.zoneId as string | undefined)) ||
      zones[0];
    if (matchedZone?.handleId) {
      effSourceHandle = matchedZone.handleId;
    }

    const isLayout =
      Boolean(targetNode.data?.isLayout) ||
      String(targetNode.data?.label || "").trim().toLowerCase() === "layout";

    // Prevent route & layout collisions under same zone / webApp
    const siblingPages = edges
      .filter((e) => e.source === sourceNode.id && e.target !== targetNode.id)
      .map((e) => nodes.find((n) => n.id === e.target))
      .filter((n): n is NodeLike => Boolean(n && n.type === "webPage"));

    if (matchedZone && isLayout) {
      const dupLayout = siblingPages.find(
        (p) =>
          p.data?.zoneId === matchedZone.id &&
          (p.data?.isLayout || String(p.data?.label || "").trim().toLowerCase() === "layout"),
      );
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
          label:
            (targetNode.data?.route as string | undefined) ||
            (targetNode.data?.label as string | undefined) ||
            "/",
          pathParams: targetNode.data?.pathParams as Array<{ name?: string }> | undefined,
        }),
      );
      const dupRoutePage = siblingPages.find((p) => {
        if (p.data?.isLayout) return false;
        const pRoute = normalizePageRoute(
          computeCompiledPageRoute({
            label:
              (p.data?.route as string | undefined) ||
              (p.data?.label as string | undefined) ||
              "/",
            pathParams: p.data?.pathParams as Array<{ name?: string }> | undefined,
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

    const existingAccess = targetNode.data?.accessType as string | undefined;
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
          (targetNode.data?.zoneId as string | undefined) ||
          (effIsProtectedZone ? "private" : "public"),
        useZoneDefault: accessType === "public" || !isGranularProtected,
        accessType,
        requireAuth: accessType !== "public",
        ...(sourceNode.data?.authNodeId ? { authNodeId: sourceNode.data.authNodeId } : {}),
        ...(sourceNode.data?.appSlug ? { appSlug: sourceNode.data.appSlug } : {}),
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
    const storeFields =
      (sourceNode.data?.fields as Array<{
        id: string;
        name: string;
        type: string;
        isArray?: boolean;
        customTypeId?: string;
        customTypeGroupId?: string;
      }> | undefined) || [];
    const matchedField = storeFields.find((f) => f.id === fieldId);
    const sections =
      (targetNode.data?.sections as Array<{
        id: string;
        stateObjects?: Array<Record<string, unknown>>;
        [key: string]: unknown;
      }> | undefined) || [];

    const suffix = effTargetHandle.replace("section-state-in-", "");
    const matchedSection = sections.find((s) => suffix.startsWith(`${s.id}-`)) || sections[0];
    if (matchedSection && matchedField) {
      const storeName =
        (sourceNode.data?.storeName as string | undefined) ||
        (sourceNode.data?.label as string | undefined);
      edgeData.isStateSubscription = true;
      if (storeName) edgeData.storeName = storeName;
      edgeData.fieldName = matchedField.name;

      const stateObjId = suffix.startsWith(`${matchedSection.id}-`)
        ? suffix.slice(matchedSection.id.length + 1)
        : generateCanvasId("st");
      const existingStates = matchedSection.stateObjects || [];
      if (!existingStates.some((st) => st.id === stateObjId)) {
        const updatedSections = sections.map((sec) =>
          sec.id === matchedSection.id
            ? {
                ...sec,
                stateObjects: [
                  ...existingStates,
                  {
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
                  },
                ],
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

  // 4B. TypesNode item (`type-out-*`) -> StateStore field or WebPage section stateObject
  if (sType === "types" && effSourceHandle?.startsWith("type-out-")) {
    const typeId = effSourceHandle.replace(/^type-out-/, "");
    const typesList =
      (sourceNode.data?.types as Array<{ id: string; name: string }> | undefined) || [];
    const matchedType = typesList.find((t) => t.id === typeId);
    if (matchedType) {
      edgeData.baseTypeName = matchedType.name;
      if (tType === "state_store" && effTargetHandle?.startsWith("store-field-in-")) {
        const fieldId = effTargetHandle.replace("store-field-in-", "");
        const fields =
          (targetNode.data?.fields as Array<Record<string, unknown>> | undefined) || [];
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
        const sections =
          (targetNode.data?.sections as Array<{
            id: string;
            stateObjects?: Array<Record<string, unknown>>;
            [key: string]: unknown;
          }> | undefined) || [];
        const updatedSections = sections.map((sec) => ({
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

    const sections =
      (sourceNode.data?.sections as Array<{
        id: string;
        actions?: Array<Record<string, unknown>>;
        [key: string]: unknown;
      }> | undefined) || [];

    const appendActionStep = (step: Record<string, unknown>, extraActionPatch?: Record<string, unknown>) => {
      const updatedSections = sections.map((sec) => ({
        ...sec,
        actions: (sec.actions || []).map((act) => {
          if (act.id !== actionId) return act;
          const prevSteps = (act.actionSteps as Array<Record<string, unknown>> | undefined) || [];
          return {
            ...act,
            ...(extraActionPatch || {}),
            actionSteps: [...prevSteps, step],
          };
        }),
      }));
      nodePatches.push({
        nodeId: sourceNode.id,
        dataPatch: { sections: updatedSections },
      });
    };

    const upsertApiCallActionStep = (
      stepPatch: Record<string, unknown>,
      epMethod: string,
      epRoute: string,
      epId: string,
      extraActionPatch?: Record<string, unknown>,
    ) => {
      const normRoute = (v: unknown) =>
        typeof v === "string" ? v.trim().replace(/\/+$/, "") || "/" : "";
      const normMethod = (v: unknown) =>
        typeof v === "string" ? v.trim().toUpperCase() : "";
      const targetNormRoute = normRoute(epRoute);
      const targetNormMethod = normMethod(epMethod);

      const updatedSections = sections.map((sec) => ({
        ...sec,
        actions: (sec.actions || []).map((act) => {
          if (act.id !== actionId) return act;
          const prevSteps = (act.actionSteps as Array<Record<string, unknown>> | undefined) || [];
          const matchIdx = prevSteps.findIndex((s) => {
            if (s.type !== "api_call") return false;
            if (s.endpointId === epId || s.targetEndpointId === epId) return true;
            const sRoute = normRoute(s.route ?? s.url);
            const sMethod = normMethod(s.method) || "GET";
            return Boolean(sRoute) && sRoute === targetNormRoute && sMethod === targetNormMethod;
          });
          const nextSteps =
            matchIdx >= 0
              ? prevSteps.map((s, idx) =>
                  idx === matchIdx
                    ? {
                        ...s,
                        ...stepPatch,
                        id: s.id || stepPatch.id,
                        order: typeof s.order === "number" ? s.order : idx + 1,
                      }
                    : s,
                )
              : [
                  ...prevSteps,
                  {
                    ...stepPatch,
                    order: prevSteps.length + 1,
                  },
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
      const { publicEnvVarName } = toServiceBaseUrlEnvName(
        (targetNode.data?.label as string | undefined) || targetNode.id,
      );
      if (ep) {
        upsertApiCallActionStep(
          {
            id: generateCanvasId("astep"),
            type: "api_call",
            name: `${ep.type} ${ep.name}`,
            method: ep.type,
            url: ep.name,
            route: ep.name,
            serviceNodeId: targetNode.id,
            endpointId: ep.id,
            targetNodeId: targetNode.id,
            targetEndpointId: ep.id,
            endpointEnvVarName: publicEnvVarName,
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
        const curEnv =
          (webApp.data?.envVars as Array<{ id: string; name: string; description?: string }> | undefined) ||
          [];
        if (!curEnv.some((v) => v.name === publicEnvVarName)) {
          nodePatches.push({
            nodeId: webApp.id,
            dataPatch: {
              envVars: [
                ...curEnv,
                {
                  id: generateCanvasId("env"),
                  name: publicEnvVarName,
                  description: `Public base URL for ${(targetNode.data?.label as string | undefined) || targetNode.id}`,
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
      const fields =
        (targetNode.data?.fields as Array<{ id: string; name: string }> | undefined) || [];
      const matchedField = fieldId ? fields.find((f) => f.id === fieldId) : fields[0];
      if (matchedField) {
        const binding = {
          id: generateCanvasId("sab"),
          storeNodeId: targetNode.id,
          storeName: (targetNode.data?.storeName as string | undefined) || targetNode.data?.label,
          targetFieldId: matchedField.id,
          targetFieldName: matchedField.name,
          actionType: "set",
          updateSource: "response",
        };
        appendActionStep({
          id: generateCanvasId("astep"),
          type: "state_mutation",
          storeNodeId: targetNode.id,
          targetFieldId: matchedField.id,
          targetFieldName: matchedField.name,
          actionType: "set",
        }, {
          storeActionBinding: binding,
        });
      }
    } else if (tType === "browser_storage") {
      const keyId = effTargetHandle?.startsWith("storage-key-in-")
        ? effTargetHandle.replace("storage-key-in-", "")
        : undefined;
      const keys =
        (targetNode.data?.keys as Array<{ id: string; name: string }> | undefined) || [];
      const matchedKey = keyId ? keys.find((k) => k.id === keyId) : keys[0];
      appendActionStep({
        id: generateCanvasId("astep"),
        type: "browser_storage",
        storageNodeId: targetNode.id,
        storageName: targetNode.data?.storageName || targetNode.data?.label,
        storageEngine: targetNode.data?.storageEngine || "localStorage",
        keyId: matchedKey?.id,
        keyName: matchedKey?.name,
        operation: "set",
      });
    } else if (tType === "page_ref") {
      const targetPageId = targetNode.data?.targetPageId as string | undefined;
      const targetPage = targetPageId ? nodes.find((n) => n.id === targetPageId) : undefined;
      const targetRoute = (targetPage?.data?.route as string | undefined) || "/";
      appendActionStep(
        {
          id: generateCanvasId("astep"),
          type: "navigation",
          targetPageId,
          targetRoute,
          navigationType: "router",
        },
        {
          targetPageId,
          targetRoute,
          navigationType: "router",
        },
      );
    }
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

    const refId = existingRef?.id || generateCanvasId("node");
    const fnName =
      (sourceNode.data?.functionName as string | undefined) ||
      (sourceNode.data?.label as string | undefined) ||
      "transform";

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
      const dbRefHandle = sType === "db_ref" ? effSourceHandle : effTargetHandle;
      const opName = dbRefHandle?.replace(/^(?:func-out-|func-)/, "") || "queryRecords";
      const opNorm = opName.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
      const refLabelNorm =
        typeof dbRefNode.data?.label === "string"
          ? dbRefNode.data.label.trim().toLowerCase().replace(/[^a-z0-9]/g, "")
          : "";
      const existingSteps =
        (endpoint.pipelineSteps as Array<Record<string, unknown>> | undefined) || [];
      const hasLinkedStep = existingSteps.some(
        (s) => s.type === "db_operation" && s.dbRefNodeId === dbRefNode.id,
      );
      if (!hasLinkedStep) {
        const unlinkedMatchIdx = existingSteps.findIndex((s) => {
          if (s.type !== "db_operation" || s.dbRefNodeId) return false;
          if (dbRefNode.data?.tableRef && s.tableNodeId === dbRefNode.data.tableRef) {
            return true;
          }
          const stepTableNorm =
            typeof s.tableNodeId === "string"
              ? s.tableNodeId.trim().toLowerCase().replace(/[^a-z0-9]/g, "")
              : "";
          if (refLabelNorm && stepTableNorm && stepTableNorm === refLabelNorm) {
            return true;
          }
          const stepOpNorm = String(s.operationId || "")
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]/g, "");
          const stepNameNorm = String(s.name || "")
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]/g, "");
          const fnNameNorm = String(
            (s.functionRef as { name?: string } | undefined)?.name || "",
          )
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]/g, "");
          return Boolean(
            opNorm &&
              (stepOpNorm === opNorm ||
                stepNameNorm === opNorm ||
                fnNameNorm === opNorm),
          );
        });
        const nextSteps = [...existingSteps];
        if (unlinkedMatchIdx >= 0) {
          const existingStep = nextSteps[unlinkedMatchIdx]!;
          nextSteps[unlinkedMatchIdx] = {
            ...existingStep,
            databaseId: existingStep.databaseId ?? dbRefNode.data?.databaseId,
            tableNodeId: existingStep.tableNodeId ?? dbRefNode.data?.tableRef,
            dbRefNodeId: dbRefNode.id,
            operationId: existingStep.operationId || opName,
          };
        } else {
          const dbStep = {
            id: generateCanvasId("step-db"),
            name: opName,
            type: "db_operation",
            enabled: true,
            databaseId: dbRefNode.data?.databaseId,
            tableNodeId: dbRefNode.data?.tableRef,
            dbRefNodeId: dbRefNode.id,
            operationId: opName,
            outputVariable: `${opName}Result`,
            inputBindings: [],
          };
          const returnIdx = existingSteps.findIndex((s) => s.type === "return_response");
          if (returnIdx >= 0) nextSteps.splice(returnIdx, 0, dbStep);
          else nextSteps.push(dbStep);
        }

        const prevDbIds = (endpoint.databaseNodeIds as string[] | undefined) || [];
        const targetDbId = dbRefNode.data?.databaseId as string | undefined;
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
      const existingSteps =
        (endpoint.pipelineSteps as Array<Record<string, unknown>> | undefined) || [];
      const tableNodeId = (cacheNode.data?.schemaRef as string | undefined) || cacheNode.id;
      if (!existingSteps.some((s) => s.type === "redis_operation" && s.tableNodeId === tableNodeId)) {
        endpointPatches.push({
          endpointId: endpoint.id,
          nodeId: serviceNode.id,
          patch: {
            pipelineSteps: [
              ...existingSteps,
              {
                id: generateCanvasId("step-redis"),
                name: `Cache ${(cacheNode.data?.label as string | undefined) || "Lookup"}`,
                type: "redis_operation",
                enabled: true,
                databaseId: cacheNode.data?.databaseId,
                tableNodeId,
                outputVariable: "cachedResult",
                inputBindings: [],
              },
            ],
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
    const handle = sType === "storage" ? effSourceHandle : effTargetHandle;
    const bucketIdMatch = handle?.match(/^buckets?:(?:out|in):(.+)$/);
    const buckets =
      (storageNode.data?.buckets as Array<{ id: string; name: string }> | undefined) || [];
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
          storageProvider: (storageNode.data?.storageProvider as string | undefined) || "s3",
          label: (refNode.data?.label as string | undefined) || matchedBucket.name,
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
    const srvHandle = sType === "service" ? effSourceHandle : effTargetHandle;
    const epId = srvHandle?.replace(/^(?:endpoint-in-|endpoint-out-)/, "");
    const endpoint = endpoints.find((e) => e.id === epId && e.nodeId === serviceNode.id);
    if (endpoint) {
      const existingSteps =
        (endpoint.pipelineSteps as Array<Record<string, unknown>> | undefined) || [];
      if (!existingSteps.some((s) => s.type === "langgraph_invoke" && s.langGraphTargetNodeId === lgNode.id)) {
        endpointPatches.push({
          endpointId: endpoint.id,
          nodeId: serviceNode.id,
          patch: {
            pipelineSteps: [
              ...existingSteps,
              {
                id: generateCanvasId("step-lg"),
                name: (lgNode.data?.label as string | undefined) || "Invoke AI Agent",
                type: "langgraph_invoke",
                enabled: true,
                langGraphAction: "invoke",
                langGraphTargetNodeId: lgNode.id,
                langGraphStreamingEnabled: Boolean(serviceNode.data?.enableSse),
                langGraphStreamingProtocol: serviceNode.data?.enableSse ? "sse" : "sse",
                langGraphStateMapping: { messages: "body.message" },
                langGraphThreadIdSource: "body.thread_id",
                outputVariable: "agentResult",
                inputBindings: [],
              },
            ],
          },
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
    const existingRtcs =
      (targetNode.data?.realtimeConnections as Array<{ id: string }> | undefined) || [];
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
    const webhookKey = parseEmailWebhookOutHandle(effSourceHandle);
    if (webhookKey) {
      const handlers =
        (sourceNode.data?.webhookHandlers as
          | Array<{ id: string; name?: string; events: string[] }>
          | undefined) || [];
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
      const templates =
        (sourceNode.data?.templates as EmailTemplateStepSource[] | undefined) || [];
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

        const buildNextSteps = (existingSteps: Array<Record<string, unknown>>) => {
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
              .map((s) => s.outputVariable as string | undefined)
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
            const existingSteps =
              (ep.pipelineSteps as Array<Record<string, unknown>> | undefined) || [];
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
            const existingSteps =
              (ev.pipelineSteps as Array<Record<string, unknown>> | undefined) || [];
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
    const webhookKey = parsePaymentsWebhookOutHandle(effSourceHandle);
    if (webhookKey) {
      const handlers =
        (sourceNode.data?.webhookHandlers as
          | Array<{ id: string; name?: string; events: string[] }>
          | undefined) || [];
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
        const discounts =
          (sourceNode.data?.discounts as Array<{ id: string; code: string }> | undefined) || [];
        const matchedDiscount = discounts.find((d) => d.id === discountId) || discounts[0];
        if (matchedDiscount) {
          edgeData.paymentsDiscountId = matchedDiscount.id;
          edgeData.paymentsDiscountCode = matchedDiscount.code;
        }
      } else {
        const productId = parsePaymentsProductOutHandle(effSourceHandle);
        const plans =
          (sourceNode.data?.plans as Array<{ id: string; name: string }> | undefined) || [];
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

  // Ensure canonical non-empty handle if PAGE_REF target
  if (tType === "page_ref" && !effTargetHandle) {
    effTargetHandle = PAGE_REF_IN_HANDLE;
  }

  return {
    valid: true,
    edgeType: validation.edgeType || "connection",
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
