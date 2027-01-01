import { create } from "zustand";

export interface TsDiagnosticItem {
  code: number;
  message: string;
  line: number;
  bodyLine: number;
  column: number;
  severity: "error" | "warning";
  snippetKey?: string;
}

interface TransformerDiagnosticsState {
  diagnosticsByNodeId: Record<string, TsDiagnosticItem[]>;
  setDiagnostics: (nodeId: string, items: TsDiagnosticItem[]) => void;
  clearDiagnostics: (nodeId: string) => void;
}

const EMPTY_DIAGNOSTICS: TsDiagnosticItem[] = [];

export const useTransformerDiagnosticsStore = create<TransformerDiagnosticsState>(
  (set) => ({
    diagnosticsByNodeId: {},
    setDiagnostics: (nodeId, items) =>
      set((state) => {
        const prev = state.diagnosticsByNodeId[nodeId] ?? EMPTY_DIAGNOSTICS;
        if (
          prev.length === items.length &&
          prev.every(
            (p, idx) =>
              p.code === items[idx]?.code &&
              p.line === items[idx]?.line &&
              p.column === items[idx]?.column &&
              p.message === items[idx]?.message &&
              p.snippetKey === items[idx]?.snippetKey,
          )
        ) {
          return state;
        }
        return {
          diagnosticsByNodeId: {
            ...state.diagnosticsByNodeId,
            [nodeId]: items,
          },
        };
      }),
    clearDiagnostics: (nodeId) =>
      set((state) => {
        if (!(nodeId in state.diagnosticsByNodeId)) return state;
        const next = { ...state.diagnosticsByNodeId };
        delete next[nodeId];
        return { diagnosticsByNodeId: next };
      }),
  }),
);
