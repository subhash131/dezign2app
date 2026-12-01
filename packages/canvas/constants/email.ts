import { DB_COLUMN_TYPES } from "./database";
import type { CanvasEntityColumn } from "../types/database";
import type { EmailTemplateVariable } from "../types/web-app";

// ─── Email Provider Options ───────────────────────────────────────────────────
export const EMAIL_PROVIDER_RESEND = "resend" as const;

export const EMAIL_PROVIDER_OPTIONS = [
  { value: EMAIL_PROVIDER_RESEND, label: "Resend" },
] as const;

export const RESEND_VERSIONS = [
  { value: "v6.21", label: "v6.21" },
] as const;

export type EmailProvider = (typeof EMAIL_PROVIDER_OPTIONS)[number]["value"];
export type ResendVersion = (typeof RESEND_VERSIONS)[number]["value"];
export const DEFAULT_EMAIL_PROVIDER: EmailProvider = EMAIL_PROVIDER_RESEND;
export const DEFAULT_RESEND_VERSION: ResendVersion = "v6.21";

export interface EmailTemplateStepSource {
  id: string;
  name: string;
  to?: string;
  cc?: string;
  bcc?: string;
  replyTo?: string;
  from?: string;
  subject?: string;
  html?: string;
  text?: string;
  variables?: EmailTemplateVariable[];
}

/**
 * Extracts unique `{{varName}}` placeholder names from an email template's
 * recipients, headers, subject, HTML, and text fields, preserving existing variable definitions.
 */
export function extractEmailTemplateVariables(
  template: {
    to?: string;
    cc?: string;
    bcc?: string;
    replyTo?: string;
    from?: string;
    subject?: string;
    html?: string;
    text?: string;
    variables?: EmailTemplateVariable[];
  },
): EmailTemplateVariable[] {
  const existing = template.variables || [];
  const existingMap = new Map(existing.map((v) => [v.name, v]));
  const combined = [
    template.to || "",
    template.cc || "",
    template.bcc || "",
    template.replyTo || "",
    template.from || "",
    template.subject || "",
    template.html || "",
    template.text || "",
  ].join("\n");
  const regex = /\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g;
  const discovered: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(combined)) !== null) {
    const varName = match[1];
    if (varName && !discovered.includes(varName)) {
      discovered.push(varName);
    }
  }
  const merged: EmailTemplateVariable[] = [...existing];
  for (const name of discovered) {
    if (!existingMap.has(name)) {
      merged.push({ name, type: "string", required: true });
    }
  }
  return merged;
}

/**
 * Builds a pre-wired `email_send` pipeline step when an Email template handle
 * is connected to an invoking endpoint or event consumer.
 */
export function buildEmailTemplateSendStep(params: {
  stepId: string;
  emailNodeId: string;
  template?: EmailTemplateStepSource;
  existingOutputVariables?: string[];
}) {
  const { stepId, emailNodeId, template, existingOutputVariables = [] } = params;
  const rawName = (template?.name || "email")
    .replace(/[^a-zA-Z0-9]+(.)/g, (_, c: string) => c.toUpperCase())
    .replace(/[^a-zA-Z0-9]/g, "")
    .replace(/^[0-9]+/, "");
  const camel = rawName
    ? rawName.charAt(0).toLowerCase() + rawName.slice(1)
    : "email";
  const baseVar = camel === "email" ? "emailResult" : `${camel}EmailResult`;
  const used = new Set(existingOutputVariables);
  let outputVariable = baseVar;
  let suffix = 2;
  while (used.has(outputVariable)) {
    outputVariable = `${baseVar}${suffix++}`;
  }

  const inputBindings: Array<{
    argName: string;
    source:
      | { kind: "req_body"; field: string }
      | { kind: "inline"; value: string };
  }> = [];

  if (template) {
    const templateVars = extractEmailTemplateVariables(template);
    for (const v of templateVars) {
      if (!inputBindings.some((b) => b.argName === v.name)) {
        inputBindings.push({
          argName: v.name,
          source:
            v.defaultValue !== undefined && v.defaultValue !== ""
              ? { kind: "inline", value: v.defaultValue }
              : { kind: "req_body", field: "" },
        });
      }
    }
  } else {
    inputBindings.push(
      { argName: "to", source: { kind: "req_body", field: "email" } },
      { argName: "subject", source: { kind: "req_body", field: "subject" } },
      { argName: "html", source: { kind: "req_body", field: "html" } },
    );
  }

  return {
    id: stepId,
    name: template ? `Send ${template.name}` : "Send Email",
    type: "email_send" as const,
    enabled: true,
    outputVariable,
    databaseId: emailNodeId,
    emailNodeId,
    ...(template?.id ? { emailTemplateId: template.id } : {}),
    emailMode: "send" as const,
    functionRef: {
      name: "sendEmail",
      importPath: "@/lib/resend",
    },
    inputBindings,
  };
}

