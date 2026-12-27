import { tool } from "@langchain/core/tools";
import {
  getEndpointPipelineValidationIssues,
  getNodePipelineValidationIssues,
  getWebPageActionOutHandle,
  type BackendEdgeType,
  type BackendNodeData,
  type BackendNodeType,
  type CanvasElements,
  type Endpoint,
  type NodeLike,
  type PageSection,
  type RawEndpointRecord,
  type RawEventRecord,
} from "@workspace/canvas";
import { z } from "zod";
import type { GraphAnnotation } from "../state";
import { ensureFreshCanvasSnapshot } from "../canvasFreshness";
import {
  formatCanvasState,
  getConvexClient,
  type FetchedCanvasElements,
  type FetchedCanvasNode,
} from "../utils";
import { resolveHandleLabel } from "../../graph/engine/formatters";
import { buildGraph } from "../../graph/engine/builder";
import { fetchStudioSummaryBlock } from "./gateway-and-auth/web-page/studioHelpers";
import { collectActionStepMappingWarnings } from "./gateway-and-auth/web-page/sectionInputNormalization";
import {
  fetchAndFormatWebPageSlice,
  hydrateSnapshotWebPagesById,
  hydrateTargetedWebPagesInSnapshot,
  type WebPageToolSliceType,
} from "./gateway-and-auth/web-page/webPageReadHelpers";
import { hydrateEntityDbOperationsForValidation } from "./dbOperationBindings";

function formatSourcePreview(src: unknown): string {
  if (src === null || src === undefined) return "?";
  if (typeof src !== "object") return JSON.stringify(String(src));
  const s = src as Record<string, unknown>;
  switch (s.kind) {
    case "literal":
      return JSON.stringify(s.value ?? "");
    case "event_target": {
      const ref = String(s.targetRef || "currentTarget");
      const prop = String(s.propPath || "value");
      return ref === "event" ? `e.${prop}` : `e.${ref}.${prop}`;
    }
    case "state_var":
      return s.storeName
        ? `${String(s.storeName)}.${String(s.stateKey || "")}`
        : `state.${String(s.stateKey || "")}`;
    case "local_hook":
    case "hook":
      return s.hookName
        ? `hook.${String(s.hookName)}`
        : s.hookId
          ? `hook(${String(s.hookId)})`
          : "hook";
    case "user_input":
      return s.fieldName ? `input.${String(s.fieldName)}` : "state";
    case "prev_response":
      return s.fieldPath ? `step.${String(s.fieldPath)}` : "step";
    case "route_param":
      return `params.${String(s.paramName || "")}`;
    case "query_param":
      return `query.${String(s.paramName || "")}`;
    case "local_storage":
      return `localStorage.${String(s.key || "")}`;
    case "session_storage":
      return `sessionStorage.${String(s.key || "")}`;
    case "cookie":
      return `cookie.${String(s.cookieName || "")}`;
    case "auth_token":
      return "auth.token";
    case "realtime_payload":
      return s.fieldPath ? `stream.${String(s.fieldPath)}` : "stream";
    case "env":
      return `env.${String(s.envKey || s.key || "")}`;
    default:
      if (typeof s.hookName === "string") return `hook.${s.hookName}`;
      if (typeof s.stateKey === "string") return `state.${s.stateKey}`;
      if (typeof s.fieldName === "string") return `input.${s.fieldName}`;
      return String(s.kind || "?");
  }
}

function formatBindingsPreview(bindings: unknown): string {
  if (!Array.isArray(bindings) || bindings.length === 0) return "";
  return bindings
    .slice(0, 8)
    .map((b) => {
      if (!b || typeof b !== "object") return "?";
      const rec = b as Record<string, unknown>;
      const key = String(rec.argName || rec.targetField || rec.field || rec.key || "arg");
      const val =
        rec.source !== undefined
          ? formatSourcePreview(rec.source)
          : rec.value !== undefined
            ? JSON.stringify(rec.value)
            : "?";
      return `${key}=${val}`;
    })
    .join(", ");
}

function formatNestedSteps(steps: unknown, depth: number): string {
  if (!Array.isArray(steps) || steps.length === 0) return "";
  if (depth >= 3) return `[${steps.length} step(s)]`;
  return steps.map((s) => formatActionStepSummary(s, depth + 1)).join(" -> ");
}

