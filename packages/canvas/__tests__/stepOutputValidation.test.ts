import { describe, expect, it } from "vitest";
import {
  getDbOperationStepValidationIssues,
  getEndpointPipelineValidationIssues,
  getNodePipelineValidationIssues,
  getPriorStepDeclaredOutputPaths,
  getStepEndpointSourceIssues,
  getStepOutputSourceIssues,
  getStepValidationIssues,
  getWebSocketEmitStepValidationIssues,
  isNodePipelineUnconfigured,
  isStepInputUnconfigured,
  type ValidationNodeLike,
} from "../pipelineStepValidation";

const mockNodes: ValidationNodeLike[] = [
  {
    id: "ent-uploads",
    type: "entity",
    data: {
      tableName: "uploads",
      columns: [
        { name: "id", type: "string", isPrimaryKey: true },
        { name: "fileKey", type: "string", isNotNull: true },
        { name: "userId", type: "string", isNotNull: true },
      ],
    },
  },
  {
    id: "tx-summary",
    type: "transformer",
    data: {
      functionName: "buildSummary",
      returnSchemaMode: "raw_json",
      returnSchemaRawJson: '{"total": 100, "meta": {"currency": "USD"}}',
    },
  },
  {
    id: "ext-api",
    type: "external",
    data: {
      label: "Stripe",
      endpoints: [
        {
          id: "ext-ep-charge",
          name: "/charges",
          type: "POST",
          responseBody: {
            fields: [{ name: "chargeId", type: "string" }],
            rawJson: '{"chargeId": "ch_1", "receiptUrl": "https://..."}',
          },
        },
      ],
    },
  },
];

