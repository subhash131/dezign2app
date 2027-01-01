import { getDefaultNodeEnvVars } from "../constants/envVars";
import {
  AUTH_FRAMEWORK_OPTIONS,
  BETTER_AUTH_TABLE_DEFINITIONS,
  BETTER_AUTH_VERSIONS,
  DEFAULT_AUTH_FRAMEWORK,
  DEFAULT_BETTER_AUTH_VERSION,
  DEFAULT_CREEM_VERSION,
  DEFAULT_PAYMENT_PROVIDER,
  isBetterAuthTableRequired,
  resolveBetterAuthTableColumns,
} from "../constants/auth";
import {
  DEFAULT_EMAIL_PROVIDER,
  DEFAULT_RESEND_VERSION,
  extractEmailTemplateVariables,
} from "../constants/email";
import { getWebAppZoneHandleId } from "../handles";
import { generateCanvasId, toFolderName } from "../naming";
import {
  normalizePageRoute,
  pageRouteToFolderPath,
  parseRouteWithQueryParams,
  syncRouteWithUpdatedPathParams,
} from "../utils";
import type { AuthNodeData } from "../schemas/nodes/auth";
import type { ConditionNode } from "../types/auth";
import type { Parameter } from "../types/simulation";
import type {
  ReducerTypeImport,
  TransformerPackageImport,
} from "../types/services";
import type { NodeLike } from "./types";
import { allocateNextPort } from "./ports";

export interface BuildWebAppZoneInput {
  id: string;
  name: string;
  parentId?: string;
  handleId?: string;
  accessType?: "public" | "protected";
  protectionMode?: "middleware" | "server-guard";
  hasLayout?: boolean;
  allowedRoles?: string[];
  allowedOrgRoles?: string[];
  requiredPlans?: string[];
  requirePaidAccess?: boolean;
  rule?: {
    id?: string;
    scope?: "zone" | "page";
    conditions?: ConditionNode;
    redirects?: Record<string, string>;
    customLogic?: {
      mode: "naturalLanguage" | "code";
      prompt?: string;
      code?: string;
    };
  };
}

function buildDefaultZoneConditions(z: BuildWebAppZoneInput): ConditionNode | undefined {
  if (z.rule?.conditions) return z.rule.conditions;
  const accessType = z.accessType || (z.id === "public" || z.id === "zone-public" ? "public" : "protected");
  if (accessType === "public") return undefined;

  const children: ConditionNode[] = [];
  if (!z.parentId) {
    children.push({ kind: "leaf", condition: { type: "auth", op: "signedIn" } });
  }

  if (z.allowedRoles && z.allowedRoles.length > 0) {
    children.push({
      kind: "leaf",
      condition: { type: "customClaim", key: "role", op: "in", values: z.allowedRoles },
    });
  } else if (z.id === "roles") {
    children.push({
      kind: "leaf",
      condition: { type: "customClaim", key: "role", op: "in", values: ["admin"] },
    });
  }

  if (z.allowedOrgRoles && z.allowedOrgRoles.length > 0) {
    children.push({ kind: "leaf", condition: { type: "org", op: "required" } });
    children.push({
      kind: "leaf",
      condition: { type: "orgRole", op: "in", values: z.allowedOrgRoles },
    });
  } else if (z.id === "org") {
    children.push({ kind: "leaf", condition: { type: "org", op: "required" } });
  }

  if (z.requiredPlans && z.requiredPlans.length > 0) {
    children.push({
      kind: "leaf",
      condition: {
        type: "subscriptionStatus",
        op: "statusIn",
        values: ["active", "trialing"],
      },
    });
    children.push({
      kind: "leaf",
      condition: { type: "plan", op: "in", values: z.requiredPlans },
    });
  } else if (z.requirePaidAccess || z.id === "billing") {
    children.push({
      kind: "leaf",
      condition: {
        type: "subscriptionStatus",
        op: "statusIn",
        values: ["active", "trialing"],
      },
    });
  }

  if (children.length === 0) {
    return undefined;
  }

  return { kind: "group", op: "AND", children };
}

export interface BuildWebAppInput {
  label: string;
  description?: string;
  appSlug?: string;
  port?: number | string;
  techStack?: "nextjs";
  techVersion?: "16.x";
  framework?: string;
  authNodeId?: string;
  authMode?: "none" | "connected_auth_node" | "custom_jwt" | "better_auth";
  defaultLoginRoute?: string;
  skipDefaultPages?: boolean;
  zones?: BuildWebAppZoneInput[];
  existingNodes?: readonly NodeLike[];
}

export function buildWebAppZones(zones?: BuildWebAppZoneInput[]) {
  if (!zones || zones.length === 0) {
    return [
      {
        id: "public",
        name: "Public Routes",
        handleId: "public-in",
        accessType: "public" as const,
      },
      {
        id: "private",
        name: "Protected Routes",
        handleId: "private-in",
        accessType: "protected" as const,
        protectionMode: "middleware" as const,
        rule: {
          id: "rule-private",
          scope: "zone" as const,
          conditions: {
            kind: "group" as const,
            op: "AND" as const,
            children: [{ kind: "leaf" as const, condition: { type: "auth" as const, op: "signedIn" as const } }],
          },
          redirects: { unauthenticated: "/login" },
        },
      },
    ];
  }

  return zones.map((z) => {
    const accessType = z.accessType || (z.id === "public" || z.id === "zone-public" ? "public" : "protected");
    const sanitizedParentId =
      accessType === "protected" && z.parentId && z.parentId !== z.id
        ? z.parentId
        : undefined;
    const defaultConditions = buildDefaultZoneConditions({
      ...z,
      parentId: sanitizedParentId,
      accessType,
    });
    const zoneRule =
      z.rule || defaultConditions || accessType === "protected"
        ? {
            id: z.rule?.id || `rule-${z.id}`,
            scope: z.rule?.scope || ("zone" as const),
            ...(defaultConditions ? { conditions: defaultConditions } : {}),
            ...(z.rule?.redirects
              ? { redirects: z.rule.redirects }
              : accessType === "protected"
                ? { redirects: { unauthenticated: "/login" } }
                : {}),
            ...(z.rule?.customLogic ? { customLogic: z.rule.customLogic } : {}),
          }
        : undefined;

    return {
      id: z.id,
      name: z.name,
      ...(sanitizedParentId ? { parentId: sanitizedParentId } : {}),
      handleId: z.handleId || getWebAppZoneHandleId(z.id),
      accessType,
      ...(z.protectionMode ?? (accessType === "protected" ? "middleware" : undefined)
        ? { protectionMode: z.protectionMode ?? ("middleware" as const) }
        : {}),
      ...(z.hasLayout !== undefined ? { hasLayout: z.hasLayout } : {}),
      ...(zoneRule ? { rule: zoneRule } : {}),
    };
  });
}

