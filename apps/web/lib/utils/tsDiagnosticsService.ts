import { loader, type Monaco } from "@monaco-editor/react";
import type { TsDiagnosticItem } from "@/lib/stores/transformerDiagnosticsStore";
import type {
  CustomTypeItem,
  ReducerTypeImport,
  TransformerPackageImport,
} from "@workspace/canvas";
import type { ImportedTransformerItem } from "@/app/(canvas)/project/[projectId]/_components/shared/business-logic-block/types";
import {
  toPascalCase,
  toVarName,
} from "@/app/(canvas)/project/[projectId]/_components/shared/business-logic-block/utils";
import { formatPackageImportStatement } from "./packageExportsRegistry";

let monacoConfigured = false;
let monacoInitPromise: Promise<Monaco> | null = null;
const extraLibDisposables = new Map<string, { dispose: () => void }>();
const WORKSPACE_TYPES_LIB_URI = "file:///virtual-workspace-types-env.d.ts";
const registeredWorkspaceTypeDecls = new Map<string, string>();

const VALID_TS_IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

function formatCustomFieldTsType(
  rawType?: string,
  isArray?: boolean,
  enumValues?: string[],
): string {
  const raw = (rawType || "string").trim();
  const isArr = Boolean(isArray || raw.endsWith("[]"));
  const base = raw.replace(/\[\]$/, "").trim();
  if (base === "enum") {
    const vals =
      enumValues && enumValues.length > 0
        ? enumValues.map((v) => JSON.stringify(v)).join(" | ")
        : "string";
    return isArr ? `(${vals})[]` : vals;
  }
  if (!isArr) return base || "unknown";
  const needsParens =
    (base.includes("|") || base.includes("&")) && !base.startsWith("(");
  return needsParens ? `(${base})[]` : `${base || "unknown"}[]`;
}

function renderCustomTypeDeclaration(
  ct: CustomTypeItem,
  options?: { exported?: boolean; indent?: string },
): string | null {
  const typeName = ct?.name?.trim();
  if (!typeName || !VALID_TS_IDENTIFIER_RE.test(typeName)) return null;
  const indent = options?.indent ?? "";
  const exportPrefix = options?.exported ? "export " : "";

  if (ct.rawCode?.trim()) {
    const raw = ct.rawCode.trim();
    const lines = raw.split("\n").map((line, idx) => {
      if (idx === 0) {
        if (options?.exported && !/^\s*export\b/.test(line)) {
          return `${indent}export ${line}`;
        }
        if (!options?.exported && /^\s*export\s+/.test(line)) {
          return `${indent}${line.replace(/^\s*export\s+/, "")}`;
        }
      }
      return `${indent}${line}`;
    });
    return lines.join("\n");
  }

  if (ct.kind === "enum" && Array.isArray(ct.enumValues) && ct.enumValues.length > 0) {
    const members = ct.enumValues
      .map((v) => `${indent}  ${VALID_TS_IDENTIFIER_RE.test(v) ? v : JSON.stringify(v)} = ${JSON.stringify(v)},`)
      .join("\n");
    return `${indent}${exportPrefix}enum ${typeName} {\n${members}\n${indent}}`;
  }

  if (ct.kind === "type" && ct.typeAliasValue?.trim()) {
    return `${indent}${exportPrefix}type ${typeName} = ${ct.typeAliasValue.trim()};`;
  }

  const validFields = (ct.fields || []).filter(
    (f) => !f.isOmitted && f.name && VALID_TS_IDENTIFIER_RE.test(f.name.trim()),
  );
  if (validFields.length > 0) {
    const fieldsStr = validFields
      .map((f) => {
        const opt = f.required === false ? "?" : "";
        const tsType = formatCustomFieldTsType(f.type, f.isArray, f.enumValues);
        return `${indent}  ${f.name.trim()}${opt}: ${tsType};`;
      })
      .join("\n");
    const ext =
      ct.extendedFrom && VALID_TS_IDENTIFIER_RE.test(ct.extendedFrom.trim())
        ? ` extends ${ct.extendedFrom.trim()}`
        : "";
    return `${indent}${exportPrefix}interface ${typeName}${ext} {\n${fieldsStr}\n${indent}}`;
  }

  if (ct.extendedFrom && VALID_TS_IDENTIFIER_RE.test(ct.extendedFrom.trim())) {
    return `${indent}${exportPrefix}interface ${typeName} extends ${ct.extendedFrom.trim()} {}`;
  }

  return `${indent}${exportPrefix}type ${typeName} = Record<string, unknown>;`;
}

