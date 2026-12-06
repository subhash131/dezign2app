// ═══════════════════════════════════════════════════════════════════════════
// MODULE:  email/core
// PURPOSE: Core Resend SDK v6 client (outbound + inbound receiving), email
//          template renderer, and async-safe Mailbox DB persistence helpers.
// ═══════════════════════════════════════════════════════════════════════════

import { BackendNode, BackendEdge } from "@/types/canvas";
import {
  CompiledFile,
  EmailMailboxConfig,
  EmailTemplateConfig,
} from "@workspace/canvas/types";

/**
 * Resolves the Email (Resend) node associated with this WebApp:
 * 1. Direct edge between Email node and WebAppNode
 * 2. Edge between Email node and the AuthNode connected to this WebApp
 * 3. Fallback: If exactly 1 Email node and at most 1 WebApp exist in the canvas
 */
export function resolveEmailNode(
  webAppNode?: BackendNode,
  authNode?: BackendNode | null,
  allNodes: BackendNode[] = [],
  allEdges: BackendEdge[] = [],
): BackendNode | null {
  const emailNodes = allNodes.filter((n) => n.type === "email");
  if (emailNodes.length === 0) return null;

  if (webAppNode) {
    const webAppEdge = allEdges.find(
      (e) =>
        (e.source === webAppNode.id &&
          emailNodes.some((em) => em.id === e.target)) ||
        (e.target === webAppNode.id &&
          emailNodes.some((em) => em.id === e.source)),
    );
    if (webAppEdge) {
      const eId =
        webAppEdge.source === webAppNode.id
          ? webAppEdge.target
          : webAppEdge.source;
      const matched = emailNodes.find((n) => n.id === eId);
      if (matched) return matched;
    }
  }

  if (authNode) {
    const authEdge = allEdges.find(
      (e) =>
        (e.target === authNode.id &&
          emailNodes.some((em) => em.id === e.source)) ||
        (e.source === authNode.id &&
          emailNodes.some((em) => em.id === e.target)) ||
        (e.target === authNode.id && e.targetHandle === "email-plugin-in"),
    );
    if (authEdge) {
      const eId =
        authEdge.target === authNode.id ? authEdge.source : authEdge.target;
      const matched = emailNodes.find((n) => n.id === eId);
      if (matched) return matched;
    }
  }

  const allWebApps = allNodes.filter((n) => n.type === "webApp");
  if (emailNodes.length === 1 && allWebApps.length <= 1) {
    return emailNodes[0] || null;
  }

  return null;
}

/**
 * Generates the Resend SDK client & outbound/inbound helpers (lib/resend.ts)
 */
