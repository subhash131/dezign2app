import {
  toPascalCase,
  toVarName,
  type BackendNodeData,
  type CanvasTransformerNodeData,
} from "@workspace/canvas";
import type { CanvasNodeDataRecord } from "./canvasSnapshot";

export function renderCompiledTransformerPreview(
  data: CanvasTransformerNodeData | BackendNodeData | CanvasNodeDataRecord,
  label: string,
): string {
  const fnName = toVarName(String(data.functionName || label || "transform")) || "transform";
  const pascal = toPascalCase(fnName) || "Transform";
  const inputTypeName = `${pascal}Input`;
  const outputTypeName = `${pascal}Output`;

  const packageImports = Array.isArray(data.packageImports) ? data.packageImports : [];

  const importsStr = packageImports
    .map((item) => {
      const pkg = item?.packageName?.trim();
      if (!pkg) return "";
      const typePrefix = item.isTypeOnly ? "type " : "";
      if (item.namespaceImport) {
        const ns = item.namespaceImport.replace(/^\*\s+as\s+/, "").trim();
        return `import ${typePrefix}* as ${ns || "_"} from "${pkg}";`;
      }
      const parts: string[] = [];
      if (item.defaultImport?.trim()) {
        parts.push(item.defaultImport.trim());
      }
      const named = (item.namedImports || []).map((s) => s.trim()).filter(Boolean);
      if (named.length > 0) {
        parts.push(`{ ${named.join(", ")} }`);
      }
      if (parts.length === 0) {
        return `import "${pkg}";`;
      }
      return `import ${typePrefix}${parts.join(", ")} from "${pkg}";`;
    })
    .filter(Boolean)
    .join("\n");

  const inputSchema = Array.isArray(data.inputSchema) ? data.inputSchema : [];
  const validInputs = inputSchema.filter((f) => Boolean(f?.name?.trim()));
  const inputParamNames = validInputs.map((f) => f.name.trim());

  const formatFieldType = (f: { type?: string; isArray?: boolean }) => {
    const base = f.type?.trim() || "string";
    return f.isArray && !base.endsWith("[]") ? `${base}[]` : base;
  };

  const inputInterface =
    validInputs.length > 0
      ? `export interface ${inputTypeName} {\n${validInputs
          .map(
            (f) =>
              `  ${f.name.trim()}${f.required === false ? "?" : ""}: ${formatFieldType(f)};`,
          )
          .join("\n")}\n}\n\n`
      : "";

  const returnSchema = Array.isArray(data.returnSchema) ? data.returnSchema : [];
  const validReturns = returnSchema.filter((f) => Boolean(f?.name?.trim()));
  const outputFields =
    validReturns.length > 0
      ? validReturns
          .map(
            (f) =>
              `  ${f.name.trim()}${f.required === false ? "?" : ""}: ${formatFieldType(f)};`,
          )
          .join("\n")
      : "  [key: string]: string | number | boolean | null;";
  const outputInterface = `export interface ${outputTypeName} {\n${outputFields}\n}\n\n`;

  const isAsync = Boolean(data.isAsync);
  const asyncKw = isAsync ? "async " : "";
  const returnTypeAnnotation = isAsync ? `Promise<${outputTypeName}>` : outputTypeName;
  const paramSignature =
    inputParamNames.length > 0 ? `{ ${inputParamNames.join(", ")} }: ${inputTypeName}` : "";

  const rawCode = typeof data.code === "string" ? data.code.trim() : "";
  const rawPrompt = typeof data.prompt === "string" ? data.prompt.trim() : "";
  const body = rawCode
    ? rawCode
        .split("\n")
        .map((l) => `  ${l}`)
        .join("\n")
    : rawPrompt
      ? `  // TODO: Implement transformation\n  // Description: ${rawPrompt}`
      : `  // [no implementation provided]`;

  const importsPrefix = importsStr ? `${importsStr}\n\n` : "";
  return `${importsPrefix}${inputInterface}${outputInterface}export ${asyncKw}function ${fnName}(${paramSignature}): ${returnTypeAnnotation} {\n${body}\n}`;
}
