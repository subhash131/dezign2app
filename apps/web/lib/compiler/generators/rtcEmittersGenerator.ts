// ═══════════════════════════════════════════════════════════════
// MODULE: RtcEmittersGenerator
// LAYER:  generators
// EMITS:  src/lib/rtcEmitters.ts — typed WebRTC signaling & data-channel helpers
// ═══════════════════════════════════════════════════════════════

import { getWebRtcEmitterFunctionName } from "@workspace/canvas";
import {
  AnyMessagingResource,
  BackendNode,
  CompiledFile,
  Endpoint,
  PipelineStep,
  WebRtcEmitterItem,
} from "@workspace/canvas/types";

function mapFieldTypeToTs(fieldType?: string): string {
  switch ((fieldType || "string").toLowerCase()) {
    case "number":
    case "int":
    case "float":
    case "integer":
      return "number";
    case "boolean":
    case "bool":
      return "boolean";
    case "object":
    case "json":
      return "Record<string, JsonValue>";
    case "array":
      return "JsonValue[]";
    default:
      return "string";
  }
}

function toPascal(str: string): string {
  const cleaned = str
    .replace(/[^a-zA-Z0-9]+(.)/g, (_, chr: string) => chr.toUpperCase())
    .replace(/[^a-zA-Z0-9]/g, "");
  return cleaned
    ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
    : "RtcEmitter";
}

function collectWebRtcEmitSteps(
  steps: PipelineStep[] | undefined,
  acc: PipelineStep[] = [],
): PipelineStep[] {
  if (!steps || !Array.isArray(steps)) return acc;
  for (const step of steps) {
    if (!step || step.enabled === false) continue;
    if (step.type === "webrtc_emit") {
      acc.push(step);
    }
    if (step.thenSteps) collectWebRtcEmitSteps(step.thenSteps, acc);
    if (step.elseSteps) collectWebRtcEmitSteps(step.elseSteps, acc);
    if (step.trySteps) collectWebRtcEmitSteps(step.trySteps, acc);
    if (step.catchSteps) collectWebRtcEmitSteps(step.catchSteps, acc);
    if (step.loopBody) collectWebRtcEmitSteps(step.loopBody, acc);
    if (step.cacheMissSteps) collectWebRtcEmitSteps(step.cacheMissSteps, acc);
    if (step.switchCases) {
      step.switchCases.forEach((c) => collectWebRtcEmitSteps(c.steps, acc));
    }
    if (step.switchDefault) collectWebRtcEmitSteps(step.switchDefault, acc);
    if (step.parallelBranches) {
      step.parallelBranches.forEach((b) => collectWebRtcEmitSteps(b.steps, acc));
    }
  }
  return acc;
}

function getServiceRtcEmitSteps(
  serviceNode: BackendNode | undefined,
  endpoints: (Endpoint & { nodeId?: string })[] = [],
  events: (AnyMessagingResource & { nodeId?: string })[] = [],
): PipelineStep[] {
  if (!serviceNode) return [];
  const label = serviceNode.data?.label?.toLowerCase();
  const matchesService = (nodeId?: string) =>
    Boolean(
      nodeId &&
        (nodeId === serviceNode.id ||
          (label && nodeId.toLowerCase() === label)),
    );

  const steps: PipelineStep[] = [];
  for (const ep of endpoints) {
    if (ep.nodeId && !matchesService(ep.nodeId)) continue;
    collectWebRtcEmitSteps(ep.pipelineSteps, steps);
  }
  for (const ep of serviceNode.data?.endpoints || []) {
    collectWebRtcEmitSteps(ep.pipelineSteps, steps);
  }
  for (const ev of events) {
    if (ev.nodeId && !matchesService(ev.nodeId)) continue;
    collectWebRtcEmitSteps(ev.pipelineSteps, steps);
  }
  for (const ev of serviceNode.data?.consumedEvents || []) {
    collectWebRtcEmitSteps(ev.pipelineSteps, steps);
  }
  return steps;
}

