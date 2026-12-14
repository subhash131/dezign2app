import {
  AUTH_OUT_HANDLE,
  BACKEND_EDGE_CONNECTION,
  BACKEND_EDGE_IDENTITY_CONNECTION,
  EMAIL_PLUGIN_IN_HANDLE,
  EMAIL_PLUGIN_OUT_HANDLE,
  PAYMENTS_PLUGIN_IN_HANDLE,
  PAYMENTS_PLUGIN_OUT_HANDLE,
  WEB_APP_AUTH_IN_HANDLE,
} from "@workspace/canvas";
import { identityEdgeDataSchema } from "@workspace/canvas/schemas";
import { z } from "zod";
import {
  baseEdgeEndpointSchema,
  defineEdgeTool,
  pickDefinedEdgeData,
} from "./registry";

const IDENTITY_PARTICIPANT_TYPES = [
  "auth",
  "identity_provider",
  "webApp",
  "payments",
  "email",
] as const;

export const identityEdgeEntry = defineEdgeTool({
  kind: "identity",
  name: "connect_identity_edge",
  description:
    "Create or update an Authentication, Identity Provider, or Auth-Plugin edge (`identity-connection` / plugin binding): `auth` (`auth-out`) -> `webApp` (`auth-in`), `payments` (`injects-plugin-out`) -> `auth` (`payments-plugin-in`), `email` (`injects-plugin-out`) -> `auth` (`email-plugin-in`), or `identity_provider` -> `auth`. Supports OAuth/OIDC metadata (`protocol`, `grantType`, `clientId`, `redirectUris`, `pkce`, `scopes`, `responseType`, `responseMode`, `notes`).",
  edgeTypes: [BACKEND_EDGE_IDENTITY_CONNECTION, BACKEND_EDGE_CONNECTION],
  requireAnyNodeTypes: ["auth", "identity_provider"],
  schema: z.object({
    ...baseEdgeEndpointSchema,
    ...identityEdgeDataSchema.shape,
  }),
  beforeConnect: ({ sourceNode, targetNode, sourceHandle, targetHandle }) => {
    const sType = sourceNode.type || "";
    const tType = targetNode.type || "";
    if (
      !IDENTITY_PARTICIPANT_TYPES.includes(sType as (typeof IDENTITY_PARTICIPANT_TYPES)[number]) ||
      !IDENTITY_PARTICIPANT_TYPES.includes(tType as (typeof IDENTITY_PARTICIPANT_TYPES)[number])
    ) {
      return {
        valid: false,
        error: "invalid_identity_pair",
        message: `connect_identity_edge connects auth, identity_provider, webApp, payments, or email nodes (got "${sType}" -> "${tType}").`,
      };
    }

    let effSourceHandle = sourceHandle;
    let effTargetHandle = targetHandle;

    if (!effSourceHandle && !effTargetHandle) {
      if (sType === "auth" && tType === "webApp") {
        effSourceHandle = AUTH_OUT_HANDLE;
        effTargetHandle = WEB_APP_AUTH_IN_HANDLE;
      } else if (sType === "payments" && tType === "auth") {
        effSourceHandle = PAYMENTS_PLUGIN_OUT_HANDLE;
        effTargetHandle = PAYMENTS_PLUGIN_IN_HANDLE;
      } else if (sType === "email" && tType === "auth") {
        effSourceHandle = EMAIL_PLUGIN_OUT_HANDLE;
        effTargetHandle = EMAIL_PLUGIN_IN_HANDLE;
      } else if (sType === "identity_provider" && tType === "auth") {
        effSourceHandle = AUTH_OUT_HANDLE;
        effTargetHandle = WEB_APP_AUTH_IN_HANDLE;
      }
    }

    return {
      valid: true,
      sourceHandle: effSourceHandle,
      targetHandle: effTargetHandle,
    };
  },
  extractEdgeData: (input) =>
    pickDefinedEdgeData({
      protocol: input.protocol,
      grantType: input.grantType,
      clientId: input.clientId,
      clientSecret: input.clientSecret,
      redirectUris: input.redirectUris,
      pkce: input.pkce,
      scopes: input.scopes,
      responseType: input.responseType,
      responseMode: input.responseMode,
      notes: input.notes,
      label: input.label,
    }),
  formatLog: (args) => {
    const src = typeof args.sourceNodeId === "string" ? args.sourceNodeId : "auth";
    const tgt = typeof args.targetNodeId === "string" ? args.targetNodeId : "target";
    return `Identity Wire: ${src} -> ${tgt}`;
  },
});

export const connectIdentityEdgeTool = identityEdgeEntry.tool;
