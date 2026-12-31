import { loader, type Monaco } from "@monaco-editor/react";
import type { TsDiagnosticItem } from "@/lib/stores/transformerDiagnosticsStore";
import type { TransformerPackageImport } from "@workspace/canvas";
import type { ImportedTransformerItem } from "@/app/(canvas)/project/[projectId]/_components/shared/business-logic-block/types";
import {
  toPascalCase,
  toVarName,
} from "@/app/(canvas)/project/[projectId]/_components/shared/business-logic-block/utils";
import { formatPackageImportStatement } from "./packageExportsRegistry";

let monacoConfigured = false;
let monacoInitPromise: Promise<Monaco> | null = null;
const extraLibDisposables = new Map<string, { dispose: () => void }>();

async function getConfiguredMonaco(): Promise<Monaco> {
  if (typeof window === "undefined") {
    throw new Error("TypeScript diagnostics can only run in the browser");
  }
  if (!monacoInitPromise) {
    monacoInitPromise = loader.init().then((monacoInstance) => {
      if (!monacoConfigured) {
        const tsDefaults = monacoInstance.languages.typescript.typescriptDefaults;
        tsDefaults.setCompilerOptions({
          target: monacoInstance.languages.typescript.ScriptTarget.ES2022,
          module: monacoInstance.languages.typescript.ModuleKind.ESNext,
          moduleResolution:
            monacoInstance.languages.typescript.ModuleResolutionKind.NodeJs,
          strict: true,
          noUncheckedIndexedAccess: true,
          esModuleInterop: true,
          isolatedModules: true,
          skipLibCheck: true,
          resolveJsonModule: true,
          allowNonTsExtensions: true,
          noEmit: true,
        });
        tsDefaults.setDiagnosticsOptions({
          noSemanticValidation: false,
          noSyntaxValidation: false,
        });
        monacoConfigured = true;
      }
      return monacoInstance;
    });
  }
  return monacoInitPromise;
}

function flattenDiagnosticMessage(
  messageText: string | { messageText: string; next?: unknown[] },
): string {
  if (typeof messageText === "string") return messageText;
  const parts: string[] = [messageText.messageText];
  let nextList = messageText.next as
    | Array<{ messageText: string; next?: unknown[] }>
    | undefined;
  while (nextList && nextList.length > 0) {
    const first = nextList[0];
    if (!first) break;
    parts.push(first.messageText);
    nextList = first.next as
      | Array<{ messageText: string; next?: unknown[] }>
      | undefined;
  }
  return parts.join(" ");
}

function offsetToLineCol(
  content: string,
  offset: number,
): { line: number; column: number } {
  const safeOffset = Math.max(0, Math.min(offset, content.length));
  let line = 1;
  let lastNewline = -1;
  for (let i = 0; i < safeOffset; i++) {
    if (content.charCodeAt(i) === 10) {
      line++;
      lastNewline = i;
    }
  }
  return { line, column: safeOffset - lastNewline };
}

function buildAmbientDeclarations(options: {
  packageImports?: TransformerPackageImport[];
  importedTransformers?: ImportedTransformerItem[];
  isDbOp?: boolean;
}): string {
  const lines: string[] = [];

  for (const pkg of options.packageImports || []) {
    if (!pkg?.packageName) continue;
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
      `declare module "${pkg.packageName}" {\n${
        exportsList.length > 0 ? exportsList.join("\n") : "  const _any: any;\n  export = _any;"
      }\n}`,
    );
  }

  const transformersByModule = new Map<string, ImportedTransformerItem[]>();
  for (const t of options.importedTransformers || []) {
    const mod = t.importPath || "@workspace/transformers";
    const list = transformersByModule.get(mod) || [];
    list.push(t);
    transformersByModule.set(mod, list);
  }
  for (const [mod, items] of transformersByModule.entries()) {
    const decls = items
      .filter((t) => t.name && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(t.name))
      .map((t) => {
        const ret = t.isAsync ? "Promise<any>" : "any";
        return `  export function ${t.name}(input?: any): ${ret};`;
      })
      .join("\n");
    lines.push(`declare module "${mod}" {\n${decls}\n}`);
  }

  if (options.isDbOp) {
    lines.push(
      `declare module "@/lib/db" {\n  export const db: any;\n  export const pool: any;\n  export const query: (...args: any[]) => Promise<any>;\n  export const withTransaction: (fn: (client: any) => Promise<any>) => Promise<any>;\n}`,
    );
  }

  return lines.join("\n\n");
}

export interface CheckTypeScriptOptions {
  modelKey: string;
  fullFileContent: string;
  headerLineCount: number;
  packageImports?: TransformerPackageImport[];
  importedTransformers?: ImportedTransformerItem[];
  isDbOp?: boolean;
}

/**
 * Runs Monaco's TypeScript worker against the assembled full-file TypeScript source
 * using the same strict compiler options as generated packages (`strict` + `noUncheckedIndexedAccess`).
 */
