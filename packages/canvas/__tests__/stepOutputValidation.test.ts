import { describe, expect, it } from "vitest";
import {
  getEndpointPipelineValidationIssues,
  getNodePipelineValidationIssues,
  getPriorStepDeclaredOutputPaths,
  getStepOutputSourceIssues,
  getStepValidationIssues,
  isNodePipelineUnconfigured,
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
});
