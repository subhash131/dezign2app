import {
  parsePageRoute,
  type ConditionNode,
  type ConditionPrimitive,
  type WebAppZone,
} from "@workspace/canvas";
import type { BackendEdge, BackendNode } from "@/types/canvas";

export type PageAccessLevel =
  | "public"
  | "private"
  | "role-gated"
  | "org-gated"
  | "payment-gated";

export const PAGE_ACCESS_OPTIONS: ReadonlyArray<{
  value: PageAccessLevel;
  label: string;
}> = [
    { value: "public", label: "public" },
    { value: "private", label: "private (auth)" },
    { value: "role-gated", label: "role-gated" },
    { value: "org-gated", label: "org-gated" },
    { value: "payment-gated", label: "payment-gated" },
  ];

export interface PageRequirementSpec {
  id: string;
  route: string;
  name: string;
  access: PageAccessLevel[];
  roleTargets: string[];
  orgRoleTargets: string[];
  planTargets: string[];
  features: string[];
}

export interface ParsedRequirementsModel {
  pages: PageRequirementSpec[];
  clients: ExternalClientSpec[];
  webhooks: WebhookConsumerSpec[];
  nonFunctional: string[];
}

// ─── External Clients ────────────────────────────────────────────────────────

export type ExternalClientType =
  | "cli"
  | "sdk"
  | "desktop"
  | "extension"
  | "iot"
  | "other";

export const EXTERNAL_CLIENT_OPTIONS: ReadonlyArray<{
  value: ExternalClientType;
  label: string;
  icon: string;
}> = [
    { value: "cli", label: "CLI Tool", icon: "⌨️" },
    { value: "sdk", label: "SDK / Library", icon: "📦" },
    { value: "desktop", label: "Desktop App", icon: "🖥️" },
    { value: "extension", label: "Browser Extension", icon: "🧩" },
    { value: "iot", label: "IoT / Device", icon: "📡" },
    { value: "other", label: "Other", icon: "🔌" },
  ];

export interface ExternalClientSpec {
  id: string;
  clientType: ExternalClientType;
  name: string;
  capabilities: string[];
}

// ─── Webhook Consumers ───────────────────────────────────────────────────────

export type WebhookPlatform =
  | "stripe"
  | "github"
  | "slack"
  | "sendgrid"
  | "twilio"
  | "shopify"
  | "linear"
  | "custom";

export const WEBHOOK_PLATFORM_OPTIONS: ReadonlyArray<{
  value: WebhookPlatform;
  label: string;
  icon: string;
}> = [
    { value: "stripe", label: "Stripe", icon: "💳" },
    { value: "github", label: "GitHub", icon: "🐙" },
    { value: "slack", label: "Slack", icon: "💬" },
    { value: "sendgrid", label: "SendGrid", icon: "📧" },
    { value: "twilio", label: "Twilio", icon: "📱" },
    { value: "shopify", label: "Shopify", icon: "🛒" },
    { value: "linear", label: "Linear", icon: "📋" },
    { value: "custom", label: "Custom", icon: "🔗" },
  ];

export interface WebhookConsumerSpec {
  id: string;
  platform: WebhookPlatform;
  name: string;
  events: string[];
}

export const ACCESS_MODEL_CHIPS = [
  "Organizations / Multi-Tenant",
  "Role-Based Access (RBAC)",
  "Paid Subscriptions",
] as const;

export const SECURITY_POSTURE_CHIPS = [
  "Protected / Hybrid",
  "Public / Unsecured",
] as const;

export const BETTER_AUTH_PROVIDER_CHIPS = [
  { label: "Email/Password", value: "BetterAuth: Email/Password" },
  { label: "Google", value: "BetterAuth: Google" },
  { label: "GitHub", value: "BetterAuth: GitHub" },
  // { label: "Magic Link", value: "BetterAuth: Magic Link" },
  { label: "Passkey", value: "BetterAuth: Passkey" },
  { label: "Two-Factor (2FA)", value: "BetterAuth: Two-Factor (2FA)" },
] as const;

export const ZONE_GUARD_CHIPS = [
  { mode: "middleware" as const, value: "Zone Guard: middleware" },
  { mode: "server-guard" as const, value: "Zone Guard: server-guard" },
] as const;

export const SCALE_TIER_CHIPS = [
  "~1k DAU (MVP)",
  "10k–100k DAU",
  "1M+ Users",
] as const;

export const SCALE_WORKLOAD_CHIPS = [
  "High Read/Write Load",
  "Realtime Updates (<1s)",
  "Low Latency (<100ms)",
  "File / Media Heavy",
] as const;

export const SCALE_NFR_CHIPS = [
  ...SCALE_TIER_CHIPS,
  ...SCALE_WORKLOAD_CHIPS,
] as const;

