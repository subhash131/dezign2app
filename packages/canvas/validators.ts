import type { EdgeLike } from "@workspace/types";
import type { ValidationResult, BackendNodeType } from "./types";
import { CONNECTION_RULES } from "./graph-rules";
import { RULES_VERSION, NODE_TYPE_TO_RESOURCE_KIND } from "./constants";
import { toVarName } from "./naming";
import {
  classifyHandle,
  getSuggestion,
  getEdgeType,
  normalizePageRoute,
} from "./utils";

export interface ValidatableNodeLike {
  id: string;
  type?: string;
  data?: object;
}

function readNodeField(data: object | undefined, key: string): unknown {
  return (data as Record<string, unknown> | undefined)?.[key];
}

export function isValidConnection(
  sourceNodeType: BackendNodeType,
  sourceHandleId: string | null | undefined,
  targetNodeType: BackendNodeType,
  targetHandleId: string | null | undefined,
  options?: {
    sourceNodeId?: string;
    targetNodeId?: string;
    existingEdges?: Array<{
      source: string;
      target: string;
      sourceHandle?: string | null;
      targetHandle?: string | null;
    }>;
  },
): ValidationResult {
  if (
    options?.sourceNodeId &&
    options?.targetNodeId &&
    options.sourceNodeId === options.targetNodeId
  ) {
    return {
      valid: false,
      code: "SELF_CONNECTION",
      message: "A node cannot connect to itself.",
      rulesVersion: RULES_VERSION,
    };
  }

  const sourceKind = classifyHandle(sourceNodeType, sourceHandleId, "source");
  if (sourceKind === "unknown") {
    return {
      valid: false,
      code: "UNKNOWN_SOURCE_KIND",
      message:
        `Unrecognized source handle pattern: nodeType="${sourceNodeType}", handleId="${sourceHandleId ?? "null"}". ` +
        `This handle ID does not match any known pattern in the taxonomy — possible handle ID typo or missing node type registration.`,
      rulesVersion: RULES_VERSION,
    };
  }

  const targetKind = classifyHandle(targetNodeType, targetHandleId, "target");
  if (targetKind === "unknown") {
    return {
      valid: false,
      code: "UNKNOWN_TARGET_KIND",
      message:
        `Unrecognized target handle pattern: nodeType="${targetNodeType}", handleId="${targetHandleId ?? "null"}". ` +
        `This handle ID does not match any known pattern in the taxonomy — possible handle ID typo or missing node type registration.`,
      rulesVersion: RULES_VERSION,
    };
  }

  const allowedTargets = CONNECTION_RULES[sourceKind];
  if (!allowedTargets || !allowedTargets.includes(targetKind)) {
    const suggestion = getSuggestion(sourceKind, targetKind);
    return {
      valid: false,
      code: "INVALID_KIND_PAIR",
      message: `"${sourceKind}" cannot connect to "${targetKind}".`,
      suggestion,
      rulesVersion: RULES_VERSION,
    };
  }

  if (options?.existingEdges && options.sourceNodeId && options.targetNodeId) {
    const isDuplicate = options.existingEdges.some(
      (e) =>
        (e.source === options.sourceNodeId &&
          e.target === options.targetNodeId &&
          (e.sourceHandle || null) === (sourceHandleId || null) &&
          (e.targetHandle || null) === (targetHandleId || null)) ||
        (e.source === options.targetNodeId &&
          e.target === options.sourceNodeId &&
          (e.sourceHandle || null) === (targetHandleId || null) &&
          (e.targetHandle || null) === (sourceHandleId || null)),
    );
    if (isDuplicate) {
      return {
        valid: false,
        code: "DUPLICATE_EDGE",
        message:
          `An edge already exists between these exact handles. ` +
          `source="${options.sourceNodeId}" (${sourceHandleId ?? "default"}) → ` +
          `target="${options.targetNodeId}" (${targetHandleId ?? "default"}).`,
        rulesVersion: RULES_VERSION,
      };
    }
  }

  const edgeType = getEdgeType(sourceKind, targetKind);
  const resourceKind = NODE_TYPE_TO_RESOURCE_KIND[targetNodeType];

  return {
    valid: true,
    edgeType,
    rulesVersion: RULES_VERSION,
    resourceKind,
  };
}

/**
 * Enforces matching database engines when wiring database/Redis containers
 * (`database`, `redis_instance`) to schema nodes (`entity`, `redis_schema`).
 */
export function validateDatabaseEngine(
  sourceNode: Pick<ValidatableNodeLike, "type" | "data">,
  targetNode: Pick<ValidatableNodeLike, "type" | "data">,
): { valid: boolean; code?: string; message?: string } {
  const isDbLike = (type?: string) =>
    type === "database" || type === "redis_instance";
  const isEntityLike = (type?: string) =>
    type === "entity" || type === "redis_schema";

  const dbNode = isDbLike(sourceNode.type)
    ? sourceNode
    : isDbLike(targetNode.type)
      ? targetNode
      : undefined;
  const entityNode = isEntityLike(sourceNode.type)
    ? sourceNode
    : isEntityLike(targetNode.type)
      ? targetNode
      : undefined;

  if (!dbNode || !entityNode) {
    return { valid: true };
  }

  const isRedisDb =
    dbNode.type === "redis_instance" ||
    readNodeField(dbNode.data, "dbEngine") === "redis";
  const isRedisEntity =
    entityNode.type === "redis_schema" ||
    readNodeField(entityNode.data, "dbType") === "redis";

  if (isRedisDb !== isRedisEntity) {
    return {
      valid: false,
      code: "INCOMPATIBLE_DB_ENGINE",
      message:
        "Cannot connect a Redis instance to a SQL/document entity or a SQL/document database to a Redis schema.",
    };
  }

  return { valid: true };
}

