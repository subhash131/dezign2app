import { RunnableConfig } from "@langchain/core/runnables";
import { AIMessage, BaseMessage, SystemMessage } from "@langchain/core/messages";
import { api } from "@workspace/backend/_generated/api";
import { DEFAULT_REQUIREMENTS, GraphAnnotation } from "../../state";
import { getConvexClient } from "../../utils";
import { SupportedChatModel } from "../../llmFactory";
import {
  buildDraftOrEditRequirementsPrompt,
  buildRequirementsDiscoveryPrompt,
  buildSyncRequirementsPrompt,
} from "../../prompts";
import {
  invokeTextOnlyLLM,
  parseRequirementsWithRetry,
  sanitizeMessages,
} from "../utils";

const CANON_PAGE_ROUTE_TOKEN = String.raw`(?:[^|\[\]]|\[[^\]]+\])+?`;
const CANON_PAGE_ENTRY_RE = new RegExp(
  String.raw`^\[\s*(?:Page(?:\s*:\s*|\s+)(?=[^|\]]+)|(?=\/))(${CANON_PAGE_ROUTE_TOKEN})(?:\s*\|\s*([^|\]]+?))?(?:\s*\|\s*([^\]]+?))?\s*\]\s*(.*)$`,
  "i",
);
const CANON_CLIENT_ENTRY_RE =
  /^\[\s*Client(?:\s*:\s*|\s+)([^|\]]+?)(?:\s*\|\s*([^\]]+?))?\s*\]\s*(.*)$/i;
const CANON_WEBHOOK_ENTRY_RE =
  /^\[\s*Webhook(?:\s*:\s*|\s+)([^|\]]+?)(?:\s*\|\s*([^\]]+?))?\s*\]\s*(.*)$/i;

function normalizeCanonicalRoute(rawRoute: string): string {
  const cleaned = rawRoute.trim().replace(/\s+/g, "-");
  if (!cleaned || cleaned === "/") return "/";
  return cleaned.startsWith("/") ? cleaned : `/${cleaned}`;
}

function defaultTitleFromRoute(route: string): string {
  if (route === "/") return "Landing";
  const seg = route
    .split("/")
    .filter(Boolean)
    .pop()
    ?.replace(/^\[(.+)\]$/, "$1")
    .replace(/[-_]/g, " ");
  if (!seg) return "Page";
  return seg.charAt(0).toUpperCase() + seg.slice(1);
}

function canonicalizeFunctionalEntry(rawEntry: string): string {
  let current = rawEntry.trim();
  if (!current) return "";

  for (let depth = 0; depth < 3; depth++) {
    const pageMatch = current.match(CANON_PAGE_ENTRY_RE);
    if (pageMatch) {
      const route = normalizeCanonicalRoute(pageMatch[1] ?? "/");
      const name = (pageMatch[2] ?? "").trim() || defaultTitleFromRoute(route);
      const access = (pageMatch[3] ?? "").trim() || "public";
      const feature = (pageMatch[4] ?? "").trim();

      if (
        route === "/app" &&
        name.toLowerCase() === "core app" &&
        feature.startsWith("[") &&
        (CANON_PAGE_ENTRY_RE.test(feature) ||
          CANON_CLIENT_ENTRY_RE.test(feature) ||
          CANON_WEBHOOK_ENTRY_RE.test(feature))
      ) {
        current = feature;
        continue;
      }

      const prefix = `[Page ${route} | ${name} | ${access}]`;
      return feature ? `${prefix} ${feature}` : prefix;
    }

    const clientMatch = current.match(CANON_CLIENT_ENTRY_RE);
    if (clientMatch) {
      const clientType = (clientMatch[1] ?? "other").trim().toLowerCase() || "other";
      const name = (clientMatch[2] ?? "").trim() || "Client";
      const cap = (clientMatch[3] ?? "").trim();
      const prefix = `[Client ${clientType} | ${name}]`;
      return cap ? `${prefix} ${cap}` : prefix;
    }

    const webhookMatch = current.match(CANON_WEBHOOK_ENTRY_RE);
    if (webhookMatch) {
      const platform = (webhookMatch[1] ?? "custom").trim().toLowerCase() || "custom";
      const name = (webhookMatch[2] ?? "").trim() || "Webhook";
      const events = (webhookMatch[3] ?? "").trim();
      const prefix = `[Webhook ${platform} | ${name}]`;
      return events ? `${prefix} ${events}` : prefix;
    }

    break;
  }

  return current;
}