export interface EmailTableDefinition {
  key: string;
  name: string;
  category: "email";
  description: string;
  defaultColumns: CanvasEntityColumn[];
  defaultIndexes?: Array<{
    name: string;
    columns: string;
    isUnique?: boolean;
  }>;
}

export const EMAIL_STATUSES = [
  "received",
  "queued",
  "sent",
  "delivered",
  "delivery_delayed",
  "bounced",
  "complained",
  "failed",
] as const;

export const EMAIL_FOLDERS = [
  "inbox",
  "sent",
  "archive",
  "spam",
  "trash",
] as const;

export const RESEND_WEBHOOK_EVENT_OPTIONS = [
  "email.received",
  "email.sent",
  "email.delivered",
  "email.delivery_delayed",
  "email.bounced",
  "email.complained",
  "email.opened",
  "email.clicked",
] as const;

export const DEFAULT_EMAIL_WEBHOOK_EVENTS: string[] = [
  "email.received",
  "email.sent",
  "email.delivered",
  "email.bounced",
  "email.complained",
];

export interface EmailWebhookInputField {
  name: string;
  type: string;
  required?: boolean;
  description: string;
}

/**
 * Returns the typed Resend webhook payload fields available inside `payload`
 * when a webhook listener group fires for one or more Resend event types.
 */
export function getResendWebhookInputFields(
  events: string[],
): EmailWebhookInputField[] {
  const fields: EmailWebhookInputField[] = [];
  const seen = new Set<string>();
  const addField = (field: EmailWebhookInputField) => {
    if (seen.has(field.name)) return;
    seen.add(field.name);
    fields.push(field);
  };

  addField({ name: "type", type: "string", required: true, description: "Triggered Resend event type (e.g. email.bounced)" });
  addField({ name: "created_at", type: "string", required: true, description: "ISO timestamp when the webhook fired" });
  addField({ name: "data.email_id", type: "string", required: true, description: "Resend email ID" });
  addField({ name: "data.created_at", type: "string", required: true, description: "Email creation ISO timestamp" });
  addField({ name: "data.from", type: "string", required: true, description: "Sender email address" });
  addField({ name: "data.to", type: "string[]", required: true, description: "Recipient email addresses" });
  addField({ name: "data.subject", type: "string", required: true, description: "Email subject line" });
  addField({ name: "data.message_id", type: "string", required: true, description: "RFC 5322 Message-ID header" });

  const eventSet = new Set(events);
  const hasOutbound = events.some((evt) => evt !== "email.received");

  if (hasOutbound) {
    addField({ name: "data.broadcast_id", type: "string", required: false, description: "Broadcast ID if sent via Resend Broadcasts" });
    addField({ name: "data.template_id", type: "string", required: false, description: "Template ID if sent using a Resend template" });
    addField({ name: "data.tags", type: "object", required: false, description: "Custom key-value email tags" });
  }

  if (eventSet.has("email.received")) {
    addField({ name: "data.cc", type: "string[]", required: true, description: "CC recipient email addresses" });
    addField({ name: "data.bcc", type: "string[]", required: true, description: "BCC recipient email addresses" });
    addField({ name: "data.received_for", type: "string[]", required: true, description: "Envelope recipient addresses" });
    addField({ name: "data.attachments", type: "object[]", required: true, description: "Inbound attachment metadata (id, filename, content_type, content_disposition, content_id)" });
  }

  if (eventSet.has("email.bounced")) {
    addField({ name: "data.bounce", type: "object", required: false, description: "Resend bounce details object" });
    addField({ name: "data.bounce.message", type: "string", required: false, description: "SMTP/delivery bounce error message" });
    addField({ name: "data.bounce.subType", type: "string", required: false, description: "Bounce sub-category" });
    addField({ name: "data.bounce.type", type: "string", required: false, description: "Permanent or transient bounce type" });
  }

  if (eventSet.has("email.clicked")) {
    addField({ name: "data.click", type: "object", required: false, description: "Link click metadata" });
    addField({ name: "data.click.link", type: "string", required: false, description: "Clicked URL" });
    addField({ name: "data.click.ipAddress", type: "string", required: false, description: "Client IP address" });
    addField({ name: "data.click.userAgent", type: "string", required: false, description: "Client User-Agent" });
    addField({ name: "data.click.timestamp", type: "string", required: false, description: "ISO timestamp of the click" });
  }

  return fields;
}