describe("stepOutputContract & getStepValidationIssues", () => {
  it("resolves declared output fields across storage, db, transform, external, payments, and langgraph steps", () => {
    const storagePaths = getPriorStepDeclaredOutputPaths(
      {
        id: "s-storage",
        name: "Presign Upload",
        type: "storage_operation",
        operationId: "getUploadPresignedUrl",
      },
      mockNodes,
    );
    expect(storagePaths.isOpenEnded).toBe(false);
    expect(storagePaths.paths.map((p) => p.path)).toEqual(
      expect.arrayContaining(["uploadUrl", "presignedUrl", "key", "bucket"]),
    );

    const extPaths = getPriorStepDeclaredOutputPaths(
      {
        id: "s-ext",
        name: "Charge",
        type: "external_call",
        externalNodeId: "ext-api",
        externalEndpointId: "ext-ep-charge",
      },
      mockNodes,
    );
    expect(extPaths.isOpenEnded).toBe(false);
    expect(extPaths.paths.map((p) => p.path)).toEqual(
      expect.arrayContaining(["chargeId", "receiptUrl", "success", "error.message"]),
    );

    const txPaths = getPriorStepDeclaredOutputPaths(
      {
        id: "s-tx",
        name: "Summarize",
        type: "transform",
        transformerNodeId: "tx-summary",
      },
      mockNodes,
    );
    expect(txPaths.isOpenEnded).toBe(false);
    expect(txPaths.paths.map((p) => p.path)).toEqual(
      expect.arrayContaining(["total", "meta", "meta.currency"]),
    );

    const payPaths = getPriorStepDeclaredOutputPaths(
      {
        id: "s-pay",
        name: "Checkout",
        type: "payments_operation",
        paymentsAction: "create_checkout",
      },
      mockNodes,
    );
    expect(payPaths.isOpenEnded).toBe(false);
    expect(payPaths.paths.map((p) => p.path)).toEqual(
      expect.arrayContaining(["id", "checkoutUrl", "status"]),
    );
  });

  it("flags nonexistent step_output fields, missing/later stepIds, and cacheMiss.writeBackInputBindings errors", () => {
    const endpoint = {
      id: "ep-1",
      name: "/uploads",
      type: "POST",
      requestBody: {
        fields: [{ name: "fileName", type: "string", required: true }],
      },
      pipelineSteps: [
        {
          id: "step-storage",
          name: "Get Upload URL",
          type: "storage_operation" as const,
          operationId: "getUploadPresignedUrl",
          outputVariable: "presign",
        },
        {
          id: "step-cond",
          name: "Branch",
          type: "condition" as const,
          conditionExpr: {
            left: { kind: "step_output" as const, stepId: "step-storage", field: "ghostProp" },
            operator: "truthy" as const,
          },
          thenSteps: [
            {
              id: "step-db",
              name: "Insert Upload",
              type: "db_operation" as const,
              tableNodeId: "ent-uploads",
              operationId: "createUpload",
              inputBindings: [
                {
                  argName: "fileKey",
                  source: {
                    kind: "step_output" as const,
                    stepId: "step-storage",
                    field: "key",
                  },
                },
                {
                  argName: "userId",
                  source: {
                    kind: "step_output" as const,
                    stepId: "step-later",
                    field: "id",
                  },
                },
              ],
            },
          ],
        },
        {
          id: "step-later",
          name: "Later Redis Step",
          type: "redis_operation" as const,
          cacheMiss: {
            enabled: true,
            action: "fallback_db" as const,
            writeBackInputBindings: [
              {
                argName: "missingBody",
                source: { kind: "req_body" as const, field: "doesNotExist" },
              },
            ],
          },
        },
      ],
    };

    const condIssues = getStepOutputSourceIssues(
      endpoint.pipelineSteps[1]!,
      mockNodes,
      endpoint,
    );
    expect(condIssues.some((m) => m.includes('Field "ghostProp" does not exist'))).toBe(true);

    const dbIssues = getStepValidationIssues(
      endpoint.pipelineSteps[1]!.thenSteps![0]!,
      mockNodes,
      endpoint,
    );
    expect(dbIssues.some((m) => m.includes('"key"'))).toBe(false);
    expect(
      dbIssues.some((m) => m.includes('missing or later step "step-later"')),
    ).toBe(true);

    const redisIssues = getStepValidationIssues(
      endpoint.pipelineSteps[2]!,
      mockNodes,
      endpoint,
    );
    expect(
      redisIssues.some((m) => m.includes('Field "doesNotExist" is not declared in Request Body')),
    ).toBe(true);
  });

  it("computes shared node and endpoint UI-parity validation issues across services, connected transformers, and external nodes", () => {
    const nodes: ValidationNodeLike[] = [
      { id: "svc-1", type: "service", data: { label: "API" } },
      {
        id: "tx-1",
        type: "transformer",
        data: {
          functionName: "formatOrder",
          inputSchema: [{ name: "amount", type: "number", required: true }],
        },
      },
      {
        id: "ext-bad",
        type: "external",
        data: {
          label: "BadExt",
          baseUrl: "",
          endpoints: [{ id: "ext-ep-1", name: "/pay", type: "POST" }],
        },
      },
    ];
    const endpoints = [
      {
        id: "ep-1",
        nodeId: "svc-1",
        name: "/orders",
        type: "POST",
        pipelineSteps: [],
      },
    ];
    const edges = [
      {
        id: "e-tx",
        source: "tx-1",
        target: "svc-1",
        targetHandle: "endpoint-in-ep-1",
      },
    ];

    const epIssues = getEndpointPipelineValidationIssues(
      endpoints[0]!,
      "svc-1",
      nodes,
      edges,
    );
    expect(epIssues.some((m) => m.includes('Connected transformer "formatOrder"'))).toBe(true);

    expect(isNodePipelineUnconfigured("ext-bad", nodes, edges, endpoints, [])).toBe(true);
    const extIssues = getNodePipelineValidationIssues(
      "ext-bad",
      nodes,
      edges,
      endpoints,
      [],
    );
    expect(extIssues).toEqual(
      expect.arrayContaining([
        "External service Base URL is not configured.",
        expect.stringContaining("missing an output schema"),
      ]),
    );
  });

  it("flags nonexistent or disabled db_operation functions when entity dbOperations are defined", () => {
    const messageNode: ValidationNodeLike = {
      id: "ent-message",
      type: "entity",
      data: {
        label: "message",
        columns: [
          { name: "id", type: "uuid", isPrimaryKey: true },
          { name: "channelId", type: "uuid", isNotNull: true },
          { name: "parentMessageId", type: "uuid", isNotNull: false },
        ],
        dbOperations: [
          { id: "auto-find-all-message", name: "findAllMessages", kind: "findAll", enabled: true },
          { id: "auto-find-by-id-message", name: "findMessageById", kind: "findById", enabled: true },
          {
            id: "auto-index-parent",
            name: "findAllMessagesByParentMessageId",
            kind: "fetchByIndex",
            enabled: true,
          },
          { id: "custom-disabled", name: "findArchivedMessages", kind: "custom", enabled: false },
        ],
      },
    };

    const missingStep = {
      id: "s-missing",
      name: "Fetch Channel Messages",
      type: "db_operation" as const,
      tableNodeId: "ent-message",
      operationId: "findMessagesByChannel",
      functionRef: {
        name: "findMessagesByChannel",
        importPath: "@workspace/db/helpers/message",
      },
      inputBindings: [],
    };
    const missingIssues = getDbOperationStepValidationIssues(missingStep, [messageNode]);
    expect(missingIssues).toHaveLength(1);
    expect(missingIssues[0]).toContain('Database operation "findMessagesByChannel" does not exist');
    expect(missingIssues[0]).toContain("findAllMessagesByParentMessageId");
    expect(isStepInputUnconfigured(missingStep, [messageNode])).toBe(true);

    const disabledStep = {
      ...missingStep,
      id: "s-disabled",
      operationId: "custom-disabled",
      functionRef: {
        name: "findArchivedMessages",
        importPath: "@workspace/db/helpers/message",
      },
    };
    expect(getDbOperationStepValidationIssues(disabledStep, [messageNode])).toEqual([
      'Database operation "findArchivedMessages" is disabled on table "message".',
    ]);
    expect(isStepInputUnconfigured(disabledStep, [messageNode])).toBe(true);

    const validStep = {
      ...missingStep,
      id: "s-valid",
      operationId: "auto-index-parent",
      functionRef: {
        name: "findAllMessagesByParentMessageId",
        importPath: "@workspace/db/helpers/message",
      },
    };
    expect(getDbOperationStepValidationIssues(validStep, [messageNode])).toEqual([]);
    expect(isStepInputUnconfigured(validStep, [messageNode])).toBe(false);
  });

  it("flags undeclared, optional, and mismatched AuthUser fields in auth bindings", () => {
    const wsNode: ValidationNodeLike = {
      id: "ws-1",
      type: "websocket",
      data: {
        label: "SlackWS",
        emitters: [
          {
            id: "em-msg-new",
            name: "message.new",
            payloadSchema: {
              fields: [
                { id: "f-sender", name: "senderId", type: "string", required: true },
                { id: "f-created", name: "createdAt", type: "string", required: true },
              ],
            },
          },
        ],
      },
    };
    const ep = {
      id: "ep-post-msg",
      name: "/api/channels/:channelId/messages",
      type: "POST",
      requireAuth: true,
    };

    const badStep = {
      id: "s-emit-bad",
      name: "Emit message.new",
      type: "websocket_emit" as const,
      websocketNodeId: "ws-1",
      websocketResourceId: "em-msg-new",
      inputBindings: [
        { argName: "senderId", source: { kind: "auth" as const, field: "userId" } },
        { argName: "createdAt", source: { kind: "auth" as const, field: "createdAt" } },
      ],
    };
    const badIssues = getWebSocketEmitStepValidationIssues(badStep, [wsNode], ep);
    expect(badIssues.some((m) => m.includes('AuthUser field "createdAt" is not declared'))).toBe(true);
    expect(badIssues.some((m) => m.includes('may be undefined or null'))).toBe(true);
    expect(badIssues.some((m) => m.includes('string | number | boolean | null | undefined'))).toBe(true);
    expect(isStepInputUnconfigured(badStep, [wsNode], ep)).toBe(true);

    expect(
      getStepEndpointSourceIssues(
        {
          id: "s-var-auth-bad",
          name: "Read CreatedAt",
          type: "variable",
          outputVariable: "ts",
          variableSource: { kind: "auth", field: "createdAt" },
        },
        ep,
      ),
    ).toEqual([
      'ts: AuthUser field "createdAt" is not declared on AuthUser (typed as string | number | boolean | null | undefined).',
    ]);

    const optionalEmailStep = {
      ...badStep,
      id: "s-emit-email",
      inputBindings: [
        { argName: "senderId", source: { kind: "auth" as const, field: "userId" } },
        { argName: "createdAt", source: { kind: "auth" as const, field: "email" } },
      ],
    };
    expect(
      getWebSocketEmitStepValidationIssues(optionalEmailStep, [wsNode], ep).some((m) =>
        m.includes('"auth.email" may be undefined or null'),
      ),
    ).toBe(true);

    const typeMismatchStep = {
      ...badStep,
      id: "s-emit-exp",
      inputBindings: [
        { argName: "senderId", source: { kind: "auth" as const, field: "userId" } },
        { argName: "createdAt", source: { kind: "auth" as const, field: "expiresAt" } },
      ],
    };
    expect(
      getWebSocketEmitStepValidationIssues(typeMismatchStep, [wsNode], ep).some((m) =>
        m.includes('expects "string", but "auth.expiresAt" is "number"'),
      ),
    ).toBe(true);

    const validStep = {
      ...badStep,
      id: "s-emit-ok",
      inputBindings: [
        { argName: "senderId", source: { kind: "auth" as const, field: "userId" } },
        { argName: "createdAt", source: { kind: "auth" as const, field: "id" } },
      ],
    };
    expect(getWebSocketEmitStepValidationIssues(validStep, [wsNode], ep)).toEqual([]);
    expect(isStepInputUnconfigured(validStep, [wsNode], ep)).toBe(false);
  });

  it("ignores blank auto-populated createdAt/updatedAt bindings on db_operation write steps", () => {
    const messageNode: ValidationNodeLike = {
      id: "ent-message",
      type: "entity",
      data: {
        label: "message",
        columns: [
          { name: "id", type: "uuid", isPrimaryKey: true },
          { name: "content", type: "text", isNotNull: true },
          { name: "createdAt", type: "timestamptz", isNotNull: false },
          { name: "updatedAt", type: "timestamptz", isNotNull: false },
        ],
      },
    };

    const createWithBlankTimestamps = {
      id: "s-create-msg",
      name: "Save Message",
      type: "db_operation" as const,
      tableNodeId: "ent-message",
      operationId: "createMessage",
      functionRef: {
        name: "createMessage",
        importPath: "@workspace/db/helpers/message",
      },
      inputBindings: [
        { argName: "content", source: { kind: "req_body" as const, field: "content" } },
        { argName: "createdAt", source: { kind: "req_body" as const, field: "" } },
        { argName: "updatedAt", source: { kind: "req_body" as const, field: "" } },
      ],
    };
    expect(isStepInputUnconfigured(createWithBlankTimestamps, [messageNode])).toBe(false);

    const updateWithBlankTimestamps = {
      ...createWithBlankTimestamps,
      id: "s-update-msg",
      operationId: "updateMessage",
      functionRef: {
        name: "updateMessage",
        importPath: "@workspace/db/helpers/message",
      },
      inputBindings: [
        { argName: "id", source: { kind: "req_params" as const, field: "messageId" } },
        { argName: "updatedAt", source: { kind: "req_body" as const, field: "" } },
      ],
    };
    expect(isStepInputUnconfigured(updateWithBlankTimestamps, [messageNode])).toBe(false);
  });

  it("flags endpoint return_response returning wrapped { body } when declared responseBody expects top-level fields", () => {
    const svcNode: ValidationNodeLike = {
      id: "svc-calc",
      type: "service",
      data: { label: "Calculator API" },
    };
    const ep = {
      id: "ep-chat",
      name: "/api/agent/chat",
      type: "POST",
      responseBody: {
        fields: [
          { id: "f-1", name: "reply", type: "string", required: true },
          { id: "f-2", name: "calculatorDisplay", type: "string", required: true },
        ],
      },
      pipelineSteps: [
        { id: "invoke_agent", name: "Invoke Agent", type: "langgraph_invoke", enabled: true },
        {
          id: "return_200",
          name: "Return Response",
          type: "return_response",
          enabled: true,
          inputBindings: [{ argName: "body", source: { kind: "step_output", stepId: "invoke_agent" } }],
        },
      ],
    };
    const issues = getEndpointPipelineValidationIssues(ep, "svc-calc", [svcNode], []);
    expect(
      issues.some((m) => m.includes("mismatches declared responseBody fields [reply, calculatorDisplay]")),
    ).toBe(true);
  });
});
