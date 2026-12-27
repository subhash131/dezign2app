import {
  BackendNode,
  BackendEdge,
  CustomTypeItem,
  CustomTypeField,
} from "@/types/canvas";
import {
  getWebSocketEmitterFunctionName,
  WebSocketEmitterItem,
  WebSocketListenerItem,
} from "@workspace/canvas";
import { generateKeyBetween } from "fractional-indexing";
import { toPascalCase } from "@/lib/compiler/utils";
import { getLastIndex } from "../utils";

export interface BuildWebSocketTypesResult {
  typesNode: BackendNode;
  typesEdge: BackendEdge;
  isExistingNode: boolean;
}

/**
 * Checks if a TypesNode was derived from a specific WebSocket node.
 */
export function isNodeDerivedFromWebSocket(
  node: BackendNode,
  wsNodeId: string,
): boolean {
  return Boolean(
    node.data?.isWebSocketPackage &&
      (node.data?.sourceWebSocketId === wsNodeId ||
        node.id === `types-websocket-${wsNodeId}`),
  );
}

/**
 * Normalizes WebSocket payload field types into concrete TypeScript primitives.
 * Never returns 'any' or 'unknown'.
 */
function normalizeWebSocketFieldType(rawType?: string): {
  type: string;
  isArray: boolean;
} {
  if (!rawType) return { type: "string", isArray: false };
  let trimmed = rawType.trim();
  let isArray = false;

  if (trimmed.endsWith("[]")) {
    isArray = true;
    trimmed = trimmed.slice(0, -2).trim();
  } else if (trimmed.toLowerCase() === "array") {
    return { type: "string", isArray: true };
  }

  const lower = trimmed.toLowerCase();
  if (lower === "any" || lower === "unknown") {
    return { type: "string", isArray };
  }
  if (
    lower === "int" ||
    lower === "integer" ||
    lower === "float" ||
    lower === "double" ||
    lower === "number"
  ) {
    return { type: "number", isArray };
  }
  if (lower === "bool" || lower === "boolean") {
    return { type: "boolean", isArray };
  }
  if (lower === "json" || lower === "jsonb" || lower === "object") {
    return { type: "Record<string, string | number | boolean>", isArray };
  }
  if (lower === "date" || lower === "timestamp" || lower === "timestamptz") {
    return { type: "string", isArray };
  }

  return { type: trimmed || "string", isArray };
}

function mapPayloadFields(
  fields: Array<{ id?: string; name: string; type?: string; required?: boolean }> = [],
  prefix: string,
): CustomTypeField[] {
  return fields.map((f, idx) => {
    const { type, isArray } = normalizeWebSocketFieldType(f.type);
    return {
      id: f.id || `${prefix}-f-${idx}`,
      name: f.name || `field_${idx + 1}`,
      type,
      required: f.required !== false,
      isArray,
    };
  });
}

/**
 * Converts a WebSocket node's emitters and listeners into CustomTypeItems
 * for its companion TypesNode.
 */
export function convertWebSocketToCustomTypes(
  wsNode: BackendNode,
): CustomTypeItem[] {
  const types: CustomTypeItem[] = [];
  const seenNames = new Set<string>();

  const serverEmitters: WebSocketEmitterItem[] = Array.isArray(wsNode.data?.emitters)
    ? wsNode.data.emitters
    : [];
  const clientEmitters: WebSocketEmitterItem[] = Array.isArray(wsNode.data?.clientEmitters)
    ? wsNode.data.clientEmitters
    : [];
  const serverListeners: WebSocketListenerItem[] = Array.isArray(wsNode.data?.listeners)
    ? wsNode.data.listeners
    : [];
  const clientListeners: WebSocketListenerItem[] = Array.isArray(wsNode.data?.clientListeners)
    ? wsNode.data.clientListeners
    : [];

  const usedFnNames = new Set<string>();
  const registerEmitterType = (
    em: WebSocketEmitterItem,
    side: "server" | "client",
  ) => {
    const eventName = (em.name || "message").trim();
    const baseFn = getWebSocketEmitterFunctionName(eventName, side);
    let fnName = baseFn;
    let idx = 2;
    while (usedFnNames.has(fnName)) {
      fnName = `${baseFn}${idx++}`;
    }
    usedFnNames.add(fnName);

    const typeName = `${toPascalCase(fnName)}Payload`;
    if (seenNames.has(typeName)) return;
    seenNames.add(typeName);

    const rawFields = em.payloadSchema?.fields || [];
    types.push({
      id: `type-ws-${side}-${em.id || fnName}`,
      name: typeName,
      kind: "type",
      description: `Payload for ${side} WebSocket event "${eventName}"`,
      fields: mapPayloadFields(rawFields, `ws-${side}-${em.id || fnName}`),
    });
  };

  for (const em of serverEmitters) {
    registerEmitterType(em, "server");
  }
  for (const em of clientEmitters) {
    registerEmitterType(em, "client");
  }

  for (const ls of [...clientListeners, ...serverListeners]) {
    const eventName = (ls.eventName || ls.name || "message").trim();
    const typeName = `${toPascalCase(eventName)}EventPayload`;
    if (seenNames.has(typeName)) continue;
    seenNames.add(typeName);

    const rawFields = ls.payloadSchema?.fields || [];
    types.push({
      id: `type-ws-listener-${ls.id || eventName}`,
      name: typeName,
      kind: "type",
      description: `Payload for WebSocket listener "${eventName}"`,
      fields: mapPayloadFields(rawFields, `ws-ls-${ls.id || eventName}`),
    });
  }

  return types;
}

