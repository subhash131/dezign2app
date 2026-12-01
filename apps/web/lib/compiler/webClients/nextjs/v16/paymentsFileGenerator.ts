// ═══════════════════════════════════════════════════════════════════════════
// MODULE:  paymentsFileGenerator
// LAYER:   generators / webClients / nextjs / v16
// PURPOSE: Orchestrates full Creem.io payments codegen for Next.js 16 web apps:
//          client, REST credits/meters, redirect verification, async DB sync,
//          checkout/webhook/portal/subscription/transactions/discounts/licenses/
//          credits/meters routes, UI components, dependencies, and env vars.
// ═══════════════════════════════════════════════════════════════════════════

import { BackendNode, BackendEdge } from "@/types/canvas";
import { CompiledFile, PaymentsPlanConfig } from "@workspace/canvas/types";
import { resolveRuntimeEnvValue } from "../../../generators/generateEnvFile";
import {
  resolvePaymentsNode,
  generateCreemClientFile,
  generateCreemRestFile,
  generateVerifyRedirectFile,
  generateSubscriptionSyncFile,
} from "./payments/core";
import {
  generateCreemCheckoutRoute,
  generateCreemVerifyRedirectRoute,
  generateCreemWebhookRoute,
  generateCreemProductsRoute,
  generateCreemPortalRoute,
  generateCreemSubscriptionRoutes,
  generateCreemTransactionsRoute,
  generateCreemDiscountsRoute,
  generateCreemLicenseRoutes,
  generateCreemCreditsAndMetersRoutes,
} from "./payments/routes";
import {
  generatePricingPlansComponent,
  generateCustomerPortalButtonComponent,
  generateSubscriptionManagerComponent,
  generateBillingSuccessPage,
  generateCreditsWidgetComponent,
  generateLicenseActivatorComponent,
} from "./payments/ui";

export interface GeneratePaymentsFilesParams {
  files: CompiledFile[];
  webAppNode?: BackendNode;
  authNode?: BackendNode | null;
  allNodes?: BackendNode[];
  allEdges?: BackendEdge[];
  effectiveAppSlug?: string;
}

export {
  resolvePaymentsNode,
  generateCreemClientFile,
  generateCreemRestFile,
  generateVerifyRedirectFile,
  generateSubscriptionSyncFile,
  generateCreemCheckoutRoute,
  generateCreemVerifyRedirectRoute,
  generateCreemWebhookRoute,
  generateCreemProductsRoute,
  generateCreemPortalRoute,
  generateCreemSubscriptionRoutes,
  generateCreemTransactionsRoute,
  generateCreemDiscountsRoute,
  generateCreemLicenseRoutes,
  generateCreemCreditsAndMetersRoutes,
  generatePricingPlansComponent,
  generateCustomerPortalButtonComponent,
  generateSubscriptionManagerComponent,
  generateBillingSuccessPage,
  generateCreditsWidgetComponent,
  generateLicenseActivatorComponent,
};

function appendEnvBlock(
  files: CompiledFile[],
  filename: string,
  language: string,
  envLines: string[],
) {
  const existingIdx = files.findIndex((f) => f.filename === filename);
  if (existingIdx !== -1) {
    const existingContent = files[existingIdx]!.content;
    const missingLines = envLines.filter((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) return false;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx === -1) return false;
      const keyPrefix = trimmed.slice(0, eqIdx + 1);
      return !existingContent.includes(keyPrefix);
    });
    if (missingLines.length > 0) {
      const header = existingContent.includes("# Creem Payments")
        ? ""
        : "\n# Creem Payments & Subscription Billing\n";
      const sep = existingContent.endsWith("\n") ? "" : "\n";
      files[existingIdx]!.content += `${sep}${header}${missingLines.join("\n")}\n`;
    }
  } else {
    files.push({
      filename,
      language,
      content: envLines.join("\n").trimStart() + "\n",
    });
  }
}

/**
 * Main generator entry point: Emits full Creem.io feature suite for Next.js 16.
 */
