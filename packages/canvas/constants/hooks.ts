import type {
  AnyHookScope,
  HookItem,
  HookRole,
  HookScope,
  HookShareMode,
  HookType,
  ReactHookCategory,
} from "../types/web-app";

export interface ReactHookCatalogEntry {
  type: HookType;
  label: string;
  category: ReactHookCategory;
  shortLabel: string;
  description: string;
  /** Semantic role independent of scope and compilation mode. */
  role: HookRole;
  /** True only for helpers legal inside a custom hook body (e.g. useDebugValue). */
  bodyOnly?: boolean;
  /** Deterministic emission order inside a component/controller (1=consumers, 2=state/refs, 3=derived, 4=effects). */
  emissionRank: 1 | 2 | 3 | 4;
  /** Scopes where a hook of this type can be created or promoted. Empty only when bodyOnly is true. */
  allowedScopes: readonly AnyHookScope[];
  /** Valid compilation modes at app/zone scope. Empty for component-local or bodyOnly hooks. */
  allowedSharedModes: readonly HookShareMode[];
  defaultScopeHint?: AnyHookScope;
  /** Default compilation shape when placed inside an app/zone HooksNode. */
  defaultShareMode?: HookShareMode;
  /** Whether calling this hook requires a "use client" boundary in Next.js App Router. */
  requiresClientBoundary?: boolean;
  /** Optional short UX note explaining why a hook is locked or restricted. */
  scopeNote?: string;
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
    role: "defines-state",
    emissionRank: 2,
    allowedScopes: ["page", "section"],
    allowedSharedModes: [],
    defaultScopeHint: "page",
    requiresClientBoundary: true,
    scopeNote: "Local to a single component instance. useState can never be shared — use a State Store or a custom hook for reusable logic.",
    supportsValue: true,
  },
  {
    type: "useReducer",
    label: "useReducer",
    category: "state",
    shortLabel: "REDUCER",
    description: "Complex state management — update logic lives inside a reducer function.",
    role: "defines-state",
    emissionRank: 2,
    allowedScopes: ["page", "section"],
    allowedSharedModes: [],
    defaultScopeHint: "page",
    requiresClientBoundary: true,
    scopeNote: "Local to a single component instance. useReducer can never be shared — use a State Store or a custom hook for reusable logic.",
    supportsValue: true,
    supportsActions: true,
  },
  {
    type: "useActionState",
    label: "useActionState",
    category: "state",
    shortLabel: "ACTION",
    description: "Manage action state — updates state based on the result of a form or server action.",
    role: "defines-state",
    emissionRank: 2,
    allowedScopes: ["page", "section"],
    allowedSharedModes: [],
    defaultScopeHint: "page",
    requiresClientBoundary: true,
    scopeNote: "Local to a single form component.",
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
    role: "defines-state",
    emissionRank: 2,
    allowedScopes: ["page", "section"],
    allowedSharedModes: [],
    defaultScopeHint: "page",
    requiresClientBoundary: true,
    scopeNote: "Local to a single component.",
    supportsValue: true,
  },

  // Context Hooks
  {
    type: "useContext",
    label: "useContext",
    category: "context",
    shortLabel: "CONTEXT",
    description:
      "Share or consume React context — defines a Context Provider at app/zone scope, or consumes an ancestor context at page/section scope.",
    role: "consumes",
    emissionRank: 1,
    allowedScopes: ["app", "zone", "page", "section"],
    allowedSharedModes: ["provider"],
    defaultScopeHint: "zone",
    defaultShareMode: "provider",
    requiresClientBoundary: true,
    scopeNote:
      "At app/zone scope, generates a shared Context Provider and consumer hook. At page/section scope, consumes an ancestor Context Provider.",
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
    role: "defines-state",
    emissionRank: 2,
    allowedScopes: ["page", "section"],
    allowedSharedModes: [],
    defaultScopeHint: "page",
    requiresClientBoundary: true,
    scopeNote: "Local to a single component instance.",
    supportsValue: true,
  },
  {
    type: "useImperativeHandle",
    label: "useImperativeHandle",
    category: "ref",
    shortLabel: "IMPERATIVE",
    description: "Customize exposed refs — controls the handle exposed to parent components.",
    role: "side-effect",
    emissionRank: 3,
    allowedScopes: ["page", "section"],
    allowedSharedModes: [],
    defaultScopeHint: "page",
    requiresClientBoundary: true,
    scopeNote: "Local to a single component ref.",
    supportsParams: true,
  },

  // Effect Hooks
  {
    type: "useEffect",
    label: "useEffect",
    category: "effect",
    shortLabel: "EFFECT",
    description: "Synchronize with external systems (network, browser APIs, subscriptions).",
    role: "side-effect",
    emissionRank: 4,
    allowedScopes: ["page", "section"],
    allowedSharedModes: [],
    defaultScopeHint: "page",
    requiresClientBoundary: true,
    scopeNote: "Local to a single component file. Put reusable effect logic inside a Custom Hook.",
    supportsDeps: true,
  },
  {
    type: "useLayoutEffect",
    label: "useLayoutEffect",
    category: "effect",
    shortLabel: "LAYOUT",
    description: "Synchronous layout effects — fires before browser repaint for DOM measurements.",
    role: "side-effect",
    emissionRank: 4,
    allowedScopes: ["page", "section"],
    allowedSharedModes: [],
    defaultScopeHint: "page",
    requiresClientBoundary: true,
    scopeNote: "Local to a single component file. Put reusable layout logic inside a Custom Hook.",
    supportsDeps: true,
  },
  {
    type: "useInsertionEffect",
    label: "useInsertionEffect",
    category: "effect",
    shortLabel: "INSERTION",
    description: "CSS-in-JS insertion — fires before any DOM mutations.",
    role: "side-effect",
    emissionRank: 4,
    allowedScopes: ["page", "section"],
    allowedSharedModes: [],
    defaultScopeHint: "page",
    requiresClientBoundary: true,
    scopeNote: "Library-author hook for CSS-in-JS style injection; local to one component or custom hook.",
    supportsDeps: true,
  },

  // Performance Hooks
  {
    type: "useMemo",
    label: "useMemo",
    category: "performance",
    shortLabel: "MEMO",
    description: "Cache calculations — memoizes the result of a computation between re-renders.",
    role: "derived",
    emissionRank: 3,
    allowedScopes: ["page", "section"],
    allowedSharedModes: [],
    defaultScopeHint: "page",
    requiresClientBoundary: false,
    scopeNote: "Local to a single component file. Put reusable derived logic inside a Custom Hook.",
    supportsValue: true,
    supportsDeps: true,
  },
  {
    type: "useCallback",
    label: "useCallback",
    category: "performance",
    shortLabel: "CALLBACK",
    description: "Cache functions — memoizes a function definition between re-renders.",
    role: "derived",
    emissionRank: 3,
    allowedScopes: ["page", "section"],
    allowedSharedModes: [],
    defaultScopeHint: "page",
    requiresClientBoundary: false,
    scopeNote: "Local to a single component file. Put reusable callback logic inside a Custom Hook.",
    supportsDeps: true,
    supportsParams: true,
  },
  {
    type: "useTransition",
    label: "useTransition",
    category: "performance",
    shortLabel: "TRANSITION",
    description: "Non-blocking state updates — keeps the UI responsive during heavy updates.",
    role: "defines-state",
    emissionRank: 2,
    allowedScopes: ["page", "section"],
    allowedSharedModes: [],
    defaultScopeHint: "page",
    requiresClientBoundary: true,
    scopeNote: "Local to a single component.",
  },
  {
    type: "useDeferredValue",
    label: "useDeferredValue",
    category: "performance",
    shortLabel: "DEFERRED",
    description: "Defer UI updates — delays updating a non-urgent part of the UI.",
    role: "derived",
    emissionRank: 3,
    allowedScopes: ["page", "section"],
    allowedSharedModes: [],
    defaultScopeHint: "page",
    requiresClientBoundary: true,
    scopeNote: "Local to a single component.",
    supportsValue: true,
  },

  // Other Hooks
  {
    type: "useId",
    label: "useId",
    category: "other",
    shortLabel: "ID",
    description: "Generate unique IDs suitable for accessibility attributes.",
    role: "defines-state",
    emissionRank: 2,
    allowedScopes: ["page", "section"],
    allowedSharedModes: [],
    defaultScopeHint: "page",
    requiresClientBoundary: false,
    scopeNote: "SSR-safe and local to a single component instance.",
  },
  {
    type: "useSyncExternalStore",
    label: "useSyncExternalStore",
    category: "other",
    shortLabel: "EXT-STORE",
    description: "Subscribe to external stores safely with concurrent rendering.",
    role: "consumes",
    emissionRank: 2,
    allowedScopes: ["app", "zone", "page", "section"],
    allowedSharedModes: ["custom-hook"],
    defaultScopeHint: "app",
    defaultShareMode: "custom-hook",
    requiresClientBoundary: true,
    scopeNote: "Always compiles as a Custom Hook because the external store is already a singleton.",
    supportsValue: true,
  },
  {
    type: "useDebugValue",
    label: "useDebugValue",
    category: "other",
    shortLabel: "DEBUG",
    description: "Custom hook debugging — adds a label in React DevTools.",
    role: "body-only",
    bodyOnly: true,
    emissionRank: 4,
    allowedScopes: [],
    allowedSharedModes: [],
    requiresClientBoundary: false,
    scopeNote: "Only valid inside a custom hook body; not selectable standalone.",
  },

  // React DOM Hooks
  {
    type: "useFormStatus",
    label: "useFormStatus",
    category: "react-dom",
    shortLabel: "FORM-STATUS",
    description: "Access parent form submission status (pending, data, method, action) from react-dom.",
    role: "consumes",
    emissionRank: 2,
    allowedScopes: ["page", "section"],
    allowedSharedModes: [],
    defaultScopeHint: "page",
    requiresClientBoundary: true,
    scopeNote: "Must be called inside a child component rendered within a <form> (otherwise pending is always false).",
  },

  // React 19 API (not technically a Hook)
  {
    type: "use",
    label: "use",
    category: "api",
    shortLabel: "API: USE",
    description: "React 19 API (not a Hook): read a Promise or Context with conditional usage allowed.",
    role: "consumes",
    emissionRank: 1,
    allowedScopes: ["page", "section"],
    allowedSharedModes: [],
    defaultScopeHint: "page",
    requiresClientBoundary: false,
    scopeNote: "SSR-safe React 19 API; local to a single component.",
    supportsValue: true,
  },

  // Custom Hook
  {
    type: "custom",
    label: "Custom Hook",
    category: "custom",
    shortLabel: "CUSTOM",
    description: "Reusable custom hook combining built-in React hooks and app logic.",
    role: "defines-state",
    emissionRank: 1,
    allowedScopes: ["app", "zone", "page", "section"],
    allowedSharedModes: ["custom-hook"],
    defaultScopeHint: "zone",
    defaultShareMode: "custom-hook",
    requiresClientBoundary: true,
    scopeNote: "Always compiles as a standalone custom hook module — each caller gets its own instance.",
    supportsParams: true,
  },
] satisfies ReactHookCatalogEntry[];

