import { Endpoint, FrontendActionStepDraft, StoreActionBinding } from "@workspace/canvas/types";
import { resolveBaseUrlInfo } from "./paramUtils";
import {
  resolveApiRequestBindings,
  resolveFieldSourceExpression,
} from "./transformerStepResolver";
import type { SecondaryApiCallMeta } from "./types";
import {
  isArrayTargetField,
  isBooleanTargetField,
  isNumberTargetField,
  isObjectTargetField,
  isValidStoreActionType,
  resolveStoreActionMethodName,
} from "../storeActionResolver";
import { toStoreHookName } from "../storeGenerators";

/**
 * Infers Zustand store action bindings from `state_mutation` pipeline steps
 * when explicit `storeActionBindings` were not provided.
 */
export function inferStoreBindingsFromActionSteps(
  actionSteps?: FrontendActionStepDraft[],
): StoreActionBinding[] {
  if (!Array.isArray(actionSteps)) return [];

  const bindings: StoreActionBinding[] = [];
  const mutationSteps = actionSteps.filter(
    (s) => s.type === "state_mutation" && s.stateTargetKind !== "local",
  );

  for (const step of mutationSteps) {
    const targetFieldName = step.stateKey;
    const cap = targetFieldName
      ? targetFieldName.charAt(0).toUpperCase() + targetFieldName.slice(1)
      : "";
    const rawAction = step.stateActionName || step.stateUpdateType || "set";
    const actionType = isValidStoreActionType(rawAction) ? rawAction : "set";
    const defaultPrefix = actionType === "set" || actionType === "mutate" ? "set" : actionType;
    const actionName =
      step.stateActionName &&
      step.stateActionName !== "set" &&
      step.stateActionName !== "mutate"
        ? step.stateActionName
        : cap
        ? `${defaultPrefix}${cap}`
        : "set";

    let updateSource: StoreActionBinding["updateSource"] = "response";
    let valuePath: string | undefined = undefined;
    let customValue: string | undefined = undefined;

    if (actionType === "reset") {
      updateSource = "direct";
    } else if (step.stateValueSource) {
      const src = step.stateValueSource;
      if (src.kind === "prev_response") {
        updateSource = src.fieldPath && src.fieldPath.trim() ? "response_property" : "response";
        valuePath = src.fieldPath?.trim();
      } else if (src.kind === "literal") {
        updateSource = "static";
        customValue = src.value;
      } else if (src.kind === "user_input") {
        updateSource = "payload";
        valuePath = src.fieldName;
      } else if (src.kind === "route_param" || src.kind === "query_param") {
        updateSource = "payload";
        if ("paramName" in src && typeof src.paramName === "string") {
          valuePath = src.paramName;
        }
      } else if (src.kind === "state_var") {
        updateSource = "payload";
        if ("stateKey" in src && typeof src.stateKey === "string") {
          valuePath = src.stateKey;
        } else if ("fieldPath" in src && typeof src.fieldPath === "string") {
          valuePath = src.fieldPath;
        }
      }
    }

    const isArr = isArrayTargetField(
      undefined,
      targetFieldName,
      step.stateReducerName || step.stateActionName,
    );
    const isNum = !isArr && isNumberTargetField(undefined, targetFieldName);
    const isBool = !isArr && !isNum && isBooleanTargetField(undefined, targetFieldName, actionName);
    const inferredFieldType = isArr ? "array" : isNum ? "number" : isBool ? "boolean" : "string";

    bindings.push({
      id: `bnd-step-${step.id}`,
      storeNodeId: step.stateStoreNodeId || "App",
      storeName: "AppStore",
      actionId: step.id || `field-${actionType}-${targetFieldName || "var"}`,
      actionName,
      actionType,
      targetFieldId: step.stateTargetFieldId,
      targetFieldName,
      targetFieldType: inferredFieldType,
      updateSource,
      valuePath,
      customValue,
    });
  }

  return bindings;
}

