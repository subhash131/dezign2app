/**
 * Pure naming, identifier, and slug utilities shared across @workspace/canvas,
 * apps/web, and apps/system-design-engine.
 */

export function generateCanvasId(prefix = "id"): string {
  if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.randomUUID === "function") {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function toSqlIdentifier(str: string, fallback = "item"): string {
  if (!str) return fallback;
  const clean = str
    .replace(/[^a-zA-Z0-9_]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^[^a-zA-Z_]+/, "");
  return clean || fallback;
}

export function toVarName(str: string): string {
  const safe = toSqlIdentifier(str, "item");
  const hasLeadingUnderscore = safe.startsWith("_");
  const core = hasLeadingUnderscore ? safe.slice(1) : safe;
  const camel = core.replace(/_([a-z0-9])/gi, (_: string, char: string) => char.toUpperCase());
  if (!camel) return hasLeadingUnderscore ? "_item" : "item";
  const result = camel.charAt(0).toLowerCase() + camel.slice(1);
  return hasLeadingUnderscore ? `_${result}` : result;
}

export function toPascalCase(str: string): string {
  if (!str) return "Item";
  const snake = str.replace(/([a-z0-9])([A-Z])/g, "$1_$2");
  const safe = toSqlIdentifier(snake, "Item");
  const hasLeadingUnderscore = safe.startsWith("_");
  const core = hasLeadingUnderscore ? safe.slice(1) : safe;
  const camel = core.replace(/_([a-z0-9])/gi, (_: string, char: string) => char.toUpperCase());
  if (!camel) return hasLeadingUnderscore ? "_Item" : "Item";
  const result = camel.charAt(0).toUpperCase() + camel.slice(1);
  return hasLeadingUnderscore ? `_${result}` : result;
}

export function toTableName(str: string): string {
  if (!str) return "table";
  const trimmed = str.trim();
  if (!trimmed) return "table";
  const snake = trimmed.replace(/([a-z0-9])([A-Z])/g, "$1_$2");
  return toSqlIdentifier(snake.toLowerCase(), "table");
}

export function toEnvVarName(str: string): string {
  if (!str) return "SERVICE";
  const clean = str.replace(/[^a-zA-Z0-9]/g, "_").replace(/([a-z])([A-Z])/g, "$1_$2");
  const env = clean.replace(/_+/g, "_").replace(/^_+|_+$/g, "").toUpperCase();
  return env || "SERVICE";
}

export function toServiceBaseUrlEnvName(serviceName: string): {
  envVarName: string;
  publicEnvVarName: string;
} {
  const raw = toEnvVarName(serviceName || "SERVICE");
  const prefix = raw.endsWith("_SERVICE") ? raw : `${raw}_SERVICE`;
  return {
    envVarName: `${prefix}_BASE_URL`,
    publicEnvVarName: `NEXT_PUBLIC_${prefix}_BASE_URL`,
  };
}

export function toFolderName(label: string): string {
  if (!label || typeof label !== "string") return "item";
  return (
    label
      .trim()
      .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
      .replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
      .replace(/[\s_]+/g, "-")
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "")
      .replace(/^-+|-+$/g, "") || "item"
  );
}

/**
 * Generates a deterministic TypeScript helper function name for a WebSocketNode emitter.
 * E.g. "chat.message" -> "emitChatMessage", "room.join" -> "emitRoomJoin".
 */
export function getWebSocketEmitterFunctionName(
  emitterName?: string,
  kind: "server" | "client" = "server",
): string {
  const clean = (emitterName || "").trim();
  if (!clean) {
    return kind === "client" ? "emitClientMessage" : "emitMessage";
  }
  const pascal = toPascalCase(clean);
  if (pascal.toLowerCase().startsWith("emit")) {
    return pascal.charAt(0).toLowerCase() + pascal.slice(1);
  }
  return `emit${pascal}`;
}

/**
 * Normalizes a WebSocket event name to dot notation (e.g. "room join" -> "room.join").
 * Collapses whitespace into dots, deduplicates consecutive dots, and trims leading/trailing dots.
 */
export function formatWebSocketEventName(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ".")
    .replace(/\.{2,}/g, ".")
    .replace(/^\.+|\.+$/g, "");
}
