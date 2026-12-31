import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface TransformerTsDiagnostic {
  code: number;
  message: string;
  line: number;
  bodyLine: number;
  column: number;
}

interface SchemaField {
  name?: string;
  type?: string;
  required?: boolean;
}

interface PackageImportItem {
  packageName?: string;
  namedImports?: string[];
  defaultImport?: string;
  namespaceImport?: string;
  isTypeOnly?: boolean;
}

export interface TransformerNodeLike {
  nodeId: string;
  type?: string;
  data?: Record<string, unknown>;
}

export interface TransformerEdgeLike {
  source: string;
  target: string;
}

function toVarName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_$]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!cleaned) return "transformer";
  if (/^[0-9]/.test(cleaned)) return `_${cleaned}`;
  return cleaned;
}

function toPascalCase(raw: string): string {
  return raw
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

function formatPackageImport(imp: PackageImportItem): string {
  const pkg = imp.packageName?.trim();
  if (!pkg) return "";
  const typeKw = imp.isTypeOnly ? "type " : "";
  if (imp.namespaceImport) {
    const ns = imp.namespaceImport.replace(/^\*\s+as\s+/, "").trim();
    return `import * as ${ns} from "${pkg}";`;
  }
  const parts: string[] = [];
  if (imp.defaultImport) {
    parts.push(imp.defaultImport.trim());
  }
  if (imp.namedImports && imp.namedImports.length > 0) {
    parts.push(`{ ${imp.namedImports.join(", ")} }`);
  }
  if (parts.length === 0) return `import "${pkg}";`;
  return `import ${typeKw}${parts.join(", ")} from "${pkg}";`;
}

function formatInterfaceFields(fields: SchemaField[]): string {
  return fields
    .map(
      (f) =>
        `  ${f.name?.trim() || "field"}${f.required === false ? "?" : ""}: ${f.type?.trim() || "string"};`,
    )
    .join("\n");
}

function buildAmbientDeclarations(
  packageImports: PackageImportItem[],
  importedTransformers: Array<{ name: string; isAsync?: boolean; importPath?: string }>,
): string {
  const lines: string[] = [];
  const seenPkgs = new Set<string>();

  for (const pkg of packageImports) {
    const pkgName = pkg.packageName?.trim();
    if (!pkgName || seenPkgs.has(pkgName)) continue;
    seenPkgs.add(pkgName);

    const exportsList: string[] = [];
    if (pkg.defaultImport) {
      exportsList.push(`  const _default: (...args: any[]) => any;`);
      exportsList.push(`  export default _default;`);
    }
    if (pkg.namespaceImport) {
      exportsList.push(`  [key: string]: any;`);
    }
    for (const named of pkg.namedImports || []) {
      if (named && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(named)) {
        exportsList.push(`  export const ${named}: (...args: any[]) => any;`);
      }
    }
    lines.push(
      `declare module "${pkgName}" {\n${
        exportsList.length > 0
          ? exportsList.join("\n")
          : "  const _any: any;\n  export = _any;"
      }\n}`,
    );
  }

  const byMod = new Map<string, Array<{ name: string; isAsync?: boolean }>>();
  for (const t of importedTransformers) {
    if (!t.name || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(t.name)) continue;
    const mod = t.importPath || "@workspace/transformers";
    const list = byMod.get(mod) || [];
    list.push(t);
    byMod.set(mod, list);
  }
  for (const [mod, items] of byMod.entries()) {
    const decls = items
      .map(
        (t) =>
          `  export function ${t.name}(input?: any): ${t.isAsync ? "Promise<any>" : "any"};`,
      )
      .join("\n");
    lines.push(`declare module "${mod}" {\n${decls}\n}`);
  }

  return lines.join("\n\n");
}

export function buildTransformerTsSource(
  node: TransformerNodeLike,
  allNodes: TransformerNodeLike[],
  allEdges: TransformerEdgeLike[],
): {
  fullFileContent: string;
  headerLineCount: number;
  packageImports: PackageImportItem[];
  importedTransformers: Array<{ name: string; isAsync?: boolean; importPath?: string }>;
} {
  const data = (node.data || {}) as Record<string, unknown>;
  const rawName = String(data.functionName || data.label || "transformer");
  const safeFunctionName = toVarName(rawName);
  const inputName = `${toPascalCase(safeFunctionName)}Input`;
  const outputName = `${toPascalCase(safeFunctionName)}Output`;
  const isAsync = Boolean(data.isAsync);
  const returnTypeAnnotation = isAsync ? `Promise<${outputName}>` : outputName;
  const asyncKw = isAsync ? "async " : "";

  const inputSchema = Array.isArray(data.inputSchema)
    ? (data.inputSchema as SchemaField[])
    : [];
  const returnSchema = Array.isArray(data.returnSchema)
    ? (data.returnSchema as SchemaField[])
    : [];
  const packageImports = Array.isArray(data.packageImports)
    ? (data.packageImports as PackageImportItem[])
    : [];

  // Resolve connected transformer dependencies
  const incomingIds = new Set(
    allEdges.filter((e) => e.target === node.nodeId).map((e) => e.source),
  );
  const importedTransformers = allNodes
    .filter((n) => n.type === "transformer" && incomingIds.has(n.nodeId))
    .map((n) => {
      const nd = (n.data || {}) as Record<string, unknown>;
      return {
        name: toVarName(String(nd.functionName || nd.label || n.nodeId)),
        isAsync: Boolean(nd.isAsync),
        importPath: "@workspace/transformers",
      };
    });

  const code = typeof data.code === "string" ? data.code : "";
  const trimmedCode = code.trim();
  const hasFullDecl = /^(export\s+)?(async\s+)?function\s+/m.test(trimmedCode);

  const inputFieldNames = inputSchema
    .map((f) => f.name?.trim())
    .filter((v): v is string => Boolean(v));
  const hasInputFields = inputFieldNames.length > 0;
  const shouldEmitInputInterface =
    hasInputFields || (hasFullDecl && trimmedCode.includes(inputName));

  const packageImportsStr = packageImports
    .map(formatPackageImport)
    .filter(Boolean)
    .join("\n");
  const transformerImportsStr = importedTransformers
    .map((t) => `import { ${t.name} } from "${t.importPath}";`)
    .join("\n");
  const allImportsStr = [packageImportsStr, transformerImportsStr]
    .filter(Boolean)
    .join("\n");
  const topImports = allImportsStr ? `${allImportsStr}\n\n` : "";

  const inputInterfaceStr = shouldEmitInputInterface
    ? `export interface ${inputName} {\n${formatInterfaceFields(inputSchema)}\n}\n\n`
    : "";
  const outputInterfaceStr = `export interface ${outputName} {\n${formatInterfaceFields(returnSchema)}\n}\n\n`;

  if (hasFullDecl) {
    const prefix = `${topImports}${inputInterfaceStr}${outputInterfaceStr}`;
    return {
      fullFileContent: `${prefix}${trimmedCode}\n`,
      headerLineCount: prefix.split("\n").length - 1,
      packageImports,
      importedTransformers,
    };
  }

  const paramSignature = hasInputFields
    ? `{ ${inputFieldNames.join(", ")} }: ${inputName}`
    : "";
  const fnHeader = `export ${asyncKw}function ${safeFunctionName}(${paramSignature}): ${returnTypeAnnotation} {\n`;
  const prefix = `${topImports}${inputInterfaceStr}${outputInterfaceStr}${fnHeader}`;
  const bodyFormatted = trimmedCode
    ? trimmedCode
        .split("\n")
        .map((l) => `  ${l}`)
        .join("\n")
    : "  // TODO: implement function logic";

  return {
    fullFileContent: `${prefix}${bodyFormatted}\n}\n`,
    headerLineCount: prefix.split("\n").length - 1,
    packageImports,
    importedTransformers,
  };
}

let cachedTscBin: string | null = null;
async function resolveTscBin(): Promise<string | null> {
  if (cachedTscBin) return cachedTscBin;
  try {
    const req = createRequire(import.meta.url);
    const pkgJsonPath = req.resolve("typescript/package.json");
    const pkgJsonRaw = await fs.readFile(pkgJsonPath, "utf8");
    const pkgJson = JSON.parse(pkgJsonRaw) as {
      bin?: string | Record<string, string>;
    };
    const relBin =
      typeof pkgJson.bin === "string" ? pkgJson.bin : pkgJson.bin?.tsc;
    if (!relBin) return null;
    cachedTscBin = path.join(path.dirname(pkgJsonPath), relBin);
    return cachedTscBin;
  } catch {
    return null;
  }
}

/**
 * Type-checks all `transformer` nodes in `logicMode === "code"` using `tsc --noEmit`
 * with `strict: true` and `noUncheckedIndexedAccess: true`.
 */
export async function checkTransformersWithTsc(
  targetNodes: TransformerNodeLike[],
  allNodes: TransformerNodeLike[],
  allEdges: TransformerEdgeLike[],
): Promise<Record<string, TransformerTsDiagnostic[]>> {
  const codeTransformers = targetNodes.filter((n) => {
    if (n.type !== "transformer") return false;
    const d = (n.data || {}) as Record<string, unknown>;
    return (
      d.logicMode === "code" &&
      typeof d.code === "string" &&
      d.code.trim().length > 0
    );
  });

  if (codeTransformers.length === 0) return {};

  const tscBin = await resolveTscBin();
  if (!tscBin) return {};

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "sde-tr-tsc-"));
  const results: Record<string, TransformerTsDiagnostic[]> = {};

  try {
    const allPackages: PackageImportItem[] = [];
    const allImportedTransformers: Array<{
      name: string;
      isAsync?: boolean;
      importPath?: string;
    }> = [];
    const fileToNodeMeta = new Map<
      string,
      { nodeId: string; headerLineCount: number }
    >();

    for (const node of codeTransformers) {
      const built = buildTransformerTsSource(node, allNodes, allEdges);
      allPackages.push(...built.packageImports);
      allImportedTransformers.push(...built.importedTransformers);

      const safeFileName = `${node.nodeId.replace(/[^A-Za-z0-9_-]/g, "_")}.ts`;
      fileToNodeMeta.set(safeFileName, {
        nodeId: node.nodeId,
        headerLineCount: built.headerLineCount,
      });
      await fs.writeFile(
        path.join(tmpDir, safeFileName),
        built.fullFileContent,
        "utf8",
      );
    }

    const ambientDts = buildAmbientDeclarations(
      allPackages,
      allImportedTransformers,
    );
    if (ambientDts) {
      await fs.writeFile(path.join(tmpDir, "env.d.ts"), ambientDts, "utf8");
    }

    const tsConfig = {
      compilerOptions: {
        target: "ES2022",
        module: "NodeNext",
        moduleResolution: "NodeNext",
        strict: true,
        noUncheckedIndexedAccess: true,
        esModuleInterop: true,
        isolatedModules: true,
        skipLibCheck: true,
        noEmit: true,
      },
      include: ["./*.ts", "./*.d.ts"],
    };
    await fs.writeFile(
      path.join(tmpDir, "tsconfig.json"),
      JSON.stringify(tsConfig, null, 2),
      "utf8",
    );

    let output = "";
    try {
      const res = await execFileAsync(
        process.execPath,
        [tscBin, "--noEmit", "--pretty", "false", "-p", "tsconfig.json"],
        { cwd: tmpDir, timeout: 10000 },
      );
      output = `${res.stdout || ""}\n${res.stderr || ""}`;
    } catch (err: unknown) {
      const execErr = err as { stdout?: string; stderr?: string };
      output = `${execErr.stdout || ""}\n${execErr.stderr || ""}`;
    }

    const diagRegex =
      /^(.+?\.ts)\((\d+),(\d+)\):\s+error\s+TS(\d+):\s+(.+)$/gm;
    let match: RegExpExecArray | null;
    while ((match = diagRegex.exec(output)) !== null) {
      const rawFile = match[1];
      const lineStr = match[2];
      const colStr = match[3];
      const codeStr = match[4];
      const message = match[5];
      if (!rawFile || !lineStr || !colStr || !codeStr || !message) continue;

      const baseName = path.basename(rawFile);
      const meta = fileToNodeMeta.get(baseName);
      if (!meta) continue;

      const line = Number(lineStr);
      const column = Number(colStr);
      const code = Number(codeStr);
      const bodyLine = Math.max(1, line - meta.headerLineCount);

      const list = results[meta.nodeId] || [];
      list.push({
        code,
        message: message.trim(),
        line,
        bodyLine,
        column,
      });
      results[meta.nodeId] = list;
    }

    return results;
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}
