import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  buildTransformerData,
  generateCanvasId,
  nodeDependencyItemInputSchema,
  transformerPackageImportInputSchema,
} from "@workspace/canvas";
import { computeNextTierPosition } from "../layout/tierLayout";
import {
  convexPatchNodeData,
  convexUpsertNode,
  fetchCanvasElements,
  fetchTransformerTestCases,
  renderCompiledTransformerPreview,
  syncTransformerTestCases,
} from "../utils";
import {
  applyConnectionWithEffects,
  resolveToolContext,
  snapshotToCanvasRecords,
} from "./shared";
import { executeTransformerTests } from "./transformerRunner";

// ─── Transformer Tools ───────────────────────────────────────────────────────

type TransformerDependencyInput = {
  name: string;
  version?: string;
  isDev?: boolean;
  description?: string;
  category?: string;
  source?: "manual" | "ai_inferred" | "canvas_inferred";
};

type TransformerPackageImportInput = {
  id?: string;
  packageName: string;
  namedImports?: string[];
  defaultImport?: string;
  namespaceImport?: string;
  isTypeOnly?: boolean;
};

function findTransformerNode(
  nodes: Array<{ id: string; type?: string; position?: { x: number; y: number }; data?: Record<string, unknown> }>,
  nodeId?: string,
  functionName?: string,
) {
  const normalizedName = functionName?.trim().toLowerCase();
  return (
    (nodeId
      ? nodes.find((n) => n.id === nodeId && n.type === "transformer")
      : undefined) ??
    (normalizedName
      ? nodes.find(
          (n) =>
            n.type === "transformer" &&
            (String(n.data?.functionName || "").trim().toLowerCase() === normalizedName ||
              String(n.data?.label || "").trim().toLowerCase() === normalizedName),
        )
      : undefined)
  );
}

function formatInstalledPackagesList(deps: readonly TransformerDependencyInput[]): string[] {
  return deps
    .filter((d) => Boolean(d?.name?.trim()))
    .map((d) => `${d.name.trim()}@${d.version?.trim() || "latest"}`);
}

function getUnimportedInstalledPackages(
  deps: readonly TransformerDependencyInput[],
  packageImports: readonly TransformerPackageImportInput[],
): string[] {
  const importedNames = new Set(
    packageImports.map((imp) => imp?.packageName?.trim()).filter((n): n is string => Boolean(n)),
  );
  return deps
    .map((d) => d?.name?.trim())
    .filter(
      (name): name is string =>
        Boolean(name) && !name.startsWith("@workspace/") && !importedNames.has(name),
    );
}

async function resolveNpmPackageVersions(
  deps: TransformerDependencyInput[],
): Promise<TransformerDependencyInput[]> {
  if (deps.length === 0 || process.env.VITEST) {
    return deps.map((d) => ({ ...d, version: d.version?.trim() || "latest" }));
  }

  return Promise.all(
    deps.map(async (dep) => {
      const trimmedName = dep.name.trim();
      const rawVersion = dep.version?.trim();
      if (!trimmedName || (rawVersion && rawVersion !== "latest")) {
        return { ...dep, name: trimmedName, version: rawVersion || "latest" };
      }

      try {
        const res = await fetch(
          `https://registry.npmjs.org/${encodeURIComponent(trimmedName)}/latest`,
          { signal: AbortSignal.timeout(2500) },
        );
        if (res.ok) {
          const data = (await res.json()) as { version?: unknown };
          if (typeof data.version === "string" && data.version.trim()) {
            return { ...dep, name: trimmedName, version: `^${data.version.trim()}` };
          }
        }
      } catch {
        // Offline or registry timeout — keep fallback version
      }

      return { ...dep, name: trimmedName, version: rawVersion || "latest" };
    }),
  );
}

