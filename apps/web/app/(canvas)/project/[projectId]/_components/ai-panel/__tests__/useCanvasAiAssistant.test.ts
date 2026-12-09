import { describe, expect, it } from "vitest";
import type { BackendEdge, BackendNode } from "@/types/canvas";
import { GRAPH_TOOL_NAMES, serializeBackendCanvasForAI } from "../serializeCanvasForAI";
import {
  failChatSessionStream,
  startChatSessionStream,
  stopChatSessionStream,
} from "../chatSessionState";
import {
  buildDiscoveryDraftFromRequirements,
  buildDiscoveryTemplate,
  CONFIRMED_DESIGN_SPEC_MARKER,
  CONFIRMED_DISCOVERY_MARKER,
  CONFIRMED_STAGE_APPROVAL_MARKER,
  DESIGN_SPEC_CARD_MARKER,
  DISCOVERY_CARD_MARKER,
  DISCOVERY_DRAFT_END_MARKER,
  DISCOVERY_DRAFT_START_MARKER,
  extractAuthRedirectsBlock,
  extractPagesBlock,
  extractScaleLine,
  hasNodeAddingTools,
  isConfirmedDesignSpecPrompt,
  isConfirmedDiscoveryPrompt,
  isConfirmedStageApprovalPrompt,
  isDesignSpecPrompt,
  isDiscoveryPrompt,
  isPlanApprovalPrompt,
  isStageApprovalPrompt,
  parseAssistantMessageSegments,
  parseDiscoveryTemplateState,
  shouldShowPlanActionChips,
  splitDiscoveryContent,
  splitStageApprovalContent,
  STAGE_APPROVAL_CARD_MARKER,
  STAGE_APPROVAL_NOTES_MARKER,
  stripDesignSpecMarkers,
  stripDiscoveryMarkers,
} from "../aiMessageUtils";
import {
  extractPageSpecsFromCanvasNodes,
  isStructuredSecurityNfrItem,
  normalizeRouteInput,
  parseRequirementsModel,
  parseSecuritySpecState,
  serializeRequirementsModel,
  setSecurityPostureInNfr,
  setZoneGuardInNfr,
  toggleBetterAuthProviderInNfr,
  togglePageAccessLevel,
  toggleScaleTierInNfr,
} from "../requirementsUtils";
import {
  enforceCanonicalAuthSchemaInMarkdown,
  enforceCanonicalSystemSchemaInMarkdown,
  ensureCanonicalLangGraphSchemaInMarkdown,
  mergeSchemaBodyAfterEditing,
  parseDesignDoc,
  parseSchemaSection,
  schemaSectionHasLockedAuthTables,
  schemaSectionHasLockedSystemTables,
  serializeDesignDoc,
  splitSchemaBodyForEditing,
} from "../designDocUtils";

describe("serializeBackendCanvasForAI", () => {
  it("serializes modern Cluster 1-5 GraphView nodes, handles, and normalized endpoints", () => {
    const output = serializeBackendCanvasForAI(
      [
        {
          id: "webapp_1",
          type: "webApp",
          data: {
            label: "Portal",
            authMode: "better_auth",
            authNodeId: "auth_1",
            zones: [
              { id: "public", name: "Public", accessType: "public" },
              { id: "private", name: "Private", handleId: "private-in", accessType: "protected" },
            ],
          },
        },
        {
          id: "page_1",
          type: "webPage",
          data: {
            label: "Dashboard",
            compiledRoute: "/dashboard",
            zoneId: "private",
            isLayout: false,
            sections: [
              {
                id: "sec_1",
                name: "Orders",
                stateObjects: [{ id: "st_1", name: "orders", type: "Order[]" }],
                actions: [{ id: "act_1", name: "loadOrders", event: "onMount" }],
              },
            ],
          },
        },
        {
          id: "pay_1",
          type: "payments",
          data: { label: "Creem", provider: "creem" },
        },
        {
          id: "store_1",
          type: "state_store",
          data: {
            label: "Cart",
            storeName: "useCartStore",
            fields: [{ id: "f_1", name: "items", type: "string[]" }],
          },
        },
        {
          id: "svc_1",
          type: "service",
          data: { label: "Orders API" },
        },
        {
          id: "kafka_1",
          type: "kafka",
          data: {
            label: "Events",
            topics: [{ id: "t_1", name: "order.created" }],
          },
        },
      ],
      [
        {
          source: "webapp_1",
          target: "page_1",
          type: "connection",
          sourceHandle: "private-in",
          targetHandle: "page-in",
        },
      ],
      {
        endpoints: [
          {
            id: "ep_1",
            nodeId: "svc_1",
            type: "POST",
            name: "/api/orders",
          },
        ],
        events: [
          {
            id: "ev_1",
            nodeId: "svc_1",
            variant: "publish",
            name: "order.created",
          },
        ],
      },
    );

    expect(output).toContain(`handle="public-in"`);
    expect(output).toContain(`handle="private-in"`);
    expect(output).toContain(`in="section-state-in-sec_1-st_1"`);
    expect(output).toContain(`out="events-act_1"`);
    expect(output).toContain(`in="pageload-in-act_1"`);
    expect(output).toContain("injects-plugin-out");
    expect(output).toContain(`in="store-field-in-f_1", out="store-field-out-f_1"`);
    expect(output).toContain(`POST /api/orders id=ep_1 sourceHandle="endpoint-out-ep_1" targetHandle="endpoint-in-ep_1"`);
    expect(output).toContain(`in="topics:in:t_1", out="topics:out:t_1"`);
  });

  it("serializes auth node providers when stored as CanvasAuthNodeData object", () => {
    const output = serializeBackendCanvasForAI(
      [
        {
          id: "auth_1",
          type: "auth",
          data: {
            label: "Auth Service",
            providers: {
              emailPassword: { enabled: true },
              magicLink: true,
              passkey: false,
              oauth: [
                { provider: "google", enabled: true },
                { provider: "github", enabled: false },
              ],
            },
          },
        },
      ],
      [],
    );

    expect(output).toContain("providers=[emailPassword, magicLink, google]");
    expect(output).not.toContain("github");
  });
});