function buildDotAccessChain(path: string, rootVar: string): string {
  const chain = path
    .trim()
    .split(".")
    .map((p, i) => (i === 0 ? p : `?.${p}`))
    .join("");
  return `${rootVar}?.${chain}`;
}

function isSingleItemCollectionAction(storeActionName: string): boolean {
  return (
    /^(add|append|prepend|push|enqueue|insert)[A-Z_]/.test(storeActionName) ||
    storeActionName === "append" ||
    storeActionName === "prepend" ||
    storeActionName === "push"
  );
}

const SCALAR_PRIMITIVE_TYPES = new Set([
  "string",
  "text",
  "number",
  "int",
  "integer",
  "float",
  "boolean",
  "bool",
]);

function isKnownScalarExtractedSource(
  binding: StoreActionBinding,
  valuePath: string,
  actionSteps?: FrontendActionStepDraft[],
  endpoint?: Endpoint,
  hasApiUrl?: boolean,
): boolean {
  const topSegment = valuePath.split(".")[0]?.trim();
  if (!topSegment) return false;

  const matchedStep = Array.isArray(actionSteps)
    ? actionSteps.find(
        (s) =>
          s.type === "state_mutation" &&
          s.stateValueSource?.kind === "prev_response" &&
          ((binding.targetFieldId && s.stateTargetFieldId === binding.targetFieldId) ||
            (binding.targetFieldName && s.stateKey === binding.targetFieldName) ||
            s.id === binding.actionId ||
            (binding.id && binding.id.endsWith(`-${s.id}`))),
      )
    : undefined;

  const srcStepId =
    matchedStep?.stateValueSource?.kind === "prev_response"
      ? matchedStep.stateValueSource.stepId
      : undefined;

  if (Array.isArray(actionSteps)) {
    const transformSteps = actionSteps.filter((s) => s.type === "transform");
    const targetTransform = srcStepId
      ? transformSteps.find(
          (s) =>
            s.id === srcStepId ||
            s.name === srcStepId ||
            s.outputVariable === srcStepId ||
            s.transformerName === srcStepId ||
            s.transformerNodeId === srcStepId,
        )
      : !hasApiUrl
        ? transformSteps[transformSteps.length - 1]
        : undefined;

    if (targetTransform?.functionRef?.returnSchema) {
      const field = targetTransform.functionRef.returnSchema.find(
        (f) => f.name?.trim() === topSegment,
      );
      if (field?.type && !valuePath.includes(".")) {
        return SCALAR_PRIMITIVE_TYPES.has(field.type.trim().toLowerCase());
      }
      if (field && !field.type && !valuePath.includes(".")) {
        return true;
      }
    }
  }

  if (hasApiUrl && endpoint) {
    const resFields = [
      ...(endpoint.responseBody?.fields || []),
      ...(endpoint.responseFields || []),
    ];
    const field = resFields.find((f) => f.name?.trim() === topSegment);
    if (field?.type && !valuePath.includes(".")) {
      return SCALAR_PRIMITIVE_TYPES.has(field.type.trim().toLowerCase());
    }
  }

  return false;
}

