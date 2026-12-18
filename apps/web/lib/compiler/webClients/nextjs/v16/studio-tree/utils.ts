import { MotionPreset, VisibilityRule } from "@workspace/canvas";
import { toEnvVarName, toServiceBaseUrlEnvName } from "@/lib/compiler/utils";
import { EventComponentMeta } from "../eventGenerators";

export function toCamelCase(str: string): string {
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

export function toPascalCase(str: string): string {
  const camel = toCamelCase(str);
  return camel.charAt(0).toUpperCase() + camel.slice(1);
}

export function toSafeCssIdent(id: string): string {
  return id.replace(/[^a-zA-Z0-9_]/g, "_");
}

export function mapStateTypeToTs(type: string): string {
  switch (type) {
    case "string":
      return "string";
    case "number":
      return "number";
    case "boolean":
      return "boolean";
    case "array":
      return "unknown[]";
    case "object":
      return "Record<string, unknown>";
    default:
      return "unknown";
  }
}

export function formatStateDefaultValue(type: string, defVal: unknown): string {
  if (defVal !== undefined && defVal !== null) {
    if (typeof defVal === "string") return JSON.stringify(defVal);
    if (typeof defVal === "number" || typeof defVal === "boolean") return String(defVal);
    try {
      return JSON.stringify(defVal);
    } catch {
      // ignore
    }
  }
  switch (type) {
    case "string":
      return '""';
    case "number":
      return "0";
    case "boolean":
      return "false";
    case "array":
      return "[]";
    case "object":
      return "{}";
    default:
      return "null";
  }
}

export function resolveActionTriggerUrl(
  actUrl: string,
  actName?: string,
  actions: EventComponentMeta[] = [],
): string {
  if (!actUrl || !actUrl.includes("://")) {
    return JSON.stringify(actUrl || "");
  }
  const meta = actions.find(
    (a) => a.eventName === actName || a.componentName === actName,
  );
  const serviceName = meta?.serviceName?.trim() || "SERVICE";
  const { envVarName, publicEnvVarName } = toServiceBaseUrlEnvName(serviceName);
  const rawPrefix = toEnvVarName(serviceName);
  const legacyPublicName = `NEXT_PUBLIC_${rawPrefix}_BASE_URL`;
  const match = actUrl.match(/^([a-zA-Z]+:\/\/[^/]+)(.*)$/);
  if (!match) return JSON.stringify(actUrl);
  const origin = match[1] || "";
  const rest = match[2] || "";
  return `\`\${(process.env.${publicEnvVarName} || process.env.${legacyPublicName} || process.env.${envVarName} || ${JSON.stringify(origin)}).replace(/\\/$/, "")}${rest}\``;
}

export function resolveMotionPropsExpr(motion?: MotionPreset): string | null {
  if (!motion || motion.preset === "none") return null;
  const duration = ((motion.durationMs ?? 250) / 1000).toFixed(2);
  const delay = ((motion.delayMs ?? 0) / 1000).toFixed(2);
  const transition = `{ duration: ${duration}, delay: ${delay} }`;
  const hoverAttr = motion.hoverScale ? ` whileHover={{ scale: ${motion.hoverScale} }}` : "";
  const tapAttr = motion.tapScale ? ` whileTap={{ scale: ${motion.tapScale} }}` : "";

  switch (motion.preset) {
    case "fade":
      return `initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={${transition}}${hoverAttr}${tapAttr}`;
    case "slide-up":
      return `initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 16 }} transition={${transition}}${hoverAttr}${tapAttr}`;
    case "slide-down":
      return `initial={{ opacity: 0, y: -16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -16 }} transition={${transition}}${hoverAttr}${tapAttr}`;
    case "slide-left":
      return `initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }} transition={${transition}}${hoverAttr}${tapAttr}`;
    case "slide-right":
      return `initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={${transition}}${hoverAttr}${tapAttr}`;
    case "scale":
      return `initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.94 }} transition={${transition}}${hoverAttr}${tapAttr}`;
    case "hover-lift":
      return `whileHover={{ y: -4, scale: ${motion.hoverScale ?? 1.02} }} transition={${transition}}${tapAttr}`;
    case "spring":
      return `initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", stiffness: 260, damping: 20, delay: ${delay} }}${hoverAttr}${tapAttr}`;
    default:
      return null;
  }
}

export function buildVisibilityExpr(rule?: VisibilityRule): string | null {
  if (!rule || rule.mode === "always") return null;
  if (rule.mode === "expression" && rule.expression?.trim()) {
    return `Boolean(${rule.expression.trim()})`;
  }
  if (!rule.stateName?.trim()) return null;
  const stateVar = toCamelCase(rule.stateName);
  switch (rule.mode) {
    case "state_truthy":
      return `Boolean(${stateVar})`;
    case "state_falsy":
      return `!Boolean(${stateVar})`;
    case "equals":
      return `String(${stateVar} ?? "") === ${JSON.stringify(rule.compareValue ?? "")}`;
    case "not_equals":
      return `String(${stateVar} ?? "") !== ${JSON.stringify(rule.compareValue ?? "")}`;
    default:
      return null;
  }
}

export function findMatchingEventComponent(
  eventComponents: EventComponentMeta[],
  actionId?: string,
  actionName?: string,
): EventComponentMeta | undefined {
  if (!actionId && !actionName) return undefined;
  const cleanName = actionName?.trim().toLowerCase();
  return eventComponents.find((c) => {
    if (actionId && (c.eventItem?.id === actionId || c.componentName === actionId)) return true;
    if (cleanName) {
      if (c.eventName.trim().toLowerCase() === cleanName) return true;
      if (c.componentName.toLowerCase() === cleanName) return true;
      if (c.componentName.replace(/Action$/i, "").toLowerCase() === cleanName) return true;
    }
    return false;
  });
}