describe("aiMessageUtils", () => {
  it("groups consecutive tool-call markdown lines into structured tool blocks without altering prose", () => {
    const content = [
      "Building your architecture now.",
      "",
      "*🔧 Tool used: `upsert_auth_node`*Auth Server: BetterAuth",
      "*🔧 Tool used: `upsert_web_app`*WebApp: SaaS Portal",
      "*🔧 Tool used: `upsert_web_page`*WebPage: Dashboard (/dashboard)",
      "",
      "Ready! Let me know if you want to approve and proceed to stage 2.",
    ].join("\n");

    const segments = parseAssistantMessageSegments(content);
    expect(segments).toHaveLength(3);
    expect(segments[0]).toEqual({ kind: "text", content: "Building your architecture now." });
    expect(segments[1]).toEqual({
      kind: "tools",
      items: [
        { name: "upsert_auth_node", summary: "Auth Server: BetterAuth", category: "auth" },
        { name: "upsert_web_app", summary: "WebApp: SaaS Portal", category: "gateway" },
        { name: "upsert_web_page", summary: "WebPage: Dashboard (/dashboard)", category: "gateway" },
      ],
    });
    expect(segments[2]).toEqual({
      kind: "text",
      content: "Ready! Let me know if you want to approve and proceed to stage 2.",
    });
    expect(isPlanApprovalPrompt(content)).toBe(true);
    expect(isPlanApprovalPrompt("Added PostgreSQL orders table.")).toBe(false);

    // Consecutive tool calls separated by blank lines still group into one block and clean trailing colons
    const spacedTools = [
      "*🔧 Tool used: `upsert_database_and_entity`*Schema DB/Entity:",
      "",
      "*🔧 Tool used: `upsert_database_and_entity`*Schema DB/Entity: Core DB (users)",
      "",
      "*🔧 Tool used: `upsert_types_node`*Types: SharedTypes",
      "",
      "Stage 1 Summary",
    ].join("\n");
    const spacedSegments = parseAssistantMessageSegments(spacedTools);
    expect(spacedSegments).toEqual([
      {
        kind: "tools",
        items: [
          { name: "upsert_database_and_entity", summary: "Schema DB/Entity", category: "data" },
          { name: "upsert_database_and_entity", summary: "Schema DB/Entity: Core DB (users)", category: "data" },
          { name: "upsert_types_node", summary: "Types: SharedTypes", category: "state" },
        ],
      },
      { kind: "text", content: "Stage 1 Summary" },
    ]);
  });

  it("identifies discovery questionnaires and confirmed summaries without showing plan approval chips", () => {
    const legacyDiscovery = [
      "Next Steps – Please Confirm",
      "1. Pages & Zones – List the routes you need (e.g. /, /login, /dashboard) and whether each is public or private.",
      "2. Auth Methods – Which BetterAuth providers do you want?",
      "Once you provide those details, I'll generate the exact architecture plan.",
    ].join("\n");

    expect(isDiscoveryPrompt(legacyDiscovery)).toBe(true);
    expect(isPlanApprovalPrompt(legacyDiscovery)).toBe(false);

    const markedDiscovery = `${DISCOVERY_CARD_MARKER}\n1. Public or Protected?\n2. Pages?`;
    expect(isDiscoveryPrompt(markedDiscovery)).toBe(true);
    expect(isPlanApprovalPrompt(markedDiscovery)).toBe(false);

    // Targeted webpage access-control / visibility questions never trigger the full-app Discovery Card
    expect(
      isDiscoveryPrompt(
        "Access control: Who should be able to access this private webpage? (role-gated, org-gated, BetterAuth protection)",
      ),
    ).toBe(false);
    expect(
      isDiscoveryPrompt("Is this a public or private webpage?"),
    ).toBe(false);

    const confirmed = `${CONFIRMED_DISCOVERY_MARKER}\nSecurity: Protected\nPages:\n- / | Home | public`;
    expect(isDiscoveryPrompt(confirmed)).toBe(false);
    expect(isConfirmedDiscoveryPrompt(confirmed)).toBe(true);
    expect(isPlanApprovalPrompt(confirmed)).toBe(false);

    // Greeting / general chat never shows Approve Design & Build chips even if planStatus is "proposed"
    expect(
      shouldShowPlanActionChips({
        content: "Hello! How can I help you design or analyze a system architecture today?",
        planStatus: "proposed",
        isReqConfirmed: true,
        hasTools: false,
      }),
    ).toBe(false);

    // Proposed design spec blueprint renders as editable DesignSpecCard instead of loose action chips
    const blueprint =
      "- **Architecture**: Monolith\n- **SchemaView**: Postgres\nApprove to build or say what to change.";
    expect(isDesignSpecPrompt(blueprint)).toBe(true);
    expect(
      shouldShowPlanActionChips({
        content: blueprint,
        planStatus: "proposed",
        isReqConfirmed: true,
        hasTools: false,
      }),
    ).toBe(false);

    // Explicit stage-build closing approval prompt (schema_built / nodes_built) shows stage action chips
    expect(
      shouldShowPlanActionChips({
        content: "SchemaView foundations are complete. Approve to proceed to stage 2.",
        planStatus: "schema_built",
        isReqConfirmed: true,
        hasTools: true,
      }),
    ).toBe(true);

    // Marked & confirmed design spec cards
    const markedDesign = `${DESIGN_SPEC_CARD_MARKER}\n### Architecture\n- Monolith`;
    expect(isDesignSpecPrompt(markedDesign)).toBe(true);
    expect(isConfirmedDesignSpecPrompt(markedDesign)).toBe(false);
    expect(stripDesignSpecMarkers(markedDesign)).toBe("### Architecture\n- Monolith");
    expect(parseAssistantMessageSegments(markedDesign)).toEqual([
      { kind: "text", content: "### Architecture\n- Monolith" },
    ]);

    const confirmedDesign = `${CONFIRMED_DESIGN_SPEC_MARKER}\n### Architecture\n- Monolith`;
    expect(isDesignSpecPrompt(confirmedDesign)).toBe(false);
    expect(isConfirmedDesignSpecPrompt(confirmedDesign)).toBe(true);
    expect(stripDesignSpecMarkers(confirmedDesign)).toBe("### Architecture\n- Monolith");
    expect(
      shouldShowPlanActionChips({
        content: confirmedDesign,
        planStatus: "approved",
        isReqConfirmed: true,
        hasTools: false,
      }),
    ).toBe(false);

    // Stage approval cards (schema_built / nodes_built) & confirmed stage cards
    const markedStage = `${STAGE_APPROVAL_CARD_MARKER}\nSchemaView built. Ready for Stage 2?`;
    expect(
      isStageApprovalPrompt({
        content: markedStage,
        planStatus: "schema_built",
        isReqConfirmed: true,
        hasTools: true,
        isLast: true,
      }),
    ).toBe(true);
    expect(splitStageApprovalContent(markedStage)).toEqual({
      summaryContent: "SchemaView built. Ready for Stage 2?",
      notes: "",
    });

    const confirmedStage = `${CONFIRMED_STAGE_APPROVAL_MARKER}\nSchemaView built.\n${STAGE_APPROVAL_NOTES_MARKER}\nUse /home for dashboard`;
    expect(isConfirmedStageApprovalPrompt(confirmedStage)).toBe(true);
    expect(
      isStageApprovalPrompt({
        content: confirmedStage,
        planStatus: "schema_approved",
        isReqConfirmed: true,
        hasTools: true,
        isLast: true,
      }),
    ).toBe(false);
    expect(splitStageApprovalContent(confirmedStage)).toEqual({
      summaryContent: "SchemaView built.",
      notes: "Use /home for dashboard",
    });
  });

  it("builds and parses discovery templates including project scale and per-page functionality slots", () => {
    const protectedDraft = buildDiscoveryTemplate({
      posture: "protected",
      protectionMode: "server-guard",
      scaleTier: "10k–100k DAU",
      scaleTraits: ["Realtime Updates (<1s)", "Low Latency (<100ms)"],
      providers: ["Email/Password", "Google", "GitHub"],
      globalRbac: true,
      orgEnabled: true,
    });

    expect(protectedDraft).toContain("Security: Protected / Hybrid (BetterAuth v1.6, server-guard)");
    expect(protectedDraft).toContain("Scale: 10k–100k DAU, Realtime Updates (<1s), Low Latency (<100ms)");
    expect(protectedDraft).toContain("Pages:\n  private (logged in):");
    expect(protectedDraft).toContain("- /dashboard (Dashboard)\n      - <functionality:");
    expect(protectedDraft).toContain("- /admin (Admin, role-gated: admin)\n      - <functionality:");
    expect(protectedDraft).toContain("- /org (Organization, org-gated: owner, admin, member)\n      - <functionality:");
    expect(protectedDraft).toContain("- / (Landing)\n      - <functionality:");
    expect(protectedDraft).toContain("Roles / Org: Global RBAC (user, admin) + Organizations (owner, admin, member)");

    expect(extractScaleLine(protectedDraft)).toBe(
      "10k–100k DAU, Realtime Updates (<1s), Low Latency (<100ms)",
    );
    const pagesBlock = extractPagesBlock(protectedDraft);
    expect(pagesBlock).toContain("- /dashboard (Dashboard)");
    expect(pagesBlock).not.toContain("Auth Providers:");

    const parsedState = parseDiscoveryTemplateState(protectedDraft);
    expect(parsedState).toEqual({
      posture: "protected",
      protectionMode: "server-guard",
      scaleTier: "10k–100k DAU",
      scaleTraits: ["Realtime Updates (<1s)", "Low Latency (<100ms)"],
      providers: ["Email/Password", "Google", "GitHub"],
      globalRbac: true,
      orgEnabled: true,
    });

    const publicDraft = buildDiscoveryTemplate({
      posture: "public",
      protectionMode: "middleware",
      scaleTier: "~1k DAU (MVP)",
      scaleTraits: [],
      providers: [],
      globalRbac: false,
      orgEnabled: false,
    });
    expect(publicDraft).toContain("Security: Public / Unsecured (no authentication)");
    expect(publicDraft).toContain("Scale: ~1k DAU (MVP)");
    expect(publicDraft).toContain("- / (Landing)\n      - <functionality:");
    expect(parseDiscoveryTemplateState(publicDraft).posture).toBe("public");
  });

  it("extracts domain-tailored DISCOVERY_DRAFT blocks and preserves custom pages/redirects across chip toggles", () => {
    const twitterDiscovery = [
      DISCOVERY_CARD_MARKER,
      "To design your Twitter-like app, confirm scale, routes, and auth below:",
      "",
      DISCOVERY_DRAFT_START_MARKER,
      "Security: Protected / Hybrid (BetterAuth v1.6, middleware)",
      "",
      "Scale: 10k–100k DAU, High Read/Write Load, Realtime Updates (<1s)",
      "",
      "Pages:",
      "  private (logged in):",
      "    - /home (Home Feed)",
      "      - View chronological/ranked feed of followed posts, like, repost & reply",
      "    - /compose (Compose Post)",
      "      - Create text and media posts",
      "",
      "  public:",
      "    - / (Landing)",
      "      - Product overview & sign-in CTAs",
      "    - /explore (Explore)",
      "      - Search public posts & trending hashtags",
      "    - /login (Sign In)",
      "      - Sign-in form & auth provider buttons",
      "",
      "Auth Providers: Email/Password, Google",
      "",
      "Auth Redirects:",
      "  1. signIn = /login",
      "  2. signUp = /register",
      "  3. onSignIn = /home",
      "  4. onSignUp = /onboarding",
      "  5. onSignOut = /login",
      "  6. on403 = /unauthorized",
      "",
      "Roles / Org: none",
      DISCOVERY_DRAFT_END_MARKER,
    ].join("\n");

    expect(isDiscoveryPrompt(twitterDiscovery)).toBe(true);
    const split = splitDiscoveryContent(twitterDiscovery);
    expect(split.promptMarkdown).toBe(
      "To design your Twitter-like app, confirm scale, routes, and auth below:",
    );
    expect(split.suggestedDraft).toContain("- /home (Home Feed)");
    expect(split.suggestedDraft).toContain("- /explore (Explore)");
    // Reconciles missing redirect targets into Pages and drops spurious on403 when Roles / Org is none
    expect(split.suggestedDraft).toContain("- /onboarding (Onboarding)");
    expect(split.suggestedDraft).toContain("- /register (Sign Up)");
    expect(split.suggestedDraft).not.toContain("on403 = /unauthorized");
    expect(stripDiscoveryMarkers(twitterDiscovery)).toBe(split.promptMarkdown);

    // Partial streaming DISCOVERY_DRAFT hides raw draft block until closing marker arrives
    const streamingPartial = [
      DISCOVERY_CARD_MARKER,
      "Confirm scale and routes:",
      DISCOVERY_DRAFT_START_MARKER,
      "Security: Protected / Hybrid",
    ].join("\n");
    expect(splitDiscoveryContent(streamingPartial)).toEqual({
      promptMarkdown: "Confirm scale and routes:",
    });

    // Toggling RBAC preserves custom Twitter pages, keeps onSignIn=/home, and adds /admin + /unauthorized + on403
    const toggledDraft = buildDiscoveryTemplate({
      posture: "protected",
      protectionMode: "middleware",
      scaleTier: "1M+ Users",
      scaleTraits: ["High Read/Write Load", "Realtime Updates (<1s)"],
      providers: ["Email/Password", "Google"],
      globalRbac: true,
      orgEnabled: false,
      existingPagesBlock: extractPagesBlock(split.suggestedDraft ?? ""),
      existingAuthRedirects: extractAuthRedirectsBlock(split.suggestedDraft ?? ""),
    });
    expect(toggledDraft).toContain("- /home (Home Feed)");
    expect(toggledDraft).toContain("- /explore (Explore)");
    expect(toggledDraft).toContain("- /admin (Admin, role-gated: admin)");
    expect(toggledDraft).toContain("- /unauthorized (Unauthorized)");
    expect(toggledDraft).toContain("3. onSignIn = /home");
    expect(toggledDraft).toContain("6. on403 = /unauthorized");

    // Default template never references /onboarding when /onboarding is not in default Pages
    const defaultTemplate = buildDiscoveryTemplate({
      posture: "protected",
      protectionMode: "middleware",
      scaleTier: "~1k DAU (MVP)",
      scaleTraits: [],
      providers: ["Email/Password"],
      globalRbac: false,
      orgEnabled: false,
    });
    expect(defaultTemplate).toContain("4. onSignUp = /dashboard");
    expect(defaultTemplate).not.toContain("/onboarding");
    expect(defaultTemplate).not.toContain("on403");
  });
});