export const upsertTransformerTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId && n.type === "transformer")
      : undefined;
    const nodeId = existing?.id || generateCanvasId("transformer");

    const existingDeps = Array.isArray(existing?.data?.customDependencies)
      ? (existing.data.customDependencies as TransformerDependencyInput[])
      : [];
    const existingImports = Array.isArray(existing?.data?.packageImports)
      ? (existing.data.packageImports as TransformerPackageImportInput[])
      : [];

    const resolvedPackageImports =
      input.packageImports !== undefined ? input.packageImports : existingImports;

    const mergedDepsMap = new Map<string, TransformerDependencyInput>();
    for (const d of existingDeps) {
      if (d?.name?.trim()) mergedDepsMap.set(d.name.trim(), d);
    }
    for (const d of input.customDependencies || []) {
      const name = d.name?.trim();
      if (!name || name.startsWith("@workspace/")) continue;
      mergedDepsMap.set(name, { ...d, name, source: d.source || "ai_inferred" });
    }
    for (const imp of resolvedPackageImports) {
      const pkgName = imp.packageName?.trim();
      if (!pkgName || pkgName.startsWith("@workspace/") || mergedDepsMap.has(pkgName)) {
        continue;
      }
      mergedDepsMap.set(pkgName, {
        name: pkgName,
        version: "latest",
        isDev: false,
        source: "ai_inferred",
      });
    }

    const shouldSetDeps =
      input.customDependencies !== undefined ||
      resolvedPackageImports.length > 0 ||
      existingDeps.length > 0;
    const resolvedCustomDependencies = shouldSetDeps
      ? await resolveNpmPackageVersions(Array.from(mergedDepsMap.values()))
      : undefined;

    const built = buildTransformerData({
      label: input.label,
      functionName: input.functionName,
      description: input.description,
      scope: input.scope || "global",
      targetServiceId: input.targetServiceId,
      targetWebPageId: input.targetWebPageId,
      inputSchema: input.inputSchema,
      returnSchema: input.returnSchema,
      logicMode: input.logicMode,
      prompt: input.prompt,
      code: input.code,
      isAsync: input.isAsync,
      ...(resolvedCustomDependencies !== undefined
        ? { customDependencies: resolvedCustomDependencies }
        : {}),
      ...(input.packageImports !== undefined || existingImports.length > 0
        ? { packageImports: resolvedPackageImports }
        : {}),
    });

    const position = existing?.position || computeNextTierPosition(nodes, "transformer");
    await convexUpsertNode(convex, projectId, nodeId, "transformer", position, {
      ...(existing?.data || {}),
      ...built,
    });

    if (input.testCases !== undefined) {
      await syncTransformerTestCases(convex, projectId, nodeId, input.testCases, {
        replace: true,
      });
    }

    let wireNote = "";
    if (input.attachToTargetNodeId && input.attachToTargetHandle) {
      const res = await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: nodeId,
        targetNodeId: input.attachToTargetNodeId,
        sourceHandle: "transformer-out",
        targetHandle: input.attachToTargetHandle,
      });
      wireNote = res.message;
    }

    return JSON.stringify({
      ok: true,
      nodeId,
      functionName: built.functionName,
      scope: built.scope,
      outHandle: "transformer-out",
      installedPackages: formatInstalledPackagesList(built.customDependencies || []),
      packageImportsCount: (built.packageImports || []).length,
      wireNote,
    });
  },
  {
    name: "upsert_transformer",
    description:
      "Create or update a TransformerNode (`functionName`, `inputSchema`, `returnSchema`, `code` or `prompt`, plus optional npm `customDependencies` and `packageImports`). Any package in `packageImports` is automatically registered in `customDependencies` with its npm version resolved. If `scope='global'` and `attachToTargetNodeId`/`attachToTargetHandle` are provided, automatically bridges through a `transformer_ref` node.",
    schema: z.object({
      nodeId: z.string().optional(),
      label: z.string().optional(),
      functionName: z.string(),
      description: z.string().optional(),
      scope: z.enum(["global", "local"]).default("global"),
      targetServiceId: z.string().optional(),
      targetWebPageId: z.string().optional(),
      inputSchema: z
        .array(z.object({ name: z.string(), type: z.string(), required: z.boolean().optional(), isArray: z.boolean().optional() }))
        .optional(),
      returnSchema: z
        .array(z.object({ name: z.string(), type: z.string(), required: z.boolean().optional(), isArray: z.boolean().optional() }))
        .optional(),
      logicMode: z.enum(["natural_language", "code"]).optional(),
      prompt: z.string().optional(),
      code: z
        .string()
        .optional()
        .describe(
          "Inner TypeScript function body ONLY (imports, Input/Output interfaces, and `export function` wrapper are auto-generated from `packageImports`, `inputSchema`, and `returnSchema`). Never include `import`, `require()`, `export interface`, `export function`, or `const input = {}`; reference `inputSchema` fields directly as destructured parameters and ALWAYS return a plain object matching `returnSchema`.",
        ),
      isAsync: z.boolean().optional(),
      customDependencies: z
        .array(nodeDependencyItemInputSchema)
        .optional()
        .describe("Npm packages to install for this transformer (e.g. [{ name: 'lodash-es', version: '^4.17.21' }])."),
      packageImports: z
        .array(transformerPackageImportInputSchema)
        .optional()
        .describe("ES/TS imports from installed npm packages to inject at the top of the transformer (e.g. [{ packageName: 'date-fns', namedImports: ['format'] }])."),
      testCases: z
        .array(
          z.object({
            id: z.string().optional(),
            label: z.string(),
            inputs: z.record(z.unknown()).optional().default({}),
            expectedOutput: z
              .unknown()
              .optional()
              .describe("Optional exact expected output value/object to assert against."),
            expectedPattern: z
              .string()
              .optional()
              .describe("Optional regex pattern string to assert against the serialized/string output (e.g. UUID v4 format)."),
          }),
        )
        .optional()
        .describe("Test cases for the transformer Testing tab (e.g. [{ label: 'valid input', inputs: { prefix: 'usr' }, expectedPattern: '^USR_' }])."),
      attachToTargetNodeId: z.string().optional(),
      attachToTargetHandle: z.string().optional(),
    }),
  },
);

