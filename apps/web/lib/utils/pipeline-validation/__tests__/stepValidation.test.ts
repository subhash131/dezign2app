import { describe, it, expect } from "vitest";
import {
  endpointReferencesHeader,
  getEmailSendStepValidationIssues,
  getLangGraphStepValidationIssues,
  getPaymentsOperationStepValidationIssues,
  getWebSocketEmitStepValidationIssues,
  getMissingEndpointHeaderFields,
  getStepEndpointSourceIssues,
  getStepValidationIssues,
  isBindingSourceConfigured,
  isStepInputUnconfigured,
} from "../stepValidation";
import {
  getEndpointPipelineValidationIssues,
  isEndpointPipelineUnconfigured,
} from "../endpointValidation";
import { isNodePipelineUnconfigured } from "../nodeValidation";
import { PipelineStepDraft } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/pipeline-step-editor/types";
import { Endpoint, BackendNode, EndpointWithNode } from "@/types/canvas";

describe("pipeline-validation: isBindingSourceConfigured", () => {
  it("treats whole payload (field: '') as configured for req_body", () => {
    expect(
      isBindingSourceConfigured({
        argName: "payload",
        source: { kind: "req_body", field: "" },
      }),
    ).toBe(true);
  });

  it("treats specific field path as configured for req_body", () => {
    expect(
      isBindingSourceConfigured({
        argName: "message",
        source: { kind: "req_body", field: "message" },
      }),
    ).toBe(true);
  });

  it("treats whole step output (field: '') as configured for step_output", () => {
    expect(
      isBindingSourceConfigured({
        argName: "payload",
        source: { kind: "step_output", stepId: "step-1", field: "" },
      }),
    ).toBe(true);
  });

  it("treats empty stepId as unconfigured for step_output", () => {
    expect(
      isBindingSourceConfigured({
        argName: "payload",
        source: { kind: "step_output", stepId: "", field: "" },
      }),
    ).toBe(false);
  });

  it("treats non-empty inline value as configured", () => {
    expect(
      isBindingSourceConfigured({
        argName: "key",
        source: { kind: "inline", value: "custom-value" },
      }),
    ).toBe(true);
  });

  it("treats empty inline value as unconfigured", () => {
    expect(
      isBindingSourceConfigured({
        argName: "key",
        source: { kind: "inline", value: "" },
      }),
    ).toBe(false);
  });
});

describe("pipeline-validation: isStepInputUnconfigured for realtime steps (sse / webhook_push)", () => {
  it("returns false (configured) when bound to whole event payload", () => {
    const step: PipelineStepDraft = {
      id: "step-push-1",
      name: "pushDelivery",
      type: "sse",
      enabled: true,
      clientDeliveryTargetPageId: "webpage-root",
      clientDeliveryEventName: "message.sent.notification",
      inputBindings: [
        {
          argName: "payload",
          source: { kind: "req_body", field: "" },
        },
      ],
    };

    expect(isStepInputUnconfigured(step, [])).toBe(false);
  });

  it("returns false (configured) when bound to individual schema fields", () => {
    const step: PipelineStepDraft = {
      id: "step-push-1",
      name: "pushDelivery",
      type: "sse",
      enabled: true,
      clientDeliveryTargetPageId: "webpage-root",
      clientDeliveryEventName: "message.sent.notification",
      inputBindings: [
        {
          argName: "message",
          source: { kind: "req_body", field: "message" },
        },
        {
          argName: "sender",
          source: { kind: "req_body", field: "sender" },
        },
        {
          argName: "conversation_id",
          source: { kind: "req_body", field: "conversation_id" },
        },
      ],
    };

    expect(isStepInputUnconfigured(step, [])).toBe(false);
  });

  it("returns true (unconfigured) when no input bindings exist", () => {
    const step: PipelineStepDraft = {
      id: "step-push-1",
      name: "pushDelivery",
      type: "sse",
      enabled: true,
      clientDeliveryTargetPageId: "webpage-root",
      inputBindings: [],
    };

    expect(isStepInputUnconfigured(step, [])).toBe(true);
  });

  it("returns true (unconfigured) when target page is missing", () => {
    const step: PipelineStepDraft = {
      id: "step-push-1",
      name: "pushDelivery",
      type: "sse",
      enabled: true,
      inputBindings: [
        {
          argName: "payload",
          source: { kind: "req_body", field: "" },
        },
      ],
    };

    expect(isStepInputUnconfigured(step, [])).toBe(true);
  });

  it("returns false (configured) when targeting a server node via sse or webhook_push", () => {
    const sseToServer: PipelineStepDraft = {
      id: "step-push-srv-1",
      name: "pushToWorker",
      type: "sse",
      enabled: true,
      clientDeliveryTargetType: "server",
      clientDeliveryTargetServerId: "worker-1",
      inputBindings: [
        {
          argName: "payload",
          source: { kind: "req_body", field: "" },
        },
      ],
    };

    const webhookToServer: PipelineStepDraft = {
      id: "step-push-srv-2",
      name: "pushWebhookToService",
      type: "webhook_push",
      enabled: true,
      clientDeliveryTargetType: "server",
      clientDeliveryTargetServerId: "service-2",
      inputBindings: [
        {
          argName: "payload",
          source: { kind: "req_body", field: "" },
        },
      ],
    };

    expect(isStepInputUnconfigured(sseToServer, [])).toBe(false);
    expect(isStepInputUnconfigured(webhookToServer, [])).toBe(false);
  });
});