const STRUCTURED_SECURITY_NFR_SET = new Set(
  [
    ...ACCESS_MODEL_CHIPS,
    ...SECURITY_POSTURE_CHIPS,
    ...BETTER_AUTH_PROVIDER_CHIPS.map((p) => p.value),
    ...ZONE_GUARD_CHIPS.map((g) => g.value),
  ].map((s) => s.toLowerCase()),
);

export function isStructuredSecurityNfrItem(item: string): boolean {
  return STRUCTURED_SECURITY_NFR_SET.has(item.trim().toLowerCase());
}

function providerMatchesText(text: string, label: string): boolean {
  const lower = text.toLowerCase();
  if (label === "Two-Factor (2FA)") {
    return /\b(two-?factor|2fa)\b/i.test(lower);
  }
  return lower.includes(label.toLowerCase());
}

export function parseSecuritySpecState(
  nonFunctional: readonly string[],
  hasProtectedPages = false,
): {
  posture: "public" | "protected";
  providers: string[];
  guardMode: "middleware" | "server-guard";
} {
  const joined = nonFunctional.join(" | ");
  const hasExplicitPublic = nonFunctional.some((item) =>
    /^(?:security:\s*)?public\s*\/\s*unsecured$/i.test(item.trim()),
  );
  const hasExplicitProtected = nonFunctional.some((item) =>
    /^(?:security:\s*)?protected\s*\/\s*hybrid/i.test(item.trim()),
  );

  const providers = BETTER_AUTH_PROVIDER_CHIPS.filter((chip) =>
    nonFunctional.some(
      (item) =>
        item.trim().toLowerCase() === chip.value.toLowerCase() ||
        providerMatchesText(item, chip.label),
    ),
  ).map((chip) => chip.label);

  const guardMode: "middleware" | "server-guard" = /\bserver-guard\b/i.test(joined)
    ? "server-guard"
    : "middleware";

  const hasAuthSignals =
    hasExplicitProtected ||
    hasProtectedPages ||
    providers.length > 0 ||
    /\b(betterauth|role-based\s*access|rbac|organizations?|multi-tenant|paid\s*subscriptions|zone\s*guard)\b/i.test(
      joined,
    );

  const posture: "public" | "protected" =
    hasExplicitPublic && !hasExplicitProtected
      ? "public"
      : hasAuthSignals
        ? "protected"
        : "public";

  return { posture, providers, guardMode };
}

export function setSecurityPostureInNfr(
  nonFunctional: readonly string[],
  posture: "public" | "protected",
): string[] {
  const cleaned = nonFunctional.filter((item) => {
    const t = item.trim();
    if (/^(?:security:\s*)?(public\s*\/\s*unsecured|protected\s*\/\s*hybrid)/i.test(t)) {
      return false;
    }
    if (
      posture === "public" &&
      (/^(?:betterauth|zone\s*guard)\s*:/i.test(t) ||
        STRUCTURED_SECURITY_NFR_SET.has(t.toLowerCase()) &&
        (t.toLowerCase().startsWith("betterauth:") || t.toLowerCase().startsWith("zone guard:")))
    ) {
      return false;
    }
    return true;
  });

  if (posture === "public") {
    return ["Public / Unsecured", ...cleaned];
  }

  const next = ["Protected / Hybrid", ...cleaned];
  const hasProvider = BETTER_AUTH_PROVIDER_CHIPS.some((chip) =>
    next.some((item) => providerMatchesText(item, chip.label)),
  );
  if (!hasProvider) {
    next.push("BetterAuth: Email/Password");
  }
  const hasGuard = next.some((item) => /\b(middleware|server-guard)\b/i.test(item));
  if (!hasGuard) {
    next.push("Zone Guard: middleware");
  }
  return next;
}

export function toggleBetterAuthProviderInNfr(
  nonFunctional: readonly string[],
  providerLabel: string,
): string[] {
  const chip = BETTER_AUTH_PROVIDER_CHIPS.find(
    (c) => c.label.toLowerCase() === providerLabel.toLowerCase(),
  );
  if (!chip) return [...nonFunctional];

  const isActive = nonFunctional.some(
    (item) =>
      item.trim().toLowerCase() === chip.value.toLowerCase() ||
      providerMatchesText(item, chip.label),
  );

  if (isActive) {
    return nonFunctional.filter(
      (item) =>
        item.trim().toLowerCase() !== chip.value.toLowerCase() &&
        !providerMatchesText(item, chip.label),
    );
  }

  const withoutPublic = nonFunctional.filter(
    (item) => !/^(?:security:\s*)?public\s*\/\s*unsecured$/i.test(item.trim()),
  );
  const hasProtected = withoutPublic.some((item) =>
    /^(?:security:\s*)?protected\s*\/\s*hybrid/i.test(item.trim()),
  );
  return [
    ...(hasProtected ? [] : ["Protected / Hybrid"]),
    ...withoutPublic,
    chip.value,
  ];
}

