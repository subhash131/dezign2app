import { BackendNode, BackendEdge } from "@/types/canvas";
import {
  CompiledFile,
  Endpoint,
  FrontendActionStepDraft,
  HookItem,
  HookScope,
} from "@workspace/canvas/types";
import {
  assertHookAllowedInScope,
  getHookEmissionRank,
  resolveEffectiveShareMode,
} from "@workspace/canvas";
import { toPascalCase, toVarName } from "./utils";

export interface HookExportBinding {
  name: string;
  tsType: string;
}

export interface CompiledProviderMeta {
  scope: "app" | "zone";
  zoneId?: string;
  hookId: string;
  hookName: string;
  providerSymbol: string;
  hookSymbol: string;
  importPath: string;
  isGlobalPackage: boolean;
  exports: HookExportBinding[];
}

export interface CompiledCustomHookMeta {
  hookId: string;
  hookName: string;
  hookSymbol: string;
  importPath: string;
  isGlobalPackage: boolean;
  scope: HookScope;
  zoneId?: string;
}

export interface CompiledFrontendResult {
  /** Shared files (app hooks/providers without a specific targetWebAppId) */
  globalFiles: CompiledFile[];
  /** App-local files keyed by appSlug */
  appLocalFiles: Map<string, CompiledFile[]>;
  /** Shared cross-app providers to mount in every app's AppProviders */
  globalProviders: CompiledProviderMeta[];
  /** App-local and zone-local providers keyed by appSlug */
  providersByApp: Map<string, CompiledProviderMeta[]>;
  /** All compiled reusable custom hooks indexed by hook item ID */
  customHooksByHookId: Map<string, CompiledCustomHookMeta>;
  /** All compiled providers indexed by hook item ID */
  providersByHookId: Map<string, CompiledProviderMeta>;
}

export interface HookDeclarationResult {
  lines: string[];
  helperLines: string[];
  reactImports: string[];
  reactDomImports: string[];
  symbolName: string;
  /** Public bindings declared by this hook (empty for pure effects, useDebugValue, useImperativeHandle). */
  exports: HookExportBinding[];
  /** Reactive value identifiers safe to place in a useMemo dependency array when wrapping in a Provider. */
  stateDeps: string[];
}

const KNOWN_REACT_IMPORTS = new Set([
  "useState",
  "useReducer",
  "useActionState",
  "useOptimistic",
  "useContext",
  "useRef",
  "useImperativeHandle",
  "useEffect",
  "useLayoutEffect",
  "useInsertionEffect",
  "useMemo",
  "useCallback",
  "useTransition",
  "useDeferredValue",
  "useId",
  "useSyncExternalStore",
  "useDebugValue",
  "use",
  "createContext",
]);

const KNOWN_REACT_DOM_IMPORTS = new Set(["useFormStatus"]);

/**
 * Browser-safe lexer that scans user hook code for called React / react-dom hook identifiers,
 * skipping comments, strings, template literals, and property accesses (e.g. `obj.useState(`).
 */
