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
  renderSecondaryApiCallsCode,
} from "../storeBindingHelpers";
import type { SecondaryApiCallMeta } from "../types";
import { resolveBaseUrlInfo } from "../paramUtils";
import { toStoreBaseName, toStoreHookName } from "../../storeGenerators";
import {
  partitionTransformerSteps,
  resolveTransformerImports,
  renderTransformerInvocationList,
  renderActionStepNavigation,
  resolveApiRequestBindings,
  collectEventTargetRefs,
  buildEventTargetSnapshotCode,
  buildEventTargetType,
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
} from "../authStepResolver";
import {
  partitionHookCallSteps,
  collectHookCallCallbacks,
  collectHookCallbackTypeImports,
  collectActionStepTypeImports,
  buildHooksContextInterfaceField,
  buildHooksContextType,
  renderHookCallInvocationList,
  resolveHookCallRequirements,
  type HookSetterValueTypeMap,
} from "../hookCallStepResolver";

function resolveActionLibImports(libraries?: string[]): string {
  if (!libraries || libraries.length === 0) return "";
  const lines: string[] = [];
  for (const lib of libraries) {
    const clean = lib.trim();
    if (!clean) continue;
    const safeId = clean.replace(/^@/, "").replace(/[^a-zA-Z0-9]/g, "_").replace(/^_+/, "");
    lines.push(`import * as ${safeId} from "${clean}";`);
  }
  return lines.length > 0 ? `${lines.join("\n")}\n` : "";
}

