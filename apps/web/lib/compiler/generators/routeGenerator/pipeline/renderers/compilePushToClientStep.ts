// ═══════════════════════════════════════════════════════════════
// MODULE: PushToClientStepRenderer
// LAYER:  generators / routeGenerator / pipeline / renderers
// EMITS:  Real-time client delivery (SSE, WebSocket, WebRTC, API_PUSH webhook)
// ═══════════════════════════════════════════════════════════════

import { PipelineStep, PipelineStepInputBinding } from "@workspace/canvas/types";
import {
  hasAnySocketIoEventDeliveryFlags,
  isSocketIoDeliveryOptionConfigured,
  resolveServerWebhookUrl,
  resolveSocketIoEventAction,
  resolveSocketIoEventDeliveryOptions,
} from "@workspace/canvas";
import { PipelineRenderContext } from "../types";
import { resolveBinding } from "../sourceResolver";
import { compileTemplateString, resolveTemplateToken } from "../../jsonInterpolation";

function isKnownAccessor(
  raw: string,
  ctx: PipelineRenderContext,
  inputBindings?: PipelineStepInputBinding[],
): boolean {
  const trimmed = raw.trim();
  if (
    trimmed === "body" ||
    trimmed.startsWith("body.") ||
    trimmed === "params" ||
    trimmed.startsWith("params.") ||
    trimmed === "query" ||
    trimmed.startsWith("query.") ||
    trimmed === "headers" ||
    trimmed.startsWith("headers.") ||
    trimmed === "auth" ||
    trimmed.startsWith("auth.") ||
    trimmed === "env" ||
    trimmed === "process.env" ||
    trimmed.startsWith("env.") ||
    trimmed.startsWith("process.env.")
  ) {
    return true;
  }
  if (
    inputBindings &&
    inputBindings.length > 0 &&
    (trimmed === "input" || /^input\.[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(trimmed)) &&
    resolveInputBindingToken(trimmed, ctx, inputBindings) !== null
  ) {
    return true;
  }
  const dotIdx = trimmed.indexOf(".");
  const head = dotIdx > 0 ? trimmed.substring(0, dotIdx) : trimmed;
  for (const [stepId, outVar] of ctx.priorOutputs.entries()) {
    if (stepId === head || outVar.toLowerCase() === head.toLowerCase()) {
      return true;
    }
  }
  return false;
}

function resolveInputBindingToken(
  token: string,
  ctx: PipelineRenderContext,
  inputBindings?: PipelineStepInputBinding[],
): string | null {
  if (!inputBindings || inputBindings.length === 0) return null;
  const trimmed = token.trim();
  const fieldKey = trimmed.startsWith("input.")
    ? trimmed.slice("input.".length)
    : trimmed === "input"
      ? "payload"
      : trimmed;
  const bound = inputBindings.find((b) => b.argName.trim() === fieldKey);
  return bound ? resolveBinding(bound, ctx) : null;
}

function resolveDeliveryStringExpr(
  raw: string,
  ctx: PipelineRenderContext,
  inputBindings?: PipelineStepInputBinding[],
): string {
  const trimmed = raw.trim();
  if (isKnownAccessor(trimmed, ctx)) {
    return resolveTemplateToken(trimmed, ctx);
  }
  if (inputBindings && inputBindings.length > 0) {
    if (trimmed === "input" || /^input\.[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(trimmed)) {
      const resolved = resolveInputBindingToken(trimmed, ctx, inputBindings);
      if (resolved) return resolved;
    }
    const standaloneMatch = /^\$\{([a-zA-Z_$][a-zA-Z0-9_$.]*)\}$/.exec(trimmed);
    if (standaloneMatch?.[1]) {
      const resolved = resolveInputBindingToken(
        standaloneMatch[1],
        ctx,
        inputBindings,
      );
      if (resolved) return resolved;
    }
    if (/\$\{([a-zA-Z_$][a-zA-Z0-9_$.]*)\}/.test(trimmed)) {
      const tokenRegex = /\$\{([^}]+)\}/g;
      let lastIndex = 0;
      let result = "";
      let match: RegExpExecArray | null;
      let replacedAny = false;
      while ((match = tokenRegex.exec(trimmed)) !== null) {
        const staticPart = trimmed.substring(lastIndex, match.index);
        result += staticPart.replace(/\\/g, "\\\\").replace(/`/g, "\\`");
        const rawToken = (match[1] ?? "").trim();
        const resolved = resolveInputBindingToken(rawToken, ctx, inputBindings);
        if (resolved) {
          replacedAny = true;
          result += `\${${resolved}}`;
        } else {
          result += `\${${resolveTemplateToken(rawToken, ctx)}}`;
        }
        lastIndex = match.index + match[0].length;
      }
      if (replacedAny) {
        const trailingPart = trimmed.substring(lastIndex);
        result += trailingPart.replace(/\\/g, "\\\\").replace(/`/g, "\\`");
        return `\`${result}\``;
      }
    }
  }
  return compileTemplateString(trimmed, ctx);
}

function compilePayloadBindingsExpr(
  bindings: PipelineStepInputBinding[],
  ctx: PipelineRenderContext,
  fallbackExpr: string,
  allowFieldOnSinglePayload = false,
  stepInputBindings?: PipelineStepInputBinding[],
): string {
  const resolveEntry = (b: PipelineStepInputBinding): string => {
    if (
      b.source.kind === "step_output" &&
      b.source.stepId === "input" &&
      stepInputBindings &&
      stepInputBindings.length > 0
    ) {
      const fieldKey = (b.source.field || "").trim() || "payload";
      const matched = stepInputBindings.find(
        (sb) => sb.argName.trim() === fieldKey,
      );
      if (matched) return resolveBinding(matched, ctx);
    }
    return resolveBinding(b, ctx);
  };
  const spreadBinding = bindings.find(
    (b) =>
      b.argName === "_spread" ||
      b.argName === "..." ||
      ((b.argName === "payload" || b.argName === "data") &&
        (!b.source || !("field" in b.source) || !b.source.field || b.source.field.trim() === "") &&
        bindings.some(
          (other) =>
            other !== b &&
            other.argName !== "_spread" &&
            other.argName !== "...",
        )),
  );

  const fieldBindings = bindings.filter((b) => b !== spreadBinding);
  const firstClientField = fieldBindings[0];
  const firstClientFieldSourceField =
    firstClientField?.source && "field" in firstClientField.source
      ? firstClientField.source.field
      : undefined;

  if (
    fieldBindings.length === 1 &&
    firstClientField &&
    !spreadBinding &&
    (allowFieldOnSinglePayload ||
      !firstClientFieldSourceField ||
      firstClientFieldSourceField.trim() === "") &&
    (firstClientField.argName === "payload" ||
      firstClientField.argName === "data" ||
      firstClientField.argName === "message")
  ) {
    return resolveEntry(firstClientField);
  }
  if (fieldBindings.length > 0 || spreadBinding) {
    const fieldsStr = fieldBindings
      .filter((b) => b.argName.trim().length > 0)
      .map((b) => `    ${b.argName.trim()}: ${resolveEntry(b)},`)
      .join("\n");
    if (spreadBinding) {
      const baseExpr = resolveEntry(spreadBinding);
      return fieldsStr
        ? `{\n    ...${baseExpr},\n${fieldsStr}\n  }`
        : `{\n    ...${baseExpr}\n  }`;
    }
    if (fieldsStr) {
      return `{\n${fieldsStr}\n  }`;
    }
  }
  return fallbackExpr;
}

/**
 * Renders a push_to_client pipeline step (delivering real-time events via SSE, WebSocket, WebRTC, or Webhook).
 */
export function renderPushToClientStep(
  step: PipelineStep,
  ctx: PipelineRenderContext,
): string[] {
  const {
    inputBindings = [],
    clientDeliveryProtocol = "SSE",
    clientDeliveryEventName,
    clientDeliverySocketIo,
    outputVariable = "deliveryResult",
  } = step;
  const effectiveEventName =
    (clientDeliveryProtocol === "WEBSOCKET"
      ? clientDeliverySocketIo?.eventName ||
      clientDeliverySocketIo?.eventNames?.find((e) => e.trim().length > 0)?.trim()
      : undefined) ||
    clientDeliveryEventName ||
    "message";
  const resolveStr = (raw: string) =>
    resolveDeliveryStringExpr(raw, ctx, inputBindings);
  const eventNameExpr = resolveStr(effectiveEventName);

  const payloadExpr = compilePayloadBindingsExpr(inputBindings, ctx, ctx.bodyVar || "{}");

  const targetServerNode = step.clientDeliveryTargetServerId
    ? ctx.allNodes?.find((n) => n.id === step.clientDeliveryTargetServerId)
    : undefined;
  const targetServerComment = targetServerNode
    ? ` (Target Server: ${targetServerNode.data?.label || targetServerNode.type})`
    : "";

  const rawLines: string[] = [];
  if (clientDeliveryProtocol === "SSE") {
    rawLines.push(`// --- Push to Client via Server-Sent Events (SSE)${targetServerComment} ---`);
    rawLines.push(`sseBroadcast(${eventNameExpr}, ${payloadExpr});`);
  } else if (clientDeliveryProtocol === "WEBSOCKET") {
    const sio = clientDeliverySocketIo;
    const primaryRoom = sio?.rooms?.[0] || step.clientDeliveryRoom;
    const nonEmptyEvents = (
      sio?.eventNames !== undefined
        ? sio.eventNames
        : sio?.eventName
          ? [sio.eventName]
          : []
    )
      .map((e) => e.trim())
      .filter((e) => e.length > 0);
    const hasBulkEvents = Boolean(sio?.eventNamesSource?.trim());
    const hasBulkRooms = Boolean(sio?.roomsSource?.trim());
    const hasBulkExceptRooms = Boolean(sio?.exceptRoomsSource?.trim());
    const hasAccessorRoom = Boolean(
      sio?.rooms?.some((r) => r.trim().length > 0 && isKnownAccessor(r, ctx, inputBindings)) ||
      sio?.exceptRooms?.some((r) => r.trim().length > 0 && isKnownAccessor(r, ctx, inputBindings)),
    );
    const hasAdvancedSio = Boolean(
      sio &&
      (sio.action !== "emit" ||
        (sio.scope && sio.scope !== "io") ||
        sio.namespace ||
        hasBulkRooms ||
        hasBulkEvents ||
        hasBulkExceptRooms ||
        hasAccessorRoom ||
        nonEmptyEvents.length > 1 ||
        (sio.rooms && sio.rooms.length > 1) ||
        (sio.exceptRooms && sio.exceptRooms.length > 0) ||
        sio.localOnly ||
        sio.volatile ||
        sio.compress === false ||
        sio.timeoutMs !== undefined ||
        sio.closeConnection ||
        sio.ack?.enabled ||
        hasAnySocketIoEventDeliveryFlags(sio)),
    );
    const nonEmptyRooms = (sio?.rooms || [])
      .map((r) => r.trim())
      .filter((r) => r.length > 0);
    const hasPerRoomPayloads = Boolean(
      !hasBulkRooms &&
      sio?.roomPayloads &&
      nonEmptyRooms.some((r) => (sio.roomPayloads?.[r]?.length ?? 0) > 0),
    );
    const hasPerRoomDeliveryOptions = Boolean(
      !hasBulkRooms &&
      sio?.roomDeliveryOptions &&
      nonEmptyRooms.some((r) => isSocketIoDeliveryOptionConfigured(sio.roomDeliveryOptions?.[r])),
    );
    const roomExpr = primaryRoom ? resolveStr(primaryRoom) : undefined;
    rawLines.push(`// --- Push to Client via WebSocket (Socket.IO v4)${targetServerComment} ---`);

    const emitForEvent = (evExpr: string, evKey?: string): string[] => {
      const evBindings = evKey ? sio?.eventPayloads?.[evKey] : undefined;
      const evPayloadExpr =
        evBindings && evBindings.length > 0
          ? compilePayloadBindingsExpr(evBindings, ctx, payloadExpr, true, inputBindings)
          : payloadExpr;

      const formatRoomItem = (r: string) => {
        const expr = resolveStr(r);
        return isKnownAccessor(r, ctx, inputBindings)
          ? `...(Array.isArray(${expr}) ? ${expr} : ${expr} != null ? [String(${expr})] : [])`
          : expr;
      };

      const emitCall = (callPayloadExpr: string, roomOverride?: string): string => {
        const callRoomExpr = roomOverride
          ? isKnownAccessor(roomOverride, ctx, inputBindings)
            ? undefined
            : resolveStr(roomOverride)
          : primaryRoom && isKnownAccessor(primaryRoom, ctx, inputBindings)
            ? undefined
            : roomExpr;
        const callDeliveryOpts = resolveSocketIoEventDeliveryOptions(sio, evKey, roomOverride);
        const effectiveAction = resolveSocketIoEventAction(sio, callDeliveryOpts);
        if (hasAdvancedSio && sio) {
          const resolvedRooms = roomOverride
            ? [formatRoomItem(roomOverride)]
            : nonEmptyRooms.map(formatRoomItem);
          const effectiveExceptSource =
            callDeliveryOpts.exceptRoomsSource !== undefined
              ? callDeliveryOpts.exceptRoomsSource
              : sio.exceptRoomsSource;
          const hasEffectiveBulkExcept = Boolean(effectiveExceptSource?.trim());
          const effectiveExceptList =
            callDeliveryOpts.exceptRooms !== undefined
              ? callDeliveryOpts.exceptRooms
              : sio.exceptRooms;
          const resolvedExceptRooms = (effectiveExceptList || [])
            .filter((r) => r.trim().length > 0)
            .map(formatRoomItem);
          const optsEntries: string[] = [];
          if (sio.scope) optsEntries.push(`scope: ${JSON.stringify(sio.scope)}`);
          if (sio.action || effectiveAction !== "emit") {
            optsEntries.push(`action: ${JSON.stringify(effectiveAction)}`);
          }
          const effectiveNs =
            callDeliveryOpts.namespace !== undefined
              ? callDeliveryOpts.namespace
              : sio.namespace;
          if (effectiveNs) optsEntries.push(`namespace: ${JSON.stringify(effectiveNs)}`);
          if (sio.roomMethod) optsEntries.push(`roomMethod: ${JSON.stringify(sio.roomMethod)}`);
          if (hasBulkRooms && sio.roomsSource) {
            const roomsArrExpr = resolveStr(sio.roomsSource);
            optsEntries.push(
              `rooms: Array.isArray(${roomsArrExpr}) ? ${roomsArrExpr} : ${roomsArrExpr} != null ? [String(${roomsArrExpr})] : []`,
            );
          } else if (resolvedRooms.length > 0) {
            optsEntries.push(`rooms: [${resolvedRooms.join(", ")}]`);
          }
          if (hasEffectiveBulkExcept && effectiveExceptSource) {
            const exceptArrExpr = resolveStr(effectiveExceptSource);
            optsEntries.push(
              `exceptRooms: Array.isArray(${exceptArrExpr}) ? ${exceptArrExpr} : ${exceptArrExpr} != null ? [String(${exceptArrExpr})] : []`,
            );
          } else if (resolvedExceptRooms.length > 0) {
            optsEntries.push(`exceptRooms: [${resolvedExceptRooms.join(", ")}]`);
          }
          if (callDeliveryOpts.localOnly) optsEntries.push(`localOnly: true`);
          if (callDeliveryOpts.volatile) optsEntries.push(`volatile: true`);
          if (callDeliveryOpts.compress === false) optsEntries.push(`compress: false`);
          if (callDeliveryOpts.timeoutMs !== undefined && callDeliveryOpts.timeoutMs !== "") {
            optsEntries.push(
              `timeoutMs: ${typeof callDeliveryOpts.timeoutMs === "number" ? callDeliveryOpts.timeoutMs : resolveStr(String(callDeliveryOpts.timeoutMs))}`,
            );
          }
          if (sio.closeConnection) optsEntries.push(`closeConnection: true`);
          if (callDeliveryOpts.ack?.enabled) {
            optsEntries.push(`ack: ${JSON.stringify(callDeliveryOpts.ack)}`);
          }
          return `wsBroadcast(${evExpr}, ${callPayloadExpr}, ${callRoomExpr ?? "undefined"}, { ${optsEntries.join(", ")} });`;
        }
        const roomParam = callRoomExpr ? `, ${callRoomExpr}` : "";
        return `wsBroadcast(${evExpr}, ${callPayloadExpr}${roomParam});`;
      };

      if (hasPerRoomPayloads || hasPerRoomDeliveryOptions) {
        return nonEmptyRooms.map((rm) => {
          const rmBindings = sio?.roomPayloads?.[rm];
          const rmPayloadExpr =
            rmBindings && rmBindings.length > 0
              ? compilePayloadBindingsExpr(rmBindings, ctx, evPayloadExpr, true, inputBindings)
              : evPayloadExpr;
          return emitCall(rmPayloadExpr, rm);
        });
      }
      return [emitCall(evPayloadExpr)];
    };

    const hasAccessorEvent = nonEmptyEvents.some((ev) => isKnownAccessor(ev, ctx, inputBindings));
    if (hasBulkEvents && sio?.eventNamesSource) {
      const eventsArrExpr = resolveStr(sio.eventNamesSource);
      rawLines.push(`const _wsEvents = ${eventsArrExpr};`);
      rawLines.push(`for (const _wsEv of (Array.isArray(_wsEvents) ? _wsEvents : _wsEvents != null ? [String(_wsEvents)] : [])) {`);
      for (const line of emitForEvent("String(_wsEv)", sio.eventNamesSource.trim())) {
        rawLines.push(`  ${line}`);
      }
      rawLines.push(`}`);
    } else if (hasAccessorEvent) {
      nonEmptyEvents.forEach((ev, idx) => {
        const expr = resolveStr(ev);
        if (isKnownAccessor(ev, ctx, inputBindings)) {
          const varName = nonEmptyEvents.length > 1 ? `_wsEvents_${idx}` : "_wsEvents";
          rawLines.push(`const ${varName} = ${expr};`);
          rawLines.push(`for (const _wsEv of (Array.isArray(${varName}) ? ${varName} : ${varName} != null ? [String(${varName})] : [])) {`);
          for (const line of emitForEvent("String(_wsEv)", ev)) {
            rawLines.push(`  ${line}`);
          }
          rawLines.push(`}`);
        } else {
          rawLines.push(...emitForEvent(expr, ev));
        }
      });
    } else if (nonEmptyEvents.length > 1) {
      for (const ev of nonEmptyEvents) {
        rawLines.push(...emitForEvent(resolveStr(ev), ev));
      }
    } else {
      rawLines.push(...emitForEvent(eventNameExpr, nonEmptyEvents[0] || effectiveEventName));
    }
  } else if (clientDeliveryProtocol === "API_PUSH") {
    const resolvedServerUrl = targetServerNode
      ? resolveServerWebhookUrl(targetServerNode, step.clientDeliveryTargetEndpointId)
      : undefined;
    const url = JSON.stringify(
      step.clientDeliveryWebhookUrl?.trim() ||
      resolvedServerUrl ||
      "https://example.com/webhook",
    );
    const method = JSON.stringify(step.clientDeliveryWebhookMethod || "POST");
    rawLines.push(`// --- Push to Client via Outbound Webhook${targetServerComment} ---`);
    rawLines.push(`await fetch(${url}, {`);
    rawLines.push(`  method: ${method},`);
    rawLines.push(`  headers: { "Content-Type": "application/json" },`);
    rawLines.push(`  body: JSON.stringify(${payloadExpr}),`);
    rawLines.push(`});`);
  } else {
    const roomParam = step.clientDeliveryRoom
      ? `, ${resolveStr(step.clientDeliveryRoom)}`
      : "";
    rawLines.push(`// --- Push to Client via WebRTC Data Channel${targetServerComment} ---`);
    rawLines.push(`webrtcBroadcast(${eventNameExpr}, ${payloadExpr}${roomParam});`);
  }

  if (outputVariable) {
    rawLines.push(
      `const ${outputVariable} = { delivered: true, event: ${eventNameExpr} };`,
    );
  }

  return rawLines;
}

/**
 * Renders a dedicated `websocket` pipeline step linked to a reusable `WebSocketNode` emitter.
 * Reuses `renderPushToClientStep` while resolving emitter defaults from `ctx.allNodes` and
 * supporting async `wsEmitWithAck` / `wsFetchSockets` assignment to `outputVariable`.
 */
export function renderWebSocketStep(
  step: PipelineStep,
  ctx: PipelineRenderContext,
): string[] {
  const wsNode = step.websocketNodeId
    ? ctx.allNodes?.find((n) => n.id === step.websocketNodeId && n.type === "websocket")
    : undefined;
  const emitter =
    step.websocketResourceId && wsNode?.data?.emitters
      ? wsNode.data.emitters.find((e) => e.id === step.websocketResourceId)
      : undefined;

  const mergedSio = {
    ...(emitter?.socketIo || {}),
    ...(emitter?.deliveryOptions || {}),
    scope:
      step.clientDeliverySocketIo?.scope ||
      emitter?.socketIo?.scope ||
      ("io" as const),
    action:
      step.clientDeliverySocketIo?.action ||
      emitter?.action ||
      emitter?.socketIo?.action ||
      "emit",
    namespace:
      step.clientDeliverySocketIo?.namespace ||
      emitter?.namespace ||
      wsNode?.data?.serverConfig?.namespaces?.[0],
    eventName:
      step.clientDeliverySocketIo?.eventName ||
      emitter?.name ||
      step.clientDeliveryEventName,
    eventNames:
      step.clientDeliverySocketIo?.eventNames &&
      step.clientDeliverySocketIo.eventNames.length > 0
        ? step.clientDeliverySocketIo.eventNames
        : emitter?.eventNames,
    rooms:
      step.clientDeliverySocketIo?.rooms && step.clientDeliverySocketIo.rooms.length > 0
        ? step.clientDeliverySocketIo.rooms
        : emitter?.rooms || [],
    exceptRooms:
      step.clientDeliverySocketIo?.exceptRooms &&
      step.clientDeliverySocketIo.exceptRooms.length > 0
        ? step.clientDeliverySocketIo.exceptRooms
        : emitter?.exceptRooms,
    ...step.clientDeliverySocketIo,
  };

  const normalizedStep: PipelineStep = {
    ...step,
    type: "push_to_client",
    clientDeliveryProtocol: "WEBSOCKET",
    clientDeliveryEventName:
      step.clientDeliveryEventName || mergedSio.eventName || "message",
    clientDeliverySocketIo: mergedSio,
  };

  const effectiveAction = mergedSio.action || "emit";
  const isEmitWithAck =
    effectiveAction === "emitWithAck" ||
    Boolean(mergedSio.ack?.enabled && mergedSio.ack?.mode === "emitWithAck");
  const isFetchSockets = effectiveAction === "fetchSockets";

  if (isEmitWithAck || isFetchSockets) {
    const resolveStr = (raw: string) =>
      resolveDeliveryStringExpr(raw, ctx, step.inputBindings);
    const outputVar = step.outputVariable || "wsResult";
    const eventName = normalizedStep.clientDeliveryEventName || "message";
    const eventExpr = resolveStr(eventName);
    const payloadExpr = compilePayloadBindingsExpr(
      step.inputBindings || [],
      ctx,
      ctx.bodyVar || "{}",
    );
    const room = mergedSio.rooms?.[0] || step.clientDeliveryRoom;
    const roomExpr = room ? resolveStr(room) : "undefined";
    const callDeliveryOpts = resolveSocketIoEventDeliveryOptions(
      mergedSio,
      eventName,
      room,
    );
    const effectiveNs =
      callDeliveryOpts.namespace !== undefined
        ? callDeliveryOpts.namespace
        : mergedSio.namespace;
    const optsParts: string[] = [];
    if (effectiveNs) optsParts.push(`namespace: ${JSON.stringify(effectiveNs)}`);
    if (mergedSio.rooms && mergedSio.rooms.length > 0) {
      optsParts.push(`rooms: [${mergedSio.rooms.map((r) => resolveStr(r)).join(", ")}]`);
    }
    if (mergedSio.timeoutMs !== undefined && mergedSio.timeoutMs !== "") {
      optsParts.push(
        `timeoutMs: ${typeof mergedSio.timeoutMs === "number" ? mergedSio.timeoutMs : resolveStr(String(mergedSio.timeoutMs))}`,
      );
    }
    const optsArg = `{ ${optsParts.join(", ")} }`;
    if (isFetchSockets) {
      return [
        `// --- WebSocket Fetch Connected Sockets ---`,
        `const ${outputVar} = await wsFetchSockets(${roomExpr}, ${optsArg});`,
      ];
    }
    return [
      `// --- WebSocket Emit With Acknowledgement ---`,
      `const ${outputVar} = await wsEmitWithAck(${eventExpr}, ${payloadExpr}, ${roomExpr}, ${optsArg});`,
    ];
  }

  return renderPushToClientStep(normalizedStep, ctx);
}