export function setZoneGuardInNfr(
  nonFunctional: readonly string[],
  mode: "middleware" | "server-guard",
): string[] {
  const cleaned = nonFunctional.filter(
    (item) =>
      !/^(?:zone\s*guard\s*:|guard\s*:)/i.test(item.trim()) &&
      !/^(?:security:\s*)?public\s*\/\s*unsecured$/i.test(item.trim()),
  );
  const hasProtected = cleaned.some((item) =>
    /^(?:security:\s*)?protected\s*\/\s*hybrid/i.test(item.trim()),
  );
  return [
    ...(hasProtected ? [] : ["Protected / Hybrid"]),
    ...cleaned,
    `Zone Guard: ${mode}`,
  ];
}

export function toggleScaleTierInNfr(
  nonFunctional: readonly string[],
  tier: string,
): string[] {
  const isActive = nonFunctional.some(
    (item) => item.trim().toLowerCase() === tier.toLowerCase(),
  );
  const withoutTiers = nonFunctional.filter(
    (item) =>
      !SCALE_TIER_CHIPS.some(
        (t) => t.toLowerCase() === item.trim().toLowerCase(),
      ),
  );
  return isActive ? withoutTiers : [...withoutTiers, tier];
}

const PAGE_ROUTE_TOKEN = String.raw`(?:[^|\[\]]|\[[^\]]+\])+?`;
const PAGE_ENTRY_REGEX = new RegExp(
  String.raw`^\[\s*(?:Page(?:\s*:\s*|\s+)(?=[^|\]]+)|(?=\/))(${PAGE_ROUTE_TOKEN})(?:\s*\|\s*([^|\]]+?))?(?:\s*\|\s*([^\]]+?))?\s*\]\s*(.*)$`,
  "i",
);
const SYSTEM_ENTRY_REGEX = /^\[\s*System\s*\]\s*(.*)$/i;
// [Client cli | Admin CLI] capability line
const CLIENT_ENTRY_REGEX =
  /^\[\s*Client(?:\s*:\s*|\s+)([^|\]]+?)(?:\s*\|\s*([^\]]+?))?\s*\]\s*(.*)$/i;
// [Webhook stripe | Payment Events] event1, event2
const WEBHOOK_ENTRY_REGEX =
  /^\[\s*Webhook(?:\s*:\s*|\s+)([^|\]]+?)(?:\s*\|\s*([^\]]+?))?\s*\]\s*(.*)$/i;

function normalizeClientType(raw: string): ExternalClientType {
  const lower = raw.trim().toLowerCase();
  const match = EXTERNAL_CLIENT_OPTIONS.find((opt) => opt.value === lower);
  return match ? match.value : "other";
}

function normalizeWebhookPlatform(raw: string): WebhookPlatform {
  const lower = raw.trim().toLowerCase();
  const match = WEBHOOK_PLATFORM_OPTIONS.find((opt) => opt.value === lower);
  return match ? match.value : "custom";
}

const GATE_ORDER: readonly PageAccessLevel[] = [
  "private",
  "role-gated",
  "org-gated",
  "payment-gated",
];

/**
 * Canonicalizes a list of access gates: returns `["public"]` when empty or
 * containing only `"public"`, otherwise deduplicates protected gates in order.
 */
export function normalizeAccessLevels(
  levels: readonly PageAccessLevel[],
): PageAccessLevel[] {
  const nonPublic = new Set<PageAccessLevel>(
    levels.filter((lvl) => lvl !== "public"),
  );
  if (nonPublic.size === 0) return ["public"];
  return GATE_ORDER.filter((gate) => nonPublic.has(gate));
}

/**
 * Toggles a single access gate cleanly: selecting `"public"` clears all gates;
 * toggling any protected gate adds/removes it and falls back to `["public"]` if none remain.
 */
export function togglePageAccessLevel(
  current: readonly PageAccessLevel[],
  target: PageAccessLevel,
): PageAccessLevel[] {
  if (target === "public") return ["public"];
  const withoutPublic = current.filter((lvl) => lvl !== "public");
  const exists = withoutPublic.includes(target);
  const next = exists
    ? withoutPublic.filter((lvl) => lvl !== target)
    : [...withoutPublic, target];
  return normalizeAccessLevels(next);
}

