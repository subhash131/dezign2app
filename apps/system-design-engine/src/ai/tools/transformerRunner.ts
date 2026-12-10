import { generateCanvasId } from "@workspace/canvas";

export interface TransformerSchemaField {
  id?: string;
  name: string;
  type: string;
  required?: boolean;
  isArray?: boolean;
}

export interface TransformerPackageImportLike {
  packageName: string;
  namedImports?: string[];
  defaultImport?: string;
  namespaceImport?: string;
  isTypeOnly?: boolean;
}

export interface TransformerTestCaseRecord {
  id: string;
  label: string;
  inputs: Record<string, unknown>;
  expectedOutput?: unknown;
  expectedPattern?: string;
  lastOutput?: unknown;
  lastError?: string;
  lastRunAt?: string;
}

export interface CanvasNodeLike {
  id: string;
  type: string;
  data?: Record<string, unknown>;
}

export interface CanvasEdgeLike {
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
}

export interface TransformerTestCaseRunResult {
  id: string;
  label: string;
  inputs: Record<string, unknown>;
  passed: boolean;
  output?: unknown;
  error?: string;
  runAt: string;
}

export interface TransformerTestSuiteResult {
  ok: boolean;
  nodeId: string;
  functionName: string;
  allPassed: boolean;
  skipped?: boolean;
  skipReason?: string;
  skippedExecution?: boolean;
  unresolvedPackages: string[];
  total: number;
  passed: number;
  failed: number;
  results: TransformerTestCaseRunResult[];
  updatedTestCases: TransformerTestCaseRecord[];
}

const AsyncFunction = Object.getPrototypeOf(async function () {})
  .constructor as new (...args: string[]) => (...args: unknown[]) => Promise<unknown>;

function synthesizeDefaultValue(field: TransformerSchemaField): unknown {
  if (field.isArray) return [];
  const t = (field.type || "string").toLowerCase();
  if (t === "number" || t === "int" || t === "float") return 1;
  if (t === "boolean" || t === "bool") return true;
  if (t === "object" || t.startsWith("{")) return {};
  if (t.endsWith("[]") || t.startsWith("array")) return [];
  return "sample";
}

function synthesizeDefaultInputs(
  inputSchema: readonly TransformerSchemaField[],
): Record<string, unknown> {
  const inputs: Record<string, unknown> = {};
  for (const field of inputSchema) {
    if (!field?.name) continue;
    inputs[field.name] = synthesizeDefaultValue(field);
  }
  return inputs;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, i) => deepEqual(v, b[i]));
  }
  if (typeof a === "object") {
    const aObj = a as Record<string, unknown>;
    const bObj = b as Record<string, unknown>;
    const aKeys = Object.keys(aObj).filter((k) => aObj[k] !== undefined);
    const bKeys = Object.keys(bObj).filter((k) => bObj[k] !== undefined);
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every((k) => Object.prototype.hasOwnProperty.call(bObj, k) && deepEqual(aObj[k], bObj[k]));
  }
  return false;
}

function assertExpectedCaseOutcome(
  output: unknown,
  tc: TransformerTestCaseRecord,
): string | undefined {
  if (tc.expectedOutput !== undefined && !deepEqual(output, tc.expectedOutput)) {
    return `Expected output ${JSON.stringify(tc.expectedOutput)}, got ${JSON.stringify(output)}.`;
  }
  if (tc.expectedPattern) {
    let re: RegExp;
    try {
      re = new RegExp(tc.expectedPattern);
    } catch (err) {
      return `Invalid expectedPattern "${tc.expectedPattern}": ${err instanceof Error ? err.message : String(err)}`;
    }
    const serialized = typeof output === "string" ? output : JSON.stringify(output);
    if (!re.test(serialized ?? "")) {
      return `Output ${serialized} did not match expectedPattern /${tc.expectedPattern}/.`;
    }
  }
  return undefined;
}