describe("pipeline-validation: isStepInputUnconfigured for db_operation", () => {
  const mockTableNode: BackendNode = {
    id: "table-conversations",
    type: "entity",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "conversations",
      tableRef: "conversations",
      columns: [
        { name: "id", type: "string", isPrimaryKey: true },
        { name: "title", type: "string", isNotNull: true },
        { name: "description", type: "string", isNotNull: false },
      ],
    },
  };

  it("returns false (configured, no error) for findAll function with zero arguments", () => {
    const step: PipelineStepDraft = {
      id: "step-db-1",
      name: "findAllConversationsResult",
      type: "db_operation",
      enabled: true,
      tableNodeId: "table-conversations",
      operationId: "auto-find-all-conversations",
      functionRef: {
        name: "findAllConversations",
        importPath: "@workspace/db/helpers/conversations",
      },
      inputBindings: [],
    };

    expect(isStepInputUnconfigured(step, [mockTableNode])).toBe(false);
  });

  it("returns false (configured) for findAll function when optional limit/offset are mapped", () => {
    const step: PipelineStepDraft = {
      id: "step-db-1",
      name: "findAllConversationsResult",
      type: "db_operation",
      enabled: true,
      tableNodeId: "table-conversations",
      operationId: "auto-find-all-conversations",
      functionRef: {
        name: "findAllConversations",
        importPath: "@workspace/db/helpers/conversations",
      },
      inputBindings: [
        { argName: "limit", source: { kind: "inline", value: "20" } },
      ],
    };

    expect(isStepInputUnconfigured(step, [mockTableNode])).toBe(false);
  });

  it("returns true (unconfigured error) when create operation has fields with empty map (unconfigured source)", () => {
    const step: PipelineStepDraft = {
      id: "step-db-2",
      name: "createConversationResult",
      type: "db_operation",
      enabled: true,
      tableNodeId: "table-conversations",
      operationId: "auto-create-conversations",
      functionRef: {
        name: "createConversation",
        importPath: "@workspace/db/helpers/conversations",
      },
      // Pre-populated fields with empty map
      inputBindings: [
        { argName: "title", source: { kind: "req_body", field: "" } },
        { argName: "description", source: { kind: "req_body", field: "" } },
      ],
    };

    expect(isStepInputUnconfigured(step, [mockTableNode])).toBe(true);
  });

  it("returns false (configured, no error) when create operation fields are properly mapped", () => {
    const step: PipelineStepDraft = {
      id: "step-db-2",
      name: "createConversationResult",
      type: "db_operation",
      enabled: true,
      tableNodeId: "table-conversations",
      operationId: "auto-create-conversations",
      functionRef: {
        name: "createConversation",
        importPath: "@workspace/db/helpers/conversations",
      },
      inputBindings: [
        { argName: "title", source: { kind: "req_body", field: "title" } },
        { argName: "description", source: { kind: "req_body", field: "description" } },
      ],
    };

    expect(isStepInputUnconfigured(step, [mockTableNode])).toBe(false);
  });

  it("returns true (unconfigured error) when findById has empty map pk binding", () => {
    const step: PipelineStepDraft = {
      id: "step-db-3",
      name: "findConversationByIdResult",
      type: "db_operation",
      enabled: true,
      tableNodeId: "table-conversations",
      operationId: "auto-find-by-id-conversations",
      functionRef: {
        name: "findConversationById",
        importPath: "@workspace/db/helpers/conversations",
      },
      inputBindings: [
        { argName: "id", source: { kind: "req_params", field: "" } },
      ],
    };

    expect(isStepInputUnconfigured(step, [mockTableNode])).toBe(true);
  });

  it("returns false (configured, no error) when findById has properly mapped pk binding", () => {
    const step: PipelineStepDraft = {
      id: "step-db-3",
      name: "findConversationByIdResult",
      type: "db_operation",
      enabled: true,
      tableNodeId: "table-conversations",
      operationId: "auto-find-by-id-conversations",
      functionRef: {
        name: "findConversationById",
        importPath: "@workspace/db/helpers/conversations",
      },
      inputBindings: [
        { argName: "id", source: { kind: "req_params", field: "id" } },
      ],
    };

    expect(isStepInputUnconfigured(step, [mockTableNode])).toBe(false);
  });
});

describe("pipeline-validation: isStepInputUnconfigured for zero-arg transformer & redis", () => {
  it("returns false for transformer with empty inputSchema and zero bindings", () => {
    const step: PipelineStepDraft = {
      id: "step-tr-1",
      name: "transformResult",
      type: "transform",
      enabled: true,
      functionRef: {
        name: "noArgTransformer",
        importPath: "@/lib/transformers/noArgTransformer",
        inputSchema: [],
        returnSchema: [],
      },
      inputBindings: [],
    };

    expect(isStepInputUnconfigured(step, [])).toBe(false);
  });

  it("returns false for redis ping command with zero bindings", () => {
    const step: PipelineStepDraft = {
      id: "step-redis-1",
      name: "pingResult",
      type: "redis_operation",
      enabled: true,
      operationId: "ping",
      functionRef: {
        name: "redis.ping",
        importPath: "@workspace/primary-redis-cache",
      },
      inputBindings: [],
    };

    expect(isStepInputUnconfigured(step, [])).toBe(false);
  });
});

describe("pipeline-validation: isNodePipelineUnconfigured for db_ref vs entity", () => {
  const entityTableNode: BackendNode = {
    id: "table-conversations",
    type: "entity",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "conversations",
      columns: [
        { name: "id", type: "string", isPrimaryKey: true },
        { name: "title", type: "string", isNotNull: true },
      ],
    },
  };

  const dbRefNode: BackendNode = {
    id: "db-ref-1",
    type: "db_ref",
    position: { x: 0, y: 0 },
    fractionalIndex: "a1",
    data: {
      label: "conversations ref",
      tableRef: "table-conversations",
    },
  };

  const endpointWithUnmappedStep: EndpointWithNode = {
    id: "ep-1",
    nodeId: "service-1",
    name: "/conversations",
    type: "POST",
    pipelineSteps: [
      {
        id: "step-1",
        name: "createConversation",
        type: "db_operation",
        enabled: true,
        tableNodeId: "table-conversations",
        operationId: "create",
        inputBindings: [], // Missing required 'title'
      },
    ],
  };

  it("returns false for entity node (table / dbschema node) even when step is unmapped", () => {
    const hasError = isNodePipelineUnconfigured(
      "table-conversations",
      [entityTableNode, dbRefNode],
      [],
      [endpointWithUnmappedStep],
      [],
    );
    expect(hasError).toBe(false);
  });

  it("returns true for db_ref node (DatabaseTableRefNode) when step referencing the table is unmapped", () => {
    const hasError = isNodePipelineUnconfigured(
      "db-ref-1",
      [entityTableNode, dbRefNode],
      [],
      [endpointWithUnmappedStep],
      [],
    );
    expect(hasError).toBe(true);
  });
});