function buildTypesNodeLocalDecls(availableCustomTypes?: CustomTypeItem[]): string[] {
  const decls: string[] = [];
  const seen = new Set<string>();
  for (const ct of availableCustomTypes || []) {
    const typeName = ct?.name?.trim();
    if (!typeName || seen.has(typeName)) continue;
    const rendered = renderCustomTypeDeclaration(ct, { exported: false });
    if (rendered) {
      seen.add(typeName);
      decls.push(rendered);
    }
  }
  return decls;
}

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
          lib: ["es2022", "dom"],
          module: monacoInstance.languages.typescript.ModuleKind.ESNext,
          moduleResolution:
            monacoInstance.languages.typescript.ModuleResolutionKind.NodeJs,
          jsx: monacoInstance.languages.typescript.JsxEmit.ReactJSX,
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

function syncWorkspaceTypesExtraLib(
  monaco: Monaco,
  options: {
    typeImports?: ReducerTypeImport[];
    availableCustomTypes?: CustomTypeItem[];
  },
): void {
  let changed = false;

  for (const ct of options.availableCustomTypes || []) {
    const typeName = ct?.name?.trim();
    if (!typeName || !VALID_TS_IDENTIFIER_RE.test(typeName)) continue;
    const decl = renderCustomTypeDeclaration(ct, {
      exported: true,
      indent: "  ",
    });
    if (decl && registeredWorkspaceTypeDecls.get(typeName) !== decl) {
      registeredWorkspaceTypeDecls.set(typeName, decl);
      changed = true;
    }
  }

  for (const t of options.typeImports || []) {
    const typeName = t?.name?.trim();
    if (!typeName || !VALID_TS_IDENTIFIER_RE.test(typeName)) continue;
    const matched = (options.availableCustomTypes || []).find(
      (ct) => (t.typesNodeId && ct.id === t.typesNodeId) || ct.name === typeName,
    );
    const decl = matched
      ? renderCustomTypeDeclaration(matched, { exported: true, indent: "  " })
      : registeredWorkspaceTypeDecls.get(typeName) ||
        `  export type ${typeName} = Record<string, unknown>;`;
    if (decl && registeredWorkspaceTypeDecls.get(typeName) !== decl) {
      registeredWorkspaceTypeDecls.set(typeName, decl);
      changed = true;
    }
  }

  if (!changed && extraLibDisposables.has(WORKSPACE_TYPES_LIB_URI)) {
    return;
  }
  if (registeredWorkspaceTypeDecls.size === 0) return;

  const prev = extraLibDisposables.get(WORKSPACE_TYPES_LIB_URI);
  if (prev) {
    prev.dispose();
    extraLibDisposables.delete(WORKSPACE_TYPES_LIB_URI);
  }
  const moduleContent = `declare module "@workspace/types" {\n${Array.from(
    registeredWorkspaceTypeDecls.values(),
  ).join("\n")}\n}`;
  const disposable =
    monaco.languages.typescript.typescriptDefaults.addExtraLib(
      moduleContent,
      WORKSPACE_TYPES_LIB_URI,
    );
  extraLibDisposables.set(WORKSPACE_TYPES_LIB_URI, disposable);
}

