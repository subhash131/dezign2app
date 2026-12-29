"use client";

import React, { useState } from "react";
import { Globe, Plus, Trash2 } from "lucide-react";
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
import { cn } from "@workspace/ui/lib/utils";
import { SocketIoStepConfig } from "@workspace/canvas/types";
import { LocalInput } from "../../../backend-nodes/architecture-nodes/common/LocalInput";
import { SocketIoCollapsibleGroup } from "./SocketIoCollapsibleGroup";
import { countClientActive } from "./socketIoPresets";

const CLIENT_EVENTS = ["connect", "disconnect", "connect_error"] as const;
const MANAGER_EVENTS = [
  "reconnect",
  "reconnect_attempt",
  "reconnect_error",
  "reconnect_failed",
  "ping",
  "error",
] as const;
const CLIENT_PROPS = ["id", "connected", "active", "io"] as const;
const CLIENT_LISTENER_MODES = ["on", "once", "off", "onAny", "prependAny", "offAny"] as const;

export interface SocketIoClientSectionProps {
  config: SocketIoStepConfig;
  onUpdateConfig: (patch: Partial<SocketIoStepConfig>) => void;
}

export const SocketIoClientSection: React.FC<SocketIoClientSectionProps> = ({
  config,
  onUpdateConfig,
}) => {
  const [authKey, setAuthKey] = useState("");
  const [authVal, setAuthVal] = useState("");
  const [queryKey, setQueryKey] = useState("");
  const [queryVal, setQueryVal] = useState("");
  const [listenerMode, setListenerMode] =
    useState<(typeof CLIENT_LISTENER_MODES)[number]>("on");
  const [listenerEvent, setListenerEvent] = useState("");

  const [open, setOpen] = useState(false);
  const client = config.client || {};

  const hasClientFields = (c: NonNullable<SocketIoStepConfig["client"]>) =>
    Boolean(
      c.urlOverride ||
        c.autoConnect === false ||
        (c.lifecycleAction && c.lifecycleAction !== "auto") ||
        (c.authBindings && Object.keys(c.authBindings).length > 0) ||
        (c.queryBindings && Object.keys(c.queryBindings).length > 0) ||
        (c.listeners && c.listeners.length > 0) ||
        (c.events && c.events.length > 0) ||
        (c.managerEvents && c.managerEvents.length > 0) ||
        (c.exposedProps && c.exposedProps.length > 0) ||
        c.flags?.volatile ||
        c.flags?.compress === false ||
        c.flags?.timeoutMs !== undefined,
    );

  const isEnabled = client.enabled !== undefined ? client.enabled : hasClientFields(client);
  const activeCount = isEnabled ? countClientActive(config) : 0;

  const handleToggleEnabled = (checked: boolean) => {
    if (checked) {
      onUpdateConfig({ client: { ...client, enabled: true } });
      setOpen(true);
    } else {
      onUpdateConfig({
        client: hasClientFields(client) ? { ...client, enabled: false } : undefined,
      });
      setOpen(false);
    }
  };

  const patchClient = (patch: Partial<NonNullable<SocketIoStepConfig["client"]>>) => {
    const next = { ...client, ...patch };
    if (!hasClientFields(next) && next.enabled === undefined) {
      onUpdateConfig({ client: undefined });
      return;
    }
    onUpdateConfig({ client: next });
  };

  const toggleChip = <T extends string>(list: T[] | undefined, item: T): T[] | undefined => {
    const cur = list || [];
    const next = cur.includes(item) ? cur.filter((x) => x !== item) : [...cur, item];
    return next.length > 0 ? next : undefined;
  };

  const addRecordEntry = (
    field: "authBindings" | "queryBindings",
    k: string,
    v: string,
    clear: () => void,
  ) => {
    const tk = k.trim();
    const tv = v.trim();
    if (!tk || !tv) return;
    patchClient({
      [field]: { ...(client[field] || {}), [tk]: tv },
    });
    clear();
  };

  const removeRecordEntry = (field: "authBindings" | "queryBindings", key: string) => {
    const next = { ...(client[field] || {}) };
    delete next[key];
    patchClient({ [field]: Object.keys(next).length > 0 ? next : undefined });
  };

  const addListener = () => {
    const trimmed = listenerEvent.trim();
    const isCatchAll =
      listenerMode === "onAny" ||
      listenerMode === "prependAny" ||
      listenerMode === "offAny";
    if (!trimmed && !isCatchAll) return;
    patchClient({
      listeners: [
        ...(client.listeners || []),
        { event: trimmed || "*", mode: listenerMode },
      ],
    });
    setListenerEvent("");
  };

  return (
    <SocketIoCollapsibleGroup
      title="Client (socket & socket.io Manager)"
      subtitle="io(url, { auth, query, autoConnect }), connect/disconnect, Manager events"
      icon={<Globe className="w-3.5 h-3.5 text-sky-400" />}
      activeCount={activeCount}
      open={open}
      onOpenChange={setOpen}
      disabled={!isEnabled}
      infoTitle="When to use Client (socket & socket.io Manager)"
      infoContent={
        <>
          <div>
            <strong>Optional for normal pushes:</strong> Leave this off when the backend pushes events to the target page using default connection settings.
          </div>
          <div>
            <strong>Handshake &amp; connection options:</strong> Enable to override the client URL, pass <code>auth</code> / <code>query</code> options in <code>io(url, options)</code>, disable <code>autoConnect</code>, or control connect/disconnect lifecycle.
          </div>
          <div>
            <strong>Client listeners &amp; reconnect hooks:</strong> Enable to register client <code>socket.on</code> listeners, Manager reconnect events (<code>socket.io.on</code>), or expose client properties like <code>socket.id</code> / <code>socket.connected</code>.
          </div>
        </>
      }
      headerRight={
        <Switch
          checked={isEnabled}
          onCheckedChange={handleToggleEnabled}
          aria-label="Enable Client (socket & socket.io Manager)"
        />
      }
    >
      {/* Connection options: io(url, options) */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-col gap-1">
          <span className="text-[10px] text-muted-foreground">
            URL Override — <code>io(url, options)</code>
          </span>
          <LocalInput
            value={client.urlOverride || ""}
            onChange={(e) => patchClient({ urlOverride: e.target.value || undefined })}
            placeholder="Auto-resolved from service + namespace (optional)"
            className="h-7 text-xs font-mono bg-background/60"
          />
        </div>

        <div className="grid grid-cols-2 gap-2 items-center">
          <div className="flex items-center justify-between gap-2 pr-1">
            <Label className="text-[11px] font-medium">autoConnect</Label>
            <Switch
              checked={client.autoConnect !== false}
              onCheckedChange={(checked) =>
                patchClient({ autoConnect: checked ? undefined : false })
              }
            />
          </div>

          <Select
            value={client.lifecycleAction || "auto"}
            onValueChange={(val: "auto" | "connect" | "open" | "disconnect" | "close") =>
              patchClient({ lifecycleAction: val === "auto" ? undefined : val })
            }
          >
            <SelectTrigger className="h-7 text-xs bg-background nodrag">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto" className="text-xs">Auto lifecycle</SelectItem>
              <SelectItem value="connect" className="text-xs">socket.connect()</SelectItem>
              <SelectItem value="open" className="text-xs">socket.open()</SelectItem>
              <SelectItem value="disconnect" className="text-xs">socket.disconnect()</SelectItem>
              <SelectItem value="close" className="text-xs">socket.close()</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Handshake Auth & Query */}
      <div className="flex flex-col gap-2 pt-1 border-t border-border/40">
        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
          Handshake Options (<code>auth</code> &amp; <code>query</code>)
        </span>

        {/* Auth entries */}
        <div className="flex flex-col gap-1">
          <span className="text-[9.5px] text-muted-foreground font-mono">options.auth</span>
          {Object.entries(client.authBindings || {}).map(([k, v]) => (
            <div
              key={`auth-${k}`}
              className="flex items-center justify-between gap-2 text-xs bg-background/60 px-2 py-1 rounded border border-border/40 font-mono text-[10.5px]"
            >
              <span className="truncate">
                {k}: <span className="text-sky-400">{v}</span>
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-5 w-5 text-muted-foreground hover:text-destructive"
                onClick={() => removeRecordEntry("authBindings", k)}
              >
                <Trash2 className="w-3 h-3" />
              </Button>
            </div>
          ))}
          <div className="flex items-center gap-1">
            <LocalInput
              value={authKey}
              onChange={(e) => setAuthKey(e.target.value)}
              placeholder="token"
              className="h-6 text-[10px] font-mono bg-background/60"
            />
            <LocalInput
              value={authVal}
              onChange={(e) => setAuthVal(e.target.value)}
              placeholder="auth.accessToken"
              className="h-6 text-[10px] font-mono bg-background/60"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  addRecordEntry("authBindings", authKey, authVal, () => {
                    setAuthKey("");
                    setAuthVal("");
                  });
                }
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!authKey.trim() || !authVal.trim()}
              onClick={() =>
                addRecordEntry("authBindings", authKey, authVal, () => {
                  setAuthKey("");
                  setAuthVal("");
                })
              }
              className="h-6 px-2 text-[10px] shrink-0"
            >
              <Plus className="w-3 h-3" />
            </Button>
          </div>
        </div>

        {/* Query entries */}
        <div className="flex flex-col gap-1">
          <span className="text-[9.5px] text-muted-foreground font-mono">options.query</span>
          {Object.entries(client.queryBindings || {}).map(([k, v]) => (
            <div
              key={`query-${k}`}
              className="flex items-center justify-between gap-2 text-xs bg-background/60 px-2 py-1 rounded border border-border/40 font-mono text-[10.5px]"
            >
              <span className="truncate">
                {k}: <span className="text-sky-400">{v}</span>
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-5 w-5 text-muted-foreground hover:text-destructive"
                onClick={() => removeRecordEntry("queryBindings", k)}
              >
                <Trash2 className="w-3 h-3" />
              </Button>
            </div>
          ))}
          <div className="flex items-center gap-1">
            <LocalInput
              value={queryKey}
              onChange={(e) => setQueryKey(e.target.value)}
              placeholder="key"
              className="h-6 text-[10px] font-mono bg-background/60"
            />
            <LocalInput
              value={queryVal}
              onChange={(e) => setQueryVal(e.target.value)}
              placeholder="params.id"
              className="h-6 text-[10px] font-mono bg-background/60"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  addRecordEntry("queryBindings", queryKey, queryVal, () => {
                    setQueryKey("");
                    setQueryVal("");
                  });
                }
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!queryKey.trim() || !queryVal.trim()}
              onClick={() =>
                addRecordEntry("queryBindings", queryKey, queryVal, () => {
                  setQueryKey("");
                  setQueryVal("");
                })
              }
              className="h-6 px-2 text-[10px] shrink-0"
            >
              <Plus className="w-3 h-3" />
            </Button>
          </div>
        </div>
      </div>

      {/* Client Listeners */}
      <div className="flex flex-col gap-1.5 pt-1 border-t border-border/40">
        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
          Client Listeners (<code>on</code>, <code>once</code>, <code>off</code>, <code>onAny</code>, <code>prependAny</code>)
        </span>
        {(client.listeners || []).map((l, idx) => (
          <div
            key={`${l.mode}-${l.event}-${idx}`}
            className="flex items-center justify-between gap-2 text-xs bg-background/60 px-2 py-1 rounded border border-border/40"
          >
            <span className="font-mono text-[10.5px] truncate">
              <span className="text-sky-400">socket.{l.mode}</span>({JSON.stringify(l.event)})
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-5 w-5 text-muted-foreground hover:text-destructive"
              onClick={() => {
                const next = (client.listeners || []).filter((_, i) => i !== idx);
                patchClient({ listeners: next.length > 0 ? next : undefined });
              }}
            >
              <Trash2 className="w-3 h-3" />
            </Button>
          </div>
        ))}
        <div className="flex items-center gap-1.5">
          <Select
            value={listenerMode}
            onValueChange={(v: (typeof CLIENT_LISTENER_MODES)[number]) => setListenerMode(v)}
          >
            <SelectTrigger className="h-6 w-[110px] text-[10px] bg-background nodrag">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CLIENT_LISTENER_MODES.map((m) => (
                <SelectItem key={m} value={m} className="text-xs font-mono">
                  {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <LocalInput
            value={listenerEvent}
            onChange={(e) => setListenerEvent(e.target.value)}
            placeholder="event name (or * for Any)"
            className="h-6 text-[10px] font-mono bg-background/60"
            onKeyDown={(e) => {
              if (e.key === "Enter") addListener();
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addListener}
            className="h-6 px-2 text-[10px] shrink-0"
          >
            <Plus className="w-3 h-3" />
          </Button>
        </div>
      </div>

      {/* Client Flags */}
      <div className="flex flex-col gap-1.5 pt-1 border-t border-border/40">
        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
          Client Delivery Flags
        </span>
        <div className="grid grid-cols-3 gap-2 items-center">
          <label className="flex items-center gap-1.5 text-[10.5px] cursor-pointer">
            <Switch
              checked={Boolean(client.flags?.volatile)}
              onCheckedChange={(checked) =>
                patchClient({
                  flags: { ...(client.flags || {}), volatile: checked ? true : undefined },
                })
              }
            />
            volatile
          </label>
          <label className="flex items-center gap-1.5 text-[10.5px] cursor-pointer">
            <Switch
              checked={client.flags?.compress === false}
              onCheckedChange={(checked) =>
                patchClient({
                  flags: { ...(client.flags || {}), compress: checked ? false : undefined },
                })
              }
            />
            no-compress
          </label>
          <LocalInput
            value={client.flags?.timeoutMs !== undefined ? String(client.flags.timeoutMs) : ""}
            onChange={(e) => {
              const raw = e.target.value.trim();
              patchClient({
                flags: {
                  ...(client.flags || {}),
                  timeoutMs: raw ? (/^\d+$/.test(raw) ? Number(raw) : raw) : undefined,
                },
              });
            }}
            placeholder="timeout ms"
            className="h-6 text-[10px] font-mono bg-background/60"
          />
        </div>
      </div>

      {/* Client Events, Manager Events & Properties */}
      <div className="flex flex-col gap-2 pt-1 border-t border-border/40">
        <div className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
            Client Events
          </span>
          <div className="flex flex-wrap gap-1">
            {CLIENT_EVENTS.map((ev) => {
              const active = client.events?.includes(ev);
              return (
                <button
                  key={ev}
                  type="button"
                  onClick={() => patchClient({ events: toggleChip(client.events, ev) })}
                  className={cn(
                    "px-1.5 py-0.5 rounded text-[10px] font-mono border cursor-pointer transition-colors",
                    active
                      ? "bg-sky-500/15 border-sky-500/40 text-sky-400"
                      : "bg-background/60 border-border/50 text-muted-foreground hover:text-foreground",
                  )}
                >
                  {ev}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
            Manager Events (<code>socket.io.on(...)</code>)
          </span>
          <div className="flex flex-wrap gap-1">
            {MANAGER_EVENTS.map((ev) => {
              const active = client.managerEvents?.includes(ev);
              return (
                <button
                  key={ev}
                  type="button"
                  onClick={() =>
                    patchClient({ managerEvents: toggleChip(client.managerEvents, ev) })
                  }
                  className={cn(
                    "px-1.5 py-0.5 rounded text-[10px] font-mono border cursor-pointer transition-colors",
                    active
                      ? "bg-purple-500/15 border-purple-500/40 text-purple-400"
                      : "bg-background/60 border-border/50 text-muted-foreground hover:text-foreground",
                  )}
                >
                  {ev}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
            Client Socket Properties
          </span>
          <div className="flex flex-wrap gap-1">
            {CLIENT_PROPS.map((prop) => {
              const active = client.exposedProps?.includes(prop);
              return (
                <button
                  key={prop}
                  type="button"
                  onClick={() =>
                    patchClient({ exposedProps: toggleChip(client.exposedProps, prop) })
                  }
                  className={cn(
                    "px-1.5 py-0.5 rounded text-[10px] font-mono border cursor-pointer transition-colors",
                    active
                      ? "bg-primary/15 border-primary/40 text-primary"
                      : "bg-background/60 border-border/50 text-muted-foreground hover:text-foreground",
                  )}
                >
                  socket.{prop}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </SocketIoCollapsibleGroup>
  );
};