export const REACT_HOOK_CATALOG_BY_TYPE = REACT_HOOK_CATALOG.reduce(
  (acc, entry) => {
    acc[entry.type] = entry;
    return acc;
  },
  {} as Record<HookType, ReactHookCatalogEntry>,
) satisfies Record<HookType, ReactHookCatalogEntry>;

export function isHookType(value?: string | null): value is HookType {
  return Boolean(
    value && Object.prototype.hasOwnProperty.call(REACT_HOOK_CATALOG_BY_TYPE, value),
  );
}

export function getHookCatalogEntry(hookType?: string): ReactHookCatalogEntry {
  if (isHookType(hookType)) {
    return REACT_HOOK_CATALOG_BY_TYPE[hookType];
  }
  return REACT_HOOK_CATALOG_BY_TYPE.custom;
}

/** Deterministic emission rank inside a component/controller hook (1=consumers, 2=state/refs, 3=derived, 4=effects). */
export function getHookEmissionRank(hookType?: string): 1 | 2 | 3 | 4 {
  return getHookCatalogEntry(hookType).emissionRank;
}

/** Whether a hook type requires a "use client" boundary in Next.js App Router. */
export function isClientOnlyHook(hookType?: string): boolean {
  return getHookCatalogEntry(hookType).requiresClientBoundary ?? true;
}

