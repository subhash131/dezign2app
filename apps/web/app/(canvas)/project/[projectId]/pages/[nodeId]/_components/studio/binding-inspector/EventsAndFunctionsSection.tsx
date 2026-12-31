"use client";

import React from "react";
import {
  NONE_VALUE,
  STUDIO_EVENT_TARGET_OPTIONS,
  STUDIO_PRIMARY_TRIGGER_EVENTS,
  type StudioComponentNode,
  type StudioEventBinding,
  type StudioFrameNode,
} from "@workspace/canvas";
import { Label } from "@workspace/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import type { EventsAndFunctionsSectionProps } from "./types";

export function EventsAndFunctionsSection({
  selectedNode,
  schema,
  allActions,
  realtimeConnections,
  appRouterEntries,
  catalog,
  onEnsureStateSubscribed,
  onUpdateNode,
}: EventsAndFunctionsSectionProps) {
  const isComponent = selectedNode.nodeType === "component";
  if (schema.events.length === 0 && (!isComponent || selectedNode.componentType !== "chat")) {
    return null;
  }

  const updateEventBinding = (
    eventName: string,
    next: StudioEventBinding | undefined,
  ) => {
    const nextEvents = { ...(selectedNode.eventBindings || {}) };
    if (next) nextEvents[eventName] = next;
    else delete nextEvents[eventName];

    const patch: Partial<StudioComponentNode | StudioFrameNode> = { eventBindings: nextEvents };
    if (isComponent && STUDIO_PRIMARY_TRIGGER_EVENTS.has(eventName)) {
      const compPatch = patch as Partial<StudioComponentNode>;
      if (next?.targetKind === "action") {
        compPatch.actionId = next.actionId;
        compPatch.actionName = next.actionName;
        compPatch.triggerEvent = eventName;
      } else if (!next) {
        compPatch.actionId = undefined;
        compPatch.actionName = undefined;
      }
    }
    onUpdateNode(selectedNode.id, patch);
  };

  return (
    <div className="space-y-2 pt-2 border-t border-border/50">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          Events &amp; Functions
        </span>
      </div>

      {isComponent && selectedNode.componentType === "chat" && (
        <div className="space-y-2 rounded-md border border-cyan-500/30 bg-cyan-500/5 p-2">
          <div className="text-[10px] font-semibold text-cyan-600 dark:text-cyan-400">
            Chat Action &amp; Stream Slots
          </div>

          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">
              Mount / Fetch History Action
            </Label>
            <Select
              value={selectedNode.propMappings?.chatOnFetchActionId || NONE_VALUE}
              onValueChange={(val) => {
                const act = allActions.find((a) => a.id === val);
                onUpdateNode(selectedNode.id, {
                  propMappings: {
                    ...(selectedNode.propMappings || {}),
                    chatOnFetchActionId: val === NONE_VALUE ? undefined : val,
                    chatOnFetchActionName: act?.name,
                  },
                });
              }}
            >
              <SelectTrigger className="h-7 text-xs bg-background">
                <SelectValue placeholder="None" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE_VALUE} className="text-xs">
                  None
                </SelectItem>
                {allActions
                  .filter((a) => a.id.trim() !== "")
                  .map((a) => (
                    <SelectItem key={a.id} value={a.id} className="text-xs">
                      {a.name || a.event || a.id}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">
              Send Message Action
            </Label>
            <Select
              value={
                selectedNode.propMappings?.chatOnSendActionId ||
                selectedNode.actionId ||
                NONE_VALUE
              }
              onValueChange={(val) => {
                const act = allActions.find((a) => a.id === val);
                onUpdateNode(selectedNode.id, {
                  actionId: val === NONE_VALUE ? undefined : val,
                  actionName: act?.name,
                  propMappings: {
                    ...(selectedNode.propMappings || {}),
                    chatOnSendActionId: val === NONE_VALUE ? undefined : val,
                    chatOnSendActionName: act?.name,
                  },
                });
              }}
            >
              <SelectTrigger className="h-7 text-xs bg-background">
                <SelectValue placeholder="None" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE_VALUE} className="text-xs">
                  None
                </SelectItem>
                {allActions
                  .filter((a) => a.id.trim() !== "")
                  .map((a) => (
                    <SelectItem key={a.id} value={a.id} className="text-xs">
                      {a.name || a.event || a.id}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">
              Realtime Stream (SSE / WebSocket)
            </Label>
            <Select
              value={selectedNode.propMappings?.chatStreamConnectionId || NONE_VALUE}
              onValueChange={(val) => {
                const conn = realtimeConnections.find((c) => c.id === val);
                onUpdateNode(selectedNode.id, {
                  propMappings: {
                    ...(selectedNode.propMappings || {}),
                    chatStreamConnectionId: val === NONE_VALUE ? undefined : val,
                    chatStreamProtocol:
                      conn?.protocol === "WEBSOCKET" ? "WEBSOCKET" : "SSE",
                    chatStreamEventName: conn?.eventName,
                  },
                });
              }}
            >
              <SelectTrigger className="h-7 text-xs bg-background">
                <SelectValue placeholder="None" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE_VALUE} className="text-xs">
                  None
                </SelectItem>
                {realtimeConnections.map((c) => (
                  <SelectItem key={c.id} value={c.id} className="text-xs font-mono">
                    {c.protocol}: {c.eventName || c.id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      )}

      {schema.events.map((ev) => {
        const existing = selectedNode.eventBindings?.[ev.event];
        const compActionId = isComponent ? selectedNode.actionId : undefined;
        const activeTargetKind: StudioEventBinding["targetKind"] =
          existing?.targetKind ||
          ((ev.event === "click" || ev.event === "submit" || ev.event === "change") &&
          compActionId
            ? "action"
            : "action");

        const currentActionId =
          existing?.targetKind === "action"
            ? existing.actionId
            : STUDIO_PRIMARY_TRIGGER_EVENTS.has(ev.event)
              ? compActionId
              : undefined;

        const isConfigured = Boolean(
          (activeTargetKind === "action" && currentActionId) ||
            (activeTargetKind === "setter" && existing?.setterStateName) ||
            (activeTargetKind === "navigate" && existing?.navigateTo) ||
            (activeTargetKind === "overlay" && existing?.overlayNodeId),
        );

        return (
          <div
            key={ev.event}
            className="space-y-1.5 rounded-md border border-border/50 bg-background/40 p-2"
          >
            <div className="flex items-center justify-between gap-1">
              <Label className="text-[11px] font-medium">{ev.label}</Label>
              <div className="flex items-center rounded border border-border/70 bg-background p-0.5 gap-0.5">
                {STUDIO_EVENT_TARGET_OPTIONS.filter(
                  (k) =>
                    k.id !== "overlay" || Boolean(catalog && catalog.overlays.length > 0),
                ).map((k) => (
                  <button
                    key={k.id}
                    type="button"
                    onClick={() => {
                      if (k.id === "action") {
                        updateEventBinding(ev.event, {
                          event: ev.event,
                          targetKind: "action",
                          actionId: currentActionId,
                          actionName: allActions.find((a) => a.id === currentActionId)
                            ?.name,
                        });
                      } else if (k.id === "setter") {
                        const firstSetter = catalog?.setters[0];
                        updateEventBinding(ev.event, {
                          event: ev.event,
                          targetKind: "setter",
                          setterStateName: firstSetter?.stateName || "",
                          setterStoreName: firstSetter?.storeName,
                        });
                      } else if (k.id === "navigate") {
                        const firstPage = (catalog?.pages ||
                          appRouterEntries.filter((e) => e.kind === "page"))[0];
                        updateEventBinding(ev.event, {
                          event: ev.event,
                          targetKind: "navigate",
                          navigateTo: firstPage?.routeUrl || "/",
                        });
                      } else if (k.id === "overlay") {
                        const firstOverlay = catalog?.overlays[0];
                        updateEventBinding(ev.event, {
                          event: ev.event,
                          targetKind: "overlay",
                          overlayNodeId: firstOverlay?.id,
                        });
                      }
                    }}
                    className={`px-1.5 py-0.5 rounded text-[9px] font-medium cursor-pointer transition-colors ${
                      (isConfigured || existing) && activeTargetKind === k.id
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {k.label}
                  </button>
                ))}
              </div>
            </div>

            {activeTargetKind === "action" && (
              <Select
                value={currentActionId || NONE_VALUE}
                onValueChange={(nextVal) => {
                  if (nextVal === NONE_VALUE) {
                    updateEventBinding(ev.event, undefined);
                    return;
                  }
                  const act = allActions.find((a) => a.id === nextVal);
                  if (act) {
                    updateEventBinding(ev.event, {
                      event: ev.event,
                      targetKind: "action",
                      actionId: act.id,
                      actionName: act.name,
                    });
                  }
                }}
              >
                <SelectTrigger className="h-7 text-xs bg-background">
                  <SelectValue placeholder="None" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_VALUE} className="text-xs">
                    None
                  </SelectItem>
                  {allActions
                    .filter((a) => a.id.trim() !== "")
                    .map((a) => (
                      <SelectItem key={a.id} value={a.id} className="text-xs">
                        {a.name || a.event || a.id}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            )}

            {activeTargetKind === "setter" && (
              <Select
                value={
                  existing?.setterStateName
                    ? `${existing.setterStoreName || "local"}:${existing.setterStateName}`
                    : NONE_VALUE
                }
                onValueChange={(val) => {
                  if (val === NONE_VALUE) {
                    updateEventBinding(ev.event, undefined);
                    return;
                  }
                  const matched = catalog?.setters.find((s) => s.id === val);
                  if (matched) {
                    const dataOpt = catalog?.dataOptions.find(
                      (d) =>
                        d.stateName === matched.stateName &&
                        d.storeName === matched.storeName,
                    );
                    if (dataOpt && !dataOpt.alreadySubscribed) {
                      onEnsureStateSubscribed?.(dataOpt);
                    }
                    updateEventBinding(ev.event, {
                      event: ev.event,
                      targetKind: "setter",
                      setterStateName: matched.stateName,
                      setterStoreName: matched.storeName,
                    });
                  }
                }}
              >
                <SelectTrigger className="h-7 text-xs bg-background font-mono">
                  <SelectValue placeholder="Select state setter..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_VALUE} className="text-xs">
                    None
                  </SelectItem>
                  {(catalog?.setters || []).map((s) => (
                    <SelectItem key={s.id} value={s.id} className="text-xs font-mono">
                      {s.label}()
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            {activeTargetKind === "navigate" && (
              <Select
                value={existing?.navigateTo || NONE_VALUE}
                onValueChange={(val) => {
                  if (val === NONE_VALUE) {
                    updateEventBinding(ev.event, undefined);
                    return;
                  }
                  updateEventBinding(ev.event, {
                    event: ev.event,
                    targetKind: "navigate",
                    navigateTo: val,
                  });
                }}
              >
                <SelectTrigger className="h-7 text-xs bg-background font-mono">
                  <SelectValue placeholder="Select target page..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_VALUE} className="text-xs">
                    None
                  </SelectItem>
                  {(catalog?.pages ||
                    appRouterEntries.filter((e) => e.kind === "page")
                  ).map((p) => (
                    <SelectItem
                      key={p.node.id}
                      value={p.routeUrl}
                      className="text-xs font-mono"
                    >
                      {p.routeUrl}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            {activeTargetKind === "overlay" && (
              <Select
                value={existing?.overlayNodeId || NONE_VALUE}
                onValueChange={(val) => {
                  if (val === NONE_VALUE) {
                    updateEventBinding(ev.event, undefined);
                    return;
                  }
                  updateEventBinding(ev.event, {
                    event: ev.event,
                    targetKind: "overlay",
                    overlayNodeId: val,
                  });
                }}
              >
                <SelectTrigger className="h-7 text-xs bg-background">
                  <SelectValue placeholder="Select overlay..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_VALUE} className="text-xs">
                    None
                  </SelectItem>
                  {(catalog?.overlays || []).map((ov) => (
                    <SelectItem key={ov.id} value={ov.id} className="text-xs">
                      {ov.label} ({ov.componentType})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        );
      })}
    </div>
  );
}
