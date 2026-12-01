import { describe, it, expect, beforeEach } from "vitest";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { BackendNode } from "@/types/canvas";
import type { EndpointWithNode } from "@workspace/canvas";
import { createDefaultStepDraft } from "../pipelineStepFactory";
import {
  handleStepUpdateCanvasEffects,
  handleStepDeleteCanvasEffects,
} from "../pipelineStepCanvasCleanup";

describe("pipeline-step-editor: Email Template Step & Canvas Edge Sync", () => {
  const emailNodeId = "email-1";
  const serviceNodeId = "service-users";
  const endpointId = "ep-signup";

  const emailNode: BackendNode = {
    id: emailNodeId,
    type: "email",
    position: { x: 80, y: 120 },
    fractionalIndex: "a0",
    data: {
      label: "Email",
      provider: "resend",
      templates: [
        {
          id: "tpl-welcome",
          name: "welcome",
          subject: "Welcome to {{appName}}",
          mode: "html",
          html: "<h1>Hi {{name}}</h1>",
          variables: [
            { name: "appName", type: "string", required: true, defaultValue: "Acme" },
            { name: "name", type: "string", required: true },
          ],
        },
        {
          id: "tpl-receipt",
          name: "receipt",
          subject: "Receipt #{{orderId}}",
          mode: "html",
          html: "<p>Paid {{amount}}</p>",
          variables: [
            { name: "orderId", type: "string", required: true },
            { name: "amount", type: "number", required: true },
          ],
        },
      ],
    },
  };

  const serviceNode: BackendNode = {
    id: serviceNodeId,
    type: "service",
    position: { x: 480, y: 120 },
    fractionalIndex: "a1",
    data: { label: "Users" },
  };

  const endpoint: EndpointWithNode = {
    id: endpointId,
    nodeId: serviceNodeId,
    name: "/signup",
    type: "POST",
    pipelineSteps: [],
  };

  beforeEach(() => {
    useBackendCanvasStore.getState().reset("proj-email-step-test");
    useBackendCanvasStore
      .getState()
      .setNodesAndEdges(
        [emailNode, serviceNode],
        [],
        [endpoint],
        [],
        [],
        "proj-email-step-test",
      );
  });

  it("creates email_send draft with template variables and draws template -> endpoint edge", () => {
    const draft = createDefaultStepDraft({
      type: "email_send",
      stepNumber: 1,
      allNodes: [emailNode, serviceNode],
      endpoint,
      serviceNodeId,
      existingSteps: [],
    });

    expect(draft.type).toBe("email_send");
    expect(draft.emailNodeId).toBe(emailNodeId);
    expect(draft.emailTemplateId).toBe("tpl-welcome");
    expect(draft.inputBindings?.some((b) => b.argName === "appName")).toBe(true);
    expect(draft.inputBindings?.some((b) => b.argName === "name")).toBe(true);

    const edges = useBackendCanvasStore.getState().edges;
    expect(
      edges.some(
        (e) =>
          e.source === emailNodeId &&
          e.target === serviceNodeId &&
          e.sourceHandle === "email-out-template-tpl-welcome" &&
          e.targetHandle === `endpoint-in-${endpointId}`,
      ),
    ).toBe(true);
  });

  it("updates canvas edge when switching emailTemplateId and removes it when deleted", () => {
    const draft = createDefaultStepDraft({
      type: "email_send",
      stepNumber: 1,
      allNodes: [emailNode, serviceNode],
      endpoint,
      serviceNodeId,
      existingSteps: [],
    });

    const updatedDraft = {
      ...draft,
      emailTemplateId: "tpl-receipt",
    };

    handleStepUpdateCanvasEffects({
      prevStep: draft,
      updatedStep: updatedDraft,
      remainingSteps: [],
      serviceNodeId,
      endpointId,
      allNodes: [emailNode, serviceNode],
      isNested: false,
    });

    let edges = useBackendCanvasStore.getState().edges;
    expect(
      edges.some((e) => e.sourceHandle === "email-out-template-tpl-welcome"),
    ).toBe(false);
    expect(
      edges.some((e) => e.sourceHandle === "email-out-template-tpl-receipt"),
    ).toBe(true);

    handleStepDeleteCanvasEffects({
      stepToDelete: updatedDraft,
      remainingSteps: [],
      serviceNodeId,
      targetId: endpointId,
      endpoint,
      connectedTransformers: [],
      isNested: false,
    });

    edges = useBackendCanvasStore.getState().edges;
    expect(
      edges.some((e) => e.sourceHandle === "email-out-template-tpl-receipt"),
    ).toBe(false);
  });
});
