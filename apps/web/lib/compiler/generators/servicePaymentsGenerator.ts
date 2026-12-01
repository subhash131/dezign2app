// ═══════════════════════════════════════════════════════════════════════════
// MODULE:  servicePaymentsGenerator
// LAYER:   generators
// PURPOSE: Multi-target Creem.io codegen for standalone ServiceNodes
//          (Express v4 TypeScript, FastAPI v0 Python, Go v1 Gin) whenever a
//          Payments node is directly wired to the service.
// ═══════════════════════════════════════════════════════════════════════════

import { BackendNode, BackendEdge } from "@/types/canvas";
import { CompiledFile, Endpoint } from "@workspace/canvas/types";
import { resolveRuntimeEnvValue } from "./generateEnvFile";

function hasPaymentsOperationStep(
  serviceNode: BackendNode,
  endpoints: Array<Endpoint & { nodeId?: string }> = [],
): string | null | undefined {
  const serviceEndpoints =
    endpoints.length > 0
      ? endpoints.filter((e) => e.nodeId === serviceNode.id)
      : serviceNode.data?.endpoints || [];
  const routeGroupEps = (serviceNode.data?.routeGroups || []).flatMap(
    (g) => g.endpoints || [],
  );
  const allEps = [...serviceEndpoints, ...routeGroupEps];
  for (const ep of allEps) {
    for (const step of ep.pipelineSteps || []) {
      if (step.type === "payments_operation" && step.enabled !== false) {
        return step.paymentsNodeId || step.databaseId || "";
      }
    }
  }
  for (const ev of serviceNode.data?.consumedEvents || []) {
    for (const step of ev.pipelineSteps || []) {
      if (step.type === "payments_operation" && step.enabled !== false) {
        return step.paymentsNodeId || step.databaseId || "";
      }
    }
  }
  return undefined;
}

export function resolveServicePaymentsNode(
  serviceNode: BackendNode,
  allNodes: BackendNode[] = [],
  allEdges: BackendEdge[] = [],
  endpoints: Array<Endpoint & { nodeId?: string }> = [],
): BackendNode | null {
  const paymentsNodes = allNodes.filter((n) => n.type === "payments");
  if (paymentsNodes.length === 0) return null;

  const edge = allEdges.find(
    (e) =>
      (e.source === serviceNode.id && paymentsNodes.some((p) => p.id === e.target)) ||
      (e.target === serviceNode.id && paymentsNodes.some((p) => p.id === e.source)),
  );
  if (edge) {
    const targetId = edge.source === serviceNode.id ? edge.target : edge.source;
    return paymentsNodes.find((p) => p.id === targetId) || null;
  }

  const stepPaymentsId = hasPaymentsOperationStep(serviceNode, endpoints);
  if (stepPaymentsId !== undefined) {
    return (
      (stepPaymentsId
        ? paymentsNodes.find((p) => p.id === stepPaymentsId)
        : undefined) ||
      paymentsNodes[0] ||
      null
    );
  }

  return null;
}

function appendCreemEnvVars(
  files: CompiledFile[],
  apiKeyEnv: string,
  webhookSecretEnv: string,
  testModeEnv: string,
) {
  const buildBlock = (includeSecrets: boolean) => {
    const apiKeyVal =
      (includeSecrets ? resolveRuntimeEnvValue(apiKeyEnv).trim() : "") ||
      "creem_test_your_api_key_here";
    const webhookSecretVal =
      (includeSecrets ? resolveRuntimeEnvValue(webhookSecretEnv).trim() : "") ||
      "your_creem_webhook_secret_here";
    const testModeVal =
      (includeSecrets ? resolveRuntimeEnvValue(testModeEnv).trim() : "") || "true";
    return (
      [
        "",
        "# Creem.io Payments",
        `${apiKeyEnv}=${apiKeyVal}`,
        `${webhookSecretEnv}=${webhookSecretVal}`,
        `${testModeEnv}=${testModeVal}`,
      ].join("\n") + "\n"
    );
  };

  for (const fname of [".env", ".env.example"]) {
    const envBlock = buildBlock(fname === ".env");
    const idx = files.findIndex((f) => f.filename === fname);
    if (idx !== -1 && !files[idx]!.content.includes(apiKeyEnv)) {
      files[idx]!.content += envBlock;
    } else if (idx === -1) {
      files.push({ filename: fname, language: "dotenv", content: envBlock.trimStart() });
    }
  }
}

