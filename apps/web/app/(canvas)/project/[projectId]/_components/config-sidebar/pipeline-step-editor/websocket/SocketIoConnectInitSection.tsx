"use client";

import React, { useMemo } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { Label } from "@workspace/ui/components/label";
import { Switch } from "@workspace/ui/components/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { BackendNode, SocketIoStepConfig } from "@workspace/canvas/types";
import { LocalInput } from "../../../backend-nodes/architecture-nodes/common/LocalInput";
import { StepCombobox, StepComboboxOption } from "../StepCombobox";

export interface SocketIoConnectInitSectionProps {
  config: SocketIoStepConfig;
  namespaceOptions: StepComboboxOption[];
  nodes?: BackendNode[];
  serviceNodeId?: string;
  onUpdateConfig: (patch: Partial<SocketIoStepConfig>) => void;
}

type BindingRecordKey = "authBindings" | "queryBindings";

/**
 * Explicit `io(url, options)` connection configuration for client-side Socket.IO
 * initialization (URL, namespace, path, autoConnect, handshake auth & query).
 */
export const SocketIoConnectInitSection: React.FC<SocketIoConnectInitSectionProps> = ({
  config,
  namespaceOptions,
  nodes = [],
  serviceNodeId,
  onUpdateConfig,
}) => {
  const client = config.client || {};
  const patchClient = (patch: Partial<NonNullable<SocketIoStepConfig["client"]>>) => {
    onUpdateConfig({
      client: {
        ...client,
        ...patch,
      },
    });
  };

  const serverNodes = useMemo(
    () =>
      nodes.filter(
        (n) =>
          n.type === "service" ||
          (n.type === "external" && Boolean(n.data?.baseUrl)) ||
          (n.type === "websocket" && n.data?.attachMode === "standalone"),
      ),
    [nodes],
  );

  const getServerUrl = (srv: BackendNode) => {
    if (srv.type === "external" && srv.data?.baseUrl) {
      return srv.data.baseUrl.trim();
    }
    const fallbackPort = srv.type === "websocket" ? "3001" : "8080";
    return `http://localhost:${srv.data?.port || fallbackPort}`;
  };

  const hostService = useMemo(
    () =>
      serviceNodeId
        ? serverNodes.find((s) => s.id === serviceNodeId)
        : undefined,
    [serviceNodeId, serverNodes],
  );

  const wsEnvVarOptions = useMemo(() => {
    const opts: Array<{ envName: string; label: string; defaultUrl: string }> = [];
    const seen = new Set<string>();
    for (const n of nodes) {
      if (n.type === "websocket") {
        const rawLabel = (n.data?.label || n.id || "WS_SERVER").trim();
        const prefix =
          rawLabel
            .replace(/[^a-zA-Z0-9]+/g, "_")
            .replace(/^_+|_+$/g, "")
            .toUpperCase() || "WS_SERVER";
        const envName = `NEXT_PUBLIC_${prefix}_URL`;
        if (!seen.has(envName)) {
          seen.add(envName);
          const isStandalone = n.data?.attachMode === "standalone";
          const hostSvc = !isStandalone
            ? n.data?.hostServiceNodeId
              ? nodes.find((s) => s.id === n.data?.hostServiceNodeId && s.type === "service")
              : nodes.filter((s) => s.type === "service").length === 1
                ? nodes.find((s) => s.type === "service")
                : undefined
            : undefined;
          const port = isStandalone
            ? String(n.data?.port ?? "").trim() || "3001"
            : String(hostSvc?.data?.port ?? "").trim() || "8080";
          const engine = n.data?.engine === "socket.io" ? "socket.io" : "ws";
          const wsPath = n.data?.serverConfig?.path || (engine === "socket.io" ? "/socket.io" : "/ws");
          const defaultUrl =
            engine === "socket.io" ? `http://localhost:${port}` : `ws://localhost:${port}${wsPath}`;
          opts.push({ envName, label: rawLabel, defaultUrl });
        }
      }
      if (n.type === "webApp" && Array.isArray(n.data?.envVars)) {
        for (const ev of n.data.envVars as Array<{ name?: string; exampleValue?: string }>) {
          const envName = ev?.name?.trim();
          if (
            envName &&
            (envName.endsWith("_WS_URL") || (envName.startsWith("NEXT_PUBLIC_") && envName.endsWith("_URL"))) &&
            !seen.has(envName)
          ) {
            seen.add(envName);
            opts.push({
              envName,
              label: n.data?.label || "WebApp",
              defaultUrl: ev.exampleValue || "",
            });
          }
        }
      }
    }
    return opts;
  }, [nodes]);

  const [forceCustomMode, setForceCustomMode] = React.useState(false);

  const selectedServiceValue = useMemo(() => {
    if (forceCustomMode) return "__custom__";
    const currentUrl = client.urlOverride?.trim();
    if (!currentUrl) return "__auto__";
    const matchedEnv = wsEnvVarOptions.find(
      (o) => `process.env.${o.envName}` === currentUrl || o.envName === currentUrl,
    );
    if (matchedEnv) return `env:${matchedEnv.envName}`;
    const matched = serverNodes.find((s) => getServerUrl(s) === currentUrl);
    return matched ? matched.id : "__custom__";
  }, [client.urlOverride, forceCustomMode, serverNodes, wsEnvVarOptions]);

  const renderBindingsEditor = (
    key: BindingRecordKey,
    title: string,
    keyPlaceholder: string,
    valPlaceholder: string,
  ) => {
    const record = client[key] || {};
    const entries = Object.entries(record);

    const setEntries = (nextEntries: Array<[string, string]>) => {
      const next: Record<string, string> = {};
      for (const [k, v] of nextEntries) {
        next[k] = v;
      }
      patchClient({
        [key]: Object.keys(next).length > 0 ? next : undefined,
      });
    };

    return (
      <div className="flex flex-col gap-1.5 pt-2 border-t border-border/40">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
            {title}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-[10px] gap-1"
            onClick={() => {
              let idx = entries.length + 1;
              let newKey = `key${idx}`;
              while (Object.prototype.hasOwnProperty.call(record, newKey)) {
                idx++;
                newKey = `key${idx}`;
              }
              setEntries([...entries, [newKey, ""]]);
            }}
          >
            <Plus className="w-3 h-3" />
            Add
          </Button>
        </div>

        {entries.length === 0 ? (
          <p className="text-[10px] text-muted-foreground">
            None configured.
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {entries.map(([entryKey, entryVal], idx) => (
              <div key={`${key}-${idx}`} className="grid grid-cols-[1fr_1fr_auto] gap-1.5 items-center">
                <LocalInput
                  value={entryKey}
                  onChange={(e) => {
                    const updated = entries.map((pair, i) =>
                      i === idx ? ([e.target.value, pair[1]] as [string, string]) : pair,
                    );
                    setEntries(updated);
                  }}
                  placeholder={keyPlaceholder}
                  className="h-7 text-xs font-mono bg-background/60"
                />
                <LocalInput
                  value={entryVal}
                  onChange={(e) => {
                    const updated = entries.map((pair, i) =>
                      i === idx ? ([pair[0], e.target.value] as [string, string]) : pair,
                    );
                    setEntries(updated);
                  }}
                  placeholder={valPlaceholder}
                  className="h-7 text-xs font-mono bg-background/60"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground hover:text-destructive"
                  aria-label={`Remove ${title} entry`}
                  onClick={() => setEntries(entries.filter((_, i) => i !== idx))}
                >
                  <Trash2 className="w-3 h-3" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-3 p-3 rounded-lg bg-background/50 border border-border/50 nodrag">
      <div className="flex flex-col gap-0.5">
        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
          Connection Configuration — <code>io(url, options)</code>
        </span>
        <span className="text-[10px] text-muted-foreground">
          Explicitly configure the server URL, namespace, path, and handshake options.
        </span>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label className="text-[11px] font-medium">Server URL</Label>
        <Select
          value={selectedServiceValue}
          onValueChange={(val) => {
            if (val === "__auto__") {
              setForceCustomMode(false);
              patchClient({ urlOverride: undefined });
              return;
            }
            if (val === "__custom__") {
              setForceCustomMode(true);
              return;
            }
            if (val.startsWith("env:")) {
              setForceCustomMode(false);
              const envName = val.slice(4);
              patchClient({ urlOverride: `process.env.${envName}` });
              return;
            }
            setForceCustomMode(false);
            const srv = serverNodes.find((s) => s.id === val);
            if (srv) {
              patchClient({ urlOverride: getServerUrl(srv) });
            }
          }}
        >
          <SelectTrigger className="h-7 text-xs bg-background/60 nodrag">
            <SelectValue placeholder="Select server / service node..." />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__auto__" className="text-xs">
              {hostService
                ? `Auto (${hostService.data?.label || hostService.id} :${hostService.data?.port || "8080"})`
                : "Auto-resolved from host service / env"}
            </SelectItem>
            {wsEnvVarOptions.map((opt) => (
              <SelectItem key={`env:${opt.envName}`} value={`env:${opt.envName}`} className="text-xs font-mono">
                .env: {opt.envName} {opt.defaultUrl ? `(${opt.defaultUrl})` : ""}
              </SelectItem>
            ))}
            {serverNodes.map((srv) => (
              <SelectItem key={srv.id} value={srv.id} className="text-xs">
                {srv.data?.label || srv.id} ({getServerUrl(srv)})
              </SelectItem>
            ))}
            <SelectItem value="__custom__" className="text-xs">
              Custom server URL...
            </SelectItem>
          </SelectContent>
        </Select>
        <LocalInput
          value={client.urlOverride || ""}
          onChange={(e) => patchClient({ urlOverride: e.target.value || undefined })}
          placeholder={
            hostService
              ? `Auto: ${getServerUrl(hostService)}`
              : "Auto-resolved from service + env (e.g. http://localhost:3001)"
          }
          className="h-7 text-xs font-mono bg-background/60"
        />
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div className="flex flex-col gap-1">
          <Label className="text-[11px] font-medium">Namespace</Label>
          <StepCombobox
            value={config.namespace || "/"}
            onValueChange={(val) =>
              onUpdateConfig({
                namespace: !val || val === "/" ? undefined : val,
              })
            }
            options={namespaceOptions}
            placeholder="/ (root)"
            showClear={Boolean(config.namespace && config.namespace !== "/")}
            emptyText="No namespaces configured on this WebSocket node"
          />
        </div>

        <div className="flex flex-col gap-1">
          <Label className="text-[11px] font-medium">Path</Label>
          <LocalInput
            value={client.path || ""}
            onChange={(e) => patchClient({ path: e.target.value || undefined })}
            placeholder="/socket.io"
            className="h-7 text-xs font-mono bg-background/60"
          />
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 pt-1">
        <div className="flex flex-col">
          <Label className="text-[11px] font-medium">autoConnect</Label>
          <span className="text-[9.5px] text-muted-foreground">
            Connect immediately on <code>io(...)</code> creation (disable to call <code>socket.connect()</code> later)
          </span>
        </div>
        <Switch
          checked={client.autoConnect !== false}
          onCheckedChange={(checked) =>
            patchClient({ autoConnect: checked ? undefined : false })
          }
          aria-label="autoConnect"
        />
      </div>

      {renderBindingsEditor("authBindings", "Handshake Auth (options.auth)", "token", "input.token")}
      {renderBindingsEditor("queryBindings", "Handshake Query (options.query)", "room", "input.room")}
    </div>
  );
};
