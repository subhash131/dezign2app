import {
  SectionComponentBinding,
  StudioBindingSource,
  StudioComponentNode,
  resolveNodeBinding,
} from "@workspace/canvas";

export interface PreviewBindingValue {
  text: string;
  isBound: boolean;
  staticValue?: string | number | boolean | string[];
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
    };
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
): boolean {
  const prev = resolvePreviewBinding(binding, propKey);
  if (!prev.isBound && typeof prev.staticValue === "boolean") {
    return prev.staticValue;
  }
  return fallback;
}

export function resolvePreviewNum(
  binding: StudioComponentNode | SectionComponentBinding,
  propKey: string,
  fallback: number,
): number {
  const prev = resolvePreviewBinding(binding, propKey);
  if (!prev.isBound && prev.staticValue !== undefined) {
    const n = Number(prev.staticValue);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}