export function injectExpressPaymentsFiles(
  files: CompiledFile[],
  serviceNode: BackendNode,
  allNodes: BackendNode[],
  allEdges: BackendEdge[],
  endpoints: Array<Endpoint & { nodeId?: string }> = [],
): void {
  const paymentsNode = resolveServicePaymentsNode(serviceNode, allNodes, allEdges, endpoints);
  if (!paymentsNode) return;

  const apiKeyEnv = paymentsNode.data?.apiKeyEnv || "CREEM_API_KEY";
  const webhookSecretEnv = paymentsNode.data?.webhookSecretEnv || "CREEM_WEBHOOK_SECRET";
  const testModeEnv = paymentsNode.data?.testModeEnv || "CREEM_TEST_MODE";

  files.push({
    filename: "src/lib/creem.ts",
    language: "typescript",
    content: `import crypto from "crypto";
import { createCreem } from "creem_io";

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

export function verifyCreemRedirectSignature(
  entries: Array<[string, string | null | undefined]>,
  apiKey: string = process.env.${apiKeyEnv} || "",
): boolean {
  let signature = "";
  const parts: string[] = [];
  for (const [k, v] of entries) {
    if (k === "signature") {
      signature = v || "";
      continue;
    }
    if (v === null || v === undefined || v === "" || v === "null") continue;
    parts.push(\`\${k}=\${v}\`);
  }
  if (!signature || !apiKey) return false;
  parts.push(\`salt=\${apiKey}\`);
  const expected = crypto.createHash("sha256").update(parts.join("|"), "utf8").digest("hex");
  const a = Buffer.from(signature, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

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

export async function createCheckout(input: {
  productId: string;
  customerId?: string;
  email?: string;
  units?: number;
  discountCode?: string;
  successUrl?: string;
  requestId?: string;
  metadata?: Record<string, string | number | null>;
}) {
  return creem.checkouts.create({
    productId: input.productId,
    units: input.units ?? 1,
    discountCode: input.discountCode,
    successUrl: input.successUrl,
    requestId: input.requestId,
    customer: input.customerId
      ? { id: input.customerId }
      : input.email
        ? { email: input.email }
        : undefined,
    metadata: input.metadata,
  });
}

export async function getCheckout(input: { checkoutId: string }) {
  return creem.checkouts.get({ checkoutId: input.checkoutId });
}

export async function listProducts(input: { page?: number; limit?: number } = {}) {
  return creem.products.list({ page: input.page, limit: input.limit });
}

export async function createCustomerPortal(input: { customerId: string }) {
  return creem.customers.createPortal({ customerId: input.customerId });
}

export async function getCustomer(input: { customerId?: string; email?: string }) {
  return creem.customers.get({ customerId: input.customerId, email: input.email });
}

export async function createCustomer(input: {
  email: string;
  name?: string;
  country?: string;
}) {
  return creemRest<{ id: string; email: string; name?: string }>("/customers", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function getSubscription(input: { subscriptionId: string }) {
  return creem.subscriptions.get({ subscriptionId: input.subscriptionId });
}

export async function upgradeSubscription(input: {
  subscriptionId: string;
  productId: string;
  updateBehavior?: "proration-charge-immediately" | "proration-charge" | "proration-none";
}) {
  return creem.subscriptions.upgrade({
    subscriptionId: input.subscriptionId,
    productId: input.productId,
    updateBehavior: input.updateBehavior,
  });
}

export async function updateSubscription(input: {
  subscriptionId: string;
  items?: Array<{ id?: string; productId?: string; priceId?: string; units?: number }>;
  updateBehavior?: "proration-charge-immediately" | "proration-charge" | "proration-none";
}) {
  return creem.subscriptions.update({
    subscriptionId: input.subscriptionId,
    items: input.items,
    updateBehavior: input.updateBehavior,
  });
}

export async function cancelSubscription(input: {
  subscriptionId: string;
  mode?: "immediate" | "scheduled";
}) {
  return creem.subscriptions.cancel({
    subscriptionId: input.subscriptionId,
    mode: input.mode,
  });
}

export async function pauseSubscription(input: { subscriptionId: string }) {
  return creem.subscriptions.pause({ subscriptionId: input.subscriptionId });
}

export async function resumeSubscription(input: { subscriptionId: string }) {
  return creem.subscriptions.resume({ subscriptionId: input.subscriptionId });
}

export async function getDiscount(input: { discountCode?: string; discountId?: string }) {
  return creem.discounts.get({
    discountCode: input.discountCode,
    discountId: input.discountId,
  });
}

export async function createDiscount(input: {
  name: string;
  type: "percentage" | "fixed";
  duration: "forever" | "once" | "repeating";
  code?: string;
  percentage?: number;
  amount?: number;
  currency?: string;
  durationInMonths?: number;
  maxRedemptions?: number;
  appliesToProducts?: string[];
}) {
  return creem.discounts.create(input);
}

export async function deleteDiscount(input: { discountId: string }) {
  return creem.discounts.delete({ discountId: input.discountId });
}

export async function listTransactions(
  input: {
    customerId?: string;
    productId?: string;
    orderId?: string;
    page?: number;
    limit?: number;
  } = {},
) {
  return creem.transactions.list(input);
}

export async function activateLicense(input: { key: string; instanceName: string }) {
  return creem.licenses.activate({ key: input.key, instanceName: input.instanceName });
}

export async function validateLicense(input: { key: string; instanceId: string }) {
  return creem.licenses.validate({ key: input.key, instanceId: input.instanceId });
}

export async function deactivateLicense(input: { key: string; instanceId: string }) {
  return creem.licenses.deactivate({ key: input.key, instanceId: input.instanceId });
}

export async function createCreemCreditAccount(input: {
  customerId: string;
  name?: string;
  unitLabel?: string;
}) {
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

export async function getCreemCreditAccount(input: { accountId: string }) {
  return creemRest<{ id: string; balance?: string | number; unit_label?: string }>(
    \`/customer-credits/accounts/\${encodeURIComponent(input.accountId)}\`,
  );
}

export async function creditCreemAccount(input: {
  accountId: string;
  amount: number | string;
  reference?: string;
}) {
  return creemRest<{ id: string; balance?: string | number }>(
    \`/customer-credits/accounts/\${encodeURIComponent(input.accountId)}/credit\`,
    {
      method: "POST",
      body: JSON.stringify({
        amount: String(input.amount),
        reference: input.reference || \`credit_\${Date.now()}\`,
      }),
    },
  );
}

export async function debitCreemAccount(input: {
  accountId: string;
  amount: number | string;
  reference?: string;
}) {
  return creemRest<{ id: string; balance?: string | number }>(
    \`/customer-credits/accounts/\${encodeURIComponent(input.accountId)}/debit\`,
    {
      method: "POST",
      body: JSON.stringify({
        amount: String(input.amount),
        reference: input.reference || \`debit_\${Date.now()}\`,
      }),
    },
  );
}

export async function createCreemMeter(input: {
  name: string;
  eventName: string;
  aggregation?: "count" | "sum" | "max";
  unitLabel?: string;
}) {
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

export async function recordCreemMeterEvent(input: {
  eventName: string;
  customerId: string;
  value?: number;
  idempotencyKey?: string;
  metadata?: Record<string, string | number>;
}) {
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
  });

  files.push({
    filename: "src/routes/billing.ts",
    language: "typescript",
    content: `import express, { Router } from "express";
import { creem } from "../lib/creem";

export const billingRouter = Router();

billingRouter.post("/checkout", async (req, res) => {
  try {
    const { productId, email, customerId, successUrl, units, discountCode, metadata } = req.body || {};
    const checkout = await creem.checkouts.create({
      productId,
      units: units || 1,
      discountCode,
      successUrl,
      customer: customerId ? { id: customerId } : { email },
      metadata,
    });
    res.json({ checkoutId: checkout.id, checkoutUrl: checkout.checkoutUrl });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Checkout failed" });
  }
});

billingRouter.post("/portal", async (req, res) => {
  try {
    const { customerId } = req.body || {};
    const portal = await creem.customers.createPortal({ customerId });
    res.json({ url: portal.customerPortalLink });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Portal failed" });
  }
});

billingRouter.post("/subscription/cancel", async (req, res) => {
  try {
    const { subscriptionId, mode = "scheduled" } = req.body || {};
    const sub = await creem.subscriptions.cancel({ subscriptionId, mode });
    res.json({ subscription: sub });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Cancel failed" });
  }
});

billingRouter.post("/licenses/validate", async (req, res) => {
  try {
    const { key, instanceId } = req.body || {};
    const license = await creem.licenses.validate({ key, instanceId });
    res.json({ valid: license.status === "active", license });
  } catch (err) {
    res.status(400).json({ valid: false, error: err instanceof Error ? err.message : "Invalid license" });
  }
});

export const creemWebhookHandler = [
  express.raw({ type: "application/json" }),
  async (req: express.Request, res: express.Response) => {
    try {
      const signature = String(req.headers["creem-signature"] || "");
      await creem.webhooks.handleEvents(req.body, signature, {
        onCheckoutCompleted: async (data) => {
          console.log("[Creem Express] checkout.completed:", data.id);
        },
        onGrantAccess: async ({ reason, customer }) => {
          console.log("[Creem Express] Grant access:", reason, customer.email);
        },
        onRevokeAccess: async ({ reason, customer }) => {
          console.log("[Creem Express] Revoke access:", reason, customer.email);
        },
      });
      res.status(200).send("OK");
    } catch (err) {
      res.status(400).send(err instanceof Error ? err.message : "Invalid signature");
    }
  },
];
`,
  });

  const pkgIdx = files.findIndex((f) => f.filename === "package.json");
  if (pkgIdx !== -1) {
    try {
      const pkg = JSON.parse(files[pkgIdx]!.content);
      pkg.dependencies = pkg.dependencies || {};
      pkg.dependencies["creem_io"] = "^1.0.0";
      files[pkgIdx]!.content = JSON.stringify(pkg, null, 2);
    } catch {
      // keep existing
    }
  }

  appendCreemEnvVars(files, apiKeyEnv, webhookSecretEnv, testModeEnv);
}

export function injectFastApiPaymentsFiles(
  files: CompiledFile[],
  serviceNode: BackendNode,
  allNodes: BackendNode[],
  allEdges: BackendEdge[],
  endpoints: Array<Endpoint & { nodeId?: string }> = [],
): void {
  const paymentsNode = resolveServicePaymentsNode(serviceNode, allNodes, allEdges, endpoints);
  if (!paymentsNode) return;

  const apiKeyEnv = paymentsNode.data?.apiKeyEnv || "CREEM_API_KEY";
  const webhookSecretEnv = paymentsNode.data?.webhookSecretEnv || "CREEM_WEBHOOK_SECRET";
  const testModeEnv = paymentsNode.data?.testModeEnv || "CREEM_TEST_MODE";

  files.push({
    filename: "app/services/creem.py",
    language: "python",
    content: `import hashlib
import hmac
import os
from urllib.parse import parse_qsl
import httpx


def get_creem_base_url() -> str:
    test_mode = os.getenv("${testModeEnv}", "true").lower() == "true"
    return "https://test-api.creem.io/v1" if test_mode else "https://api.creem.io/v1"


def get_creem_headers() -> dict[str, str]:
    api_key = os.getenv("${apiKeyEnv}", "")
    return {
        "Content-Type": "application/json",
        "x-api-key": api_key,
    }


def verify_webhook_signature(raw_body: bytes, signature: str, secret: str | None = None) -> bool:
    signing_secret = secret or os.getenv("${webhookSecretEnv}", "")
    if not signing_secret or not signature:
        return False
    expected = hmac.new(signing_secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(signature, expected)


def verify_redirect_signature(query_string: str, api_key: str | None = None) -> bool:
    key = api_key or os.getenv("${apiKeyEnv}", "")
    if not key:
        return False
    pairs = parse_qsl(query_string, keep_blank_values=False)
    signature = ""
    parts: list[str] = []
    for k, v in pairs:
        if k == "signature":
            signature = v
            continue
        if v in (None, "", "null"):
            continue
        parts.append(f"{k}={v}")
    if not signature:
        return False
    parts.append(f"salt={key}")
    computed = hashlib.sha256("|".join(parts).encode("utf-8")).hexdigest()
    return hmac.compare_digest(signature, computed)


async def creem_request(method: str, path: str, json_body: dict | None = None, params: dict | None = None) -> dict:
    async with httpx.AsyncClient(timeout=20.0) as client:
        res = await client.request(
            method,
            f"{get_creem_base_url()}{path}",
            headers=get_creem_headers(),
            json=json_body,
            params=params,
        )
        res.raise_for_status()
        return res.json()


async def create_checkout(payload: dict) -> dict:
    return await creem_request("POST", "/checkouts", payload)


async def get_checkout(checkout_id: str) -> dict:
    return await creem_request("GET", "/checkouts", params={"checkout_id": checkout_id})


async def list_products(page: int = 1, limit: int = 50) -> dict:
    return await creem_request("GET", "/products/search", params={"page_number": page, "page_size": limit})


async def create_customer_portal(customer_id: str) -> dict:
    return await creem_request("POST", "/customers/billing", {"customer_id": customer_id})


async def get_customer(customer_id: str | None = None, email: str | None = None) -> dict:
    params = {"customer_id": customer_id} if customer_id else {"email": email}
    return await creem_request("GET", "/customers", params=params)


async def create_customer(payload: dict) -> dict:
    return await creem_request("POST", "/customers", payload)


async def get_subscription(subscription_id: str) -> dict:
    return await creem_request("GET", "/subscriptions", params={"subscription_id": subscription_id})


async def upgrade_subscription(subscription_id: str, payload: dict) -> dict:
    return await creem_request("POST", f"/subscriptions/{subscription_id}/upgrade", payload)


async def update_subscription(subscription_id: str, payload: dict) -> dict:
    return await creem_request("POST", f"/subscriptions/{subscription_id}", payload)


async def cancel_subscription(subscription_id: str, mode: str = "scheduled") -> dict:
    return await creem_request("POST", f"/subscriptions/{subscription_id}/cancel", {"mode": mode})


async def pause_subscription(subscription_id: str) -> dict:
    return await creem_request("POST", f"/subscriptions/{subscription_id}/pause", {})


async def resume_subscription(subscription_id: str) -> dict:
    return await creem_request("POST", f"/subscriptions/{subscription_id}/resume", {})


async def get_discount(discount_code: str | None = None, discount_id: str | None = None) -> dict:
    params = {"discount_code": discount_code} if discount_code else {"discount_id": discount_id}
    return await creem_request("GET", "/discounts", params=params)


async def create_discount(payload: dict) -> dict:
    return await creem_request("POST", "/discounts", payload)


async def delete_discount(discount_id: str) -> dict:
    return await creem_request("DELETE", f"/discounts/{discount_id}/delete")


async def list_transactions(customer_id: str | None = None, page: int = 1, limit: int = 25) -> dict:
    params: dict = {"page_number": page, "page_size": limit}
    if customer_id:
        params["customer_id"] = customer_id
    return await creem_request("GET", "/transactions/search", params=params)


async def activate_license(key: str, instance_name: str) -> dict:
    return await creem_request("POST", "/licenses/activate", {"key": key, "instance_name": instance_name})


async def validate_license(key: str, instance_id: str) -> dict:
    return await creem_request("POST", "/licenses/validate", {"key": key, "instance_id": instance_id})


async def deactivate_license(key: str, instance_id: str) -> dict:
    return await creem_request("POST", "/licenses/deactivate", {"key": key, "instance_id": instance_id})


async def create_credit_account(customer_id: str, name: str = "credits", unit_label: str = "credits") -> dict:
    return await creem_request("POST", "/customer-credits/accounts", {"customer_id": customer_id, "name": name, "unit_label": unit_label})


async def get_credit_account(account_id: str) -> dict:
    return await creem_request("GET", f"/customer-credits/accounts/{account_id}")


async def credit_account(account_id: str, amount: int | float | str, reference: str = "") -> dict:
    return await creem_request("POST", f"/customer-credits/accounts/{account_id}/credit", {"amount": str(amount), "reference": reference})


async def debit_account(account_id: str, amount: int | float | str, reference: str = "") -> dict:
    return await creem_request("POST", f"/customer-credits/accounts/{account_id}/debit", {"amount": str(amount), "reference": reference})


async def create_meter(name: str, event_name: str, aggregation: str = "count", unit_label: str = "units") -> dict:
    return await creem_request("POST", "/meters", {"name": name, "event_name": event_name, "aggregation": aggregation, "unit_label": unit_label})


async def record_meter_event(event_name: str, customer_id: str, value: float = 1, idempotency_key: str | None = None) -> dict:
    payload: dict = {"event_name": event_name, "customer_id": customer_id, "value": value}
    if idempotency_key:
        payload["idempotency_key"] = idempotency_key
    return await creem_request("POST", "/meters/events", payload)
`,
  });

  files.push({
    filename: "app/routers/billing.py",
    language: "python",
    content: `import json
from fastapi import APIRouter, Header, HTTPException, Request
from app.services.creem import creem_request, verify_webhook_signature, verify_redirect_signature

router = APIRouter(prefix="/billing", tags=["Billing"])


@router.post("/checkout")
async def create_checkout(payload: dict):
    return await creem_request("POST", "/checkouts", payload)


@router.post("/portal")
async def create_portal(payload: dict):
    customer_id = payload.get("customer_id") or payload.get("customerId")
    if not customer_id:
        raise HTTPException(status_code=400, detail="Missing customer_id")
    return await creem_request("POST", "/customers/billing", {"customer_id": customer_id})


@router.get("/verify-redirect")
async def verify_redirect(request: Request):
    if not verify_redirect_signature(str(request.url.query)):
        raise HTTPException(status_code=400, detail="Invalid redirect signature")
    return {"verified": True}


@router.post("/licenses/validate")
async def validate_license(payload: dict):
    return await creem_request("POST", "/licenses/validate", payload)


@router.post("/webhooks/creem")
async def creem_webhook(request: Request, creem_signature: str | None = Header(default=None)):
    raw_body = await request.body()
    if not creem_signature or not verify_webhook_signature(raw_body, creem_signature):
        raise HTTPException(status_code=401, detail="Invalid Creem webhook signature")
    event = json.loads(raw_body.decode("utf-8"))
    event_type = event.get("eventType") or event.get("type")
    return {"received": True, "eventType": event_type}
`,
  });

  const reqIdx = files.findIndex((f) => f.filename === "requirements.txt");
  if (reqIdx !== -1 && !files[reqIdx]!.content.includes("httpx")) {
    files[reqIdx]!.content += "\nhttpx>=0.27.0\n";
  }

  appendCreemEnvVars(files, apiKeyEnv, webhookSecretEnv, testModeEnv);
}

export function injectGoPaymentsFiles(
  files: CompiledFile[],
  serviceNode: BackendNode,
  allNodes: BackendNode[],
  allEdges: BackendEdge[],
  endpoints: Array<Endpoint & { nodeId?: string }> = [],
): void {
  const paymentsNode = resolveServicePaymentsNode(serviceNode, allNodes, allEdges, endpoints);
  if (!paymentsNode) return;

  const apiKeyEnv = paymentsNode.data?.apiKeyEnv || "CREEM_API_KEY";
  const webhookSecretEnv = paymentsNode.data?.webhookSecretEnv || "CREEM_WEBHOOK_SECRET";
  const testModeEnv = paymentsNode.data?.testModeEnv || "CREEM_TEST_MODE";

  files.push({
    filename: "internal/billing/creem.go",
    language: "go",
    content: `package billing

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

func CreemBaseURL() string {
	if strings.EqualFold(os.Getenv("${testModeEnv}"), "true") {
		return "https://test-api.creem.io/v1"
	}
	return "https://api.creem.io/v1"
}

func VerifyWebhookSignature(rawBody []byte, signature string) bool {
	secret := os.Getenv("${webhookSecretEnv}")
	if secret == "" || signature == "" {
		return false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(rawBody)
	expected := hex.EncodeToString(mac.Sum(nil))
	return hmac.Equal([]byte(signature), []byte(expected))
}

func VerifyRedirectSignature(orderedPairs [][2]string, signature string) bool {
	apiKey := os.Getenv("${apiKeyEnv}")
	if apiKey == "" || signature == "" {
		return false
	}
	parts := make([]string, 0, len(orderedPairs)+1)
	for _, pair := range orderedPairs {
		if pair[0] == "signature" || pair[1] == "" || pair[1] == "null" {
			continue
		}
		parts = append(parts, pair[0]+"="+pair[1])
	}
	parts = append(parts, "salt="+apiKey)
	sum := sha256.Sum256([]byte(strings.Join(parts, "|")))
	expected := hex.EncodeToString(sum[:])
	return hmac.Equal([]byte(signature), []byte(expected))
}

func WebhookHandler(c *gin.Context) {
	body, err := io.ReadAll(c.Request.Body)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "failed to read body"})
		return
	}
	sig := c.GetHeader("creem-signature")
	if !VerifyWebhookSignature(body, sig) {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "invalid signature"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"received": true})
}

func CreemRequest(method, path string, payload any) ([]byte, error) {
	var bodyReader io.Reader
	if payload != nil {
		raw, err := json.Marshal(payload)
		if err != nil {
			return nil, err
		}
		bodyReader = bytes.NewReader(raw)
	}
	req, err := http.NewRequest(method, CreemBaseURL()+path, bodyReader)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-api-key", os.Getenv("${apiKeyEnv}"))

	client := &http.Client{Timeout: 20 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	respBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("creem api error (%d): %s", resp.StatusCode, string(respBytes))
	}
	return respBytes, nil
}

func CreateCheckout(payload map[string]any) ([]byte, error) {
	return CreemRequest(http.MethodPost, "/checkouts", payload)
}

func CreateCustomerPortal(customerID string) ([]byte, error) {
	return CreemRequest(http.MethodPost, "/customers/billing", map[string]any{"customer_id": customerID})
}

func CancelSubscription(subscriptionID, mode string) ([]byte, error) {
	if mode == "" {
		mode = "scheduled"
	}
	return CreemRequest(http.MethodPost, "/subscriptions/"+subscriptionID+"/cancel", map[string]any{"mode": mode})
}

func ValidateLicense(key, instanceID string) ([]byte, error) {
	return CreemRequest(http.MethodPost, "/licenses/validate", map[string]any{"key": key, "instance_id": instanceID})
}

func DebitCreditAccount(accountID string, amount string, reference string) ([]byte, error) {
	return CreemRequest(http.MethodPost, "/customer-credits/accounts/"+accountID+"/debit", map[string]any{"amount": amount, "reference": reference})
}

func RecordMeterEvent(eventName, customerID string, value float64) ([]byte, error) {
	return CreemRequest(http.MethodPost, "/meters/events", map[string]any{"event_name": eventName, "customer_id": customerID, "value": value})
}
`,
  });

  appendCreemEnvVars(files, apiKeyEnv, webhookSecretEnv, testModeEnv);
}