function validateOutputAgainstReturnSchema(
  output: unknown,
  returnSchema: readonly TransformerSchemaField[],
): string | undefined {
  if (output === undefined) {
    return "Transformer returned undefined (return value must always be an object).";
  }
  if (typeof output !== "object" || output === null || Array.isArray(output)) {
    const schemaNames =
      returnSchema && returnSchema.length > 0
        ? ` matching returnSchema (${returnSchema.map((f) => f.name).join(", ")})`
        : "";
    return `Expected a plain object${schemaNames}, got ${output === null ? "null" : Array.isArray(output) ? "array" : typeof output}. Return value must always be an object.`;
  }

  if (!returnSchema || returnSchema.length === 0) return undefined;

  const record = output as Record<string, unknown>;
  for (const field of returnSchema) {
    if (!field?.name) continue;
    const val = record[field.name];
    if (field.required !== false && val === undefined) {
      return `Missing required returnSchema field "${field.name}".`;
    }
    if (val === undefined || val === null) continue;
    const expected = (field.type || "").toLowerCase();
    if (field.isArray || expected.endsWith("[]")) {
      if (!Array.isArray(val)) {
        return `Return field "${field.name}" expected array, got ${typeof val}.`;
      }
    } else if (expected === "string" && typeof val !== "string") {
      return `Return field "${field.name}" expected string, got ${typeof val}.`;
    } else if (
      (expected === "number" || expected === "int" || expected === "float") &&
      typeof val !== "number"
    ) {
      return `Return field "${field.name}" expected number, got ${typeof val}.`;
    } else if ((expected === "boolean" || expected === "bool") && typeof val !== "boolean") {
      return `Return field "${field.name}" expected boolean, got ${typeof val}.`;
    }
  }
  return undefined;
}

async function resolvePackageBindingsInNode(
  packageImports: readonly TransformerPackageImportLike[],
): Promise<{ bindings: Record<string, unknown>; unresolvedPackages: string[] }> {
  const bindings: Record<string, unknown> = {};
  const unresolvedPackages: string[] = [];
  const seen = new Set<string>();

  for (const pkg of packageImports) {
    if (!pkg || pkg.isTypeOnly || !pkg.packageName?.trim()) continue;
    const pkgName = pkg.packageName.trim();
    if (seen.has(pkgName)) continue;
    seen.add(pkgName);

    let mod: Record<string, unknown> | undefined;
    try {
      mod = (await import(pkgName)) as Record<string, unknown>;
    } catch {
      try {
        mod = (await import(`node:${pkgName}`)) as Record<string, unknown>;
      } catch {
        unresolvedPackages.push(pkgName);
        continue;
      }
    }

    if (pkg.defaultImport?.trim()) {
      bindings[pkg.defaultImport.trim()] = mod.default ?? mod;
    }
    for (const named of pkg.namedImports || []) {
      const sym = named?.trim();
      if (sym) bindings[sym] = mod[sym];
    }
    if (pkg.namespaceImport?.trim()) {
      const ns = pkg.namespaceImport.replace(/^\*\s+as\s+/, "").trim();
      if (ns) bindings[ns] = mod;
    }
  }

  return { bindings, unresolvedPackages };
}

function findImportedTransformerNodes(
  targetNodeId: string,
  allNodes: readonly CanvasNodeLike[],
  allEdges: readonly CanvasEdgeLike[],
): CanvasNodeLike[] {
  const nodeById = new Map(allNodes.map((n) => [n.id, n]));
  const result: CanvasNodeLike[] = [];
  const seenIds = new Set<string>();

  for (const edge of allEdges) {
    if (edge.target !== targetNodeId) continue;
    const isTransformerIn =
      edge.targetHandle === "transformer-in" ||
      edge.sourceHandle === "transformer-out";
    if (!isTransformerIn) continue;

    let src = nodeById.get(edge.source);
    if (src?.type === "transformer_ref" && typeof src.data?.transformerRef === "string") {
      src = nodeById.get(src.data.transformerRef);
    }
    if (src && src.type === "transformer" && src.id !== targetNodeId && !seenIds.has(src.id)) {
      seenIds.add(src.id);
      result.push(src);
    }
  }

  return result;
}