export function formatActionStepSummary(step: unknown, depth = 0): string {
  if (!step || typeof step !== "object") return "step";
  const st = step as Record<string, unknown>;
  const type = String(st.type || "step");

  if (type === "auth") {
    const op = typeof st.authOperation === "string" ? st.authOperation : "auth";
    const onExecutingPreview = formatNestedSteps(st.onExecutingSteps, depth);
    const onSuccessPreview = formatNestedSteps(st.onSuccessSteps, depth);
    const onErrorPreview = formatNestedSteps(st.onErrorSteps, depth);
    const detailParts = [`op=${op}`];
    if (op === "signInWithEmail" || op === "signUpWithEmail") {
      detailParts.push(
        `email=${st.authEmailSource ? formatSourcePreview(st.authEmailSource) : "MISSING"}`,
      );
      detailParts.push(
        `password=${st.authPasswordSource ? formatSourcePreview(st.authPasswordSource) : "MISSING"}`,
      );
      if (op === "signUpWithEmail") {
        detailParts.push(
          `name=${st.authNameSource ? formatSourcePreview(st.authNameSource) : "MISSING"}`,
        );
      }
    } else if (op === "signInSocial") {
      detailParts.push(`provider=${String(st.authProvider || "google")}`);
    } else if (op === "setActiveOrg" || op === "leaveOrg") {
      detailParts.push(
        `orgId=${st.authOrgIdSource ? formatSourcePreview(st.authOrgIdSource) : "MISSING"}`,
      );
    }
    if (typeof st.authCallbackUrl === "string" && st.authCallbackUrl) {
      detailParts.push(`callbackUrl=${st.authCallbackUrl}`);
    }
    if (typeof st.authOutputVariable === "string" && st.authOutputVariable) {
      detailParts.push(`out=${st.authOutputVariable}`);
    }
    if (onExecutingPreview) {
      detailParts.push(`onExecuting=[${onExecutingPreview}]`);
    }
    detailParts.push(
      `onSuccess=${onSuccessPreview ? `[${onSuccessPreview}]` : st.authCallbackUrl ? "callbackUrl" : "MISSING"}`,
    );
    detailParts.push(
      `onError=${onErrorPreview ? `[${onErrorPreview}]` : "MISSING"}`,
    );
    return `auth(${detailParts.join(", ")})`;
  }

  if (type === "hook_call") {
    const hookName = String(st.hookName || "hook");
    const mode = String(st.hookCallMode || "call");
    const scope = typeof st.hookScope === "string" ? st.hookScope : undefined;
    const outVar = typeof st.outputVariable === "string" && st.outputVariable ? ` -> ${st.outputVariable}` : "";
    const scopeSuffix = scope ? `[${scope}]` : "";
    if (mode === "setter") {
      const setter =
        (typeof st.hookSetterName === "string" && st.hookSetterName.trim()) ||
        `set${hookName.charAt(0).toUpperCase()}${hookName.slice(1)}`;
      const valSrc = st.hookValueSource ?? st.hookPayloadSource;
      return `hook_call${scopeSuffix}(${setter}(${formatSourcePreview(valSrc)})${outVar})`;
    }
    if (mode === "dispatch") {
      const payload = st.hookPayloadSource ? `, ${formatSourcePreview(st.hookPayloadSource)}` : "";
      return `hook_call${scopeSuffix}(dispatch:${String(st.hookActionName || "ACTION")}${payload}${outVar})`;
    }
    const bindings = formatBindingsPreview(st.hookBindings);
    const argCount = Array.isArray(st.hookBindings) ? st.hookBindings.length : 0;
    return `hook_call${scopeSuffix}(${hookName}(${bindings || `${argCount} args`})${outVar})`;
  }

  if (type === "state_mutation") {
    const storePrefix =
      typeof st.storeName === "string" && st.storeName ? `${st.storeName}.` : "";
    const key = String(st.stateKey || "state");
    const op = String(st.stateActionName || st.stateUpdateType || "set");
    const val = st.stateValueSource ? `(${formatSourcePreview(st.stateValueSource)})` : "";
    return `state_mutation(${storePrefix}${key}.${op}${val})`;
  }

  if (type === "api_call") {
    const method = typeof st.method === "string" ? st.method.toUpperCase() : "";
    const route =
      typeof st.route === "string"
        ? st.route
        : typeof st.url === "string"
          ? st.url
          : "";
    const ep = String(st.endpointId || "endpoint");
    const reqB = formatBindingsPreview(st.requestBindings);
    const resB = formatBindingsPreview(st.responseBindings);
    const parts = [method && route ? `${method} ${route}` : ep];
    if (reqB) parts.push(`req={${reqB}}`);
    if (resB) parts.push(`res={${resB}}`);
    if (typeof st.outputVariable === "string" && st.outputVariable) {
      parts.push(`out=${st.outputVariable}`);
    }
    const onExecutingPreview = formatNestedSteps(st.onExecutingSteps, depth);
    const onSuccessPreview = formatNestedSteps(st.onSuccessSteps, depth);
    const onErrorPreview = formatNestedSteps(st.onErrorSteps, depth);
    if (onExecutingPreview) parts.push(`onExecuting=[${onExecutingPreview}]`);
    if (onSuccessPreview) parts.push(`onSuccess=[${onSuccessPreview}]`);
    if (onErrorPreview) parts.push(`onError=[${onErrorPreview}]`);
    return `api_call(${parts.join(", ")})`;
  }

  if (type === "navigation") {
    const route = String(st.targetRoute || st.targetPageId || "/");
    const extras = [
      typeof st.navigationType === "string" ? st.navigationType : "",
      typeof st.navCondition === "string" && st.navCondition !== "direct" ? st.navCondition : "",
    ]
      .filter(Boolean)
      .join(",");
    return `navigation(${route}${extras ? ` [${extras}]` : ""})`;
  }

  if (type === "notification") {
    const lvl = String(st.notifyLevel || "info");
    const msg = typeof st.notifyMessage === "string" && st.notifyMessage ? `: ${JSON.stringify(st.notifyMessage)}` : "";
    return `notification(${lvl}${msg})`;
  }

  if (type === "variable") {
    const varName = String(st.outputVariable || "var");
    return `variable(${varName}=${formatSourcePreview(st.variableSource)})`;
  }

  if (type === "transform") {
    const fn = String(st.transformerName || (st.functionRef as Record<string, unknown> | undefined)?.name || "transform");
    const bindings = formatBindingsPreview(st.transformBindings);
    const out = typeof st.outputVariable === "string" && st.outputVariable ? ` -> ${st.outputVariable}` : "";
    return `transform(${fn}(${bindings})${out})`;
  }

  if (type === "browser_storage") {
    const val = st.storageValueSource ? `=${formatSourcePreview(st.storageValueSource)}` : "";
    const out = typeof st.outputVariable === "string" && st.outputVariable ? ` -> ${st.outputVariable}` : "";
    return `browser_storage(${String(st.storageEngine || "localStorage")}.${String(st.storageOperation || "set")}(${String(st.storageKey || "")}${val})${out})`;
  }

  if (type === "update_query_params") {
    if (Array.isArray(st.queryParamsUpdates) && st.queryParamsUpdates.length > 0) {
      const items = st.queryParamsUpdates
        .slice(0, 5)
        .map((u) => {
          const rec = (u && typeof u === "object" ? u : {}) as Record<string, unknown>;
          return `${String(rec.key || "param")}=${formatSourcePreview(rec.source)}`;
        })
        .join(", ");
      return `update_query_params(${items})`;
    }
    return `update_query_params(${String(st.queryParamKey || "param")})`;
  }

  if (type === "websocket_emit") {
    const target = String(st.websocketEmitterName || st.websocketEmitterId || "emit");
    const bindings = formatBindingsPreview(st.websocketBindings);
    return `websocket_emit(${target}${bindings ? `(${bindings})` : ""})`;
  }

  if (type === "webrtc_emit") {
    const target = String(st.webrtcEmitterName || st.webrtcEmitterId || "emit");
    const bindings = formatBindingsPreview(st.webrtcBindings);
    return `webrtc_emit(${target}${bindings ? `(${bindings})` : ""})`;
  }

  if (type === "condition") {
    const thenP = formatNestedSteps(st.thenSteps, depth);
    const elseP = formatNestedSteps(st.elseSteps, depth);
    return `condition(${String(st.conditionExpr || "expr")}${thenP ? `, then=[${thenP}]` : ""}${elseP ? `, else=[${elseP}]` : ""})`;
  }

  if (type === "try_catch") {
    const tryP = formatNestedSteps(st.trySteps, depth);
    const catchP = formatNestedSteps(st.catchSteps, depth);
    return `try_catch(try=[${tryP || "empty"}], catch=[${catchP || "empty"}])`;
  }

  if (type === "loop" || type === "for_each") {
    const bodyP = formatNestedSteps(st.loopBody, depth);
    return `${type}(var=${String(st.loopItemVar || "item")}, body=[${bodyP || "empty"}])`;
  }

  if (type === "parallel") {
    const count = Array.isArray(st.parallelBranches) ? st.parallelBranches.length : 0;
    return `parallel(${count} branches)`;
  }

  if (type === "storage_put" || type === "storage_get" || type === "storage_delete") {
    return `${type}(${String(st.bucketId || st.storageNodeId || "bucket")})`;
  }

  if (type === "delay" || type === "wait") {
    return `${type}(${String(st.delayMs ?? st.ms ?? 0)}ms)`;
  }

  return type;
}

export function formatWebPageActionConfigSummary(action: Record<string, unknown>): string {
  const parts: string[] = [];
  if (action.mountConfig && typeof action.mountConfig === "object") {
    const mc = action.mountConfig as Record<string, unknown>;
    parts.push(`mount={strategy:${String(mc.strategy || "client")},cache:${String(mc.cacheMode || "no-store")}}`);
  }
  if (action.effectConfig && typeof action.effectConfig === "object") {
    const ec = action.effectConfig as Record<string, unknown>;
    const deps = Array.isArray(ec.dependencies) ? ec.dependencies.join(",") : "";
    const vars = Array.isArray(ec.variableMappings)
      ? ec.variableMappings
        .map((v) => String((v as Record<string, unknown>)?.variableName || ""))
        .filter(Boolean)
        .join(",")
      : "";
    parts.push(`effect={deps:[${deps}]${vars ? `,vars:[${vars}]` : ""}${ec.debounceMs ? `,debounce:${ec.debounceMs}ms` : ""}}`);
  }
  if (action.intervalConfig && typeof action.intervalConfig === "object") {
    const ic = action.intervalConfig as Record<string, unknown>;
    parts.push(`interval={${String(ic.intervalMs ?? 5000)}ms,immediate:${Boolean(ic.runImmediately)}}`);
  }
  if (action.paramChangeConfig && typeof action.paramChangeConfig === "object") {
    const pc = action.paramChangeConfig as Record<string, unknown>;
    const wp = Array.isArray(pc.watchPathParams) ? pc.watchPathParams.join(",") : "";
    const wq = Array.isArray(pc.watchQueryParams) ? pc.watchQueryParams.join(",") : "";
    parts.push(`paramChange={path:[${wp}],query:[${wq}]}`);
  }
  if (action.unmountConfig && typeof action.unmountConfig === "object") {
    const uc = action.unmountConfig as Record<string, unknown>;
    parts.push(`unmount={scope:${String(uc.scope || "page")},keepalive:${Boolean(uc.keepalive)}}`);
  }
  if (action.timingConfig && typeof action.timingConfig === "object") {
    const tc = action.timingConfig as Record<string, unknown>;
    if (tc.mode && tc.mode !== "none") {
      parts.push(`timing={${String(tc.mode)}:${String(tc.delayMs ?? 300)}ms}`);
    }
  }
  if (action.eventHandlerConfig && typeof action.eventHandlerConfig === "object") {
    const ehc = action.eventHandlerConfig as Record<string, unknown>;
    const flags = [
      ehc.preventDefault ? "preventDefault" : "",
      ehc.stopPropagation ? "stopPropagation" : "",
      ehc.ignoreWhilePending ? "ignoreWhilePending" : "",
      Array.isArray(ehc.keyFilter) && ehc.keyFilter.length > 0 ? `keys:[${ehc.keyFilter.join(",")}]` : "",
      ehc.defaultTargetRef ? `ref:${String(ehc.defaultTargetRef)}` : "",
    ].filter(Boolean);
    if (flags.length > 0) parts.push(`handler={${flags.join(",")}}`);
  }
  if (typeof action.navigationCondition === "string" && action.navigationCondition !== "direct") {
    parts.push(`navCond=${action.navigationCondition}`);
  }
  if (typeof action.targetRoute === "string" && action.targetRoute) {
    parts.push(`targetRoute=${action.targetRoute}`);
  }
  return parts.join(", ");
}

/**
 * Traverses `webPage` nodes' `sections[]` to produce a compact structural
 * breakdown of stateObjects, hooks, componentBindings, actions, and wired edges
 * so agents understand existing page sections before editing or verifying.
 */