function formatTypedValueExpr(
  valueVar: string,
  targetFieldType: string | undefined,
  targetFieldName: string | undefined,
  storeActionName: string,
  extractedMode: boolean,
  knownScalarSource: boolean = false,
): string {
  const isArrayTarget = isArrayTargetField(targetFieldType, targetFieldName, storeActionName);
  const isNumberTarget = isNumberTargetField(targetFieldType, targetFieldName);
  const isBooleanTarget = isBooleanTargetField(targetFieldType, targetFieldName, storeActionName);
  const isObjectTarget = isObjectTargetField(targetFieldType, targetFieldName);

  if (isArrayTarget) {
    if (extractedMode && isSingleItemCollectionAction(storeActionName)) {
      return valueVar;
    }
    return extractedMode
      ? `Array.isArray(${valueVar}) ? ${valueVar} : (${valueVar} !== null && ${valueVar} !== undefined ? [${valueVar}] : [])`
      : `Array.isArray(${valueVar}) ? ${valueVar} : []`;
  }
  if (isNumberTarget) {
    return `typeof ${valueVar} === "number" ? ${valueVar} : (Number(${valueVar}) || 0)`;
  }
  if (isBooleanTarget) {
    return `typeof ${valueVar} === "boolean" ? ${valueVar} : Boolean(${valueVar})`;
  }
  if (isObjectTarget) {
    return `typeof ${valueVar} === "object" && ${valueVar} !== null ? ${valueVar} : {}`;
  }
  if (extractedMode) {
    if (
      !isArrayTarget &&
      !isNumberTarget &&
      !isBooleanTarget &&
      !isObjectTarget &&
      targetFieldType?.toLowerCase().trim() === "string"
    ) {
      if (knownScalarSource) {
        return `typeof ${valueVar} === "string" ? ${valueVar} : (${valueVar} !== null && ${valueVar} !== undefined ? String(${valueVar}) : "")`;
      }
      return `typeof ${valueVar} === "string" ? ${valueVar} : (typeof ${valueVar} === "object" && ${valueVar} !== null && "id" in ${valueVar} && typeof ${valueVar}.id === "string" ? ${valueVar}.id : (${valueVar} !== null && ${valueVar} !== undefined ? String(${valueVar}) : ""))`;
    }
    return valueVar;
  }
  return `typeof ${valueVar} === "string" ? ${valueVar} : (${valueVar} !== null && ${valueVar} !== undefined ? String(${valueVar}) : "")`;
}

/**
 * Narrows a dynamic `bodyFields` / `payloadBody` lookup (`string | number | boolean | null | undefined`)
 * to the target store action's expected scalar/item/array type so strict TS checks (e.g. TS2345 on `null`)
 * never reject local-state or form-payload mutations.
 */
function renderNarrowedPayloadStoreCall(
  rawExpr: string,
  storeHookName: string,
  storeActionName: string,
  targetFieldType: string | undefined,
  targetFieldName: string | undefined,
): string {
  const isArrayTarget = isArrayTargetField(targetFieldType, targetFieldName, storeActionName);
  const isNumberTarget = isNumberTargetField(targetFieldType, targetFieldName);
  const isBooleanTarget = isBooleanTargetField(targetFieldType, targetFieldName, storeActionName);
  const isObjectTarget = isObjectTargetField(targetFieldType, targetFieldName);

  let coercedArg: string;
  if (isNumberTarget) {
    coercedArg = `typeof _storeVal === "number" ? _storeVal : (Number(_storeVal) || 0)`;
  } else if (isBooleanTarget) {
    coercedArg = `typeof _storeVal === "boolean" ? _storeVal : Boolean(_storeVal)`;
  } else if (isObjectTarget) {
    coercedArg = `typeof _storeVal === "object" && _storeVal !== null ? _storeVal : {}`;
  } else if (isArrayTarget) {
    const itemBase = (targetFieldType || "").replace(/\[\]$/, "").trim().toLowerCase();
    const isNumItem = ["number", "int", "integer", "float", "double"].includes(itemBase);
    const isBoolItem = ["boolean", "bool"].includes(itemBase);
    const itemExpr = isNumItem
      ? `typeof _storeVal === "number" ? _storeVal : (Number(_storeVal) || 0)`
      : isBoolItem
        ? `typeof _storeVal === "boolean" ? _storeVal : Boolean(_storeVal)`
        : `typeof _storeVal === "string" ? _storeVal : (_storeVal !== null && _storeVal !== undefined ? String(_storeVal) : "")`;
    coercedArg = isSingleItemCollectionAction(storeActionName)
      ? itemExpr
      : `_storeVal !== null && _storeVal !== undefined ? [${itemExpr}] : []`;
  } else {
    coercedArg = `typeof _storeVal === "string" ? _storeVal : (_storeVal !== null && _storeVal !== undefined ? String(_storeVal) : "")`;
  }

  return (
    `      {\n` +
    `        const _storeVal = ${rawExpr};\n` +
    `        ${storeHookName}.getState().${storeActionName}(${coercedArg});\n` +
    `      }\n`
  );
}

