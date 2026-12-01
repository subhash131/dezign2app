import {
  buildEmailTemplateSendStep,
  parseEmailTemplateOutHandle,
  type EmailTemplateConfig,
} from "@workspace/canvas";
import { PipelineStep } from "@workspace/canvas/types";
import { toast } from "sonner";
import { ConnectionContext } from "../types";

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
                label: template.name,
              },
            }
          : e,
      ),
    }));
  }

  const isServiceInvoker =
    invokerNode.type === "service" ||
    invokerNode.type === "serverless" ||
    invokerNode.type === "worker";

  if (!isServiceInvoker) {
    if (template) {
      toast.success(
        `Linked email template "${template.name}" to ${invokerNode.data?.label || invokerNode.type}`,
      );
    }
    return false;
  }

  // Resolve target endpoint or consumed event on invoker service
  let endpointId: string | null = null;
  let consumedEventId: string | null = null;

  if (invokerHandle) {
    const epMatch = invokerHandle.match(
      /^(?:routeEndpoints|endpoints|endpoint)-(?:in|out)-(.+)$/,
    );
    const evMatch = invokerHandle.match(/^consumedEvents-(?:in|out)-(.+)$/);
    if (epMatch?.[1]) {
      endpointId = epMatch[1];
    } else if (evMatch?.[1]) {
      consumedEventId = evMatch[1];
    } else {
      const matchedEp = get().endpoints.find(
        (e) => e.nodeId === invokerNode.id && e.id === invokerHandle,
      );
      if (matchedEp) {
        endpointId = matchedEp.id;
      } else {
        const matchedEv = (get().events || []).find(
          (e) => e.nodeId === invokerNode.id && e.id === invokerHandle,
        );
        if (matchedEv) {
          consumedEventId = matchedEv.id;
        }
      }
    }
  }

  if (!endpointId && !consumedEventId) {
    const firstEp = get().endpoints.find((e) => e.nodeId === invokerNode.id);
    if (firstEp) {
      endpointId = firstEp.id;
    }
  }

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

    const returnIdx = existingSteps.findIndex((s) => s.type === "return_response");
    return returnIdx !== -1
      ? [
          ...existingSteps.slice(0, returnIdx),
          newStep,
          ...existingSteps.slice(returnIdx),
        ]
      : [...existingSteps, newStep];
  };

  if (endpointId) {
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