export function formatWebPageSectionTraversal(
  nodes: ReadonlyArray<{
    id: string;
    type?: string;
    data?: Record<string, unknown>;
  }>,
  edges: ReadonlyArray<{
    source: string;
    target: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
  }> = [],
): string {
  const webPages = nodes.filter((n) => n.type === "webPage");
  if (webPages.length === 0) return "";

  const nodeLabelById = new Map(
    nodes.map((n) => [
      n.id,
      String(n.data?.route || n.data?.label || n.id),
    ]),
  );

  const pageBlocks: string[] = [];
  for (const page of webPages) {
    const sections = Array.isArray(page.data?.sections)
      ? (page.data.sections as PageSection[])
      : [];
    const pageLocalHooks = Array.isArray(page.data?.localHooks)
      ? (page.data.localHooks as Array<{ name?: string; hookType?: string }>)
      : [];
    if (sections.length === 0 && pageLocalHooks.length === 0) continue;

    const pageTitle = String(page.data?.route || page.data?.label || page.id);
    const accessType = String(page.data?.accessType || "public");
    const zoneId = String(page.data?.zoneId || "public");
    const requireAuth = Boolean(page.data?.requireAuth);
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    const parentWebAppEdge = edges.find((e) => {
      if (e.source !== page.id && e.target !== page.id) return false;
      const otherId = e.source === page.id ? e.target : e.source;
      return nodeById.get(otherId)?.type === "webApp";
    });
    const parentWebAppId = parentWebAppEdge
      ? parentWebAppEdge.source === page.id
        ? parentWebAppEdge.target
        : parentWebAppEdge.source
      : undefined;
    const parentWebApp = parentWebAppId ? nodeById.get(parentWebAppId) : undefined;
    let webAppAuthPart = "";
    if (parentWebApp) {
      const webAppLabel = String(parentWebApp.data?.label || parentWebApp.id);
      const authEdge = edges.find((e) => {
        if (e.source !== parentWebApp.id && e.target !== parentWebApp.id) return false;
        const otherId = e.source === parentWebApp.id ? e.target : e.source;
        return nodeById.get(otherId)?.type === "auth";
      });
      const authId = authEdge
        ? authEdge.source === parentWebApp.id
          ? authEdge.target
          : authEdge.source
        : typeof parentWebApp.data?.authNodeId === "string" &&
          nodeById.get(parentWebApp.data.authNodeId)?.type === "auth"
          ? parentWebApp.data.authNodeId
          : undefined;
      const authLabel = authId
        ? String(nodeById.get(authId)?.data?.label || authId)
        : undefined;
      webAppAuthPart = `, webApp="${webAppLabel}"(${authId ? `auth=CONNECTED:"${authLabel}"` : "auth=NONE"})`;
    }
    const renderMode = String(page.data?.renderMode || "client");
    const isAuthPage = Boolean(page.data?.isAuthPage);
    const isLayout = Boolean(page.data?.isLayout);
    const lines: string[] = [
      `Page "${pageTitle}" (${page.id}, access=${accessType}, zone=${zoneId}, requireAuth=${requireAuth}, renderMode=${renderMode}${isAuthPage ? ", isAuthPage=true" : ""}${isLayout ? ", isLayout=true" : ""}${webAppAuthPart}):`,
    ];
    if (pageLocalHooks.length > 0) {
      lines.push(
        `  pageLocalHooks: ${pageLocalHooks
          .map((h) => {
            const rec = h as Record<string, unknown>;
            const setter = typeof rec.setterName === "string" && rec.setterName ? `, setter=${rec.setterName}` : "";
            const valType = typeof rec.valueType === "string" && rec.valueType ? `:${rec.valueType}` : "";
            return `${h.name || "hook"}${valType}:${h.hookType || "useState"}(id="${String(rec.id || "")}"${setter})`;
          })
          .join(", ")}`,
      );
    }
    const wsListeners = Array.isArray(page.data?.websocketListeners)
      ? (page.data.websocketListeners as Array<Record<string, unknown>>)
      : [];
    if (page.data?.websocketEnabled || wsListeners.length > 0) {
      lines.push(
        `  websocketEnabled=${Boolean(page.data?.websocketEnabled)}, websocketListeners: ${wsListeners.length > 0 ? wsListeners.map((l) => String(l.eventName || l.name || l.id || "ws")).join(", ") : "none"}`,
      );
    }
    const rtcListeners = Array.isArray(page.data?.webrtcListeners)
      ? (page.data.webrtcListeners as Array<Record<string, unknown>>)
      : [];
    if (page.data?.webrtcEnabled || rtcListeners.length > 0) {
      lines.push(
        `  webrtcEnabled=${Boolean(page.data?.webrtcEnabled)}, webrtcListeners: ${rtcListeners.length > 0 ? rtcListeners.map((l) => String(l.eventName || l.name || l.id || "rtc")).join(", ") : "none"}`,
      );
    }
    if (page.data?.unmountCleanup && typeof page.data.unmountCleanup === "object") {
      const uc = page.data.unmountCleanup as Record<string, unknown>;
      if (uc.enabled) {
        lines.push(`  unmountCleanup: enabled=true`);
      }
    }

    for (const sec of sections) {
      lines.push(
        `  - Section "${sec.name || sec.id}" (id="${sec.id}", renderMode=${sec.renderMode || "client"}${sec.loadStrategy ? `, loadStrategy=${sec.loadStrategy}` : ""})`,
      );
      if (sec.stateObjects?.length) {
        lines.push(
          `      states: ${sec.stateObjects
            .map(
              (st) =>
                `${st.name}:${st.type || "any"}(id="${st.id}"${st.storeId ? `, store=${nodeLabelById.get(st.storeId) || st.storeId}` : ""}${st.fieldId ? `, fieldId=${st.fieldId}` : ""}${st.customTypeId ? `, typeId=${st.customTypeId}` : ""})`,
            )
            .join(", ")}`,
        );
      } else {
        lines.push("      states: (none)");
      }
      const hooks = [
        ...(sec.hookRefs || []).map(
          (r) => `ref:${r.hookName || r.hookId}@${nodeLabelById.get(r.hookNodeId) || r.hookNodeId}(id="${r.hookId}")`,
        ),
        ...(sec.localHooks || []).map(
          (h) => {
            const rec = h as unknown as Record<string, unknown>;
            const setter = typeof rec.setterName === "string" && rec.setterName ? `, setter=${rec.setterName}` : "";
            const valType = typeof rec.valueType === "string" && rec.valueType ? `:${rec.valueType}` : "";
            return `local:${h.name}${valType}:${h.hookType || "useState"}(id="${String(rec.id || "")}"${setter})`;
          },
        ),
      ];
      if (hooks.length > 0) {
        lines.push(`      hooks: ${hooks.join(", ")}`);
      } else {
        lines.push("      hooks: (none)");
      }
      if (sec.componentBindings?.length) {
        lines.push(
          `      components: ${sec.componentBindings
            .map((c) => {
              const kind = c.componentType || c.name || "component";
              const pm = c.propMappings as Record<string, unknown> | undefined;
              const lbl =
                typeof pm?.labelBinding === "string" && pm.labelBinding.trim()
                  ? pm.labelBinding.trim()
                  : c.name;
              const rawTrigger =
                typeof c.triggerEvent === "string" && c.triggerEvent.trim()
                  ? c.triggerEvent.trim()
                  : "";
              const extras = [
                lbl && lbl !== kind ? `label="${lbl}"` : "",
                c.valueStateName ? `value=${c.valueStateName}` : "value=UNBOUND",
                c.actionName || c.actionId
                  ? `action=${c.actionName || c.actionId}`
                  : "action=UNBOUND",
                rawTrigger ? `trigger="${rawTrigger}"` : "",
              ]
                .filter(Boolean)
                .join(", ");
              return `${kind}(${extras || c.id})`;
            })
            .join("; ")}`,
        );
      } else {
        lines.push("      components: (none)");
      }
      if (sec.actions?.length) {
        lines.push(
          `      actions: ${sec.actions
            .map((a) => {
              const steps = (a.actionSteps || [])
                .map((s) => formatActionStepSummary(s))
                .join("->");
              const cfgSummary = formatWebPageActionConfigSummary(
                a as unknown as Record<string, unknown>,
              );
              const outHandle = getWebPageActionOutHandle(a.id);
              const targets = edges
                .filter((e) => e.source === page.id && e.sourceHandle === outHandle)
                .map((e) => `${nodeLabelById.get(e.target) || e.target}${e.targetHandle ? `(${e.targetHandle})` : ""}`);
              return `${a.name}[id="${a.id}", event=${a.event || "click"}${cfgSummary ? `, ${cfgSummary}` : ""}]${steps ? `(${steps})` : "(no steps)"}${targets.length > 0 ? ` -> [${targets.join(",")}]` : ""}`;
            })
            .join("; ")}`,
        );
      } else {
        lines.push("      actions: (none)");
      }
    }

    pageBlocks.push(lines.join("\n"));
  }

  return pageBlocks.length > 0
    ? `### WEBPAGE SECTION TRAVERSAL (${pageBlocks.length})\n${pageBlocks.join("\n\n")}`
    : "";
}