/**
 * Generates pre-trigger and post-trigger Zustand store update statements,
 * guaranteeing that `resData` is only referenced when declared in scope.
 */
export function generateStoreUpdatesCode({
  bindings,
  hasApiUrl,
  lastTransformerOutputVar,
  payloadVar,
  hasPayload = false,
  actionSteps,
  stepResponseVarMap,
  endpoint,
}: {
  bindings: StoreActionBinding[];
  hasApiUrl: boolean;
  lastTransformerOutputVar?: string;
  payloadVar?: string;
  hasPayload?: boolean;
  actionSteps?: FrontendActionStepDraft[];
  stepResponseVarMap?: Map<string, string>;
  endpoint?: Endpoint;
}): { preTrigger: string; postTrigger: string } {
  let preTrigger = "";
  let postTrigger = "";
  const responseVar = hasApiUrl ? "resData" : lastTransformerOutputVar;

  for (const b of bindings) {
    if (!b.storeName?.trim()) continue;
    const storeHookName = toStoreHookName(b.storeName);
    const storeActionName = resolveStoreActionMethodName(b);

    const matchedPayloadStep = Array.isArray(actionSteps)
      ? actionSteps.find(
          (s) =>
            s.type === "state_mutation" &&
            Array.isArray(s.statePayloadBindings) &&
            s.statePayloadBindings.length > 0 &&
            ((b.targetFieldId && s.stateTargetFieldId === b.targetFieldId) ||
              (b.targetFieldName && s.stateKey === b.targetFieldName) ||
              s.id === b.actionId ||
              (b.id && b.id.endsWith(`-${s.id}`))),
        )
      : undefined;

    if (matchedPayloadStep && Array.isArray(matchedPayloadStep.statePayloadBindings)) {
      const apiStep = Array.isArray(actionSteps)
        ? actionSteps.find((s) => s.type === "api_call")
        : undefined;
      const usesPrevResponse = matchedPayloadStep.statePayloadBindings.some(
        (pb) => pb.source?.kind === "prev_response",
      );
      const isPostTrigger =
        usesPrevResponse ||
        Boolean(apiStep && matchedPayloadStep.order > apiStep.order);

      const stepOutputMap = new Map<string, string>();
      if (stepResponseVarMap) {
        stepResponseVarMap.forEach((varName, sId) => stepOutputMap.set(sId, varName));
      }
      if (hasApiUrl && apiStep?.id && !stepOutputMap.has(apiStep.id)) {
        stepOutputMap.set(apiStep.id, "resData");
      }

      const sourceCtx = {
        stepOutputMap,
        hasTriggerResult: Boolean(responseVar),
        payloadVar: payloadVar && payloadVar !== "undefined" ? payloadVar : "bodyFields",
        resDataVar: responseVar,
      };
      const entries = matchedPayloadStep.statePayloadBindings
        .filter((pb) => pb.argName?.trim() && pb.source)
        .map((pb) => {
          const valExpr = resolveFieldSourceExpression(pb.source, sourceCtx);
          return `${pb.argName.trim()}: ${valExpr}`;
        });
      if (entries.length > 0) {
        const stmt = `${storeHookName}.getState().${storeActionName}({ ${entries.join(", ")} });\n`;
        if (isPostTrigger) {
          if (responseVar) {
            postTrigger += `  if (${responseVar}) {\n    ${stmt.trim()}\n  }\n`;
          } else {
            postTrigger += `  ${stmt}`;
          }
        } else {
          preTrigger += `      ${stmt}`;
        }
        continue;
      }
    }

    const isResetWithoutSource =
      !b.updateSource &&
      !b.valuePath &&
      !b.customValue &&
      (b.actionType === "reset" ||
        storeActionName === "reset" ||
        storeActionName.startsWith("reset"));

    const src = isResetWithoutSource
      ? "direct"
      : b.updateSource === "response_property" || hasApiUrl || lastTransformerOutputVar
      ? b.updateSource || "response"
      : b.updateSource === "static"
      ? "static"
      : b.updateSource === "payload" && (hasPayload || !payloadVar)
      ? "payload"
      : hasPayload
      ? "payload"
      : "direct";

    const vPath = b.valuePath?.trim();
    const cVal = b.customValue?.trim();

    if (src === "payload" && payloadVar) {
      if (
        storeActionName === "populate" &&
        b.parameterMappings &&
        Object.keys(b.parameterMappings).length > 0
      ) {
        const mappedEntries = Object.entries(b.parameterMappings)
          .filter(([, path]) => path && path.trim())
          .map(([fieldName, path]) => `${fieldName}: ${buildDotAccessChain(path, payloadVar)}`);
        preTrigger += `      ${storeHookName}.getState().populate({ ${mappedEntries.join(", ")} });\n`;
        continue;
      }
      if (
        b.actionType === "custom" &&
        b.parameterMappings &&
        Object.keys(b.parameterMappings).length > 0
      ) {
        const paramArgs = Object.values(b.parameterMappings).map((path) =>
          path && path.trim() ? buildDotAccessChain(path, payloadVar) : "undefined",
        );
        preTrigger += `      ${storeHookName}.getState().${storeActionName}(${paramArgs.join(", ")});\n`;
        continue;
      }
      if (vPath) {
        const stateVarSteps = Array.isArray(actionSteps)
          ? actionSteps.filter(
              (s) => s.type === "state_mutation" && s.stateValueSource?.kind === "state_var",
            )
          : [];
        const matchedPayloadSrcStep =
          stateVarSteps.find(
            (s) => s.id === b.actionId || (b.id && b.id.endsWith(`-${s.id}`)),
          ) ||
          stateVarSteps.find(
            (s) =>
              (b.targetFieldId && s.stateTargetFieldId === b.targetFieldId) ||
              (b.targetFieldName && s.stateKey === b.targetFieldName),
          );
        if (matchedPayloadSrcStep?.stateValueSource?.kind === "state_var") {
          const srcExpr = resolveFieldSourceExpression(matchedPayloadSrcStep.stateValueSource, {
            stepOutputMap: new Map(),
            hasTriggerResult: false,
            payloadVar: "bodyFields",
          });
          if (matchedPayloadSrcStep.stateValueSource.storeName) {
            preTrigger += `      ${storeHookName}.getState().${storeActionName}(${srcExpr});\n`;
          } else {
            preTrigger += renderNarrowedPayloadStoreCall(
              srcExpr,
              storeHookName,
              storeActionName,
              b.targetFieldType,
              b.targetFieldName,
            );
          }
          continue;
        }
        preTrigger += renderNarrowedPayloadStoreCall(
          buildDotAccessChain(vPath, payloadVar),
          storeHookName,
          storeActionName,
          b.targetFieldType,
          b.targetFieldName,
        );
        continue;
      }
      preTrigger += `      ${storeHookName}.getState().${storeActionName}(${payloadVar});\n`;
      continue;
    }

    if (src === "static") {
      let parsed = "undefined";
      if (cVal) {
        try {
          JSON.parse(cVal);
          parsed = cVal;
        } catch {
          parsed = JSON.stringify(cVal);
        }
      }
      preTrigger += `      ${storeHookName}.getState().${storeActionName}(${parsed});\n`;
      continue;
    }

    if (src === "direct") {
      preTrigger += `      ${storeHookName}.getState().${storeActionName}();\n`;
      continue;
    }

    // Response-backed updates require an in-scope response variable (`resData` or transformer output)
    if (!responseVar) {
      continue;
    }

    if (src === "response_property" && vPath) {
      let targetResponseVar = responseVar;
      if (stepResponseVarMap && stepResponseVarMap.size > 0 && Array.isArray(actionSteps)) {
        const matchedStep = actionSteps.find(
          (s) =>
            s.type === "state_mutation" &&
            s.stateValueSource?.kind === "prev_response" &&
            s.stateValueSource.stepId &&
            stepResponseVarMap.has(s.stateValueSource.stepId) &&
            ((b.targetFieldId && s.stateTargetFieldId === b.targetFieldId) ||
              (b.targetFieldName && s.stateKey === b.targetFieldName) ||
              s.id === b.actionId ||
              (b.id && b.id.endsWith(`-${s.id}`))),
        );
        if (matchedStep?.stateValueSource?.kind === "prev_response" && matchedStep.stateValueSource.stepId) {
          const mappedVar = stepResponseVarMap.get(matchedStep.stateValueSource.stepId);
          if (mappedVar) {
            targetResponseVar = mappedVar;
          }
        }
      }
      const chain = vPath
        .split(".")
        .filter(Boolean)
        .map((k) => `?.[${JSON.stringify(k)}]`)
        .join("");
      const extractionExpr = `${targetResponseVar}${chain}`;
      const knownScalarSource = isKnownScalarExtractedSource(
        b,
        vPath,
        actionSteps,
        endpoint,
        hasApiUrl,
      );
      const passedExpr = formatTypedValueExpr(
        "extracted",
        b.targetFieldType,
        b.targetFieldName,
        storeActionName,
        true,
        knownScalarSource,
      );

      if (isArrayTargetField(b.targetFieldType, b.targetFieldName, storeActionName) && isSingleItemCollectionAction(storeActionName)) {
        postTrigger += `  if (${targetResponseVar}) {\n    const extracted = ${extractionExpr};\n    if (extracted !== null && extracted !== undefined) {\n      ${storeHookName}.getState().${storeActionName}(extracted);\n    }\n  }\n`;
      } else {
        postTrigger += `  if (${targetResponseVar}) {\n    const extracted = ${extractionExpr};\n    ${storeHookName}.getState().${storeActionName}(${passedExpr});\n  }\n`;
      }
      continue;
    }

    if (
      storeActionName === "populate" &&
      b.parameterMappings &&
      Object.keys(b.parameterMappings).length > 0
    ) {
      const mappedEntries = Object.entries(b.parameterMappings)
        .filter(([, path]) => path && path.trim())
        .map(([fieldName, path]) => `${fieldName}: ${buildDotAccessChain(path, responseVar)}`);
      if (mappedEntries.length > 0) {
        postTrigger += `  if (${responseVar}) {\n    ${storeHookName}.getState().populate({ ${mappedEntries.join(", ")} });\n  }\n`;
        continue;
      }
    }

    if (
      b.actionType === "custom" &&
      b.parameterMappings &&
      Object.keys(b.parameterMappings).length > 0
    ) {
      const paramArgs = Object.values(b.parameterMappings).map((path) =>
        path && path.trim() ? buildDotAccessChain(path, responseVar) : "undefined",
      );
      postTrigger += `  if (${responseVar}) {\n    ${storeHookName}.getState().${storeActionName}(${paramArgs.join(", ")});\n  }\n`;
      continue;
    }

    const passedExpr = formatTypedValueExpr(
      responseVar,
      b.targetFieldType,
      b.targetFieldName,
      storeActionName,
      false,
    );
    postTrigger += `  if (${responseVar}) {\n    ${storeHookName}.getState().${storeActionName}(${passedExpr});\n  }\n`;
  }

  return { preTrigger, postTrigger };
}