describe("requirementsUtils", () => {
  it("parses and serializes developer Page cards with role/org/payment gates and Scale NFRs cleanly", () => {
    const model = parseRequirementsModel({
      functional: [
        "[Page / | Landing | public] Hero banner and pricing preview",
        "[Page /admin | Admin Panel | role-gated: admin, support] Review audit logs",
        "[Page /team | Team Workspace | org-gated: owner, admin] Manage org members",
        "[Page /pro | Pro Reports | payment-gated: pro, enterprise] Export analytics",
        "[Page /enterprise | Enterprise Console | private + role-gated: admin + org-gated: owner + payment-gated: enterprise] Manage enterprise org billing",
        "Legacy behavior bullet",
      ],
      nonFunctional: ["Organizations / Multi-Tenant", "10k–100k DAU"],
    });

    expect(model.pages).toHaveLength(6);
    expect(model.pages[0]?.route).toBe("/");
    expect(model.pages[0]?.access).toEqual(["public"]);
    expect(model.pages[1]?.access).toEqual(["role-gated"]);
    expect(model.pages[1]?.roleTargets).toEqual(["admin", "support"]);
    expect(model.pages[2]?.access).toEqual(["org-gated"]);
    expect(model.pages[2]?.orgRoleTargets).toEqual(["owner", "admin"]);
    expect(model.pages[3]?.access).toEqual(["payment-gated"]);
    expect(model.pages[3]?.planTargets).toEqual(["pro", "enterprise"]);
    expect(model.pages[4]?.access).toEqual([
      "private",
      "role-gated",
      "org-gated",
      "payment-gated",
    ]);
    expect(model.pages[4]?.roleTargets).toEqual(["admin"]);
    expect(model.pages[4]?.orgRoleTargets).toEqual(["owner"]);
    expect(model.pages[4]?.planTargets).toEqual(["enterprise"]);
    expect(model.pages[5]?.route).toBe("/app");

    const serialized = serializeRequirementsModel(model);
    expect(serialized.functional).toEqual([
      "[Page / | Landing | public] Hero banner and pricing preview",
      "[Page /admin | Admin Panel | role-gated: admin, support] Review audit logs",
      "[Page /team | Team Workspace | org-gated: owner, admin] Manage org members",
      "[Page /pro | Pro Reports | payment-gated: pro, enterprise] Export analytics",
      "[Page /enterprise | Enterprise Console | private + role-gated: admin + org-gated: owner + payment-gated: enterprise] Manage enterprise org billing",
      "[Page /app | Core App | private] Legacy behavior bullet",
    ]);
    expect(serialized.nonFunctional).toEqual(["Organizations / Multi-Tenant", "10k–100k DAU"]);

    expect(togglePageAccessLevel(["public"], "private")).toEqual(["private"]);
    expect(togglePageAccessLevel(["private"], "payment-gated")).toEqual([
      "private",
      "payment-gated",
    ]);
    expect(togglePageAccessLevel(["private", "payment-gated"], "public")).toEqual([
      "public",
    ]);
    expect(togglePageAccessLevel(["private"], "private")).toEqual(["public"]);
  });

  it("parses bracketed page entries missing the Page keyword and unwraps entries trapped under /app Core App", () => {
    const model = parseRequirementsModel({
      functional: [
        "[ / | Landing Page | public ] Should be able to display a hero overview",
        "[ /not-found | Not Found Page | public ] Should be able to display a 404 fallback page",
        "[Page /app | Core App | private] [ /login | Sign In Page | public ] Should be able to display a sign-in form",
        "[Page /app | Core App | private] [ /dashboard | Dashboard | private ] Should be able to view KPIs",
        "[ /chat/[id] | Chat Thread | private ] Should be able to stream replies",
        "[Page /app | Core App | private] Legacy app behavior",
      ],
      nonFunctional: ["Protected / Hybrid"],
    });

    expect(model.pages.map((p) => p.route)).toEqual([
      "/",
      "/not-found",
      "/login",
      "/dashboard",
      "/chat/[id]",
      "/app",
    ]);
    expect(model.pages[0]?.name).toBe("Landing Page");
    expect(model.pages[0]?.access).toEqual(["public"]);
    expect(model.pages[0]?.features).toEqual(["Should be able to display a hero overview"]);
    expect(model.pages[2]?.name).toBe("Sign In Page");
    expect(model.pages[2]?.access).toEqual(["public"]);
    expect(model.pages[3]?.name).toBe("Dashboard");
    expect(model.pages[3]?.access).toEqual(["private"]);
    expect(model.pages[4]?.name).toBe("Chat Thread");
    expect(model.pages[4]?.access).toEqual(["private"]);
    expect(model.pages[5]?.features).toEqual(["Legacy app behavior"]);

    const serialized = serializeRequirementsModel(model);
    expect(serialized.functional).toEqual([
      "[Page / | Landing Page | public] Should be able to display a hero overview",
      "[Page /not-found | Not Found Page | public] Should be able to display a 404 fallback page",
      "[Page /login | Sign In Page | public] Should be able to display a sign-in form",
      "[Page /dashboard | Dashboard | private] Should be able to view KPIs",
      "[Page /chat/[id] | Chat Thread | private] Should be able to stream replies",
      "[Page /app | Core App | private] Legacy app behavior",
    ]);
  });

  it("extracts page specs including roles, org roles, and plans from GraphView webPage nodes", () => {
    const nodes: BackendNode[] = [
      {
        id: "layout_1",
        type: "webPage",
        position: { x: 0, y: 0 },
        fractionalIndex: "a0",
        data: { label: "layout", isLayout: true, route: "/dashboard" },
      },
      {
        id: "page_1",
        type: "webPage",
        position: { x: 100, y: 0 },
        fractionalIndex: "a1",
        data: {
          label: "Orders",
          route: "/orders",
          accessType: "role-gated",
          allowedRoles: ["admin", "ops"],
          sections: [
            {
              id: "sec_1",
              name: "Orders Table",
              renderMode: "client",
              loadStrategy: "eager",
              stateObjects: [],
              componentBindings: [],
              actions: [
                {
                  id: "act_1",
                  name: "loadOrders",
                  event: "onMount",
                  actionSteps: [],
                },
              ],
            },
          ],
        },
      },
    ];

    const specs = extractPageSpecsFromCanvasNodes(nodes);
    expect(specs).toHaveLength(1);
    expect(specs[0]?.route).toBe("/orders");
    expect(specs[0]?.access).toEqual(["role-gated"]);
    expect(specs[0]?.roleTargets).toEqual(["admin", "ops"]);
    expect(specs[0]?.features).toEqual(["Orders Table: loadOrders"]);
  });

  it("normalizes page routes with spaces into kebab-case slugs", () => {
    expect(normalizeRouteInput("demo page")).toBe("/demo-page");
    expect(normalizeRouteInput("/Demo   Page")).toBe("/demo-page");
    expect(normalizeRouteInput("admin / user roles")).toBe("/admin/user-roles");
    expect(normalizeRouteInput("/orders/[orderId]")).toBe("/orders/[orderId]");
    expect(normalizeRouteInput("/")).toBe("/");

    const parsed = parseRequirementsModel({
      functional: ["[Page /demo page | Demo Page | public] Shows product preview"],
      nonFunctional: [],
    });
    expect(parsed.pages[0]?.route).toBe("/demo-page");
  });

  it("extracts legacy label-based routes, skips layout nodes, and infers private access from zone edges", () => {
    const nodes: BackendNode[] = [
      {
        id: "webapp_1",
        type: "webApp",
        position: { x: 0, y: 0 },
        fractionalIndex: "a0",
        data: { label: "web" },
      },
      {
        id: "layout_legacy",
        type: "webPage",
        position: { x: 100, y: 0 },
        fractionalIndex: "a1",
        data: { label: "layout" },
      },
      {
        id: "login_page",
        type: "webPage",
        position: { x: 100, y: 100 },
        fractionalIndex: "a2",
        data: { label: "/login" },
      },
      {
        id: "new_page",
        type: "webPage",
        position: { x: 100, y: 200 },
        fractionalIndex: "a3",
        data: { label: "/new", route: "/new" },
      },
    ];
    const edges: BackendEdge[] = [
      {
        id: "e_pub",
        type: "connection",
        fractionalIndex: "a0",
        source: "webapp_1",
        target: "login_page",
        sourceHandle: "public-in",
        targetHandle: "page-in",
      },
      {
        id: "e_priv",
        type: "connection",
        fractionalIndex: "a1",
        source: "webapp_1",
        target: "new_page",
        sourceHandle: "private-in",
        targetHandle: "page-in",
      },
    ];

    const specs = extractPageSpecsFromCanvasNodes(nodes, edges);
    expect(specs.map((s) => ({ route: s.route, name: s.name, access: s.access }))).toEqual([
      { route: "/login", name: "Login", access: ["public"] },
      { route: "/new", name: "New", access: ["private"] },
    ]);
  });

  it("extracts access policies and role/org/plan targets from WebApp zone rule conditions & nested zones", () => {
    const nodes: BackendNode[] = [
      {
        id: "webapp_zones",
        type: "webApp",
        position: { x: 0, y: 0 },
        fractionalIndex: "a0",
        data: {
          label: "web",
          zones: [
            {
              id: "zone-public",
              name: "Public Section",
              handleId: "public-in",
              accessType: "public",
            },
            {
              id: "zone-org",
              name: "Org Workspace",
              handleId: "zone-org-in",
              accessType: "protected",
              rule: {
                id: "r1",
                scope: "zone",
                conditions: {
                  kind: "leaf",
                  condition: { type: "orgRole", op: "in", values: ["owner", "admin"] },
                },
                redirects: { default: "/login" },
              },
            },
            {
              id: "zone-pro",
              parentId: "zone-org",
              name: "Billing Tier",
              handleId: "zone-pro-in",
              accessType: "protected",
              rule: {
                id: "r2",
                scope: "zone",
                conditions: {
                  kind: "leaf",
                  condition: { type: "plan", op: "in", values: ["pro", "enterprise"] },
                },
                redirects: { default: "/pricing" },
              },
            },
            {
              id: "zone-admin",
              name: "Admin Section",
              handleId: "zone-admin-in",
              accessType: "protected",
              rule: {
                id: "r3",
                scope: "zone",
                conditions: {
                  kind: "leaf",
                  condition: {
                    type: "customClaim",
                    key: "role",
                    op: "in",
                    values: ["admin", "moderator"],
                  },
                },
                redirects: { default: "/unauthorized" },
              },
            },
          ],
        },
      },
      {
        id: "org_page",
        type: "webPage",
        position: { x: 200, y: 0 },
        fractionalIndex: "a1",
        data: { label: "/members", accessType: "public" },
      },
      {
        id: "pro_page",
        type: "webPage",
        position: { x: 200, y: 100 },
        fractionalIndex: "a2",
        data: { label: "/analytics", zoneId: "zone-pro" },
      },
      {
        id: "admin_page",
        type: "webPage",
        position: { x: 200, y: 200 },
        fractionalIndex: "a3",
        data: { label: "/moderation", zoneId: "zone-admin" },
      },
    ];
    const edges: BackendEdge[] = [
      {
        id: "e_org",
        type: "connection",
        fractionalIndex: "a0",
        source: "webapp_zones",
        target: "org_page",
        sourceHandle: "zone-org-in",
        targetHandle: "page-in",
      },
    ];

    const specs = extractPageSpecsFromCanvasNodes(nodes, edges);
    expect(specs).toHaveLength(3);
    expect(specs[0]?.route).toBe("/members");
    expect(specs[0]?.access).toEqual(["org-gated"]);
    expect(specs[0]?.orgRoleTargets).toEqual(["owner", "admin"]);
    expect(specs[1]?.route).toBe("/analytics");
    expect(specs[1]?.access).toEqual(["org-gated", "payment-gated"]);
    expect(specs[1]?.orgRoleTargets).toEqual(["owner", "admin"]);
    expect(specs[1]?.planTargets).toEqual(["pro", "enterprise"]);
    expect(specs[2]?.route).toBe("/moderation");
    expect(specs[2]?.access).toEqual(["role-gated"]);
    expect(specs[2]?.roleTargets).toEqual(["admin", "moderator"]);
  });

  it("parses and serializes external clients and webhook consumers", () => {
    const parsed = parseRequirementsModel({
      functional: [
        "[Page / | Landing | public] View product overview",
        "[Client cli | Admin CLI] Authenticate with API key",
        "[Client cli | Admin CLI] Export audit logs",
        "[Webhook stripe | Billing Events] payment.succeeded, subscription.cancelled",
        "[Webhook github | Repo Sync] push, pull_request",
      ],
      nonFunctional: ["~1k DAU (MVP)"],
    });

    expect(parsed.pages).toHaveLength(1);
    expect(parsed.clients).toEqual([
      {
        id: "req-client-cli::admin cli",
        clientType: "cli",
        name: "Admin CLI",
        capabilities: ["Authenticate with API key", "Export audit logs"],
      },
    ]);
    expect(parsed.webhooks).toEqual([
      {
        id: "req-webhook-stripe::billing events",
        platform: "stripe",
        name: "Billing Events",
        events: ["payment.succeeded", "subscription.cancelled"],
      },
      {
        id: "req-webhook-github::repo sync",
        platform: "github",
        name: "Repo Sync",
        events: ["push", "pull_request"],
      },
    ]);

    const serialized = serializeRequirementsModel(parsed);
    expect(serialized.functional).toEqual([
      "[Page / | Landing | public] View product overview",
      "[Client cli | Admin CLI] Authenticate with API key",
      "[Client cli | Admin CLI] Export audit logs",
      "[Webhook stripe | Billing Events] payment.succeeded, subscription.cancelled",
      "[Webhook github | Repo Sync] push, pull_request",
    ]);
  });
});