function parseAccessClauses(raw?: string): {
  access: PageAccessLevel[];
  roleTargets: string[];
  orgRoleTargets: string[];
  planTargets: string[];
} {
  const cleaned = (raw ?? "").trim();
  if (!cleaned) {
    return {
      access: ["public"],
      roleTargets: [],
      orgRoleTargets: [],
      planTargets: [],
    };
  }

  const parts = cleaned
    .split("+")
    .map((p) => p.trim())
    .filter(Boolean);

  const collected: PageAccessLevel[] = [];
  const roleTargets: string[] = [];
  const orgRoleTargets: string[] = [];
  const planTargets: string[] = [];

  for (const part of parts) {
    const colonIdx = part.indexOf(":");
    const accessPart = (colonIdx >= 0 ? part.slice(0, colonIdx) : part)
      .trim()
      .toLowerCase();
    const targetsPart = colonIdx >= 0 ? part.slice(colonIdx + 1) : "";
    const targets = targetsPart
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    if (accessPart === "private" || accessPart === "protected") {
      collected.push("private");
    } else if (accessPart === "role-gated") {
      collected.push("role-gated");
      for (const t of targets) {
        if (!roleTargets.includes(t)) roleTargets.push(t);
      }
    } else if (accessPart === "org-gated") {
      collected.push("org-gated");
      for (const t of targets) {
        if (!orgRoleTargets.includes(t)) orgRoleTargets.push(t);
      }
    } else if (accessPart === "payment-gated") {
      collected.push("payment-gated");
      for (const t of targets) {
        if (!planTargets.includes(t)) planTargets.push(t);
      }
    } else if (accessPart === "public") {
      collected.push("public");
    }
  }

  return {
    access: normalizeAccessLevels(collected),
    roleTargets,
    orgRoleTargets,
    planTargets,
  };
}

/**
 * Formats one or more access gates + targets into `[Page ... | Title | ...]` syntax.
 */
export function formatPageAccessClause(
  page: Pick<
    PageRequirementSpec,
    "access" | "roleTargets" | "orgRoleTargets" | "planTargets"
  >,
): string {
  const levels = normalizeAccessLevels(page.access);
  if (levels.length === 1 && levels[0] === "public") return "public";

  const chunks: string[] = [];
  for (const level of levels) {
    if (level === "private") {
      chunks.push("private");
    } else if (level === "role-gated") {
      const clean = page.roleTargets.map((t) => t.trim()).filter(Boolean);
      chunks.push(clean.length > 0 ? `role-gated: ${clean.join(", ")}` : "role-gated");
    } else if (level === "org-gated") {
      const clean = page.orgRoleTargets.map((t) => t.trim()).filter(Boolean);
      chunks.push(clean.length > 0 ? `org-gated: ${clean.join(", ")}` : "org-gated");
    } else if (level === "payment-gated") {
      const clean = page.planTargets.map((t) => t.trim()).filter(Boolean);
      chunks.push(clean.length > 0 ? `payment-gated: ${clean.join(", ")}` : "payment-gated");
    }
  }
  return chunks.join(" + ") || "public";
}

/**
 * Normalizes a page route path, parsing whitespace into kebab-case (`"demo page"` -> `"/demo-page"`)
 * while preserving dynamic bracket segment casing (e.g. `"/orders/[orderId]"`).
 */
export function normalizeRouteInput(raw: string): string {
  const parsed = parsePageRoute(raw);
  if (!parsed || parsed === "/") return "/";
  return parsed.startsWith("/") ? parsed : `/${parsed}`;
}

export function defaultPageNameFromRoute(route: string): string {
  if (route === "/") return "Landing";
  const lastSeg = route
    .split("/")
    .filter(Boolean)
    .pop()
    ?.replace(/^\[(.+)\]$/, "$1")
    .replace(/[-_]/g, " ");
  if (!lastSeg) return "Page";
  return lastSeg.charAt(0).toUpperCase() + lastSeg.slice(1);
}

/**
 * Checks whether a given access level requires specifying role, org role, or plan names.
 */
export function accessLevelNeedsTargets(access: PageAccessLevel): boolean {
  return (
    access === "role-gated" ||
    access === "org-gated" ||
    access === "payment-gated"
  );
}

/**
 * Parses flat Convex `projectRequirements` arrays into Page cards, External Client entries,
 * Webhook Consumer entries, and Scale/Non-Functional items.
 *
 * Supported prefixes:
 *   [Page /route | Title | access] capability
 *   [Client cli | Admin CLI] capability
 *   [Webhook stripe | Payment Events] event1, event2
 */