describe("pipeline-validation: transformer with empty / unconfigured input schema", () => {
  const emptyTransformerNode: BackendNode = {
    id: "transformer-empty",
    type: "transformer",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "generateUniqueId",
      functionName: "generateUniqueId",
      inputSchema: [],
      returnSchema: [{ id: "ret-slug", name: "slug", type: "string", required: true }],
    },
  };

  const emptyTransformerRefNode: BackendNode = {
    id: "ref-empty",
    type: "transformer_ref",
    position: { x: 0, y: 0 },
    fractionalIndex: "a1",
    data: {
      label: "generateUniqueId (Ref)",
      transformerRef: "transformer-empty",
    },
  };

  const endpointWithEmptyTransformerStep: EndpointWithNode = {
    id: "ep-1",
    nodeId: "service-1",
    name: "/generate-id",
    type: "POST",
    pipelineSteps: [
      {
        id: "step-1",
        name: "generateUniqueIdResult",
        type: "transform",
        enabled: true,
        transformerNodeId: "transformer-empty",
        functionRef: {
          name: "generateUniqueId",
          importPath: "@workspace/transformers/generateUniqueId",
          inputSchema: [],
        },
        inputBindings: [],
      },
    ],
  };

  it("returns false (no error) for step with empty input schema", () => {
    const step = endpointWithEmptyTransformerStep.pipelineSteps![0]!;
    expect(isStepInputUnconfigured(step, [emptyTransformerNode])).toBe(false);
  });

  it("returns false (no error banner) for TransformerNode when input schema is empty", () => {
    const hasError = isNodePipelineUnconfigured(
      "transformer-empty",
      [emptyTransformerNode],
      [],
      [endpointWithEmptyTransformerStep],
      [],
    );
    expect(hasError).toBe(false);
  });

  it("returns false (no error banner) for TransformerRefNode when master transformer input schema is empty", () => {
    const endpointWithRefStep: EndpointWithNode = {
      id: "ep-1",
      nodeId: "service-1",
      name: "/generate-id",
      type: "POST",
      pipelineSteps: [
        {
          id: "step-1",
          name: "generateUniqueIdResult",
          type: "transform",
          enabled: true,
          transformerNodeId: "ref-empty",
          functionRef: {
            name: "generateUniqueId",
            importPath: "@workspace/transformers/generateUniqueId",
          },
          inputBindings: [],
        },
      ],
    };

    const hasError = isNodePipelineUnconfigured(
      "ref-empty",
      [emptyTransformerNode, emptyTransformerRefNode],
      [],
      [endpointWithRefStep],
      [],
    );
    expect(hasError).toBe(false);
  });
});

describe("pipeline-validation: isStepInputUnconfigured for langgraph_invoke", () => {
  const mockAgentNode: BackendNode = {
    id: "agent-1",
    type: "langgraph",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "Support Agent",
      inputChannels: [
        { key: "query", type: "string", required: true, description: "User query" },
        { key: "session_context", type: "string", required: false },
      ],
      stateChannels: [
        { key: "messages", type: "messages", reducer: "add_messages" },
      ],
    },
  };

  it("returns true (unconfigured) when targetNodeId is missing", () => {
    const step: PipelineStepDraft = {
      id: "step-lg-1",
      name: "runAgent",
      type: "langgraph_invoke",
      enabled: true,
      langGraphTargetNodeId: "",
    };
    expect(isStepInputUnconfigured(step, [mockAgentNode])).toBe(true);
  });

  it("returns true (unconfigured) when target node does not exist in allNodes", () => {
    const step: PipelineStepDraft = {
      id: "step-lg-1",
      name: "runAgent",
      type: "langgraph_invoke",
      enabled: true,
      langGraphTargetNodeId: "non-existent-agent",
    };
    expect(isStepInputUnconfigured(step, [mockAgentNode])).toBe(true);
  });

  it("returns true (unconfigured) when required inputChannel is not mapped", () => {
    const step: PipelineStepDraft = {
      id: "step-lg-1",
      name: "runAgent",
      type: "langgraph_invoke",
      enabled: true,
      langGraphTargetNodeId: "agent-1",
      inputBindings: [
        { argName: "session_context", source: { kind: "req_body", field: "ctx" } },
      ],
    };
    expect(isStepInputUnconfigured(step, [mockAgentNode])).toBe(true);
  });

  it("returns false (configured) when required inputChannel is mapped in inputBindings", () => {
    const step: PipelineStepDraft = {
      id: "step-lg-1",
      name: "runAgent",
      type: "langgraph_invoke",
      enabled: true,
      langGraphTargetNodeId: "agent-1",
      inputBindings: [
        { argName: "query", source: { kind: "req_body", field: "userQuery" } },
      ],
    };
    expect(isStepInputUnconfigured(step, [mockAgentNode])).toBe(false);
  });

  it("returns false (configured) when required inputChannel is mapped in langGraphStateMapping", () => {
    const step: PipelineStepDraft = {
      id: "step-lg-1",
      name: "runAgent",
      type: "langgraph_invoke",
      enabled: true,
      langGraphTargetNodeId: "agent-1",
      langGraphStateMapping: {
        query: "body.userQuery",
      },
    };
    expect(isStepInputUnconfigured(step, [mockAgentNode])).toBe(false);
  });

  it("returns false (configured) when required message inputChannel is mapped in langGraphMessagesConfig", () => {
    const agentNodeWithMessageInput: BackendNode = {
      id: "agent-msg-1",
      type: "langgraph",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Chat Agent",
        inputChannels: [
          { key: "message", type: "string", required: true, stateChannelKey: "messages" },
        ],
        stateChannels: [{ key: "messages", type: "messages", reducer: "add_messages" }],
      },
    };

    const step: PipelineStepDraft = {
      id: "step-lg-msg",
      name: "runChatAgent",
      type: "langgraph_invoke",
      enabled: true,
      langGraphTargetNodeId: "agent-msg-1",
      langGraphMessagesConfig: {
        mode: "single",
        userMessageSource: "body.message",
      },
    };
    expect(isStepInputUnconfigured(step, [agentNodeWithMessageInput])).toBe(false);
  });

  it("returns false (configured) when required messages inputChannel is mapped in bulk langGraphMessagesConfig", () => {
    const agentNodeWithMessagesInput: BackendNode = {
      id: "agent-msgs-1",
      type: "langgraph",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Chat Agent",
        inputChannels: [
          { key: "messages", type: "messages", required: true },
        ],
        stateChannels: [{ key: "messages", type: "messages", reducer: "add_messages" }],
      },
    };

    const step: PipelineStepDraft = {
      id: "step-lg-msgs",
      name: "runChatAgent",
      type: "langgraph_invoke",
      enabled: true,
      langGraphTargetNodeId: "agent-msgs-1",
      langGraphMessagesConfig: {
        mode: "bulk",
        bulkMessagesSource: "body.messages",
      },
    };
    expect(isStepInputUnconfigured(step, [agentNodeWithMessagesInput])).toBe(false);
  });

  it("returns true (unconfigured) in history mode when threadId source is missing", () => {
    const step: PipelineStepDraft = {
      id: "step-lg-history-1",
      name: "getHistory",
      type: "langgraph_invoke",
      langGraphAction: "history",
      enabled: true,
      langGraphTargetNodeId: "agent-1",
      langGraphThreadIdSource: "",
    };
    expect(isStepInputUnconfigured(step, [mockAgentNode])).toBe(true);
  });

  it("returns false (configured) in history mode when target node and threadId source are configured", () => {
    const step: PipelineStepDraft = {
      id: "step-lg-history-2",
      name: "getHistory",
      type: "langgraph_invoke",
      langGraphAction: "history",
      enabled: true,
      langGraphTargetNodeId: "agent-1",
      langGraphThreadIdSource: "params.threadId",
    };
    // Note: mockAgentNode has required inputChannel "query", but in history mode it should NOT be required!
    expect(isStepInputUnconfigured(step, [mockAgentNode])).toBe(false);
  });
});