function buildAmbientDeclarations(options: {
  packageImports?: TransformerPackageImport[];
  importedTransformers?: ImportedTransformerItem[];
  isDbOp?: boolean;
}): string {
  const lines: string[] = [];

  for (const pkg of options.packageImports || []) {
    if (!pkg?.packageName) continue;
    if (pkg.packageName === "@langchain/core/messages") {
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
    if (pkg.packageName === "@langchain/langgraph") {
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
      exportsList.push(`  const _default: (...args: string[]) => Record<string, string>;`);
      exportsList.push(`  export default _default;`);
    }
    if (pkg.namespaceImport) {
      exportsList.push(`  [key: string]: string | number | boolean;`);
    }
    for (const named of pkg.namedImports || []) {
      if (named && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(named)) {
        exportsList.push(
          `  export const ${named}: (...args: string[]) => Record<string, string>;`,
        );
      }
    }
    lines.push(
      `declare module "${pkg.packageName}" {\n${
        exportsList.length > 0 ? exportsList.join("\n") : "  export {};"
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
  typeImports?: ReducerTypeImport[];
  availableCustomTypes?: CustomTypeItem[];
  importedTransformers?: ImportedTransformerItem[];
  isDbOp?: boolean;
  isTsx?: boolean;
  extraAmbientDts?: string;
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
    typeImports,
    availableCustomTypes,
    importedTransformers,
    isDbOp,
    isTsx,
    extraAmbientDts,
  } = options;

  if (!fullFileContent.trim()) return [];

  const monaco = await getConfiguredMonaco();
  const safeKey = modelKey.replace(/[^A-Za-z0-9_-]/g, "_");
  const fileUri = monaco.Uri.parse(
    `file:///virtual-${safeKey}.${isTsx ? "tsx" : "ts"}`,
  );
  const libUri = `file:///virtual-${safeKey}-env.d.ts`;

  syncWorkspaceTypesExtraLib(monaco, {
    typeImports,
    availableCustomTypes,
  });

  // Update ambient declarations for imports
  const prevLib = extraLibDisposables.get(libUri);
  if (prevLib) {
    prevLib.dispose();
    extraLibDisposables.delete(libUri);
  }
  const baseAmbient = buildAmbientDeclarations({
    packageImports,
    importedTransformers,
    isDbOp,
  });
  const ambientContent = [baseAmbient, extraAmbientDts?.trim()]
    .filter(Boolean)
    .join("\n\n");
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
    base = "Record<string, string>";
  } else if (lower === "array") {
    base = "string[]";
  } else if (baseRaw && lower !== "string") {
    if (knownTypeNames?.has(baseRaw)) {
      base = baseRaw;
    } else {
      // Custom type or explicit TS type
      base = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(baseRaw) ? "Record<string, string>" : baseRaw;
    }
  }
  if ((isArray || rawIsArray) && !base.endsWith("[]")) {
    return `${base}[]`;
  }
  return base;
}

/**
 * Assembles a type-checkable TypeScript file for a StateStore or LangGraph reducer expression.
 */
export function buildReducerFileContent(params: {
  reducerName: string;
  reducerCode: string;
  fieldType?: string;
  isArray?: boolean;
  customTypeName?: string;
  packageImports?: TransformerPackageImport[];
  typeImports?: ReducerTypeImport[];
  availableCustomTypes?: CustomTypeItem[];
  reducerType?: string;
  reducerActions?: string[];
  reducerInputFields?: Array<{ name: string; type: string; required?: boolean }>;
}): {
  fullFileContent: string;
  headerLineCount: number;
  packageImports: TransformerPackageImport[];
  typeImports: ReducerTypeImport[];
} {
  const {
    reducerName,
    reducerCode,
    fieldType,
    isArray,
    customTypeName,
    availableCustomTypes,
    reducerType,
    reducerActions,
    reducerInputFields,
  } = params;
  const safeName = toVarName(reducerName || "reducer");
  const knownTypeNames = new Set<string>();
  for (const ct of availableCustomTypes || []) {
    const name = ct?.name?.trim();
    if (name && VALID_TS_IDENTIFIER_RE.test(name)) {
      knownTypeNames.add(name);
    }
  }
  for (const t of params.typeImports || []) {
    const name = t?.name?.trim();
    if (name && VALID_TS_IDENTIFIER_RE.test(name)) {
      knownTypeNames.add(name);
    }
  }
  if (customTypeName && VALID_TS_IDENTIFIER_RE.test(customTypeName.trim())) {
    knownTypeNames.add(customTypeName.trim());
  }
  const prevType = mapSimpleFieldTypeToTs(fieldType, isArray, knownTypeNames);
  const trimmed = (reducerCode || "").trim();
  const validActions = Array.from(
    new Set(
      (reducerActions || [])
        .map((a) => a.trim())
        .filter((a) => /^[A-Za-z0-9_.-]+$/.test(a)),
    ),
  );
  const actionType =
    validActions.length > 0
      ? validActions.map((a) => JSON.stringify(a)).join(" | ")
      : "string";
  const customInputFields = (reducerInputFields || []).filter(
    (f) =>
      f.name &&
      /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(f.name.trim()) &&
      f.name.trim() !== "action",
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
  const isMessagesField = (fieldType || "").trim().toLowerCase() === "messages";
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
    ? (reducerType === "add_messages"
        ? "BaseMessage[] | BaseMessage"
        : usesAction
          ? "MessagesChannelUpdate"
          : "BaseMessage[] | BaseMessage")
    : usesAction
      ? `{ action?: ${actionType}; payload?: ${payloadType}; value?: ${topValuePropType}; ${topExtraObjProps} } | (${prevType} & { action?: undefined; payload?: undefined; value?: undefined; ${extraUndefProps} })`
      : prevType;

  const packageImports: TransformerPackageImport[] = [
    ...(params.packageImports || []),
  ];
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
        id: "imp_langchain_base_message_auto",
        packageName: "@langchain/core/messages",
        namedImports: ["BaseMessage"],
      });
    }
  }
  if (
    (reducerType === "add_messages" || /\baddMessages\b/.test(trimmed)) &&
    !packageImports.some((p) => p.namedImports?.includes("addMessages"))
  ) {
    packageImports.push({
      id: "imp_langgraph_add_messages_auto",
      packageName: "@langchain/langgraph",
      namedImports: ["addMessages"],
    });
  }
  const typeImports: ReducerTypeImport[] = [...(params.typeImports || [])];
  const validTypeNames = Array.from(
    new Set(
      typeImports
        .map((t) => t?.name?.trim())
        .filter((n): n is string => Boolean(n && VALID_TS_IDENTIFIER_RE.test(n))),
    ),
  );
  const importedNamesSet = new Set<string>(validTypeNames);
  for (const pkg of packageImports) {
    if (pkg.defaultImport?.trim()) importedNamesSet.add(pkg.defaultImport.trim());
    if (pkg.namespaceImport?.trim()) {
      importedNamesSet.add(pkg.namespaceImport.replace(/^\*\s+as\s+/, "").trim());
    }
    for (const named of pkg.namedImports || []) {
      if (named?.trim()) importedNamesSet.add(named.trim());
    }
  }
  const localTypeDecls = buildTypesNodeLocalDecls(availableCustomTypes)
    .filter((decl) => {
      const m = decl.match(
        /^\s*(?:export\s+)?(?:interface|type|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/,
      );
      return !m?.[1] || !importedNamesSet.has(m[1]);
    })
    .flatMap((decl) => decl.split("\n"));
  const importLines = [
    ...packageImports.map(formatPackageImportStatement).filter(Boolean),
    ...(validTypeNames.length > 0
      ? [`import type { ${validTypeNames.join(", ")} } from "@workspace/types";`]
      : []),
  ];

  const messagesTypeLines =
    isMessagesField && usesAction && reducerType !== "add_messages"
      ? [
          `interface ChatMessagePayload { id?: string | number; index?: number; role?: string; sender?: string; content?: string; text?: string; delta?: string; chunk?: string; done?: boolean; streaming?: boolean; value?: BaseMessage[] | BaseMessage | ChatMessageInput[] | ChatMessageInput | string[] | string; additional_kwargs?: Record<string, string | number | boolean>; ${extraObjProps} }`,
          `interface ChatMessageInput { id?: string | number; action?: ${actionType}; payload?: ChatMessagePayload; index?: number; role?: string; sender?: string; content?: string; text?: string; delta?: string; chunk?: string; done?: boolean; streaming?: boolean; value?: BaseMessage[] | BaseMessage | ChatMessageInput[] | ChatMessageInput | string[] | string; additional_kwargs?: Record<string, string | number | boolean>; getType?: () => string; _getType?: () => string; ${topExtraObjProps} }`,
          `type MessagesChannelValue = BaseMessage[] | BaseMessage | ChatMessageInput[] | ChatMessageInput | string[] | string;`,
          `type MessagesChannelUpdate = MessagesChannelValue | number;`,
        ]
      : [];

  const prefixLines = [
    ...importLines,
    ...localTypeDecls,
    ...messagesTypeLines,
    `type ReducerPrev = ${prevType};`,
    `type ReducerUpdate = ${updateType};`,
  ];

  // If the user wrote an untyped arrow function `(prev, next) => ...`, annotate params so TS checks the body cleanly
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
      typeImports,
    };
  }

  const header = `${prefixLines.join("\n")}\nexport const ${safeName}: (prev: ReducerPrev, next: ReducerUpdate) => ReducerPrev = `;
  return {
    fullFileContent: `${header}${trimmed || "(prev, next) => next"};\n`,
    headerLineCount: prefixLines.length,
    packageImports,
    typeImports,
  };
}

