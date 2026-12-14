import {
  BACKEND_EDGE_CONNECTION,
  BACKEND_EDGE_IDENTITY_CONNECTION,
  BACKEND_EDGE_MESSAGE,
  EMAIL_PLUGIN_IN_HANDLE,
  EMAIL_PLUGIN_OUT_HANDLE,
  getEmailTemplateOutHandle,
  getEmailWebhookOutHandle,
} from "@workspace/canvas";
import { emailEdgeDataSchema } from "@workspace/canvas/schemas";
import { z } from "zod";
import {
  baseEdgeEndpointSchema,
  defineEdgeTool,
  pickDefinedEdgeData,
} from "./registry";

export const emailEdgeEntry = defineEdgeTool({
  kind: "email",
  name: "connect_email_edge",
  description:
    "Create or update a Resend Email integration edge: template send (`email-out-template-<templateId>` -> `endpoint-in-<epId>` / `consumedEvents-in-<evId>`), inbound webhook (`email-out-webhook-<handlerIdOrEvent>` / `email-received-out`), or Auth email plugin (`injects-plugin-out` -> `email-plugin-in`). Auto-adds `email_send` pipeline steps and syncs Resend env vars.",
  edgeTypes: [
    BACKEND_EDGE_CONNECTION,
    BACKEND_EDGE_MESSAGE,
    BACKEND_EDGE_IDENTITY_CONNECTION,
  ],
  requireAnyNodeTypes: ["email"],
  schema: z.object({
    ...baseEdgeEndpointSchema,
    ...emailEdgeDataSchema.shape,
  }),
  beforeConnect: ({ input, sourceNode, targetNode, sourceHandle, targetHandle }) => {
    const sType = sourceNode.type || "";
    const tType = targetNode.type || "";
    let effSourceHandle = sourceHandle;
    let effTargetHandle = targetHandle;

    if (sType === "email" && !effSourceHandle) {
      if (tType === "auth") {
        effSourceHandle = EMAIL_PLUGIN_OUT_HANDLE;
        if (!effTargetHandle) effTargetHandle = EMAIL_PLUGIN_IN_HANDLE;
      } else if (input.emailWebhookHandlerId || input.emailWebhookEvent) {
        effSourceHandle = getEmailWebhookOutHandle(
          input.emailWebhookHandlerId || input.emailWebhookEvent!,
        );
      } else if (input.emailTemplateId) {
        effSourceHandle = getEmailTemplateOutHandle(input.emailTemplateId);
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
      emailTemplateId: input.emailTemplateId,
      emailTemplateName: input.emailTemplateName,
      emailWebhookHandlerId: input.emailWebhookHandlerId,
      emailWebhookEvent: input.emailWebhookEvent,
      emailWebhookEvents: input.emailWebhookEvents,
      label: input.label,
    }),
  formatLog: (args) => {
    const src = typeof args.sourceNodeId === "string" ? args.sourceNodeId : "email";
    const tgt = typeof args.targetNodeId === "string" ? args.targetNodeId : "target";
    return `Email Wire: ${src} -> ${tgt}`;
  },
});

export const connectEmailEdgeTool = emailEdgeEntry.tool;