describe("pipeline-validation: auth_verify and req_headers validation", () => {
  const authVerifyStep: PipelineStepDraft = {
    id: "step-auth-1",
    name: "Verify Auth Token",
    type: "auth_verify",
    enabled: true,
    outputVariable: "verifiedAuth2",
    inputBindings: [
      { argName: "token", source: { kind: "req_headers", field: "authorization" } },
    ],
  };

  it("flags auth_verify as unconfigured when req_headers.authorization is missing from endpoint.headers", () => {
    const endpointWithoutHeader: Endpoint = {
      id: "ep-1",
      name: "/chat",
      type: "POST",
      requireAuth: false,
      headers: [],
      pipelineSteps: [authVerifyStep],
    };

    expect(getMissingEndpointHeaderFields(authVerifyStep, endpointWithoutHeader)).toEqual([
      "authorization",
    ]);
    expect(isStepInputUnconfigured(authVerifyStep, [], endpointWithoutHeader)).toBe(true);
    expect(isEndpointPipelineUnconfigured(endpointWithoutHeader, "srv-1", [], [])).toBe(true);
  });

  it("passes validation once Authorization header is declared on the endpoint (case-insensitive)", () => {
    const endpointWithHeader: Endpoint = {
      id: "ep-1",
      name: "/chat",
      type: "POST",
      requireAuth: false,
      headers: [
        {
          id: "hdr-1",
          name: "Authorization",
          type: "string",
          required: true,
        },
      ],
      pipelineSteps: [authVerifyStep],
    };

    expect(getMissingEndpointHeaderFields(authVerifyStep, endpointWithHeader)).toEqual([]);
    expect(isStepInputUnconfigured(authVerifyStep, [], endpointWithHeader)).toBe(false);
    expect(isEndpointPipelineUnconfigured(endpointWithHeader, "srv-1", [], [])).toBe(false);
  });

  it("passes validation when endpoint.requireAuth is true", () => {
    const protectedEndpoint: Endpoint = {
      id: "ep-1",
      name: "/chat",
      type: "POST",
      requireAuth: true,
      headers: [],
      pipelineSteps: [authVerifyStep],
    };

    expect(isStepInputUnconfigured(authVerifyStep, [], protectedEndpoint)).toBe(false);
    expect(isEndpointPipelineUnconfigured(protectedEndpoint, "srv-1", [], [])).toBe(false);
  });

  it("flags undeclared req_headers fields in other step types too", () => {
    const varStep: PipelineStepDraft = {
      id: "step-var-1",
      name: "Read API Key",
      type: "variable",
      enabled: true,
      outputVariable: "apiKey",
      variableOperation: "declare",
      variableSource: { kind: "req_headers", field: "x-api-key" },
    };

    const epMissing: Endpoint = {
      id: "ep-2",
      name: "/items",
      type: "GET",
      headers: [],
      pipelineSteps: [varStep],
    };
    const epWithKey: Endpoint = {
      ...epMissing,
      headers: [{ id: "h-key", name: "X-Api-Key", type: "string", required: true }],
    };

    expect(isStepInputUnconfigured(varStep, [], epMissing)).toBe(true);
    expect(isStepInputUnconfigured(varStep, [], epWithKey)).toBe(false);
  });

  it("detects authorization header references recursively via endpointReferencesHeader", () => {
    expect(endpointReferencesHeader([authVerifyStep], "authorization")).toBe(true);
    expect(endpointReferencesHeader([authVerifyStep], "x-other")).toBe(false);
  });
});

