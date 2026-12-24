// ═══════════════════════════════════════════════════════════════
// MODULE: NextjsWebAppRtcEmittersGenerator
// LAYER:  webClients / nextjs / v16
// EMITS:  lib/rtc-emitters.ts — WebRTC ICE helpers & typed data-channel emitters
// ═══════════════════════════════════════════════════════════════

import { getWebRtcEmitterFunctionName } from "@workspace/canvas";
import {
  BackendNode,
  CompiledFile,
  FrontendActionStepDraft,
  PageSection,
  UIEventItem,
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
      return "Record<string, RtcJsonValue>";
    case "array":
      return "RtcJsonValue[]";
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
    : "RtcClientEmitter";
}

function collectWebPageRtcEmitSteps(
  steps: FrontendActionStepDraft[] | undefined,
  acc: FrontendActionStepDraft[] = [],
): FrontendActionStepDraft[] {
  if (!steps || !Array.isArray(steps)) return acc;
  for (const s of steps) {
    if (!s) continue;
    if (s.type === "webrtc_emit") {
      acc.push(s);
    }
    if (s.thenSteps) collectWebPageRtcEmitSteps(s.thenSteps, acc);
    if (s.elseSteps) collectWebPageRtcEmitSteps(s.elseSteps, acc);
    if (s.onExecutingSteps) collectWebPageRtcEmitSteps(s.onExecutingSteps, acc);
    if (s.onSuccessSteps) collectWebPageRtcEmitSteps(s.onSuccessSteps, acc);
    if (s.onErrorSteps) collectWebPageRtcEmitSteps(s.onErrorSteps, acc);
  }
  return acc;
}

/**
 * Generates `lib/rtc-emitters.ts` inside the Next.js Web Client when a `WebRtcNode`
 * defines `rtcClientEmitters` or any `WebPageNode` invokes a `webrtc_emit` action step.
 */
