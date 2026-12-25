import type { FrontendActionStepType, FrontendActionStepDraft } from "./types";

export function createDefaultFrontendStep(
  type: FrontendActionStepType,
  order: number,
  defaults?: Partial<FrontendActionStepDraft>,
): FrontendActionStepDraft {
  const id = `step-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

  switch (type) {
    case "api_call":
      return {
        id,
        order,
        type: "api_call",
        requestBindings: [],
        enableOnExecuting: false,
        onExecutingSteps: [],
        enableOnSuccess: false,
        onSuccessSteps: [],
        enableOnError: false,
        onErrorSteps: [],
        ...defaults,
      };

    case "auth":
      return {
        id,
        order,
        type: "auth",
        name: "Auth Action",
        authOperation: "signOut",
        authOutputVariable: "authResult",
        enableOnExecuting: false,
        onExecutingSteps: [],
        enableOnSuccess: false,
        onSuccessSteps: [],
        enableOnError: false,
        onErrorSteps: [],
        ...defaults,
      };

    case "storage_put":
      return {
        id,
        order,
        type: "storage_put",
        presignedUrlSource: {
          stepId: "",
          fieldPath: "presignedUrl",
        },
        fileSource: {
          kind: "state_var",
          sourceType: "local",
          key: "selectedFile",
        },
        contentType: "application/octet-stream",
        ...defaults,
      };

    case "state_mutation":
      return {
        id,
        order,
        type: "state_mutation",
        stateTargetKind: "local",
        stateKey: "stateVar",
        stateUpdateType: "set",
        stateValueSource: {
          kind: "literal",
          value: "",
        },
        ...defaults,
      };

    case "hook_call":
      return {
        id,
        order,
        type: "hook_call",
        name: "Call Hook",
        hookCallMode: "call",
        hookValueSource: {
          kind: "literal",
          value: "",
        },
        hookBindings: [],
        ...defaults,
      };

    case "define_hook":
      return {
        id,
        order,
        type: "define_hook",
        name: "Define Hook",
        defineHookType: "useState",
        defineHookVarName: "value",
        defineHookSetterName: "setValue",
        defineHookValueType: "string",
        defineHookInitialValue: '""',
        defineHookDeps: [],
        ...defaults,
      };

    case "navigation":
      return {
        id,
        order,
        type: "navigation",
        navType: "route",
        targetRoute: "/",
        navCondition: "direct",
        navMethod: "router_push",
        pathParamBindings: [],
        ...defaults,
      };

    case "transform":
      return {
        id,
        order,
        type: "transform",
        outputVariable: "transformResult",
        transformerName: "transformData",
        transformBindings: [],
        ...defaults,
      };

    case "condition":
      return {
        id,
        order,
        type: "condition",
        conditionExpr: "Boolean(data)",
        ...defaults,
      };

    case "notification":
      return {
        id,
        order,
        type: "notification",
        notifyType: "toast",
        notifyMessage: "Action completed successfully!",
        notifyLevel: "success",
        ...defaults,
      };

    case "reset_form":
      return {
        id,
        order,
        type: "reset_form",
        formTarget: "form",
        ...defaults,
      };

    case "update_query_params":
      return {
        id,
        order,
        type: "update_query_params",
        queryParamKey: "",
        queryParamMode: "set",
        queryParamNavMode: "replace",
        queryParamScroll: false,
        queryParamValueSource: {
          kind: "literal",
          value: "",
        },
        queryParamsUpdates: [
          {
            key: "",
            mode: "set",
            valueSource: {
              kind: "literal",
              value: "",
            },
          },
        ],
        ...defaults,
      };

    case "browser_storage":
      return {
        id,
        order,
        type: "browser_storage",
        name: "Browser Storage",
        storageEngine: "localStorage",
        storageOperation: "set",
        storageKey: "auth_token",
        storageValueSource: {
          kind: "literal",
          value: "",
        },
        ...defaults,
      };

    case "websocket_emit":
      return {
        id,
        order,
        type: "websocket_emit",
        name: "WebSocket Emit",
        outputVariable: "wsEmitResult",
        websocketBindings: [],
        ...defaults,
      };

    case "webrtc_emit":
      return {
        id,
        order,
        type: "webrtc_emit",
        name: "WebRTC Emit",
        outputVariable: "rtcEmitResult",
        webrtcBindings: [],
        ...defaults,
      };

    case "variable":
      return {
        id,
        order,
        type: "variable",
        name: "Variable",
        variableOperation: "declare",
        declarationKind: "const",
        variableOperator: "=",
        outputVariable: `var${order}`,
        variableSource: {
          kind: "literal",
          value: "",
        },
        ...defaults,
      };

    case "loop":
      return {
        id,
        order,
        type: "loop",
        name: "Loop",
        loopKind: "for_each",
        iteratorVariable: "item",
        loopSource: {
          kind: "state_var",
          stateKey: "",
        },
        loopSteps: [],
        ...defaults,
      };

    case "try_catch":
      return {
        id,
        order,
        type: "try_catch",
        name: "Try / Catch",
        catchErrorVariable: "caughtError",
        trySteps: [],
        catchSteps: [],
        ...defaults,
      };

    case "parallel":
      return {
        id,
        order,
        type: "parallel",
        name: "Parallel",
        failureMode: "all",
        parallelBranches: [
          { id: `${id}-b1`, label: "Branch 1", steps: [] },
          { id: `${id}-b2`, label: "Branch 2", steps: [] },
        ],
        ...defaults,
      };

    case "early_return":
      return {
        id,
        order,
        type: "early_return",
        name: "Early Return",
        ...defaults,
      };

    default:
      return {
        id,
        order,
        type,
        ...defaults,
      };
  }
}
