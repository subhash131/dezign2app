// ═══════════════════════════════════════════════════════════════════════════
// MODULE:  emailFileGenerator
// LAYER:   generators / webClients / nextjs / v16
// PURPOSE: Orchestrates Resend Email, Incoming Mails (email.received) & Mailbox
//          codegen for Next.js 16 web apps: client, templates, Svix webhook,
//          mailbox sync, REST routes, Inbox UI, dependencies, and env vars.
// ═══════════════════════════════════════════════════════════════════════════

import { BackendNode, BackendEdge } from "@/types/canvas";
import {
  CompiledFile,
  EmailCapabilitiesConfig,
  EmailMailboxConfig,
  EmailTemplateConfig,
} from "@workspace/canvas/types";
import {
  resolveEmailNode,
  generateResendClientFile,
  generateEmailTemplatesFile,
  generateMailboxSyncFile,
} from "./email/core";
import {
  generateResendWebhookRoute,
  generateEmailSendRoute,
  generateMailboxRoutes,
} from "./email/routes";
import { generateMailboxInboxComponent } from "./email/ui";
import { resolveRuntimeEnvValue } from "../../../generators/generateEnvFile";

export interface GenerateEmailFilesParams {
  files: CompiledFile[];
  webAppNode?: BackendNode;
  authNode?: BackendNode | null;
  allNodes?: BackendNode[];
  allEdges?: BackendEdge[];
}

export {
  resolveEmailNode,
  generateResendClientFile,
  generateEmailTemplatesFile,
  generateMailboxSyncFile,
  generateResendWebhookRoute,
  generateEmailSendRoute,
  generateMailboxRoutes,
  generateMailboxInboxComponent,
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
      const header = existingContent.includes("# Resend Email")
        ? ""
        : "\n# Resend Email & Mailbox\n";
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

export function generateEmailFilesAndDependencies({
  files,
  webAppNode,
  authNode,
  allNodes = [],
  allEdges = [],
}: GenerateEmailFilesParams): void {
  const emailNode = resolveEmailNode(webAppNode, authNode, allNodes, allEdges);
  if (!emailNode) return;

  const data = emailNode.data || {};
  const apiKeyEnv = data.apiKeyEnv || "RESEND_API_KEY";
  const fromEmailEnv = data.fromEmailEnv || "EMAIL_FROM";
  const defaultFromEmail =
    data.defaultFromEmail || "Acme <onboarding@resend.dev>";
  const replyTo = data.replyTo;
  const webhookSecretEnv = data.webhookSecretEnv || "RESEND_WEBHOOK_SECRET";
  const receivingDomainEnv =
    data.receivingDomainEnv || "RESEND_RECEIVING_DOMAIN";
  const mailboxConfig: EmailMailboxConfig = data.mailboxConfig || {};
  const receivingDomain = mailboxConfig.receivingDomain || "inbox.resend.app";
  const templates: EmailTemplateConfig[] = data.templates || [];
  const caps: EmailCapabilitiesConfig = {
    transactional: true,
    batch: true,
    reactEmail: false,
    webhooks: true,
    receiving: true,
    mailbox: true,
    attachments: true,
    domains: false,
    ...(data.capabilities || {}),
  };
  const hasAuth = Boolean(authNode);

  // 1. Core Resend SDK client, templates, and Mailbox DB sync
  files.push(
    generateResendClientFile({
      apiKeyEnv,
      fromEmailEnv,
      defaultFromEmail,
      replyTo,
      webhookSecretEnv,
      enableBatch: caps.batch,
      enableReceiving: caps.receiving,
    }),
  );
  files.push(generateEmailTemplatesFile(templates));
  if (caps.mailbox || caps.receiving || caps.webhooks) {
    files.push(generateMailboxSyncFile(mailboxConfig));
  }

  // 2. Outbound Send & Svix Webhook Receiver Routes
  if (caps.transactional !== false) {
    files.push(generateEmailSendRoute(hasAuth, Boolean(caps.mailbox)));
  }
  if (caps.webhooks || caps.receiving || caps.mailbox) {
    files.push(
      generateResendWebhookRoute(webhookSecretEnv, {
        enableReceiving: caps.receiving,
        enableMailbox: caps.mailbox,
      }),
    );
  }

  // 3. Mailbox REST Routes & Inbox UI
  if (caps.mailbox) {
    files.push(...generateMailboxRoutes(hasAuth, mailboxConfig));
    if (mailboxConfig.generateInboxUi !== false) {
      files.push(generateMailboxInboxComponent());
    }
  }

  // 4. Update package.json dependencies
  const pkgFileIdx = files.findIndex((f) => f.filename === "package.json");
  if (pkgFileIdx !== -1) {
    try {
      const pkgObj = JSON.parse(files[pkgFileIdx]!.content);
      pkgObj.dependencies = pkgObj.dependencies || {};
      pkgObj.dependencies["resend"] = "^6.21.0";
      if (caps.reactEmail) {
        pkgObj.dependencies["@react-email/components"] = "^0.0.31";
      }
      files[pkgFileIdx]!.content = JSON.stringify(pkgObj, null, 2);
    } catch {
      // Preserve existing content on parse failure
    }
  }

  // 5. Update .env (real configured secrets or empty, never fake placeholders) and .env.example
  const resolvedApiKey = resolveRuntimeEnvValue(apiKeyEnv).trim();
  const resolvedWebhookSecret = resolveRuntimeEnvValue(webhookSecretEnv).trim();

  const envLines: string[] = [
    "",
    "# Resend Email & Mailbox",
    `${apiKeyEnv}=${resolvedApiKey}`,
    `${fromEmailEnv}=${defaultFromEmail}`,
    `${webhookSecretEnv}=${resolvedWebhookSecret}`,
    `${receivingDomainEnv}=${receivingDomain}`,
  ];
  const envExampleLines: string[] = [
    "",
    "# Resend Email & Mailbox",
    `${apiKeyEnv}=re_your_resend_api_key_here`,
    `${fromEmailEnv}=${defaultFromEmail}`,
    `${webhookSecretEnv}=whsec_your_resend_webhook_secret_here`,
    `${receivingDomainEnv}=${receivingDomain}`,
  ];
  appendEnvBlock(files, ".env", "dotenv", envLines);
  appendEnvBlock(files, ".env.example", "dotenv", envExampleLines);
}