export function buildWebAppData(input: BuildWebAppInput) {
  const port = allocateNextPort(input.existingNodes ?? [], "webApp", input.port);
  const zones = buildWebAppZones(input.zones);
  const expandedZones = zones.map((z) => z.id);

  const envVars = getDefaultNodeEnvVars("webApp", { port });
  if (input.authNodeId) {
    if ((input.authMode ?? "better_auth") === "better_auth") {
      envVars.push({
        id: "app-better-auth-secret",
        name: "BETTER_AUTH_SECRET",
        description: "Better Auth secret key for session signing",
      });
    }
    envVars.push(
      { id: "app-better-auth-url", name: "BETTER_AUTH_URL", description: "Better Auth server URL" },
      { id: "app-auth-srv-url", name: "AUTH_SERVICE_URL", description: "Auth backend service URL" },
    );
  }

  return {
    label: input.label || "Web App",
    description: input.description || "Next.js v16 web application",
    appSlug: input.appSlug || toFolderName(input.label || "web-app"),
    techStack: input.techStack || "nextjs",
    techVersion: input.techVersion || "16.x",
    framework: input.framework || "nextjs",
    port,
    zones,
    expandedZones,
    ...(input.authNodeId ? { authNodeId: input.authNodeId } : {}),
    authMode: input.authMode ?? (input.authNodeId ? ("better_auth" as const) : ("none" as const)),
    defaultLoginRoute: input.defaultLoginRoute || "/login",
    skipDefaultPages: input.skipDefaultPages ?? true,
    envVars,
  };
}

export type WebPageParamInput = Partial<Parameter> & { name: string };

export interface BuildWebPageInput {
  label: string;
  route?: string;
  description?: string;
  summary?: string;
  zoneId?: string;
  accessType?: "public" | "private" | "role-gated" | "payment-gated" | "org-gated";
  requireAuth?: boolean;
  allowedRoles?: string[];
  requiredPlans?: string[];
  allowedOrgRoles?: string[];
  redirectTo?: string;
  authNodeId?: string;
  appSlug?: string;
  isLayout?: boolean;
  layoutSidebarInitialized?: boolean;
  layoutTopbarInitialized?: boolean;
  layoutNavVariant?: "topbar" | "sidebar" | "both";
  layoutTitle?: string;
  layoutNavItems?: Array<{ id?: string; name: string; link: string }>;
  renderMode?: "server" | "client";
  uiPrompt?: string;
  stackOrder?: number;
  pathParams?: WebPageParamInput[];
  queryParams?: WebPageParamInput[];
  sections?: Array<Record<string, unknown>>;
}

function mergeWebPageParameters(
  extracted: Parameter[],
  explicit: WebPageParamInput[] | undefined,
  idPrefix: "param" | "query",
  defaultRequired: boolean,
): Parameter[] {
  const merged = extracted.map((p) => ({ ...p }));
  for (const exp of explicit ?? []) {
    const cleanName = (exp.name || exp.key || "").trim();
    if (!cleanName) continue;
    const existingIdx = merged.findIndex(
      (p) => p.name.toLowerCase() === cleanName.toLowerCase(),
    );
    if (existingIdx >= 0) {
      const prev = merged[existingIdx]!;
      merged[existingIdx] = {
        ...prev,
        ...exp,
        id: exp.id || prev.id || `${idPrefix}-${cleanName}`,
        name: cleanName,
        type: exp.type || prev.type || "string",
        required: exp.required ?? prev.required ?? defaultRequired,
      };
    } else {
      merged.push({
        ...exp,
        id: exp.id || `${idPrefix}-${cleanName}`,
        name: cleanName,
        type: exp.type || "string",
        required: exp.required ?? defaultRequired,
      });
    }
  }
  return merged;
}

function buildDefaultLayoutSections(input: {
  isProtected: boolean;
  layoutNavVariant?: "topbar" | "sidebar" | "both";
  layoutTitle?: string;
  layoutNavItems?: Array<{ id?: string; name: string; link: string }>;
}): Array<Record<string, unknown>> {
  const navItems = (input.layoutNavItems && input.layoutNavItems.length > 0
    ? input.layoutNavItems
    : input.isProtected
      ? [
          { id: "nav-1", name: "Dashboard", link: "/dashboard" },
          { id: "nav-2", name: "Settings", link: "/settings" },
        ]
      : [
          { id: "nav-1", name: "Home", link: "/" },
          { id: "nav-2", name: "Features", link: "/features" },
          { id: "nav-3", name: "Pricing", link: "/pricing" },
          { id: "nav-4", name: "About", link: "/about" },
        ]
  ).map((item, idx) => ({
    id: item.id || `nav-${idx + 1}`,
    name: item.name,
    link: item.link,
  }));

  const includeSidebar =
    input.layoutNavVariant === "sidebar" ||
    input.layoutNavVariant === "both" ||
    (!input.layoutNavVariant && input.isProtected);
  const includeTopbar =
    input.layoutNavVariant === "topbar" ||
    input.layoutNavVariant === "both" ||
    (!input.layoutNavVariant && !input.isProtected);

  const componentBindings: Array<Record<string, unknown>> = [];
  if (includeTopbar) {
    componentBindings.push({
      id: generateCanvasId("comp"),
      name: "AppTopbar",
      label: "AppTopbar",
      componentType: "topbar",
      variant: "default",
      propMappings: {
        topbarTitle: input.layoutTitle || "Dezign App",
        topbarNavMode: "static",
        topbarSticky: true,
        showAuthButtons: !input.isProtected,
        signInText: "Sign In",
        signInLink: "/login",
        registerText: "Register",
        registerLink: "/register",
        topbarStaticItems: navItems,
      },
    });
  }
  if (includeSidebar) {
    componentBindings.push({
      id: generateCanvasId("comp"),
      name: "AppSidebar",
      label: "AppSidebar",
      componentType: "sidebar",
      variant: "default",
      propMappings: {
        sidebarTitle: input.layoutTitle || "App Navigation",
        sidebarNavMode: "static",
        sidebarCollapsible: "icon",
        sidebarVariant: "sidebar",
        sidebarStaticItems: navItems,
      },
    });
  }

  return [
    {
      id: generateCanvasId("sec"),
      name: includeSidebar && !includeTopbar ? "App Sidebar Navigation" : "Header Navigation",
      renderMode: "server",
      loadStrategy: "eager",
      actions: [],
      stateObjects: [],
      componentBindings,
    },
    {
      id: generateCanvasId("sec"),
      name: "Page Content ({children})",
      renderMode: "server",
      loadStrategy: "eager",
      actions: [],
      stateObjects: [],
      componentBindings: [],
    },
  ];
}