async function compileTransformerCallable(
  node: CanvasNodeLike,
  allNodes: readonly CanvasNodeLike[],
  allEdges: readonly CanvasEdgeLike[],
  visited: Set<string>,
): Promise<{
  fn?: (inputs: Record<string, unknown>) => Promise<unknown>;
  unresolvedPackages: string[];
  compileError?: string;
}> {
  if (visited.has(node.id)) {
    return { unresolvedPackages: [], compileError: `Circular transformer import on "${node.id}".` };
  }
  const nextVisited = new Set(visited);
  nextVisited.add(node.id);

  const code = typeof node.data?.code === "string" ? node.data.code : "";
  if (!code.trim()) {
    return { unresolvedPackages: [], compileError: "No code defined for this transformer." };
  }
  if (/^\s*import\s+/m.test(code)) {
    return {
      unresolvedPackages: [],
      compileError:
        "Raw `import` statements are not allowed inside transformer `code`; use `packageImports` instead.",
    };
  }
  if (/\brequire\s*\(/.test(code)) {
    return {
      unresolvedPackages: [],
      compileError:
        "Raw `require(...)` calls are not allowed inside transformer `code`; configure external packages via `packageImports` and `customDependencies` instead.",
    };
  }
  if (/^\s*export\s+(?:async\s+)?(?:function|interface|type)\b/m.test(code)) {
    return {
      unresolvedPackages: [],
      compileError:
        "Do not declare `export function`, `export interface`, or `export type` inside transformer `code`; they are auto-generated from `functionName`, `inputSchema`, and `returnSchema`.",
    };
  }

  const packageImports = Array.isArray(node.data?.packageImports)
    ? (node.data.packageImports as TransformerPackageImportLike[])
    : [];
  const { bindings, unresolvedPackages } = await resolvePackageBindingsInNode(packageImports);

  // Recursively compile reused/imported transformers
  const importedNodes = findImportedTransformerNodes(node.id, allNodes, allEdges);
  for (const impNode of importedNodes) {
    const impFnName = String(impNode.data?.functionName || impNode.data?.label || "").trim();
    if (!impFnName) continue;
    const compiled = await compileTransformerCallable(impNode, allNodes, allEdges, nextVisited);
    unresolvedPackages.push(...compiled.unresolvedPackages);
    if (compiled.compileError) {
      return {
        unresolvedPackages: Array.from(new Set(unresolvedPackages)),
        compileError: `Imported transformer "${impFnName}" error: ${compiled.compileError}`,
      };
    }
    if (compiled.fn) {
      bindings[impFnName] = compiled.fn;
    }
  }

  const inputSchema = Array.isArray(node.data?.inputSchema)
    ? (node.data.inputSchema as TransformerSchemaField[])
    : [];
  const inputNames = inputSchema
    .map((f) => f?.name?.trim())
    .filter((n): n is string => Boolean(n && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(n)));

  if (
    !inputNames.includes("input") &&
    (/\b(?:const|let|var)\s+(?:\{[^{};]*\}|[A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*input\b/.test(code) ||
      (inputNames.length > 0 &&
        new RegExp(`\\binput\\??\\.(?:${inputNames.join("|")})\\b`).test(code)))
  ) {
    return {
      unresolvedPackages: Array.from(new Set(unresolvedPackages)),
      compileError: `Do not destructure \`input\` (\`const { ... } = input\`) or access \`input.<field>\` inside transformer \`code\`; input parameters (${
        inputNames.length > 0 ? inputNames.join(", ") : "none"
      }) are already destructured in scope.`,
    };
  }

  const bodyLines: string[] = [];
  if (inputNames.length > 0) {
    bodyLines.push(`const { ${inputNames.join(", ")} } = __inputs__ ?? {};`);
  }
  bodyLines.push(code);

  const bindingNames = Object.keys(bindings);
  const bindingValues = Object.values(bindings);

  let compiledFn: (...args: unknown[]) => Promise<unknown>;
  try {
    compiledFn = new AsyncFunction("__inputs__", ...bindingNames, bodyLines.join("\n"));
  } catch (err) {
    return {
      unresolvedPackages: Array.from(new Set(unresolvedPackages)),
      compileError: err instanceof Error ? err.message : String(err),
    };
  }

  return {
    unresolvedPackages: Array.from(new Set(unresolvedPackages)),
    fn: async (inputs: Record<string, unknown>) => compiledFn(inputs ?? {}, ...bindingValues),
  };
}

/**
 * Compiles and executes a TransformerNode's code against its saved `testCases`
 * (or a synthesized smoke-test input when `testCases` is empty).
 */
export async function executeTransformerTests(params: {
  targetNode: CanvasNodeLike;
  allNodes: readonly CanvasNodeLike[];
  allEdges: readonly CanvasEdgeLike[];
  testCases?: TransformerTestCaseRecord[];
  timeoutMs?: number;
}): Promise<TransformerTestSuiteResult> {
  const { targetNode, allNodes, allEdges, testCases: providedCases, timeoutMs = 5000 } = params;
  const data = targetNode.data || {};
  const functionName = String(data.functionName || data.label || targetNode.id);
  const logicMode = String(data.logicMode || (data.code ? "code" : "natural_language"));
  const code = typeof data.code === "string" ? data.code : "";
  const inputSchema = Array.isArray(data.inputSchema)
    ? (data.inputSchema as TransformerSchemaField[])
    : [];
  const returnSchema = Array.isArray(data.returnSchema)
    ? (data.returnSchema as TransformerSchemaField[])
    : [];
  const existingCases =
    providedCases !== undefined
      ? providedCases
      : Array.isArray(data.testCases)
        ? (data.testCases as TransformerTestCaseRecord[])
        : [];

  if (logicMode === "natural_language" && !code.trim()) {
    return {
      ok: true,
      nodeId: targetNode.id,
      functionName,
      allPassed: true,
      skipped: true,
      skipReason: "Transformer is in natural_language mode without code.",
      unresolvedPackages: [],
      total: 0,
      passed: 0,
      failed: 0,
      results: [],
      updatedTestCases: existingCases,
    };
  }

  const compiled = await compileTransformerCallable(
    targetNode,
    allNodes,
    allEdges,
    new Set<string>(),
  );
  const casesToRun: TransformerTestCaseRecord[] =
    existingCases.length > 0
      ? existingCases
      : [
          {
            id: generateCanvasId("tc"),
            label: "Default smoke test",
            inputs: synthesizeDefaultInputs(inputSchema),
          },
        ];

  const nowIso = new Date().toISOString();

  if (compiled.compileError) {
    const failedResults: TransformerTestCaseRunResult[] = casesToRun.map((tc) => ({
      id: tc.id,
      label: tc.label,
      inputs: tc.inputs ?? {},
      passed: false,
      error: compiled.compileError,
      runAt: nowIso,
    }));
    return {
      ok: false,
      nodeId: targetNode.id,
      functionName,
      allPassed: false,
      unresolvedPackages: compiled.unresolvedPackages,
      total: failedResults.length,
      passed: 0,
      failed: failedResults.length,
      results: failedResults,
      updatedTestCases: casesToRun.map((tc) => ({
        ...tc,
        lastOutput: undefined,
        lastError: compiled.compileError,
        lastRunAt: nowIso,
      })),
    };
  }

  if (compiled.unresolvedPackages.length > 0 || !compiled.fn) {
    return {
      ok: true,
      nodeId: targetNode.id,
      functionName,
      allPassed: true,
      skippedExecution: true,
      unresolvedPackages: compiled.unresolvedPackages,
      total: casesToRun.length,
      passed: casesToRun.length,
      failed: 0,
      results: [],
      updatedTestCases: casesToRun,
    };
  }

  const results: TransformerTestCaseRunResult[] = [];
  const updatedTestCases: TransformerTestCaseRecord[] = [];

  for (const tc of casesToRun) {
    const runInputs = tc.inputs ?? {};
    let output: unknown;
    let error: string | undefined;

    try {
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`Timeout after ${timeoutMs / 1000}s`)), timeoutMs),
      );
      output = await Promise.race([compiled.fn(runInputs), timeoutPromise]);
      error =
        validateOutputAgainstReturnSchema(output, returnSchema) ??
        assertExpectedCaseOutcome(output, tc);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }

    const passed = !error;
    results.push({
      id: tc.id,
      label: tc.label,
      inputs: runInputs,
      passed,
      ...(passed ? { output } : {}),
      ...(error ? { error } : {}),
      runAt: nowIso,
    });
    updatedTestCases.push({
      ...tc,
      inputs: runInputs,
      lastOutput: passed ? output : undefined,
      lastError: error,
      lastRunAt: nowIso,
    });
  }

  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.length - passedCount;

  return {
    ok: failedCount === 0,
    nodeId: targetNode.id,
    functionName,
    allPassed: failedCount === 0,
    unresolvedPackages: [],
    total: results.length,
    passed: passedCount,
    failed: failedCount,
    results,
    updatedTestCases,
  };
}
