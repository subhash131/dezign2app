// ═══════════════════════════════════════════════════════════════════════════
// MODULE:  email/routes
// PURPOSE: Next.js 16 App Router API handlers for Resend:
//          - /api/webhooks/resend (Svix-verified webhook + email.received)
//          - /api/email/send (outbound transactional & template emails)
//          - /api/mailbox/messages, /api/mailbox/messages/[id],
//            /api/mailbox/reply, /api/mailbox/sync
// ═══════════════════════════════════════════════════════════════════════════

import { CompiledFile, EmailMailboxConfig } from "@workspace/canvas/types";

export function generateResendWebhookRoute(
  webhookSecretEnv: string = "RESEND_WEBHOOK_SECRET",
  options: {
    enableReceiving?: boolean;
    enableMailbox?: boolean;
    downstreamUrls?: string[];
  } = {},
): CompiledFile {
  const enableReceiving = options.enableReceiving !== false;
  const enableMailbox = options.enableMailbox !== false;
  const downstreamUrls = options.downstreamUrls || [];

  const receivingImport =
    enableReceiving || enableMailbox
      ? `  claimResendWebhookEvent,
  ingestInboundEmailById,
  updateMailboxMessageStatus,\n`
      : `  claimResendWebhookEvent,\n`;

  const downstreamForwardBlock =
    downstreamUrls.length > 0
      ? `        // Forward hydrated inbound email to downstream wired services
        const forwardTargets = ${JSON.stringify(downstreamUrls)};
        await Promise.allSettled(
          forwardTargets.map((targetUrl) =>
            fetch(targetUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ event: "email.received", emailId, data: ingested }),
            }),
          ),
        );\n`
      : "";

  return {
    filename: "app/api/webhooks/resend/route.ts",
    language: "typescript",
    content: `import { NextRequest, NextResponse } from "next/server";
import { getResendClient } from "@/lib/resend";
import {
${receivingImport}} from "@/lib/mailbox/sync";

export async function POST(req: NextRequest) {
  try {
    // 1. Read raw body BEFORE parsing JSON (required for Svix signature verification)
    const payload = await req.text();
    const svixId = req.headers.get("svix-id");
    const svixTimestamp = req.headers.get("svix-timestamp");
    const svixSignature = req.headers.get("svix-signature");

    if (!svixId || !svixTimestamp || !svixSignature) {
      return NextResponse.json(
        { error: "Missing Svix webhook signature headers" },
        { status: 400 },
      );
    }

    const webhookSecret = process.env.${webhookSecretEnv};
    if (!webhookSecret) {
      return NextResponse.json(
        { error: "${webhookSecretEnv} is not configured" },
        { status: 500 },
      );
    }

    const resend = getResendClient();
    const event = resend.webhooks.verify({
      payload,
      headers: {
        id: svixId,
        timestamp: svixTimestamp,
        signature: svixSignature,
      },
      webhookSecret,
    }) as {
      type: string;
      created_at?: string;
      data?: {
        email_id?: string;
        from?: string;
        to?: string[];
        subject?: string;
        attachments?: Array<{
          id: string;
          filename?: string;
          content_type?: string;
          content_disposition?: string;
        }>;
      };
    };

    const emailId = event.data?.email_id || "";
    const claimed = await claimResendWebhookEvent(svixId, event.type, emailId);
    if (!claimed) {
      return NextResponse.json({ received: true, deduplicated: true });
    }

    switch (event.type) {
      case "email.received": {
${
  enableReceiving
    ? `        if (emailId) {
          const ingested = await ingestInboundEmailById(
            emailId,
            event.data?.attachments || [],
          );
${downstreamForwardBlock}          void ingested;
        }`
    : `        console.log("[Resend] Received email metadata:", emailId);`
}
        break;
      }
      case "email.sent":
      case "email.delivered":
      case "email.delivery_delayed":
      case "email.bounced":
      case "email.complained": {
${
  enableMailbox
    ? `        if (emailId) {
          await updateMailboxMessageStatus(emailId, event.type.replace("email.", ""));
        }`
    : `        console.log("[Resend] Email lifecycle event:", event.type, emailId);`
}
        break;
      }
      default:
        break;
    }

    return NextResponse.json({ received: true, type: event.type });
  } catch (err) {
    console.error("[Resend Webhook] Verification or processing error:", err);
    return NextResponse.json(
      { error: "Invalid Resend webhook signature" },
      { status: 400 },
    );
  }
}
`,
  };
}