export function generateWebAppRtcEmittersFile(
  allNodes: BackendNode[],
): CompiledFile | null {
  const rtcNodes = allNodes.filter((n) => n.type === "webrtc");
  const webPages = allNodes.filter((n) => n.type === "webPage");

  const collectedSteps: FrontendActionStepDraft[] = [];
  for (const page of webPages) {
    const sections = page.data?.sections || [];
    for (const sec of sections) {
      for (const act of sec.actions || []) {
        collectWebPageRtcEmitSteps(act.actionSteps, collectedSteps);
      }
    }
    for (const ev of page.data?.events || []) {
      collectWebPageRtcEmitSteps(ev.actionSteps, collectedSteps);
    }
    collectWebPageRtcEmitSteps(
      page.data?.unmountCleanup?.actionSteps,
      collectedSteps,
    );
    for (const conn of page.data?.realtimeConnections || []) {
      collectWebPageRtcEmitSteps(conn.actionSteps, collectedSteps);
    }
  }

  const hasClientEmitters = rtcNodes.some(
    (n) => (n.data?.rtcClientEmitters || []).length > 0,
  );
  if (!hasClientEmitters && collectedSteps.length === 0) {
    return null;
  }

  interface CollectedClientRtcEmitter {
    fnName: string;
    eventName: string;
    channelKind: string;
    channelLabel: string;
    defaultRoom?: string;
    ordered?: boolean;
    maxRetransmits?: number;
    fields: Array<{ name: string; type: string; required: boolean }>;
  }

  const collected = new Map<string, CollectedClientRtcEmitter>();
  const usedFnNames = new Set<string>();

  const registerEmitter = (
    emitter: Partial<WebRtcEmitterItem> | undefined,
    stepOverride?: FrontendActionStepDraft,
  ) => {
    const rawName =
      emitter?.name ||
      stepOverride?.webrtcEmitterName ||
      stepOverride?.name ||
      "signal";
    const fnBase =
      stepOverride?.functionRef?.name ||
      getWebRtcEmitterFunctionName(rawName, "client");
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
        : (stepOverride?.webrtcBindings || [])
            .map((b) => b.argName?.trim())
            .filter((n): n is string => Boolean(n))
            .map((name) => ({ name, type: "json", required: false }));

    collected.set(fnName, {
      fnName,
      eventName: rawName,
      channelKind: emitter?.channelKind || "data_channel",
      channelLabel: emitter?.dataChannelLabel || rawName,
      defaultRoom: emitter?.rooms?.[0],
      ordered: emitter?.ordered,
      maxRetransmits: emitter?.maxRetransmits,
      fields: fields.filter((f) => f.name.length > 0),
    });
  };

  for (const rtcNode of rtcNodes) {
    for (const em of rtcNode.data?.rtcClientEmitters || []) {
      registerEmitter(em);
    }
  }

  for (const step of collectedSteps) {
    const rtcNode = step.webrtcNodeId
      ? rtcNodes.find((n) => n.id === step.webrtcNodeId)
      : rtcNodes[0];
    const allEmitters = rtcNode
      ? [
          ...(rtcNode.data?.rtcClientEmitters || []),
          ...(rtcNode.data?.rtcEmitters || []),
        ]
      : [];
    const matched = step.webrtcEmitterId
      ? allEmitters.find((e) => e.id === step.webrtcEmitterId)
      : allEmitters.find((e) => e.name === step.webrtcEmitterName);
    registerEmitter(matched, step);
  }

  const firstRtcNode = rtcNodes[0];
  const configuredIceServers = firstRtcNode?.data?.rtcServerConfig?.iceServers || [
    { urls: "stun:stun.l.google.com:19302" },
  ];
  const serverCfg = firstRtcNode?.data?.rtcServerConfig || {};
  const clientCfg = firstRtcNode?.data?.rtcClientConfig || {};

  const blocks: string[] = [
    `// Generated WebRTC peer & data-channel emitter helpers`,
    ``,
    `export type RtcJsonValue =`,
    `  | string`,
    `  | number`,
    `  | boolean`,
    `  | null`,
    `  | { [key: string]: RtcJsonValue | undefined }`,
    `  | RtcJsonValue[];`,
    ``,
    `export const RTC_ICE_SERVERS: RTCIceServer[] = ${JSON.stringify(configuredIceServers, null, 2)};`,
    ``,
    `export function createRtcPeerConnection(overrides: RTCConfiguration = {}): RTCPeerConnection {`,
    `  const envStun = typeof process !== "undefined" ? process.env.NEXT_PUBLIC_WEBRTC_ICE_URL : undefined;`,
    `  const iceServers = envStun ? [{ urls: envStun }, ...RTC_ICE_SERVERS] : RTC_ICE_SERVERS;`,
    `  return new RTCPeerConnection({`,
    `    iceServers,`,
    ...(serverCfg.iceTransportPolicy ? [`    iceTransportPolicy: ${JSON.stringify(serverCfg.iceTransportPolicy)},`] : []),
    ...(serverCfg.bundlePolicy ? [`    bundlePolicy: ${JSON.stringify(serverCfg.bundlePolicy)},`] : []),
    ...(serverCfg.rtcpMuxPolicy ? [`    rtcpMuxPolicy: ${JSON.stringify(serverCfg.rtcpMuxPolicy)},`] : []),
    ...(typeof clientCfg.iceCandidatePoolSize === "number" ? [`    iceCandidatePoolSize: ${clientCfg.iceCandidatePoolSize},`] : []),
    `    ...overrides,`,
    `  });`,
    `}`,
    ``,
    `declare global {`,
    `  interface Window {`,
    `    __dezignRtcChannels?: Record<string, RTCDataChannel>;`,
    `    __dezignRtcSignalingEmit?: (eventName: string, payload: RtcJsonValue) => void;`,
    `  }`,
    `}`,
    ``,
    `function dispatchRtcDebugLog(type: string, label: string, payload?: RtcJsonValue): void {`,
    `  if (typeof window === "undefined" || process.env.NEXT_PUBLIC_ENABLE_DEBUG_LOGS !== "true") return;`,
    `  try {`,
    `    window.dispatchEvent(new CustomEvent("dezign:layout-log", {`,
    `      detail: { type, label, timestamp: new Date().toISOString(), payload },`,
    `    }));`,
    `  } catch {`,
    `    // Ignore debug dispatch failures outside browser contexts`,
    `  }`,
    `}`,
    ``,
    `async function transmitRtcPayload(`,
    `  channelLabel: string,`,
    `  eventName: string,`,
    `  payload: RtcJsonValue,`,
    `): Promise<{ delivered: boolean; transport: "dataChannel" | "signaling" | "queued"; event: string }> {`,
    `  if (typeof window !== "undefined") {`,
    `    const dc = window.__dezignRtcChannels?.[channelLabel];`,
    `    if (dc && dc.readyState === "open") {`,
    `      dc.send(JSON.stringify({ event: eventName, data: payload }));`,
    `      dispatchRtcDebugLog("webrtc_emit", eventName, payload);`,
    `      return { delivered: true, transport: "dataChannel", event: eventName };`,
    `    }`,
    `    if (window.__dezignRtcSignalingEmit) {`,
    `      window.__dezignRtcSignalingEmit(eventName, payload);`,
    `      dispatchRtcDebugLog("webrtc_emit", eventName, payload);`,
    `      return { delivered: true, transport: "signaling", event: eventName };`,
    `    }`,
    `  }`,
    `  dispatchRtcDebugLog("webrtc_emit", eventName, payload);`,
    `  return { delivered: false, transport: "queued", event: eventName };`,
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
        : [`  [key: string]: RtcJsonValue | undefined;`];

    blocks.push(
      ``,
      `export interface ${interfaceName} {`,
      ...fieldLines,
      `}`,
      ``,
      `export async function ${item.fnName}(payload: ${interfaceName} = {}) {`,
      `  return transmitRtcPayload(${JSON.stringify(item.channelLabel)}, ${JSON.stringify(item.eventName)}, payload);`,
      `}`,
    );
  }

  return {
    filename: "lib/rtc-emitters.ts",
    language: "typescript",
    content: blocks.join("\n") + "\n",
  };
}