export function detectReactHookImportsFromCode(code: string): {
  reactImports: string[];
  reactDomImports: string[];
} {
  const reactFound = new Set<string>();
  const domFound = new Set<string>();
  const len = code.length;
  let i = 0;

  while (i < len) {
    const ch = code[i]!;
    const next = code[i + 1];

    // Line comment
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < len && code[i] !== "\n") i += 1;
      continue;
    }
    // Block comment
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < len && !(code[i] === "*" && code[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }
    // String or template literal
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      i += 1;
      while (i < len) {
        if (code[i] === "\\") {
          i += 2;
          continue;
        }
        if (code[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    // Identifier
    if (/[a-zA-Z_$]/.test(ch)) {
      const start = i;
      i += 1;
      while (i < len && /[a-zA-Z0-9_$]/.test(code[i]!)) i += 1;
      const ident = code.slice(start, i);

      if (KNOWN_REACT_IMPORTS.has(ident) || KNOWN_REACT_DOM_IMPORTS.has(ident)) {
        // Check preceding non-whitespace character is not '.'
        let prevIdx = start - 1;
        while (prevIdx >= 0 && /\s/.test(code[prevIdx]!)) prevIdx -= 1;
        const isPropAccess = prevIdx >= 0 && code[prevIdx] === ".";

        // Check following non-whitespace character is '(' or '<' (generic call)
        let afterIdx = i;
        while (afterIdx < len && /\s/.test(code[afterIdx]!)) afterIdx += 1;
        const afterChar = code[afterIdx];
        const isCall = afterChar === "(" || afterChar === "<";

        if (!isPropAccess && isCall) {
          if (KNOWN_REACT_IMPORTS.has(ident)) reactFound.add(ident);
          if (KNOWN_REACT_DOM_IMPORTS.has(ident)) domFound.add(ident);
        }
      }
      continue;
    }

    i += 1;
  }

  return {
    reactImports: Array.from(reactFound),
    reactDomImports: Array.from(domFound),
  };
}

function inferTypeFromInitialValue(initialValue?: string): string {
  const raw = (initialValue || "").trim();
  if (!raw) return "string | number | boolean | null";
  if (raw === "true" || raw === "false") return "boolean";
  if (/^-?\d+(\.\d+)?$/.test(raw)) return "number";
  if (
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith("'") && raw.endsWith("'")) ||
    (raw.startsWith("`") && raw.endsWith("`"))
  ) {
    return "string";
  }
  if (raw.startsWith("[") && raw.endsWith("]")) return "string[]";
  if (raw.startsWith("{") && raw.endsWith("}")) {
    return "Record<string, string | number | boolean | null>";
  }
  return "string | number | boolean | null";
}

export function resolveUseStateValueType(hook: HookItem): string {
  return hook.valueType
    ? mapTypeToTs(hook.valueType)
    : inferTypeFromInitialValue(hook.initialValue);
}

export function resolveUseStateSetterName(hook: HookItem): string {
  const rawVarName = toVarName(hook.name || "hookValue");
  const varName = sanitizeStateVarName(hook.name, "value");
  const pascal = toPascalCase(varName);
  const rawSetter = hook.setterName?.trim() ? toVarName(hook.setterName.trim()) : "";
  const rawDerivedSetter = `set${toPascalCase(rawVarName)}`;
  return rawSetter && (varName === rawVarName || rawSetter !== rawDerivedSetter)
    ? rawSetter
    : `set${pascal}`;
}

function mapTypeToTs(type?: string): string {
  const t = (type || "string").trim();
  const lower = t.toLowerCase();
  if (["number", "int", "integer", "float", "double"].includes(lower)) return "number";
  if (["boolean", "bool"].includes(lower)) return "boolean";
  if (["string[]", "array"].includes(lower)) return "string[]";
  if (["object", "record"].includes(lower)) return "Record<string, string | number | boolean | null>";
  if (["string", "text", "uuid", "date", "datetime"].includes(lower)) return "string";
  return t || "string";
}

function normalizeHookSymbol(rawName?: string): { hookSymbol: string; pascal: string } {
  const base = (rawName || "useCustomHook").trim();
  const hookSymbol = base.startsWith("use")
    ? toVarName(base)
    : `use${toPascalCase(toVarName(base))}`;
  const pascal = toPascalCase(toVarName(hookSymbol.replace(/^use/, "") || "CustomHook"));
  return { hookSymbol, pascal };
}

function normalizeProviderSymbols(hook: HookItem): {
  hookSymbol: string;
  pascal: string;
  providerSymbol: string;
  contextSymbol: string;
} {
  const { hookSymbol, pascal } = normalizeHookSymbol(hook.name);
  const rawProvider = hook.providerName?.trim();
  const providerBase = rawProvider
    ? toPascalCase(toVarName(rawProvider.replace(/Provider$/, "")))
    : pascal;
  return {
    hookSymbol,
    pascal: providerBase,
    providerSymbol: `${providerBase}Provider`,
    contextSymbol: `${providerBase}Context`,
  };
}

function defaultLiteralForType(type?: string, initialValue?: string): string {
  const lower = (type || "string").trim().toLowerCase();
  if (initialValue !== undefined && initialValue.trim() !== "") {
    const trimmed = initialValue.trim();
    const isStringType = ["string", "text", "uuid", "date", "datetime"].includes(lower);
    if (isStringType) {
      const isQuoted =
        (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
        (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
        (trimmed.startsWith("`") && trimmed.endsWith("`"));
      const isSpecialOrCall =
        trimmed === "null" ||
        trimmed === "undefined" ||
        /^[A-Za-z_$][A-Za-z0-9_$.]*\s*\(/.test(trimmed);
      if (!isQuoted && !isSpecialOrCall) {
        return JSON.stringify(trimmed);
      }
    }
    return trimmed;
  }
  if (["number", "int", "integer", "float", "double"].includes(lower)) return "0";
  if (["boolean", "bool"].includes(lower)) return "false";
  if (lower.endsWith("[]") || lower === "array") return "[]";
  if (lower === "object" || lower === "record") return "{}";
  if (lower.includes("null")) return "null";
  return '""';
}

function compileEffectStepsToLines(
  steps: FrontendActionStepDraft[],
  endpoints: (Endpoint & { nodeId: string })[],
  indent: string,
): {
  lines: string[];
  helperLines: string[];
  reactImports: string[];
  reactDomImports: string[];
  isAsync: boolean;
} {
  const lines: string[] = [];
  const helperLines: string[] = [];
  const reactImports = new Set<string>();
  const reactDomImports = new Set<string>();
  let isAsync = false;
  for (const step of steps) {
    switch (step.type) {
      case "define_hook": {
        const syntheticHook: HookItem = {
          id: step.id,
          name: step.defineHookVarName?.trim() || "value",
          hookType: (step.defineHookType || "useState") as HookItem["hookType"],
          ...(step.defineHookSetterName ? { setterName: step.defineHookSetterName } : {}),
          ...(step.defineHookValueType ? { valueType: step.defineHookValueType } : {}),
          ...(step.defineHookInitialValue !== undefined
            ? { initialValue: step.defineHookInitialValue }
            : {}),
          ...(step.defineHookDeps ? { deps: step.defineHookDeps } : {}),
          ...(step.defineHookCode ? { code: step.defineHookCode } : {}),
        };
        const decl = generateHookDeclarationLines(syntheticHook, endpoints, { indent });
        decl.reactImports.forEach((i) => reactImports.add(i));
        decl.reactDomImports.forEach((i) => reactDomImports.add(i));
        helperLines.push(...decl.helperLines);
        lines.push(...decl.lines);
        break;
      }
      case "api_call": {
        isAsync = true;
        const ep = step.endpointId ? endpoints.find((e) => e.id === step.endpointId) : undefined;
        const route = ep?.name || "/";
        const method = (ep?.type || "GET").toUpperCase();
        const resVar = step.outputVariable || step.name || "resData";
        lines.push(
          `${indent}const ${toVarName(resVar)} = await fetch(${JSON.stringify(route)}, { method: ${JSON.stringify(method)} }).then((r) => r.json());`,
        );
        break;
      }
      case "transform": {
        const fnName = toVarName(step.transformerName || step.name || "transformData");
        const outVar = step.outputVariable ? toVarName(step.outputVariable) : null;
        if (outVar) {
          lines.push(`${indent}const ${outVar} = ${fnName}();`);
        } else {
          lines.push(`${indent}${fnName}();`);
        }
        break;
      }
      case "state_mutation": {
        const storeName = toVarName(step.stateReducerName || step.stateKey || "store");
        const actionName = toVarName(step.stateActionName || step.name || "update");
        lines.push(`${indent}${storeName}.${actionName}();`);
        break;
      }
      case "hook_call": {
        const fnName = step.hookName || step.name || "callHook";
        lines.push(`${indent}${fnName}();`);
        break;
      }
      case "browser_storage": {
        const key = step.storageKey || "key";
        const engine = step.storageEngine === "sessionStorage" ? "sessionStorage" : "localStorage";
        if (step.storageOperation === "remove") {
          lines.push(`${indent}${engine}.removeItem(${JSON.stringify(key)});`);
        } else if (step.storageOperation === "set") {
          const val =
            step.storageValueSource?.kind === "literal"
              ? step.storageValueSource.value
              : "null";
          lines.push(`${indent}${engine}.setItem(${JSON.stringify(key)}, JSON.stringify(${val}));`);
        } else {
          lines.push(`${indent}${engine}.getItem(${JSON.stringify(key)});`);
        }
        break;
      }
      case "navigation": {
        const path = step.targetRoute || "/";
        lines.push(`${indent}router.push(${JSON.stringify(path)});`);
        break;
      }
      case "notification": {
        const msg = step.notifyMessage || "Done";
        lines.push(`${indent}// toast: ${msg}`);
        break;
      }
      case "custom_code": {
        if (step.code && step.code.trim()) {
          step.code.split("\n").forEach((l) => lines.push(`${indent}${l}`));
        }
        break;
      }
      default: {
        lines.push(`${indent}// Step: ${step.name || step.type}`);
        break;
      }
    }
  }
  return {
    lines,
    helperLines,
    reactImports: Array.from(reactImports),
    reactDomImports: Array.from(reactDomImports),
    isAsync,
  };
}

function formatDepsArray(deps?: string[]): string | null {
  if (!deps || deps.length === 0) return null;
  const clean = deps.map((d) => d.trim()).filter(Boolean);
  if (clean.length === 0) return null;
  return `[${clean.join(", ")}]`;
}

function sanitizeStateVarName(rawName?: string, fallback = "value"): string {
  const stripped = (rawName || "").trim().replace(/^use(?=[A-Z_])/, "");
  const clean = toVarName(stripped || fallback);
  return clean || fallback;
}

/**
 * Deterministic ordering for inline React hooks inside a component or controller hook,
 * driven directly by `emissionRank` in `REACT_HOOK_CATALOG`.
 */
export function sortHooksByEmissionOrder(hooks: HookItem[]): HookItem[] {
  return [...hooks].sort(
    (a, b) => getHookEmissionRank(a.hookType) - getHookEmissionRank(b.hookType),
  );
}

/**
 * Single source of truth for generating TypeScript/React hook declarations and their
 * exported bindings. Used by inline components, controller hooks, Context Providers,
 * and standalone custom hook files.
 */
export function generateHookDeclarationLines(
  hook: HookItem,
  endpoints: (Endpoint & { nodeId: string })[] = [],
  options?: { indent?: string; forProvider?: boolean },
): HookDeclarationResult {
  const indent = options?.indent ?? "  ";
  const rawVarName = toVarName(hook.name || "hookValue");
  const varName =
    options?.forProvider || hook.hookType === "useState"
      ? sanitizeStateVarName(hook.name, "value")
      : rawVarName;
  const pascal = toPascalCase(varName);
  const tsType = hook.valueType ? mapTypeToTs(hook.valueType) : "unknown";
  const initVal = defaultLiteralForType(hook.valueType, hook.initialValue);
  const explicitDeps = formatDepsArray(hook.deps);
  const reactImports = new Set<string>();
  const reactDomImports = new Set<string>();
  const lines: string[] = [];
  const helperLines: string[] = [];
  const commentNote = hook.description || hook.prompt;

  if (commentNote) {
    lines.push(`${indent}// ${commentNote.replace(/\r?\n/g, " ")}`);
  }

  switch (hook.hookType) {
    case "useState": {
      reactImports.add("useState");
      const setter = resolveUseStateSetterName(hook);
      const stateType = resolveUseStateValueType(hook);
      const typeArg = `<${stateType}>`;
      const initExpr = hook.valueType ? initVal : hook.initialValue?.trim() || "null";
      lines.push(`${indent}const [${varName}, ${setter}] = useState${typeArg}(${initExpr});`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
        exports: [
          { name: varName, tsType: stateType },
          { name: setter, tsType: `React.Dispatch<React.SetStateAction<${stateType}>>` },
        ],
        stateDeps: [varName],
      };
    }

    case "useReducer": {
      reactImports.add("useReducer");
      const stateTypeName = `${pascal}State`;
      const actionTypeName = `${pascal}Action`;
      const reducerName = `${varName}Reducer`;
      const dispatchVar = `dispatch${pascal}`;
      const stateType = hook.valueType ? mapTypeToTs(hook.valueType) : "unknown";
      const initExpr = hook.valueType ? initVal : hook.initialValue?.trim() || "undefined";
      const actions = hook.actions || [];
      const unionArms =
        actions.length > 0
          ? actions
              .map((a) =>
                a.payloadType
                  ? `{ type: ${JSON.stringify(a.name)}; payload: ${mapTypeToTs(a.payloadType)} }`
                  : `{ type: ${JSON.stringify(a.name)} }`,
              )
              .join(" | ")
          : `{ type: "RESET" }`;
      const reducerBody =
        hook.code && hook.code.trim()
          ? hook.code
              .split("\n")
              .map((l) => `  ${l}`)
              .join("\n")
          : `  switch (action.type) {\n${
              actions.length > 0
                ? actions
                    .map((a) => `    case ${JSON.stringify(a.name)}:\n      return state;`)
                    .join("\n")
                : `    case "RESET":\n      return state;`
            }\n    default:\n      return state;\n  }`;

      helperLines.push(`export type ${stateTypeName} = ${stateType};`);
      helperLines.push(`export type ${actionTypeName} = ${unionArms};`);
      helperLines.push(
        `function ${reducerName}(state: ${stateTypeName}, action: ${actionTypeName}): ${stateTypeName} {\n${reducerBody}\n}`,
      );
      lines.push(
        `${indent}const [${varName}, ${dispatchVar}] = useReducer(${reducerName}, ${initExpr});`,
      );
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
        exports: [
          { name: varName, tsType: stateTypeName },
          { name: dispatchVar, tsType: `React.Dispatch<${actionTypeName}>` },
        ],
        stateDeps: [varName],
      };
    }

    case "useRef": {
      reactImports.add("useRef");
      const refType = hook.valueType ? mapTypeToTs(hook.valueType) : "unknown";
      const refInit =
        hook.initialValue !== undefined && hook.initialValue.trim() !== ""
          ? hook.initialValue.trim()
          : "null";
      const refResultType =
        refInit === "null" && !refType.includes("null")
          ? `React.RefObject<${refType} | null>`
          : `React.MutableRefObject<${refType}>`;
      const refTypeArg = refInit === "null" && !refType.includes("null") ? `<${refType} | null>` : `<${refType}>`;
      lines.push(`${indent}const ${varName} = useRef${refTypeArg}(${refInit});`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
        exports: [{ name: varName, tsType: refResultType }],
        stateDeps: [],
      };
    }

    case "useMemo": {
      reactImports.add("useMemo");
      const body =
        hook.code && hook.code.trim()
          ? hook.code
              .split("\n")
              .map((l) => `${indent}  ${l}`)
              .join("\n")
          : `${indent}  return ${initVal};`;
      const depsArg = explicitDeps ?? "[]";
      lines.push(`${indent}const ${varName} = useMemo(() => {\n${body}\n${indent}}, ${depsArg});`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
        exports: [{ name: varName, tsType }],
        stateDeps: [varName],
      };
    }

    case "useCallback": {
      reactImports.add("useCallback");
      const paramList = hook.inputParams || [];
      const params = paramList
        .map((p) => `${p.name}${p.required === false ? "?" : ""}: ${mapTypeToTs(p.type)}`)
        .join(", ");
      const body =
        hook.code && hook.code.trim()
          ? hook.code
              .split("\n")
              .map((l) => `${indent}  ${l}`)
              .join("\n")
          : `${indent}  // TODO: Implement ${varName} callback`;
      const depsArg = explicitDeps ?? "[]";
      lines.push(
        `${indent}const ${varName} = useCallback((${params}) => {\n${body}\n${indent}}, ${depsArg});`,
      );
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
        exports: [{ name: varName, tsType: `(${params}) => void` }],
        stateDeps: [varName],
      };
    }

    case "useEffect":
    case "useLayoutEffect":
    case "useInsertionEffect": {
      reactImports.add(hook.hookType);
      const boundEndpoint = hook.targetEndpointId
        ? endpoints.find((e) => e.id === hook.targetEndpointId)
        : undefined;

      const bodyLines: string[] = [];
      let needsIsMountedGuard = false;

      if (hook.logicMode === "steps" && Array.isArray(hook.actionSteps) && hook.actionSteps.length > 0) {
        const compiled = compileEffectStepsToLines(hook.actionSteps, endpoints, `${indent}  `);
        if (compiled.isAsync) {
          needsIsMountedGuard = true;
          bodyLines.push(`${indent}  let isMounted = true;`);
          bodyLines.push(`${indent}  const runEffect = async () => {`);
          compiled.lines.forEach((l) => bodyLines.push(`  ${l}`));
          bodyLines.push(`${indent}  };`);
          bodyLines.push(`${indent}  void runEffect();`);
        } else {
          bodyLines.push(...compiled.lines);
        }
      } else if (hook.code && hook.code.trim()) {
        hook.code.split("\n").forEach((l) => bodyLines.push(`${indent}  ${l}`));
      } else if (boundEndpoint) {
        needsIsMountedGuard = true;
        bodyLines.push(
          `${indent}  let isMounted = true;`,
          `${indent}  fetch(${JSON.stringify(boundEndpoint.name || "/")}, { method: ${JSON.stringify((boundEndpoint.type || "GET").toUpperCase())} })`,
          `${indent}    .then((res) => res.json())`,
          `${indent}    .catch(() => { if (isMounted) { /* handle error */ } });`,
        );
      } else {
        bodyLines.push(`${indent}  // TODO: Implement ${varName} (${hook.hookType})`);
      }

      if (hook.hasCleanup) {
        const cleanupLines: string[] = [];
        if (needsIsMountedGuard) {
          cleanupLines.push(`${indent}    isMounted = false;`);
        }
        if (hook.cleanupMode === "steps" && Array.isArray(hook.cleanupSteps) && hook.cleanupSteps.length > 0) {
          const compiledCleanup = compileEffectStepsToLines(hook.cleanupSteps, endpoints, `${indent}    `);
          cleanupLines.push(...compiledCleanup.lines);
        } else if (hook.cleanupCode && hook.cleanupCode.trim()) {
          hook.cleanupCode.split("\n").forEach((l) => cleanupLines.push(`${indent}    ${l}`));
        } else if (hook.cleanupPrompt && hook.cleanupPrompt.trim()) {
          cleanupLines.push(`${indent}    // ${hook.cleanupPrompt.replace(/\r?\n/g, " ")}`);
        }
        bodyLines.push(`${indent}  return () => {`);
        bodyLines.push(...cleanupLines);
        bodyLines.push(`${indent}  };`);
      } else if (needsIsMountedGuard) {
        bodyLines.push(`${indent}  return () => { isMounted = false; };`);
      }

      const depsSuffix =
        hook.effectTrigger === "render"
          ? ""
          : hook.effectTrigger === "mount"
            ? ", []"
            : hook.effectTrigger === "deps"
              ? `, ${explicitDeps ?? "[]"}`
              : explicitDeps
                ? `, ${explicitDeps}`
                : "";

      lines.push(`${indent}${hook.hookType}(() => {\n${bodyLines.join("\n")}\n${indent}}${depsSuffix});`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
        exports: [],
        stateDeps: [],
      };
    }

    case "useTransition": {
      reactImports.add("useTransition");
      const pendingName = `is${pascal}Pending`;
      const startName = `start${pascal}Transition`;
      lines.push(`${indent}const [${pendingName}, ${startName}] = useTransition();`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: startName,
        exports: [
          { name: pendingName, tsType: "boolean" },
          { name: startName, tsType: "React.TransitionStartFunction" },
        ],
        stateDeps: [pendingName],
      };
    }

    case "useDeferredValue": {
      reactImports.add("useDeferredValue");
      const sourceExpr = hook.initialValue?.trim() || "undefined";
      lines.push(`${indent}const ${varName} = useDeferredValue(${sourceExpr});`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
        exports: [{ name: varName, tsType }],
        stateDeps: [varName],
      };
    }

    case "useId": {
      reactImports.add("useId");
      lines.push(`${indent}const ${varName} = useId();`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
        exports: [{ name: varName, tsType: "string" }],
        stateDeps: [varName],
      };
    }

    case "useOptimistic": {
      reactImports.add("useOptimistic");
      const addName = `addOptimistic${pascal}`;
      const optType = hook.valueType ? mapTypeToTs(hook.valueType) : "unknown";
      const initExpr = hook.valueType ? initVal : hook.initialValue?.trim() || "undefined";
      lines.push(
        `${indent}const [${varName}, ${addName}] = useOptimistic<${optType}, ${optType}>(${initExpr}, (_current, next) => next);`,
      );
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
        exports: [
          { name: varName, tsType: optType },
          { name: addName, tsType: `(action: ${optType}) => void` },
        ],
        stateDeps: [varName],
      };
    }

    case "useActionState": {
      reactImports.add("useActionState");
      const actionName = `${varName}Action`;
      const pendingName = `is${pascal}Pending`;
      const stateType = hook.valueType ? mapTypeToTs(hook.valueType) : "unknown";
      const initExpr = hook.valueType ? initVal : hook.initialValue?.trim() || "undefined";
      const body =
        hook.code && hook.code.trim()
          ? hook.code
              .split("\n")
              .map((l) => `${indent}  ${l}`)
              .join("\n")
          : `${indent}  return _prevState;`;
      lines.push(
        `${indent}const [${varName}, ${actionName}, ${pendingName}] = useActionState(async (_prevState: ${stateType}, _formData: FormData) => {\n${body}\n${indent}}, ${initExpr});`,
      );
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
        exports: [
          { name: varName, tsType: stateType },
          { name: actionName, tsType: "(payload: FormData) => void" },
          { name: pendingName, tsType: "boolean" },
        ],
        stateDeps: [varName, pendingName],
      };
    }

    case "useFormStatus": {
      reactDomImports.add("useFormStatus");
      lines.push(`${indent}const ${varName} = useFormStatus();`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
        exports: [{ name: varName, tsType: "ReturnType<typeof useFormStatus>" }],
        stateDeps: [varName],
      };
    }

    case "useSyncExternalStore": {
      reactImports.add("useSyncExternalStore");
      const storeType = hook.valueType ? mapTypeToTs(hook.valueType) : "unknown";
      const initExpr = hook.valueType ? initVal : hook.initialValue?.trim() || "undefined";
      const subscribeFn = `${varName}Subscribe`;
      const fallbackConst = `${varName}FallbackSnapshot`;
      const getSnapshotFn = `get${pascal}Snapshot`;
      helperLines.push(`const ${fallbackConst}: ${storeType} = ${initExpr};`);
      helperLines.push(`const ${subscribeFn} = (_onStoreChange: () => void) => () => {};`);
      helperLines.push(`const ${getSnapshotFn} = (): ${storeType} => ${fallbackConst};`);
      lines.push(
        `${indent}const ${varName} = useSyncExternalStore(${subscribeFn}, ${getSnapshotFn}, ${getSnapshotFn});`,
      );
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
        exports: [{ name: varName, tsType: storeType }],
        stateDeps: [varName],
      };
    }

    case "useImperativeHandle": {
      reactImports.add("useImperativeHandle");
      const refName = hook.inputParams?.[0]?.name || "ref";
      const body =
        hook.code && hook.code.trim()
          ? hook.code
              .split("\n")
              .map((l) => `${indent}  ${l}`)
              .join("\n")
          : `${indent}  return {};`;
      const depsSuffix = explicitDeps ? `, ${explicitDeps}` : "";
      lines.push(`${indent}useImperativeHandle(${refName}, () => {\n${body}\n${indent}}${depsSuffix});`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: refName,
        exports: [],
        stateDeps: [],
      };
    }

    case "use": {
      reactImports.add("use");
      const rawSource = hook.initialValue?.trim();
      let sourceExpr = rawSource || "";
      if (!sourceExpr) {
        const promiseConst = `${varName}DefaultPromise`;
        helperLines.push(
          `// Replace with a cached Promise or React Context.\nconst ${promiseConst}: Promise<${tsType}> = Promise.resolve(${hook.valueType ? initVal : "undefined"});`,
        );
        sourceExpr = promiseConst;
      }
      lines.push(`${indent}const ${varName} = use(${sourceExpr});`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
        exports: [{ name: varName, tsType }],
        stateDeps: [varName],
      };
    }

    case "useDebugValue": {
      reactImports.add("useDebugValue");
      lines.push(`${indent}useDebugValue(${hook.initialValue?.trim() || JSON.stringify(varName)});`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
        exports: [],
        stateDeps: [],
      };
    }

    case "useContext": {
      if (options?.forProvider) {
        reactImports.add("useState");
        const setter = hook.setterName?.trim()
          ? toVarName(hook.setterName.trim())
          : `set${pascal}`;
        const stateType = resolveUseStateValueType(hook);
        const typeArg = `<${stateType}>`;
        const initExpr = hook.valueType ? initVal : hook.initialValue?.trim() || "null";
        lines.push(`${indent}const [${varName}, ${setter}] = useState${typeArg}(${initExpr});`);
        return {
          lines,
          helperLines,
          reactImports: Array.from(reactImports),
          reactDomImports: Array.from(reactDomImports),
          symbolName: varName,
          exports: [
            { name: varName, tsType: stateType },
            { name: setter, tsType: `React.Dispatch<React.SetStateAction<${stateType}>>` },
          ],
          stateDeps: [varName],
        };
      }
      const { hookSymbol } = normalizeHookSymbol(hook.name);
      lines.push(`${indent}const ${varName} = ${hookSymbol}();`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
        exports: [{ name: varName, tsType }],
        stateDeps: [varName],
      };
    }

    case "custom":
    default: {
      const { hookSymbol } = normalizeHookSymbol(hook.name);
      const args = (hook.inputParams || []).map((p) => p.name).join(", ");
      const returnSchema = hook.returnSchema || [];
      lines.push(`${indent}const ${varName} = ${hookSymbol}(${args});`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
        exports: returnSchema.map((r) => ({
          name: r.name,
          tsType: mapTypeToTs(r.type),
        })),
        stateDeps: returnSchema.length > 0 ? [varName] : [],
      };
    }
  }
}

