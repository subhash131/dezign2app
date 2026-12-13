import type {
  BackendEdge,
  BackendNode,
  EndpointLike,
  WebSocketEmitterItem,
  WebSocketListenerItem,
} from "@workspace/canvas/types";
import {
  getClientListenerModeMeta,
  getServerListenerModeMeta,
} from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/webSocketListenerModes";
import { getActionMeta } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/pipeline-step-editor/push-to-client/websocket/socketIoPresets";
import { parseInlineEventInput } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/pipeline-step-editor/pushToClientUtils";
import { isBindingSourceConfigured } from "./stepValidation";
import {
  getEndpointPipelineValidationIssues,
  isEndpointPipelineUnconfigured,
} from "./endpointValidation";

export interface WebSocketListenerValidationOptions {
  nodeId: string;
  role: "server" | "client";
  engine?: string;
  allNodes?: BackendNode[];
  allEdges?: BackendEdge[];
  counterpartyEmitters?: WebSocketEmitterItem[];
}

export interface WebSocketEmitterValidationOptions {
  role: "server" | "client";
}

function pushUnique(issues: string[], seen: Set<string>, msg: string) {
  if (!seen.has(msg)) {
    seen.add(msg);
    issues.push(msg);
  }
}

/**
 * Returns human-readable validation issues for a WebSocketNode listener/consumer item
 * (missing event name, broken source emitter reference, or unconfigured pipeline steps/connections).
 */
export function getWebSocketListenerValidationIssues(
  listener: WebSocketListenerItem,
  options: WebSocketListenerValidationOptions,
): string[] {
  const {
    nodeId,
    role,
    engine,
    allNodes = [],
    allEdges = [],
    counterpartyEmitters = [],
  } = options;

  const issues: string[] = [];
  const seen = new Set<string>();

  const modeMeta =
    role === "server"
      ? getServerListenerModeMeta(listener.listenerMode, engine)
      : getClientListenerModeMeta(listener.listenerMode, engine);

  if (modeMeta.needsEventName && !modeMeta.builtInEvent) {
    const resolvedEventName = (listener.eventName ?? listener.name ?? "").trim();
    if (!resolvedEventName) {
      pushUnique(issues, seen, "Listener event name is required.");
    }
  }

  if (listener.sourceEmitterId) {
    const hasSourceEmitter = counterpartyEmitters.some(
      (em) => em.id === listener.sourceEmitterId,
    );
    if (!hasSourceEmitter) {
      pushUnique(
        issues,
        seen,
        "Referenced source emitter no longer exists on this WebSocket node.",
      );
    }
  }

  const consumerLike = {
    ...listener,
    variant: "consume",
  } as unknown as EndpointLike;

  const pipelineIssues = getEndpointPipelineValidationIssues(
    consumerLike,
    nodeId,
    allNodes,
    allEdges,
  );
  for (const issue of pipelineIssues) {
    pushUnique(issues, seen, issue);
  }

  if (
    pipelineIssues.length === 0 &&
    isEndpointPipelineUnconfigured(consumerLike, nodeId, allNodes, allEdges)
  ) {
    pushUnique(
      issues,
      seen,
      "Listener pipeline has unconfigured steps or connections.",
    );
  }

  return issues;
}

/**
 * Returns human-readable validation issues for a WebSocketNode emitter item
 * (missing/blank/invalid event names or unconfigured payload/room bindings).
 */
export function getWebSocketEmitterValidationIssues(
  emitter: WebSocketEmitterItem,
  options: WebSocketEmitterValidationOptions,
): string[] {
  const issues: string[] = [];
  const seen = new Set<string>();

  const currentSio = emitter.socketIo || {};
  const currentAction = currentSio.action || emitter.action || "emit";
  const actionMeta = getActionMeta(currentAction, options.role);

  if (actionMeta.needsEventName) {
    const explicitEvents =
      currentSio.eventNames !== undefined
        ? currentSio.eventNames
        : emitter.eventNames !== undefined
          ? emitter.eventNames
          : currentSio.eventName
            ? [currentSio.eventName]
            : undefined;

    if (explicitEvents !== undefined) {
      if (explicitEvents.length === 0) {
        pushUnique(issues, seen, "Event name is required.");
      } else {
        for (const ev of explicitEvents) {
          const trimmed = ev.trim();
          if (!trimmed) {
            pushUnique(issues, seen, "Event name cannot be blank.");
          } else if (trimmed.startsWith("[")) {
            const parsed = parseInlineEventInput(ev);
            if (parsed.error) {
              pushUnique(issues, seen, parsed.error);
            }
          }
        }
      }
    } else if (!emitter.name?.trim()) {
      pushUnique(issues, seen, "Event name is required.");
    }
  }

  const payloadBindings = [
    ...Object.values(currentSio.eventPayloads || {}).flat(),
    ...Object.values(currentSio.roomPayloads || {}).flat(),
  ];

  for (const binding of payloadBindings) {
    if (!isBindingSourceConfigured(binding)) {
      pushUnique(
        issues,
        seen,
        binding.argName?.trim()
          ? `Missing source mapping for "${binding.argName.trim()}".`
          : "Emitter payload binding is not configured.",
      );
    }
  }

  if (currentSio.roomsSource !== undefined) {
    const isConfigured =
      typeof currentSio.roomsSource === "string"
        ? currentSio.roomsSource.trim().length > 0
        : isBindingSourceConfigured({
            argName: "rooms",
            source: currentSio.roomsSource,
          });
    if (!isConfigured) {
      pushUnique(issues, seen, "Dynamic room source is not configured.");
    }
  }

  if (currentSio.exceptRoomsSource !== undefined) {
    const isConfigured =
      typeof currentSio.exceptRoomsSource === "string"
        ? currentSio.exceptRoomsSource.trim().length > 0
        : isBindingSourceConfigured({
            argName: "exceptRooms",
            source: currentSio.exceptRoomsSource,
          });
    if (!isConfigured) {
      pushUnique(issues, seen, "Dynamic except-room source is not configured.");
    }
  }

  return issues;
}