function resolveSectionContextForHandle(
  node: FetchedCanvasNode | undefined,
  handleId: string | undefined,
): string | null {
  if (!node || !handleId || node.type !== "webPage") return null;
  const sections = Array.isArray(node.data?.sections)
    ? (node.data.sections as PageSection[])
    : [];
  for (const sec of sections) {
    if (handleId.startsWith(`section-state-in-${sec.id}-`) || handleId.startsWith(`section-hook-in:${sec.id}:`)) {
      return `section "${sec.name || sec.id}"`;
    }
    for (const act of sec.actions || []) {
      if (handleId === getWebPageActionOutHandle(act.id) || handleId.startsWith(`events-in-${act.id}`)) {
        return `section "${sec.name || sec.id}" / action "${act.name}"`;
      }
    }
  }
  return null;
}

function formatAssociatedConnectedNodes(params: {
  primaryNodeIds: ReadonlySet<string>;
  associatedNodes: readonly FetchedCanvasNode[];
  incidentEdges: FetchedCanvasElements["rawEdges"];
  snapshot: FetchedCanvasElements;
}): string {
  const { primaryNodeIds, associatedNodes, incidentEdges, snapshot } = params;
  if (associatedNodes.length === 0) return "";

  const allNodeMap = new Map(
    snapshot.rawNodes.map((n) => [n.nodeId, n]),
  );
  const canvasElements: CanvasElements = {
    nodes: snapshot.rawNodes.map((n) => ({
      id: n.nodeId,
      nodeId: n.nodeId,
      type: n.type as BackendNodeType | undefined,
      data: n.data as BackendNodeData | undefined,
    })),
    edges: incidentEdges.map((e) => ({
      id: e.edgeId,
      edgeId: e.edgeId,
      source: e.source,
      target: e.target,
      type: e.type as BackendEdgeType | undefined,
      sourceHandle: e.sourceHandle ?? null,
      targetHandle: e.targetHandle ?? null,
    })),
    endpoints: snapshot.endpoints as RawEndpointRecord[],
    events: snapshot.events as RawEventRecord[],
    testCases: [],
  };

  const graph = buildGraph(canvasElements);

  const lines: string[] = [];
  for (const neighbor of associatedNodes) {
    const label = String(neighbor.data?.route || neighbor.data?.label || neighbor.nodeId);
    const rawDesc =
      typeof neighbor.data?.description === "string"
        ? neighbor.data.description.replace(/\s+/g, " ").trim()
        : "";
    const descPart = rawDesc
      ? ` — "${rawDesc.length > 140 ? `${rawDesc.slice(0, 137)}...` : rawDesc}"`
      : "";
    const neighborSections =
      neighbor.type === "webPage" && Array.isArray(neighbor.data?.sections)
        ? (neighbor.data.sections as PageSection[])
          .map((s) => s.name || s.id)
          .filter(Boolean)
        : [];
    const secPreview =
      neighborSections.length > 0
        ? ` [sections: ${neighborSections.join(", ")}]`
        : "";

    lines.push(
      `- **${label}** [id: \`${neighbor.nodeId}\`, type: \`${neighbor.type}\`]${secPreview}${descPart}`,
    );

    const neighborEdges = incidentEdges.filter(
      (e) =>
        (e.source === neighbor.nodeId && primaryNodeIds.has(e.target)) ||
        (e.target === neighbor.nodeId && primaryNodeIds.has(e.source)),
    );
    for (const edge of neighborEdges.slice(0, 8)) {
      const srcNode = allNodeMap.get(edge.source);
      const tgtNode = allNodeMap.get(edge.target);
      const srcGraphNode = graph.nodes.get(edge.source);
      const tgtGraphNode = graph.nodes.get(edge.target);
      const srcHandleLbl =
        resolveSectionContextForHandle(srcNode, edge.sourceHandle) ||
        resolveHandleLabel(srcGraphNode, edge.sourceHandle, canvasElements) ||
        edge.sourceHandle ||
        "default";
      const tgtHandleLbl =
        resolveSectionContextForHandle(tgtNode, edge.targetHandle) ||
        resolveHandleLabel(tgtGraphNode, edge.targetHandle, canvasElements) ||
        edge.targetHandle ||
        "default";
      const srcLabel = String(srcNode?.data?.route || srcNode?.data?.label || edge.source);
      const tgtLabel = String(tgtNode?.data?.route || tgtNode?.data?.label || edge.target);
      lines.push(
        `  connection: \`${srcLabel}\` (${srcHandleLbl}) --> \`${tgtLabel}\` (${tgtHandleLbl})`,
      );
    }

    // Surface non-webPage integration connections (e.g. auth, payments, email) attached to a
    // connected parent WebApp so inspecting a WebPage never falsely implies WebApp->Auth is missing.
    if (neighbor.type === "webApp") {
      const appIntegrationEdges = snapshot.rawEdges.filter((e) => {
        if (e.source !== neighbor.nodeId && e.target !== neighbor.nodeId) return false;
        const otherId = e.source === neighbor.nodeId ? e.target : e.source;
        if (primaryNodeIds.has(otherId)) return false;
        const otherNode = allNodeMap.get(otherId);
        return (
          otherNode !== undefined &&
          otherNode.type !== "webPage" &&
          ["auth", "payments", "email", "identity_provider"].includes(
            String(otherNode.type || ""),
          )
        );
      });
      for (const edge of appIntegrationEdges.slice(0, 6)) {
        const otherId = edge.source === neighbor.nodeId ? edge.target : edge.source;
        const otherNode = allNodeMap.get(otherId);
        const otherLabel = String(otherNode?.data?.label || otherId);
        const srcHandle = edge.sourceHandle || "default";
        const tgtHandle = edge.targetHandle || "default";
        const srcLabel = String(allNodeMap.get(edge.source)?.data?.label || edge.source);
        const tgtLabel = String(allNodeMap.get(edge.target)?.data?.label || edge.target);
        lines.push(
          `  webApp integration: \`${otherNode?.type || "node"}\` "${otherLabel}" [id: \`${otherId}\`] (\`${srcLabel}\` ${srcHandle} --> \`${tgtLabel}\` ${tgtHandle})`,
        );
      }
    }
  }

  return `\n\n### ASSOCIATED CONNECTED NODES (${associatedNodes.length}) (call get_node_details or traverse_canvas_graph on any ID for full internals)\n${lines.join("\n")}`;
}

function collectWebAppConnectivityContext(
  snapshot: FetchedCanvasElements,
  includedNodes: ReadonlyArray<FetchedCanvasNode>,
  includedEdges: FetchedCanvasElements["rawEdges"],
): {
  connectedNodes: FetchedCanvasNode[];
  connectedEdges: FetchedCanvasElements["rawEdges"];
} {
  const includedNodeIds = new Set(includedNodes.map((n) => n.nodeId));
  const includedEdgeIds = new Set(includedEdges.map((e) => e.edgeId));
  const nodeById = new Map(snapshot.rawNodes.map((n) => [n.nodeId, n]));
  const extraNodeMap = new Map<string, FetchedCanvasNode>();
  const extraEdgeMap = new Map<string, FetchedCanvasElements["rawEdges"][number]>();
  const connectedWebAppIds = new Set<string>();

  for (const node of includedNodes) {
    if (node.type === "webPage") {
      for (const edge of snapshot.rawEdges) {
        if (edge.source !== node.nodeId && edge.target !== node.nodeId) continue;
        const otherId = edge.source === node.nodeId ? edge.target : edge.source;
        const other = nodeById.get(otherId);
        if (other?.type === "webApp") {
          connectedWebAppIds.add(other.nodeId);
          if (!includedNodeIds.has(other.nodeId)) {
            extraNodeMap.set(other.nodeId, other);
          }
          if (!includedEdgeIds.has(edge.edgeId)) {
            extraEdgeMap.set(edge.edgeId, edge);
          }
        }
      }
    } else if (node.type === "webApp") {
      connectedWebAppIds.add(node.nodeId);
    }
  }

  for (const appId of connectedWebAppIds) {
    for (const edge of snapshot.rawEdges) {
      if (edge.source !== appId && edge.target !== appId) continue;
      const otherId = edge.source === appId ? edge.target : edge.source;
      const other = nodeById.get(otherId);
      if (
        other &&
        ["auth", "payments", "email", "identity_provider"].includes(
          String(other.type || ""),
        )
      ) {
        if (!includedNodeIds.has(other.nodeId)) {
          extraNodeMap.set(other.nodeId, other);
        }
        if (!includedEdgeIds.has(edge.edgeId)) {
          extraEdgeMap.set(edge.edgeId, edge);
        }
      }
    }
  }

  return {
    connectedNodes: Array.from(extraNodeMap.values()),
    connectedEdges: Array.from(extraEdgeMap.values()),
  };
}