/**
 * Generates a Context Provider module (`context/<Pascal>Context.tsx`) for hooks with
 * shareMode === "provider", built directly from `generateHookDeclarationLines().exports`.
 */
export function generateContextProviderFile(
  hook: HookItem,
  scope: "app" | "zone",
  endpoints: (Endpoint & { nodeId: string })[] = [],
  options?: { fileBaseOverride?: string },
): {
  file: CompiledFile;
  providerSymbol: string;
  hookSymbol: string;
  contextSymbol: string;
  baseFilename: string;
  exports: HookExportBinding[];
} {
  const { hookSymbol, pascal, providerSymbol, contextSymbol } = normalizeProviderSymbols(hook);
  const valueInterfaceName = `${pascal}ContextValue`;
  const decl = generateHookDeclarationLines(hook, endpoints, { indent: "  ", forProvider: true });

  const reactImports = new Set<string>(["createContext", "useContext", ...decl.reactImports]);
  const reactDomImports = new Set<string>(decl.reactDomImports);
  const needsReactTypeNamespace = decl.exports.some((e) => e.tsType.includes("React."));
  if (needsReactTypeNamespace) {
    reactImports.add("type ReactNode");
  }

  const exports = decl.exports;
  const interfaceBody =
    exports.length > 0
      ? exports.map((e) => `  ${e.name}: ${e.tsType};`).join("\n")
      : `  // No exported context fields.`;

  let providedValueLine = "  const providedValue: " + valueInterfaceName + " = {};";
  if (exports.length > 0) {
    reactImports.add("useMemo");
    const fields = exports.map((e) => e.name).join(", ");
    const deps = decl.stateDeps.length > 0 ? decl.stateDeps.join(", ") : "";
    providedValueLine = `  const providedValue = useMemo<${valueInterfaceName}>(() => ({ ${fields} }), [${deps}]);`;
  }

  const baseFilename = options?.fileBaseOverride || `context/${pascal}Context.tsx`;
  const scopeComment = scope === "app" ? "App-scoped" : "Zone-scoped";
  const helperBlock = decl.helperLines.length > 0 ? `${decl.helperLines.join("\n\n")}\n\n` : "";
  const reactDefault = needsReactTypeNamespace ? "React, " : "";
  const childrenType = needsReactTypeNamespace ? "ReactNode" : "React.ReactNode";
  const reactDomLine =
    reactDomImports.size > 0
      ? `import { ${Array.from(reactDomImports).join(", ")} } from "react-dom";\n`
      : "";

  const content = `"use client";

import ${reactDefault || "React, "}{ ${Array.from(reactImports).join(", ")} } from "react";
${reactDomLine}
${helperBlock}export interface ${valueInterfaceName} {
${interfaceBody}
}

export const ${contextSymbol} = createContext<${valueInterfaceName} | undefined>(undefined);

export interface ${providerSymbol}Props {
  children: ${childrenType};
}

/** ${scopeComment} provider generated from Hook "${hook.name}". */
export function ${providerSymbol}({ children }: ${providerSymbol}Props) {
${decl.lines.join("\n")}
${providedValueLine}

  return (
    <${contextSymbol}.Provider value={providedValue}>
      {children}
    </${contextSymbol}.Provider>
  );
}

export function ${hookSymbol}(): ${valueInterfaceName} {
  const ctx = useContext(${contextSymbol});
  if (!ctx) {
    throw new Error("${hookSymbol} must be used within a ${providerSymbol}");
  }
  return ctx;
}
`;

  return {
    file: {
      filename: baseFilename,
      language: "typescript",
      content,
    },
    providerSymbol,
    hookSymbol,
    contextSymbol,
    baseFilename,
    exports,
  };
}

