import React from "react";
import { useParams } from "next/navigation";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import {
  LocalInput,
  LocalTextarea,
} from "../backend-nodes/architecture-nodes/common/LocalInput";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Button } from "@workspace/ui/components/button";
import { Switch } from "@workspace/ui/components/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import {
  Mail,
  Plus,
  Trash,
  Database,
  Table as TableIcon,
  CheckCircle2,
  Inbox,
  Webhook,
  Settings,
  PlugZap,
} from "lucide-react";
import {
  EmailCapabilitiesConfig,
  EmailMailboxConfig,
  EmailTemplateConfig,
  EMAIL_MESSAGE_TABLE_DEFINITION,
  EMAIL_ATTACHMENT_TABLE_DEFINITION,
  EMAIL_WEBHOOK_EVENT_TABLE_DEFINITION,
  EMAIL_PROVIDER_OPTIONS,
  EMAIL_PROVIDER_RESEND,
  RESEND_VERSIONS,
  DEFAULT_EMAIL_PROVIDER,
  DEFAULT_RESEND_VERSION,
  DEFAULT_EMAIL_WEBHOOK_EVENTS,
  RESEND_WEBHOOK_EVENT_OPTIONS,
  extractEmailTemplateVariables,
  DEFAULT_DATABASE_NODE_LABEL,
  DEFAULT_DATABASE_ENGINE,
  DEFAULT_DATABASE_ENV_VARS,
  buildEmailEnvVarEntries,
  findServicesForEmailNode,
  findWebAppsForEmailNode,
  getDefaultNodeEnvVars,
  getUniqueNodeLabel,
  mergeEnvVarEntries,
  resolveBetterAuthTableColumns,
  toFolderName,
  validateEmailAddressInput,
} from "@workspace/canvas";
import { ResendConnectionCard } from "./email-config/ResendConnectionCard";

