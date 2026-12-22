import { z } from "zod";
import {
  conditionNodeSchema,
  normalizePageRoute,
  type BuildWebAppZoneInput,
  type CanvasAuthNodeData,
  type ConditionNode,
  type NodeLike,
} from "@workspace/canvas";

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stripNullishFields(
  obj: Record<string, unknown>,
  keepNullKeys: ReadonlySet<string> = new Set(),
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (v === null && !keepNullKeys.has(k)) continue;
    out[k] = v;
  }
  return out;
}

export function pickNonEmptyString(...candidates: unknown[]): string | undefined {
  for (const c of candidates) {
    if (typeof c === "string" && c.trim()) {
      return c.trim();
    }
  }
  return undefined;
}

export function readOptionalString(
  obj: Record<string, unknown> | undefined,
  key: string,
): string | undefined {
  const val = obj?.[key];
  return typeof val === "string" ? val : undefined;
}

export function readOptionalPort(
  obj: Record<string, unknown> | undefined,
  key: string,
): number | string | undefined {
  const val = obj?.[key];
  return typeof val === "number" || typeof val === "string" ? val : undefined;
}

export function readOptionalBoolean(
  obj: Record<string, unknown> | undefined,
  key: string,
): boolean | undefined {
  const val = obj?.[key];
  return typeof val === "boolean" ? val : undefined;
}

export function readStringRecord(value: unknown): Record<string, string> {
  if (!isPlainObject(value)) return {};
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === "string") result[k] = v;
  }
  return result;
}

export function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

export function readPlainObjectArray(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return [];
  return value.filter(isPlainObject);
}

export function readSectionSummaries(
  value: unknown,
): Array<{ id: string; name: string }> {
  const summaries: Array<{ id: string; name: string }> = [];
  for (const item of readPlainObjectArray(value)) {
    if (typeof item.id === "string" && typeof item.name === "string") {
      summaries.push({ id: item.id, name: item.name });
    }
  }
  return summaries;
}

export const webAppZoneInputSchema = z.object({
  id: z
    .string()
    .describe("Unique zone slug, e.g. 'public', 'private', 'roles', 'billing', 'auth-subscribed'"),
  name: z.string().describe("Zone display name"),
  parentId: z
    .string()
    .optional()
    .describe(
      "Optional parent protected zone ID for nested sub-sections (e.g. 'private'); must match the `id` of another protected zone in `zones[]` (NEVER an AuthNode ID or 'auth' unless a zone with id='auth' is defined in `zones[]`).",
    ),
  accessType: z.enum(["public", "protected"]).default("public"),
  protectionMode: z.enum(["middleware", "server-guard"]).optional(),
  allowedRoles: z
    .array(z.string())
    .optional()
    .describe("Optional global role gate (adds customClaim 'role' in [...])"),
  allowedOrgRoles: z
    .array(z.string())
    .optional()
    .describe("Optional org role gate (adds org required + orgRole in [...])"),
  requiredPlans: z
    .array(z.string())
    .optional()
    .describe("Optional paid plan gate (adds subscriptionStatus active/trialing + plan in [...])"),
  requirePaidAccess: z
    .boolean()
    .optional()
    .describe("If true, adds active/trialing subscriptionStatus condition"),
  conditions: conditionNodeSchema
    .optional()
    .describe("Optional full ConditionNode tree overriding default condition generation"),
  redirects: z
    .record(z.string(), z.string())
    .optional()
    .describe("e.g. { unauthenticated: '/login', forbidden: '/unauthorized' }"),
});

export type WebAppZoneToolInput = z.infer<typeof webAppZoneInputSchema>;

export function toBuildWebAppZoneInput(zInput: WebAppZoneToolInput): BuildWebAppZoneInput {
  return {
    id: zInput.id,
    name: zInput.name,
    parentId: zInput.parentId || undefined,
    accessType: zInput.accessType,
    protectionMode: zInput.protectionMode,
    allowedRoles: zInput.allowedRoles,
    allowedOrgRoles: zInput.allowedOrgRoles,
    requiredPlans: zInput.requiredPlans,
    requirePaidAccess: zInput.requirePaidAccess,
    ...(zInput.redirects || zInput.conditions
      ? {
          rule: {
            id: `rule-${zInput.id}`,
            scope: "zone" as const,
            ...(zInput.conditions ? { conditions: zInput.conditions as ConditionNode } : {}),
            ...(zInput.redirects ? { redirects: zInput.redirects } : {}),
          },
        }
      : {}),
  };
}

