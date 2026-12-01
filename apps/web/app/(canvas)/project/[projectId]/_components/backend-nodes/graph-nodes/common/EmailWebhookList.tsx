import React, { useState } from "react";
import { Handle, Position } from "@xyflow/react";
import { Check, Pencil, Plus, Settings, Trash, Webhook, X } from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { cn } from "@workspace/ui/lib/utils";
import {
  CANVAS_ROW_HANDLE_CLASS,
  CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
  getEmailWebhookOutHandle,
  RESEND_WEBHOOK_EVENT_OPTIONS,
  type EmailWebhookHandlerConfig,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { generateId } from "./utils";

interface WebhookMultiSelectPickerProps {
  availableEvents: string[];
  initialSelected?: string[];
  confirmLabel: string;
  onConfirm: (events: string[]) => void;
  onCancel: () => void;
}

const WebhookMultiSelectPicker = ({
  availableEvents,
  initialSelected = [],
  confirmLabel,
  onConfirm,
  onCancel,
}: WebhookMultiSelectPickerProps) => {
  const [selected, setSelected] = useState<string[]>(initialSelected);

  const toggleEvent = (evt: string) => {
    setSelected((prev) =>
      prev.includes(evt) ? prev.filter((item) => item !== evt) : [...prev, evt],
    );
  };

  return (
    <div
      className="px-3 py-2 border-b bg-background/80 flex flex-col gap-2 nodrag"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-medium text-muted-foreground">
          Select webhooks ({availableEvents.length} available)
        </span>
        <button
          type="button"
          onClick={onCancel}
          className="text-muted-foreground hover:text-foreground cursor-pointer"
          title="Cancel"
        >
          <X size={12} />
        </button>
      </div>

      {availableEvents.length === 0 ? (
        <div className="text-[10.5px] text-muted-foreground italic py-1">
          All webhook events are already assigned.
        </div>
      ) : (
        <div className="flex flex-wrap gap-1">
          {availableEvents.map((evt) => {
            const isChecked = selected.includes(evt);
            return (
              <button
                key={evt}
                type="button"
                onClick={() => toggleEvent(evt)}
                className={cn(
                  "inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono border transition-colors cursor-pointer",
                  isChecked
                    ? "bg-amber-500/20 text-amber-600 dark:text-amber-300 border-amber-500/40"
                    : "bg-muted/30 text-muted-foreground border-border/50 hover:bg-muted/60 hover:text-foreground",
                )}
              >
                <span
                  className={cn(
                    "w-2.5 h-2.5 rounded-[2px] border flex items-center justify-center",
                    isChecked
                      ? "bg-amber-500 border-amber-500 text-white"
                      : "border-muted-foreground/50",
                  )}
                >
                  {isChecked && <Check size={8} strokeWidth={3} />}
                </span>
                {evt}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex items-center justify-end gap-1.5 pt-0.5">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-6 px-2 text-[10.5px]"
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={selected.length === 0}
          className="h-6 px-2.5 text-[10.5px]"
          onClick={() => onConfirm(selected)}
        >
          {confirmLabel} ({selected.length})
        </Button>
      </div>
    </div>
  );
};

interface EmailWebhookRowProps {
  nodeId: string;
  handler: EmailWebhookHandlerConfig;
  availableForEdit: string[];
  isEditing: boolean;
  onConfigure: () => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSaveEdit: (events: string[]) => void;
  onRemove: () => void;
}

const EmailWebhookRow = ({
  nodeId,
  handler,
  availableForEdit,
  isEditing,
  onConfigure,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onRemove,
}: EmailWebhookRowProps) => {
  const edges = useBackendCanvasStore((s) => s.edges);
  const handleId = getEmailWebhookOutHandle(handler.id);
  const isWired = edges.some(
    (e) =>
      (e.source === nodeId && e.sourceHandle === handleId) ||
      (e.target === nodeId && e.targetHandle === handleId),
  );
  const stepCount = handler.pipelineSteps?.length || 0;

  return (
    <div className="flex flex-col border-b last:border-b-0 text-xs relative group/row hover:bg-secondary/20 nodrag">
      <Handle
        type="source"
        position={Position.Right}
        id={handleId}
        className={cn(
          CANVAS_ROW_HANDLE_CLASS,
          CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
          "border-2 border-background transition-all hover:scale-125",
          isWired && "!bg-amber-500",
        )}
        style={{ top: "14px" }}
        title={`Handle [${handler.events.join(", ")}] -> Wire to any Endpoint, Worker, Queue, or Agent`}
      />

      {isEditing ? (
        <WebhookMultiSelectPicker
          availableEvents={availableForEdit}
          initialSelected={handler.events}
          confirmLabel="Save"
          onConfirm={onSaveEdit}
          onCancel={onCancelEdit}
        />
      ) : (
        <div className="px-3 py-1.5 pr-6 flex items-start justify-between gap-2">
          <div
            className="flex items-start gap-1.5 min-w-0 flex-1 cursor-pointer"
            onClick={(e) => {
              e.stopPropagation();
              onConfigure();
            }}
            title="Click or use gear to configure webhook inputs & pipeline steps"
          >
            <Webhook className="w-3 h-3 text-amber-500 shrink-0 mt-0.5" />
            <div className="flex flex-wrap items-center gap-1 min-w-0">
              {handler.events.map((evt) => (
                <span
                  key={evt}
                  className="text-[10px] font-mono px-1.5 py-0 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20"
                >
                  {evt}
                </span>
              ))}
              {stepCount > 0 && (
                <span className="text-[9px] font-mono px-1 rounded bg-primary/10 text-primary border border-primary/20">
                  {stepCount} step{stepCount === 1 ? "" : "s"}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onStartEdit();
              }}
              className="p-0.5 rounded opacity-0 group-hover/row:opacity-100 text-muted-foreground hover:text-foreground transition-all cursor-pointer"
              title="Edit webhook events in this group"
            >
              <Pencil size={11} />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onConfigure();
              }}
              className="p-0.5 rounded text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              title="Configure webhook inputs & pipeline"
            >
              <Settings size={11} />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRemove();
              }}
              className="p-0.5 rounded opacity-0 group-hover/row:opacity-100 text-muted-foreground hover:text-destructive transition-all cursor-pointer"
              title="Remove webhook group"
            >
              <Trash size={11} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const EmailWebhookList = ({
  nodeId,
  title = "Email Webhooks",
}: {
  nodeId: string;
  title?: string;
}) => {
  const node = useBackendCanvasStore((s) =>
    s.nodes.find((n) => n.id === nodeId),
  );
  const edges = useBackendCanvasStore((s) => s.edges);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const updateEdge = useBackendCanvasStore((s) => s.updateEdge);
  const deleteEdge = useBackendCanvasStore((s) => s.deleteEdge);
  const setActiveConfigItem = useBackendCanvasStore(
    (s) => s.setActiveConfigItem,
  );

  const [isAdding, setIsAdding] = useState(false);
  const [editingHandlerId, setEditingHandlerId] = useState<string | null>(null);

  const webhookHandlers: EmailWebhookHandlerConfig[] =
    node?.data?.webhookHandlers || [];

  const assignedEvents = new Set(webhookHandlers.flatMap((h) => h.events));
  const unassignedEvents = RESEND_WEBHOOK_EVENT_OPTIONS.filter(
    (evt) => !assignedEvents.has(evt),
  );

  const syncHandlers = (nextHandlers: EmailWebhookHandlerConfig[]) => {
    if (!node) return;
    const unionEvents = Array.from(
      new Set([
        ...(node.data?.capabilities?.receiving !== false ? ["email.received"] : []),
        ...nextHandlers.flatMap((h) => h.events),
      ]),
    );
    updateNode(nodeId, {
      data: {
        ...node.data,
        webhookHandlers: nextHandlers,
        webhookEvents: unionEvents.length > 0 ? unionEvents : node.data?.webhookEvents,
      },
    });
  };

  const handleCreateGroup = (events: string[]) => {
    if (events.length === 0) return;
    const newHandler: EmailWebhookHandlerConfig = {
      id: `wh-${generateId()}`,
      events,
    };
    syncHandlers([...webhookHandlers, newHandler]);
    setIsAdding(false);
  };

  const handleUpdateGroup = (handlerId: string, events: string[]) => {
    if (events.length === 0) {
      handleRemoveGroup(handlerId);
      return;
    }
    const nextHandlers = webhookHandlers.map((h) =>
      h.id === handlerId ? { ...h, events } : h,
    );
    syncHandlers(nextHandlers);

    const handleId = getEmailWebhookOutHandle(handlerId);
    edges
      .filter((e) => e.source === nodeId && e.sourceHandle === handleId)
      .forEach((e) => {
        const nextData = { ...(e.data || {}) };
        delete nextData.label;
        updateEdge(e.id, {
          label: undefined,
          data: {
            ...nextData,
            emailWebhookHandlerId: handlerId,
            emailWebhookEvent: events[0],
            emailWebhookEvents: events,
          },
        });
      });

    setEditingHandlerId(null);
  };

  const handleRemoveGroup = (handlerId: string) => {
    const handleId = getEmailWebhookOutHandle(handlerId);
    edges
      .filter((e) => e.source === nodeId && e.sourceHandle === handleId)
      .forEach((e) => deleteEdge(e.id));
    syncHandlers(webhookHandlers.filter((h) => h.id !== handlerId));
    if (editingHandlerId === handlerId) {
      setEditingHandlerId(null);
    }
  };

  return (
    <>
      <div className="px-3 py-1 bg-secondary/40 border-t border-b text-[10px] font-bold text-muted-foreground uppercase tracking-wider flex justify-between items-center group nodrag">
        <span>{title}</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={unassignedEvents.length === 0}
            onClick={(e) => {
              e.stopPropagation();
              setEditingHandlerId(null);
              setIsAdding((prev) => !prev);
            }}
            className={cn(
              "p-0.5 rounded transition-colors",
              unassignedEvents.length === 0
                ? "text-muted-foreground/30 cursor-not-allowed"
                : "text-muted-foreground hover:text-foreground hover:bg-secondary cursor-pointer",
            )}
            title={
              unassignedEvents.length === 0
                ? "All webhook events are already assigned"
                : "Add webhook listener group"
            }
          >
            <Plus size={12} />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setActiveConfigItem({ type: "email", id: nodeId, nodeId });
            }}
            className="opacity-0 group-hover:opacity-100 cursor-pointer text-muted-foreground hover:text-foreground transition-all"
            title="Configure Email Webhooks"
          >
            <Settings size={11} />
          </button>
        </div>
      </div>

      {isAdding && (
        <WebhookMultiSelectPicker
          availableEvents={unassignedEvents}
          confirmLabel="Add"
          onConfirm={handleCreateGroup}
          onCancel={() => setIsAdding(false)}
        />
      )}

      <div className="flex flex-col">
        {webhookHandlers.length === 0 && !isAdding ? (
          <div className="px-3 py-2 text-[11px] text-muted-foreground/70 italic">
            No webhook handlers. Click + to select events.
          </div>
        ) : (
          webhookHandlers.map((handler) => {
            const assignedToOthers = new Set(
              webhookHandlers
                .filter((h) => h.id !== handler.id)
                .flatMap((h) => h.events),
            );
            const availableForEdit = RESEND_WEBHOOK_EVENT_OPTIONS.filter(
              (evt) => !assignedToOthers.has(evt),
            );
            return (
              <EmailWebhookRow
                key={handler.id}
                nodeId={nodeId}
                handler={handler}
                availableForEdit={availableForEdit}
                isEditing={editingHandlerId === handler.id}
                onConfigure={() =>
                  setActiveConfigItem({
                    type: "emailWebhook",
                    id: handler.id,
                    nodeId,
                  })
                }
                onStartEdit={() => {
                  setIsAdding(false);
                  setEditingHandlerId(handler.id);
                }}
                onCancelEdit={() => setEditingHandlerId(null)}
                onSaveEdit={(events) => handleUpdateGroup(handler.id, events)}
                onRemove={() => handleRemoveGroup(handler.id)}
              />
            );
          })
        )}
      </div>
    </>
  );
};