async function resolveFreshSnapshotWithState(config: {
  configurable?: Record<string, unknown>;
}): Promise<{
  state: typeof GraphAnnotation.State;
  snapshot: FetchedCanvasElements;
  revision?: number;
}> {
  const state = config.configurable?.state as
    | typeof GraphAnnotation.State
    | undefined;
  if (!state) {
    throw new Error("Agent state missing from configurable context.");
  }
  const fresh = await ensureFreshCanvasSnapshot(state, {
    ignoreTargetedRefs: true,
  });
  return {
    state,
    revision: fresh.revision ?? state.canvasRevision,
    snapshot: fresh.snapshot ?? {
      rawNodes: [],
      rawEdges: [],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    },
  };
}

async function resolveFreshSnapshotForQuery(config: {
  configurable?: Record<string, unknown>;
}): Promise<FetchedCanvasElements> {
  const { snapshot } = await resolveFreshSnapshotWithState(config);
  return snapshot;
}

export const queryCanvasNodesSchema = z.object({
  types: z
    .array(z.string())
    .optional()
    .describe(
      "Optional node types to filter by (e.g. ['service', 'webPage', 'entity', 'auth']).",
    ),
  search: z
    .string()
    .optional()
    .describe(
      "Case-insensitive substring matching node id, label, route, tableName, storeName, or endpoint route.",
    ),
  route: z
    .string()
    .optional()
    .describe("Filter webPage nodes by route substring (e.g. '/chat')."),
  zoneId: z
    .string()
    .optional()
    .describe("Filter webPage or hook nodes by zoneId (e.g. 'private', 'public')."),
  limit: z
    .number()
    .int()
    .min(1)
    .max(40)
    .optional()
    .describe("Maximum number of nodes to return (default 20)."),
});

export const queryCanvasNodesTool = tool(
  async (input, config) => {
    const { state, snapshot } = await resolveFreshSnapshotWithState(config);
    const typeSet = input.types?.length
      ? new Set(input.types.map((t) => t.trim().toLowerCase()))
      : null;
    const searchQ = input.search?.trim().toLowerCase() || "";
    const routeQ = input.route?.trim().toLowerCase() || "";
    const zoneQ = input.zoneId?.trim().toLowerCase() || "";
    const limit = input.limit ?? 20;

    const endpointsByNode = new Map<string, typeof snapshot.endpoints>();
    for (const ep of snapshot.endpoints) {
      const list = endpointsByNode.get(ep.nodeId) ?? [];
      list.push(ep);
      endpointsByNode.set(ep.nodeId, list);
    }

    const matches = snapshot.rawNodes.filter((n) => {
      if (typeSet && !typeSet.has(String(n.type || "").toLowerCase())) {
        return false;
      }
      const d = (n.data || {}) as Record<string, unknown>;
      if (routeQ) {
        const r = String(d.route || d.path || "").toLowerCase();
        if (!r.includes(routeQ)) return false;
      }
      if (zoneQ) {
        const zId = String(d.zoneId || "").toLowerCase();
        if (zId !== zoneQ) return false;
      }
      if (searchQ) {
        const nodeEps = endpointsByNode.get(n.nodeId) ?? [];
        const hay = [
          n.nodeId,
          n.type,
          d.label,
          d.route,
          d.tableName,
          d.storeName,
          d.functionName,
          ...nodeEps.map((e) => `${e.type} ${e.name} ${e.id}`),
        ]
          .filter((v) => typeof v === "string" || typeof v === "number")
          .join(" ")
          .toLowerCase();
        if (!hay.includes(searchQ)) return false;
      }
      return true;
    });

    const sliced = matches.slice(0, limit);
    if (sliced.length === 0) {
      return `No matching nodes found (total nodes on canvas: ${snapshot.rawNodes.length}).`;
    }

    const matchedNodeIds = new Set(sliced.map((n) => n.nodeId));
    const incidentEdges = snapshot.rawEdges.filter(
      (e) => matchedNodeIds.has(e.source) || matchedNodeIds.has(e.target),
    );
    const associatedNodeIds = new Set<string>();
    for (const e of incidentEdges) {
      if (!matchedNodeIds.has(e.source)) associatedNodeIds.add(e.source);
      if (!matchedNodeIds.has(e.target)) associatedNodeIds.add(e.target);
    }
    const associatedNodes = snapshot.rawNodes.filter((n) =>
      associatedNodeIds.has(n.nodeId),
    );

    const summary = formatCanvasState(
      {
        nodes: sliced.map((n) => ({
          id: n.nodeId,
          nodeId: n.nodeId,
          type: n.type,
          data: n.data,
          position: n.position,
        })),
        edges: incidentEdges.map((e) => ({
          id: e.edgeId,
          edgeId: e.edgeId,
          source: e.source,
          target: e.target,
          type: e.type,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
        })),
        endpoints: snapshot.endpoints.filter((ep) =>
          matchedNodeIds.has(ep.nodeId),
        ),
        events: snapshot.events.filter((ev) => matchedNodeIds.has(ev.nodeId)),
        identityProviders: snapshot.identityProviders.filter((p) =>
          matchedNodeIds.has(p.nodeId),
        ),
        testCases: [],
      },
      {
        detail: "topology",
        includeToon: false,
        connectedNodes: associatedNodes.map((n) => ({
          id: n.nodeId,
          nodeId: n.nodeId,
          type: n.type,
          data: n.data,
        })),
      },
    );

    const associatedBlock = formatAssociatedConnectedNodes({
      primaryNodeIds: matchedNodeIds,
      associatedNodes,
      incidentEdges,
      snapshot,
    });
    const truncatedNote =
      matches.length > sliced.length
        ? `\n\n(Showing ${sliced.length} of ${matches.length} matching nodes. Call get_node_details for full fields on specific IDs.)`
        : "";
    return `${summary}${associatedBlock}${truncatedNote}`;
  },
  {
    name: "query_canvas_nodes",
    description:
      "Search or filter nodes on the live canvas in-memory by type, label/route/table search, route, or zoneId. Returns compact topology summaries plus headers and connected sections/handles for associated neighbor nodes (call get_node_details or traverse_canvas_graph for deeper inspection).",
    schema: queryCanvasNodesSchema,
  },
);

export const getNodeDetailsSchema = z.object({
  nodeIds: z
    .array(z.string())
    .optional()
    .describe("Exact node IDs to inspect in full detail (e.g. sections, actions, columns, pipelineSteps, handles)."),
  endpointIds: z
    .array(z.string())
    .optional()
    .describe("Optional specific endpoint IDs to inspect (also includes their parent service node)."),
  includeConnectedEdges: z
    .boolean()
    .optional()
    .describe("Include 1-hop edges connected to the requested nodes (default true)."),
});

function unwrapRawNodeId(raw: string): string {
  const trimmed = raw.trim();
  const mdMatch = trimmed.match(/\(node:([^)]+)\)$/);
  if (mdMatch?.[1]) return mdMatch[1].trim();
  if (trimmed.startsWith("node:")) return trimmed.slice(5).trim();
  return trimmed;
}

