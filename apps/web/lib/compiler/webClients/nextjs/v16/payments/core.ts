// ═══════════════════════════════════════════════════════════════════════════
// MODULE:  payments/core
// PURPOSE: Core Creem.io client, REST extension (credits/meters), redirect
//          signature verification, and async-safe DB sync generator.
// ═══════════════════════════════════════════════════════════════════════════

import { BackendNode, BackendEdge } from "@/types/canvas";
import { CompiledFile, PaymentsPlanConfig } from "@workspace/canvas/types";

/**
 * Resolves the Payments node associated with this WebApp:
 * 1. Explicit paymentsNodeId property on WebAppNode
 * 2. Direct edge between Payments node and WebAppNode
 * 3. Edge between Payments node and the AuthNode connected to this WebApp
 * 4. Fallback: If exactly 1 Payments node and at most 1 WebApp exist in the canvas
 */
export function resolvePaymentsNode(
  webAppNode?: BackendNode,
  authNode?: BackendNode | null,
  allNodes: BackendNode[] = [],
  allEdges: BackendEdge[] = [],
): BackendNode | null {
  const paymentsNodes = allNodes.filter((n) => n.type === "payments");
  if (paymentsNodes.length === 0) return null;

  if (webAppNode?.data?.paymentsNodeId) {
    const explicitNode = paymentsNodes.find(
      (n) => n.id === webAppNode.data?.paymentsNodeId,
    );
    if (explicitNode) return explicitNode;
  }

  if (webAppNode) {
    const webAppEdge = allEdges.find(
      (e) =>
        (e.source === webAppNode.id &&
          paymentsNodes.some((p) => p.id === e.target)) ||
        (e.target === webAppNode.id &&
          paymentsNodes.some((p) => p.id === e.source)),
    );
    if (webAppEdge) {
      const pId =
        webAppEdge.source === webAppNode.id
          ? webAppEdge.target
          : webAppEdge.source;
      const matched = paymentsNodes.find((n) => n.id === pId);
      if (matched) return matched;
    }
  }

  if (authNode) {
    const authEdge = allEdges.find(
      (e) =>
        (e.target === authNode.id &&
          paymentsNodes.some((p) => p.id === e.source)) ||
        (e.source === authNode.id &&
          paymentsNodes.some((p) => p.id === e.target)) ||
        (e.target === authNode.id && e.targetHandle === "payments-plugin-in"),
    );
    if (authEdge) {
      const pId =
        authEdge.target === authNode.id ? authEdge.source : authEdge.target;
      const matched = paymentsNodes.find((n) => n.id === pId);
      if (matched) return matched;
    }
  }

  const allWebApps = allNodes.filter((n) => n.type === "webApp");
  if (paymentsNodes.length === 1 && allWebApps.length <= 1) {
    return paymentsNodes[0] || null;
  }

  return null;
}

/**
 * Generates the Creem client singleton file (lib/creem.ts)
 */
export function generateCreemClientFile(
  apiKeyEnv: string = "CREEM_API_KEY",
  webhookSecretEnv: string = "CREEM_WEBHOOK_SECRET",
  testModeEnv: string = "CREEM_TEST_MODE",
): CompiledFile {
  return {
    filename: "lib/creem.ts",
    language: "typescript",
    content: `import { createCreem } from "creem_io";

export const isCreemTestMode =
  process.env.${testModeEnv} === "true" ||
  (process.env.${testModeEnv} !== "false" && process.env.NODE_ENV !== "production");

export const CREEM_API_BASE_URL = isCreemTestMode
  ? "https://test-api.creem.io/v1"
  : "https://api.creem.io/v1";

export const creem = createCreem({
  apiKey: process.env.${apiKeyEnv} || "",
  webhookSecret: process.env.${webhookSecretEnv} || "",
  testMode: isCreemTestMode,
});
`,
  };
}

/**
 * Generates typed REST helper for Creem Customer Credits & Usage Meters (lib/creem/rest.ts)
 */