export function validateZoneHierarchy(
  zones: Array<{ id: string; parentId?: string; accessType?: string }>,
): string | null {
  const byId = new Map(zones.map((z) => [z.id, z]));
  for (const z of zones) {
    if (!z.parentId) continue;
    if (z.accessType === "public") {
      return `Public zone "${z.id}" cannot have parentId "${z.parentId}".`;
    }
    if (z.parentId === z.id) {
      return `Zone "${z.id}" cannot set itself as parentId.`;
    }
    const parent = byId.get(z.parentId);
    if (!parent) {
      return `Zone "${z.id}" references missing parentId "${z.parentId}".`;
    }
    if (parent.accessType === "public") {
      return `Protected zone "${z.id}" cannot be nested under public zone "${z.parentId}".`;
    }
    const visited = new Set<string>([z.id]);
    let cursor: string | undefined = z.parentId;
    while (cursor) {
      if (visited.has(cursor)) {
        return `Circular parentId cycle detected involving zone "${cursor}".`;
      }
      visited.add(cursor);
      cursor = byId.get(cursor)?.parentId;
    }
  }
  return null;
}

export const authRedirectsSchema = z
  .object({
    signInPageUrl: z.string().optional(),
    signInPageNodeId: z.string().optional(),
    signUpPageUrl: z.string().optional(),
    signUpPageNodeId: z.string().optional(),
    signInRedirectUrl: z.string().optional(),
    signInRedirectNodeId: z.string().optional(),
    signUpRedirectUrl: z.string().optional(),
    signUpRedirectNodeId: z.string().optional(),
    signOutRedirectUrl: z.string().optional(),
    signOutRedirectNodeId: z.string().optional(),
    unauthorizedUrl: z.string().optional(),
    unauthorizedNodeId: z.string().optional(),
    pricingUrl: z.string().optional(),
    pricingNodeId: z.string().optional(),
    callbackUrl: z.string().optional(),
  })
  .optional();

export function resolveAuthRedirectLinks(
  redirects: Record<string, string | undefined>,
  nodes: readonly NodeLike[],
): Record<string, string | undefined> {
  const resolved: Record<string, string | undefined> = { ...redirects };
  const webPages = nodes.filter((n) => n.type === "webPage" && !n.data?.isLayout);

  const linkPair = (urlKey: string, nodeIdKey: string) => {
    const rawUrl = resolved[urlKey];
    if (!rawUrl || resolved[nodeIdKey]) return;
    const normTarget = normalizePageRoute(rawUrl);
    const match = webPages.find((p) => {
      const pRoute = normalizePageRoute(
        String(p.data?.route || p.data?.path || p.data?.label || ""),
      );
      return pRoute === normTarget;
    });
    if (match) {
      resolved[nodeIdKey] = match.id;
    }
  };

  linkPair("signInPageUrl", "signInPageNodeId");
  linkPair("signUpPageUrl", "signUpPageNodeId");
  linkPair("signInRedirectUrl", "signInRedirectNodeId");
  linkPair("signUpRedirectUrl", "signUpRedirectNodeId");
  linkPair("signOutRedirectUrl", "signOutRedirectNodeId");
  linkPair("unauthorizedUrl", "unauthorizedNodeId");
  linkPair("pricingUrl", "pricingNodeId");

  return resolved;
}

export function detectEmailAuthRequirements(
  authData: CanvasAuthNodeData | Record<string, unknown> | undefined,
): {
  needsEmailNode: boolean;
  hasMagicLink: boolean;
  hasEmailOtp: boolean;
  hasEmailVerification: boolean;
  hasOrgInvitations: boolean;
} {
  if (!authData) {
    return {
      needsEmailNode: false,
      hasMagicLink: false,
      hasEmailOtp: false,
      hasEmailVerification: false,
      hasOrgInvitations: false,
    };
  }
  const providers = isPlainObject(authData.providers) ? authData.providers : undefined;
  const emailPassword = isPlainObject(providers?.emailPassword)
    ? providers.emailPassword
    : undefined;
  const org = isPlainObject(authData.organization) ? authData.organization : undefined;
  const plugins = Array.isArray(authData.plugins)
    ? authData.plugins.filter((p): p is string => typeof p === "string")
    : [];

  const hasMagicLink = Boolean(providers?.magicLink) || plugins.includes("magicLink");
  const hasEmailOtp = plugins.includes("emailOtp");
  const hasEmailVerification = Boolean(emailPassword?.requireVerification);
  const hasOrgInvitations = Boolean(org?.enabled) && Boolean(org?.invitations);

  return {
    needsEmailNode:
      hasMagicLink || hasEmailOtp || hasEmailVerification || hasOrgInvitations,
    hasMagicLink,
    hasEmailOtp,
    hasEmailVerification,
    hasOrgInvitations,
  };
}