export const runTransformerTestsTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);

    const targetNode = findTransformerNode(nodes, input.nodeId, input.functionName);

    if (!targetNode) {
      return JSON.stringify({
        ok: false,
        error: "TRANSFORMER_NOT_FOUND",
        message:
          "No matching TransformerNode found. Pass a valid `nodeId` or `functionName`.",
      });
    }

    const dbTestCases = await fetchTransformerTestCases(convex, projectId, targetNode.id);

    const result = await executeTransformerTests({
      targetNode: {
        id: targetNode.id,
        type: targetNode.type ?? "transformer",
        data: targetNode.data as Record<string, unknown>,
      },
      allNodes: nodes.map((n) => ({
        id: n.id,
        type: n.type ?? "unknown",
        data: n.data as Record<string, unknown>,
      })),
      allEdges: edges.map((e) => ({
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle ?? undefined,
        targetHandle: e.targetHandle ?? undefined,
      })),
      testCases: dbTestCases.length > 0 ? dbTestCases : undefined,
    });

    const installedDeps = Array.isArray(targetNode.data?.customDependencies)
      ? (targetNode.data.customDependencies as TransformerDependencyInput[])
      : [];

    if (input.saveResults !== false && !result.skipped && !result.skippedExecution) {
      await syncTransformerTestCases(convex, projectId, targetNode.id, result.updatedTestCases);
    }

    return JSON.stringify({
      ...result,
      installedPackages: formatInstalledPackagesList(installedDeps),
    });
  },
  {
    name: "run_transformer_tests",
    description:
      "Compile and execute a TransformerNode's `code` against its saved `canvas_backend_transformer_test_cases` (or a synthesized smoke-test input from `inputSchema` if none exist), validate `returnSchema`, and save `lastOutput`/`lastError`/`lastRunAt` back to `canvas_backend_transformer_test_cases`.",
    schema: z.object({
      nodeId: z.string().optional().describe("Target TransformerNode ID."),
      functionName: z
        .string()
        .optional()
        .describe("Existing transformer `functionName` or label (used if `nodeId` is omitted)."),
      saveResults: z
        .boolean()
        .optional()
        .default(true)
        .describe("Persist `lastOutput`, `lastError`, and `lastRunAt` back to `canvas_backend_transformer_test_cases` (default true)."),
    }),
  },
);

export const searchNpmPackagesTool = tool(
  async (input) => {
    const query = input.query.trim();
    const limit = Math.min(Math.max(input.limit ?? 5, 1), 20);
    if (!query) {
      return JSON.stringify({
        ok: false,
        error: "INVALID_QUERY",
        message: "Search query must be non-empty.",
      });
    }

    try {
      const res = await fetch(
        `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(query)}&size=${limit}`,
        { signal: AbortSignal.timeout(4000) },
      );
      if (!res.ok) {
        return JSON.stringify({
          ok: false,
          error: "NPM_SEARCH_FAILED",
          message: `npm registry search returned HTTP ${res.status}.`,
        });
      }

      const data = (await res.json()) as {
        objects?: Array<{
          package?: {
            name?: string;
            version?: string;
            description?: string;
            keywords?: string[];
            links?: { npm?: string; homepage?: string };
          };
        }>;
      };

      const packages = (data.objects || [])
        .map((obj) => obj.package)
        .filter((pkg): pkg is NonNullable<typeof pkg> => Boolean(pkg?.name))
        .map((pkg) => ({
          name: pkg.name!,
          version: pkg.version || "latest",
          ...(pkg.description ? { description: pkg.description } : {}),
          ...(Array.isArray(pkg.keywords) && pkg.keywords.length > 0
            ? { keywords: pkg.keywords.slice(0, 6) }
            : {}),
          ...(pkg.links?.npm ? { npmUrl: pkg.links.npm } : {}),
        }));

      return JSON.stringify({
        ok: true,
        query,
        count: packages.length,
        packages,
      });
    } catch (err) {
      return JSON.stringify({
        ok: false,
        error: "NPM_SEARCH_FAILED",
        message: err instanceof Error ? err.message : "Failed to query npm registry.",
      });
    }
  },
  {
    name: "search_npm_packages",
    description:
      "Search the public npm registry by keyword or package name to discover exact package names, latest versions, and descriptions before installing/importing them into a TransformerNode via `upsert_transformer` or `configure_transformer_packages`.",
    schema: z.object({
      query: z
        .string()
        .min(1)
        .describe("Search keywords or package name (e.g. 'uuid', 'csv parser', 'date formatting')."),
      limit: z
        .number()
        .int()
        .min(1)
        .max(20)
        .optional()
        .default(5)
        .describe("Maximum number of npm results to return (1-20, default 5)."),
    }),
  },
);

