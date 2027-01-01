import {
  Endpoint,
  StoreActionBinding,
  FrontendActionStepDraft,
  NavigationPathParamBinding,
  NavigationQueryParamBinding,
} from "@workspace/canvas/types";
import {
  buildFallbackResponseTypeDecl,
  generateStoreUpdatesCode,
  inferStoreBindingsFromActionSteps,
} from "../storeBindingHelpers";
import { resolveBaseUrlInfo } from "../paramUtils";
import { toStoreBaseName, toStoreHookName } from "../../storeGenerators";
import {
  partitionTransformerSteps,
  resolveTransformerImports,
  renderTransformerInvocationList,
  renderActionStepNavigation,
  resolveApiRequestBindings,
} from "../transformerStepResolver";
import {
  partitionWebSocketEmitSteps,
  resolveWebSocketEmitImports,
  renderWebSocketEmitInvocationList,
} from "../webSocketEmitStepResolver";
import {
  partitionWebRtcEmitSteps,
  resolveWebRtcEmitImports,
  renderWebRtcEmitInvocationList,
} from "../webRtcEmitStepResolver";
import {
  partitionAuthSteps,
  resolveAuthImports,
  resolveAuthStepRequirements,
  resolveStepBranchRequirements,
  renderAuthStepList,
  renderApiCallExecutingSteps,
  renderApiCallOutcomeBranches,
  filterAuthSteps,
  renderChildActionStepList,
} from "../authStepResolver";
import {
  partitionHookCallSteps,
  collectHookCallCallbacks,
  collectHookCallbackTypeImports,
  collectActionStepTypeImports,
  buildHooksContextInterfaceField,
  renderHookCallInvocationList,
  resolveHookCallRequirements,
  type HookSetterValueTypeMap,
} from "../hookCallStepResolver";

export interface LifecycleHandlerTemplateInput {
  componentName: string;
  eventName: string;
  eventType: string;
  url: string;
  upperMethod: string;
  requireAuth?: boolean;
  keepalive?: boolean;
  typeDefs: string[];
  libraries?: string[];
  storeActionBinding?: StoreActionBinding;
  storeActionBindings?: StoreActionBinding[];
  serviceName?: string;
  actionSteps?: FrontendActionStepDraft[];
  targetRoute?: string;
  pathParamBindings?: NavigationPathParamBinding[];
  queryParamBindings?: NavigationQueryParamBinding[];
  hasEndpointLink?: boolean;
  endpoint?: Endpoint;
  hookSetterTypes?: HookSetterValueTypeMap;
}

export interface LifecycleHandlerTemplateResult {
  code: string;
  needsRouter: boolean;
  needsParams: boolean;
  needsSearchParams: boolean;
  hookCallbackKeys: string[];
}

const SIDE_EFFECT_STEP_TYPES = new Set([
  "browser_storage",
  "custom_code",
  "notification",
  "reset_form",
]);

function partitionSideEffectSteps(
  actionSteps?: FrontendActionStepDraft[],
  hasApiUrl?: boolean,
): {
  preSideSteps: FrontendActionStepDraft[];
  postSideSteps: FrontendActionStepDraft[];
} {
  if (!Array.isArray(actionSteps)) {
    return { preSideSteps: [], postSideSteps: [] };
  }
  const sideSteps = actionSteps.filter((s) => SIDE_EFFECT_STEP_TYPES.has(s.type));
  if (sideSteps.length === 0) {
    return { preSideSteps: [], postSideSteps: [] };
  }
  const apiStep = actionSteps.find((s) => s.type === "api_call");
  if (apiStep) {
    return {
      preSideSteps: sideSteps.filter((s) => s.order < apiStep.order),
      postSideSteps: sideSteps.filter((s) => s.order >= apiStep.order),
    };
  }
  if (hasApiUrl) {
    return { preSideSteps: [], postSideSteps: sideSteps };
  }
  return { preSideSteps: sideSteps, postSideSteps: [] };
}

function resolveActionLibImports(libraries?: string[]): string {
  if (!libraries || libraries.length === 0) return "";
  const lines: string[] = [];
  for (const lib of libraries) {
    const clean = lib.trim();
    if (!clean) continue;
    const safeId = clean
      .replace(/^@/, "")
      .replace(/[^a-zA-Z0-9]/g, "_")
      .replace(/^_+/, "");
    lines.push(`import * as ${safeId} from "${clean}";`);
  }
  return lines.length > 0 ? `${lines.join("\n")}\n` : "";
}