export function buildWebPageData(input: BuildWebPageInput) {
  const isLayout = Boolean(input.isLayout) || input.label.trim().toLowerCase() === "layout";
  const trimmedLabel = input.label.trim();
  const rawRoute = isLayout
    ? "layout"
    : input.route?.trim() ||
      (trimmedLabel.startsWith("/") ? trimmedLabel : trimmedLabel ? `/${trimmedLabel}` : "/");
  const parsed = isLayout
    ? { route: "layout", extractedPathParams: [], extractedQueryParams: [] }
    : parseRouteWithQueryParams(rawRoute);

  const mergedPathParams = isLayout
    ? []
    : mergeWebPageParameters(parsed.extractedPathParams, input.pathParams, "param", true);
  const mergedQueryParams = isLayout
    ? []
    : mergeWebPageParameters(parsed.extractedQueryParams, input.queryParams, "query", false);

  const baseRoute = isLayout ? "layout" : parsed.route || "/";
  const canonicalRoute = isLayout
    ? "layout"
    : mergedPathParams.length > 0
      ? syncRouteWithUpdatedPathParams({
          currentRoute: baseRoute,
          oldPathParams: parsed.extractedPathParams,
          newPathParams: mergedPathParams,
          isLayout: false,
        })
      : baseRoute;

  const isProtectedLayout =
    (input.accessType !== undefined && input.accessType !== "public") ||
    Boolean(input.requireAuth) ||
    Boolean(input.layoutSidebarInitialized && !input.layoutTopbarInitialized);

  const normalizedSections =
    input.sections && input.sections.length > 0
      ? input.sections
      : isLayout
        ? buildDefaultLayoutSections({
            isProtected: isProtectedLayout,
            layoutNavVariant: input.layoutNavVariant,
            layoutTitle: input.layoutTitle,
            layoutNavItems: input.layoutNavItems,
          })
        : [
            {
              id: generateCanvasId("sec"),
              name: "Main Content",
              renderMode: input.renderMode || "client",
              loadStrategy: "eager",
              actions: [],
              stateObjects: [],
              componentBindings: [],
            },
          ];

  return {
    // On WebPageNode & WebPageConfig, `label` and `route` are unified as the route (or "layout").
    label: canonicalRoute,
    ...(input.description ? { description: input.description } : {}),
    ...(input.summary ? { summary: input.summary } : {}),
    ...(isLayout ? {} : { route: canonicalRoute, path: canonicalRoute }),
    pageSlug: isLayout ? "layout" : pageRouteToFolderPath(canonicalRoute),
    isRoot: !isLayout && (canonicalRoute === "/" || canonicalRoute === ""),
    isLayout,
    ...(isLayout && input.layoutSidebarInitialized !== undefined
      ? { layoutSidebarInitialized: input.layoutSidebarInitialized }
      : {}),
    ...(isLayout && input.layoutTopbarInitialized !== undefined
      ? { layoutTopbarInitialized: input.layoutTopbarInitialized }
      : {}),
    ...(input.zoneId ? { zoneId: input.zoneId, useZoneDefault: true } : {}),
    accessType: input.accessType || "public",
    requireAuth: input.requireAuth ?? (input.accessType !== undefined && input.accessType !== "public"),
    ...(input.allowedRoles ? { allowedRoles: input.allowedRoles } : {}),
    ...(input.requiredPlans ? { requiredPlans: input.requiredPlans } : {}),
    ...(input.allowedOrgRoles ? { allowedOrgRoles: input.allowedOrgRoles } : {}),
    ...(input.redirectTo ? { redirectTo: input.redirectTo } : {}),
    ...(input.authNodeId ? { authNodeId: input.authNodeId } : {}),
    ...(input.appSlug ? { appSlug: input.appSlug } : {}),
    renderMode: input.renderMode || "client",
    ...(input.uiPrompt ? { uiPrompt: input.uiPrompt } : {}),
    ...(isLayout ? { stackOrder: input.stackOrder ?? 0 } : input.stackOrder !== undefined ? { stackOrder: input.stackOrder } : {}),
    isWebClient: true,
    ...(mergedPathParams.length > 0 ? { pathParams: mergedPathParams } : {}),
    ...(mergedQueryParams.length > 0 ? { queryParams: mergedQueryParams } : {}),
    sections: normalizedSections,
    realtimeConnections: [],
  };
}

export interface BuildAuthInput {
  label?: string;
  description?: string;
  framework?: AuthNodeData["framework"];
  version?: AuthNodeData["version"];
  plugins?: string[];
  databaseId?: string;
  dbEngine?: string;
  dbAdapter?: AuthNodeData["dbAdapter"];
  tableMappings?: AuthNodeData["tableMappings"];
  providers?: AuthNodeData["providers"];
  redirects?: AuthNodeData["redirects"];
  organization?: AuthNodeData["organization"];
  rbac?: AuthNodeData["rbac"];
  serviceAuthStrategy?: AuthNodeData["serviceAuthStrategy"];
  trustedOrigins?: string[];
}

function resolveAuthFrameworkAndProvider(rawFramework?: string): {
  framework: (typeof AUTH_FRAMEWORK_OPTIONS)[number]["value"];
  provider: string;
} {
  const normalized = (rawFramework || "").trim().toLowerCase().replace(/[-\s]+/g, "_");
  const matched =
    AUTH_FRAMEWORK_OPTIONS.find((opt) => opt.value === normalized) ||
    AUTH_FRAMEWORK_OPTIONS.find((opt) => opt.value === DEFAULT_AUTH_FRAMEWORK) ||
    AUTH_FRAMEWORK_OPTIONS[0];
  return {
    framework: matched.value,
    provider: matched.label,
  };
}

function resolveBetterAuthVersion(
  rawVersion?: string,
): (typeof BETTER_AUTH_VERSIONS)[number]["value"] {
  const trimmed = (rawVersion || "").trim();
  const withPrefix = trimmed && !trimmed.startsWith("v") ? `v${trimmed}` : trimmed;
  const matched =
    BETTER_AUTH_VERSIONS.find((v) => v.value === withPrefix) ||
    BETTER_AUTH_VERSIONS.find((v) => v.value === DEFAULT_BETTER_AUTH_VERSION) ||
    BETTER_AUTH_VERSIONS[0];
  return matched.value;
}

export function buildAuthData(input: BuildAuthInput = {}) {
  const { framework, provider } = resolveAuthFrameworkAndProvider(input.framework);
  const version = resolveBetterAuthVersion(input.version);
  return {
    label: input.label || "Auth Service",
    description: input.description || "BetterAuth authentication & authorization server",
    framework,
    provider,
    version,
    plugins: input.plugins || ["bearer", "jwt"],
    ...(input.databaseId ? { databaseId: input.databaseId } : {}),
    ...(input.dbEngine ? { dbEngine: input.dbEngine } : {}),
    dbAdapter: input.dbAdapter || "drizzle",
    tableMappings: input.tableMappings || {},
    providers: input.providers || {
      emailPassword: {
        enabled: true,
        requireVerification: false,
        minLength: 8,
      },
      socialEnabled: false,
      oauth: [],
      magicLink: false,
      passkey: false,
      accountLinking: {
        enabled: true,
        policy: "merge" as const,
      },
    },
    session: {
      expiresInSeconds: 60 * 60 * 24 * 7,
      updateAgeSeconds: 60 * 60 * 24,
      cookieCache: {
        enabled: true,
        maxAgeSeconds: 300,
      },
      claims: [],
    },
    redirects: input.redirects || {
      signInPageUrl: "/login",
      signUpPageUrl: "/register",
      signInRedirectUrl: "/dashboard",
      signOutRedirectUrl: "/",
      unauthorizedUrl: "/unauthorized",
      callbackUrl: "/api/auth/callback",
    },
    trustedOrigins: input.trustedOrigins || ["http://localhost:3000"],
    organization: input.organization || {
      enabled: false,
      roles: ["owner", "admin", "member"],
      teams: false,
      multiOrg: true,
      invitations: true,
    },
    rbac: input.rbac || {
      roles: ["user", "admin"],
      defaultRole: "user",
      adminRoles: ["admin"],
    },
    serviceAuthStrategy: input.serviceAuthStrategy || "auto",
    envVars: getDefaultNodeEnvVars("auth"),
  };
}