export function parseRequirementsModel(input: {
  functional: string[];
  nonFunctional: string[];
}): ParsedRequirementsModel {
  const pageMap = new Map<string, PageRequirementSpec>();
  const clientMap = new Map<string, ExternalClientSpec>();
  const webhookMap = new Map<string, WebhookConsumerSpec>();

  const upsertPageFeature = (
    route: string,
    name: string,
    parsedAccess: {
      access: PageAccessLevel[];
      roleTargets: string[];
      orgRoleTargets: string[];
      planTargets: string[];
    },
    feature: string,
  ) => {
    const existing = pageMap.get(route);
    if (existing) {
      existing.access = normalizeAccessLevels([
        ...existing.access,
        ...parsedAccess.access,
      ]);
      if (parsedAccess.roleTargets.length > 0 && existing.roleTargets.length === 0) {
        existing.roleTargets = parsedAccess.roleTargets;
      }
      if (parsedAccess.orgRoleTargets.length > 0 && existing.orgRoleTargets.length === 0) {
        existing.orgRoleTargets = parsedAccess.orgRoleTargets;
      }
      if (parsedAccess.planTargets.length > 0 && existing.planTargets.length === 0) {
        existing.planTargets = parsedAccess.planTargets;
      }
      if (feature && !existing.features.includes(feature)) {
        existing.features.push(feature);
      }
      return;
    }
    pageMap.set(route, {
      id: `req-page-${route}`,
      route,
      name,
      access: parsedAccess.access,
      roleTargets: parsedAccess.roleTargets,
      orgRoleTargets: parsedAccess.orgRoleTargets,
      planTargets: parsedAccess.planTargets,
      features: feature ? [feature] : [],
    });
  };

  const processEntry = (rawEntry: string) => {
    const item = rawEntry.trim();
    if (!item) return;

    const pageMatch = item.match(PAGE_ENTRY_REGEX);
    if (pageMatch) {
      const route = normalizeRouteInput(pageMatch[1] ?? "/");
      const name = (pageMatch[2] ?? "").trim() || defaultPageNameFromRoute(route);
      const parsedAccess = parseAccessClauses(pageMatch[3]);
      const feature = (pageMatch[4] ?? "").trim();

      if (
        route === "/app" &&
        name.toLowerCase() === "core app" &&
        feature.startsWith("[") &&
        (PAGE_ENTRY_REGEX.test(feature) ||
          CLIENT_ENTRY_REGEX.test(feature) ||
          WEBHOOK_ENTRY_REGEX.test(feature))
      ) {
        processEntry(feature);
        return;
      }

      upsertPageFeature(route, name, parsedAccess, feature);
      return;
    }

    const clientMatch = item.match(CLIENT_ENTRY_REGEX);
    if (clientMatch) {
      const clientType = normalizeClientType(clientMatch[1] ?? "other");
      const name = (clientMatch[2] ?? "").trim() || "Client";
      const capability = (clientMatch[3] ?? "").trim();
      const mapKey = `${clientType}::${name.toLowerCase()}`;
      const existing = clientMap.get(mapKey);
      if (existing) {
        if (capability && !existing.capabilities.includes(capability)) {
          existing.capabilities.push(capability);
        }
      } else {
        clientMap.set(mapKey, {
          id: `req-client-${mapKey}`,
          clientType,
          name,
          capabilities: capability ? [capability] : [],
        });
      }
      return;
    }

    const webhookMatch = item.match(WEBHOOK_ENTRY_REGEX);
    if (webhookMatch) {
      const platform = normalizeWebhookPlatform(webhookMatch[1] ?? "custom");
      const name = (webhookMatch[2] ?? "").trim() || "Webhook";
      const eventsRaw = (webhookMatch[3] ?? "").trim();
      const mapKey = `${platform}::${name.toLowerCase()}`;
      const existing = webhookMap.get(mapKey);
      const newEvents = eventsRaw
        ? eventsRaw
          .split(",")
          .map((e) => e.trim())
          .filter(Boolean)
        : [];
      if (existing) {
        for (const ev of newEvents) {
          if (!existing.events.includes(ev)) existing.events.push(ev);
        }
      } else {
        webhookMap.set(mapKey, {
          id: `req-webhook-${mapKey}`,
          platform,
          name,
          events: newEvents,
        });
      }
      return;
    }

    const sysMatch = item.match(SYSTEM_ENTRY_REGEX);
    const fallbackFeature = (sysMatch ? (sysMatch[1] ?? "") : item).trim();
    if (fallbackFeature) {
      upsertPageFeature(
        "/app",
        "Core App",
        {
          access: ["private"],
          roleTargets: [],
          orgRoleTargets: [],
          planTargets: [],
        },
        fallbackFeature,
      );
    }
  };

  for (const rawItem of input.functional) {
    processEntry(rawItem);
  }

  return {
    pages: Array.from(pageMap.values()),
    clients: Array.from(clientMap.values()),
    webhooks: Array.from(webhookMap.values()),
    nonFunctional: input.nonFunctional.map((s) => s.trim()).filter(Boolean),
  };
}

/**
 * Serializes Page cards, External Client entries, Webhook Consumer entries, and Scale NFRs
 * into Convex `projectRequirements` fields.
 */
