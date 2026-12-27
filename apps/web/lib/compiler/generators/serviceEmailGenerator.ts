// ═══════════════════════════════════════════════════════════════════════════
// MODULE:  serviceEmailGenerator
// LAYER:   generators
// PURPOSE: Multi-target Resend Email & Inbound Receiving codegen for
//          standalone ServiceNodes (Express v4 TS, FastAPI v0 Python, Go v1 Gin)
//          whenever an Email node is directly wired or used by an email_send step.
// ═══════════════════════════════════════════════════════════════════════════

import { BackendNode, BackendEdge } from "@/types/canvas";
import { CompiledFile } from "@workspace/canvas/types";
import { parseEmailWebhookOutHandle } from "@workspace/canvas";
import { collectPipelineImports, renderPipeline } from "./routeGenerator/pipeline";
import { resolveRuntimeEnvValue } from "./generateEnvFile";

export function resolveServiceEmailNode(
  serviceNode: BackendNode,
  allNodes: BackendNode[] = [],
  allEdges: BackendEdge[] = [],
): BackendNode | null {
  const emailNodes = allNodes.filter((n) => n.type === "email");
  if (emailNodes.length === 0) return null;

  const edge = allEdges.find(
    (e) =>
      (e.source === serviceNode.id &&
        emailNodes.some((em) => em.id === e.target)) ||
      (e.target === serviceNode.id &&
        emailNodes.some((em) => em.id === e.source)),
  );
  if (edge) {
    const targetId = edge.source === serviceNode.id ? edge.target : edge.source;
    return emailNodes.find((em) => em.id === targetId) || null;
  }

  // Also check if any endpoint/event on this service references an email node via email_send
  const eps = serviceNode.data?.endpoints || [];
  for (const ep of eps) {
    for (const step of ep.pipelineSteps || []) {
      if (step.type === "email_send" && step.enabled !== false) {
        const matched = step.emailNodeId
          ? emailNodes.find((em) => em.id === step.emailNodeId)
          : emailNodes[0];
        if (matched) return matched;
      }
    }
  }

  return null;
}

function appendResendEnvVars(
  files: CompiledFile[],
  apiKeyEnv: string,
  fromEmailEnv: string,
  defaultFromEmail: string,
  webhookSecretEnv: string,
  receivingDomainEnv: string,
  receivingDomain: string,
) {
  const buildBlock = (includeSecrets: boolean) => {
    const apiKeyVal = includeSecrets ? resolveRuntimeEnvValue(apiKeyEnv).trim() : "re_your_resend_api_key_here";
    const webhookSecretVal = includeSecrets
      ? resolveRuntimeEnvValue(webhookSecretEnv).trim()
      : "whsec_your_resend_webhook_secret_here";
    return (
      [
        "",
        "# Resend Email & Mailbox",
        `${apiKeyEnv}=${apiKeyVal}`,
        `${fromEmailEnv}=${defaultFromEmail}`,
        `${webhookSecretEnv}=${webhookSecretVal}`,
        `${receivingDomainEnv}=${receivingDomain}`,
      ].join("\n") + "\n"
    );
  };

  for (const fname of [".env", ".env.example"]) {
    const envBlock = buildBlock(fname === ".env");
    const idx = files.findIndex((f) => f.filename === fname);
    if (idx !== -1 && !files[idx]!.content.includes(apiKeyEnv)) {
      files[idx]!.content += envBlock;
    } else if (idx === -1) {
      files.push({
        filename: fname,
        language: "dotenv",
        content: envBlock.trimStart(),
      });
    }
  }
}

