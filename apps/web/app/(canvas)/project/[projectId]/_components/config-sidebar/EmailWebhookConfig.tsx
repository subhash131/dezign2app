import React, { useMemo } from "react";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { LocalInput } from "../backend-nodes/graph-nodes/common/LocalInput";
import { Label } from "@workspace/ui/components/label";
import { cn } from "@workspace/ui/lib/utils";
import {
  getEmailWebhookOutHandle,
  getResendWebhookInputFields,
  RESEND_WEBHOOK_EVENT_OPTIONS,
  type AnyMessagingResource,
  type EmailWebhookHandlerConfig,
  type PipelineStep,
} from "@workspace/canvas";
import { Braces, Check, Webhook } from "lucide-react";
import { PipelineStepEditor } from "./pipeline-step-editor/PipelineStepEditor";
import type { PipelineStepDraft } from "./pipeline-step-editor/types";

export const EmailWebhookConfig = ({
  id,
  nodeId,
}: {
  id: string;
  nodeId: string;
}) => {
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const edges = useBackendCanvasStore((s) => s.edges);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const updateEdge = useBackendCanvasStore((s) => s.updateEdge);

  const emailNode = useMemo(
    () => nodes.find((n) => n.id === nodeId),
    [nodes, nodeId],
  );
  const handlers: EmailWebhookHandlerConfig[] = useMemo(
    () => emailNode?.data?.webhookHandlers || [],
    [emailNode?.data?.webhookHandlers],
  );
  const handler = useMemo(
    () => handlers.find((h) => h.id === id),
    [handlers, id],
  );

  const assignedToOthers = useMemo(() => {
    const set = new Set<string>();
    for (const h of handlers) {
      if (h.id !== id) {
        h.events.forEach((evt) => set.add(evt));
      }
    }
    return set;
  }, [handlers, id]);

  const inputFields = useMemo(
    () => getResendWebhookInputFields(handler?.events || []),
    [handler?.events],
  );

  const syntheticWebhookResource = useMemo<AnyMessagingResource | undefined>(() => {
    if (!handler) return undefined;
    return {
      id: handler.id,
      name: handler.name || handler.events.join(", ") || "emailWebhook",
      type: "event",
      payloadSchema: {
        mode: "structured",
        fields: inputFields.map((f) => ({
          name: f.name,
          type: f.type,
          required: f.required !== false,
          description: f.description,
        })),
      },
      pipelineSteps: handler.pipelineSteps || [],
    };
  }, [handler, inputFields]);

  if (!handler || !emailNode) {
    return (
      <div className="p-4 text-xs text-muted-foreground">
        Email webhook handler not found.
      </div>
    );
  }

  const updateHandler = (patch: Partial<EmailWebhookHandlerConfig>) => {
    const nextHandlers = handlers.map((h) =>
      h.id === id ? { ...h, ...patch } : h,
    );
    const unionEvents = Array.from(
      new Set([
        ...(emailNode.data?.capabilities?.receiving !== false ? ["email.received"] : []),
        ...nextHandlers.flatMap((h) => h.events),
      ]),
    );
    updateNode(nodeId, {
      data: {
        ...emailNode.data,
        webhookHandlers: nextHandlers,
        webhookEvents: unionEvents.length > 0 ? unionEvents : emailNode.data?.webhookEvents,
      },
    });

    if (patch.events || patch.name !== undefined) {
      const nextName = patch.name !== undefined ? patch.name : handler.name;
      const nextEvents = patch.events || handler.events;
      const labelText = nextName?.trim() || nextEvents.join(", ");
      const handleId = getEmailWebhookOutHandle(id);
      edges
        .filter((e) => e.source === nodeId && e.sourceHandle === handleId)
        .forEach((e) => {
          updateEdge(e.id, {
            label: labelText,
            data: {
              ...(e.data || {}),
              label: labelText,
              emailWebhookHandlerId: id,
              emailWebhookEvent: nextEvents[0],
              emailWebhookEvents: nextEvents,
            },
          });
        });
    }
  };

  const toggleEvent = (evt: string) => {
    if (assignedToOthers.has(evt)) return;
    const isSelected = handler.events.includes(evt);
    if (isSelected && handler.events.length <= 1) return;
    const nextEvents = isSelected
      ? handler.events.filter((e) => e !== evt)
      : [...handler.events, evt];
    updateHandler({ events: nextEvents });
  };

  const titleText =
    handler.name?.trim() || handler.events.join(", ") || "Email Webhook";

  return (
    <div className="flex flex-col gap-6 mt-4 pb-12 text-foreground">
      {/* Header */}
      <div className="flex flex-col gap-2 border-b border-border/50 pb-4">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[10px] font-mono font-bold px-2 py-0.5 bg-amber-500/15 text-amber-600 dark:text-amber-400 rounded border border-amber-500/30 shadow-sm flex items-center gap-1 shrink-0">
            <Webhook className="w-3.5 h-3.5" /> EMAIL WEBHOOK
          </span>
          <span className="text-base font-semibold font-mono tracking-tight truncate">
            {titleText}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          Configure what runs when Resend delivers{" "}
          <span className="font-mono text-foreground/80">
            {handler.events.join(", ")}
          </span>{" "}
          to <code className="font-mono">/api/webhooks/resend</code>.
        </p>
      </div>

      {/* Handler Name */}
      <div className="flex flex-col gap-1.5">
        <Label className="text-xs font-semibold">Handler Name (Optional)</Label>
        <LocalInput
          debounceMs={600}
          className="h-8 text-xs font-mono"
          placeholder={handler.events.join(", ") || "handleBounce"}
          value={handler.name || ""}
          onChange={(e) => updateHandler({ name: e.target.value })}
        />
      </div>

      {/* Triggered Events (Multi-select excluding events owned by other groups) */}
      <div className="flex flex-col gap-2">
        <Label className="text-xs font-semibold">
          Subscribed Webhook Events ({handler.events.length})
        </Label>
        <div className="flex flex-wrap gap-1.5">
          {RESEND_WEBHOOK_EVENT_OPTIONS.map((evt) => {
            const isSelected = handler.events.includes(evt);
            const isOwnedElsewhere = assignedToOthers.has(evt);
            return (
              <button
                key={evt}
                type="button"
                disabled={isOwnedElsewhere}
                onClick={() => toggleEvent(evt)}
                className={cn(
                  "inline-flex items-center gap-1 px-2 py-1 rounded text-[10.5px] font-mono border transition-colors",
                  isOwnedElsewhere
                    ? "bg-muted/20 text-muted-foreground/40 border-border/30 cursor-not-allowed line-through"
                    : isSelected
                      ? "bg-amber-500/20 text-amber-600 dark:text-amber-300 border-amber-500/40 cursor-pointer"
                      : "bg-muted/30 text-muted-foreground border-border/50 hover:bg-muted/60 hover:text-foreground cursor-pointer",
                )}
                title={
                  isOwnedElsewhere
                    ? `${evt} is already handled by another webhook group`
                    : `Toggle ${evt}`
                }
              >
                {isSelected && <Check size={10} />}
                {evt}
              </button>
            );
          })}
        </div>
      </div>

      {/* Webhook Inputs (payload) */}
      <div className="flex flex-col gap-2.5 p-3 rounded-lg border border-border/50 bg-muted/15">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs font-semibold flex items-center gap-1.5">
            <Braces className="w-3.5 h-3.5 text-amber-500" /> Webhook Inputs (
            <code className="font-mono text-[11px]">payload</code>)
          </Label>
          <span className="text-[10px] font-mono text-muted-foreground">
            {inputFields.length} fields
          </span>
        </div>

        <div className="flex flex-col divide-y divide-border/40 rounded-md border border-border/40 bg-background/60 overflow-hidden">
          {inputFields.map((field) => (
            <div
              key={field.name}
              className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <code className="font-mono font-medium text-foreground">
                    {field.name}
                  </code>
                  {field.required && (
                    <span className="text-[9px] font-mono text-amber-600 dark:text-amber-400">
                      req
                    </span>
                  )}
                </div>
                <p className="text-[10px] text-muted-foreground truncate">
                  {field.description}
                </p>
              </div>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-muted text-muted-foreground shrink-0">
                {field.type}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Pipeline Steps */}
      <div className="flex flex-col gap-2 border-t border-border/50 pt-4">
        <div className="flex flex-col gap-0.5">
          <Label className="text-xs font-semibold">
            Webhook Execution Pipeline
          </Label>
          <p className="text-[10.5px] text-muted-foreground">
            Steps run after Svix verification when any selected webhook fires. Map{" "}
            <code className="font-mono">Event Payload (payload)</code> fields above into database writes, conditions, emails, or custom code.
          </p>
        </div>

        <PipelineStepEditor
          steps={(handler.pipelineSteps || []) as PipelineStepDraft[]}
          onChange={(nextSteps) =>
            updateHandler({ pipelineSteps: nextSteps as PipelineStep[] })
          }
          consumedEvent={syntheticWebhookResource}
          allNodes={nodes}
          allEdges={edges}
          droppableId={`email-webhook-${handler.id}`}
        />
      </div>
    </div>
  );
};