/**
 * Builds or updates the companion TypesNode and edge for a given WebSocket node.
 */
export function buildWebSocketTypesNodeAndEdge(
  wsNode: BackendNode,
  existingNodes: BackendNode[],
  existingEdges: BackendEdge[],
  customPosition?: { x: number; y: number },
): BuildWebSocketTypesResult {
  const wsNodeId = wsNode.id;
  const rawLabel = wsNode.data?.label || "WebSocket";
  const typesNodeId = `types-websocket-${wsNodeId}`;
  const now = Date.now();

  const existingTypesNode = existingNodes.find(
    (n) => n.type === "types" && isNodeDerivedFromWebSocket(n, wsNodeId),
  );

  const generatedTypes = convertWebSocketToCustomTypes(wsNode);

  if (existingTypesNode) {
    const existingTypes = Array.isArray(existingTypesNode.data?.types)
      ? existingTypesNode.data.types
      : [];
    const mergedTypes: CustomTypeItem[] = [...generatedTypes];
    for (const et of existingTypes) {
      if (!mergedTypes.some((t) => t.name === et.name)) {
        mergedTypes.push(et);
      }
    }

    const updatedNode: BackendNode = {
      ...existingTypesNode,
      data: {
        ...existingTypesNode.data,
        label: `${rawLabel} Types`,
        scope: "local",
        isWebSocketPackage: true,
        sourceWebSocketId: wsNodeId,
        sourceWebSocketName: rawLabel,
        webSocketUpdatedAt: now,
        types: mergedTypes,
      },
    };

    const existingEdge = existingEdges.find(
      (e) =>
        (e.source === existingTypesNode.id && e.target === wsNodeId) ||
        (e.source === wsNodeId && e.target === existingTypesNode.id),
    );

    if (
      existingEdge &&
      existingEdge.source === existingTypesNode.id &&
      existingEdge.targetHandle === "types-in"
    ) {
      return {
        typesNode: updatedNode,
        typesEdge: existingEdge,
        isExistingNode: true,
      };
    }

    const lastEdgeIdx = getLastIndex(existingEdges);
    const typesEdgeIdx = existingEdge
      ? existingEdge.fractionalIndex
      : generateKeyBetween(lastEdgeIdx, null);
    const typesEdgeId = existingEdge
      ? existingEdge.id
      : `edge-types-${existingTypesNode.id}-${wsNodeId}`;
    const typesEdge: BackendEdge = {
      id: typesEdgeId,
      source: existingTypesNode.id,
      sourceHandle: "types-out",
      target: wsNodeId,
      targetHandle: "types-in",
      type: "type-reference",
      fractionalIndex: typesEdgeIdx,
      data: { label: "contracts", isTypeReference: true },
    };

    return {
      typesNode: updatedNode,
      typesEdge,
      isExistingNode: true,
    };
  }

  const defaultPos = {
    x: Math.max(40, (wsNode.position?.x || 100) - 360),
    y: wsNode.position?.y || 100,
  };
  const typesPos = customPosition ?? defaultPos;

  const lastNodeIdx = getLastIndex(existingNodes);
  const typesIndex = generateKeyBetween(lastNodeIdx, null);

  const typesNode: BackendNode = {
    id: typesNodeId,
    type: "types",
    position: typesPos,
    fractionalIndex: typesIndex,
    selected: false,
    data: {
      label: `${rawLabel} Types`,
      scope: "local",
      isWebSocketPackage: true,
      sourceWebSocketId: wsNodeId,
      sourceWebSocketName: rawLabel,
      webSocketUpdatedAt: now,
      types: generatedTypes,
    },
  };

  const lastEdgeIdx = getLastIndex(existingEdges);
  const typesEdgeIdx = generateKeyBetween(lastEdgeIdx, null);
  const typesEdgeId = `edge-types-${typesNodeId}-${wsNodeId}`;
  const typesEdge: BackendEdge = {
    id: typesEdgeId,
    source: typesNodeId,
    sourceHandle: "types-out",
    target: wsNodeId,
    targetHandle: "types-in",
    type: "type-reference",
    fractionalIndex: typesEdgeIdx,
    data: { label: "contracts", isTypeReference: true },
  };

  return { typesNode, typesEdge, isExistingNode: false };
}
