"use client";

import React, { createContext, useContext } from "react";
import type { BackendEdge, BackendNode } from "@/types/canvas";

type NodeEnvVarList = NonNullable<BackendNode["data"]["envVars"]>;

export interface StudioPersistenceActions {
  addNode: (node: Omit<BackendNode, "fractionalIndex">) => void;
  updateNode: (id: string, changes: Partial<BackendNode>) => void;
  addEdge: (edge: Omit<BackendEdge, "fractionalIndex">) => void;
  patchNodeEnvVars: (targetNodeId: string, nextEnvVars: NodeEnvVarList) => void;
}

const StudioPersistenceContext = createContext<StudioPersistenceActions | null>(
  null,
);

export function StudioPersistenceProvider({
  value,
  children,
}: {
  value: StudioPersistenceActions;
  children: React.ReactNode;
}) {
  return (
    <StudioPersistenceContext.Provider value={value}>
      {children}
    </StudioPersistenceContext.Provider>
  );
}

/**
 * Returns direct Convex-backed persistence callbacks provided by `LangGraphStudioView`
 * when available, or `null` when rendered in standalone unit tests.
 */
export function useStudioPersistenceActions(): StudioPersistenceActions | null {
  return useContext(StudioPersistenceContext);
}