export function generateEmailSendRoute(
  hasAuth: boolean,
  enableMailbox: boolean = true,
): CompiledFile {
  const authGuard = hasAuth
    ? `    const session = await auth.api.getSession({ headers: req.headers });
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }\n`
    : "";
  const authImport = hasAuth ? `import { auth } from "@/lib/auth";\n` : "";
  const mailboxPersistImport = enableMailbox
    ? `import { persistMailboxMessage } from "@/lib/mailbox/sync";\n`
    : "";
  const mailboxPersistCall = enableMailbox
    ? `    const toList = Array.isArray(to) ? to : [to];
    await persistMailboxMessage({
      resendEmailId: result?.id,
      direction: "outbound",
      folder: "sent",
      fromAddress: from || DEFAULT_FROM_EMAIL,
      toAddresses: toList,
      replyTo,
      subject: resolvedSubject,
      htmlBody: resolvedHtml,
      textBody: resolvedText,
      status: "sent",
      isRead: true,
    });\n`
    : "";

  return {
    filename: "app/api/email/send/route.ts",
    language: "typescript",
    content: `import { NextRequest, NextResponse } from "next/server";
${authImport}import { DEFAULT_FROM_EMAIL, sendEmail } from "@/lib/resend";
import { renderEmailTemplate } from "@/lib/email-templates";
${mailboxPersistImport}
export async function POST(req: NextRequest) {
  try {
${authGuard}    const body = await req.json();
    const {
      to,
      subject,
      html,
      text,
      from,
      replyTo,
      templateName,
      variables,
    } = body as {
      to?: string | string[];
      subject?: string;
      html?: string;
      text?: string;
      from?: string;
      replyTo?: string;
      templateName?: string;
      variables?: Record<string, string | number | boolean | undefined>;
    };

    if (!to || (Array.isArray(to) && to.length === 0)) {
      return NextResponse.json({ error: "Recipient 'to' is required" }, { status: 400 });
    }

    const rendered = templateName
      ? renderEmailTemplate(templateName, variables || {})
      : null;
    const resolvedSubject = subject || rendered?.subject || "Notification";
    const resolvedHtml = html || rendered?.html;
    const resolvedText = text || rendered?.text;

    const result = await sendEmail({
      to,
      subject: resolvedSubject,
      html: resolvedHtml,
      text: resolvedText,
      from,
      replyTo,
    });

${mailboxPersistCall}    return NextResponse.json({ id: result?.id, status: "sent" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to send email";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
`,
  };
}