/**
 * Generates a standalone reusable TypeScript React Hook file from a HookItem.
 * Single built-in hooks derive their Result interface and return object directly
 * from `generateHookDeclarationLines().exports`.
 */
export function generateHookFile(
  hook: HookItem,
  endpoints: (Endpoint & { nodeId: string })[] = [],
  options?: { fileBaseOverride?: string },
): CompiledFile {
  const { hookSymbol: hookName, pascal: Pascal } = normalizeHookSymbol(hook.name);
  const inputParams = hook.inputParams || [];
  const returnSchema = hook.returnSchema || [];

  const inputInterfaceName = `${Pascal}Args`;
  const inputFields =
    inputParams.length > 0
      ? inputParams
          .map(
            (p) =>
              `  ${p.name}${p.required === false ? "?" : ""}: ${mapTypeToTs(p.type)};`,
          )
          .join("\n")
      : "  [key: string]: string | number | boolean | null | undefined;";

  const returnInterfaceName = `${Pascal}Result`;
  const boundEndpoint = hook.targetEndpointId
    ? endpoints.find((e) => e.id === hook.targetEndpointId)
    : undefined;

  const reactImports = new Set<string>();
  const reactDomImports = new Set<string>();
  const helperLines: string[] = [];
  let returnFields = "";
  let body = "";

  const isCustomFullBody =
    (hook.hookType === "custom" || hook.hookType === "useSyncExternalStore") &&
    Boolean(hook.code && hook.code.trim());

  const isCustomStepsBody =
    hook.hookType === "custom" &&
    hook.logicMode === "steps" &&
    Array.isArray(hook.actionSteps) &&
    hook.actionSteps.length > 0;

  if (isCustomFullBody) {
    const detected = detectReactHookImportsFromCode(hook.code!);
    detected.reactImports.forEach((i) => reactImports.add(i));
    detected.reactDomImports.forEach((i) => reactDomImports.add(i));
    returnFields =
      returnSchema.length > 0
        ? returnSchema
            .map(
              (r) =>
                `  ${r.name}${r.required === false ? "?" : ""}: ${mapTypeToTs(r.type)};`,
            )
            .join("\n")
        : "  [key: string]: unknown;";
    body = hook
      .code!.split("\n")
      .map((l) => `  ${l}`)
      .join("\n");
  } else if (isCustomStepsBody) {
    const compiled = compileEffectStepsToLines(hook.actionSteps!, endpoints, "  ");
    compiled.reactImports.forEach((i) => reactImports.add(i));
    compiled.reactDomImports.forEach((i) => reactDomImports.add(i));
    helperLines.push(...compiled.helperLines);
    returnFields =
      returnSchema.length > 0
        ? returnSchema
            .map(
              (r) =>
                `  ${r.name}${r.required === false ? "?" : ""}: ${mapTypeToTs(r.type)};`,
            )
            .join("\n")
        : "  [key: string]: unknown;";
    const returnObj =
      returnSchema.length > 0
        ? `{ ${returnSchema.map((r) => r.name).join(", ")} }`
        : "{}";
    body = `${compiled.lines.join("\n")}\n  return ${returnObj};`;
  } else if (boundEndpoint && returnSchema.length === 0) {
    reactImports.add("useState");
    reactImports.add("useEffect");
    const method = (boundEndpoint.type || "GET").toUpperCase();
    const route = boundEndpoint.name || "/";
    returnFields =
      "  data: Record<string, string | number | boolean | null> | null;\n  isLoading: boolean;\n  error: Error | null;";
    body = `  const [data, setData] = useState<Record<string, string | number | boolean | null> | null>(null);\n  const [isLoading, setIsLoading] = useState<boolean>(false);\n  const [error, setError] = useState<Error | null>(null);\n\n  useEffect(() => {\n    let isMounted = true;\n    setIsLoading(true);\n    fetch(${JSON.stringify(route)}, {\n      method: ${JSON.stringify(method)},\n      headers: { "Content-Type": "application/json" },\n    })\n      .then((res) => res.json())\n      .then((json: Record<string, string | number | boolean | null>) => { if (isMounted) { setData(json); setIsLoading(false); } })\n      .catch((err: Error) => { if (isMounted) { setError(err); setIsLoading(false); } });\n    return () => { isMounted = false; };\n  }, [JSON.stringify(args)]);\n\n  return { data, isLoading, error };`;
  } else if (hook.hookType !== "custom") {
    const decl = generateHookDeclarationLines(hook, endpoints, { indent: "  " });
    decl.reactImports.forEach((i) => reactImports.add(i));
    decl.reactDomImports.forEach((i) => reactDomImports.add(i));
    helperLines.push(...decl.helperLines);
    if (decl.exports.length > 0) {
      returnFields = decl.exports.map((e) => `  ${e.name}: ${e.tsType};`).join("\n");
      body = `${decl.lines.join("\n")}\n  return { ${decl.exports.map((e) => e.name).join(", ")} };`;
    } else {
      returnFields = "  // Effect-only hook.";
      body = `${decl.lines.join("\n")}\n  return {};`;
    }
  } else {
    // Blank custom hook: typed returnSchema if provided, else standard async hook contract
    reactImports.add("useState");
    if (returnSchema.length > 0) {
      returnFields = returnSchema
        .map(
          (r) =>
            `  ${r.name}${r.required === false ? "?" : ""}: ${mapTypeToTs(r.type)};`,
        )
        .join("\n");
      const defaults = returnSchema
        .map((r) => `    ${r.name}: ${defaultLiteralForType(r.type)},`)
        .join("\n");
      body = `  const [state] = useState<${returnInterfaceName}>({\n${defaults}\n  });\n  return state;`;
    } else {
      reactImports.add("useEffect");
      returnFields =
        "  data: Record<string, string | number | boolean | null> | null;\n  isLoading: boolean;\n  error: Error | null;";
      body = `  const [data, setData] = useState<Record<string, string | number | boolean | null> | null>(null);\n  const [isLoading, setIsLoading] = useState<boolean>(false);\n  const [error, setError] = useState<Error | null>(null);\n\n  // TODO: Implement custom hook logic\n  return { data, isLoading, error };`;
    }
  }

  const needsReactTypeNamespace = returnFields.includes("React.");
  const reactImportParts: string[] = [];
  if (reactImports.size > 0 || needsReactTypeNamespace) {
    const named = Array.from(reactImports);
    if (needsReactTypeNamespace) {
      reactImportParts.push(
        named.length > 0
          ? `import type React from "react";\nimport { ${named.join(", ")} } from "react";`
          : `import type React from "react";`,
      );
    } else if (named.length > 0) {
      reactImportParts.push(`import { ${named.join(", ")} } from "react";`);
    }
  }
  if (reactDomImports.size > 0) {
    reactImportParts.push(`import { ${Array.from(reactDomImports).join(", ")} } from "react-dom";`);
  }
  const importsBlock = reactImportParts.length > 0 ? `${reactImportParts.join("\n")}\n\n` : "";
  const helperBlock = helperLines.length > 0 ? `${helperLines.join("\n\n")}\n\n` : "";
  const argsParam =
    inputParams.length > 0 ? `args: ${inputInterfaceName}` : `args?: ${inputInterfaceName}`;
  const argsInterfaceBlock =
    inputParams.length > 0 || boundEndpoint
      ? `export interface ${inputInterfaceName} {\n${inputFields}\n}\n\n`
      : "";
  const signature =
    inputParams.length > 0 || boundEndpoint ? `${hookName}(${argsParam})` : `${hookName}()`;

  const content = `"use client";\n\n${importsBlock}${helperBlock}${argsInterfaceBlock}export interface ${returnInterfaceName} {\n${returnFields}\n}\n\nexport function ${signature}: ${returnInterfaceName} {\n${body}\n}\n`;

  return {
    filename: options?.fileBaseOverride || `hooks/${hookName}.ts`,
    language: "typescript",
    content,
  };
}

