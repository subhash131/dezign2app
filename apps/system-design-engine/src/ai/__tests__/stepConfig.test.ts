import { describe, expect, it } from "vitest";
import { ConvexHttpClient } from "convex/browser";
import { getFunctionName } from "convex/server";
import type {
  FrontendActionStepLike,
  NodeLike,
  ParamFieldLike,
  PipelineStepLike,
} from "@workspace/types";

function toFrontendActionStepLike(raw: Record<string, unknown>): FrontendActionStepLike {
  const step: FrontendActionStepLike = {
    type: typeof raw.type === "string" ? raw.type : "api_call",
    id: typeof raw.id === "string" ? raw.id : undefined,
    order: typeof raw.order === "number" ? raw.order : undefined,
  };
  for (const [key, val] of Object.entries(raw)) {
    if (
      key === "loopSteps" ||
      key === "trySteps" ||
      key === "catchSteps" ||
      key === "thenSteps" ||
      key === "elseSteps" ||
      key === "onExecutingSteps" ||
      key === "onSuccessSteps" ||
      key === "onErrorSteps"
    ) {
      if (Array.isArray(val)) {
        step[key] = val.map((item) =>
          toFrontendActionStepLike((item && typeof item === "object" ? item : {}) as Record<string, unknown>),
        );
      }
      continue;
    }
    if (key === "parallelBranches" && Array.isArray(val)) {
      step.parallelBranches = val.map((branch, idx) => {
        const b = (branch && typeof branch === "object" ? branch : {}) as Record<string, unknown>;
        return {
          id: typeof b.id === "string" ? b.id : `branch-${idx + 1}`,
          label: typeof b.label === "string" ? b.label : `Branch ${idx + 1}`,
          steps: Array.isArray(b.steps)
            ? b.steps.map((item) =>
                toFrontendActionStepLike(
                  (item && typeof item === "object" ? item : {}) as Record<string, unknown>,
                ),
              )
            : [],
        };
      });
      continue;
    }
    step[key] = val;
  }
  return step;
}
import { enrichEndpointPipelineSteps } from "../tools/pipelineStepConfig";
import { enrichActionSteps } from "../tools/frontendStepConfig";
import { resolveStateVariableTypeAndRef } from "../tools/shared";
import { webPageEventSchema } from "@workspace/canvas";
import { safePipelineStepSchema } from "@workspace/backend/schema/canvasValidators";
import {
  normalizeUpsertEndpointPipelineStepsInput,
  normalizeUpsertServiceEndpointInput,
  pipelineStepToolSchema,
  sanitizeEndpointDataForConvex,
} from "../tools/pipeline-steps/inputNormalization";
import {
  collectActionStepMappingWarnings,
  sanitizeWebPageActionForConvex,
  stripLegacyUnsupportedWebPageActionFields,
} from "../tools/gateway-and-auth/web-page/sectionInputNormalization";
import { fetchAndFormatWebPageSlice } from "../tools/gateway-and-auth/web-page/webPageReadHelpers";
import { auditCanvasInvariants } from "../agent/nodes/audit";
import { formatCanvasState } from "../utils";
import { patchWebPageSectionsWithStudioSync } from "../tools/gateway-and-auth/web-page/studioHelpers";
import { upsertWebPageActionTool } from "../tools/gateway-and-auth/web-page/upsertWebPageActionTool";
import { convexUpsertEndpoint } from "../utils";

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

    const condExpr = condStep.conditionExpr as { left: { stepId: string }; operator: string };
    expect(condExpr.left.stepId).toBe(varStep.id);
    expect(condExpr.operator).toBe("is_falsy");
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
        {
          type: "auth",
          authOperation: "signInWithEmail",
          onExecutingSteps: [{ type: "notification", notifyMessage: "Signing in..." }],
          onSuccessSteps: [{ type: "navigation", targetRoute: "/dashboard" }],
          onErrorSteps: [{ type: "notification", notifyMessage: "Bad credentials" }],
        },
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
    expect(steps[0]?.enableOnExecuting).toBe(true);
    expect(steps[0]?.onExecutingSteps?.[0]?.notifyType).toBe("toast");
    expect(steps[0]?.enableOnSuccess).toBe(true);
    expect(steps[0]?.enableOnError).toBe(true);
    expect(steps[0]?.onSuccessSteps?.[0]?.targetPageId).toBe("page-dash");
    expect(steps[0]?.onErrorSteps?.[0]?.notifyType).toBe("toast");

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

  it("configures hook_call steps across section localHooks, page localHooks, and shared HookNodes", () => {
    const steps = enrichActionSteps(
      [
        { type: "hook_call", hookName: "query" },
        { type: "hook_call", hookName: "formState" },
        { type: "hook_call", hookName: "useRefresh" },
      ],
      {
        nodes: [
          ...mockNodes,
          {
            id: "hook-app",
            type: "hook",
            data: {
              scope: "app",
              reactHooks: [{ id: "h-shared", name: "useRefresh", hookType: "custom" }],
            },
          },
        ],
        endpoints: [],
        sectionStates: [],
        pageNodeId: "page-dash",
        sectionId: "sec-1",
        sectionLocalHooks: [{ id: "h-sec", name: "query", hookType: "useState" }],
        pageLocalHooks: [{ id: "h-page", name: "formState", hookType: "useReducer" }],
      },
    );

    expect(steps[0]).toMatchObject({
      type: "hook_call",
      hookNodeId: "local:section:sec-1",
      hookId: "h-sec",
      hookCallMode: "setter",
      hookSetterName: "setQuery",
    });
    expect(steps[1]).toMatchObject({
      type: "hook_call",
      hookNodeId: "local:page:page-dash",
      hookId: "h-page",
      hookCallMode: "dispatch",
    });
    expect(steps[2]).toMatchObject({
      type: "hook_call",
      hookNodeId: "hook-app",
      hookId: "h-shared",
      hookScope: "app",
      hookCallMode: "call",
    });
  });

  it("configures define_hook steps for custom hook pipeline steps", () => {
    const steps = enrichActionSteps(
      [
        {
          type: "define_hook",
          defineHookType: "useState",
          defineHookVarName: "items",
          defineHookValueType: "string[]",
          defineHookInitialValue: "[]",
        },
        {
          type: "define_hook",
          defineHookType: "useEffect",
          defineHookVarName: "syncItems",
          // @ts-expect-error Testing runtime coercion of comma-separated deps string from LLM input
          defineHookDeps: "items, userId",
        },
      ],
      {
        nodes: mockNodes,
        endpoints: [],
        sectionStates: [],
      },
    );

    expect(steps[0]).toMatchObject({
      type: "define_hook",
      name: "Define Hook",
      defineHookType: "useState",
      defineHookVarName: "items",
      defineHookSetterName: "setItems",
      defineHookValueType: "string[]",
      defineHookInitialValue: "[]",
    });
    expect(steps[1]).toMatchObject({
      type: "define_hook",
      defineHookType: "useEffect",
      defineHookDeps: ["items", "userId"],
    });
  });
});