export function generatePaymentsFilesAndDependencies({
  files,
  webAppNode,
  authNode,
  allNodes = [],
  allEdges = [],
}: GeneratePaymentsFilesParams): void {
  const paymentsNode = resolvePaymentsNode(webAppNode, authNode, allNodes, allEdges);
  if (!paymentsNode) return;

  const data = paymentsNode.data || {};
  const apiKeyEnv = data.apiKeyEnv || "CREEM_API_KEY";
  const webhookSecretEnv = data.webhookSecretEnv || "CREEM_WEBHOOK_SECRET";
  const testModeEnv = data.testModeEnv || "CREEM_TEST_MODE";
  const successUrl = data.successUrl || "/billing/success";
  const gracePeriodDays = typeof data.gracePeriodDays === "number" ? data.gracePeriodDays : 3;
  const plans: PaymentsPlanConfig[] = data.plans || [];
  const caps = {
    portal: true,
    subscriptionManagement: true,
    transactions: true,
    discounts: false,
    licenses: false,
    credits: false,
    meters: false,
    ...(data.capabilities || {}),
  };
  const hasAuth = Boolean(authNode);

  // 1. Core client, REST credits/meters extension, redirect verifier, and DB sync
  files.push(generateCreemClientFile(apiKeyEnv, webhookSecretEnv, testModeEnv));
  files.push(generateVerifyRedirectFile(apiKeyEnv));
  if (caps.credits || caps.meters) {
    files.push(generateCreemRestFile(apiKeyEnv));
  }
  files.push(
    generateSubscriptionSyncFile({
      gracePeriodDays,
      enableCredits: caps.credits,
      enableLicenses: caps.licenses,
      enableOrders: caps.transactions,
      plans,
    }),
  );

  // 2. Core Checkout, Redirect Verification, Webhook, and Products Routes
  files.push(
    generateCreemCheckoutRoute(hasAuth, {
      plans,
      successUrl,
      customFields: data.customFields,
    }),
  );
  files.push(generateCreemVerifyRedirectRoute());
  files.push(
    generateCreemWebhookRoute(webhookSecretEnv, {
      enableCredits: caps.credits,
      enableLicenses: caps.licenses,
      enableOrders: caps.transactions,
      creditUnitLabel: data.creditsConfig?.unitLabel,
      autoGrantOnRenewal: data.creditsConfig?.autoGrantOnRenewal,
    }),
  );
  files.push(generateCreemProductsRoute(plans));

  // 3. Optional Creem Capabilities Routes
  if (caps.portal) {
    files.push(generateCreemPortalRoute(hasAuth));
  }
  if (caps.subscriptionManagement) {
    files.push(...generateCreemSubscriptionRoutes(hasAuth));
  }
  if (caps.transactions) {
    files.push(generateCreemTransactionsRoute(hasAuth));
  }
  if (caps.discounts) {
    files.push(generateCreemDiscountsRoute(data.discounts || [], plans));
  }
  if (caps.licenses) {
    files.push(...generateCreemLicenseRoutes());
  }
  if (caps.credits || caps.meters) {
    files.push(
      ...generateCreemCreditsAndMetersRoutes(hasAuth, {
        enableCredits: caps.credits,
        enableMeters: caps.meters,
        creditUnitLabel: data.creditsConfig?.unitLabel,
        meters: data.meters,
      }),
    );
  }

  // 4. Frontend Billing Components & Success Verification Page
  files.push(generatePricingPlansComponent(plans, { enableDiscounts: caps.discounts }));
  files.push(generateBillingSuccessPage(successUrl));
  if (caps.portal) {
    files.push(generateCustomerPortalButtonComponent());
  }
  if (caps.subscriptionManagement || caps.transactions) {
    files.push(
      generateSubscriptionManagerComponent({
        enablePortal: caps.portal,
        enableTransactions: caps.transactions,
      }),
    );
  }
  if (caps.credits) {
    files.push(generateCreditsWidgetComponent(data.creditsConfig?.unitLabel || "credits"));
  }
  if (caps.licenses) {
    files.push(generateLicenseActivatorComponent());
  }

  // 5. Update package.json dependencies
  const pkgFileIdx = files.findIndex((f) => f.filename === "package.json");
  if (pkgFileIdx !== -1) {
    try {
      const pkgObj = JSON.parse(files[pkgFileIdx]!.content);
      pkgObj.dependencies = pkgObj.dependencies || {};
      pkgObj.dependencies["creem_io"] = "^1.0.0";
      if (hasAuth && data.integrationMode !== "standalone_sdk") {
        pkgObj.dependencies["@creem_io/better-auth"] = "^1.0.0";
      }
      files[pkgFileIdx]!.content = JSON.stringify(pkgObj, null, 2);
    } catch {
      // Preserve existing content on parse failure
    }
  }

  // 6. Update .env (preferring runtime-saved Creem credentials when configured) and .env.example (placeholders)
  const resolvedApiKey = resolveRuntimeEnvValue(apiKeyEnv).trim() || "creem_test_your_api_key_here";
  const resolvedWebhookSecret =
    resolveRuntimeEnvValue(webhookSecretEnv).trim() || "your_creem_webhook_secret_here";
  const resolvedTestMode = resolveRuntimeEnvValue(testModeEnv).trim() || "true";
  const resolvedAppUrl = resolveRuntimeEnvValue("NEXT_PUBLIC_APP_URL").trim() || "http://localhost:3000";

  const productEnvLines: string[] = [];
  plans.forEach((plan) => {
    const slug = (plan.name || plan.id).toUpperCase().replace(/[^A-Z0-9]+/g, "_");
    const envVar = plan.creemProductIdEnv || `CREEM_PRODUCT_ID_${slug}`;
    productEnvLines.push(`${envVar}=${plan.creemProductId || `prod_${plan.id}`}`);
  });

  const envLines: string[] = [
    "",
    "# Creem Payments & Subscription Billing",
    `${apiKeyEnv}=${resolvedApiKey}`,
    `${webhookSecretEnv}=${resolvedWebhookSecret}`,
    `${testModeEnv}=${resolvedTestMode}`,
    `NEXT_PUBLIC_APP_URL=${resolvedAppUrl}`,
    ...productEnvLines,
  ];

  const envExampleLines: string[] = [
    "",
    "# Creem Payments & Subscription Billing",
    `${apiKeyEnv}=creem_test_your_api_key_here`,
    `${webhookSecretEnv}=your_creem_webhook_secret_here`,
    `${testModeEnv}=true`,
    "NEXT_PUBLIC_APP_URL=http://localhost:3000",
    ...productEnvLines,
  ];

  appendEnvBlock(files, ".env", "dotenv", envLines);
  appendEnvBlock(files, ".env.example", "dotenv", envExampleLines);
}
