import type { HookType, ReactHookCategory } from "../types/web-app";

export interface ReactHookCatalogEntry {
  type: HookType;
  label: string;
  category: ReactHookCategory;
  shortLabel: string;
  description: string;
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
  "react-dom": "React DOM Hooks",
  api: "React 19 API (Not a Hook)",
  custom: "Custom Hooks",
};

export const REACT_HOOK_CATEGORY_ORDER: ReactHookCategory[] = [
  "state",
  "context",
  "ref",
  "effect",
  "performance",
  "other",
  "react-dom",
  "api",
  "custom",
];

/**
 * React 19 built-in hooks (17) + React DOM hook (useFormStatus)
 * + React 19 `use` API (separate category) + `custom`.
 */
export const REACT_HOOK_CATALOG: ReactHookCatalogEntry[] = [
  // State Hooks
  {
    type: "useState",
    label: "useState",
    category: "state",
    shortLabel: "STATE",
    description: "Local state — declares a state variable that you can update directly.",
    defaultScopeHint: "page",
    supportsValue: true,
  },
  {
    type: "useReducer",
    label: "useReducer",
    category: "state",
    shortLabel: "REDUCER",
    description: "Complex state management — update logic lives inside a reducer function.",
    defaultScopeHint: "page",
    supportsValue: true,
    supportsActions: true,
  },
  {
    type: "useActionState",
    label: "useActionState",
    category: "state",
    shortLabel: "ACTION",
    description: "Manage action state — updates state based on the result of a form or server action.",
    defaultScopeHint: "page",
    supportsValue: true,
    supportsActions: true,
    supportsParams: true,
  },
  {
    type: "useOptimistic",
    label: "useOptimistic",
    category: "state",
    shortLabel: "OPTIMISTIC",
    description: "Optimistic UI updates — shows an expected state while an async action is pending.",
    defaultScopeHint: "page",
    supportsValue: true,
  },

  // Context Hooks
  {
    type: "useContext",
    label: "useContext",
    category: "context",
    shortLabel: "CONTEXT",
    description: "Consume context — reads and subscribes to a React context provided by an ancestor.",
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
    description: "Mutable references — holds a value or DOM node without triggering re-renders.",
    defaultScopeHint: "page",
    supportsValue: true,
  },
  {
    type: "useImperativeHandle",
    label: "useImperativeHandle",
    category: "ref",
    shortLabel: "IMPERATIVE",
    description: "Customize exposed refs — controls the handle exposed to parent components.",
    defaultScopeHint: "page",
    supportsParams: true,
  },

  // Effect Hooks
  {
    type: "useEffect",
    label: "useEffect",
    category: "effect",
    shortLabel: "EFFECT",
    description: "Synchronize with external systems (network, browser APIs, subscriptions).",
    defaultScopeHint: "page",
    supportsDeps: true,
  },
  {
    type: "useLayoutEffect",
    label: "useLayoutEffect",
    category: "effect",
    shortLabel: "LAYOUT",
    description: "Synchronous layout effects — fires before browser repaint for DOM measurements.",
    defaultScopeHint: "page",
    supportsDeps: true,
  },
  {
    type: "useInsertionEffect",
    label: "useInsertionEffect",
    category: "effect",
    shortLabel: "INSERTION",
    description: "CSS-in-JS insertion — fires before any DOM mutations.",
    defaultScopeHint: "app",
    supportsDeps: true,
  },

  // Performance Hooks
  {
    type: "useMemo",
    label: "useMemo",
    category: "performance",
    shortLabel: "MEMO",
    description: "Cache calculations — memoizes the result of a computation between re-renders.",
    defaultScopeHint: "page",
    supportsValue: true,
    supportsDeps: true,
  },
  {
    type: "useCallback",
    label: "useCallback",
    category: "performance",
    shortLabel: "CALLBACK",
    description: "Cache functions — memoizes a function definition between re-renders.",
    defaultScopeHint: "page",
    supportsDeps: true,
    supportsParams: true,
  },
  {
    type: "useTransition",
    label: "useTransition",
    category: "performance",
    shortLabel: "TRANSITION",
    description: "Non-blocking state updates — keeps the UI responsive during heavy updates.",
    defaultScopeHint: "page",
  },
  {
    type: "useDeferredValue",
    label: "useDeferredValue",
    category: "performance",
    shortLabel: "DEFERRED",
    description: "Defer UI updates — delays updating a non-urgent part of the UI.",
    defaultScopeHint: "page",
    supportsValue: true,
  },

  // Other Hooks
  {
    type: "useId",
    label: "useId",
    category: "other",
    shortLabel: "ID",
    description: "Generate unique IDs suitable for accessibility attributes.",
    defaultScopeHint: "page",
  },
  {
    type: "useSyncExternalStore",
    label: "useSyncExternalStore",
    category: "other",
    shortLabel: "EXT-STORE",
    description: "Subscribe to external stores safely with concurrent rendering.",
    defaultScopeHint: "app",
    supportsValue: true,
  },
  {
    type: "useDebugValue",
    label: "useDebugValue",
    category: "other",
    shortLabel: "DEBUG",
    description: "Custom hook debugging — adds a label in React DevTools.",
    defaultScopeHint: "zone",
  },

  // React DOM Hooks
  {
    type: "useFormStatus",
    label: "useFormStatus",
    category: "react-dom",
    shortLabel: "FORM-STATUS",
    description: "Access parent form submission status (pending, data, method, action) from react-dom.",
    defaultScopeHint: "page",
  },

  // React 19 API (not technically a Hook)
  {
    type: "use",
    label: "use",
    category: "api",
    shortLabel: "API: USE",
    description: "React 19 API (not a Hook): read a Promise or Context with conditional usage allowed.",
    defaultScopeHint: "page",
    supportsValue: true,
  },

  // Custom Hook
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

export const REACT_HOOK_CATALOG_BY_TYPE: Record<HookType, ReactHookCatalogEntry> =
  REACT_HOOK_CATALOG.reduce(
    (acc, entry) => {
      acc[entry.type] = entry;
      return acc;
    },
    {} as Record<HookType, ReactHookCatalogEntry>,
  );

export function isHookType(value?: string | null): value is HookType {
  return Boolean(value && value in REACT_HOOK_CATALOG_BY_TYPE);
}

export function getHookCatalogEntry(hookType?: string): ReactHookCatalogEntry {
  if (isHookType(hookType)) {
    return REACT_HOOK_CATALOG_BY_TYPE[hookType];
  }
  return REACT_HOOK_CATALOG_BY_TYPE.custom;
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