export function generateResendClientFile(params: {
  apiKeyEnv?: string;
  fromEmailEnv?: string;
  defaultFromEmail?: string;
  replyTo?: string;
  webhookSecretEnv?: string;
  enableBatch?: boolean;
  enableReceiving?: boolean;
}): CompiledFile {
  const apiKeyEnv = params.apiKeyEnv || "RESEND_API_KEY";
  const fromEmailEnv = params.fromEmailEnv || "EMAIL_FROM";
  const defaultFromEmail =
    params.defaultFromEmail || "Acme <onboarding@resend.dev>";
  const defaultReplyTo = params.replyTo || "";
  const webhookSecretEnv = params.webhookSecretEnv || "RESEND_WEBHOOK_SECRET";

  return {
    filename: "lib/resend.ts",
    language: "typescript",
    content: `import type * as React from "react";
import { Resend } from "resend";

const globalForResend = globalThis as unknown as { resend?: Resend };

export function getResendClient(): Resend {
  const apiKey = process.env.${apiKeyEnv}?.trim();
  if (!apiKey) {
    throw new Error("${apiKeyEnv} environment variable is required");
  }
  if (!globalForResend.resend) {
    globalForResend.resend = new Resend(apiKey);
  }
  return globalForResend.resend;
}

export const resend = process.env.${apiKeyEnv}
  ? new Resend(process.env.${apiKeyEnv})
  : (null as unknown as Resend);

export const DEFAULT_FROM_EMAIL =
  process.env.${fromEmailEnv} || ${JSON.stringify(defaultFromEmail)};
export const DEFAULT_REPLY_TO: string | undefined = ${defaultReplyTo ? JSON.stringify(defaultReplyTo) : "undefined"};
export const RESEND_WEBHOOK_SECRET = process.env.${webhookSecretEnv} || "";

export interface SendEmailInput {
  to: string | string[];
  subject: string;
  html?: string;
  text?: string;
  react?: React.ReactNode;
  from?: string;
  replyTo?: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  scheduledAt?: string;
  headers?: Record<string, string>;
  tags?: Array<{ name: string; value: string }>;
}

export async function sendEmail(input: SendEmailInput) {
  const client = getResendClient();
  const payload = {
    from: input.from || DEFAULT_FROM_EMAIL,
    to: input.to,
    subject: input.subject,
    ...(input.html ? { html: input.html } : {}),
    ...(input.text ? { text: input.text } : {}),
    ...(input.react ? { react: input.react } : {}),
    ...(input.replyTo || DEFAULT_REPLY_TO
      ? { replyTo: input.replyTo || DEFAULT_REPLY_TO }
      : {}),
    ...(input.cc ? { cc: input.cc } : {}),
    ...(input.bcc ? { bcc: input.bcc } : {}),
    ...(input.scheduledAt ? { scheduledAt: input.scheduledAt } : {}),
    ...(input.headers ? { headers: input.headers } : {}),
    ...(input.tags ? { tags: input.tags } : {}),
  };

  const { data, error } = await client.emails.send(
    payload as Parameters<Resend["emails"]["send"]>[0],
  );
  if (error) {
    throw new Error(\`Resend send failed: \${error.message}\`);
  }
  return data;
}

export async function sendBatchEmails(emails: SendEmailInput[]) {
  const client = getResendClient();
  const payloads = emails.slice(0, 100).map((input) => ({
    from: input.from || DEFAULT_FROM_EMAIL,
    to: input.to,
    subject: input.subject,
    ...(input.html ? { html: input.html } : {}),
    ...(input.text ? { text: input.text } : {}),
    ...(input.replyTo || DEFAULT_REPLY_TO
      ? { replyTo: input.replyTo || DEFAULT_REPLY_TO }
      : {}),
    ...(input.cc ? { cc: input.cc } : {}),
    ...(input.bcc ? { bcc: input.bcc } : {}),
    ...(input.headers ? { headers: input.headers } : {}),
    ...(input.tags ? { tags: input.tags } : {}),
  }));

  const { data, error } = await client.batch.send(
    payloads as Parameters<Resend["batch"]["send"]>[0],
  );
  if (error) {
    throw new Error(\`Resend batch send failed: \${error.message}\`);
  }
  return data;
}

export async function replyToEmail(params: {
  to: string | string[];
  subject: string;
  inReplyTo?: string;
  references?: string;
  html?: string;
  text?: string;
  from?: string;
  replyTo?: string | string[];
}) {
  const headers: Record<string, string> = {};
  if (params.inReplyTo) {
    headers["In-Reply-To"] = params.inReplyTo;
    headers["References"] = params.references || params.inReplyTo;
  }
  const normalizedSubject = /^re:/i.test(params.subject.trim())
    ? params.subject.trim()
    : \`Re: \${params.subject.trim()}\`;

  return sendEmail({
    from: params.from,
    to: params.to,
    subject: normalizedSubject,
    html: params.html,
    text: params.text,
    replyTo: params.replyTo,
    headers: Object.keys(headers).length > 0 ? headers : undefined,
  });
}

export async function getReceivedEmail(emailId: string) {
  const client = getResendClient();
  const { data, error } = await client.emails.receiving.get(emailId);
  if (error) {
    throw new Error(\`Failed to retrieve received email \${emailId}: \${error.message}\`);
  }
  return data;
}

export async function listReceivedEmails(options?: { limit?: number }) {
  const client = getResendClient();
  const { data, error } = await client.emails.receiving.list(options);
  if (error) {
    throw new Error(\`Failed to list received emails: \${error.message}\`);
  }
  return data;
}

export async function listReceivedAttachments(emailId: string) {
  const client = getResendClient();
  const { data, error } = await client.emails.receiving.attachments.list({ emailId });
  if (error) {
    throw new Error(\`Failed to list attachments for \${emailId}: \${error.message}\`);
  }
  return data;
}

export async function getReceivedAttachmentDownloadUrl(
  emailId: string,
  attachmentId: string,
) {
  const client = getResendClient();
  const { data, error } = await client.emails.receiving.attachments.get({
    emailId,
    id: attachmentId,
  });
  if (error) {
    throw new Error(\`Failed to retrieve attachment \${attachmentId}: \${error.message}\`);
  }
  return data;
}
`,
  };
}

/**
 * Generates typed HTML/text email templates helper (lib/email-templates.ts)
 */
