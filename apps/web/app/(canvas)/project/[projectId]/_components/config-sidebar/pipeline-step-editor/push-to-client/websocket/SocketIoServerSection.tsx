"use client";

import React, { useState } from "react";
import { Info, Plus, Server, Trash2 } from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { Label } from "@workspace/ui/components/label";
import { Switch } from "@workspace/ui/components/switch";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { cn } from "@workspace/ui/lib/utils";
import { SocketIoStepConfig } from "@workspace/canvas/types";
import { LocalInput } from "../../../../backend-nodes/graph-nodes/common/LocalInput";
import { SocketIoCollapsibleGroup } from "./SocketIoCollapsibleGroup";
import { countServerActive } from "./socketIoPresets";

const SERVER_BUILTIN_EVENTS = ["connection", "disconnect", "disconnecting", "error"] as const;
const SERVER_SOCKET_PROPS = ["id", "rooms", "handshake", "data", "connected", "recovered"] as const;
const SERVER_LISTENER_MODES = [
  "on",
  "once",
  "off",
  "listeners",
  "onAny",
  "prependAny",
  "offAny",
  "onAnyOutgoing",
] as const;

export interface SocketIoServerSectionProps {
  config: SocketIoStepConfig;
  onUpdateConfig: (patch: Partial<SocketIoStepConfig>) => void;
}