/**
 * Compiles all app- and zone-scoped HooksNode items into:
 * - Context Providers (`context/<Name>Context.tsx`) when shareMode resolves to "provider"
 * - Reusable custom hooks (`hooks/use<Name>.ts`) when shareMode resolves to "custom-hook"
 *
 * Strict: throws if any hook inside an app/zone HooksNode uses a hookType disallowed at that scope.
 */
export function compileFrontendNodes(
  allNodes: BackendNode[],
  _allEdges: BackendEdge[] = [],
  endpoints: (Endpoint & { nodeId: string })[] = [],
): CompiledFrontendResult {
  const globalFiles: CompiledFile[] = [];
  const appLocalFiles = new Map<string, CompiledFile[]>();
  const globalProviders: CompiledProviderMeta[] = [];
  const providersByApp = new Map<string, CompiledProviderMeta[]>();
  const customHooksByHookId = new Map<string, CompiledCustomHookMeta>();
  const providersByHookId = new Map<string, CompiledProviderMeta>();
  const usedGlobalFilenames = new Set<string>();
  const usedAppFilenames = new Map<string, Set<string>>();

  const hookNodes = allNodes.filter((n) => n.type === "hook");
  const webAppNodes = allNodes.filter((n) => n.type === "webApp");

  const getAppSlugForNode = (node: BackendNode): string => {
    if (node.data?.targetWebAppId) {
      const app = webAppNodes.find((a) => a.id === node.data?.targetWebAppId);
      if (app) {
        return (
          app.data?.appSlug ||
          app.data?.label?.toLowerCase().replace(/[^a-z0-9]+/g, "-") ||
          "web-app"
        );
      }
    }
    return (
      webAppNodes[0]?.data?.appSlug ||
      webAppNodes[0]?.data?.label?.toLowerCase().replace(/[^a-z0-9]+/g, "-") ||
      "web-app"
    );
  };

  const reserveFilename = (
    bucket: Set<string>,
    desired: string,
    zoneId?: string,
  ): string => {
    if (!bucket.has(desired)) {
      bucket.add(desired);
      return desired;
    }
    const extIdx = desired.lastIndexOf(".");
    const stem = extIdx === -1 ? desired : desired.slice(0, extIdx);
    const ext = extIdx === -1 ? "" : desired.slice(extIdx);
    const slashIdx = stem.lastIndexOf("/");
    const dir = slashIdx === -1 ? "" : stem.slice(0, slashIdx + 1);
    const base = slashIdx === -1 ? stem : stem.slice(slashIdx + 1);
    const prefix = zoneId ? `${toPascalCase(zoneId.replace(/^zone-/, ""))}` : "Alt";
    let candidate = `${dir}${prefix}${base}${ext}`;
    let counter = 2;
    while (bucket.has(candidate)) {
      candidate = `${dir}${prefix}${counter}${base}${ext}`;
      counter += 1;
    }
    bucket.add(candidate);
    return candidate;
  };

  hookNodes.forEach((hNode) => {
    const items: HookItem[] = Array.isArray(hNode.data?.reactHooks) ? hNode.data.reactHooks : [];
    const scope: HookScope = hNode.data?.scope === "app" ? "app" : "zone";
    const isSharedGlobal = scope === "app" && !hNode.data?.targetWebAppId;
    const zoneId = scope === "zone" ? hNode.data?.zoneId : undefined;
    const appSlug = isSharedGlobal ? undefined : getAppSlugForNode(hNode);
    const bucket = isSharedGlobal
      ? usedGlobalFilenames
      : (usedAppFilenames.get(appSlug!) ??
        (() => {
          const s = new Set<string>();
          usedAppFilenames.set(appSlug!, s);
          return s;
        })());

    items.forEach((hook) => {
      assertHookAllowedInScope(hook, scope, `HooksNode "${hNode.id}"`);
      const shareMode = resolveEffectiveShareMode(hook, scope);

      if (shareMode === "provider") {
        const { pascal } = normalizeProviderSymbols(hook);
        const fileBaseOverride = reserveFilename(bucket, `context/${pascal}Context.tsx`, zoneId);
        const { file, providerSymbol, hookSymbol, baseFilename, exports } =
          generateContextProviderFile(hook, scope, endpoints, { fileBaseOverride });
        const importPath = isSharedGlobal
          ? `@workspace/ui/${baseFilename.replace(/\.tsx$/, "")}`
          : `@/${baseFilename.replace(/\.tsx$/, "")}`;
        const meta: CompiledProviderMeta = {
          scope,
          ...(zoneId ? { zoneId } : {}),
          hookId: hook.id,
          hookName: hook.name,
          providerSymbol,
          hookSymbol,
          importPath,
          isGlobalPackage: isSharedGlobal,
          exports,
        };
        providersByHookId.set(hook.id, meta);

        if (isSharedGlobal) {
          globalFiles.push({
            ...file,
            filename: `packages/ui/src/${baseFilename}`,
          });
          globalProviders.push(meta);
        } else {
          if (!appLocalFiles.has(appSlug!)) appLocalFiles.set(appSlug!, []);
          appLocalFiles.get(appSlug!)!.push(file);
          if (!providersByApp.has(appSlug!)) providersByApp.set(appSlug!, []);
          providersByApp.get(appSlug!)!.push(meta);
        }
      } else {
        const { hookSymbol } = normalizeHookSymbol(hook.name);
        const fileBaseOverride = reserveFilename(bucket, `hooks/${hookSymbol}.ts`, zoneId);
        const file = generateHookFile(hook, endpoints, { fileBaseOverride });
        const importPath = isSharedGlobal
          ? `@workspace/ui/${file.filename.replace(/\.ts$/, "")}`
          : `@/${file.filename.replace(/\.ts$/, "")}`;
        customHooksByHookId.set(hook.id, {
          hookId: hook.id,
          hookName: hook.name,
          hookSymbol,
          importPath,
          isGlobalPackage: isSharedGlobal,
          scope,
          ...(zoneId ? { zoneId } : {}),
        });

        if (isSharedGlobal) {
          globalFiles.push({
            ...file,
            filename: `packages/ui/src/${file.filename}`,
          });
        } else {
          if (!appLocalFiles.has(appSlug!)) appLocalFiles.set(appSlug!, []);
          appLocalFiles.get(appSlug!)!.push(file);
        }
      }
    });
  });

  return {
    globalFiles,
    appLocalFiles,
    globalProviders,
    providersByApp,
    customHooksByHookId,
    providersByHookId,
  };
}
