// ═══════════════════════════════════════════════════════════════════════════
// MODULE:  email/ui
// PURPOSE: Next.js 16 split-pane Mailbox Inbox UI component for reading
//          incoming mails, downloading attachments, composing, and replying.
// ═══════════════════════════════════════════════════════════════════════════

import { CompiledFile } from "@workspace/canvas/types";

export function generateMailboxInboxComponent(): CompiledFile {
  return {
    filename: "components/mailbox/mailbox-inbox.tsx",
    language: "typescript",
    content: `"use client";

import React, { useEffect, useState, useCallback } from "react";

export interface MailboxMessageItem {
  id: string;
  resendEmailId?: string;
  direction: "inbound" | "outbound";
  folder: "inbox" | "sent" | "archive" | "spam" | "trash";
  fromAddress: string;
  toAddresses: string;
  subject: string;
  textBody?: string;
  htmlBody?: string;
  status: string;
  isRead: boolean;
  isStarred: boolean;
  hasAttachments: boolean;
  receivedAt?: string;
  createdAt?: string;
}

export interface MailboxAttachmentItem {
  id: string;
  filename: string;
  contentType?: string;
  downloadUrl?: string;
}

export function MailboxInbox() {
  const [folder, setFolder] = useState<"inbox" | "sent" | "archive" | "trash">("inbox");
  const [query, setQuery] = useState("");
  const [messages, setMessages] = useState<MailboxMessageItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<{
    message: MailboxMessageItem;
    attachments: MailboxAttachmentItem[];
  } | null>(null);
  const [replyBody, setReplyBody] = useState("");
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [sending, setSending] = useState(false);

  const loadMessages = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ folder });
      if (query.trim()) params.set("q", query.trim());
      const res = await fetch(\`/api/mailbox/messages?\${params.toString()}\`);
      const data = await res.json();
      setMessages(Array.isArray(data?.messages) ? data.messages : []);
    } finally {
      setLoading(false);
    }
  }, [folder, query]);

  useEffect(() => {
    loadMessages();
  }, [loadMessages]);

  const handleSelectMessage = async (id: string) => {
    setSelectedId(id);
    const res = await fetch(\`/api/mailbox/messages/\${id}\`);
    if (res.ok) {
      const data = await res.json();
      setSelectedDetail(data);
      if (data?.message && !data.message.isRead) {
        await fetch(\`/api/mailbox/messages/\${id}\`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isRead: true }),
        });
        setMessages((prev) =>
          prev.map((m) => (m.id === id ? { ...m, isRead: true } : m)),
        );
      }
    }
  };

  const handleSyncInbound = async () => {
    setSyncing(true);
    try {
      await fetch("/api/mailbox/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ limit: 20 }),
      });
      await loadMessages();
    } finally {
      setSyncing(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDetail?.message || !replyBody.trim()) return;
    setSending(true);
    try {
      const res = await fetch("/api/mailbox/reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messageId: selectedDetail.message.id,
          text: replyBody,
          html: \`<p>\${replyBody.replace(/\\n/g, "<br/>")}</p>\`,
        }),
      });
      if (res.ok) {
        setReplyBody("");
        await loadMessages();
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="grid grid-cols-12 border rounded-xl overflow-hidden min-h-[540px] bg-background">
      {/* Sidebar Folders */}
      <aside className="col-span-2 border-r p-3 space-y-2 bg-muted/20">
        <button
          type="button"
          onClick={handleSyncInbound}
          disabled={syncing}
          className="w-full px-3 py-2 text-xs font-medium rounded-md bg-primary text-primary-foreground"
        >
          {syncing ? "Syncing..." : "Sync Inbound"}
        </button>
        {(["inbox", "sent", "archive", "trash"] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFolder(f)}
            className={\`w-full text-left px-3 py-1.5 text-sm rounded-md capitalize \${
              folder === f ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent/50"
            }\`}
          >
            {f}
          </button>
        ))}
      </aside>

      {/* Message List */}
      <section className="col-span-4 border-r flex flex-col">
        <div className="p-3 border-b">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search mailbox..."
            className="w-full px-3 py-1.5 text-sm border rounded-md bg-background"
          />
        </div>
        <div className="flex-1 overflow-y-auto divide-y">
          {loading ? (
            <p className="p-4 text-xs text-muted-foreground">Loading messages...</p>
          ) : messages.length === 0 ? (
            <p className="p-4 text-xs text-muted-foreground">No messages in {folder}.</p>
          ) : (
            messages.map((msg) => (
              <button
                key={msg.id}
                type="button"
                onClick={() => handleSelectMessage(msg.id)}
                className={\`w-full text-left p-3 hover:bg-muted/40 \${
                  selectedId === msg.id ? "bg-muted/60" : ""
                }\`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={\`text-xs truncate \${msg.isRead ? "" : "font-semibold"}\`}>
                    {msg.fromAddress}
                  </span>
                  <span className="text-[10px] text-muted-foreground">{msg.status}</span>
                </div>
                <p className={\`text-sm truncate \${msg.isRead ? "text-muted-foreground" : "font-semibold"}\`}>
                  {msg.subject}
                </p>
              </button>
            ))
          )}
        </div>
      </section>

      {/* Detail & Reply */}
      <main className="col-span-6 p-4 flex flex-col justify-between gap-4">
        {selectedDetail ? (
          <>
            <div className="space-y-3 overflow-y-auto">
              <div className="border-b pb-3">
                <h2 className="text-lg font-semibold">{selectedDetail.message.subject}</h2>
                <p className="text-xs text-muted-foreground">
                  From: {selectedDetail.message.fromAddress} → To: {selectedDetail.message.toAddresses}
                </p>
              </div>
              <div className="text-sm whitespace-pre-wrap">
                {selectedDetail.message.textBody || "(Empty body)"}
              </div>
              {selectedDetail.attachments.length > 0 && (
                <div className="pt-2 border-t space-y-1">
                  <p className="text-xs font-medium">Attachments</p>
                  {selectedDetail.attachments.map((att) => (
                    <a
                      key={att.id}
                      href={att.downloadUrl || "#"}
                      target="_blank"
                      rel="noreferrer"
                      className="block text-xs text-primary underline"
                    >
                      {att.filename}
                    </a>
                  ))}
                </div>
              )}
            </div>

            <form onSubmit={handleSendReply} className="border-t pt-3 space-y-2">
              <textarea
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                placeholder="Write a threaded reply..."
                className="w-full min-h-[80px] p-2 text-sm border rounded-md bg-background"
              />
              <button
                type="submit"
                disabled={sending || !replyBody.trim()}
                className="px-4 py-1.5 text-sm font-medium rounded-md bg-primary text-primary-foreground"
              >
                {sending ? "Sending..." : "Send Reply"}
              </button>
            </form>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center text-sm text-muted-foreground">
            Select a message to read or reply.
          </div>
        )}
      </main>
    </div>
  );
}
`,
  };
}
