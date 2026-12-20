import type { HookItem, HookScope, HookShareMode, HookType, ReactHookCategory } from "../types/web-app";

export interface ReactHookCatalogEntry {
  type: HookType;
  label: string;
  category: ReactHookCategory;
  shortLabel: string;
  description: string;
  defaultScopeHint?: "app" | "zone" | "page" | "section";
  /** Default compilation shape when placed inside an app/zone HooksNode. */
  defaultShareMode?: HookShareMode;
  /** Whether calling this hook requires a "use client" boundary in Next.js App Router. */
  requiresClientBoundary?: boolean;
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

const PROVIDER_DEFAULT_TYPES = new Set<HookType>([
  "useContext",
  "useState",
  "useReducer",
  "useSyncExternalStore",
]);

const AMBIGUOUS_SHARED_HOOK_TYPES = new Set<HookType>([
  "useState",
  "useReducer",
  "useEffect",
  "useLayoutEffect",
  "useMemo",
  "useCallback",
]);

const SERVER_SAFE_HOOK_TYPES = new Set<HookType>(["use", "useId"]);

/** Whether a hook type requires a "use client" boundary in Next.js App Router. */
export function isClientOnlyHook(hookType?: string): boolean {
  const entry = getHookCatalogEntry(hookType);
  if (entry.requiresClientBoundary !== undefined) return entry.requiresClientBoundary;
  return !SERVER_SAFE_HOOK_TYPES.has(entry.type);
}

/** Whether a hook placed at app/zone scope benefits from choosing Shared Provider vs Custom Hook. */
export function isAmbiguousSharedHook(hookType?: string): boolean {
  return Boolean(hookType && AMBIGUOUS_SHARED_HOOK_TYPES.has(getHookCatalogEntry(hookType).type));
}

/** Default share mode when a hook is placed in an app/zone HooksNode (without explicit shareMode). */
export function getDefaultShareModeForHook(hook: Pick<HookItem, "hookType" | "targetEndpointId">): HookShareMode {
  const entry = getHookCatalogEntry(hook.hookType);
  if (entry.defaultShareMode) return entry.defaultShareMode;
  if (hook.targetEndpointId) return "custom-hook";
  if (PROVIDER_DEFAULT_TYPES.has(entry.type)) return "provider";
  return "custom-hook";
}

/** Resolves the effective compilation shape for a hook given its container scope. */
export function resolveEffectiveShareMode(
  hook: Pick<HookItem, "hookType" | "shareMode" | "targetEndpointId">,
  scope: HookScope | "page" | "section",
): HookShareMode {
  if (scope === "section") return "inline";
  if (scope === "page") {
    if (hook.shareMode === "provider" || hook.shareMode === "custom-hook") {
      return hook.shareMode;
    }
    return "inline";
  }
  if (hook.shareMode === "provider" || hook.shareMode === "custom-hook") {
    return hook.shareMode;
  }
  return getDefaultShareModeForHook(hook);
}

/** Scope-appropriate preset hook types for progressive-disclosure UIs. */
export function getRecommendedHookTypesForScope(
  scope: HookScope | "page" | "section",
): readonly HookType[] {
  if (scope === "app" || scope === "zone") {
    return ["useContext", "custom", "useState", "useEffect"];
  }
  return ["useMemo", "useCallback", "useRef", "useReducer"];
}

export const HOOK_OUT_HANDLE_PREFIX = "hook-out-";
export const HOOK_IN_HANDLE_PREFIX = "hook-in-";

export function getHookOutHandle(hookId: string): string {
  return `${HOOK_OUT_HANDLE_PREFIX}${hookId}`;
}

export function getHookInHandle(hookId: string): string {
  return `${HOOK_IN_HANDLE_PREFIX}${hookId}`;
}

export const SECTION_HOOK_IN_HANDLE_PREFIX = "section-hook-in:" as const;

export function getSectionHookInHandle(sectionId: string, hookId: string): string {
  return `${SECTION_HOOK_IN_HANDLE_PREFIX}${sectionId}:${hookId}`;
}

/**
 * Strictly parses a section-level hook target handle ID (`section-hook-in:<sectionId>:<hookId>`).
 * Uses `:` so IDs containing hyphens (e.g. `sec-nav-123`, `hook-uuid-...`) never collide or split ambiguously.
 */
export function parseSectionHookInHandle(
  handleId?: string | null,
): { sectionId: string; hookId: string } | null {
  if (!handleId || !handleId.startsWith(SECTION_HOOK_IN_HANDLE_PREFIX)) return null;
  const rest = handleId.slice(SECTION_HOOK_IN_HANDLE_PREFIX.length);
  const parts = rest.split(":");
  if (parts.length !== 2) return null;
  const [sectionId, hookId] = parts;
  if (!sectionId || !hookId) return null;
  return { sectionId, hookId };
}

export function isSectionHookInHandle(handleId?: string | null): boolean {
  return parseSectionHookInHandle(handleId) !== null;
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
