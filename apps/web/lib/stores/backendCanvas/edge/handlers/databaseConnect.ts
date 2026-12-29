import {
  buildEmailEnvVarEntries,
  buildPaymentsEnvVarEntries,
  findEmailNodesForWebApp,
  findPaymentsNodesForWebApp,
  findWebAppsForEmailNode,
  findWebAppsForPaymentsNode,
  getDefaultNodeEnvVars,
  mergeEnvVarEntries,
  type EnvVarTemplate,
} from "@workspace/canvas";
import type { BackendNode } from "@/types/canvas";
import { ConnectionContext } from "../types";

const EMAIL_CONSUMER_NODE_TYPES = new Set([
  "service",
  "serverless",
  "worker",
  "langgraph",
  "webApp",
]);

/**
 * Ensures plugin environment variable entries exist on a target consumer node.
 */
function syncPluginEnvVarsToNode(
  targetNode: BackendNode,
  pluginVars: EnvVarTemplate[],
  updateNode: (id: string, updates: Partial<BackendNode>) => void,
  extraPatch?: Partial<BackendNode["data"]>,
): void {
  const existingVars =
    targetNode.data?.envVars !== undefined
      ? [...targetNode.data.envVars]
      : getDefaultNodeEnvVars(targetNode.type, targetNode.data);
  const { merged, added } = mergeEnvVarEntries(existingVars, pluginVars);
  const existingEntries =
    targetNode.data && typeof targetNode.data === "object"
      ? new Map<string, unknown>(Object.entries(targetNode.data))
      : undefined;
  const hasExtraChange = Boolean(
    extraPatch &&
      Object.entries(extraPatch).some(
        ([k, v]) => existingEntries?.get(k) !== v,
      ),
  );

  if (added.length > 0 || hasExtraChange || targetNode.data?.envVars === undefined) {
    updateNode(targetNode.id, {
      data: {
        ...targetNode.data,
        ...(extraPatch || {}),
        envVars: merged,
      },
    });
  }
}

/**
 * Handles database/redis instance to entity/redis schema sync and Auth/Payments <-> WebApp sync.
 */