describe("pipeline-validation: isStepInputUnconfigured for email_send", () => {
  const emailNode = {
    id: "email-1",
    type: "email" as const,
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "Email",
      provider: "resend",
      templates: [
        {
          id: "tpl-welcome",
          name: "welcome",
          to: "{{email}}",
          subject: "Welcome to {{appName}}",
          html: "<p>Hi {{name}}</p>",
          variables: [
            { name: "email", type: "string" as const, required: true },
            { name: "appName", type: "string" as const, required: true },
            { name: "name", type: "string" as const, required: false },
          ],
        },
      ],
    },
  };

  const signupEndpoint: Endpoint = {
    id: "ep-signup",
    name: "/signup",
    type: "POST",
    requestBody: {
      id: "schema-ep-signup",
      mode: "field_builder",
      fields: [
        { id: "f-email", name: "email", type: "string", required: true },
        { id: "f-fullName", name: "fullName", type: "string", required: true },
      ],
    },
    pipelineSteps: [],
  };

  it("returns false (configured) when all required template variables map to valid fields", () => {
    const step: PipelineStepDraft = {
      id: "step-email-1",
      name: "Send welcome",
      type: "email_send",
      enabled: true,
      emailNodeId: "email-1",
      emailTemplateId: "tpl-welcome",
      inputBindings: [
        { argName: "email", source: { kind: "req_body", field: "email" } },
        { argName: "appName", source: { kind: "inline", value: "Dezign2App" } },
        { argName: "name", source: { kind: "req_body", field: "fullName" } },
      ],
    };

    expect(getEmailSendStepValidationIssues(step, [emailNode], signupEndpoint)).toEqual([]);
    expect(isStepInputUnconfigured(step, [emailNode], signupEndpoint)).toBe(false);
  });

  it("flags missing required template variables", () => {
    const step: PipelineStepDraft = {
      id: "step-email-2",
      name: "Send welcome",
      type: "email_send",
      enabled: true,
      emailNodeId: "email-1",
      emailTemplateId: "tpl-welcome",
      inputBindings: [
        { argName: "email", source: { kind: "req_body", field: "email" } },
      ],
    };

    expect(isStepInputUnconfigured(step, [emailNode], signupEndpoint)).toBe(true);
    expect(getEmailSendStepValidationIssues(step, [emailNode], signupEndpoint)).toContain(
      'Missing required template variable "appName".',
    );
  });

  it("flags incorrect req_body / unknown arg mappings", () => {
    const step: PipelineStepDraft = {
      id: "step-email-3",
      name: "Send welcome",
      type: "email_send",
      enabled: true,
      emailNodeId: "email-1",
      emailTemplateId: "tpl-welcome",
      inputBindings: [
        { argName: "email", source: { kind: "req_body", field: "missingBodyField" } },
        { argName: "appName", source: { kind: "inline", value: "Dezign2App" } },
        { argName: "staleVar", source: { kind: "inline", value: "x" } },
      ],
    };

    const issues = getEmailSendStepValidationIssues(step, [emailNode], signupEndpoint);
    expect(issues.some((i) => i.includes("missingBodyField"))).toBe(true);
    expect(issues.some((i) => i.includes("staleVar"))).toBe(true);
    expect(isStepInputUnconfigured(step, [emailNode], signupEndpoint)).toBe(true);
  });

  it("flags req_body field mappings when endpoint Request Body has no declared fields", () => {
    const emptyBodyEndpoint: Endpoint = {
      id: "ep-empty-body",
      name: "/signup",
      type: "POST",
      pipelineSteps: [],
    };
    const step: PipelineStepDraft = {
      id: "step-email-empty-body",
      name: "Send welcome",
      type: "email_send",
      enabled: true,
      emailNodeId: "email-1",
      emailTemplateId: "tpl-welcome",
      inputBindings: [
        { argName: "email", source: { kind: "req_body", field: "email" } },
        { argName: "appName", source: { kind: "req_body", field: "appName" } },
      ],
    };

    const issues = getEmailSendStepValidationIssues(step, [emailNode], emptyBodyEndpoint);
    expect(issues.some((i) => i.includes("has no declared fields"))).toBe(true);
    expect(isStepInputUnconfigured(step, [emailNode], emptyBodyEndpoint)).toBe(true);
  });

  it("flags missing Email node or deleted template", () => {
    const step: PipelineStepDraft = {
      id: "step-email-4",
      name: "Send deleted",
      type: "email_send",
      enabled: true,
      emailNodeId: "email-1",
      emailTemplateId: "tpl-deleted",
      inputBindings: [],
    };

    expect(isStepInputUnconfigured(step, [emailNode], signupEndpoint)).toBe(true);
    expect(isStepInputUnconfigured(step, [], signupEndpoint)).toBe(true);
  });

  it("flags invalid inline email addresses and comma-separated recipient lists", () => {
    const stepInvalidInline: PipelineStepDraft = {
      id: "step-email-bad-inline",
      name: "Send welcome",
      type: "email_send",
      enabled: true,
      emailNodeId: "email-1",
      emailTemplateId: "tpl-welcome",
      inputBindings: [
        { argName: "email", source: { kind: "inline", value: "a@b.com, c@d.com" } },
        { argName: "appName", source: { kind: "inline", value: "Dezign2App" } },
      ],
    };

    const issues = getEmailSendStepValidationIssues(stepInvalidInline, [emailNode], signupEndpoint);
    expect(issues.some((i) => i.includes("Use ';' instead of ','"))).toBe(true);

    const stepValidSemicolon: PipelineStepDraft = {
      ...stepInvalidInline,
      inputBindings: [
        { argName: "email", source: { kind: "inline", value: "a@b.com; c@d.com" } },
        { argName: "appName", source: { kind: "inline", value: "Dezign2App" } },
      ],
    };
    expect(getEmailSendStepValidationIssues(stepValidSemicolon, [emailNode], signupEndpoint)).toEqual([]);
  });
});

describe("pipeline-validation: payments_operation step validation", () => {
  const paymentsNode: BackendNode = {
    id: "pay-1",
    type: "payments",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: { label: "Creem", provider: "creem" },
  };

  it("flags missing Payments node or missing required action arguments", () => {
    const stepNoNode: PipelineStepDraft = {
      id: "step-pay-1",
      name: "Create Checkout",
      type: "payments_operation",
      enabled: true,
      paymentsNodeId: "pay-missing",
      paymentsAction: "create_checkout",
      inputBindings: [
        { argName: "productId", source: { kind: "inline", value: "prod_123" } },
      ],
    };

    expect(getPaymentsOperationStepValidationIssues(stepNoNode, [paymentsNode])).toEqual([
      "Payments (Creem) node is missing or disconnected.",
    ]);
    expect(isStepInputUnconfigured(stepNoNode, [paymentsNode])).toBe(true);

    const stepMissingArgs: PipelineStepDraft = {
      id: "step-pay-2",
      name: "Debit Credits",
      type: "payments_operation",
      enabled: true,
      paymentsNodeId: "pay-1",
      paymentsAction: "debit_account",
      inputBindings: [
        { argName: "accountId", source: { kind: "req_body", field: "accountId" } },
      ],
    };
    const issues = getPaymentsOperationStepValidationIssues(stepMissingArgs, [paymentsNode]);
    expect(issues.some((i) => i.includes('"amount"'))).toBe(true);
    expect(isStepInputUnconfigured(stepMissingArgs, [paymentsNode])).toBe(true);
  });

  it("validates either-or fields for get_customer / get_discount and accepts complete configs", () => {
    const getCustomerMissing: PipelineStepDraft = {
      id: "step-pay-cust",
      name: "Get Customer",
      type: "payments_operation",
      enabled: true,
      paymentsNodeId: "pay-1",
      paymentsAction: "get_customer",
      inputBindings: [],
    };
    expect(
      getPaymentsOperationStepValidationIssues(getCustomerMissing, [paymentsNode]).some((i) =>
        i.includes("customerId"),
      ),
    ).toBe(true);

    const validCheckout: PipelineStepDraft = {
      id: "step-pay-ok",
      name: "Create Checkout",
      type: "payments_operation",
      enabled: true,
      paymentsNodeId: "pay-1",
      paymentsAction: "create_checkout",
      inputBindings: [
        { argName: "productId", source: { kind: "inline", value: "prod_pro" } },
        { argName: "email", source: { kind: "req_body", field: "email" } },
        { argName: "units", source: { kind: "inline", value: "2" } },
      ],
    };
    expect(getPaymentsOperationStepValidationIssues(validCheckout, [paymentsNode])).toEqual([]);
    expect(isStepInputUnconfigured(validCheckout, [paymentsNode])).toBe(false);
  });
});

