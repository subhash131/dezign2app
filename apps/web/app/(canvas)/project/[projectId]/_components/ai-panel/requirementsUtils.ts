import type { BackendNode } from "@/types/canvas";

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
  access: PageAccessLevel;
  accessTargets: string[];
  features: string[];
}

export interface ParsedRequirementsModel {
  pages: PageRequirementSpec[];
  nonFunctional: string[];
}

export const ACCESS_MODEL_CHIPS = [
  "Organizations / Multi-Tenant",
  "Role-Based Access (RBAC)",
  "Paid Subscriptions",
] as const;

export const SCALE_NFR_CHIPS = [
  "~1k DAU (MVP)",
  "10k–100k DAU",
  "1M+ Users",
  "High Read/Write Load",
  "Realtime Updates (<1s)",
  "Low Latency (<100ms)",
  "File / Media Heavy",
] as const;

export const DESIGN_STACK_CHIPS = [
  "PostgreSQL",
  "MongoDB",
  "Redis Cache",
  "Vector DB",
  "Object Storage (S3/R2)",
  "BetterAuth",
  "Creem Billing",
  "Kafka",
  "LangGraph AI",
] as const;

const PAGE_ENTRY_REGEX =
  /^\[Page\s+([^|\]]+?)(?:\s*\|\s*([^|\]]+?))?(?:\s*\|\s*([^\]]+?))?\]\s*(.*)$/i;
const SYSTEM_ENTRY_REGEX = /^\[System\]\s*(.*)$/i;

function parseAccessClause(raw?: string): {
  access: PageAccessLevel;
  accessTargets: string[];
} {
  const cleaned = (raw ?? "").trim();
  if (!cleaned) return { access: "public", accessTargets: [] };

  const colonIdx = cleaned.indexOf(":");
  const accessPart = (colonIdx >= 0 ? cleaned.slice(0, colonIdx) : cleaned)
    .trim()
    .toLowerCase();
  const targetsPart = colonIdx >= 0 ? cleaned.slice(colonIdx + 1) : "";
  const accessTargets = targetsPart
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

  if (accessPart === "private") return { access: "private", accessTargets: [] };
  if (accessPart === "role-gated") return { access: "role-gated", accessTargets };
  if (accessPart === "org-gated") return { access: "org-gated", accessTargets };
  if (accessPart === "payment-gated") return { access: "payment-gated", accessTargets };
  return { access: "public", accessTargets: [] };
}

function normalizeRouteInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "/") return "/";
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

function defaultPageNameFromRoute(route: string): string {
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
 * Parses flat Convex `projectRequirements` arrays strictly into Page functionality cards
 * (`[Page /route | Title | access(: targets)] ...`) and Scale/Non-Functional items.
 */
export function parseRequirementsModel(input: {
  functional: string[];
  nonFunctional: string[];
}): ParsedRequirementsModel {
  const pageMap = new Map<string, PageRequirementSpec>();

  const upsertPageFeature = (
    route: string,
    name: string,
    access: PageAccessLevel,
    accessTargets: string[],
    feature: string,
  ) => {
    const existing = pageMap.get(route);
    if (existing) {
      if (accessTargets.length > 0 && existing.accessTargets.length === 0) {
        existing.accessTargets = accessTargets;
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
      access,
      accessTargets,
      features: feature ? [feature] : [],
    });
  };

  for (const rawItem of input.functional) {
    const item = rawItem.trim();
    if (!item) continue;

    const pageMatch = item.match(PAGE_ENTRY_REGEX);
    if (pageMatch) {
      const route = normalizeRouteInput(pageMatch[1] ?? "/");
      const name = (pageMatch[2] ?? "").trim() || defaultPageNameFromRoute(route);
      const { access, accessTargets } = parseAccessClause(pageMatch[3]);
      const feature = (pageMatch[4] ?? "").trim();
      upsertPageFeature(route, name, access, accessTargets, feature);
      continue;
    }

    const sysMatch = item.match(SYSTEM_ENTRY_REGEX);
    const fallbackFeature = (sysMatch ? (sysMatch[1] ?? "") : item).trim();
    if (fallbackFeature) {
      upsertPageFeature("/app", "Core App", "private", [], fallbackFeature);
    }
  }

  return {
    pages: Array.from(pageMap.values()),
    nonFunctional: input.nonFunctional.map((s) => s.trim()).filter(Boolean),
  };
}

/**
 * Serializes Page cards & Scale NFRs into Convex `projectRequirements` fields.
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
    const cleanTargets = page.accessTargets.map((t) => t.trim()).filter(Boolean);
    const accessClause =
      accessLevelNeedsTargets(page.access) && cleanTargets.length > 0
        ? `${page.access}: ${cleanTargets.join(", ")}`
        : page.access;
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

  return {
    functional,
    nonFunctional: model.nonFunctional.map((s) => s.trim()).filter(Boolean),
    assumptions: existingAssumptions.map((s) => s.trim()).filter(Boolean),
  };
}

/**
 * Extracts initial Page specs from existing GraphView `webPage` nodes
 * (routes, access types, role/org/plan gates, section names, and UI actions).
 */
export function extractPageSpecsFromCanvasNodes(
  nodes: readonly BackendNode[],
): PageRequirementSpec[] {
  const extracted: PageRequirementSpec[] = [];
  const seenRoutes = new Set<string>();

  for (const node of nodes) {
    if (node.type !== "webPage") continue;
    if (node.data?.isLayout) continue;

    const rawRoute = node.data?.route || node.data?.pageSlug || "/";
    const route = normalizeRouteInput(rawRoute);
    if (seenRoutes.has(route)) continue;
    seenRoutes.add(route);

    const name = node.data?.label?.trim() || defaultPageNameFromRoute(route);
    const { access } = parseAccessClause(node.data?.accessType);
    const accessTargets =
      access === "role-gated"
        ? [...(node.data?.allowedRoles ?? [])]
        : access === "org-gated"
          ? [...(node.data?.allowedOrgRoles ?? [])]
          : access === "payment-gated"
            ? [...(node.data?.requiredPlans ?? [])]
            : [];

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
      access,
      accessTargets,
      features,
    });
  }

  return extracted;
}
