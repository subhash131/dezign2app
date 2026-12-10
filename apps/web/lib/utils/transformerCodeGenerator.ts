import {
  getPackageExportSuggestions,
  type PackageExportSuggestion,
} from "./packageExportsRegistry";

export interface TransformerSchemaFieldLike {
  name: string;
  type?: string;
  required?: boolean;
}

export interface TransformerPackageImportLike {
  packageName: string;
  namedImports?: string[];
  defaultImport?: string;
  namespaceImport?: string;
  isTypeOnly?: boolean;
}

export interface ImportedTransformerLike {
  functionName?: string;
  name?: string;
  isAsync?: boolean;
  inputParamNames?: string[];
  inputSignature?: string;
  isCircular?: boolean;
}

export interface GenerateTransformerCodeOptions {
  functionName?: string;
  inputSchema?: TransformerSchemaFieldLike[];
  returnSchema?: TransformerSchemaFieldLike[];
  outputTypeName?: string;
  prompt?: string;
  packageImports?: TransformerPackageImportLike[];
  importedTransformers?: ImportedTransformerLike[];
}

/**
 * Validates if a string is a valid JavaScript identifier.
 */
function isValidIdentifier(name: string): boolean {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name);
}

interface ResolvedImportCall {
  varName: string;
  statement: string;
  isNamespace?: boolean;
}

function makeUniqueVarName(base: string, used: Set<string>): string {
  let candidate = base.endsWith("Result") ? `${base}Output` : `${base}Result`;
  if (!used.has(candidate)) {
    used.add(candidate);
    return candidate;
  }
  let idx = 2;
  while (used.has(`${candidate}${idx}`)) {
    idx += 1;
  }
  const unique = `${candidate}${idx}`;
  used.add(unique);
  return unique;
}

function buildPackageImportCall(
  symbol: string,
  packageName: string,
  suggestion: PackageExportSuggestion | undefined,
  inputFields: string[],
  usedVars: Set<string>,
): ResolvedImportCall {
  const varName = makeUniqueVarName(symbol, usedVars);
  const prefersZeroArgs = Boolean(
    suggestion?.snippet && suggestion.snippet.includes(`${symbol}()`),
  );
  const callExpr =
    !prefersZeroArgs && inputFields.length > 0
      ? `${symbol}(${inputFields[0]})`
      : `${symbol}()`;

  return {
    varName,
    statement: `const ${varName} = ${callExpr}; // from ${packageName}`,
  };
}

function extractParamNamesFromSignature(signature?: string): string[] {
  if (!signature) return [];
  const match = signature.match(/\{([^}]*)\}/);
  if (!match?.[1]) return [];
  return match[1]
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function collectImportCalls(
  packageImports: TransformerPackageImportLike[],
  importedTransformers: ImportedTransformerLike[],
  inputFields: string[],
): ResolvedImportCall[] {
  const calls: ResolvedImportCall[] = [];
  const usedVars = new Set<string>(inputFields);

  for (const imp of packageImports) {
    if (!imp || imp.isTypeOnly || !imp.packageName) continue;
    const pkgName = imp.packageName.trim();
    const suggestions = getPackageExportSuggestions(pkgName);
    const suggestionMap = new Map(suggestions.map((s) => [s.name, s]));

    if (imp.defaultImport) {
      const def = imp.defaultImport.trim();
      if (isValidIdentifier(def)) {
        const sug = suggestionMap.get(def);
        if (sug?.kind !== "type" && sug?.kind !== "interface") {
          calls.push(buildPackageImportCall(def, pkgName, sug, inputFields, usedVars));
        }
      }
    }

    for (const rawNamed of imp.namedImports || []) {
      const named = rawNamed?.trim() || "";
      if (!isValidIdentifier(named)) continue;
      const sug = suggestionMap.get(named);
      if (sug?.kind === "type" || sug?.kind === "interface") continue;
      calls.push(buildPackageImportCall(named, pkgName, sug, inputFields, usedVars));
    }

    if (imp.namespaceImport) {
      const ns = imp.namespaceImport.replace(/^\*\s+as\s+/, "").trim();
      if (isValidIdentifier(ns)) {
        calls.push({
          varName: "",
          statement: `// Available library namespace: ${ns} (from "${pkgName}")`,
          isNamespace: true,
        });
      }
    }
  }

  for (const tr of importedTransformers) {
    if (tr?.isCircular) continue;
    const fnName = (tr?.functionName || tr?.name || "").trim();
    if (!isValidIdentifier(fnName)) continue;
    const varName = makeUniqueVarName(fnName, usedVars);
    const rawParamNames =
      tr.inputParamNames && tr.inputParamNames.length > 0
        ? tr.inputParamNames
        : extractParamNamesFromSignature(tr.inputSignature);
    const paramNames = rawParamNames.filter(isValidIdentifier);
    const argPairs = paramNames.filter((p) => inputFields.includes(p));
    const argsStr =
      paramNames.length === 0
        ? ""
        : argPairs.length > 0
          ? `{ ${argPairs.join(", ")} }`
          : `{}`;
    const awaitPrefix = tr.isAsync ? "await " : "";
    calls.push({
      varName,
      statement: `const ${varName} = ${awaitPrefix}${fnName}(${argsStr});`,
    });
  }

  return calls;
}

