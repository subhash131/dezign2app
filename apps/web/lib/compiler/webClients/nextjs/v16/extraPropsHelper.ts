import { ComponentExtraPropBinding } from "@workspace/canvas/types";

function toCamel(str: string): string {
  const clean = str.trim();
  if (!clean) return "state";
  if (/[\s\-_]/.test(clean)) {
    const words = clean.split(/[\s\-_]+/).filter(Boolean);
    if (words.length === 0) return "state";
    return (
      words[0]!.toLowerCase() +
      words
        .slice(1)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join("")
    );
  }
  return clean.charAt(0).toLowerCase() + clean.slice(1);
}

export interface FormattedExtraProp {
  isStatic: boolean;
  literal?: string;
  expr?: string;
}

export function formatExtraPropValue(
  binding: ComponentExtraPropBinding,
  varPrefix: string = "",
): FormattedExtraProp {
  if (binding.mode === "store_var") {
    const clean = binding.value.trim().replace(/^!/, "");
    if (!clean) return { isStatic: true, literal: '""' };
    const varName = `${varPrefix}${toCamel(clean)}`;
    if (binding.valueType === "boolean") {
      const isInv = Boolean(binding.inverted || binding.value.trim().startsWith("!"));
      return { isStatic: false, expr: isInv ? `!${varName}` : `Boolean(${varName})` };
    }
    return { isStatic: false, expr: varName };
  }
  if (binding.mode === "expression") {
    return { isStatic: false, expr: binding.value.trim() || "undefined" };
  }
  if (binding.value.includes("${")) {
    const tpl = binding.value.replace(
      /\$\{([^}]+)\}/g,
      (_m, v) => "${" + varPrefix + toCamel(String(v).trim()) + "}",
    );
    return { isStatic: false, expr: `\`${tpl}\`` };
  }
  if (binding.valueType === "boolean") {
    return { isStatic: true, literal: binding.value === "false" ? "false" : "true" };
  }
  if (binding.valueType === "number") {
    const n = Number(binding.value);
    if (Number.isFinite(n) && binding.value.trim() !== "") {
      return { isStatic: true, literal: String(n) };
    }
  }
  if (binding.valueType === "json") {
    return { isStatic: false, expr: binding.value.trim() || "{}" };
  }
  return { isStatic: true, literal: JSON.stringify(binding.value ?? "") };
}

export function buildMergedClassNameAttr(
  baseClasses: string,
  customStyleClass?: string,
  extraClassProp?: ComponentExtraPropBinding,
  varPrefix: string = "",
): string {
  const staticParts = [baseClasses, customStyleClass]
    .map((s) => (s || "").trim())
    .filter(Boolean);
  if (!extraClassProp) {
    return staticParts.length > 0 ? ` className=${JSON.stringify(staticParts.join(" "))}` : "";
  }
  const resolved = formatExtraPropValue(extraClassProp, varPrefix);
  if (resolved.isStatic) {
    const rawExtra =
      resolved.literal && resolved.literal.startsWith('"')
        ? (JSON.parse(resolved.literal) as string)
        : "";
    const all = [...staticParts, rawExtra.trim()].filter(Boolean).join(" ");
    return all ? ` className=${JSON.stringify(all)}` : "";
  }
  if (staticParts.length === 0) {
    return ` className={${resolved.expr}}`;
  }
  return ` className={[${JSON.stringify(staticParts.join(" "))}, ${resolved.expr}].filter(Boolean).join(" ")}`;
}

export function buildExtraPropsAttrString(
  extraProps?: Record<string, ComponentExtraPropBinding>,
  skipKeys: Set<string> = new Set(),
  varPrefix: string = "",
): string {
  if (!extraProps) return "";
  const parts: string[] = [];
  for (const [key, binding] of Object.entries(extraProps)) {
    if (key === "className" || skipKeys.has(key)) continue;
    if (!/^[A-Za-z_:$][A-Za-z0-9_.:-]*$/.test(key)) continue;
    const resolved = formatExtraPropValue(binding, varPrefix);
    if (resolved.isStatic) {
      if (binding.valueType === "boolean") {
        parts.push(resolved.literal === "false" ? ` ${key}={false}` : ` ${key}`);
      } else if (binding.valueType === "number") {
        parts.push(` ${key}={${resolved.literal}}`);
      } else {
        parts.push(` ${key}=${resolved.literal}`);
      }
    } else {
      parts.push(` ${key}={${resolved.expr}}`);
    }
  }
  return parts.join("");
}