export function resolveWebhookDispatches(
  emailNode: BackendNode,
  serviceNode: BackendNode,
  allEdges: BackendEdge[],
): Array<{ event: string; route: string; method: string }> {
  const serviceEndpoints = serviceNode.data?.endpoints || [];
  const handlers = emailNode.data?.webhookHandlers || [];
  const dispatches: Array<{ event: string; route: string; method: string }> = [];

  for (const e of allEdges) {
    if (e.source !== emailNode.id || e.target !== serviceNode.id) continue;
    const epId = e.targetHandle?.startsWith("endpoint-in-")
      ? e.targetHandle.slice("endpoint-in-".length)
      : null;
    const ep = epId ? serviceEndpoints.find((item) => item.id === epId) : undefined;
    const routePath =
      ep?.route ||
      (ep?.name?.startsWith("/") ? ep.name : ep?.name ? `/${ep.name}` : null);
    if (!routePath) continue;

    const method = (ep?.type || "POST").toUpperCase();
    const webhookKey = parseEmailWebhookOutHandle(e.sourceHandle);
    const matchedHandler = webhookKey
      ? handlers.find((h) => h.id === webhookKey)
      : undefined;

    const eventsToDispatch = matchedHandler?.events?.length
      ? matchedHandler.events
      : Array.isArray(e.data?.emailWebhookEvents) && e.data.emailWebhookEvents.length > 0
        ? e.data.emailWebhookEvents
        : typeof e.data?.emailWebhookEvent === "string"
          ? [e.data.emailWebhookEvent]
          : webhookKey
            ? [webhookKey]
            : [];

    for (const evt of eventsToDispatch) {
      dispatches.push({ event: evt, route: routePath, method });
    }
  }

  return dispatches;
}

