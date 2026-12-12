import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import {
  EMAIL_OUT_HANDLE,
  getEmailTemplateOutHandle,
} from "@workspace/canvas";
import { PipelineStepDraft } from "../types";
import { flattenAllPipelineSteps } from "../stepConstants";

export interface EnsureEmailTemplateConnectionParams {
  emailNodeId?: string;
  emailTemplateId?: string;
  serviceNodeId?: string;
  endpointId?: string;
  consumedEventId?: string;
  targetHandle?: string;
}

export interface CleanupEmailTemplateConnectionParams {
  emailNodeId?: string;
  emailTemplateId?: string;
  serviceNodeId?: string;
  endpointId?: string;
  consumedEventId?: string;
  targetHandle?: string;
  remainingSteps: PipelineStepDraft[];
}

function getServiceTargetHandle(
  endpointId?: string,
  consumedEventId?: string,
): string | null {
  if (endpointId) return `endpoint-in-${endpointId}`;
  if (consumedEventId) return `consumedEvents-in-${consumedEventId}`;
  return null;
}

/**
 * Ensures a canvas edge connects the Email node's template handle
 * (`email-out-template-<templateId>` or `email-out`) to the invoking
 * Service endpoint or consumed event.
 */
export function ensureEmailTemplateConnection({
  emailNodeId,
  emailTemplateId,
  serviceNodeId,
  endpointId,
  consumedEventId,
  targetHandle: explicitTargetHandle,
}: EnsureEmailTemplateConnectionParams): void {
  if (!emailNodeId || !serviceNodeId) return;
  const targetHandle = explicitTargetHandle || getServiceTargetHandle(endpointId, consumedEventId);
  if (!targetHandle) return;

  const store = useBackendCanvasStore.getState();
  const emailNode = store.nodes.find(
    (n) => n.id === emailNodeId && n.type === "email",
  );
  const serviceNode = store.nodes.find((n) => n.id === serviceNodeId);
  if (!emailNode || !serviceNode) return;

  const sourceHandle = emailTemplateId
    ? getEmailTemplateOutHandle(emailTemplateId)
    : EMAIL_OUT_HANDLE;

  const matchedTemplate = emailTemplateId
    ? emailNode.data?.templates?.find((t) => t.id === emailTemplateId)
    : undefined;

  const alreadyExists = store.edges.some(
    (e) =>
      e.source === emailNode.id &&
      e.target === serviceNode.id &&
      e.sourceHandle === sourceHandle &&
      e.targetHandle === targetHandle,
  );
  if (alreadyExists) return;

  store.addEdge({
    id: `edge-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    source: emailNode.id,
    target: serviceNode.id,
    sourceHandle,
    targetHandle,
    type: "connection",
    data: matchedTemplate
      ? {
          emailTemplateId: matchedTemplate.id,
          emailTemplateName: matchedTemplate.name,
        }
      : undefined,
  });
}

/**
 * Removes the canvas edge between an Email template handle and the Service
 * endpoint/event if no remaining pipeline step still invokes that template.
 */
export function cleanupEmailTemplateConnection({
  emailNodeId,
  emailTemplateId,
  serviceNodeId,
  endpointId,
  consumedEventId,
  targetHandle: explicitTargetHandle,
  remainingSteps,
}: CleanupEmailTemplateConnectionParams): void {
  if (!emailNodeId || !serviceNodeId) return;
  const targetHandle = explicitTargetHandle || getServiceTargetHandle(endpointId, consumedEventId);
  if (!targetHandle) return;

  const flatRemaining = flattenAllPipelineSteps(remainingSteps);
  const stillReferenced = flatRemaining.some(
    (s) =>
      s.type === "email_send" &&
      (s.emailNodeId === emailNodeId || s.databaseId === emailNodeId) &&
      (emailTemplateId ? s.emailTemplateId === emailTemplateId : !s.emailTemplateId),
  );
  if (stillReferenced) return;

  const sourceHandle = emailTemplateId
    ? getEmailTemplateOutHandle(emailTemplateId)
    : EMAIL_OUT_HANDLE;

  const store = useBackendCanvasStore.getState();
  const edgesToDelete = store.edges.filter(
    (e) =>
      e.source === emailNodeId &&
      e.target === serviceNodeId &&
      e.sourceHandle === sourceHandle &&
      e.targetHandle === targetHandle,
  );
  edgesToDelete.forEach((e) => store.deleteEdge(e.id));
}
