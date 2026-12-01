import React from "react";
import { NodeProps, Handle, Position } from "@xyflow/react";
import { Mail, Settings, Inbox } from "lucide-react";
import { BackendNode } from "@/types/canvas";
import { cn } from "@workspace/ui/lib/utils";
import {
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_LEFT_OFFSET_CLASS,
  CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
  type EmailTemplateConfig,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { NodeHeader, EmailTemplateList, EmailWebhookList, LocalTextarea } from "../../common";

export const EmailNode = ({
  id,
  data,
  selected,
}: NodeProps<BackendNode>) => {
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const setActiveConfigItem = useBackendCanvasStore(
    (s) => s.setActiveConfigItem,
  );

  const updateData = (changes: Partial<BackendNode["data"]>) =>
    updateNode(id, { data: { ...data, ...changes } });

  const templates: EmailTemplateConfig[] = data.templates || [];
  const caps = data.capabilities || {};
  const mailboxConfig = data.mailboxConfig || {};

  const enabledBadges = [
    caps.transactional !== false ? "Outbound" : null,
    caps.batch ? "Batch" : null,
    caps.receiving !== false ? "Inbound" : null,
    caps.mailbox !== false ? "Mailbox" : null,
    caps.webhooks !== false ? "Webhooks" : null,
    caps.reactEmail ? "React Email" : null,
  ].filter(Boolean) as string[];

  const receivingDomain = mailboxConfig.receivingDomain || "inbox.resend.app";

  return (
    <div
      className={cn(
        "shadow-xl rounded-xl bg-card border-2 min-w-[295px] max-w-[365px] flex flex-col relative transition-all duration-200",
        selected ? "border-sky-500" : "border-border",
      )}
    >
      {/* Target input handle (Send/Reply triggers from Service endpoints, Queues, Workers, WebApp) */}
      <Handle
        type="target"
        position={Position.Left}
        id="email-in"
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_LEFT_OFFSET_CLASS,
          "!bg-sky-500 rounded-full border-2 border-background",
        )}
        style={{ top: "18px" }}
        title="email-in -> Connect Service endpoints, Kafka consumers, Workers, or WebApp to send/reply emails"
      />

      {/* Source output handle (Plugin injection into Better Auth / WebApp) */}
      <Handle
        type="source"
        position={Position.Right}
        id="injects-plugin-out"
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
          "!bg-sky-500 rounded-full border-2 border-background",
        )}
        style={{ top: "18px" }}
        title="injects-plugin edge -> Connect to Auth Server to wire Resend verification, reset password, magic link, and org invites"
      />

      {/* Source output handle for incoming emails (email.received webhook stream) */}
      <Handle
        type="source"
        position={Position.Right}
        id="email-received-out"
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
          "!bg-amber-500 rounded-full border-2 border-background",
        )}
        style={{ top: "54px" }}
        title="email-received-out -> Route incoming emails (email.received) to Service endpoints, Kafka topics, Workers, or LangGraph agents"
      />

      <NodeHeader
        id={id}
        data={data}
        nodeType="email"
        icon={Mail}
        title="Email"
        colorClass="bg-sky-500/10 text-sky-700 dark:text-sky-400"
        selected={selected}
        rightElement={
          <button
            onClick={(e) => {
              e.stopPropagation();
              setActiveConfigItem({
                type: "email",
                id,
                nodeId: id,
              });
            }}
            className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 text-muted-foreground hover:text-foreground transition-all cursor-pointer flex items-center justify-center nodrag"
            title="Configure Email & Mailbox"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        }
      />

      {/* Info Bar */}
      <div className="px-3 py-1.5 bg-muted/60 border-b flex items-center justify-between gap-2 nodrag text-[10px]">
        <span className="text-muted-foreground font-mono">
          {caps.receiving !== false ? "Send & Receive" : "Outbound"}
        </span>
        <span className="text-muted-foreground font-mono truncate">
          {templates.length} {templates.length === 1 ? "Template" : "Templates"}
        </span>
      </div>

      {/* Description */}
      <div className="px-3 py-2 bg-secondary/5 nodrag">
        <LocalTextarea
          className="min-h-[20px] text-xs bg-transparent border-none shadow-none p-1 resize-none focus-visible:ring-0 placeholder:text-muted-foreground/50"
          placeholder="Transactional email, incoming mails & mailbox service..."
          value={data.description || ""}
          onChange={(e) => updateData({ description: e.target.value })}
        />
      </div>

      {/* Section 1: Email Templates (ServiceNode EndpointList style) */}
      <EmailTemplateList nodeId={id} title="Email Templates" />

      {/* Section 2: Email Webhooks (Per-event triggers wired to endpoints/workers/agents) */}
      {caps.webhooks !== false && (
        <EmailWebhookList nodeId={id} title="Email Webhooks" />
      )}

      {/* Inbound Mailbox Indicator */}
      {caps.receiving !== false && (
        <div className="px-3 py-1.5 border-t border-border/50 bg-background/50 flex items-center justify-between gap-2 text-[10px] nodrag">
          <span className="flex items-center gap-1 text-muted-foreground font-mono shrink-0">
            <Inbox className="w-3 h-3 text-amber-500" /> Inbound:
          </span>
          <span className="font-mono text-foreground/80 truncate" title={receivingDomain}>
            *@{receivingDomain}
          </span>
        </div>
      )}

      {/* Capabilities Pills */}
      {enabledBadges.length > 0 && (
        <div className="px-3 py-1.5 border-t border-border/50 flex flex-wrap gap-1 bg-muted/10 nodrag">
          {enabledBadges.map((badge) => (
            <span
              key={badge}
              className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20"
            >
              {badge}
            </span>
          ))}
        </div>
      )}

      {/* Footer Controls */}
      <div className="p-2 border-t border-border/50 flex items-center justify-between gap-2 bg-muted/20 rounded-b-xl nodrag">
        <span className="text-[10px] text-muted-foreground font-mono px-2 truncate">
          {data.defaultFromEmail || "onboarding@resend.dev"}
        </span>
      </div>
    </div>
  );
};