export const EMAIL_MESSAGE_TABLE_DEFINITION: EmailTableDefinition = {
  key: "emailMessageEntityId",
  name: "email_message",
  category: "email",
  description:
    "Unified inbound & outbound Resend mailbox messages, thread headers, folder state, and delivery statuses.",
  defaultColumns: [
    { name: "id", type: DB_COLUMN_TYPES.UUID, isPrimaryKey: true, isNotNull: true },
    { name: "resendEmailId", type: DB_COLUMN_TYPES.TEXT, isUnique: true },
    { name: "direction", type: DB_COLUMN_TYPES.TEXT, isNotNull: true },
    { name: "folder", type: DB_COLUMN_TYPES.TEXT, isNotNull: true },
    { name: "mailboxAddress", type: DB_COLUMN_TYPES.TEXT },
    { name: "fromAddress", type: DB_COLUMN_TYPES.TEXT, isNotNull: true },
    { name: "toAddresses", type: DB_COLUMN_TYPES.JSONB, isNotNull: true },
    { name: "ccAddresses", type: DB_COLUMN_TYPES.JSONB },
    { name: "bccAddresses", type: DB_COLUMN_TYPES.JSONB },
    { name: "replyTo", type: DB_COLUMN_TYPES.TEXT },
    { name: "subject", type: DB_COLUMN_TYPES.TEXT, isNotNull: true },
    { name: "textBody", type: DB_COLUMN_TYPES.TEXT },
    { name: "htmlBody", type: DB_COLUMN_TYPES.TEXT },
    { name: "messageIdHeader", type: DB_COLUMN_TYPES.TEXT },
    { name: "inReplyToHeader", type: DB_COLUMN_TYPES.TEXT },
    { name: "threadId", type: DB_COLUMN_TYPES.TEXT },
    { name: "status", type: DB_COLUMN_TYPES.TEXT, isNotNull: true },
    { name: "isRead", type: DB_COLUMN_TYPES.BOOLEAN, isNotNull: true },
    { name: "isStarred", type: DB_COLUMN_TYPES.BOOLEAN, isNotNull: true },
    { name: "hasAttachments", type: DB_COLUMN_TYPES.BOOLEAN, isNotNull: true },
    { name: "receivedAt", type: DB_COLUMN_TYPES.TIMESTAMPTZ },
    { name: "createdAt", type: DB_COLUMN_TYPES.TIMESTAMPTZ },
    { name: "updatedAt", type: DB_COLUMN_TYPES.TIMESTAMPTZ },
  ],
  defaultIndexes: [
    { name: "idx_email_message_resendEmailId", columns: "resendEmailId", isUnique: true },
    { name: "idx_email_message_folder", columns: "folder" },
    { name: "idx_email_message_threadId", columns: "threadId" },
    { name: "idx_email_message_mailboxAddress", columns: "mailboxAddress" },
  ],
};

