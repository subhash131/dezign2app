// ═══════════════════════════════════════════════════════════════
// MODULE: PushToClientStepRenderer
// LAYER:  generators / routeGenerator / pipeline / renderers
// EMITS:  Real-time client delivery (SSE, WebSocket, WebRTC, API_PUSH webhook)
// ═══════════════════════════════════════════════════════════════

import { PipelineStep } from "@workspace/canvas/types";
import { PipelineRenderContext } from "../types";
import { resolveBinding } from "../sourceResolver";
import { compileTemplateString, resolveTemplateToken } from "../../jsonInterpolation";

function isKnownAccessor(raw: string, ctx: PipelineRenderContext): boolean {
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
  const dotIdx = trimmed.indexOf(".");
  const head = dotIdx > 0 ? trimmed.substring(0, dotIdx) : trimmed;
  for (const [stepId, outVar] of ctx.priorOutputs.entries()) {
    if (stepId === head || outVar.toLowerCase() === head.toLowerCase()) {
      return true;
    }
  }
  return false;
}

function resolveDeliveryStringExpr(raw: string, ctx: PipelineRenderContext): string {
  const trimmed = raw.trim();
  if (isKnownAccessor(trimmed, ctx)) {
    return resolveTemplateToken(trimmed, ctx);
  }
  return compileTemplateString(trimmed, ctx);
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
    (clientDeliveryProtocol === "WEBSOCKET" ? clientDeliverySocketIo?.eventName : undefined) ||
    clientDeliveryEventName ||
    "message";
  const eventNameExpr = resolveDeliveryStringExpr(effectiveEventName, ctx);

  const spreadBinding = inputBindings.find(
    (b) =>
      b.argName === "_spread" ||
      b.argName === "..." ||
      ((b.argName === "payload" || b.argName === "data") &&
        (!b.source || !("field" in b.source) || !b.source.field || b.source.field.trim() === "") &&
        inputBindings.some(
          (other) =>
            other !== b &&
            other.argName !== "_spread" &&
            other.argName !== "...",
        )),
  );

  const fieldBindings = inputBindings.filter((b) => b !== spreadBinding);

  let payloadExpr: string;
  const firstClientField = fieldBindings[0];
  const firstClientFieldSourceField =
    firstClientField?.source && "field" in firstClientField.source
      ? firstClientField.source.field
      : undefined;
  if (
    fieldBindings.length === 1 &&
    firstClientField &&
    !spreadBinding &&
    (!firstClientFieldSourceField || firstClientFieldSourceField.trim() === "") &&
    (firstClientField.argName === "payload" ||
      firstClientField.argName === "data" ||
      firstClientField.argName === "message")
  ) {
    payloadExpr = resolveBinding(firstClientField, ctx);
  } else if (fieldBindings.length > 0 || spreadBinding) {
    const fieldsStr = fieldBindings
      .map((b) => `    ${b.argName}: ${resolveBinding(b, ctx)},`)
      .join("\n");
    if (spreadBinding) {
      const baseExpr = resolveBinding(spreadBinding, ctx);
      payloadExpr = fieldsStr
        ? `{\n    ...${baseExpr},\n${fieldsStr}\n  }`
        : `{\n    ...${baseExpr}\n  }`;
    } else {
      payloadExpr = `{\n${fieldsStr}\n  }`;
    }
  } else {
    payloadExpr = ctx.bodyVar || "{}";
  }

  const rawLines: string[] = [];
  if (clientDeliveryProtocol === "SSE") {
    rawLines.push(`// --- Push to Client via Server-Sent Events (SSE) ---`);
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
    const hasAdvancedSio = Boolean(
      sio &&
        (sio.action !== "emit" ||
          (sio.scope && sio.scope !== "io") ||
          sio.namespace ||
          hasBulkRooms ||
          hasBulkEvents ||
          nonEmptyEvents.length > 1 ||
          (sio.rooms && sio.rooms.length > 1) ||
          (sio.exceptRooms && sio.exceptRooms.length > 0) ||
          sio.localOnly ||
          sio.volatile ||
          sio.compress === false ||
          sio.timeoutMs !== undefined ||
          sio.closeConnection ||
          sio.ack?.enabled),
    );
    const roomExpr = primaryRoom ? resolveDeliveryStringExpr(primaryRoom, ctx) : undefined;
    rawLines.push(`// --- Push to Client via WebSocket (Socket.IO v4) ---`);

    const emitForEvent = (evExpr: string): string => {
      if (hasAdvancedSio && sio) {
        const resolvedRooms = (sio.rooms || [])
          .filter((r) => r.trim().length > 0)
          .map((r) => resolveDeliveryStringExpr(r, ctx));
        const resolvedExceptRooms = (sio.exceptRooms || [])
          .filter((r) => r.trim().length > 0)
          .map((r) => resolveDeliveryStringExpr(r, ctx));
        const optsEntries: string[] = [];
        if (sio.scope) optsEntries.push(`scope: ${JSON.stringify(sio.scope)}`);
        if (sio.action) optsEntries.push(`action: ${JSON.stringify(sio.action)}`);
        if (sio.namespace) optsEntries.push(`namespace: ${JSON.stringify(sio.namespace)}`);
        if (sio.roomMethod) optsEntries.push(`roomMethod: ${JSON.stringify(sio.roomMethod)}`);
        if (hasBulkRooms && sio.roomsSource) {
          const roomsArrExpr = resolveDeliveryStringExpr(sio.roomsSource, ctx);
          optsEntries.push(`rooms: Array.isArray(${roomsArrExpr}) ? ${roomsArrExpr} : []`);
        } else if (resolvedRooms.length > 0) {
          optsEntries.push(`rooms: [${resolvedRooms.join(", ")}]`);
        }
        if (resolvedExceptRooms.length > 0) {
          optsEntries.push(`exceptRooms: [${resolvedExceptRooms.join(", ")}]`);
        }
        if (sio.localOnly) optsEntries.push(`localOnly: true`);
        if (sio.volatile) optsEntries.push(`volatile: true`);
        if (sio.compress === false) optsEntries.push(`compress: false`);
        if (sio.timeoutMs !== undefined && sio.timeoutMs !== "") {
          optsEntries.push(
            `timeoutMs: ${typeof sio.timeoutMs === "number" ? sio.timeoutMs : resolveDeliveryStringExpr(String(sio.timeoutMs), ctx)}`,
          );
        }
        if (sio.closeConnection) optsEntries.push(`closeConnection: true`);
        if (sio.ack?.enabled) optsEntries.push(`ack: ${JSON.stringify(sio.ack)}`);
        return `wsBroadcast(${evExpr}, ${payloadExpr}, ${roomExpr ?? "undefined"}, { ${optsEntries.join(", ")} });`;
      }
      const roomParam = roomExpr ? `, ${roomExpr}` : "";
      return `wsBroadcast(${evExpr}, ${payloadExpr}${roomParam});`;
    };

    if (hasBulkEvents && sio?.eventNamesSource) {
      const eventsArrExpr = resolveDeliveryStringExpr(sio.eventNamesSource, ctx);
      rawLines.push(`const _wsEvents = ${eventsArrExpr};`);
      rawLines.push(`for (const _wsEv of (Array.isArray(_wsEvents) ? _wsEvents : [])) {`);
      rawLines.push(`  ${emitForEvent("String(_wsEv)")}`);
      rawLines.push(`}`);
    } else if (nonEmptyEvents.length > 1) {
      for (const ev of nonEmptyEvents) {
        rawLines.push(emitForEvent(resolveDeliveryStringExpr(ev, ctx)));
      }
    } else {
      rawLines.push(emitForEvent(eventNameExpr));
    }
  } else if (clientDeliveryProtocol === "API_PUSH") {
    const url = JSON.stringify(step.clientDeliveryWebhookUrl || "https://example.com/webhook");
    const method = JSON.stringify(step.clientDeliveryWebhookMethod || "POST");
    rawLines.push(`// --- Push to Client via Outbound Webhook ---`);
    rawLines.push(`await fetch(${url}, {`);
    rawLines.push(`  method: ${method},`);
    rawLines.push(`  headers: { "Content-Type": "application/json" },`);
    rawLines.push(`  body: JSON.stringify(${payloadExpr}),`);
    rawLines.push(`});`);
  } else {
    const roomParam = step.clientDeliveryRoom
      ? `, ${resolveDeliveryStringExpr(step.clientDeliveryRoom, ctx)}`
      : "";
    rawLines.push(`// --- Push to Client via WebRTC Data Channel ---`);
    rawLines.push(`webrtcBroadcast(${eventNameExpr}, ${payloadExpr}${roomParam});`);
  }

  if (outputVariable) {
    rawLines.push(
      `const ${outputVariable} = { delivered: true, event: ${eventNameExpr} };`,
    );
  }

  return rawLines;
}