export function buildPaymentsData(input: {
  label?: string;
  description?: string;
  provider?: string;
  version?: string;
  integrationMode?: "better_auth_plugin" | "standalone_sdk";
  successUrl?: string;
  gracePeriodDays?: number;
  capabilities?: {
    portal?: boolean;
    subscriptionManagement?: boolean;
    discounts?: boolean;
    transactions?: boolean;
    licenses?: boolean;
    credits?: boolean;
    meters?: boolean;
  };
  creditsConfig?: {
    unitLabel?: string;
    autoGrantOnRenewal?: boolean;
  };
  meters?: Array<{
    id?: string;
    name: string;
    eventName: string;
    aggregation?: "count" | "sum" | "max";
    unitLabel?: string;
  }>;
  plans?: Array<{
    id?: string;
    name: string;
    price: string;
    billingType?: "recurring" | "onetime";
    interval?: "monthly" | "quarterly" | "semiannual" | "yearly" | "once";
    creemProductId?: string;
    trialDays?: number;
    creditsGranted?: number;
    seatBased?: boolean;
    features?: string[];
  }>;
  discounts?: Array<{
    id?: string;
    name: string;
    code: string;
    type: "percentage" | "fixed";
    percentage?: number;
    amount?: number;
    currency?: string;
    duration?: "forever" | "once" | "repeating";
    durationInMonths?: number;
    maxRedemptions?: number;
    expiryDate?: string;
    appliesToProducts?: string[];
  }>;
} = {}) {
  return {
    label: input.label || "Payments Service",
    description: input.description || "Creem.io subscription billing & checkout plugin",
    provider: input.provider || DEFAULT_PAYMENT_PROVIDER,
    version: input.version || DEFAULT_CREEM_VERSION,
    integrationMode: input.integrationMode || ("better_auth_plugin" as const),
    successUrl: input.successUrl || "/billing/success",
    gracePeriodDays: input.gracePeriodDays ?? 3,
    capabilities: {
      portal: true,
      subscriptionManagement: true,
      transactions: true,
      discounts: false,
      licenses: false,
      credits: false,
      meters: false,
      ...(input.capabilities || {}),
    },
    ...(input.creditsConfig ? { creditsConfig: input.creditsConfig } : {}),
    ...(input.meters && input.meters.length > 0
      ? {
          meters: input.meters.map((m, i) => ({
            id: m.id || `meter-${i + 1}`,
            name: m.name,
            eventName: m.eventName,
            aggregation: m.aggregation || ("count" as const),
            unitLabel: m.unitLabel || "units",
          })),
        }
      : {}),
    plans:
      input.plans && input.plans.length > 0
        ? input.plans.map((p, i) => ({
            id: p.id || `plan-${i + 1}`,
            name: p.name,
            price: p.price,
            billingType: p.billingType || (p.interval === "once" ? ("onetime" as const) : ("recurring" as const)),
            interval: p.interval || (p.billingType === "onetime" ? ("once" as const) : ("monthly" as const)),
            ...(p.creemProductId ? { creemProductId: p.creemProductId } : {}),
            ...(p.trialDays !== undefined ? { trialDays: p.trialDays } : {}),
            ...(p.creditsGranted !== undefined ? { creditsGranted: p.creditsGranted } : {}),
            ...(p.seatBased !== undefined ? { seatBased: p.seatBased } : {}),
            ...(p.features ? { features: p.features } : {}),
          }))
        : [
            { id: "plan-free", name: "Free Tier", price: "$0", billingType: "recurring" as const, interval: "monthly" as const },
            { id: "plan-pro", name: "Pro Plan", price: "$29", billingType: "recurring" as const, interval: "monthly" as const },
          ],
    ...(input.discounts && input.discounts.length > 0
      ? {
          discounts: input.discounts.map((d, i) => ({
            id: d.id || `disc-${i + 1}`,
            name: d.name,
            code: d.code,
            type: d.type,
            ...(d.percentage !== undefined ? { percentage: d.percentage } : {}),
            ...(d.amount !== undefined ? { amount: d.amount } : {}),
            ...(d.currency ? { currency: d.currency } : {}),
            duration: d.duration || ("once" as const),
            ...(d.durationInMonths !== undefined ? { durationInMonths: d.durationInMonths } : {}),
            ...(d.maxRedemptions !== undefined ? { maxRedemptions: d.maxRedemptions } : {}),
            ...(d.expiryDate ? { expiryDate: d.expiryDate } : {}),
            ...(d.appliesToProducts ? { appliesToProducts: d.appliesToProducts } : {}),
          })),
        }
      : {}),
    apiKeyEnv: "CREEM_API_KEY",
    webhookSecretEnv: "CREEM_WEBHOOK_SECRET",
    testModeEnv: "CREEM_TEST_MODE",
    envVars: getDefaultNodeEnvVars("payments"),
  };
}

export function buildEmailData(input: {
  label?: string;
  description?: string;
  provider?: string;
  version?: string;
  defaultFromEmail?: string;
  replyTo?: string;
  receivingDomain?: string;
  addresses?: string[];
  capabilities?: {
    transactional?: boolean;
    batch?: boolean;
    reactEmail?: boolean;
    webhooks?: boolean;
    receiving?: boolean;
    mailbox?: boolean;
    attachments?: boolean;
    domains?: boolean;
  };
  authFlows?: {
    verification?: boolean;
    passwordReset?: boolean;
    magicLink?: boolean;
    orgInvitation?: boolean;
  };
  templates?: Array<{
    id?: string;
    name: string;
    to?: string;
    cc?: string;
    bcc?: string;
    replyTo?: string;
    from?: string;
    subject: string;
    mode?: "html" | "react";
    html?: string;
    text?: string;
  }>;
} = {}) {
  const provider = input.provider || DEFAULT_EMAIL_PROVIDER;
  return {
    label: input.label || "Email",
    description:
      input.description ||
      "Transactional, inbound receiving & mailbox delivery service",
    provider,
    version: input.version || DEFAULT_RESEND_VERSION,
    apiKeyEnv: "RESEND_API_KEY",
    fromEmailEnv: "EMAIL_FROM",
    webhookSecretEnv: "RESEND_WEBHOOK_SECRET",
    receivingDomainEnv: "RESEND_RECEIVING_DOMAIN",
    defaultFromEmail: input.defaultFromEmail || "Acme <onboarding@resend.dev>",
    ...(input.replyTo ? { replyTo: input.replyTo } : {}),
    capabilities: {
      transactional: true,
      batch: true,
      reactEmail: false,
      webhooks: true,
      receiving: true,
      mailbox: true,
      attachments: true,
      domains: false,
      ...(input.capabilities || {}),
    },
    authFlows: {
      verification: true,
      passwordReset: true,
      magicLink: true,
      orgInvitation: true,
      ...(input.authFlows || {}),
    },
    mailboxConfig: {
      receivingDomain: input.receivingDomain || "inbox.resend.app",
      receivingDomainEnv: "RESEND_RECEIVING_DOMAIN",
      addresses: input.addresses || ["support@", "hello@"],
      allowCatchAll: true,
      autoSyncOnList: false,
      archiveAttachmentsToStorage: false,
      threadingMode: "message_id" as const,
      generateInboxUi: true,
    },
    templates:
      input.templates && input.templates.length > 0
        ? input.templates.map((t, i) => ({
            id: t.id || `tpl-${i + 1}`,
            name: t.name,
            ...(t.to ? { to: t.to } : {}),
            ...(t.cc ? { cc: t.cc } : {}),
            ...(t.bcc ? { bcc: t.bcc } : {}),
            ...(t.replyTo ? { replyTo: t.replyTo } : {}),
            ...(t.from ? { from: t.from } : {}),
            subject: t.subject,
            mode: t.mode || ("html" as const),
            ...(t.html ? { html: t.html } : {}),
            ...(t.text ? { text: t.text } : {}),
            variables: extractEmailTemplateVariables(t),
          }))
        : [
            {
              id: "tpl-welcome",
              name: "welcome",
              to: "{{email}}",
              subject: "Welcome to {{appName}}",
              mode: "html" as const,
              html: "<h1>Welcome, {{name}}!</h1><p>Thanks for joining us.</p>",
              text: "Welcome, {{name}}! Thanks for joining us.",
              variables: [
                { name: "email", type: "string" as const, required: true },
                { name: "appName", type: "string" as const, required: true, defaultValue: "Acme" },
                { name: "name", type: "string" as const, required: true },
              ],
            },
            {
              id: "tpl-notification",
              name: "notification",
              to: "{{email}}",
              subject: "{{title}}",
              mode: "html" as const,
              html: "<p>{{message}}</p>",
              text: "{{message}}",
              variables: [
                { name: "email", type: "string" as const, required: true },
                { name: "title", type: "string" as const, required: true },
                { name: "message", type: "string" as const, required: true },
              ],
            },
          ],
    webhookEvents: [
      "email.received",
      "email.sent",
      "email.delivered",
      "email.bounced",
      "email.complained",
    ],
    envVars: getDefaultNodeEnvVars("email"),
  };
}