/**
 * Assembles a type-checkable TypeScript file for a custom HookNode hook in code mode.
 */
export function buildHookFileContent(params: {
  hookName: string;
  code: string;
  inputParams?: Array<{ name: string; type?: string; required?: boolean }>;
}): { fullFileContent: string; headerLineCount: number } {
  const { hookName, code, inputParams = [] } = params;
  const safeName = toVarName(hookName || "useCustomHook");
  const paramsSig = inputParams
    .filter((p) => p.name?.trim())
    .map(
      (p) =>
        `${p.name.trim()}${p.required === false ? "?" : ""}: ${p.type?.trim() || "unknown"}`,
    )
    .join(", ");
  const trimmed = (code || "").trim();
  const hasFullDecl = /^(export\s+)?(async\s+)?function\s+/m.test(trimmed);
  if (hasFullDecl) {
    return {
      fullFileContent: `${trimmed}\n`,
      headerLineCount: 0,
    };
  }
  const prefix = `export function ${safeName}(${paramsSig}) {\n`;
  const body = trimmed
    ? trimmed
        .split("\n")
        .map((l) => `  ${l}`)
        .join("\n")
    : "  return {};";
  return {
    fullFileContent: `${prefix}${body}\n}\n`,
    headerLineCount: 1,
  };
}

