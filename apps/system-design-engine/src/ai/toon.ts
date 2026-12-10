/**
 * Lightweight Token-Oriented Object Notation (TOON) encoder for lossless,
 * token-efficient serialization of structured canvas state into LLM context.
 */

const UNQUOTED_KEY_RE = /^[A-Za-z_][A-Za-z0-9_.]*$/;
const NUMERIC_STRING_RE = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isPrimitive(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  );
}

function escapeString(str: string): string {
  return str
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");
}

function formatString(str: string): string {
  if (str.length === 0) return '""';
  if (str !== str.trim()) return `"${escapeString(str)}"`;
  if (str === "true" || str === "false" || str === "null") {
    return `"${str}"`;
  }
  if (NUMERIC_STRING_RE.test(str)) {
    return `"${str}"`;
  }
  if (str.startsWith("-")) {
    return `"${escapeString(str)}"`;
  }
  if (/[:,"\\[\]{}\n\r\t]/.test(str)) {
    return `"${escapeString(str)}"`;
  }
  return str;
}

function formatKey(key: string): string {
  return UNQUOTED_KEY_RE.test(key) ? key : `"${escapeString(key)}"`;
}

function formatPrimitive(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "null";
    return Object.is(value, -0) ? "0" : String(value);
  }
  if (typeof value === "string") return formatString(value);
  return formatString(String(value));
}

function normalizeValue(value: unknown): unknown {
  if (value === undefined || typeof value === "function" || typeof value === "symbol") {
    return undefined;
  }
  if (value === null || typeof value === "boolean" || typeof value === "number" || typeof value === "string") {
    return value;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => {
      const normalized = normalizeValue(item);
      return normalized === undefined ? null : normalized;
    });
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const normalized = normalizeValue(v);
      if (normalized !== undefined) {
        out[k] = normalized;
      }
    }
    return out;
  }
  return String(value);
}

function getTabularKeys(arr: unknown[]): string[] | null {
  if (arr.length === 0) return null;
  let expectedKeys: string[] | null = null;
  for (const item of arr) {
    if (!isPlainObject(item)) return null;
    const keys = Object.keys(item);
    if (keys.length === 0) return null;
    for (const k of keys) {
      if (!isPrimitive(item[k])) return null;
    }
    if (!expectedKeys) {
      expectedKeys = keys;
    } else {
      if (keys.length !== expectedKeys.length) return null;
      for (let i = 0; i < keys.length; i++) {
        if (keys[i] !== expectedKeys[i]) return null;
      }
    }
  }
  return expectedKeys;
}

function encodeObjectEntries(
  obj: Record<string, unknown>,
  depth: number,
  lines: string[],
): void {
  const indent = "  ".repeat(depth);
  for (const [key, val] of Object.entries(obj)) {
    const k = formatKey(key);
    if (isPrimitive(val)) {
      lines.push(`${indent}${k}: ${formatPrimitive(val)}`);
    } else if (Array.isArray(val)) {
      encodeArrayProperty(k, val, depth, lines);
    } else if (isPlainObject(val)) {
      const entries = Object.entries(val);
      if (entries.length === 0) {
        lines.push(`${indent}${k}: {}`);
      } else {
        lines.push(`${indent}${k}:`);
        encodeObjectEntries(val, depth + 1, lines);
      }
    }
  }
}

function encodeArrayProperty(
  formattedKey: string,
  arr: unknown[],
  depth: number,
  lines: string[],
): void {
  const indent = "  ".repeat(depth);
  const childIndent = "  ".repeat(depth + 1);

  if (arr.length === 0) {
    lines.push(`${indent}${formattedKey}[0]:`);
    return;
  }

  if (arr.every(isPrimitive)) {
    lines.push(`${indent}${formattedKey}[${arr.length}]: ${arr.map(formatPrimitive).join(",")}`);
    return;
  }

  const tabularKeys = getTabularKeys(arr);
  if (tabularKeys) {
    const headerKeys = tabularKeys.map(formatKey).join(",");
    lines.push(`${indent}${formattedKey}[${arr.length}]{${headerKeys}}:`);
    for (const row of arr as Array<Record<string, unknown>>) {
      const rowVals = tabularKeys.map((k) => formatPrimitive(row[k])).join(",");
      lines.push(`${childIndent}${rowVals}`);
    }
    return;
  }

  lines.push(`${indent}${formattedKey}[${arr.length}]:`);
  for (const item of arr) {
    if (isPrimitive(item)) {
      lines.push(`${childIndent}- ${formatPrimitive(item)}`);
    } else if (Array.isArray(item)) {
      if (item.length === 0) {
        lines.push(`${childIndent}- [0]:`);
      } else if (item.every(isPrimitive)) {
        lines.push(`${childIndent}- [${item.length}]: ${item.map(formatPrimitive).join(",")}`);
      } else {
        lines.push(`${childIndent}- [${item.length}]:`);
        for (const sub of item) {
          if (isPrimitive(sub)) {
            lines.push(`${"  ".repeat(depth + 2)}- ${formatPrimitive(sub)}`);
          } else if (isPlainObject(sub)) {
            encodeListObjectItem(sub, depth + 2, lines);
          }
        }
      }
    } else if (isPlainObject(item)) {
      encodeListObjectItem(item, depth + 1, lines);
    }
  }
}

function encodeListObjectItem(
  obj: Record<string, unknown>,
  depth: number,
  lines: string[],
): void {
  const indent = "  ".repeat(depth);
  const entries = Object.entries(obj);
  if (entries.length === 0) {
    lines.push(`${indent}- {}`);
    return;
  }
  const [firstKey, firstVal] = entries[0]!;
  const fk = formatKey(firstKey);
  if (isPrimitive(firstVal)) {
    lines.push(`${indent}- ${fk}: ${formatPrimitive(firstVal)}`);
  } else if (Array.isArray(firstVal)) {
    encodeArrayProperty(`- ${fk}`, firstVal, depth, lines);
  } else if (isPlainObject(firstVal)) {
    const subEntries = Object.entries(firstVal);
    if (subEntries.length === 0) {
      lines.push(`${indent}- ${fk}: {}`);
    } else {
      lines.push(`${indent}- ${fk}:`);
      encodeObjectEntries(firstVal, depth + 2, lines);
    }
  }

  if (entries.length > 1) {
    const restObj: Record<string, unknown> = {};
    for (let i = 1; i < entries.length; i++) {
      const [k, v] = entries[i]!;
      restObj[k] = v;
    }
    encodeObjectEntries(restObj, depth + 1, lines);
  }
}

/**
 * Encodes an arbitrary JSON-compatible value into Token-Oriented Object Notation (TOON).
 */
export function encodeToon(value: unknown): string {
  const normalized = normalizeValue(value);
  if (normalized === undefined || isPrimitive(normalized)) {
    return formatPrimitive(normalized);
  }
  const lines: string[] = [];
  if (Array.isArray(normalized)) {
    encodeArrayProperty("", normalized, 0, lines);
  } else if (isPlainObject(normalized)) {
    if (Object.keys(normalized).length === 0) return "{}";
    encodeObjectEntries(normalized, 0, lines);
  }
  return lines.join("\n");
}