export const EmailConfig = ({
  id: _id,
  nodeId,
}: {
  id: string;
  nodeId: string;
}) => {
  const params = useParams<{ projectId?: string }>();
  const projectId = params?.projectId;
  const node = useBackendCanvasStore((s) =>
    s.nodes.find((n) => n.id === nodeId),
  );
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const edges = useBackendCanvasStore((s) => s.edges);
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const endpoints = useBackendCanvasStore((s) => s.endpoints);
  const addNode = useBackendCanvasStore((s) => s.addNode);
  const addEdge = useBackendCanvasStore((s) => s.addEdge);
  const setActiveConfigItem = useBackendCanvasStore(
    (s) => s.setActiveConfigItem,
  );

  if (!node) return null;

  const data = node.data;

  const updateData = (changes: Partial<typeof data>) => {
    updateNode(nodeId, { data: { ...data, ...changes } });
  };

  const capabilities: EmailCapabilitiesConfig = {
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

  const mailboxConfig: EmailMailboxConfig = {
    receivingDomain: "inbox.resend.app",
    receivingDomainEnv: "RESEND_RECEIVING_DOMAIN",
    addresses: ["support@", "hello@"],
    allowCatchAll: true,
    autoSyncOnList: false,
    archiveAttachmentsToStorage: false,
    threadingMode: "message_id",
    generateInboxUi: true,
    ...(data.mailboxConfig || {}),
  };

  const templates: EmailTemplateConfig[] = data.templates || [];
  const webhookEvents: string[] =
    data.webhookEvents ?? DEFAULT_EMAIL_WEBHOOK_EVENTS;

  const updateCapability = (
    key: keyof EmailCapabilitiesConfig,
    value: boolean,
  ) => {
    updateData({
      capabilities: {
        ...capabilities,
        [key]: value,
      },
    });
  };

  const updateMailboxConfig = (changes: Partial<EmailMailboxConfig>) => {
    updateData({
      mailboxConfig: {
        ...mailboxConfig,
        ...changes,
      },
    });
  };

  const emailMessageEntity = nodes.find(
    (n) =>
      (n.type === "entity" || n.type === "db_ref") &&
      n.data?.label?.toLowerCase() === "email_message",
  );

  const connectedAuthEdge = edges.find(
    (e) =>
      (e.source === nodeId && e.targetHandle === "email-plugin-in") ||
      (e.target === nodeId && e.sourceHandle === "injects-plugin-out") ||
      (e.source === nodeId &&
        nodes.some((n) => n.id === e.target && n.type === "auth")) ||
      (e.target === nodeId &&
        nodes.some((n) => n.id === e.source && n.type === "auth")),
  );
  const connectedAuthNode = connectedAuthEdge
    ? nodes.find(
        (n) =>
          n.id ===
          (connectedAuthEdge.source === nodeId
            ? connectedAuthEdge.target
            : connectedAuthEdge.source),
      )
    : null;

  const connectedServices = findServicesForEmailNode(
    nodeId,
    nodes,
    edges,
    endpoints,
  );
  const connectedWebApps = findWebAppsForEmailNode(nodeId, nodes, edges);

  const targetAppSlugs = Array.from(
    new Set([
      ...connectedServices.map((s) =>
        toFolderName(String(s.data?.label || "service")),
      ),
      ...connectedWebApps.map((w) =>
        toFolderName(
          String(w.data?.appSlug || w.data?.label || "web-app"),
        ),
      ),
    ]),
  ).filter(Boolean);

  const syncEnvVarsToConnected = (): number => {
    const emailVars = buildEmailEnvVarEntries({
      apiKeyEnv: data.apiKeyEnv || "RESEND_API_KEY",
      fromEmailEnv: data.fromEmailEnv || "EMAIL_FROM",
      webhookSecretEnv: data.webhookSecretEnv || "RESEND_WEBHOOK_SECRET",
      receivingDomainEnv:
        mailboxConfig.receivingDomainEnv || "RESEND_RECEIVING_DOMAIN",
    });

    const targets = [...connectedServices, ...connectedWebApps];
    targets.forEach((target) => {
      const existingVars =
        target.data?.envVars !== undefined
          ? [...target.data.envVars]
          : getDefaultNodeEnvVars(target.type, target.data);
      const { merged, added } = mergeEnvVarEntries(existingVars, emailVars);
      if (added.length > 0 || target.data?.envVars === undefined) {
        updateNode(target.id, {
          data: {
            ...target.data,
            envVars: merged,
          },
        });
      }
    });
    return targets.length;
  };

  const handleAddMailboxTables = () => {
    let dbNode = nodes.find(
      (n) => n.type === "database" && n.data?.dbEngine !== "redis",
    );
    let dbId = dbNode?.id;

    if (!dbId) {
      dbId = crypto.randomUUID();
      const dbLabel = getUniqueNodeLabel(
        nodes,
        DEFAULT_DATABASE_NODE_LABEL,
        "database",
      );
      addNode({
        id: dbId,
        type: "database",
        position: {
          x: (node.position?.x ?? 0) - 250,
          y: (node.position?.y ?? 0) + 250,
        },
        data: {
          label: dbLabel,
          dbEngine: DEFAULT_DATABASE_ENGINE,
          dbType: "relational",
          dbCategory: "sql",
          dbConnectionType: "env_var",
          connectionStringEnv: DEFAULT_DATABASE_ENV_VARS.connectionStringEnv,
          dbFilePathEnv: DEFAULT_DATABASE_ENV_VARS.dbFilePathEnv,
          color: "#f59e0b",
          isDefault: true,
        },
      });
    }

    const targetDb = dbId
      ? nodes.find((n) => n.id === dbId)
      : nodes.find((n) => n.type === "database");
    const targetEngine = targetDb?.data?.dbEngine || DEFAULT_DATABASE_ENGINE;

    const defsToEnsure = [
      EMAIL_MESSAGE_TABLE_DEFINITION,
      EMAIL_ATTACHMENT_TABLE_DEFINITION,
      EMAIL_WEBHOOK_EVENT_TABLE_DEFINITION,
    ];

    defsToEnsure.forEach((def, index) => {
      const exists = nodes.some(
        (n) =>
          (n.type === "entity" || n.type === "db_ref") &&
          n.data?.label?.toLowerCase() === def.name.toLowerCase(),
      );
      if (exists) return;

      const resolvedColumns = resolveBetterAuthTableColumns(
        def.defaultColumns,
        targetEngine,
      );
      const tableId = `entity-${Date.now()}-${def.name}`;
      addNode({
        id: tableId,
        type: "entity",
        position: {
          x: (node.position?.x ?? 0) + index * 240,
          y: (node.position?.y ?? 0) + 250,
        },
        data: {
          label: def.name,
          description: def.description,
          columns: resolvedColumns,
          indexes: def.defaultIndexes ? [...def.defaultIndexes] : [],
          databaseId: dbId,
        },
      });

      if (dbId) {
        addEdge({
          id: `edge-${dbId}-${tableId}`,
          source: dbId,
          target: tableId,
          sourceHandle: "database-source",
          targetHandle: "database-entity-target",
          type: "database-connection",
        });
      }
    });
  };

  const toggleWebhookEvent = (evt: string) => {
    const exists = webhookEvents.includes(evt);
    const next = exists
      ? webhookEvents.filter((e) => e !== evt)
      : [...webhookEvents, evt];
    updateData({ webhookEvents: next });
  };

  const handleAddTemplate = () => {
    const nextIndex = templates.length + 1;
    const newTemplate: EmailTemplateConfig = {
      id: `tpl-${Date.now()}`,
      name: `template${nextIndex}`,
      to: "{{email}}",
      subject: "Subject line",
      mode: capabilities.reactEmail ? "react" : "html",
      html: "<p>Hello {{name}},</p>",
      text: "Hello {{name}},",
      variables: [
        { name: "email", type: "string", required: true },
        { name: "name", type: "string", required: true },
      ],
    };
    updateData({ templates: [...templates, newTemplate] });
  };

  const handleUpdateTemplate = (
    idx: number,
    patch: Partial<EmailTemplateConfig>,
  ) => {
    const next = templates.map((tpl, i) =>
      i === idx ? { ...tpl, ...patch } : tpl,
    );
    updateData({ templates: next });
  };

  const handleDeleteTemplate = (idx: number) => {
    updateData({ templates: templates.filter((_, i) => i !== idx) });
  };

  return (
    <div className="flex flex-col gap-6 mt-4 pb-12 text-foreground">
      {/* Header */}
      <div className="flex flex-col gap-2 border-b border-border/50 pb-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-[10px] font-mono font-bold px-2 py-0.5 bg-sky-500/15 text-sky-600 dark:text-sky-400 rounded border border-sky-500/30 shadow-sm flex items-center gap-1 shrink-0">
              <Mail className="w-3.5 h-3.5" /> EMAIL
            </span>
            <span className="text-lg font-semibold tracking-tight text-foreground truncate">
              {data.label || "Email"}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Select
              value={data.provider || DEFAULT_EMAIL_PROVIDER}
              onValueChange={(val) =>
                updateData({
                  provider: val,
                  version:
                    val === EMAIL_PROVIDER_RESEND
                      ? data.version || DEFAULT_RESEND_VERSION
                      : data.version,
                })
              }
            >
              <SelectTrigger className="h-7 w-[100px] text-xs font-medium">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EMAIL_PROVIDER_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value} className="text-xs">
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {(data.provider || DEFAULT_EMAIL_PROVIDER) === EMAIL_PROVIDER_RESEND && (
              <Select
                value={data.version || DEFAULT_RESEND_VERSION}
                onValueChange={(val) => updateData({ version: val })}
              >
                <SelectTrigger className="h-7 w-[76px] text-xs font-mono">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="font-mono">
                  {RESEND_VERSIONS.map((ver) => (
                    <SelectItem key={ver.value} value={ver.value} className="text-xs font-mono">
                      {ver.value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Configure outbound email delivery, inbound{" "}
          <code className="font-mono">email.received</code> webhooks, and persistent mailbox storage.
        </p>
      </div>

      {/* Connected Services, Auth & .env Sync Status */}
      <div className="p-3 bg-muted/20 border border-border/40 rounded-lg flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs font-semibold flex items-center gap-1.5">
            <PlugZap className="w-3.5 h-3.5 text-sky-500" /> Connected Services & Auth
          </Label>
          <span
            className={`px-2 py-0.5 rounded text-[10px] font-medium border ${
              connectedAuthNode || connectedServices.length > 0 || connectedWebApps.length > 0
                ? "bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30"
                : "bg-muted text-muted-foreground border-border/40"
            }`}
          >
            {connectedAuthNode || connectedServices.length > 0 || connectedWebApps.length > 0
              ? [
                  connectedAuthNode ? "Auth" : null,
                  connectedServices.length > 0
                    ? `${connectedServices.length} Service${connectedServices.length === 1 ? "" : "s"}`
                    : null,
                  connectedWebApps.length > 0
                    ? `${connectedWebApps.length} WebApp${connectedWebApps.length === 1 ? "" : "s"}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" + ")
              : "Not Wired"}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          Connect Email → Services/Workers (for backend <code className="font-mono">email_send</code> steps) or Auth (for verification &amp; reset emails) to keep Resend keys server-side and sync{" "}
          {targetAppSlugs.length > 0 ? (
            <span className="font-mono text-sky-500">
              {targetAppSlugs.map((s) => `apps/${s}/.env`).join(", ")}
            </span>
          ) : (
            "connected .env files"
          )}
          .
        </p>
      </div>

      {/* Live Resend Account Connection & .env Sync */}
      <ResendConnectionCard
        projectId={projectId}
        targetAppSlugs={targetAppSlugs}
        apiKeyEnv={data.apiKeyEnv || "RESEND_API_KEY"}
        webhookSecretEnv={data.webhookSecretEnv || "RESEND_WEBHOOK_SECRET"}
        fromEmailEnv={data.fromEmailEnv || "EMAIL_FROM"}
        receivingDomainEnv={
          mailboxConfig.receivingDomainEnv || "RESEND_RECEIVING_DOMAIN"
        }
        defaultFromEmail={data.defaultFromEmail}
        receivingDomain={mailboxConfig.receivingDomain}
        onSyncEnvVarsToConnected={syncEnvVarsToConnected}
        onApplyDomain={(dom) => {
          updateData({
            ...(!data.defaultFromEmail ? { defaultFromEmail: `noreply@${dom.name}` } : {}),
            mailboxConfig: {
              ...mailboxConfig,
              receivingDomain: dom.name,
            },
          });
        }}
      />

      {/* Resend Credentials & Sender Defaults */}
      <div className="flex flex-col gap-3">
        <Label className="text-xs font-semibold">Resend Credentials & Sender</Label>
        <div className="grid grid-cols-2 gap-2.5">
          <div className="flex flex-col gap-1">
            <Label className="text-[10px] text-muted-foreground">API Key Env Var</Label>
            <Input
              className="h-8 text-xs font-mono"
              value={data.apiKeyEnv || "RESEND_API_KEY"}
              onChange={(e) => updateData({ apiKeyEnv: e.target.value })}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label className="text-[10px] text-muted-foreground">From Email Env Var</Label>
            <Input
              className="h-8 text-xs font-mono"
              value={data.fromEmailEnv || "EMAIL_FROM"}
              onChange={(e) => updateData({ fromEmailEnv: e.target.value })}
            />
          </div>
          <div className="flex flex-col gap-1 col-span-2">
            <Label className="text-[10px] text-muted-foreground">Default From Address</Label>
            {(() => {
              const fromCheck = validateEmailAddressInput(data.defaultFromEmail, {
                allowMultiple: false,
                allowTemplateVars: false,
              });
              return (
                <>
                  <Input
                    className={`h-8 text-xs font-mono ${
                      !fromCheck.valid
                        ? "border-destructive focus-visible:ring-destructive"
                        : ""
                    }`}
                    placeholder="Acme <onboarding@resend.dev>"
                    value={data.defaultFromEmail || ""}
                    onChange={(e) => updateData({ defaultFromEmail: e.target.value })}
                  />
                  {!fromCheck.valid && fromCheck.error && (
                    <p className="text-[10px] text-destructive leading-tight">
                      {fromCheck.error}
                    </p>
                  )}
                </>
              );
            })()}
          </div>
          <div className="flex flex-col gap-1">
            <Label className="text-[10px] text-muted-foreground">Default Reply-To</Label>
            {(() => {
              const replyToCheck = validateEmailAddressInput(data.replyTo, {
                allowMultiple: true,
                allowTemplateVars: false,
              });
              return (
                <>
                  <Input
                    className={`h-8 text-xs font-mono ${
                      !replyToCheck.valid
                        ? "border-destructive focus-visible:ring-destructive"
                        : ""
                    }`}
                    placeholder="support@yourdomain.com"
                    value={data.replyTo || ""}
                    onChange={(e) => updateData({ replyTo: e.target.value })}
                  />
                  {!replyToCheck.valid && replyToCheck.error && (
                    <p className="text-[10px] text-destructive leading-tight">
                      {replyToCheck.error}
                    </p>
                  )}
                </>
              );
            })()}
          </div>
          <div className="flex flex-col gap-1">
            <Label className="text-[10px] text-muted-foreground">Webhook Secret Env Var</Label>
            <Input
              className="h-8 text-xs font-mono"
              value={data.webhookSecretEnv || "RESEND_WEBHOOK_SECRET"}
              onChange={(e) => updateData({ webhookSecretEnv: e.target.value })}
            />
          </div>
        </div>
      </div>

      {/* Capabilities */}
      <div className="flex flex-col gap-2.5">
        <Label className="text-xs font-semibold">Resend Features to Compile</Label>
        <div className="grid grid-cols-2 gap-2">
          {[
            { key: "transactional" as const, label: "Transactional (emails.send)" },
            { key: "batch" as const, label: "Batch Sending (batch.send)" },
            { key: "reactEmail" as const, label: "React Email Templates" },
            { key: "webhooks" as const, label: "Svix Webhook Receiver" },
            { key: "receiving" as const, label: "Incoming Mails (email.received)" },
            { key: "mailbox" as const, label: "Mailbox APIs & DB" },
            { key: "attachments" as const, label: "Inbound Attachments" },
            { key: "domains" as const, label: "Domains Management" },
          ].map((cap) => (
            <label
              key={cap.key}
              className="flex items-center justify-between gap-2 p-2 rounded border border-border/40 bg-muted/15 text-[11px]"
            >
              <span>{cap.label}</span>
              <Switch
                checked={Boolean(capabilities[cap.key])}
                onCheckedChange={(checked) => updateCapability(cap.key, checked)}
              />
            </label>
          ))}
        </div>
      </div>

      {/* Incoming Mails & Mailbox Config */}
      {(capabilities.receiving !== false || capabilities.mailbox !== false) && (
        <div className="p-3 bg-muted/20 border border-border/40 rounded-lg flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-semibold flex items-center gap-1.5">
              <Inbox className="w-3.5 h-3.5 text-amber-500" /> Incoming Mails & Mailbox
            </Label>
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-[11px] gap-1"
              onClick={handleAddMailboxTables}
            >
              {emailMessageEntity ? (
                <>
                  <CheckCircle2 className="w-3 h-3 text-emerald-500" /> Sync Mailbox Tables
                </>
              ) : (
                <>
                  <Database className="w-3 h-3" /> Add Mailbox Tables
                </>
              )}
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-1">
              <Label className="text-[10px] text-muted-foreground">Receiving Domain</Label>
              <Input
                className="h-8 text-xs font-mono"
                placeholder="inbox.resend.app"
                value={mailboxConfig.receivingDomain || ""}
                onChange={(e) =>
                  updateMailboxConfig({ receivingDomain: e.target.value })
                }
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label className="text-[10px] text-muted-foreground">Threading Mode</Label>
              <Select
                value={mailboxConfig.threadingMode || "message_id"}
                onValueChange={(val: "message_id" | "subject") =>
                  updateMailboxConfig({ threadingMode: val })
                }
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="message_id">In-Reply-To / References</SelectItem>
                  <SelectItem value="subject">Normalized Subject</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1 col-span-2">
              <Label className="text-[10px] text-muted-foreground">
                Mailbox Addresses / Prefixes (comma-separated)
              </Label>
              <Input
                className="h-8 text-xs font-mono"
                placeholder="support@, hello@, billing@"
                value={(mailboxConfig.addresses || []).join(", ")}
                onChange={(e) =>
                  updateMailboxConfig({
                    addresses: e.target.value
                      .split(",")
                      .map((s) => s.trim())
                      .filter(Boolean),
                  })
                }
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex items-center justify-between gap-2 p-2 rounded border border-border/40 bg-background/60 text-[11px]">
              <span>Allow Catch-All Inbox</span>
              <Switch
                checked={mailboxConfig.allowCatchAll !== false}
                onCheckedChange={(checked) =>
                  updateMailboxConfig({ allowCatchAll: checked })
                }
              />
            </label>
            <label className="flex items-center justify-between gap-2 p-2 rounded border border-border/40 bg-background/60 text-[11px]">
              <span>Generate Mailbox Inbox UI</span>
              <Switch
                checked={mailboxConfig.generateInboxUi !== false}
                onCheckedChange={(checked) =>
                  updateMailboxConfig({ generateInboxUi: checked })
                }
              />
            </label>
            <label className="flex items-center justify-between gap-2 p-2 rounded border border-border/40 bg-background/60 text-[11px]">
              <span>Auto-Sync on List</span>
              <Switch
                checked={Boolean(mailboxConfig.autoSyncOnList)}
                onCheckedChange={(checked) =>
                  updateMailboxConfig({ autoSyncOnList: checked })
                }
              />
            </label>
            <label className="flex items-center justify-between gap-2 p-2 rounded border border-border/40 bg-background/60 text-[11px]">
              <span>Archive Attachments</span>
              <Switch
                checked={Boolean(mailboxConfig.archiveAttachmentsToStorage)}
                onCheckedChange={(checked) =>
                  updateMailboxConfig({ archiveAttachmentsToStorage: checked })
                }
              />
            </label>
          </div>

          <div className="text-[10px] text-muted-foreground flex items-center gap-1.5">
            <TableIcon className="w-3 h-3 shrink-0" />
            <span>
              Tables: <code className="font-mono">email_message</code>,{" "}
              <code className="font-mono">email_attachment</code>,{" "}
              <code className="font-mono">email_webhook_event</code>
            </span>
          </div>
        </div>
      )}

      {/* Webhook Event Subscriptions */}
      {capabilities.webhooks !== false && (
        <div className="p-3 bg-muted/20 border border-border/40 rounded-lg flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <Label className="text-xs font-semibold flex items-center gap-1.5">
              <Webhook className="w-3.5 h-3.5 text-amber-500" /> Email Webhooks ({webhookEvents.length})
            </Label>
            <span className="text-[10px] font-mono text-muted-foreground">
              /api/webhooks/resend
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {RESEND_WEBHOOK_EVENT_OPTIONS.map((evt) => {
              const active = webhookEvents.includes(evt);
              return (
                <button
                  key={evt}
                  type="button"
                  onClick={() => toggleWebhookEvent(evt)}
                  className={`px-2 py-1 rounded text-[10px] font-mono border transition-colors cursor-pointer ${
                    active
                      ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30"
                      : "bg-muted/30 text-muted-foreground border-border/40 hover:bg-muted/60"
                  }`}
                >
                  {evt}
                </button>
              );
            })}
          </div>
          <p className="text-[10px] text-muted-foreground leading-relaxed">
            Incoming Resend webhooks verify Svix signatures, ingest inbound emails, and sync{" "}
            <code className="font-mono">email_message</code> statuses automatically. Drag any webhook&apos;s handle on the Email node to trigger a Service Endpoint, Worker, Queue, or Agent for custom side effects.
          </p>
        </div>
      )}

      {/* Email Templates */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <Label className="text-xs font-semibold flex items-center gap-1.5">
            <Mail className="w-3.5 h-3.5 text-sky-500" /> Email Templates ({templates.length})
          </Label>
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-xs gap-1"
            onClick={handleAddTemplate}
          >
            <Plus className="w-3.5 h-3.5" /> Add Template
          </Button>
        </div>

        <div className="flex flex-col gap-2.5">
          {templates.map((tpl, idx) => {
            const tplVars = extractEmailTemplateVariables(tpl);
            return (
            <div
              key={tpl.id}
              className="p-3 rounded-lg border border-border/50 bg-muted/15 flex flex-col gap-2"
            >
              <div className="flex items-center gap-2">
                <LocalInput
                  className="h-7 text-xs font-mono flex-1"
                  placeholder="templateName"
                  value={tpl.name}
                  onChange={(e) =>
                    handleUpdateTemplate(idx, { name: e.target.value })
                  }
                />
                <Select
                  value={tpl.mode || "html"}
                  onValueChange={(val: "html" | "react") =>
                    handleUpdateTemplate(idx, { mode: val })
                  }
                >
                  <SelectTrigger className="h-7 w-24 text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="html">HTML</SelectItem>
                    <SelectItem value="react">React</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7 text-muted-foreground hover:text-foreground"
                  onClick={() =>
                    setActiveConfigItem({
                      type: "emailTemplate",
                      id: tpl.id,
                      nodeId,
                    })
                  }
                  title="Configure Template & Input Variables"
                >
                  <Settings className="w-3.5 h-3.5" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7 text-muted-foreground hover:text-destructive"
                  onClick={() => handleDeleteTemplate(idx)}
                  title="Delete Template"
                >
                  <Trash className="w-3.5 h-3.5" />
                </Button>
              </div>
              {tplVars.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 text-[10px]">
                  <span className="text-muted-foreground">Inputs:</span>
                  {tplVars.map((v) => (
                    <span
                      key={v.name}
                      className="px-1.5 py-0.2 rounded font-mono bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20"
                    >
                      {v.name}: {v.type}
                    </span>
                  ))}
                </div>
              )}
              <LocalInput
                className="h-7 text-xs"
                placeholder="Subject line (supports {{variable}})"
                value={tpl.subject}
                onChange={(e) =>
                  handleUpdateTemplate(idx, { subject: e.target.value })
                }
              />
              <LocalTextarea
                className="min-h-[60px] text-[11px] font-mono"
                placeholder="<p>Hello {{name}},</p>"
                value={tpl.html || ""}
                onChange={(e) =>
                  handleUpdateTemplate(idx, { html: e.target.value })
                }
              />
            </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
