import type { EventTimingConfig, UIEventItem } from "@workspace/canvas/types";

export interface ResolvedEventTiming {
  mode: "debounce" | "throttle";
  delayMs: number;
}

export function resolveEventTiming(action?: UIEventItem): ResolvedEventTiming | null {
  const tc: EventTimingConfig | undefined = action?.timingConfig;
  if (tc && (tc.mode === "debounce" || tc.mode === "throttle") && tc.delayMs > 0) {
    return { mode: tc.mode, delayMs: Math.round(tc.delayMs) };
  }
  if (action?.event === "effect" && (action.effectConfig?.debounceMs ?? 0) > 0) {
    return { mode: "debounce", delayMs: Math.round(action.effectConfig!.debounceMs!) };
  }
  return null;
}

export function toTimingRefKey(rawKey: string): string {
  const cleaned = rawKey.replace(/[^a-zA-Z0-9_]/g, "_").replace(/^_+/, "");
  return cleaned || "event";
}

export interface EventTimingEmitter {
  wrapCall: (rawKey: string, action: UIEventItem | undefined, callExpr: string) => string;
  needsUseRef: () => boolean;
  needsUseEffect: () => boolean;
  getRefDeclarations: (indent?: string) => string[];
  getCleanupLines: (indent?: string) => string[];
}

export function createEventTimingEmitter(): EventTimingEmitter {
  const debounceRefs = new Map<string, string>();
  const throttleRefs = new Map<string, string>();

  return {
    wrapCall(rawKey, action, callExpr) {
      const timing = resolveEventTiming(action);
      if (!timing) return callExpr;

      const safeKey = toTimingRefKey(rawKey);
      if (timing.mode === "debounce") {
        const refName = `_debounceTimer_${safeKey}`;
        debounceRefs.set(safeKey, refName);
        return `if (${refName}.current) clearTimeout(${refName}.current); ${refName}.current = setTimeout(() => { void (${callExpr}); }, ${timing.delayMs});`;
      }

      const refName = `_throttleLast_${safeKey}`;
      throttleRefs.set(safeKey, refName);
      return `const _now = Date.now(); if (_now - ${refName}.current >= ${timing.delayMs}) { ${refName}.current = _now; void (${callExpr}); }`;
    },
    needsUseRef() {
      return debounceRefs.size > 0 || throttleRefs.size > 0;
    },
    needsUseEffect() {
      return debounceRefs.size > 0;
    },
    getRefDeclarations(indent = "  ") {
      const lines: string[] = [];
      debounceRefs.forEach((refName) => {
        lines.push(`${indent}const ${refName} = useRef<ReturnType<typeof setTimeout> | null>(null);`);
      });
      throttleRefs.forEach((refName) => {
        lines.push(`${indent}const ${refName} = useRef<number>(0);`);
      });
      return lines;
    },
    getCleanupLines(indent = "      ") {
      const lines: string[] = [];
      debounceRefs.forEach((refName) => {
        lines.push(`${indent}if (${refName}.current) clearTimeout(${refName}.current);`);
      });
      return lines;
    },
  };
}
