/**
 * Pure naming, identifier, and slug utilities shared across @workspace/canvas,
 * apps/web, and apps/system-design-engine.
 */

import type { PipelineStep, PipelineStepCacheMiss } from "./schemas/shared";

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

/**
 * Generates a deterministic TypeScript helper function name for a WebRtcNode emitter/channel.
 * E.g. "stream.frame" -> "emitRtcStreamFrame", "sendMessage" -> "emitRtcSendMessage".
 */
export function getWebRtcEmitterFunctionName(
  emitterName?: string,
  kind: "server" | "client" = "server",
): string {
  const clean = (emitterName || "").trim();
  if (!clean) {
    return kind === "client" ? "emitRtcClientMessage" : "emitRtcMessage";
  }
  const pascal = toPascalCase(clean);
  if (pascal.toLowerCase().startsWith("emitrtc")) {
    return pascal.charAt(0).toLowerCase() + pascal.slice(1);
  }
  return `emitRtc${pascal}`;
}

/**
 * Normalizes a WebRTC channel/event name to dot notation (e.g. "room join" -> "room.join").
 */
export function formatWebRtcEventName(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ".")
    .replace(/\.{2,}/g, ".")
    .replace(/^\.+|\.+$/g, "");
}

/**
 * Computes the canonical `functionRef.importPath` for a `transform` pipeline step,
 * matching the codegen output for global (`@workspace/transformers`) and local
 * (`../transformers/<fnName>`) transformers.
 */
export function resolveTransformerImportPath(options: {
  functionName: string;
  isGlobal?: boolean;
  existingImportPath?: string;
}): string {
  if (options.isGlobal) {
    return "@workspace/transformers";
  }
  const cleanFn = toVarName(options.functionName || "transform");
  const existing = options.existingImportPath?.trim();
  if (existing && !existing.startsWith("@/")) {
    return existing;
  }
  return `../transformers/${cleanFn}`;
}

/**
 * Computes the canonical `functionRef.importPath` for a messaging publisher step.
 */
export function resolveMessagingPublisherImportPath(
  brokerLabel?: string,
  existingImportPath?: string,
): string {
  const existing = existingImportPath?.trim();
  if (existing) return existing;
  const packageFolder = toFolderName(brokerLabel || "kafka");
  return `@workspace/${packageFolder}/publishers`;
}

/**
 * Computes the canonical `functionRef.importPath` for a database helper operation.
 */
export function resolveDbHelperImportPath(
  tableName: string,
  existingImportPath?: string,
): string {
  const existing = existingImportPath?.trim();
  if (existing) return existing;
  return `@workspace/db/helpers/${toTableName(tableName)}`;
}

type HealableNodeData = {
  label?: string;
  tableName?: string;
  functionName?: string;
  transformerRef?: string;
  scope?: string;
};

type HealableNode = {
  id: string;
  type?: string;
  data?: HealableNodeData;
};

type HealableFunctionRef = Partial<NonNullable<PipelineStep["functionRef"]>>;

type HealableCacheMiss = PipelineStepCacheMiss & {
  childSteps?: HealableStep[];
};

type HealableStep = Partial<
  Omit<
    PipelineStep,
    | "type"
    | "functionRef"
    | "thenSteps"
    | "elseSteps"
    | "trySteps"
    | "catchSteps"
    | "cacheMiss"
  >
> & {
  type?: string;
  functionRef?: HealableFunctionRef;
  thenSteps?: HealableStep[];
  elseSteps?: HealableStep[];
  trySteps?: HealableStep[];
  catchSteps?: HealableStep[];
  cacheMiss?: HealableCacheMiss;
};

