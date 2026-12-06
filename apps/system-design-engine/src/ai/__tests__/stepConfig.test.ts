import { describe, expect, it } from "vitest";
import type {
  NodeLike,
  ParamFieldLike,
  PipelineStepLike,
} from "@workspace/types";
import { enrichEndpointPipelineSteps } from "../tools/pipelineStepConfig";
import { enrichActionSteps } from "../tools/frontendStepConfig";

const mockNodes: NodeLike[] = [
  {
    id: "auth-1",
    type: "auth",
    data: { label: "Auth" },
  },
  {
    id: "email-1",
    type: "email",
    data: {
      label: "Resend",
      templates: [
        {
          id: "tpl-welcome",
          name: "WelcomeEmail",
          subject: "Welcome {{firstName}}",
          html: "<p>Hi {{firstName}}</p>",
        },
      ],
    },
  },
  {
    id: "pay-1",
    type: "payments",
    data: {
      label: "Creem",
      plans: [
        {
          id: "plan-pro",
          name: "Pro",
          creemProductIdEnv: "CREEM_PRO_PRODUCT_ID",
        },
      ],
    },
  },
  {
    id: "svc-billing",
    type: "service",
    data: {
      label: "BillingService",
      endpoints: [
        {
          id: "ep-invoice",
          name: "/invoices",
          type: "POST",
          requestBody: { fields: [{ name: "userId", type: "string", required: true }] },
        },
      ],
    },
  },
  {
    id: "ext-stripe",
    type: "external",
    data: {
      label: "ExchangeRatesAPI",
      functionName: "getRates",
      endpoints: [
        {
          id: "ep-rates",
          name: "/latest",
          type: "GET",
          queryParams: [{ name: "currency", type: "string", required: true }],
        },
      ],
    },
  },
  {
    id: "storage-1",
    type: "storage",
    data: {
      label: "Uploads",
      buckets: [{ id: "bkt-avatars", name: "avatars" }],
    },
  },
  {
    id: "store-1",
    type: "state_store",
    data: { label: "AppStore", storeName: "useAppStore" },
  },
  {
    id: "page-dash",
    type: "webPage",
    data: { label: "Dashboard", route: "/dashboard" },
  },
];

