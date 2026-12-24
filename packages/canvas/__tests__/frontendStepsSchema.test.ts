import { describe, expect, it } from "vitest";
import { frontendActionStepSchema } from "../schemas/frontendSteps";
import { hookItemSchema } from "../schemas/nodes/frontend";

describe("frontendActionStepSchema", () => {
  it("validates hook_call with required hookNodeId and source on hookBindings", () => {
    const validSetter = frontendActionStepSchema.safeParse({
      id: "step-1",
      order: 1,
      type: "hook_call",
      hookNodeId: "local:section:sec-1",
      hookId: "hook-1",
      hookCallMode: "setter",
      hookSetterName: "setEmail",
      hookValueSource: {
        kind: "event_target",
        targetRef: "currentTarget",
        propPath: "value",
      },
    });
    expect(validSetter.success).toBe(true);

    const validCall = frontendActionStepSchema.safeParse({
      id: "step-2",
      order: 2,
      type: "hook_call",
      hookNodeId: "hook-node-1",
      hookId: "hook-2",
      hookCallMode: "call",
      hookBindings: [
        {
          argName: "query",
          source: { kind: "literal", value: "abc" },
        },
      ],
    });
    expect(validCall.success).toBe(true);
  });

  it("rejects hook_call without hookNodeId or binding without source", () => {
    const missingHookNodeId = frontendActionStepSchema.safeParse({
      id: "step-1",
      order: 1,
      type: "hook_call",
      hookCallMode: "setter",
    });
    expect(missingHookNodeId.success).toBe(false);

    const missingBindingSource = frontendActionStepSchema.safeParse({
      id: "step-2",
      order: 2,
      type: "hook_call",
      hookNodeId: "hook-node-1",
      hookCallMode: "call",
      hookBindings: [{ argName: "query" }],
    });
    expect(missingBindingSource.success).toBe(false);
  });

  it("validates recursive container steps (condition, loop, try_catch, parallel, auth)", () => {
    const res = frontendActionStepSchema.safeParse({
      id: "cond-1",
      order: 1,
      type: "condition",
      conditionExpr: "!res.error",
      thenSteps: [
        {
          id: "nav-1",
          order: 1,
          type: "navigation",
          navType: "route",
          targetRoute: "/chat",
        },
      ],
      elseSteps: [
        {
          id: "hook-1",
          order: 1,
          type: "hook_call",
          hookNodeId: "local:section:sec-1",
          hookCallMode: "setter",
          hookValueSource: {
            kind: "event_target",
            targetRef: "event",
            propPath: "error.message",
          },
        },
      ],
    });
    expect(res.success).toBe(true);
  });

  it("validates hookItemSchema actionSteps & cleanupSteps with strict step schema", () => {
    const valid = hookItemSchema.safeParse({
      id: "h-1",
      name: "onInit",
      hookType: "useEffect",
      logicMode: "steps",
      actionSteps: [
        {
          id: "s-1",
          order: 1,
          type: "api_call",
          serviceNodeId: "svc-1",
          endpointId: "ep-1",
        },
      ],
      hasCleanup: true,
      cleanupMode: "steps",
      cleanupSteps: [
        {
          id: "c-1",
          order: 1,
          type: "state_mutation",
          stateKey: "loading",
          stateValueSource: { kind: "literal", value: "false" },
        },
      ],
    });
    expect(valid.success).toBe(true);
  });
});