export function injectExpressEmailFiles(
  files: CompiledFile[],
  serviceNode: BackendNode,
  allNodes: BackendNode[],
  allEdges: BackendEdge[],
): void {
  const emailNode = resolveServiceEmailNode(serviceNode, allNodes, allEdges);
  if (!emailNode) return;

  const apiKeyEnv = emailNode.data?.apiKeyEnv || "RESEND_API_KEY";
  const fromEmailEnv = emailNode.data?.fromEmailEnv || "EMAIL_FROM";
  const defaultFromEmail =
    emailNode.data?.defaultFromEmail || "Acme <onboarding@resend.dev>";
  const webhookSecretEnv =
    emailNode.data?.webhookSecretEnv || "RESEND_WEBHOOK_SECRET";
  const receivingDomainEnv =
    emailNode.data?.receivingDomainEnv || "RESEND_RECEIVING_DOMAIN";
  const receivingDomain =
    emailNode.data?.mailboxConfig?.receivingDomain || "inbox.resend.app";
  const servicePort = String(serviceNode.data?.port || "8080");
  const webhookDispatches = resolveWebhookDispatches(emailNode, serviceNode, allEdges);

  const webhookDispatchBlock =
    webhookDispatches.length > 0
      ? `
      const dispatchTargets = (${JSON.stringify(webhookDispatches)} as Array<{ event: string; route: string; method: string }>).filter(
        (d) => d.event === event.type,
      );
      if (dispatchTargets.length > 0) {
        const baseUrl = process.env.SERVICE_SELF_URL || \`http://127.0.0.1:\${process.env.PORT || "${servicePort}"}\`;
        await Promise.allSettled(
          dispatchTargets.map((t) =>
            fetch(\`\${baseUrl}\${t.route}\`, {
              method: t.method,
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ event: event.type, data: event.data }),
            }),
          ),
        );
      }`
      : "";

  const webhookHandlersWithSteps = (emailNode.data?.webhookHandlers || []).filter(
    (h) =>
      h.events.length > 0 &&
      (h.pipelineSteps || []).some(
        (s) => s.type !== "return_response" && s.enabled !== false,
      ),
  );
  const webhookPipelineStepsAll = webhookHandlersWithSteps.flatMap((h) =>
    (h.pipelineSteps || []).filter((s) => s.type !== "return_response"),
  );
  const webhookPipelineImports =
    webhookPipelineStepsAll.length > 0
      ? collectPipelineImports(webhookPipelineStepsAll, allNodes)
      : new Map<string, Set<string>>();
  const extraWebhookImportLines: string[] = [];
  webhookPipelineImports.forEach((symbols, importPath) => {
    if (importPath === "../lib/resend") return;
    if (symbols.size > 0) {
      extraWebhookImportLines.push(
        `import { ${Array.from(symbols).join(", ")} } from "${importPath}";`,
      );
    }
  });
  const resendImports = ["resend", "getReceivedEmail"];
  const resendExtra = webhookPipelineImports.get("../lib/resend");
  if (resendExtra) {
    resendExtra.forEach((sym) => {
      if (!resendImports.includes(sym)) resendImports.push(sym);
    });
  }
  const webhookHandlersPipelineBlock =
    webhookHandlersWithSteps.length > 0
      ? "\n      const payload = event;" +
        webhookHandlersWithSteps
          .map((h) => {
            const execSteps = (h.pipelineSteps || []).filter(
              (s) => s.type !== "return_response",
            );
            const lines = renderPipeline(execSteps, "payload", { allNodes });
            return `\n      if (${JSON.stringify(h.events)}.includes(event.type)) {\n${lines
              .map((l) => `        ${l}`)
              .join("\n")}\n      }`;
          })
          .join("")
      : "";

  files.push({
    filename: "src/lib/resend.ts",
    language: "typescript",
    content: `import { Resend } from "resend";

export const resend = process.env.${apiKeyEnv}
  ? new Resend(process.env.${apiKeyEnv})
  : null;

export const DEFAULT_FROM_EMAIL =
  process.env.${fromEmailEnv} || ${JSON.stringify(defaultFromEmail)};

export async function sendEmail(input: {
  to: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  subject: string;
  html?: string;
  text?: string;
  from?: string;
  replyTo?: string | string[];
  headers?: Record<string, string>;
}) {
  if (!resend) throw new Error("${apiKeyEnv} is not configured");
  const { data, error } = await resend.emails.send({
    from: input.from || DEFAULT_FROM_EMAIL,
    to: input.to,
    ...(input.cc ? { cc: input.cc } : {}),
    ...(input.bcc ? { bcc: input.bcc } : {}),
    subject: input.subject,
    ...(input.html ? { html: input.html } : {}),
    ...(input.text ? { text: input.text } : {}),
    ...(input.replyTo ? { replyTo: input.replyTo } : {}),
    ...(input.headers ? { headers: input.headers } : {}),
  } as Parameters<Resend["emails"]["send"]>[0]);
  if (error) throw new Error(error.message);
  return data;
}

export async function sendBatchEmails(
  emails: Array<{
    to: string | string[];
    subject: string;
    html?: string;
    text?: string;
    from?: string;
  }>,
) {
  if (!resend) throw new Error("${apiKeyEnv} is not configured");
  const { data, error } = await resend.batch.send(
    emails.slice(0, 100).map((item) => ({
      from: item.from || DEFAULT_FROM_EMAIL,
      to: item.to,
      subject: item.subject,
      ...(item.html ? { html: item.html } : {}),
      ...(item.text ? { text: item.text } : {}),
    })) as Parameters<Resend["batch"]["send"]>[0],
  );
  if (error) throw new Error(error.message);
  return data;
}

export async function replyToEmail(input: {
  to: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  subject: string;
  inReplyTo?: string;
  html?: string;
  text?: string;
  from?: string;
  replyTo?: string | string[];
}) {
  const headers: Record<string, string> | undefined = input.inReplyTo
    ? { "In-Reply-To": input.inReplyTo, References: input.inReplyTo }
    : undefined;
  return sendEmail({
    from: input.from,
    to: input.to,
    cc: input.cc,
    bcc: input.bcc,
    replyTo: input.replyTo,
    subject: /^re:/i.test(input.subject) ? input.subject : \`Re: \${input.subject}\`,
    html: input.html,
    text: input.text,
    headers,
  });
}

export async function getReceivedEmail(emailId: string) {
  if (!resend) throw new Error("${apiKeyEnv} is not configured");
  const { data, error } = await resend.emails.receiving.get(emailId);
  if (error) throw new Error(error.message);
  return data;
}
`,
  });

  files.push({
    filename: "src/routes/resendWebhook.ts",
    language: "typescript",
    content: `import express, { Router, Request, Response } from "express";
import { ${resendImports.join(", ")} } from "../lib/resend";${extraWebhookImportLines.length > 0 ? `\n${extraWebhookImportLines.join("\n")}` : ""}

const router = Router();

router.post(
  "/webhooks/resend",
  express.raw({ type: "application/json" }),
  async (req: Request, res: Response) => {
    try {
      if (!resend) {
        return res.status(500).json({ error: "${apiKeyEnv} is not configured" });
      }
      const webhookSecret = process.env.${webhookSecretEnv};
      if (!webhookSecret) {
        return res.status(500).json({ error: "${webhookSecretEnv} is not configured" });
      }
      const svixId = req.header("svix-id") || "";
      const svixTimestamp = req.header("svix-timestamp") || "";
      const svixSignature = req.header("svix-signature") || "";
      if (!svixId || !svixTimestamp || !svixSignature) {
        return res.status(400).json({ error: "Missing Svix headers" });
      }

      const rawPayload = Buffer.isBuffer(req.body)
        ? req.body.toString("utf8")
        : JSON.stringify(req.body);

      const event = resend.webhooks.verify({
        payload: rawPayload,
        headers: {
          id: svixId,
          timestamp: svixTimestamp,
          signature: svixSignature,
        },
        webhookSecret,
      }) as { type: string; data?: { email_id?: string } };

      if (event.type === "email.received" && event.data?.email_id) {
        const fullEmail = await getReceivedEmail(event.data.email_id);
        console.log("[Resend] Inbound email received:", fullEmail?.subject);
      }${webhookDispatchBlock}${webhookHandlersPipelineBlock}

      return res.status(200).json({ received: true, type: event.type });
    } catch (err) {
      return res.status(400).json({
        error: err instanceof Error ? err.message : "Invalid webhook signature",
      });
    }
  },
);

export default router;
`,
  });

  const pkgIdx = files.findIndex((f) => f.filename === "package.json");
  if (pkgIdx !== -1) {
    try {
      const pkg = JSON.parse(files[pkgIdx]!.content);
      pkg.dependencies = pkg.dependencies || {};
      pkg.dependencies["resend"] = "^6.21.0";
      files[pkgIdx]!.content = JSON.stringify(pkg, null, 2);
    } catch {
      // ignore invalid package.json
    }
  }

  appendResendEnvVars(
    files,
    apiKeyEnv,
    fromEmailEnv,
    defaultFromEmail,
    webhookSecretEnv,
    receivingDomainEnv,
    receivingDomain,
  );
}

