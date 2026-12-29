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
import { SocketIoEventDeliveryOptions, SocketIoStepConfig } from "@workspace/canvas/types";
import { LocalInput } from "../../../backend-nodes/architecture-nodes/common/LocalInput";
import { SocketIoCollapsibleGroup } from "./SocketIoCollapsibleGroup";
import { countFlagsAndAckActive, getActionMeta } from "./socketIoPresets";

export interface SocketIoFlagsAndAckSectionProps {
  config: SocketIoStepConfig;
  /** Resolved per-event or per-room delivery options when rendered inside a row card */
  eventOptions?: SocketIoEventDeliveryOptions;
  /** Inherited options from outer scopes (used to emit explicit false/disabled overrides) */
  fallbackOptions?: SocketIoEventDeliveryOptions;
  onUpdateConfig?: (patch: Partial<SocketIoStepConfig>) => void;
  onUpdateEventOptions?: (patch: Partial<SocketIoEventDeliveryOptions>) => void;
}

export const SocketIoFlagsAndAckSection: React.FC<SocketIoFlagsAndAckSectionProps> = ({
  config,
  eventOptions,
  fallbackOptions,
  onUpdateConfig,
  onUpdateEventOptions,
}) => {
  const meta = getActionMeta(config.action);
  const isPerRow = Boolean(onUpdateEventOptions);
  const fallback: SocketIoEventDeliveryOptions = fallbackOptions ?? config;
  const effective: SocketIoEventDeliveryOptions = isPerRow ? eventOptions || {} : config;
  const activeCount = countFlagsAndAckActive({ ...effective, action: config.action });
  const ackEnabled = Boolean(
    effective.ack?.enabled === true ||
      (effective.ack?.enabled !== false && config.action === "emitWithAck"),
  );

  const updateOptions = (patch: Partial<SocketIoEventDeliveryOptions>) => {
    if (onUpdateEventOptions) {
      onUpdateEventOptions(patch);
    } else {
      onUpdateConfig?.(patch);
    }
  };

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
                checked={Boolean(effective.volatile)}
                onCheckedChange={(checked) =>
                  updateOptions({
                    volatile: checked ? true : isPerRow && fallback.volatile ? false : undefined,
                  })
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
                checked={effective.compress === false}
                onCheckedChange={(checked) =>
                  updateOptions({
                    compress: checked
                      ? false
                      : isPerRow && fallback.compress === false
                        ? true
                        : undefined,
                  })
                }
              />
            </div>
          </>
        )}

        {(config.scope || "io") === "io" && (
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-col">
              <Label className="text-[11px] font-medium">Local node only</Label>
              <span className="text-[9px] text-muted-foreground">
                <code>io.local</code> — skip Redis/cluster broadcast
              </span>
            </div>
            <Switch
              checked={Boolean(effective.localOnly)}
              onCheckedChange={(checked) =>
                updateOptions({
                  localOnly: checked ? true : isPerRow && fallback.localOnly ? false : undefined,
                })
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
              value={effective.timeoutMs !== undefined ? String(effective.timeoutMs) : ""}
              onChange={(e) => {
                const raw = e.target.value.trim();
                if (!raw) {
                  updateOptions({
                    timeoutMs:
                      isPerRow && fallback.timeoutMs !== undefined && fallback.timeoutMs !== ""
                        ? ""
                        : undefined,
                  });
                  return;
                }
                const num = Number(raw);
                updateOptions({
                  timeoutMs: Number.isFinite(num) && /^\d+$/.test(raw) ? num : raw,
                });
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
                  if (isPerRow) {
                    const hasFallbackAck = Boolean(
                      fallback.ack?.enabled === true ||
                        (fallback.ack?.enabled !== false && config.action === "emitWithAck"),
                    );
                    updateOptions({ ack: hasFallbackAck ? { enabled: false } : undefined });
                  } else {
                    onUpdateConfig?.({
                      ack: undefined,
                      ...(config.action === "emitWithAck" ? { action: "emit" } : {}),
                    });
                  }
                } else {
                  updateOptions({
                    ack: {
                      enabled: true,
                      mode:
                        effective.ack?.mode ||
                        (config.action === "emitWithAck" ? "emitWithAck" : "emitWithAck"),
                      resultVariable: effective.ack?.resultVariable || "ackResponse",
                      receiverCallbackExpr: effective.ack?.receiverCallbackExpr,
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
                  value={
                    effective.ack?.mode ||
                    (config.action === "emitWithAck" ? "emitWithAck" : "callback")
                  }
                  onValueChange={(val: "emitWithAck" | "callback") => {
                    if (isPerRow) {
                      updateOptions({
                        ack: {
                          ...effective.ack,
                          enabled: true,
                          mode: val,
                        },
                      });
                    } else {
                      onUpdateConfig?.({
                        action:
                          val === "emitWithAck"
                            ? "emitWithAck"
                            : config.action === "emitWithAck"
                              ? "emit"
                              : config.action,
                        ack: {
                          ...config.ack,
                          enabled: true,
                          mode: val,
                        },
                      });
                    }
                  }}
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
                  value={effective.ack?.resultVariable || ""}
                  onChange={(e) =>
                    updateOptions({
                      ack: {
                        ...effective.ack,
                        enabled: true,
                        mode:
                          effective.ack?.mode ||
                          (config.action === "emitWithAck" ? "emitWithAck" : "callback"),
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
                  value={effective.ack?.receiverCallbackExpr || ""}
                  onChange={(e) =>
                    updateOptions({
                      ack: {
                        ...effective.ack,
                        enabled: true,
                        mode:
                          effective.ack?.mode ||
                          (config.action === "emitWithAck" ? "emitWithAck" : "callback"),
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
