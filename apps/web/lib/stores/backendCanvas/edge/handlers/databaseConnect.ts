import { ConnectionContext } from "../types";

/**
 * Handles database/redis instance to entity/redis schema sync and Auth <-> WebApp sync.
 */
export function handleDatabaseConnect({
  get,
  sourceNode,
  targetNode,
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
  if (sourceNode.type === "auth" && targetNode.type === "webApp") {
    get().updateNode(targetNode.id, {
      data: {
        ...targetNode.data,
        authNodeId: sourceNode.id,
      },
    });
  }
  if (sourceNode.type === "webApp" && targetNode.type === "auth") {
    get().updateNode(sourceNode.id, {
      data: {
        ...sourceNode.data,
        authNodeId: targetNode.id,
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
}