function findOpeningTagCloseIndex(
  jsx: string,
): { endIdx: number; isSelfClosing: boolean } | null {
  const trimmed = jsx.trimStart();
  if (!trimmed.startsWith("<") || trimmed.startsWith("<>")) return null;
  const offset = jsx.length - trimmed.length;
  let braceDepth = 0;
  let quote: '"' | "'" | "`" | null = null;
  for (let i = offset + 1; i < jsx.length; i++) {
    const ch = jsx[i]!;
    if (quote) {
      if (ch === "\\" && i + 1 < jsx.length) {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "{") {
      braceDepth++;
      continue;
    }
    if (ch === "}") {
      if (braceDepth > 0) braceDepth--;
      continue;
    }
    if (braceDepth === 0) {
      if (ch === "/" && jsx[i + 1] === ">") {
        return { endIdx: i, isSelfClosing: true };
      }
      if (ch === ">") {
        return { endIdx: i, isSelfClosing: false };
      }
    }
  }
  return null;
}

function findTopLevelPropNames(openTag: string): Set<string> {
  const names = new Set<string>();
  let braceDepth = 0;
  let quote: '"' | "'" | "`" | null = null;
  for (let i = 0; i < openTag.length; i++) {
    const ch = openTag[i]!;
    if (quote) {
      if (ch === "\\" && i + 1 < openTag.length) {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "{") {
      braceDepth++;
      continue;
    }
    if (ch === "}") {
      if (braceDepth > 0) braceDepth--;
      continue;
    }
    if (braceDepth === 0 && /\s/.test(ch)) {
      const rest = openTag.slice(i + 1);
      const match = rest.match(/^([A-Za-z_:$][A-Za-z0-9_.:-]*)(?==|\s|$)/);
      if (match?.[1]) {
        names.add(match[1]);
      }
    }
  }
  return names;
}

/**
 * Injects `extraProps` (attributes and merged `className`) onto the opening tag of a rendered JSX string
 * without duplicating already-present attributes.
 */
export function injectExtraPropsIntoRootTag(
  jsx: string,
  extraProps?: Record<string, ComponentExtraPropBinding>,
  skipKeys: Set<string> = new Set(),
  customStyleClass?: string,
  varPrefix: string = "",
): string {
  const hasExtra = Boolean(extraProps && Object.keys(extraProps).length > 0);
  const hasCustomClass = Boolean(customStyleClass?.trim());
  if (!hasExtra && !hasCustomClass) return jsx;

  const closeInfo = findOpeningTagCloseIndex(jsx);
  if (!closeInfo) return jsx;

  let openTag = jsx.slice(0, closeInfo.endIdx);
  const tail = jsx.slice(closeInfo.endIdx);
  const existingProps = findTopLevelPropNames(openTag);
  const extraClassProp = extraProps?.className;

  if (extraClassProp || hasCustomClass) {
    const staticClassMatch = openTag.match(/\sclassName="([^"]*)"/);
    if (staticClassMatch) {
      const merged = buildMergedClassNameAttr(
        staticClassMatch[1] || "",
        customStyleClass,
        extraClassProp,
        varPrefix,
      );
      openTag = openTag.replace(/\sclassName="([^"]*)"/, merged);
    } else if (!existingProps.has("className")) {
      openTag += buildMergedClassNameAttr("", customStyleClass, extraClassProp, varPrefix);
    }
  }

  const effectiveSkip = new Set(skipKeys);
  existingProps.forEach((p) => effectiveSkip.add(p));
  const extraAttrStr = buildExtraPropsAttrString(extraProps, effectiveSkip, varPrefix);

  return `${openTag}${extraAttrStr}${tail}`;
}

/**
 * Injects `extraProps` onto the first matching inner tag (e.g., `<Button ` inside a Dialog/Tooltip trigger
 * or `<Sidebar ` inside `<SidebarProvider>`) for Provider/Context-wrapped components.
 */
export function injectExtraPropsIntoSubTag(
  jsx: string,
  targetTagName: string,
  extraProps?: Record<string, ComponentExtraPropBinding>,
  skipKeys: Set<string> = new Set(),
  customStyleClass?: string,
  varPrefix: string = "",
): string {
  const hasExtra = Boolean(extraProps && Object.keys(extraProps).length > 0);
  const hasCustomClass = Boolean(customStyleClass?.trim());
  if (!hasExtra && !hasCustomClass) return jsx;

  const pattern = new RegExp(`<${targetTagName}(?=[\\s>/])`);
  const match = pattern.exec(jsx);
  if (!match) {
    return injectExtraPropsIntoRootTag(jsx, extraProps, skipKeys, customStyleClass, varPrefix);
  }
  const idx = match.index;
  const prefix = jsx.slice(0, idx);
  const injectedSubtree = injectExtraPropsIntoRootTag(
    jsx.slice(idx),
    extraProps,
    skipKeys,
    customStyleClass,
    varPrefix,
  );
  return `${prefix}${injectedSubtree}`;
}

/**
 * Injects pre-formatted JSX attributes (e.g. DOM event bindings) onto the opening tag
 * of a rendered JSX element or sub-tag, skipping any attribute name already present.
 */
export function injectRawAttrsIntoTag(
  jsx: string,
  attrs: Array<{ propName: string; attrText: string }>,
  targetTagName?: string,
): string {
  if (!attrs.length) return jsx;
  if (targetTagName) {
    const pattern = new RegExp(`<${targetTagName}(?=[\\s>/])`);
    const match = pattern.exec(jsx);
    if (match) {
      const idx = match.index;
      return `${jsx.slice(0, idx)}${injectRawAttrsIntoTag(jsx.slice(idx), attrs)}`;
    }
  }
  const closeInfo = findOpeningTagCloseIndex(jsx);
  if (!closeInfo) return jsx;
  const openTag = jsx.slice(0, closeInfo.endIdx);
  const tail = jsx.slice(closeInfo.endIdx);
  const existingProps = findTopLevelPropNames(openTag);
  const toAppend = attrs
    .filter((a) => a.propName && !existingProps.has(a.propName))
    .map((a) => ` ${a.attrText.trim()}`)
    .join("");
  if (!toAppend) return jsx;
  return `${openTag}${toAppend}${tail}`;
}
