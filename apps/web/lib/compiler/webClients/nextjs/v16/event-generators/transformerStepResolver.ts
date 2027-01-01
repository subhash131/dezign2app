import type {
  BackendNode,
  FrontendActionStepDraft,
  FrontendFieldSource,
  NavigationPathParamBinding,
  NavigationQueryParamBinding,
} from "@workspace/canvas";
import { toVarName } from "../../../../utils";
import { toStoreBaseName, toStoreHookName } from "../storeGenerators";

export interface TransformerResolvedImports {
  importStatements: string[];
  uniqueStoreNames: string[];
  needsUseParams: boolean;
  needsUseSearchParams: boolean;
}

export interface SourceResolutionContext {
  stepOutputMap: Map<string, string>;
  hasTriggerResult?: boolean;
  payloadVar?: string;
  resDataVar?: string;
}

export interface PartitionedSteps {
  preSteps: FrontendActionStepDraft[];
  postSteps: FrontendActionStepDraft[];
}

export interface NavigationRenderResult {
  navigationCode: string;
  needsUseRouter: boolean;
  needsUseParams: boolean;
  needsUseSearchParams: boolean;
  storeNames: string[];
}

export interface EventTargetRefEntry {
  targetRef: "currentTarget" | "target" | "event";
  propPath: string;
  key: string;
}

const VALID_JS_IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/**
 * Formats an arbitrary DOM/event prop path into a safe optional-chaining expression
 * relative to a root expression (e.g. `dataset.id` -> `?.dataset?.id`,
 * `files[0].name` -> `?.files?.[0]?.name`, `aria-label` -> `?.["aria-label"]`).
 */
function formatSafeOptionalPropChain(propPath: string): string {
  const clean = propPath.trim();
  if (!clean) return "";
  const segments = clean.split(".").filter(Boolean);
  let out = "";
  for (const seg of segments) {
    const bracketMatch = seg.match(/^([^[\]]+)((?:\[\d+\])+)$/);
    if (bracketMatch) {
      const head = bracketMatch[1]!;
      const indices = bracketMatch[2]!;
      out += VALID_JS_IDENT.test(head) ? `?.${head}` : `?.[${JSON.stringify(head)}]`;
      const idxMatches = indices.matchAll(/\[(\d+)\]/g);
      for (const im of idxMatches) {
        out += `?.[${im[1]}]`;
      }
    } else if (/^\d+$/.test(seg)) {
      out += `?.[${seg}]`;
    } else if (VALID_JS_IDENT.test(seg)) {
      out += `?.${seg}`;
    } else {
      out += `?.[${JSON.stringify(seg)}]`;
    }
  }
  return out;
}

/**
 * Collects every `event_target` field source referenced anywhere in an action's pipeline
 * steps (including hook calls, auth bindings, query params, realtime emits, and nested branches).
 */