function isWebPageLayoutNode(node: Pick<ValidatableNodeLike, "data">): boolean {
  const rawLabel = readNodeField(node.data, "label");
  const label = typeof rawLabel === "string" ? rawLabel : "";
  return (
    Boolean(readNodeField(node.data, "isLayout")) ||
    label.trim().toLowerCase() === "layout"
  );
}

function readWebPageRouteCandidate(node: Pick<ValidatableNodeLike, "data">): string {
  const rawRoute = readNodeField(node.data, "route");
  const rawLabel = readNodeField(node.data, "label");
  const rawPath = readNodeField(node.data, "path");
  const route = typeof rawRoute === "string" ? rawRoute : "";
  const label = typeof rawLabel === "string" ? rawLabel : "";
  const path = typeof rawPath === "string" ? rawPath : "";
  return route || label || path || "/";
}

/**
 * Enforces at most 1 layout page per WebApp zone and unique normalized page routes
 * across all non-layout pages connected to the same WebApp node.
 */
export function validateWebAppPageConnection({
  webAppNode,
  pageNode,
  zoneHandle,
  nodes,
  edges,
}: {
  webAppNode: ValidatableNodeLike;
  pageNode: ValidatableNodeLike;
  zoneHandle?: string | null;
  nodes: readonly ValidatableNodeLike[];
  edges: readonly EdgeLike[];
}): {
  valid: boolean;
  code?: "DUPLICATE_LAYOUT" | "DUPLICATE_PAGE_ROUTE";
  message?: string;
} {
  if (webAppNode.type !== "webApp" || pageNode.type !== "webPage") {
    return { valid: true };
  }

  if (isWebPageLayoutNode(pageNode)) {
    const existingZoneEdges = zoneHandle
      ? edges.filter(
          (e) =>
            (e.source === webAppNode.id && e.sourceHandle === zoneHandle) ||
            (e.target === webAppNode.id && e.targetHandle === zoneHandle),
        )
      : edges.filter(
          (e) => e.source === webAppNode.id || e.target === webAppNode.id,
        );

    const conflictLayout = existingZoneEdges
      .map((e) =>
        nodes.find(
          (n) => n.id === (e.source === webAppNode.id ? e.target : e.source),
        ),
      )
      .find(
        (other) =>
          other &&
          other.id !== pageNode.id &&
          other.type === "webPage" &&
          isWebPageLayoutNode(other) &&
          (zoneHandle ||
            String(readNodeField(other.data, "zoneId") || "public") ===
              String(readNodeField(pageNode.data, "zoneId") || "public")),
      );

    if (conflictLayout) {
      return {
        valid: false,
        code: "DUPLICATE_LAYOUT",
        message:
          "This section already has a layout node. Only 1 layout per section is allowed.",
      };
    }

    return { valid: true };
  }

  const normalizedTarget = normalizePageRoute(readWebPageRouteCandidate(pageNode));
  const connectedEdges = edges.filter(
    (e) => e.source === webAppNode.id || e.target === webAppNode.id,
  );
  const duplicatePage = connectedEdges
    .map((e) =>
      nodes.find(
        (n) => n.id === (e.source === webAppNode.id ? e.target : e.source),
      ),
    )
    .find((other) => {
      if (!other || other.id === pageNode.id || other.type !== "webPage") {
        return false;
      }
      if (isWebPageLayoutNode(other)) return false;
      return (
        normalizePageRoute(readWebPageRouteCandidate(other)) === normalizedTarget
      );
    });

  if (duplicatePage) {
    const rawDupLabel = readNodeField(duplicatePage.data, "label");
    const dupLabel =
      typeof rawDupLabel === "string" && rawDupLabel
        ? rawDupLabel
        : duplicatePage.id;
    return {
      valid: false,
      code: "DUPLICATE_PAGE_ROUTE",
      message: `A page with route "${normalizedTarget}" is already connected to this Web App (node "${dupLabel}"). Route names must be unique.`,
    };
  }

  return { valid: true };
}

/**
 * Formats a transformer name as camelCase (`toVarName`) and checks uniqueness
 * across existing `transformer` nodes.
 */
export function validateUniqueTransformerName({
  nodes,
  rawName,
  excludeNodeId,
}: {
  nodes: readonly ValidatableNodeLike[];
  rawName: string;
  excludeNodeId?: string;
}): {
  valid: boolean;
  formattedName: string;
  conflictingNodeId?: string;
  message?: string;
} {
  const formattedName = toVarName(rawName);
  const conflict = nodes.find((n) => {
    if (n.type !== "transformer" || n.id === excludeNodeId) return false;
    const rawFn = readNodeField(n.data, "functionName");
    const rawLabel = readNodeField(n.data, "label");
    const existingName =
      (typeof rawFn === "string" && rawFn) ||
      (typeof rawLabel === "string" && rawLabel) ||
      "";
    return toVarName(existingName).toLowerCase() === formattedName.toLowerCase();
  });

  if (conflict) {
    return {
      valid: false,
      formattedName,
      conflictingNodeId: conflict.id,
      message: `Transformer function name "${formattedName}" collides with existing transformer "${conflict.id}".`,
    };
  }

  return { valid: true, formattedName };
}
