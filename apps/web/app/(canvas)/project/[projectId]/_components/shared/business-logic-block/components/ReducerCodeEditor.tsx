"use client";

import React, { useMemo, useState } from "react";
import { Code2, FileCode, Copy, Check, Info } from "lucide-react";
import { Label } from "@workspace/ui/components/label";
import { LocalTextarea } from "../../../backend-nodes/architecture-nodes/shared";
import type {
  CustomTypeItem,
  ReducerTypeImport,
  TransformerPackageImport,
} from "@workspace/canvas";
import { buildReducerFileContent } from "@/lib/utils/tsDiagnosticsService";
import { formatPackageImportStatement } from "@/lib/utils/packageExportsRegistry";
import { useTypeScriptDiagnostics } from "../hooks/useTypeScriptDiagnostics";
import { TsDiagnosticsBanner } from "./TsDiagnosticsBanner";
import { toPascalCase, toVarName } from "../utils";

export interface ReducerCodeEditorProps {
  modelKey: string;
  reducerName: string;
  channelKey: string;
  channelType: string;
  customTypeName?: string;
  isArray?: boolean;
  code: string;
  onChange: (nextCode: string) => void;
  packageImports?: TransformerPackageImport[];
  typeImports?: ReducerTypeImport[];
  availableCustomTypes?: CustomTypeItem[];
  reducerType?: string;
  reducerActions?: string[];
  reducerInputFields?: Array<{ name: string; type: string; required?: boolean }>;
  placeholder?: string;
  className?: string;
}

type ParsedReducerShape =
  | {
      kind: "block_arrow";
      p1: string;
      p2: string;
      body: string;
    }
  | {
      kind: "expr_arrow";
      p1: string;
      p2: string;
      expr: string;
    }
  | {
      kind: "raw";
      p1: string;
      p2: string;
      raw: string;
    };

function parseReducerShape(code: string): ParsedReducerShape {
  const trimmed = (code || "").trim();
  const blockMatch = trimmed.match(
    /^\(\s*([A-Za-z_$][A-Za-z0-9_$]*)(?:\s*:[^,)]+)?\s*,\s*([A-Za-z_$][A-Za-z0-9_$]*)(?:\s*:[^)]+)?\s*\)\s*=>\s*\{([\s\S]*)\}\s*;?\s*$/,
  );
  if (blockMatch) {
    const [, p1 = "prev", p2 = "next", rawInner = ""] = blockMatch;
    const body = rawInner.replace(/^\r?\n/, "").replace(/\r?\n[ \t]*$/, "");
    return { kind: "block_arrow", p1, p2, body };
  }

  const exprMatch = trimmed.match(
    /^\(\s*([A-Za-z_$][A-Za-z0-9_$]*)(?:\s*:[^,)]+)?\s*,\s*([A-Za-z_$][A-Za-z0-9_$]*)(?:\s*:[^)]+)?\s*\)\s*=>\s*([\s\S]+)$/,
  );
  if (exprMatch && !exprMatch[3]?.trimStart().startsWith("{")) {
    const [, p1 = "prev", p2 = "next", rawExpr = ""] = exprMatch;
    return {
      kind: "expr_arrow",
      p1,
      p2,
      expr: rawExpr.replace(/;+\s*$/, ""),
    };
  }

  return { kind: "raw", p1: "prev", p2: "next", raw: code };
}

function mapInputFieldTsType(rawType?: string): string {
  const t = (rawType || "string").trim();
  const lower = t.toLowerCase();
  if (lower === "array") return "string[]";
  if (lower === "object" || lower === "json") return "Record<string, string>";
  if (lower === "enum") return "string";
  return t;
}