export const EMAIL_ATTACHMENT_TABLE_DEFINITION: EmailTableDefinition = {
  key: "emailAttachmentEntityId",
  name: "email_attachment",
  category: "email",
  description:
    "Metadata and signed/archived storage references for inbound and outbound Resend email attachments.",
  defaultColumns: [
    { name: "id", type: DB_COLUMN_TYPES.UUID, isPrimaryKey: true, isNotNull: true },
    {
      name: "emailMessageId",
      type: DB_COLUMN_TYPES.UUID,
      isForeignKey: true,
      references: { table: "email_message", column: "id" },
      isNotNull: true,
    },
    { name: "resendAttachmentId", type: DB_COLUMN_TYPES.TEXT },
    { name: "filename", type: DB_COLUMN_TYPES.TEXT, isNotNull: true },
    { name: "contentType", type: DB_COLUMN_TYPES.TEXT },
    { name: "size", type: DB_COLUMN_TYPES.INTEGER },
    { name: "contentDisposition", type: DB_COLUMN_TYPES.TEXT },
    { name: "storageKey", type: DB_COLUMN_TYPES.TEXT },
    { name: "downloadUrl", type: DB_COLUMN_TYPES.TEXT },
    { name: "createdAt", type: DB_COLUMN_TYPES.TIMESTAMPTZ },
  ],
  defaultIndexes: [
    { name: "idx_email_attachment_emailMessageId", columns: "emailMessageId" },
    { name: "idx_email_attachment_resendAttachmentId", columns: "resendAttachmentId" },
  ],
};

export const EMAIL_WEBHOOK_EVENT_TABLE_DEFINITION: EmailTableDefinition = {
  key: "emailWebhookEventEntityId",
  name: "email_webhook_event",
  category: "email",
  description:
    "Idempotent Resend Svix webhook delivery log keyed by svix-id to prevent duplicate event processing.",
  defaultColumns: [
    { name: "id", type: DB_COLUMN_TYPES.UUID, isPrimaryKey: true, isNotNull: true },
    { name: "svixId", type: DB_COLUMN_TYPES.TEXT, isUnique: true, isNotNull: true },
    { name: "eventType", type: DB_COLUMN_TYPES.TEXT, isNotNull: true },
    { name: "resendEmailId", type: DB_COLUMN_TYPES.TEXT },
    { name: "status", type: DB_COLUMN_TYPES.TEXT, isNotNull: true },
    { name: "processedAt", type: DB_COLUMN_TYPES.TIMESTAMPTZ },
  ],
  defaultIndexes: [
    { name: "idx_email_webhook_event_svixId", columns: "svixId", isUnique: true },
  ],
};

export interface EmailAddressValidationOptions {
  allowMultiple?: boolean;
  allowTemplateVars?: boolean;
  required?: boolean;
}

export interface EmailAddressValidationResult {
  valid: boolean;
  error?: string;
  addresses: string[];
}

const EMAIL_TEMPLATE_TOKEN_RE = /^\{\{\s*[a-zA-Z_][a-zA-Z0-9_]*\s*\}\}$/;
const EMAIL_LOCAL_RE = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const EMAIL_DOMAIN_RE = /^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;

function hasBalancedTemplateBraces(value: string): boolean {
  let idx = 0;
  while (idx < value.length) {
    const openIdx = value.indexOf("{{", idx);
    const closeIdx = value.indexOf("}}", idx);
    if (openIdx === -1 && closeIdx === -1) return true;
    if (closeIdx !== -1 && (openIdx === -1 || closeIdx < openIdx)) return false;
    const matchingClose = value.indexOf("}}", openIdx + 2);
    if (matchingClose === -1) return false;
    const nextOpen = value.indexOf("{{", openIdx + 2);
    if (nextOpen !== -1 && nextOpen < matchingClose) return false;
    const inner = value.slice(openIdx + 2, matchingClose).trim();
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(inner)) return false;
    idx = matchingClose + 2;
  }
  return true;
}

function hasUnquotedCommaList(segment: string): boolean {
  let inQuotes = false;
  const parts: string[] = [];
  let current = "";
  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i]!;
    if (ch === '"' && segment[i - 1] !== "\\") {
      inQuotes = !inQuotes;
      current += ch;
    } else if (ch === "," && !inQuotes) {
      parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  parts.push(current.trim());
  return parts.length > 1;
}