export function serializeRequirementsModel(
  model: ParsedRequirementsModel,
  existingAssumptions: string[] = [],
): {
  functional: string[];
  nonFunctional: string[];
  assumptions: string[];
} {
  const functional: string[] = [];

  for (const page of model.pages) {
    const route = normalizeRouteInput(page.route);
    const name = page.name.trim() || defaultPageNameFromRoute(route);
    const accessClause = formatPageAccessClause(page);
    const prefix = `[Page ${route} | ${name} | ${accessClause}]`;
    const cleanFeatures = page.features.map((f) => f.trim()).filter(Boolean);
    if (cleanFeatures.length === 0) {
      functional.push(prefix);
    } else {
      for (const feat of cleanFeatures) {
        functional.push(`${prefix} ${feat}`);
      }
    }
  }

  for (const client of model.clients) {
    const prefix = `[Client ${client.clientType} | ${client.name.trim() || "Client"}]`;
    const cleanCaps = client.capabilities.map((c) => c.trim()).filter(Boolean);
    if (cleanCaps.length === 0) {
      functional.push(prefix);
    } else {
      for (const cap of cleanCaps) {
        functional.push(`${prefix} ${cap}`);
      }
    }
  }

  for (const webhook of model.webhooks) {
    const prefix = `[Webhook ${webhook.platform} | ${webhook.name.trim() || "Webhook"}]`;
    const cleanEvents = webhook.events.map((e) => e.trim()).filter(Boolean);
    if (cleanEvents.length === 0) {
      functional.push(prefix);
    } else {
      functional.push(`${prefix} ${cleanEvents.join(", ")}`);
    }
  }

  return {
    functional,
    nonFunctional: model.nonFunctional.map((s) => s.trim()).filter(Boolean),
    assumptions: existingAssumptions.map((s) => s.trim()).filter(Boolean),
  };
}

function flattenConditionTree(
  node: ConditionNode | undefined,
  out: ConditionPrimitive[] = [],
): ConditionPrimitive[] {
  if (!node) return out;
  if (node.kind === "leaf") {
    out.push(node.condition);
    return out;
  }
  for (const child of node.children ?? []) {
    flattenConditionTree(child, out);
  }
  return out;
}

function collectZoneChain(
  zone: WebAppZone,
  allZones: readonly WebAppZone[],
): WebAppZone[] {
  const chain: WebAppZone[] = [zone];
  const seen = new Set<string>([zone.id]);
  let currentParentId = zone.parentId;
  while (currentParentId && !seen.has(currentParentId)) {
    seen.add(currentParentId);
    const parent = allZones.find((z) => z.id === currentParentId);
    if (!parent) break;
    chain.unshift(parent);
    currentParentId = parent.parentId;
  }
  return chain;
}

function resolveAccessFromZoneChain(
  chain: readonly WebAppZone[],
): ResolvedZoneGates {
  const conditions: ConditionPrimitive[] = [];
  for (const z of chain) {
    flattenConditionTree(z.rule?.conditions, conditions);
  }

  // 1. Inspect explicit condition rules (payment > org > role > signedIn)
  const planValues: string[] = [];
  let hasPaymentCond = false;
  const orgRoleValues: string[] = [];
  let hasOrgCond = false;
  const customRoleValues: string[] = [];
  let hasCustomRoleCond = false;
  let hasSignedInCond = false;

  for (const cond of conditions) {
    if (cond.type === "plan") {
      hasPaymentCond = true;
      for (const v of cond.values ?? []) {
        if (v.trim() && !planValues.includes(v.trim())) planValues.push(v.trim());
      }
    } else if (
      cond.type === "subscriptionStatus" ||
      (cond.type === "access" && cond.op === "granted")
    ) {
      hasPaymentCond = true;
    } else if (cond.type === "orgRole") {
      hasOrgCond = true;
      for (const v of cond.values ?? []) {
        if (v.trim() && !orgRoleValues.includes(v.trim())) orgRoleValues.push(v.trim());
      }
    } else if (cond.type === "org" && cond.op === "required") {
      hasOrgCond = true;
    } else if (cond.type === "customClaim") {
      const lowerKey = cond.key.toLowerCase();
      const targetBucket =
        lowerKey === "orgrole" || lowerKey === "org_role"
          ? (hasOrgCond = true, orgRoleValues)
          : lowerKey.includes("plan") || lowerKey.includes("subscription")
            ? (hasPaymentCond = true, planValues)
            : lowerKey.includes("role")
              ? (hasCustomRoleCond = true, customRoleValues)
              : null;
      if (targetBucket) {
        for (const v of cond.values ?? []) {
          if (v.trim() && !targetBucket.includes(v.trim())) targetBucket.push(v.trim());
        }
        if (typeof cond.value === "string" && cond.value.trim()) {
          const val = cond.value.trim();
          if (!targetBucket.includes(val)) targetBucket.push(val);
        }
      }
    } else if (cond.type === "auth" && cond.op === "signedIn") {
      hasSignedInCond = true;
    }
  }

  // Also inspect server-guard DB checks (e.g. role / orgRole / plan columns on serverGuard)
  for (const z of chain) {
    if (z.protectionMode === "server-guard" && z.serverGuard) {
      const sg = z.serverGuard;
      const field = (sg.entityField || "").toLowerCase();
      const entity = (sg.entityLabel || "").toLowerCase();
      const expected = sg.entityFieldExpectedValue?.trim();
      if (field.includes("plan") || field.includes("subscription")) {
        hasPaymentCond = true;
        if (expected && !planValues.includes(expected)) planValues.push(expected);
      } else if (field.includes("org") || (field.includes("role") && entity.includes("member"))) {
        hasOrgCond = true;
        if (expected && !orgRoleValues.includes(expected)) orgRoleValues.push(expected);
      } else if (field.includes("role")) {
        hasCustomRoleCond = true;
        if (expected && !customRoleValues.includes(expected)) customRoleValues.push(expected);
      } else if (sg.requireSession !== false) {
        hasSignedInCond = true;
      }
    }
  }

  const resolvedGates: PageAccessLevel[] = [];
  if (hasSignedInCond) resolvedGates.push("private");
  if (hasCustomRoleCond) resolvedGates.push("role-gated");
  if (hasOrgCond) resolvedGates.push("org-gated");
  if (hasPaymentCond) resolvedGates.push("payment-gated");

  // 2. Check rule.accessType and zone-level protection settings across the chain
  for (const z of chain) {
    const ruleAccess = z.rule?.accessType;
    if (ruleAccess === "payment-gated") resolvedGates.push("payment-gated");
    else if (ruleAccess === "org-gated") resolvedGates.push("org-gated");
    else if (ruleAccess === "role-gated") resolvedGates.push("role-gated");
    else if (ruleAccess === "private" || ruleAccess === "protected") {
      resolvedGates.push("private");
    } else if (
      resolvedGates.length === 0 &&
      (z.accessType === "protected" ||
        z.protectionMode === "server-guard" ||
        z.handleId === "private-in" ||
        z.id === "zone-private" ||
        z.name?.toLowerCase().includes("private") ||
        z.name?.toLowerCase().includes("protect"))
    ) {
      resolvedGates.push("private");
    }
  }

  return {
    access: normalizeAccessLevels(resolvedGates),
    roleTargets: customRoleValues,
    orgRoleTargets: orgRoleValues,
    planTargets: planValues,
  };
}