export function collectEventTargetRefs(
  steps?: FrontendActionStepDraft[],
): EventTargetRefEntry[] {
  const seen = new Set<string>();
  const out: EventTargetRefEntry[] = [];
  const visitSource = (src?: FrontendFieldSource) => {
    if (!src || src.kind !== "event_target") return;
    const targetRef = src.targetRef || "currentTarget";
    const propPath = (src.propPath || "value").trim();
    const key = `${targetRef}.${propPath}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ targetRef, propPath, key });
  };
  const visitStep = (step: FrontendActionStepDraft) => {
    (step.requestBindings || []).forEach((b) => visitSource(b.source));
    (step.transformBindings || []).forEach((b) => visitSource(b.source));
    (step.pathParamBindings || []).forEach((b) => visitSource(b.source));
    (step.queryParamBindings || []).forEach((b) => visitSource(b.source));
    (step.queryParamsUpdates || []).forEach((u) => visitSource(u.valueSource));
    (step.websocketBindings || []).forEach((b) => visitSource(b.source));
    (step.webrtcBindings || []).forEach((b) => visitSource(b.source));
    (step.hookBindings || []).forEach((b) => visitSource(b.source));
    (step.statePayloadBindings || []).forEach((b) => visitSource(b.source));
    visitSource(step.hookValueSource);
    visitSource(step.stateValueSource);
    visitSource(step.storageValueSource);
    visitSource(step.queryParamValueSource);
    visitSource(step.authEmailSource);
    visitSource(step.authPasswordSource);
    visitSource(step.authNameSource);
    visitSource(step.authOrgIdSource);
    visitSource(step.variableSource);
    visitSource(step.returnValueSource);
    visitSource(step.loopSource);
    (step.thenSteps || []).forEach(visitStep);
    (step.elseSteps || []).forEach(visitStep);
    (step.loopSteps || []).forEach(visitStep);
    (step.trySteps || []).forEach(visitStep);
    (step.catchSteps || []).forEach(visitStep);
    (step.onExecutingSteps || []).forEach(visitStep);
    (step.onSuccessSteps || []).forEach(visitStep);
    (step.onErrorSteps || []).forEach(visitStep);
    (step.parallelBranches || []).forEach((br) => (br.steps || []).forEach(visitStep));
  };
  (steps || []).forEach(visitStep);
  return out;
}

/**
 * Generates a concrete per-property TypeScript object type for the referenced
 * `event_target` fields (avoiding loose `Record<string, ...>` widening).
 */
export function buildEventTargetType(
  refs: EventTargetRefEntry[],
  indent = "  ",
): string {
  if (refs.length === 0) {
    return "Record<string, string | number | boolean | null | undefined>";
  }
  const fields = refs.map((r) => {
    const fieldType =
      r.targetRef !== "event" && r.propPath === "checked" ? "boolean" : "string";
    return `${JSON.stringify(r.key)}?: ${fieldType};`;
  });
  if (fields.length === 1) {
    return `{ ${fields[0]} }`;
  }
  return `{\n${fields.map((f) => `${indent}  ${f}`).join("\n")}\n${indent}}`;
}

/**
 * Generates synchronous snapshot capture code for all referenced `event_target` values
 * before any async work or debounce runs.
 */
export function buildEventTargetSnapshotCode(
  refs: EventTargetRefEntry[],
  indent = "    ",
): string {
  if (refs.length === 0) return "";
  const needsFormData = refs.some(
    (r) => r.targetRef !== "event" && r.propPath.startsWith("formData."),
  );
  const lines: string[] = [];
  if (needsFormData) {
    lines.push(
      `${indent}const _formData = e.currentTarget instanceof HTMLFormElement ? new FormData(e.currentTarget) : undefined;`,
    );
  }
  const formDataVars = new Map<string, string>();
  let formDataIdx = 0;
  for (const r of refs) {
    if (r.targetRef !== "event" && r.propPath.startsWith("formData.")) {
      const field = r.propPath.slice("formData.".length);
      const varName = `_fd${formDataIdx++}`;
      formDataVars.set(r.key, varName);
      lines.push(`${indent}const ${varName} = _formData?.get(${JSON.stringify(field)});`);
    }
  }
  lines.push(`${indent}const eventTarget: ${buildEventTargetType(refs, indent)} = {`);
  for (const r of refs) {
    if (r.targetRef !== "event" && r.propPath.startsWith("formData.")) {
      const varName = formDataVars.get(r.key) || "_fd0";
      lines.push(`${indent}  ${JSON.stringify(r.key)}: typeof ${varName} === "string" ? ${varName} : (${varName} === null ? "" : undefined),`);
    } else if (r.targetRef === "event") {
      if (r.propPath === "key" || r.propPath === "code") {
        lines.push(
          `${indent}  ${JSON.stringify(r.key)}: (${JSON.stringify(r.propPath)} in e && typeof e.${r.propPath} === "string") ? e.${r.propPath} : undefined,`,
        );
      } else {
        const chain = formatSafeOptionalPropChain(r.propPath);
        lines.push(
          `${indent}  ${JSON.stringify(r.key)}: (${JSON.stringify(r.propPath.split(".")[0] || "")} in e) ? String(e${chain} ?? "") : undefined,`,
        );
      }
    } else if (r.propPath.startsWith("dataset.")) {
      const dataKey = r.propPath.slice("dataset.".length);
      if (r.targetRef === "target") {
        const attrName = `data-${dataKey.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`;
        lines.push(
          `${indent}  ${JSON.stringify(r.key)}: e.target instanceof Element ? (e.target.closest(${JSON.stringify(`[${attrName}]`)})?.getAttribute(${JSON.stringify(attrName)}) ?? undefined) : undefined,`,
        );
      } else {
        lines.push(
          `${indent}  ${JSON.stringify(r.key)}: e.${r.targetRef} instanceof HTMLElement ? e.${r.targetRef}.dataset[${JSON.stringify(dataKey)}] : undefined,`,
        );
      }
    } else if (r.propPath === "value") {
      lines.push(
        `${indent}  ${JSON.stringify(r.key)}: (e.${r.targetRef} instanceof HTMLInputElement || e.${r.targetRef} instanceof HTMLTextAreaElement || e.${r.targetRef} instanceof HTMLSelectElement) ? e.${r.targetRef}.value : undefined,`,
      );
    } else if (r.propPath === "checked") {
      lines.push(
        `${indent}  ${JSON.stringify(r.key)}: e.${r.targetRef} instanceof HTMLInputElement ? e.${r.targetRef}.checked : undefined,`,
      );
    } else if (r.propPath === "id" || r.propPath === "textContent") {
      lines.push(
        `${indent}  ${JSON.stringify(r.key)}: e.${r.targetRef} instanceof HTMLElement ? (e.${r.targetRef}.${r.propPath} ?? undefined) : undefined,`,
      );
    } else if (/^files\[(\d+)\]\.name$/.test(r.propPath)) {
      const idx = r.propPath.match(/^files\[(\d+)\]\.name$/)?.[1] || "0";
      lines.push(
        `${indent}  ${JSON.stringify(r.key)}: e.${r.targetRef} instanceof HTMLInputElement ? e.${r.targetRef}.files?.[${idx}]?.name : undefined,`,
      );
    } else if (r.propPath.includes("-")) {
      lines.push(
        `${indent}  ${JSON.stringify(r.key)}: e.${r.targetRef} instanceof Element ? (e.${r.targetRef}.getAttribute(${JSON.stringify(r.propPath)}) ?? undefined) : undefined,`,
      );
    } else {
      lines.push(
        `${indent}  ${JSON.stringify(r.key)}: e.${r.targetRef} instanceof Element ? (e.${r.targetRef}.getAttribute(${JSON.stringify(r.propPath)}) ?? undefined) : undefined,`,
      );
    }
  }
  lines.push(`${indent}};`);
  return lines.join("\n") + "\n";
}

/**
 * Filters action steps for transformer/transform steps.
 */
export function filterTransformerSteps(
  actionSteps?: FrontendActionStepDraft[],
): FrontendActionStepDraft[] {
  if (!Array.isArray(actionSteps)) return [];
  return actionSteps.filter((s) => s.type === "transform");
}

/**
 * Enriches `transform` steps in an `actionSteps` list with `inputSchema` and `returnSchema`
 * from matching `transformer` / `transformer_ref` canvas nodes so codegen knows parameter
 * requirements and scalar return types even when `step.functionRef` omits them.
 */
export function enrichActionStepsWithTransformerSchemas(
  steps: FrontendActionStepDraft[] | undefined,
  allNodes: readonly BackendNode[],
): FrontendActionStepDraft[] | undefined {
  if (!Array.isArray(steps) || steps.length === 0 || !Array.isArray(allNodes) || allNodes.length === 0) {
    return steps;
  }

  const resolveTransformerMaster = (step: FrontendActionStepDraft): BackendNode | undefined => {
    if (step.transformerNodeId) {
      const direct = allNodes.find(
        (n) => n.id === step.transformerNodeId && n.type === "transformer",
      );
      if (direct) return direct;
    }
    if (step.transformerRefNodeId) {
      const refNode = allNodes.find(
        (n) => n.id === step.transformerRefNodeId && n.type === "transformer_ref",
      );
      const refTarget = refNode?.data?.transformerRef;
      if (refTarget) {
        const master = allNodes.find(
          (n) =>
            n.type === "transformer" &&
            (n.id === refTarget ||
              n.data?.functionName === refTarget ||
              n.data?.label === refTarget),
        );
        if (master) return master;
      }
    }
    const candidateName = step.functionRef?.name || step.transformerName || step.name;
    if (candidateName) {
      return allNodes.find(
        (n) =>
          n.type === "transformer" &&
          (n.data?.functionName === candidateName || n.data?.label === candidateName),
      );
    }
    return undefined;
  };

  const enrichList = (list?: FrontendActionStepDraft[]): FrontendActionStepDraft[] | undefined => {
    if (!Array.isArray(list)) return list;
    return list.map((step) => {
      let updated: FrontendActionStepDraft = step;
      if (step.type === "transform") {
        const master = resolveTransformerMaster(step);
        if (master?.data) {
          const masterFnName = String(
            step.functionRef?.name ||
              master.data.functionName ||
              master.data.label ||
              step.transformerName ||
              step.name ||
              "transform",
          );
          const masterInputSchema = Array.isArray(step.functionRef?.inputSchema)
            ? step.functionRef.inputSchema
            : Array.isArray(master.data.inputSchema)
              ? master.data.inputSchema
              : undefined;
          const masterReturnSchema = Array.isArray(step.functionRef?.returnSchema)
            ? step.functionRef.returnSchema
            : Array.isArray(master.data.returnSchema)
              ? master.data.returnSchema
              : undefined;
          const masterImportPath =
            step.functionRef?.importPath ||
            (master.data.scope === "local" ? undefined : "@workspace/transformers") ||
            "@workspace/transformers";
          updated = {
            ...step,
            functionRef: {
              ...step.functionRef,
              name: masterFnName,
              importPath: masterImportPath,
              ...(master.data.scope !== "local" && step.functionRef?.isGlobal === undefined
                ? { isGlobal: true }
                : {}),
              ...(masterInputSchema ? { inputSchema: masterInputSchema } : {}),
              ...(masterReturnSchema ? { returnSchema: masterReturnSchema } : {}),
            },
          };
        }
      }
      if (
        updated.thenSteps ||
        updated.elseSteps ||
        updated.onExecutingSteps ||
        updated.onSuccessSteps ||
        updated.onErrorSteps ||
        updated.loopSteps ||
        updated.trySteps ||
        updated.catchSteps ||
        updated.parallelBranches
      ) {
        updated = {
          ...updated,
          ...(updated.thenSteps ? { thenSteps: enrichList(updated.thenSteps) } : {}),
          ...(updated.elseSteps ? { elseSteps: enrichList(updated.elseSteps) } : {}),
          ...(updated.onExecutingSteps
            ? { onExecutingSteps: enrichList(updated.onExecutingSteps) }
            : {}),
          ...(updated.onSuccessSteps
            ? { onSuccessSteps: enrichList(updated.onSuccessSteps) }
            : {}),
          ...(updated.onErrorSteps ? { onErrorSteps: enrichList(updated.onErrorSteps) } : {}),
          ...(updated.loopSteps ? { loopSteps: enrichList(updated.loopSteps) } : {}),
          ...(updated.trySteps ? { trySteps: enrichList(updated.trySteps) } : {}),
          ...(updated.catchSteps ? { catchSteps: enrichList(updated.catchSteps) } : {}),
          ...(updated.parallelBranches
            ? {
                parallelBranches: updated.parallelBranches.map((br) => ({
                  ...br,
                  steps: enrichList(br.steps) || [],
                })),
              }
            : {}),
        };
      }
      return updated;
    });
  };

  return enrichList(steps);
}

/**
 * Extracts a safe JavaScript identifier for the transformer function name.
 */
export function getTransformerFunctionName(step: FrontendActionStepDraft): string {
  const rawName =
    step.functionRef?.name || step.transformerName || step.name || "transform";
  return toVarName(rawName);
}

/**
 * Extracts a safe variable name for storing the transformer result.
 */
export function getTransformerOutputVarName(
  step: FrontendActionStepDraft,
  index: number = 0,
): string {
  if (step.outputVariable && step.outputVariable.trim()) {
    return toVarName(step.outputVariable.trim());
  }
  const fn = getTransformerFunctionName(step);
  return `${fn}Result${index > 0 ? String(index + 1) : ""}`;
}

/**
 * Collects and formats import statements for all transformer functions and any stores
 * or next/navigation hooks referenced in transform bindings.
 */
export function resolveTransformerImports(
  steps: FrontendActionStepDraft[],
): TransformerResolvedImports {
  const pathMap = new Map<string, Set<string>>();
  const storeNames = new Set<string>();
  let needsUseParams = false;
  let needsUseSearchParams = false;

  const collectSourceDeps = (src?: FrontendFieldSource) => {
    if (!src) return;
    if (src.kind === "state_var" && src.storeName) {
      storeNames.add(toStoreBaseName(src.storeName));
    } else if (src.kind === "route_param") {
      needsUseParams = true;
    } else if (src.kind === "query_param") {
      needsUseSearchParams = true;
    }
  };

  const collectFromSteps = (stepList: FrontendActionStepDraft[]) => {
    for (const step of stepList) {
      if (step.type === "variable") {
        collectSourceDeps(step.variableSource);
        continue;
      }
      if (step.type === "early_return") {
        collectSourceDeps(step.returnValueSource);
        continue;
      }
      if (step.type === "loop") {
        collectSourceDeps(step.loopSource);
        if (step.loopSteps?.length) collectFromSteps(step.loopSteps);
        continue;
      }
      if (step.type === "try_catch") {
        if (step.trySteps?.length) collectFromSteps(step.trySteps);
        if (step.catchSteps?.length) collectFromSteps(step.catchSteps);
        continue;
      }
      if (step.type === "parallel") {
        for (const b of step.parallelBranches || []) {
          if (b.steps?.length) collectFromSteps(b.steps);
        }
        continue;
      }
      if (step.type === "condition") {
        if (step.thenSteps?.length) collectFromSteps(step.thenSteps);
        if (step.elseSteps?.length) collectFromSteps(step.elseSteps);
        continue;
      }
      if (step.type !== "transform") {
        continue;
      }

      const fnName = getTransformerFunctionName(step);
      const importPath =
        step.functionRef?.importPath ||
        (step.functionRef?.isGlobal !== false
          ? "@workspace/transformers"
          : `../transformers/${fnName}`);

      const existingSet = pathMap.get(importPath);
      if (existingSet) {
        existingSet.add(fnName);
      } else {
        pathMap.set(importPath, new Set([fnName]));
      }

      for (const b of step.transformBindings || []) {
        collectSourceDeps(b.source);
      }
    }
  };

  collectFromSteps(steps);

  const importStatements: string[] = [];
  pathMap.forEach((names, impPath) => {
    const sorted = Array.from(names).sort();
    importStatements.push(
      `import { ${sorted.join(", ")} } from "${impPath}";`,
    );
  });

  return {
    importStatements,
    uniqueStoreNames: Array.from(storeNames),
    needsUseParams,
    needsUseSearchParams,
  };
}

/**
 * Resolves a single field source to an executable TypeScript expression.
 */
export function resolveFieldSourceExpression(
  source: FrontendFieldSource,
  ctx: SourceResolutionContext,
): string {
  switch (source.kind) {
    case "literal":
      return JSON.stringify(source.value ?? "");
    case "state_var": {
      if (source.storeName) {
        const hook = toStoreHookName(source.storeName);
        const key = source.stateKey || source.fieldPath || "";
        return `${hook}.getState().${key}`;
      }
      const localKey = source.stateKey || source.fieldPath || "";
      return `${ctx.payloadVar || "bodyFields"}?.["${localKey}"]`;
    }
    case "prev_response": {
      if (source.stepId && ctx.stepOutputMap.has(source.stepId)) {
        const varName = ctx.stepOutputMap.get(source.stepId);
        return source.fieldPath ? `${varName}?.${source.fieldPath}` : (varName ?? "undefined");
      }
      if (ctx.hasTriggerResult) {
        const target = ctx.resDataVar || "resData";
        return source.fieldPath ? `${target}?.${source.fieldPath}` : target;
      }
      return "undefined";
    }
    case "user_input": {
      const targetVar = ctx.payloadVar || "bodyFields";
      return `${targetVar}?.["${source.fieldName}"]`;
    }
    case "route_param": {
      return `routeParams?.["${source.paramName}"]`;
    }
    case "query_param": {
      const paramKey = JSON.stringify(source.paramName);
      return `(routeSearchParams instanceof URLSearchParams ? (routeSearchParams.get(${paramKey}) ?? "") : (typeof routeSearchParams?.[${paramKey}] === "string" ? routeSearchParams[${paramKey}] : ""))`;
    }
    case "event_target": {
      const ref = source.targetRef || "currentTarget";
      const prop = (source.propPath || "value").trim();
      const key = `${ref}.${prop}`;
      return `eventTarget?.["${key}"]`;
    }
    case "session_storage": {
      return `(typeof window !== "undefined" ? sessionStorage.getItem("${source.key}") : null)`;
    }
    case "local_storage": {
      return `(typeof window !== "undefined" ? localStorage.getItem("${source.key}") : null)`;
    }
    case "cookie": {
      return `(typeof document !== "undefined" ? document.cookie : "")`;
    }
    case "realtime_payload": {
      const targetVar = ctx.payloadVar || "bodyFields";
      return source.fieldPath ? `${targetVar}?.${source.fieldPath}` : targetVar;
    }
    case "auth_token": {
      if (source.tokenType === "local_storage") {
        return `(typeof window !== "undefined" ? (localStorage.getItem("auth_token") ?? "") : "")`;
      }
      return `(typeof document !== "undefined" ? (document.cookie.match(/(?:^|; )better-auth\\.session_token=([^;]*)/)?.[1] ?? "") : "")`;
    }
    default:
      return "undefined";
  }
}

/**
 * Partitions transformer steps into pre-trigger and post-trigger based on an API call step
 * or endpoint configuration.
 */
export function partitionTransformerSteps(
  actionSteps?: FrontendActionStepDraft[],
  hasApiUrl?: boolean,
): PartitionedSteps {
  if (!Array.isArray(actionSteps)) {
    return { preSteps: [], postSteps: [] };
  }

  const INLINE_STEP_TYPES = new Set([
    "transform",
    "variable",
    "loop",
    "try_catch",
    "parallel",
    "early_return",
  ]);
  const transformerSteps = Array.isArray(actionSteps)
    ? actionSteps.filter((s) => INLINE_STEP_TYPES.has(s.type))
    : [];
  if (transformerSteps.length === 0) {
    return { preSteps: [], postSteps: [] };
  }

  const apiStep = actionSteps.find((s) => s.type === "api_call");

  if (apiStep) {
    const apiOrder = apiStep.order;
    return {
      preSteps: transformerSteps.filter((s) => s.order < apiOrder),
      postSteps: transformerSteps.filter((s) => s.order >= apiOrder),
    };
  }

  if (hasApiUrl) {
    const preSteps: FrontendActionStepDraft[] = [];
    const postSteps: FrontendActionStepDraft[] = [];
    const preStepIds = new Set<string>();

    for (const step of transformerSteps) {
      const referencesTriggerResponse =
        (step.transformBindings || []).some(
          (b) =>
            b.source.kind === "prev_response" &&
            (!b.source.stepId || !preStepIds.has(b.source.stepId)),
        ) ||
        (step.variableSource?.kind === "prev_response" &&
          (!step.variableSource.stepId || !preStepIds.has(step.variableSource.stepId)));

      if (referencesTriggerResponse || step.order > 1) {
        postSteps.push(step);
      } else {
        preSteps.push(step);
        preStepIds.add(step.id);
      }
    }
    return { preSteps, postSteps };
  }

  return {
    preSteps: transformerSteps,
    postSteps: [],
  };
}

/**
 * Renders sequential code statements for a list of transformer steps.
 */
export function renderTransformerInvocationList(
  steps: FrontendActionStepDraft[],
  stepOutputMap: Map<string, string>,
  ctx: {
    hasTriggerResult?: boolean;
    payloadVar?: string;
    resDataVar?: string;
    indent?: string;
  },
): string {
  const indent = ctx.indent ?? "      ";
  const lines: string[] = [];

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (!step) continue;

    if (step.type === "variable") {
      const varName = toVarName(step.outputVariable || `var${i + 1}`);
      stepOutputMap.set(step.id, varName);
      if (step.outputVariable) {
        stepOutputMap.set(step.outputVariable, varName);
      }
      const valueExpr = step.variableSource
        ? resolveFieldSourceExpression(step.variableSource, {
            stepOutputMap,
            hasTriggerResult: ctx.hasTriggerResult,
            payloadVar: ctx.payloadVar,
            resDataVar: ctx.resDataVar,
          })
        : "undefined";

      if ((step.variableOperation || "declare") === "declare") {
        const declKind = step.declarationKind || "const";
        const trimmedType = step.variableDataType?.trim() || "";
        const typeAnnotation = trimmedType ? `: ${trimmedType}` : "";
        let coercedExpr = valueExpr;
        const isLiteralSource = step.variableSource?.kind === "literal";
        if (!isLiteralSource) {
          if (trimmedType === "string") {
            coercedExpr = `String(${valueExpr} ?? "")`;
          } else if (trimmedType === "number") {
            coercedExpr = `Number(${valueExpr} ?? 0)`;
          } else if (trimmedType === "boolean") {
            coercedExpr = `Boolean(${valueExpr})`;
          }
        }
        lines.push(`${indent}${declKind} ${varName}${typeAnnotation} = ${coercedExpr};`);
      } else if (
        step.variableMutationKind === "array_push" ||
        step.variableOperator === "push"
      ) {
        lines.push(`${indent}${varName}.push(${valueExpr});`);
      } else {
        const target =
          step.variableMutationKind === "property" && step.variablePropertyPath?.trim()
            ? `${varName}.${step.variablePropertyPath.trim()}`
            : varName;
        lines.push(`${indent}${target} ${step.variableOperator || "="} ${valueExpr};`);
      }
      continue;
    }

    if (step.type === "early_return") {
      if (step.returnValueSource) {
        const valExpr = resolveFieldSourceExpression(step.returnValueSource, {
          stepOutputMap,
          hasTriggerResult: ctx.hasTriggerResult,
          payloadVar: ctx.payloadVar,
          resDataVar: ctx.resDataVar,
        });
        lines.push(`${indent}return ${valExpr};`);
      } else {
        lines.push(`${indent}return;`);
      }
      continue;
    }

    if (step.type === "loop") {
      const kind = step.loopKind || "for_each";
      const iterVar = toVarName(step.iteratorVariable || (kind === "for" ? "i" : "item"));
      const bodyCode = renderTransformerInvocationList(
        step.loopSteps || [],
        stepOutputMap,
        { ...ctx, indent: `${indent}  ` },
      );
      if (kind === "for") {
        const start = step.loopForStart ?? 0;
        const end = step.loopForEnd ?? 10;
        const inc = step.loopForStep ?? 1;
        lines.push(`${indent}for (let ${iterVar} = ${start}; ${iterVar} < ${end}; ${iterVar} += ${inc}) {`);
      } else if (kind === "while") {
        const cond = step.loopConditionExpr?.trim() || "false";
        const maxIters = step.loopMaxIterations ?? 100;
        const guardVar = `_loopGuard${i}`;
        lines.push(`${indent}let ${guardVar} = 0;`);
        lines.push(`${indent}while ((${cond}) && ${guardVar}++ < ${maxIters}) {`);
      } else {
        const collectionExpr = step.loopSource
          ? resolveFieldSourceExpression(step.loopSource, {
              stepOutputMap,
              hasTriggerResult: ctx.hasTriggerResult,
              payloadVar: ctx.payloadVar,
              resDataVar: ctx.resDataVar,
            })
          : "[]";
        lines.push(`${indent}for (const ${iterVar} of (${collectionExpr} ?? [])) {`);
      }
      if (bodyCode) lines.push(bodyCode.replace(/\n$/, ""));
      lines.push(`${indent}}`);
      continue;
    }

    if (step.type === "try_catch") {
      const errVar = toVarName(step.catchErrorVariable || "caughtError");
      const tryCode = renderTransformerInvocationList(
        step.trySteps || [],
        stepOutputMap,
        { ...ctx, indent: `${indent}  ` },
      );
      const catchCode = renderTransformerInvocationList(
        step.catchSteps || [],
        stepOutputMap,
        { ...ctx, indent: `${indent}  ` },
      );
      lines.push(`${indent}try {`);
      if (tryCode) lines.push(tryCode.replace(/\n$/, ""));
      lines.push(`${indent}} catch (${errVar}) {`);
      if (catchCode) lines.push(catchCode.replace(/\n$/, ""));
      lines.push(`${indent}}`);
      continue;
    }

    if (step.type === "parallel") {
      const mode = step.failureMode === "allSettled" ? "Promise.allSettled" : "Promise.all";
      const branches = step.parallelBranches || [];
      if (branches.length === 0) {
        lines.push(`${indent}await ${mode}([]);`);
      } else {
        lines.push(`${indent}await ${mode}([`);
        for (const branch of branches) {
          const branchCode = renderTransformerInvocationList(
            branch.steps || [],
            stepOutputMap,
            { ...ctx, indent: `${indent}    ` },
          );
          lines.push(`${indent}  (async () => {`);
          if (branchCode) lines.push(branchCode.replace(/\n$/, ""));
          lines.push(`${indent}  })(),`);
        }
        lines.push(`${indent}]);`);
      }
      continue;
    }

    if (step.type !== "transform") {
      continue;
    }

    const fnName = getTransformerFunctionName(step);
    const outVar = getTransformerOutputVarName(step, i);
    stepOutputMap.set(step.id, outVar);
    if (step.name) {
      stepOutputMap.set(step.name, outVar);
    }
    if (step.outputVariable) {
      stepOutputMap.set(step.outputVariable, outVar);
    }
    if (step.transformerName) {
      stepOutputMap.set(step.transformerName, outVar);
    }
    if (step.functionRef?.name) {
      stepOutputMap.set(step.functionRef.name, outVar);
    }
    if (step.transformerNodeId) {
      stepOutputMap.set(step.transformerNodeId, outVar);
    }
    if (step.transformerRefNodeId) {
      stepOutputMap.set(step.transformerRefNodeId, outVar);
    }
    if (step.edgeId) {
      stepOutputMap.set(step.edgeId, outVar);
    }

    const bindings = step.transformBindings || [];
    if (bindings.length > 0) {
      const argProps = bindings.map((b) => {
        let val = resolveFieldSourceExpression(b.source, {
          stepOutputMap,
          hasTriggerResult: ctx.hasTriggerResult,
          payloadVar: ctx.payloadVar,
          resDataVar: ctx.resDataVar,
        });
        if (b.source?.kind === "event_target") {
          const schemaParam = step.functionRef?.inputSchema?.find(
            (p) => p.name === b.argName,
          );
          const paramType = (schemaParam?.type || "").trim().toLowerCase();
          const isBoolParam =
            paramType === "boolean" ||
            paramType === "bool" ||
            (!paramType &&
              b.source.targetRef !== "event" &&
              b.source.propPath === "checked");
          const isNumParam =
            paramType === "number" ||
            paramType === "int" ||
            paramType === "integer" ||
            paramType === "float";
          const isRequired = schemaParam ? schemaParam.required !== false : true;
          if (isBoolParam) {
            val = `Boolean(${val})`;
          } else if (isNumParam) {
            val = `Number(${val} ?? 0)`;
          } else if (isRequired) {
            val = `${val} ?? ""`;
          }
        }
        return `${b.argName}: ${val}`;
      });
      lines.push(
        `${indent}const ${outVar} = await ${fnName}({ ${argProps.join(", ")} });`,
      );
    } else {
      lines.push(`${indent}const ${outVar} = await ${fnName}();`);
    }
  }

  return lines.length > 0 ? `${lines.join("\n")}\n` : "";
}

function formatFieldAccess(varName: string, fieldPath?: string): string {
  if (!fieldPath || fieldPath === "*" || fieldPath === "$") {
    return `String(${varName} ?? "")`;
  }
  const chain = fieldPath
    .split(".")
    .filter(Boolean)
    .map((seg) => (/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(seg) ? seg : `[${JSON.stringify(seg)}]`))
    .join("?.");
  return `String(${varName}?.${chain} ?? "")`;
}

function resolvePrevResponseNavExpr(
  src: Extract<FrontendFieldSource, { kind: "prev_response" }>,
  fallbackField: string,
  stepOutputMap: Map<string, string>,
  ctx: {
    hasTriggerResult?: boolean;
    resDataVar?: string;
    lastTransformerOutputVar?: string;
    apiStepId?: string;
  },
): string {
  const field = src.fieldPath || fallbackField;
  if (src.stepId && stepOutputMap.has(src.stepId)) {
    const varName = stepOutputMap.get(src.stepId)!;
    return formatFieldAccess(varName, field);
  }
  const isApiStepRef =
    (ctx.apiStepId && src.stepId === ctx.apiStepId) ||
    src.stepId === "api_call" ||
    src.stepId === "trigger" ||
    src.stepId === "endpoint" ||
    src.stepId === "api";
  if (isApiStepRef) {
    if (ctx.resDataVar) return formatFieldAccess(ctx.resDataVar, field);
    if (ctx.hasTriggerResult) return formatFieldAccess("resData", field);
    if (ctx.lastTransformerOutputVar) return formatFieldAccess(ctx.lastTransformerOutputVar, field);
    return `""`;
  }
  if (ctx.lastTransformerOutputVar) {
    return formatFieldAccess(ctx.lastTransformerOutputVar, field);
  }
  if (ctx.resDataVar) {
    return formatFieldAccess(ctx.resDataVar, field);
  }
  if (ctx.hasTriggerResult) {
    return formatFieldAccess("resData", field);
  }
  return `""`;
}

/**
 * Renders navigation router.push(...) invocation with resolved path parameters and query parameters.
 */
export function renderActionStepNavigation(
  navStep: FrontendActionStepDraft | undefined,
  targetRoute: string | undefined,
  stepOutputMap: Map<string, string>,
  ctx: {
    hasTriggerResult?: boolean;
    resDataVar?: string;
    lastTransformerOutputVar?: string;
    apiStepId?: string;
    indent?: string;
    pathParamBindings?: NavigationPathParamBinding[];
    queryParamBindings?: NavigationQueryParamBinding[];
  },
): NavigationRenderResult {
  const route = navStep?.targetRoute || targetRoute;
  if (!route) {
    return {
      navigationCode: "",
      needsUseRouter: false,
      needsUseParams: false,
      needsUseSearchParams: false,
      storeNames: [],
    };
  }

  const indent = ctx.indent ?? "      ";
  const storeNames = new Set<string>();
  let needsUseParams = false;
  let needsUseSearchParams = false;

  const pathParamBindings: NavigationPathParamBinding[] =
    navStep?.pathParamBindings || ctx.pathParamBindings || [];
  const queryParamBindings: NavigationQueryParamBinding[] =
    navStep?.queryParamBindings || ctx.queryParamBindings || [];

  let pathTemplate = route;
  const paramMatches: string[] = [];

  const bracketMatches = route.matchAll(
    /\[\[?\.\.\.?([a-zA-Z0-9_-]+)\]?\]|\[([a-zA-Z0-9_-]+)\]/g,
  );
  for (const m of bracketMatches) {
    const name = m[1] || m[2];
    if (name && !paramMatches.includes(name)) paramMatches.push(name);
  }
  const colonMatches = route.matchAll(/:([a-zA-Z0-9_-]+)/g);
  for (const m of colonMatches) {
    const name = m[1];
    if (name && !paramMatches.includes(name)) paramMatches.push(name);
  }

  for (const param of paramMatches) {
    const binding = pathParamBindings.find((b) => b.paramName === param);
    const src = binding?.source;
    let expr = `""`;

    if (!src || src.kind === "literal") {
      const val = src?.value || "";
      if (val) {
        expr = JSON.stringify(val);
      } else {
        needsUseParams = true;
        expr = `(typeof routeParams?.["${param}"] === "string" ? routeParams["${param}"] : "")`;
      }
    } else if (src.kind === "prev_response") {
      expr = resolvePrevResponseNavExpr(src, param, stepOutputMap, ctx);
    } else if (src.kind === "state_var") {
      if (src.storeName) {
        const cleanStore = toStoreBaseName(src.storeName);
        const hook = toStoreHookName(src.storeName);
        storeNames.add(cleanStore);
        const field = src.stateKey || src.fieldPath || param;
        expr = `String(${hook}.getState().${field} ?? "")`;
      } else {
        expr = `""`;
      }
    } else if (src.kind === "route_param") {
      needsUseParams = true;
      const key = src.paramName || param;
      expr = `(typeof routeParams?.["${key}"] === "string" ? routeParams["${key}"] : "")`;
    } else if (src.kind === "query_param") {
      needsUseSearchParams = true;
      const key = src.paramName || param;
      expr = `(routeSearchParams?.get("${key}") ?? "")`;
    } else if (src.kind === "event_target") {
      const ref = src.targetRef || "currentTarget";
      const prop = (src.propPath || param).trim();
      const key = `${ref}.${prop}`;
      expr = `String(eventTarget?.["${key}"] ?? "")`;
    }

    const replacement = `\${${expr}}`;
    pathTemplate = pathTemplate
      .replace(new RegExp(`\\[\\[?\\.\\.\\.?${param}\\]?\\]`, "g"), replacement)
      .replace(new RegExp(`\\[${param}\\]`, "g"), replacement)
      .replace(new RegExp(`:${param}\\b`, "g"), replacement);
  }

  const queryParts: string[] = [];
  for (const q of queryParamBindings) {
    const src = q.source;
    let valExpr = `""`;
    if (src.kind === "literal") {
      valExpr = JSON.stringify(src.value);
    } else if (src.kind === "prev_response") {
      valExpr = resolvePrevResponseNavExpr(src, q.key, stepOutputMap, ctx);
    } else if (src.kind === "state_var" && src.storeName) {
      const cleanStore = toStoreBaseName(src.storeName);
      const hook = toStoreHookName(src.storeName);
      storeNames.add(cleanStore);
      valExpr = `String(${hook}.getState().${src.stateKey || q.key} ?? "")`;
    } else if (src.kind === "route_param") {
      needsUseParams = true;
      valExpr = `(typeof routeParams?.["${src.paramName}"] === "string" ? routeParams["${src.paramName}"] : "")`;
    } else if (src.kind === "query_param") {
      needsUseSearchParams = true;
      valExpr = `(routeSearchParams?.get("${src.paramName}") ?? "")`;
    }
    queryParts.push(`searchParams.set("${q.key}", ${valExpr});`);
  }

  const navMethod = navStep?.navMethod || "router_push";
  const isHistoryPush = navMethod === "history_push";
  const isHistoryReplace = navMethod === "history_replace";
  const isRouterReplace = navMethod === "router_replace";
  const needsUseRouter = !isHistoryPush && !isHistoryReplace;

  let navCode = "";
  if (queryParts.length > 0) {
    if (isHistoryPush) {
      navCode = `${indent}const navUrl = new URL(\`${pathTemplate}\`, "http://localhost");
${queryParts.map((qp) => `${indent}${qp}`).join("\n")}
${indent}if (typeof window !== "undefined") {
${indent}  window.history.pushState({}, "", navUrl.pathname + navUrl.search);
${indent}}`;
    } else if (isHistoryReplace) {
      navCode = `${indent}const navUrl = new URL(\`${pathTemplate}\`, "http://localhost");
${queryParts.map((qp) => `${indent}${qp}`).join("\n")}
${indent}if (typeof window !== "undefined") {
${indent}  window.history.replaceState({}, "", navUrl.pathname + navUrl.search);
${indent}}`;
    } else if (isRouterReplace) {
      navCode = `${indent}const navUrl = new URL(\`${pathTemplate}\`, "http://localhost");
${queryParts.map((qp) => `${indent}${qp}`).join("\n")}
${indent}router.replace(navUrl.pathname + navUrl.search);`;
    } else {
      navCode = `${indent}const navUrl = new URL(\`${pathTemplate}\`, "http://localhost");
${queryParts.map((qp) => `${indent}${qp}`).join("\n")}
${indent}router.push(navUrl.pathname + navUrl.search);`;
    }
  } else {
    if (isHistoryPush) {
      navCode = `${indent}if (typeof window !== "undefined") {
${indent}  window.history.pushState({}, "", \`${pathTemplate}\`);
${indent}}`;
    } else if (isHistoryReplace) {
      navCode = `${indent}if (typeof window !== "undefined") {
${indent}  window.history.replaceState({}, "", \`${pathTemplate}\`);
${indent}}`;
    } else if (isRouterReplace) {
      navCode = `${indent}router.replace(\`${pathTemplate}\`);`;
    } else {
      navCode = `${indent}router.push(\`${pathTemplate}\`);`;
    }
  }

  return {
    navigationCode: navCode,
    needsUseRouter,
    needsUseParams,
    needsUseSearchParams,
    storeNames: Array.from(storeNames),
  };
}

export interface ApiRequestBindingsResult {
  storeNames: string[];
  needsUseParams: boolean;
  needsUseSearchParams: boolean;
  needsBodyFields: boolean;
  hasPathBindings: boolean;
  hasQueryBindings: boolean;
  hasHeaderBindings: boolean;
  hasBodyBindings: boolean;
  pathAssignments: string[];
  queryAssignments: string[];
  headerAssignments: string[];
  bodyAssignments: string[];
}

/**
 * Resolves `api_call.requestBindings` into executable TypeScript assignments
 * for path params, query params, headers, and request body fields.
 */
export function resolveApiRequestBindings(
  apiStep: FrontendActionStepDraft | undefined,
  stepOutputMap: Map<string, string>,
  ctx: Omit<SourceResolutionContext, "stepOutputMap">,
): ApiRequestBindingsResult {
  const fullCtx: SourceResolutionContext = { ...ctx, stepOutputMap };
  const storeNames = new Set<string>();
  let needsUseParams = false;
  let needsUseSearchParams = false;
  let needsBodyFields = false;

  const pathAssignments: string[] = [];
  const queryAssignments: string[] = [];
  const headerAssignments: string[] = [];
  const bodyAssignments: string[] = [];

  const bindings = Array.isArray(apiStep?.requestBindings)
    ? apiStep.requestBindings
    : [];

  for (const b of bindings) {
    if (!b || !b.targetField || !b.source) continue;
    const src = b.source;

    if (src.kind === "auth_token") {
      // Authorization tokens are injected automatically via executeApiAction's requireAuth
      continue;
    }
    if (
      b.slot === "header" &&
      (b.targetField.toLowerCase() === "authorization" ||
        b.targetField.toLowerCase() === "auth-bearer-header") &&
      src.kind === "literal" &&
      (!src.value || src.value === "Bearer <token>")
    ) {
      continue;
    }

    if (src.kind === "state_var") {
      if (src.storeName) {
        storeNames.add(toStoreBaseName(src.storeName));
      } else {
        needsBodyFields = true;
      }
    } else if (src.kind === "user_input") {
      needsBodyFields = true;
    } else if (src.kind === "route_param") {
      needsUseParams = true;
    } else if (src.kind === "query_param") {
      needsUseSearchParams = true;
    }

    const expr = resolveFieldSourceExpression(src, fullCtx);
    const key = JSON.stringify(b.targetField);

    if (b.slot === "path_param") {
      pathAssignments.push(
        `{ const _v = ${expr}; if (_v !== undefined && _v !== null && _v !== "") pathParams[${key}] = String(_v); }`,
      );
    } else if (b.slot === "query_param") {
      queryAssignments.push(
        `{ const _v = ${expr}; if (_v !== undefined && _v !== null && _v !== "") queryParams[${key}] = String(_v); }`,
      );
    } else if (b.slot === "header") {
      headerAssignments.push(
        `{ const _v = ${expr}; if (_v !== undefined && _v !== null && _v !== "") customHeaders[${key}] = String(_v); }`,
      );
    } else if (b.slot === "body") {
      bodyAssignments.push(
        `{ const _v = ${expr}; if (_v !== undefined) payloadBody[${key}] = _v; }`,
      );
    }
  }

  return {
    storeNames: Array.from(storeNames),
    needsUseParams,
    needsUseSearchParams,
    needsBodyFields,
    hasPathBindings: pathAssignments.length > 0,
    hasQueryBindings: queryAssignments.length > 0,
    hasHeaderBindings: headerAssignments.length > 0,
    hasBodyBindings: bodyAssignments.length > 0,
    pathAssignments,
    queryAssignments,
    headerAssignments,
    bodyAssignments,
  };
}
