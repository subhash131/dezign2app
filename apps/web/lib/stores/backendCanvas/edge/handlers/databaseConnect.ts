import {
  buildPaymentsEnvVarEntries,
  findPaymentsNodesForWebApp,
  findWebAppsForPaymentsNode,
  getDefaultNodeEnvVars,
  mergeEnvVarEntries,
} from "@workspace/canvas";
import type { BackendNode } from "@/types/canvas";
import { ConnectionContext } from "../types";

/**
 * Ensures Creem payments environment variable entries exist on a target WebApp node.
 */
function syncPaymentsEnvToWebAppNode(
  webAppNode: BackendNode,
  paymentsNode: BackendNode,
  updateNode: (id: string, updates: Partial<BackendNode>) => void,
  setPaymentsNodeId: boolean = false,
): void {
  const existingVars =
    webAppNode.data?.envVars !== undefined
      ? [...webAppNode.data.envVars]
      : getDefaultNodeEnvVars("webApp", webAppNode.data);
  const payVars = buildPaymentsEnvVarEntries(paymentsNode.data);
  const { merged, added } = mergeEnvVarEntries(existingVars, payVars);
  const needsNodeIdPatch =
    setPaymentsNodeId && webAppNode.data?.paymentsNodeId !== paymentsNode.id;

  if (added.length > 0 || needsNodeIdPatch || webAppNode.data?.envVars === undefined) {
    updateNode(webAppNode.id, {
      data: {
        ...webAppNode.data,
        ...(setPaymentsNodeId ? { paymentsNodeId: paymentsNode.id } : {}),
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
    const existingVars =
      webAppNode.data?.envVars !== undefined
        ? [...webAppNode.data.envVars]
        : getDefaultNodeEnvVars("webApp", webAppNode.data);
    const payVars = connectedPayments.flatMap((p) => buildPaymentsEnvVarEntries(p.data));
    const { merged } = mergeEnvVarEntries(existingVars, payVars);
    get().updateNode(webAppNode.id, {
      data: {
        ...webAppNode.data,
        authNodeId: authNode.id,
        ...(payVars.length > 0 ? { envVars: merged } : {}),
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
    for (const webAppNode of connectedWebApps) {
      syncPaymentsEnvToWebAppNode(webAppNode, paymentsNode, get().updateNode, false);
    }
  }

  // Automatically sync paymentsNodeId and Creem .env vars on directly connected WebApp node
  if (
    (sourceNode.type === "payments" && targetNode.type === "webApp") ||
    (sourceNode.type === "webApp" && targetNode.type === "payments")
  ) {
    const paymentsNode = sourceNode.type === "payments" ? sourceNode : targetNode;
    const webAppNode = sourceNode.type === "webApp" ? sourceNode : targetNode;
    syncPaymentsEnvToWebAppNode(webAppNode, paymentsNode, get().updateNode, true);
  }
}