export function generateSimpleButtonEventTemplate({
  componentName,
  eventName,
  eventType,
  url,
  upperMethod,
  requireAuth = true,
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
  secondaryApiCalls,
  hookSetterTypes,
}: {
  componentName: string;
  eventName: string;
  eventType: string;
  url: string;
  upperMethod: string;
  requireAuth?: boolean;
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
  secondaryApiCalls?: SecondaryApiCallMeta[];
  hookSetterTypes?: HookSetterValueTypeMap;
}): string {
  const libImports = resolveActionLibImports(libraries);
  const hasApiUrl = Boolean(url && url.trim() && url !== "#");

  let bindings: StoreActionBinding[] =
    Array.isArray(storeActionBindings) && storeActionBindings.length > 0
      ? [...storeActionBindings]
      : storeActionBinding
      ? [storeActionBinding]
      : [];

  // Fallback: If no storeActionBindings were passed, but actionSteps has state_mutation steps,
  // infer bindings from those steps so the store update is never omitted.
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

  const { preHookSteps, postHookSteps } = partitionHookCallSteps(actionSteps, hasApiUrl);
  const hookCallbacks = collectHookCallCallbacks(actionSteps, hookSetterTypes);
  const hookReqs = resolveHookCallRequirements(actionSteps);
  const hooksContextField = buildHooksContextInterfaceField(hookCallbacks);
  const hooksPropType = buildHooksContextType(hookCallbacks);

  const stepOutputMap = new Map<string, string>();
  const preAuthCode = renderAuthStepList(preAuthSteps, stepOutputMap, {
    hasTriggerResult: false,
    payloadVar: "bodyFields",
    hookSetterTypes,
  });
  const preStepsCode = renderTransformerInvocationList(preSteps, stepOutputMap, {
    hasTriggerResult: false,
    payloadVar: "bodyFields",
  });
  const preWsEmitCode = renderWebSocketEmitInvocationList(preWsSteps, stepOutputMap, {
    stepOutputMap,
    hasTriggerResult: false,
    payloadVar: "bodyFields",
  });
  const preRtcEmitCode = renderWebRtcEmitInvocationList(preRtcSteps, stepOutputMap, {
    stepOutputMap,
    hasTriggerResult: false,
    payloadVar: "bodyFields",
  });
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
  const postAuthCode = renderAuthStepList(postAuthSteps, stepOutputMap, {
    hasTriggerResult: hasApiUrl,
    resDataVar: hasApiUrl ? "resData" : undefined,
    payloadVar: "bodyFields",
    hookSetterTypes,
  });
  const postStepsCode = renderTransformerInvocationList(postSteps, stepOutputMap, {
    hasTriggerResult: hasApiUrl,
    resDataVar: hasApiUrl ? "resData" : undefined,
    payloadVar: "bodyFields",
  });
  const postWsEmitCode = renderWebSocketEmitInvocationList(postWsSteps, stepOutputMap, {
    stepOutputMap,
    hasTriggerResult: hasApiUrl,
    resDataVar: hasApiUrl ? "resData" : undefined,
    payloadVar: "bodyFields",
  });
  const postRtcEmitCode = renderWebRtcEmitInvocationList(postRtcSteps, stepOutputMap, {
    stepOutputMap,
    hasTriggerResult: hasApiUrl,
    resDataVar: hasApiUrl ? "resData" : undefined,
    payloadVar: "bodyFields",
  });
  const postHookCode = renderHookCallInvocationList(
    postHookSteps,
    stepOutputMap,
    {
      stepOutputMap,
      hasTriggerResult: hasApiUrl,
      resDataVar: hasApiUrl ? "resData" : undefined,
      payloadVar: "bodyFields",
    },
    "  ",
    hookSetterTypes,
  );
  const needsBodyFields =
    preAuthSteps.length > 0 ||
    postAuthSteps.length > 0 ||
    allTransformerSteps.length > 0 ||
    allWsEmitSteps.length > 0 ||
    allRtcEmitSteps.length > 0 ||
    preHookSteps.length > 0 ||
    postHookSteps.length > 0;

  const lastStep =
    postSteps.length > 0
      ? postSteps[postSteps.length - 1]
      : preSteps.length > 0
      ? preSteps[preSteps.length - 1]
      : undefined;
  const lastTransformerOutputVar = lastStep ? stepOutputMap.get(lastStep.id) : undefined;

  const apiStep = Array.isArray(actionSteps)
    ? actionSteps.find((s) => s.type === "api_call")
    : undefined;
  const apiBranchReqs = resolveStepBranchRequirements(apiStep ? [apiStep] : []);

  const apiBindings = resolveApiRequestBindings(apiStep, stepOutputMap, {
    hasTriggerResult: false,
    payloadVar: "bodyFields",
  });

  const needsBodyFieldsWithBindings =
    needsBodyFields || apiBindings.needsBodyFields;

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

  const secondaryApiResult = renderSecondaryApiCallsCode({
    secondaryApiCalls,
    componentName,
    eventName,
    eventType,
    stepOutputMap,
    hasPrimaryApiUrl: hasApiUrl,
    hasPrimaryPathParams: apiBindings.hasPathBindings,
    payloadVar: "bodyFields",
  });

  const navResult = renderActionStepNavigation(navStep, targetRoute, stepOutputMap, {
    hasTriggerResult: hasApiUrl,
    resDataVar: hasApiUrl ? "resData" : undefined,
    lastTransformerOutputVar,
    apiStepId: apiStep?.id,
    pathParamBindings: navStep?.pathParamBindings || pathParamBindings,
    queryParamBindings: navStep?.queryParamBindings || queryParamBindings,
  });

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
      ...hookReqs.storeNames.map(toStoreBaseName),
      ...secondaryApiResult.storeNames.map(toStoreBaseName),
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

  const navImports = new Set<string>();
  if (navResult.needsUseRouter || authReqs.needsUseRouter || apiBranchReqs.needsUseRouter) navImports.add("useRouter");
  if (transImports.needsUseParams || navResult.needsUseParams || authReqs.needsUseParams || apiBranchReqs.needsUseParams || apiBindings.needsUseParams || wsEmitImports.needsUseParams || rtcEmitImports.needsUseParams || hookReqs.needsUseParams) navImports.add("useParams");
  if (transImports.needsUseSearchParams || navResult.needsUseSearchParams || authReqs.needsUseSearchParams || apiBranchReqs.needsUseSearchParams || apiBindings.needsUseSearchParams || wsEmitImports.needsUseSearchParams || rtcEmitImports.needsUseSearchParams || hookReqs.needsUseSearchParams) navImports.add("useSearchParams");
  const apiToastImportLine =
    !authImports.needsToast && apiBranchReqs.needsToast
      ? `import { toast } from "sonner";\n`
      : "";

  const navImportLines =
    navImports.size > 0
      ? `import { ${Array.from(navImports).join(", ")} } from "next/navigation";\n`
      : "";

  const transformerImportLines =
    [...transImports.importStatements, ...wsEmitImports.importStatements, ...rtcEmitImports.importStatements].length > 0
      ? `${[...transImports.importStatements, ...wsEmitImports.importStatements, ...rtcEmitImports.importStatements].join("\n")}\n`
      : "";

  const urlInfo = resolveBaseUrlInfo(url, serviceName);
  const storeSnippet = generateStoreUpdatesCode({
    bindings,
    hasApiUrl,
    lastTransformerOutputVar,
    actionSteps,
    stepResponseVarMap: secondaryApiResult.stepResponseVarMap,
    endpoint,
  });
  const secondaryTypeImports =
    secondaryApiResult.typeImportLines.length > 0
      ? `${secondaryApiResult.typeImportLines.join("\n")}\n`
      : "";
  const secondaryFallbackTypeDecls =
    secondaryApiResult.fallbackTypeDecls.length > 0
      ? `${secondaryApiResult.fallbackTypeDecls.join("")}`
      : "";
  const fallbackResponseTypeDecl =
    hasApiUrl && !hasEndpointLink ? buildFallbackResponseTypeDecl(componentName) : "";
  const apiResponseType = hasEndpointLink
    ? `${componentName}Response`
    : `${componentName}FallbackResponse`;
  const eventTargetRefs = collectEventTargetRefs(actionSteps);
  const eventTargetType = buildEventTargetType(eventTargetRefs, "  ");
  const eventTargetSnapshotCode = buildEventTargetSnapshotCode(eventTargetRefs);
  const hookTypeImports = collectHookCallbackTypeImports(
    hookCallbacks,
    `${secondaryTypeImports}${typeDefs.join("\n\n")}`,
  );
  const actionStepTypeImports = collectActionStepTypeImports(
    actionSteps,
    `${secondaryTypeImports}${hookTypeImports}${typeDefs.join("\n\n")}`,
  );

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

  return `"use client";

import React, { useState } from "react";
${navImportLines}${storeImports}${transformerImportLines}${authImports.importStatement}${apiToastImportLine}${libImports}${hasApiUrl ? `import { executeApiAction } from "@/lib/api-client";\n` : ""}import { Button } from "@workspace/ui/components/button";
${secondaryTypeImports}${hookTypeImports}${actionStepTypeImports}${typeDefs.join("\n\n")}
${fallbackResponseTypeDecl}${secondaryFallbackTypeDecls}export interface ${componentName}ActionContext {
  onTrigger?: ${componentName}Props["onTrigger"];
  router?: { push: (href: string) => void; replace?: (href: string) => void };
  routeParams?: Record<string, string | string[] | undefined>;
  routeSearchParams?: Record<string, string | string[] | undefined> | URLSearchParams;
  payload?: Record<string, string | number | boolean | null | undefined>;
  bodyFields?: Record<string, string | number | boolean | null | undefined>;
${eventTargetRefs.length > 0 ? `  eventTarget?: ${eventTargetType};\n` : ""}${hooksContextField}}

export async function handle${componentName}(ctx: ${componentName}ActionContext = {}) {
  const onTrigger = ctx.onTrigger;
${eventTargetRefs.length > 0 ? `  const eventTarget = ctx.eventTarget || {};\n` : ""}${needsBodyFieldsWithBindings ? `  const bodyFields: Record<string, string | number | boolean | null | undefined> = { ...(ctx.bodyFields || ctx.payload || {}) };\n` : ""}${navResult.needsUseRouter || authReqs.needsUseRouter || apiBranchReqs.needsUseRouter ? `  const routerContext = ctx.router;\n  const router = { push: (url: string) => { if (routerContext) { routerContext.push(url); } else if (typeof window !== "undefined") { window.location.href = url; } }, replace: (url: string) => { if (routerContext?.replace) { routerContext.replace(url); } else if (typeof window !== "undefined") { window.location.replace(url); } } };\n` : ""}${transImports.needsUseParams || navResult.needsUseParams || authReqs.needsUseParams || apiBranchReqs.needsUseParams || apiBindings.needsUseParams || hookReqs.needsUseParams ? `  const routeParams = ctx.routeParams;\n` : ""}${transImports.needsUseSearchParams || navResult.needsUseSearchParams || authReqs.needsUseSearchParams || apiBranchReqs.needsUseSearchParams || apiBindings.needsUseSearchParams || hookReqs.needsUseSearchParams ? `  const routeSearchParams = ctx.routeSearchParams;\n` : ""}
${urlInfo.baseUrlDeclaration ? `  ${urlInfo.baseUrlDeclaration}\n` : ""}${preAuthCode}${preStepsCode}${preWsEmitCode}${preRtcEmitCode}${storeSnippet.preTrigger}${preHookCode}${apiBindings.hasPathBindings ? `  const pathParams: Record<string, string> = {};\n${apiBindings.pathAssignments.map((a) => `  ${a}\n`).join("")}` : ""}${apiBindings.hasQueryBindings ? `  const queryParams: Record<string, string> = {};\n${apiBindings.queryAssignments.map((a) => `  ${a}\n`).join("")}` : ""}${apiBindings.hasHeaderBindings ? `  const customHeaders: Record<string, string> = {};\n${apiBindings.headerAssignments.map((a) => `  ${a}\n`).join("")}` : ""}${apiBindings.hasBodyBindings ? `  const payloadBody: Record<string, string | number | boolean | null | undefined> = {};\n${apiBindings.bodyAssignments.map((a) => `  ${a}\n`).join("")}` : ""}${apiBindings.hasPathBindings ? `  let resolvedUrl = ${urlInfo.urlExpression};\n  Object.entries(pathParams).forEach(([key, val]) => {\n    if (val !== undefined && val !== "") {\n      resolvedUrl = resolvedUrl.replace(new RegExp(":" + key + "\\\\b|\\\\{" + key + "\\\\}", "g"), encodeURIComponent(String(val)));\n    }\n  });\n` : ""}${apiExecutingCode}${hasApiUrl ? `  const result = await executeApiAction<${apiResponseType}>({\n    eventName: "${eventName}",\n    eventType: "${eventType}",\n    url: ${apiBindings.hasPathBindings ? "resolvedUrl" : urlInfo.urlExpression},\n    method: "${upperMethod}",\n    requireAuth: ${Boolean(requireAuth)},\n${apiBindings.hasHeaderBindings ? `    customHeaders: Object.keys(customHeaders).length > 0 ? customHeaders : undefined,\n` : ""}${apiBindings.hasQueryBindings ? `    queryParams: Object.keys(queryParams).length > 0 ? queryParams : undefined,\n` : ""}${apiBindings.hasBodyBindings ? `    requestBody: Object.keys(payloadBody).length > 0 ? payloadBody : undefined,\n` : ""}  });\n  const resData = result.data;\n` : ""}${secondaryApiResult.code}${apiOutcomeCode}
${postAuthCode}${postStepsCode}${postWsEmitCode}${postRtcEmitCode}${storeSnippet.postTrigger}${postHookCode}${navResult.navigationCode ? `${navResult.navigationCode}\n` : ""}${hasApiUrl ? "  return resData;\n" : ""}}

export function ${componentName}({ onTrigger${hookCallbacks.length > 0 ? ", hooks" : ""} }: ${componentName}Props${hookCallbacks.length > 0 ? ` & { hooks?: ${hooksPropType} }` : ""}) {
  const [isSubmitting, setIsSubmitting] = useState(false);
${navResult.needsUseRouter || authReqs.needsUseRouter || apiBranchReqs.needsUseRouter ? `  const router = useRouter();\n` : ""}${transImports.needsUseParams || navResult.needsUseParams || authReqs.needsUseParams || apiBranchReqs.needsUseParams || apiBindings.needsUseParams || hookReqs.needsUseParams ? `  const routeParams = useParams();\n` : ""}${transImports.needsUseSearchParams || navResult.needsUseSearchParams || authReqs.needsUseSearchParams || apiBranchReqs.needsUseSearchParams || apiBindings.needsUseSearchParams || hookReqs.needsUseSearchParams ? `  const routeSearchParams = useSearchParams();\n` : ""}
  const handleClick = async (e: React.MouseEvent) => {
    e.preventDefault();
${eventTargetSnapshotCode}    setIsSubmitting(true);
    try {
      await handle${componentName}({
        onTrigger,
${eventTargetRefs.length > 0 ? `        eventTarget,\n` : ""}${hookCallbacks.length > 0 ? `        hooks,\n` : ""}${navResult.needsUseRouter || authReqs.needsUseRouter || apiBranchReqs.needsUseRouter ? `        router,\n` : ""}${transImports.needsUseParams || navResult.needsUseParams || authReqs.needsUseParams || apiBranchReqs.needsUseParams || apiBindings.needsUseParams || hookReqs.needsUseParams ? `        routeParams,\n` : ""}${transImports.needsUseSearchParams || navResult.needsUseSearchParams || authReqs.needsUseSearchParams || apiBranchReqs.needsUseSearchParams || apiBindings.needsUseSearchParams || hookReqs.needsUseSearchParams ? `        routeSearchParams,\n` : ""}      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Button
      onClick={handleClick}
      disabled={isSubmitting}
      className="cursor-pointer font-medium shadow-sm"
    >
      {isSubmitting ? "Executing..." : "${eventName}"}
    </Button>
  );
}

export default ${componentName};
`;
}
