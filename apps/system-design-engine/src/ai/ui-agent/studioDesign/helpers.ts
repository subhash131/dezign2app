import type { DirectEditPlanStep } from "@workspace/types";
import { formatToolErrorSummary } from "../../utils";

export function truncatePreview(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    if (depth >= 4) return `[Array(${value.length})]`;
    const out = value
      .slice(0, 12)
      .map((item) => truncatePreview(item, depth + 1));
    if (value.length > 12) out.push(`… (+${value.length - 12} more)`);
    return out;
  }
  if (typeof value === "object") {
    if (depth >= 4) return "{…}";
    const entries = Object.entries(value as Record<string, unknown>);
    const out: Record<string, unknown> = {};
    for (const [k, v] of entries.slice(0, 24)) {
      if (v === undefined) continue;
      out[k] = truncatePreview(v, depth + 1);
    }
    if (entries.length > 24) out.__truncatedKeys = entries.length - 24;
    return out;
  }
  return String(value);
}

export function sanitizeArgsPreview(
  raw: unknown,
): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  return truncatePreview(raw) as Record<string, unknown>;
}

/**
 * Formats a concise human-readable summary for a Studio tool call.
 */
export function formatStudioToolSummary(
  toolName: string,
  args?: Record<string, unknown>,
): string {
  const a = args ?? {};
  switch (toolName) {
    case "inspect_studio_tree":
      return "Inspecting Studio v2 tree";
    case "inspect_studio_components":
      return "Inspecting Studio component catalog";
    case "mutate_studio_node": {
      const op = typeof a.operation === "string" ? a.operation : "update";
      const target =
        typeof a.targetNodeId === "string"
          ? a.targetNodeId
          : typeof a.parentFrameId === "string"
            ? a.parentFrameId
            : "node";
      return `${op.charAt(0).toUpperCase() + op.slice(1)} ${target}`;
    }
    case "upsert_studio_tree":
      return "Updating Studio layout tree";
    case "upsert_studio_theme_and_components":
      return "Updating theme tokens & custom components";
    case "upsert_web_page_section":
      return `Upserting section "${String(a.sectionName || a.name || "section")}"`;
    case "add_web_page_action":
      return `Adding action "${String(a.actionName || a.name || "action")}"`;
    case "upsert_state_store":
      return `Updating state store "${String(a.storeName || a.name || "store")}"`;
    default:
      return toolName.replace(/_/g, " ");
  }
}

export function buildPlanStepsDirective(
  steps: readonly DirectEditPlanStep[],
): string {
  if (steps.length === 0) return "";
  return steps
    .map((s) => {
      const target = s.target ? ` [target: ${s.target}]` : "";
      return `${s.order}. [${s.status.toUpperCase()}] (${s.operation}) ${s.title}${target}`;
    })
    .join("\n");
}

export function markNextPlanStep(
  steps: readonly DirectEditPlanStep[],
  status: "done" | "failed",
): DirectEditPlanStep[] {
  let advanced = false;
  const next = steps.map((s) => {
    if (!advanced && s.status === "in_progress") {
      advanced = true;
      return { ...s, status };
    }
    return s;
  });
  if (status === "done") {
    const nextPendingIdx = next.findIndex((s) => s.status === "pending");
    if (nextPendingIdx >= 0) {
      next[nextPendingIdx] = {
        ...next[nextPendingIdx]!,
        status: "in_progress",
      };
    }
  }
  return next;
}

export function finalizePlanSteps(
  steps: readonly DirectEditPlanStep[],
  passed: boolean,
): DirectEditPlanStep[] {
  return steps.map((s) => {
    if (s.status === "done" || s.status === "skipped") return s;
    if (passed) return { ...s, status: "done" };
    return s.status === "in_progress" ? { ...s, status: "failed" } : s;
  });
}

export function isToolResultError(resultStr: string): {
  isError: boolean;
  error?: string;
} {
  let parsedOk: unknown;
  try {
    const parsed = JSON.parse(resultStr) as { ok?: unknown };
    parsedOk = parsed?.ok;
  } catch {
    // Non-JSON result
  }
  const isError =
    parsedOk === false ||
    resultStr.startsWith("Error:") ||
    resultStr.startsWith("Failed") ||
    /"ok"\s*:\s*false/.test(resultStr);
  if (!isError) return { isError: false };
  return {
    isError: true,
    error:
      formatToolErrorSummary(resultStr, {
        stripErrorPrefix: true,
        maxLength: 360,
      }) || "Tool execution failed",
  };
}