describe("designDocUtils", () => {
  it("parses markdown architecture plans into visual sections and round-trips edits/deletions", () => {
    const markdown = [
      "**Phase 1 – Simple Chat App Architecture**",
      "",
      "**Architecture**",
      "- Monolith (Next.js v16 + Node.js API) – hybrid protected",
      "",
      "**SchemaView (Data Storage & Auth Tables)**",
      "- PostgreSQL: BetterAuth core tables + chats, messages",
      "- Redis: pub/sub for real-time messaging",
      "",
      "- **GraphView Cluster 1 – WebApp, Pages & Security**:",
      "  - webApp: Next.js app",
      "  - Zones: public (/), private (/dashboard)",
    ].join("\n");

    const parsed = parseDesignDoc(markdown);
    expect(parsed.title).toBe("Phase 1 – Simple Chat App Architecture");
    expect(parsed.sections).toHaveLength(3);
    expect(parsed.sections[0]?.category).toBe("architecture");
    expect(parsed.sections[1]?.category).toBe("schema");
    expect(parsed.sections[1]?.itemCount).toBe(2);
    expect(parsed.sections[2]?.category).toBe("frontend");

    // Delete middle section and serialize
    const remaining = serializeDesignDoc({
      ...parsed,
      sections: parsed.sections.filter((_, idx) => idx !== 1),
    });
    expect(remaining).toContain("## Phase 1 – Simple Chat App Architecture");
    expect(remaining).toContain("### Architecture");
    expect(remaining).not.toContain("SchemaView");
    expect(remaining).toContain("### GraphView Cluster 1 – WebApp, Pages & Security");
  });

  it("keeps nested bold subheadings like PostgreSQL/Redis and AuthService inside their parent section", () => {
    const markdown = [
      "**Architecture**",
      "- Monolith / Hybrid (BetterAuth v1.6 + server-guard)",
      "",
      "**SchemaView (Data Storage & Auth Tables)**",
      "**PostgreSQL**",
      "- users (id, email)",
      "- orgs (id, name)",
      "**Redis**",
      "- session cache",
      "",
      "**GraphView Clusters 2-4 — Services, Pipelines & Transforms**",
      "**AuthService**",
      "- POST /api/auth/login",
      "**UsersService**",
      "- GET /api/users/me",
    ].join("\n");

    const parsed = parseDesignDoc(markdown);
    expect(parsed.sections).toHaveLength(3);
    expect(parsed.sections[0]?.title).toBe("Architecture");
    expect(parsed.sections[1]?.title).toBe("SchemaView (Data Storage & Auth Tables)");
    expect(parsed.sections[1]?.body).toContain("**PostgreSQL**");
    expect(parsed.sections[1]?.body).toContain("**Redis**");
    expect(parsed.sections[1]?.itemCount).toBe(3);
    expect(parsed.sections[2]?.title).toBe(
      "GraphView Clusters 2-4 — Services, Pipelines & Transforms",
    );
    expect(parsed.sections[2]?.body).toContain("**AuthService**");
    expect(parsed.sections[2]?.body).toContain("**UsersService**");
  });

  it("keeps unindented bullet subheadings like '- **PostgreSQL**' inside SchemaView instead of leaving SchemaView empty", () => {
    const markdown = [
      "**Architecture**",
      "Monolith / Hybrid (public & protected zones, server-guard)",
      "",
      "**SchemaView (Data Storage & Auth Tables)**  ",
      "- **PostgreSQL**  ",
      "  - `users` (id PK, email, password_hash, created_at)  ",
      "  - `organizations` (id PK, name, created_at)  ",
      "  - `org_members` (id PK, user_id FK -> users.id, org_id FK -> organizations.id, role enum('owner','admin','member'), joined_at)  ",
      "  - `sessions` (id PK, user_id FK, token, expires_at)  ",
      "  - `payments` (id PK, user_id FK, plan, status, started_at, ended_at)  ",
      "  - *BetterAuth v1.6* auto-provisioned tables (`auth_users`, `auth_sessions`, `auth_organizations`, etc.)  ",
      "  - *LangGraph checkpointer* tables auto-provisioned if enabled",
      "- **Redis**",
      "  - session cache",
      "",
      "**GraphView Cluster 1 — WebApp, Pages & Security**",
      "- `webApp`: Next.js v16 app",
    ].join("\n");

    const parsed = parseDesignDoc(markdown);
    expect(parsed.sections).toHaveLength(3);
    expect(parsed.sections[0]?.title).toBe("Architecture");
    expect(parsed.sections[1]?.title).toBe("SchemaView (Data Storage & Auth Tables)");
    expect(parsed.sections[1]?.body).toContain("- **PostgreSQL**");
    expect(parsed.sections[1]?.body).toContain("`users` (id PK");
    expect(parsed.sections[1]?.body).toContain("- **Redis**");
    expect(parsed.sections[1]?.itemCount).toBe(10);
    expect(parsed.sections[2]?.title).toBe("GraphView Cluster 1 — WebApp, Pages & Security");
  });

  it("does not swallow SchemaView as a doc banner and nests deeper ### subheadings under ## sections", () => {
    const boldOnly = [
      "**SchemaView (Data Storage & Auth Tables)**",
      "- **PostgreSQL**",
      "  - `users` (id PK)",
    ].join("\n");

    const parsedBold = parseDesignDoc(boldOnly);
    expect(parsedBold.title).toBeUndefined();
    expect(parsedBold.sections).toHaveLength(1);
    expect(parsedBold.sections[0]?.title).toBe("SchemaView (Data Storage & Auth Tables)");
    expect(parsedBold.sections[0]?.body).toContain("- **PostgreSQL**");

    const markdownHeadings = [
      "## Architecture",
      "- Monolith",
      "",
      "## SchemaView (Data Storage & Auth Tables)",
      "### PostgreSQL",
      "- `users` (id PK)",
    ].join("\n");

    const parsedMd = parseDesignDoc(markdownHeadings);
    expect(parsedMd.sections).toHaveLength(2);
    expect(parsedMd.sections[1]?.title).toBe("SchemaView (Data Storage & Auth Tables)");
    expect(parsedMd.sections[1]?.body).toContain("### PostgreSQL");
    expect(parsedMd.sections[1]?.body).toContain("`users` (id PK)");
  });

  it("parses flat and grouped SchemaView bodies into structured stores, columns, and index pills", () => {
    const flatBody = [
      "**Engine**: PostgreSQL",
      "user | Indexes: idx_user_email(email, unique)",
      "session | Indexes: idx_session_userId(userId), idx_session_token(token, unique),",
      "idx_session_activeOrganizationId(activeOrganizationId)",
      "`projects` (id PK, ownerId FK->user.id, name) | Indexes: idx_projects_ownerId(ownerId)",
    ].join("\n");

    const flatGroups = parseSchemaSection(flatBody);
    expect(flatGroups).toHaveLength(1);
    expect(flatGroups[0]?.title).toBe("PostgreSQL");
    expect(flatGroups[0]?.kind).toBe("relational");
    expect(flatGroups[0]?.tables).toHaveLength(3);
    expect(flatGroups[0]?.tables[0]).toMatchObject({
      name: "user",
      isCanonicalAuthOrBilling: true,
      columnsSource: "canonical",
      indexes: [{ name: "idx_user_email", columns: "email", isUnique: true }],
    });
    expect(flatGroups[0]?.tables[0]?.columns.some((c) => c.name === "email" && c.isUnique)).toBe(true);
    expect(flatGroups[0]?.tables[0]?.columns.some((c) => c.name === "id" && c.isPrimaryKey)).toBe(true);
    expect(flatGroups[0]?.tables[1]?.indexes).toEqual([
      { name: "idx_session_userId", columns: "userId", isUnique: false },
      { name: "idx_session_token", columns: "token", isUnique: true },
      { name: "idx_session_activeOrganizationId", columns: "activeOrganizationId", isUnique: false },
    ]);
    expect(flatGroups[0]?.tables[1]?.columnsSource).toBe("canonical");
    expect(
      flatGroups[0]?.tables[1]?.columns.some(
        (c) => c.name === "userId" && c.isForeignKey && c.references === "user.id",
      ),
    ).toBe(true);
    expect(flatGroups[0]?.tables[2]).toMatchObject({
      name: "projects",
      columnsSource: "explicit",
      columnsSummary: "id PK, ownerId FK->user.id, name",
      isCanonicalAuthOrBilling: false,
    });
    expect(flatGroups[0]?.tables[2]?.columns).toEqual([
      { name: "id", type: undefined, isPrimaryKey: true, isForeignKey: false, isUnique: false, references: undefined },
      { name: "ownerId", type: undefined, isPrimaryKey: false, isForeignKey: true, isUnique: false, references: "user.id" },
      { name: "name", type: undefined, isPrimaryKey: false, isForeignKey: false, isUnique: false, references: undefined },
    ]);

    const groupedBody = [
      "### PostgreSQL — App Tables",
      "- `messages` (id PK, channelId FK->channel.id, body) | Indexes: idx_messages_channelId(channelId)",
      "",
      "### PostgreSQL — Auth & Billing Tables",
      "- `user` [core]: id (PK), email (UQ) | Indexes: idx_user_email(email, unique)",
      "",
      "### Redis",
      "- `channel:{id}` pub/sub stream for live updates",
    ].join("\n");

    const multiGroups = parseSchemaSection(groupedBody);
    expect(multiGroups).toHaveLength(3);
    expect(multiGroups[0]?.title).toBe("PostgreSQL — App Tables");
    expect(multiGroups[0]?.tables[0]?.isCanonicalAuthOrBilling).toBe(false);
    expect(multiGroups[1]?.title).toBe("PostgreSQL — Auth & Billing Tables");
    expect(multiGroups[1]?.tables[0]?.category).toBe("core");
    expect(multiGroups[1]?.tables[0]?.isCanonicalAuthOrBilling).toBe(true);
    expect(multiGroups[2]?.kind).toBe("redis");
    expect(multiGroups[2]?.notes).toHaveLength(1);
  });
});

