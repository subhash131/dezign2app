import React, { useState } from "react";
import { Handle, Position } from "@xyflow/react";
import { Pencil, Plus, Settings, Trash, Webhook } from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";
import {
  CANVAS_ROW_HANDLE_CLASS,
  CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
  CREEM_WEBHOOK_EVENT_OPTIONS,
  getPaymentsWebhookOutHandle,
  type PaymentsWebhookHandlerConfig,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { generateId } from "./utils";
import { WebhookMultiSelectPicker } from "./WebhookMultiSelectPicker";

interface PaymentsWebhookRowProps {
  nodeId: string;
  handler: PaymentsWebhookHandlerConfig;
  availableForEdit: string[];
  isEditing: boolean;
  onConfigure: () => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSaveEdit: (events: string[]) => void;
  onRemove: () => void;
}

const PaymentsWebhookRow = ({
  nodeId,
  handler,
  availableForEdit,
  isEditing,
  onConfigure,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onRemove,
}: PaymentsWebhookRowProps) => {
  const edges = useBackendCanvasStore((s) => s.edges);
  const handleId = getPaymentsWebhookOutHandle(handler.id);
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

/**
 * Node-embedded list of Creem webhook event listener groups on PaymentsNode,
 * mirroring EmailWebhookList on EmailNode.
 */
export const PaymentsWebhookList = ({
  nodeId,
  title = "Webhooks",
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

  const webhookHandlers: PaymentsWebhookHandlerConfig[] =
    node?.data?.webhookHandlers || [];

  const assignedEvents = new Set(webhookHandlers.flatMap((h) => h.events));
  const unassignedEvents = CREEM_WEBHOOK_EVENT_OPTIONS.filter(
    (evt) => !assignedEvents.has(evt),
  );

  const syncHandlers = (nextHandlers: PaymentsWebhookHandlerConfig[]) => {
    if (!node) return;
    const unionEvents = Array.from(
      new Set(nextHandlers.flatMap((h) => h.events)),
    );
    updateNode(nodeId, {
      data: {
        ...node.data,
        webhookHandlers: nextHandlers,
        webhookEvents:
          unionEvents.length > 0 ? unionEvents : node.data?.webhookEvents,
      },
    });
  };

  const handleCreateGroup = (events: string[]) => {
    if (events.length === 0) return;
    const newHandler: PaymentsWebhookHandlerConfig = {
      id: `pwh-${generateId()}`,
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

    const handleId = getPaymentsWebhookOutHandle(handlerId);
    edges
      .filter((e) => e.source === nodeId && e.sourceHandle === handleId)
      .forEach((e) => {
        const nextData = { ...(e.data || {}) };
        delete nextData.label;
        updateEdge(e.id, {
          data: {
            ...nextData,
            paymentsWebhookHandlerId: handlerId,
            paymentsWebhookEvent: events[0],
            paymentsWebhookEvents: events,
          },
        });
      });

    setEditingHandlerId(null);
  };

  const handleRemoveGroup = (handlerId: string) => {
    const handleId = getPaymentsWebhookOutHandle(handlerId);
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
              setActiveConfigItem({ type: "payments", id: nodeId, nodeId });
            }}
            className="opacity-0 group-hover:opacity-100 cursor-pointer text-muted-foreground hover:text-foreground transition-all"
            title="Configure Payments & Webhooks"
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
            const availableForEdit = CREEM_WEBHOOK_EVENT_OPTIONS.filter(
              (evt) => !assignedToOthers.has(evt),
            );
            return (
              <PaymentsWebhookRow
                key={handler.id}
                nodeId={nodeId}
                handler={handler}
                availableForEdit={availableForEdit}
                isEditing={editingHandlerId === handler.id}
                onConfigure={() =>
                  setActiveConfigItem({
                    type: "paymentsWebhook",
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