export function buildPageRefData(input: {
  label?: string;
  targetPageId: string;
  targetPageLabel?: string;
  targetPageSlug?: string;
  targetPageType?: string;
  description?: string;
}) {
  return {
    label: input.label || input.targetPageLabel || "Page Ref",
    ...(input.description ? { description: input.description } : {}),
    pageRefId: input.targetPageId,
    targetPageId: input.targetPageId,
    ...(input.targetPageLabel ? { targetPageLabel: input.targetPageLabel } : {}),
    ...(input.targetPageSlug ? { targetPageSlug: input.targetPageSlug } : {}),
    ...(input.targetPageType ? { targetPageType: input.targetPageType } : {}),
  };
}

export function buildStateStoreData(input: {
  label?: string;
  storeName: string;
  targetWebAppId?: string;
  targetPageId?: string;
  description?: string;
  fields?: Array<{
    id?: string;
    name: string;
    type: string;
    isArray?: boolean;
    required?: boolean;
    defaultValue?: unknown;
    description?: string;
    customTypeId?: string;
    customTypeGroupId?: string;
    customReducerCode?: string;
    reducerActions?: string[];
    reducerInputFields?: Array<{ name: string; type: string; required?: boolean }>;
    packageImports?: TransformerPackageImport[];
    typeImports?: ReducerTypeImport[];
  }>;
  actions?: Array<{
    id?: string;
    name: string;
    targetFieldId?: string;
    targetFieldName?: string;
    actionType:
      | "set"
      | "append"
      | "prepend"
      | "pop"
      | "remove"
      | "toggle"
      | "increment"
      | "decrement"
      | "update"
      | "reset"
      | "populate"
      | "custom"
      | "mutate";
    code?: string;
    description?: string;
  }>;
}) {
  const fields = (input.fields || []).map((f) => ({
    id: f.id || generateCanvasId("field"),
    name: f.name,
    type: f.type || "string",
    isArray: f.isArray ?? f.type.endsWith("[]"),
    required: f.required,
    defaultValue: f.defaultValue,
    description: f.description,
    reducer: `${f.name}_reducer`,
    actions: f.isArray || f.type.endsWith("[]") ? ["set", "append", "remove", "reset"] : ["set", "reset"],
    ...(f.customTypeId ? { customTypeId: f.customTypeId } : {}),
    ...(f.customTypeGroupId ? { customTypeGroupId: f.customTypeGroupId } : {}),
    ...(f.customReducerCode !== undefined ? { customReducerCode: f.customReducerCode } : {}),
    ...(Array.isArray(f.reducerActions) ? { reducerActions: f.reducerActions } : {}),
    ...(Array.isArray(f.reducerInputFields) ? { reducerInputFields: f.reducerInputFields } : {}),
    ...(Array.isArray(f.packageImports) ? { packageImports: f.packageImports } : {}),
    ...(Array.isArray(f.typeImports) ? { typeImports: f.typeImports } : {}),
  }));

  const actions = (input.actions || []).map((a) => {
    const matchedField =
      fields.find((f) => f.id === a.targetFieldId) ||
      fields.find((f) => f.name === a.targetFieldName);
    return {
      id: a.id || generateCanvasId("sact"),
      name: a.name,
      ...(matchedField?.id || a.targetFieldId ? { targetFieldId: matchedField?.id || a.targetFieldId } : {}),
      ...(matchedField?.name || a.targetFieldName ? { targetFieldName: matchedField?.name || a.targetFieldName } : {}),
      actionType: a.actionType,
      ...(a.code ? { code: a.code } : {}),
      ...(a.description ? { description: a.description } : {}),
    };
  });

  return {
    label: input.label || input.storeName || "State Store",
    storeName: input.storeName,
    ...(input.description ? { description: input.description } : {}),
    ...(input.targetWebAppId ? { targetWebAppId: input.targetWebAppId } : {}),
    ...(input.targetPageId ? { targetPageId: input.targetPageId } : {}),
    fields,
    actions,
  };
}

export function buildBrowserStorageData(input: {
  label?: string;
  storageName?: string;
  storageEngine?: "localStorage" | "sessionStorage";
  namespace?: string;
  description?: string;
  targetWebAppId?: string;
  targetPageId?: string;
  targetPageIds?: string[];
  keys?: Array<{
    id?: string;
    name: string;
    type: "string" | "number" | "boolean" | "object" | "array";
    defaultValue?: string | number | boolean;
    description?: string;
  }>;
}) {
  return {
    label: input.label || input.storageName || "Browser Storage",
    storageName: input.storageName || input.label || "appStorage",
    ...(input.description ? { description: input.description } : {}),
    storageEngine: input.storageEngine || ("localStorage" as const),
    ...(input.namespace ? { namespace: input.namespace } : {}),
    ...(input.targetWebAppId ? { targetWebAppId: input.targetWebAppId } : {}),
    ...(input.targetPageId ? { targetPageId: input.targetPageId } : {}),
    ...(input.targetPageIds ? { targetPageIds: input.targetPageIds } : {}),
    keys: (input.keys || []).map((k) => ({
      id: k.id || generateCanvasId("bkey"),
      name: k.name,
      type: k.type || ("string" as const),
      ...(k.defaultValue !== undefined ? { defaultValue: k.defaultValue } : {}),
      ...(k.description ? { description: k.description } : {}),
    })),
  };
}

