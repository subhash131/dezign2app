import {
  Endpoint,
  StoreActionBinding,
  FrontendActionStepDraft,
  NavigationPathParamBinding,
  NavigationQueryParamBinding,
  EventHandlerConfig,
} from "@workspace/canvas/types";
import { ResolvedEventParameters, type SecondaryApiCallMeta } from "../types";
import { toStoreBaseName, toStoreHookName } from "../../storeGenerators";
import {
  buildFallbackResponseTypeDecl,
  generateStoreUpdatesCode,
  inferStoreBindingsFromActionSteps,
  renderSecondaryApiCallsCode,
} from "../storeBindingHelpers";
import { resolveBaseUrlInfo } from "../paramUtils";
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

function escapeJsxAttr(val: string | number | boolean | null | undefined): string {
  if (val === null || val === undefined) return "";
  return String(val).replace(/"/g, "&quot;");
}

function buildEventHandlerControlLines(
  cfg?: EventHandlerConfig,
  eventType?: string,
): { guardLines: string[]; usesOnceRef: boolean; usesPendingRef: boolean } {
  const lower = (eventType || "").toLowerCase();
  const isSubmit = lower === "submit";
  const lines: string[] = [];
  let usesOnceRef = false;
  let usesPendingRef = false;

  const preventDefault = cfg?.passive ? false : cfg?.preventDefault ?? isSubmit;
  if (preventDefault) {
    lines.push("    e.preventDefault();");
  }
  if (cfg?.stopPropagation) {
    lines.push("    e.stopPropagation();");
  }
  if (cfg?.stopImmediatePropagation) {
    lines.push("    e.nativeEvent?.stopImmediatePropagation?.();");
  }
  if (cfg?.onlySelf) {
    lines.push("    if (e.target !== e.currentTarget) return;");
  }
  if (cfg?.primaryButtonOnly) {
    lines.push('    if ("button" in e && e.button !== 0) return;');
  }
  if (cfg?.ignoreComposing) {
    lines.push('    if ("nativeEvent" in e && (e.nativeEvent as { isComposing?: boolean })?.isComposing) return;');
  }
  if (cfg?.keyFilter && cfg.keyFilter.length > 0) {
    const keysJson = JSON.stringify(cfg.keyFilter);
    lines.push(`    if ("key" in e && !${keysJson}.includes(String(e.key))) return;`);
  }
  if (cfg?.modifiers) {
    const m = cfg.modifiers;
    const checks: string[] = [];
    if (m.ctrl) checks.push('!("ctrlKey" in e && e.ctrlKey)');
    else if (m.exact) checks.push('("ctrlKey" in e && e.ctrlKey)');
    if (m.meta) checks.push('!("metaKey" in e && e.metaKey)');
    else if (m.exact) checks.push('("metaKey" in e && e.metaKey)');
    if (m.shift) checks.push('!("shiftKey" in e && e.shiftKey)');
    else if (m.exact) checks.push('("shiftKey" in e && e.shiftKey)');
    if (m.alt) checks.push('!("altKey" in e && e.altKey)');
    else if (m.exact) checks.push('("altKey" in e && e.altKey)');
    if (checks.length > 0) {
      lines.push(`    if (${checks.join(" || ")}) return;`);
    }
  }
  if (cfg?.once) {
    usesOnceRef = true;
    lines.push("    if (hasFiredOnceRef.current) return;");
    lines.push("    hasFiredOnceRef.current = true;");
  }
  if (cfg?.ignoreWhilePending) {
    usesPendingRef = true;
    lines.push("    if (pendingRef.current) return;");
  }
  return { guardLines: lines, usesOnceRef, usesPendingRef };
}

export function generateInteractiveFormEventTemplate({
  componentName,
  eventName,
  eventType,
  url,
  upperMethod,
  requireAuth = true,
  typeDefs,
  params,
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
  eventHandlerConfig,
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
  params: ResolvedEventParameters;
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
  eventHandlerConfig?: EventHandlerConfig;
  secondaryApiCalls?: SecondaryApiCallMeta[];
  hookSetterTypes?: HookSetterValueTypeMap;
}): string {
  const {
    mergedPathParams,
    mergedQueryParams,
    mergedHeaders,
    bodyFields,
    hasPathParams,
    hasQueryParams,
    hasHeaders,
    hasBodyFields,
    hasRawJson,
    pathParamsDefault,
    queryParamsDefault,
    headersDefault,
    bodyFieldsDefault,
    defaultRawJsonString,
  } = params;

  const libImports = resolveActionLibImports(libraries);
  const urlInfo = resolveBaseUrlInfo(url, serviceName);

  const hasApiUrl = Boolean(url && url.trim() && url !== "#");
  const navStep = Array.isArray(actionSteps)
    ? actionSteps.find((s) => s.type === "navigation")
    : undefined;

  const { preSteps, postSteps } = partitionTransformerSteps(actionSteps, hasApiUrl);
  const allTransformerSteps = [...preSteps, ...postSteps];
  const transImports = resolveTransformerImports(allTransformerSteps);
  const { preWsSteps, postWsSteps } = partitionWebSocketEmitSteps(actionSteps, hasApiUrl);
  const wsEmitImports = resolveWebSocketEmitImports(actionSteps || []);
  const { preRtcSteps, postRtcSteps } = partitionWebRtcEmitSteps(actionSteps, hasApiUrl);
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
    hasPrimaryPathParams: true,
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

  const hasPayload = hasBodyFields || hasRawJson || apiBindings.hasBodyBindings;
  const storeSnippet = generateStoreUpdatesCode({
    bindings,
    hasApiUrl,
    lastTransformerOutputVar,
    payloadVar: hasPayload ? "payloadBody" : "undefined",
    hasPayload,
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

  const navImports = new Set<string>();
  if (navResult.needsUseRouter || authReqs.needsUseRouter || apiBranchReqs.needsUseRouter) navImports.add("useRouter");
  if (hasPathParams || transImports.needsUseParams || navResult.needsUseParams || authReqs.needsUseParams || apiBranchReqs.needsUseParams || apiBindings.needsUseParams || wsEmitImports.needsUseParams || rtcEmitImports.needsUseParams || hookReqs.needsUseParams || secondaryApiResult.needsUseParams) navImports.add("useParams");
  if (hasQueryParams || transImports.needsUseSearchParams || navResult.needsUseSearchParams || authReqs.needsUseSearchParams || apiBranchReqs.needsUseSearchParams || apiBindings.needsUseSearchParams || wsEmitImports.needsUseSearchParams || rtcEmitImports.needsUseSearchParams || hookReqs.needsUseSearchParams || secondaryApiResult.needsUseSearchParams) navImports.add("useSearchParams");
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

  const eventTargetRefs = collectEventTargetRefs(actionSteps);
  const eventTargetType = buildEventTargetType(eventTargetRefs, "  ");
  const eventTargetSnapshotCode = buildEventTargetSnapshotCode(eventTargetRefs);
  const handlerControls = buildEventHandlerControlLines(eventHandlerConfig, eventType);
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

import React, { useState, useEffect${handlerControls.usesOnceRef || handlerControls.usesPendingRef ? ", useRef" : ""} } from "react";
${navImportLines}${storeImports}${transformerImportLines}${authImports.importStatement}${apiToastImportLine}${hasApiUrl ? `import { executeApiAction } from "@/lib/api-client";\n` : ""}import { Button } from "@workspace/ui/components/button";
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from "@workspace/ui/components/card";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Textarea } from "@workspace/ui/components/textarea";
${libImports}${secondaryTypeImports}${hookTypeImports}${actionStepTypeImports}${typeDefs.join("\n\n")}
${fallbackResponseTypeDecl}${secondaryFallbackTypeDecls}export interface ${componentName}ActionContext {
  onTrigger?: ${componentName}Props["onTrigger"];
  router?: { push: (href: string) => void; replace?: (href: string) => void };
  routeParams?: Record<string, string | string[] | undefined>;
  routeSearchParams?: Record<string, string | string[] | undefined> | URLSearchParams;
  payload?: Record<string, string | number | boolean | null | undefined>;
  pathParams?: Record<string, string>;
  queryParams?: Record<string, string>;
  headers?: Record<string, string>;
  bodyFields?: Record<string, string | number | boolean | null | undefined>;
  rawJsonBody?: string;
  eventTarget?: ${eventTargetType};
${hooksContextField}}

export async function handle${componentName}(ctx: ${componentName}ActionContext = {}) {
  const onTrigger = ctx.onTrigger;
${eventTargetRefs.length > 0 ? `  const eventTarget = ctx.eventTarget || {};\n` : ""}
${navResult.needsUseRouter || authReqs.needsUseRouter || apiBranchReqs.needsUseRouter ? `  const routerContext = ctx.router;\n  const router = { push: (url: string) => { if (routerContext) { routerContext.push(url); } else if (typeof window !== "undefined") { window.location.href = url; } }, replace: (url: string) => { if (routerContext?.replace) { routerContext.replace(url); } else if (typeof window !== "undefined") { window.location.replace(url); } } };\n` : ""}${hasPathParams || transImports.needsUseParams || navResult.needsUseParams || authReqs.needsUseParams || apiBranchReqs.needsUseParams || apiBindings.needsUseParams || hookReqs.needsUseParams ? `  const routeParams = ctx.routeParams;\n` : ""}${hasQueryParams || transImports.needsUseSearchParams || navResult.needsUseSearchParams || authReqs.needsUseSearchParams || apiBranchReqs.needsUseSearchParams || apiBindings.needsUseSearchParams || hookReqs.needsUseSearchParams ? `  const routeSearchParams = ctx.routeSearchParams;\n` : ""}  const pathParams: Record<string, string> = { ...(${pathParamsDefault}), ...(ctx.pathParams || {}) };
  const queryParams: Record<string, string> = { ...(${queryParamsDefault}), ...(ctx.queryParams || {}) };
  const customHeaders: Record<string, string> = { ...(${headersDefault}), ...(ctx.headers || {}) };
  const bodyFields: Record<string, string | number | boolean | null | undefined> = { ...(${bodyFieldsDefault}), ...(ctx.bodyFields || ctx.payload || {}) };
  const rawJsonBody: string = ctx.rawJsonBody !== undefined ? ctx.rawJsonBody : ${defaultRawJsonString};
${apiBindings.hasPathBindings ? apiBindings.pathAssignments.map((a) => `  ${a}\n`).join("") : ""}${apiBindings.hasQueryBindings ? apiBindings.queryAssignments.map((a) => `  ${a}\n`).join("") : ""}${apiBindings.hasHeaderBindings ? apiBindings.headerAssignments.map((a) => `  ${a}\n`).join("") : ""}
  const computeFinalUrl = (): string => {
    let currentUrl = "${url}";
    let origin = "";
    let pathnameAndRest = currentUrl;
    const matchOrigin = currentUrl.match(/^([a-zA-Z]+:\\/\\/[^/]+)(.*)$/);
    if (matchOrigin) {
      origin = ${urlInfo.hasBaseUrl ? `(process.env.${urlInfo.publicEnvVarName} || process.env.${urlInfo.envVarName} || matchOrigin[1] || "").replace(/\\/$/, "")` : `matchOrigin[1] || ""`};
      pathnameAndRest = matchOrigin[2] || "";
    }
${hasPathParams || apiBindings.hasPathBindings ? `    Object.entries(pathParams).forEach(([key, val]) => {
      if (val !== undefined && val !== "") {
        pathnameAndRest = pathnameAndRest.replace(new RegExp(":" + key + "\\\\b|\\\\{" + key + "\\\\}", "g"), encodeURIComponent(String(val)));
      }
    });\n` : ""}    let finalUrl = origin + pathnameAndRest;
${hasQueryParams || apiBindings.hasQueryBindings ? `    const search = new URLSearchParams();
    Object.entries(queryParams).forEach(([key, val]) => {
      if (val !== undefined && val !== "") {
        search.append(key, String(val));
      }
    });
    const qs = search.toString();
    if (qs) {
      finalUrl += (finalUrl.includes("?") ? "&" : "?") + qs;
    }\n` : ""}    return finalUrl;
  };

  const finalUrl = computeFinalUrl();${hasBodyFields || hasRawJson || apiBindings.hasBodyBindings ? `  let payloadBody: Record<string, string | number | boolean | null | undefined> | undefined = ${apiBindings.hasBodyBindings && !hasBodyFields && !hasRawJson ? "{}" : "undefined"};\n` : ""}${hasBodyFields ? `  payloadBody = { ...bodyFields };\n` : ""}${hasRawJson ? `  if (rawJsonBody.trim()) {
    try {
      const parsed = JSON.parse(rawJsonBody);
      payloadBody = typeof parsed === "object" && parsed !== null ? parsed : undefined;
    } catch {
      // programmatic trigger continues with raw/undefined
    }
  }\n` : ""}${apiBindings.hasBodyBindings ? `  payloadBody = payloadBody || {};\n${apiBindings.bodyAssignments.map((a) => `  ${a}\n`).join("")}` : ""}${preAuthCode}${preStepsCode}${preWsEmitCode}${preRtcEmitCode}${storeSnippet.preTrigger}${preHookCode}${apiExecutingCode}${hasApiUrl ? `  const result = await executeApiAction<${apiResponseType}>({\n    eventName: "${eventName}",\n    eventType: "${eventType}",\n    url: finalUrl,\n    method: "${upperMethod}",\n    requireAuth: ${Boolean(requireAuth)},\n    customHeaders: ${hasHeaders || apiBindings.hasHeaderBindings ? "Object.keys(customHeaders).length > 0 ? customHeaders : undefined" : "undefined"},\n    queryParams: ${hasQueryParams || apiBindings.hasQueryBindings ? "Object.keys(queryParams).length > 0 ? queryParams : undefined" : "undefined"},\n    requestBody: ${hasBodyFields || hasRawJson || apiBindings.hasBodyBindings ? "payloadBody" : "undefined"},\n  });\n  const resData = result.data;\n` : ""}${secondaryApiResult.code}${apiOutcomeCode}
${postAuthCode}${postStepsCode}${postWsEmitCode}${postRtcEmitCode}${storeSnippet.postTrigger}${postHookCode}${navResult.navigationCode ? `${navResult.navigationCode}\n` : ""}${hasApiUrl ? "  return resData;\n" : ""}}

export function ${componentName}({ onTrigger${hookCallbacks.length > 0 ? ", hooks" : ""} }: ${componentName}Props${hookCallbacks.length > 0 ? ` & { hooks?: ${hooksPropType} }` : ""}) {
  const [isSubmitting, setIsSubmitting] = useState(false);
${handlerControls.usesOnceRef ? `  const hasFiredOnceRef = useRef(false);\n` : ""}${handlerControls.usesPendingRef ? `  const pendingRef = useRef(false);\n` : ""}
${navResult.needsUseRouter || authReqs.needsUseRouter || apiBranchReqs.needsUseRouter ? `  const router = useRouter();\n` : ""}${hasPathParams || transImports.needsUseParams || navResult.needsUseParams || authReqs.needsUseParams || apiBranchReqs.needsUseParams || apiBindings.needsUseParams || wsEmitImports.needsUseParams || hookReqs.needsUseParams ? `  const routeParams = useParams();\n` : ""}${hasQueryParams || transImports.needsUseSearchParams || navResult.needsUseSearchParams || authReqs.needsUseSearchParams || apiBranchReqs.needsUseSearchParams || apiBindings.needsUseSearchParams || wsEmitImports.needsUseSearchParams || hookReqs.needsUseSearchParams ? `  const routeSearchParams = useSearchParams();\n` : ""}${hasPathParams ? `  const [pathParams, setPathParams] = useState<Record<string, string>>(${pathParamsDefault});\n` : ""}${hasQueryParams ? `  const [queryParams, setQueryParams] = useState<Record<string, string>>(${queryParamsDefault});\n` : ""}${hasHeaders ? `  const [customHeaders, setCustomHeaders] = useState<Record<string, string>>(${headersDefault});\n` : ""}${hasBodyFields ? `  const [bodyFields, setBodyFields] = useState<Record<string, string | number | boolean | null | undefined>>(${bodyFieldsDefault});\n` : ""}${hasRawJson ? `  const [rawJsonBody, setRawJsonBody] = useState<string>(${defaultRawJsonString});\n  const [jsonError, setJsonError] = useState<string | null>(null);\n` : ""}
${hasPathParams ? `  useEffect(() => {
    if (routeParams) {
      setPathParams((prev) => {
        const next = { ...prev };
        Object.entries(routeParams).forEach(([k, v]) => {
          if (v !== undefined) next[k] = Array.isArray(v) ? v.join("/") : String(v);
        });
        return next;
      });
    }
  }, [routeParams]);\n` : ""}${hasQueryParams ? `  useEffect(() => {
    if (routeSearchParams) {
      setQueryParams((prev) => {
        const next = { ...prev };
        routeSearchParams.forEach((v, k) => {
          if (v !== undefined) next[k] = v;
        });
        return next;
      });
    }
  }, [routeSearchParams]);\n` : ""}
  const handleFormSubmit = async (e: React.FormEvent) => {
${handlerControls.guardLines.join("\n")}${handlerControls.guardLines.length > 0 ? "\n" : ""}${eventTargetSnapshotCode}${hasRawJson ? `    if (rawJsonBody && rawJsonBody.trim()) {
      try {
        JSON.parse(rawJsonBody);
        setJsonError(null);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setJsonError("Invalid JSON: " + message);
        return;
      }
    }\n` : ""}${handlerControls.usesPendingRef ? `    pendingRef.current = true;\n` : ""}    setIsSubmitting(true);
    try {
      await handle${componentName}({
        onTrigger,
${eventTargetRefs.length > 0 ? `        eventTarget,\n` : ""}${hookCallbacks.length > 0 ? `        hooks,\n` : ""}${navResult.needsUseRouter || authReqs.needsUseRouter || apiBranchReqs.needsUseRouter ? `        router,\n` : ""}${hasPathParams || transImports.needsUseParams || navResult.needsUseParams || authReqs.needsUseParams || apiBranchReqs.needsUseParams || apiBindings.needsUseParams || hookReqs.needsUseParams ? `        routeParams: routeParams ? Object.fromEntries(Object.entries(routeParams).map(([k, v]) => [k, Array.isArray(v) ? v.join("/") : String(v)])) : undefined,\n` : ""}${hasQueryParams || transImports.needsUseSearchParams || navResult.needsUseSearchParams || authReqs.needsUseSearchParams || apiBranchReqs.needsUseSearchParams || apiBindings.needsUseSearchParams || hookReqs.needsUseSearchParams ? `        routeSearchParams,\n` : ""}${hasPathParams ? `        pathParams,\n` : ""}${hasQueryParams ? `        queryParams,\n` : ""}${hasHeaders ? `        headers: customHeaders,\n` : ""}${hasBodyFields ? `        bodyFields,\n` : ""}${hasRawJson ? `        rawJsonBody,\n` : ""}      });
    } finally {
${handlerControls.usesPendingRef ? `      pendingRef.current = false;\n` : ""}      setIsSubmitting(false);
    }
  };

  return (
    <Card className="w-full border-border shadow-sm">
      <CardHeader className="p-4 pb-3 border-b border-border/50">
        <CardTitle className="text-sm font-bold text-card-foreground">
          ${eventName}
        </CardTitle>
      </CardHeader>

      <form onSubmit={handleFormSubmit}>
        <CardContent className="p-4 space-y-4 text-xs">
${hasPathParams ? `          {/* Path Parameters */}
          <div className="space-y-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Path Parameters
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
${mergedPathParams.filter((p) => Boolean(p && p.name && p.name.trim())).map((p) => `              <div key="${p.name}" className="space-y-1">
                <Label className="text-[11px] font-mono text-muted-foreground">
                  :${p.name}${p.required ? ` <span className="text-destructive font-sans">*</span>` : ""}
                </Label>
                <Input
                  className="h-8 text-xs bg-background font-mono"
                  placeholder="${escapeJsxAttr(p.description || p.defaultValue || p.name)}"
                  value={pathParams["${p.name}"] ?? ""}
                  required={${Boolean(p.required)}}
                  onChange={(e) =>
                    setPathParams((prev) => ({ ...prev, "${p.name}": e.target.value }))
                  }
                />
              </div>`).join("\n")}
            </div>
          </div>
` : ""}${hasQueryParams ? `          {/* Query Parameters */}
          <div className="space-y-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Query Parameters
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
${mergedQueryParams.filter((q) => Boolean(q && q.name && q.name.trim())).map((q) => `              <div key="${q.name}" className="space-y-1">
                <Label className="text-[11px] font-mono text-muted-foreground">
                  ${q.name}${q.required ? ` <span className="text-destructive font-sans">*</span>` : ""}
                </Label>
                <Input
                  type="${q.type === "number" ? "number" : "text"}"
                  className="h-8 text-xs bg-background font-mono"
                  placeholder="${escapeJsxAttr(q.description || q.defaultValue || q.name)}"
                  value={queryParams["${q.name}"] ?? ""}
                  required={${Boolean(q.required)}}
                  onChange={(e) =>
                    setQueryParams((prev) => ({ ...prev, "${q.name}": e.target.value }))
                  }
                />
              </div>`).join("\n")}
            </div>
          </div>
` : ""}${hasHeaders ? `          {/* Headers */}
          <div className="space-y-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Headers
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
${mergedHeaders.filter((h) => Boolean(h && h.name && h.name.trim())).map((h) => `              <div key="${h.name}" className="space-y-1">
                <Label className="text-[11px] font-mono text-muted-foreground">
                  ${h.name}${h.required ? ` <span className="text-destructive font-sans">*</span>` : ""}
                </Label>
                <Input
                  className="h-8 text-xs bg-background font-mono"
                  placeholder="${escapeJsxAttr(h.description || h.defaultValue || h.name)}"
                  value={customHeaders["${h.name}"] ?? ""}
                  required={${Boolean(h.required)}}
                  onChange={(e) =>
                    setCustomHeaders((prev) => ({ ...prev, "${h.name}": e.target.value }))
                  }
                />
              </div>`).join("\n")}
            </div>
          </div>
` : ""}${hasBodyFields ? `          {/* Request Body Fields */}
          <div className="space-y-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Request Body
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
${bodyFields.filter((f) => Boolean(f && f.name && f.name.trim())).map((f) => {
  if (f.type === "boolean") {
    return `              <div key="${f.name}" className="space-y-1">
                <Label className="text-[11px] font-mono text-muted-foreground">
                  ${f.name}${f.required ? ` <span className="text-destructive font-sans">*</span>` : ""}
                </Label>
                <select
                  className="flex h-8 w-full rounded-md border border-input bg-background px-3 py-1 text-xs shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring font-mono"
                  value={String(bodyFields["${f.name}"] ?? "false")}
                  onChange={(e) =>
                    setBodyFields((prev) => ({ ...prev, "${f.name}": e.target.value === "true" }))
                  }
                >
                  <option value="true">true</option>
                  <option value="false">false</option>
                </select>
              </div>`;
  }
  if (f.type === "object" || f.type === "array") {
    const defaultPlaceholder = f.type === "array" ? '["item1", "item2"]' : '{"key": "val"}';
    const placeholderAttr = f.description
      ? `placeholder={${JSON.stringify(f.description)}}`
      : `placeholder='${defaultPlaceholder}'`;
    return `              <div key="${f.name}" className="space-y-1 sm:col-span-2">
                <Label className="text-[11px] font-mono text-muted-foreground">
                  ${f.name} (${f.type})${f.required ? ` <span className="text-destructive font-sans">*</span>` : ""}
                </Label>
                <Textarea
                  className="min-h-[60px] text-xs font-mono bg-background"
                  ${placeholderAttr}
                  value={typeof bodyFields["${f.name}"] === "object" ? JSON.stringify(bodyFields["${f.name}"]) : (bodyFields["${f.name}"] !== undefined && bodyFields["${f.name}"] !== null ? String(bodyFields["${f.name}"]) : "")}
                  onChange={(e) => {
                    const text = e.target.value;
                    try {
                      const parsed = JSON.parse(text);
                      setBodyFields((prev) => ({ ...prev, "${f.name}": parsed }));
                    } catch {
                      setBodyFields((prev) => ({ ...prev, "${f.name}": text }));
                    }
                  }}
                />
              </div>`;
  }
  return `              <div key="${f.name}" className="space-y-1">
                <Label className="text-[11px] font-mono text-muted-foreground">
                  ${f.name}${f.required ? ` <span className="text-destructive font-sans">*</span>` : ""}
                </Label>
                <Input
                  type="${f.type === "number" ? "number" : "text"}"
                  className="h-8 text-xs bg-background font-mono"
                  placeholder="${escapeJsxAttr(f.description || f.defaultValue || f.name)}"
                  value={bodyFields["${f.name}"] !== undefined && bodyFields["${f.name}"] !== null ? String(bodyFields["${f.name}"]) : ""}
                  required={${Boolean(f.required)}}
                  onChange={(e) =>
                    setBodyFields((prev) => ({
                      ...prev,
                      "${f.name}": ${f.type === "number" ? `Number(e.target.value)` : `e.target.value`},
                    }))
                  }
                />
              </div>`;
}).join("\n")}
            </div>
          </div>
` : ""}${hasRawJson ? `          {/* Raw JSON Body */}
          <div className="space-y-1.5">
            <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Request Body (JSON)
            </Label>
            <Textarea
              className="min-h-[90px] text-xs font-mono bg-background"
              value={rawJsonBody}
              onChange={(e) => {
                setRawJsonBody(e.target.value);
                if (jsonError) setJsonError(null);
              }}
            />
            {jsonError && (
              <span className="text-[10px] text-destructive font-mono">{jsonError}</span>
            )}
          </div>
` : ""}        </CardContent>

        <CardFooter className="p-4 pt-2 border-t border-border/50 flex justify-end">
          <Button
            type="submit"
            size="sm"
            disabled={isSubmitting}
            className="cursor-pointer font-semibold shadow"
          >
            {isSubmitting ? "Executing..." : "${eventName}"}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}

export default ${componentName};
`;
}