function resolveRtcEmitterTarget(
  step: PipelineStep,
  rtcNodes: BackendNode[],
): { rtcNode?: BackendNode; emitter?: WebRtcEmitterItem } {
  const rtcNode = step.webrtcNodeId
    ? rtcNodes.find((n) => n.id === step.webrtcNodeId)
    : rtcNodes[0];
  if (!rtcNode) return {};
  const allEmitters = [
    ...(rtcNode.data?.rtcEmitters || []),
    ...(rtcNode.data?.rtcClientEmitters || []),
  ];
  const emitter = step.webrtcResourceId
    ? allEmitters.find((em) => em.id === step.webrtcResourceId)
    : allEmitters.find((em) => em.name === step.name);
  return { rtcNode, emitter };
}

/**
 * Generates `src/lib/rtcEmitters.ts` exporting typed async functions for each
 * WebRTC emitter invoked by `webrtc_emit` pipeline steps in a service.
 */
export function generateRtcEmittersFile(
  serviceNode: BackendNode | undefined,
  endpoints: (Endpoint & { nodeId?: string })[] = [],
  events: (AnyMessagingResource & { nodeId?: string })[] = [],
  allNodes: BackendNode[] = [],
): CompiledFile | null {
  const emitSteps = getServiceRtcEmitSteps(serviceNode, endpoints, events);
  const rtcNodes = allNodes.filter((n) => n.type === "webrtc");
  const hostedRtcNodes = serviceNode
    ? rtcNodes.filter(
        (n) =>
          n.data?.attachMode !== "standalone" &&
          n.data?.rtcServerConfig?.attachMode !== "standalone" &&
          n.data?.hostServiceNodeId === serviceNode.id,
      )
    : [];

  if (emitSteps.length === 0 && hostedRtcNodes.length === 0) {
    return null;
  }

  interface CollectedRtcEmitter {
    fnName: string;
    eventName: string;
    label: string;
    channelKind: string;
    defaultRoom?: string;
    fields: Array<{ name: string; type: string; required: boolean }>;
  }

  const collected = new Map<string, CollectedRtcEmitter>();
  const usedFnNames = new Set<string>();

  const registerEmitter = (
    rawName: string,
    fnBase: string,
    emitter: WebRtcEmitterItem | undefined,
    fallbackFields: Array<{ name: string; type: string; required: boolean }>,
    fallbackRoom?: string,
  ) => {
    let fnName = fnBase;
    if (usedFnNames.has(fnName) && !collected.has(fnName)) {
      let i = 2;
      while (usedFnNames.has(`${fnBase}${i}`)) i++;
      fnName = `${fnBase}${i}`;
    }
    if (collected.has(fnName)) return;
    usedFnNames.add(fnName);

    const fields =
      emitter?.payloadSchema?.fields && emitter.payloadSchema.fields.length > 0
        ? emitter.payloadSchema.fields.map((f) => ({
            name: f.name.trim(),
            type: mapFieldTypeToTs(f.type),
            required: Boolean(f.required),
          }))
        : fallbackFields;

    collected.set(fnName, {
      fnName,
      eventName: rawName,
      label: emitter?.description || rawName,
      channelKind: emitter?.channelKind || "data_channel",
      defaultRoom: emitter?.rooms?.[0] || fallbackRoom,
      fields: fields.filter((f) => f.name.length > 0),
    });
  };

  for (const step of emitSteps) {
    const { emitter } = resolveRtcEmitterTarget(step, rtcNodes);
    const rawName = emitter?.name || step.clientDeliveryEventName || step.name || "signal";
    const fnBase =
      step.functionRef?.name ||
      getWebRtcEmitterFunctionName(rawName, "server");
    const fallbackFields = (step.inputBindings || [])
      .map((b) => b.argName?.trim())
      .filter((name): name is string => Boolean(name))
      .map((name) => ({ name, type: "json", required: false }));
    registerEmitter(rawName, fnBase, emitter, fallbackFields, step.clientDeliveryRoom);
  }

  for (const rtcNode of hostedRtcNodes) {
    for (const emitter of rtcNode.data?.rtcEmitters || []) {
      const rawName = emitter.name || "signal";
      const fnBase = getWebRtcEmitterFunctionName(rawName, "server");
      registerEmitter(rawName, fnBase, emitter, [], emitter.rooms?.[0]);
    }
  }

  if (collected.size === 0) return null;

  const firstRtcNode = hostedRtcNodes[0] || rtcNodes[0];
  const configuredIceServers = firstRtcNode?.data?.rtcServerConfig?.iceServers || [
    { urls: "stun:stun.l.google.com:19302" },
  ];

  const blocks: string[] = [
    `import { webrtcBroadcast } from "./websocket";`,
    `import type { JsonValue } from "./realtimeTypes";`,
    ``,
    `export interface RtcIceServerConfig {`,
    `  urls: string | string[];`,
    `  username?: string;`,
    `  credential?: string;`,
    `}`,
    ``,
    `export const RTC_ICE_SERVERS: RtcIceServerConfig[] = ${JSON.stringify(configuredIceServers, null, 2)};`,
    ``,
    `export function getRtcIceConfiguration(): { iceServers: RtcIceServerConfig[] } {`,
    `  const envIce = process.env.WEBRTC_ICE_SERVER_URL?.trim();`,
    `  if (!envIce) return { iceServers: RTC_ICE_SERVERS };`,
    `  return {`,
    `    iceServers: [`,
    `      {`,
    `        urls: envIce,`,
    `        ...(process.env.WEBRTC_TURN_USERNAME ? { username: process.env.WEBRTC_TURN_USERNAME } : {}),`,
    `        ...(process.env.WEBRTC_TURN_CREDENTIAL ? { credential: process.env.WEBRTC_TURN_CREDENTIAL } : {}),`,
    `      },`,
    `      ...RTC_ICE_SERVERS,`,
    `    ],`,
    `  };`,
    `}`,
  ];

  for (const item of collected.values()) {
    const pascal = toPascal(item.fnName);
    const interfaceName = `${pascal}Payload`;
    const fieldLines =
      item.fields.length > 0
        ? item.fields.map(
            (f) => `  ${f.name}${f.required ? "" : "?"}: ${f.type};`,
          )
        : [`  [key: string]: JsonValue | undefined;`];

    const roomExpr = item.defaultRoom
      ? `options?.room ?? ${JSON.stringify(item.defaultRoom)}`
      : `options?.room`;

    blocks.push(
      ``,
      `/**`,
      ` * WebRTC payload for channel "${item.eventName}" (${item.channelKind}): ${item.label}`,
      ` */`,
      `export interface ${interfaceName} {`,
      ...fieldLines,
      `}`,
      ``,
      `export interface ${pascal}Options {`,
      `  room?: string;`,
      `  peerId?: string;`,
      `}`,
      ``,
      `export async function ${item.fnName}(`,
      `  payload: ${interfaceName} = {},`,
      `  options?: ${pascal}Options,`,
      `): Promise<{ delivered: boolean; event: string; channelKind: string; room?: string }> {`,
      `  const targetRoom = ${roomExpr};`,
      `  const wirePayload: Record<string, JsonValue | undefined> = options?.peerId ? { ...payload, peerId: options.peerId } : { ...payload };`,
      `  webrtcBroadcast(${JSON.stringify(item.eventName)}, wirePayload, targetRoom);`,
      `  return {`,
      `    delivered: true,`,
      `    event: ${JSON.stringify(item.eventName)},`,
      `    channelKind: ${JSON.stringify(item.channelKind)},`,
      `    ...(targetRoom ? { room: targetRoom } : {}),`,
      `  };`,
      `}`,
    );
  }

  return {
    filename: "src/lib/rtcEmitters.ts",
    language: "typescript",
    content: blocks.join("\n") + "\n",
  };
}
