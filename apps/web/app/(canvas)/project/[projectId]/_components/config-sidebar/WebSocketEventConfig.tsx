"use client";

import React from "react";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { WebSocketClientEmitterConfig } from "./WebSocketClientEmitterConfig";
import { WebSocketClientListenerConfig } from "./WebSocketClientListenerConfig";
import { WebSocketServerEmitterConfig } from "./WebSocketServerEmitterConfig";
import { WebSocketServerListenerConfig } from "./WebSocketServerListenerConfig";

export { WebSocketClientEmitterConfig } from "./WebSocketClientEmitterConfig";
export { WebSocketClientListenerConfig } from "./WebSocketClientListenerConfig";
export { WebSocketServerEmitterConfig } from "./WebSocketServerEmitterConfig";
export { WebSocketServerListenerConfig } from "./WebSocketServerListenerConfig";

export interface WebSocketEventConfigProps {
  id: string;
  nodeId: string;
  sectionId?: string;
}

/**
 * Routes WebSocket event configuration to one of the 4 dedicated configs:
 * - Server (`socket.io`): `WebSocketServerEmitterConfig` / `WebSocketServerListenerConfig`
 * - Client (`socket.io-client`): `WebSocketClientEmitterConfig` / `WebSocketClientListenerConfig`
 */
export const WebSocketEventConfig: React.FC<WebSocketEventConfigProps> = ({
  id,
  nodeId,
  sectionId,
}) => {
  const wsNode = useBackendCanvasStore((s) =>
    s.nodes.find((n) => n.id === nodeId),
  );
  const data = wsNode?.data;

  if (sectionId === "clientEmitter") {
    return <WebSocketClientEmitterConfig id={id} nodeId={nodeId} />;
  }
  if (sectionId === "clientListener") {
    return <WebSocketClientListenerConfig id={id} nodeId={nodeId} />;
  }
  if (sectionId === "emitter") {
    return <WebSocketServerEmitterConfig id={id} nodeId={nodeId} />;
  }
  if (sectionId === "listener") {
    return <WebSocketServerListenerConfig id={id} nodeId={nodeId} />;
  }

  if (data?.emitters?.some((e) => e.id === id)) {
    return <WebSocketServerEmitterConfig id={id} nodeId={nodeId} />;
  }
  if (data?.listeners?.some((l) => l.id === id)) {
    return <WebSocketServerListenerConfig id={id} nodeId={nodeId} />;
  }
  if (data?.clientEmitters?.some((e) => e.id === id)) {
    return <WebSocketClientEmitterConfig id={id} nodeId={nodeId} />;
  }
  if (data?.clientListeners?.some((l) => l.id === id)) {
    return <WebSocketClientListenerConfig id={id} nodeId={nodeId} />;
  }

  return <WebSocketServerEmitterConfig id={id} nodeId={nodeId} />;
};