export function generateMailboxRoutes(
  hasAuth: boolean,
  mailboxConfig: EmailMailboxConfig = {},
): CompiledFile[] {
  const authImport = hasAuth ? `import { auth } from "@/lib/auth";\n` : "";
  const authCheck = hasAuth
    ? `  const session = await auth.api.getSession({ headers: req.headers });
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }\n`
    : "";

  const autoSyncBlock = mailboxConfig.autoSyncOnList
    ? `    if (req.nextUrl.searchParams.get("sync") === "true") {
      await syncInboundEmailsFromResend(20);
    }\n`
    : "";

  const messagesRoute: CompiledFile = {
    filename: "app/api/mailbox/messages/route.ts",
    language: "typescript",
    content: `import { NextRequest, NextResponse } from "next/server";
${authImport}import { DEFAULT_FROM_EMAIL, sendEmail } from "@/lib/resend";
import {
  listMailboxMessages,
  persistMailboxMessage,
  syncInboundEmailsFromResend,
} from "@/lib/mailbox/sync";

export async function GET(req: NextRequest) {
  try {
${authCheck}${autoSyncBlock}    const folder = req.nextUrl.searchParams.get("folder") || "inbox";
    const mailboxAddress = req.nextUrl.searchParams.get("mailbox") || undefined;
    const unreadOnly = req.nextUrl.searchParams.get("unreadOnly") === "true";
    const q = req.nextUrl.searchParams.get("q") || undefined;

    const messages = await listMailboxMessages({
      folder,
      mailboxAddress,
      unreadOnly,
      q,
    });
    return NextResponse.json({ messages });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load mailbox messages";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
${authCheck}    const body = await req.json();
    const { to, subject, html, text, from, replyTo } = body as {
      to?: string | string[];
      subject?: string;
      html?: string;
      text?: string;
      from?: string;
      replyTo?: string;
    };

    if (!to || !subject) {
      return NextResponse.json(
        { error: "Fields 'to' and 'subject' are required" },
        { status: 400 },
      );
    }

    const result = await sendEmail({ to, subject, html, text, from, replyTo });
    const message = await persistMailboxMessage({
      resendEmailId: result?.id,
      direction: "outbound",
      folder: "sent",
      fromAddress: from || DEFAULT_FROM_EMAIL,
      toAddresses: Array.isArray(to) ? to : [to],
      replyTo,
      subject,
      htmlBody: html,
      textBody: text,
      status: "sent",
      isRead: true,
    });

    return NextResponse.json({ id: result?.id, message });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to send message";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
`,
  };

  const messageByIdRoute: CompiledFile = {
    filename: "app/api/mailbox/messages/[id]/route.ts",
    language: "typescript",
    content: `import { NextRequest, NextResponse } from "next/server";
${authImport}import {
  getMailboxMessageById,
  updateMailboxMessage,
  MailboxFolder,
} from "@/lib/mailbox/sync";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
${authCheck}    const { id } = await context.params;
    const result = await getMailboxMessageById(id);
    if (!result) {
      return NextResponse.json({ error: "Message not found" }, { status: 404 });
    }
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to fetch message";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
${authCheck}    const { id } = await context.params;
    const body = (await req.json()) as {
      isRead?: boolean;
      isStarred?: boolean;
      folder?: MailboxFolder;
    };
    const updated = await updateMailboxMessage(id, body);
    return NextResponse.json({ updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update message";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
${authCheck}    const { id } = await context.params;
    const updated = await updateMailboxMessage(id, { folder: "trash" });
    return NextResponse.json({ updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to archive message";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
`,
  };

  const replyRoute: CompiledFile = {
    filename: "app/api/mailbox/reply/route.ts",
    language: "typescript",
    content: `import { NextRequest, NextResponse } from "next/server";
${authImport}import { DEFAULT_FROM_EMAIL, replyToEmail } from "@/lib/resend";
import { getMailboxMessageById, persistMailboxMessage } from "@/lib/mailbox/sync";

export async function POST(req: NextRequest) {
  try {
${authCheck}    const body = (await req.json()) as {
      messageId: string;
      html?: string;
      text?: string;
      from?: string;
    };

    if (!body.messageId || (!body.html && !body.text)) {
      return NextResponse.json(
        { error: "messageId and html or text body are required" },
        { status: 400 },
      );
    }

    const original = await getMailboxMessageById(body.messageId);
    if (!original) {
      return NextResponse.json({ error: "Original message not found" }, { status: 404 });
    }

    const origMsg = original.message as Record<string, unknown>;
    const recipient = String(origMsg.replyTo || origMsg.fromAddress || "");
    const subject = String(origMsg.subject || "Re: Message");
    const inReplyTo = String(origMsg.messageIdHeader || "");
    const threadId = String(origMsg.threadId || origMsg.id || "");

    const sent = await replyToEmail({
      from: body.from || DEFAULT_FROM_EMAIL,
      to: recipient,
      subject,
      inReplyTo: inReplyTo || undefined,
      html: body.html,
      text: body.text,
    });

    const persisted = await persistMailboxMessage({
      resendEmailId: sent?.id,
      direction: "outbound",
      folder: "sent",
      fromAddress: body.from || DEFAULT_FROM_EMAIL,
      toAddresses: [recipient],
      subject: /^re:/i.test(subject) ? subject : \`Re: \${subject}\`,
      htmlBody: body.html,
      textBody: body.text,
      inReplyToHeader: inReplyTo || undefined,
      threadId,
      status: "sent",
      isRead: true,
    });

    return NextResponse.json({ id: sent?.id, message: persisted });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to send reply";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
`,
  };

  const syncRoute: CompiledFile = {
    filename: "app/api/mailbox/sync/route.ts",
    language: "typescript",
    content: `import { NextRequest, NextResponse } from "next/server";
${authImport}import { syncInboundEmailsFromResend } from "@/lib/mailbox/sync";

export async function POST(req: NextRequest) {
  try {
${authCheck}    const body = await req.json().catch(() => ({}));
    const limit = typeof body?.limit === "number" ? body.limit : 20;
    const synced = await syncInboundEmailsFromResend(limit);
    return NextResponse.json({ syncedCount: synced.length, messages: synced });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to sync inbound emails";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
`,
  };

  return [messagesRoute, messageByIdRoute, replyRoute, syncRoute];
}
