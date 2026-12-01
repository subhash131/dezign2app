import { DB_COLUMN_TYPES } from "./database";
import type { CanvasEntityColumn } from "../types/database";

// ─── Email Provider Options ───────────────────────────────────────────────────
export const EMAIL_PROVIDER_RESEND = "resend" as const;

export const EMAIL_PROVIDER_OPTIONS = [
  { value: EMAIL_PROVIDER_RESEND, label: "Resend" },
] as const;

export type EmailProvider = (typeof EMAIL_PROVIDER_OPTIONS)[number]["value"];
export const DEFAULT_EMAIL_PROVIDER: EmailProvider = EMAIL_PROVIDER_RESEND;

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