export const getNodeDetailsTool = tool(
  async (input, config) => {
    const { state, snapshot } = await resolveFreshSnapshotWithState(config);
    const rawRequestedIds = (input.nodeIds ?? []).map(unwrapRawNodeId).filter(Boolean);
    const requestedNodeIds = new Set<string>();
    const nonNodeSubItemIds: string[] = [];
    const nodeIdSet = new Set(snapshot.rawNodes.map((n) => n.nodeId));
    for (const rawId of rawRequestedIds) {
      if (nodeIdSet.has(rawId)) {
        requestedNodeIds.add(rawId);
        continue;
      }
      if (/^(?:sec|act|hook|comp)-/i.test(rawId)) {
        const ownerPage = snapshot.rawNodes.find((n) => {
          if (n.type !== "webPage") return false;
          const sections = Array.isArray(n.data?.sections)
            ? (n.data.sections as Array<Record<string, unknown>>)
            : [];
          return sections.some(
            (s) =>
              s?.id === rawId ||
              (Array.isArray(s?.actions) &&
                s.actions.some((a: Record<string, unknown>) => a?.id === rawId)) ||
              (Array.isArray(s?.localHooks) &&
                s.localHooks.some((h: Record<string, unknown>) => h?.id === rawId)) ||
              (Array.isArray(s?.componentBindings) &&
                s.componentBindings.some((c: Record<string, unknown>) => c?.id === rawId)),
          );
        });
        if (ownerPage) {
          requestedNodeIds.add(ownerPage.nodeId);
        } else {
          nonNodeSubItemIds.push(rawId);
        }
        continue;
      }
      const lowerId = rawId.toLowerCase();
      const routeMatches = snapshot.rawNodes.filter((n) => {
        if (n.type !== "webPage") return false;
        const route =
          typeof n.data?.route === "string" ? n.data.route.trim().toLowerCase() : "";
        const label =
          typeof n.data?.label === "string" ? n.data.label.trim().toLowerCase() : "";
        return route === lowerId || label === lowerId;
      });
      if (routeMatches.length === 1 && routeMatches[0]) {
        requestedNodeIds.add(routeMatches[0].nodeId);
      } else {
        requestedNodeIds.add(rawId);
      }
    }
    const requestedEndpointIds = new Set(
      (input.endpointIds ?? []).map((id) => id.trim()).filter(Boolean),
    );

    const matchedEndpoints = snapshot.endpoints.filter(
      (ep) =>
        requestedEndpointIds.has(ep.id) ||
        (requestedEndpointIds.size === 0 && requestedNodeIds.has(ep.nodeId)),
    );
    for (const ep of matchedEndpoints) {
      requestedNodeIds.add(ep.nodeId);
    }

    if (requestedNodeIds.size === 0) {
      if (nonNodeSubItemIds.length > 0) {
        return `ID(s) ${nonNodeSubItemIds.join(", ")} are WebPage sub-item IDs (not canvas nodeIds). Call \`get_webpage_sections\`, \`get_webpage_hooks\`, \`get_webpage_actions\`, or \`get_webpage_components\` with the parent \`webPageNodeId\` instead.`;
      }
      return "Specify at least one nodeId or endpointId to inspect.";
    }

    const includeEdges = input.includeConnectedEdges !== false;
    const connectedEdges = includeEdges
      ? snapshot.rawEdges.filter(
        (e) =>
          requestedNodeIds.has(e.source) || requestedNodeIds.has(e.target),
      )
      : [];

    const visibleNodeIds = new Set(requestedNodeIds);
    for (const edge of connectedEdges) {
      visibleNodeIds.add(edge.source);
      visibleNodeIds.add(edge.target);
    }

    const rawSelectedNodes = snapshot.rawNodes.filter((n) =>
      requestedNodeIds.has(n.nodeId),
    );
    if (rawSelectedNodes.length === 0) {
      return `No matching nodes found for IDs: ${Array.from(requestedNodeIds).join(", ")}`;
    }

    const convexClient = state.convexUrl ? getConvexClient(state) : null;
    const selectedNodes = await hydrateTargetedWebPagesInSnapshot({
      convex: convexClient,
      projectId: state.projectId,
      nodes: rawSelectedNodes,
      targetNodeIds: requestedNodeIds,
    });

    const neighborNodes = snapshot.rawNodes.filter(
      (n) => !requestedNodeIds.has(n.nodeId) && visibleNodeIds.has(n.nodeId),
    );
    const connectivityFallback = !includeEdges
      ? collectWebAppConnectivityContext(snapshot, selectedNodes, connectedEdges)
      : { connectedNodes: [], connectedEdges: [] };
    const effectiveConnectedNodes =
      neighborNodes.length > 0 ? neighborNodes : connectivityFallback.connectedNodes;

    const fullSelected = formatCanvasState(
      {
        nodes: selectedNodes.map((n) => ({
          id: n.nodeId,
          nodeId: n.nodeId,
          type: n.type,
          data: n.data,
          position: n.position,
        })),
        edges: connectedEdges.map((e) => ({
          id: e.edgeId,
          edgeId: e.edgeId,
          source: e.source,
          target: e.target,
          type: e.type,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
        })),
        endpoints: matchedEndpoints,
        events: snapshot.events.filter((ev) => requestedNodeIds.has(ev.nodeId)),
        identityProviders: snapshot.identityProviders.filter((p) =>
          requestedNodeIds.has(p.nodeId),
        ),
        testCases: snapshot.testCases.filter(
          (tc) => tc.targetNodeId && requestedNodeIds.has(tc.targetNodeId),
        ),
      },
      {
        detail: "full",
        includeToon: false,
        connectedNodes: effectiveConnectedNodes.map((n) => ({
          id: n.nodeId,
          nodeId: n.nodeId,
          type: n.type,
          data: n.data,
        })),
        ...(connectivityFallback.connectedEdges.length > 0
          ? { connectedEdges: connectivityFallback.connectedEdges }
          : {}),
        ...(!includeEdges ? { omitDisconnectedDiagnostics: true } : {}),
      },
    );

    const studioSummary = await fetchStudioSummaryBlock({
      convex: convexClient,
      projectId: state.projectId,
      nodes: selectedNodes.map((n) => ({
        id: n.nodeId,
        type: n.type,
        data: n.data,
      })) as NodeLike[],
    });

    if (neighborNodes.length === 0) {
      return `${fullSelected}${studioSummary}`;
    }

    const associatedBlock = formatAssociatedConnectedNodes({
      primaryNodeIds: requestedNodeIds,
      associatedNodes: neighborNodes,
      incidentEdges: connectedEdges,
      snapshot,
    });
    return `${fullSelected}${studioSummary}${associatedBlock}`;
  },
  {
    name: "get_node_details",
    description:
      "Fetch full details (sections, actions, stateObjects, columns, dbOperations, endpoint pipelineSteps, transformer compiledCode, handles, and connected edges) for specific nodeIds or endpointIds.",
    schema: getNodeDetailsSchema,
  },
);

export const traverseCanvasGraphSchema = z.object({
  startNodeId: z.string().describe("Starting node ID to traverse from."),
  direction: z
    .enum(["upstream", "downstream", "both"])
    .optional()
    .describe("Traversal direction along edges: upstream (incoming), downstream (outgoing), or both (default 'both')."),
  maxDepth: z
    .number()
    .int()
    .min(1)
    .max(3)
    .optional()
    .describe("Maximum hop depth (1-3, default 2)."),
  edgeTypes: z
    .array(z.string())
    .optional()
    .describe("Optional edge type filter."),
  includeNodeDetails: z
    .boolean()
    .optional()
    .describe("If true, includes full node details for traversed nodes instead of compact topology summaries (default false)."),
});