describe("pipeline-validation: endpoint contract mapping errors (langgraph_invoke & generic steps)", () => {
  const memoryAgent: BackendNode = {
    id: "agent-mem",
    type: "langgraph",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "AIConsultantAgent",
      memoryConfig: { enabled: true, checkpointer: "postgres" },
      stateChannels: [{ key: "messages", type: "messages", reducer: "add_messages" }],
    },
  };

  it("flags endpoint when langgraph_invoke with memory lacks thread_id on req.body or pathParams", () => {
    const endpointMissingThreadId: Endpoint = {
      id: "ep-chat",
      name: "/chat",
      type: "POST",
      requestBody: {
        id: "rb-1",
        fields: [{ id: "f-msg", name: "message", type: "string", required: true }],
      },
      pathParams: [],
      pipelineSteps: [
        {
          id: "step-lg",
          name: "Invoke AI Agent",
          type: "langgraph_invoke",
          enabled: true,
          langGraphTargetNodeId: "agent-mem",
          langGraphThreadIdSource: "body.thread_id",
          langGraphMessagesConfig: { mode: "single", userMessageSource: "body.message" },
        },
      ],
    };

    const step = endpointMissingThreadId.pipelineSteps![0]!;
    const issues = getLangGraphStepValidationIssues(step, [memoryAgent], endpointMissingThreadId);
    expect(issues.some((i) => i.includes("thread_id"))).toBe(true);
    expect(isStepInputUnconfigured(step, [memoryAgent], endpointMissingThreadId)).toBe(true);
    expect(isEndpointPipelineUnconfigured(endpointMissingThreadId, "srv-1", [memoryAgent], [])).toBe(true);
    expect(
      getEndpointPipelineValidationIssues(endpointMissingThreadId, "srv-1", [memoryAgent], []).some((i) =>
        i.includes("thread_id"),
      ),
    ).toBe(true);
  });

  it("flags endpoint when langGraphThreadIdSource is unset on memory-enabled agent", () => {
    const endpointWithoutBody: Endpoint = {
      id: "ep-chat-2",
      name: "/chat",
      type: "POST",
      pipelineSteps: [
        {
          id: "step-lg-unset",
          name: "Invoke AI Agent",
          type: "langgraph_invoke",
          enabled: true,
          langGraphTargetNodeId: "agent-mem",
          langGraphMessagesConfig: { mode: "single", userMessageSource: "body.message" },
        },
      ],
    };

    const step = endpointWithoutBody.pipelineSteps![0]!;
    const issues = getLangGraphStepValidationIssues(step, [memoryAgent], endpointWithoutBody);
    expect(issues.some((i) => i.includes("thread_id"))).toBe(true);
    expect(issues.some((i) => i.includes("message"))).toBe(true);
    expect(isEndpointPipelineUnconfigured(endpointWithoutBody, "srv-1", [memoryAgent], [])).toBe(true);
  });

  it("flags endpoint when langGraphThreadIdSource points to missing path param, query param, or header", () => {
    const baseEp: Endpoint = {
      id: "ep-chat-3",
      name: "/chat",
      type: "POST",
      requestBody: {
        id: "rb-3",
        fields: [{ id: "f-msg", name: "message", type: "string", required: true }],
      },
      pathParams: [],
      queryParams: [],
      headers: [],
    };

    const stepMissingPath: PipelineStepDraft = {
      id: "step-path",
      name: "Invoke AI Agent",
      type: "langgraph_invoke",
      enabled: true,
      langGraphTargetNodeId: "agent-mem",
      langGraphThreadIdSource: "params.threadId",
      langGraphMessagesConfig: { mode: "single", userMessageSource: "body.message" },
    };
    expect(isStepInputUnconfigured(stepMissingPath, [memoryAgent], baseEp)).toBe(true);
    expect(
      getLangGraphStepValidationIssues(stepMissingPath, [memoryAgent], baseEp)[0],
    ).toContain('Path parameter "threadId" does not exist');

    const stepMissingQuery: PipelineStepDraft = {
      ...stepMissingPath,
      langGraphThreadIdSource: "query.thread_id",
    };
    expect(isStepInputUnconfigured(stepMissingQuery, [memoryAgent], baseEp)).toBe(true);
    expect(
      getLangGraphStepValidationIssues(stepMissingQuery, [memoryAgent], baseEp)[0],
    ).toContain('Query parameter "thread_id" does not exist');

    const stepMissingHeader: PipelineStepDraft = {
      ...stepMissingPath,
      langGraphThreadIdSource: "headers.x-thread-id",
    };
    expect(isStepInputUnconfigured(stepMissingHeader, [memoryAgent], baseEp)).toBe(true);
    expect(
      getLangGraphStepValidationIssues(stepMissingHeader, [memoryAgent], baseEp)[0],
    ).toContain('Header "x-thread-id" is not declared');
  });

  it("passes validation when thread_id and message are declared on endpoint contract", () => {
    const validEndpoint: Endpoint = {
      id: "ep-valid",
      name: "/chats/:threadId",
      type: "POST",
      pathParams: [{ id: "p-1", name: "threadId", type: "string", required: true }],
      requestBody: {
        id: "rb-valid",
        fields: [{ id: "f-msg", name: "message", type: "string", required: true }],
      },
      pipelineSteps: [
        {
          id: "step-ok",
          name: "Invoke AI Agent",
          type: "langgraph_invoke",
          enabled: true,
          langGraphTargetNodeId: "agent-mem",
          langGraphThreadIdSource: "params.threadId",
          langGraphMessagesConfig: { mode: "single", userMessageSource: "body.message" },
        },
      ],
    };

    const step = validEndpoint.pipelineSteps![0]!;
    expect(getLangGraphStepValidationIssues(step, [memoryAgent], validEndpoint)).toEqual([]);
    expect(isStepInputUnconfigured(step, [memoryAgent], validEndpoint)).toBe(false);
    expect(isEndpointPipelineUnconfigured(validEndpoint, "srv-1", [memoryAgent], [])).toBe(false);
  });

  it("validates history mode thread_id against endpoint pathParams and avoids false positives on prior step vars", () => {
    const historyEpMissingParam: Endpoint = {
      id: "ep-hist-bad",
      name: "/history",
      type: "GET",
      pathParams: [],
      pipelineSteps: [
        {
          id: "step-hist",
          name: "Get History",
          type: "langgraph_invoke",
          langGraphAction: "history",
          enabled: true,
          langGraphTargetNodeId: "agent-mem",
          langGraphThreadIdSource: "params.threadId",
        },
      ],
    };

    expect(
      isEndpointPipelineUnconfigured(historyEpMissingParam, "srv-1", [memoryAgent], []),
    ).toBe(true);

    const historyEpValid: Endpoint = {
      ...historyEpMissingParam,
      name: "/history/:threadId",
      pathParams: [{ id: "p-tid", name: "threadId", type: "string", required: true }],
    };
    expect(
      isEndpointPipelineUnconfigured(historyEpValid, "srv-1", [memoryAgent], []),
    ).toBe(false);

    // Prior-step variable name (no body./params./query./headers. prefix) must NOT be flagged as missing body field
    const invokeWithPriorVar: PipelineStepDraft = {
      id: "step-prior",
      name: "Invoke AI Agent",
      type: "langgraph_invoke",
      enabled: true,
      langGraphTargetNodeId: "agent-mem",
      langGraphThreadIdSource: "createdSession.id",
      langGraphMessagesConfig: { mode: "single", userMessageSource: "body.message" },
    };
    const epWithMsg: Endpoint = {
      id: "ep-msg-only",
      name: "/chat",
      type: "POST",
      requestBody: {
        id: "rb-m",
        fields: [{ id: "f-m", name: "message", type: "string", required: true }],
      },
    };
    expect(getLangGraphStepValidationIssues(invokeWithPriorVar, [memoryAgent], epWithMsg)).toEqual([]);
  });

  it("flags non-LangGraph steps referencing missing req_body or req_params fields on an endpoint", () => {
    const varStep: PipelineStepDraft = {
      id: "step-var-bad",
      name: "Extract thread",
      type: "variable",
      enabled: true,
      outputVariable: "tid",
      variableOperation: "declare",
      variableSource: { kind: "req_params", field: "threadId" },
    };
    const ep: Endpoint = {
      id: "ep-var",
      name: "/items",
      type: "GET",
      pathParams: [],
      pipelineSteps: [varStep],
    };

    expect(getStepEndpointSourceIssues(varStep, ep)).toEqual([
      'tid: Path parameter "threadId" does not exist on this endpoint.',
    ]);
    expect(isStepInputUnconfigured(varStep, [], ep)).toBe(true);
    expect(isEndpointPipelineUnconfigured(ep, "srv-1", [], [])).toBe(true);
  });
});

