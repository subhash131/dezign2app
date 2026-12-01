import { z } from "zod";
import { endpointSchema } from "../endpoints";
import { baseNodeDataSchema, resourceItemSchema } from "./base";

// --- Identity Provider Node ---
export const identityProviderDataSchema = baseNodeDataSchema
  .extend({
    description: z.string().optional(),
  })
  .strict();
export type IdentityProviderNodeData = z.infer<
  typeof identityProviderDataSchema
>;

export const paymentsPlanConfigSchema = z.object({
  id: z.string(),
  name: z.string(),
  price: z.string(),
  billingType: z.enum(["recurring", "onetime"]).optional(),
  interval: z.enum(["monthly", "quarterly", "semiannual", "yearly", "once"]),
  creemProductId: z.string().optional(),
  creemProductIdEnv: z.string().optional(),
  trialDays: z.number().optional(),
  creditsGranted: z.number().optional(),
  seatBased: z.boolean().optional(),
  features: z.array(z.string()).optional(),
});

export const paymentsCapabilitiesSchema = z.object({
  portal: z.boolean().optional(),
  subscriptionManagement: z.boolean().optional(),
  discounts: z.boolean().optional(),
  transactions: z.boolean().optional(),
  licenses: z.boolean().optional(),
  credits: z.boolean().optional(),
  meters: z.boolean().optional(),
});

export const paymentsMeterConfigSchema = z.object({
  id: z.string(),
  name: z.string(),
  eventName: z.string(),
  aggregation: z.enum(["count", "sum", "max"]),
  unitLabel: z.string(),
});

export const paymentsCustomFieldConfigSchema = z.object({
  key: z.string(),
  label: z.string(),
  type: z.enum(["text", "checkbox"]),
  optional: z.boolean().optional(),
});

export const paymentsCreditsConfigSchema = z.object({
  unitLabel: z.string().optional(),
  autoGrantOnRenewal: z.boolean().optional(),
});

export const paymentsWebhookHandlerSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  events: z.array(z.string()),
  pipelineSteps: z.array(z.any()).optional(),
});

export const paymentsDiscountConfigSchema = z.object({
  id: z.string(),
  name: z.string(),
  code: z.string(),
  type: z.enum(["percentage", "fixed"]),
  percentage: z.number().optional(),
  amount: z.number().optional(),
  currency: z.string().optional(),
  duration: z.enum(["forever", "once", "repeating"]).optional(),
  durationInMonths: z.number().optional(),
  maxRedemptions: z.number().optional(),
  expiryDate: z.string().optional(),
  appliesToProducts: z.array(z.string()).optional(),
});

// --- Payments Node ---
export const paymentsDataSchema = baseNodeDataSchema
  .extend({
    description: z.string().optional(),
    provider: z.string().optional(),
    version: z.string().optional(),
    integrationMode: z.enum(["better_auth_plugin", "standalone_sdk"]).optional(),
    plans: z.array(paymentsPlanConfigSchema).optional(),
    discounts: z.array(paymentsDiscountConfigSchema).optional(),
    eventMapping: z.record(z.string(), z.string()).optional(),
    webhookEvents: z.array(z.string()).optional(),
    webhookHandlers: z.array(paymentsWebhookHandlerSchema).optional(),
    apiKeyEnv: z.string().optional(),
    webhookSecretEnv: z.string().optional(),
    testModeEnv: z.string().optional(),
    successUrl: z.string().optional(),
    gracePeriodDays: z.number().optional(),
    capabilities: paymentsCapabilitiesSchema.optional(),
    creditsConfig: paymentsCreditsConfigSchema.optional(),
    meters: z.array(paymentsMeterConfigSchema).optional(),
    customFields: z.array(paymentsCustomFieldConfigSchema).max(3).optional(),
  })
  .passthrough();
export type PaymentsNodeData = z.infer<typeof paymentsDataSchema>;

export const emailTemplateVariableSchema = z.object({
  name: z.string(),
  type: z.enum(["string", "string[]", "number", "boolean"]),
  required: z.boolean().optional(),
  defaultValue: z.string().optional(),
});

export const emailTemplateConfigSchema = z.object({
  id: z.string(),
  name: z.string(),
  to: z.string().optional(),
  cc: z.string().optional(),
  bcc: z.string().optional(),
  replyTo: z.string().optional(),
  from: z.string().optional(),
  subject: z.string(),
  mode: z.enum(["html", "react"]).optional(),
  html: z.string().optional(),
  text: z.string().optional(),
  variables: z.array(emailTemplateVariableSchema).optional(),
});

export const emailCapabilitiesSchema = z.object({
  transactional: z.boolean().optional(),
  batch: z.boolean().optional(),
  reactEmail: z.boolean().optional(),
  webhooks: z.boolean().optional(),
  receiving: z.boolean().optional(),
  mailbox: z.boolean().optional(),
  attachments: z.boolean().optional(),
  domains: z.boolean().optional(),
});

export const emailAuthFlowsSchema = z.object({
  verification: z.boolean().optional(),
  passwordReset: z.boolean().optional(),
  magicLink: z.boolean().optional(),
  orgInvitation: z.boolean().optional(),
});