/**
 * Generates a headless async handler module (`handle<componentName>(ctx)`) for
 * lifecycle actions such as page-level or section-level `unmount`.
 */
export function generateLifecycleHandlerTemplate({
  componentName,
  eventName,
  eventType,
  url,
  upperMethod,
  requireAuth = true,
  keepalive = true,
  typeDefs,
  libraries = [],
  storeActionBinding,
  storeActionBindings,
  serviceName,
  actionSteps,
  targetRoute,
  pathParamBindings,
  queryParamBindings,
  hasEndpointLink = false,
  endpoint,
  hookSetterTypes,
}: LifecycleHandlerTemplateInput): LifecycleHandlerTemplateResult {
  const libImports = resolveActionLibImports(libraries);
  const hasApiUrl = Boolean(url && url.trim() && url !== "#");

  let bindings: StoreActionBinding[] =
    Array.isArray(storeActionBindings) && storeActionBindings.length > 0
      ? [...storeActionBindings]
      : storeActionBinding
      ? [storeActionBinding]
      : [];

  if (bindings.length === 0) {
    bindings = inferStoreBindingsFromActionSteps(actionSteps);
  }

  const navStep = Array.isArray(actionSteps)
    ? actionSteps.find((s) => s.type === "navigation")
    : undefined;

  const { preSteps, postSteps } = partitionTransformerSteps(actionSteps, hasApiUrl);
  const allTransformerSteps = [...preSteps, ...postSteps];
  const transImports = resolveTransformerImports(allTransformerSteps);
  const { preWsSteps, postWsSteps } = partitionWebSocketEmitSteps(actionSteps, hasApiUrl);
  const allWsEmitSteps = [...preWsSteps, ...postWsSteps];
  const wsEmitImports = resolveWebSocketEmitImports(actionSteps || []);
  const { preRtcSteps, postRtcSteps } = partitionWebRtcEmitSteps(actionSteps, hasApiUrl);
  const allRtcEmitSteps = [...preRtcSteps, ...postRtcSteps];
  const rtcEmitImports = resolveWebRtcEmitImports(actionSteps || []);

  const { preAuthSteps, postAuthSteps } = partitionAuthSteps(actionSteps, hasApiUrl);
  const authImports = resolveAuthImports(actionSteps);
  const authReqs = resolveAuthStepRequirements(filterAuthSteps(actionSteps));

  const { preSideSteps, postSideSteps } = partitionSideEffectSteps(
    actionSteps,
    hasApiUrl,
  );
  const allSideSteps = [...preSideSteps, ...postSideSteps];

  const { preHookSteps, postHookSteps } = partitionHookCallSteps(
    actionSteps,
    hasApiUrl,
  );
  const hookCallbacks = collectHookCallCallbacks(actionSteps, hookSetterTypes);
  const hookReqs = resolveHookCallRequirements(actionSteps);
  const hooksContextField = buildHooksContextInterfaceField(hookCallbacks);
  const hookTypeImports = collectHookCallbackTypeImports(
    hookCallbacks,
    typeDefs.join("\n\n"),
  );
  const actionStepTypeImports = collectActionStepTypeImports(
    actionSteps,
    `${hookTypeImports}${typeDefs.join("\n\n")}`,
  );

  const stepOutputMap = new Map<string, string>();
  const preAuthCode = renderAuthStepList(preAuthSteps, stepOutputMap, {
    hasTriggerResult: false,
    payloadVar: "bodyFields",
    indent: "  ",
    hookSetterTypes,
  });
  const preStepsCode = renderTransformerInvocationList(preSteps, stepOutputMap, {
    hasTriggerResult: false,
    payloadVar: "bodyFields",
    indent: "  ",
  });
  const preWsEmitCode = renderWebSocketEmitInvocationList(preWsSteps, stepOutputMap, {
    stepOutputMap,
    hasTriggerResult: false,
    payloadVar: "bodyFields",
  }, "  ");
  const preRtcEmitCode = renderWebRtcEmitInvocationList(preRtcSteps, stepOutputMap, {
    stepOutputMap,
    hasTriggerResult: false,
    payloadVar: "bodyFields",
  }, "  ");

  const preLastStep = preSteps.length > 0 ? preSteps[preSteps.length - 1] : undefined;
  const preLastOutputVar = preLastStep
    ? stepOutputMap.get(preLastStep.id) || "bodyFields"
    : "bodyFields";

  const preSideCode = renderChildActionStepList(
    preSideSteps,
    stepOutputMap,
    {
      stepOutputMap,
      hasTriggerResult: false,
      payloadVar: "bodyFields",
    },
    "  ",
    preLastOutputVar,
    false,
  );
  const preHookCode = renderHookCallInvocationList(
    preHookSteps,
    stepOutputMap,
    {
      stepOutputMap,
      hasTriggerResult: false,
      payloadVar: "bodyFields",
    },
    "  ",
    hookSetterTypes,
  );

  const apiStep = Array.isArray(actionSteps)
    ? actionSteps.find((s) => s.type === "api_call")
    : undefined;
  const apiBranchReqs = resolveStepBranchRequirements(apiStep ? [apiStep] : []);

  const apiBindings = resolveApiRequestBindings(apiStep, stepOutputMap, {
    hasTriggerResult: false,
    payloadVar: "bodyFields",
  });

  if (hasApiUrl) {
    if (apiStep?.id) {
      stepOutputMap.set(apiStep.id, "resData");
      if (apiStep.name) stepOutputMap.set(apiStep.name, "resData");
    }
    stepOutputMap.set("api_call", "resData");
    stepOutputMap.set("trigger", "resData");
    stepOutputMap.set("triggerResult", "resData");
    stepOutputMap.set("endpoint", "resData");
    stepOutputMap.set("api", "resData");
    stepOutputMap.set("resData", "resData");
  }

  const postAuthCode = renderAuthStepList(postAuthSteps, stepOutputMap, {
    hasTriggerResult: hasApiUrl,
    resDataVar: hasApiUrl ? "resData" : undefined,
    payloadVar: "bodyFields",
    indent: "  ",
    hookSetterTypes,
  });
  const postStepsCode = renderTransformerInvocationList(postSteps, stepOutputMap, {
    hasTriggerResult: hasApiUrl,
    resDataVar: hasApiUrl ? "resData" : undefined,
    payloadVar: "bodyFields",
    indent: "  ",
  });
  const postWsEmitCode = renderWebSocketEmitInvocationList(postWsSteps, stepOutputMap, {
    stepOutputMap,
    hasTriggerResult: hasApiUrl,
    resDataVar: hasApiUrl ? "resData" : undefined,
    payloadVar: "bodyFields",
  }, "  ");
  const postRtcEmitCode = renderWebRtcEmitInvocationList(postRtcSteps, stepOutputMap, {
    stepOutputMap,
    hasTriggerResult: hasApiUrl,
    resDataVar: hasApiUrl ? "resData" : undefined,
    payloadVar: "bodyFields",
  }, "  ");

  const lastStep =
    postSteps.length > 0
      ? postSteps[postSteps.length - 1]
      : preSteps.length > 0
      ? preSteps[preSteps.length - 1]
      : undefined;
  const lastTransformerOutputVar = lastStep ? stepOutputMap.get(lastStep.id) : undefined;

  const postParentVar = lastTransformerOutputVar || (hasApiUrl ? "resData" : "bodyFields");
  const postSideCode = renderChildActionStepList(
    postSideSteps,
    stepOutputMap,
    {
      stepOutputMap,
      hasTriggerResult: hasApiUrl,
      payloadVar: "bodyFields",
      resDataVar: hasApiUrl ? "resData" : undefined,
    },
    "  ",
    postParentVar,
    false,
  );
  const postHookCode = renderHookCallInvocationList(
    postHookSteps,
    stepOutputMap,
    {
      stepOutputMap,
      hasTriggerResult: hasApiUrl,
      payloadVar: "bodyFields",
      resDataVar: hasApiUrl ? "resData" : undefined,
    },
    "  ",
    hookSetterTypes,
  );

  const navResult = renderActionStepNavigation(navStep, targetRoute, stepOutputMap, {
    hasTriggerResult: hasApiUrl,
    resDataVar: hasApiUrl ? "resData" : undefined,
    lastTransformerOutputVar,
    apiStepId: apiStep?.id,
    pathParamBindings: navStep?.pathParamBindings || pathParamBindings,
    queryParamBindings: navStep?.queryParamBindings || queryParamBindings,
  });

  const sideStoreNames: string[] = [];
  let sideNeedsParams = false;
  let sideNeedsSearchParams = false;
  let sideNeedsRouter = false;
  let sideNeedsToast = false;

  for (const step of allSideSteps) {
    if (step.type === "notification" && step.notifyType !== "alert") {
      sideNeedsToast = true;
    }
    const src = step.storageValueSource;
    if (src?.kind === "state_var" && src.storeName) {
      sideStoreNames.push(toStoreBaseName(src.storeName));
    } else if (src?.kind === "route_param") {
      sideNeedsParams = true;
    } else if (src?.kind === "query_param") {
      sideNeedsSearchParams = true;
    }
  }

  const uniqueStoreNames = Array.from(
    new Set([
      ...bindings
        .map((b) => (b.storeName ? toStoreBaseName(b.storeName) : undefined))
        .filter((n): n is string => Boolean(n)),
      ...transImports.uniqueStoreNames.map(toStoreBaseName),
      ...wsEmitImports.uniqueStoreNames.map(toStoreBaseName),
      ...rtcEmitImports.uniqueStoreNames.map(toStoreBaseName),
      ...authReqs.storeNames.map(toStoreBaseName),
      ...apiBranchReqs.storeNames.map(toStoreBaseName),
      ...navResult.storeNames.map(toStoreBaseName),
      ...apiBindings.storeNames.map(toStoreBaseName),
      ...sideStoreNames.filter(Boolean),
      ...hookReqs.storeNames.map(toStoreBaseName),
    ]),
  );

  const storeImports =
    uniqueStoreNames.length > 0
      ? uniqueStoreNames
          .map((raw) => {
            const hook = toStoreHookName(raw);
            return `import { ${hook} } from "@/lib/stores";`;
          })
          .join("\n") + "\n"
      : "";

  const needsRouter = navResult.needsUseRouter || authReqs.needsUseRouter || apiBranchReqs.needsUseRouter || sideNeedsRouter;
  const needsParams =
    transImports.needsUseParams ||
    wsEmitImports.needsUseParams ||
    rtcEmitImports.needsUseParams ||
    navResult.needsUseParams ||
    authReqs.needsUseParams ||
    apiBranchReqs.needsUseParams ||
    apiBindings.needsUseParams ||
    sideNeedsParams ||
    hookReqs.needsUseParams;
  const needsSearchParams =
    transImports.needsUseSearchParams ||
    wsEmitImports.needsUseSearchParams ||
    rtcEmitImports.needsUseSearchParams ||
    navResult.needsUseSearchParams ||
    authReqs.needsUseSearchParams ||
    apiBranchReqs.needsUseSearchParams ||
    apiBindings.needsUseSearchParams ||
    sideNeedsSearchParams ||
    hookReqs.needsUseSearchParams;

  const needsBodyFields =
    preAuthSteps.length > 0 ||
    postAuthSteps.length > 0 ||
    allTransformerSteps.length > 0 ||
    allWsEmitSteps.length > 0 ||
    allRtcEmitSteps.length > 0 ||
    allSideSteps.length > 0 ||
    preHookSteps.length > 0 ||
    postHookSteps.length > 0 ||
    apiBindings.needsBodyFields;

  const transformerImportLines =
    [...transImports.importStatements, ...wsEmitImports.importStatements, ...rtcEmitImports.importStatements].length > 0
      ? `${[...transImports.importStatements, ...wsEmitImports.importStatements, ...rtcEmitImports.importStatements].join("\n")}\n`
      : "";

  const toastImportLine =
    (sideNeedsToast || apiBranchReqs.needsToast) && !authImports.importStatement.includes("sonner")
      ? `import { toast } from "sonner";\n`
      : "";

  const apiExecutingCode = hasApiUrl
    ? renderApiCallExecutingSteps(apiStep, stepOutputMap, {
        hasTriggerResult: false,
        payloadVar: "bodyFields",
        hookSetterTypes,
      }, "  ")
    : "";
  const apiOutcomeCode = hasApiUrl
    ? renderApiCallOutcomeBranches(apiStep, stepOutputMap, {
        hasTriggerResult: true,
        resDataVar: "resData",
        payloadVar: "bodyFields",
        hookSetterTypes,
      }, "  ")
    : "";

  const urlInfo = resolveBaseUrlInfo(url, serviceName);
  const storeSnippet = generateStoreUpdatesCode({
    bindings,
    hasApiUrl,
    lastTransformerOutputVar,
    actionSteps,
    endpoint,
  });
  const fallbackResponseTypeDecl =
    hasApiUrl && !hasEndpointLink ? buildFallbackResponseTypeDecl(componentName) : "";
  const apiResponseType = hasEndpointLink
    ? `${componentName}Response`
    : `${componentName}FallbackResponse`;

  const code = `"use client";

${storeImports}${transformerImportLines}${authImports.importStatement}${toastImportLine}${libImports}${hasApiUrl ? `import { executeApiAction } from "@/lib/api-client";\n` : ""}${hookTypeImports}${actionStepTypeImports}
${typeDefs.join("\n\n")}${typeDefs.length > 0 ? "\n\n" : ""}${fallbackResponseTypeDecl}export interface ${componentName}ActionContext {
  router?: { push: (href: string) => void; replace?: (href: string) => void };
  routeParams?: Record<string, string | string[] | undefined>;
  routeSearchParams?: Record<string, string | string[] | undefined> | URLSearchParams;
  payload?: Record<string, string | number | boolean | null | undefined>;
  bodyFields?: Record<string, string | number | boolean | null | undefined>;
${hooksContextField}}

export async function handle${componentName}(ctx: ${componentName}ActionContext = {}) {
${needsBodyFields ? `  const bodyFields: Record<string, string | number | boolean | null | undefined> = { ...(ctx.bodyFields || ctx.payload || {}) };\n` : ""}${needsRouter ? `  const routerContext = ctx.router;\n  const router = { push: (targetUrl: string) => { if (routerContext) { routerContext.push(targetUrl); } else if (typeof window !== "undefined") { window.location.href = targetUrl; } }, replace: (targetUrl: string) => { if (routerContext?.replace) { routerContext.replace(targetUrl); } else if (typeof window !== "undefined") { window.location.replace(targetUrl); } } };\n` : ""}${needsParams ? `  const routeParams = ctx.routeParams;\n` : ""}${needsSearchParams ? `  const routeSearchParams = ctx.routeSearchParams;\n` : ""}${urlInfo.baseUrlDeclaration ? `  ${urlInfo.baseUrlDeclaration}\n` : ""}${preAuthCode}${preStepsCode}${preWsEmitCode}${preRtcEmitCode}${storeSnippet.preTrigger}${preSideCode}${preHookCode}${apiBindings.hasPathBindings ? `  const pathParams: Record<string, string> = {};\n${apiBindings.pathAssignments.map((a) => `  ${a}\n`).join("")}` : ""}${apiBindings.hasQueryBindings ? `  const queryParams: Record<string, string> = {};\n${apiBindings.queryAssignments.map((a) => `  ${a}\n`).join("")}` : ""}${apiBindings.hasHeaderBindings ? `  const customHeaders: Record<string, string> = {};\n${apiBindings.headerAssignments.map((a) => `  ${a}\n`).join("")}` : ""}${apiBindings.hasBodyBindings ? `  const payloadBody: Record<string, string | number | boolean | null | undefined> = {};\n${apiBindings.bodyAssignments.map((a) => `  ${a}\n`).join("")}` : ""}${apiBindings.hasPathBindings ? `  let resolvedUrl = ${urlInfo.urlExpression};\n  Object.entries(pathParams).forEach(([key, val]) => {\n    if (val !== undefined && val !== "") {\n      resolvedUrl = resolvedUrl.replace(new RegExp(":" + key + "\\\\b|\\\\{" + key + "\\\\}", "g"), encodeURIComponent(String(val)));\n    }\n  });\n` : ""}${apiExecutingCode}${hasApiUrl ? `  const result = await executeApiAction<${apiResponseType}>({\n    eventName: "${eventName}",\n    eventType: "${eventType}",\n    url: ${apiBindings.hasPathBindings ? "resolvedUrl" : urlInfo.urlExpression},\n    method: "${upperMethod}",\n    requireAuth: ${Boolean(requireAuth)},\n    keepalive: ${keepalive !== false},\n${apiBindings.hasHeaderBindings ? `    customHeaders: Object.keys(customHeaders).length > 0 ? customHeaders : undefined,\n` : ""}${apiBindings.hasQueryBindings ? `    queryParams: Object.keys(queryParams).length > 0 ? queryParams : undefined,\n` : ""}${apiBindings.hasBodyBindings ? `    requestBody: Object.keys(payloadBody).length > 0 ? payloadBody : undefined,\n` : ""}  });\n  const resData = result.data;\n` : ""}${apiOutcomeCode}${postAuthCode}${postStepsCode}${postWsEmitCode}${postRtcEmitCode}${storeSnippet.postTrigger}${postSideCode}${postHookCode}${navResult.navigationCode ? `${navResult.navigationCode}\n` : ""}${hasApiUrl ? "  return resData;\n" : ""}}
`;

  return {
    code,
    needsRouter,
    needsParams,
    needsSearchParams,
    hookCallbackKeys: hookCallbacks.map((c) => c.key),
  };
}