export function generateEmailTemplatesFile(
  templates: EmailTemplateConfig[],
): CompiledFile {
  const serialized = JSON.stringify(
    templates.map((t) => ({
      id: t.id,
      name: t.name,
      subject: t.subject,
      html: t.html || "",
      text: t.text || "",
    })),
    null,
    2,
  );

  return {
    filename: "lib/email-templates.ts",
    language: "typescript",
    content: `export interface EmailTemplateDefinition {
  id: string;
  name: string;
  subject: string;
  html: string;
  text: string;
}

export const EMAIL_TEMPLATES: EmailTemplateDefinition[] = ${serialized};

function interpolate(
  template: string,
  variables: Record<string, string | number | boolean | undefined>,
): string {
  return template.replace(/\\{\\{\\s*([a-zA-Z0-9_.-]+)\\s*\\}\\}/g, (_match, key) => {
    const value = variables[key];
    return value === undefined || value === null ? "" : String(value);
  });
}

export function renderEmailTemplate(
  templateNameOrId: string,
  variables: Record<string, string | number | boolean | undefined> = {},
): { subject: string; html: string; text: string } {
  const found = EMAIL_TEMPLATES.find(
    (t) =>
      t.id === templateNameOrId ||
      t.name.toLowerCase() === templateNameOrId.toLowerCase(),
  );
  if (!found) {
    return {
      subject: String(variables.subject || "Notification"),
      html: String(variables.html || "<p>Notification</p>"),
      text: String(variables.text || "Notification"),
    };
  }
  return {
    subject: interpolate(found.subject, variables),
    html: interpolate(found.html, variables),
    text: interpolate(found.text, variables),
  };
}
`,
  };
}

/**
 * Generates Mailbox persistence, Svix idempotency, and inbound sync helper (lib/mailbox/sync.ts)
 */