export const emailMailboxConfigSchema = z.object({
  receivingDomain: z.string().optional(),
  receivingDomainEnv: z.string().optional(),
  addresses: z.array(z.string()).optional(),
  allowCatchAll: z.boolean().optional(),
  autoSyncOnList: z.boolean().optional(),
  archiveAttachmentsToStorage: z.boolean().optional(),
  threadingMode: z.enum(["message_id", "subject"]).optional(),
  generateInboxUi: z.boolean().optional(),
});

export const emailWebhookHandlerSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  events: z.array(z.string()),
  pipelineSteps: z.array(z.any()).optional(),
});

// --- Email (Resend) Node ---
export const emailDataSchema = baseNodeDataSchema
  .extend({
    description: z.string().optional(),
    provider: z.string().optional(),
    version: z.string().optional(),
    apiKeyEnv: z.string().optional(),
    fromEmailEnv: z.string().optional(),
    defaultFromEmail: z.string().optional(),
    replyTo: z.string().optional(),
    webhookSecretEnv: z.string().optional(),
    receivingDomainEnv: z.string().optional(),
    capabilities: emailCapabilitiesSchema.optional(),
    authFlows: emailAuthFlowsSchema.optional(),
    mailboxConfig: emailMailboxConfigSchema.optional(),
    templates: z.array(emailTemplateConfigSchema).optional(),
    webhookEvents: z.array(z.string()).optional(),
    webhookHandlers: z.array(emailWebhookHandlerSchema).optional(),
  })
  .passthrough();
export type EmailNodeData = z.infer<typeof emailDataSchema>;

export const authRuleSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("jwt"),
    id: z.string(),
    name: z.string(),
    description: z.string().optional(),
    config: z.object({
      providerId: z.string().optional(),
      algorithms: z.array(z.string()).optional(),
    }),
  }),
  z.object({
    type: z.literal("oauth2"),
    id: z.string(),
    name: z.string(),
    description: z.string().optional(),
    config: z.object({
      providerId: z.string().optional(),
      algorithms: z.array(z.string()).optional(),
    }),
  }),
  z.object({
    type: z.literal("apiKey"),
    id: z.string(),
    name: z.string(),
    description: z.string().optional(),
    config: z.object({
      headerName: z.string().optional(),
    }),
  }),
  z.object({
    type: z.literal("mtls"),
    id: z.string(),
    name: z.string(),
    description: z.string().optional(),
    config: z.object({
      clientCa: z.string().optional(),
    }),
  }),
  z.object({
    type: z.literal("basic"),
    id: z.string(),
    name: z.string(),
    description: z.string().optional(),
    config: z.object({}).strict().optional(),
  }),
  z.object({
    type: z.literal("none"),
    id: z.string(),
    name: z.string(),
    description: z.string().optional(),
    config: z.object({}).strict().optional(),
  }),
]);

export const gatewayRouteSchema = resourceItemSchema.extend({
  method: z.string().optional(),
  service: z.string().optional(),
  authRuleId: z.string().optional(),
});

export const routeGroupSchema = z.object({
  id: z.string(),
  name: z.string(),
  basePath: z.string(),
  endpoints: z.array(endpointSchema).optional(),
});

export const apiGatewayDataSchema = baseNodeDataSchema
  .extend({
    description: z.string().optional(),
    // Core Resources
    routes: z.array(gatewayRouteSchema).optional(),
    endpoints: z.array(endpointSchema).optional(), // Kept for backwards compatibility
    routeGroups: z.array(routeGroupSchema).optional(), // Kept for backwards compatibility
    authRules: z.array(authRuleSchema).optional(),
    // Implementation
    implementation: z
      .enum(["AWS API Gateway", "Kong", "Nginx", "Traefik", "Custom", "Other"])
      .optional(),
    // Security
    // Kept for backwards compatibility with older gateway nodes.
    authType: z.enum(["None", "JWT", "API Key", "OAuth2", "mTLS"]).optional(),
    // Configuration (Advanced)
    rateLimit: z.string().optional(), // "1000/min", "100/s"
    timeout: z.string().optional(),
    cors: z.boolean().optional(),
    corsOrigins: z.string().optional(),
    // Tags
    tags: z.array(z.string()).optional(),
  })
  .strict();
export type ApiGatewayNodeData = z.infer<typeof apiGatewayDataSchema>;

// --- Load Balancer Node ---
export const loadBalancerDataSchema = baseNodeDataSchema
  .extend({
    description: z.string().optional(),
    // Core Resources
    targetGroups: z.array(resourceItemSchema).optional(),
    // Implementation
    implementation: z
      .enum(["AWS ALB", "AWS NLB", "Nginx", "HAProxy", "Cloudflare", "Other"])
      .optional(),
    // Configuration (Advanced)
    algorithm: z
      .enum(["Round Robin", "Least Connections", "IP Hash", "Random"])
      .optional(),
    healthCheckPath: z.string().optional(), // "/health", "/ping"
    // Tags
    tags: z.array(z.string()).optional(),
  })
  .strict();
export type LoadBalancerNodeData = z.infer<typeof loadBalancerDataSchema>;

// --- Webhook Node ---
export const webhookDataSchema = baseNodeDataSchema
  .extend({
    description: z.string().optional(),
    // Core Resources
    events: z.array(resourceItemSchema).optional(),
    // Security
    authentication: z
      .enum(["None", "HMAC", "Bearer", "Basic", "Custom"])
      .optional(),
    // Tags
    tags: z.array(z.string()).optional(),
  })
  .strict();
export type WebhookNodeData = z.infer<typeof webhookDataSchema>;
