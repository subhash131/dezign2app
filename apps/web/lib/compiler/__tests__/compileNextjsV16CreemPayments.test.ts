import { describe, it, expect, vi } from "vitest";
import { compileMonorepo } from "../compileMonorepo";
import { compileDatabaseNodes } from "../compileDatabaseNodes";
import { compileExpressV4Service } from "../services/express/v4";
import { compileFastAPIService } from "../services/fastapi/v0";
import { compileGoV1Service } from "../services/go/v1";
import { generateCreemCheckoutRoute } from "../webClients/nextjs/v16/payments/routes";
import { prepareNodeForAddition } from "../../stores/backendCanvas/node/nodeCreation";
import { NodeCreationCanvasState } from "../../stores/backendCanvas/node/types";
import { handleDatabaseConnect } from "../../stores/backendCanvas/edge/handlers/databaseConnect";
import { cleanupDeletedEdgesState } from "../../stores/backendCanvas/stateCleanup";
import type { BackendCanvasState } from "../../stores/backendCanvas/types";
import { createArchitectureNodeData } from "@/app/(canvas)/project/[projectId]/_components/ArchitectureView/utils";
import { BackendNode, BackendEdge } from "@/types/canvas";

describe("Creem Payments Node & Next.js 16 Compiler Integration", () => {
  it("initializes payments node with default Creem plans and secrets via prepareNodeForAddition", () => {
    const rawNode: Omit<BackendNode, "fractionalIndex"> = {
      id: "node-payments-1",
      type: "payments",
      position: { x: 100, y: 100 },
      data: {
        label: "My Subscriptions",
      },
    };

    const currentState: NodeCreationCanvasState = {
      nodes: [],
      edges: [],
      pendingNodeUpserts: [],
      pendingEdgeUpserts: [],
      endpoints: [],
      pendingEndpointUpserts: [],
    };

    const result = prepareNodeForAddition(rawNode, currentState);
    const addedNode = result.nodes.find((n) => n.id === "node-payments-1");

    expect(addedNode).toBeDefined();
    expect(addedNode?.data?.provider).toBe("creem");
    expect(addedNode?.data?.apiKeyEnv).toBe("CREEM_API_KEY");
    expect(addedNode?.data?.webhookSecretEnv).toBe("CREEM_WEBHOOK_SECRET");
    expect(addedNode?.data?.plans).toHaveLength(3);
    expect(addedNode?.data?.plans?.[0]?.name).toBe("Free Tier");
    expect(addedNode?.data?.plans?.[1]?.name).toBe("Pro Plan");
  });

  it("creates default graph node data for payments type in createArchitectureNodeData", () => {
    const data = createArchitectureNodeData("payments", "Billing Service", []);
    expect(data.label).toBe("Billing Service");
    expect(data.provider).toBe("creem");
    expect(data.apiKeyEnv).toBe("CREEM_API_KEY");
    expect(data.webhookSecretEnv).toBe("CREEM_WEBHOOK_SECRET");
    expect(data.plans).toHaveLength(3);
  });

  it("compiles Creem client, checkout route, webhook route, env vars, and package.json when Payments is wired to Auth & WebApp", () => {
    const webAppNode: BackendNode = {
      id: "node-webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "SaaS App",
        appSlug: "saas-app",
        port: "3000",
      },
    };

    const pageNode: BackendNode = {
      id: "node-page-1",
      type: "webPage",
      position: { x: 200, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/",
        appSlug: "saas-app",
      },
    };

    const authNode: BackendNode = {
      id: "node-auth-1",
      type: "auth",
      position: { x: -200, y: 0 },
      fractionalIndex: "a2",
      data: {
        label: "Better Auth",
        framework: "better_auth",
        version: "v1.6",
      },
    };

    const paymentsNode: BackendNode = {
      id: "node-payments-1",
      type: "payments",
      position: { x: -400, y: 0 },
      fractionalIndex: "a3",
      data: {
        label: "Creem Payments",
        provider: "creem",
        apiKeyEnv: "CREEM_API_KEY",
        webhookSecretEnv: "CREEM_WEBHOOK_SECRET",
        plans: [
          { id: "starter", name: "Starter", price: "$15", interval: "monthly" },
          { id: "pro", name: "Pro", price: "$49", interval: "monthly" },
        ],
      },
    };

    const edges: BackendEdge[] = [
      // WebApp <-> Page
      {
        id: "edge-webapp-page",
        source: "node-webapp-1",
        sourceHandle: "public-in",
        target: "node-page-1",
        targetHandle: "page-in",
        type: "connection",
        fractionalIndex: "e0",
      },
      // Auth -> WebApp
      {
        id: "edge-auth-webapp",
        source: "node-auth-1",
        sourceHandle: "auth-out",
        target: "node-webapp-1",
        targetHandle: "auth-in",
        type: "connection",
        fractionalIndex: "e1",
      },
      // Payments -> Auth (plugin injection edge)
      {
        id: "edge-payments-auth",
        source: "node-payments-1",
        sourceHandle: "injects-plugin-out",
        target: "node-auth-1",
        targetHandle: "payments-plugin-in",
        type: "identity-connection",
        fractionalIndex: "e2",
      },
    ];

    const result = compileMonorepo([webAppNode, pageNode, authNode, paymentsNode], [], [], edges);

    // 1. Verify lib/creem.ts
    const creemFile = result.files.find((f) => f.filename === "apps/saas-app/lib/creem.ts");
    expect(creemFile).toBeDefined();
    expect(creemFile?.content).toContain('import { createCreem } from "creem_io";');
    expect(creemFile?.content).toContain("process.env.CREEM_API_KEY");

    // 2. Verify Checkout route
    const checkoutRoute = result.files.find((f) => f.filename === "apps/saas-app/app/api/billing/checkout/route.ts");
    expect(checkoutRoute).toBeDefined();
    expect(checkoutRoute?.content).toContain("creem.checkouts.create");
    expect(checkoutRoute?.content).toContain("auth.api.getSession");

    // 3. Verify Webhook route with timing-safe HMAC verification and idempotency
    const webhookRoute = result.files.find((f) => f.filename === "apps/saas-app/app/api/webhooks/creem/route.ts");
    expect(webhookRoute).toBeDefined();
    expect(webhookRoute?.content).toContain('request.headers.get("creem-signature")');
    expect(webhookRoute?.content).toContain("crypto.subtle.importKey");
    expect(webhookRoute?.content).toContain("crypto.timingSafeEqual");
    expect(webhookRoute?.content).toContain("claimWebhookEvent");
    expect(webhookRoute?.content).toContain("checkout.completed");
    expect(webhookRoute?.content).toContain("subscription.scheduled_cancel");
    expect(webhookRoute?.content).toContain("refund.created");
    expect(webhookRoute?.content).toContain("dispute.created");

    // 4. Verify package.json dependencies (creem_io + @creem_io/better-auth)
    const pkgFile = result.files.find((f) => f.filename === "apps/saas-app/package.json");
    expect(pkgFile).toBeDefined();
    const pkgJson = JSON.parse(pkgFile!.content);
    expect(pkgJson.dependencies["creem_io"]).toBe("^1.0.0");
    expect(pkgJson.dependencies["@creem_io/better-auth"]).toBe("^1.0.0");

    // 5. Verify .env (keys only, no fake secrets) and .env.example (placeholders)
    const envFile = result.files.find((f) => f.filename === "apps/saas-app/.env");
    expect(envFile).toBeDefined();
    expect(envFile?.content).toContain("CREEM_API_KEY=");
    expect(envFile?.content).not.toContain("creem_test_your_api_key_here");
    expect(envFile?.content).toContain("CREEM_WEBHOOK_SECRET=");
    expect(envFile?.content).not.toContain("your_creem_webhook_secret_here");
    expect(envFile?.content).toContain("CREEM_TEST_MODE=true");
    expect(envFile?.content).toContain("CREEM_PRODUCT_ID_STARTER=prod_starter");
    expect(envFile?.content).toContain("CREEM_PRODUCT_ID_PRO=prod_pro");

    // 6. Verify lib/auth.ts includes @creem_io/better-auth plugin & Published Claims Contract
    const authFile = result.files.find((f) => f.filename === "apps/saas-app/lib/auth.ts");
    expect(authFile).toBeDefined();
    expect(authFile?.content).toContain('@creem_io/better-auth');
    expect(authFile?.content).toContain("customSession");
    expect(authFile?.content).toContain('"plan" in user');
    expect(authFile?.content).toContain('"creemCustomerId" in user');
    expect(authFile?.content).toContain("hasAccess");
    expect(authFile?.content).toContain("inGracePeriod");

    const authClientFile = result.files.find((f) => f.filename === "apps/saas-app/lib/auth-client.ts");
    expect(authClientFile).toBeDefined();
    expect(authClientFile?.content).toContain('@creem_io/better-auth/client');
    expect(authClientFile?.content).toContain("creemClient()");

    // 7. Verify async-safe sync-subscription helper, redirect verification, portal & lifecycle routes
    const syncSubFile = result.files.find((f) => f.filename === "apps/saas-app/lib/billing/sync-subscription.ts");
    expect(syncSubFile).toBeDefined();
    expect(syncSubFile?.content).toContain("syncSubscriptionToDatabase");
    expect(syncSubFile?.content).toContain("createSubscription");
    expect(syncSubFile?.content).toContain("findSubscriptionsByUserId");
    expect(syncSubFile?.content).toContain("Promise.resolve");

    const verifyRedirectFile = result.files.find((f) => f.filename === "apps/saas-app/lib/creem/verify-redirect.ts");
    expect(verifyRedirectFile).toBeDefined();
    expect(verifyRedirectFile?.content).toContain("verifyCreemRedirectSignature");

    expect(result.files.find((f) => f.filename === "apps/saas-app/app/api/billing/verify-redirect/route.ts")).toBeDefined();
    expect(result.files.find((f) => f.filename === "apps/saas-app/app/billing/success/page.tsx")).toBeDefined();
    expect(result.files.find((f) => f.filename === "apps/saas-app/app/api/billing/portal/route.ts")).toBeDefined();
    expect(result.files.find((f) => f.filename === "apps/saas-app/app/api/billing/subscription/upgrade/route.ts")).toBeDefined();
    expect(result.files.find((f) => f.filename === "apps/saas-app/app/api/billing/subscription/cancel/route.ts")).toBeDefined();
    expect(result.files.find((f) => f.filename === "apps/saas-app/app/api/billing/subscription/pause/route.ts")).toBeDefined();
    expect(result.files.find((f) => f.filename === "apps/saas-app/app/api/billing/subscription/resume/route.ts")).toBeDefined();
    expect(result.files.find((f) => f.filename === "apps/saas-app/app/api/billing/transactions/route.ts")).toBeDefined();

    // 8. Verify products API route and pricing UI component
    const productsRoute = result.files.find((f) => f.filename === "apps/saas-app/app/api/billing/products/route.ts");
    expect(productsRoute).toBeDefined();
    expect(productsRoute?.content).toContain("starter");
    expect(productsRoute?.content).toContain("pro");

    const pricingComponent = result.files.find((f) => f.filename === "apps/saas-app/components/billing/pricing-plans.tsx");
    expect(pricingComponent).toBeDefined();
    expect(pricingComponent?.content).toContain("handleCheckout");
    expect(pricingComponent?.content).toContain("/api/billing/checkout");
  });

  it("does NOT generate Creem payment files when Payments node is not connected to the WebApp", () => {
    const webAppNode: BackendNode = {
      id: "node-webapp-2",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Free Tool",
        appSlug: "free-tool",
        port: "3000",
      },
    };

    const pageNode: BackendNode = {
      id: "node-page-2",
      type: "webPage",
      position: { x: 200, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/",
        appSlug: "free-tool",
      },
    };

    const edges: BackendEdge[] = [
      {
        id: "edge-webapp-page-2",
        source: "node-webapp-2",
        sourceHandle: "public-in",
        target: "node-page-2",
        targetHandle: "page-in",
        type: "connection",
        fractionalIndex: "e0",
      },
    ];

    const result = compileMonorepo([webAppNode, pageNode], [], [], edges);

    const creemFile = result.files.find((f) => f.filename === "apps/free-tool/lib/creem.ts");
    expect(creemFile).toBeUndefined();

    const checkoutRoute = result.files.find((f) => f.filename === "apps/free-tool/app/api/billing/checkout/route.ts");
    expect(checkoutRoute).toBeUndefined();

    const webhookRoute = result.files.find((f) => f.filename === "apps/free-tool/app/api/webhooks/creem/route.ts");
    expect(webhookRoute).toBeUndefined();

    const pkgFile = result.files.find((f) => f.filename === "apps/free-tool/package.json");
    if (pkgFile) {
      const pkgJson = JSON.parse(pkgFile.content);
      expect(pkgJson.dependencies?.["creem_io"]).toBeUndefined();
    }
  });

  it("synthesizes subscription table with default columns into database package when Payments node is present", () => {
    const paymentsNode: BackendNode = {
      id: "node-payments-db",
      type: "payments",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Creem Billing",
        provider: "creem",
      },
    };

    const dbResult = compileDatabaseNodes([paymentsNode], []);
    const connectionFile = dbResult.files.find((f) => f.filename === "connection.ts");
    const helpersFile = dbResult.files.find((f) => f.filename === "helpers/subscription.ts");

    expect(connectionFile).toBeDefined();
    expect(connectionFile?.content).toContain("CREATE TABLE IF NOT EXISTS \\\"subscription\\\"");
    expect(connectionFile?.content).toContain("creemSubscriptionId");
    expect(connectionFile?.content).toContain("creemCustomerId");
    expect(connectionFile?.content).toContain("currentPeriodEnd");

    expect(helpersFile).toBeDefined();
    expect(helpersFile?.content).toContain("Subscription");
  });

  it("preserves user-defined custom columns when subscription entity is placed on canvas", () => {
    const paymentsNode: BackendNode = {
      id: "node-payments-db",
      type: "payments",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Creem Billing",
        provider: "creem",
      },
    };

    const customSubscriptionEntity: BackendNode = {
      id: "node-custom-sub",
      type: "entity",
      position: { x: 100, y: 100 },
      fractionalIndex: "a1",
      data: {
        label: "subscription",
        columns: [
          { name: "id", type: "text", isPrimaryKey: true },
          { name: "customCreditsRemaining", type: "integer" },
          { name: "enterpriseTierSlug", type: "text" },
        ],
      },
    };

    const dbResult = compileDatabaseNodes([paymentsNode, customSubscriptionEntity], []);
    const connectionFile = dbResult.files.find((f) => f.filename === "connection.ts");
    const helpersFile = dbResult.files.find((f) => f.filename === "helpers/subscription.ts");

    expect(connectionFile).toBeDefined();
    // Preserves custom columns in SQL DDL
    expect(connectionFile?.content).toContain("customCreditsRemaining");
    expect(connectionFile?.content).toContain("enterpriseTierSlug");
    // Backfills missing core payment columns
    expect(connectionFile?.content).toContain("creemSubscriptionId");
    expect(connectionFile?.content).toContain("creemCustomerId");
    expect(connectionFile?.content).toContain("status");

    expect(helpersFile).toBeDefined();
    expect(helpersFile?.content).toContain("customCreditsRemaining");
    expect(helpersFile?.content).toContain("enterpriseTierSlug");
  });

  it("generates standalone checkout route and adds workspace db dependency when Payments node is connected to WebApp without Auth", () => {
    const webAppNode: BackendNode = {
      id: "node-webapp-no-auth",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Billing App",
        appSlug: "billing-app",
      },
    };

    const paymentsNode: BackendNode = {
      id: "node-payments-direct",
      type: "payments",
      position: { x: 200, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "Direct Creem",
        provider: "creem",
      },
    };

    const edges: BackendEdge[] = [
      {
        id: "edge-webapp-payments",
        source: "node-payments-direct",
        target: "node-webapp-no-auth",
        type: "connection",
        fractionalIndex: "e0",
      },
    ];

    const result = compileMonorepo([webAppNode, paymentsNode], [], [], edges);

    const checkoutRoute = result.files.find((f) => f.filename === "apps/billing-app/app/api/billing/checkout/route.ts");
    expect(checkoutRoute).toBeDefined();
    // Standalone checkout route should not require lib/auth
    expect(checkoutRoute?.content).not.toContain('import { auth } from "@/lib/auth";');
    expect(checkoutRoute?.content).toContain("targetEmail = email || customerEmail");

    // Package.json should include both creem_io and @workspace/db
    const pkgFile = result.files.find((f) => f.filename === "apps/billing-app/package.json");
    expect(pkgFile).toBeDefined();
    const pkgJson = JSON.parse(pkgFile!.content);
    expect(pkgJson.dependencies["creem_io"]).toBe("^1.0.0");
    expect(pkgJson.dependencies["@workspace/db"]).toBe("workspace:*");
  });

  it("compiles optional Creem features (discounts, licenses, credits, meters) and DB tables when enabled", () => {
    const webAppNode: BackendNode = {
      id: "node-webapp-full",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "AI SaaS", appSlug: "ai-saas" },
    };
    const paymentsNode: BackendNode = {
      id: "node-payments-full",
      type: "payments",
      position: { x: 200, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "Creem Full",
        provider: "creem",
        capabilities: {
          portal: true,
          subscriptionManagement: true,
          transactions: true,
          discounts: true,
          licenses: true,
          credits: true,
          meters: true,
        },
        creditsConfig: { unitLabel: "tokens", autoGrantOnRenewal: true },
        meters: [
          { id: "m1", name: "Tokens", eventName: "tokens_used", aggregation: "sum", unitLabel: "tokens" },
        ],
        plans: [
          { id: "pro", name: "Pro", price: "$29", billingType: "recurring", interval: "monthly", creditsGranted: 5000 },
        ],
      },
    };
    const edges: BackendEdge[] = [
      { id: "e-full", source: "node-payments-full", target: "node-webapp-full", type: "connection", fractionalIndex: "e0" },
    ];

    const result = compileMonorepo([webAppNode, paymentsNode], [], [], edges);

    expect(result.files.find((f) => f.filename === "apps/ai-saas/lib/creem/rest.ts")).toBeDefined();
    expect(result.files.find((f) => f.filename === "apps/ai-saas/app/api/billing/discounts/validate/route.ts")).toBeDefined();
    expect(result.files.find((f) => f.filename === "apps/ai-saas/app/api/licenses/activate/route.ts")).toBeDefined();
    expect(result.files.find((f) => f.filename === "apps/ai-saas/app/api/licenses/deactivate/route.ts")).toBeDefined();
    expect(result.files.find((f) => f.filename === "apps/ai-saas/app/api/licenses/validate/route.ts")).toBeDefined();
    expect(result.files.find((f) => f.filename === "apps/ai-saas/app/api/billing/credits/route.ts")).toBeDefined();
    expect(result.files.find((f) => f.filename === "apps/ai-saas/app/api/billing/meters/route.ts")).toBeDefined();
    expect(result.files.find((f) => f.filename === "apps/ai-saas/components/billing/credits-widget.tsx")).toBeDefined();
    expect(result.files.find((f) => f.filename === "apps/ai-saas/components/billing/license-activator.tsx")).toBeDefined();

    const dbResult = compileDatabaseNodes([paymentsNode], []);
    expect(dbResult.files.find((f) => f.filename === "helpers/webhookEvent.ts")).toBeDefined();
    expect(dbResult.files.find((f) => f.filename === "helpers/paymentOrder.ts")).toBeDefined();
    expect(dbResult.files.find((f) => f.filename === "helpers/license.ts")).toBeDefined();
    expect(dbResult.files.find((f) => f.filename === "helpers/creditAccount.ts")).toBeDefined();
    expect(dbResult.files.find((f) => f.filename === "helpers/creditLedger.ts")).toBeDefined();
  });

  it("compiles Creem payments for Express, FastAPI, and Go standalone services", () => {
    const paymentsNode: BackendNode = {
      id: "node-pay-svc",
      type: "payments",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "Creem", provider: "creem" },
    };
    const expressNode: BackendNode = {
      id: "svc-express",
      type: "service",
      position: { x: 200, y: 0 },
      fractionalIndex: "a1",
      data: { label: "Billing Express", techStack: "express" },
    };
    const fastapiNode: BackendNode = {
      id: "svc-fastapi",
      type: "service",
      position: { x: 200, y: 100 },
      fractionalIndex: "a2",
      data: { label: "Billing FastAPI", techStack: "fastapi" },
    };
    const goNode: BackendNode = {
      id: "svc-go",
      type: "service",
      position: { x: 200, y: 200 },
      fractionalIndex: "a3",
      data: { label: "Billing Go", techStack: "go" },
    };
    const edges: BackendEdge[] = [
      { id: "e1", source: "node-pay-svc", target: "svc-express", type: "connection", fractionalIndex: "e0" },
      { id: "e2", source: "node-pay-svc", target: "svc-fastapi", type: "connection", fractionalIndex: "e1" },
      { id: "e3", source: "node-pay-svc", target: "svc-go", type: "connection", fractionalIndex: "e2" },
    ];
    const allNodes = [paymentsNode, expressNode, fastapiNode, goNode];

    const expRes = compileExpressV4Service(expressNode, [], [], allNodes, edges);
    expect(expRes.files.find((f) => f.filename === "src/lib/creem.ts")).toBeDefined();
    expect(expRes.files.find((f) => f.filename === "src/routes/billing.ts")).toBeDefined();

    const pyRes = compileFastAPIService(fastapiNode, [], [], allNodes, edges);
    expect(pyRes.files.find((f) => f.filename === "app/services/creem.py")).toBeDefined();
    expect(pyRes.files.find((f) => f.filename === "app/routers/billing.py")?.content).toContain("verify_webhook_signature");

    const goRes = compileGoV1Service(goNode, [], [], allNodes, edges);
    expect(goRes.files.find((f) => f.filename === "internal/billing/creem.go")?.content).toContain("VerifyRedirectSignature");
  });

  it("compiles discount product scope validation when discounts capability and discounts are configured", () => {
    const webAppNode: BackendNode = {
      id: "node-webapp-disc",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "SaaS App", appSlug: "saas-disc", port: "3000" },
    };
    const paymentsNode: BackendNode = {
      id: "node-payments-disc",
      type: "payments",
      position: { x: -200, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "Creem",
        provider: "creem",
        capabilities: { discounts: true },
        plans: [
          { id: "plan-pro", name: "Pro", price: "$29", interval: "monthly", creemProductId: "prod_pro_123" },
        ],
        discounts: [
          {
            id: "disc-launch",
            name: "Launch 20",
            code: "LAUNCH20",
            type: "percentage",
            percentage: 20,
            appliesToProducts: ["plan-pro"],
          },
        ],
      },
    };
    const res = compileMonorepo([webAppNode, paymentsNode], [], [], []);
    const validateRoute = res.files.find(
      (f) => f.filename === "apps/saas-disc/app/api/billing/discounts/validate/route.ts",
    );
    expect(validateRoute).toBeDefined();
    expect(validateRoute?.content).toContain("LAUNCH20");
    expect(validateRoute?.content).toContain("prod_pro_123");
    expect(validateRoute?.content).toContain("productEligible");
  });

  it("scopes Creem .env variables to the connected WebApp (via Auth or direct) and injects runtime-saved secrets", () => {
    const prevKey = process.env.CREEM_API_KEY;
    const prevWebhook = process.env.CREEM_WEBHOOK_SECRET;
    process.env.CREEM_API_KEY = "creem_test_live_saved_secret";
    process.env.CREEM_WEBHOOK_SECRET = "whsec_live_saved_secret";

    try {
      const webAppA: BackendNode = {
        id: "webapp-a",
        type: "webApp",
        position: { x: 200, y: 0 },
        fractionalIndex: "a0",
        data: { label: "Connected App", appSlug: "connected-app", port: "3000" },
      };
      const webAppB: BackendNode = {
        id: "webapp-b",
        type: "webApp",
        position: { x: 200, y: 300 },
        fractionalIndex: "a1",
        data: { label: "Unconnected App", appSlug: "unconnected-app", port: "3001" },
      };
      const authNode: BackendNode = {
        id: "auth-1",
        type: "auth",
        position: { x: 0, y: 0 },
        fractionalIndex: "a2",
        data: { label: "Auth", framework: "better_auth", port: "3000" },
      };
      const paymentsNode: BackendNode = {
        id: "payments-1",
        type: "payments",
        position: { x: -200, y: 0 },
        fractionalIndex: "a3",
        data: {
          label: "Creem",
          provider: "creem",
          apiKeyEnv: "CREEM_API_KEY",
          webhookSecretEnv: "CREEM_WEBHOOK_SECRET",
          testModeEnv: "CREEM_TEST_MODE",
          plans: [
            { id: "plan-pro", name: "Pro", price: "$29", interval: "monthly", creemProductId: "prod_123" },
          ],
        },
      };
      const edges: BackendEdge[] = [
        {
          id: "e-pay-auth",
          source: "payments-1",
          sourceHandle: "injects-plugin-out",
          target: "auth-1",
          targetHandle: "payments-plugin-in",
          type: "identity-connection",
          fractionalIndex: "e0",
        },
        {
          id: "e-auth-weba",
          source: "auth-1",
          sourceHandle: "auth-out",
          target: "webapp-a",
          targetHandle: "auth-in",
          type: "connection",
          fractionalIndex: "e1",
        },
      ];

      const res = compileMonorepo([webAppA, webAppB, authNode, paymentsNode], [], [], edges);

      const envA = res.files.find((f) => f.filename === "apps/connected-app/.env");
      const envExA = res.files.find((f) => f.filename === "apps/connected-app/.env.example");
      const envB = res.files.find((f) => f.filename === "apps/unconnected-app/.env");

      expect(envA).toBeDefined();
      expect(envA?.content).toContain("CREEM_API_KEY=creem_test_live_saved_secret");
      expect(envA?.content).toContain("CREEM_WEBHOOK_SECRET=whsec_live_saved_secret");
      expect(envA?.content).toContain("CREEM_TEST_MODE=true");
      expect(envA?.content).toContain("CREEM_PRODUCT_ID_PRO=prod_123");

      // .env.example keeps safe placeholders, never runtime secrets
      expect(envExA?.content).not.toContain("creem_test_live_saved_secret");
      expect(envExA?.content).not.toContain("whsec_live_saved_secret");

      // Unconnected sibling WebApp does not receive Creem secrets
      expect(envB?.content || "").not.toContain("CREEM_API_KEY");
    } finally {
      if (prevKey === undefined) delete process.env.CREEM_API_KEY;
      else process.env.CREEM_API_KEY = prevKey;
      if (prevWebhook === undefined) delete process.env.CREEM_WEBHOOK_SECRET;
      else process.env.CREEM_WEBHOOK_SECRET = prevWebhook;
    }
  });

  it("syncs paymentsNodeId & WebApp envVars on direct Payments -> WebApp connect and cleans up on edge removal", () => {
    const paymentsNode: BackendNode = {
      id: "pay-direct",
      type: "payments",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Creem Direct",
        apiKeyEnv: "CREEM_API_KEY",
        webhookSecretEnv: "CREEM_WEBHOOK_SECRET",
        testModeEnv: "CREEM_TEST_MODE",
      },
    };
    const webAppNode: BackendNode = {
      id: "web-direct",
      type: "webApp",
      position: { x: 300, y: 0 },
      fractionalIndex: "a1",
      data: { label: "Direct Store", appSlug: "direct-store", envVars: [] },
    };

    const updatedMap = new Map<string, Partial<BackendNode>>();
    const edge: BackendEdge = {
      id: "edge-pay-web",
      source: "pay-direct",
      target: "web-direct",
      sourceHandle: "injects-plugin-out",
      targetHandle: "payments-plugin-in",
      type: "identity-connection",
      fractionalIndex: "e0",
    };

    handleDatabaseConnect({
      set: vi.fn(),
      get: () =>
        ({
          nodes: [paymentsNode, webAppNode],
          edges: [],
          updateNode: (id: string, upd: Partial<BackendNode>) => updatedMap.set(id, upd),
        }) as unknown as BackendCanvasState,
      connection: {
        source: "pay-direct",
        target: "web-direct",
        sourceHandle: "injects-plugin-out",
        targetHandle: "payments-plugin-in",
      },
      sourceNode: paymentsNode,
      targetNode: webAppNode,
      newEdge: edge,
    });

    const patchedData = updatedMap.get("web-direct")?.data;
    expect(patchedData?.paymentsNodeId).toBe("pay-direct");
    const envNames = (patchedData?.envVars || []).map((v) => v.name);
    expect(envNames).toEqual(
      expect.arrayContaining(["CREEM_API_KEY", "CREEM_WEBHOOK_SECRET", "CREEM_TEST_MODE"]),
    );

    const compiled = compileMonorepo(
      [paymentsNode, { ...webAppNode, data: { ...webAppNode.data, ...patchedData } }],
      [],
      [],
      [edge],
    );
    const directEnv = compiled.files.find((f) => f.filename === "apps/direct-store/.env");
    expect(directEnv?.content).toContain("CREEM_API_KEY=");
    expect(directEnv?.content).toContain("CREEM_WEBHOOK_SECRET=");
    expect(directEnv?.content).toContain("CREEM_TEST_MODE=true");

    const cleanupRes = cleanupDeletedEdgesState(
      {
        nodes: [paymentsNode, { ...webAppNode, data: { ...webAppNode.data, ...patchedData } }],
        edges: [edge],
        endpoints: [],
        events: [],
        pendingNodeUpserts: [],
        pendingEndpointUpserts: [],
        pendingEventUpserts: [],
        pendingEdgeUpserts: [],
        pendingEdgeRemovals: [],
        pendingEventRemovals: [],
      } as unknown as BackendCanvasState,
      ["edge-pay-web"],
    );
    const cleanedWeb = cleanupRes.nodes?.find((n) => n.id === "web-direct");
    expect(cleanedWeb?.data?.paymentsNodeId).toBeUndefined();
  });

  it("compiles Express, FastAPI, and Go Creem helpers and Express route calls from payments_operation pipeline steps without a direct edge", () => {
    const paymentsNode: BackendNode = {
      id: "node-pay-step",
      type: "payments",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Creem",
        provider: "creem",
        plans: [
          {
            id: "plan-pro",
            name: "Pro",
            price: "$29",
            interval: "monthly",
            creemProductId: "prod_pro_999",
          },
        ],
      },
    };

    const billingExpressNode: BackendNode = {
      id: "svc-pay-express",
      type: "service",
      position: { x: 250, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "Orders Express",
        techStack: "express",
        endpoints: [
          {
            id: "ep-checkout",
            name: "startCheckout",
            type: "POST",
            route: "/orders/checkout",
            pipelineSteps: [
              {
                id: "step-checkout-1",
                name: "Create Checkout",
                type: "payments_operation",
                paymentsNodeId: "node-pay-step",
                paymentsAction: "create_checkout",
                paymentsProductId: "plan-pro",
                outputVariable: "checkoutSession",
                inputBindings: [
                  { argName: "email", source: { kind: "req_body", field: "email" } },
                  { argName: "units", source: { kind: "inline", value: "2" } },
                ],
              },
              {
                id: "step-meter-1",
                name: "Record Meter",
                type: "payments_operation",
                paymentsNodeId: "node-pay-step",
                paymentsAction: "record_meter_event",
                outputVariable: "meterRes",
                inputBindings: [
                  { argName: "eventName", source: { kind: "inline", value: "api_call" } },
                  { argName: "customerId", source: { kind: "req_body", field: "customerId" } },
                  { argName: "value", source: { kind: "inline", value: "1" } },
                ],
              },
              {
                id: "step-ret-1",
                name: "Return Checkout",
                type: "return_response",
                statusCode: 200,
                inputBindings: [
                  {
                    argName: "checkoutUrl",
                    source: { kind: "step_output", stepId: "step-checkout-1", field: "checkoutUrl" },
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const billingFastApiNode: BackendNode = {
      ...billingExpressNode,
      id: "svc-pay-fastapi",
      data: {
        ...billingExpressNode.data,
        label: "Orders FastAPI",
        techStack: "fastapi",
      },
    };

    const billingGoNode: BackendNode = {
      ...billingExpressNode,
      id: "svc-pay-go",
      data: {
        ...billingExpressNode.data,
        label: "Orders Go",
        techStack: "go",
      },
    };

    // Deliberately pass NO edges — resolution must happen via payments_operation steps
    const expRes = compileExpressV4Service(
      billingExpressNode,
      [],
      [],
      [paymentsNode, billingExpressNode],
      [],
    );
    const creemTs = expRes.files.find((f) => f.filename === "src/lib/creem.ts")?.content || "";
    expect(creemTs).toContain("export async function createCheckout(");
    expect(creemTs).toContain("export async function recordCreemMeterEvent(");
    expect(creemTs).toContain("export async function debitCreemAccount(");
    expect(expRes.files.find((f) => f.filename === ".env.example")?.content).toContain("CREEM_API_KEY=");

    const routeFile = expRes.files.find(
      (f) =>
        f.filename.startsWith("src/routes/") &&
        f.filename !== "src/routes/index.ts" &&
        f.filename !== "src/routes/billing.ts",
    );
    expect(routeFile).toBeDefined();
    expect(routeFile?.content).toContain('import { createCheckout, recordCreemMeterEvent } from "../lib/creem"');
    expect(routeFile?.content).toContain("await createCheckout({");
    expect(routeFile?.content).toContain('productId: "prod_pro_999"');
    expect(routeFile?.content).toContain("units: 2");
    expect(routeFile?.content).toContain("await recordCreemMeterEvent({");

    const pyRes = compileFastAPIService(
      billingFastApiNode,
      [],
      [],
      [paymentsNode, billingFastApiNode],
      [],
    );
    const creemPy = pyRes.files.find((f) => f.filename === "app/services/creem.py")?.content || "";
    expect(creemPy).toContain("async def create_checkout(");
    expect(creemPy).toContain("async def record_meter_event(");

    const goRes = compileGoV1Service(
      billingGoNode,
      [],
      [],
      [paymentsNode, billingGoNode],
      [],
    );
    const creemGo = goRes.files.find((f) => f.filename === "internal/billing/creem.go")?.content || "";
    expect(creemGo).toContain("func CreateCheckout(");
    expect(creemGo).toContain("func RecordMeterEvent(");
  });

  it("generateCreemCheckoutRoute emits valid Creem customFields code without TS2872/TS2873 literal ternaries", () => {
    for (const hasAuth of [true, false]) {
      const noFields = generateCreemCheckoutRoute(hasAuth, { customFields: [] });
      expect(noFields.content).not.toContain("undefined ? {");
      expect(noFields.content).not.toContain("DEFAULT_CUSTOM_FIELDS");
      expect(noFields.content).toContain("customFields: customFields.slice(0, 3)");
      expect(noFields.content).not.toMatch(/\{\s*customField\s*\}/);

      const withFields = generateCreemCheckoutRoute(hasAuth, {
        customFields: [
          { key: "company", label: "Company Name", type: "text" },
          { key: "agree", label: "Agree to Terms", type: "checkbox", optional: false },
          { key: "role", label: "Role", type: "text", optional: true },
          { key: "ignored4th", label: "Ignored", type: "text" },
        ],
      });
      expect(withFields.content).toContain("const DEFAULT_CUSTOM_FIELDS = ");
      expect(withFields.content).toContain('"company"');
      expect(withFields.content).not.toContain('"ignored4th"');
      expect(withFields.content).toContain("customFields:");
      expect(withFields.content).not.toContain("] ? {");
    }
  });
});