export const ReducerCodeEditor = React.memo(function ReducerCodeEditor({
  modelKey,
  reducerName,
  channelKey,
  channelType,
  customTypeName,
  isArray,
  code,
  onChange,
  packageImports = [],
  typeImports = [],
  availableCustomTypes,
  reducerType,
  reducerActions,
  reducerInputFields,
  placeholder = "return next;",
  className = "",
}: ReducerCodeEditorProps) {
  const [viewMode, setViewMode] = useState<"framed" | "preview">("framed");
  const [copied, setCopied] = useState(false);

  const safeReducerName = useMemo(
    () => toVarName(reducerName || `${channelKey || "channel"}Reducer`),
    [reducerName, channelKey],
  );

  const parsed = useMemo(() => parseReducerShape(code), [code]);

  const { prevType, updateType, usesAction } = useMemo(() => {
    const cleanType = (channelType || "string").trim();
    const isTargetArray = Boolean(isArray || cleanType === "array" || cleanType.endsWith("[]"));
    const baseCleanType = cleanType.replace(/\[\]$/, "").trim();
    const baseLower = baseCleanType.toLowerCase();

    let resolvedPrev = "string";
    if (cleanType === "messages") {
      resolvedPrev = "BaseMessage[]";
    } else if (customTypeName) {
      resolvedPrev = isTargetArray
        ? customTypeName.endsWith("[]")
          ? customTypeName
          : `${customTypeName}[]`
        : customTypeName;
    } else if (baseLower === "number" || baseLower === "int" || baseLower === "float") {
      resolvedPrev = isTargetArray ? "number[]" : "number";
    } else if (baseLower === "boolean" || baseLower === "bool") {
      resolvedPrev = isTargetArray ? "boolean[]" : "boolean";
    } else if (isTargetArray) {
      resolvedPrev =
        baseLower === "object" || baseLower === "json" || baseLower === "record"
          ? "Record<string, string>[]"
          : "string[]";
    } else if (baseLower === "object" || baseLower === "json" || baseLower === "record") {
      resolvedPrev = "Record<string, string>";
    } else {
      resolvedPrev = cleanType;
    }

    const trimmed = (code || "").trim();
    const hasActionUsage =
      reducerType !== "add_messages" &&
      (/\baction\b/.test(trimmed) ||
        /\bpayload\b/.test(trimmed) ||
        trimmed.includes(".amount") ||
        trimmed.includes(".separator") ||
        Boolean(reducerActions && reducerActions.length > 0) ||
        Boolean(reducerInputFields && reducerInputFields.length > 0));

    let resolvedUpdate = resolvedPrev;
    if (cleanType === "messages") {
      resolvedUpdate =
        reducerType === "add_messages" || !hasActionUsage
          ? "BaseMessage[] | BaseMessage"
          : "MessagesChannelUpdate";
    } else if (customTypeName && !isTargetArray) {
      resolvedUpdate = `${customTypeName}Update`;
    } else if (!isTargetArray && baseLower === "string" && hasActionUsage) {
      resolvedUpdate = "StringChannelUpdate";
    } else if (!isTargetArray && baseLower === "number" && hasActionUsage) {
      resolvedUpdate = "NumberChannelUpdate";
    } else if (!isTargetArray && baseLower === "boolean" && hasActionUsage) {
      resolvedUpdate = "BooleanChannelUpdate";
    } else if (
      (isTargetArray || baseLower === "object" || baseLower === "json") &&
      hasActionUsage
    ) {
      resolvedUpdate = `${toPascalCase(channelKey || "channel")}ChannelUpdate`;
    }

    return {
      prevType: resolvedPrev,
      updateType: resolvedUpdate,
      usesAction: hasActionUsage,
    };
  }, [
    channelType,
    customTypeName,
    isArray,
    code,
    reducerType,
    reducerActions,
    reducerInputFields,
    channelKey,
  ]);

  // Diagnostics file assembly (matches tsDiagnosticsService)
  const diagnosticsBuild = useMemo(
    () =>
      buildReducerFileContent({
        reducerName: safeReducerName,
        reducerCode: code,
        fieldType: channelType,
        isArray,
        customTypeName,
        availableCustomTypes,
        packageImports,
        typeImports,
        reducerType,
        reducerActions,
        reducerInputFields,
      }),
    [
      safeReducerName,
      code,
      channelType,
      isArray,
      customTypeName,
      availableCustomTypes,
      packageImports,
      typeImports,
      reducerType,
      reducerActions,
      reducerInputFields,
    ],
  );

  const { diagnostics } = useTypeScriptDiagnostics({
    enabled: Boolean(code?.trim()),
    modelKey,
    fullFileContent: diagnosticsBuild.fullFileContent,
    headerLineCount: diagnosticsBuild.headerLineCount,
    packageImports: diagnosticsBuild.packageImports,
    typeImports: diagnosticsBuild.typeImports,
    availableCustomTypes,
  });

  // Human-readable full compiled TypeScript file preview (matching src/reducers/<name>.ts)
  const fullFilePreview = useMemo(() => {
    const isStateStore = modelKey.startsWith("state-field-");
    const validTypeNames = Array.from(
      new Set([
        ...(diagnosticsBuild.typeImports || [])
          .map((t) => t?.name?.trim())
          .filter((n): n is string => Boolean(n && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(n))),
        ...(isStateStore &&
        customTypeName &&
        /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(customTypeName.trim())
          ? [customTypeName.trim()]
          : []),
      ]),
    );
    const importLines = [
      ...(diagnosticsBuild.packageImports || [])
        .map(formatPackageImportStatement)
        .filter(Boolean),
      ...(validTypeNames.length > 0
        ? [`import type { ${validTypeNames.join(", ")} } from "@workspace/types";`]
        : []),
    ];

    if (
      prevType.includes("BaseMessage") &&
      !importLines.some((l) => l.includes("BaseMessage"))
    ) {
      importLines.unshift(`import type { BaseMessage } from "@langchain/core/messages";`);
    }

    if (usesAction && updateType !== prevType) {
      importLines.push(`import type { ${updateType} } from "../state";`);
    }

    const validActions = Array.from(
      new Set(
        (reducerActions || [])
          .map((a) => a.trim())
          .filter((a) => /^[A-Za-z0-9_.-]+$/.test(a)),
      ),
    );
    const actionUnion =
      validActions.length > 0
        ? validActions.map((a) => JSON.stringify(a)).join(" | ")
        : "string";
    const payloadLines = (reducerInputFields || [])
      .filter((f) => f.name?.trim() && f.name.trim() !== "action")
      .map(
        (f) =>
          `    ${f.name.trim()}${f.required ? "" : "?"}: ${mapInputFieldTsType(f.type)};`,
      );
    const payloadTypeBlock =
      payloadLines.length > 0
        ? `//   payload?: {\n${payloadLines.map((l) => `// ${l}`).join("\n")}\n//   };\n`
        : `//   payload?: Record<string, any>;\n`;

    const typeBlock =
      usesAction && updateType !== prevType
        ? `\n// Defined in src/state.ts:\n// export type ${updateType} = ${prevType} | {\n//   action?: ${actionUnion};\n${payloadTypeBlock}// };\n`
        : "";

    const fnDef =
      parsed.kind === "block_arrow"
        ? `export const ${safeReducerName} = (\n  ${parsed.p1}: ${prevType},\n  ${parsed.p2}: ${updateType},\n): ${prevType} => {\n${parsed.body}\n};`
        : parsed.kind === "expr_arrow"
          ? `export const ${safeReducerName} = (\n  ${parsed.p1}: ${prevType},\n  ${parsed.p2}: ${updateType},\n): ${prevType} => ${parsed.expr};`
          : `export const ${safeReducerName}: (prev: ${prevType}, next: ${updateType}) => ${prevType} = ${code};`;

    return `${importLines.join("\n")}${importLines.length > 0 ? "\n" : ""}${typeBlock}\n${fnDef}\n`;
  }, [
    modelKey,
    customTypeName,
    diagnosticsBuild.packageImports,
    diagnosticsBuild.typeImports,
    prevType,
    usesAction,
    updateType,
    reducerActions,
    reducerInputFields,
    parsed,
    safeReducerName,
    code,
  ]);

  const handleCopy = () => {
    navigator.clipboard.writeText(fullFilePreview);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleFramedChange = (nextInner: string) => {
    if (parsed.kind === "block_arrow") {
      onChange(`(${parsed.p1}, ${parsed.p2}) => {\n${nextInner}\n}`);
    } else if (parsed.kind === "expr_arrow") {
      onChange(`(${parsed.p1}, ${parsed.p2}) => ${nextInner}`);
    } else {
      onChange(nextInner);
    }
  };

  const framedDiagnostics = useMemo(() => {
    if (parsed.kind !== "block_arrow" || viewMode === "preview") {
      return diagnostics;
    }
    return diagnostics.map((d) => ({
      ...d,
      bodyLine: Math.max(1, d.bodyLine - 1),
    }));
  }, [diagnostics, parsed.kind, viewMode]);

  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      {/* Header Bar with Function | Full File toggle + Copy */}
      <div className="flex items-center justify-between gap-2">
        <Label className="text-[11px] font-semibold text-muted-foreground font-mono flex items-center gap-1.5 truncate">
          <span>TypeScript Reducer</span>
          <span className="text-amber-400/90 font-bold truncate">
            ({safeReducerName})
          </span>
        </Label>

        <div className="flex items-center gap-1 shrink-0">
          <div className="flex items-center bg-secondary/40 p-0.5 rounded-md border border-border/40 text-[10px] font-mono">
            <button
              type="button"
              onClick={() => setViewMode("framed")}
              className={`px-1.5 py-0.5 rounded transition-colors flex items-center gap-1 cursor-pointer ${
                viewMode === "framed"
                  ? "bg-background text-foreground font-semibold shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Code2 size={10} />
              <span>Function</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("preview")}
              className={`px-1.5 py-0.5 rounded transition-colors flex items-center gap-1 cursor-pointer ${
                viewMode === "preview"
                  ? "bg-background text-foreground font-semibold shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <FileCode size={10} />
              <span>Full File</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="h-6 px-1.5 text-[10px] font-mono text-muted-foreground hover:text-foreground bg-secondary/30 hover:bg-secondary/60 rounded border border-border/40 transition-colors flex items-center gap-1 cursor-pointer"
            title="Copy complete TypeScript reducer file"
          >
            {copied ? (
              <Check size={10} className="text-emerald-400" />
            ) : (
              <Copy size={10} />
            )}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>
        </div>
      </div>

      {/* Diagnostics Banner */}
      <TsDiagnosticsBanner
        diagnostics={framedDiagnostics}
        useBodyLine={viewMode !== "preview"}
        headerLineCount={
          parsed.kind === "block_arrow"
            ? diagnosticsBuild.headerLineCount + 1
            : diagnosticsBuild.headerLineCount
        }
      />

      {viewMode === "preview" ? (
        <div
          className={`flex flex-col rounded-lg border ${
            diagnostics.length > 0 ? "border-destructive/60" : "border-border/60"
          } bg-secondary/15 overflow-hidden shadow-inner`}
        >
          <div className="flex items-center justify-between px-3 py-1.5 bg-muted/40 border-b border-border/40 font-mono text-[10px] text-muted-foreground select-none">
            <span>src/reducers/{safeReducerName}.ts (Generated TypeScript File)</span>
          </div>
          <pre className="p-3 text-[11px] font-mono leading-relaxed text-foreground/90 overflow-x-auto whitespace-pre bg-background/50 selection:bg-primary/20 max-h-[380px] overflow-y-auto">
            {fullFilePreview}
          </pre>
        </div>
      ) : (
        <div
          className={`flex flex-col rounded-lg border ${
            diagnostics.length > 0
              ? "border-destructive/60"
              : "border-border/60"
          } bg-secondary/15 overflow-hidden shadow-inner`}
        >
          {/* Top Typed Signature Bar */}
          <div className="px-3 py-2 bg-muted/40 border-b border-border/40 text-xs font-mono select-none overflow-x-auto">
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="text-purple-400 font-semibold">export</span>
              <span className="text-blue-400 font-semibold">const</span>
              <span className="text-amber-300 font-bold">{safeReducerName}</span>
              {parsed.kind === "raw" ? (
                <>
                  <span className="text-muted-foreground">: ( </span>
                  <span className="text-emerald-400 font-medium">{parsed.p1}</span>
                  <span className="text-muted-foreground">: </span>
                  <span className="text-cyan-400 font-medium">{prevType}</span>
                  <span className="text-muted-foreground">, </span>
                  <span className="text-emerald-400 font-medium">{parsed.p2}</span>
                  <span className="text-muted-foreground">: </span>
                  <span className="text-cyan-400 font-medium">{updateType}</span>
                  <span className="text-muted-foreground"> ) =&gt; </span>
                  <span className="text-cyan-400 font-medium">{prevType}</span>
                  <span className="text-muted-foreground"> =</span>
                </>
              ) : (
                <>
                  <span className="text-muted-foreground"> = ( </span>
                  <span className="text-emerald-400 font-medium">{parsed.p1}</span>
                  <span className="text-muted-foreground">: </span>
                  <span className="text-cyan-400 font-medium">{prevType}</span>
                  <span className="text-muted-foreground">, </span>
                  <span className="text-emerald-400 font-medium">{parsed.p2}</span>
                  <span className="text-muted-foreground">: </span>
                  <span className="text-cyan-400 font-medium">{updateType}</span>
                  <span className="text-muted-foreground"> ): </span>
                  <span className="text-cyan-400 font-medium">{prevType}</span>
                  <span className="text-muted-foreground"> =&gt;</span>
                  {parsed.kind === "block_arrow" && (
                    <span className="text-muted-foreground font-bold"> &#123;</span>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Inner Editable Body Area */}
          <div className="p-2 pl-4 bg-background/50 flex flex-col gap-1.5">
            {diagnosticsBuild.packageImports &&
              diagnosticsBuild.packageImports.length > 0 && (
                <div className="p-2 rounded bg-indigo-500/10 border border-indigo-500/20 text-[10px] font-mono flex flex-col gap-1 select-none">
                  <div className="flex items-center justify-between text-indigo-300 font-semibold">
                    <span>// ── Imports in scope ──</span>
                    <span className="text-[9px] text-muted-foreground">
                      {diagnosticsBuild.packageImports.length} package(s)
                    </span>
                  </div>
                  <div className="flex flex-col gap-1">
                    {diagnosticsBuild.packageImports.map((pkg) => {
                      const symbols = [
                        ...(pkg.defaultImport ? [pkg.defaultImport] : []),
                        ...(pkg.namespaceImport
                          ? [pkg.namespaceImport.replace(/^\*\s+as\s+/, "")]
                          : []),
                        ...(pkg.namedImports || []),
                      ];
                      return (
                        <div
                          key={pkg.id || pkg.packageName}
                          className="flex flex-wrap items-center gap-1.5"
                        >
                          <span className="text-indigo-400/90 font-medium">
                            {pkg.packageName}:
                          </span>
                          {symbols.map((sym) => (
                            <span
                              key={sym}
                              className="px-1.5 py-0.5 rounded text-[9.5px] font-mono bg-indigo-500/15 text-indigo-200 border border-indigo-500/30"
                            >
                              {sym}
                            </span>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

            <LocalTextarea
              value={
                parsed.kind === "block_arrow"
                  ? parsed.body
                  : parsed.kind === "expr_arrow"
                    ? parsed.expr
                    : parsed.raw
              }
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                handleFramedChange(e.target.value)
              }
              placeholder={placeholder}
              debounceMs={150}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              autoCorrect="off"
              data-gramm="false"
              className={`w-full text-xs font-mono leading-relaxed bg-transparent border-0 focus-visible:ring-0 shadow-none resize-y placeholder:text-muted-foreground/40 pl-0 focus:outline-none ${
                parsed.kind === "expr_arrow"
                  ? "min-h-[80px] h-[96px]"
                  : "min-h-[260px] h-[320px]"
              }`}
            />
          </div>

          {/* Bottom Closing Brace Bar */}
          {parsed.kind === "block_arrow" && (
            <div className="px-3 py-1.5 bg-muted/40 border-t border-border/40 text-xs font-mono text-muted-foreground select-none">
              <span className="font-bold text-muted-foreground">&#125;;</span>
            </div>
          )}
        </div>
      )}

      {/* Signature Hint Footer */}
      <div className="flex items-start gap-1.5 text-[10px] text-muted-foreground leading-tight bg-secondary/20 p-2 rounded border border-border/40 font-mono">
        <Info className="w-3 h-3 text-muted-foreground shrink-0 mt-0.5" />
        <span>
          Parameters:{" "}
          <code className="text-emerald-400 font-semibold">{parsed.p1}</code>{" "}
          (<code className="text-cyan-400">{prevType}</code>),{" "}
          <code className="text-emerald-400 font-semibold">{parsed.p2}</code>{" "}
          (<code className="text-cyan-400">{updateType}</code>). Return type must
          match <code className="text-cyan-400">{prevType}</code>.
        </span>
      </div>
    </div>
  );
});
ReducerCodeEditor.displayName = "ReducerCodeEditor";