/**
 * Emits sequential `executeApiAction` calls for additional `api_call` steps
 * beyond the primary endpoint on an action, using each step's canonical
 * `@workspace/types` response type and registering its output variable.
 */
export function renderSecondaryApiCallsCode({
  secondaryApiCalls,
  componentName,
  eventName,
  eventType,
  stepOutputMap,
  hasPrimaryApiUrl,
  hasPrimaryPathParams = false,
  payloadVar = "bodyFields",
  indent = "  ",
}: {
  secondaryApiCalls?: SecondaryApiCallMeta[];
  componentName: string;
  eventName: string;
  eventType: string;
  stepOutputMap: Map<string, string>;
  hasPrimaryApiUrl: boolean;
  hasPrimaryPathParams?: boolean;
  payloadVar?: string;
  indent?: string;
}): {
  code: string;
  typeImportLines: string[];
  fallbackTypeDecls: string[];
  storeNames: string[];
  stepResponseVarMap: Map<string, string>;
  needsUseParams: boolean;
  needsUseSearchParams: boolean;
} {
  const stepResponseVarMap = new Map<string, string>();
  const importedTypes = new Set<string>();
  const fallbackTypeDecls: string[] = [];
  const storeNames = new Set<string>();
  let needsUseParams = false;
  let needsUseSearchParams = false;

  if (!secondaryApiCalls || secondaryApiCalls.length === 0) {
    return {
      code: "",
      typeImportLines: [],
      fallbackTypeDecls,
      storeNames: [],
      stepResponseVarMap,
      needsUseParams,
      needsUseSearchParams,
    };
  }

  let code = "";
  secondaryApiCalls.forEach((sec, idx) => {
    const suffix = idx + 2;
    const resultVar = `result${suffix}`;
    const resDataVar = `resData${suffix}`;
    const urlVar = `resolvedUrl${suffix}`;
    const pathVar = `pathParams${suffix}`;
    const queryVar = `queryParams${suffix}`;
    const headersVar = `customHeaders${suffix}`;
    const bodyVar = `payloadBody${suffix}`;

    const secBindings = resolveApiRequestBindings(sec.step, stepOutputMap, {
      hasTriggerResult: hasPrimaryApiUrl,
      resDataVar: hasPrimaryApiUrl ? "resData" : undefined,
      payloadVar,
    });
    secBindings.storeNames.forEach((s) => storeNames.add(s));
    if (secBindings.needsUseParams) needsUseParams = true;
    if (secBindings.needsUseSearchParams) needsUseSearchParams = true;

    const urlInfo = resolveBaseUrlInfo(sec.url, sec.serviceName);
    let responseType: string;
    if (sec.responseTypeName) {
      responseType = sec.responseTypeName;
      importedTypes.add(sec.responseTypeName);
    } else {
      const fbName = `${componentName}Step${suffix}`;
      fallbackTypeDecls.push(buildFallbackResponseTypeDecl(fbName));
      responseType = `${fbName}FallbackResponse`;
    }

    const rewriteTarget = (line: string) =>
      line
        .replace(/pathParams\[/g, `${pathVar}[`)
        .replace(/queryParams\[/g, `${queryVar}[`)
        .replace(/customHeaders\[/g, `${headersVar}[`)
        .replace(/payloadBody\[/g, `${bodyVar}[`);

    if (secBindings.hasPathBindings) {
      code += `${indent}const ${pathVar}: Record<string, string> = ${hasPrimaryPathParams ? "{ ...pathParams }" : "{}"};\n`;
      secBindings.pathAssignments.forEach((a) => {
        code += `${indent}${rewriteTarget(a)}\n`;
      });
    }
    if (secBindings.hasQueryBindings) {
      code += `${indent}const ${queryVar}: Record<string, string> = {};\n`;
      secBindings.queryAssignments.forEach((a) => {
        code += `${indent}${rewriteTarget(a)}\n`;
      });
    }
    if (secBindings.hasHeaderBindings) {
      code += `${indent}const ${headersVar}: Record<string, string> = {};\n`;
      secBindings.headerAssignments.forEach((a) => {
        code += `${indent}${rewriteTarget(a)}\n`;
      });
    }
    if (secBindings.hasBodyBindings) {
      code += `${indent}const ${bodyVar}: Record<string, string | number | boolean | null | undefined> = {};\n`;
      secBindings.bodyAssignments.forEach((a) => {
        code += `${indent}${rewriteTarget(a)}\n`;
      });
    }

    const originExpr = urlInfo.hasBaseUrl
      ? `(process.env.${urlInfo.publicEnvVarName} || process.env.${urlInfo.envVarName} || _matchOrigin${suffix}[1] || "").replace(/\\/$/, "")`
      : `_matchOrigin${suffix}[1] || ""`;
    code += `${indent}let ${urlVar} = ${JSON.stringify(sec.url)};\n`;
    code += `${indent}const _matchOrigin${suffix} = ${urlVar}.match(/^([a-zA-Z]+:\\/\\/[^/]+)(.*)$/);\n`;
    code += `${indent}if (_matchOrigin${suffix}) {\n`;
    code += `${indent}  let _rest${suffix} = _matchOrigin${suffix}[2] || "";\n`;
    if (secBindings.hasPathBindings) {
      code += `${indent}  Object.entries(${pathVar}).forEach(([key, val]) => {\n`;
      code += `${indent}    if (val !== undefined && val !== "") {\n`;
      code += `${indent}      _rest${suffix} = _rest${suffix}.replace(new RegExp(":" + key + "\\\\b|\\\\{" + key + "\\\\}", "g"), encodeURIComponent(String(val)));\n`;
      code += `${indent}    }\n`;
      code += `${indent}  });\n`;
    }
    code += `${indent}  ${urlVar} = (${originExpr}) + _rest${suffix};\n`;
    code += `${indent}}\n`;

    code += `${indent}const ${resultVar} = await executeApiAction<${responseType}>({\n`;
    code += `${indent}  eventName: ${JSON.stringify(eventName)},\n`;
    code += `${indent}  eventType: ${JSON.stringify(eventType)},\n`;
    code += `${indent}  url: ${urlVar},\n`;
    code += `${indent}  method: ${JSON.stringify(sec.method.toUpperCase())},\n`;
    code += `${indent}  requireAuth: ${Boolean(sec.requireAuth)},\n`;
    code += `${indent}  customHeaders: ${secBindings.hasHeaderBindings ? `Object.keys(${headersVar}).length > 0 ? ${headersVar} : undefined` : "undefined"},\n`;
    code += `${indent}  queryParams: ${secBindings.hasQueryBindings ? `Object.keys(${queryVar}).length > 0 ? ${queryVar} : undefined` : "undefined"},\n`;
    code += `${indent}  requestBody: ${secBindings.hasBodyBindings ? bodyVar : "undefined"},\n`;
    code += `${indent}});\n`;
    code += `${indent}const ${resDataVar} = ${resultVar}.data;\n`;

    stepOutputMap.set(sec.stepId, resDataVar);
    if (sec.stepName) stepOutputMap.set(sec.stepName, resDataVar);
    stepResponseVarMap.set(sec.stepId, resDataVar);
  });

  const typeImportLines =
    importedTypes.size > 0
      ? [`import type { ${Array.from(importedTypes).sort().join(", ")} } from "@workspace/types";`]
      : [];

  return {
    code,
    typeImportLines,
    fallbackTypeDecls,
    storeNames: Array.from(storeNames),
    stepResponseVarMap,
    needsUseParams,
    needsUseSearchParams,
  };
}

/**
 * Generates concrete recursive JSON response types when an action calls an API URL
 * without a linked `@workspace/types` endpoint response type, avoiding `any`/`unknown`.
 */
export function buildFallbackResponseTypeDecl(componentName: string): string {
  return `export type ${componentName}FallbackValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | ${componentName}FallbackResponse
  | ${componentName}FallbackValue[];

export interface ${componentName}FallbackResponse {
  [key: string]: ${componentName}FallbackValue;
}

`;
}