interface ResolvedZoneGates {
  access: PageAccessLevel[];
  roleTargets: string[];
  orgRoleTargets: string[];
  planTargets: string[];
}

function emptyPublicGates(): ResolvedZoneGates {
  return { access: ["public"], roleTargets: [], orgRoleTargets: [], planTargets: [] };
}

function privateOnlyGates(): ResolvedZoneGates {
  return { access: ["private"], roleTargets: [], orgRoleTargets: [], planTargets: [] };
}

function resolveZoneAccessForPage(
  pageNode: BackendNode,
  nodesById: Map<string, BackendNode>,
  allNodes: readonly BackendNode[],
  edges: readonly BackendEdge[],
): ResolvedZoneGates | null {
  // 1. Prefer an active WebApp <-> WebPage edge matching handleId or zone.id
  for (const edge of edges) {
    const otherId =
      edge.source === pageNode.id
        ? edge.target
        : edge.target === pageNode.id
          ? edge.source
          : null;
    if (!otherId) continue;
    const webAppNode = nodesById.get(otherId);
    if (!webAppNode || webAppNode.type !== "webApp") continue;

    const handleId =
      edge.source === webAppNode.id ? edge.sourceHandle : edge.targetHandle;
    const zones = webAppNode.data?.zones ?? [];
    const matchedZone = zones.find(
      (z) => z.handleId === handleId || z.id === handleId,
    );
    if (matchedZone) {
      return resolveAccessFromZoneChain(collectZoneChain(matchedZone, zones));
    }

    if (handleId === "public-in" || handleId === "zone-public") {
      return emptyPublicGates();
    }
    if (
      handleId === "private-in" ||
      handleId === "zone-private" ||
      handleId?.toLowerCase().includes("private") ||
      handleId?.toLowerCase().includes("protect")
    ) {
      return privateOnlyGates();
    }
  }

  // 2. Fall back to pageNode.data.zoneId matched against WebApp nodes on the canvas
  const pageZoneId = pageNode.data?.zoneId;
  if (pageZoneId) {
    for (const n of allNodes) {
      if (n.type !== "webApp") continue;
      const zones = n.data?.zones ?? [];
      const matchedZone = zones.find(
        (z) => z.id === pageZoneId || z.handleId === pageZoneId,
      );
      if (matchedZone) {
        return resolveAccessFromZoneChain(collectZoneChain(matchedZone, zones));
      }
    }
    if (pageZoneId === "zone-public" || pageZoneId === "public-in") {
      return emptyPublicGates();
    }
    if (
      pageZoneId === "zone-private" ||
      pageZoneId === "private-in" ||
      pageZoneId.toLowerCase().includes("private") ||
      pageZoneId.toLowerCase().includes("protect")
    ) {
      return privateOnlyGates();
    }
  }

  return null;
}

