import type { HookType, ReactHookCategory } from "../types/web-app";

export interface ReactHookCatalogEntry {
  type: HookType;
  label: string;
  category: ReactHookCategory;
  shortLabel: string;
  description: string;
  isAdvanced?: boolean;
  defaultScopeHint?: "app" | "zone" | "page";
  supportsValue?: boolean;
  supportsDeps?: boolean;
  supportsActions?: boolean;
  supportsProvider?: boolean;
  supportsParams?: boolean;
}

export const REACT_HOOK_CATEGORY_LABELS: Record<ReactHookCategory, string> = {
  state: "State Hooks",
  context: "Context Hooks",
  ref: "Ref Hooks",
  effect: "Effect Hooks",
  performance: "Performance Hooks",
  other: "Other Hooks",
  custom: "Your Own Hooks",
};

export const REACT_HOOK_CATEGORY_ORDER: ReactHookCategory[] = [
  "state",
  "context",
  "ref",
  "effect",
  "performance",
  "custom",
  "other",
];

/**
 * Official built-in React Hooks catalog (https://react.dev/reference/react/hooks)
 * plus "custom" for user-defined composite hooks.
 */
export const REACT_HOOK_CATALOG: ReactHookCatalogEntry[] = [
  // State Hooks
  {
    type: "useState",
    label: "useState",
    category: "state",
    shortLabel: "STATE",
    description: "Declares a state variable that you can update directly.",
    defaultScopeHint: "page",
    supportsValue: true,
  },
  {
    type: "useReducer",
    label: "useReducer",
    category: "state",
    shortLabel: "REDUCER",
    description: "Declares a state variable with update logic inside a reducer function.",
    defaultScopeHint: "page",
    supportsValue: true,
    supportsActions: true,
  },
  {
    type: "useOptimistic",
    label: "useOptimistic",
    category: "state",
    shortLabel: "OPTIMISTIC",
    description: "Optimistically updates the UI while an async action is pending.",
    defaultScopeHint: "page",
    supportsValue: true,
  },
  {
    type: "useActionState",
    label: "useActionState",
    category: "state",
    shortLabel: "ACTION",
    description: "Updates state based on the result of a form action.",
    defaultScopeHint: "page",
    supportsValue: true,
    supportsActions: true,
    supportsParams: true,
  },

  // Context Hooks
  {
    type: "useContext",
    label: "useContext",
    category: "context",
    shortLabel: "CONTEXT",
    description: "Reads and subscribes to a React context provided by an ancestor.",
    defaultScopeHint: "app",
    supportsValue: true,
    supportsProvider: true,
  },

  // Ref Hooks
  {
    type: "useRef",
    label: "useRef",
    category: "ref",
    shortLabel: "REF",
    description: "References a mutable value or DOM node that isn't needed for rendering.",
    defaultScopeHint: "page",
    supportsValue: true,
  },
  {
    type: "useImperativeHandle",
    label: "useImperativeHandle",
    category: "ref",
    shortLabel: "IMPERATIVE",
    description: "Customizes the handle exposed as a ref to parent components.",
    isAdvanced: true,
    defaultScopeHint: "page",
    supportsParams: true,
  },

  // Effect Hooks
  {
    type: "useEffect",
    label: "useEffect",
    category: "effect",
    shortLabel: "EFFECT",
    description: "Connects and synchronizes a component with an external system.",
    defaultScopeHint: "page",
    supportsDeps: true,
  },
  {
    type: "useLayoutEffect",
    label: "useLayoutEffect",
    category: "effect",
    shortLabel: "LAYOUT",
    description: "Fires before the browser repaints the screen (DOM measurements).",
    isAdvanced: true,
    defaultScopeHint: "page",
    supportsDeps: true,
  },
  {
    type: "useInsertionEffect",
    label: "useInsertionEffect",
    category: "effect",
    shortLabel: "INSERTION",
    description: "Fires before DOM mutations (for CSS-in-JS libraries).",
    isAdvanced: true,
    defaultScopeHint: "app",
    supportsDeps: true,
  },
  {
    type: "useEffectEvent",
    label: "useEffectEvent",
    category: "effect",
    shortLabel: "EFF-EVENT",
    description: "Extracts non-reactive event logic out of an Effect.",
    isAdvanced: true,
    defaultScopeHint: "page",
    supportsParams: true,
  },

  // Performance Hooks
  {
    type: "useMemo",
    label: "useMemo",
    category: "performance",
    shortLabel: "MEMO",
    description: "Caches the result of an expensive calculation between re-renders.",
    defaultScopeHint: "page",
    supportsValue: true,
    supportsDeps: true,
  },
  {
    type: "useCallback",
    label: "useCallback",
    category: "performance",
    shortLabel: "CALLBACK",
    description: "Caches a function definition between re-renders.",
    defaultScopeHint: "page",
    supportsDeps: true,
    supportsParams: true,
  },
  {
    type: "useTransition",
    label: "useTransition",
    category: "performance",
    shortLabel: "TRANSITION",
    description: "Marks state updates as non-blocking transitions.",
    defaultScopeHint: "page",
  },
  {
    type: "useDeferredValue",
    label: "useDeferredValue",
    category: "performance",
    shortLabel: "DEFERRED",
    description: "Defers updating a non-urgent part of the UI.",
    isAdvanced: true,
    defaultScopeHint: "page",
    supportsValue: true,
  },

  // Other Hooks
  {
    type: "useId",
    label: "useId",
    category: "other",
    shortLabel: "ID",
    description: "Generates unique IDs for accessibility attributes.",
    isAdvanced: true,
    defaultScopeHint: "page",
  },
  {
    type: "useSyncExternalStore",
    label: "useSyncExternalStore",
    category: "other",
    shortLabel: "EXT-STORE",
    description: "Subscribes a component to an external store.",
    isAdvanced: true,
    defaultScopeHint: "app",
    supportsValue: true,
  },
  {
    type: "useDebugValue",
    label: "useDebugValue",
    category: "other",
    shortLabel: "DEBUG",
    description: "Displays a label for a custom hook in React DevTools.",
    isAdvanced: true,
    defaultScopeHint: "zone",
  },

  // Your own Hooks
  {
    type: "custom",
    label: "Custom Hook",
    category: "custom",
    shortLabel: "CUSTOM",
    description: "Reusable custom hook combining built-in React hooks and app logic.",
    defaultScopeHint: "zone",
    supportsParams: true,
  },
];

