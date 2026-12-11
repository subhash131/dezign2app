"use client";

import React from "react";
import { Zap } from "lucide-react";
import { Switch } from "@workspace/ui/components/switch";
import { Label } from "@workspace/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { SocketIoStepConfig } from "@workspace/canvas/types";
import { LocalInput } from "../../../../backend-nodes/graph-nodes/common/LocalInput";
import { SocketIoCollapsibleGroup } from "./SocketIoCollapsibleGroup";
import { countFlagsAndAckActive, getActionMeta } from "./socketIoPresets";

export interface SocketIoFlagsAndAckSectionProps {
  config: SocketIoStepConfig;
  onUpdateConfig: (patch: Partial<SocketIoStepConfig>) => void;
}

export const SocketIoFlagsAndAckSection: React.FC<SocketIoFlagsAndAckSectionProps> = ({
  config,
  onUpdateConfig,
}) => {
  const meta = getActionMeta(config.action);
  const activeCount = countFlagsAndAckActive(config);
  const ackEnabled = Boolean(config.ack?.enabled || config.action === "emitWithAck");

  return (
    <SocketIoCollapsibleGroup
      title="Delivery Flags & Acknowledgements"
      subtitle="volatile, compress, timeout(ms), io.local, emitWithAck / callback"
      icon={<Zap className="w-3.5 h-3.5 text-amber-400" />}
      activeCount={activeCount}
    >
      {/* Flags grid */}
      <div className="grid grid-cols-1 gap-2">
        {meta.supportsFlags && (
          <>
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-col">
                <Label className="text-[11px] font-medium">Volatile packet</Label>
                <span className="text-[9px] text-muted-foreground">
                  <code>.volatile</code> — may drop if client is not ready
                </span>
              </div>
              <Switch
                checked={Boolean(config.volatile)}
                onCheckedChange={(checked) =>
                  onUpdateConfig({ volatile: checked ? true : undefined })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-col">
                <Label className="text-[11px] font-medium">Disable compression</Label>
                <span className="text-[9px] text-muted-foreground">
                  <code>.compress(false)</code> — skip per-packet compression
                </span>
              </div>
              <Switch
                checked={config.compress === false}
                onCheckedChange={(checked) =>
                  onUpdateConfig({ compress: checked ? false : undefined })
                }
              />
            </div>
          </>
        )}

        {config.scope !== "client" && (
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-col">
              <Label className="text-[11px] font-medium">Local node only</Label>
              <span className="text-[9px] text-muted-foreground">
                <code>io.local</code> — skip Redis/cluster broadcast
              </span>
            </div>
            <Switch
              checked={Boolean(config.localOnly)}
              onCheckedChange={(checked) =>
                onUpdateConfig({ localOnly: checked ? true : undefined })
              }
            />
          </div>
        )}

        {meta.supportsFlags && (
          <div className="flex flex-col gap-1 pt-0.5">
            <Label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
              Timeout (ms) — <code>.timeout(ms)</code>
            </Label>
            <LocalInput
              value={config.timeoutMs !== undefined ? String(config.timeoutMs) : ""}
              onChange={(e) => {
                const raw = e.target.value.trim();
                if (!raw) {
                  onUpdateConfig({ timeoutMs: undefined });
                  return;
                }
                const num = Number(raw);
                onUpdateConfig({ timeoutMs: Number.isFinite(num) && /^\d+$/.test(raw) ? num : raw });
              }}
              placeholder="e.g. 5000 or env.WS_TIMEOUT_MS"
              className="h-7 text-xs font-mono bg-background/60"
            />
          </div>
        )}
      </div>

      {/* Acknowledgements */}
      {meta.supportsAck && (
        <div className="flex flex-col gap-2 pt-2 border-t border-border/40">
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-col">
              <Label className="text-[11px] font-medium">Expect Acknowledgement</Label>
              <span className="text-[9px] text-muted-foreground">
                <code>emitWithAck()</code> or trailing callback reply
              </span>
            </div>
            <Switch
              checked={ackEnabled}
              onCheckedChange={(checked) => {
                if (!checked) {
                  onUpdateConfig({
                    ack: undefined,
                    ...(config.action === "emitWithAck" ? { action: "emit" } : {}),
                  });
                } else {
                  onUpdateConfig({
                    ack: {
                      enabled: true,
                      mode: config.action === "emitWithAck" ? "emitWithAck" : (config.ack?.mode || "emitWithAck"),
                      resultVariable: config.ack?.resultVariable || "ackResponse",
                      receiverCallbackExpr: config.ack?.receiverCallbackExpr,
                    },
                  });
                }
              }}
            />
          </div>

          {ackEnabled && (
            <div className="flex flex-col gap-2 pl-2 border-l-2 border-amber-500/30">
              <div className="flex flex-col gap-1">
                <span className="text-[10px] text-muted-foreground">Ack Mode</span>
                <Select
                  value={config.ack?.mode || (config.action === "emitWithAck" ? "emitWithAck" : "callback")}
                  onValueChange={(val: "emitWithAck" | "callback") =>
                    onUpdateConfig({
                      action: val === "emitWithAck" ? "emitWithAck" : (config.action === "emitWithAck" ? "emit" : config.action),
                      ack: {
                        ...config.ack,
                        enabled: true,
                        mode: val,
                      },
                    })
                  }
                >
                  <SelectTrigger className="h-7 text-xs bg-background nodrag">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="emitWithAck" className="text-xs">
                      Promise — emitWithAck()
                    </SelectItem>
                    <SelectItem value="callback" className="text-xs">
                      Callback — emit(event, data, (res) =&gt; ...)
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-col gap-1">
                <span className="text-[10px] text-muted-foreground">
                  Response Variable Name
                </span>
                <LocalInput
                  value={config.ack?.resultVariable || ""}
                  onChange={(e) =>
                    onUpdateConfig({
                      ack: {
                        ...config.ack,
                        enabled: true,
                        resultVariable: e.target.value || undefined,
                      },
                    })
                  }
                  placeholder="e.g. ackResponse"
                  className="h-7 text-xs font-mono bg-background/60"
                />
              </div>

              <div className="flex flex-col gap-1">
                <span className="text-[10px] text-muted-foreground">
                  Receiver Reply Example / Expression
                </span>
                <LocalInput
                  value={config.ack?.receiverCallbackExpr || ""}
                  onChange={(e) =>
                    onUpdateConfig({
                      ack: {
                        ...config.ack,
                        enabled: true,
                        receiverCallbackExpr: e.target.value || undefined,
                      },
                    })
                  }
                  placeholder='e.g. { status: "ok" }'
                  className="h-7 text-xs font-mono bg-background/60"
                />
              </div>
            </div>
          )}
        </div>
      )}
    </SocketIoCollapsibleGroup>
  );
};
