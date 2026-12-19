import { BackendNode, BackendEdge } from "@/types/canvas";
import { CompiledFile, Endpoint, HookItem, HookScope } from "@workspace/canvas/types";
import { resolveEffectiveShareMode } from "@workspace/canvas";
import { toPascalCase, toVarName } from "./utils";

export interface CompiledProviderMeta {
  scope: "app" | "zone";
  zoneId?: string;
  hookId: string;
  hookName: string;
  providerSymbol: string;
  hookSymbol: string;
  importPath: string;
  isGlobalPackage: boolean;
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
  if (initialValue !== undefined && initialValue.trim() !== "") return initialValue.trim();
  const lower = (type || "string").trim().toLowerCase();
  if (["number", "int", "integer", "float", "double"].includes(lower)) return "0";
  if (["boolean", "bool"].includes(lower)) return "false";
  if (lower.endsWith("[]") || lower === "array") return "[]";
  if (lower === "object" || lower === "record") return "{}";
  if (lower.includes("null")) return "null";
  return '""';
}

function formatDepsArray(deps?: string[]): string {
  const clean = (deps || []).map((d) => d.trim()).filter(Boolean);
  return `[${clean.join(", ")}]`;
}

/**
 * Deterministic ordering for inline React hooks inside a component or controller hook:
 * 1) Context consumers & custom hooks
 * 2) State / refs / IDs / transitions
 * 3) Derived values (useMemo / useCallback / useDeferredValue)
 * 4) Effects (useInsertionEffect / useLayoutEffect / useEffect)
 */
export function sortHooksByEmissionOrder(hooks: HookItem[]): HookItem[] {
  const rank = (hookType: HookItem["hookType"]): number => {
    if (hookType === "useContext" || hookType === "custom" || hookType === "use") return 1;
    if (
      hookType === "useState" ||
      hookType === "useReducer" ||
      hookType === "useRef" ||
      hookType === "useId" ||
      hookType === "useTransition" ||
      hookType === "useActionState" ||
      hookType === "useOptimistic" ||
      hookType === "useSyncExternalStore" ||
      hookType === "useFormStatus"
    ) {
      return 2;
    }
    if (
      hookType === "useMemo" ||
      hookType === "useCallback" ||
      hookType === "useDeferredValue" ||
      hookType === "useImperativeHandle"
    ) {
      return 3;
    }
    return 4;
  };
  return [...hooks].sort((a, b) => rank(a.hookType) - rank(b.hookType));
}

/**
 * Generates real inline TypeScript/React hook declaration lines for a HookItem.
 */