function healStepImportPath(
  step: HealableStep,
  nodes: readonly HealableNode[],
): HealableStep {
  let next: HealableStep = step;

  const nestedKeys = ["thenSteps", "elseSteps", "trySteps", "catchSteps"] as const;
  for (const key of nestedKeys) {
    const arr = step[key];
    if (Array.isArray(arr)) {
      const healedArr = arr.map((s) => healStepImportPath(s, nodes));
      if (healedArr.some((s, i) => s !== arr[i])) {
        next = { ...next, [key]: healedArr };
      }
    }
  }

  if (step.cacheMiss && Array.isArray(step.cacheMiss.childSteps)) {
    const healedChild = step.cacheMiss.childSteps.map((s) =>
      healStepImportPath(s, nodes),
    );
    if (healedChild.some((s, i) => s !== step.cacheMiss!.childSteps![i])) {
      next = {
        ...next,
        cacheMiss: { ...step.cacheMiss, childSteps: healedChild },
      };
    }
  }

  if (next.functionRef && typeof next.functionRef === "object" && !next.functionRef.importPath?.trim()) {
    const fnName = String(next.functionRef.name || next.name || "fn");
    let resolvedImportPath: string | undefined;

    if (next.type === "transform" || next.transformerNodeId || next.transformerRefNodeId) {
      const matched = nodes.find(
        (n) =>
          (next.transformerNodeId && n.id === next.transformerNodeId) ||
          (next.transformerRefNodeId && n.id === next.transformerRefNodeId) ||
          ((n.type === "transformer" || n.type === "transformer_ref") &&
            (n.data?.functionName === fnName || n.data?.label === fnName)),
      );
      let master = matched;
      if (matched?.type === "transformer_ref" && matched.data?.transformerRef) {
        master =
          nodes.find(
            (m) => m.type === "transformer" && m.id === String(matched.data?.transformerRef),
          ) || matched;
      }
      const isGlobal =
        master?.data?.scope === "global" ||
        matched?.type === "transformer_ref" ||
        Boolean(next.functionRef.isGlobal);
      resolvedImportPath = resolveTransformerImportPath({
        functionName: fnName,
        isGlobal,
      });
    } else if (next.type === "publish_event" || next.brokerNodeId) {
      const broker = next.brokerNodeId
        ? nodes.find((n) => n.id === next.brokerNodeId)
        : undefined;
      resolvedImportPath = resolveMessagingPublisherImportPath(
        broker?.data?.label ? String(broker.data.label) : undefined,
      );
    } else if (next.type === "db_operation" || next.tableNodeId) {
      const tableNode = next.tableNodeId
        ? nodes.find((n) => n.id === next.tableNodeId)
        : undefined;
      const tableName = String(
        tableNode?.data?.tableName || tableNode?.data?.label || "table",
      );
      resolvedImportPath = resolveDbHelperImportPath(tableName);
    } else if (next.type === "external_api" || next.externalNodeId) {
      resolvedImportPath = "@workspace/external-apis";
    } else if (next.type === "cache_operation") {
      const cacheId = next.databaseId || next.tableNodeId;
      const cacheNode = cacheId ? nodes.find((n) => n.id === cacheId) : undefined;
      resolvedImportPath = `@workspace/${toFolderName(
        cacheNode?.data?.label ? String(cacheNode.data.label) : "redis-cache",
      )}`;
    }

    if (resolvedImportPath) {
      next = {
        ...next,
        functionRef: {
          ...next.functionRef,
          importPath: resolvedImportPath,
        },
      };
    }
  }

  return next;
}

/**
 * Heals any `pipelineSteps[].functionRef` entries missing `importPath` before
 * strict Zod validation on canvas load, using the same resolution rules as codegen.
 */
export function healEndpointPipelineStepImportPaths<
  T extends { pipelineSteps?: HealableStep[] },
>(endpoints: readonly T[], nodes: readonly HealableNode[]): T[] {
  return endpoints.map((ep) => {
    if (!Array.isArray(ep.pipelineSteps)) return ep;
    const healed = ep.pipelineSteps.map((s) =>
      s && typeof s === "object" ? healStepImportPath(s, nodes) : s,
    );
    if (healed.every((s, i) => s === ep.pipelineSteps?.[i])) return ep;
    return { ...ep, pipelineSteps: healed };
  });
}