export function buildHookItem(input: {
  id?: string;
  name: string;
  hookType?:
    | "useState"
    | "useReducer"
    | "useActionState"
    | "useOptimistic"
    | "useContext"
    | "useRef"
    | "useImperativeHandle"
    | "useEffect"
    | "useLayoutEffect"
    | "useInsertionEffect"
    | "useMemo"
    | "useCallback"
    | "useTransition"
    | "useDeferredValue"
    | "useId"
    | "useSyncExternalStore"
    | "useDebugValue"
    | "useFormStatus"
    | "use"
    | "custom";
  shareMode?: "inline" | "provider" | "custom-hook";
  description?: string;
  valueType?: string;
  setterName?: string;
  initialValue?: string;
  deps?: string[];
  providerName?: string;
  actions?: Array<{ id?: string; name: string; payloadType?: string; description?: string }>;
  inputParams?: Array<{ id?: string; name: string; type: string; required?: boolean; defaultValue?: string; description?: string }>;
  returnSchema?: Array<{ id?: string; name: string; type: string; required?: boolean; description?: string }>;
  logicMode?: "natural_language" | "code";
  prompt?: string;
  code?: string;
  targetEndpointId?: string;
  targetEventId?: string;
}) {
  return {
    id: input.id || generateCanvasId("hook"),
    name: input.name,
    hookType: input.hookType || ("custom" as const),
    ...(input.shareMode ? { shareMode: input.shareMode } : {}),
    ...(input.description ? { description: input.description } : {}),
    ...(input.valueType ? { valueType: input.valueType } : {}),
    ...(input.setterName ? { setterName: input.setterName } : {}),
    ...(input.initialValue !== undefined ? { initialValue: input.initialValue } : {}),
    ...(input.deps ? { deps: input.deps } : {}),
    ...(input.providerName ? { providerName: input.providerName } : {}),
    ...(input.actions
      ? {
          actions: input.actions.map((a) => ({
            id: a.id || generateCanvasId("hact"),
            name: a.name,
            ...(a.payloadType ? { payloadType: a.payloadType } : {}),
            ...(a.description ? { description: a.description } : {}),
          })),
        }
      : {}),
    ...(input.inputParams
      ? {
          inputParams: input.inputParams.map((p) => ({
            id: p.id || generateCanvasId("hparam"),
            name: p.name,
            type: p.type,
            required: p.required ?? true,
            ...(p.defaultValue !== undefined ? { defaultValue: p.defaultValue } : {}),
            ...(p.description ? { description: p.description } : {}),
          })),
        }
      : {}),
    ...(input.returnSchema
      ? {
          returnSchema: input.returnSchema.map((r) => ({
            id: r.id || generateCanvasId("hret"),
            name: r.name,
            type: r.type,
            required: r.required ?? true,
            ...(r.description ? { description: r.description } : {}),
          })),
        }
      : {}),
    ...(input.logicMode ? { logicMode: input.logicMode } : {}),
    ...(input.prompt ? { prompt: input.prompt } : {}),
    ...(input.code ? { code: input.code } : {}),
    ...(input.targetEndpointId ? { targetEndpointId: input.targetEndpointId } : {}),
    ...(input.targetEventId ? { targetEventId: input.targetEventId } : {}),
  };
}

export function buildHookData(input: {
  label?: string;
  scope?: "app" | "zone";
  targetWebAppId?: string;
  zoneId?: string;
  description?: string;
  hooks?: Array<Parameters<typeof buildHookItem>[0]>;
}) {
  const scope = input.scope || ("zone" as const);
  const defaultLabel = scope === "app" ? "App Hooks" : "Zone Hooks";
  return {
    label: input.label || defaultLabel,
    scope,
    ...(input.description ? { description: input.description } : {}),
    ...(input.targetWebAppId ? { targetWebAppId: input.targetWebAppId } : {}),
    ...(scope === "zone" && input.zoneId ? { zoneId: input.zoneId } : {}),
    reactHooks: (input.hooks || []).map(buildHookItem),
  };
}

export interface PlannedBetterAuthEntity {
  key: string;
  entityId: string;
  tableName: string;
  description: string;
  columns: ReturnType<typeof resolveBetterAuthTableColumns>;
  indexes: Array<{ name: string; columns: string; isUnique?: boolean }>;
  isExisting: boolean;
}

export interface PlannedBetterAuthForeignKey {
  sourceEntityId: string;
  targetEntityId: string;
  sourceColIdx: number;
  targetColIdx: number;
  sourceTable: string;
  targetTable: string;
  columnName: string;
}

/**
 * Canonical BetterAuth SchemaView table, index, and foreign-key planner powered
 * by `BETTER_AUTH_TABLE_DEFINITIONS` and `resolveBetterAuthTableColumns`.
 */
export function planBetterAuthSchemaTables(input: {
  databaseId: string;
  dbEngine?: string;
  existingEntities?: readonly NodeLike[];
  existingTableMappings?: Record<string, string | undefined>;
  isOrgEnabled?: boolean;
  teamsEnabled?: boolean;
  enabledPlugins?: string[];
  providers?: AuthNodeData["providers"];
}): {
  tableMappings: Record<string, string>;
  entities: PlannedBetterAuthEntity[];
  foreignKeys: PlannedBetterAuthForeignKey[];
} {
  const existingEntities = (input.existingEntities || []).filter((n) => n.type === "entity");
  const tableMappings: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.existingTableMappings || {})) {
    if (v) tableMappings[k] = v;
  }

  const targetDefs = BETTER_AUTH_TABLE_DEFINITIONS.filter((def) =>
    isBetterAuthTableRequired(def, {
      isOrgEnabled: input.isOrgEnabled ?? false,
      teamsEnabled: input.teamsEnabled,
      enabledPlugins: input.enabledPlugins || [],
      tableMappings,
      providers: input.providers,
    }),
  );

  const entities: PlannedBetterAuthEntity[] = [];
  const entityByTableName = new Map<string, PlannedBetterAuthEntity>();

  for (const def of targetDefs) {
    const mappedId = tableMappings[def.key];
    const match = mappedId
      ? existingEntities.find((e) => e.id === mappedId)
      : existingEntities.find((e) => {
          const tbl = String(e.data?.tableName || "").toLowerCase();
          const lbl = toFolderName(String(e.data?.label || "")).toLowerCase();
          const defLower = def.name.toLowerCase();
          return tbl === defLower || lbl === defLower || lbl === toFolderName(def.name).toLowerCase();
        });

    const entityId = match?.id || generateCanvasId("entity");
    tableMappings[def.key] = entityId;

    const canonicalCols = resolveBetterAuthTableColumns(def.defaultColumns, input.dbEngine);
    // Canonical BetterAuth table schemas are fixed and read-only; do not allow custom column overrides.
    const fixedCols = [...canonicalCols];
    const fixedIndexes = (def.defaultIndexes || []).map((idx) => ({ ...idx }));

    const planned: PlannedBetterAuthEntity = {
      key: def.key,
      entityId,
      tableName: def.name,
      description: def.description,
      columns: fixedCols,
      indexes: fixedIndexes,
      isExisting: Boolean(match),
    };
    entities.push(planned);
    entityByTableName.set(def.name.toLowerCase(), planned);
  }

  const foreignKeys: PlannedBetterAuthForeignKey[] = [];
  for (const ent of entities) {
    ent.columns.forEach((col, colIdx) => {
      if (!col.isForeignKey || !col.references?.table) return;
      const targetRef = entityByTableName.get(col.references.table.toLowerCase());
      if (!targetRef || targetRef.entityId === ent.entityId) return;
      const sourceColIdx = Math.max(
        0,
        targetRef.columns.findIndex(
          (c) =>
            c.name.toLowerCase() === (col.references?.column || "id").toLowerCase() ||
            Boolean(c.isPrimaryKey),
        ),
      );
      foreignKeys.push({
        sourceEntityId: targetRef.entityId,
        targetEntityId: ent.entityId,
        sourceColIdx,
        targetColIdx: colIdx,
        sourceTable: targetRef.tableName,
        targetTable: ent.tableName,
        columnName: col.name,
      });
    });
  }

  return { tableMappings, entities, foreignKeys };
}

