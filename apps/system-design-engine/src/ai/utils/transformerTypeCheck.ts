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
  targetLabel?: string;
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

    if (pkgName === "@langchain/core/messages") {
      lines.push(`declare module "@langchain/core/messages" {
  export interface BaseMessageFields {
    id?: string;
    name?: string;
    content?: string;
    additional_kwargs?: Record<string, string | number | boolean>;
  }
  export abstract class BaseMessage {
    id?: string;
    name?: string;
    content: string | Array<Record<string, string>>;
    additional_kwargs: Record<string, string | number | boolean>;
    readonly text: string;
    constructor(fields: string | BaseMessageFields);
    abstract _getType(): string;
    getType(): string;
  }
  export class HumanMessage extends BaseMessage {
    readonly type: "human";
    _getType(): string;
  }
  export class AIMessage extends BaseMessage {
    readonly type: "ai";
    _getType(): string;
  }
  export class SystemMessage extends BaseMessage {
    readonly type: "system";
    _getType(): string;
  }
  export class ToolMessage extends BaseMessage {
    readonly type: "tool";
    _getType(): string;
  }
}`);
      continue;
    }

    if (pkgName === "@langchain/langgraph") {
      lines.push(`declare module "@langchain/langgraph" {
  import type { BaseMessage } from "@langchain/core/messages";
  export function addMessages(
    left: BaseMessage[],
    right: BaseMessage[] | BaseMessage,
  ): BaseMessage[];
}`);
      continue;
    }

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
        exportsList.push(
          `  export const ${named}: { new (...args: any[]): any; (...args: any[]): any };`,
        );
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
    if (relBin) {
      cachedTscBin = path.join(path.dirname(pkgJsonPath), relBin);
      return cachedTscBin;
    }
  } catch {
    // Fall through to directory walk
  }

  // Fallback for bundled/packaged MCP environments: walk up from cwd and module dir
  const startDirs = [process.cwd()];
  try {
    startDirs.push(path.dirname(new URL(import.meta.url).pathname));
  } catch {
    // ignore
  }
  for (const startDir of startDirs) {
    let dir = path.resolve(startDir);
    for (let depth = 0; depth < 8; depth++) {
      const candidate = path.join(dir, "node_modules", "typescript", "bin", "tsc");
      try {
        await fs.access(candidate);
        cachedTscBin = candidate;
        return cachedTscBin;
      } catch {
        // continue walking up
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return null;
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

function mapSimpleFieldTypeToTs(
  fieldType?: string,
  isArray?: boolean,
  knownTypeNames?: Set<string>,
): string {
  const raw = (fieldType || "string").trim();
  const rawIsArray = raw.endsWith("[]");
  const baseRaw = rawIsArray ? raw.slice(0, -2).trim() : raw;
  const lower = baseRaw.toLowerCase();
  let base = "string";
  if (lower === "number" || lower === "int" || lower === "float") base = "number";
  else if (lower === "boolean" || lower === "bool") base = "boolean";
  else if (lower === "messages") base = "BaseMessage[]";
  else if (lower === "object" || lower === "json" || lower === "record") {
    base = "Record<string, unknown>";
  } else if (lower === "array") {
    base = "string[]";
  } else if (baseRaw && lower !== "string") {
    if (knownTypeNames?.has(baseRaw)) {
      base = baseRaw;
    } else {
      base = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(baseRaw) ? "Record<string, unknown>" : baseRaw;
    }
  }
  if ((isArray || rawIsArray) && !base.endsWith("[]")) return `${base}[]`;
  return base;
}

function buildReducerTsSource(params: {
  reducerName: string;
  reducerCode: string;
  fieldType?: string;
  isArray?: boolean;
  packageImports?: PackageImportItem[];
  typeImports?: Array<{ id?: string; name?: string; typesNodeId?: string; typesNodeLabel?: string }>;
  reducerType?: string;
  reducerActions?: string[];
  reducerInputFields?: Array<{ name?: string; type?: string; required?: boolean }>;
  knownTypeNames?: Set<string>;
  typesDecls?: string[];
}): {
  fullFileContent: string;
  headerLineCount: number;
  packageImports: PackageImportItem[];
  importedTypeNames: string[];
} {
  const safeName = toVarName(params.reducerName || "reducer");
  const prevType = mapSimpleFieldTypeToTs(
    params.fieldType,
    params.isArray,
    params.knownTypeNames,
  );
  const trimmed = (params.reducerCode || "").trim();
  const validActions = Array.from(
    new Set(
      (params.reducerActions || [])
        .map((a) => a.trim())
        .filter((a) => /^[A-Za-z0-9_.-]+$/.test(a)),
    ),
  );
  const actionType =
    validActions.length > 0
      ? validActions.map((a) => JSON.stringify(a)).join(" | ")
      : "string";
  const customInputFields = (params.reducerInputFields || []).filter(
    (f): f is { name: string; type?: string; required?: boolean } =>
      Boolean(
        f.name &&
          /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(f.name.trim()) &&
          f.name.trim() !== "action",
      ),
  );
  const usesAction =
    /\baction\b/.test(trimmed) ||
    /\bpayload\b/.test(trimmed) ||
    customInputFields.length > 0 ||
    validActions.length > 0;
  const extraFields =
    customInputFields.length > 0
      ? customInputFields
      : [
          { name: "index", type: "number", required: false },
          { name: "separator", type: "string", required: false },
          { name: "amount", type: "number", required: false },
        ];
  const mapInputFieldType = (rawType?: string): string => {
    const t = (rawType || "string").trim();
    const lower = t.toLowerCase();
    if (lower === "array") return "string[]";
    if (lower === "object" || lower === "json") return "Record<string, string>";
    if (lower === "enum") return "string";
    return t;
  };
  const isMessagesField = (params.fieldType || "").trim().toLowerCase() === "messages";
  const msgBuiltInNames = new Set([
    "id",
    "action",
    "index",
    "role",
    "sender",
    "content",
    "text",
    "delta",
    "chunk",
    "done",
    "streaming",
    "value",
    "additional_kwargs",
    "getType",
    "_getType",
  ]);
  const filteredExtraFields = extraFields.filter(
    (f) => !isMessagesField || !msgBuiltInNames.has(f.name.trim()),
  );
  const extraObjProps = filteredExtraFields
    .map(
      (f) =>
        `${f.name.trim()}${f.required ? "" : "?"}: ${mapInputFieldType(f.type)}`,
    )
    .join("; ");
  const topExtraFields = filteredExtraFields.filter(
    (f) => f.name.trim() !== "value",
  );
  const topExtraObjProps = topExtraFields
    .map(
      (f) =>
        `${f.name.trim()}${f.required ? "" : "?"}: ${mapInputFieldType(f.type)}`,
    )
    .join("; ");
  const extraUndefProps = extraFields
    .filter((f) => f.name.trim() !== "value")
    .map((f) => `${f.name.trim()}?: undefined`)
    .join("; ");
  const valuePropType = prevType.endsWith("[]")
    ? `${prevType} | ${prevType.slice(0, -2)}`
    : prevType;
  const explicitValueField = customInputFields.find(
    (f) => f.name.trim() === "value",
  );
  const topValuePropType = explicitValueField
    ? mapInputFieldType(explicitValueField.type)
    : valuePropType;
  const payloadType =
    customInputFields.length > 0
      ? `{ ${extraObjProps} }`
      : "Record<string, any>";
  const updateType = isMessagesField
    ? (params.reducerType === "add_messages"
        ? "BaseMessage[] | BaseMessage"
        : usesAction
          ? "MessagesChannelUpdate"
          : "BaseMessage[] | BaseMessage")
    : usesAction
      ? `{ action?: ${actionType}; payload?: ${payloadType}; value?: ${topValuePropType}; ${topExtraObjProps} } | (${prevType} & { action?: undefined; payload?: undefined; value?: undefined; ${extraUndefProps} })`
      : prevType;

  const packageImports: PackageImportItem[] = [...(params.packageImports || [])];
  if (
    isMessagesField &&
    !packageImports.some(
      (p) =>
        p.packageName === "@langchain/core/messages" &&
        p.namedImports?.includes("BaseMessage"),
    )
  ) {
    const existingMsgPkg = packageImports.find(
      (p) => p.packageName === "@langchain/core/messages",
    );
    if (existingMsgPkg) {
      existingMsgPkg.namedImports = [
        ...(existingMsgPkg.namedImports || []),
        "BaseMessage",
      ];
    } else {
      packageImports.push({
        packageName: "@langchain/core/messages",
        namedImports: ["BaseMessage"],
      });
    }
  }
  if (
    (params.reducerType === "add_messages" || /\baddMessages\b/.test(trimmed)) &&
    !packageImports.some((p) => p.namedImports?.includes("addMessages"))
  ) {
    packageImports.push({
      packageName: "@langchain/langgraph",
      namedImports: ["addMessages"],
    });
  }
  const importsStr = packageImports
    .map(formatPackageImport)
    .filter(Boolean)
    .join("\n");

  const messagesTypeLines =
    isMessagesField && usesAction && params.reducerType !== "add_messages"
      ? [
          `interface ChatMessagePayload { id?: string | number; index?: number; role?: string; sender?: string; content?: string; text?: string; delta?: string; chunk?: string; done?: boolean; streaming?: boolean; value?: BaseMessage[] | BaseMessage | ChatMessageInput[] | ChatMessageInput | string[] | string; additional_kwargs?: Record<string, string | number | boolean>; ${extraObjProps} }`,
          `interface ChatMessageInput { id?: string | number; action?: ${actionType}; payload?: ChatMessagePayload; index?: number; role?: string; sender?: string; content?: string; text?: string; delta?: string; chunk?: string; done?: boolean; streaming?: boolean; value?: BaseMessage[] | BaseMessage | ChatMessageInput[] | ChatMessageInput | string[] | string; additional_kwargs?: Record<string, string | number | boolean>; getType?: () => string; _getType?: () => string; ${topExtraObjProps} }`,
          `type MessagesChannelValue = BaseMessage[] | BaseMessage | ChatMessageInput[] | ChatMessageInput | string[] | string;`,
          `type MessagesChannelUpdate = MessagesChannelValue | number;`,
        ]
      : [];

  const importedTypeNames = Array.from(
    new Set(
      (params.typeImports || [])
        .map((t) => (typeof t?.name === "string" ? t.name.trim() : ""))
        .filter((n) => Boolean(n && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(n))),
    ),
  );
  const importedTypeSet = new Set(importedTypeNames);
  const typeImportLine =
    importedTypeNames.length > 0
      ? `import type { ${importedTypeNames.join(", ")} } from "@workspace/types";`
      : "";
  const filteredTypesDecls = (params.typesDecls || []).filter((decl) => {
    const m = decl.match(/^\s*(?:export\s+)?(?:interface|type)\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
    return !m?.[1] || !importedTypeSet.has(m[1]);
  });

  const prefixLines = [
    ...(importsStr ? importsStr.split("\n") : []),
    ...(typeImportLine ? [typeImportLine] : []),
    ...filteredTypesDecls,
    ...messagesTypeLines,
    `type ReducerPrev = ${prevType};`,
    `type ReducerUpdate = ${updateType};`,
  ];
  const untypedArrowMatch = trimmed.match(
    /^\(\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*,\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\)\s*=>/,
  );
  if (untypedArrowMatch) {
    const [, p1, p2] = untypedArrowMatch;
    const rest = trimmed.slice(untypedArrowMatch[0].length);
    const header = `${prefixLines.join("\n")}\nexport const ${safeName} = (${p1}: ReducerPrev, ${p2}: ReducerUpdate): ReducerPrev =>`;
    return {
      fullFileContent: `${header}${rest};\n`,
      headerLineCount: prefixLines.length,
      packageImports,
      importedTypeNames,
    };
  }
  const header = `${prefixLines.join("\n")}\nexport const ${safeName}: (prev: ReducerPrev, next: ReducerUpdate) => ReducerPrev = `;
  return {
    fullFileContent: `${header}${trimmed || "(prev, next) => next"};\n`,
    headerLineCount: prefixLines.length,
    packageImports,
    importedTypeNames,
  };
}

function buildHookTsSource(params: {
  hookName: string;
  code: string;
  inputParams?: Array<{ name?: string; type?: string; required?: boolean }>;
}): { fullFileContent: string; headerLineCount: number } {
  const safeName = toVarName(params.hookName || "useCustomHook");
  const paramsSig = (params.inputParams || [])
    .filter((p) => p.name?.trim())
    .map(
      (p) =>
        `${p.name!.trim()}${p.required === false ? "?" : ""}: ${p.type?.trim() || "unknown"}`,
    )
    .join(", ");
  const trimmed = (params.code || "").trim();
  if (/^(export\s+)?(async\s+)?function\s+/m.test(trimmed)) {
    return { fullFileContent: `${trimmed}\n`, headerLineCount: 0 };
  }
  const prefix = `export function ${safeName}(${paramsSig}) {\n`;
  const body = trimmed
    ? trimmed
        .split("\n")
        .map((l) => `  ${l}`)
        .join("\n")
    : "  return {};";
  return { fullFileContent: `${prefix}${body}\n}\n`, headerLineCount: 1 };
}

/**
 * Type-checks `state_store` reducers, `hook` custom code, and `langgraph` state channel reducers
 * using `tsc --noEmit` with `strict: true` and `noUncheckedIndexedAccess: true`.
 */
export async function checkNodeReducersAndHooksWithTsc(
  targetNodes: TransformerNodeLike[],
  allNodes: TransformerNodeLike[] = [],
): Promise<Record<string, TransformerTsDiagnostic[]>> {
  const typesDecls = buildTypesNodeAmbientDecls(allNodes);
  const knownTypeNames = new Set<string>();
  for (const n of allNodes) {
    if (n.type !== "types") continue;
    const typesArr = Array.isArray(n.data?.types)
      ? (n.data.types as Array<Record<string, unknown>>)
      : [];
    for (const t of typesArr) {
      const name = typeof t.name === "string" ? t.name.trim() : "";
      if (name && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) {
        knownTypeNames.add(name);
      }
    }
  }
  const snippets: Array<{
    nodeId: string;
    targetLabel: string;
    fileName: string;
    fullFileContent: string;
    headerLineCount: number;
    isReducer: boolean;
  }> = [];
  const allPackages: PackageImportItem[] = [];
  const allImportedTypes = new Set<string>();

  for (const node of targetNodes) {
    const data = (node.data || {}) as Record<string, unknown>;
    if (node.type === "state_store" && Array.isArray(data.fields)) {
      for (const f of data.fields as Array<Record<string, unknown>>) {
        if (typeof f.customReducerCode === "string" && f.customReducerCode.trim()) {
          const built = buildReducerTsSource({
            reducerName: `${String(f.name || "field")}Reducer`,
            reducerCode: f.customReducerCode,
            fieldType: typeof f.type === "string" ? f.type : undefined,
            isArray: Boolean(f.isArray),
            packageImports: Array.isArray(f.packageImports)
              ? (f.packageImports as PackageImportItem[])
              : undefined,
            typeImports: Array.isArray(f.typeImports)
              ? (f.typeImports as Array<{ id?: string; name?: string; typesNodeId?: string; typesNodeLabel?: string }>)
              : undefined,
            reducerInputFields: Array.isArray(f.reducerInputFields)
              ? (f.reducerInputFields as Array<{ name?: string; type?: string; required?: boolean }>)
              : undefined,
            reducerActions: Array.isArray(f.reducerActions)
              ? (f.reducerActions as string[])
              : undefined,
            knownTypeNames,
            typesDecls,
          });
          allPackages.push(...built.packageImports);
          for (const tName of built.importedTypeNames) allImportedTypes.add(tName);
          snippets.push({
            nodeId: node.nodeId,
            targetLabel: `state "${String(f.name || f.id || "unnamed")}"`,
            fileName: `${node.nodeId.replace(/[^A-Za-z0-9_-]/g, "_")}_f_${String(f.id || f.name || snippets.length).replace(/[^A-Za-z0-9_-]/g, "_")}.ts`,
            fullFileContent: built.fullFileContent,
            headerLineCount: built.headerLineCount,
            isReducer: true,
          });
        }
      }
    } else if (node.type === "hook" && Array.isArray(data.reactHooks)) {
      for (const h of data.reactHooks as Array<Record<string, unknown>>) {
        if (h.logicMode === "code" && typeof h.code === "string" && h.code.trim()) {
          const built = buildHookTsSource({
            hookName: String(h.name || "useCustomHook"),
            code: h.code,
            inputParams: Array.isArray(h.inputParams)
              ? (h.inputParams as Array<{ name?: string; type?: string; required?: boolean }>)
              : undefined,
          });
          snippets.push({
            nodeId: node.nodeId,
            targetLabel: `hook "${String(h.name || h.id || "useCustomHook")}"`,
            fileName: `${node.nodeId.replace(/[^A-Za-z0-9_-]/g, "_")}_h_${String(h.id || h.name || snippets.length).replace(/[^A-Za-z0-9_-]/g, "_")}.ts`,
            ...built,
            isReducer: false,
          });
        }
      }
    } else if (node.type === "langgraph" && Array.isArray(data.stateChannels)) {
      for (const ch of data.stateChannels as Array<Record<string, unknown>>) {
        if (
          (ch.reducer === "custom" || Boolean(ch.customReducerCode)) &&
          typeof ch.customReducerCode === "string" &&
          ch.customReducerCode.trim()
        ) {
          const built = buildReducerTsSource({
            reducerName: `${String(ch.key || "channel")}Reducer`,
            reducerCode: ch.customReducerCode,
            fieldType: typeof ch.type === "string" ? ch.type : undefined,
            packageImports: Array.isArray(ch.packageImports)
              ? (ch.packageImports as PackageImportItem[])
              : undefined,
            typeImports: Array.isArray(ch.typeImports)
              ? (ch.typeImports as Array<{ id?: string; name?: string; typesNodeId?: string; typesNodeLabel?: string }>)
              : undefined,
            reducerType: typeof ch.reducer === "string" ? ch.reducer : undefined,
            reducerInputFields: Array.isArray(ch.reducerInputFields)
              ? (ch.reducerInputFields as Array<{ name?: string; type?: string; required?: boolean }>)
              : undefined,
            reducerActions: Array.isArray(ch.reducerActions)
              ? (ch.reducerActions as string[])
              : undefined,
            knownTypeNames,
            typesDecls,
          });
          allPackages.push(...built.packageImports);
          for (const tName of built.importedTypeNames) allImportedTypes.add(tName);
          snippets.push({
            nodeId: node.nodeId,
            targetLabel: `channel "${String(ch.key || "unnamed")}"`,
            fileName: `${node.nodeId.replace(/[^A-Za-z0-9_-]/g, "_")}_ch_${String(ch.key || snippets.length).replace(/[^A-Za-z0-9_-]/g, "_")}.ts`,
            fullFileContent: built.fullFileContent,
            headerLineCount: built.headerLineCount,
            isReducer: true,
          });
        }
      }
    }
  }

  if (snippets.length === 0) return {};
  const tscBin = await resolveTscBin();
  if (!tscBin) return {};

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "sde-rh-tsc-"));
  const results: Record<string, TransformerTsDiagnostic[]> = {};
  const fileToMeta = new Map<
    string,
    { nodeId: string; targetLabel: string; headerLineCount: number; isReducer: boolean }
  >();

  try {
    for (const s of snippets) {
      fileToMeta.set(s.fileName, {
        nodeId: s.nodeId,
        targetLabel: s.targetLabel,
        headerLineCount: s.headerLineCount,
        isReducer: s.isReducer,
      });
      await fs.writeFile(path.join(tmpDir, s.fileName), s.fullFileContent, "utf8");
    }

    const typeModuleExports = Array.from(allImportedTypes).map((tName) => {
      const matchedDecl = typesDecls.find((decl) => {
        const m = decl.match(/^\s*(?:export\s+)?(?:interface|type)\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
        return m?.[1] === tName;
      });
      if (matchedDecl) {
        return matchedDecl.replace(/^\s*(?:export\s+)?/, "  export ");
      }
      return `  export type ${tName} = Record<string, unknown>;`;
    });
    const typeModuleDts =
      typeModuleExports.length > 0
        ? `declare module "@workspace/types" {\n${typeModuleExports.join("\n")}\n}`
        : "";
    const ambientDts = [buildAmbientDeclarations(allPackages, []), typeModuleDts]
      .filter(Boolean)
      .join("\n\n");
    if (ambientDts) {
      await fs.writeFile(path.join(tmpDir, "env.d.ts"), ambientDts, "utf8");
    }

    await fs.writeFile(
      path.join(tmpDir, "tsconfig.json"),
      JSON.stringify(
        {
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
        },
        null,
        2,
      ),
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

    const diagRegex = /^(.+?\.ts)\((\d+),(\d+)\):\s+error\s+TS(\d+):\s+(.+)$/gm;
    let match: RegExpExecArray | null;
    while ((match = diagRegex.exec(output)) !== null) {
      const [, rawFile, lineStr, colStr, codeStr, message] = match;
      if (!rawFile || !lineStr || !colStr || !codeStr || !message) continue;
      const meta = fileToMeta.get(path.basename(rawFile));
      if (!meta) continue;
      const code = Number(codeStr);
      const line = Number(lineStr);
      const list = results[meta.nodeId] || [];
      list.push({
        code,
        message: message.trim(),
        line,
        bodyLine: Math.max(1, line - meta.headerLineCount),
        column: Number(colStr),
        targetLabel: meta.targetLabel,
      });
      results[meta.nodeId] = list;
    }

    return results;
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

interface TscSnippetInput {
  nodeId: string;
  targetLabel: string;
  fileName: string;
  fullFileContent: string;
  headerLineCount: number;
}

async function runTscOnSnippets(
  snippets: TscSnippetInput[],
  prefix: string,
): Promise<Record<string, TransformerTsDiagnostic[]>> {
  if (snippets.length === 0) return {};
  const tscBin = await resolveTscBin();
  if (!tscBin) return {};

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  const results: Record<string, TransformerTsDiagnostic[]> = {};
  const fileToMeta = new Map<
    string,
    { nodeId: string; targetLabel: string; headerLineCount: number }
  >();

  try {
    for (const s of snippets) {
      fileToMeta.set(s.fileName, {
        nodeId: s.nodeId,
        targetLabel: s.targetLabel,
        headerLineCount: s.headerLineCount,
      });
      await fs.writeFile(path.join(tmpDir, s.fileName), s.fullFileContent, "utf8");
    }

    await fs.writeFile(
      path.join(tmpDir, "tsconfig.json"),
      JSON.stringify(
        {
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
          include: ["./*.ts"],
        },
        null,
        2,
      ),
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

    const diagRegex = /^(.+?\.ts)\((\d+),(\d+)\):\s+error\s+TS(\d+):\s+(.+)$/gm;
    let match: RegExpExecArray | null;
    while ((match = diagRegex.exec(output)) !== null) {
      const [, rawFile, lineStr, colStr, codeStr, message] = match;
      if (!rawFile || !lineStr || !colStr || !codeStr || !message) continue;
      const meta = fileToMeta.get(path.basename(rawFile));
      if (!meta) continue;
      const code = Number(codeStr);
      const line = Number(lineStr);
      const list = results[meta.nodeId] || [];
      list.push({
        code,
        message: message.trim(),
        line,
        bodyLine: Math.max(1, line - meta.headerLineCount),
        column: Number(colStr),
        targetLabel: meta.targetLabel,
      });
      results[meta.nodeId] = list;
    }

    return results;
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

function mapStoreOrHookTsType(rawType?: string, isArray?: boolean): string {
  const t = (rawType || "").trim();
  if (!t) return isArray ? "unknown[]" : "unknown";
  const lower = t.toLowerCase();
  let base = t;
  if (lower === "array") return "unknown[]";
  if (lower === "object" || lower === "json") base = "Record<string, unknown>";
  if (isArray && !base.endsWith("[]")) return `${base}[]`;
  return base;
}

function buildTypesNodeAmbientDecls(allNodes: TransformerNodeLike[]): string[] {
  const decls: string[] = [];
  for (const n of allNodes) {
    if (n.type !== "types") continue;
    const typesArr = Array.isArray(n.data?.types)
      ? (n.data.types as Array<Record<string, unknown>>)
      : [];
    for (const t of typesArr) {
      const name = typeof t.name === "string" ? t.name.trim() : "";
      if (!name || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) continue;
      const fields = Array.isArray(t.fields)
        ? (t.fields as Array<{ name?: string; type?: string; required?: boolean }>)
        : [];
      if (fields.length > 0) {
        decls.push(`interface ${name} {\n${formatInterfaceFields(fields)}\n}`);
      } else {
        decls.push(`type ${name} = Record<string, unknown>;`);
      }
    }
  }
  return decls;
}

function resolveActionFieldSourceExpr(
  source: Record<string, unknown> | undefined,
  stepOutputMap: Map<string, string>,
  hasApiCall: boolean,
): string {
  if (!source || typeof source !== "object") return "undefined";
  const kind = typeof source.kind === "string" ? source.kind : "";
  switch (kind) {
    case "literal":
      return JSON.stringify(source.value ?? "");
    case "state_var": {
      const storeName = typeof source.storeName === "string" ? source.storeName.trim() : "";
      const key =
        (typeof source.stateKey === "string" && source.stateKey.trim()) ||
        (typeof source.fieldPath === "string" && source.fieldPath.trim()) ||
        "";
      if (storeName) {
        const safeStore = toVarName(storeName);
        return `__stores.${safeStore}.${key || "value"}`;
      }
      return `bodyFields?.[${JSON.stringify(key)}]`;
    }
    case "prev_response": {
      const stepId = typeof source.stepId === "string" ? source.stepId : "";
      const fieldPath = typeof source.fieldPath === "string" ? source.fieldPath : "";
      if (stepId && stepOutputMap.has(stepId)) {
        const varName = stepOutputMap.get(stepId) ?? "undefined";
        return fieldPath ? `${varName}?.${fieldPath}` : varName;
      }
      if (hasApiCall) {
        return fieldPath ? `resData?.${fieldPath}` : "resData";
      }
      return "undefined";
    }
    case "user_input": {
      const fieldName = typeof source.fieldName === "string" ? source.fieldName : "";
      return `bodyFields?.[${JSON.stringify(fieldName)}]`;
    }
    case "route_param": {
      const paramName = typeof source.paramName === "string" ? source.paramName : "";
      return `routeParams?.[${JSON.stringify(paramName)}]`;
    }
    case "query_param":
      return `""`;
    case "event_target": {
      const ref = typeof source.targetRef === "string" && source.targetRef ? source.targetRef : "currentTarget";
      const prop = typeof source.propPath === "string" && source.propPath.trim() ? source.propPath.trim() : "value";
      return `eventTarget?.[${JSON.stringify(`${ref}.${prop}`)}]`;
    }
    case "session_storage":
    case "local_storage":
      return `(null as string | null)`;
    case "cookie":
    case "auth_token":
      return `""`;
    case "realtime_payload": {
      const fieldPath = typeof source.fieldPath === "string" ? source.fieldPath : "";
      return fieldPath ? `bodyFields?.[${JSON.stringify(fieldPath)}]` : "bodyFields";
    }
    default:
      return "undefined";
  }
}

function collectActionVariableStepLines(
  steps: Array<Record<string, unknown>>,
  stepOutputMap: Map<string, string>,
  hasApiCall: boolean,
  indent = "  ",
): { lines: string[]; hasVariableSteps: boolean } {
  const lines: string[] = [];
  let hasVariableSteps = false;

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (!step) continue;
    const stepType = typeof step.type === "string" ? step.type : "";
    if (stepType === "api_call") hasApiCall = true;

    if (stepType === "variable") {
      hasVariableSteps = true;
      const rawOut = typeof step.outputVariable === "string" ? step.outputVariable : "";
      const varName = toVarName(rawOut || `var${i + 1}`);
      if (typeof step.id === "string" && step.id) stepOutputMap.set(step.id, varName);
      if (rawOut) stepOutputMap.set(rawOut, varName);

      const valueExpr = resolveActionFieldSourceExpr(
        step.variableSource as Record<string, unknown> | undefined,
        stepOutputMap,
        hasApiCall,
      );
      const op = typeof step.variableOperation === "string" ? step.variableOperation : "declare";
      if (op === "declare") {
        const declKind = step.declarationKind === "let" ? "let" : "const";
        const rawType = typeof step.variableDataType === "string" ? step.variableDataType.trim() : "";
        const typeAnn = rawType ? `: ${rawType}` : "";
        let coercedExpr = valueExpr;
        const srcObj = step.variableSource as Record<string, unknown> | undefined;
        if (srcObj?.kind !== "literal") {
          if (rawType === "string") coercedExpr = `String(${valueExpr} ?? "")`;
          else if (rawType === "number") coercedExpr = `Number(${valueExpr} ?? 0)`;
          else if (rawType === "boolean") coercedExpr = `Boolean(${valueExpr})`;
        }
        lines.push(`${indent}${declKind} ${varName}${typeAnn} = ${coercedExpr};`);
      } else if (step.variableMutationKind === "array_push" || step.variableOperator === "push") {
        lines.push(`${indent}${varName}.push(${valueExpr});`);
      } else {
        const propPath = typeof step.variablePropertyPath === "string" ? step.variablePropertyPath.trim() : "";
        const target = step.variableMutationKind === "property" && propPath ? `${varName}.${propPath}` : varName;
        const mutOp = typeof step.variableOperator === "string" && step.variableOperator ? step.variableOperator : "=";
        lines.push(`${indent}${target} ${mutOp} ${valueExpr};`);
      }
      continue;
    }

    if (stepType === "condition") {
      const thenSteps = Array.isArray(step.thenSteps) ? (step.thenSteps as Array<Record<string, unknown>>) : [];
      const elseSteps = Array.isArray(step.elseSteps) ? (step.elseSteps as Array<Record<string, unknown>>) : [];
      const thenRes = collectActionVariableStepLines(thenSteps, new Map(stepOutputMap), hasApiCall, `${indent}  `);
      const elseRes = collectActionVariableStepLines(elseSteps, new Map(stepOutputMap), hasApiCall, `${indent}  `);
      if (thenRes.hasVariableSteps || elseRes.hasVariableSteps) {
        hasVariableSteps = true;
        lines.push(`${indent}if (Boolean(true)) {`);
        lines.push(...thenRes.lines);
        if (elseRes.lines.length > 0) {
          lines.push(`${indent}} else {`);
          lines.push(...elseRes.lines);
        }
        lines.push(`${indent}}`);
      }
      continue;
    }

    if (stepType === "try_catch") {
      const trySteps = Array.isArray(step.trySteps) ? (step.trySteps as Array<Record<string, unknown>>) : [];
      const catchSteps = Array.isArray(step.catchSteps) ? (step.catchSteps as Array<Record<string, unknown>>) : [];
      const tryRes = collectActionVariableStepLines(trySteps, new Map(stepOutputMap), hasApiCall, `${indent}  `);
      const catchRes = collectActionVariableStepLines(catchSteps, new Map(stepOutputMap), hasApiCall, `${indent}  `);
      if (tryRes.hasVariableSteps || catchRes.hasVariableSteps) {
        hasVariableSteps = true;
        lines.push(`${indent}try {`);
        lines.push(...tryRes.lines);
        lines.push(`${indent}} catch {`);
        lines.push(...catchRes.lines);
        lines.push(`${indent}}`);
      }
      continue;
    }

    if (stepType === "loop") {
      const loopSteps = Array.isArray(step.loopSteps) ? (step.loopSteps as Array<Record<string, unknown>>) : [];
      const loopRes = collectActionVariableStepLines(loopSteps, new Map(stepOutputMap), hasApiCall, `${indent}  `);
      if (loopRes.hasVariableSteps) {
        hasVariableSteps = true;
        lines.push(`${indent}{`);
        lines.push(...loopRes.lines);
        lines.push(`${indent}}`);
      }
    }
  }

  return { lines, hasVariableSteps };
}

/**
 * Type-checks `webPage` `visibilityRule` expressions (as emitted in `useStudioPageViewController`)
 * and `actionSteps` `variable` steps (as emitted in `*Action.tsx`) using `tsc --noEmit`.
 */
export async function checkWebPagesWithTsc(
  webPageNodes: TransformerNodeLike[],
  allNodes: TransformerNodeLike[],
): Promise<Record<string, TransformerTsDiagnostic[]>> {
  if (webPageNodes.length === 0) return {};

  const storeFieldTypes = new Map<string, string>();
  const storeVarDecls: string[] = [];
  for (const n of allNodes) {
    if (n.type !== "state_store") continue;
    const storeName = typeof n.data?.storeName === "string" ? n.data.storeName.trim() : "";
    const fields = Array.isArray(n.data?.fields)
      ? (n.data.fields as Array<Record<string, unknown>>)
      : [];
    const fieldProps: string[] = [];
    for (const f of fields) {
      const fName = typeof f.name === "string" ? f.name.trim() : "";
      const fId = typeof f.id === "string" ? f.id.trim() : "";
      const tsType = mapStoreOrHookTsType(
        typeof f.type === "string" ? f.type : undefined,
        Boolean(f.isArray),
      );
      if (fName) {
        storeFieldTypes.set(`${n.nodeId}:${fName}`, tsType);
        fieldProps.push(`${fName}: unknown;`);
      }
      if (fId) storeFieldTypes.set(`${n.nodeId}:${fId}`, tsType);
    }
    if (storeName) {
      storeVarDecls.push(`${toVarName(storeName)}: { ${fieldProps.join(" ")} };`);
    }
  }

  const typesDecls = buildTypesNodeAmbientDecls(allNodes);
  const snippets: TscSnippetInput[] = [];
  let snippetIdx = 0;

  for (const page of webPageNodes) {
    if (page.type !== "webPage") continue;
    const data = (page.data || {}) as Record<string, unknown>;
    const sections = Array.isArray(data.sections)
      ? (data.sections as Array<Record<string, unknown>>)
      : [];
    const pageLocalHooks = Array.isArray(data.localHooks)
      ? (data.localHooks as Array<Record<string, unknown>>)
      : [];

    // 1. Collect controller-scope variables for visibilityRule expressions
    const controllerDecls = new Map<string, string>();
    for (const h of pageLocalHooks) {
      const name = typeof h.name === "string" ? h.name.trim() : "";
      if (name && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) {
        controllerDecls.set(
          name,
          mapStoreOrHookTsType(typeof h.valueType === "string" ? h.valueType : undefined),
        );
      }
    }
    for (const sec of sections) {
      const secHooks = Array.isArray(sec.localHooks)
        ? (sec.localHooks as Array<Record<string, unknown>>)
        : [];
      for (const h of secHooks) {
        const name = typeof h.name === "string" ? h.name.trim() : "";
        if (name && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) {
          controllerDecls.set(
            name,
            mapStoreOrHookTsType(typeof h.valueType === "string" ? h.valueType : undefined),
          );
        }
      }
      const stateObjs = Array.isArray(sec.stateObjects)
        ? (sec.stateObjects as Array<Record<string, unknown>>)
        : [];
      for (const st of stateObjs) {
        const name = typeof st.name === "string" ? st.name.trim() : "";
        if (!name || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) continue;
        const storeId =
          (typeof st.storeNodeId === "string" && st.storeNodeId) ||
          (typeof st.storeId === "string" && st.storeId) ||
          "";
        const fieldId =
          (typeof st.storeFieldId === "string" && st.storeFieldId) ||
          (typeof st.fieldId === "string" && st.fieldId) ||
          "";
        const resolvedType =
          (storeId && fieldId && storeFieldTypes.get(`${storeId}:${fieldId}`)) ||
          (storeId && storeFieldTypes.get(`${storeId}:${name}`)) ||
          mapStoreOrHookTsType(
            typeof st.type === "string"
              ? st.type
              : typeof st.dataType === "string"
                ? st.dataType
                : undefined,
          );
        controllerDecls.set(name, resolvedType);
      }
    }

    const seenVisRules = new Set<string>();
    const addVisibilityRule = (label: string, rule: unknown) => {
      if (!rule || typeof rule !== "object") return;
      const vr = rule as Record<string, unknown>;
      if (vr.mode !== "expression") return;
      const expr = typeof vr.expression === "string" ? vr.expression.trim() : "";
      if (!expr) return;
      const dedupeKey = `${label}::${expr}`;
      if (seenVisRules.has(dedupeKey)) return;
      seenVisRules.add(dedupeKey);

      const headerLines: string[] = [
        ...typesDecls,
        ...Array.from(controllerDecls.entries()).map(
          ([vName, vType]) => `declare const ${vName}: ${vType};`,
        ),
      ];
      const header = headerLines.length > 0 ? `${headerLines.join("\n")}\n` : "";
      const headerLineCount = header ? header.split("\n").length - 1 : 0;
      snippets.push({
        nodeId: page.nodeId,
        targetLabel: `component "${label}" visibilityRule`,
        fileName: `wp_vis_${snippetIdx++}.ts`,
        fullFileContent: `${header}const __vis = Boolean(${expr});\n`,
        headerLineCount,
      });
    };

    const walkElements = (items: unknown[]) => {
      for (const item of items) {
        if (!item || typeof item !== "object") continue;
        const el = item as Record<string, unknown>;
        const label =
          (typeof el.name === "string" && el.name) ||
          (typeof el.label === "string" && el.label) ||
          (typeof el.id === "string" && el.id) ||
          "element";
        addVisibilityRule(label, el.visibilityRule);
        if (Array.isArray(el.elements)) walkElements(el.elements);
        if (Array.isArray(el.children)) walkElements(el.children);
        if (el.slots && typeof el.slots === "object") {
          walkElements(Object.values(el.slots as Record<string, unknown>));
        }
      }
    };

    for (const sec of sections) {
      if (Array.isArray(sec.componentBindings)) {
        walkElements(sec.componentBindings);
      }
    }
    if (Array.isArray(data.studioNodes)) {
      walkElements(data.studioNodes);
    }

    // 2. Check actionSteps variable declarations/assignments (matching *Action.tsx)
    for (const sec of sections) {
      const actions = Array.isArray(sec.actions)
        ? (sec.actions as Array<Record<string, unknown>>)
        : [];
      for (const act of actions) {
        const actionSteps = Array.isArray(act.actionSteps)
          ? (act.actionSteps as Array<Record<string, unknown>>)
          : [];
        if (actionSteps.length === 0) continue;
        const compiled = collectActionVariableStepLines(actionSteps, new Map(), false);
        if (!compiled.hasVariableSteps) continue;

        const actionName =
          (typeof act.name === "string" && act.name.trim()) ||
          (typeof act.id === "string" && act.id.trim()) ||
          "action";
        const headerLines = [
          ...typesDecls,
          `declare const bodyFields: Record<string, string | number | boolean | null | undefined>;`,
          `declare const eventTarget: Record<string, string | undefined>;`,
          `declare const routeParams: Record<string, string | string[] | undefined>;`,
          `declare const resData: Record<string, unknown>;`,
          `declare const __stores: { ${storeVarDecls.join(" ")} };`,
          `async function __actionCheck() {`,
        ];
        const header = `${headerLines.join("\n")}\n`;
        snippets.push({
          nodeId: page.nodeId,
          targetLabel: `action "${actionName}"`,
          fileName: `wp_act_${snippetIdx++}.ts`,
          fullFileContent: `${header}${compiled.lines.join("\n")}\n}\n`,
          headerLineCount: headerLines.length,
        });
      }
    }
  }

  return runTscOnSnippets(snippets, "sde-wp-tsc-");
}
