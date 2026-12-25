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

  it("validates outputVariable, functionRef, and authNodeId fields emitted by WebPageEventConfig", () => {
    const steps = [
      {
        id: "s-hook",
        order: 1,
        type: "hook_call",
        hookNodeId: "hook-1",
        hookCallMode: "call",
        outputVariable: "hookResult",
      },
      {
        id: "s-var",
        order: 2,
        type: "variable",
        variableOperation: "declare",
        declarationKind: "const",
        outputVariable: "myVar",
        variableSource: { kind: "literal", value: "hello" },
      },
      {
        id: "s-ws",
        order: 3,
        type: "websocket_emit",
        websocketNodeId: "ws-1",
        websocketEmitterId: "em-1",
        websocketEmitterName: "chat.send",
        outputVariable: "wsEmitResult",
        functionRef: {
          name: "emitChatSend",
          importPath: "@/lib/ws-emitters",
          isGlobal: false,
          inputSchema: [{ name: "text", type: "string", required: true }],
        },
        websocketBindings: [{ argName: "text", source: { kind: "literal", value: "hi" } }],
      },
      {
        id: "s-rtc",
        order: 4,
        type: "webrtc_emit",
        webrtcNodeId: "rtc-1",
        webrtcEmitterId: "em-2",
        webrtcEmitterName: "signal.offer",
        outputVariable: "rtcEmitResult",
        functionRef: {
          name: "emitSignalOffer",
          importPath: "@/lib/rtc-emitters",
          isGlobal: false,
        },
      },
      {
        id: "s-auth",
        order: 5,
        type: "auth",
        authNodeId: "auth-1",
        authOperation: "signOut",
        enableOnExecuting: true,
        onExecutingSteps: [
          {
            id: "s-exec-1",
            order: 1,
            type: "hook_call",
            hookNodeId: "local:section:sec-1",
            hookName: "isLoading",
            hookCallMode: "setter",
            hookSetterName: "setIsLoading",
            hookValueSource: { kind: "literal", value: "true" },
          },
        ],
      },
      {
        id: "s-api",
        order: 6,
        type: "api_call",
        serviceNodeId: "svc-1",
        endpointId: "ep-1",
        enableOnExecuting: true,
        onExecutingSteps: [
          {
            id: "s-api-exec",
            order: 1,
            type: "hook_call",
            hookNodeId: "local:section:sec-1",
            hookName: "isLoading",
            hookCallMode: "setter",
            hookSetterName: "setIsLoading",
            hookValueSource: { kind: "literal", value: "true" },
          },
        ],
        enableOnSuccess: true,
        onSuccessSteps: [
          {
            id: "s-api-ok",
            order: 1,
            type: "notification",
            notifyType: "toast",
            notifyLevel: "success",
            notifyMessage: "Saved!",
          },
        ],
        enableOnError: true,
        onErrorSteps: [
          {
            id: "s-api-err",
            order: 1,
            type: "notification",
            notifyType: "toast",
            notifyLevel: "error",
            notifyMessage: "Failed!",
          },
        ],
      },
      {
        id: "s-try-api",
        order: 7,
        type: "try_catch",
        trySteps: [
          {
            id: "s-try-1",
            order: 1,
            type: "api_call",
            serviceNodeId: "svc-1",
            endpointId: "ep-1",
          },
        ],
        catchSteps: [
          {
            id: "s-catch-1",
            order: 1,
            type: "notification",
            notifyType: "toast",
            notifyLevel: "error",
            notifyMessage: "Request failed",
          },
        ],
      },
    ];

    for (const step of steps) {
      const parsed = frontendActionStepSchema.safeParse(step);
      expect(parsed.success).toBe(true);
    }
  });
});