export function generateHookDeclarationLines(
  hook: HookItem,
  endpoints: (Endpoint & { nodeId: string })[] = [],
  options?: { indent?: string },
): HookDeclarationResult {
  const indent = options?.indent ?? "  ";
  const varName = toVarName(hook.name || "hookValue");
  const pascal = toPascalCase(varName);
  const tsType = hook.valueType ? mapTypeToTs(hook.valueType) : "unknown";
  const initVal = defaultLiteralForType(hook.valueType, hook.initialValue);
  const deps = formatDepsArray(hook.deps);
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
      const setter = hook.setterName?.trim()
        ? toVarName(hook.setterName.trim())
        : `set${pascal}`;
      const typeArg = hook.valueType ? `<${tsType}>` : "";
      lines.push(`${indent}const [${varName}, ${setter}] = useState${typeArg}(${initVal});`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
      };
    }

    case "useReducer": {
      reactImports.add("useReducer");
      const stateTypeName = `${pascal}State`;
      const actionTypeName = `${pascal}Action`;
      const reducerName = `${varName}Reducer`;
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
      const switchCases =
        actions.length > 0
          ? actions
              .map((a) => `    case ${JSON.stringify(a.name)}:\n      return state;`)
              .join("\n")
          : `    case "RESET":\n      return state;`;

      helperLines.push(`type ${stateTypeName} = ${tsType};`);
      helperLines.push(`type ${actionTypeName} = ${unionArms};`);
      helperLines.push(
        `function ${reducerName}(state: ${stateTypeName}, action: ${actionTypeName}): ${stateTypeName} {\n  switch (action.type) {\n${switchCases}\n    default:\n      return state;\n  }\n}`,
      );
      lines.push(`${indent}const [${varName}, dispatch${pascal}] = useReducer(${reducerName}, ${initVal});`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
      };
    }

    case "useRef": {
      reactImports.add("useRef");
      const typeArg = hook.valueType ? `<${tsType}>` : "";
      const refInit = hook.initialValue !== undefined && hook.initialValue.trim() !== "" ? hook.initialValue.trim() : "null";
      lines.push(`${indent}const ${varName} = useRef${typeArg}(${refInit});`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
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
      lines.push(`${indent}const ${varName} = useMemo(() => {\n${body}\n${indent}}, ${deps});`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
      };
    }

    case "useCallback": {
      reactImports.add("useCallback");
      const params = (hook.inputParams || [])
        .map((p) => `${p.name}${p.required === false ? "?" : ""}: ${mapTypeToTs(p.type)}`)
        .join(", ");
      const body =
        hook.code && hook.code.trim()
          ? hook.code
              .split("\n")
              .map((l) => `${indent}  ${l}`)
              .join("\n")
          : `${indent}  // TODO: Implement ${varName} callback`;
      lines.push(`${indent}const ${varName} = useCallback((${params}) => {\n${body}\n${indent}}, ${deps});`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
      };
    }

    case "useEffect":
    case "useLayoutEffect":
    case "useInsertionEffect": {
      reactImports.add(hook.hookType);
      const boundEndpoint = hook.targetEndpointId
        ? endpoints.find((e) => e.id === hook.targetEndpointId)
        : undefined;
      const body =
        hook.code && hook.code.trim()
          ? hook.code
              .split("\n")
              .map((l) => `${indent}  ${l}`)
              .join("\n")
          : boundEndpoint
            ? `${indent}  let isMounted = true;\n${indent}  fetch(${JSON.stringify(boundEndpoint.name || "/")}, { method: ${JSON.stringify((boundEndpoint.type || "GET").toUpperCase())} })\n${indent}    .then((res) => res.json())\n${indent}    .catch(() => { if (isMounted) { /* handle error */ } });\n${indent}  return () => { isMounted = false; };`
            : `${indent}  // TODO: Implement ${varName} (${hook.hookType})`;
      lines.push(`${indent}${hook.hookType}(() => {\n${body}\n${indent}}, ${deps});`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
      };
    }

    case "useTransition": {
      reactImports.add("useTransition");
      lines.push(`${indent}const [is${pascal}Pending, start${pascal}Transition] = useTransition();`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: `start${pascal}Transition`,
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
      };
    }

    case "useOptimistic": {
      reactImports.add("useOptimistic");
      lines.push(
        `${indent}const [${varName}, addOptimistic${pascal}] = useOptimistic<${tsType}, ${tsType}>(${initVal}, (_current, next) => next);`,
      );
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
      };
    }

    case "useActionState": {
      reactImports.add("useActionState");
      const body =
        hook.code && hook.code.trim()
          ? hook.code
              .split("\n")
              .map((l) => `${indent}  ${l}`)
              .join("\n")
          : `${indent}  return _prevState;`;
      lines.push(
        `${indent}const [${varName}, ${varName}Action, is${pascal}Pending] = useActionState(async (_prevState: ${tsType}, _formData: FormData) => {\n${body}\n${indent}}, ${initVal});`,
      );
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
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
      };
    }

    case "useSyncExternalStore": {
      reactImports.add("useSyncExternalStore");
      lines.push(
        `${indent}const ${varName} = useSyncExternalStore(() => () => {}, () => ${initVal}, () => ${initVal});`,
      );
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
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
      lines.push(`${indent}useImperativeHandle(${refName}, () => {\n${body}\n${indent}}, ${deps});`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: refName,
      };
    }

    case "use": {
      reactImports.add("use");
      const sourceExpr = hook.initialValue?.trim() || "Promise.resolve(null)";
      lines.push(`${indent}const ${varName} = use(${sourceExpr});`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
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
      };
    }

    case "useContext": {
      const { hookSymbol } = normalizeHookSymbol(hook.name);
      lines.push(`${indent}const ${varName} = ${hookSymbol}();`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
      };
    }

    case "custom":
    default: {
      const { hookSymbol } = normalizeHookSymbol(hook.name);
      const args = (hook.inputParams || []).map((p) => p.name).join(", ");
      lines.push(`${indent}const ${varName} = ${hookSymbol}(${args});`);
      return {
        lines,
        helperLines,
        reactImports: Array.from(reactImports),
        reactDomImports: Array.from(reactDomImports),
        symbolName: varName,
      };
    }
  }
}