export interface DesignWebAppPageSpec {
  route: string;
  label?: string;
  description?: string;
  zoneId?: string;
  accessType?: "public" | "private" | "role-gated" | "payment-gated" | "org-gated";
  allowedRoles?: string[];
  allowedOrgRoles?: string[];
  requiredPlans?: string[];
  renderMode?: "server" | "client";
  uiPrompt?: string;
  pathParams?: WebPageParamInput[];
  queryParams?: WebPageParamInput[];
}

export interface PlanWebAppAndPagesInput {
  appName: string;
  description?: string;
  appSlug?: string;
  port?: number | string;
  securityPosture?: "public" | "protected" | "hybrid";
  protectionMode?: "middleware" | "server-guard";
  defaultLoginRoute?: string;
  defaultRegisterRoute?: string;
  redirects?: AuthNodeData["redirects"];
  authNodeId?: string;
  includeZoneLayouts?: boolean;
  zones?: BuildWebAppZoneInput[];
  pages: DesignWebAppPageSpec[];
  existingNodes?: readonly NodeLike[];
}

export interface PlannedWebPageEntry {
  zoneId: string;
  zoneHandleId: string;
  data: ReturnType<typeof buildWebPageData>;
}

/**
 * Deterministically plans a Next.js WebApp node, its routing/security zones,
 * zone layouts, and normalized WebPage definitions with zero dangling login redirects.
 */
