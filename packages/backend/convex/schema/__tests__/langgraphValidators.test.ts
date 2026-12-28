import { describe, it, expect } from "vitest";
import schema from "../../schema";
import {
  langgraphConvexDataValidator,
  safeToolDefinitionSchema,
  toolDefinitionConvexValidator,
} from "../validators/langgraph";

describe("langgraph Convex validators", () => {
  it("constructs strict toolDefinitionConvexValidator and loads Convex schema cleanly", () => {
    expect(schema).toBeDefined();
    expect(toolDefinitionConvexValidator).toBeDefined();
    expect(toolDefinitionConvexValidator.kind).toBe("object");
    expect(langgraphConvexDataValidator.fields.toolDefinitions).toBeDefined();
  });

  it("validates pipeline-backed tool definitions via safeToolDefinitionSchema", () => {
    const sampleTool = {
      id: "tool_lookup_order",
      toolId: "tool_lookup_order",
      label: "Lookup Order",
      name: "lookup_order",
      description: "Fetch order details",
      source: "inline" as const,
      implementationMode: "pipeline" as const,
      inputFields: [
        { id: "f1", name: "orderId", type: "string", required: true },
      ],
      pipelineSteps: [
        {
          id: "step_db_1",
          name: "fetchOrder",
          type: "db_operation" as const,
          outputVariable: "orderRow",
          declarationKind: "const" as const,
          inputBindings: [
            {
              argName: "id",
              source: { kind: "req_body" as const, field: "orderId" },
            },
          ],
        },
      ],
      returnBinding: {
        argName: "returnValue",
        source: { kind: "step_output" as const, stepId: "step_db_1", field: "" },
      },
    };

    const parsed = safeToolDefinitionSchema.parse(sampleTool);
    expect(parsed.pipelineSteps).toHaveLength(1);
    expect(parsed.inputFields).toHaveLength(1);
    expect(parsed.returnBinding?.source.kind).toBe("step_output");
  });
});