/**
 * Generates a Context Provider module (`context/<Pascal>Context.tsx`) for hooks with shareMode === "provider".
 */
export function generateContextProviderFile(
  hook: HookItem,
  scope: "app" | "zone",
  endpoints: (Endpoint & { nodeId: string })[] = [],
): {
  file: CompiledFile;
  providerSymbol: string;
  hookSymbol: string;
  contextSymbol: string;
  baseFilename: string;
} {
  const { hookSymbol, pascal, providerSymbol, contextSymbol } = normalizeProviderSymbols(hook);
  const valueInterfaceName = `${pascal}ContextValue`;
  const returnSchema = hook.returnSchema || [];

  const reactImports = new Set<string>(["createContext", "useContext", "useMemo"]);
  const providerBodyLines: string[] = [];
  let valueExpr = "{}";
  let interfaceBody = "";

  if (hook.hookType === "useState") {
    reactImports.add("useState");
    const tsType = mapTypeToTs(hook.valueType || "string");
    const initVal = defaultLiteralForType(hook.valueType, hook.initialValue);
    const setterName = hook.setterName?.trim()
      ? toVarName(hook.setterName.trim())
      : `set${pascal}`;
    const valueField = toVarName(hook.name.replace(/^use/, "") || "value");
    interfaceBody = `  ${valueField}: ${tsType};\n  ${setterName}: (next: ${tsType}) => void;`;
    providerBodyLines.push(`  const [${valueField}, ${setterName}] = useState<${tsType}>(${initVal});`);
    valueExpr = `useMemo(() => ({ ${valueField}, ${setterName} }), [${valueField}])`;
  } else if (hook.hookType === "useReducer") {
    const decl = generateHookDeclarationLines(hook, endpoints, { indent: "  " });
    decl.reactImports.forEach((i) => reactImports.add(i));
    const stateType = mapTypeToTs(hook.valueType);
    const stateVar = toVarName(hook.name || "state");
    const dispatchVar = `dispatch${toPascalCase(stateVar)}`;
    interfaceBody = `  state: ${stateType};\n  dispatch: typeof ${dispatchVar};`;
    providerBodyLines.push(...decl.lines);
    valueExpr = `useMemo(() => ({ state: ${stateVar}, dispatch: ${dispatchVar} }), [${stateVar}])`;
  } else {
    const fields =
      returnSchema.length > 0
        ? returnSchema
            .map((r) => `  ${r.name}${r.required === false ? "?" : ""}: ${mapTypeToTs(r.type)};`)
            .join("\n")
        : `  value: ${hook.valueType ? mapTypeToTs(hook.valueType) : "Record<string, unknown> | null"};\n  setValue: (next: ${hook.valueType ? mapTypeToTs(hook.valueType) : "Record<string, unknown> | null"}) => void;`;
    interfaceBody = fields;

    if (hook.code && hook.code.trim()) {
      providerBodyLines.push(
        ...hook.code.split("\n").map((l) => `  ${l}`),
      );
      valueExpr = "contextValue";
    } else if (returnSchema.length > 0) {
      reactImports.add("useState");
      const defaults = returnSchema
        .map((r) => `${r.name}: ${defaultLiteralForType(r.type)}`)
        .join(", ");
      providerBodyLines.push(`  const [state] = useState<${valueInterfaceName}>({ ${defaults} });`);
      valueExpr = "state";
    } else {
      reactImports.add("useState");
      const tsType = hook.valueType ? mapTypeToTs(hook.valueType) : "Record<string, unknown> | null";
      const initVal = hook.valueType ? defaultLiteralForType(hook.valueType, hook.initialValue) : "null";
      providerBodyLines.push(`  const [value, setValue] = useState<${tsType}>(${initVal});`);
      valueExpr = `useMemo(() => ({ value, setValue }), [value])`;
    }
  }

  const baseFilename = `context/${pascal}Context.tsx`;
  const scopeComment = scope === "app" ? "App-scoped" : "Zone-scoped";
  const reducerHelperBlock =
    hook.hookType === "useReducer"
      ? `${generateHookDeclarationLines(hook, endpoints).helperLines.join("\n\n")}\n\n`
      : "";

  const content = `"use client";

import React, { ${Array.from(reactImports).join(", ")} } from "react";

${reducerHelperBlock}export interface ${valueInterfaceName} {
${interfaceBody}
}

export const ${contextSymbol} = createContext<${valueInterfaceName} | undefined>(undefined);

export interface ${providerSymbol}Props {
  children: React.ReactNode;
}

/** ${scopeComment} provider generated from Hook "${hook.name}". */
export function ${providerSymbol}({ children }: ${providerSymbol}Props) {
${providerBodyLines.join("\n")}
  const providedValue = ${valueExpr};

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
  };
}

/**
 * Generates a standalone reusable TypeScript React Hook file from a HookItem.
 */
export function generateHookFile(
  hook: HookItem,
  endpoints: (Endpoint & { nodeId: string })[] = [],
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
  const returnFields =
    returnSchema.length > 0
      ? returnSchema
          .map(
            (r) =>
              `  ${r.name}${r.required === false ? "?" : ""}: ${mapTypeToTs(r.type)};`,
          )
          .join("\n")
      : `  data: Record<string, string | number | boolean | null> | null;\n  isLoading: boolean;\n  error: Error | null;`;

  const boundEndpoint = hook.targetEndpointId
    ? endpoints.find((e) => e.id === hook.targetEndpointId)
    : undefined;

  const reactImports = new Set<string>();
  const helperLines: string[] = [];
  let body = "";

  if (hook.code && hook.code.trim()) {
    reactImports.add("useState");
    reactImports.add("useEffect");
    body = hook.code
      .split("\n")
      .map((l) => `  ${l}`)
      .join("\n");
  } else if (boundEndpoint) {
    reactImports.add("useState");
    reactImports.add("useEffect");
    const method = (boundEndpoint.type || "GET").toUpperCase();
    const route = boundEndpoint.name || "/";
    body = `  const [data, setData] = useState<Record<string, string | number | boolean | null> | null>(null);\n  const [isLoading, setIsLoading] = useState<boolean>(false);\n  const [error, setError] = useState<Error | null>(null);\n\n  useEffect(() => {\n    let isMounted = true;\n    setIsLoading(true);\n    fetch("${route}", {\n      method: "${method}",\n      headers: { "Content-Type": "application/json" },\n    })\n      .then((res) => res.json())\n      .then((json: Record<string, string | number | boolean | null>) => { if (isMounted) { setData(json); setIsLoading(false); } })\n      .catch((err: Error) => { if (isMounted) { setError(err); setIsLoading(false); } });\n    return () => { isMounted = false; };\n  }, [JSON.stringify(args)]);\n\n  return { data, isLoading, error };`;
  } else if (hook.hookType !== "custom" && hook.hookType !== "useContext") {
    const decl = generateHookDeclarationLines(hook, endpoints, { indent: "  " });
    decl.reactImports.forEach((i) => reactImports.add(i));
    helperLines.push(...decl.helperLines);
    const isEffectOnly =
      hook.hookType === "useEffect" ||
      hook.hookType === "useLayoutEffect" ||
      hook.hookType === "useInsertionEffect" ||
      hook.hookType === "useDebugValue" ||
      hook.hookType === "useImperativeHandle";
    body = isEffectOnly
      ? `${decl.lines.join("\n")}\n  return { data: null, isLoading: false, error: null };`
      : `${decl.lines.join("\n")}\n  return { data: null, isLoading: false, error: null, ${decl.symbolName} };`;
  } else {
    reactImports.add("useState");
    reactImports.add("useEffect");
    body = `  const [data, setData] = useState<Record<string, string | number | boolean | null> | null>(null);\n  const [isLoading, setIsLoading] = useState<boolean>(false);\n  const [error, setError] = useState<Error | null>(null);\n\n  // TODO: Implement ${hook.hookType} hook logic\n  return { data, isLoading, error };`;
  }

  const reactImportLine =
    reactImports.size > 0
      ? `import { ${Array.from(reactImports).join(", ")} } from "react";\n\n`
      : "";
  const helperBlock = helperLines.length > 0 ? `${helperLines.join("\n\n")}\n\n` : "";

  const content = `"use client";\n\n${reactImportLine}${helperBlock}export interface ${inputInterfaceName} {\n${inputFields}\n}\n\nexport interface ${returnInterfaceName} {\n${returnFields}\n}\n\nexport function ${hookName}(args?: ${inputInterfaceName}): ${returnInterfaceName} {\n${body}\n}\n`;

  return {
    filename: `hooks/${hookName}.ts`,
    language: "typescript",
    content,
  };
}