describe("pipeline-validation: websocket_emit step", () => {
  const wsNode = {
    id: "ws-emit-node",
    type: "websocket",
    data: {
      label: "ChatWS",
      engine: "socket.io",
      emitters: [
        {
          id: "em-msg",
          name: "chat:message",
          eventNames: ["chat:message"],
          action: "emit",
          payloadSchema: {
            fields: [
              { id: "f-text", name: "text", type: "string", required: true },
              { id: "f-room", name: "room", type: "string", required: false },
            ],
          },
        },
      ],
    },
  };

  it("reports issues when websocketNodeId or websocketResourceId is missing", () => {
    const missingNodeStep: PipelineStepDraft = {
      id: "step-wse-1",
      name: "Emit",
      type: "websocket_emit",
      enabled: true,
      inputBindings: [],
    };
    expect(getWebSocketEmitStepValidationIssues(missingNodeStep, [wsNode])).toContain(
      "Target WebSocket node is required.",
    );

    const missingEmitterStep: PipelineStepDraft = {
      id: "step-wse-2",
      name: "Emit",
      type: "websocket_emit",
      enabled: true,
      websocketNodeId: "ws-emit-node",
      inputBindings: [],
    };
    expect(getWebSocketEmitStepValidationIssues(missingEmitterStep, [wsNode])).toContain(
      "Target WebSocket emitter is required.",
    );
  });

  it("reports issue when required payload field binding is missing", () => {
    const stepMissingRequired: PipelineStepDraft = {
      id: "step-wse-3",
      name: "Emit chat:message",
      type: "websocket_emit",
      enabled: true,
      websocketNodeId: "ws-emit-node",
      websocketResourceId: "em-msg",
      inputBindings: [
        { argName: "room", source: { kind: "req_body", field: "room" } },
      ],
    };
    expect(getWebSocketEmitStepValidationIssues(stepMissingRequired, [wsNode])).toContain(
      'Required emitter field "text" is not configured.',
    );
    expect(isStepInputUnconfigured(stepMissingRequired, [wsNode])).toBe(true);
  });

  it("passes validation when emitter and required payload bindings are configured", () => {
    const validStep: PipelineStepDraft = {
      id: "step-wse-4",
      name: "Emit chat:message",
      type: "websocket_emit",
      enabled: true,
      websocketNodeId: "ws-emit-node",
      websocketResourceId: "em-msg",
      outputVariable: "wsEmitResult",
      inputBindings: [
        { argName: "text", source: { kind: "req_body", field: "text" } },
      ],
    };
    expect(getWebSocketEmitStepValidationIssues(validStep, [wsNode])).toEqual([]);
    expect(isStepInputUnconfigured(validStep, [wsNode])).toBe(false);
  });
});