export function injectFastApiEmailFiles(
  files: CompiledFile[],
  serviceNode: BackendNode,
  allNodes: BackendNode[],
  allEdges: BackendEdge[],
): void {
  const emailNode = resolveServiceEmailNode(serviceNode, allNodes, allEdges);
  if (!emailNode) return;

  const apiKeyEnv = emailNode.data?.apiKeyEnv || "RESEND_API_KEY";
  const fromEmailEnv = emailNode.data?.fromEmailEnv || "EMAIL_FROM";
  const defaultFromEmail =
    emailNode.data?.defaultFromEmail || "Acme <onboarding@resend.dev>";
  const webhookSecretEnv =
    emailNode.data?.webhookSecretEnv || "RESEND_WEBHOOK_SECRET";
  const receivingDomainEnv =
    emailNode.data?.receivingDomainEnv || "RESEND_RECEIVING_DOMAIN";
  const receivingDomain =
    emailNode.data?.mailboxConfig?.receivingDomain || "inbox.resend.app";

  files.push({
    filename: "app/lib/resend_client.py",
    language: "python",
    content: `import os
import resend

resend.api_key = os.environ.get("${apiKeyEnv}", "")
DEFAULT_FROM_EMAIL = os.environ.get("${fromEmailEnv}", ${JSON.stringify(defaultFromEmail)})


def send_email(to: list[str] | str, subject: str, html: str | None = None, text: str | None = None):
    params: resend.Emails.SendParams = {
        "from": DEFAULT_FROM_EMAIL,
        "to": [to] if isinstance(to, str) else to,
        "subject": subject,
    }
    if html:
        params["html"] = html
    if text:
        params["text"] = text
    return resend.Emails.send(params)


def get_received_email(email_id: str):
    return resend.Emails.Receiving.get(email_id)


def list_received_emails(limit: int = 20):
    return resend.Emails.Receiving.list({"limit": limit})
`,
  });

  files.push({
    filename: "app/routers/resend_webhook.py",
    language: "python",
    content: `import os
from fastapi import APIRouter, HTTPException, Request
from svix.webhooks import Webhook, WebhookVerificationError
from app.lib.resend_client import get_received_email

router = APIRouter(prefix="/webhooks", tags=["resend"])
RESEND_WEBHOOK_SECRET = os.environ.get("${webhookSecretEnv}", "")


@router.post("/resend")
async def resend_webhook(request: Request):
    payload = await request.body()
    headers = {
        "svix-id": request.headers.get("svix-id", ""),
        "svix-timestamp": request.headers.get("svix-timestamp", ""),
        "svix-signature": request.headers.get("svix-signature", ""),
    }
    try:
        wh = Webhook(RESEND_WEBHOOK_SECRET)
        event = wh.verify(payload, headers)
    except WebhookVerificationError:
        raise HTTPException(status_code=400, detail="Invalid webhook signature")

    if event.get("type") == "email.received":
        email_id = (event.get("data") or {}).get("email_id")
        if email_id:
            full_email = get_received_email(email_id)
            return {"received": True, "email_id": email_id, "subject": full_email.get("subject")}

    return {"received": True, "type": event.get("type")}
`,
  });

  const reqIdx = files.findIndex((f) => f.filename === "requirements.txt");
  if (reqIdx !== -1) {
    const content = files[reqIdx]!.content;
    const extras: string[] = [];
    if (!content.includes("resend")) extras.push("resend>=2.0.0");
    if (!content.includes("svix")) extras.push("svix>=1.0.0");
    if (extras.length > 0) {
      files[reqIdx]!.content =
        content.trimEnd() + "\n" + extras.join("\n") + "\n";
    }
  }

  appendResendEnvVars(
    files,
    apiKeyEnv,
    fromEmailEnv,
    defaultFromEmail,
    webhookSecretEnv,
    receivingDomainEnv,
    receivingDomain,
  );
}