export function generateCreemRestFile(
  apiKeyEnv: string = "CREEM_API_KEY",
): CompiledFile {
  return {
    filename: "lib/creem/rest.ts",
    language: "typescript",
    content: `import { CREEM_API_BASE_URL } from "@/lib/creem";

async function creemRest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const apiKey = process.env.${apiKeyEnv} || "";
  if (!apiKey) {
    throw new Error("${apiKeyEnv} is not configured");
  }

  const res = await fetch(\`\${CREEM_API_BASE_URL}\${path}\`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      ...(init.headers || {}),
    },
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(\`Creem REST error (\${res.status}): \${errText}\`);
  }

  return (await res.json()) as T;
}

export interface CreateCreditAccountInput {
  customerId: string;
  name?: string;
  unitLabel?: string;
}

export async function createCreemCreditAccount(input: CreateCreditAccountInput) {
  return creemRest<{ id: string; balance?: string | number; unit_label?: string }>(
    "/customer-credits/accounts",
    {
      method: "POST",
      body: JSON.stringify({
        customer_id: input.customerId,
        name: input.name || "credits",
        unit_label: input.unitLabel || "credits",
      }),
    },
  );
}

export async function getCreemCreditAccount(accountId: string) {
  return creemRest<{ id: string; balance?: string | number; unit_label?: string }>(
    \`/customer-credits/accounts/\${encodeURIComponent(accountId)}\`,
  );
}

export async function creditCreemAccount(
  accountId: string,
  amount: number | string,
  reference: string,
) {
  return creemRest<{ id: string; balance?: string | number }>(
    \`/customer-credits/accounts/\${encodeURIComponent(accountId)}/credit\`,
    {
      method: "POST",
      body: JSON.stringify({
        amount: String(amount),
        reference,
      }),
    },
  );
}

export async function debitCreemAccount(
  accountId: string,
  amount: number | string,
  reference: string,
) {
  return creemRest<{ id: string; balance?: string | number }>(
    \`/customer-credits/accounts/\${encodeURIComponent(accountId)}/debit\`,
    {
      method: "POST",
      body: JSON.stringify({
        amount: String(amount),
        reference,
      }),
    },
  );
}

export interface CreateMeterInput {
  name: string;
  eventName: string;
  aggregation?: "count" | "sum" | "max";
  unitLabel?: string;
}

export async function createCreemMeter(input: CreateMeterInput) {
  return creemRest<{ id: string; event_name: string }>("/meters", {
    method: "POST",
    body: JSON.stringify({
      name: input.name,
      event_name: input.eventName,
      aggregation: input.aggregation || "count",
      unit_label: input.unitLabel || "units",
    }),
  });
}

export interface RecordMeterEventInput {
  eventName: string;
  customerId: string;
  value?: number;
  idempotencyKey?: string;
  metadata?: Record<string, string | number>;
}

export async function recordCreemMeterEvent(input: RecordMeterEventInput) {
  return creemRest<{ ok?: boolean; id?: string }>("/meters/events", {
    method: "POST",
    body: JSON.stringify({
      event_name: input.eventName,
      customer_id: input.customerId,
      value: input.value ?? 1,
      idempotency_key: input.idempotencyKey,
      metadata: input.metadata,
    }),
  });
}
`,
  };
}

/**
 * Generates Creem redirect signature verification helper (lib/creem/verify-redirect.ts)
 * Follows docs.creem.io: preserves parameter arrival order, omits empty/null params,
 * joins with `|`, appends `salt=${apiKey}`, and hashes with SHA-256 hex.
 */
export function generateVerifyRedirectFile(
  apiKeyEnv: string = "CREEM_API_KEY",
): CompiledFile {
  return {
    filename: "lib/creem/verify-redirect.ts",
    language: "typescript",
    content: `import crypto from "crypto";

export function verifyCreemRedirectSignature(
  searchParams: URLSearchParams | Array<[string, string | null | undefined]>,
  apiKey: string = process.env.${apiKeyEnv} || "",
): { valid: boolean; signature: string | null } {
  if (!apiKey) {
    return { valid: false, signature: null };
  }

  const entries: Array<[string, string | null | undefined]> =
    searchParams instanceof URLSearchParams
      ? Array.from(searchParams.entries())
      : searchParams;

  let signature: string | null = null;
  const parts: string[] = [];

  for (const [key, value] of entries) {
    if (key === "signature") {
      signature = value ?? null;
      continue;
    }
    if (value === null || value === undefined || value === "" || value === "null") {
      continue;
    }
    parts.push(\`\${key}=\${value}\`);
  }

  if (!signature) {
    return { valid: false, signature: null };
  }

  parts.push(\`salt=\${apiKey}\`);
  const canonical = parts.join("|");
  const expected = crypto.createHash("sha256").update(canonical, "utf8").digest("hex");

  const sigBuf = Buffer.from(signature, "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length) {
    return { valid: false, signature };
  }

  return {
    valid: crypto.timingSafeEqual(sigBuf, expBuf),
    signature,
  };
}
`,
  };
}