describe("pipeline-validation: build-parity db_operation hydration & AuthUser checks", () => {
  const pgDbNode: BackendNode = {
    id: "db-pg",
    type: "database",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: { label: "Primary DB", dbEngine: "postgres" },
  };

  const messageEntityWithoutOps: BackendNode = {
    id: "ent-message",
    type: "entity",
    position: { x: 0, y: 0 },
    fractionalIndex: "a1",
    data: {
      label: "message",
      databaseId: "db-pg",
      columns: [
        { name: "id", type: "uuid", isPrimaryKey: true },
        { name: "channelId", type: "uuid", isNotNull: true },
        { name: "parentMessageId", type: "uuid", isNotNull: false },
        { name: "createdAt", type: "timestamptz", isNotNull: false },
      ],
      indexes: [
        { name: "idx_message_channel_created_at", columns: "channelId, createdAt" },
        { name: "idx_message_parent_message_id", columns: "parentMessageId" },
      ],
    },
  };

  const messageRefNode: BackendNode = {
    id: "db-ref-message",
    type: "db_ref",
    position: { x: 0, y: 0 },
    fractionalIndex: "a2",
    data: { label: "message", tableRef: "ent-message" },
  };

  it("flags nonexistent DB helper names even when entity.data.dbOperations is not persisted yet without mutating nodes", () => {
    const epMissing: EndpointWithNode = {
      id: "ep-thread",
      nodeId: "svc-conv",
      name: "/api/messages/:messageId/thread",
      type: "GET",
      pathParams: [{ id: "p-1", name: "messageId", type: "string", required: true }],
      pipelineSteps: [
        {
          id: "step-thread",
          name: "Fetch Thread Replies",
          type: "db_operation",
          enabled: true,
          tableNodeId: "db-ref-message",
          operationId: "findThreadReplies",
          functionRef: {
            name: "findThreadReplies",
            importPath: "@workspace/db/helpers/message",
          },
          inputBindings: [
            { argName: "messageId", source: { kind: "req_params", field: "messageId" } },
          ],
        },
      ],
    };

    expect(
      isEndpointPipelineUnconfigured(
        epMissing,
        "svc-conv",
        [pgDbNode, messageEntityWithoutOps, messageRefNode],
        [],
      ),
    ).toBe(true);
    const issues = getEndpointPipelineValidationIssues(
      epMissing,
      "svc-conv",
      [pgDbNode, messageEntityWithoutOps, messageRefNode],
      [],
    );
    expect(
      issues.some((i) => i.includes('Database operation "findThreadReplies" does not exist')),
    ).toBe(true);
    expect(
      isNodePipelineUnconfigured(
        "db-ref-message",
        [pgDbNode, messageEntityWithoutOps, messageRefNode],
        [],
        [epMissing],
        [],
      ),
    ).toBe(true);
    // Ensure validation never mutates Zustand store nodes
    expect(messageEntityWithoutOps.data.dbOperations).toBeUndefined();

    const epValid: EndpointWithNode = {
      ...epMissing,
      pipelineSteps: [
        {
          ...epMissing.pipelineSteps![0]!,
          operationId: "findAllMessagesByParentMessageId",
          functionRef: {
            name: "findAllMessagesByParentMessageId",
            importPath: "@workspace/db/helpers/message",
          },
          inputBindings: [
            { argName: "parentMessageId", source: { kind: "req_params", field: "messageId" } },
          ],
        },
      ],
    };

    expect(
      isEndpointPipelineUnconfigured(
        epValid,
        "svc-conv",
        [pgDbNode, messageEntityWithoutOps, messageRefNode],
        [],
      ),
    ).toBe(false);
    expect(
      isNodePipelineUnconfigured(
        "db-ref-message",
        [pgDbNode, messageEntityWithoutOps, messageRefNode],
        [],
        [epValid],
        [],
      ),
    ).toBe(false);
  });

  it("flags endpoint when websocket_emit binds undeclared auth.createdAt to required string field", () => {
    const wsNode: BackendNode = {
      id: "ws-slack",
      type: "websocket",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "SlackWS",
        emitters: [
          {
            id: "em-msg-new",
            name: "message.new",
            payloadSchema: {
              id: "ps-msg-new",
              fields: [
                { id: "f-sender", name: "senderId", type: "string", required: true },
                { id: "f-created", name: "createdAt", type: "string", required: true },
              ],
            },
          },
        ],
      },
    };

    const ep: EndpointWithNode = {
      id: "ep-send",
      nodeId: "svc-conv",
      name: "/api/channels/:channelId/messages",
      type: "POST",
      requireAuth: true,
      pipelineSteps: [
        {
          id: "step-emit",
          name: "Emit message.new",
          type: "websocket_emit",
          enabled: true,
          websocketNodeId: "ws-slack",
          websocketResourceId: "em-msg-new",
          inputBindings: [
            { argName: "senderId", source: { kind: "auth", field: "userId" } },
            { argName: "createdAt", source: { kind: "auth", field: "createdAt" } },
          ],
        },
      ],
    };

    expect(isEndpointPipelineUnconfigured(ep, "svc-conv", [wsNode], [])).toBe(true);
    expect(
      getEndpointPipelineValidationIssues(ep, "svc-conv", [wsNode], []).some((i) =>
        i.includes("createdAt"),
      ),
    ).toBe(true);
  });

  it("flags return_response returning wrapped { body } when declared responseBody expects top-level fields", () => {
    const svcNode: BackendNode = {
      id: "svc-calc",
      type: "service",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "Calculator API" },
    };
    const ep: EndpointWithNode = {
      id: "ep-chat",
      nodeId: "svc-calc",
      name: "/api/agent/chat",
      type: "POST",
      responseBody: {
        id: "rb-chat",
        fields: [
          { id: "f-reply", name: "reply", type: "string", required: true },
          { id: "f-btn", name: "buttonSequence", type: "string[]", required: true },
          { id: "f-disp", name: "calculatorDisplay", type: "string", required: true },
        ],
      },
      pipelineSteps: [
        { id: "invoke_agent", name: "Invoke Calculator AI Agent", type: "langgraph_invoke", enabled: true },
        {
          id: "return_200",
          name: "Return Agent Response",
          type: "return_response",
          enabled: true,
          inputBindings: [{ argName: "body", source: { kind: "step_output", stepId: "invoke_agent" } }],
        },
      ],
    };

    const returnStep = ep.pipelineSteps![1]!;
    expect(isStepInputUnconfigured(returnStep, [svcNode], ep)).toBe(true);
    expect(
      getStepValidationIssues(returnStep, [svcNode], ep).some((m) =>
        m.includes("mismatches declared responseBody fields [reply, buttonSequence, calculatorDisplay]"),
      ),
    ).toBe(true);
    expect(isEndpointPipelineUnconfigured(ep, "svc-calc", [svcNode], [])).toBe(true);
    expect(
      getEndpointPipelineValidationIssues(ep, "svc-calc", [svcNode], []).some((m) =>
        m.includes("mismatches declared responseBody fields [reply, buttonSequence, calculatorDisplay]"),
      ),
    ).toBe(true);
    expect(isNodePipelineUnconfigured("svc-calc", [svcNode], [], [ep], [])).toBe(true);
  });
});



