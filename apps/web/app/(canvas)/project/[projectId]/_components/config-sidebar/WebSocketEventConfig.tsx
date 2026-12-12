"use client";

import React from "react";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { WebSocketClientEventConfig } from "./WebSocketClientEventConfig";
import { WebSocketServerEventConfig } from "./WebSocketServerEventConfig";

export { WebSocketClientEventConfig } from "./WebSocketClientEventConfig";
export { WebSocketServerEventConfig } from "./WebSocketServerEventConfig";

export interface WebSocketEventConfigProps {
  id: string;
  nodeId: string;
  sectionId?: string;
}

/**
 * Routes WebSocket event configuration to either the dedicated client config
 * (`WebSocketClientEventConfig`) or server config (`WebSocketServerEventConfig`).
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

  const isExplicitClient =
    sectionId === "clientEmitter" || sectionId === "clientListener";
  const isExplicitServer =
    sectionId === "emitter" || sectionId === "listener";

  const hasServerMatch =
    Boolean(data?.emitters?.some((e) => e.id === id)) ||
    Boolean(data?.listeners?.some((l) => l.id === id));
  const hasClientMatch =
    Boolean(data?.clientEmitters?.some((e) => e.id === id)) ||
    Boolean(data?.clientListeners?.some((l) => l.id === id));

  const isClient =
    isExplicitClient ||
    (!isExplicitServer && !hasServerMatch && hasClientMatch);

  if (isClient) {
    return (
      <WebSocketClientEventConfig id={id} nodeId={nodeId} sectionId={sectionId} />
    );
  }

  return (
    <WebSocketServerEventConfig id={id} nodeId={nodeId} sectionId={sectionId} />
  );
};