describe("Backend pipelineStepConfig (enrichEndpointPipelineSteps)", () => {
  it("configures auth_verify, variable, email_send, payments_operation, service_call, external_call, condition+early_return, and return_response", () => {
    const endpoint = enrichEndpointPipelineSteps(
      {
        id: "ep-1",
        name: "/orders",
        type: "POST",
        requireAuth: true,
        headers: [] as ParamFieldLike[],
        pathParams: [],
        queryParams: [{ name: "currency", type: "string", required: true }],
        requestBody: {
          fields: [
            { name: "email", type: "string", required: true },
            { name: "firstName", type: "string", required: true },
          ],
        },
        responseBody: {
          fields: [{ name: "checkoutUrl", type: "string" }],
        },
        pipelineSteps: [
          { name: "Verify Auth", type: "auth_verify" },
          { name: "isEligible", type: "variable" },
          {
            name: "Guard",
            type: "condition",
            conditionExpr: {
              mode: "visual",
              logic: "AND",
              clauses: [
                {
                  left: { kind: "step_output", stepId: "isEligible", field: "" },
                  operator: "is_falsy",
                },
              ],
            },
            thenSteps: [{ name: "Reject", type: "early_return" }],
          },
          { name: "Create Checkout", type: "payments_operation", paymentsAction: "create_checkout" },
          { name: "Send Welcome", type: "email_send", emailTemplateName: "WelcomeEmail" },
          { name: "BillingService", type: "service_call" },
          { name: "ExchangeRatesAPI", type: "external_call" },
          { name: "Return", type: "return_response" },
        ] as PipelineStepLike[],
      },
      mockNodes,
    );

    const steps = endpoint.pipelineSteps!;
    const authStep = steps[0]!;
    const varStep = steps[1]!;
    const condStep = steps[2]!;
    const payStep = steps[3]!;
    const emailStep = steps[4]!;
    const svcStep = steps[5]!;
    const extStep = steps[6]!;
    const retStep = steps[7]!;

    expect(authStep.authVerifyAuthNodeId).toBe("auth-1");
    expect(authStep.outputVariable).toBe("authUser");
    expect(endpoint.headers?.some((h) => h.name === "Authorization")).toBe(true);

    expect(varStep.variableOperation).toBe("declare");
    expect(varStep.declarationKind).toBe("let");
    expect(varStep.outputVariable).toBe("isEligible");

    const condExpr = condStep.conditionExpr as { clauses: Array<{ left: { stepId: string } }> };
    expect(condExpr.clauses[0]?.left.stepId).toBe(varStep.id);
    expect((condStep.thenSteps as Array<{ statusCode?: number }>)[0]?.statusCode).toBe(400);

    expect(payStep.paymentsNodeId).toBe("pay-1");
    expect(payStep.paymentsProductId).toBe("plan-pro");
    expect(payStep.inputBindings?.some((b) => b.argName === "productId")).toBe(true);

    expect(emailStep.emailNodeId).toBe("email-1");
    expect(emailStep.emailTemplateId).toBe("tpl-welcome");
    expect(emailStep.emailTemplateName).toBe("WelcomeEmail");

    expect(svcStep.databaseId).toBe("svc-billing");
    expect(svcStep.tableNodeId).toBe("ep-invoice");
    expect(svcStep.inputBindings?.some((b) => b.argName === "userId" && b.source.kind === "step_output")).toBe(true);

    expect(extStep.externalNodeId).toBe("ext-stripe");
    expect(extStep.externalEndpointId).toBe("ep-rates");
    expect(extStep.inputBindings?.some((b) => b.argName === "currency" && b.source.kind === "req_query")).toBe(true);

    expect(retStep.statusCode).toBe(201);
    expect(retStep.inputBindings?.[0]?.source.stepId).toBe(extStep.id);
  });
});

describe("Frontend frontendStepConfig (enrichActionSteps)", () => {
  it("configures api_call, auth, storage_put, state_mutation, browser_storage, navigation, notification, and nested condition", () => {
    const steps = enrichActionSteps(
      [
        { type: "auth", authOperation: "signInEmail" },
        { type: "api_call", method: "POST", route: "/invoices" },
        { type: "storage_put", bucketId: "avatars" },
        { type: "state_mutation", stateTargetKind: "store", stateKey: "user" },
        { type: "browser_storage", storageKey: "theme" },
        {
          type: "condition",
          thenSteps: [
            { type: "notification", notifyMessage: "Saved!" },
            { type: "navigation", targetRoute: "/dashboard" },
          ],
        },
      ],
      {
        nodes: mockNodes,
        endpoints: [
          { id: "ep-invoice", nodeId: "svc-billing", name: "/invoices", type: "POST" },
        ],
        sectionStates: [],
      },
    );

    expect(steps[0]?.id).toMatch(/^astep-/);
    expect(steps[0]?.order).toBe(1);
    expect(steps[0]?.authNodeId).toBe("auth-1");

    expect(steps[1]?.serviceNodeId).toBe("svc-billing");
    expect(steps[1]?.endpointId).toBe("ep-invoice");

    expect(steps[2]?.storageNodeId).toBe("storage-1");
    expect(steps[2]?.bucketId).toBe("bkt-avatars");

    expect(steps[3]?.stateStoreNodeId).toBe("store-1");
    expect(steps[3]?.stateUpdateType).toBe("set");

    expect(steps[4]?.storageEngine).toBe("localStorage");
    expect(steps[4]?.storageOperation).toBe("set");

    const thenSteps = steps[5]?.thenSteps || [];
    expect(thenSteps[0]?.notifyType).toBe("toast");
    expect(thenSteps[0]?.notifyLevel).toBe("info");
    expect(thenSteps[1]?.navType).toBe("page");
    expect(thenSteps[1]?.targetPageId).toBe("page-dash");
  });
});