export function handleDatabaseConnect({
  get,
  sourceNode,
  targetNode,
  newEdge,
}: ConnectionContext): void {
  // Automatically sync databaseId on target entity / redis schema node when connecting database / redis instance -> entity / redis schema
  if (
    (sourceNode.type === "database" && targetNode.type === "entity") ||
    (sourceNode.type === "redis_instance" &&
      (targetNode.type === "redis_schema" || targetNode.type === "entity"))
  ) {
    get().updateNode(targetNode.id, {
      data: {
        ...targetNode.data,
        databaseId: sourceNode.id,
      },
    });
  }

  // Automatically sync authNodeId on WebApp node when connecting Auth -> WebApp or WebApp -> Auth
  if (
    (sourceNode.type === "auth" && targetNode.type === "webApp") ||
    (sourceNode.type === "webApp" && targetNode.type === "auth")
  ) {
    const authNode = sourceNode.type === "auth" ? sourceNode : targetNode;
    const webAppNode = sourceNode.type === "webApp" ? sourceNode : targetNode;
    const syntheticEdges = [...get().edges, newEdge];
    const connectedPayments = findPaymentsNodesForWebApp(
      { ...webAppNode, data: { ...webAppNode.data, authNodeId: authNode.id } },
      get().nodes,
      syntheticEdges,
    );
    const connectedEmails = findEmailNodesForWebApp(
      { ...webAppNode, data: { ...webAppNode.data, authNodeId: authNode.id } },
      get().nodes,
      syntheticEdges,
    );
    const existingVars =
      webAppNode.data?.envVars !== undefined
        ? [...webAppNode.data.envVars]
        : getDefaultNodeEnvVars("webApp", webAppNode.data);
    const pluginVars = [
      ...connectedPayments.flatMap((p) => buildPaymentsEnvVarEntries(p.data)),
      ...connectedEmails.flatMap((em) => buildEmailEnvVarEntries(em.data)),
    ];
    const { merged } = mergeEnvVarEntries(existingVars, pluginVars);
    get().updateNode(webAppNode.id, {
      data: {
        ...webAppNode.data,
        authNodeId: authNode.id,
        ...(pluginVars.length > 0 ? { envVars: merged } : {}),
      },
    });
  }

  // Automatically sync databaseId on Auth node when connecting Database -> Auth or Auth -> Database
  if (sourceNode.type === "database" && targetNode.type === "auth") {
    get().updateNode(targetNode.id, {
      data: {
        ...targetNode.data,
        databaseId: sourceNode.id,
      },
    });
  }
  if (sourceNode.type === "auth" && targetNode.type === "database") {
    get().updateNode(sourceNode.id, {
      data: {
        ...sourceNode.data,
        databaseId: targetNode.id,
      },
    });
  }

  // Automatically sync emailPlugin on Auth node when connecting Email (Resend) <-> Auth
  if (
    (sourceNode.type === "email" && targetNode.type === "auth") ||
    (sourceNode.type === "auth" && targetNode.type === "email")
  ) {
    const emailNode = sourceNode.type === "email" ? sourceNode : targetNode;
    const authNode = sourceNode.type === "auth" ? sourceNode : targetNode;
    const authFlows = emailNode.data?.authFlows || {};
    get().updateNode(authNode.id, {
      data: {
        ...authNode.data,
        emailPlugin: {
          provider: "resend",
          apiKeyEnv: emailNode.data?.apiKeyEnv || "RESEND_API_KEY",
          fromEmailEnv: emailNode.data?.fromEmailEnv || "EMAIL_FROM",
          defaultFromEmail:
            emailNode.data?.defaultFromEmail || "Acme <onboarding@resend.dev>",
          flows: {
            verification: authFlows.verification !== false,
            passwordReset: authFlows.passwordReset !== false,
            magicLink: authFlows.magicLink !== false,
            orgInvitation: authFlows.orgInvitation !== false,
          },
        },
      },
    });

    const syntheticEdges = [...get().edges, newEdge];
    const connectedWebApps = findWebAppsForEmailNode(
      emailNode.id,
      get().nodes,
      syntheticEdges,
    );
    const emailVars = buildEmailEnvVarEntries(emailNode.data);
    for (const webAppNode of connectedWebApps) {
      syncPluginEnvVarsToNode(webAppNode, emailVars, get().updateNode);
    }
  }

  // Automatically sync Resend .env vars onto connected Service / Serverless / Worker / LangGraph / WebApp nodes
  if (
    (sourceNode.type === "email" && EMAIL_CONSUMER_NODE_TYPES.has(targetNode.type || "")) ||
    (EMAIL_CONSUMER_NODE_TYPES.has(sourceNode.type || "") && targetNode.type === "email")
  ) {
    const emailNode = sourceNode.type === "email" ? sourceNode : targetNode;
    const consumerNode = sourceNode.type === "email" ? targetNode : sourceNode;
    syncPluginEnvVarsToNode(
      consumerNode,
      buildEmailEnvVarEntries(emailNode.data),
      get().updateNode,
      consumerNode.type === "webApp" ? { emailNodeId: emailNode.id } : undefined,
    );
  }

  // Automatically sync paymentsPlugin on Auth node and Creem .env vars on connected WebApp nodes
  if (
    (sourceNode.type === "payments" && targetNode.type === "auth") ||
    (sourceNode.type === "auth" && targetNode.type === "payments")
  ) {
    const paymentsNode = sourceNode.type === "payments" ? sourceNode : targetNode;
    const authNode = sourceNode.type === "auth" ? sourceNode : targetNode;
    const capabilities = paymentsNode.data?.capabilities || {};
    get().updateNode(authNode.id, {
      data: {
        ...authNode.data,
        paymentsPlugin: {
          provider: "creem",
          apiKeyEnv: paymentsNode.data?.apiKeyEnv || "CREEM_API_KEY",
          webhookSecretEnv: paymentsNode.data?.webhookSecretEnv || "CREEM_WEBHOOK_SECRET",
          integrationMode: paymentsNode.data?.integrationMode || "better_auth_plugin",
          gracePeriodDays:
            typeof paymentsNode.data?.gracePeriodDays === "number"
              ? paymentsNode.data.gracePeriodDays
              : 3,
          enablePortal: capabilities.portal !== false,
          defaultSuccessUrl: paymentsNode.data?.successUrl || "/billing/success",
        },
      },
    });

    const syntheticEdges = [...get().edges, newEdge];
    const connectedWebApps = findWebAppsForPaymentsNode(
      paymentsNode.id,
      get().nodes,
      syntheticEdges,
    );
    const payVars = buildPaymentsEnvVarEntries(paymentsNode.data);
    for (const webAppNode of connectedWebApps) {
      syncPluginEnvVarsToNode(webAppNode, payVars, get().updateNode);
    }
  }

  // Automatically sync paymentsNodeId and Creem .env vars on directly connected WebApp node
  if (
    (sourceNode.type === "payments" && targetNode.type === "webApp") ||
    (sourceNode.type === "webApp" && targetNode.type === "payments")
  ) {
    const paymentsNode = sourceNode.type === "payments" ? sourceNode : targetNode;
    const webAppNode = sourceNode.type === "webApp" ? sourceNode : targetNode;
    syncPluginEnvVarsToNode(
      webAppNode,
      buildPaymentsEnvVarEntries(paymentsNode.data),
      get().updateNode,
      { paymentsNodeId: paymentsNode.id },
    );
  }
}