export function generateMailboxSyncFile(
  mailboxConfig: EmailMailboxConfig = {},
): CompiledFile {
  const threadingMode = mailboxConfig.threadingMode || "message_id";
  return {
    filename: "lib/mailbox/sync.ts",
    language: "typescript",
    content: `import {
  getReceivedEmail,
  getReceivedAttachmentDownloadUrl,
  listReceivedEmails,
} from "@/lib/resend";

export type MailboxFolder = "inbox" | "sent" | "archive" | "spam" | "trash";

async function loadDb(): Promise<Record<string, (...args: unknown[]) => unknown> | null> {
  try {
    const pkgName = "@workspace/" + "db";
    const mod = await import(/* webpackIgnore: true */ pkgName);
    return (mod?.default || mod) as Record<string, (...args: unknown[]) => unknown>;
  } catch {
    return null;
  }
}

async function callDb(
  db: Record<string, (...args: unknown[]) => unknown> | null,
  fnName: string,
  ...args: unknown[]
): Promise<unknown> {
  if (!db) return undefined;
  const fn = db[fnName];
  if (typeof fn !== "function") return undefined;
  return await Promise.resolve(fn(...args));
}

async function callAnyDb(
  db: Record<string, (...args: unknown[]) => unknown> | null,
  names: string[],
  ...args: unknown[]
): Promise<unknown> {
  for (const name of names) {
    if (db && typeof db[name] === "function") {
      return await callDb(db, name, ...args);
    }
  }
  return undefined;
}

export async function claimResendWebhookEvent(
  svixId: string,
  eventType: string,
  resendEmailId?: string,
): Promise<boolean> {
  if (!svixId) return true;
  const db = await loadDb();
  if (!db) return true;

  try {
    const existing = await callAnyDb(
      db,
      ["findAllEmailWebhookEvents", "findAllEmail_webhook_events"],
      200,
      0,
    );
    if (Array.isArray(existing)) {
      const seen = existing.some(
        (item: Record<string, unknown>) => item?.svixId === svixId,
      );
      if (seen) return false;
    }

    await callAnyDb(
      db,
      ["createEmailWebhookEvent", "createEmail_webhook_event"],
      {
        id: crypto.randomUUID(),
        svixId,
        eventType,
        resendEmailId: resendEmailId || "",
        status: "processed",
        processedAt: new Date().toISOString(),
      },
    );
  } catch {
    return false;
  }

  return true;
}

function deriveThreadId(params: {
  inReplyTo?: string;
  messageIdHeader?: string;
  subject: string;
}): string {
  if (${JSON.stringify(threadingMode)} === "message_id") {
    if (params.inReplyTo) return params.inReplyTo;
    if (params.messageIdHeader) return params.messageIdHeader;
  }
  return params.subject.replace(/^(re|fwd):\\s*/gi, "").trim().toLowerCase() || crypto.randomUUID();
}

export interface PersistEmailMessageInput {
  resendEmailId?: string;
  direction: "inbound" | "outbound";
  folder?: MailboxFolder;
  mailboxAddress?: string;
  fromAddress: string;
  toAddresses: string[];
  ccAddresses?: string[];
  bccAddresses?: string[];
  replyTo?: string;
  subject: string;
  textBody?: string;
  htmlBody?: string;
  messageIdHeader?: string;
  inReplyToHeader?: string;
  threadId?: string;
  status: string;
  isRead?: boolean;
  hasAttachments?: boolean;
  receivedAt?: string;
}

export async function persistMailboxMessage(input: PersistEmailMessageInput) {
  const db = await loadDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const threadId =
    input.threadId ||
    deriveThreadId({
      inReplyTo: input.inReplyToHeader,
      messageIdHeader: input.messageIdHeader,
      subject: input.subject,
    });

  const record = {
    id,
    resendEmailId: input.resendEmailId || id,
    direction: input.direction,
    folder: input.folder || (input.direction === "inbound" ? "inbox" : "sent"),
    mailboxAddress: input.mailboxAddress || input.toAddresses[0] || input.fromAddress,
    fromAddress: input.fromAddress,
    toAddresses: JSON.stringify(input.toAddresses),
    ccAddresses: JSON.stringify(input.ccAddresses || []),
    bccAddresses: JSON.stringify(input.bccAddresses || []),
    replyTo: input.replyTo || "",
    subject: input.subject || "(No Subject)",
    textBody: input.textBody || "",
    htmlBody: input.htmlBody || "",
    messageIdHeader: input.messageIdHeader || "",
    inReplyToHeader: input.inReplyToHeader || "",
    threadId,
    status: input.status,
    isRead: input.isRead ?? input.direction === "outbound",
    isStarred: false,
    hasAttachments: Boolean(input.hasAttachments),
    receivedAt: input.receivedAt || now,
    createdAt: now,
    updatedAt: now,
  };

  if (db) {
    const existing = await callAnyDb(
      db,
      ["findAllEmailMessages", "findAllEmail_messages"],
      500,
      0,
    );
    if (Array.isArray(existing) && input.resendEmailId) {
      const match = existing.find(
        (m: Record<string, unknown>) => m?.resendEmailId === input.resendEmailId,
      ) as Record<string, unknown> | undefined;
      if (match && typeof match.id === "string") {
        return match;
      }
    }
    const created = await callAnyDb(
      db,
      ["createEmailMessage", "createEmail_message"],
      record,
    );
    return (created as Record<string, unknown>) || record;
  }

  return record;
}

export async function saveEmailAttachments(
  emailMessageId: string,
  resendEmailId: string,
  attachments: Array<{
    id: string;
    filename?: string;
    content_type?: string;
    content_disposition?: string;
  }>,
) {
  const db = await loadDb();
  const saved: Array<Record<string, unknown>> = [];

  for (const att of attachments) {
    let downloadUrl = "";
    try {
      const attRes = await getReceivedAttachmentDownloadUrl(resendEmailId, att.id);
      downloadUrl = attRes?.download_url || "";
    } catch {
      downloadUrl = "";
    }

    const row = {
      id: crypto.randomUUID(),
      emailMessageId,
      resendAttachmentId: att.id,
      filename: att.filename || "attachment",
      contentType: att.content_type || "application/octet-stream",
      size: 0,
      contentDisposition: att.content_disposition || "attachment",
      storageKey: "",
      downloadUrl,
      createdAt: new Date().toISOString(),
    };

    if (db) {
      await callAnyDb(
        db,
        ["createEmailAttachment", "createEmail_attachment"],
        row,
      );
    }
    saved.push(row);
  }

  return saved;
}

export async function ingestInboundEmailById(
  emailId: string,
  webhookAttachmentMeta: Array<{
    id: string;
    filename?: string;
    content_type?: string;
    content_disposition?: string;
  }> = [],
) {
  const emailData = await getReceivedEmail(emailId);
  if (!emailData) return null;

  const toList = Array.isArray(emailData.to)
    ? emailData.to
    : emailData.to
      ? [String(emailData.to)]
      : [];
  const ccList = Array.isArray(emailData.cc) ? emailData.cc : [];
  const bccList = Array.isArray(emailData.bcc) ? emailData.bcc : [];
  const headers = (emailData.headers || {}) as Record<string, string>;
  const attachmentsMeta =
    webhookAttachmentMeta.length > 0
      ? webhookAttachmentMeta
      : ((emailData as { attachments?: typeof webhookAttachmentMeta }).attachments || []);

  const message = await persistMailboxMessage({
    resendEmailId: emailId,
    direction: "inbound",
    folder: "inbox",
    mailboxAddress: toList[0] || "",
    fromAddress: emailData.from || "",
    toAddresses: toList,
    ccAddresses: ccList,
    bccAddresses: bccList,
    replyTo: Array.isArray(emailData.reply_to)
      ? emailData.reply_to[0]
      : emailData.reply_to || undefined,
    subject: emailData.subject || "(No Subject)",
    textBody: emailData.text || "",
    htmlBody: emailData.html || "",
    messageIdHeader: emailData.message_id || headers["message-id"] || "",
    inReplyToHeader: headers["in-reply-to"] || "",
    status: "received",
    isRead: false,
    hasAttachments: attachmentsMeta.length > 0,
    receivedAt: emailData.created_at || new Date().toISOString(),
  });

  const messageId = String((message as Record<string, unknown>).id || emailId);
  const savedAttachments =
    attachmentsMeta.length > 0
      ? await saveEmailAttachments(messageId, emailId, attachmentsMeta)
      : [];

  return { message, attachments: savedAttachments };
}

export async function updateMailboxMessageStatus(
  resendEmailId: string,
  status: string,
) {
  const db = await loadDb();
  if (!db || !resendEmailId) return;

  const existing = await callAnyDb(
    db,
    ["findAllEmailMessages", "findAllEmail_messages"],
    500,
    0,
  );
  if (!Array.isArray(existing)) return;
  const match = existing.find(
    (m: Record<string, unknown>) => m?.resendEmailId === resendEmailId,
  ) as Record<string, unknown> | undefined;
  if (match && typeof match.id === "string") {
    await callAnyDb(
      db,
      ["updateEmailMessage", "updateEmail_message"],
      match.id,
      { status, updatedAt: new Date().toISOString() },
    );
  }
}

export async function listMailboxMessages(filters?: {
  folder?: string;
  mailboxAddress?: string;
  unreadOnly?: boolean;
  q?: string;
}) {
  const db = await loadDb();
  if (!db) return [];

  const all = await callAnyDb(
    db,
    ["findAllEmailMessages", "findAllEmail_messages"],
    500,
    0,
  );
  if (!Array.isArray(all)) return [];

  const query = (filters?.q || "").trim().toLowerCase();
  return all
    .filter((item: Record<string, unknown>) => {
      if (filters?.folder && item.folder !== filters.folder) return false;
      if (
        filters?.mailboxAddress &&
        String(item.mailboxAddress || "").toLowerCase() !==
          filters.mailboxAddress.toLowerCase()
      ) {
        return false;
      }
      if (filters?.unreadOnly && Boolean(item.isRead)) return false;
      if (query) {
        const hay = [
          item.subject,
          item.fromAddress,
          item.toAddresses,
          item.textBody,
        ]
          .map((v) => String(v || "").toLowerCase())
          .join(" ");
        if (!hay.includes(query)) return false;
      }
      return true;
    })
    .sort((a: Record<string, unknown>, b: Record<string, unknown>) =>
      String(b.receivedAt || b.createdAt || "").localeCompare(
        String(a.receivedAt || a.createdAt || ""),
      ),
    );
}

export async function getMailboxMessageById(id: string) {
  const db = await loadDb();
  if (!db) return null;

  const all = await callAnyDb(
    db,
    ["findAllEmailMessages", "findAllEmail_messages"],
    500,
    0,
  );
  const message = Array.isArray(all)
    ? (all.find((m: Record<string, unknown>) => m?.id === id) as
        | Record<string, unknown>
        | undefined)
    : undefined;
  if (!message) return null;

  const allAtts = await callAnyDb(
    db,
    ["findAllEmailAttachments", "findAllEmail_attachments"],
    500,
    0,
  );
  const attachments = Array.isArray(allAtts)
    ? allAtts.filter((a: Record<string, unknown>) => a?.emailMessageId === id)
    : [];

  return { message, attachments };
}

export async function updateMailboxMessage(
  id: string,
  patch: { isRead?: boolean; isStarred?: boolean; folder?: MailboxFolder },
) {
  const db = await loadDb();
  if (!db) return null;
  return await callAnyDb(
    db,
    ["updateEmailMessage", "updateEmail_message"],
    id,
    { ...patch, updatedAt: new Date().toISOString() },
  );
}

export async function syncInboundEmailsFromResend(limit: number = 20) {
  const listRes = await listReceivedEmails({ limit });
  const items = Array.isArray((listRes as { data?: unknown[] })?.data)
    ? (listRes as { data: Array<{ id: string }> }).data
    : [];
  const ingested: unknown[] = [];
  for (const item of items) {
    if (item?.id) {
      const res = await ingestInboundEmailById(item.id);
      if (res) ingested.push(res);
    }
  }
  return ingested;
}
`,
  };
}