describe("PipelineStep input normalization (PipelineStepEditor schema alignment)", () => {
  it("infers missing pipelineSteps[].type from step fields and normalizes aliases/stringified JSON", () => {
    const normalized = normalizeUpsertServiceEndpointInput({
      serviceId: "svc-1",
      method: "post",
      path: "/conversations/ai",
      pipelineSteps: JSON.stringify([
        {
          name: "Invoke AI",
          langgraphTargetNodeId: "lg-1",
          langgraphAction: "invoke",
        },
        {
          name: "Flag",
          stepType: "Variable",
          variableOperation: "mutate",
        },
        {
          name: "Loop Items",
          kind: "forEach",
          loopCollectionSource: { kind: "req_body", field: "items" },
          loopItemVar: "item",
          loopBody: [{ name: "Done", statusCode: 201 }],
        },
        {
          name: "Return Response",
          statusCode: 200,
        },
      ]),
    }) as {
      serviceNodeId: string;
      method: string;
      route: string;
      pipelineSteps: Array<Record<string, unknown>>;
    };

    expect(normalized.serviceNodeId).toBe("svc-1");
    expect(normalized.method).toBe("POST");
    expect(normalized.route).toBe("/conversations/ai");

    expect(normalized.pipelineSteps[0]?.type).toBe("langgraph_invoke");
    expect(normalized.pipelineSteps[0]?.langGraphTargetNodeId).toBe("lg-1");
    expect(normalized.pipelineSteps[0]?.langGraphAction).toBe("invoke");

    expect(normalized.pipelineSteps[1]?.type).toBe("variable");
    expect(normalized.pipelineSteps[1]?.variableOperation).toBe("assign");

    expect(normalized.pipelineSteps[2]?.type).toBe("loop");
    expect(normalized.pipelineSteps[2]?.loopSource).toEqual({ kind: "req_body", field: "items" });
    expect(normalized.pipelineSteps[2]?.iteratorVariable).toBe("item");
    expect((normalized.pipelineSteps[2]?.loopBody as Array<Record<string, unknown>>)[0]?.type).toBe(
      "return_response",
    );

    expect(normalized.pipelineSteps[3]?.type).toBe("return_response");
  });

  it("normalizes upsert_endpoint_pipeline_steps input with steps alias and infers types", () => {
    const normalized = normalizeUpsertEndpointPipelineStepsInput({
      nodeId: "svc-1",
      method: "get",
      url: "/conversations/history",
      steps: [
        { name: "Verify", authVerifyMode: "better_auth_session" },
        { name: "Load", tableNodeId: "ent-1", operationId: "findAllConversations" },
        { name: "Respond", statusCode: 200 },
      ],
    }) as {
      serviceNodeId: string;
      method: string;
      route: string;
      pipelineSteps: Array<Record<string, unknown>>;
    };

    expect(normalized.serviceNodeId).toBe("svc-1");
    expect(normalized.method).toBe("GET");
    expect(normalized.route).toBe("/conversations/history");
    expect(normalized.pipelineSteps.map((s) => s.type)).toEqual([
      "auth_verify",
      "db_operation",
      "return_response",
    ]);
  });

  it("strips unknown pipelineStep keys for Convex and retries/formats opaque Convex Server Error descriptively", async () => {
    const sanitized = sanitizeEndpointDataForConvex({
      id: "ep-1",
      name: "/conversations/ai",
      type: "POST",
      pipelineSteps: [
        {
          id: "step-1",
          name: "Invoke AI",
          type: "langgraph_invoke",
          strayLlmKey: "should-be-stripped",
          langGraphMessagesConfig: {
            mode: "single",
            userMessageSource: "body.message",
            operation: "append",
            extraNested: true,
          },
          inputBindings: [
            {
              argName: "prompt",
              source: { kind: "body", field: "message", extraSourceKey: 123 },
            },
          ],
        },
      ],
    });

    const sanitizedStep = (sanitized.pipelineSteps as Array<Record<string, unknown>>)[0]!;
    expect(sanitizedStep).not.toHaveProperty("strayLlmKey");
    expect(sanitizedStep.langGraphMessagesConfig).toEqual({
      mode: "single",
      userMessageSource: "body.message",
      operation: "append",
    });
    expect(sanitizedStep.inputBindings).toEqual([
      { argName: "prompt", source: { kind: "req_body", field: "message" } },
    ]);

    // 1. Retries once without legacy-unsupported fields if remote Convex throws opaque Server Error
    const calls: Array<Record<string, unknown>> = [];
    const retryMockConvex = new ConvexHttpClient("https://mock.convex.cloud");
    Object.defineProperty(retryMockConvex, "mutation", {
      value: async (_fn: unknown, args: { data: Record<string, unknown> }) => {
        calls.push(args.data);
        if (calls.length === 1) {
          throw new Error("[Request ID: aaaca7bcae04f4d5] Server Error");
        }
        return null;
      },
    });

    await convexUpsertEndpoint(retryMockConvex, "proj_1", "svc_1", "ep_1", sanitized);
    expect(calls).toHaveLength(2);
    const retryStep = (calls[1]!.pipelineSteps as Array<Record<string, unknown>>)[0]!;
    expect(retryStep.langGraphMessagesConfig).toEqual({
      mode: "single",
      userMessageSource: "body.message",
    });

    // 2. When it still fails, surfaces schema diagnostics + endpoint context instead of bare Server Error
    const failMockConvex = new ConvexHttpClient("https://mock.convex.cloud");
    Object.defineProperty(failMockConvex, "mutation", {
      value: async () => {
        throw new Error("[Request ID: b3d060763a844b4e] Server Error");
      },
    });

    await expect(
      convexUpsertEndpoint(failMockConvex, "proj_1", "svc_1", "ep_1", {
        id: "ep_1",
        name: "/conversations/ai",
        type: "POST",
        pipelineSteps: [{ id: "s1", name: "Bad", type: "invalid_type" }],
      }),
    ).rejects.toThrow(/Convex upsertBackendEndpoint failed.*route=POST \/conversations\/ai.*Schema validation mismatch/);
  });

  it("never misclassifies return_response steps with empty DB keys or response aliases as db_operation", () => {
    const normalized = normalizeUpsertServiceEndpointInput({
      serviceNodeId: "svc-1",
      method: "GET",
      route: "/conversations",
      pipelineSteps: [
        {
          name: "conversationsList",
          type: "db_operation",
          tableNodeId: "conversations",
          operationId: "findAllConversations",
          outputVariable: "conversationsList",
        },
        {
          name: "return_response",
          type: "http_response",
          tableNodeId: "",
          dbRefNodeId: "",
          operationId: "",
          statusCode: 200,
        },
        {
          name: "return_response",
          type: "db_operation",
          statusCode: 200,
        },
      ],
    }) as { pipelineSteps: Array<Record<string, unknown>> };

    expect(normalized.pipelineSteps.map((s) => s.type)).toEqual([
      "db_operation",
      "return_response",
      "return_response",
    ]);
    expect(normalized.pipelineSteps[1]).not.toHaveProperty("tableNodeId");
    expect(normalized.pipelineSteps[1]).not.toHaveProperty("operationId");
    expect(normalized.pipelineSteps[2]).not.toHaveProperty("tableNodeId");
  });

  it("enriches hook_call steps per hookType and resolves event_target / legacy user_input sources", () => {
    const steps = enrichActionSteps(
      [
        {
          type: "hook_call",
          hookName: "query",
          hookCallMode: "call", // mismatched mode should be enforced to setter for useState
          hookValueSource: { kind: "user_input", fieldName: "query" },
        },
        {
          type: "hook_call",
          hookName: "filterState",
        },
        {
          type: "hook_call",
          hookName: "useSearchHelper",
        },
        {
          type: "state_mutation",
          stateKey: "lastKey",
          stateValueSource: { kind: "event_target", propPath: "" },
        },
      ],
      {
        nodes: [
          ...mockNodes,
          {
            id: "hook-custom-1",
            type: "hook",
            data: {
              label: "SearchHooks",
              scope: "app",
              reactHooks: [
                {
                  id: "h-custom",
                  name: "useSearchHelper",
                  hookType: "custom",
                  inputParams: [{ id: "p1", name: "term", type: "string", defaultValue: "" }],
                },
              ],
            },
          },
        ],
        endpoints: [],
        sectionStates: [],
        pageNodeId: "page-dash",
        sectionId: "sec-main",
        actionEvent: "keydown",
        defaultTargetRef: "event",
        sectionLocalHooks: [
          {
            id: "h-query",
            name: "query",
            hookType: "useState",
            valueType: "string",
            initialValue: '""',
          },
          {
            id: "h-reducer",
            name: "filterState",
            hookType: "useReducer",
            actions: [{ id: "act-reset", name: "RESET" }],
          },
        ],
      },
    );

    expect(steps[0]).toMatchObject({
      type: "hook_call",
      hookNodeId: "local:section:sec-main",
      hookCallMode: "setter",
      hookSetterName: "setQuery",
      hookValueSource: {
        kind: "event_target",
        targetRef: "event",
        propPath: "key",
      },
    });
    expect(steps[1]).toMatchObject({
      type: "hook_call",
      hookNodeId: "local:section:sec-main",
      hookCallMode: "dispatch",
      hookActionName: "RESET",
    });
    expect(steps[2]).toMatchObject({
      type: "hook_call",
      hookNodeId: "hook-custom-1",
      hookId: "h-custom",
      hookCallMode: "call",
      hookBindings: [{ argName: "term", source: { kind: "literal", value: "" } }],
    });
    expect(steps[2]).not.toHaveProperty("hookSetterName");
    expect(steps[3]).toMatchObject({
      type: "state_mutation",
      stateValueSource: {
        kind: "event_target",
        targetRef: "event",
        propPath: "key",
      },
    });

    // Empty literal on a change/input hook_call is upgraded to event_target
    const changeSteps = enrichActionSteps(
      [
        {
          type: "hook_call",
          hookName: "email",
          hookValueSource: { kind: "literal", value: "" },
        },
      ],
      {
        nodes: mockNodes,
        endpoints: [],
        sectionStates: [],
        pageNodeId: "page-dash",
        sectionId: "sec-main",
        actionEvent: "change",
        sectionLocalHooks: [
          {
            id: "h-email",
            name: "email",
            hookType: "useState",
            valueType: "string",
            initialValue: '""',
          },
        ],
      },
    );
    expect(changeSteps[0]).toMatchObject({
      type: "hook_call",
      hookCallMode: "setter",
      hookSetterName: "setEmail",
      hookValueSource: {
        kind: "event_target",
        targetRef: "currentTarget",
        propPath: "value",
      },
    });
  });

  it("normalizes all WebPageEventConfig actionSteps, recurses into loop/try_catch/parallel, and sanitizes payloads for Convex", async () => {
    const parsed = upsertWebPageActionTool.schema.safeParse({
      webPageNodeId: "page-dash",
      sectionId: "sec-main",
      name: "handleComplexFlow",
      event: "effect",
      effectConfig: {
        dependencies: ["query"],
        variableMappings: [{ source: "section_state", variableName: "query" }],
        debounceMs: 200,
      },
      wsConfig: { heartbeatInterval: 15000, autoReconnect: true },
      webRtcConfig: { signalingServer: "wss://rtc.example.com", dataChannel: true },
      actionSteps: [
        {
          type: "api_call",
          method: "POST",
          route: "/invoices",
          strayStepKey: "drop-me",
          onExecutingSteps: [{ type: "notification", notifyMessage: "Saving invoice..." }],
          onSuccessSteps: [{ type: "notification", notifyLevel: "success", notifyMessage: "Saved!" }],
          onErrorSteps: [{ type: "notification", notifyLevel: "error", notifyMessage: "Save failed" }],
        },
        {
          type: "auth",
          authOperation: "signInWithEmail",
          enableOnExecuting: true,
          onExecutingSteps: [{ type: "notification", notifyLevel: "info", notifyMessage: "Signing in..." }],
        },
        {
          type: "variable",
          variableOperation: "declare",
          declarationKind: "const",
          outputVariable: "items",
          variableSource: { kind: "literal", value: 42 },
        },
        {
          type: "update_query_params",
          queryParamKey: "tab",
          queryParamMode: "set",
          queryParamValueSource: { kind: "literal", value: "all" },
          queryParamsUpdates: [{ key: "tab", mode: "set", valueSource: { kind: "literal", value: "all" } }],
        },
        {
          type: "websocket_emit",
          websocketEmitterName: "chat.send",
          outputVariable: "wsOut",
          websocketBindings: [{ id: "drop-id", targetField: "drop-tf", argName: "text", source: { kind: "state_var", stateKey: "msg" } }],
        },
        {
          type: "loop",
          loopKind: "for_each",
          iteratorVariable: "item",
          loopBody: [{ type: "notification", notifyMessage: "Hi" }],
        },
        {
          type: "try_catch",
          catchErrorVariable: "err",
          trySteps: [{ type: "api_call", method: "GET", route: "/items" }],
          catchSteps: [{ type: "early_return", returnValueSource: { kind: "literal", value: false } }],
        },
        {
          type: "parallel",
          failureMode: "allSettled",
          parallelBranches: [
            { label: "First", steps: [{ type: "browser_storage", storageKey: "k", storageValueSource: { kind: "literal", value: "v" } }] },
          ],
        },
      ],
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    expect(parsed.data.effectConfig?.variableMappings?.[0]?.id).toMatch(/^evm-/);
    expect(parsed.data.wsConfig).toEqual({ heartbeatIntervalMs: 15000, autoReconnect: true });
    expect(parsed.data.webRtcConfig).toEqual({ signalingServerUrl: "wss://rtc.example.com", dataChannel: true });

    const steps = parsed.data.actionSteps!;
    expect(steps[0]).not.toHaveProperty("strayStepKey");
    expect(steps[4]?.websocketBindings).toEqual([
      { argName: "text", source: { kind: "state_var", stateKey: "msg" } },
    ]);
    expect(steps[5]?.loopSteps).toHaveLength(1);
    expect(steps[5]).not.toHaveProperty("loopBody");

    const enriched = enrichActionSteps(
      steps.map((s) => toFrontendActionStepLike(s)),
      {
        nodes: mockNodes,
        endpoints: [{ id: "ep-1", nodeId: "svc-billing", name: "/invoices", type: "POST" }],
        sectionStates: [],
        pageNodeId: "page-dash",
        sectionId: "sec-main",
      },
    );

    expect(enriched[5]?.loopSteps?.[0]?.id).toMatch(/^astep-/);
    expect(enriched[6]?.trySteps?.[0]?.id).toMatch(/^astep-/);
    expect(enriched[6]?.catchSteps?.[0]?.id).toMatch(/^astep-/);
    expect(enriched[7]?.parallelBranches?.[0]?.steps?.[0]?.id).toMatch(/^astep-/);

    const sanitizedAction = sanitizeWebPageActionForConvex({
      id: "act-1",
      name: parsed.data.name,
      event: parsed.data.event,
      effectConfig: parsed.data.effectConfig,
      wsConfig: parsed.data.wsConfig,
      webRtcConfig: parsed.data.webRtcConfig,
      strayActionKey: "drop-me",
      actionSteps: enriched,
    });

    expect(sanitizedAction).not.toHaveProperty("strayActionKey");
    const sanitizedSteps = sanitizedAction.actionSteps as Array<Record<string, unknown>>;
    expect(sanitizedSteps[0]).not.toHaveProperty("method");
    expect(sanitizedSteps[0]).not.toHaveProperty("route");
    expect(sanitizedSteps[0]).toMatchObject({
      enableOnExecuting: true,
      enableOnSuccess: true,
      enableOnError: true,
    });
    expect(webPageEventSchema.safeParse(sanitizedAction).success).toBe(true);

    // Verify legacy fallback strips newer optional step fields cleanly
    const legacy = stripLegacyUnsupportedWebPageActionFields(sanitizedAction);
    const legacySteps = legacy.actionSteps as Array<Record<string, unknown>>;
    expect(legacySteps[0]).not.toHaveProperty("enableOnExecuting");
    expect(legacySteps[0]).not.toHaveProperty("onExecutingSteps");
    expect(legacySteps[0]).not.toHaveProperty("enableOnSuccess");
    expect(legacySteps[0]).not.toHaveProperty("onSuccessSteps");
    expect(legacySteps[0]).not.toHaveProperty("enableOnError");
    expect(legacySteps[0]).not.toHaveProperty("onErrorSteps");
    expect(legacySteps[1]).not.toHaveProperty("authNodeId");
    expect(legacySteps[1]).not.toHaveProperty("enableOnExecuting");
    expect(legacySteps[1]).not.toHaveProperty("onExecutingSteps");
    expect(legacySteps[2]).not.toHaveProperty("outputVariable");
    expect(legacySteps[4]).not.toHaveProperty("outputVariable");
    expect(legacySteps[4]).not.toHaveProperty("functionRef");
  });

  it("retries upsertWebPageAction on opaque Convex Server Error and formats descriptive diagnostics on persistent failure", async () => {
    const mutationCalls: Array<{ name: string; data?: Record<string, unknown> }> = [];
    const buildConvex = (failAlways: boolean): ConvexHttpClient => {
      const client = new ConvexHttpClient("https://mock.convex.cloud");
      Object.defineProperty(client, "query", { value: async () => [] });
      Object.defineProperty(client, "mutation", {
        value: async (fn: unknown, args: Record<string, unknown>) => {
          const name = getFunctionName(fn as Parameters<typeof getFunctionName>[0]);
          mutationCalls.push({ name, data: args.data as Record<string, unknown> | undefined });
          if (name.includes("upsertWebPageAction")) {
            const actionAttempt = mutationCalls.filter((c) =>
              c.name.includes("upsertWebPageAction"),
            ).length;
            if (failAlways || actionAttempt === 1) {
              throw new Error("[Request ID: 7bd5d61211133c63] Server Error");
            }
          }
          return null;
        },
      });
      return client;
    };

    const page: NodeLike = {
      id: "page-login",
      type: "webPage",
      data: {
        label: "/login",
        route: "/login",
        sections: [{ id: "sec-main", name: "Main Content", actions: [], stateObjects: [] }],
      },
    };
    const nextSections = [
      {
        id: "sec-main",
        name: "Main Content",
        renderMode: "client",
        loadStrategy: "eager",
        actions: [
          {
            id: "act-login",
            name: "handleLoginSubmit",
            event: "submit",
            actionSteps: [
              {
                id: "astep-1",
                order: 1,
                type: "auth",
                authNodeId: "auth-1",
                authOperation: "signInWithEmail",
              },
            ],
          },
        ],
        stateObjects: [],
        componentBindings: [],
      },
    ];

    // 1. Retries once without legacy-unsupported step fields and succeeds
    await patchWebPageSectionsWithStudioSync({
      convex: buildConvex(false),
      projectId: "proj-1",
      page,
      nextSections,
    });
    const actionMutCalls = mutationCalls.filter((c) => c.name.includes("upsertWebPageAction"));
    expect(actionMutCalls).toHaveLength(2);
    expect((actionMutCalls[0]?.data?.actionSteps as Array<Record<string, unknown>>)[0]).toHaveProperty("authNodeId", "auth-1");
    expect((actionMutCalls[1]?.data?.actionSteps as Array<Record<string, unknown>>)[0]).not.toHaveProperty("authNodeId");

    // 2. When Convex still fails, surfaces contextualized error instead of bare Server Error
    await expect(
      patchWebPageSectionsWithStudioSync({
        convex: buildConvex(true),
        projectId: "proj-1",
        page,
        nextSections,
      }),
    ).rejects.toThrow(/Convex upsertWebPageAction failed.*nodeId=page-login.*actionName=handleLoginSubmit/);
  });

  it("repairs invalid event_target (e.currentTarget.email / password) and identifier literal auth sources to state_var while preserving formData", () => {
    const steps = enrichActionSteps(
      [
        {
          type: "auth",
          authOperation: "signInWithEmail",
          authEmailSource: { kind: "event_target", targetRef: "currentTarget", propPath: "email" },
          authPasswordSource: { kind: "event_target", targetRef: "currentTarget", propPath: "password" },
        },
        {
          type: "auth",
          authOperation: "signUpWithEmail",
          authEmailSource: { kind: "literal", value: "email" },
          authPasswordSource: { kind: "literal", value: "password" },
          authNameSource: { kind: "event_target", targetRef: "currentTarget", propPath: "formData.name" },
        },
      ],
      {
        nodes: [
          ...mockNodes,
          {
            id: "store-auth",
            type: "state_store",
            data: {
              storeName: "useAuthFormStore",
              fields: [{ id: "f-pass", name: "password", type: "string" }],
            },
          },
        ],
        endpoints: [],
        sectionStates: [],
        sectionLocalHooks: [{ id: "h-email", name: "email", hookType: "useState" }],
      },
    );

    expect(steps[0]?.authEmailSource).toEqual({
      kind: "state_var",
      stateKey: "email",
      sourceType: "local",
    });
    expect(steps[0]?.authPasswordSource).toEqual({
      kind: "state_var",
      stateKey: "password",
      sourceType: "store",
      storeNodeId: "store-auth",
      storeName: "useAuthFormStore",
    });

    expect(steps[1]?.authEmailSource).toEqual({
      kind: "state_var",
      stateKey: "email",
      sourceType: "local",
    });
    expect(steps[1]?.authPasswordSource).toEqual({
      kind: "state_var",
      stateKey: "password",
      sourceType: "store",
      storeNodeId: "store-auth",
      storeName: "useAuthFormStore",
    });
    expect(steps[1]?.authNameSource).toEqual({
      kind: "event_target",
      targetRef: "currentTarget",
      propPath: "formData.name",
    });
  });

  it("preserves all safePipelineStepSchema keys (including websocketNodeId/websocketResourceId) in sanitizeEndpointDataForConvex and exposes them on pipelineStepToolSchema", () => {
    const sampleStep: Record<string, unknown> = {};
    for (const key of Object.keys(safePipelineStepSchema.shape)) {
      sampleStep[key] = `val-${key}`;
    }
    sampleStep.id = "step-ws-1";
    sampleStep.name = "Emit chat message";
    sampleStep.type = "websocket_emit";
    sampleStep.websocketNodeId = "ws-hub-1";
    sampleStep.websocketResourceId = "wse-msg-1";
    sampleStep.webrtcNodeId = "rtc-1";
    sampleStep.webrtcResourceId = "rtce-1";
    sampleStep.clientDeliveryTargetType = "web_app";
    sampleStep.clientDeliverySocketIo = { scope: "io", action: "emit", eventName: "chat.message" };
    sampleStep.clientDeliveryTargetMappings = [{ id: "map-1", eventName: "chat.message", targetPageId: "page-1" }];
    sampleStep.inputBindings = [{ argName: "text", source: { kind: "req_body", field: "message" } }];
    sampleStep.runIf = { left: { kind: "auth", field: "userId" }, operator: "exists" };
    sampleStep.conditionExpr = { left: { kind: "req_body", field: "message" }, operator: "truthy" };
    sampleStep.loopConditionExpr = { left: { kind: "req_query", field: "next" }, operator: "exists" };
    sampleStep.cacheMiss = { enabled: true, action: "fallback_db" };
    sampleStep.onError = { action: "throw" };
    delete sampleStep.langGraphMessagesConfig;
    delete sampleStep.variableSource;
    delete sampleStep.switchSource;
    delete sampleStep.loopSource;

    const sanitized = sanitizeEndpointDataForConvex({
      id: "ep-ws-1",
      name: "/messages",
      type: "POST",
      pipelineSteps: [sampleStep],
    });

    const sanitizedStep = (sanitized.pipelineSteps as Array<Record<string, unknown>>)[0]!;
    for (const key of Object.keys(sampleStep)) {
      expect(sanitizedStep).toHaveProperty(key);
    }
    expect(sanitizedStep.websocketNodeId).toBe("ws-hub-1");
    expect(sanitizedStep.websocketResourceId).toBe("wse-msg-1");
    expect(sanitizedStep.clientDeliverySocketIo).toEqual({
      scope: "io",
      action: "emit",
      eventName: "chat.message",
    });

    // Ensure LLM-facing pipelineStepToolSchema exposes target websocket/webrtc fields
    const toolShape = pipelineStepToolSchema.shape;
    expect(toolShape).toHaveProperty("websocketNodeId");
    expect(toolShape).toHaveProperty("websocketResourceId");
    expect(toolShape).toHaveProperty("webrtcNodeId");
    expect(toolShape).toHaveProperty("webrtcResourceId");
    expect(toolShape).toHaveProperty("clientDeliverySocketIo");
    expect(toolShape).toHaveProperty("clientDeliveryTargetMappings");

    // Alias normalization recovers targetWebSocketNodeId / websocketEmitterId
    const normalized = normalizeUpsertEndpointPipelineStepsInput({
      serviceNodeId: "svc-1",
      endpointId: "ep-ws-1",
      pipelineSteps: [
        {
          name: "Notify Room",
          targetWebSocketNodeId: "ws-hub-1",
          websocketEmitterId: "wse-msg-1",
        },
      ],
    }) as { pipelineSteps: Array<Record<string, unknown>> };
    expect(normalized.pipelineSteps[0]).toMatchObject({
      type: "websocket_emit",
      websocketNodeId: "ws-hub-1",
      websocketResourceId: "wse-msg-1",
    });
  });

  it("resolves frontend prev_response stepId/fieldPath, auto-maps omitted requestBindings, and surfaces endpoint responseBody & mapping diagnostics", async () => {
    const svcNode: NodeLike = {
      id: "svc-orders",
      type: "service",
      data: { label: "OrdersService" },
    };
    const orderPage: NodeLike = {
      id: "page-order",
      type: "webPage",
      data: {
        label: "/orders/[orgId]",
        route: "/orders/[orgId]",
        pathParams: [{ id: "pp-org", name: "orgId", type: "string" }],
        sections: [],
      },
    };
    const orderEp = {
      id: "ep-create-order",
      nodeId: "svc-orders",
      name: "/orders/:orgId",
      type: "POST",
      requireAuth: true,
      pathParams: [{ id: "ep-p1", name: "orgId", type: "string", required: true }],
      requestBody: {
        id: "rb-order",
        fields: [{ id: "ep-b1", name: "title", type: "string", required: true }],
      },
      responseBody: {
        id: "resb-order",
        fields: [
          { id: "ep-r1", name: "orderId", type: "string", required: true },
          { id: "ep-r2", name: "uploadUrl", type: "string", required: true },
        ],
      },
    };

    // 1. Auto-maps omitted api_call requestBindings from page pathParams & localHooks,
    //    and resolves prev_response by 1-based index + strips redundant prefix
    const enriched = enrichActionSteps(
      [
        {
          type: "api_call",
          name: "createOrder",
          method: "POST",
          route: "/orders/:orgId",
        },
        {
          type: "storage_put",
          bucketId: "avatars",
          presignedUrlSource: { stepId: "1", fieldPath: "uploadurl" },
        },
        {
          type: "variable",
          outputVariable: "createdOrderId",
          variableOperation: "declare",
          variableSource: {
            kind: "prev_response",
            stepId: "createOrder",
            fieldPath: "response.orderId",
          },
        },
      ],
      {
        nodes: [...mockNodes, svcNode, orderPage],
        endpoints: [orderEp],
        sectionStates: [],
        pageNodeId: "page-order",
        sectionId: "sec-order",
        sectionLocalHooks: [{ id: "h-title", name: "title", hookType: "useState" }],
      },
    );

    const apiStep = enriched[0]!;
    expect(apiStep.requestBindings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          slot: "header",
          targetField: "Authorization",
          source: { kind: "auth_token", tokenType: "session" },
        }),
        expect.objectContaining({
          slot: "path_param",
          targetField: "orgId",
          source: { kind: "route_param", paramName: "orgId" },
        }),
        expect.objectContaining({
          slot: "body",
          targetField: "title",
          source: { kind: "state_var", sourceType: "local", stateKey: "title" },
        }),
      ]),
    );
    expect(enriched[1]?.presignedUrlSource).toEqual({
      stepId: apiStep.id,
      fieldPath: "uploadUrl",
    });
    expect(enriched[2]?.variableSource).toEqual({
      kind: "prev_response",
      stepId: apiStep.id,
      fieldPath: "orderId",
    });

    // 2. formatCanvasState includes endpoint responseBody fields
    const canvasText = formatCanvasState(
      {
        nodes: [{ id: "svc-orders", nodeId: "svc-orders", type: "service", data: svcNode.data }],
        edges: [],
        endpoints: [orderEp],
        events: [],
        identityProviders: [],
        testCases: [],
      },
      { detail: "full", includeToon: false },
    );
    expect(canvasText).toContain("body=[title]");
    expect(canvasText).toContain("response=[orderId,uploadUrl]");

    // 3. get_webpage_actions slice exposes step IDs and bindings
    const pageWithBadAction: NodeLike = {
      id: "page-order",
      type: "webPage",
      data: {
        label: "/orders/[orgId]",
        route: "/orders/[orgId]",
        sections: [
          {
            id: "sec-order",
            name: "Order Form",
            actions: [
              {
                id: "act-submit",
                name: "handleOrderSubmit",
                event: "submit",
                actionSteps: [
                  {
                    id: "astep-api-1",
                    order: 1,
                    type: "api_call",
                    serviceNodeId: "svc-orders",
                    endpointId: "ep-create-order",
                    requestBindings: [
                      {
                        id: "b-ghost",
                        slot: "body",
                        targetField: "nonexistentField",
                        source: { kind: "literal", value: "bad" },
                      },
                    ],
                  },
                  {
                    id: "astep-var-2",
                    order: 2,
                    type: "variable",
                    outputVariable: "x",
                    variableSource: {
                      kind: "prev_response",
                      stepId: "astep-api-1",
                      fieldPath: "nonexistentResField",
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    };
    const actionSliceText = await fetchAndFormatWebPageSlice({
      convex: null,
      node: pageWithBadAction,
      slice: "actions",
      filter: { includeAll: true },
    });
    expect(actionSliceText).toContain("#astep-api-1");
    expect(actionSliceText).toContain("req={body.nonexistentField=");
    expect(actionSliceText).toContain("variable#astep-var-2=>x");

    // 4. collectActionStepMappingWarnings and auditCanvasInvariants flag nonexistent body/response fields
    const warnings = collectActionStepMappingWarnings({
      actions: (pageWithBadAction.data?.sections as Array<{ actions: Array<{ id?: string; name?: string; actionSteps?: unknown[] }> }>)[0]!.actions,
      sectionId: "sec-order",
      sectionName: "Order Form",
      nodes: [svcNode, pageWithBadAction],
      endpoints: [orderEp],
    });
    expect(warnings.some((w) => w.includes('request body field "nonexistentField"'))).toBe(true);
    expect(warnings.some((w) => w.includes('field "nonexistentResField"'))).toBe(true);

    const auditWarnings = auditCanvasInvariants({
      rawNodes: [
        {
          nodeId: "svc-orders",
          type: "service",
          position: { x: 0, y: 0 },
          data: svcNode.data as Parameters<typeof auditCanvasInvariants>[0]["rawNodes"][number]["data"],
        },
        {
          nodeId: "page-order",
          type: "webPage",
          position: { x: 300, y: 0 },
          data: pageWithBadAction.data as Parameters<typeof auditCanvasInvariants>[0]["rawNodes"][number]["data"],
        },
      ],
      rawEdges: [],
      endpoints: [orderEp],
      events: [],
      identityProviders: [],
      testCases: [],
    });
    expect(auditWarnings.some((w) => w.includes('request body field "nonexistentField"'))).toBe(true);
    expect(auditWarnings.some((w) => w.includes('field "nonexistentResField"'))).toBe(true);
  });
});

describe("EndpointConfig & PipelineStepEditor full parity (endpoint contract, conditions, prior-step auto-map, and Convex sanitization)", () => {
  it("normalizes EndpointConfig fields (authRuleId, scopes, audience, modes, rawJson, errorResponseBody) and ConditionExpr shapes for Convex", () => {
    const rawInput = normalizeUpsertServiceEndpointInput({
      serviceNodeId: "svc-1",
      method: "POST",
      route: "/uploads/presign",
      authRuleId: "rule-jwt-1",
      requiredScopes: ["uploads:write"],
      audience: "api://uploads",
      requestBodyMode: "raw_json",
      requestBodyRawJson: '{"filename":"a.png","contentType":"image/png"}',
      responseMode: "raw_json",
      responseBodyRawJson: '{"uploadUrl":"https://...","key":"k"}',
      errorResponseBodyFields: [{ name: "error", type: "string", required: true }],
      interServiceProtocol: "http",
      connectedStorageNodeId: "storage-1",
      pipelineSteps: [
        {
          id: "st-storage",
          name: "Presign",
          type: "storage_operation",
          operationId: "getUploadPresignedUrl",
          outputVariable: "presign",
        },
        {
          id: "st-cond",
          name: "Check URL",
          type: "condition",
          runIf: {
            left: { kind: "body", field: "filename" },
            operator: "startsWith",
            right: { kind: "inline", value: "avatar" },
          },
          conditionExpr: {
            clauses: [
              {
                left: { kind: "step", stepId: "presign", field: "uploadUrl" },
                operator: "==",
                right: { kind: "inline", value: "" },
              },
            ],
            logic: "or",
          },
          thenSteps: [
            {
              id: "st-try",
              name: "Wrap",
              type: "try_catch",
              trySteps: [],
              catchSteps: [],
            },
          ],
        },
      ],
    }) as Record<string, unknown>;

    expect(rawInput.authRuleId).toBe("rule-jwt-1");
    expect(rawInput.requiredScopes).toEqual(["uploads:write"]);
    expect(rawInput.requestBodyMode).toBe("raw_json");
    expect(rawInput.responseBodyRawJson).toBe('{"uploadUrl":"https://...","key":"k"}');
    expect(rawInput.connectedStorageNodeId).toBe("storage-1");

    const enriched = enrichEndpointPipelineSteps(
      {
        id: "ep-presign",
        type: "POST",
        name: "/uploads/presign",
        requestBody: {
          fields: [{ name: "filename", type: "string", required: true }],
        },
        pipelineSteps: rawInput.pipelineSteps as PipelineStepLike[],
      },
      mockNodes,
    );

    const condStep = enriched.pipelineSteps?.[1];
    expect(condStep?.runIf).toEqual({
      left: { kind: "req_body", field: "filename" },
      operator: "starts_with",
      right: { kind: "inline", value: "avatar" },
    });
    expect(condStep?.conditionExpr).toEqual({
      left: { kind: "step_output", stepId: "st-storage", field: "uploadUrl" },
      operator: "eq",
      right: { kind: "inline", value: "" },
    });

    const sanitized = sanitizeEndpointDataForConvex({
      pipelineSteps: enriched.pipelineSteps,
    });
    const savedSteps = sanitized.pipelineSteps as Array<Record<string, unknown>>;
    for (const st of savedSteps) {
      expect(() => safePipelineStepSchema.parse(st)).not.toThrow();
    }
  });

  it("auto-maps prior storage/payments step outputs into subsequent db_operation & variable steps instead of fabricating req_body fields, and prints stepDetails in full detail", () => {
    const nodesWithEntity: NodeLike[] = [
      ...mockNodes,
      {
        id: "ent-files",
        type: "entity",
        data: {
          tableName: "files",
          columns: [
            { name: "id", type: "string", isPrimaryKey: true },
            { name: "key", type: "string", isNotNull: true },
            { name: "uploadUrl", type: "string", isNotNull: true },
          ],
        },
      },
    ];

    const enriched = enrichEndpointPipelineSteps(
      {
        id: "ep-file",
        type: "POST",
        name: "/files",
        requestBody: { id: "req-file", fields: [] },
        pipelineSteps: [
          {
            id: "s-store",
            name: "Presign Upload",
            type: "storage_operation",
            storageNodeId: "storage-1",
            operationId: "getUploadPresignedUrl",
            outputVariable: "presign",
          },
          {
            id: "s-var",
            name: "Extract Key",
            type: "variable",
            outputVariable: "fileKey",
            variableOperation: "declare",
            variableSource: { kind: "step_output", stepId: "presign", field: "key" },
          },
          {
            id: "s-db",
            name: "Save File",
            type: "db_operation",
            tableNodeId: "ent-files",
            operationId: "createFile",
            inputBindings: [],
          },
        ] as PipelineStepLike[],
      },
      nodesWithEntity,
    );

    const varStep = enriched.pipelineSteps?.[1];
    expect(varStep?.variableSource).toEqual({
      kind: "step_output",
      stepId: "s-store",
      field: "key",
    });

    const dbStep = enriched.pipelineSteps?.[2];
    expect(dbStep?.inputBindings).toEqual(
      expect.arrayContaining([
        { argName: "key", source: { kind: "step_output", stepId: "s-store", field: "key" } },
        { argName: "uploadUrl", source: { kind: "step_output", stepId: "s-store", field: "uploadUrl" } },
      ]),
    );
    expect(enriched.requestBody?.fields).toEqual([]);

    const fullCanvasText = formatCanvasState(
      {
        nodes: [{ id: "svc-1", nodeId: "svc-1", type: "service", data: { label: "Files API" } }],
        edges: [],
        endpoints: [
          {
            ...enriched,
            nodeId: "svc-1",
            pipelineSteps: enriched.pipelineSteps as PipelineStepLike[],
          } as Parameters<typeof formatCanvasState>[0] extends infer E
            ? E extends { endpoints?: Array<infer Ep> }
              ? Ep
              : never
            : never,
        ],
        events: [],
        identityProviders: [],
        testCases: [],
      },
      { detail: "full", includeToon: false },
    );
    expect(fullCanvasText).toContain("pipeline=[1:storage_operation:Presign Upload->presign");
    expect(fullCanvasText).toContain("stepDetails=[");
    expect(fullCanvasText).toContain("s-store:storage_operation->presign");
  });
});

describe("Frontend prior-step resolution, unique step IDs, and state variable type resolution", () => {
  it("resolves descriptive LLM stepId refs (e.g. step-create-channel-api) to the actual prior api_call step id and deduplicates step ids", () => {
    const steps = enrichActionSteps(
      [
        {
          type: "api_call",
          method: "POST",
          route: "/api/channels",
        },
        {
          type: "state_mutation",
          stateTargetKind: "store",
          stateStoreNodeId: "store-conv",
          stateKey: "channels",
          stateUpdateType: "append",
          stateValueSource: {
            kind: "prev_response",
            stepId: "step-create-channel-api",
            fieldPath: "channel",
          },
        },
        {
          type: "state_mutation",
          stateTargetKind: "store",
          stateStoreNodeId: "store-conv",
          stateKey: "activeChannelId",
          stateUpdateType: "set",
          stateValueSource: {
            kind: "prev_response",
            stepId: "step-create-channel-api",
            fieldPath: "channel.id",
          },
        },
      ],
      {
        nodes: [],
        endpoints: [],
        sectionStates: [],
      },
    );

    const apiStepId = steps[0]?.id;
    expect(apiStepId).toBeTruthy();
    expect(steps[1]?.stateValueSource).toEqual({
      kind: "prev_response",
      stepId: apiStepId,
      fieldPath: "channel",
    });
    expect(steps[2]?.stateValueSource).toEqual({
      kind: "prev_response",
      stepId: apiStepId,
      fieldPath: "channel.id",
    });

    // Duplicate explicit IDs within the same action get deduplicated
    const dupSteps = enrichActionSteps(
      [
        { id: "step-dup", type: "api_call", method: "GET", route: "/api/a" },
        { id: "step-dup", type: "api_call", method: "GET", route: "/api/b" },
      ],
      { nodes: [], endpoints: [], sectionStates: [] },
    );
    expect(dupSteps[0]?.id).toBe("step-dup");
    expect(dupSteps[1]?.id).not.toBe("step-dup");

    // Duplicate explicit IDs across nested/sibling branches also get deduplicated
    const nestedDupSteps = enrichActionSteps(
      [
        {
          id: "astep-cond",
          type: "condition",
          conditionExpr: "ok",
          thenSteps: [{ id: "astep-shared", type: "notification", notifyMessage: "yes" }],
          elseSteps: [{ id: "astep-shared", type: "notification", notifyMessage: "no" }],
        },
      ],
      { nodes: [], endpoints: [], sectionStates: [] },
    );
    expect(nestedDupSteps[0]?.thenSteps?.[0]?.id).toBe("astep-shared");
    expect(nestedDupSteps[0]?.elseSteps?.[0]?.id).not.toBe("astep-shared");
  });

  it("resolves untyped state variable types (any / any[]) against DB entity schemas and TypesNode, and flags unresolved untyped fields in audit", () => {
    const channelEntity: NodeLike = {
      id: "ent-channels",
      type: "entity",
      data: { label: "Channel", tableName: "channels" },
    };
    const msgTypesNode: NodeLike = {
      id: "types-global",
      type: "types",
      data: {
        types: [{ id: "type-msg-1", name: "ChatMessage", kind: "interface" }],
      },
    };

    const resolvedChannels = resolveStateVariableTypeAndRef({
      name: "channels",
      rawType: "any[]",
      nodes: [channelEntity, msgTypesNode],
    });
    expect(resolvedChannels).toEqual({
      type: "Channel[]",
      isArray: true,
      customTypeId: "type-entity-ent-channels",
      isUntyped: false,
    });

    const resolvedMessages = resolveStateVariableTypeAndRef({
      name: "messages",
      rawType: "any[]",
      nodes: [channelEntity, msgTypesNode],
    });
    expect(resolvedMessages.customTypeId).toBeUndefined();
    expect(resolvedMessages.isUntyped).toBe(true);

    const resolvedChatMessages = resolveStateVariableTypeAndRef({
      name: "chatMessages",
      rawType: "any[]",
      nodes: [channelEntity, msgTypesNode],
    });
    expect(resolvedChatMessages).toEqual({
      type: "ChatMessage[]",
      isArray: true,
      customTypeId: "type-msg-1",
      customTypeGroupId: "types-global",
      isUntyped: false,
    });

    // Scalar ID field must not be turned into an entity type
    const unresolvedId = resolveStateVariableTypeAndRef({
      name: "activeChannelId",
      rawType: "any",
      nodes: [channelEntity, msgTypesNode],
    });
    expect(unresolvedId.customTypeId).toBeUndefined();
    expect(unresolvedId.isUntyped).toBe(true);

    const auditWarnings = auditCanvasInvariants({
      rawNodes: [
        {
          nodeId: "store-1",
          type: "state_store",
          position: { x: 0, y: 0 },
          data: {
            label: "Conv Store",
            storeName: "useConvStore",
            fields: [{ id: "f-1", name: "items", type: "any[]", isArray: true }],
          },
        },
      ],
      rawEdges: [],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    });
    expect(auditWarnings.some((w) => w.includes('uses untyped "any[]"'))).toBe(true);
  });

  it("selects stateTargetFieldId, stateReducerName, and canonical stateActionName from StateStoreNode field reducer/actions", () => {
    const customStoreNode = {
      id: "store-chat",
      type: "state_store",
      position: { x: 0, y: 0 },
      data: {
        label: "useChatStore",
        storeName: "useChatStore",
        fields: [
          {
            id: "f-sending",
            name: "isSending",
            type: "boolean",
            reducer: "isSending_reducer",
            actions: ["replace", "toggle", "reset"],
          },
          {
            id: "f-messages",
            name: "messages",
            type: "ChatMessage[]",
            isArray: true,
            reducer: "messages_reducer",
            customReducerCode: `(prev, next) => { if (next?.action === "push_msg") return [...prev, next.payload]; return prev; }`,
          },
        ],
      },
    };

    const steps = enrichActionSteps(
      [
        {
          type: "state_mutation",
          stateTargetKind: "store",
          stateStoreNodeId: "useChatStore",
          stateKey: "isSending",
          stateUpdateType: "set",
          stateValueSource: { kind: "literal", value: "true" },
        },
        {
          type: "state_mutation",
          stateTargetKind: "store",
          stateStoreNodeId: "store-chat",
          stateKey: "messages",
          stateValueSource: { kind: "state_var", sourceType: "local", stateKey: "userMsg" },
        },
      ],
      {
        nodes: [customStoreNode],
        endpoints: [],
        sectionStates: [],
      },
    );

    expect(steps[0]?.stateStoreNodeId).toBe("store-chat");
    expect(steps[0]?.stateTargetFieldId).toBe("f-sending");
    expect(steps[0]?.stateReducerName).toBe("isSending_reducer");
    expect(steps[0]?.stateActionName).toBe("replace");
    expect(steps[0]?.stateUpdateType).toBe("replace");

    expect(steps[1]?.stateTargetFieldId).toBe("f-messages");
    expect(steps[1]?.stateReducerName).toBe("messages_reducer");
    expect(steps[1]?.stateActionName).toBe("push_msg");
    expect(steps[1]?.stateUpdateType).toBe("push_msg");
  });

  it("canonicalizes setter-style action names and surfaces StateStore action descriptions in get_webpage_actions", async () => {
    const storeNode = {
      id: "store-chat",
      type: "state_store",
      position: { x: 0, y: 0 },
      data: {
        label: "useAppStore",
        storeName: "useAppStore",
        fields: [
          {
            id: "f-sending",
            name: "isSending",
            type: "boolean",
            reducer: "isSending_reducer",
            actions: ["replace", "toggle", "reset"],
          },
          {
            id: "f-messages",
            name: "messages",
            type: "ChatMessage[]",
            isArray: true,
            reducer: "messages_reducer",
            customReducerCode: `// Appends a user message from chat input\nif (action === "addUserMessage") { return [...prev, next.payload]; }`,
            reducerInputFields: [{ name: "content", type: "string", required: true }],
          },
        ],
        actions: [
          {
            id: "sa-clear",
            name: "clearThread",
            targetFieldId: "f-messages",
            targetFieldName: "messages",
            actionType: "reset",
            description: "Clears all messages in the active conversation",
          },
        ],
      },
    };

    const steps = enrichActionSteps(
      [
        {
          type: "state_mutation",
          stateTargetKind: "store",
          stateStoreNodeId: "store-chat",
          stateKey: "isSending",
          stateActionName: "setIsSending",
          stateValueSource: { kind: "literal", value: "true" },
        },
        {
          type: "state_mutation",
          stateTargetKind: "store",
          stateStoreNodeId: "store-chat",
          stateKey: "messages",
          stateActionName: "appendUserMessage",
          statePayloadBindings: [
            { argName: "content", source: { kind: "state_var", sourceType: "local", stateKey: "chatInput" } },
          ],
        },
      ],
      {
        nodes: [storeNode],
        endpoints: [],
        sectionStates: [],
      },
    );

    expect(steps[0]?.stateActionName).toBe("replace");
    expect(steps[1]?.stateActionName).toBe("addUserMessage");

    const pageNode = {
      nodeId: "page-chat",
      type: "webPage",
      position: { x: 0, y: 0 },
      data: {
        label: "/chat",
        sections: [
          {
            id: "sec-main",
            name: "Main",
            actions: [
              {
                id: "act-send",
                name: "handleSend",
                event: "submit",
                actionSteps: steps.map((s, idx) => ({
                  ...s,
                  id: s.id || `astep-${idx}`,
                  order: s.order ?? idx + 1,
                })) as unknown as Parameters<typeof fetchAndFormatWebPageSlice>[0]["node"] extends { data?: { sections?: Array<{ actions?: Array<{ actionSteps?: infer A }> }> } } ? A : never,
              },
            ],
          },
        ],
      },
    };

    const actionsText = await fetchAndFormatWebPageSlice({
      convex: null,
      node: pageNode,
      slice: "actions",
      filter: { includeAll: true },
      allNodes: [
        {
          id: storeNode.id,
          type: storeNode.type,
          position: storeNode.position,
          fractionalIndex: "a0",
          data: storeNode.data,
        } as unknown as Parameters<typeof fetchAndFormatWebPageSlice>[0]["allNodes"] extends ReadonlyArray<infer T> | undefined ? T : never,
      ],
    });

    expect(actionsText).toContain("Available StateStore Actions");
    expect(actionsText).toContain("Appends a user message from chat input");
    expect(actionsText).toContain("Clears all messages in the active conversation");
    expect(actionsText).toContain("[payload: content:string]");
  });
});
