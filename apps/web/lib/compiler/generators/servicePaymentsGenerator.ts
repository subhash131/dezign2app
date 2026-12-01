// ═══════════════════════════════════════════════════════════════════════════
// MODULE:  servicePaymentsGenerator
// LAYER:   generators
// PURPOSE: Multi-target Creem.io codegen for standalone ServiceNodes
//          (Express v4 TypeScript, FastAPI v0 Python, Go v1 Gin) whenever a
//          Payments node is directly wired to the service.
// ═══════════════════════════════════════════════════════════════════════════

import { BackendNode, BackendEdge } from "@/types/canvas";
import { CompiledFile } from "@workspace/canvas/types";
import { resolveRuntimeEnvValue } from "./generateEnvFile";

export function resolveServicePaymentsNode(
  serviceNode: BackendNode,
  allNodes: BackendNode[] = [],
  allEdges: BackendEdge[] = [],
): BackendNode | null {
  const paymentsNodes = allNodes.filter((n) => n.type === "payments");
  if (paymentsNodes.length === 0) return null;

  const edge = allEdges.find(
    (e) =>
      (e.source === serviceNode.id && paymentsNodes.some((p) => p.id === e.target)) ||
      (e.target === serviceNode.id && paymentsNodes.some((p) => p.id === e.source)),
  );
  if (!edge) return null;

  const targetId = edge.source === serviceNode.id ? edge.target : edge.source;
  return paymentsNodes.find((p) => p.id === targetId) || null;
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
): void {
  const paymentsNode = resolveServicePaymentsNode(serviceNode, allNodes, allEdges);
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
): void {
  const paymentsNode = resolveServicePaymentsNode(serviceNode, allNodes, allEdges);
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


async def creem_request(method: str, path: str, json_body: dict | None = None) -> dict:
    async with httpx.AsyncClient(timeout=20.0) as client:
        res = await client.request(
            method,
            f"{get_creem_base_url()}{path}",
            headers=get_creem_headers(),
            json=json_body,
        )
        res.raise_for_status()
        return res.json()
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
): void {
  const paymentsNode = resolveServicePaymentsNode(serviceNode, allNodes, allEdges);
  if (!paymentsNode) return;

  const apiKeyEnv = paymentsNode.data?.apiKeyEnv || "CREEM_API_KEY";
  const webhookSecretEnv = paymentsNode.data?.webhookSecretEnv || "CREEM_WEBHOOK_SECRET";
  const testModeEnv = paymentsNode.data?.testModeEnv || "CREEM_TEST_MODE";

  files.push({
    filename: "internal/billing/creem.go",
    language: "go",
    content: `package billing

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"net/http"
	"os"
	"strings"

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
`,
  });

  appendCreemEnvVars(files, apiKeyEnv, webhookSecretEnv, testModeEnv);
}