export const configureTransformerPackagesTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const targetNode = findTransformerNode(nodes, input.nodeId, input.functionName);

    if (!targetNode) {
      return JSON.stringify({
        ok: false,
        error: "TRANSFORMER_NOT_FOUND",
        message:
          "No matching TransformerNode found. Create the transformer first with `upsert_transformer` (or pass a valid `nodeId` / `functionName`).",
      });
    }

    const action = input.action || "add";
    const existingDeps = Array.isArray(targetNode.data?.customDependencies)
      ? (targetNode.data.customDependencies as TransformerDependencyInput[])
      : [];
    const existingImports = Array.isArray(targetNode.data?.packageImports)
      ? (targetNode.data.packageImports as TransformerPackageImportInput[])
      : [];

    if (action === "list") {
      return JSON.stringify({
        ok: true,
        nodeId: targetNode.id,
        functionName: targetNode.data?.functionName || targetNode.data?.label,
        action: "list",
        installedPackages: formatInstalledPackagesList(existingDeps),
        customDependencies: existingDeps,
        packageImports: existingImports.map((imp) => ({
          packageName: imp.packageName,
          namedImports: imp.namedImports,
          defaultImport: imp.defaultImport,
          namespaceImport: imp.namespaceImport,
        })),
        unimportedInstalledPackages: getUnimportedInstalledPackages(
          existingDeps,
          existingImports,
        ),
      });
    }

    const packages = input.packages || [];
    if (packages.length === 0) {
      return JSON.stringify({
        ok: false,
        error: "MISSING_PACKAGES",
        message: "`packages` must contain at least one package when `action` is 'add', 'replace', or 'remove'.",
      });
    }

    const depsMap = new Map<string, TransformerDependencyInput>();
    const importsMap = new Map<string, TransformerPackageImportInput>();

    if (action !== "replace") {
      for (const dep of existingDeps) {
        if (dep?.name?.trim()) depsMap.set(dep.name.trim(), dep);
      }
      for (const imp of existingImports) {
        if (imp?.packageName?.trim()) importsMap.set(imp.packageName.trim(), imp);
      }
    }

    if (action === "remove") {
      for (const pkg of packages) {
        const pkgName = pkg.packageName.trim();
        depsMap.delete(pkgName);
        importsMap.delete(pkgName);
      }
    } else {
      for (const pkg of packages) {
        const pkgName = pkg.packageName.trim();
        if (!pkgName || pkgName.startsWith("@workspace/")) continue;

        const prevDep = depsMap.get(pkgName);
        depsMap.set(pkgName, {
          name: pkgName,
          version: pkg.version?.trim() || prevDep?.version || "latest",
          isDev: pkg.isDev ?? prevDep?.isDev ?? false,
          source: "ai_inferred",
        });

        const hasImportSpec =
          (pkg.namedImports && pkg.namedImports.length > 0) ||
          Boolean(pkg.defaultImport?.trim()) ||
          Boolean(pkg.namespaceImport?.trim());

        if (hasImportSpec) {
          const prevImp = importsMap.get(pkgName);
          const mergedNamed = Array.from(
            new Set([
              ...(action === "add" ? prevImp?.namedImports || [] : []),
              ...(pkg.namedImports || []).map((s) => s.trim()).filter(Boolean),
            ]),
          );
          importsMap.set(pkgName, {
            id: prevImp?.id || generateCanvasId("pkgimp"),
            packageName: pkgName,
            ...(mergedNamed.length > 0 ? { namedImports: mergedNamed } : {}),
            ...(pkg.defaultImport?.trim()
              ? { defaultImport: pkg.defaultImport.trim() }
              : prevImp?.defaultImport && action === "add"
                ? { defaultImport: prevImp.defaultImport }
                : {}),
            ...(pkg.namespaceImport?.trim()
              ? { namespaceImport: pkg.namespaceImport.trim() }
              : prevImp?.namespaceImport && action === "add"
                ? { namespaceImport: prevImp.namespaceImport }
                : {}),
            ...(pkg.isTypeOnly !== undefined
              ? { isTypeOnly: pkg.isTypeOnly }
              : prevImp?.isTypeOnly !== undefined
                ? { isTypeOnly: prevImp.isTypeOnly }
                : {}),
          });
        }
      }
    }

    const resolvedDeps = await resolveNpmPackageVersions(Array.from(depsMap.values()));
    const nextImports = Array.from(importsMap.values());

    const patch: Record<string, unknown> = {
      customDependencies: resolvedDeps,
      packageImports: nextImports,
    };
    if (input.code !== undefined) {
      patch.code = input.code;
      patch.logicMode = input.logicMode || "code";
    } else if (input.logicMode !== undefined) {
      patch.logicMode = input.logicMode;
    }

    await convexPatchNodeData(convex, projectId, targetNode.id, patch);

    return JSON.stringify({
      ok: true,
      nodeId: targetNode.id,
      functionName: targetNode.data?.functionName || targetNode.data?.label,
      action,
      installedPackages: formatInstalledPackagesList(resolvedDeps),
      packageImports: nextImports.map((imp) => ({
        packageName: imp.packageName,
        namedImports: imp.namedImports,
        defaultImport: imp.defaultImport,
        namespaceImport: imp.namespaceImport,
      })),
      unimportedInstalledPackages: getUnimportedInstalledPackages(resolvedDeps, nextImports),
    });
  },
  {
    name: "configure_transformer_packages",
    description:
      "Inspect (`action='list'`), install, update, or remove npm packages (`customDependencies`, including packages installed in the UI Packages tab) and configure ES/TS `packageImports` on an existing TransformerNode (plus optionally update `code`/`logicMode` to use those imports).",
    schema: z.object({
      nodeId: z
        .string()
        .optional()
        .describe("Target TransformerNode ID. Optional if `functionName` matches an existing transformer."),
      functionName: z
        .string()
        .optional()
        .describe("Existing transformer `functionName` or `label` to match if `nodeId` is not provided."),
      action: z
        .enum(["add", "replace", "remove", "list"])
        .default("add")
        .describe("'add' merges packages/imports with existing ones; 'replace' overwrites them; 'remove' deletes matching packages/imports; 'list' returns currently installed packages and imports without modifying the node."),
      packages: z
        .array(
          z.object({
            packageName: z.string().describe("Exact npm package name (e.g. 'uuid', 'lodash-es', 'date-fns')."),
            version: z.string().optional().describe("Semver range (defaults to resolved latest npm version)."),
            isDev: z.boolean().optional(),
            namedImports: z.array(z.string()).optional().describe("Named exports to import (e.g. ['v4'] or ['format', 'parseISO'])."),
            defaultImport: z.string().optional().describe("Default import identifier (e.g. 'slugify')."),
            namespaceImport: z.string().optional().describe("Namespace import identifier (e.g. '_' for `import * as _`)."),
            isTypeOnly: z.boolean().optional(),
          }),
        )
        .optional()
        .describe("Packages to add, replace, or remove (omit when `action='list'`)."),
      logicMode: z.enum(["code", "natural_language"]).optional(),
      code: z
        .string()
        .optional()
        .describe("Optional updated TypeScript function body using the imported symbols (no `import` statements inside `code`)."),
    }),
  },
);