export const traverseCanvasGraphTool = tool(
  async (input, config) => {
    const { state, snapshot } = await resolveFreshSnapshotWithState(config);
    const startId = input.startNodeId.trim();
    const startNode = snapshot.rawNodes.find((n) => n.nodeId === startId);
    if (!startNode) {
      return `Start node "${startId}" not found on canvas (total nodes: ${snapshot.rawNodes.length}).`;
    }

    const direction = input.direction ?? "both";
    const maxDepth = input.maxDepth ?? 2;
    const edgeTypeSet = input.edgeTypes?.length
      ? new Set(input.edgeTypes.map((t) => t.trim().toLowerCase()))
      : null;

    const visitedDepth = new Map<string, number>([[startId, 0]]);
    const traversedEdgeIds = new Set<string>();
    const queue: Array<{ nodeId: string; depth: number }> = [
      { nodeId: startId, depth: 0 },
    ];

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (current.depth >= maxDepth) continue;

      for (const edge of snapshot.rawEdges) {
        if (
          edgeTypeSet &&
          !edgeTypeSet.has(String(edge.type || "connection").toLowerCase())
        ) {
          continue;
        }
        let nextNodeId: string | null = null;
        if (
          (direction === "downstream" || direction === "both") &&
          edge.source === current.nodeId
        ) {
          nextNodeId = edge.target;
        } else if (
          (direction === "upstream" || direction === "both") &&
          edge.target === current.nodeId
        ) {
          nextNodeId = edge.source;
        }
        if (!nextNodeId) continue;

        traversedEdgeIds.add(edge.edgeId);
        if (!visitedDepth.has(nextNodeId)) {
          visitedDepth.set(nextNodeId, current.depth + 1);
          queue.push({ nodeId: nextNodeId, depth: current.depth + 1 });
        }
      }
    }

    const traversedNodes = snapshot.rawNodes.filter((n) =>
      visitedDepth.has(n.nodeId),
    );
    const traversedEdges = snapshot.rawEdges.filter((e) =>
      traversedEdgeIds.has(e.edgeId),
    );
    const connectivityContext = collectWebAppConnectivityContext(
      snapshot,
      traversedNodes,
      traversedEdges,
    );

    const hopGroups = new Map<number, string[]>();
    for (const n of traversedNodes) {
      const hop = visitedDepth.get(n.nodeId) ?? 0;
      const list = hopGroups.get(hop) ?? [];
      list.push(
        `\`${n.nodeId}\` (${n.type}: "${String(n.data?.label || n.nodeId)}")`,
      );
      hopGroups.set(hop, list);
    }
    const hopSummary = Array.from(hopGroups.entries())
      .sort(([a], [b]) => a - b)
      .map(([hop, items]) => `- Hop ${hop}: ${items.join(", ")}`)
      .join("\n");

    const formatted = formatCanvasState(
      {
        nodes: traversedNodes.map((n) => ({
          id: n.nodeId,
          nodeId: n.nodeId,
          type: n.type,
          data: n.data,
          position: n.position,
        })),
        edges: traversedEdges.map((e) => ({
          id: e.edgeId,
          edgeId: e.edgeId,
          source: e.source,
          target: e.target,
          type: e.type,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
        })),
        endpoints: snapshot.endpoints.filter((ep) => visitedDepth.has(ep.nodeId)),
        events: snapshot.events.filter((ev) => visitedDepth.has(ev.nodeId)),
        identityProviders: snapshot.identityProviders.filter((p) =>
          visitedDepth.has(p.nodeId),
        ),
        testCases: [],
      },
      {
        detail: input.includeNodeDetails ? "full" : "topology",
        includeToon: false,
        ...(connectivityContext.connectedNodes.length > 0
          ? {
              connectedNodes: connectivityContext.connectedNodes.map((n) => ({
                id: n.nodeId,
                nodeId: n.nodeId,
                type: n.type,
                data: n.data,
              })),
            }
          : {}),
        ...(connectivityContext.connectedEdges.length > 0
          ? { connectedEdges: connectivityContext.connectedEdges }
          : {}),
      },
    );

    const sectionTraversalNodes = [
      ...traversedNodes,
      ...connectivityContext.connectedNodes,
    ];
    const sectionTraversalEdges = [
      ...traversedEdges,
      ...connectivityContext.connectedEdges,
    ];
    const sectionTraversal = formatWebPageSectionTraversal(
      sectionTraversalNodes.map((n) => ({
        id: n.nodeId,
        type: n.type,
        data: n.data as Record<string, unknown> | undefined,
      })),
      sectionTraversalEdges,
    );
    const studioSummary = input.includeNodeDetails
      ? await fetchStudioSummaryBlock({
        convex: state.convexUrl ? getConvexClient(state) : null,
        projectId: state.projectId,
        nodes: traversedNodes.map((n) => ({
          id: n.nodeId,
          type: n.type,
          data: n.data,
        })) as NodeLike[],
      })
      : "";

    return `### GRAPH TRAVERSAL (start=${startId}, direction=${direction}, maxDepth=${maxDepth})\n${hopSummary}\n\n${formatted}${sectionTraversal ? `\n\n${sectionTraversal}` : ""}${studioSummary}`;
  },
  {
    name: "traverse_canvas_graph",
    description:
      "Traverse upstream/downstream edges (1-3 hops) from a startNodeId to discover connected pages, services, databases, stores, or brokers and their exact edge handles, and traverse through WebPage sections (states, hooks, componentBindings, actions, and action wires).",
    schema: traverseCanvasGraphSchema,
  },
);

export const webPageSliceQuerySchema = z.object({
  webPageNodeId: z
    .string()
    .describe("The target WebPage node ID (or route/label such as '/login')."),
  sectionId: z
    .string()
    .optional()
    .describe("Optional sectionId to narrow results to a single section."),
  sectionNames: z
    .array(z.string())
    .optional()
    .describe("Optional section names to filter by (e.g. ['Main Content'])."),
  names: z
    .array(z.string())
    .optional()
    .describe("Optional item names to filter to 1-3 specific items (e.g. ['email', 'password'])."),
  ids: z
    .array(z.string())
    .optional()
    .describe("Optional exact item IDs to filter by."),
  search: z
    .string()
    .optional()
    .describe("Optional case-insensitive keyword filter across item names, types, events, and targets."),
  includeAll: z
    .boolean()
    .optional()
    .describe("Set true ONLY when all items are explicitly requested (disables filtering and compact indexing)."),
});

function createWebPageSliceTool(params: {
  name: string;
  slice: WebPageToolSliceType;
  description: string;
}) {
  return tool(
    async (input, config) => {
      const { state, snapshot, revision } = await resolveFreshSnapshotWithState(config);
      const rawRef = unwrapRawNodeId(input.webPageNodeId);
      const lowerRef = rawRef.toLowerCase();
      const targetNode = snapshot.rawNodes.find((n) => {
        if (n.type !== "webPage") return false;
        if (n.nodeId === rawRef) return true;
        const route =
          typeof n.data?.route === "string" ? n.data.route.trim().toLowerCase() : "";
        const label =
          typeof n.data?.label === "string" ? n.data.label.trim().toLowerCase() : "";
        return route === lowerRef || label === lowerRef;
      });
      if (!targetNode) {
        return `No WebPage node found matching "${rawRef}".`;
      }
      const onHydrated = (config?.configurable as Record<string, unknown> | undefined)
        ?.onWebPageSliceHydrated as
        | ((nodeId: string, entry: import("../state").CachedWebPageSlices) => void)
        | undefined;
      return fetchAndFormatWebPageSlice({
        convex: state.convexUrl ? getConvexClient(state) : null,
        projectId: state.projectId,
        node: targetNode,
        slice: params.slice,
        cache: state.webPageSliceCache,
        revision,
        onHydrated,
        allNodes: snapshot.rawNodes.map((n) => ({
          id: n.nodeId,
          type: n.type,
          position: n.position,
          data: n.data || {},
        })),
        endpoints: snapshot.endpoints as unknown as Endpoint[],
        filter: {
          sectionId: input.sectionId,
          sectionNames: input.sectionNames,
          names: input.names,
          ids: input.ids,
          search: input.search,
          includeAll: input.includeAll,
        },
      });
    },
    {
      name: params.name,
      description: params.description,
      schema: webPageSliceQuerySchema,
    },
  );
}

export const getWebPageSectionsTool = createWebPageSliceTool({
  name: "get_webpage_sections",
  slice: "sections",
  description:
    "Fetch ONLY the sections (sectionId, name, renderMode, stateObjects[], hookRefs[]) of a WebPage on demand. Pass names/search for specific sections, or includeAll: true when all sections are needed.",
});

export const getWebPageHooksTool = createWebPageSliceTool({
  name: "get_webpage_hooks",
  slice: "hooks",
  description:
    "Fetch ONLY the page/section localHooks[] (useState/useReducer/etc. with id, name, hookType, setterName, valueType) and hookRefs[] of a WebPage on demand. Filter with names/search/sectionNames for 1-3 specific hooks, or pass includeAll: true when all hooks are needed.",
});

export const getWebPageActionsTool = createWebPageSliceTool({
  name: "get_webpage_actions",
  slice: "actions",
  description:
    "Fetch ONLY the section/page actions[] and actionSteps[] of a WebPage on demand. Filter with names/search/sectionNames for 1-3 specific actions, or pass includeAll: true when all actions are needed.",
});

export const getWebPageComponentsTool = createWebPageSliceTool({
  name: "get_webpage_components",
  slice: "componentBindings",
  description:
    "Fetch ONLY the section componentBindings[] (id, name, componentType, valueStateName, actionId, triggerEvent) of a WebPage on demand. Filter with names/search/sectionNames for 1-3 specific components, or pass includeAll: true when all components are needed.",
});

export const getWebPageRealtimeTool = createWebPageSliceTool({
  name: "get_webpage_realtime",
  slice: "realtime",
  description:
    "Fetch ONLY realtimeConnections[], websocketListeners[], webrtcListeners[], and unmountCleanup of a WebPage on demand. Filter with names/search or pass includeAll: true for all entries.",
});

export const WEBPAGE_SLICE_QUERY_TOOLS = [
  getWebPageSectionsTool,
  getWebPageHooksTool,
  getWebPageActionsTool,
  getWebPageComponentsTool,
  getWebPageRealtimeTool,
];

export const auditCanvasErrorsSchema = z.object({
  nodeIds: z
    .array(z.string())
    .optional()
    .describe("Optional node IDs to filter reported errors to specific nodes."),
  categories: z
    .array(z.enum(["backend_pipeline", "frontend_webpage", "architecture_wiring", "tests"]))
    .optional()
    .describe("Optional error categories to include (defaults to all)."),
  hydrateWebPages: z
    .boolean()
    .optional()
    .describe("Hydrate WebPage slices from Convex before validating actions/hooks/components (default true)."),
});