/**
 * Extracts initial Page specs from existing GraphView `webPage` nodes
 * (routes, WebApp zone & condition access policies, role/org/plan gates, section names, and UI actions).
 */
export function extractPageSpecsFromCanvasNodes(
  nodes: readonly BackendNode[],
  edges: readonly BackendEdge[] = [],
): PageRequirementSpec[] {
  const extracted: PageRequirementSpec[] = [];
  const seenRoutes = new Set<string>();
  const nodesById = new Map(nodes.map((n) => [n.id, n]));

  for (const node of nodes) {
    if (node.type !== "webPage") continue;
    const trimmedLabel = node.data?.label?.trim() || "";
    if (node.data?.isLayout || trimmedLabel.toLowerCase() === "layout") continue;

    const rawRoute =
      node.data?.route?.trim() ||
      node.data?.path?.trim() ||
      node.data?.pageSlug?.trim() ||
      trimmedLabel ||
      "/";
    const route = normalizeRouteInput(rawRoute);
    if (seenRoutes.has(route)) continue;
    seenRoutes.add(route);

    const name =
      trimmedLabel && !trimmedLabel.startsWith("/")
        ? trimmedLabel
        : defaultPageNameFromRoute(route);

    const explicitParsed = node.data?.accessType
      ? parseAccessClauses(node.data.accessType)
      : null;
    const hasExplicitNonPublic = Boolean(
      explicitParsed && explicitParsed.access.some((a) => a !== "public"),
    );
    const isCustomOverride = Boolean(
      node.data?.useZoneDefault === false || node.data?.protectionOverride,
    );
    const zoneResolved = resolveZoneAccessForPage(node, nodesById, nodes, edges);

    let gates: PageAccessLevel[] = ["public"];
    let zoneRoleTargets: string[] = [];
    let zoneOrgRoleTargets: string[] = [];
    let zonePlanTargets: string[] = [];

    if (isCustomOverride && explicitParsed) {
      gates = explicitParsed.access;
    } else if (hasExplicitNonPublic && explicitParsed) {
      gates = normalizeAccessLevels([
        ...explicitParsed.access,
        ...(zoneResolved?.access ?? []),
      ]);
      zoneRoleTargets = zoneResolved?.roleTargets ?? [];
      zoneOrgRoleTargets = zoneResolved?.orgRoleTargets ?? [];
      zonePlanTargets = zoneResolved?.planTargets ?? [];
    } else if (zoneResolved) {
      gates = zoneResolved.access;
      zoneRoleTargets = zoneResolved.roleTargets;
      zoneOrgRoleTargets = zoneResolved.orgRoleTargets;
      zonePlanTargets = zoneResolved.planTargets;
    } else if (node.data?.requireAuth) {
      gates = ["private"];
    }

    const pageAllowedRoles = [...(node.data?.allowedRoles ?? [])];
    const pageOrgRoles = [...(node.data?.allowedOrgRoles ?? [])];
    const pagePlans = [...(node.data?.requiredPlans ?? [])];

    if (pageAllowedRoles.length > 0 && !gates.includes("role-gated")) {
      gates = normalizeAccessLevels([...gates, "role-gated"]);
    }
    if (pageOrgRoles.length > 0 && !gates.includes("org-gated")) {
      gates = normalizeAccessLevels([...gates, "org-gated"]);
    }
    if (pagePlans.length > 0 && !gates.includes("payment-gated")) {
      gates = normalizeAccessLevels([...gates, "payment-gated"]);
    }

    const roleTargets =
      pageAllowedRoles.length > 0 ? pageAllowedRoles : zoneRoleTargets;
    const orgRoleTargets =
      pageOrgRoles.length > 0 ? pageOrgRoles : zoneOrgRoleTargets;
    const planTargets = pagePlans.length > 0 ? pagePlans : zonePlanTargets;

    const features: string[] = [];
    for (const sec of node.data?.sections ?? []) {
      const actionNames = (sec.actions ?? [])
        .map((a) => a.name?.trim())
        .filter((n): n is string => Boolean(n));
      if (actionNames.length > 0) {
        features.push(`${sec.name || "Section"}: ${actionNames.join(", ")}`);
      } else if (sec.name?.trim()) {
        features.push(sec.name.trim());
      }
    }

    if (features.length === 0 && node.data?.summary?.trim()) {
      features.push(node.data.summary.trim());
    }

    extracted.push({
      id: `req-page-${node.id}`,
      route,
      name,
      access: gates,
      roleTargets,
      orgRoleTargets,
      planTargets,
      features,
    });
  }

  return extracted;
}