/** Catalog entries allowed to be created or placed inside the given container scope. */
export function getAllowedHookTypesForScope(scope: AnyHookScope): ReactHookCatalogEntry[] {
  return REACT_HOOK_CATALOG.filter((entry) =>
    (entry.allowedScopes as readonly AnyHookScope[]).includes(scope),
  );
}

/** Whether a hook type is allowed to live in the given container scope. */
export function canUseHookInScope(hookType: string | undefined, scope: AnyHookScope): boolean {
  if (!hookType || !isHookType(hookType)) return false;
  const entry = REACT_HOOK_CATALOG_BY_TYPE[hookType];
  return (entry.allowedScopes as readonly AnyHookScope[]).includes(scope);
}

/** Whether a hook type can be promoted to an app or zone HooksNode. */
export function canPromoteHookToScope(hookType: string | undefined, targetScope: HookScope): boolean {
  return canUseHookInScope(hookType, targetScope);
}

/** Throws a descriptive error if a hook type is not allowed in the given container scope. */
export function assertHookAllowedInScope(
  hook: Pick<HookItem, "name" | "hookType">,
  scope: AnyHookScope,
  context?: string,
): void {
  if (!canUseHookInScope(hook.hookType, scope)) {
    const where = context ? ` (${context})` : "";
    throw new Error(
      `Hook "${hook.name}" of type "${hook.hookType}" is not allowed at "${scope}" scope${where}.`,
    );
  }
}