export async function checkTypeScriptDiagnostics(
  options: CheckTypeScriptOptions,
): Promise<TsDiagnosticItem[]> {
  const {
    modelKey,
    fullFileContent,
    headerLineCount,
    packageImports,
    importedTransformers,
    isDbOp,
  } = options;

  if (!fullFileContent.trim()) return [];

  const monaco = await getConfiguredMonaco();
  const safeKey = modelKey.replace(/[^A-Za-z0-9_-]/g, "_");
  const fileUri = monaco.Uri.parse(`file:///virtual-${safeKey}.ts`);
  const libUri = `file:///virtual-${safeKey}-env.d.ts`;

  // Update ambient declarations for imports
  const prevLib = extraLibDisposables.get(libUri);
  if (prevLib) {
    prevLib.dispose();
    extraLibDisposables.delete(libUri);
  }
  const ambientContent = buildAmbientDeclarations({
    packageImports,
    importedTransformers,
    isDbOp,
  });
  if (ambientContent) {
    const disposable =
      monaco.languages.typescript.typescriptDefaults.addExtraLib(
        ambientContent,
        libUri,
      );
    extraLibDisposables.set(libUri, disposable);
  }

  // Create or update virtual model
  let model = monaco.editor.getModel(fileUri);
  if (model) {
    if (model.getValue() !== fullFileContent) {
      model.setValue(fullFileContent);
    }
  } else {
    model = monaco.editor.createModel(fullFileContent, "typescript", fileUri);
  }

  const getWorker = await monaco.languages.typescript.getTypeScriptWorker();
  const client = await getWorker(fileUri);

  const [syntactic, semantic] = await Promise.all([
    client.getSyntacticDiagnostics(fileUri.toString()),
    client.getSemanticDiagnostics(fileUri.toString()),
  ]);

  const all = [...syntactic, ...semantic];
  const results: TsDiagnosticItem[] = [];

  for (const diag of all) {
    // category 1 = Error, 0 = Warning
    if (diag.category !== 1) continue;
    const { line, column } = offsetToLineCol(
      fullFileContent,
      diag.start ?? 0,
    );
    const bodyLine = Math.max(1, line - headerLineCount);
    results.push({
      code: diag.code,
      message: flattenDiagnosticMessage(
        diag.messageText as string | { messageText: string; next?: unknown[] },
      ),
      line,
      bodyLine,
      column,
      severity: "error",
    });
  }

  return results;
}

/**
 * Assembles the full TypeScript file for a transformer node (matching LogicInputSection),
 * returning both the assembled file content and the header line count before the function body.
 */
export function buildTransformerFileContent(params: {
  functionName: string;
  code: string;
  isAsync?: boolean;
  inputSchema?: Array<{ name: string; type: string; required?: boolean }>;
  returnSchema?: Array<{ name: string; type: string; required?: boolean }>;
  packageImports?: TransformerPackageImport[];
  importedTransformers?: ImportedTransformerItem[];
}): { fullFileContent: string; headerLineCount: number } {
  const {
    functionName,
    code,
    isAsync,
    inputSchema = [],
    returnSchema = [],
    packageImports = [],
    importedTransformers = [],
  } = params;

  const safeFunctionName = toVarName(functionName);
  const inputName = safeFunctionName
    ? `${toPascalCase(safeFunctionName)}Input`
    : `${toPascalCase(functionName)}Input`;
  const outputName = safeFunctionName
    ? `${toPascalCase(safeFunctionName)}Output`
    : `${toPascalCase(functionName)}Output`;

  const returnTypeAnnotation = isAsync ? `Promise<${outputName}>` : outputName;
  const asyncKw = isAsync ? "async " : "";
  const trimmedCode = (code || "").trim();
  const hasFullDecl = /^(export\s+)?(async\s+)?function\s+/m.test(trimmedCode);

  const inputFieldNames = inputSchema
    .map((f) => f.name?.trim())
    .filter(Boolean);
  const hasInputFields = inputFieldNames.length > 0;
  const shouldEmitInputInterface =
    hasInputFields || (hasFullDecl && trimmedCode.includes(inputName));

  const formatFields = (
    fields: Array<{ name: string; type: string; required?: boolean }>,
  ) =>
    fields
      .map(
        (f) =>
          `  ${f.name || "field"}${f.required === false ? "?" : ""}: ${f.type || "string"};`,
      )
      .join("\n");

  const packageImportsStr = packageImports
    .map(formatPackageImportStatement)
    .filter(Boolean)
    .join("\n");
  const transformerImportsStr = importedTransformers
    .map(
      (t) =>
        `import { ${t.name} } from "${t.importPath || `@workspace/transformers`}";`,
    )
    .join("\n");
  const allImportsStr = [packageImportsStr, transformerImportsStr]
    .filter(Boolean)
    .join("\n");
  const topImports = allImportsStr ? `${allImportsStr}\n\n` : "";

  const inputInterfaceStr = shouldEmitInputInterface
    ? `export interface ${inputName} {\n${formatFields(inputSchema)}\n}\n\n`
    : "";
  const outputInterfaceStr = `export interface ${outputName} {\n${formatFields(returnSchema)}\n}\n\n`;

  if (hasFullDecl) {
    const prefix = `${topImports}${inputInterfaceStr}${outputInterfaceStr}`;
    return {
      fullFileContent: `${prefix}${trimmedCode}\n`,
      headerLineCount: prefix.split("\n").length - 1,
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
  };
}
