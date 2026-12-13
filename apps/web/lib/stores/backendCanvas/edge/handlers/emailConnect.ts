import {
  buildEmailTemplateSendStep,
  parseEmailTemplateOutHandle,
  type EmailTemplateConfig,
} from "@workspace/canvas";
import { PipelineStep } from "@workspace/canvas/types";
import { toast } from "sonner";
import { ConnectionContext } from "../types";
import {
  appendStepToWebSocketListener,
  insertStepBeforeReturnResponse,
  resolveServiceInvokerTarget,
  resolveWebSocketListenerTarget,
} from "./invokerTargetUtils";

/**
 * Handles connections originating from an Email node's template handle
 * (`email-out-template-<templateId>`) to the invoking target node/step:
 * - Service / Serverless / Worker endpoint (`endpoint-in-*`): auto-adds an `email_send` PipelineStep
 * - Service consumed event (`consumedEvents-in-*`): auto-adds an `email_send` PipelineStep
 * - LangGraph / WebPage: annotates edge metadata with `emailTemplateId` & `emailTemplateName`
 */
export function handleEmailTemplateConnect({
  set,
  get,
  connection,
  sourceNode,
  targetNode,
  newEdge,
}: ConnectionContext): boolean {
  const isSourceEmail = sourceNode.type === "email";
  const isTargetEmail = targetNode.type === "email";
  if (!isSourceEmail && !isTargetEmail) {
    return false;
  }

  const emailNode = isSourceEmail ? sourceNode : targetNode;
  const invokerNode = isSourceEmail ? targetNode : sourceNode;
  const emailHandle = isSourceEmail
    ? connection.sourceHandle
    : connection.targetHandle;
  const invokerHandle = isSourceEmail
    ? connection.targetHandle
    : connection.sourceHandle;

  const templateId = parseEmailTemplateOutHandle(emailHandle);
  if (!templateId) {
    return false;
  }

  const templates: EmailTemplateConfig[] = emailNode.data?.templates || [];
  const template =
    templates.find((t) => t.id === templateId) || templates[0];

  // Annotate edge with template metadata so users & inspectors see which template is wired
  if (template) {
    set((state) => ({
      edges: state.edges.map((e) =>
        e.id === newEdge.id
          ? {
              ...e,
              data: {
                ...e.data,
                emailTemplateId: template.id,
                emailTemplateName: template.name,
              },
            }
          : e,
      ),
    }));
  }

  const isServiceInvoker =
    invokerNode.type === "service" ||
    invokerNode.type === "serverless" ||
    invokerNode.type === "worker" ||
    invokerNode.type === "websocket";

  if (!isServiceInvoker) {
    if (template) {
      toast.success(
        `Linked email template "${template.name}" to ${invokerNode.data?.label || invokerNode.type}`,
      );
    }
    return false;
  }

  const wsTarget =
    invokerNode.type === "websocket"
      ? resolveWebSocketListenerTarget(invokerNode, invokerHandle)
      : null;

  if (invokerNode.type === "websocket") {
    if (!wsTarget) return false;
  }

  // Resolve target endpoint or consumed event on invoker service
  const { endpointId, consumedEventId } =
    invokerNode.type === "websocket"
      ? { endpointId: null, consumedEventId: null }
      : resolveServiceInvokerTarget(invokerNode.id, invokerHandle, get());

  const buildNextPipelineSteps = (existingSteps: PipelineStep[]): PipelineStep[] | null => {
    const alreadyExists = existingSteps.some(
      (s) =>
        s.type === "email_send" &&
        (s.emailNodeId === emailNode.id || s.databaseId === emailNode.id) &&
        (!template || s.emailTemplateId === template.id),
    );
    if (alreadyExists) return null;

    const newStep: PipelineStep = buildEmailTemplateSendStep({
      stepId: `step-email-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      emailNodeId: emailNode.id,
      template,
      existingOutputVariables: existingSteps
        .map((s) => s.outputVariable)
        .filter((v): v is string => Boolean(v)),
    });

    return insertStepBeforeReturnResponse(existingSteps, newStep);
  };

  if (wsTarget) {
    const existingSteps = wsTarget.listener.pipelineSteps ?? [];
    const nextSteps = buildNextPipelineSteps(existingSteps);
    if (nextSteps) {
      const addedStep = nextSteps[nextSteps.length - 1];
      if (addedStep) {
        appendStepToWebSocketListener(
          invokerNode,
          wsTarget.listenerId,
          wsTarget.isClient,
          addedStep,
          get().updateNode,
        );
        toast.success(
          `Added "Send ${template?.name || "Email"}" step to WebSocket listener "${wsTarget.listener.name || "listener"}"`,
        );
      }
    }
  } else if (endpointId) {
    const endpoint = get().endpoints.find((e) => e.id === endpointId);
    if (!endpoint) return false;
    const nextSteps = buildNextPipelineSteps(endpoint.pipelineSteps ?? []);
    if (nextSteps) {
      get().updateEndpoint(endpointId, { pipelineSteps: nextSteps });
      toast.success(
        `Added "Send ${template?.name || "Email"}" step to ${endpoint.name || endpoint.type || "endpoint"}`,
      );
    }
  } else if (consumedEventId) {
    const event = (get().events || []).find((e) => e.id === consumedEventId);
    if (!event) return false;
    const nextSteps = buildNextPipelineSteps(event.pipelineSteps ?? []);
    if (nextSteps) {
      get().updateEvent(consumedEventId, { pipelineSteps: nextSteps });
      toast.success(
        `Added "Send ${template?.name || "Email"}" step to event "${event.name || consumedEventId}"`,
      );
    }
  }

  return false;
}