/**
 * Generates async-safe database subscription & billing synchronizer (lib/billing/sync-subscription.ts)
 */
export function generateSubscriptionSyncFile(options: {
  gracePeriodDays?: number;
  enableCredits?: boolean;
  enableLicenses?: boolean;
  enableOrders?: boolean;
  plans?: PaymentsPlanConfig[];
} = {}): CompiledFile {
  const gracePeriodDays = options.gracePeriodDays ?? 3;
  const planCreditMap = Object.fromEntries(
    (options.plans || [])
      .filter((p) => typeof p.creditsGranted === "number" && p.creditsGranted > 0)
      .map((p) => [p.id, p.creditsGranted]),
  );

  return {
    filename: "lib/billing/sync-subscription.ts",
    language: "typescript",
    content: `import crypto from "crypto";

/**
 * Synchronizes Creem billing events with @workspace/db across SQLite, Postgres, MySQL, and Drizzle.
 * All helper calls are wrapped in Promise.resolve(...) for sync/async engine compatibility.
 */
export type CreemSubscriptionStatus =
  | "active"
  | "trialing"
  | "past_due"
  | "scheduled_cancel"
  | "canceled"
  | "expired"
  | "unpaid"
  | "paused";

export interface SyncSubscriptionParams {
  userId?: string;
  customerEmail?: string;
  creemCustomerId?: string;
  creemSubscriptionId: string;
  productId?: string;
  plan: string;
  status: CreemSubscriptionStatus;
  units?: number;
  currentPeriodStart?: number | string | Date;
  currentPeriodEnd?: number | string | Date;
  trialEnd?: number | string | Date;
  cancelAtPeriodEnd?: boolean;
}

export interface SyncOrderParams {
  userId?: string;
  creemOrderId: string;
  creemTransactionId?: string;
  creemCustomerId?: string;
  productId?: string;
  amount?: number;
  currency?: string;
  type?: string;
  status: string;
}

export interface SyncLicenseParams {
  userId?: string;
  orderId?: string;
  creemLicenseKey: string;
  instanceId?: string;
  instanceName?: string;
  status: string;
  activationCount?: number;
  activationLimit?: number | null;
  expiresAt?: string | Date | null;
}

const GRACE_PERIOD_DAYS = ${gracePeriodDays};
const PLAN_CREDITS_MAP: Record<string, number> = ${JSON.stringify(planCreditMap)};

function toIso(val?: number | string | Date | null): string {
  if (!val) return "";
  if (val instanceof Date) return val.toISOString();
  if (typeof val === "number") return new Date(val).toISOString();
  return String(val);
}

type DynamicDb = Record<string, (...args: unknown[]) => unknown>;

async function loadDb(): Promise<DynamicDb | null> {
  const mod = await import("@workspace/db").catch(() => null);
  return mod as DynamicDb | null;
}

async function callDb(db: DynamicDb, fnName: string, ...args: unknown[]): Promise<unknown> {
  const fn = db[fnName];
  if (typeof fn !== "function") return undefined;
  return await Promise.resolve(fn(...args));
}

/**
 * Checks & records Creem webhook event.id for idempotency. Returns false if already processed.
 */
export async function claimWebhookEvent(creemEventId: string, eventType: string): Promise<boolean> {
  if (!creemEventId) return true;
  const db = await loadDb();
  if (!db) return true;

  try {
    const existingList =
      (await callDb(db, "findAllWebhookEvents", 200, 0)) ||
      (await callDb(db, "findAllWebhook_events", 200, 0));
    if (Array.isArray(existingList)) {
      const seen = existingList.some(
        (item: Record<string, unknown>) => item?.creemEventId === creemEventId,
      );
      if (seen) return false;
    }

    const createFn =
      typeof db.createWebhookEvent === "function"
        ? "createWebhookEvent"
        : typeof db.createWebhook_event === "function"
        ? "createWebhook_event"
        : null;

    if (createFn) {
      await callDb(db, createFn, {
        id: crypto.randomUUID(),
        creemEventId,
        eventType,
        status: "processed",
        processedAt: new Date().toISOString(),
      });
    }
  } catch {
    // Unique constraint conflict means event was already claimed concurrently
    return false;
  }

  return true;
}

/**
 * Resolves local userId from explicit userId, creemCustomerId, or email.
 */
export async function resolveUserId(params: {
  userId?: string;
  creemCustomerId?: string;
  customerEmail?: string;
}): Promise<string | undefined> {
  if (params.userId) return params.userId;
  const db = await loadDb();
  if (!db) return undefined;

  const users =
    (await callDb(db, "findAllUsers", 500, 0)) ||
    (await callDb(db, "findAllUser", 500, 0));

  if (Array.isArray(users)) {
    const byCustomer = params.creemCustomerId
      ? users.find((u: Record<string, unknown>) => u?.creemCustomerId === params.creemCustomerId)
      : undefined;
    if (byCustomer && typeof (byCustomer as Record<string, unknown>).id === "string") {
      return String((byCustomer as Record<string, unknown>).id);
    }

    const byEmail = params.customerEmail
      ? users.find(
          (u: Record<string, unknown>) =>
            String(u?.email || "").toLowerCase() === params.customerEmail!.toLowerCase(),
        )
      : undefined;
    if (byEmail && typeof (byEmail as Record<string, unknown>).id === "string") {
      return String((byEmail as Record<string, unknown>).id);
    }
  }

  return undefined;
}

export async function syncSubscriptionToDatabase(params: SyncSubscriptionParams) {
  try {
    const db = await loadDb();
    const resolvedUserId = await resolveUserId(params);
    const periodEndIso = toIso(params.currentPeriodEnd);
    const gracePeriodEndsAt =
      params.status === "past_due"
        ? new Date(Date.now() + GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000).toISOString()
        : "";

    if (db) {
      let existingMatch: Record<string, unknown> | undefined;

      // 1. Prefer lookup by creemSubscriptionId for renewals/cancellations/upgrades
      const allSubs = await callDb(db, "findAllSubscriptions", 500, 0);
      if (Array.isArray(allSubs) && params.creemSubscriptionId) {
        existingMatch = allSubs.find(
          (s: Record<string, unknown>) => s?.creemSubscriptionId === params.creemSubscriptionId,
        ) as Record<string, unknown> | undefined;
      }

      // 2. Fallback lookup by userId
      if (!existingMatch && resolvedUserId) {
        const userSubs = await callDb(db, "findSubscriptionsByUserId", resolvedUserId);
        if (Array.isArray(userSubs) && userSubs.length > 0) {
          existingMatch = userSubs[0] as Record<string, unknown>;
        }
      }

      const payload = {
        userId: resolvedUserId || (existingMatch?.userId as string | undefined) || "",
        creemSubscriptionId: params.creemSubscriptionId,
        creemCustomerId: params.creemCustomerId || "",
        productId: params.productId || "",
        plan: params.plan,
        status: params.status,
        units: params.units ?? 1,
        currentPeriodStart: toIso(params.currentPeriodStart),
        currentPeriodEnd: periodEndIso,
        trialEnd: toIso(params.trialEnd),
        gracePeriodEndsAt,
        cancelAtPeriodEnd: Boolean(params.cancelAtPeriodEnd),
        updatedAt: new Date().toISOString(),
      };

      let subResult: unknown;
      if (existingMatch?.id) {
        subResult = await callDb(db, "updateSubscription", existingMatch.id, payload);
      } else {
        subResult = await callDb(db, "createSubscription", {
          id: crypto.randomUUID(),
          ...payload,
          createdAt: new Date().toISOString(),
        });
      }

      // 3. Keep user.plan & user.creemCustomerId in sync for Better Auth customSession claims
      if (resolvedUserId) {
        const nextUserPlan =
          params.status === "expired" || params.status === "canceled" || params.status === "unpaid"
            ? "free"
            : params.plan;
        const userPatch: Record<string, unknown> = { plan: nextUserPlan };
        if (params.creemCustomerId) {
          userPatch.creemCustomerId = params.creemCustomerId;
        }
        await callDb(db, "updateUser", resolvedUserId, userPatch);
      }

      return subResult ?? { success: true };
    }

    console.log("[Billing Sync] Synced subscription in memory/event log:", {
      creemSubscriptionId: params.creemSubscriptionId,
      plan: params.plan,
      status: params.status,
      customerEmail: params.customerEmail,
      userId: resolvedUserId,
    });

    return { success: true };
  } catch (error) {
    console.error("[Billing Sync Error] Failed to persist subscription to database:", error);
    return { success: false, error };
  }
}

export async function syncOrderToDatabase(params: SyncOrderParams) {
  const db = await loadDb();
  if (!db) return { success: true };
  const resolvedUserId = await resolveUserId({
    userId: params.userId,
    creemCustomerId: params.creemCustomerId,
  });

  const createFn =
    typeof db.createPaymentOrder === "function"
      ? "createPaymentOrder"
      : typeof db.createPayment_order === "function"
      ? "createPayment_order"
      : null;

  if (!createFn) return { success: true };

  return await callDb(db, createFn, {
    id: crypto.randomUUID(),
    userId: resolvedUserId || "",
    creemOrderId: params.creemOrderId,
    creemTransactionId: params.creemTransactionId || "",
    creemCustomerId: params.creemCustomerId || "",
    productId: params.productId || "",
    amount: params.amount ?? 0,
    currency: params.currency || "USD",
    type: params.type || "onetime",
    status: params.status,
    createdAt: new Date().toISOString(),
  });
}

export async function syncLicenseToDatabase(params: SyncLicenseParams) {
  const db = await loadDb();
  if (!db) return { success: true };

  const allLicenses =
    (await callDb(db, "findAllLicenses", 500, 0)) ||
    (await callDb(db, "findAllLicense", 500, 0));
  const existing = Array.isArray(allLicenses)
    ? (allLicenses.find(
        (l: Record<string, unknown>) => l?.creemLicenseKey === params.creemLicenseKey,
      ) as Record<string, unknown> | undefined)
    : undefined;

  const payload = {
    userId: params.userId || (existing?.userId as string | undefined) || "",
    orderId: params.orderId || (existing?.orderId as string | undefined) || "",
    creemLicenseKey: params.creemLicenseKey,
    instanceId: params.instanceId || "",
    instanceName: params.instanceName || "",
    status: params.status,
    activationCount: params.activationCount ?? 0,
    activationLimit: params.activationLimit ?? undefined,
    expiresAt: toIso(params.expiresAt),
  };

  if (existing?.id && typeof db.updateLicense === "function") {
    return await callDb(db, "updateLicense", existing.id, payload);
  }
  if (typeof db.createLicense === "function") {
    return await callDb(db, "createLicense", {
      id: crypto.randomUUID(),
      ...payload,
      createdAt: new Date().toISOString(),
    });
  }
  return { success: true };
}

export async function adjustLocalCredits(params: {
  userId?: string;
  creemCustomerId?: string;
  amount: number;
  type: "grant" | "debit" | "refund";
  reference: string;
  unitLabel?: string;
}) {
  const db = await loadDb();
  if (!db) return { balance: 0 };
  const resolvedUserId = await resolveUserId(params);
  if (!resolvedUserId) return { balance: 0 };

  const allAccounts =
    (await callDb(db, "findAllCreditAccounts", 500, 0)) ||
    (await callDb(db, "findAllCredit_accounts", 500, 0));
  const existingAcc = Array.isArray(allAccounts)
    ? (allAccounts.find(
        (a: Record<string, unknown>) => a?.userId === resolvedUserId,
      ) as Record<string, unknown> | undefined)
    : undefined;

  const prevBalance = Number(existingAcc?.balance || 0);
  const nextBalance = Math.max(0, prevBalance + params.amount);

  if (existingAcc?.id) {
    const updateAccFn =
      typeof db.updateCreditAccount === "function"
        ? "updateCreditAccount"
        : "updateCredit_account";
    await callDb(db, updateAccFn, existingAcc.id, {
      balance: nextBalance,
      updatedAt: new Date().toISOString(),
    });
  } else {
    const createAccFn =
      typeof db.createCreditAccount === "function"
        ? "createCreditAccount"
        : "createCredit_account";
    await callDb(db, createAccFn, {
      id: crypto.randomUUID(),
      userId: resolvedUserId,
      creemCreditAccountId: "",
      balance: nextBalance,
      unitLabel: params.unitLabel || "credits",
      updatedAt: new Date().toISOString(),
    });
  }

  const createLedgerFn =
    typeof db.createCreditLedger === "function"
      ? "createCreditLedger"
      : typeof db.createCredit_ledger === "function"
      ? "createCredit_ledger"
      : null;
  if (createLedgerFn) {
    await callDb(db, createLedgerFn, {
      id: crypto.randomUUID(),
      userId: resolvedUserId,
      amount: params.amount,
      type: params.type,
      reference: params.reference,
      createdAt: new Date().toISOString(),
    });
  }

  return { balance: nextBalance };
}

export function getCreditsForPlan(planIdOrName?: string): number {
  if (!planIdOrName) return 0;
  return PLAN_CREDITS_MAP[planIdOrName] || 0;
}
`,
  };
}