export const SocketIoServerSection: React.FC<SocketIoServerSectionProps> = ({
  config,
  onUpdateConfig,
}) => {
  const [newMiddlewareName, setNewMiddlewareName] = useState("");
  const [newMiddlewareScope, setNewMiddlewareScope] = useState<"io" | "socket">("io");
  const [newListenerEvent, setNewListenerEvent] = useState("");
  const [newListenerMode, setNewListenerMode] =
    useState<(typeof SERVER_LISTENER_MODES)[number]>("on");

  const [open, setOpen] = useState(false);
  const server = config.server || {};

  const hasServerFields = (s: NonNullable<SocketIoStepConfig["server"]>) =>
    Boolean(
      (s.adapter && s.adapter !== "memory") ||
        s.adapterConfig ||
        (s.attachMode && s.attachMode !== "attach") ||
        s.corsOrigin ||
        s.path ||
        s.pingIntervalMs !== undefined ||
        s.pingTimeoutMs !== undefined ||
        s.connectionStateRecovery ||
        (s.middlewares && s.middlewares.length > 0) ||
        (s.listeners && s.listeners.length > 0) ||
        (s.builtInEvents && s.builtInEvents.length > 0) ||
        (s.exposedProps && s.exposedProps.length > 0),
    );

  const isEnabled = server.enabled !== undefined ? server.enabled : hasServerFields(server);
  const activeCount = isEnabled ? countServerActive(config) : 0;

  const handleToggleEnabled = (checked: boolean) => {
    if (checked) {
      onUpdateConfig({ server: { ...server, enabled: true } });
      setOpen(true);
    } else {
      onUpdateConfig({
        server: hasServerFields(server) ? { ...server, enabled: false } : undefined,
      });
      setOpen(false);
    }
  };

  const patchServer = (patch: Partial<NonNullable<SocketIoStepConfig["server"]>>) => {
    const next = { ...server, ...patch };
    if (!hasServerFields(next) && next.enabled === undefined) {
      onUpdateConfig({ server: undefined });
      return;
    }
    onUpdateConfig({ server: next });
  };

  const toggleChip = <T extends string>(list: T[] | undefined, item: T): T[] | undefined => {
    const cur = list || [];
    const next = cur.includes(item) ? cur.filter((x) => x !== item) : [...cur, item];
    return next.length > 0 ? next : undefined;
  };

  const addMiddleware = () => {
    const trimmed = newMiddlewareName.trim();
    if (!trimmed) return;
    const cur = server.middlewares || [];
    patchServer({ middlewares: [...cur, { scope: newMiddlewareScope, name: trimmed }] });
    setNewMiddlewareName("");
  };

  const addListener = () => {
    const trimmed = newListenerEvent.trim();
    const isCatchAll =
      newListenerMode === "onAny" ||
      newListenerMode === "prependAny" ||
      newListenerMode === "offAny" ||
      newListenerMode === "onAnyOutgoing";
    if (!trimmed && !isCatchAll) return;
    const cur = server.listeners || [];
    patchServer({
      listeners: [
        ...cur,
        {
          event: trimmed || "*",
          mode: newListenerMode,
        },
      ],
    });
    setNewListenerEvent("");
  };

  return (
    <SocketIoCollapsibleGroup
      title="Server (io) & Socket Hooks"
      subtitle="new Server(), adapter, attach/close, io.use, listeners, socket.* props"
      icon={<Server className="w-3.5 h-3.5 text-emerald-400" />}
      activeCount={activeCount}
      open={open}
      onOpenChange={setOpen}
      disabled={!isEnabled}
      titleAccessory={
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="Explain Server (io) & Socket Hooks"
              title="When to use Server (io) & Socket Hooks"
              className="inline-flex items-center justify-center rounded-full text-muted-foreground/70 hover:text-foreground transition-colors cursor-pointer nodrag"
            >
              <Info className="w-3 h-3" />
            </button>
          </PopoverTrigger>
          <PopoverContent side="right" align="start" className="w-72 p-3 gap-2 text-xs">
            <div className="font-semibold text-foreground text-[11px]">
              When to use Server (io) &amp; Socket Hooks
            </div>
            <div>
              <strong>Optional for normal emits:</strong> Leave this off when you only need to push events (<code>emit</code>, <code>to(room)</code>, <code>emitWithAck</code>) — default server settings work automatically.
            </div>
            <div>
              <strong>Server setup &amp; scaling:</strong> Enable to configure a <strong>Redis/custom adapter</strong> for multi-instance broadcasts, custom mount <code>path</code>, <code>CORS</code>, ping intervals, or <strong>Connection State Recovery</strong>.
            </div>
            <div>
              <strong>Middleware &amp; socket hooks:</strong> Enable to attach <code>io.use</code> / <code>socket.use</code> middleware, listen for inbound/built-in socket events (<code>connection</code>, <code>disconnect</code>), or expose <code>socket.*</code> properties.
            </div>
          </PopoverContent>
        </Popover>
      }
      headerRight={
        <Switch
          checked={isEnabled}
          onCheckedChange={handleToggleEnabled}
          aria-label="Enable Server (io) & Socket Hooks"
        />
      }
    >
      {/* Adapter & Attach Mode */}
      <div className="grid grid-cols-2 gap-2">
        <div className="flex flex-col gap-1">
          <span className="text-[10px] text-muted-foreground font-medium">
            Adapter (<code>io.adapter</code>)
          </span>
          <Select
            value={server.adapter || "memory"}
            onValueChange={(val: "memory" | "redis" | "custom") =>
              patchServer({ adapter: val === "memory" ? undefined : val })
            }
          >
            <SelectTrigger className="h-7 text-xs bg-background nodrag">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="memory" className="text-xs">In-Memory (Default)</SelectItem>
              <SelectItem value="redis" className="text-xs">Redis Adapter</SelectItem>
              <SelectItem value="custom" className="text-xs">Custom Adapter</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1">
          <span className="text-[10px] text-muted-foreground font-medium">
            Lifecycle (<code>attach / close</code>)
          </span>
          <Select
            value={server.attachMode || "attach"}
            onValueChange={(val: "attach" | "standalone" | "closeOnShutdown") =>
              patchServer({ attachMode: val === "attach" ? undefined : val })
            }
          >
            <SelectTrigger className="h-7 text-xs bg-background nodrag">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="attach" className="text-xs">io.attach(httpServer)</SelectItem>
              <SelectItem value="standalone" className="text-xs">Standalone Server</SelectItem>
              <SelectItem value="closeOnShutdown" className="text-xs">io.close() on shutdown</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {server.adapter && server.adapter !== "memory" && (
        <div className="flex flex-col gap-1">
          <span className="text-[10px] text-muted-foreground">Adapter Config / Package</span>
          <LocalInput
            value={server.adapterConfig || ""}
            onChange={(e) => patchServer({ adapterConfig: e.target.value || undefined })}
            placeholder="@socket.io/redis-adapter (env.REDIS_URL)"
            className="h-7 text-xs font-mono bg-background/60"
          />
        </div>
      )}

      {/* Server Options: new Server(httpServer, options) */}
      <div className="flex flex-col gap-2 pt-1 border-t border-border/40">
        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
          new Server(httpServer, options)
        </span>
        <div className="grid grid-cols-2 gap-2">
          <div className="flex flex-col gap-1">
            <span className="text-[9.5px] text-muted-foreground">Mount Path</span>
            <LocalInput
              value={server.path || ""}
              onChange={(e) => patchServer({ path: e.target.value || undefined })}
              placeholder="/socket.io"
              className="h-7 text-xs font-mono bg-background/60"
            />
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[9.5px] text-muted-foreground">CORS Origin</span>
            <LocalInput
              value={server.corsOrigin || ""}
              onChange={(e) => patchServer({ corsOrigin: e.target.value || undefined })}
              placeholder='e.g. * or env.WEB_URL'
              className="h-7 text-xs font-mono bg-background/60"
            />
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[9.5px] text-muted-foreground">pingInterval (ms)</span>
            <LocalInput
              type="number"
              value={server.pingIntervalMs ?? ""}
              onChange={(e) =>
                patchServer({
                  pingIntervalMs: e.target.value ? Number(e.target.value) : undefined,
                })
              }
              placeholder="25000"
              className="h-7 text-xs font-mono bg-background/60"
            />
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[9.5px] text-muted-foreground">pingTimeout (ms)</span>
            <LocalInput
              type="number"
              value={server.pingTimeoutMs ?? ""}
              onChange={(e) =>
                patchServer({
                  pingTimeoutMs: e.target.value ? Number(e.target.value) : undefined,
                })
              }
              placeholder="20000"
              className="h-7 text-xs font-mono bg-background/60"
            />
          </div>
        </div>
        <div className="flex items-center justify-between gap-2">
          <Label className="text-[11px] font-medium">
            Connection State Recovery (<code>socket.recovered</code>)
          </Label>
          <Switch
            checked={Boolean(server.connectionStateRecovery)}
            onCheckedChange={(checked) =>
              patchServer({ connectionStateRecovery: checked ? true : undefined })
            }
          />
        </div>
      </div>

      {/* Middlewares: io.use(fn) & socket.use(fn) */}
      <div className="flex flex-col gap-1.5 pt-1 border-t border-border/40">
        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
          Middleware (<code>io.use</code> / <code>socket.use</code>)
        </span>
        {(server.middlewares || []).map((mw, idx) => (
          <div
            key={`${mw.scope}-${mw.name}-${idx}`}
            className="flex items-center justify-between gap-2 text-xs bg-background/60 px-2 py-1 rounded border border-border/40"
          >
            <span className="font-mono text-[10.5px] truncate">
              <span className="text-emerald-400">{mw.scope}.use</span>({mw.name})
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-5 w-5 text-muted-foreground hover:text-destructive"
              onClick={() => {
                const next = (server.middlewares || []).filter((_, i) => i !== idx);
                patchServer({ middlewares: next.length > 0 ? next : undefined });
              }}
            >
              <Trash2 className="w-3 h-3" />
            </Button>
          </div>
        ))}
        <div className="flex items-center gap-1.5">
          <Select
            value={newMiddlewareScope}
            onValueChange={(v: "io" | "socket") => setNewMiddlewareScope(v)}
          >
            <SelectTrigger className="h-6 w-[84px] text-[10px] bg-background nodrag">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="io" className="text-xs">io.use</SelectItem>
              <SelectItem value="socket" className="text-xs">socket.use</SelectItem>
            </SelectContent>
          </Select>
          <LocalInput
            value={newMiddlewareName}
            onChange={(e) => setNewMiddlewareName(e.target.value)}
            placeholder="e.g. verifySocketAuth"
            className="h-6 text-[10px] font-mono bg-background/60"
            onKeyDown={(e) => {
              if (e.key === "Enter") addMiddleware();
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!newMiddlewareName.trim()}
            onClick={addMiddleware}
            className="h-6 px-2 text-[10px] shrink-0"
          >
            <Plus className="w-3 h-3" />
          </Button>
        </div>
      </div>

      {/* Server Socket Listeners */}
      <div className="flex flex-col gap-1.5 pt-1 border-t border-border/40">
        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
          Socket Listeners (<code>on</code>, <code>once</code>, <code>off</code>, <code>onAny</code>, <code>onAnyOutgoing</code>)
        </span>
        {(server.listeners || []).map((l, idx) => (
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
                const next = (server.listeners || []).filter((_, i) => i !== idx);
                patchServer({ listeners: next.length > 0 ? next : undefined });
              }}
            >
              <Trash2 className="w-3 h-3" />
            </Button>
          </div>
        ))}
        <div className="flex items-center gap-1.5">
          <Select
            value={newListenerMode}
            onValueChange={(v: (typeof SERVER_LISTENER_MODES)[number]) => setNewListenerMode(v)}
          >
            <SelectTrigger className="h-6 w-[116px] text-[10px] bg-background nodrag">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SERVER_LISTENER_MODES.map((m) => (
                <SelectItem key={m} value={m} className="text-xs font-mono">
                  {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <LocalInput
            value={newListenerEvent}
            onChange={(e) => setNewListenerEvent(e.target.value)}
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

      {/* Built-in events & socket.* properties */}
      <div className="flex flex-col gap-2 pt-1 border-t border-border/40">
        <div className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
            Built-in Events
          </span>
          <div className="flex flex-wrap gap-1">
            {SERVER_BUILTIN_EVENTS.map((ev) => {
              const active = server.builtInEvents?.includes(ev);
              return (
                <button
                  key={ev}
                  type="button"
                  onClick={() =>
                    patchServer({ builtInEvents: toggleChip(server.builtInEvents, ev) })
                  }
                  className={cn(
                    "px-1.5 py-0.5 rounded text-[10px] font-mono border cursor-pointer transition-colors",
                    active
                      ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-400"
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
            Expose Server Socket Properties
          </span>
          <div className="flex flex-wrap gap-1">
            {SERVER_SOCKET_PROPS.map((prop) => {
              const active = server.exposedProps?.includes(prop);
              return (
                <button
                  key={prop}
                  type="button"
                  onClick={() =>
                    patchServer({ exposedProps: toggleChip(server.exposedProps, prop) })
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