/**
 * Generates default, clean, and typed TypeScript function body code for a transformer node.
 * Strictly aligns with the function definition:
 *   export function <functionName>( { <param1>, <param2> }: <InputType> ): <OutputType>
 */
export function generateDefaultTransformerCode(
  options: GenerateTransformerCodeOptions = {},
): string {
  const {
    inputSchema = [],
    returnSchema = [],
    outputTypeName = "TransformerOutput",
    prompt,
    packageImports = [],
    importedTransformers = [],
  } = options;

  const inputFields = inputSchema
    .map((f) => f.name?.trim() || "")
    .filter(isValidIdentifier);

  const returnFields = returnSchema
    .map((f) => f.name?.trim() || "")
    .filter(isValidIdentifier);

  const comment =
    prompt && prompt.trim()
      ? `// Specification: ${prompt.trim().split("\n").join("\n// ")}`
      : `// Transform input parameters to match ${outputTypeName}`;

  const importCalls = collectImportCalls(
    packageImports,
    importedTransformers,
    inputFields,
  );
  const setupLines = importCalls.map((c) => c.statement);
  const primaryResultVar = importCalls.find((c) => !c.isNamespace && c.varName)?.varName;
  const setupBlock = setupLines.length > 0 ? `${setupLines.join("\n")}\n` : "";

  // If return fields are explicitly declared in returnSchema, produce matching return entries
  if (returnFields.length > 0) {
    const returnLines = returnFields.map((field) => {
      if (inputFields.includes(field)) {
        return `  ${field},`;
      }
      const mappedVal =
        primaryResultVar ?? (inputFields.length > 0 ? inputFields[0] : `"transformed"`);
      return `  ${field}: ${mappedVal},`;
    });
    return `${comment}\n${setupBlock}return {\n${returnLines.join("\n")}\n};\n`;
  }

  // If a library function or imported transformer was invoked, return its result
  if (primaryResultVar) {
    return `${comment}\n${setupBlock}return {\n  result: ${primaryResultVar},\n};\n`;
  }

  // If input fields exist, return { result: firstField }
  if (inputFields.length > 0) {
    const firstField = inputFields[0];
    return `${comment}\n${setupBlock}return {\n  result: ${firstField},\n};\n`;
  }

  // Fallback when no input schema fields are defined
  return `${comment}\n${setupBlock}return {\n  result: "transformed",\n};\n`;
}

/**
 * Checks whether code is undefined, empty, or uses the legacy flawed template
 * that referenced `...inputs` or `(inputs, state, clone) => any`.
 */
export function isLegacyOrEmptyTransformerCode(
  code: string | null | undefined,
): boolean {
  if (!code || !code.trim()) {
    return true;
  }
  const trimmed = code.trim();
  if (trimmed.includes("(inputs, state, clone) => any")) {
    return true;
  }
  if (/return\s*\{\s*\.\.\.inputs\s*\};?/m.test(trimmed)) {
    return true;
  }
  if (trimmed.includes("...inputs")) {
    return true;
  }
  return false;
}

/**
 * Checks whether code is still an unedited starter template (either empty, legacy, or default).
 * Used when inputSchema changes to automatically adapt the starter return to the new fields
 * without overriding user's custom logic.
 */
export function isDefaultStarterTransformerCode(
  code: string | null | undefined,
): boolean {
  if (isLegacyOrEmptyTransformerCode(code)) {
    return true;
  }
  if (!code) {
    return true;
  }
  const trimmed = code.trim();
  const hasDefaultComment =
    trimmed.includes("// Transform input parameters to match") ||
    trimmed.includes("// Specification:");
  const isSimpleResultReturn =
    /^(\/\/[^\n]*\n\s*)*return\s*\{\s*result:\s*[^,}]+,?\s*\}\s*;?$/m.test(
      trimmed,
    );
  return hasDefaultComment && isSimpleResultReturn;
}
