import React from "react";
import { Label } from "@workspace/ui/components/label";
import { Checkbox } from "@workspace/ui/components/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import {
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@workspace/ui/components/accordion";
import { AlertTriangle, Lock, Mail } from "lucide-react";
import {
  formatAuthEmailFeatureList,
  hasAuthEmailNodeConnection,
  type EmailTemplateConfig,
} from "@workspace/canvas";
import { AuthConfigSectionProps } from "./types";

export const AuthPluginsSection: React.FC<AuthConfigSectionProps> = ({
  data,
  updateData,
  allNodes,
  edges,
  nodeId,
}) => {
  const enabledPlugins = data.plugins || ["bearer", "admin", "organization", "jwt"];

  // Creem Payments plugin injection check
  const isPaymentsInjected = edges.some(
    (e) => e.target === nodeId && e.targetHandle === "payments-plugin-in",
  );
  // Resend Email plugin injection check
  const connectedEmailEdge = edges.find(
    (e) =>
      (e.target === nodeId && e.targetHandle === "email-plugin-in") ||
      (e.source === nodeId && e.sourceHandle === "email-plugin-in") ||
      (e.target === nodeId &&
        allNodes.some((n) => n.id === e.source && n.type === "email")) ||
      (e.source === nodeId &&
        allNodes.some((n) => n.id === e.target && n.type === "email")),
  );
  const connectedEmailNode = connectedEmailEdge
    ? allNodes.find(
        (n) =>
          n.id ===
          (connectedEmailEdge.source === nodeId
            ? connectedEmailEdge.target
            : connectedEmailEdge.source),
      )
    : undefined;
  const emailTemplates: EmailTemplateConfig[] =
    (connectedEmailNode?.data?.templates as EmailTemplateConfig[] | undefined) ||
    [];
  const isEmailInjected = hasAuthEmailNodeConnection(nodeId, allNodes, edges);

  const isPluginChecked = (pluginId: string) =>
    enabledPlugins.includes(pluginId) ||
    (pluginId === "magicLink" && Boolean(data.providers?.magicLink)) ||
    (pluginId === "passkey" && Boolean(data.providers?.passkey));

  const missingEmailPlugins = [
    isPluginChecked("magicLink") ? "Magic Link Email" : null,
    isPluginChecked("emailOtp") ? "Email OTP" : null,
  ].filter((name): name is string => Boolean(name));
  const showMissingEmailBanner = missingEmailPlugins.length > 0 && !isEmailInjected;
  const showEmailTemplateConfig =
    isEmailInjected &&
    (isPluginChecked("magicLink") || isPluginChecked("emailOtp"));

  const updateFlowTemplate = (
    flow: "magicLink" | "emailOtp",
    templateId: string,
  ) => {
    const baseEmailPlugin = data.emailPlugin || {
      provider: "resend" as const,
      apiKeyEnv:
        (connectedEmailNode?.data?.apiKeyEnv as string | undefined) ||
        "RESEND_API_KEY",
      fromEmailEnv:
        (connectedEmailNode?.data?.fromEmailEnv as string | undefined) ||
        "EMAIL_FROM",
      defaultFromEmail:
        (connectedEmailNode?.data?.defaultFromEmail as string | undefined) ||
        "Acme <onboarding@resend.dev>",
    };
    const nextFlowTemplates = { ...(baseEmailPlugin.flowTemplates || {}) };
    if (templateId === "__default__") {
      delete nextFlowTemplates[flow];
    } else {
      const tpl = emailTemplates.find((t) => t.id === templateId);
      if (tpl) {
        nextFlowTemplates[flow] = {
          templateId: tpl.id,
          subject: tpl.subject,
          html: tpl.html,
        };
      }
    }
    updateData({
      emailPlugin: {
        ...baseEmailPlugin,
        flowTemplates: nextFlowTemplates,
      },
    });
  };

  const togglePlugin = (plugin: string) => {
    const nextEnabled = !isPluginChecked(plugin);
    const next = nextEnabled
      ? Array.from(new Set([...enabledPlugins, plugin]))
      : enabledPlugins.filter((p) => p !== plugin);

    const changes: Partial<typeof data> = { plugins: next };
    if (plugin === "magicLink") {
      changes.providers = {
        ...data.providers,
        magicLink: nextEnabled,
      };
      if (data.emailPlugin) {
        changes.emailPlugin = {
          ...data.emailPlugin,
          flows: {
            ...data.emailPlugin.flows,
            magicLink: nextEnabled,
          },
        };
      }
    } else if (plugin === "passkey") {
      changes.providers = {
        ...data.providers,
        passkey: nextEnabled,
      };
    }

    updateData(changes);
  };

  return (
    <AccordionItem
      value="plugins"
      className="rounded-xl border bg-card/50 shadow-sm backdrop-blur-sm overflow-hidden"
    >
      <AccordionTrigger className="px-4 py-3.5 hover:no-underline hover:bg-muted/30 transition-colors">
        <div className="flex items-center gap-2 text-left flex-1">
          <Lock className="w-4 h-4 text-primary shrink-0" />
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Better Auth Plugins
          </span>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/20 font-medium">
            {enabledPlugins.length} active
          </span>
        </div>
      </AccordionTrigger>
      <AccordionContent className="px-4 pb-4 pt-1">
        <div className="flex flex-col gap-4 pt-2">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-semibold">Enabled Plugins List</Label>
            <div className="flex items-center gap-1.5">
              {isPaymentsInjected && (
                <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 font-medium">
                  + Creem Plugin Injected
                </span>
              )}
              {isEmailInjected && (
                <span className="text-[10px] px-2 py-0.5 rounded bg-sky-500/15 text-sky-600 dark:text-sky-400 border border-sky-500/30 font-medium">
                  + Resend Email Wired
                </span>
              )}
            </div>
          </div>

          {showMissingEmailBanner && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-xs"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="flex flex-col gap-0.5">
                <span className="font-semibold">Email provider required</span>
                <span className="text-[11px] leading-relaxed text-red-600/90 dark:text-red-400/90">
                  {formatAuthEmailFeatureList(missingEmailPlugins)}{" "}
                  {missingEmailPlugins.length === 1 ? "requires" : "require"} an email provider to send{" "}
                  {missingEmailPlugins.length === 1 ? "messages" : "links and codes"}. Connect an{" "}
                  <span className="font-semibold">Email (Resend)</span> node to this Auth node to configure it.
                </span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 bg-background/50 p-3 rounded-lg border border-border/40">
            {[
              { id: "twoFactor", label: "Two-Factor Auth (2FA)" },
              { id: "organization", label: "Organization / RBAC" },
              { id: "passkey", label: "Passkeys / WebAuthn" },
              { id: "magicLink", label: "Magic Link Email" },
              { id: "emailOtp", label: "Email OTP" },
              { id: "username", label: "Username Login" },
              { id: "phoneNumber", label: "Phone Number OTP" },
              { id: "admin", label: "Admin Management" },
              { id: "apiKey", label: "API Key Management" },
              { id: "bearer", label: "Bearer Tokens" },
              { id: "jwt", label: "JWT Token Plugin" },
              { id: "multiSession", label: "Multi-Session Support" },
              { id: "sso", label: "Enterprise SSO / SAML" },
            ].map((plugin) => {
              const checked = isPluginChecked(plugin.id);
              return (
                <div key={plugin.id} className="flex items-center gap-2 p-1.5 rounded hover:bg-background/60">
                  <Checkbox
                    id={`plugin-${plugin.id}`}
                    checked={checked}
                    onCheckedChange={() => togglePlugin(plugin.id)}
                  />
                  <Label htmlFor={`plugin-${plugin.id}`} className="text-xs font-normal cursor-pointer">
                    {plugin.label}
                  </Label>
                </div>
              );
            })}
          </div>

          {showEmailTemplateConfig && (
            <div className="flex flex-col gap-3 p-3 rounded-lg bg-sky-500/[0.06] border border-sky-500/25">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                  <Label className="text-xs font-semibold text-foreground">
                    Auth Email Templates
                  </Label>
                </div>
                <span className="text-[10px] text-muted-foreground">
                  {emailTemplates.length > 0
                    ? `${emailTemplates.length} template${emailTemplates.length === 1 ? "" : "s"} on ${connectedEmailNode?.data?.label || "Email"}`
                    : "Using built-in defaults"}
                </span>
              </div>

              {isPluginChecked("magicLink") && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-[11px] font-medium text-foreground">
                      Magic Link Email Template
                    </Label>
                    <span className="text-[10px] font-mono text-muted-foreground">
                      vars: {"{{url}}"}, {"{{email}}"}
                    </span>
                  </div>
                  <Select
                    value={
                      data.emailPlugin?.flowTemplates?.magicLink?.templateId ||
                      "__default__"
                    }
                    onValueChange={(val) => updateFlowTemplate("magicLink", val)}
                  >
                    <SelectTrigger className="h-8 text-xs bg-background">
                      <SelectValue placeholder="Default built-in Magic Link email" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__default__" className="text-xs">
                        Default built-in Magic Link email
                      </SelectItem>
                      {emailTemplates.map((tpl) => (
                        <SelectItem key={tpl.id} value={tpl.id} className="text-xs">
                          {tpl.name} — {tpl.subject}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {isPluginChecked("emailOtp") && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-[11px] font-medium text-foreground">
                      Email OTP Template
                    </Label>
                    <span className="text-[10px] font-mono text-muted-foreground">
                      vars: {"{{otp}}"}, {"{{email}}"}, {"{{type}}"}
                    </span>
                  </div>
                  <Select
                    value={
                      data.emailPlugin?.flowTemplates?.emailOtp?.templateId ||
                      "__default__"
                    }
                    onValueChange={(val) => updateFlowTemplate("emailOtp", val)}
                  >
                    <SelectTrigger className="h-8 text-xs bg-background">
                      <SelectValue placeholder="Default built-in Email OTP email" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__default__" className="text-xs">
                        Default built-in Email OTP email
                      </SelectItem>
                      {emailTemplates.map((tpl) => (
                        <SelectItem key={tpl.id} value={tpl.id} className="text-xs">
                          {tpl.name} — {tpl.subject}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          )}
        </div>
      </AccordionContent>
    </AccordionItem>
  );
};
