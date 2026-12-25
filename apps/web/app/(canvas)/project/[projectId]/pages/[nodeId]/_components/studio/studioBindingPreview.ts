import {
  SectionComponentBinding,
  StudioBindingSource,
  StudioComponentNode,
  resolveNodeBinding,
} from "@workspace/canvas";
import type { StudioPreviewRuntimeContextValue } from "./bricks/brickRendererTypes";
import {
  evaluatePreviewExpression,
  readNestedFieldPath,
} from "./workspace/studioPreviewExecutor";

export interface PreviewBindingValue {
  text: string;
  isBound: boolean;
  staticValue?: string | number | boolean | string[];
  rawValue?: unknown;
  badgeToken?: string;
}

export function formatBindingToken(binding: StudioBindingSource): string {
  switch (binding.kind) {
    case "static":
      return Array.isArray(binding.value)
        ? binding.value.join(", ")
        : String(binding.value ?? "");
    case "state": {
      const base = binding.storeName
        ? `${binding.storeName}.${binding.stateName}`
        : binding.stateName;
      return `{${binding.fieldPath ? `${base}.${binding.fieldPath}` : base}}`;
    }
    case "loopItem": {
      if (binding.useIndex) return `{${binding.itemAlias}Idx}`;
      return `{${binding.fieldPath ? `${binding.itemAlias}.${binding.fieldPath}` : binding.itemAlias}}`;
    }
    case "route":
      return `{${binding.source === "query" ? "query" : "params"}.${binding.key}}`;
    case "expression":
      return `{${binding.expr}}`;
  }
}

export function resolvePreviewBinding(
  binding: StudioComponentNode | SectionComponentBinding,
  propKey: string,
  fallbackText: string = "",
  runtime?: StudioPreviewRuntimeContextValue | null,
): PreviewBindingValue {
  const pseudoNode =
    "nodeType" in binding
      ? binding
      : ({
          ...binding,
          nodeType: "component",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
        } as StudioComponentNode);

  const resolved = resolveNodeBinding(pseudoNode, propKey);
  if (!resolved) {
    return { text: fallbackText, isBound: false };
  }
  if (resolved.kind === "static") {
    const str = Array.isArray(resolved.value)
      ? resolved.value.join(", ")
      : String(resolved.value ?? fallbackText);
    return {
      text: str || fallbackText,
      isBound: false,
      staticValue: resolved.value,
      rawValue: resolved.value,
    };
  }

  if (runtime?.devicePreview) {
    if (resolved.kind === "state" && resolved.stateName) {
      const baseVal = runtime.getStateValue(resolved.stateName, resolved.storeName);
      const val = resolved.fieldPath
        ? readNestedFieldPath(baseVal, resolved.fieldPath)
        : baseVal;
      if (val !== undefined) {
        const text =
          val === null
            ? ""
            : typeof val === "object"
              ? JSON.stringify(val)
              : String(val);
        return {
          text,
          isBound: true,
          rawValue: val,
        };
      }
      return { text: "", isBound: true, rawValue: undefined };
    }
    if (resolved.kind === "loopItem") {
      const alias = resolved.itemAlias || "item";
      const loopEntry = runtime.loopScope?.[alias];
      if (loopEntry) {
        const val = resolved.useIndex
          ? loopEntry.index
          : resolved.fieldPath
            ? readNestedFieldPath(loopEntry.item, resolved.fieldPath)
            : loopEntry.item;
        if (val !== undefined) {
          const text =
            val === null
              ? ""
              : typeof val === "object"
                ? JSON.stringify(val)
                : String(val);
          return {
            text,
            isBound: true,
            rawValue: val,
          };
        }
        return { text: "", isBound: true, rawValue: undefined };
      }
    }
    if (resolved.kind === "expression" && resolved.expr) {
      const val = evaluatePreviewExpression(resolved.expr, runtime.stateValues);
      if (val !== undefined) {
        return {
          text: val === null ? "" : String(val),
          isBound: true,
          rawValue: val,
        };
      }
    }
    if (resolved.kind === "route") {
      const val = runtime.getStateValue(resolved.key);
      if (val !== undefined) {
        return { text: String(val), isBound: true, rawValue: val };
      }
    }
  }

  const token = formatBindingToken(resolved);
  return {
    text: token,
    isBound: true,
    badgeToken: token,
  };
}

export function resolvePreviewBool(
  binding: StudioComponentNode | SectionComponentBinding,
  propKey: string,
  fallback: boolean,
  runtime?: StudioPreviewRuntimeContextValue | null,
): boolean {
  const prev = resolvePreviewBinding(binding, propKey, "", runtime);
  if (runtime?.devicePreview && prev.isBound && prev.rawValue !== undefined) {
    return Boolean(prev.rawValue);
  }
  if (!prev.isBound && typeof prev.staticValue === "boolean") {
    return prev.staticValue;
  }
  return fallback;
}

export function resolvePreviewNum(
  binding: StudioComponentNode | SectionComponentBinding,
  propKey: string,
  fallback: number,
  runtime?: StudioPreviewRuntimeContextValue | null,
): number {
  const prev = resolvePreviewBinding(binding, propKey, "", runtime);
  if (runtime?.devicePreview && prev.isBound && prev.rawValue !== undefined) {
    const n = Number(prev.rawValue);
    if (Number.isFinite(n)) return n;
  }
  if (!prev.isBound && prev.staticValue !== undefined) {
    const n = Number(prev.staticValue);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}