/** Whether a hook placed at app/zone scope lets the user choose between Shared Provider and Custom Hook. */
export function isAmbiguousSharedHook(hookType?: string): boolean {
  if (!hookType || !isHookType(hookType)) return false;
  return REACT_HOOK_CATALOG_BY_TYPE[hookType].allowedSharedModes.length > 1;
}

/** Default share mode when a hook is placed in an app/zone HooksNode (without explicit shareMode). */
export function getDefaultShareModeForHook(
  hook: Pick<HookItem, "hookType" | "targetEndpointId">,
): HookShareMode {
  const entry = getHookCatalogEntry(hook.hookType);
  if (hook.targetEndpointId && (entry.allowedSharedModes as readonly HookShareMode[]).includes("custom-hook")) {
    return "custom-hook";
  }
  if (entry.defaultShareMode) return entry.defaultShareMode;
  if (entry.allowedSharedModes.length > 0) return entry.allowedSharedModes[0]!;
  return "inline";
}

/**
 * Resolves the effective compilation shape for a hook given its container scope.
 * Strict: page & section are always "inline"; app & zone throw if the hook type is disallowed.
 */
export function resolveEffectiveShareMode(
  hook: Pick<HookItem, "hookType" | "shareMode" | "targetEndpointId"> & Partial<Pick<HookItem, "name">>,
  scope: AnyHookScope,
): HookShareMode {
  if (scope === "section" || scope === "page") return "inline";
  assertHookAllowedInScope({ name: hook.name || hook.hookType, hookType: hook.hookType }, scope);
  const entry = getHookCatalogEntry(hook.hookType);
  if (
    hook.shareMode &&
    (entry.allowedSharedModes as readonly HookShareMode[]).includes(hook.shareMode)
  ) {
    return hook.shareMode;
  }
  return getDefaultShareModeForHook(hook);
}

/** Scope-appropriate preset hook types for progressive-disclosure UIs. */
export function getRecommendedHookTypesForScope(
  scope: AnyHookScope,
): readonly HookType[] {
  if (scope === "app" || scope === "zone") {
    return ["custom", "useSyncExternalStore", "useContext"];
  }
  if (scope === "page") {
    return ["useState", "useMemo", "useEffect", "useCallback"];
  }
  return ["useState", "useMemo", "useCallback", "useRef", "useReducer"];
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