export function planWebAppAndPagesBundle(input: PlanWebAppAndPagesInput): {
  securityPosture: "public" | "protected" | "hybrid";
  webAppData: ReturnType<typeof buildWebAppData>;
  pages: PlannedWebPageEntry[];
} {
  const protectionMode = input.protectionMode || "middleware";
  const loginRoute = normalizePageRoute(
    input.redirects?.signInPageUrl || input.defaultLoginRoute || "/login",
  );
  const registerRoute = normalizePageRoute(
    input.redirects?.signUpPageUrl || input.defaultRegisterRoute || "/register",
  );
  const signInRedirectRoute = input.redirects?.signInRedirectUrl
    ? normalizePageRoute(input.redirects.signInRedirectUrl)
    : undefined;
  const signUpRedirectRoute = input.redirects?.signUpRedirectUrl
    ? normalizePageRoute(input.redirects.signUpRedirectUrl)
    : undefined;
  const signOutRedirectRoute = input.redirects?.signOutRedirectUrl
    ? normalizePageRoute(input.redirects.signOutRedirectUrl)
    : undefined;
  const explicitUnauthorizedRoute = input.redirects?.unauthorizedUrl
    ? normalizePageRoute(input.redirects.unauthorizedUrl)
    : undefined;
  const explicitPricingRoute = input.redirects?.pricingUrl
    ? normalizePageRoute(input.redirects.pricingUrl)
    : undefined;

  const rawPages = input.pages.length > 0
    ? input.pages
    : [{ route: "/", label: "Landing", accessType: "public" as const }];

  const hasProtectedPages = rawPages.some(
    (p) => p.accessType !== undefined && p.accessType !== "public",
  );
  const hasPublicPages = rawPages.some(
    (p) => p.accessType === undefined || p.accessType === "public",
  );

  const securityPosture: "public" | "protected" | "hybrid" =
    input.securityPosture ||
    (hasProtectedPages && hasPublicPages
      ? "hybrid"
      : hasProtectedPages || Boolean(input.authNodeId)
        ? "protected"
        : "public");

  const dedupedPages: DesignWebAppPageSpec[] = [];
  const seenRoutes = new Set<string>();
  for (const page of rawPages) {
    const normalizedRoute = normalizePageRoute(page.route || "/");
    if (seenRoutes.has(normalizedRoute)) continue;
    seenRoutes.add(normalizedRoute);
    dedupedPages.push({
      ...page,
      route: normalizedRoute,
      accessType:
        securityPosture === "public" ? "public" : (page.accessType || "public"),
    });
  }

  // Every WebApp includes default `/` (landing) and `/not-found` (404) public pages
  if (!seenRoutes.has("/")) {
    seenRoutes.add("/");
    dedupedPages.unshift({
      route: "/",
      label: "Landing",
      accessType: "public",
      zoneId: "public",
      description: "Default landing page",
    });
  }
  if (!seenRoutes.has("/not-found")) {
    seenRoutes.add("/not-found");
    dedupedPages.push({
      route: "/not-found",
      label: "/not-found",
      accessType: "public",
      zoneId: "public",
      description: "Default 404 not found page",
    });
  }

  // Protected/hybrid BetterAuth apps ensure both Sign In (/login), Sign Up (/register),
  // and configured auth redirect target pages exist so no redirect dangles.
  const hasRoleOrOrgPages = dedupedPages.some(
    (p) => p.accessType === "role-gated" || p.accessType === "org-gated",
  );
  const hasPaymentPages = dedupedPages.some(
    (p) => p.accessType === "payment-gated",
  );
  const effectiveUnauthorizedRoute =
    explicitUnauthorizedRoute || (hasRoleOrOrgPages ? "/unauthorized" : undefined);
  const effectivePricingRoute =
    explicitPricingRoute || (hasPaymentPages ? "/pricing" : undefined);

  if (securityPosture !== "public") {
    if (!seenRoutes.has(loginRoute)) {
      seenRoutes.add(loginRoute);
      dedupedPages.push({
        route: loginRoute,
        label: "Sign In",
        accessType: "public",
        zoneId: "public",
        description: "BetterAuth sign-in page",
      });
    }
    if (!seenRoutes.has(registerRoute) && !seenRoutes.has("/signup")) {
      seenRoutes.add(registerRoute);
      dedupedPages.push({
        route: registerRoute,
        label: "Sign Up",
        accessType: "public",
        zoneId: "public",
        description: "BetterAuth registration page",
      });
    }
    if (signInRedirectRoute && !seenRoutes.has(signInRedirectRoute)) {
      seenRoutes.add(signInRedirectRoute);
      dedupedPages.push({
        route: signInRedirectRoute,
        label: "Dashboard",
        accessType: "private",
        zoneId: "private",
        description: "Post sign-in destination",
      });
    }
    if (signUpRedirectRoute && !seenRoutes.has(signUpRedirectRoute)) {
      seenRoutes.add(signUpRedirectRoute);
      dedupedPages.push({
        route: signUpRedirectRoute,
        label: "Onboarding",
        accessType: "private",
        zoneId: "private",
        description: "Post sign-up onboarding page",
      });
    }
    if (signOutRedirectRoute && !seenRoutes.has(signOutRedirectRoute)) {
      seenRoutes.add(signOutRedirectRoute);
      dedupedPages.push({
        route: signOutRedirectRoute,
        label: "Signed Out",
        accessType: "public",
        zoneId: "public",
        description: "Post sign-out destination",
      });
    }
    if (effectiveUnauthorizedRoute && !seenRoutes.has(effectiveUnauthorizedRoute)) {
      seenRoutes.add(effectiveUnauthorizedRoute);
      dedupedPages.push({
        route: effectiveUnauthorizedRoute,
        label: "Unauthorized",
        accessType: "public",
        zoneId: "public",
        description: "403 Forbidden / Unauthorized access page",
      });
    }
    if (effectivePricingRoute && !seenRoutes.has(effectivePricingRoute)) {
      seenRoutes.add(effectivePricingRoute);
      dedupedPages.push({
        route: effectivePricingRoute,
        label: "Pricing",
        accessType: "public",
        zoneId: "public",
        description: "Subscription plans & upgrade page",
      });
    }
  }

  const defaultZoneForAccess = (
    access: DesignWebAppPageSpec["accessType"],
  ): string => {
    switch (access) {
      case "role-gated":
        return "roles";
      case "org-gated":
        return "org";
      case "payment-gated":
        return "billing";
      case "private":
        return "private";
      default:
        return "public";
    }
  };

  let zoneInputs: BuildWebAppZoneInput[];
  if (input.zones && input.zones.length > 0) {
    zoneInputs = input.zones;
  } else if (securityPosture === "public") {
    zoneInputs = [
      {
        id: "public",
        name: "Public Routes",
        handleId: "public-in",
        accessType: "public",
      },
    ];
  } else {
    const zoneMap = new Map<string, BuildWebAppZoneInput>();
    zoneMap.set("public", {
      id: "public",
      name: "Public Routes",
      handleId: "public-in",
      accessType: "public",
    });

    const addProtectedZone = (
      id: string,
      name: string,
      opts?: {
        parentId?: string;
        allowedRoles?: string[];
        allowedOrgRoles?: string[];
        requiredPlans?: string[];
      },
    ) => {
      if (zoneMap.has(id)) {
        const existingZone = zoneMap.get(id)!;
        if (opts?.allowedRoles?.length) {
          existingZone.allowedRoles = Array.from(
            new Set([...(existingZone.allowedRoles || []), ...opts.allowedRoles]),
          );
        }
        if (opts?.allowedOrgRoles?.length) {
          existingZone.allowedOrgRoles = Array.from(
            new Set([...(existingZone.allowedOrgRoles || []), ...opts.allowedOrgRoles]),
          );
        }
        if (opts?.requiredPlans?.length) {
          existingZone.requiredPlans = Array.from(
            new Set([...(existingZone.requiredPlans || []), ...opts.requiredPlans]),
          );
        }
        return;
      }
      const zoneRedirects: Record<string, string> = { unauthenticated: loginRoute };
      if ((id === "roles" || id === "org") && effectiveUnauthorizedRoute) {
        zoneRedirects.forbidden = effectiveUnauthorizedRoute;
      }
      if (id === "billing" && effectivePricingRoute) {
        zoneRedirects.payment_required = effectivePricingRoute;
      }
      zoneMap.set(id, {
        id,
        name,
        ...(opts?.parentId ? { parentId: opts.parentId } : {}),
        handleId: getWebAppZoneHandleId(id),
        accessType: "protected",
        protectionMode,
        ...(opts?.allowedRoles?.length ? { allowedRoles: opts.allowedRoles } : {}),
        ...(opts?.allowedOrgRoles?.length ? { allowedOrgRoles: opts.allowedOrgRoles } : {}),
        ...(opts?.requiredPlans?.length ? { requiredPlans: opts.requiredPlans } : {}),
        rule: {
          id: `rule-${id}`,
          scope: "zone",
          redirects: zoneRedirects,
        },
      });
    };

    for (const page of dedupedPages) {
      if (page.accessType === "public" && !page.zoneId) continue;
      const zId = page.zoneId || defaultZoneForAccess(page.accessType);
      if (zId === "public") continue;
      const isNestedSubZone = zId === "roles" || zId === "org" || zId === "billing";
      if (isNestedSubZone && !zoneMap.has("private")) {
        addProtectedZone("private", "Protected Routes");
      }
      const zName =
        zId === "roles"
          ? "Role-Gated Routes"
          : zId === "org"
            ? "Organization Routes"
            : zId === "billing"
              ? "Paid Plan Routes"
              : "Protected Routes";
      addProtectedZone(zId, zName, {
        parentId: isNestedSubZone ? "private" : undefined,
        allowedRoles: page.allowedRoles,
        allowedOrgRoles: page.allowedOrgRoles,
        requiredPlans: page.requiredPlans,
      });
    }

    if (zoneMap.size === 1) {
      addProtectedZone("private", "Protected Routes");
    }
    zoneInputs = Array.from(zoneMap.values());
  }

  const webAppData = buildWebAppData({
    label: input.appName,
    description: input.description,
    appSlug: input.appSlug,
    port: input.port,
    authNodeId: securityPosture === "public" ? undefined : input.authNodeId,
    authMode:
      securityPosture === "public"
        ? "none"
        : input.authNodeId
          ? "better_auth"
          : "connected_auth_node",
    defaultLoginRoute: loginRoute,
    skipDefaultPages: true,
    zones: zoneInputs,
    existingNodes: input.existingNodes,
  });

  const validZoneIds = new Set(webAppData.zones.map((z) => z.id));
  const shouldIncludeLayouts =
    input.includeZoneLayouts ?? dedupedPages.length >= 2;
  const pagesByZone = new Map<string, DesignWebAppPageSpec[]>();

  for (const page of dedupedPages) {
    const requestedZone = page.zoneId || defaultZoneForAccess(page.accessType);
    const resolvedZoneId = validZoneIds.has(requestedZone)
      ? requestedZone
      : page.accessType && page.accessType !== "public"
        ? webAppData.zones.find((z) => z.accessType === "protected")?.id || "public"
        : "public";
    const list = pagesByZone.get(resolvedZoneId) || [];
    list.push(page);
    pagesByZone.set(resolvedZoneId, list);
  }

  const plannedPages: PlannedWebPageEntry[] = [];
  for (const zone of webAppData.zones) {
    const zonePages = pagesByZone.get(zone.id) || [];
    if (zonePages.length === 0) continue;

    const zoneHandleId = zone.handleId || getWebAppZoneHandleId(zone.id);
    let stackOrder = 0;

    if (shouldIncludeLayouts) {
      zone.hasLayout = true;
      const layoutNavItems = zonePages
        .filter((p) => !p.route.includes("[") && p.route !== "/not-found")
        .map((p, idx) => ({
          id: `nav-${idx + 1}`,
          name: p.label || p.route,
          link: p.route,
        }));
      plannedPages.push({
        zoneId: zone.id,
        zoneHandleId,
        data: buildWebPageData({
          label: "layout",
          isLayout: true,
          zoneId: zone.id,
          accessType: zone.accessType === "protected" ? "private" : "public",
          requireAuth: zone.accessType === "protected",
          authNodeId: securityPosture === "public" ? undefined : input.authNodeId,
          appSlug: webAppData.appSlug,
          layoutSidebarInitialized: zone.accessType === "protected",
          layoutTopbarInitialized: zone.accessType !== "protected",
          layoutTitle: zone.name,
          layoutNavItems,
          stackOrder: stackOrder++,
        }),
      });
    }

    for (const p of zonePages) {
      const accessType =
        securityPosture === "public" ? "public" : p.accessType || "public";
      plannedPages.push({
        zoneId: zone.id,
        zoneHandleId,
        data: buildWebPageData({
          label: p.route || p.label || "/",
          route: p.route,
          description: p.description,
          zoneId: zone.id,
          accessType,
          requireAuth: accessType !== "public",
          allowedRoles: p.allowedRoles,
          allowedOrgRoles: p.allowedOrgRoles,
          requiredPlans: p.requiredPlans,
          authNodeId:
            accessType !== "public" && securityPosture !== "public"
              ? input.authNodeId
              : undefined,
          appSlug: webAppData.appSlug,
          renderMode: p.renderMode,
          uiPrompt: p.uiPrompt,
          pathParams: p.pathParams,
          queryParams: p.queryParams,
          stackOrder: stackOrder++,
        }),
      });
    }
  }

  return {
    securityPosture,
    webAppData,
    pages: plannedPages,
  };
}
