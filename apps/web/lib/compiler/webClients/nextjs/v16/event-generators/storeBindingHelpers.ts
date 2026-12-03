import { FrontendActionStepDraft, StoreActionBinding } from "@workspace/canvas/types";
import {
  isArrayTargetField,
  isBooleanTargetField,
  isNumberTargetField,
  isObjectTargetField,
  isValidStoreActionType,
  resolveStoreActionMethodName,
} from "../storeActionResolver";

/**
 * Infers Zustand store action bindings from `state_mutation` pipeline steps
 * when explicit `storeActionBindings` were not provided.
 */
export function inferStoreBindingsFromActionSteps(
  actionSteps?: FrontendActionStepDraft[],
): StoreActionBinding[] {
  if (!Array.isArray(actionSteps)) return [];

  const bindings: StoreActionBinding[] = [];
  const mutationSteps = actionSteps.filter((s) => s.type === "state_mutation");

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

function formatTypedValueExpr(
  valueVar: string,
  targetFieldType: string | undefined,
  targetFieldName: string | undefined,
  storeActionName: string,
  extractedMode: boolean,
): string {
  const isArrayTarget = isArrayTargetField(targetFieldType, targetFieldName, storeActionName);
  const isNumberTarget = isNumberTargetField(targetFieldType, targetFieldName);
  const isBooleanTarget = isBooleanTargetField(targetFieldType, targetFieldName, storeActionName);
  const isObjectTarget = isObjectTargetField(targetFieldType, targetFieldName);

  if (isArrayTarget) {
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
    return valueVar;
  }
  return `typeof ${valueVar} === "string" ? ${valueVar} : (${valueVar} !== null && ${valueVar} !== undefined ? String(${valueVar}) : "")`;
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
}: {
  bindings: StoreActionBinding[];
  hasApiUrl: boolean;
  lastTransformerOutputVar?: string;
  payloadVar?: string;
  hasPayload?: boolean;
}): { preTrigger: string; postTrigger: string } {
  let preTrigger = "";
  let postTrigger = "";
  const responseVar = hasApiUrl ? "resData" : lastTransformerOutputVar;

  for (const b of bindings) {
    const rawStoreName = b.storeName?.replace(/Store$/i, "");
    if (!rawStoreName) continue;
    const storeHookName = `use${rawStoreName.charAt(0).toUpperCase() + rawStoreName.slice(1)}Store`;
    const storeActionName = resolveStoreActionMethodName(b);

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
        preTrigger += `      ${storeHookName}.getState().${storeActionName}(${buildDotAccessChain(vPath, payloadVar)});\n`;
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
      const chain = vPath
        .split(".")
        .filter(Boolean)
        .map((k) => `?.[${JSON.stringify(k)}]`)
        .join("");
      const extractionExpr = `${responseVar}${chain}`;
      const passedExpr = formatTypedValueExpr(
        "extracted",
        b.targetFieldType,
        b.targetFieldName,
        storeActionName,
        true,
      );

      postTrigger += `  if (${responseVar}) {\n    const extracted = ${extractionExpr};\n    ${storeHookName}.getState().${storeActionName}(${passedExpr});\n  }\n`;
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