function dedupeTrimmed(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const clean = raw.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

/**
 * Normalizes LLM-produced requirements payloads into canonical `[Page /route | Title | access]`
 * entries so small/local models omitting the `Page` prefix never collapse into `/app Core App`.
 */
export function canonicalizeRequirementsPayload(input: {
  functional: string[];
  nonFunctional: string[];
  assumptions: string[];
}): {
  functional: string[];
  nonFunctional: string[];
  assumptions: string[];
} {
  return {
    functional: dedupeTrimmed(input.functional.map(canonicalizeFunctionalEntry)),
    nonFunctional: dedupeTrimmed(input.nonFunctional),
    assumptions: dedupeTrimmed(input.assumptions),
  };
}

const DISCOVERY_DRAFT_BLOCK_RE =
  /<!--\s*DISCOVERY_DRAFT\s*-->([\s\S]*?)<!--\s*\/DISCOVERY_DRAFT\s*-->/i;

const UNFILLED_DISCOVERY_PLACEHOLDER_RE =
  /\/<route>|<\s*(?:route|page\s*(?:name|title)|functionality\d*|existing\s+scale|comma-separated|pick\s+one\s+tier|app-specific|optional|none\s*\|\s*global\s*rbac|primary-authenticated-route|concrete\s+(?:functionality|landing)|what\s+needs\s+to\s+be\s+defined)[^>]*>/i;

function formatDiscoveryDraftFromRequirements(req: {
  functional: string[];
  nonFunctional: string[];
}): string {
  const nfrJoined = req.nonFunctional.join(" | ");
  const isExplicitPublic =
    req.nonFunctional.some((n) => /public\s*\/\s*unsecured/i.test(n)) &&
    !req.nonFunctional.some((n) => /protected\s*\/\s*hybrid/i.test(n));
  const guardMode = /\bserver-guard\b/i.test(nfrJoined)
    ? "server-guard"
    : "middleware";

  const scaleTier =
    req.nonFunctional.find((n) => /1k DAU|10k.*100k DAU|1M\+ Users/i.test(n)) ||
    "~1k DAU (MVP)";
  const workloadTraits = [
    "High Read/Write Load",
    "Realtime Updates (<1s)",
    "Low Latency (<100ms)",
    "File / Media Heavy",
  ].filter((t) => nfrJoined.toLowerCase().includes(t.toLowerCase()));
  const scaleLine = [scaleTier, ...workloadTraits].join(", ");

  const providers = [
    "Email/Password",
    "Google",
    "GitHub",
    "Passkey",
    "Two-Factor (2FA)",
  ].filter((p) => nfrJoined.toLowerCase().includes(p.toLowerCase()));
  const providersLine =
    providers.length > 0 ? providers.join(", ") : "Email/Password";

  const hasRbac = /rbac|role-based|role-gated/i.test(
    `${nfrJoined} ${req.functional.join(" ")}`,
  );
  const hasOrg = /organizations?|multi-tenant|org-gated/i.test(
    `${nfrJoined} ${req.functional.join(" ")}`,
  );

  interface ParsedPageItem {
    route: string;
    name: string;
    access: string;
    features: string[];
  }
  const pageMap = new Map<string, ParsedPageItem>();
  for (const item of req.functional) {
    const m = item.match(CANON_PAGE_ENTRY_RE);
    if (!m) continue;
    const route = normalizeCanonicalRoute(m[1] ?? "/");
    const name = (m[2] ?? "").trim() || defaultTitleFromRoute(route);
    const access = (m[3] ?? "").trim() || "public";
    const feat = (m[4] ?? "").trim();
    const existing = pageMap.get(route);
    if (existing) {
      if (feat && !existing.features.includes(feat)) {
        existing.features.push(feat);
      }
    } else {
      pageMap.set(route, {
        route,
        name,
        access,
        features: feat ? [feat] : [],
      });
    }
  }

  const allPages = Array.from(pageMap.values());
  const publicPages = allPages.filter((p) => p.access.toLowerCase() === "public");
  const privatePages = allPages.filter((p) => p.access.toLowerCase() !== "public");

  const formatPageLines = (page: ParsedPageItem): string[] => {
    const gate = page.access.toLowerCase();
    const gateSuffix =
      gate && gate !== "public" && gate !== "private" ? `, ${page.access}` : "";
    const feats =
      page.features.length > 0 ? page.features : ["Core page interactions"];
    return [
      `    - ${page.route} (${page.name}${gateSuffix})`,
      ...feats.map((f) => `      - ${f}`),
    ];
  };

  const aiAgentLine = req.nonFunctional.find((n) => /^AI Agent:\s*/i.test(n));

  if (isExplicitPublic || (privatePages.length === 0 && publicPages.length > 0 && !/protected|betterauth/i.test(nfrJoined))) {
    const pubLines =
      publicPages.length > 0
        ? publicPages.flatMap(formatPageLines)
        : [
            "    - / (Landing)",
            "      - Product overview & CTA",
            "    - /not-found (Not Found)",
            "      - 404 fallback page",
          ];
    return [
      "Security: Public / Unsecured (no authentication)",
      "",
      `Scale: ${scaleLine}`,
      ...(aiAgentLine ? ["", aiAgentLine] : []),
      "",
      "Pages:",
      "  public:",
      ...pubLines,
    ].join("\n");
  }

  const privLines =
    privatePages.length > 0
      ? privatePages.flatMap(formatPageLines)
      : ["    - /dashboard (Dashboard)", "      - Primary authenticated workspace"];
  const pubLines =
    publicPages.length > 0
      ? publicPages.flatMap(formatPageLines)
      : [
          "    - / (Landing)",
          "      - Product overview & CTA",
          "    - /not-found (Not Found)",
          "      - 404 fallback page",
          "    - /login (Sign In)",
          "      - Sign-in form & auth provider buttons",
          "    - /register (Sign Up)",
          "      - Account registration & post-signup redirect",
        ];

  const primaryPrivateRoute =
    privatePages.find(
      (p) => p.route !== "/admin" && p.route !== "/org" && p.route !== "/onboarding",
    )?.route ??
    privatePages[0]?.route ??
    "/dashboard";
  const signUpRoute = privatePages.some((p) => p.route === "/onboarding")
    ? "/onboarding"
    : primaryPrivateRoute;

  const rolesParts: string[] = [];
  if (hasRbac) rolesParts.push("Global RBAC (user, admin)");
  if (hasOrg) rolesParts.push("Organizations (owner, admin, member)");
  const rolesLine = rolesParts.length > 0 ? rolesParts.join(" + ") : "none";

  return [
    `Security: Protected / Hybrid (BetterAuth v1.6, ${guardMode})`,
    "",
    `Scale: ${scaleLine}`,
    ...(aiAgentLine ? ["", aiAgentLine] : []),
    "",
    "Pages:",
    "  private (logged in):",
    ...privLines,
    "",
    "  public:",
    ...pubLines,
    "",
    `Auth Providers: ${providersLine}`,
    "",
    "Auth Redirects:",
    "  1. signIn = /login",
    "  2. signUp = /register",
    `  3. onSignIn = ${primaryPrivateRoute}`,
    `  4. onSignUp = ${signUpRoute}`,
    "  5. onSignOut = /login",
    ...(hasRbac || hasOrg ? ["  6. on403 = /unauthorized"] : []),
    "",
    `Roles / Org: ${rolesLine}`,
  ].join("\n");
}

export function createRequirementsNodes(llm: SupportedChatModel) {
  const syncRequirements = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const existing = state.requirements ?? {
      functional: [],
      nonFunctional: [],
      assumptions: [],
      status: "pending" as const,
    };

    const conversation = state.messages
      .slice(-12)
      .map(
        (m: BaseMessage) =>
          `${m.type}: ${typeof m.content === "string" ? m.content : JSON.stringify(m.content)}`,
      )
      .join("\n");

    const prompt = buildSyncRequirementsPrompt({
      existing,
      conversation,
      canvasStateContext: state.canvasStateContext,
    });

    const parsed = await parseRequirementsWithRetry(llm, prompt, config);

    const canonicalized = canonicalizeRequirementsPayload(
      parsed ?? {
        functional: existing.functional,
        nonFunctional: existing.nonFunctional,
        assumptions: existing.assumptions,
      },
    );
    const requirements = { ...canonicalized, status: "confirmed" as const };

    const activePhase = state.phase ?? 1;

    if (state.projectId && state.convexUrl) {
      try {
        const convex = getConvexClient(state);
        await convex.mutation(api.requirements.upsert, {
          projectId: state.projectId,
          phase: activePhase,
          ...requirements,
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        console.error("[DEBUG] Error upserting requirements:", reason);
        throw new Error(`Failed to persist requirements to Convex: ${reason}`);
      }
    }

    return { requirements };
  };

  const requirementsAgent = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const activePhase = state.phase ?? 1;
    const req = state.requirements ?? DEFAULT_REQUIREMENTS;
    const meaningfulFunctional = req.functional.filter(
      (f) => !/architecture defined via approved design specification/i.test(f),
    );
    const hasBaseline =
      meaningfulFunctional.length > 0 ||
      req.nonFunctional.length > 0 ||
      req.assumptions.length > 0;

    const recentHumanInputs = state.messages
      .filter((m: BaseMessage) => m.type === "human")
      .slice(-3)
      .map((m: BaseMessage) =>
        typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? ""),
      )
      .filter(Boolean)
      .join("\n");

    const prompt = new SystemMessage(
      buildRequirementsDiscoveryPrompt({
        activePhase,
        req,
        hasBaseline,
        priorPhasesContext: state.priorPhasesContext,
        canvasStateContext: state.canvasStateContext,
        recentUserPrompt: recentHumanInputs,
      }),
    );

    console.log("[DEBUG] Node: requirementsAgent invoking LLM");
    const response = await invokeTextOnlyLLM(
      llm,
      [prompt, ...sanitizeMessages(state.messages)],
      config,
    );
    let rawContent =
      typeof response.content === "string"
        ? response.content
        : JSON.stringify(response.content ?? "");

    const draftMatch = rawContent.match(DISCOVERY_DRAFT_BLOCK_RE);
    if (draftMatch && UNFILLED_DISCOVERY_PLACEHOLDER_RE.test(draftMatch[1] ?? "")) {
      const recentHumanInputs = state.messages
        .filter((m: BaseMessage) => m.type === "human")
        .slice(-3)
        .map((m: BaseMessage) =>
          typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? ""),
        )
        .filter(Boolean)
        .join("\n");
      if (recentHumanInputs.trim()) {
        const draftPrompt = buildDraftOrEditRequirementsPrompt({
          instruction: recentHumanInputs,
          existing: {
            functional: meaningfulFunctional,
            nonFunctional: req.nonFunctional,
            assumptions: req.assumptions,
          },
          activePhase,
          priorPhasesContext: state.priorPhasesContext,
          canvasStateContext: state.canvasStateContext,
        });
        const repaired = await parseRequirementsWithRetry(llm, draftPrompt, config, 1);
        if (repaired && (repaired.functional.length > 0 || repaired.nonFunctional.length > 0)) {
          const canonicalized = canonicalizeRequirementsPayload(repaired);
          const concreteDraft = formatDiscoveryDraftFromRequirements(canonicalized);
          rawContent = rawContent.replace(
            DISCOVERY_DRAFT_BLOCK_RE,
            `<!-- DISCOVERY_DRAFT -->\n${concreteDraft}\n<!-- /DISCOVERY_DRAFT -->`,
          );
        }
      }
    }

    const markedContent = rawContent.includes("<!-- DISCOVERY_CARD -->")
      ? rawContent
      : `<!-- DISCOVERY_CARD -->\n${rawContent}`;
    return { messages: [new AIMessage(markedContent)] };
  };

  return { syncRequirements, requirementsAgent };
}