function isValidPlainEmail(addr: string): boolean {
  if (!addr || /\s/.test(addr)) return false;
  const atIdx = addr.indexOf("@");
  if (atIdx <= 0 || atIdx !== addr.lastIndexOf("@")) return false;
  const local = addr.slice(0, atIdx);
  const domain = addr.slice(atIdx + 1);
  if (
    !local ||
    local.startsWith(".") ||
    local.endsWith(".") ||
    local.includes("..") ||
    !EMAIL_LOCAL_RE.test(local)
  ) {
    return false;
  }
  if (!EMAIL_DOMAIN_RE.test(domain)) return false;
  const tld = domain.slice(domain.lastIndexOf(".") + 1);
  return tld.length >= 2;
}

function validateSingleEmailEntry(
  entry: string,
  allowTemplateVars: boolean,
): string | null {
  if (!allowTemplateVars && (entry.includes("{{") || entry.includes("}}"))) {
    return "Template variables like '{{...}}' are not allowed here.";
  }

  if (allowTemplateVars && EMAIL_TEMPLATE_TOKEN_RE.test(entry)) {
    return null;
  }

  let addressPart = entry;
  if (entry.includes("<") || entry.includes(">")) {
    const displayMatch = /^([^<>]*?)\s*<([^<>]+)>$/.exec(entry);
    if (!displayMatch) {
      return `Invalid email format "${entry}". Use "email@domain.com" or "Name <email@domain.com>".`;
    }
    addressPart = displayMatch[2]!.trim();
  }

  if (allowTemplateVars && EMAIL_TEMPLATE_TOKEN_RE.test(addressPart)) {
    return null;
  }

  const normalized = allowTemplateVars
    ? addressPart.replace(/\{\{\s*[a-zA-Z_][a-zA-Z0-9_]*\s*\}\}/g, "var")
    : addressPart;

  if (!isValidPlainEmail(normalized)) {
    return `Invalid email address "${entry}".`;
  }

  return null;
}

/**
 * Validates single or `;`-separated email address inputs (supporting optional
 * `Display Name <email@domain.com>` syntax and `{{variable}}` template tokens).
 */
export function validateEmailAddressInput(
  value: string | undefined | null,
  options: EmailAddressValidationOptions = {},
): EmailAddressValidationResult {
  const {
    allowMultiple = false,
    allowTemplateVars = true,
    required = false,
  } = options;

  const raw = (value ?? "").trim();
  if (!raw) {
    return required
      ? { valid: false, error: "Email address is required.", addresses: [] }
      : { valid: true, addresses: [] };
  }

  if (allowTemplateVars && !hasBalancedTemplateBraces(raw)) {
    return {
      valid: false,
      error: "Invalid template variable syntax. Use '{{varName}}'.",
      addresses: [],
    };
  }

  if (!allowMultiple) {
    if (raw.includes(";")) {
      return {
        valid: false,
        error: "Only a single email address is allowed (remove ';').",
        addresses: [],
      };
    }
    if (hasUnquotedCommaList(raw)) {
      return {
        valid: false,
        error: "Only a single email address is allowed.",
        addresses: [],
      };
    }
    const err = validateSingleEmailEntry(raw, allowTemplateVars);
    return err
      ? { valid: false, error: err, addresses: [] }
      : { valid: true, addresses: [raw] };
  }

  const rawSegments = raw.split(";");
  const addresses: string[] = [];

  for (let i = 0; i < rawSegments.length; i++) {
    const seg = rawSegments[i]!.trim();
    const isTrailingEmpty = i === rawSegments.length - 1 && seg === "";

    if (seg === "") {
      if (isTrailingEmpty && addresses.length > 0) {
        continue;
      }
      return {
        valid: false,
        error:
          addresses.length === 0
            ? "Enter at least one valid email address."
            : "Remove empty entry between ';' separators.",
        addresses: [],
      };
    }

    if (hasUnquotedCommaList(seg)) {
      return {
        valid: false,
        error: "Use ';' instead of ',' to separate multiple email addresses.",
        addresses: [],
      };
    }

    const err = validateSingleEmailEntry(seg, allowTemplateVars);
    if (err) {
      return { valid: false, error: err, addresses: [] };
    }

    addresses.push(seg);
  }

  if (addresses.length === 0) {
    return {
      valid: false,
      error: "Enter at least one valid email address.",
      addresses: [],
    };
  }

  return { valid: true, addresses };
}