/**
 * Finds the index of the matching closing brace `}` for the opening `{` at `openIdx`,
 * skipping string literals, template literals, and comments. Returns -1 if unbalanced.
 */
function findMatchingBrace(source: string, openIdx: number): number {
  let depth = 0;
  let i = openIdx;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "/" && next === "/") {
      const nl = source.indexOf("\n", i + 2);
      i = nl === -1 ? source.length : nl + 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      i = end === -1 ? source.length : end + 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      i += 1;
      while (i < source.length) {
        if (source[i] === "\\") {
          i += 2;
          continue;
        }
        if (source[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

function dedentBlock(block: string): string {
  const lines = block.replace(/^\r?\n/, "").replace(/\r?\n\s*$/, "").split("\n");
  const indents = lines
    .filter((l) => l.trim().length > 0)
    .map((l) => l.match(/^[ \t]*/)?.[0].length ?? 0);
  const minIndent = indents.length > 0 ? Math.min(...indents) : 0;
  return lines.map((l) => l.slice(minIndent)).join("\n").trim();
}

/**
 * Extracts only the inner function body from `rawInput`.
 * If the caller accidentally provided top-level `import` statements, `export interface`
 * declarations, or a full `export [async] function name(...) { ... }` wrapper, strips
 * the outer wrapper and returns only the inner body statements.
 */
export function extractTransformerFunctionBody(rawInput: string): string {
  let text = rawInput.trim();
  if (!text) return "";

  // Strip leading import statements and interface/type declarations
  let progress = true;
  while (progress) {
    progress = false;
    const importMatch = text.match(
      /^(?:import\s+(?:type\s+)?[\s\S]*?\s+from\s+['"][^'"]+['"];?|import\s+['"][^'"]+['"];?)\s*/m,
    );
    if (importMatch && text.startsWith(importMatch[0])) {
      text = text.slice(importMatch[0].length).trimStart();
      progress = true;
      continue;
    }
    const ifaceMatch = text.match(/^(?:export\s+)?interface\s+[A-Za-z_$][A-Za-z0-9_$]*[^{]*\{/);
    if (ifaceMatch && text.startsWith(ifaceMatch[0])) {
      const openIdx = ifaceMatch[0].length - 1;
      const closeIdx = findMatchingBrace(text, openIdx);
      if (closeIdx !== -1) {
        text = text.slice(closeIdx + 1).trimStart();
        progress = true;
        continue;
      }
    }
    const typeAliasMatch = text.match(/^(?:export\s+)?type\s+[A-Za-z_$][A-Za-z0-9_$]*\s*=[^;]+;\s*/);
    if (typeAliasMatch && text.startsWith(typeAliasMatch[0])) {
      text = text.slice(typeAliasMatch[0].length).trimStart();
      progress = true;
    }
  }

  // Unwrap `export [default] [async] function [name](...) [: ReturnType] { body }`
  const fnMatch = text.match(
    /^(?:export\s+(?:default\s+)?)?(?:async\s+)?function(?:\s+[A-Za-z_$][A-Za-z0-9_$]*)?\s*\(/,
  );
  if (fnMatch) {
    let parenDepth = 0;
    let i = fnMatch[0].length - 1;
    while (i < text.length) {
      const ch = text[i];
      if (ch === "(") parenDepth += 1;
      else if (ch === ")") {
        parenDepth -= 1;
        if (parenDepth === 0) {
          i += 1;
          break;
        }
      }
      i += 1;
    }
    // Find the function's opening `{` (skipping optional `: ReturnType`, including object return types)
    let openBrace = -1;
    while (i < text.length) {
      if (text[i] === "{") {
        // Check if this `{` is followed by a closing `}` that still has `=>` or `{` later? No, in `function f(): RetType { body }`,
        // if return type is inline object `{ a: string } { body }`, findMatchingBrace skips the inline type and we look for the last `{` before body.
        const candidateClose = findMatchingBrace(text, i);
        if (candidateClose !== -1 && candidateClose === text.length - 1) {
          openBrace = i;
          break;
        }
        if (candidateClose !== -1) {
          i = candidateClose + 1;
          continue;
        }
      }
      i += 1;
    }
    if (openBrace !== -1) {
      const closeBrace = findMatchingBrace(text, openBrace);
      if (closeBrace !== -1) {
        return dedentBlock(text.slice(openBrace + 1, closeBrace));
      }
    }
  }

  return text;
}

/**
 * Extracts top-level ES/TS `import ... from "<pkg>"` statements from raw code
 * so `update_transformer_function` can automatically register them in
 * `packageImports` (and `customDependencies`) even if the caller wrote them
 * inline inside `functionBody`.
 */
export function extractPackageImportsFromCode(
  rawInput: string,
): TransformerPackageImportInput[] {
  const results: TransformerPackageImportInput[] = [];
  const text = rawInput.trim();
  if (!text) return results;

  const importRegex =
    /^\s*import\s+(?:(type)\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"]\s*;?/gm;
  let match: RegExpExecArray | null;
  while ((match = importRegex.exec(text)) !== null) {
    const isTypeOnly = Boolean(match[1]);
    const clause = (match[2] || "").trim();
    const pkgName = (match[3] || "").trim();
    if (!pkgName || pkgName.startsWith(".") || pkgName.startsWith("@workspace/")) {
      continue;
    }

    let defaultImport: string | undefined;
    let namespaceImport: string | undefined;
    let namedImports: string[] = [];

    let rest = clause;
    const namedMatch = rest.match(/\{([\s\S]*)\}/);
    if (namedMatch && namedMatch[1]) {
      namedImports = namedMatch[1]
        .split(",")
        .map((s) => s.trim().replace(/^type\s+/, "").trim())
        .filter(Boolean);
      rest = rest.replace(namedMatch[0], "").trim().replace(/,$/, "").trim();
    }

    const nsMatch = rest.match(/\*\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
    if (nsMatch) {
      namespaceImport = nsMatch[1];
      rest = rest.replace(nsMatch[0], "").trim().replace(/,$/, "").trim();
    }

    if (rest && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(rest)) {
      defaultImport = rest;
    }

    if (namedImports.length > 0 || defaultImport || namespaceImport) {
      results.push({
        id: generateCanvasId("pkgimp"),
        packageName: pkgName,
        ...(namedImports.length > 0 ? { namedImports } : {}),
        ...(defaultImport ? { defaultImport } : {}),
        ...(namespaceImport ? { namespaceImport } : {}),
        ...(isTypeOnly ? { isTypeOnly: true } : {}),
      });
    }
  }

  return results;
}

function mergeTransformerPackageImports(
  existing: TransformerPackageImportInput[],
  incoming: TransformerPackageImportInput[],
): TransformerPackageImportInput[] {
  const map = new Map<string, TransformerPackageImportInput>();
  for (const imp of existing) {
    const pkg = imp?.packageName?.trim();
    if (pkg) map.set(pkg, imp);
  }
  for (const imp of incoming) {
    const pkg = imp?.packageName?.trim();
    if (!pkg) continue;
    const prev = map.get(pkg);
    if (!prev) {
      map.set(pkg, { ...imp, id: imp.id || generateCanvasId("pkgimp"), packageName: pkg });
      continue;
    }
    const mergedNamed = Array.from(
      new Set([...(prev.namedImports || []), ...(imp.namedImports || [])]),
    );
    map.set(pkg, {
      id: prev.id || imp.id || generateCanvasId("pkgimp"),
      packageName: pkg,
      ...(mergedNamed.length > 0 ? { namedImports: mergedNamed } : {}),
      ...(imp.defaultImport || prev.defaultImport
        ? { defaultImport: imp.defaultImport || prev.defaultImport }
        : {}),
      ...(imp.namespaceImport || prev.namespaceImport
        ? { namespaceImport: imp.namespaceImport || prev.namespaceImport }
        : {}),
      ...(imp.isTypeOnly !== undefined
        ? { isTypeOnly: imp.isTypeOnly }
        : prev.isTypeOnly !== undefined
          ? { isTypeOnly: prev.isTypeOnly }
          : {}),
    });
  }
  return Array.from(map.values());
}

export const updateTransformerFunctionTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const targetNode = findTransformerNode(nodes, input.nodeId, input.functionName);

    if (!targetNode) {
      return JSON.stringify({
        ok: false,
        error: "TRANSFORMER_NOT_FOUND",
        message:
          "No matching TransformerNode found. Create the transformer first with `upsert_transformer` (or pass a valid `nodeId` / `functionName`).",
      });
    }

    const existingData = (targetNode.data || {}) as Record<string, unknown>;
    const rawTrimmed = input.functionBody.trim();

    const effectiveInputSchema = (
      input.inputSchema !== undefined
        ? input.inputSchema
        : Array.isArray(existingData.inputSchema)
          ? existingData.inputSchema
          : []
    ) as Array<{ name?: string; type?: string }>;
    const inputParamNames = effectiveInputSchema
      .map((f) => f?.name?.trim())
      .filter((n): n is string => Boolean(n));

    const effectiveReturnSchema = (
      input.returnSchema !== undefined
        ? input.returnSchema
        : Array.isArray(existingData.returnSchema)
          ? existingData.returnSchema
          : []
    ) as Array<{ name?: string; type?: string }>;
    const returnFieldNames = effectiveReturnSchema
      .map((f) => f?.name?.trim())
      .filter((n): n is string => Boolean(n));

    const effectiveImports = (
      input.packageImports !== undefined
        ? input.packageImports
        : Array.isArray(existingData.packageImports)
          ? existingData.packageImports
          : []
    ) as TransformerPackageImportInput[];

    const inScopeSymbols = effectiveImports
      .flatMap((imp) => [
        ...(imp.defaultImport ? [`${imp.defaultImport} (from "${imp.packageName}")`] : []),
        ...(imp.namedImports || []).map((s) => `${s} (from "${imp.packageName}")`),
        ...(imp.namespaceImport ? [`${imp.namespaceImport} (from "${imp.packageName}")`] : []),
      ])
      .filter(Boolean);

    const existingDeps = Array.isArray(existingData.customDependencies)
      ? (existingData.customDependencies as TransformerDependencyInput[])
      : [];
    const installedPkgList = formatInstalledPackagesList(existingDeps);

    if (/\brequire\s*\(/.test(rawTrimmed)) {
      const installedHint =
        installedPkgList.length > 0
          ? ` Installed packages on this node: ${installedPkgList.join(", ")}.`
          : "";
      return JSON.stringify({
        ok: false,
        error: "FORBIDDEN_REQUIRE_IN_FUNCTION_BODY",
        message: `Do NOT use \`require(...)\` inside \`functionBody\`. Top-level ES \`import\` statements are auto-generated from \`packageImports\`. ${inScopeSymbols.length > 0
          ? `Already imported and in scope: ${inScopeSymbols.join(", ")}. Call those symbols directly.`
          : "Configure packages via `packageImports` / `configure_transformer_packages` and call the imported symbols directly."
          }${installedHint}`,
      });
    }

    const referencesUnboundInput =
      !inputParamNames.includes("input") &&
      (/\b(?:const|let|var)\s+(?:\{[^{};]*\}|[A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*input\b/.test(
        rawTrimmed,
      ) ||
        (inputParamNames.length > 0 &&
          new RegExp(`\\binput\\??\\.(?:${inputParamNames.join("|")})\\b`).test(rawTrimmed)));

    if (
      /^(?:export\s+(?:default\s+)?)?(?:async\s+)?function(?:\s+[A-Za-z_$][A-Za-z0-9_$]*)?\s*\(\s*input\b/m.test(
        rawTrimmed,
      ) ||
      referencesUnboundInput
    ) {
      return JSON.stringify({
        ok: false,
        error: "INVALID_INPUT_PARAMETER_OR_WRAPPER",
        message: `Do NOT wrap in \`function ...(input)\`, destructure \`input\` (\`const { ... } = input\`), or access \`input.<field>\`. The compiler already wraps \`functionBody\` with destructured parameters (${inputParamNames.length > 0 ? `{ ${inputParamNames.join(", ")} }` : "no inputs"
          }). Pass ONLY the inner statements referencing ${inputParamNames.length > 0 ? inputParamNames.map((n) => `\`${n}\``).join(", ") : "local variables"
          } directly, and ALWAYS \`return\` a plain object${returnFieldNames.length > 0 ? ` matching { ${returnFieldNames.join(", ")} }` : ""
          }.`,
      });
    }

    const extractedBody = extractTransformerFunctionBody(rawTrimmed);
    const existingPackageImports = Array.isArray(existingData.packageImports)
      ? (existingData.packageImports as TransformerPackageImportInput[])
      : [];
    const inferredImports =
      input.packageImports === undefined
        ? extractPackageImportsFromCode(rawTrimmed)
        : [];
    const hasInferredImports = inferredImports.length > 0;

    const resolvedPackageImports =
      input.packageImports !== undefined
        ? input.packageImports
        : hasInferredImports
          ? mergeTransformerPackageImports(existingPackageImports, inferredImports)
          : existingPackageImports;

    let resolvedDeps: TransformerDependencyInput[] | undefined;
    if (
      input.customDependencies !== undefined ||
      input.packageImports !== undefined ||
      hasInferredImports
    ) {
      const depsMap = new Map<string, TransformerDependencyInput>();
      for (const d of existingDeps) {
        if (d?.name?.trim()) depsMap.set(d.name.trim(), d);
      }
      for (const d of input.customDependencies || []) {
        const name = d.name?.trim();
        if (!name || name.startsWith("@workspace/")) continue;
        depsMap.set(name, { ...d, name, source: d.source || "ai_inferred" });
      }
      for (const imp of resolvedPackageImports) {
        const pkgName = imp.packageName?.trim();
        if (!pkgName || pkgName.startsWith("@workspace/") || depsMap.has(pkgName)) {
          continue;
        }
        depsMap.set(pkgName, {
          name: pkgName,
          version: "latest",
          isDev: false,
          source: "ai_inferred",
        });
      }
      resolvedDeps = await resolveNpmPackageVersions(Array.from(depsMap.values()));
    }

    const updatedData: Record<string, unknown> = {
      ...existingData,
      logicMode: "code",
      code: extractedBody,
      ...(input.inputSchema !== undefined ? { inputSchema: input.inputSchema } : {}),
      ...(input.returnSchema !== undefined ? { returnSchema: input.returnSchema } : {}),
      ...(input.isAsync !== undefined ? { isAsync: input.isAsync } : {}),
      ...(input.packageImports !== undefined || hasInferredImports
        ? { packageImports: resolvedPackageImports }
        : {}),
      ...(resolvedDeps !== undefined ? { customDependencies: resolvedDeps } : {}),
    };

    await convexUpsertNode(
      convex,
      projectId,
      targetNode.id,
      "transformer",
      targetNode.position || { x: 0, y: 0 },
      updatedData,
    );

    if (input.testCases !== undefined) {
      await syncTransformerTestCases(convex, projectId, targetNode.id, input.testCases, {
        replace: true,
      });
    }

    const finalDeps = resolvedDeps ?? existingDeps;
    const fnName = String(updatedData.functionName || updatedData.label || "transform");
    return JSON.stringify({
      ok: true,
      nodeId: targetNode.id,
      functionName: fnName,
      strippedWrapper: extractedBody !== rawTrimmed,
      installedPackages: formatInstalledPackagesList(finalDeps),
      packageImports: resolvedPackageImports.map((imp) => ({
        packageName: imp.packageName,
        namedImports: imp.namedImports,
        defaultImport: imp.defaultImport,
        namespaceImport: imp.namespaceImport,
      })),
      unimportedInstalledPackages: getUnimportedInstalledPackages(
        finalDeps,
        resolvedPackageImports,
      ),
      compiledCode: renderCompiledTransformerPreview(updatedData, fnName),
    });
  },
  {
    name: "update_transformer_function",
    description:
      "Update an existing TransformerNode's TypeScript function implementation (`functionBody`) while preserving its existing configuration (`functionName`, `scope`, `inputSchema`, `returnSchema`, `packageImports`, `customDependencies`, `isAsync`, `testCases`) unless explicitly overridden. Pass ONLY the inner function body in `functionBody` (no `import`, `export interface`, or `export function` wrapper; if a full function wrapper is accidentally included, it will be unwrapped automatically). Returns the resulting `compiledCode`.",
    schema: z.object({
      nodeId: z
        .string()
        .optional()
        .describe("Target TransformerNode ID. Optional if `functionName` matches an existing transformer."),
      functionName: z
        .string()
        .optional()
        .describe("Existing transformer `functionName` or `label` to match if `nodeId` is not provided."),
      functionBody: z
        .string()
        .min(1)
        .describe(
          "Inner TypeScript function body ONLY (statements + `return { ... };` matching `returnSchema`). Reference `inputSchema` fields directly as destructured parameters (e.g. `inputId`) and call `packageImports` symbols directly (e.g. `v4()`). Do NOT include `import`, `export interface`, or `export function`.",
        ),
      inputSchema: z
        .array(z.object({ name: z.string(), type: z.string(), required: z.boolean().optional(), isArray: z.boolean().optional() }))
        .optional()
        .describe("Optional replacement inputSchema; omit to preserve existing inputSchema."),
      returnSchema: z
        .array(z.object({ name: z.string(), type: z.string(), required: z.boolean().optional(), isArray: z.boolean().optional() }))
        .optional()
        .describe("Optional replacement returnSchema; omit to preserve existing returnSchema."),
      isAsync: z.boolean().optional().describe("Optional replacement isAsync flag; omit to preserve existing."),
      packageImports: z
        .array(transformerPackageImportInputSchema)
        .optional()
        .describe("Optional replacement packageImports; omit to preserve existing."),
      customDependencies: z
        .array(nodeDependencyItemInputSchema)
        .optional()
        .describe("Optional additional npm dependencies; omit to preserve existing."),
      testCases: z
        .array(
          z.object({
            id: z.string().optional(),
            label: z.string(),
            inputs: z.record(z.unknown()).optional().default({}),
            expectedOutput: z.unknown().optional(),
            expectedPattern: z.string().optional(),
          }),
        )
        .optional()
        .describe("Optional replacement testCases; omit to preserve existing."),
    }),
  },
);