/**
 * Assembles a type-checkable TypeScript file for a Better Auth endpoint or database hook in code mode.
 */
export function buildAuthHookFileContent(params: {
  kind: "endpoint" | "db";
  code: string;
  model?: string;
}): { fullFileContent: string; headerLineCount: number } {
  const { kind, code, model } = params;
  const trimmed = (code || "").trim();
  if (!trimmed) return { fullFileContent: "", headerLineCount: 0 };

  if (kind === "endpoint") {
    const prefix = `export async function authEndpointHook(ctx: any): Promise<any> {\n`;
    const body = trimmed
      .split("\n")
      .map((l) => `  ${l}`)
      .join("\n");
    return {
      fullFileContent: `${prefix}${body}\n}\n`,
      headerLineCount: 1,
    };
  }

  // DB hook: may be an arrow function `async (user, ctx) => { ... }` or body statements
  const arrowMatch = trimmed.match(
    /^(async\s+)?\(\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:,\s*([A-Za-z_$][A-Za-z0-9_$]*))?\s*\)\s*=>/,
  );
  if (arrowMatch) {
    const [, asyncKw, p1, p2] = arrowMatch;
    const rest = trimmed.slice(arrowMatch[0].length);
    const paramsStr = p2 ? `${p1}: any, ${p2}: any` : `${p1}: any`;
    const header = `export const authDbHook = ${asyncKw || ""}(${paramsStr}): Promise<any> =>`;
    return {
      fullFileContent: `${header}${rest};\n`,
      headerLineCount: 0,
    };
  }

  const recordName = toVarName(model || "record");
  const prefix = `export async function authDbHook(${recordName}: any, ctx: any): Promise<any> {\n`;
  const body = trimmed
    .split("\n")
    .map((l) => `  ${l}`)
    .join("\n");
  return {
    fullFileContent: `${prefix}${body}\n}\n`,
    headerLineCount: 1,
  };
}