describe("buildDiscoveryDraftFromRequirements", () => {
  it("preserves defined routes, access gates, and scale from requirements instead of falling back to generic /dashboard", () => {
    const draft = buildDiscoveryDraftFromRequirements({
      functional: [
        "[Page /login | Sign In | public] Sign in with credentials",
        "[Page /register | Sign Up | public] Create a new account",
        "[Page /unauthorized | Unauthorized | public] Access denied page",
        "[Page /dashboard | User Dashboard | private] View joined servers and friends",
        "[Page /servers | Server List | private] Browse or create servers",
        "[Page /servers/id | Server Home | private + org-gated: owner, admin, member] View channels and members",
        "[Page /servers/id/channels/channelId | Channel | private + org-gated: owner, admin, member] Send real-time messages",
        "[Page /servers/id/voice | Voice Channel | private + org-gated: owner, admin, member] Join live voice room",
        "[Page /profile | User Profile | private] Edit display name and avatar",
        "[Page /settings | Account Settings | private] Configure notifications and security",
      ],
      nonFunctional: [
        "10k–100k DAU",
        "Realtime Updates (<1s)",
        "BetterAuth v1.6 (Email/Password, Google)",
        "Organizations / Multi-Tenant",
      ],
    });

    expect(draft).toBeDefined();
    expect(draft).toContain("Scale: 10k–100k DAU, Realtime Updates (<1s)");
    expect(draft).toContain("- /servers (Server List)");
    expect(draft).toContain(
      "- /servers/id (Server Home, private + org-gated: owner, admin, member)",
    );
    expect(draft).toContain(
      "- /servers/id/channels/channelid (Channel, private + org-gated: owner, admin, member)",
    );
    expect(draft).toContain(
      "- /servers/id/voice (Voice Channel, private + org-gated: owner, admin, member)",
    );
    expect(draft).toContain("- /profile (User Profile)");
    expect(draft).toContain("- /settings (Account Settings)");
    expect(draft).toContain("- /unauthorized (Unauthorized)");
    expect(draft).toContain("Auth Providers: Email/Password, Google");
    expect(draft).toContain("6. on403 = /unauthorized");
    expect(draft).toContain("Organizations (owner, admin, member)");
    expect(draft).not.toContain("<functionality:");
  });

  it("persists and toggles Security Posture, BetterAuth v1.6 providers, Zone Guard, and Scale Tier cleanly in nonFunctional", () => {
    let nfr = setSecurityPostureInNfr([], "protected");
    expect(nfr).toContain("Protected / Hybrid");
    expect(nfr).toContain("BetterAuth: Email/Password");
    expect(nfr).toContain("Zone Guard: middleware");

    nfr = toggleBetterAuthProviderInNfr(nfr, "Google");
    nfr = toggleBetterAuthProviderInNfr(nfr, "Two-Factor (2FA)");
    nfr = setZoneGuardInNfr(nfr, "server-guard");
    nfr = toggleScaleTierInNfr(nfr, "10k–100k DAU");
    nfr = toggleScaleTierInNfr(nfr, "1M+ Users");

    const parsed = parseSecuritySpecState(nfr, true);
    expect(parsed.posture).toBe("protected");
    expect(parsed.providers).toEqual(["Email/Password", "Google", "Two-Factor (2FA)"]);
    expect(parsed.guardMode).toBe("server-guard");
    expect(nfr).toContain("1M+ Users");
    expect(nfr).not.toContain("10k–100k DAU");
    expect(isStructuredSecurityNfrItem("BetterAuth: Google")).toBe(true);
    expect(isStructuredSecurityNfrItem("1M+ Users")).toBe(false);

    const publicNfr = setSecurityPostureInNfr(nfr, "public");
    expect(publicNfr).toContain("Public / Unsecured");
    expect(publicNfr).not.toContain("Protected / Hybrid");
    expect(publicNfr).not.toContain("BetterAuth: Google");
    expect(parseSecuritySpecState(publicNfr, false).posture).toBe("public");
  });
});