export function injectGoEmailFiles(
  files: CompiledFile[],
  serviceNode: BackendNode,
  allNodes: BackendNode[],
  allEdges: BackendEdge[],
): void {
  const emailNode = resolveServiceEmailNode(serviceNode, allNodes, allEdges);
  if (!emailNode) return;

  const apiKeyEnv = emailNode.data?.apiKeyEnv || "RESEND_API_KEY";
  const fromEmailEnv = emailNode.data?.fromEmailEnv || "EMAIL_FROM";
  const defaultFromEmail =
    emailNode.data?.defaultFromEmail || "Acme <onboarding@resend.dev>";
  const webhookSecretEnv =
    emailNode.data?.webhookSecretEnv || "RESEND_WEBHOOK_SECRET";
  const receivingDomainEnv =
    emailNode.data?.receivingDomainEnv || "RESEND_RECEIVING_DOMAIN";
  const receivingDomain =
    emailNode.data?.mailboxConfig?.receivingDomain || "inbox.resend.app";

  files.push({
    filename: "internal/email/resend.go",
    language: "go",
    content: `package email

import (
	"os"
	"github.com/resend/resend-go/v2"
)

func NewResendClient() *resend.Client {
	return resend.NewClient(os.Getenv("${apiKeyEnv}"))
}

func SendEmail(to []string, subject string, html string) (*resend.SendEmailResponse, error) {
	client := NewResendClient()
	from := os.Getenv("${fromEmailEnv}")
	if from == "" {
		from = ${JSON.stringify(defaultFromEmail)}
	}
	return client.Emails.Send(&resend.SendEmailRequest{
		From:    from,
		To:      to,
		Subject: subject,
		Html:    html,
	})
}
`,
  });

  files.push({
    filename: "internal/handlers/resend_webhook.go",
    language: "go",
    content: `package handlers

import (
	"encoding/json"
	"io"
	"net/http"
	"os"

	"github.com/gin-gonic/gin"
	svix "github.com/svix/svix-webhooks/go"
)

func HandleResendWebhook(c *gin.Context) {
	secret := os.Getenv("${webhookSecretEnv}")
	if secret == "" {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "${webhookSecretEnv} is not configured"})
		return
	}
	wh, err := svix.NewWebhook(secret)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	payload, err := io.ReadAll(c.Request.Body)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "failed to read body"})
		return
	}
	if err := wh.Verify(payload, c.Request.Header); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid webhook signature"})
		return
	}
	var event map[string]interface{}
	if err := json.Unmarshal(payload, &event); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid json"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"received": true, "type": event["type"]})
}
`,
  });

  appendResendEnvVars(
    files,
    apiKeyEnv,
    fromEmailEnv,
    defaultFromEmail,
    webhookSecretEnv,
    receivingDomainEnv,
    receivingDomain,
  );
}