/**
 * Compiles all app- and zone-scoped HooksNode items into:
 * - Context Providers (`context/<Name>Context.tsx`) when shareMode resolves to "provider"
 * - Reusable custom hooks (`hooks/use<Name>.ts`) when shareMode resolves to "custom-hook"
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

  hookNodes.forEach((hNode) => {
    const items: HookItem[] = Array.isArray(hNode.data?.reactHooks) ? hNode.data.reactHooks : [];
    const scope: HookScope = hNode.data?.scope === "app" ? "app" : "zone";
    const isSharedGlobal = scope === "app" && !hNode.data?.targetWebAppId;
    const zoneId = scope === "zone" ? hNode.data?.zoneId : undefined;

    items.forEach((hook) => {
      const shareMode = resolveEffectiveShareMode(hook, scope);

      if (shareMode === "provider") {
        const { file, providerSymbol, hookSymbol, baseFilename } = generateContextProviderFile(
          hook,
          scope,
          endpoints,
        );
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
        };
        providersByHookId.set(hook.id, meta);

        if (isSharedGlobal) {
          globalFiles.push({
            ...file,
            filename: `packages/ui/src/${baseFilename}`,
          });
          globalProviders.push(meta);
        } else {
          const appSlug = getAppSlugForNode(hNode);
          if (!appLocalFiles.has(appSlug)) appLocalFiles.set(appSlug, []);
          appLocalFiles.get(appSlug)!.push(file);
          if (!providersByApp.has(appSlug)) providersByApp.set(appSlug, []);
          providersByApp.get(appSlug)!.push(meta);
        }
      } else {
        const file = generateHookFile(hook, endpoints);
        const { hookSymbol } = normalizeHookSymbol(hook.name);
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
          const appSlug = getAppSlugForNode(hNode);
          if (!appLocalFiles.has(appSlug)) appLocalFiles.set(appSlug, []);
          appLocalFiles.get(appSlug)!.push(file);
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