export const auditCanvasErrorsTool = tool(
  async (input, config) => {
    const { state, snapshot } = await resolveFreshSnapshotWithState(config);
    const requestedIds = new Set(
      (input.nodeIds ?? []).map(unwrapRawNodeId).filter(Boolean),
    );
    const filterByNode = requestedIds.size > 0;
    const allowedCategories = input.categories?.length
      ? new Set(input.categories)
      : new Set(["backend_pipeline", "frontend_webpage", "architecture_wiring", "tests"]);

    const convexClient = state.convexUrl ? getConvexClient(state) : null;
    const shouldHydrate = input.hydrateWebPages !== false;
    const webPageIdsToHydrate = new Set(
      snapshot.rawNodes
        .filter((n) => n.type === "webPage" && (!filterByNode || requestedIds.has(n.nodeId)))
        .map((n) => n.nodeId),
    );
    const hydratedSnapshot =
      shouldHydrate && convexClient && webPageIdsToHydrate.size > 0
        ? await hydrateSnapshotWebPagesById({
            convex: convexClient,
            projectId: state.projectId,
            snapshot,
            targetNodeIds: webPageIdsToHydrate,
          })
        : snapshot;

    const validationNodes = hydrateEntityDbOperationsForValidation(
      hydratedSnapshot.rawNodes.map((n) => ({
        id: n.nodeId,
        type: n.type,
        position: n.position,
        data: n.data || {},
      })),
    );
    const validationEdges = hydratedSnapshot.rawEdges.map((e) => ({
      id: e.edgeId,
      edgeId: e.edgeId,
      source: e.source,
      target: e.target,
      type: e.type,
      sourceHandle: e.sourceHandle,
      targetHandle: e.targetHandle,
    }));

    const nodeErrorMap = new Map<string, Set<string>>();
    const nodeMetaMap = new Map<string, { label: string; type: string }>();
    for (const n of hydratedSnapshot.rawNodes) {
      nodeMetaMap.set(n.nodeId, {
        label: String(n.data?.label || n.data?.route || n.nodeId),
        type: String(n.type || "unknown"),
      });
    }
    const canvasWideErrors = new Set<string>();
    const testErrors: Array<{
      testCaseId: string;
      name: string;
      targetNodeId?: string;
      lastError: string;
    }> = [];

    const addNodeError = (nodeId: string, msg: string) => {
      if (filterByNode && !requestedIds.has(nodeId)) return;
      let set = nodeErrorMap.get(nodeId);
      if (!set) {
        set = new Set<string>();
        nodeErrorMap.set(nodeId, set);
      }
      set.add(msg);
    };

    // 1. UI-parity per-node & per-endpoint pipeline checks
    if (allowedCategories.has("backend_pipeline")) {
      for (const n of hydratedSnapshot.rawNodes) {
        if (filterByNode && !requestedIds.has(n.nodeId)) continue;
        const issues = getNodePipelineValidationIssues(
          n.nodeId,
          validationNodes,
          validationEdges,
          hydratedSnapshot.endpoints,
          hydratedSnapshot.events,
        );
        for (const msg of issues) {
          addNodeError(n.nodeId, msg);
        }
        // Also ensure disconnected/per-endpoint issues are visible on compute nodes
        if (n.type === "service" || n.type === "serverless" || n.type === "api_gateway") {
          for (const ep of hydratedSnapshot.endpoints.filter((e) => e.nodeId === n.nodeId)) {
            for (const msg of getEndpointPipelineValidationIssues(
              ep,
              n.nodeId,
              validationNodes,
              validationEdges,
            )) {
              addNodeError(n.nodeId, `${ep.type || ""} ${ep.name || ep.id}: ${msg}`);
            }
          }
        }
      }
    }

    // 2. Frontend WebPage action/binding checks
    if (allowedCategories.has("frontend_webpage")) {
      for (const page of hydratedSnapshot.rawNodes.filter((n) => n.type === "webPage")) {
        if (filterByNode && !requestedIds.has(page.nodeId)) continue;
        const sections = Array.isArray(page.data?.sections)
          ? (page.data.sections as Array<{
              id?: string;
              name?: string;
              actions?: Array<{ id?: string; name?: string; actionSteps?: unknown[] }>;
            }>)
          : [];
        for (const sec of sections) {
          for (const w of collectActionStepMappingWarnings({
            actions: sec.actions || [],
            sectionId: sec.id,
            sectionName: sec.name,
            nodes: validationNodes,
            endpoints: hydratedSnapshot.endpoints as unknown as Endpoint[],
          })) {
            addNodeError(page.nodeId, w);
          }
        }
      }
    }

    // 3. Full canvas architectural & invariant audit
    if (
      allowedCategories.has("architecture_wiring") ||
      allowedCategories.has("frontend_webpage") ||
      allowedCategories.has("backend_pipeline")
    ) {
      const { auditCanvasInvariants } = await import("../agent/nodes/audit");
      const invariantWarnings = auditCanvasInvariants(hydratedSnapshot);
      const nodeIdsSorted = Array.from(nodeMetaMap.keys()).sort((a, b) => b.length - a.length);
      for (const w of invariantWarnings) {
        const isBackendMsg =
          w.includes("db_operation") ||
          w.includes("endpoint") ||
          w.includes("Service ") ||
          w.includes("email_send") ||
          w.includes("Global transformer");
        const isWebPageMsg =
          w.includes("WebPage ") ||
          w.includes("WebApp ") ||
          w.includes("HookNode") ||
          w.includes("action ") ||
          w.includes("componentBinding") ||
          w.includes("localHooks");
        if (isBackendMsg && !allowedCategories.has("backend_pipeline") && !allowedCategories.has("architecture_wiring")) {
          continue;
        }
        if (isWebPageMsg && !allowedCategories.has("frontend_webpage") && !allowedCategories.has("architecture_wiring")) {
          continue;
        }

        // Attribute the warning to the first (subject) node ID mentioned in the message,
        // breaking ties by longest ID to avoid prefix collisions.
        let matchedId: string | undefined;
        let earliestIdx = Infinity;
        for (const id of nodeIdsSorted) {
          const quotedIdx = w.indexOf(`"${id}"`);
          const tickIdx = w.indexOf(`\`${id}\``);
          const rawIdx = w.indexOf(id);
          const idx =
            quotedIdx >= 0
              ? quotedIdx
              : tickIdx >= 0
                ? tickIdx
                : rawIdx;
          if (idx >= 0 && (idx < earliestIdx || (idx === earliestIdx && (!matchedId || id.length > matchedId.length)))) {
            earliestIdx = idx;
            matchedId = id;
          }
        }
        if (matchedId) {
          addNodeError(matchedId, w);
        } else if (!filterByNode && allowedCategories.has("architecture_wiring")) {
          canvasWideErrors.add(w);
        }
      }
    }

    // 4. Stored test case failure diagnostics
    if (allowedCategories.has("tests")) {
      for (const tc of hydratedSnapshot.testCases || []) {
        if (!tc.lastError) continue;
        if (filterByNode && (!tc.targetNodeId || !requestedIds.has(tc.targetNodeId))) {
          continue;
        }
        testErrors.push({
          testCaseId: tc.id,
          name: tc.name || tc.label || tc.id,
          ...(tc.targetNodeId ? { targetNodeId: tc.targetNodeId } : {}),
          lastError: tc.lastError,
        });
        if (tc.targetNodeId) {
          addNodeError(tc.targetNodeId, `Test "${tc.name || tc.id}" failed: ${tc.lastError}`);
        }
      }
    }

    const byNode = Array.from(nodeErrorMap.entries()).map(([nodeId, errs]) => {
      const meta = nodeMetaMap.get(nodeId);
      return {
        nodeId,
        label: meta?.label || nodeId,
        type: meta?.type || "unknown",
        errors: Array.from(errs),
      };
    });

    const nodeErrorCount = byNode.reduce((sum, n) => sum + n.errors.length, 0);
    const totalErrors = nodeErrorCount + canvasWideErrors.size;

    return JSON.stringify(
      {
        ok: true,
        totalErrors,
        summary:
          totalErrors === 0
            ? "No validation or pipeline errors detected on the canvas."
            : `Found ${totalErrors} error(s) across ${byNode.length} node(s)${canvasWideErrors.size > 0 ? ` and ${canvasWideErrors.size} canvas-wide issue(s)` : ""}.`,
        ...(filterByNode ? { filteredNodeIds: Array.from(requestedIds) } : {}),
        byNode,
        ...(canvasWideErrors.size > 0
          ? { canvasWideErrors: Array.from(canvasWideErrors) }
          : {}),
        ...(testErrors.length > 0 ? { testErrors } : {}),
      },
      null,
      2,
    );
  },
  {
    name: "audit_canvas_errors",
    description:
      "Inspect all validation, pipeline, binding, WebPage action, architectural wiring, and test failure errors across the live canvas (or specific `nodeIds`). Available to both engine agents and MCP clients.",
    schema: auditCanvasErrorsSchema,
  },
);

export const CANVAS_QUERY_TOOLS = [
  queryCanvasNodesTool,
  getNodeDetailsTool,
  traverseCanvasGraphTool,
  auditCanvasErrorsTool,
];
