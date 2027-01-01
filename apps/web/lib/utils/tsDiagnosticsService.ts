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
  typeImports?: ReducerTypeImport[];
  availableCustomTypes?: CustomTypeItem[];
  importedTransformers?: ImportedTransformerItem[];
  isDbOp?: boolean;
}): string {
  const lines: string[] = [];

  const validTypeImports = (options.typeImports || []).filter(
    (t) => t?.name && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(t.name.trim()),
  );
  if (validTypeImports.length > 0) {
    const typeDecls = Array.from(
      new Map(validTypeImports.map((t) => [t.name.trim(), t])).values(),
    ).map((t) => {
      const typeName = t.name.trim();
      const matched = (options.availableCustomTypes || []).find(
        (ct) => (t.typesNodeId && ct.id === t.typesNodeId) || ct.name === typeName,
      );
      if (matched?.fields && matched.fields.length > 0) {
        const fieldsStr = matched.fields
          .filter((f) => f.name && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(f.name.trim()))
          .map((f) => {
            const opt = f.required === false ? "?" : "";
            const tsType = f.isArray && !f.type.endsWith("[]") ? `${f.type}[]` : f.type;
            return `    ${f.name.trim()}${opt}: ${tsType || "unknown"};`;
          })
          .join("\n");
        return `  export interface ${typeName} {\n${fieldsStr}\n  }`;
      }
      return `  export type ${typeName} = Record<string, unknown>;`;
    });
    lines.push(`declare module "@/types" {\n${typeDecls.join("\n")}\n}`);
  }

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
    typeImports,
    availableCustomTypes,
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

function mapSimpleFieldTypeToTs(fieldType?: string, isArray?: boolean): string {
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
    // Custom type or explicit TS type
    base = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(baseRaw) ? "Record<string, string>" : baseRaw;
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
  packageImports?: TransformerPackageImport[];
  typeImports?: ReducerTypeImport[];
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
    reducerType,
    reducerActions,
    reducerInputFields,
  } = params;
  const safeName = toVarName(reducerName || "reducer");
  const prevType = mapSimpleFieldTypeToTs(fieldType, isArray);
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
      f.name.trim() !== "action" &&
      f.name.trim() !== "value",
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
  const extraObjProps = extraFields
    .filter((f) => !isMessagesField || !msgBuiltInNames.has(f.name.trim()))
    .map(
      (f) =>
        `${f.name.trim()}${f.required ? "" : "?"}: ${mapInputFieldType(f.type)}`,
    )
    .join("; ");
  const extraUndefProps = extraFields
    .map((f) => `${f.name.trim()}?: undefined`)
    .join("; ");
  const valuePropType = prevType.endsWith("[]")
    ? `${prevType} | ${prevType.slice(0, -2)}`
    : prevType;
  const payloadType = `{ value?: ${valuePropType}; ${extraObjProps} }`;
  const updateType = isMessagesField
    ? (reducerType === "add_messages"
        ? "BaseMessage[] | BaseMessage"
        : usesAction
          ? "MessagesChannelUpdate"
          : "BaseMessage[] | BaseMessage")
    : usesAction
      ? `{ action?: ${actionType}; payload?: ${payloadType}; value?: ${valuePropType}; ${extraObjProps} } | (${prevType} & { action?: undefined; payload?: undefined; value?: undefined; ${extraUndefProps} })`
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
        .filter((n): n is string => Boolean(n && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(n))),
    ),
  );
  const importLines = [
    ...packageImports.map(formatPackageImportStatement).filter(Boolean),
    ...(validTypeNames.length > 0
      ? [`import type { ${validTypeNames.join(", ")} } from "@/types";`]
      : []),
  ];

  const messagesTypeLines =
    isMessagesField && usesAction && reducerType !== "add_messages"
      ? [
          `interface ChatMessagePayload { id?: string | number; index?: number; role?: string; sender?: string; content?: string; text?: string; delta?: string; chunk?: string; done?: boolean; streaming?: boolean; value?: BaseMessage[] | BaseMessage | ChatMessageInput[] | ChatMessageInput | string[] | string; additional_kwargs?: Record<string, string | number | boolean>; ${extraObjProps} }`,
          `interface ChatMessageInput { id?: string | number; action?: ${actionType}; payload?: ChatMessagePayload; index?: number; role?: string; sender?: string; content?: string; text?: string; delta?: string; chunk?: string; done?: boolean; streaming?: boolean; value?: BaseMessage[] | BaseMessage | ChatMessageInput[] | ChatMessageInput | string[] | string; additional_kwargs?: Record<string, string | number | boolean>; getType?: () => string; _getType?: () => string; ${extraObjProps} }`,
          `type MessagesChannelValue = BaseMessage[] | BaseMessage | ChatMessageInput[] | ChatMessageInput | string[] | string;`,
          `type MessagesChannelUpdate = MessagesChannelValue | number;`,
        ]
      : [];

  const prefixLines = [
    ...importLines,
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