describe("designDocUtils fixed BetterAuth schema protection", () => {
  const sampleDesign = [
    "## Architecture",
    "- **Pattern**: Monolithic service",
    "",
    "## SchemaView (Data Storage & Auth Tables)",
    "",
    "### PostgreSQL — App Tables",
    "- `conversations` (id PK, userId FK->user.id, title) | Indexes: idx_conversations_userId(userId)",
    "",
    "### PostgreSQL — Auth & Billing Tables",
    "- **`user`** [auth] | Indexes: idx_user_email(email, unique)",
    "- **`session`** [auth] | Indexes: idx_session_userId(userId), idx_session_token(token, unique)",
    "- **`subscription`** [payments] | Indexes: idx_subscription_userId(userId)",
    "",
    "### Redis",
    "- Pub/Sub: `chat:{conversationId}:messages`",
  ].join("\n");

  it("splits canonical BetterAuth tables out of editable SchemaView body and merges them back intact", () => {
    const parsed = parseDesignDoc(sampleDesign);
    const schemaSec = parsed.sections.find((s) => s.category === "schema")!;
    expect(schemaSectionHasLockedAuthTables(schemaSec.body)).toBe(true);

    const split = splitSchemaBodyForEditing(schemaSec.body);
    expect(split.editableBody).toContain("`conversations`");
    expect(split.editableBody).toContain("`subscription`");
    expect(split.editableBody).not.toContain("`user`");
    expect(split.editableBody).not.toContain("`session`");
    expect(split.lockedAuthLines).toHaveLength(2);
    expect(split.lockedAuthBody).toContain("`user`");
    expect(split.lockedAuthBody).toContain("`session`");

    // User adds a new app table in editableBody
    const editedBody = split.editableBody.replace(
      "- `conversations` (id PK, userId FK->user.id, title) | Indexes: idx_conversations_userId(userId)",
      "- `conversations` (id PK, userId FK->user.id, title) | Indexes: idx_conversations_userId(userId)\n- `messages` (id PK, conversationId FK->conversations.id, body) | Indexes: idx_messages_conversationId(conversationId)",
    );
    const merged = mergeSchemaBodyAfterEditing(editedBody, split);
    expect(merged).toContain("`messages`");
    expect(merged).toContain("- **`user`** [auth] | Indexes: idx_user_email(email, unique)");
    expect(merged).toContain("- **`session`** [auth] | Indexes: idx_session_userId(userId), idx_session_token(token, unique)");
    expect(merged).toContain("- **`subscription`** [payments]");
  });

  it("restores modified or deleted canonical BetterAuth tables when saving raw markdown", () => {
    const tampered = sampleDesign
      .replace(
        "- **`user`** [auth] | Indexes: idx_user_email(email, unique)",
        "- **`user`** (id PK, username) | Indexes: idx_user_username(username)",
      )
      .replace(
        "- **`session`** [auth] | Indexes: idx_session_userId(userId), idx_session_token(token, unique)\n",
        "",
      );

    const { markdown: enforced, restoredTables } =
      enforceCanonicalAuthSchemaInMarkdown(tampered, sampleDesign);

    expect(restoredTables).toEqual(expect.arrayContaining(["user", "session"]));
    expect(enforced).toContain("- **`user`** [auth] | Indexes: idx_user_email(email, unique)");
    expect(enforced).toContain("- **`session`** [auth] | Indexes: idx_session_userId(userId), idx_session_token(token, unique)");
    expect(enforced).not.toContain("idx_user_username");
  });

  it("auto-populates, splits, merges, and protects canonical LangGraph checkpointer DB schema config just like BetterAuth", () => {
    const designWithLangGraphOnly = [
      "## Architecture",
      "- **Pattern**: Agentic monolith",
      "",
      "## SchemaView (Data Storage & Auth Tables)",
      "",
      "### PostgreSQL — App Tables",
      "- `conversations` (id PK, userId FK->user.id, title) | Indexes: idx_conversations_userId(userId)",
      "",
      "## LangGraphStudioView",
      "- AI Agent (`SupportCopilot`) with `postgres` checkpointer",
    ].join("\n");

    const ensured = ensureCanonicalLangGraphSchemaInMarkdown(designWithLangGraphOnly);
    expect(ensured.addedTables).toEqual([
      "checkpoints",
      "checkpoint_blobs",
      "checkpoint_writes",
      "checkpoint_migrations",
    ]);
    expect(ensured.markdown).toContain("### PostgreSQL — LangGraph Checkpointer Tables");
    expect(ensured.markdown).toContain("- **`checkpoints`** [langgraph]");

    const parsed = parseDesignDoc(ensured.markdown);
    const schemaSec = parsed.sections.find((s) => s.category === "schema")!;
    expect(schemaSectionHasLockedSystemTables(schemaSec.body)).toBe(true);

    const groups = parseSchemaSection(schemaSec.body);
    const lgGroup = groups.find((g) => /langgraph/i.test(g.title))!;
    expect(lgGroup).toBeDefined();
    expect(lgGroup.tables.map((t) => t.name)).toEqual([
      "checkpoints",
      "checkpoint_blobs",
      "checkpoint_writes",
      "checkpoint_migrations",
    ]);
    expect(lgGroup.tables[0]?.isCanonicalLangGraph).toBe(true);
    expect(lgGroup.tables[0]?.columnsSource).toBe("canonical");
    expect(lgGroup.tables[0]?.columns.some((c) => c.name === "thread_id" && c.isPrimaryKey)).toBe(true);

    const split = splitSchemaBodyForEditing(schemaSec.body);
    expect(split.editableBody).toContain("`conversations`");
    expect(split.editableBody).not.toContain("`checkpoints`");
    expect(split.lockedLangGraphLines).toHaveLength(4);
    expect(split.lockedLangGraphBody).toContain("`checkpoints`");

    const merged = mergeSchemaBodyAfterEditing(split.editableBody, split);
    expect(merged).toContain("`conversations`");
    expect(merged).toContain("`checkpoints`");
    expect(merged).toContain("`checkpoint_migrations`");

    const tampered = ensured.markdown.replace(
      /^- \*\*`checkpoints`\*\*.*$/m,
      "- **`checkpoints`** (id PK, custom_col) | Indexes: idx_custom(custom_col)",
    );
    const { markdown: restored, restoredLangGraphTables } =
      enforceCanonicalSystemSchemaInMarkdown(tampered, ensured.markdown);
    expect(restoredLangGraphTables).toContain("checkpoints");
    expect(restored).not.toContain("idx_custom");
    expect(restored).toContain("idx_checkpoints_thread_id");
  });

  it("classifies upsert_langgraph_studio_graph as a GraphView agent tool", () => {
    expect(GRAPH_TOOL_NAMES.has("upsert_langgraph_studio_graph")).toBe(true);
    const segments = parseAssistantMessageSegments(
      "*🔧 Tool used: `upsert_langgraph_studio_graph`*LangGraph Studio: lg_1",
    );
    expect(segments).toEqual([
      {
        kind: "tools",
        items: [
          {
            name: "upsert_langgraph_studio_graph",
            summary: "LangGraph Studio: lg_1",
            category: "agent",
          },
        ],
      },
    ]);
  });

  it("parses running and failed tool activity markers with error reasons", () => {
    const content = [
      "*⏳ Tool running: `inspect_canvas_graph`*inspect_canvas_graph",
      "*❌ Tool failed: `upsert_web_page_section`*Page Section: Check Service Health :: Received tool input did not match expected schema",
      "*🔧 Tool used: `upsert_service_endpoint`*Endpoint: GET /health",
    ].join("\n");

    const segments = parseAssistantMessageSegments(content);
    expect(segments).toEqual([
      {
        kind: "tools",
        items: [
          {
            name: "inspect_canvas_graph",
            summary: "inspect_canvas_graph",
            category: "inspect",
            status: "running",
          },
          {
            name: "upsert_web_page_section",
            summary: "Page Section: Check Service Health",
            category: "gateway",
            status: "error",
            error: "Received tool input did not match expected schema",
          },
          {
            name: "upsert_service_endpoint",
            summary: "Endpoint: GET /health",
            category: "service",
          },
        ],
      },
    ]);
  });

  it("finalizes pending running tool markers as failed when failChatSessionStream or stopChatSessionStream runs", () => {
    const initial = startChatSessionStream(undefined, {
      userMessage: "add a check health button",
      baselineConvexCount: 0,
    });
    const withRunningTool = {
      ...initial,
      streamingMessage: {
        ...initial.streamingMessage!,
        content: "*⏳ Tool running: `upsert_web_page_section`*Page Section: Health Check Button\n",
      },
    };

    const failed = failChatSessionStream(withRunningTool, "Sorry, error occurred");
    expect(failed.isLoading).toBe(false);
    expect(failed.transientMessages[0]?.content).toContain("*❌ Tool failed: `upsert_web_page_section`*");
    expect(failed.transientMessages[0]?.content).not.toContain("*⏳ Tool running:");
    expect(failed.transientMessages[1]?.content).toBe("Sorry, error occurred");

    const stopped = stopChatSessionStream(withRunningTool);
    expect(stopped.isLoading).toBe(false);
    expect(stopped.transientMessages[0]?.content).toContain("*❌ Tool failed: `upsert_web_page_section`*");
    expect(stopped.transientMessages[0]?.content).not.toContain("*⏳ Tool running:");
  });

  it("hasNodeAddingTools returns false for pure deletion/patch/wiring/inspect turns and true when node-creating tools succeed", () => {
    const deleteActionSegments = parseAssistantMessageSegments(
      "*🔧 Tool used: `patch_node_data`*Patched node demo-page\n\nVerified the live canvas.",
    );
    expect(hasNodeAddingTools(deleteActionSegments)).toBe(false);

    const removeElementSegments = parseAssistantMessageSegments(
      "*🔧 Tool used: `remove_graph_element`*Removed node\n",
    );
    expect(hasNodeAddingTools(removeElementSegments)).toBe(false);

    const inspectOnlySegments = parseAssistantMessageSegments(
      "*🔧 Tool used: `inspect_canvas_graph`*\n",
    );
    expect(hasNodeAddingTools(inspectOnlySegments)).toBe(false);

    const addServiceSegments = parseAssistantMessageSegments(
      "*🔧 Tool used: `upsert_service`*Service: Orders\n",
    );
    expect(hasNodeAddingTools(addServiceSegments)).toBe(true);

    const removeActionSegments = parseAssistantMessageSegments(
      "*🔧 Tool used: `remove_web_page_action`*Remove Page Action: demo-action\n",
    );
    expect(removeActionSegments[0]).toEqual({
      kind: "tools",
      items: [
        {
          name: "remove_web_page_action",
          summary: "Remove Page Action: demo-action",
          category: "gateway",
        },
      ],
    });
    expect(hasNodeAddingTools(removeActionSegments)).toBe(false);
  });
});