export const REACT_HOOK_CATALOG_MAP = new Map<HookType, ReactHookCatalogEntry>(
  REACT_HOOK_CATALOG.map((entry) => [entry.type, entry]),
);

const CUSTOM_HOOK_ENTRY: ReactHookCatalogEntry =
  REACT_HOOK_CATALOG.find((entry) => entry.type === "custom") ?? REACT_HOOK_CATALOG[0]!;

export function isHookType(value: string): value is HookType {
  return REACT_HOOK_CATALOG.some((entry) => entry.type === value);
}

export function getHookCatalogEntry(hookType?: string): ReactHookCatalogEntry {
  if (hookType && isHookType(hookType)) {
    return REACT_HOOK_CATALOG_MAP.get(hookType) ?? CUSTOM_HOOK_ENTRY;
  }
  return CUSTOM_HOOK_ENTRY;
}

export const HOOK_OUT_HANDLE_PREFIX = "hook-out-";
export const HOOK_IN_HANDLE_PREFIX = "hook-in-";

export function getHookOutHandle(hookId: string): string {
  return `${HOOK_OUT_HANDLE_PREFIX}${hookId}`;
}

export function getHookInHandle(hookId: string): string {
  return `${HOOK_IN_HANDLE_PREFIX}${hookId}`;
}

export function parseHookHandleId(
  handleId?: string | null,
): { direction: "in" | "out"; hookId: string } | null {
  if (!handleId) return null;
  if (handleId.startsWith(HOOK_OUT_HANDLE_PREFIX)) {
    const hookId = handleId.slice(HOOK_OUT_HANDLE_PREFIX.length);
    return hookId ? { direction: "out", hookId } : null;
  }
  if (handleId.startsWith(HOOK_IN_HANDLE_PREFIX)) {
    const hookId = handleId.slice(HOOK_IN_HANDLE_PREFIX.length);
    return hookId ? { direction: "in", hookId } : null;
  }
  return null;
}

export function isHookRowHandle(handleId?: string | null): boolean {
  return parseHookHandleId(handleId) !== null;
}
